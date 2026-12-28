"""00活动与用量 — 只读后端（独立插件 h00-activity-usage）。

接口：
  GET  /models     WorkBuddy 模型目录（可选）
  GET  /credits    WorkBuddy 积分汇总
  GET  /usage      各 Hermes 档案的 token / API 调用统计（读 state.db）
  GET  /daily      由 agent.log 汇总最近 14 天用量
  GET  /balances   三份额度：WorkBuddy 积分 / DeepSeek 余额 / Codex 周额度
  POST /oneshot    免费模型做一次文本归纳（活动整理使用，失败可回退）

凭据只在本进程内从 Hermes .env / auth.json 读取，不返回给前端。
"""

from __future__ import annotations

import base64
import json
import os
import re
import threading
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import APIRouter, Request

router = APIRouter()

CN = "https://www.workbuddy.cn"
CN_TZ = timezone(timedelta(hours=8))
CLIENT_VERSION = "5.13.1"
CLI_VERSION = "2.185.0"
CLI_UA = f"WorkBuddy/{CLIENT_VERSION} WorkBuddy/{CLIENT_VERSION} CLI/{CLI_VERSION}"
AXIOS_UA = "axios/1.16.1"
PRODUCT = "WorkBuddy"
PLATFORM = "windows"

# 免费包代码（官方 account.js 的免费包列表，仅用于把「限时免费/赠送」标出来）
FREE_PACKAGE_CODES = {
    "TCACA_code_001_PqouKr6QWV",  # free
    "TCACA_code_008_cfWoLwvjU4",  # freeMon
    "TCACA_code_035_ArVxJcGDsm",  # freeMonIntl
    "TCACA_code_006_DbXS0lrypC",  # gift
    "TCACA_code_039_KRcQj7wUat",  # proTrialMon
    "TCACA_code_040_mi9rCYg46x",  # proTrialYear
    "TCACA_code_007_nzdH5h4Nl0",  # activity
    "TCACA_code_028_NtpWi0jzXs",  # bonus28
    "TCACA_code_037_WxOD3MpI2o",  # bonusIntl
    "TCACA_code_029_6wCGEWquYy",  # bonus29
    "TCACA_code_030_BjSt89qTvr",  # bonus30
    "TCACA_code_053_E7ena9i4Ov",  # checkinBonusIntl
}

_cache_lock = threading.Lock()
_models_cache: dict = {"at": 0.0, "data": None}
_credits_cache: dict = {"at": 0.0, "data": None}
MODELS_TTL = 45.0
CREDITS_TTL = 20.0


# ─────────────────────────── 凭据（不出进程） ───────────────────────────


def _hermes_home() -> Path:
    """始终返回根 Hermes home（跨档案汇总用）。

    桌面把插件请求按「当前档案」作用域化，此时 get_hermes_home() 会指向
    <root>/profiles/<档案>；而 Token 活动和余额都是账号级/全档案的，
    必须回到根目录，否则切到别的档案就只剩那一个档案的数据。
    """
    root = None
    # 优先用本文件位置推根：<root>/plugins/<id>/dashboard/plugin_api.py，与请求作用域无关
    try:
        cand = Path(__file__).resolve().parents[3]
        if (cand / "plugins").is_dir() and (cand / "logs").is_dir():
            root = cand
    except Exception:
        root = None
    if root is None:
        try:
            from hermes_constants import get_hermes_home  # type: ignore

            root = Path(get_hermes_home())
        except Exception:
            root = Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "hermes"
    try:
        if root.parent.name == "profiles":
            return root.parent.parent
    except Exception:
        pass
    return root


def _env_value(name: str) -> str:
    """Read one key from the Hermes .env (current profile) — never logged, never returned."""
    home = _hermes_home()
    candidates = [home / ".env"]
    try:
        prof = os.environ.get("HERMES_PROFILE", "")
        if prof:
            candidates.append(home / "profiles" / prof / ".env")
    except Exception:
        pass
    for p in candidates:
        try:
            for line in p.read_text(encoding="utf-8", errors="ignore").splitlines():
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                if k.strip() == name:
                    return v.strip().strip('"').strip("'")
        except OSError:
            continue
    return os.environ.get(name, "")


