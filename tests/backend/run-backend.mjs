// 后端自检运行器：优先用 uv 临时装 fastapi/httpx（不污染本机环境），否则用本机 python。
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const here = path.dirname(fileURLToPath(import.meta.url))
const script = path.join(here, 'test_backend.py')
function run(cmd, args) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32' })
  return r.status === 0
}
const probe = spawnSync('uv', ['--version'], { stdio: 'ignore', shell: process.platform === 'win32' })
if (!probe.error && probe.status === 0) {
  const ok = run('uv', ['run', '--quiet', '--with', 'fastapi==0.133.1', '--with', 'httpx==0.28.1', 'python', script])
  process.exit(ok ? 0 : 1)
}
if (process.env.H00_PYTHON) {
  process.exit(run(process.env.H00_PYTHON, [script]) ? 0 : 1)
}
console.error('未找到 uv。请安装 uv（https://docs.astral.sh/uv/），或设置 H00_PYTHON 指向带 fastapi、httpx 的 Python。')
process.exit(1)
