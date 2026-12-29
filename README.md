# 00 Activity & Usage (`h00-activity-usage`)

<p align="center">
  <img src="docs/screenshot.png" width="330" alt="00 Activity & Usage: current-chat activity list on top, quota meters and token usage below">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/platform-Windows%2010%2F11-3D9AE8" alt="Windows 10/11">
  <img src="https://img.shields.io/badge/Hermes-Desktop%20%2B%20SDK%20Plugin-7c8cf8" alt="Hermes Desktop Plugin">
  <a href="https://github.com/xzyxun88/hermes-activity-usage/releases/latest"><img src="https://img.shields.io/github/v/release/xzyxun88/hermes-activity-usage?label=release&color=39b37a" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-yellow" alt="MIT License"></a>
</p>

**A right-sidebar plugin for Hermes on Windows.** One panel, one tab named `00活动与用量`, combining:

- **Activity (top):** the current chat is summarized by your own configured model into 3–5 (max 6) items in progress / done / waiting on you. Open an item for a timeline; edit text, mark done, reopen, add or delete manually.
- **Usage & quotas (bottom):** three optional quota meters — GPT/Codex weekly remaining usage, DeepSeek official API balance, WorkBuddy credits — plus local token usage (daily / weekly / cumulative charts, per-model and per-profile breakdowns) and a per-day Flash cost estimate for today.

> **Not a standalone app.** It installs into Hermes (Windows 10/11; developed and tested on Windows 11). macOS/Linux are untested. MIT licensed.
>
> Screenshots use fabricated demo data ([docs/demo](docs/demo)); no real account or conversation is shown.

## Contents

