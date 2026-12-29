// 把生产源码临时注入测试观察点，不修改源文件。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '../..')
const src = path.join(repo, '源文件', '桌面', 'plugin.js')
let s = fs.readFileSync(src, 'utf8')
const anchor = 'const ActivityPlugin = (() => {\n'
if (!s.includes(anchor)) throw new Error('找不到测试注入点')
s = s.replace(anchor, anchor + 'window.__TEST__ = { Detail, mergeActs, actKey, activityPlan, friendlyErr, parseActs, saveCache, loadCache, askModel, activityRun, failures: () => activityFailures, setStore: (st) => { S = st } }\n')
const exp = 'export default {\n  id: ID,\n  name: \'00活动与用量\','
if (!s.includes(exp)) throw new Error('找不到插件导出')
s = s.replace(exp, 'const pluginDefault = {\n  id: ID,\n  name: \'00活动与用量\',')
s += '\nwindow.__PLUGIN__ = pluginDefault\nexport default pluginDefault\nexport { MergedPane }\n'
const outDir = path.join(here, '.build')
fs.mkdirSync(outDir, { recursive: true })
fs.writeFileSync(path.join(outDir, 'plugin-test.js'), s, 'utf8')
console.log('测试入口已生成: .build/plugin-test.js')
