const { host } = require('@hermes/plugin-sdk')
const React = require('react')
const { createRoot } = require('react-dom/client')
const { act } = React
require('./.build/plugin-test.js')
const { Detail, mergeActs, actKey, activityPlan, friendlyErr, parseActs } = window.__TEST__
const pluginDefault = window.__PLUGIN__

function assert(ok, msg) { if (!ok) throw new Error('ASSERT FAILED: ' + msg) }
function eq(a, b, msg) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error('ASSERT FAILED: ' + msg + ' got=' + JSON.stringify(a) + ' expected=' + JSON.stringify(b)) }
function setValue(el, value) {
  const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value)
  el.dispatchEvent(new window.Event('input', { bubbles: true }))
}

async function main() {
  window.IS_REACT_ACT_ENVIRONMENT = true
  document.body.innerHTML = '<div id="root"></div>'
  const root = createRoot(document.getElementById('root'))
  const rawA = {
    title: '测试活动原始标题', summary: '旧概括', update: '旧列表摘要', status: 'doing',
    progress: [{ when: '12-27 10:00', text: '旧步骤一' }, { when: '12-27 10:05', text: '旧步骤二' }], ts: 1
  }
  let saved = null
  await act(async () => {
    root.render(React.createElement(Detail, {
      a: rawA, onSave: (p) => { saved = p }, onDone() {}, onReopen() {}, onDelete() {}
    }))
  })
  const byText = (t) => [...document.querySelectorAll('button')].find((b) => b.textContent === t)
  // 初始态：详情正文与按钮
  assert(document.querySelector('.am-dtitle').textContent === rawA.title, 'initial title shown')
  assert(document.querySelectorAll('.am-step').length === 2, 'initial 2 steps')
  assert(!!byText('编辑文字') && !!byText('标记为已完成') && !!byText('删除'), 'initial action buttons')
  // 进入编辑态
  await act(async () => { byText('编辑文字').click() })
  const titleInput = document.querySelector('.am-edit-title')
  assert(!!titleInput, 'edit title input appears')
  eq(titleInput.value, rawA.title, 'title input prefilled')
  const tas = [...document.querySelectorAll('.am-edit-ta')]
  assert(tas.length === 2, 'two textareas (summary + list summary)')
  eq(tas[0].value, rawA.summary, 'summary prefilled')
  eq(tas[1].value, rawA.update, 'update prefilled')
  const stepInputs = [...document.querySelectorAll('.am-edit-step input')]
  assert(stepInputs.length === 2, 'two progress inputs')
  eq(stepInputs[1].value, '旧步骤二', 'step2 prefilled')
  const saveBtn = byText('保存修改')
  assert(!!saveBtn && saveBtn.disabled === false, 'save enabled when title present')
  assert(!!byText('取消') && !byText('删除'), 'edit mode swaps action buttons')
  // 清空标题 -> 禁用保存
  await act(async () => { setValue(titleInput, '   ') })
  assert(byText('保存修改').disabled === true, 'save disabled on blank title')
  // 改文字：标题 / 摘要 / 列表摘要 / 第1步；清空第2步（保存时移除）
  await act(async () => {
    setValue(titleInput, '  手改标题：测试活动  ')
    setValue(tas[0], '  手改概括内容  ')
    setValue(tas[1], '手改列表预览文字')
    setValue(stepInputs[0], ' 手改第一步 ')
    setValue(stepInputs[1], '   ')
  })
  assert(byText('保存修改').disabled === false, 'save enabled again')
  await act(async () => { byText('保存修改').click() })
  assert(saved !== null, 'onSave called')
  eq(saved.title, '手改标题：测试活动', 'saved title trimmed')
  eq(saved.summary, '手改概括内容', 'saved summary trimmed')
  eq(saved.update, '手改列表预览文字', 'saved update trimmed')
  eq(saved.progress.length, 1, 'blank step removed')
  eq(saved.progress[0].text, '手改第一步', 'step text trimmed')
  eq(saved.progress[0].when, '12-27 10:00', 'step when preserved')
  // 保存后退出编辑态（父层实际会重渲染，这里先由本地状态回到只读视图）
  assert(!document.querySelector('.am-edit-title'), 'edit form closed after save')
  // 取消路径：进入后改字再取消不触发 onSave（saved 保持为上次成功保存的载荷）
  const savedEdit = saved
  await act(async () => { byText('编辑文字').click() })
  const tIn = document.querySelector('.am-edit-title')
  await act(async () => { setValue(tIn, '不应保存') ; byText('取消').click() })
  assert(saved === savedEdit, 'cancel does not call onSave')
  assert(!document.querySelector('.am-edit-title'), 'cancel closes editor')

  // mergeActs：手工层叠加、稳定 key、完成状态、模型重算仍保留、手动项可改
  const usr = { hidden: [], done: [], added: [], edits: { [actKey(rawA.title)]: savedEdit } }
  const m = mergeActs([rawA], usr)
  assert(m.length === 1, 'one merged act')
  eq(m[0].title, '手改标题：测试活动', 'merged title overridden')
  eq(m[0].summary, '手改概括内容', 'merged summary overridden')
  eq(m[0].update, '手改列表预览文字', 'merged update overridden')
  eq(m[0].progress.length, 1, 'merged progress overridden')
  eq(m[0].progress[0].text, '手改第一步', 'merged progress text overridden')
  assert(m[0].k === actKey(rawA.title), 'stable key keeps raw title key after title edited')
  assert(m[0].edited === true, 'edited flag set')
  assert(m[0].status === 'doing', 'status preserved')
  // 模拟模型重新归纳：raw 仍是旧标题/旧正文，编辑层不丢
  const again = mergeActs([JSON.parse(JSON.stringify(rawA))], usr)
  eq(again[0].title, '手改标题：测试活动', 'edit survives model regeneration')
  // 改标题后标完成：done 按原始 key 存，仍然命中并显示手改标题
  const mDone = mergeActs([rawA], { ...usr, done: [actKey(rawA.title)] })
  assert(mDone[0].status === 'done' && mDone[0].title === '手改标题：测试活动', 'done still matches after title edited')
  // 没有编辑记录时行为不变
  const plain = mergeActs([rawA], { hidden: [], done: [], added: [] })
  eq(plain[0].title, rawA.title, 'no edits -> raw unchanged')
  assert(!plain[0].edited, 'no edits -> no edited flag')
  // 手动添加的活动也能改文字；手动层优先去重仍按改后标题
  const manual = { id: 'm1234567', title: '手工活动', summary: 's', update: 'u', status: 'doing', progress: [], ts: 2 }
  const mManual = mergeActs([rawA], {
    hidden: [], done: [], added: [manual],
    edits: { [actKey(rawA.title)]: saved, m1234567: { title: '手工活动（改）', summary: 's2', update: 'u2', progress: [{ when: '今天', text: '新步骤' }] } }
  })
  assert(mManual.length === 2, 'manual + base both present')
  const mm = mManual.find((x) => x.manual)
  eq(mm.title, '手工活动（改）', 'manual title overridden')
  eq(mm.summary, 's2', 'manual summary overridden')
  eq(mm.progress[0].text, '新步骤', 'manual progress overridden')
  assert(mm.k === 'm1234567', 'manual stable id key')
  // 空白标题的 edit 不会被应用成空标题
  const emptyTitle = mergeActs([rawA], { hidden: [], done: [], added: [], edits: { [actKey(rawA.title)]: { title: '   ', summary: '仅改摘要' } } })
  eq(emptyTitle[0].title, rawA.title, 'blank edit title ignored')
  eq(emptyTitle[0].summary, '仅改摘要', 'other fields still applied')


  // ①a 新电脑第一次没有缓存：归纳输入应包含整段对话，不只最后一轮
  const sampleMsgs = [
    { role: 'user', text: '第一问：整理项目进度', row_id: 'u1' },
    { role: 'assistant', text: '第一答：进度已核对', row_id: 'a1' },
    { role: 'user', text: '第二问：再补充两个待办', row_id: 'u2' },
    { role: 'assistant', text: '第二答：已加入两个待办', row_id: 'a2' }
  ]
  const firstPlan = activityPlan(sampleMsgs, null, false)
  assert(firstPlan && firstPlan.digest.includes('第一问') && firstPlan.digest.includes('第二问'), 'first run digest includes whole conversation')
  assert(firstPlan.digest.includes('第一答') && firstPlan.digest.includes('第二答'), 'first run digest includes earlier answers')
  const timeoutText = friendlyErr(new Error('request timed out after 30s: llm.oneshot'))
  assert(timeoutText.includes('再试一次') && !timeoutText.includes('自动再试'), 'timeout must offer manual retry only')
  const unchanged = { fp: firstPlan.fp, acts: [{ title: '已有活动', status: 'ongoing' }] }
  assert(activityPlan(sampleMsgs, unchanged, false) === null, 'unchanged conversation does not call model repeatedly')
  const placeholder = { fp: firstPlan.fp, acts: [] }
  const recovered = activityPlan(sampleMsgs, placeholder, false)
  assert(recovered && recovered.digest.includes('第一问') && recovered.digest.includes('第二问'), 'empty failed-placeholder cache is retried as a fresh full summary')
  const forced = activityPlan(sampleMsgs, unchanged, true)
  assert(forced && forced.digest.includes('第一问') && forced.digest.includes('第二问'), 'manual refresh re-summarizes whole conversation even without new turns')
  const parsedSix = parseActs(JSON.stringify(Array.from({ length: 7 }, (_, i) => ({ title: '测试活动' + i, status: 'ongoing' }))))
  eq(parsedSix.length, 6, 'parser keeps up to six activities, matching the prompt')
  eq(parseActs('[]').length, 0, 'valid empty array parses to no activities (caller reports it)')

  // ① 只注册一个合并面板：00活动与用量
  const panes = []
  const extra = []
  let restCalls = []
  const daily = { ok: true, flash:{day:'2026-12-28',totals:{fee:.031,inp:100,hit:80,calls:2},agents:[],sessions:[],highest:[],by_kind:{work:.031},compression:[],skipped:0}, today: '2026-12-28', days: { '2026-12-28': { in: 1200000, out: 500000, cache: 0, calls: 2, total: 1700000, agents: {} } }, models: { 'deepseek-v4.1-flash': 1700000 }, model_providers: [{ model: 'deepseek-v4.1-flash', provider: 'custom', total: 1700000 }], agents: [], totals: { in: 1200000, out: 500000, cache: 0, calls: 2, total: 1700000 } }
  const usage = { ok: true, agents: [] }
  const balances = { ok: true, fetched_at: '2026-12-28T17:00:00+08:00', workbuddy: { ok: true, remain: 1000, used: 500, total: 1500, plan: 'Pro' }, deepseek: { ok: true, total: 35.8, currency: 'CNY', topped_up: 20, granted: 15.8, available: true }, codex: { ok: true, plan: 'Prolite', windows: [{ used_percent: 10, reset_at: '2027-01-04T01:09:16Z' }] } }
  pluginDefault.register({
    storage: { get: async () => null, set: async () => true },
    rest: async (path) => { restCalls.push(path); if (path.startsWith('/daily')) return daily; if (path.startsWith('/usage')) return usage; if (path.startsWith('/balances')) return balances; return { ok: true } },
    register: (c) => { if (c.area === 'panes') panes.push(c); else extra.push(c) }
  })
  assert(panes.length === 1, 'plugin registers exactly one right-pane')
  eq(panes[0].id, 'usage', 'pane id')
  eq(panes[0].title, '00活动与用量', 'pane title')
  eq(panes[0].data.placement, 'right', 'pane is right sidebar')
  eq(panes[0].data.uncloseable, true, 'only pane is uncloseable so a misclick cannot switch the plugin off')
  const exIds = extra.map((c) => c.id)
  assert(exIds.includes('titlebtn') && exIds.includes('statusbtn') && exIds.includes('open'), 'permanent title/status switches and palette opener registered: ' + JSON.stringify(exIds))
  assert(extra.find((c) => c.id === 'open').data.label.includes('打开右侧面板'), 'palette opener has an explicit label')
  eq(pluginDefault.name, '00活动与用量', 'plugin name')

  // ② 三份额度的显示顺序固定：GPT → DeepSeek → WorkBuddy
  await act(async () => {
    root.render(panes[0].render())
    await new Promise((r) => setTimeout(r, 80))
  })
  const txt = document.body.textContent || ''
  assert(txt.includes('¥0.0310') && txt.includes('80.0%'), 'Flash 费用文本或缓存比例错误')
  const ig = txt.indexOf('GPT 周剩余用量'), ids = txt.indexOf('DeepSeek 官方 API 余额'), iwb = txt.indexOf('WorkBuddy 剩余积分')
  assert(ig >= 0 && ids >= 0 && iwb >= 0, 'all three quota labels render: ' + JSON.stringify({ ig, ids, iwb, len: txt.length }))
  assert(ig < ids && ids < iwb, 'quota order GPT -> DeepSeek -> WorkBuddy')
  assert(restCalls.some((p) => p.startsWith('/daily')) && restCalls.some((p) => p.startsWith('/balances')), 'own daily/balances backend endpoints called')
  assert(restCalls.every((p) => !p.includes('/h00-activity-usage/')), 'rest path is relative to own namespace')
  // ③ 刷新要有看得见的反馈：点「刷新用量与余额」后出现结果行（时间 + 用时）
  const refBtn = document.querySelector('[aria-label="刷新用量与余额"]')
  assert(!!refBtn, 'usage refresh button exists')
  assert(!txt.includes('已刷新 '), 'no refresh result line before clicking')
  await act(async () => {
    refBtn.click()
    await new Promise((r) => setTimeout(r, 120))
  })
  const txt2 = document.body.textContent || ''
  assert(/✓ 已刷新 \d{2}:\d{2}:\d{2} · 用时 \d+\.\d 秒/.test(txt2), 'clicking refresh shows visible result with time and duration: ' + txt2.slice(-320))
  console.log('SINGLE PANE + QUOTA ORDER TESTS PASSED')

  // ④ 降级与缓存：模型不可用/返回空时，保留上一次整理好的活动，且记下失败用于退避重试
  const { saveCache, loadCache, askModel, activityRun, failures, setStore } = window.__TEST__
  const mem = {}
  setStore({ get: (k, d) => (k in mem ? mem[k] : d), set: (k, v) => { mem[k] = v } })
  const sidT = 'sid-for-tests'
  const oldAct = { title: '旧活动', summary: '旧内容', update: '旧进展', status: 'ongoing', progress: [] }
  saveCache(sidT, 'delta1:u9:a9', [oldAct])
  const saved1 = JSON.parse(JSON.stringify(loadCache()[sidT]))
  assert(saved1.acts.length === 1 && saved1.acts[0].title === '旧活动', 'first save stores activities')
  saveCache(sidT, 'delta1:u10:a10', [])
  const afterEmpty = loadCache()[sidT]
  eq(afterEmpty.fp, saved1.fp, 'empty result must not overwrite cached fingerprint')
  eq(afterEmpty.at, saved1.at, 'empty result must not overwrite cached time')
  eq(afterEmpty.acts[0].title, '旧活动', 'empty result keeps previous activities')
  saveCache('sid-empty', 'delta1:x', [])
  assert(!loadCache()['sid-empty'], 'empty result creates no placeholder entry')
  // 带会话调用失败 -> 退到任务后端（不带 session_id）再试一次
  host.state.focusedSessionId.set('rt-T')
  host.state.focusedStoredSessionId.set('sid-T')
  host.state.activeSessionId.set('sid-T')
  const calls = []
  host.request = async (method, p) => {
    calls.push({ method, p })
    if (p && p.session_id) throw new Error('request timed out after 30s: llm.oneshot')
    return { text: JSON.stringify([{ title: '备用模型整理的活动', status: 'ongoing', summary: '', progress: [] }]) }
  }
  const got = await askModel('sid-T', 'digest')
  assert(Array.isArray(got) && got.length === 1 && got[0].title === '备用模型整理的活动', 'askModel falls back to task backend without session_id')
  eq(calls.length, 2, 'one call with session_id then one fallback call')
  eq(calls[0].p.session_id, 'rt-T', 'primary call uses focused runtime id')
  assert(!('session_id' in calls[1].p), 'fallback call omits session_id')
  // 两次都失败：抛出合并后的原因
  calls.length = 0
  host.request = async (method, p) => { calls.push(p); throw new Error(p && p.session_id ? '429 频率限制' : '备用也失败了') }
  let errBoth = null
  try { await askModel('sid-T', 'digest') } catch (e) { errBoth = e }
  assert(!!errBoth && /当前会话模型没整理出来/.test(errBoth.message) && /备用模型也没成功/.test(errBoth.message), 'both failures combine both reasons: ' + (errBoth && errBoth.message))
  // 运行期失败：不覆盖已有缓存，并记下失败（供退避重试）
  const beforeRun = loadCache()[sidT]
  let errRun = null
  try { await activityRun(sidT, { fp: 'delta1:u11:a11', digest: 'x' }, true) } catch (e) { errRun = e }
  assert(!!errRun, 'activityRun throws when both model routes are unavailable')
  const afterRun = loadCache()[sidT]
  eq(afterRun.fp, beforeRun.fp, 'failed run keeps previous fingerprint')
  eq(afterRun.at, beforeRun.at, 'failed run keeps previous timestamp')
  eq(afterRun.acts[0].title, '旧活动', 'failed run keeps previous activities')
  const failRec = failures().get(sidT)
  assert(!!failRec && failRec.fp === 'delta1:u11:a11' && failRec.retries === 1 && typeof failRec.at === 'number', 'failure recorded with retry count for backoff')
  // 会话 id 暂未就绪（如热重载瞬间）：不报错卡住，直接退到不带 session_id 的调用
  host.state.focusedSessionId.set('')
  let calledNoSession = 0
  host.request = async (method, p) => { calledNoSession++; assert(!('session_id' in p), 'no session_id when runtime id missing'); return { text: JSON.stringify([{ title: '无会话也能整理', status: 'ongoing' }]) } }
  const got2 = await askModel('sid-T', 'digest')
  eq(calledNoSession, 1, 'missing runtime id goes straight to fallback')
  assert(got2[0].title === '无会话也能整理', 'fallback works when runtime id missing')
  console.log('FALLBACK + CACHE RETENTION TESTS PASSED')

  // ⑤ 对话正在回复（模型被占用）时：显示之前整理好的活动 + 提示，不报错、不抢模型
  root.unmount()
  document.body.innerHTML = '<div id="root2"></div>'
  const root2 = createRoot(document.getElementById('root2'))
  saveCache('sid-busy', 'delta1:u0:a0', [{ title: '之前整理的活动', summary: '旧摘要', update: '旧进展', status: 'ongoing', progress: [] }])
  host.state.focusedStoredSessionId.set('sid-busy')
  host.state.activeSessionId.set('sid-busy')
  host.state.focusedSessionId.set('rt-busy')
  host.state.busy.set(true)
  let oneshotCalls = 0
  host.request = async (method) => {
    if (method === 'session.history') return { messages: [
      { role: 'user', text: '新的问题', row_id: 'u2', timestamp: 1 },
      { role: 'assistant', text: '新的回答', row_id: 'a2', timestamp: 2 }
    ] }
    if (method === 'llm.oneshot') { oneshotCalls++; throw new Error('should not be called while busy') }
    return null
  }
  await act(async () => {
    root2.render(panes[0].render())
    await new Promise((r) => setTimeout(r, 150))
  })
  const txt3 = document.body.textContent || ''
  assert(txt3.includes('之前整理的活动'), 'cached activity still shown while chat is busy: ' + txt3.slice(-400))
  assert(txt3.includes('对话正在回复'), 'busy notice shown instead of error: ' + txt3.slice(-400))
  assert(!/活动暂时没更新|这次整理没成功|还没有整理出活动/.test(txt3), 'no error text while chat is busy')
  eq(oneshotCalls, 0, 'model is not called while chat is busy')
  root2.unmount()
  console.log('BUSY SHOWS PREVIOUS CONTENT TESTS PASSED')
  console.log('ALL UI + MERGE TESTS PASSED')
  process.exit(0)
}
main().catch((e) => { console.error(e.stack || e); process.exit(1) })