def _token() -> tuple[str, str]:
    """(access_token, uid) for the WorkBuddy key."""
    key = _env_value("WORKBUDDY_API_KEY").strip()
    if not key:
        return "", ""
    uid = ""
    try:
        payload = key.split(".")[1]
        payload += "=" * (-len(payload) % 4)
        uid = str(json.loads(base64.urlsafe_b64decode(payload)).get("sub") or "")
    except Exception:
        uid = ""
    return key, uid


def _http_json(url: str, *, method: str = "GET", headers: dict | None = None, body: dict | None = None,
               timeout: float = 15.0) -> dict:
    data = None
    hdrs = {"Accept": "application/json"}
    hdrs.update(headers or {})
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        hdrs.setdefault("Content-Type", "application/json")
    req = urllib.request.Request(url, data=data, method=method, headers=hdrs)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read().decode("utf-8", errors="replace")
    return json.loads(raw)


# ─────────────────────────── 目录（名称/倍率/优惠） ───────────────────────────


def _parse_hhmm(text: str) -> int | None:
    try:
        h, m = str(text).strip().split(":")
        h, m = int(h), int(m)
        if 0 <= h <= 24 and 0 <= m <= 59:
            return h * 60 + m
    except Exception:
        pass
    return None


def _promo_active(promo: dict, now: datetime) -> bool:
    if not promo.get("enabled"):
        return False
    sched = promo.get("schedule")
    if not sched:
        return True
    for key, cmp in (("validFrom", "after"), ("validUntil", "before")):
        raw = sched.get(key)
        if raw:
            try:
                t = datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
                if t.tzinfo is None:
                    t = t.replace(tzinfo=CN_TZ)
                if cmp == "after" and now < t:
                    return False
                if cmp == "before" and now >= t:
                    return False
            except Exception:
                pass
    daily = sched.get("daily") or []
    if daily:
        cur = now.hour * 60 + now.minute
        ok = False
        for w in daily:
            st, ed = _parse_hhmm(w.get("start", "")), _parse_hhmm(w.get("end", ""))
            if st is None or ed is None:
                continue
            if st <= ed:
                if st <= cur < ed:
                    ok = True
                    break
            elif cur >= st or cur < ed:  # 跨午夜
                ok = True
                break
        if not ok:
            return False
    return True


def _num(raw: str) -> float | None:
    """'x0.11' / '0.50x' / '0x' → float."""
    s = str(raw or "").strip().lower().replace("credits", "").strip()
    if s.startswith("x"):
        s = s[1:].strip()
    elif s.endswith("x"):
        s = s[:-1].strip()
    try:
        return float(s)
    except Exception:
        return None


def _rate_text(v: float | None) -> str:
    if v is None:
        return ""
    s = f"{v:.2f}".rstrip("0").rstrip(".")
    return f"{s}x"


def _configured_models() -> set[str]:
    """WorkBuddy 模型 ID 里哪些已经写进 Hermes 的 custom_providers（用来标「已接入」）。"""
    out: set[str] = set()
    try:
        import yaml  # type: ignore

        cfg = yaml.safe_load((_hermes_home() / "config.yaml").read_text(encoding="utf-8", errors="ignore")) or {}
        for entry in cfg.get("custom_providers") or []:
            if not isinstance(entry, dict):
                continue
            if "workbuddy" not in str(entry.get("base_url") or "").lower():
                continue
            for item in entry.get("models") or []:
                if isinstance(item, str):
                    out.add(item)
                elif isinstance(item, dict) and item.get("id"):
                    out.add(str(item["id"]))
    except Exception:
        pass
    return out


