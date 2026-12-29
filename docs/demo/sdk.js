// 文档截图用的最小 SDK 替身：只提供插件界面需要的 host / useValue / 区域常量，全部是假数据。
const atom = (v) => {
  let cur = v
  const ls = new Set()
  return { get: () => cur, set: (x) => { cur = x; for (const f of [...ls]) { try { f(x) } catch (e) {} } }, subscribe: (f) => { ls.add(f); return () => ls.delete(f) } }
}

const NOW = Date.now()
const DAY = 86400000
const msgs = []
let t = NOW - 9 * 60000
const dialog = [
  ['user', '帮我把这个插件的 README 和 Release 说明写清楚，要让第一次看到的人知道它是什么、Windows 怎么装、装完怎么用。'],
  ['assistant', '好的。我会先补功能截图和徽章，再写 Windows 安装步骤、使用说明、额度配置和常见问题，最后更新 v1.0.3 的 Release 说明。'],
  ['user', '再检查一下刷新按钮，点完要能看出是不是刷新了；模型被占用的时候别清空之前的活动。'],
  ['assistant', '已核对：活动区和用量区都会显示「正在刷新…」以及完成后的时间和用时；当前对话正在回复时会保留上次整理的活动，不会报错或清空。']
]
let n = 0
for (const [role, text] of dialog) {
  n += 1
  msgs.push({ role, text, row_id: (role === 'user' ? 'u' : 'a') + n, timestamp: t })
  t += 45000
}
// 最后再补一轮，让演示中的活动显得刚整理完
msgs.push({ role: 'user', text: '好了，就这样发布吧。', row_id: 'u9', timestamp: NOW - 60000 })
msgs.push({ role: 'assistant', text: '已发布 v1.0.3，README、Release 说明和安装包都已更新。', row_id: 'a9', timestamp: NOW - 30000 })

const ACTS = [
  { emoji: '', title: '重写 README 与 Release 说明', status: 'done',
    latest_update: '已补齐功能截图、Windows 安装步骤、使用说明与常见问题',
    summary: '把仓库首页从「只有一句话」改成完整的上手页：先说明是什么，再给截图、功能清单、下载安装与使用步骤。',
    progress: [ { when: '12-29 15:06', text: '参考热门项目整理 README 结构' }, { when: '12-29 15:12', text: '补功能截图与徽章' }, { when: '12-29 15:20', text: '写 Windows 安装与使用说明' }, { when: '12-29 15:28', text: '更新 Release 说明并发布' } ] },
  { emoji: '', title: '核对刷新反馈与模型占用时的表现', status: 'done',
    latest_update: '手动刷新会显示结果与用时；当前对话回复期间保留旧活动并自动补整理',
    summary: '确保用户点完刷新能看见结果，模型被占用或调用失败时不清空已有活动，而是继续显示上次整理的内容。',
    progress: [ { when: '12-29 14:58', text: '实测用量刷新：用时 1.9 秒' }, { when: '12-29 15:00', text: '实测界面热重载约 6 秒生效' } ] },
  { emoji: '', title: '补齐自动化测试', status: 'ongoing',
    latest_update: 'UI 新增 4 组用例全部通过；后端修复跨秒偶发误报并连跑 3 次',
    summary: '覆盖空结果不覆盖旧缓存、两路模型失败提示、忙碌时显示旧内容不调模型、刷新结果行等场景。',
    progress: [ { when: '12-29 14:56', text: '新增缓存与降级用例' }, { when: '12-29 15:01', text: '修复后端测试偶发失败' } ] },
  { emoji: '', title: '整理三份额度的配置说明', status: 'needs_attention',
    latest_update: '已写明 .env 变量名与读取位置，等你确认是否补充截图',
    summary: '说明 GPT 周额度、DeepSeek 余额、WorkBuddy 积分分别从哪里读取；缺少凭据时显示未配置而不是报错。',
    progress: [ { when: '12-29 15:16', text: '列出三份额度的读取来源' }, { when: '12-29 15:18', text: '检查 .env.example 是否一致' } ] }
]

const days = {}
for (let i = 13; i >= 0; i--) {
  const d = new Date(NOW - i * DAY)
  const k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
  const base = [2.1, 3.4, 1.6, 4.2, 3.0, 5.6, 2.8, 6.4, 4.9, 3.7, 7.2, 5.1, 6.8, 4.4][13 - i] * 1e6
  days[k] = { in: Math.round(base * 0.62), out: Math.round(base * 0.38), cache: Math.round(base * 0.2), calls: 40 + i * 3, total: Math.round(base), agents: {} }
}
const today = Object.keys(days).sort().pop()
const sumIn = Object.values(days).reduce((s, v) => s + v.in, 0)
const sumOut = Object.values(days).reduce((s, v) => s + v.out, 0)
const sumCache = Object.values(days).reduce((s, v) => s + v.cache, 0)
const sumCalls = Object.values(days).reduce((s, v) => s + v.calls, 0)

export const REST = {
  '/balances': { ok: true, fetched_at: new Date(NOW).toISOString(),
    workbuddy: { ok: true, remain: 1280.5, total: 2000, used: 719.5, plan: '专业版' },
    deepseek: { ok: true, currency: 'CNY', total: 46.8, available: true, topped_up: 20, granted: 26.8 },
    codex: { ok: true, plan: 'Plus', windows: [{ label: 'Weekly', used_percent: 38, reset_at: new Date(NOW + 4 * DAY).toISOString() }] } },
  '/daily': { ok: true, fetched_at: new Date(NOW).toISOString(), today, days,
    models: [{ model: 'deepseek-flash', calls: sumCalls, input: sumIn, output: sumOut }],
    model_providers: [
      { model: 'deepseek-flash', provider: 'deepseek', total: Math.round(sumIn * 0.78 + sumOut * 0.78) },
      { model: 'gpt-6.3-astra', provider: 'openai-codex', total: Math.round(sumIn * 0.22 + sumOut * 0.22) }
    ],
    agents: [{ name: '大总管', in: Math.round(sumIn * 0.86), out: Math.round(sumOut * 0.86), cache: Math.round(sumCache * 0.86), calls: Math.round(sumCalls * 0.86) },
      { name: '知识管理员', in: Math.round(sumIn * 0.14), out: Math.round(sumOut * 0.14), cache: Math.round(sumCache * 0.14), calls: Math.round(sumCalls * 0.14) }],
    totals: { in: sumIn, out: sumOut, cache: sumCache, calls: sumCalls, total: sumIn + sumOut }, files_read: 3 },
  '/usage': { ok: true, fetched_at: new Date(NOW).toISOString(), agents: [{ profile: 'default', name: 'default', ok: true, sessions: 42, calls: sumCalls, input: sumIn, output: sumOut, cache_read: sumCache, reasoning: 0, models: [] }] }
}

export const host = {
  state: { focusedSessionId: atom('rt-demo'), focusedStoredSessionId: atom('local-demo'), activeSessionId: atom('local-demo'), busy: atom(false) },
  async request(method) {
    if (method === 'session.history') return { messages: msgs }
    if (method === 'llm.oneshot') return { text: JSON.stringify(ACTS) }
    return null
  },
  notify() {},
  revealPane() {}
}
export const useValue = (v) => (v && v.get ? v.get() : v)
export const PALETTE_AREA = 'palette'
export const TITLEBAR_AREAS = {}
export const STATUSBAR_AREAS = {}
export default host
