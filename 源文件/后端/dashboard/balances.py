"""00活动与用量 — 三份额度只读查询。

WorkBuddy 剩余积分 / DeepSeek 官方 API 余额 / OpenAI Codex 周额度。
缺少凭据时返回 ok=false 与明确说明，不读取、不记录、不返回任何密钥。
"""

from __future__ import annotations

import json
import os
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

CN_TZ = timezone(timedelta(hours=8))
_CACHE = {"at": 0.0, "data": None}
_TTL = 20.0


def _hermes_home() -> Path:
    """定位 Hermes 根目录：环境变量 → 插件安装位置 → 平台默认目录。"""
    env = os.environ.get("H00_HERMES_HOME") or os.environ.get("HERMES_HOME")
    if env:
        root = Path(env)
        return root.parent.parent if root.parent.name == "profiles" else root
    try:
        cand = Path(__file__).resolve().parents[3]
        if (cand / "plugins").is_dir() and (cand / "logs").is_dir():
            return cand
    except Exception:
        pass
    try:
        from hermes_constants import get_hermes_home  # type: ignore

        root = Path(get_hermes_home())
        if root.parent.name == "profiles":
            root = root.parent.parent
        return root
    except Exception:
        return Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "hermes"


def _env(name: str) -> str:
    try:
        for line in (_hermes_home() / ".env").read_text(encoding="utf-8", errors="ignore").splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                if k.strip() == name:
                    return v.strip().strip('"').strip("'")
    except OSError:
        pass
    return os.environ.get(name, "")


def _post_json(url: str, token: str, uid: str, body: dict, *, ua: str) -> dict:
    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode("utf-8"),
        method="POST",
        headers={
            "Authorization": f"Bearer {token}",
            "X-User-Id": uid,
            "Accept": "application/json",
            "Content-Type": "application/json",
            "User-Agent": ua,
            "X-Client-Product": "WorkBuddy",
            "X-Client-Version": "5.13.1",
            "X-Client-Platform": "windows",
            "Accept-Language": "zh",
        },
    )
    with urllib.request.urlopen(req, timeout=15.0) as resp:
        return json.loads(resp.read().decode("utf-8", "replace"))


def _get_json(url: str, token: str) -> dict:
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {token}", "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=15.0) as resp:
        return json.loads(resp.read().decode("utf-8", "replace"))


def _workbuddy() -> dict:
    import base64

    key = _env("WORKBUDDY_API_KEY").strip()
    if not key:
        return {"ok": False, "error": "未配置 WORKBUDDY_API_KEY"}
    uid = ""
    try:
        p = key.split(".")[1]
        p += "=" * (-len(p) % 4)
        uid = str(json.loads(base64.urlsafe_b64decode(p)).get("sub") or "")
    except Exception:
        uid = ""
    try:
        raw = _post_json("https://www.workbuddy.cn/billing/meter/get-user-resource-summary", key, uid, {},
                         ua="axios/1.16.1")
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": f"{type(e).__name__}: {e}"}
    if raw.get("code") not in (0, "0", None):
        return {"ok": False, "error": f"code={raw.get('code')} {raw.get('msg', '')}"}
    d = raw.get("data") or {}

    def f(v) -> float:
        try:
            return float(str(v).replace(",", ""))
        except Exception:
            return 0.0

    groups = []
    tot = used = remain = 0.0
    for g in d.get("CreditGroups") or []:
        t = f(g.get("CycleTotalCapacity")); r = f(g.get("CycleRemainCapacity")); u = f(g.get("CycleUsedCapacity"))
        tot += t; remain += r; used += u
        groups.append({"kind": g.get("Kind") or "", "name": g.get("Name") or g.get("Kind") or "", "total": round(t, 2), "remain": round(r, 2), "used": round(u, 2)})
    return {
        "ok": True,
        "remain": round(f(d.get("TotalCredits")), 2),
        "total": round(tot, 2),
        "used": round(used, 2),
        "groups": groups,
        "plan": d.get("SubscriptionPackageName") or "",
    }


def _deepseek() -> dict:
    key = _env("DEEPSEEK_API_KEY").strip()
    if not key:
        return {"ok": False, "error": "未配置 DEEPSEEK_API_KEY"}
    try:
        raw = _get_json("https://api.deepseek.com/user/balance", key)
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": f"{type(e).__name__}: {e}"}
    infos = raw.get("balance_infos") or []
    if not infos:
        return {"ok": False, "error": "余额接口没有返回 balance_infos"}
    b = infos[0]
    return {
        "ok": True,
        "currency": b.get("currency") or "CNY",
        "total": float(b.get("total_balance") or 0),
        "granted": float(b.get("granted_balance") or 0),
        "topped_up": float(b.get("topped_up_balance") or 0),
        "available": bool(raw.get("is_available")),
    }