def _build_models(raw: dict, now: datetime) -> list[dict]:
    data = raw.get("data") or {}
    models = data.get("models") or []
    configured = _configured_models()
    promos = [p for p in (data.get("modelPromotions") or []) if _promo_active(p, now)]
    best: dict[str, dict] = {}
    for p in promos:
        for mid in p.get("modelIds") or []:
            cur = best.get(mid)
            if cur is None or int(p.get("priority") or 0) > int(cur.get("priority") or 0):
                best[mid] = p

    out = []
    for m in models:
        if m.get("disabled"):
            continue
        mid = str(m.get("id") or "").strip()
        if not mid:
            continue
        tags = m.get("tags") or []
        if any(t in ("text-to-image", "image-to-image", "text-to-video", "image-to-video") for t in tags):
            continue
        base = _num(m.get("credits", ""))
        # 没有牌价的条目（补全/嵌入/遗留内部模型）不是可对话计费模型，WorkBuddy 列表也不展示它们
        if base is None and not m.get("credits"):
            continue
        promo = best.get(mid)
        promo_info = None
        effective = base
        if promo:
            disc = promo.get("discount")
            badge = promo.get("badge") or {}
            promo_info = {
                "label": badge.get("label") or badge.get("shortLabel") or "",
                "display": badge.get("display") or "",
                "note": (promo.get("hover") or {}).get("textZh") or "",
                "valid_until": (promo.get("schedule") or {}).get("validUntil") or "",
                "discount_text": disc.get("discountedCredits") if isinstance(disc, dict) else "",
                "factor": disc.get("factor") if isinstance(disc, dict) else None,
            }
            if isinstance(disc, dict):
                f = disc.get("factor")
                if isinstance(f, (int, float)):
                    effective = (base if base is not None else 1.0) * float(f)
                dv = _num(disc.get("discountedCredits", ""))
                if dv is not None:
                    effective = dv
        out.append({
            "id": mid,
            "name": m.get("name") or mid,
            "vendor": m.get("vendor") or "",
            "credits": m.get("credits") or "",
            "base_rate": base,
            "base_text": _rate_text(base),
            "effective_rate": effective,
            "effective_text": _rate_text(effective),
            "promo": promo_info,
            "free_now": effective == 0,
            "label": "免费" if effective == 0 else ((promo_info or {}).get("label") or ""),
            "wb_name": "wb-" + (m.get("name") or mid),
            "supports_tools": bool(m.get("supportsToolCall")),
            "supports_images": bool(m.get("supportsImages")),
            "max_input": m.get("maxInputTokens") or 0,
            "max_output": m.get("maxOutputTokens") or 0,
            "description": m.get("descriptionZh") or "",
            "in_hermes": mid in configured,
        })
    out.sort(key=lambda x: (x["effective_rate"] if x["effective_rate"] is not None else 9e9, x["id"]))
    return out


def fetch_models(force: bool = False) -> dict:
    now_ts = time.time()
    if not force:
        with _cache_lock:
            if _models_cache["data"] and now_ts - _models_cache["at"] < MODELS_TTL:
                return _models_cache["data"]
    token, uid = _token()
    if not token:
        return {"ok": False, "error": "未找到 WORKBUDDY_API_KEY（Hermes .env）"}
    headers = {
        "Authorization": f"Bearer {token}",
        "X-User-Id": uid,
        "Accept": "application/json, text/plain, */*",
        "X-Requested-With": "XMLHttpRequest",
        "User-Agent": CLI_UA,
        "X-Product": "SaaS",
        "X-Client-Product": PRODUCT,
        "X-Client-Version": CLIENT_VERSION,
        "X-Client-Platform": PLATFORM,
        "X-IDE-Version": CLIENT_VERSION,
    }
    try:
        raw = _http_json(f"{CN}/v3/config", headers=headers, timeout=20.0)
    except urllib.error.HTTPError as e:
        detail = ""
        try:
            detail = (e.read() or b"")[:200].decode("utf-8", "replace")
        except Exception:
            pass
        return {"ok": False, "error": f"HTTP {e.code} {detail}"}
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": f"{type(e).__name__}: {e}"}
    if raw.get("code") not in (0, "0", None):
        return {"ok": False, "error": f"upstream code={raw.get('code')} {raw.get('msg', '')}"}
    now = datetime.now(CN_TZ)
    models = _build_models(raw, now)
    promos_all = []
    for p in (raw.get("data") or {}).get("modelPromotions") or []:
        sched = p.get("schedule") or {}
        badge = p.get("badge") or {}
        promos_all.append({
            "id": p.get("id"), "label": badge.get("label") or badge.get("shortLabel") or "",
            "note": (p.get("hover") or {}).get("textZh") or "",
            "models": p.get("modelIds") or [],
            "valid_until": sched.get("validUntil") or "",
            "active": _promo_active(p, now),
        })
    result = {
        "ok": True,
        "fetched_at": now.isoformat(timespec="seconds"),
        "fetched_ts": now.timestamp(),
        "models": models,
        "promotions": promos_all,
        "count": len(models),
    }
    with _cache_lock:
        _models_cache["at"] = now_ts
        _models_cache["data"] = result
    return result


