"""00活动与用量 — 三份额度只读查询（Market/SDK 合规版）。

- WorkBuddy 剩余积分：读取声明过的 WORKBUDDY_API_KEY（经 Hermes Services.secrets），调用 WorkBuddy 官方账单接口。
- DeepSeek 官方 API 余额：读取声明过的 DEEPSEEK_API_KEY，调用 DeepSeek 官方余额接口。
- OpenAI Codex 周额度：通过 Hermes 公开的 `services.models.account_usage("openai-codex")` 读取
  （不读 auth.json，不刷新/轮换令牌，不接触任何登录对象）。

凭据只在进程内用于向对应厂商官方接口发起请求，不记录、不返回、不落盘。
"""

from __future__ import annotations

import base64
import json
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

CN_TZ = timezone(timedelta(hours=8))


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
    req = urllib.request.Request(
        url, headers={"Authorization": f"Bearer {token}", "Accept": "application/json"}
    )
    with urllib.request.urlopen(req, timeout=15.0) as resp:
        return json.loads(resp.read().decode("utf-8", "replace"))


def _workbuddy(secret: str) -> dict:
    key = (secret or "").strip()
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
        raw = _post_json(
            "https://www.workbuddy.cn/billing/meter/get-user-resource-summary",
            key,
            uid,
            {},
            ua="axios/1.16.1",
        )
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
    tot = used = 0.0
    for g in d.get("CreditGroups") or []:
        t = f(g.get("CycleTotalCapacity"))
        r = f(g.get("CycleRemainCapacity"))
        u = f(g.get("CycleUsedCapacity"))
        tot += t
        used += u
        groups.append(
            {
                "kind": g.get("Kind") or "",
                "name": g.get("Name") or g.get("Kind") or "",
                "total": round(t, 2),
                "remain": round(r, 2),
                "used": round(u, 2),
            }
        )
    return {
        "ok": True,
        "remain": round(f(d.get("TotalCredits")), 2),
        "total": round(tot, 2),
        "used": round(used, 2),
        "groups": groups,
        "plan": d.get("SubscriptionPackageName") or "",
    }


def _deepseek(secret: str) -> dict:
    key = (secret or "").strip()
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


def _field(obj, name: str, default=None):
    if isinstance(obj, dict):
        return obj.get(name, default)
    return getattr(obj, name, default)


def _reset_iso(value) -> str:
    if value is None or value == "":
        return ""
    if isinstance(value, datetime):
        return value.isoformat()
    try:
        return datetime.fromtimestamp(float(value), tz=timezone.utc).isoformat()
    except Exception:
        return str(value)


def _codex(account_usage) -> dict:
    """Codex 周额度：只走 Hermes 公开 SDK 的 models.account_usage（只读，不刷新令牌）。"""
    if account_usage is None:
        return {"ok": False, "error": "Hermes 未提供 models.account_usage 接口"}
    try:
        snap = account_usage("openai-codex")
    except Exception as e:  # noqa: BLE001
        msg = str(e) or type(e).__name__
        return {"ok": False, "error": msg[:300]}
    if snap is None:
        return {"ok": False, "error": "没有可用的 Codex 登录（在 Hermes 里登录 openai-codex 后刷新）"}
    wins = []
    for w in _field(snap, "windows", ()) or ():
        used = _field(w, "used_percent", None)
        wins.append(
            {
                "label": _field(w, "label", "") or "",
                "used_percent": float(used) if used is not None else None,
                "reset_at": _reset_iso(_field(w, "reset_at", None)),
            }
        )
    return {
        "ok": True,
        "plan": _field(snap, "plan", "") or "",
        "windows": wins,
        "details": list(_field(snap, "details", ()) or ()),
    }


def fetch_balances(force: bool = False, *, secrets=None, account_usage=None) -> dict:  # noqa: ARG001
    """三份额度汇总。`secrets(name)->str|None`、`account_usage(provider)` 由 DashboardBackend 注入。"""
    read = secrets if callable(secrets) else (lambda _name: "")
    return {
        "ok": True,
        "fetched_at": datetime.now(CN_TZ).isoformat(timespec="seconds"),
        "workbuddy": _workbuddy(read("WORKBUDDY_API_KEY") or ""),
        "deepseek": _deepseek(read("DEEPSEEK_API_KEY") or ""),
        "codex": _codex(account_usage),
    }