def _codex() -> dict:
    """Codex 用量：首选 Hermes 官方用量接口（同 /usage 面板同源，按账号只读）。

    账号的周额度已用尽（池条目 exhausted/冷却）时，Hermes 的 fetch_account_usage 会拒绝再查
    （UsageCredentialUnavailable）。这时仍用同一份凭据直读同一个官方用量端点
    GET backend-api/wham/usage，只把里边的 used_percent / reset_at / plan 报出来；
    不刷新令牌、不换账号、不兑换重置、不调用模型。
    """
    last_err = ""
    try:
        from agent.account_usage import fetch_account_usage  # type: ignore
    except Exception as e:  # noqa: BLE001
        fetch_account_usage = None
        last_err = f"无法加载 Hermes 用量模块: {e}"
    if fetch_account_usage is not None:
        box = []
        try:
            snap = fetch_account_usage("openai-codex", read_only=True, on_error=lambda e: box.append(e))
            if snap is None:
                snap = fetch_account_usage("openai-codex", on_error=lambda e: box.append(e))
        except Exception as e:  # noqa: BLE001
            snap = None
            box.append(e)
        if snap is not None:
            return _codex_snap(snap)
        last_err = "; ".join(f"{type(e).__name__}: {e}" for e in box[-1:]) or "没有可用的 Codex 登录"
    # 回退：直接读同一官方用量端点（只读 GET），凭据来自 Hermes 自己的登录存储
    try:
        direct = _codex_direct()
        if direct is not None:
            return direct
    except Exception as e:  # noqa: BLE001
        last_err = (last_err + "；" if last_err else "") + f"{type(e).__name__}: {e}"
    return {"ok": False, "error": last_err or "没有可用的 Codex 登录"}


def _codex_snap(snap) -> dict:
    wins = []
    for w in snap.windows or ():
        wins.append({
            "label": w.label,
            "used_percent": float(w.used_percent) if w.used_percent is not None else None,
            "reset_at": w.reset_at.isoformat() if getattr(w, "reset_at", None) else "",
        })
    return {"ok": True, "plan": snap.plan or "", "windows": wins, "details": list(snap.details or ())}


def _codex_direct() -> dict | None:
    """用 Hermes credential_pool 里 openai-codex 的同一条凭据只读查询官方 usage 端点。"""
    import base64
    import urllib.request
    from datetime import datetime as _dt

    home = _hermes_home()
    entry = None
    try:
        a = json.loads((home / "auth.json").read_text(encoding="utf-8"))
        rows = ((a.get("credential_pool") or {}).get("openai-codex")) or []
        if rows:
            entry = rows[0]
    except Exception:  # noqa: BLE001
        entry = None
    if not entry:
        return None
    token = str(entry.get("access_token") or "").strip()
    if not token:
        return None
    base = str(entry.get("base_url") or "https://chatgpt.com/backend-api/codex").rstrip("/")
    norm = base[:-6] if base.endswith("/codex") else base
    prefix = norm + ("/wham" if "/backend-api" in norm else "/api/codex")
    url = prefix + "/usage"
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/json", "User-Agent": "codex-cli"}
    try:
        from agent.codex_headers import codex_account_headers  # type: ignore

        headers.update(codex_account_headers(token))
    except Exception:  # noqa: BLE001
        pass
    try:
        import base64 as _b64
        p = token.split(".")[1]
        p += "=" * (-len(p) % 4)
        claims = json.loads(_b64.urlsafe_b64decode(p))
        acct = (claims.get("https://api.openai.com/auth") or {}).get("chatgpt_account_id")
        if acct:
            headers["ChatGPT-Account-ID"] = acct
    except Exception:  # noqa: BLE001
        pass
    req = urllib.request.Request(url, headers=headers, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=15.0) as resp:
            payload = json.loads(resp.read().decode("utf-8", "replace"))
    except urllib.error.HTTPError as he:
        body = ""
        try:
            body = he.read(200).decode("utf-8", "replace")
        except Exception:  # noqa: BLE001
            pass
        return {"ok": False, "error": f"用量接口 HTTP {he.code} {body[:120]}"}
    rl = payload.get("rate_limit") or {}
    wins = []
    for key, fallback in (("primary_window", "Primary"), ("secondary_window", "Secondary")):
        w = rl.get(key) or {}
        if not isinstance(w, dict) or "used_percent" not in w:
            continue
        secs = w.get("limit_window_seconds")
        label = fallback
        try:
            s = int(secs)
            if s == 604800:
                label = "Weekly"
            elif s == 18000:
                label = "Session"
        except Exception:  # noqa: BLE001
            pass
        reset = w.get("reset_at")
        reset_iso = ""
        if reset is not None:
            try:
                reset_iso = _dt.fromtimestamp(float(reset), tz=timezone.utc).isoformat()
            except Exception:  # noqa: BLE001
                reset_iso = ""
        wins.append({"label": label, "used_percent": float(w.get("used_percent") or 0), "reset_at": reset_iso})
    if not wins:
        return {"ok": False, "error": "用量接口没有返回限额窗口"}
    plan = str(payload.get("plan_type") or entry.get("plan_type") or "Prolite")
    plan = plan[:1].upper() + plan[1:]
    return {"ok": True, "plan": plan, "windows": wins, "details": []}


def fetch_balances(force: bool = False) -> dict:
    now = time.time()
    if not force and _CACHE["data"] and now - _CACHE["at"] < _TTL:
        return _CACHE["data"]
    out = {
        "ok": True,
        "fetched_at": datetime.now(CN_TZ).isoformat(timespec="seconds"),
        "workbuddy": _workbuddy(),
        "deepseek": _deepseek(),
        "codex": _codex(),
    }
    _CACHE["at"] = now
    _CACHE["data"] = out
    return out
