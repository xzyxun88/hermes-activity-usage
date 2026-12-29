"""00活动与用量 — Hermes 插件入口（h00-activity-usage）。

本插件不注册工具/钩子，只提供两部分公开入口：
- `desktop/plugin.js`：Hermes 桌面端右侧栏界面（Desktop Plugin SDK）；
- `dashboard/manifest.json` + `dashboard/plugin_api.py`：只读后端路由（DashboardBackend）。

Python 侧只用 Hermes 公开 SDK 声明（`hermes_sdk.Plugin()`），不导入任何内部模块。
"""

from hermes_sdk import Plugin

__version__ = "0.1.1"

plugin = Plugin()
