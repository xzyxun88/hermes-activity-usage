# -*- coding: utf-8 -*-
"""后端自检：不联网、不读取真实账号；只验证本插件自带后端的路由、统计与“未配置”表现。"""
import importlib.util
import os
import sqlite3
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[2]
DASH = ROOT / "dashboard"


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


class FakeSecrets:
    def __init__(self, values=None):
        self.values = dict(values or {})

    def get(self, name):
        return self.values.get(name)


class FakeModels:
    def __init__(self, snap=None):
        self.snap = snap
        self.calls = []

    def account_usage(self, provider):
        self.calls.append(provider)
        return self.snap


class FakeDashboard:
    """模拟 Hermes 交给 DashboardBackend.build_router 的 DashboardServices。"""

    def __init__(self, secrets=None, models=None):
        self.services = SimpleNamespace(secrets=FakeSecrets(secrets), models=models or FakeModels())


def main():
    api = load("h00_plugin_api_test", DASH / "plugin_api.py")
    assert hasattr(api, "dashboard_backend") and not hasattr(api, "router"), "应只导出 dashboard_backend"
    fake_dash = FakeDashboard()
    router = api.dashboard_backend.build_router(fake_dash)
    paths = {getattr(r, "path", "") for r in router.routes}
    for want in ("/usage", "/daily", "/balances"):
        assert want in paths, f"missing route {want}: {sorted(paths)}"
    assert "/oneshot" not in paths and "/models" not in paths and "/credits" not in paths, sorted(paths)
    print("PASS routes: 仅导出 dashboard_backend，提供 /usage /daily /balances（不直连模型）")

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

        # /usage、/daily、/balances 路由通过 TestClient 实测（无密钥、无网络）
        try:
            from fastapi import FastAPI
            from fastapi.testclient import TestClient
            app = FastAPI(); app.include_router(router)
            c = TestClient(app)
            j = c.get("/usage?refresh=1").json()
            # fetched_at 精确到秒，两次取数跨秒时会不同；比较除时间戳外的全部内容
            assert {**j, "fetched_at": ""} == {**u, "fetched_at": ""}, (j, u)
            j = c.get("/daily?refresh=1").json()
            assert {**j, "fetched_at": ""} == {**d, "fetched_at": ""}, (j, d)
            b = c.get("/balances?refresh=1").json()
            assert b["ok"] is True and all(b[k]["ok"] is False for k in ("workbuddy", "deepseek", "codex")), b
            print("PASS 路由 /usage /daily /balances 通过 TestClient 实测")
        except ImportError as exc:
            print("SKIP TestClient:", exc)

        bal = load("h00_balances_test", DASH / "balances.py")
        # 1) 未配置任何凭据：明确返回 ok=false 与变量名，不泄露任何密钥
        out = bal.fetch_balances(secrets=lambda _n: None, account_usage=None)
        assert out["ok"] is True, out
        wb, ds, cx = out["workbuddy"], out["deepseek"], out["codex"]
        assert wb["ok"] is False and "WORKBUDDY_API_KEY" in wb["error"], wb
        assert ds["ok"] is False and "DEEPSEEK_API_KEY" in ds["error"], ds
        assert cx["ok"] is False, cx
        print("PASS balances: 未配置凭据时明确返回 ok=false 与变量名，不泄露任何密钥")

        # 2) 凭据由调用方（Hermes Services）注入；离线桩验证三家解析与 Codex 窗口转换
        seen = {}

        def fake_post(url, token, uid, body, *, ua):
            seen["wb"] = (url, token, uid, ua)
            return {"code": 0, "data": {"TotalCredits": "88.5", "SubscriptionPackageName": "Pro",
                    "CreditGroups": [{"Kind": "free", "Name": "Free", "CycleTotalCapacity": "100",
                                      "CycleRemainCapacity": "88.5", "CycleUsedCapacity": "11.5"}]}}

        def fake_get(url, token):
            seen["ds"] = (url, token)
            return {"is_available": True, "balance_infos": [{"currency": "CNY", "total_balance": "12.34",
                    "granted_balance": "0", "topped_up_balance": "12.34"}]}

        bal._post_json = fake_post
        bal._get_json = fake_get
        snap = SimpleNamespace(plan="Plus", details=("ok",), windows=(
            SimpleNamespace(label="Weekly", used_percent=25.0, reset_at=1790000000),
            SimpleNamespace(label="Session", used_percent=None, reset_at=None),
        ))
        models = FakeModels(snap)
        secrets = {"WORKBUDDY_API_KEY": "wb-secret-value", "DEEPSEEK_API_KEY": "ds-secret-value"}
        out = bal.fetch_balances(force=True, secrets=lambda n: secrets.get(n),
                                 account_usage=lambda provider: models.account_usage(provider))
        assert models.calls == ["openai-codex"], models.calls
        assert out["workbuddy"]["ok"] and out["workbuddy"]["remain"] == 88.5 and out["workbuddy"]["plan"] == "Pro", out
        assert out["deepseek"]["ok"] and out["deepseek"]["total"] == 12.34, out
        assert out["codex"]["ok"] and out["codex"]["plan"] == "Plus" and out["codex"]["windows"][0]["label"] == "Weekly", out
        assert out["codex"]["windows"][0]["reset_at"].startswith("2026-"), out["codex"]["windows"][0]
        assert out["codex"]["windows"][1]["used_percent"] is None, out["codex"]["windows"][1]
        assert seen["wb"][1] == "wb-secret-value" and seen["ds"][1] == "ds-secret-value"
        assert "wb-secret-value" not in str(out) and "ds-secret-value" not in str(out)
        print("PASS balances: 凭据仅由 Hermes Services 注入，三家解析正确、Codex 走公开 account_usage")

        # 3) Codex 未登录 / 接口异常：优雅降级，不抛到路由外
        out2 = bal.fetch_balances(secrets=lambda _n: None, account_usage=lambda _p: None)
        assert out2["codex"]["ok"] is False and "Codex" in out2["codex"]["error"], out2["codex"]

        def boom(_p):
            raise RuntimeError("not signed in")
        out3 = bal.fetch_balances(secrets=lambda _n: None, account_usage=boom)
        assert out3["codex"]["ok"] is False and "not signed in" in out3["codex"]["error"], out3["codex"]
        print("PASS balances: Codex 未登录/异常时优雅降级")
    print("ALL BACKEND TESTS PASSED")


if __name__ == "__main__":
    main()
