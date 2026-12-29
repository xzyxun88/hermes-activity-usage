# 00活动与用量

<p align="center">
  <img src="docs/screenshot.png" width="330" alt="00活动与用量：上半部是当前对话的活动，下半部是三份额度和 Token 消耗">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/platform-Windows%2010%2F11-3D9AE8" alt="Windows 10/11">
  <img src="https://img.shields.io/badge/Hermes-Desktop%20Plugin-7c8cf8" alt="Hermes Desktop Plugin">
  <a href="https://github.com/xzyxun88/hermes-activity-usage/releases/latest"><img src="https://img.shields.io/github/v/release/xzyxun88/hermes-activity-usage?label=release&color=39b37a" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-yellow" alt="MIT License"></a>
</p>

**一个给 Windows 版 Hermes 桌面端用的右侧栏插件。** 它把三件事放进同一个标签页「00活动与用量」：

- **上半部 · 活动**：自动把当前对话整理成 3～5 件正在推进的事情（进行中 / 已完成 / 需要你决定），点开能看每件事的进展和原文；也可以手动改文字、标完成、重开、添加。
- **下半部 · 用量**：GPT 周剩余用量、DeepSeek 官方 API 余额、WorkBuddy 剩余积分三份额度，加上本地 Token 消耗、模型/智能体明细和最近 14 天柱状图。

> **它不是独立软件**，不用单独启动，也没有 `.exe` 安装向导。你需要先有 **Windows 上的 Hermes 桌面端**，再把这个插件装进 Hermes 的右侧栏。
> 适用系统：**Windows 10 / 11**（在 Windows 11 + Hermes 桌面端实测；macOS / Linux 未实测）。许可证 MIT，可自由使用、修改、再分发。

> 截图里的对话、数字和额度都是演示用的假数据（见 [docs/demo](docs/demo)），不来自任何真实账号。

## 目录

