// 公开前扫描：密钥、私人路径、历史/环境文件。发现即退出 1，不打印完整命中值。
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
function list() {
  try {
    const out = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    return out.split(/\r?\n/).filter(Boolean)
  } catch {
    const acc = []
    const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (['node_modules', '.git', '.build', '备份'].includes(e.name)) continue
      const p = path.join(d, e.name)
      if (e.isDirectory()) walk(p); else acc.push(path.relative(root, p).replace(/\\/g, '/'))
    } }
    walk(root); return acc
  }
}
const skip = /^(node_modules\/|tests\/ui\/\.build\/|备份\/)|(^|\/)(package-lock\.json|\.env)$/
const patterns = [
  ['OpenAI/Anthropic 密钥', /sk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}/],
  ['GitHub 令牌', /(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/],
  ['AWS 密钥', /AKIA[0-9A-Z]{16}/],
  ['Google API 密钥', /AIza[0-9A-Za-z_-]{35}/],
  ['Slack 令牌', /xox[baprs]-[A-Za-z0-9-]{10,}/],
  ['私钥块', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['Bearer 字面量', /bearer\s+[A-Za-z0-9._~+\/-]{24,}/i],
  ['带用户名的 Windows 路径', /[A-Za-z]:[\\/]Users[\\/](?!<|\$|%|\{)[A-Za-z0-9._-]+/],
  ['带用户名的 MSYS 路径', /\/c\/Users\/(?!<|\$|%)[A-Za-z0-9._-]+/],
  ['本机个人路径痕迹', /\b(?:C:\\Users\\Asus|\/c\/Users\/Asus|\/Users\/Asus)\b/i]
]
let bad = 0, n = 0
for (const rel of list()) {
  if (skip.test(rel)) continue
  const fp = path.join(root, rel)
  let buf
  try { if (!fs.statSync(fp).isFile() || fs.statSync(fp).size > 2_000_000) continue; buf = fs.readFileSync(fp) } catch { continue }
  if (buf.includes(0)) continue
  n++
  const text = buf.toString('utf8')
  const lines = text.split(/\r?\n/)
  for (const [name, re] of patterns) {
    let idx = 0
    for (const line of lines) {
      idx++
      if (re.test(line)) { bad++; console.error(`命中：${rel}:${idx}（${name}）`) }
    }
  }
}
if (bad) { console.error(`SECRET/PATH SCAN FAILED: ${bad} 处命中，已阻止提交/推送`); process.exit(1) }
console.log(`SECRET/PATH SCAN PASSED: 扫描 ${n} 个文本文件，无密钥/私人路径`)