# ─────────────────────────── 积分（剩余/构成） ───────────────────────────


def fetch_credits(force: bool = False) -> dict:
    now_ts = time.time()
    if not force:
        with _cache_lock:
            if _credits_cache["data"] and now_ts - _credits_cache["at"] < CREDITS_TTL:
                return _credits_cache["data"]
    token, uid = _token()
    if not token:
        return {"ok": False, "error": "未找到 WORKBUDDY_API_KEY（Hermes .env）"}
    headers = {
        "Authorization": f"Bearer {token}",
        "X-User-Id": uid,
        "Accept": "application/json",
        "Content-Type": "application/json",
        "User-Agent": AXIOS_UA,
        "X-Client-Product": PRODUCT,
        "X-Client-Version": CLIENT_VERSION,
        "X-Client-Platform": PLATFORM,
        "Accept-Language": "zh",
    }
    try:
        raw = _http_json(f"{CN}/billing/meter/get-user-resource-summary", method="POST",
                         headers=headers, body={}, timeout=15.0)
    except urllib.error.HTTPError as e:
        detail = ""
        try:
            detail = (e.read() or b"")[:200].decode("utf-8", "replace")
        except Exception:
            pass
        return {"ok": False, "error": f"HTTP {e.code} {detail}"}
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": f"{type(e).__name__}: {e}"}
    if raw.get("code") not in (0, "0", None):
        return {"ok": False, "error": f"upstream code={raw.get('code')} {raw.get('msg', '')}"}
    d = raw.get("data") or {}

    def f(v) -> float:
        try:
            return float(str(v).replace(",", ""))
        except Exception:
            return 0.0

    groups = []
    for g in d.get("CreditGroups") or []:
        groups.append({
            "kind": g.get("Kind") or "",
            "name": g.get("Name") or g.get("Kind") or "",
            "total": f(g.get("CycleTotalCapacity")),
            "remain": f(g.get("CycleRemainCapacity")),
            "used": f(g.get("CycleUsedCapacity")),
            "frozen": f(g.get("CycleFrozenCapacity")),
            "count": int(g.get("TotalCount") or 0),
        })
    packages = []
    for p in d.get("Packages") or []:
        packages.append({
            "code": p.get("PackageCode") or "",
            "total": f(p.get("CycleTotalCapacity")),
            "remain": f(p.get("CycleRemainCapacity")),
            "used": f(p.get("CycleUsedCapacity")),
            "frozen": f(p.get("CycleFrozenCapacity")),
            "count": int(p.get("TotalCount") or 0),
            "free": (p.get("PackageCode") or "") in FREE_PACKAGE_CODES,
        })
    now = datetime.now(CN_TZ)
    result = {
        "ok": True,
        "fetched_at": now.isoformat(timespec="seconds"),
        "fetched_ts": now.timestamp(),
        "total_remain": f(d.get("TotalCredits")),
        "groups": groups,
        "packages": packages,
        "plan": d.get("SubscriptionPackageName") or "",
        "plan_code": d.get("SubscriptionPackageCode") or "",
        "is_paid": bool(d.get("IsPaidUser")),
    }
    with _cache_lock:
        _credits_cache["at"] = now_ts
        _credits_cache["data"] = result
    return result


# ─────────────────────────── 各智能体用量（本机只读） ───────────────────────────
# 读每个 Hermes 档案自己的 state.db（只读打开），按 sessions 汇总 token / API 调用数。
import sqlite3


def _profile_dirs(home: Path):
    """[(profile_key, db_path, display_name)]：default 用根 state.db，其余在 profiles/<key>/state.db。"""
    out = []
    root_db = home / "state.db"
    if root_db.exists():
        out.append(("default", root_db, _display_name(home / "profile.yaml", "大总管")))
    prof_root = home / "profiles"
    if prof_root.is_dir():
        for d in sorted(prof_root.iterdir()):
            if not d.is_dir() or d.name.startswith("."):
                continue
            db = d / "state.db"
            if not db.exists():
                continue
            dn = _display_name(d / "profile.yaml", "")
            out.append((d.name, db, dn or ("知识管理员" if "知识" in d.name else d.name)))
    return out