- [它能做什么](#它能做什么)
- [安装（Windows）](#安装windows)
- [怎么用](#怎么用)
- [更新与热重载](#更新与热重载)
- [三份额度怎么来](#三份额度怎么来)
- [隐私与数据](#隐私与数据)
- [常见问题](#常见问题)
- [仓库结构与开发](#仓库结构与开发)
- [更多文档](#更多文档)

## 它能做什么

| 功能 | 说明 |
| --- | --- |
| **当前对话的活动清单** | 只针对正在看的这个对话，不混入其他对话或整个智能体。由你已配置的模型整理成 3～5 件、最多 6 件活动，分「进行中 / 已完成」（可按状态筛选）。 |
| **每条活动能点开、能改** | 点开看概括和按时间排列的进展；左上角 `+` 添加活动；在活动详情里改文字、标完成、重开、删除（删除需二次确认）。 |
| **自动刷新 + 看得见的反馈** | 有新的对话轮次才重新整理，避免白花 Token。点「重新整理活动」后按钮转动并显示「正在重新整理活动…」，结束后显示「活动已更新 · 时:分:秒」或「活动已是最新 · 时:分:秒」；失败显示「这次整理没成功：原因（已保留原内容）」。 |
| **模型被占用时不报错** | 当前对话正在回复时不会抢模型，继续显示上次整理好的活动，并提示「对话正在回复，结束后会自动更新活动」；带会话的整理失败会退一步用备用方式再试一次，两次都失败才保留旧内容并提示，并按退避重试。 |
| **三份额度** | 从上到下固定为 **GPT 周剩余用量 → DeepSeek 官方 API 余额 → WorkBuddy 剩余积分**，带进度条和重置时间；未配置时显示「— / 未配置」，不报错、不拿别人数据凑数。 |
| **Token 消耗** | 本地会话的真实 Token 统计：每天 / 每周 / 累计柱状图，模型分布与各智能体明细；点「Token 消耗」右侧刷新按钮会显示「正在刷新用量与余额…」→「✓ 已刷新 时:分:秒 · 用时 x.x 秒」，下方「统计于」同步更新。 |
| **不碍事的小细节** | 标签不可关闭（避免误点关掉整个面板）；右栏标题栏/状态栏有「◉ 活动」开关；`Ctrl+K` 里可搜「00活动与用量」一键打开。 |

## 安装（Windows）

**环境要求**

- Windows 10 / 11
- 已安装并登录 **Hermes 桌面端**（Windows 版）。默认数据目录是 `%LOCALAPPDATA%\hermes`
- 不需要单独安装 Node.js、Python 或任何运行库（仓库里的测试/开发脚本才需要 Node.js）

**一步一步装**

1. 打开 [Releases 页面](https://github.com/xzyxun88/hermes-activity-usage/releases/latest)，在最新版本的 **Assets** 里下载 `h00-activity-usage-v*.zip`。
2. 把 zip **解压到任意位置**（不用解压到 Hermes 目录，桌面、下载文件夹都行）。
3. 双击解压出来的 **`安装到本机.cmd`**。脚本会：
   - 把界面复制到 `desktop-plugins\h00-activity-usage\`；
   - 把只读后台复制到 Hermes 根目录和每个已有档案的 `plugins\h00-activity-usage\`，并调用 `hermes plugins enable h00-activity-usage` 启用；
   - **不动**你的对话、活动原始记录、Token 数据和密钥。
4. 首次安装时 **完全退出并重开 Hermes 一次**（让后台路由挂载）。之后打开右侧栏（点右上角「显示右侧栏」或 `Ctrl+J`），就能看到 **「00活动与用量」** 标签。
5. 如果打开时三份额度短暂显示「未挂载」，点一下「立即刷新」或「重新整理活动」即可。

> 如果双击 `.cmd` 被系统拦下：右键 → 以管理员身份运行不行时，打开 PowerShell 进到解压目录执行：
> `powershell -ExecutionPolicy Bypass -File .\scripts\install.ps1`
>
> Hermes 不在默认目录时：`.\scripts\install.ps1 -HermesHome "你的 Hermes 数据目录"`

**从源码安装**：`git clone https://github.com/xzyxun88/hermes-activity-usage.git` → 进目录双击 `安装到本机.cmd`。

**卸载**：双击 **`卸载.cmd`**（或 `scripts/uninstall.ps1`）。只删除本插件安装的程序副本，**不删除**对话、活动记录、Token 数据和密钥。卸载后按 `Ctrl+K → Reload desktop plugins` 或重开 Hermes。

## 怎么用

1. **让右侧栏显示出来**：点 Hermes 右上角「显示右侧栏」，或按 `Ctrl+J`，再点右栏顶部的 **「00活动与用量」**。标签不见了可以按 `Ctrl+K` 搜 `00活动与用量` → 选「00活动与用量：打开右侧面板」。
2. **看活动**：打开任意一个有内容的对话，上半部会自动整理这个对话的活动。第一次整理需要几秒（要走一次模型），之后有新的问答才会重新整理。
   - 左侧圆圈：空心 = 进行中；带对勾 = 已完成。
   - **点一条活动** → 看概括和「进展」时间线；顶部 `←` 返回列表。
   - **左上角 `+`**：添加一条自己的活动。
   - **右上角圆形刷新按钮**：立即重新整理（即使没有新消息也会强制重新归纳）。
   - **右上角滑杆按钮**：按状态筛选（全部 / 进行中 / 需要你处理 / 已完成），菜单底部也有「重新整理活动」。
   - **改文字 / 标完成 / 重开 / 删除**：点进那条活动，在详情底部操作；删除需要再确认一次。
3. **看额度**：下半部从上到下是 GPT 周剩余用量、DeepSeek 官方 API 余额、WorkBuddy 剩余积分，鼠标停在文字上可看充值/赠送、重置时间等明细。
4. **看 Token**：更下面的「Token 消耗」分「每天 / 每周 / 累计总量」三个页签，以及模型分布、各智能体明细。点右侧刷新按钮刷新（会有结果和用时提示）。
5. **第一次用发现哪里不对**：
   - 活动还是空的 → 当前对话可能还没有助手回复；先正常聊一轮，再点刷新。
   - 额度显示「—」→ 看下一节配置，缺凭据属于正常显示。
   - 右下角一直有红色报错 → 截图或把提示文字发到 Issues。

## 更新与热重载

- **只更新界面（`plugin.js`）不需要重启**：安装脚本是原地覆盖文件并刷新修改时间，Hermes 桌面端监听 `desktop-plugins\h00-activity-usage\plugin.js`，实测写入后约 6 秒内自动热重载。
- **升级步骤**：下载新 Release 的 zip → 解压 → 再双击一次 `安装到本机.cmd`。如果这次更新包含后台 Python 改动，重开一次 Hermes（首次安装同样需要）。
- 界面没变化时：`Ctrl+K` → **Reload desktop plugins**（不必重启）。覆盖前安装脚本会先用 `node --check` 检查语法，语法错误不会被写进正在运行的插件；万一遇到加载失败，修好文件后执行一次 Reload 即可。
- 更新记录见 [CHANGELOG.md](CHANGELOG.md)。

## 三份额度怎么来

插件**不包含任何密钥**。三份额度按各自账号情况显示，都可以不配；缺什么就显示「未配置 / —」。

| 额度 | 从哪里读取 | 需要你做什么 |
| --- | --- | --- |
| GPT 周剩余用量 | 本机 Codex / Hermes 已登录的 `auth.json`（`codex` 登录信息） | 已登录即可，不用往 `.env` 里填密钥 |
| DeepSeek 官方 API 余额 | Hermes 根目录 `.env` 里的 `DEEPSEEK_API_KEY` | 把 [.env.example](.env.example) 复制成 `.env`，填这一行 |
| WorkBuddy 剩余积分 | Hermes 根目录 `.env` 里的 `WORKBUDDY_API_KEY` | 用该中转账号时才需要，不用就留空 |

改完 `.env` 后重启一次 Hermes 让后台重新读取。**真实密钥只留在你自己的电脑上**，不要提交、截图或发给别人。

## 隐私与数据

- 插件**没有自己的服务器**，不向作者发送遥测，也不上传任何对话或统计。
- 活动摘要：通过 Hermes 自己的 `llm.oneshot`，用**你已配置的模型**阅读当前对话并归纳；会正常计入你的模型用量。
- 三份额度：用你自己的凭据去 WorkBuddy、DeepSeek、Codex 的官方接口只读查询。
- Token 统计和活动原文：来自本机 Hermes 的数据库与日志，只在本地界面显示。
- 仓库和发布包里**不含**聊天记录、Token 历史、额度余额、`.env`、备份或个人路径。

## 常见问题

**Q：装了之后右侧栏没有「00活动与用量」标签？**
先 `Ctrl+K → Reload desktop plugins`；仍没有就重开 Hermes。检查后台是否启用：`hermes plugins list | findstr h00-activity-usage`。或者到 **设置 → 扩展 → Hermes Market → 插件 → 已安装**，找到显示名 **00活动与用量** 的卡片把开关打开。

**Q：为什么三份额度都是「—」？**
缺对应登录或 `.env` 凭据，按上一节填写后重启 Hermes。未配置不是故障。

**Q：为什么活动一直不更新 / 一直转圈？**
当前对话正在回复时不会去抢模型，会显示旧内容和「对话正在回复…」提示，回复结束后自动补整理。没有新消息时点刷新会显示「活动已是最新」。第一次整理长对话可能要十几秒到几十秒；失败了会显示原因并保留旧内容，稍后自动重试。

**Q：失败会不会把之前整理的活动清掉？**
不会。整理失败或模型返回空内容时只保留上一次缓存，不会写入空结果；手动补充的活动条目也保留。

**Q：改了窗口宽度后图表挤在一起？**
用鼠标拖动上下两部分之间的分隔条可调整列宽，双击恢复默认；窄屏建议把右侧栏宽一点。

**Q：这个能装到 macOS / Linux 的 Hermes 上吗？**
目前只按 Windows 版的桌面插件接口开发和实测，其他系统未测试，不保证可用。

## 仓库结构与开发

```
00活动与用量/
├─ 源文件/
│  ├─ 桌面/plugin.js              # 唯一桌面前端：活动 + 用量合并面板
│  └─ 后端/                      # 插件自己的只读后台（无旧插件依赖）
│     ├─ plugin.yaml / __init__.py
│     └─ dashboard/{manifest.json,index.js,plugin_api.py,balances.py}
├─ tests/                        # UI（jsdom + React）+ 后端自动测试
├─ scripts/                      # install / uninstall / sync / secret_scan
├─ docs/
│  ├─ screenshot.png             # README 界面图（假数据演示）
│  └─ demo/                      # 生成截图用的最小演示环境（假数据）
├─ 安装到本机.cmd / 卸载.cmd / 更新并同步.cmd
├─ 项目说明.md / 规则_换电脑与分享.md / 整理记录.md / CHANGELOG.md
├─ .env.example / .gitignore / LICENSE / package.json
└─ 备份/                         # 仅本机，绝不进 Git
```

**开发自检**（需要 Node.js、npm；后端测试用 `uv` 临时提供 fastapi/httpx）：

```powershell
npm install
npm test
```

- 界面测试：活动合并 / 手动编辑 / 退出保护、只注册一个右栏面板、额度顺序 GPT→DeepSeek→WorkBuddy、只调用自己的接口、失败与空的缓存保护、模型忙时显示旧内容、刷新结果行。
- 后端测试：临时 `state.db` 和 `agent.log` 校验会话/调用/Token/14 天统计；未配置凭据返回「未配置」；路由实测与只读原则。
- 改完并测试通过后，作者用 `更新并同步.cmd` 做密钥/路径扫描、提交推送；带 `-Tag vX.Y.Z` 才会生成 Release 包并发布。

**重新生成 README 截图**（假数据）：

```powershell
npx esbuild docs/demo/main.js --bundle --format=iife --alias:@hermes/plugin-sdk=./docs/demo/sdk.js --outfile=docs/demo/bundle.js
# 然后用 Chrome 打开 docs/demo/index.html 截图覆盖 docs/screenshot.png
```

## 更多文档

- [项目说明.md](项目说明.md) — 更详细的功能、安装与故障排查
- [规则_换电脑与分享.md](规则_换电脑与分享.md) — 换电脑、发给朋友时带什么、不带什么
- [整理记录.md](整理记录.md) — 制作与验收记录
- [CHANGELOG.md](CHANGELOG.md) — 每个版本改了什么
- [Releases](https://github.com/xzyxun88/hermes-activity-usage/releases) — 下载最新安装包
- [Issues](https://github.com/xzyxun88/hermes-activity-usage/issues) — 反馈问题

## English（简要）

**00 Activity & Usage** is a sidebar plugin for **Hermes Desktop on Windows 10/11**. It shows an AI-maintained activity list for the current chat, local token usage (daily / weekly / cumulative charts and per-model / per-agent breakdowns), and three optional quota meters: GPT weekly usage, DeepSeek official API balance, and WorkBuddy credits.

**Install (Windows):** download `h00-activity-usage-v*.zip` from [Releases](https://github.com/xzyxun88/hermes-activity-usage/releases/latest), unzip it anywhere, double-click `安装到本机.cmd` (Install on this PC), restart Hermes once, then open the right sidebar (or press `Ctrl+J`). Requires Hermes Desktop for Windows. No secrets or personal data are included in this repository. License: MIT.

## License

[MIT](LICENSE) © xzyxun88
