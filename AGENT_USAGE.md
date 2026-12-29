# 00活动与用量 · 接手手册

适用 CHANGELOG v1.0.4。package.json 是测试工具的版本。桌面源码在 源文件/桌面/plugin.js，后端在 源文件/后端/dashboard。项目 README 记录用户入口。Hermes 宿主提供桌面 API，测试使用 SDK 桩、临时库和 jsdom，不需要真实聊天或 API 密钥。

## 只验证，不部署

在单独空目录复制 package.json、package-lock.json、源文件、tests（跳过 .build、旧日志与缓存）和本机本项目 node_modules。检查源码无变化。使用已安装的 Node、npm 和带 FastAPI、httpx 的 Python。禁止为了测试触发安装、上传、真实模型调用或更新脚本。依赖缺失时定位已安装的兼容环境，不能把缺测算通过。

在副本根目录分开执行，避免 npm test 自动尝试联网准备依赖。

```powershell
npm.cmd --offline run test:ui
python -B tests/backend/test_backend.py
```

第二条可指定兼容的解释器绝对路径。核对两个进程退出码和断言明细。重点检查活动刷新、忙碌与失败时旧数据保护、统计汇总以及未配置的行为。测试生成的 .build 仅在副本中。注入点找不到时先比对源版本与换行，不直接编辑生产代码。用量统计来自模拟数据，不证明真实供应商账单或生产界面状态。

## 维护

源文件和版本说明随仓库维护。运行副本为 Hermes 的 desktop-plugins 和 plugins 下对应目录。更新或回退需要单独授权，先保存当前插件版本与配置，再使用已审查的本地部署步骤，前端复核热重载，后端复核重新加载后的路由。失败时恢复原运行文件、回读版本和侧栏结果。同步、发布、卸载不在测试范围内。
