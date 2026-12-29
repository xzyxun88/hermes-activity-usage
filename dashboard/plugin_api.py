"""00活动与用量 — 只读后端（Market/SDK 合规版）。

接口（均挂在 /api/plugins/h00-activity-usage/ 下）：
  GET /usage     各 Hermes 档案的 token / API 调用统计（只读 state.db）
  GET /daily     由 agent.log 汇总最近 14 天用量（含今日 Flash 估算明细）
  GET /balances  三份额度：WorkBuddy 积分 / DeepSeek 余额 / Codex 周额度

合规约定：
- 入口导出 `dashboard_backend`（DashboardBackend.build_router），凭据与登录态只经
  Hermes 的 Services：`services.secrets.get(...)` 与 `services.models.account_usage(...)`。
- 不读 .env / auth.json / 其他登录存储，不刷新或轮换 OAuth 令牌，不把密钥交给前端。
- /usage 与 /daily 只读本机 Hermes 自身的 state.db 与 agent.log（已在 README 披露）。
"""

from __future__ import annotations

import os
import re
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import APIRouter

CN_TZ = timezone(timedelta(hours=8))


def _hermes_home() -> Path:
    """返回 Hermes 数据根目录（跨档案汇总用）。

    优先测试/便携覆盖 H00_HERMES_HOME、HERMES_HOME；否则由插件安装位置推断
    <root>/plugins/<id>/dashboard/plugin_api.py 或 <root>/profiles/<name>/plugins/<id>/...，
    最后退回 %LOCALAPPDATA%\\hermes。不导入任何 Hermes 内部模块。
    """
    for var in ("H00_HERMES_HOME", "HERMES_HOME"):
        raw = os.environ.get(var)
        if raw:
            root = Path(raw)
            return root.parent.parent if root.parent.name == "profiles" else root
    try:
        here = Path(__file__).resolve()
        plugins_dir = here.parents[1].parent
        if plugins_dir.name == "plugins":
            home = plugins_dir.parent
            if home.parent.name == "profiles":
                home = home.parent.parent
            if home.is_dir():
                return home
    except Exception:  # noqa: BLE001
        pass
    return Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "hermes"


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
    try:
        import importlib.util
        spec = importlib.util.spec_from_file_location("h00_flash_usage", Path(__file__).with_name("flash_usage.py"))
        m = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(m)
        out["flash"] = m.collect(_log_files(home), today)
    except Exception:
        out["flash"] = {"error": True}
    _daily_cache["at"] = now_ts
    _daily_cache["data"] = out
    return out


# ─────────────────────────── 路由（DashboardBackend） ───────────────────────────


def _load_balances_module():
    import importlib.util

    bp = Path(__file__).resolve().parent / "balances.py"
    spec = importlib.util.spec_from_file_location("h00_balances", bp)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class Panel:
    """导出给 Hermes 的 dashboard 后端：build_router 接收请求档案自己的 Services。"""

    def build_router(self, services) -> APIRouter:
        routes = APIRouter()

        def _svc():
            return services.services

        @routes.get("/usage")
        def usage_route(refresh: int = 0):
            try:
                return fetch_usage(force=bool(refresh))
            except Exception as exc:  # noqa: BLE001
                return {"ok": False, "error": f"{type(exc).__name__}: {exc}"}

        @routes.get("/daily")
        def daily_route(refresh: int = 0):
            try:
                return fetch_daily(force=bool(refresh))
            except Exception as exc:  # noqa: BLE001
                return {"ok": False, "error": f"{type(exc).__name__}: {exc}"}

        @routes.get("/balances")
        def balances_route(refresh: int = 0):
            try:
                svc = _svc()
                return _load_balances_module().fetch_balances(
                    force=bool(refresh),
                    secrets=lambda name: svc.secrets.get(name),
                    account_usage=lambda provider: svc.models.account_usage(provider),
                )
            except Exception as exc:  # noqa: BLE001
                return {"ok": False, "error": f"{type(exc).__name__}: {exc}"}

        return routes


dashboard_backend = Panel()
