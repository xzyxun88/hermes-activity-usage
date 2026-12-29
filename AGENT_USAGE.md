# 00活动与用量 · 接手手册

适用 CHANGELOG 0.1.1。各文件版本号统一为 0.1.1（项目仍属内测，统一用 0.x；历史记录里的 1.0.x 是早期误编号）。仓库根即 Hermes Market 标准统一包：根 `plugin.yaml`、`__init__.py`（导出 `hermes_sdk.Plugin()`）、`desktop/plugin.js`、`dashboard/`（`manifest.json`、`plugin_api.py` 导出 `dashboard_backend`、`balances.py`、`flash_usage.py`）。项目 README 记录用户入口。Hermes 宿主提供桌面 API，测试使用 SDK 桩、临时库和 jsdom，不需要真实聊天或 API 密钥。Market 合规约束：Python 只用公开 `hermes_sdk`；凭据与登录态只经 `services.secrets.get` 与 `services.models.account_usage`；不读 `.env`、`auth.json`，不导入 `hermes_constants` / `agent.*`；`hermes plugins validate . --require-sdk` 必须通过。

## 只验证，不部署

在单独空目录复制 package.json、package-lock.json、plugin.yaml、__init__.py、desktop、dashboard、tests（跳过 .build、旧日志与缓存）和本机本项目 node_modules。检查源码无变化。使用已安装的 Node、npm 和带 FastAPI、httpx 的 Python。禁止为了测试触发安装、上传、真实模型调用或更新脚本。依赖缺失时定位已安装的兼容环境，不能把缺测算通过。

在副本根目录分开执行，避免 npm test 自动尝试联网准备依赖。

```powershell
npm.cmd --offline run test:ui
python -B tests/backend/test_backend.py
```

第二条可指定兼容的解释器绝对路径。核对两个进程退出码和断言明细。重点检查活动刷新、忙碌与失败时旧数据保护、统计汇总以及未配置的行为。测试生成的 .build 仅在副本中。注入点找不到时先比对源版本与换行，不直接编辑生产代码。用量统计来自模拟数据，不证明真实供应商账单或生产界面状态。

## 维护

源文件和版本说明随仓库维护。运行副本为 Hermes 的 desktop-plugins 和 plugins 下对应目录（安装脚本把统一包放进 plugins/<id>/{plugin.yaml,__init__.py,dashboard,desktop}，并把 plugin.js 原地覆盖到 desktop-plugins/<id>/ 以热重载）。更新或回退需要单独授权，先保存当前插件版本与配置，再使用已审查的本地部署步骤，前端复核热重载，后端复核重新加载后的路由。失败时恢复原运行文件、回读版本和侧栏结果。同步、发布、卸载不在测试范围内。验证 Market 准入时用 `hermes plugins validate <干净副本> --require-sdk`（副本不要带 `备份/`、`node_modules/`；validate 会递归扫描副本内所有 Python 文件）。提交 catalog 前用 `hermes plugins manifest .` 并在干净副本运行 `--check`。

## 今日 Flash 费用
在用量页展开“今日 DeepSeek Flash”。/daily 增加 flash 字段，仅从各档案日志读取，按北京时间工作日 9–12、14–18 估算，未校正法定假期。只统计 model=deepseek-flash 且 provider=deepseek 的主循环请求。1.1.2 的 turn_usage.py 在零命中时省略 cache 字段，带请求 ID 且数值齐全、合计一致时按零命中估算。后台复盘按同会话最近的回合来源推断，并发和缺日志可能影响归类。若启用了 local-efficiency，辅助请求按启用后获得的用量单列，没记录的费用不补估。仅关联压缩前后相邻请求，不认定为压缩引起的额外费用。按对话编号末八位查，避免泄露标题。无日账单保证。
离线运行 python -B tests/backend/test_flash.py 验证计费、分类和去重。新增 dashboard/flash_usage.py 需与 plugin_api.py 同步，旧版后端需刷新。该模块失效时原面板保留。回退先停用新前端，再恢复旧后端，按本地备份确认哈希，不回退用户数据。