def _display_name(path: Path, fallback: str) -> str:
    try:
        import yaml  # type: ignore

        y = yaml.safe_load(path.read_text(encoding="utf-8", errors="ignore")) or {}
        dn = str(y.get("display_name") or "").strip()
        if dn:
            return dn
        desc = str(y.get("description") or "").strip()
        if desc:
            head = re.split(r"\s+[—-]\s+|[：:]", desc, maxsplit=1)[0].strip()
            if head and len(head) <= 12:
                return head
    except Exception:  # noqa: BLE001
        pass
    return fallback


def fetch_usage(force: bool = False) -> dict:
    now_ts = time.time()
    if not force and _usage_cache["data"] and now_ts - _usage_cache["at"] < 30:
        return _usage_cache["data"]
    home = _hermes_home()
    agents = []
    for key, db, dn in _profile_dirs(home):
        row = {"profile": key, "name": dn, "ok": False, "error": "", "sessions": 0, "calls": 0,
               "input": 0, "output": 0, "cache_read": 0, "reasoning": 0, "models": []}
        try:
            con = sqlite3.connect(f"file:{db}?mode=ro", uri=True, timeout=3.0)
            try:
                cur = con.cursor()
                r = cur.execute(
                    "select count(*), coalesce(sum(api_call_count),0), coalesce(sum(input_tokens),0),"
                    " coalesce(sum(output_tokens),0), coalesce(sum(cache_read_tokens),0),"
                    " coalesce(sum(reasoning_tokens),0) from sessions"
                ).fetchone()
                row.update({"ok": True, "sessions": int(r[0] or 0), "calls": int(r[1] or 0),
                            "input": int(r[2] or 0), "output": int(r[3] or 0),
                            "cache_read": int(r[4] or 0), "reasoning": int(r[5] or 0)})
                try:
                    mrows = cur.execute(
                        "select model, coalesce(sum(api_call_count),0), coalesce(sum(input_tokens),0),"
                        " coalesce(sum(output_tokens),0) from session_model_usage"
                        " group by model order by sum(input_tokens+output_tokens) desc limit 4"
                    ).fetchall()
                    row["models"] = [{"model": str(m[0]), "calls": int(m[1]), "input": int(m[2]), "output": int(m[3])} for m in mrows]
                except Exception:  # noqa: BLE001
                    pass
            finally:
                con.close()
        except Exception as exc:  # noqa: BLE001
            row["error"] = f"{type(exc).__name__}: {exc}"
        agents.append(row)
    out = {"ok": True, "fetched_at": datetime.now(CN_TZ).isoformat(timespec="seconds"), "agents": agents}
    _usage_cache["at"] = now_ts
    _usage_cache["data"] = out
    return out


_usage_cache: dict = {"at": 0.0, "data": None}


# ─────────────────────────── 路由 ───────────────────────────


@router.get("/models")
def models_route(refresh: int = 0):
    try:
        return fetch_models(force=bool(refresh))
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "error": f"{type(exc).__name__}: {exc}"}


@router.get("/credits")
def credits_route(refresh: int = 0):
    try:
        return fetch_credits(force=bool(refresh))
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "error": f"{type(exc).__name__}: {exc}"}


@router.get("/usage")
def usage_route(refresh: int = 0):
    try:
        return fetch_usage(force=bool(refresh))
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "error": f"{type(exc).__name__}: {exc}"}


# ─────────────────────────── 每日 Token 活动（类似 GitHub 热力图） ───────────────────────────
# 数据来源：各档案 logs/agent.log* 里的 "API call #n: ... in=X out=Y total=Z ... cache=A/B"
# 只解析，不改写任何日志；总量 = 输入 + 输出（缓存读取单列，不并入），按本机日期分组。
_LOG_CALL_RE = re.compile(
    r"^(\d{4}-\d{2}-\d{2}) \d{2}:\d{2}:\d{2},\d+ .*?API call #\d+: model=(\S+) provider=(\S+) in=(\d+) out=(\d+) total=(\d+)"
)
_CACHE_RE = re.compile(r"cache=(\d+)/(\d+)")


