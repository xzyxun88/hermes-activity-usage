# 更新记录

> 编号说明：本项目仍属内测，自 **0.1.0** 起统一用 `0.x`。下面历史记录里的 `v1.0.0`～`v1.0.4` 是早期误用的编号，内容对应 0.1.0 之前的版本，保留作记录。

## 0.1.1 — 2026-12-29

- 用量页增加今日官方 Flash 估算明细，含每档案与对话、任务与复盘、压缩前后、单笔费用排行。未识别项单列，原 API 不变。
- **Hermes Market / SDK 合规改造**：
  - 仓库改为 Hermes 标准统一包布局：根 `plugin.yaml`、`__init__.py`（导出 `hermes_sdk.Plugin()`，移除旧 `register(ctx)`）、`desktop/plugin.js`、`dashboard/`；原 `源文件/后端`、`源文件/桌面` 取消。
  - 只读后端改为导出 `dashboard_backend = Panel().build_router(services)`；凭据与登录态只来自 Hermes Services：DeepSeek / WorkBuddy 用 `services.secrets.get`（`plugin.yaml` 以 `optional_env` 声明，`requires_auth: [openai-codex]`），Codex 周额度改用公开 `services.models.account_usage("openai-codex")`；不再导入 `hermes_constants` / `agent.account_usage` / `agent.codex_headers`，不再读 `.env` 或 `auth.json`。
  - 移除界面已不再使用的旧路由 `/oneshot` `/models` `/credits` 与直连模型请求代码，保留 `/usage` `/daily` `/balances`。
  - README 改为英文优先 + 中文说明，补全外部请求与本机读取披露（Market 规则 13）；删除 `.env.example`，凭据改由 Hermes 托管。
  - `hermes plugins manifest .` 已写入 capabilities；干净副本 `hermes plugins validate . --require-sdk` 全部通过（16 项）。
  - 安装脚本适配统一包：`plugins/<id>/{plugin.yaml,__init__.py,dashboard,desktop}` + `desktop-plugins/<id>/plugin.js` 热重载覆盖；修复 `install.ps1` 清理 `__pycache__` 时误删 dashboard 文件的问题。
  - 后端测试改用假 `DashboardServices`（`services.secrets` / `services.models.account_usage`）注入，离线验证三家解析、Codex 窗口转换与降级。

## 0.1.0 — 2026-12-29

- **版本号重定**：项目仍属内测阶段，此前误用 1.x；自本版起统一为 `0.x`，本版内容与 v1.0.4 相同。
- **统一所有元数据版本号**：`package.json`、`package-lock.json`、`源文件/后端/plugin.yaml`、`源文件/后端/__init__.py`、`源文件/后端/dashboard/manifest.json`、`AGENT_USAGE.md` 全部为 `0.1.0`；`项目说明.md` 的发版示例改为 `-Tag v0.1.0`。
- 部署前在 `备份/升级前_20261229_0.1.0/` 保存了当时的运行副本（桌面 `plugin.js` 与三处后端目录）。

## v1.0.4 — 2026-12-29

- **重写 README，做成完整的 GitHub 首页**：加平台/插件/版本/许可证徽章、界面截图、功能表、Windows 10/11 安装步骤（下载 Release zip → 双击 `安装到本机.cmd` → 首次重开 Hermes）、怎么用、三份额度怎么配、隐私说明、常见问题、仓库结构与开发测试、英文简介。
- 新增 `docs/screenshot.png`（假数据界面截图）和 `docs/demo/`（生成截图用的最小演示环境，全部是虚构数据，不含个人对话）。
- 明确写出：**这是 Windows 版 Hermes 桌面端插件，不是独立 exe**；首次安装后台需重开一次，之后界面原地覆盖自动热重载。
- 发布说明不再只有自动生成的 Full Changelog：改为包含「是什么 / 本版更新 / Windows 安装 / 使用入口 / 校验与反馈」的完整 Release 说明。
- 功能代码与 v1.0.3 相同。

## v1.0.3 — 2026-12-29

- **界面可热重载**：安装/更新脚本改为原地覆盖 `desktop-plugins/h00-activity-usage/plugin.js` 并刷新修改时间，Hermes 桌面端会在几秒内自动重载新界面，不再需要重启；覆盖前先用 `node --check` 拦截语法错误，避免把正在热重载的插件写坏。后台 Python 路由仍需在首次安装时重开一次。
- **模型被占用时不报错、保留旧内容**：当前对话正在回复（`busy`）时不再调用模型整理，继续显示上一次整理好的活动，并提示“对话正在回复，结束后会自动更新”。带会话模型的调用失败（超时/限流）时自动退回备用模型（不带 `session_id`）再试一次；仍失败则保留旧活动、记录失败并按退避重试；失败或空结果绝不覆盖已有的活动缓存。手动点刷新时同样适用。
- **刷新有可见反馈**：
  - 活动区：刷新按钮转动并显示“正在重新整理活动…”，完成后显示“活动已更新 · 时:分:秒” / “活动已是最新 · 时:分:秒”；失败显示“这次整理没成功：原因（已保留原内容）”。
  - Token 用量区：刷新时显示“正在刷新用量与余额…”，完成后显示“✓ 已刷新 时:分:秒 · 用时 x.x 秒”，“统计于”同步更新；失败显示“刷新失败，仍显示之前统计的用量（原因）”。
- 补充 UI 测试：缓存空结果不覆盖旧活动、模型两路失败时的合并提示、忙时显示旧内容且不调模型、点击刷新出现带时间和用时的结果行。
- 修复后端测试偶发失败：`/usage`、`/daily` 路由对比时忽略精确到秒的 `fetched_at`（跨秒取数会误报），已连跑 3 次通过。

## v1.0.2 — 2026-12-29

- 修复活动整理长期失败（“这次没整理出来：未取得有效活动”）。DeepSeek Flash 等带思考过程的模型单是思考就常吃掉 2000+ token，原先把整理任务的输出上限设为 2200，正文因此为空或被截断，解析不到有效活动。现将输出上限提高到 6000（实测同一份对话 15 秒返回完整 5 条活动），并让解析上限与提示词一致（6 条）。

## v1.0.1 — 2026-12-29

- 右侧栏「00活动与用量」标签设为不可关闭：不会再因误点标签上的关闭而让 Hermes 自动停用整个插件。
- 新增命令面板入口「00活动与用量：打开右侧面板」，可一键展开右侧栏并切回该标签；同时注册标题栏和状态栏快捷开关（经典界面可见）。
- 补充“右侧栏不见了怎么打开”的说明（README / 项目说明）。
- 活动首次归纳和超时重试的修复一并纳入本版（失败不留空占位、超时退避、手动重新整理可强制全量归纳）。

## v1.0.0 — 2026-12-28

首个独立版本。

- 用一个独立插件 `h00-activity-usage` 合并右栏「活动」与「用量」；
- 只保留一个右侧栏标签「00活动与用量」；
- 上半部：当前对话活动（可手动改文字、标完成、重开、添加）；
- 下半部：GPT 周额度、DeepSeek 余额、WorkBuddy 积分，顺序固定；另有 Token 明细与 14 天柱状图；
- 自带只读后端，不依赖任何旧插件；凭据缺失时显示“未配置”；
- 附一键安装 / 卸载 / 更新并同步脚本，支持发版打包；MIT 许可证。
