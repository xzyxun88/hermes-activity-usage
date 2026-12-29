# -*- coding: utf-8 -*-
"""后端自检：不联网、不读取真实账号；只验证本插件自带后端的路由、统计与“未配置”表现。"""
import importlib.util
import os
import sqlite3
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DASH = ROOT / "源文件" / "后端" / "dashboard"


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


def make_home(tmp):
    home = Path(tmp)
    (home / "plugins").mkdir()
    (home / "logs").mkdir()
    db = home / "state.db"
    con = sqlite3.connect(db)
    con.executescript("""
      create table sessions(api_call_count integer, input_tokens integer, output_tokens integer,
        cache_read_tokens integer, reasoning_tokens integer);
      create table session_model_usage(model text, api_call_count integer, input_tokens integer, output_tokens integer);
      insert into sessions values(2, 1200, 300, 200, 40);
      insert into session_model_usage values('deepseek-v4.1-flash', 2, 1200, 300);
    """)
    con.commit(); con.close()
    log = """2026-12-28 17:00:00,123 INFO agent: API call #1: model=deepseek-v4.1-flash provider=custom in=1200 out=300 total=1500 cache=200/500
2026-12-28 17:01:00,456 INFO agent: not an api line
"""
    (home / "logs" / "agent.log").write_text(log, encoding="utf-8")
    return home


def main():
    api = load("h00_plugin_api_test", DASH / "plugin_api.py")
    paths = {getattr(r, "path", "") for r in api.router.routes}
    for want in ("/models", "/credits", "/usage", "/daily", "/balances", "/oneshot"):
        assert want in paths, f"missing route {want}: {sorted(paths)}"
    with tempfile.TemporaryDirectory(prefix="h00-test-") as tmp:
        home = make_home(tmp)
        api._hermes_home = lambda: home

        u = api.fetch_usage(force=True)
        assert u["ok"] and len(u["agents"]) == 1, u
        a = u["agents"][0]
        assert (a["sessions"], a["calls"], a["input"], a["output"], a["cache_read"], a["reasoning"]) == (1, 2, 1200, 300, 200, 40), a
        assert a["models"] and a["models"][0]["model"] == "deepseek-v4.1-flash", a
        print("PASS fetch_usage: 会话/调用/token 从临时 state.db 正确汇总，不读真实数据")

        d = api.fetch_daily(force=True)
        assert d["ok"] and d["totals"]["in"] == 1200 and d["totals"]["out"] == 300 and d["totals"]["cache"] == 200 and d["totals"]["calls"] == 1, d
        assert d["model_providers"] == [{"model": "deepseek-v4.1-flash", "provider": "custom", "total": 1500}], d["model_providers"]
        print("PASS fetch_daily: agent.log 14 天统计按行解析并汇总")

        # /usage 与 /daily 路由走各自函数并可直接返回 JSON
        try:
            from fastapi import FastAPI
            from fastapi.testclient import TestClient
            app = FastAPI(); app.include_router(api.router)
            c = TestClient(app)
            j = c.get("/usage?refresh=1").json()
            # fetched_at 精确到秒，两次取数跨秒时会不同；比较除时间戳外的全部内容
            assert {**j, "fetched_at": ""} == {**u, "fetched_at": ""}, (j, u)
            j = c.get("/daily?refresh=1").json()
            assert {**j, "fetched_at": ""} == {**d, "fetched_at": ""}, (j, d)
            print("PASS 路由 /usage /daily 通过 TestClient 实测")
        except ImportError as exc:
            print("SKIP TestClient:", exc)

        bal = load("h00_balances_test", DASH / "balances.py")
        old_env = {k: os.environ.get(k) for k in ("H00_HERMES_HOME", "WORKBUDDY_API_KEY", "DEEPSEEK_API_KEY")}
        try:
            os.environ["H00_HERMES_HOME"] = str(home)
            os.environ.pop("WORKBUDDY_API_KEY", None); os.environ.pop("DEEPSEEK_API_KEY", None)
            bal._codex = lambda: {"ok": False, "error": "未配置 Codex 登录"}
            out = bal.fetch_balances(force=True)
            assert out["ok"] is True, out
            wb, ds, cx = out["workbuddy"], out["deepseek"], out["codex"]
            assert wb["ok"] is False and "WORKBUDDY_API_KEY" in wb["error"], wb
            assert ds["ok"] is False and "DEEPSEEK_API_KEY" in ds["error"], ds
            assert cx["ok"] is False, cx
            assert "workbuddy" in out and "deepseek" in out and "codex" in out
            # 环境变量指向 profiles/<name> 时仍应回根目录读取 .env
            assert bal._hermes_home() == home
            os.environ["H00_HERMES_HOME"] = str(home / "profiles" / "someone")
            assert bal._hermes_home() == home
            print("PASS balances: 未配置凭据时明确返回 ok=false 与变量名，不泄露任何密钥")
        finally:
            for k, v in old_env.items():
                if v is None: os.environ.pop(k, None)
                else: os.environ[k] = v
    print("ALL BACKEND TESTS PASSED")


if __name__ == "__main__":
    main()