def _log_files(home: Path):
    out = []
    out.append(("default", _display_name(home / "profile.yaml", "大总管"), home / "logs"))
    prof_root = home / "profiles"
    if prof_root.is_dir():
        for d in sorted(prof_root.iterdir()):
            if not d.is_dir() or d.name.startswith("."):
                continue
            out.append((d.name, _display_name(d / "profile.yaml", "") or d.name, d / "logs"))
    return out


_daily_cache: dict = {"at": 0.0, "data": None}


def fetch_daily(force: bool = False) -> dict:
    now_ts = time.time()
    if not force and _daily_cache["data"] and now_ts - _daily_cache["at"] < 30:
        return _daily_cache["data"]
    home = _hermes_home()
    days: dict[str, dict] = {}

    def day(d):
        a = days.get(d)
        if a is None:
            a = {"in": 0, "out": 0, "cache": 0, "calls": 0, "agents": {}}
            days[d] = a
        return a

    models: dict[str, int] = {}
    mp: dict[str, int] = {}
    agent_tot: dict[str, dict] = {}
    files_read = 0
    for key, dn, logs_dir in _log_files(home):
        try:
            files = sorted(logs_dir.glob("agent.log*"))
        except OSError:
            continue
        at = agent_tot.setdefault(key, {"name": dn, "in": 0, "out": 0, "cache": 0, "calls": 0})
        for f in files:
            try:
                with open(f, "r", encoding="utf-8", errors="ignore") as fh:
                    text = fh.read()
            except OSError:
                continue
            files_read += 1
            for line in text.splitlines():
                if "API call #" not in line:
                    continue
                m = _LOG_CALL_RE.match(line)
                if not m:
                    continue
                d = m.group(1)
                model = m.group(2)
                inc = int(m.group(4))
                out = int(m.group(5))
                mc = _CACHE_RE.search(line)
                cache = int(mc.group(1)) if mc else 0
                a = day(d)
                a["in"] += inc
                a["out"] += out
                a["cache"] += cache
                a["calls"] += 1
                ad = a["agents"].setdefault(key, {"in": 0, "out": 0, "cache": 0, "calls": 0})
                ad["in"] += inc
                ad["out"] += out
                ad["cache"] += cache
                ad["calls"] += 1
                at["in"] += inc
                at["out"] += out
                at["cache"] += cache
                at["calls"] += 1
                models[model] = models.get(model, 0) + inc + out
                prov = m.group(3)
                mkey = model + "\u0000" + prov
                mp[mkey] = mp.get(mkey, 0) + inc + out
    out_days = {
        d: {"in": v["in"], "out": v["out"], "cache": v["cache"], "calls": v["calls"],
            "total": v["in"] + v["out"], "agents": v["agents"]}
        for d, v in days.items()
    }
    tot_in = sum(v["in"] for v in out_days.values())
    tot_out = sum(v["out"] for v in out_days.values())
    tot_cache = sum(v["cache"] for v in out_days.values())
    tot_calls = sum(v["calls"] for v in out_days.values())
    today = datetime.now(CN_TZ).strftime("%Y-%m-%d")
    out = {
        "ok": True,
        "fetched_at": datetime.now(CN_TZ).isoformat(timespec="seconds"),
        "today": today,
        "days": out_days,
        "models": models,
        "model_providers": [{"model": k.split("\u0000")[0], "provider": k.split("\u0000")[1], "total": v} for k, v in mp.items()],
        "agents": list(agent_tot.values()),
        "totals": {"in": tot_in, "out": tot_out, "cache": tot_cache, "calls": tot_calls, "total": tot_in + tot_out},
        "files_read": files_read,
    }
    _daily_cache["at"] = now_ts
    _daily_cache["data"] = out
    return out


@router.get("/daily")
def daily_route(refresh: int = 0):
    try:
        return fetch_daily(force=bool(refresh))
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "error": f"{type(exc).__name__}: {exc}"}