- [What it does](#what-it-does)
- [Install](#install)
- [How to use](#how-to-use)
- [Updates & hot reload](#updates--hot-reload)
- [Credentials & quotas](#credentials--quotas)
- [Network calls, local reads & privacy](#network-calls-local-reads--privacy)
- [FAQ](#faq)
- [Repository layout & development](#repository-layout--development)
- [中文说明](#中文说明)

## What it does

| Feature | Details |
| --- | --- |
| **Current-chat activity list** | Summarizes only the chat you are looking at. Uses your configured model through Hermes `llm.oneshot`; cached per chat so idle polls cost nothing. |
| **Editable items** | Open an item for a condensed summary + chronological progress. `+` adds an item. Edit, complete, reopen, or delete (with confirmation) from the detail view. |
| **Visible refresh feedback** | Refresh button spins with “正在重新整理活动…”, then “活动已更新 · HH:MM:SS” / “活动已是最新 · HH:MM:SS”. Failures keep the previous summary and show the reason. |
| **Safe while the chat is busy** | If the current chat is generating a reply, the plugin keeps showing the last summary and does not compete for the model; it retries later. |
| **Three quota meters** | Fixed order: GPT weekly remaining → DeepSeek official API balance → WorkBuddy credits, with progress bars and reset times. Missing credentials show “未配置 / —”, never errors or someone else's data. |
| **Token usage** | Local real token statistics: hourly/daily bars, weekly and cumulative totals, model distribution, per-profile breakdowns, and today's estimated official-Flash cost details. |
| **Small conveniences** | The sidebar tab cannot be closed accidentally; title/status bar switch `◉ 活动`; `Ctrl+K` command “00活动与用量：打开右侧面板”. |

## Install

**Requirements:** Windows 10/11, Hermes Desktop (v1.1.2 or newer), and a configured model. No separate Node.js/Python runtime is needed for normal use.

### Option A — Hermes Market / CLI (recommended, unified package)

Once the catalog entry is merged:

```bash
hermes plugins install h00-activity-usage --enable
```

Or install directly from GitHub at a pinned commit:

```bash
hermes plugins install xzyxun88/hermes-activity-usage --ref <40-character-commit-sha> --enable
```

Then restart Hermes (or **Rescan** in **Capabilities → Plugins**). Hermes copies `desktop/plugin.js` from the unified package into `desktop-plugins/h00-activity-usage/`. Both halves are opt-in: enable the **Desktop** half for `00 Activity & Usage` in **Capabilities → Plugins** if it is not already on, then open the right sidebar (`Ctrl+J`). The first install may need one full Hermes restart so the Python backend routes are mounted.

### Option B — Release zip (standalone installer for this repo)

1. Download `h00-activity-usage-v0.1.1.zip` from [Releases](https://github.com/xzyxun88/hermes-activity-usage/releases/latest) and unzip anywhere.
2. Double-click **`安装到本机.cmd`** (or run `powershell -ExecutionPolicy Bypass -File .\scripts\install.ps1`). It installs the unified package into `%LOCALAPPDATA%\hermes\plugins\h00-activity-usage\` (root manifest, `__init__.py`, `dashboard/`, `desktop/`), enables it, and mirrors `plugin.js` into `desktop-plugins\` for immediate hot reload. It never touches chats, activity data, token data or credentials.
3. Restart Hermes once on first install; open the right sidebar and pick **00活动与用量**.

Custom Hermes location: add `-HermesHome "<your hermes data dir>"`. Uninstall with `卸载.cmd` (`scripts/uninstall.ps1`) — removes only the plugin files.

## How to use

1. Open the right sidebar (`Ctrl+J` or the top-right toggle) and select **00活动与用量**. If the tab is missing: `Ctrl+K` → “00活动与用量：打开右侧面板”, or `Ctrl+K → Reload desktop plugins`.
2. **Activity:** the first summary takes a few seconds (one model call) and refreshes when new turns arrive. Circle = status; click an item for details; `+` = add; round refresh button = re-summarize now; sliders = filter by status.
3. **Quotas:** hover a meter for reset time / granted vs topped-up details.
4. **Token usage:** switch daily / weekly / cumulative; expand today's Flash estimate for per-chat, per-task, pre/post-compression and top-cost details.

## Updates & hot reload

- Desktop-only changes hot-reload: the installer overwrites `plugin.js` in place and touches it (about 6 s on the test machine). `Ctrl+K → Reload desktop plugins` forces a reload.
- Python backend changes need one Hermes restart.
- With the unified package, Hermes refreshes the Desktop copy on **Rescan**, `hermes plugins update h00-activity-usage`, or a restart.
- The plugin **does not self-update** (Market rule 3). Updates come from a new Release / new catalog SHA pin.

## Credentials & quotas

The plugin ships **no secrets** and **never reads `.env`, `auth.json`, or other tools' login stores directly**. Credentials are supplied by Hermes to the plugin backend.

| Meter | How Hermes supplies it | What you do |
| --- | --- | --- |
| GPT / Codex weekly usage | Public SDK `services.models.account_usage("openai-codex")` (read-only; does not refresh/rotate tokens) | Sign in to `openai-codex` in Hermes |
| DeepSeek official API balance | Hermes-managed plugin secret `DEEPSEEK_API_KEY` (declared in `optional_env`) via `services.secrets.get` | Enter the key in Hermes (plugin settings / `hermes plugins config h00-activity-usage`) |
| WorkBuddy credits | Hermes-managed plugin secret `WORKBUDDY_API_KEY` (declared in `optional_env`) via `services.secrets.get` | Optional; only if you use a WorkBuddy account |

Keys stay on your machine and are only sent to the matching vendor endpoint. If Codex is exhausted or not signed in, the meter degrades to an explanatory message instead of erroring.

## Network calls, local reads & privacy

**Network calls made by the plugin:**

- `GET https://api.deepseek.com/user/balance` — only when `DEEPSEEK_API_KEY` is configured; sends that key as a Bearer token.
- `POST https://www.workbuddy.cn/billing/meter/get-user-resource-summary` — only when `WORKBUDDY_API_KEY` is configured; sends that key as a Bearer token (and the non-secret user id embedded in it as `X-User-Id`).
- Codex usage is fetched by **Hermes itself** through the public SDK; the plugin makes no direct Codex HTTP call.
- Activity summaries use Hermes `host.request('llm.oneshot', …)` — your configured model reads the current chat and the result counts toward your normal model usage.

**Local files read outside the plugin's own data** (disclosed per Market rule 13):

- `%LOCALAPPDATA%\hermes\state.db` (and each profile's `state.db`): read-only aggregate token / API-call counts.
- `%LOCALAPPDATA%\hermes\logs\agent.log*` (and each profile's `logs\agent.log*`): API-call lines parsed for 14-day token statistics and today's Flash estimate.
- Each profile's `config.yaml`: **only** to read the profile's display name; no credentials or model keys are read from it.
- Plugin state uses Hermes-provided `ctx.storage` for the activity cache.

No telemetry, no author-operated server, and nothing is uploaded except the vendor API calls above. The repository and Release zips contain no chat logs, token history, balances, `.env`, backups or personal paths.

## FAQ

**The sidebar has no `00活动与用量` tab.** Run `Ctrl+K → Reload desktop plugins`; then restart Hermes if needed. Check `hermes plugins list` and enable the Desktop half under **Capabilities → Plugins**. With the unified package, confirm the root `plugin.yaml` and `__init__.py` are installed and the plugin is enabled.

**All three quotas show “—”.** No Codex sign-in, or no optional keys configured. Enter them through Hermes and restart. Unconfigured is not an error.

**Activity keeps spinning / does not refresh.** While the chat is replying, the plugin waits and keeps the previous list. First summarization of a long chat can take tens of seconds. Failures show the reason and keep the old content.

**Does a failure erase previous activity?** No. Empty/failed model results never overwrite the cache; manual items are kept.

**macOS / Linux?** Untested; built against the Windows Desktop plugin surface.

## Repository layout & development

This repository **is** the Hermes plugin package (unified package layout):

```
h00-activity-usage/
├─ plugin.yaml                   # Hermes manifest (SDK, optional_env, requires_auth)
├─ __init__.py                   # from hermes_sdk import Plugin; plugin = Plugin()
├─ desktop/plugin.js             # Desktop Plugin SDK UI (only @hermes/plugin-sdk, react)
├─ dashboard/                    # DashboardBackend: services.secrets / services.models only
│  ├─ manifest.json
│  ├─ plugin_api.py              # exports dashboard_backend = Panel() → /usage /daily /balances
│  ├─ balances.py                # vendor billing + Codex via public account_usage
│  └─ flash_usage.py             # today's Flash estimate helper
├─ tests/                        # jsdom + React UI tests; fake-Services backend tests
├─ scripts/                      # install / uninstall / sync / secret_scan
├─ docs/                         # screenshot + fabricated-data demo
├─ 安装到本机.cmd / 卸载.cmd / 更新并同步.cmd
├─ README.md / CHANGELOG.md / LICENSE / package.json
└─ 备份/                         # local only, git-ignored
```

**Checks** (Node.js + npm; backend tests use `uv` to provide fastapi/httpx temporarily):

```powershell
npm install
npm test
hermes plugins manifest . --check
hermes plugins validate . --require-sdk
```

The plugin is SDK-only on Python (`__init__.py` exports `plugin = hermes_sdk.Plugin()`), and its backend reads secrets/login state only through Hermes `DashboardServices`. With `plugins.isolation: host`, routes run in the plugin host.

**Regenerate the screenshot (fake data):**

```powershell
npx esbuild docs/demo/main.js --bundle --format=iife --alias:@hermes/plugin-sdk=./docs/demo/sdk.js --outfile=docs/demo/bundle.js
# open docs/demo/index.html in Chrome and capture docs/screenshot.png
```

More: [CHANGELOG.md](CHANGELOG.md) · [项目说明.md](项目说明.md) · [Issues](https://github.com/xzyxun88/hermes-activity-usage/issues)

---

## 中文说明

**00活动与用量** 是 **Windows 版 Hermes 桌面端**的右侧栏插件，已在 Hermes v1.1.2 按 **Hermes Market（插件目录）**规范改造为标准统一包：

- **活动**：用你已配置的模型（经 Hermes `llm.oneshot`）把当前对话整理成 3～5 件（最多 6 件）活动，可点开看进展、手动改/完成/重开/添加/删除；对话回复中不抢模型，保留旧内容；刷新有可见反馈。
- **用量与额度**：GPT 周剩余 → DeepSeek 官方 API 余额 → WorkBuddy 积分；本地 Token 统计（每天/每周/累计、模型与各档案明细）和今日官方 Flash 估算。

**安装**

- **Market / 命令行（推荐）**：收录后 `hermes plugins install h00-activity-usage --enable`；或直接从 GitHub 锁定提交：`hermes plugins install xzyxun88/hermes-activity-usage --ref <40位commit SHA> --enable`。重启 Hermes（或 **能力 → 插件 → 重新扫描**），在 **能力 → 插件** 打开桌面端开关，再打开右侧栏（`Ctrl+J`）。
- **Release zip**：下载 `h00-activity-usage-v0.1.1.zip` → 解压 → 双击 `安装到本机.cmd` → 首次安装重开一次 Hermes。卸载用 `卸载.cmd`，只删插件文件，不动对话与数据。

**凭据（插件不读 `.env`、不读 `auth.json`）**

| 额度 | 来源 |
| --- | --- |
| GPT / Codex 周额度 | 由 Hermes 公开 SDK `services.models.account_usage("openai-codex")` 只读提供（不刷新令牌）；在 Hermes 登录 Codex 即可 |
| DeepSeek 官方余额 | Hermes 托管的插件密钥 `DEEPSEEK_API_KEY`，经 `services.secrets.get` 读取 |
| WorkBuddy 积分 | Hermes 托管的插件密钥 `WORKBUDDY_API_KEY`，经 `services.secrets.get` 读取（可选） |

在 Hermes 的插件设置（或 `hermes plugins config h00-activity-usage`）里填写可选密钥；不填就显示「未配置 / —」。

**外部请求与本机读取（按 Market 规则 13 披露）**

- 仅当配置了对应密钥时才请求 `api.deepseek.com/user/balance`（GET）与 `www.workbuddy.cn/billing/meter/get-user-resource-summary`（POST），密钥只发给对应厂商；Codex 由 Hermes 自行请求，插件不直连。
- 只读本机 Hermes 的 `state.db`、`logs/agent.log*` 生成本地统计；读取各档案 `config.yaml` 仅用于显示档案名称，不读其中任何密钥。活动缓存放在 Hermes 的 `ctx.storage`。
- 活动整理经 Hermes `llm.oneshot` 用你自己的模型，会计入你的正常用量。无遥测、无作者服务器。

**目录结构**：仓库根即插件包（`plugin.yaml`、`__init__.py`、`desktop/plugin.js`、`dashboard/{manifest.json,plugin_api.py,balances.py,flash_usage.py}`）。自检：`npm test`、`hermes plugins manifest . --check`、`hermes plugins validate . --require-sdk`（均需通过）。

更详细的安装/使用/排障见 [项目说明.md](项目说明.md)，更新记录见 [CHANGELOG.md](CHANGELOG.md)。

## License

[MIT](LICENSE) © xzyxun88