@router.get("/balances")
def balances_route(refresh: int = 0):
    """WorkBuddy 积分 + DeepSeek 余额 + Codex 用量（三份额度只读查询（本插件自带实现））。"""
    try:
        import importlib.util

        bp = Path(__file__).resolve().parent / "balances.py"
        spec = importlib.util.spec_from_file_location("h00_balances", bp)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return mod.fetch_balances(force=bool(refresh))
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "error": f"{type(exc).__name__}: {exc}"}

# ───────────────────── 免费模型一句话归纳（活动面板用） ─────────────────────
# 活动归纳原来借当前对话的模型（hy4.1-flash，付费档会被限流）。这里固定走 WorkBuddy 0 倍率的免费模型，
# 依次尝试；只发一次流式 chat/completions，不记任何会话、不落盘。
FREE_ONESHOT_MODELS = ("hy4flash-free", "quick-answer")


def _wb_chat_once(model: str, instructions: str, user_input: str, max_tokens: int = 2200,
                  temperature: float = 0.2, timeout: float = 120.0) -> str:
    token, uid = _token()
    if not token:
        raise RuntimeError("未找到 WORKBUDDY_API_KEY（Hermes .env）")
    body = {
        "model": model,
        "stream": True,
        "temperature": temperature,
        "max_tokens": max_tokens,
        "messages": [
            {"role": "system", "content": instructions},
            {"role": "user", "content": user_input},
        ],
    }
    headers = {
        "Authorization": f"Bearer {token}",
        "X-User-Id": uid,
        "Content-Type": "application/json",
        "Accept": "text/event-stream",
        "User-Agent": CLI_UA,
        "X-Client-Product": PRODUCT,
        "X-Client-Version": CLIENT_VERSION,
        "X-Client-Platform": PLATFORM,
    }
    req = urllib.request.Request(CN + "/v2/chat/completions", data=json.dumps(body).encode("utf-8"),
                                 method="POST", headers=headers)
    parts: list[str] = []
    api_err = ""
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            for raw in resp:
                line = raw.decode("utf-8", errors="replace").strip()
                if "data:" in line and not line.startswith(":"):
                    line = line[line.index("data:") + 5:].strip()
                elif line.startswith(":"):
                    # ": heartbeat data: {...}" 之类的保活行
                    if "data:" not in line:
                        continue
                    line = line[line.index("data:") + 5:].strip()
                elif line.startswith("event:") or not line:
                    continue
                if line == "[DONE]":
                    break
                try:
                    j = json.loads(line)
                except Exception:
                    continue
                if (j.get("code") and j.get("msg")) or (j.get("error") and not j.get("choices")):
                    api_err = json.dumps(j, ensure_ascii=False)[:300]
                    break
                for ch in j.get("choices") or []:
                    c = (ch.get("delta") or {}).get("content")
                    if c:
                        parts.append(str(c))
    except urllib.error.HTTPError as e:
        detail = ""
        try:
            detail = e.read(400).decode("utf-8", errors="replace")
        except Exception:
            pass
        raise RuntimeError(f"HTTP {e.code} {detail}"[:400])
    text = "".join(parts).strip()
    if not text:
        raise RuntimeError(api_err or "模型没有返回内容")
    return text


@router.post("/oneshot")
async def oneshot_route(request: Request):
    """用免费模型做一次文本归纳：{instructions, input, max_tokens?, temperature?} → {ok, text, model} 或 {ok:false, error}。"""
    try:
        body = await request.json()
    except Exception:
        body = {}
    instructions = str((body or {}).get("instructions") or "")
    user_input = str((body or {}).get("input") or "")
    if not instructions or not user_input:
        return {"ok": False, "error": "instructions/input 不能为空"}
    try:
        max_tokens = max(64, min(4096, int((body or {}).get("max_tokens") or 2200)))
    except Exception:
        max_tokens = 2200
    try:
        temperature = max(0.0, min(1.0, float((body or {}).get("temperature") if (body or {}).get("temperature") is not None else 0.2)))
    except Exception:
        temperature = 0.2
    errors: list[str] = []
    for model in FREE_ONESHOT_MODELS:
        try:
            text = _wb_chat_once(model, instructions, user_input, max_tokens=max_tokens, temperature=temperature)
            return {"ok": True, "text": text, "model": model}
        except Exception as exc:  # noqa: BLE001
            errors.append(f"{model}: {exc}")
            continue
    return {"ok": False, "error": "；".join(errors)[:600]}
