/**
 * 00活动与用量（h00-activity-usage）—— 独立桌面插件
 *
 * 右栏只有一个「00活动与用量」标签：
 *   上半部：当前对话的活动摘要（手动编辑 / 完成 / 重开 / 添加）
 *   下半部：Token 用量、三份额度、14 天柱状图与 WorkBuddy 用量
 *
 * 数据源：本插件自己的只读后端 /balances /daily /usage；活动摘要按当前会话从历史重新整理。
 * 凭据只由 Hermes 后端 Services（secrets / models.account_usage）提供，不进前端、不进仓库。
 */
import { host, useValue, PALETTE_AREA, TITLEBAR_AREAS, STATUSBAR_AREAS } from '@hermes/plugin-sdk'
import { jsx, jsxs } from 'react/jsx-runtime'
import { useEffect, useState, useMemo, useRef } from 'react'

const ID = 'h00-activity-usage'
const KEY = ['h00-activity-usage']
const BAL_PLUGIN = ID

/* ── 工具 ─────────────────────────────────────────────────────── */

function fmtNum(v, digits) {
  const d = digits === undefined ? 2 : digits
  const n = Number(v)
  if (!isFinite(n)) return '—'
  let s = n.toFixed(d)
  if (d > 0 && s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '')
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

function fmtTok(v) {
  const n = Number(v)
  if (!isFinite(n)) return '—'
  if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B'
  if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M'
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K'
  return String(Math.round(n))
}

function pad2(x) {
  return String(x).padStart(2, '0')
}

function clockOf(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds())
}

function resetOf(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes())
}

/* ── 样式 ─────────────────────────────────────────────────────── */

const CSS = `
.wb-wrap { display:flex; flex-direction:column; height:100%; min-height:0; color:var(--ui-text-primary, inherit); }
.wb-bar { flex:0 0 auto; display:flex; align-items:center; gap:6px; padding:10px 10px 4px 12px; }
.wb-bar-t { font-size:13px; font-weight:650; flex:1 1 auto; min-width:0; }
.wb-ib { display:inline-flex; align-items:center; justify-content:center; width:26px; height:26px; border-radius:7px; color:var(--ui-text-tertiary, #8a8a8a); cursor:pointer; flex:0 0 auto; }
.wb-ib:hover { background:color-mix(in srgb, var(--ui-text-primary, #888) 8%, transparent); color:var(--ui-text-primary, inherit); }
.wb-ib.on svg { animation: wb-spin .9s linear infinite; }
@keyframes wb-spin { to { transform: rotate(360deg); } }

.wb-body { flex:1 1 auto; min-height:0; overflow-y:auto; padding:0 0 12px; }

.wb-total { margin:2px 12px 6px; padding:14px 14px 12px; border-radius:12px; background:color-mix(in srgb, var(--ui-text-primary, #888) 6%, transparent); }
.wb-total-h { display:flex; align-items:center; gap:6px; font-size:11px; color:var(--ui-text-tertiary, #8a8a8a); }
.wb-plan { margin-left:auto; font-size:10px; padding:1px 7px; border-radius:7px; background:color-mix(in srgb, var(--ui-accent, #7c7cff) 15%, transparent); color:var(--ui-accent, #7c7cff); }
.wb-total-v { display:flex; align-items:baseline; gap:6px; margin-top:4px; }
.wb-total-n { font-size:34px; font-weight:750; line-height:1.1; font-variant-numeric:tabular-nums; letter-spacing:-.01em; }
.wb-total-u { font-size:12px; color:var(--ui-text-tertiary, #8a8a8a); }

.wb-sec { padding:10px 14px 4px; font-size:11px; font-weight:600; color:var(--ui-text-tertiary, #8a8a8a); letter-spacing:.02em; }
.wb-rows { display:flex; flex-direction:column; gap:2px; padding:0 6px; }
.wb-row { display:flex; align-items:center; gap:8px; padding:8px 8px; border-radius:9px; font-size:13px; }
.wb-row:hover { background:color-mix(in srgb, var(--ui-text-primary, #888) 5%, transparent); }
.wb-row-k { flex:0 0 76px; color:var(--ui-text-secondary, #a9a9a9); font-size:12px; white-space:nowrap; }
.wb-row-v { flex:1 1 auto; min-width:0; font-weight:650; font-variant-numeric:tabular-nums; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.wb-row-v.dim { font-weight:400; font-size:11.5px; color:var(--ui-text-tertiary, #8a8a8a); }
.wb-row-s { flex:0 0 auto; font-size:10.5px; color:var(--ui-text-tertiary, #8a8a8a); font-variant-numeric:tabular-nums; white-space:nowrap; }

.wb-agent { margin:4px 8px 8px; padding:10px 10px 8px; border-radius:11px; background:color-mix(in srgb, var(--ui-text-primary, #888) 5%, transparent); }
.wb-agent-h { display:flex; align-items:baseline; gap:6px; }
.wb-agent-n { font-size:14px; font-weight:700; }
.wb-agent-meta { margin-left:auto; font-size:10.5px; color:var(--ui-text-tertiary, #8a8a8a); font-variant-numeric:tabular-nums; }
.wb-grid { display:grid; grid-template-columns:1fr 1fr; gap:5px 10px; margin-top:7px; }
.wb-cell { display:flex; flex-direction:column; gap:1px; }
.wb-cell span { font-size:10px; color:var(--ui-text-tertiary, #8a8a8a); }
.wb-cell b { font-size:13px; font-weight:650; font-variant-numeric:tabular-nums; }
.wb-mods { margin-top:7px; padding-top:6px; border-top:1px solid color-mix(in srgb, var(--ui-text-primary, #888) 9%, transparent); display:flex; flex-direction:column; gap:3px; }
.wb-mod { display:flex; align-items:baseline; gap:6px; font-size:11px; }
.wb-mod-n { flex:1 1 auto; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; color:var(--ui-text-secondary, #a9a9a9); }
.wb-mod-v { flex:0 0 auto; color:var(--ui-text-tertiary, #8a8a8a); font-variant-numeric:tabular-nums; }

.wb-err { margin:4px 12px; padding:7px 9px; border-radius:8px; font-size:11px; line-height:1.5; color:#e5484d; background:color-mix(in srgb, #e5484d 10%, transparent); word-break:break-word; }
.wb-empty { padding:18px 14px; font-size:11.5px; line-height:1.8; color:var(--ui-text-tertiary, #8a8a8a); text-align:center; white-space:pre-line; }
.wb-list { display:flex; flex-direction:column; gap:6px; padding:2px 10px 4px; }
.wb-item { padding:10px 10px 9px; border-radius:10px; background:color-mix(in srgb, var(--ui-text-primary, #888) 6%, transparent); }
.wb-item-k { font-size:11px; color:var(--ui-text-tertiary, #8a8a8a); }
.wb-item-v { margin-top:3px; font-size:16px; font-weight:700; font-variant-numeric:tabular-nums; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.wb-item-v.wb-big { font-size:24px; font-weight:750; }
.wb-item-s { margin-top:3px; font-size:10.5px; color:var(--ui-text-tertiary, #8a8a8a); font-variant-numeric:tabular-nums; }
.wb-item-s.bad { color:#e5484d; }
.wb-foot { display:flex; align-items:center; gap:6px; padding:6px 4px 0; font-size:10.5px; color:var(--ui-text-tertiary, #8a8a8a); font-variant-numeric:tabular-nums; }
.wb-foot-a { margin-left:auto; color:var(--ui-accent, #58a6ff); cursor:pointer; }
.wb-foot-a:hover { text-decoration:underline; }
.wb-upd { padding:8px 14px 4px; font-size:10px; color:var(--ui-text-tertiary, #8a8a8a); }
`

const svg = (size, children) =>
  jsx('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', children })
const IcoRefresh = () => svg(15, [jsx('path', { key: 'a', d: 'M20 12a8 8 0 1 1-2.6-5.9' }), jsx('path', { key: 'b', d: 'M20 4v4.5h-4.5' })])

/* ── 后端调用：ctx.rest(id, path, init) ─────────────────────────── */

let restFn = null

// ctx.rest 已绑定到本插件（h00-activity-usage）自己的后端：签名是 rest(path, init)。
// 本插件后端（plugins/h00-activity-usage/dashboard/plugin_api.py）自带全部只读路由：
//   /balances  /daily  /usage  /credits  /models
async function restOf(_pluginId, path) {
  if (!restFn) throw new Error('插件后端不可用（插件未启用或当前档案未挂载）')
  // SDK 的 ctx.rest 只打到本插件自己的命名空间(/api/plugins/h00-activity-usage)。
  // 旧代码把插件 id 当第一个参数传，实际请求变成了 /api/plugins/h00-activity-usage/h00-activity-usage/... → 404 "Plugin not found"。
  try {
    const r = await restFn(path, { method: 'GET', timeoutMs: 25000 })
    if (r && r.ok === false && r.error) throw new Error(String(r.error))
    return r
  } catch (e) {
    const m = String((e && e.message) || e || '')
    if (/not found|404/i.test(m)) throw new Error('后端路由未挂载：' + m)
    throw e
  }
}

function errText(e) {
  return String((e && e.message) || e || '')
}

/* ── 通用抓取 hook ─────────────────────────────────────────────── */

function useFetch(getPath, intervalMs) {
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [tick, setTick] = useState(0)
  const [ready, setReady] = useState(false)

  async function load(force) {
    try {
      const r = await restOf(getPath.plugin, getPath.path + (force ? '?refresh=1' : ''))
      if (r && r.ok === false && r.error) {
        setErr(String(r.error))
        return r
      }
      setData(r)
      setErr('')
      return r
    } catch (e) {
      setErr(errText(e))
      return null
    }
  }

  useEffect(() => {
    let alive = true
    ;(async () => {
      const r = await load(false)
      if (alive) setReady(true)
      return r
    })()
    return () => { alive = false }
  }, [])

  useEffect(() => {
    const id = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return
      load(false)
    }, intervalMs)
    return () => clearInterval(id)
  }, [])

  async function refresh() {
    if (busy) return { ok: false, skipped: true }
    setBusy(true)
    const t0 = Date.now()
    try {
      const r = await load(true)
      return { ok: !!(r && r.ok !== false), data: r, ms: Date.now() - t0 }
    } catch (e) {
      return { ok: false, error: errText(e), ms: Date.now() - t0 }
    } finally {
      setBusy(false)
      setTick((n) => n + 1)
    }
  }

  return { data, err, busy, refresh, tick, loading: !ready && !data }
}

/* ── 面板 A：余额清单（剩余积分 / 金额 / 用量 / 刷新时间） ─────── */

function fmtTime(iso) {
  if (!iso) return '—'
  const d = new Date(iso)
  if (isNaN(d.getTime())) return '—'
  return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds())
}

function Balances() {
  const f = useFetch({ plugin: BAL_PLUGIN, path: '/balances' }, 600000)
  const data = f.data
  const wb = data && data.workbuddy
  const ds = data && data.deepseek
  const cx = data && data.codex
  const wks = (cx && cx.ok && cx.windows) || []
  const w0 = wks.find((w) => /week|周/i.test(String((w && w.label) || ''))) || wks[0] || null

  const head = jsxs('div', { className: 'wb-bar', children: [
    jsx('span', { className: 'wb-bar-t', children: '余额与用量' }),
    jsx('span', { className: f.busy ? 'wb-ib on' : 'wb-ib', title: '刷新', onClick: f.refresh, children: jsx(IcoRefresh, { key: 'r' }) })
  ] })

  let inner
  if (f.loading) {
    inner = jsx('div', { className: 'wb-empty', children: '正在查询余额…' })
  } else if (f.err && !data) {
    inner = jsx('div', { className: 'wb-err', children: '余额查询失败：' + f.err })
  } else if (!data) {
    inner = jsx('div', { className: 'wb-empty', children: '没有余额数据。' })
  } else {
    // 1) WorkBuddy 剩余积分
    const wbVal = wb && wb.ok ? fmtNum(wb.remain) + ' 积分' : '—'
    const wbSub = wb && wb.ok ? ((wb.plan || '') + (wb.total ? ' · 总 ' + fmtNum(wb.total, 0) + ' · 已用 ' + fmtNum(wb.used, 0) : '') + (Array.isArray(wb.groups) && wb.groups.length ? ' · ' + wb.groups.filter((g) => g.total > 0).map((g) => g.name.replace('积分', '') + ' ' + fmtNum(g.remain, 0) + '/' + fmtNum(g.total, 0)).join('、') : '')) : ((wb && wb.error) || '不可用')
    // 2) DeepSeek 余额金额
    const dsVal = ds && ds.ok ? (ds.currency === 'CNY' ? '¥' : '$') + fmtNum(ds.total) : '—'
    const dsSub = ds && ds.ok ? (ds.available ? '可用' : '余额不足') + (ds.topped_up != null ? ' · 充值 ' + fmtNum(ds.topped_up) + ' / 赠送 ' + fmtNum(ds.granted) : '') : ((ds && ds.error) || '不可用')
    // 3) Codex 用量
    let cxVal = '—'
    let cxSub = (cx && cx.error) || '不可用'
    if (cx && cx.ok) {
      if (w0 && w0.used_percent != null) {
        const used = Number(w0.used_percent)
        const left = Math.max(0, 100 - used)
        cxVal = '剩 ' + fmtNum(left, 0) + '%'
        cxSub = '周额度 · 已用 ' + fmtNum(used, 0) + '%' + (cx.plan ? ' · ' + cx.plan : '') + (w0.reset_at ? ' · ' + resetOf(w0.reset_at) + ' 重置' : '')
      } else {
        cxVal = cx.plan || '正常'
        cxSub = cx.plan || ''
      }
    }
    const rows = [
      { k: 'WorkBuddy 剩余积分', v: wbVal, s: wbSub, ok: !!(wb && wb.ok), cls: 'wb-big' },
      { k: 'DeepSeek 官方 API 余额', v: dsVal, s: dsSub, ok: !!(ds && ds.ok), cls: 'wb-big' },
      { k: 'GPT 周剩余用量', v: cxVal, s: cxSub, ok: !!(cx && cx.ok), cls: 'wb-big' }
    ]
    inner = jsxs('div', { className: 'wb-list', children: [
      rows.map((r) => jsxs('div', { className: 'wb-item', children: [
        jsx('div', { className: 'wb-item-k', children: r.k }),
        jsx('div', { className: r.cls ? 'wb-item-v wb-big' : 'wb-item-v', children: r.v }),
        jsx('div', { className: r.ok ? 'wb-item-s' : 'wb-item-s bad', children: r.s })
      ] }, r.k)),
      f.err ? jsx('div', { className: 'wb-err', children: '刷新失败：' + f.err }) : null,
      jsxs('div', { className: 'wb-foot', children: [
        jsx('span', { children: '刷新时间：' + fmtTime(data.fetched_at) }),
        jsx('span', { className: 'wb-foot-a', onClick: f.refresh, children: f.busy ? '刷新中…' : '立即刷新' })
      ] })
    ] })
  }

  return jsxs('div', { className: 'wb-wrap', children: [jsx('style', { children: CSS }), head, jsx('div', { className: 'wb-body', children: inner })] })
}


/* ── 面板 B：Token 活动（v4，参照 Codex 桌面端：克制的中性炭黑 + 细分隔线 + 蓝色热力图） ── */

function fmtBig(n) {
  const v = Number(n)
  if (!isFinite(v)) return '—'
  if (v >= 1e8) return (v / 1e8).toFixed(2).replace(/\.?0+$/, '') + '亿'
  if (v >= 1e4) return (v / 1e4).toFixed(1).replace(/\.0+$/, '') + '万'
  return fmtNum(Math.round(v), 0)
}
function dstr(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) }

function buildWeeks(todayStr) {
  const parts = String(todayStr || '').split('-').map(Number)
  const today = parts.length === 3 ? new Date(parts[0], parts[1] - 1, parts[2]) : new Date()
  const start = new Date(today); start.setDate(start.getDate() - 364); start.setDate(start.getDate() - start.getDay())
  const end = new Date(today); end.setDate(end.getDate() + (6 - end.getDay()))
  const cols = []; let week = []; const cur = new Date(start)
  while (cur <= end) {
    week.push({ date: dstr(cur), future: cur > today })
    if (cur.getDay() === 6) { cols.push(week); week = [] }
    cur.setDate(cur.getDate() + 1)
  }
  if (week.length) cols.push(week)
  return { cols, total: cols.length, today: dstr(today) }
}

/* Codex 的蓝阶：未使用=中性炭灰，随后由深海军蓝到浅天蓝 */
const HEAT = ['rgba(255,255,255,.05)', '#123B69', '#1D65B8', '#3D9AE8', '#58B4F2', '#A8DDFD']
const HEAT_LIGHT = ['rgba(0,0,0,.05)', '#BBDDF7', '#7FC0EF', '#3D9AE8', '#1D65B8', '#123B69']
const CH = { wb: '#3fb950', ds: '#3D9AE8', cx: '#B58CFF' }

function levelOf(v, max) {
  if (!v || v <= 0) return 0
  if (!max || max <= 0) return 1
  const r = v / max
  return r < 0.05 ? 1 : r < 0.15 ? 2 : r < 0.35 ? 3 : r < 0.65 ? 4 : 5
}

const CSS_B = `
.wx-wrap { display:flex; flex-direction:column; height:100%; min-height:0; color:var(--ui-text-primary, inherit); }
.wx-bar { flex:0 0 auto; display:flex; align-items:center; gap:4px; padding:9px 10px 2px 12px; }
.wx-t { font-size:13.5px; font-weight:650; letter-spacing:.01em; margin-right:auto; }
.wx-ib { display:inline-flex; align-items:center; justify-content:center; width:24px; height:24px; border-radius:6px; color:var(--ui-text-tertiary, #8a8a8a); cursor:pointer; flex:0 0 auto; }
.wx-ib:hover { background:rgba(255,255,255,.06); color:var(--ui-text-primary, inherit); }
.wx-ib.on svg { animation: wb-spin .9s linear infinite; }
.wx-note { flex:0 0 auto; display:flex; align-items:center; gap:5px; margin:0 12px 2px; padding:3px 8px; border-radius:6px; font-size:10.5px; line-height:1.5; color:var(--ui-text-secondary, #9a9a9a); background:color-mix(in srgb, var(--ui-text-primary, #888) 7%, transparent); }
.wx-note.ok { color:#7fb58a; background:rgba(127,181,138,.10); }
.wx-note.fail { color:#e0a35c; background:rgba(224,163,92,.10); }
.wx-note.running { color:var(--ui-text-secondary, #9a9a9a); }
.wx-tabs { display:flex; align-items:center; gap:11px; padding:2px 12px 4px; }
.wx-tab { font-size:11px; color:rgba(255,255,255,.42); cursor:pointer; font-weight:450; user-select:none; }
.wx-tab:hover { color:rgba(255,255,255,.7); }
.wx-tab.on { color:rgba(255,255,255,.9); font-weight:600; }

.wx-main { flex:0 1 auto; min-height:0; overflow-y:auto; padding:0 10px 8px; }

/* Codex 统计条：略亮一档的炭黑、8px 圆角、极淡描边、细竖线分隔、数字亮而克制、标签灰而小 */
.wx-stats { display:flex; align-items:stretch; padding:7px 0 6px; border-radius:9px; background:rgba(255,255,255,.035); box-shadow: inset 0 0 0 1px rgba(255,255,255,.045); margin-top:3px; }
.wx-stat { flex:1 1 0; min-width:0; text-align:center; padding:0 2px; position:relative; }
.wx-stat + .wx-stat::before { content:''; position:absolute; left:0; top:15%; bottom:15%; width:1px; background:rgba(255,255,255,.075); }
.wx-stat b { display:block; font-size:13px; font-weight:600; line-height:1.25; color:rgba(255,255,255,.92); font-variant-numeric:tabular-nums; letter-spacing:-.005em; white-space:nowrap; }
.wx-stat span { display:block; margin-top:1px; font-size:9.5px; line-height:1.2; color:rgba(255,255,255,.44); white-space:nowrap; }

.wx-chart { margin:7px 1px 0; }
.wx-heat { display:block; width:100%; }
.wx-months { position:relative; height:12px; margin-top:2px; }
.wx-months span { position:absolute; top:0; font-size:9px; color:rgba(255,255,255,.4); white-space:nowrap; transform:translateX(-1px); }
.wx-bwrap { position:relative; }
.wx-bars { display:flex; align-items:flex-end; gap:3px; height:64px; padding-top:2px; }
.wx-bcol { flex:1 1 0; min-width:0; display:flex; flex-direction:column; align-items:center; gap:3px; height:100%; justify-content:flex-end; cursor:default; }
.wx-bcol i { display:block; width:100%; max-width:14px; border-radius:2px 2px 1px 1px; background:#3D9AE8; opacity:.9; transition:opacity .12s ease, background .12s ease; }
.wx-bcol.on i { opacity:1; background:#62b6f7; }
.wx-bcol span { font-size:8.5px; color:rgba(255,255,255,.38); white-space:nowrap; transition:color .12s ease; }
.wx-bcol.on span { color:rgba(255,255,255,.78); }
/* 悬停提示：仿 Codex 的深色小浮层（日期灰小字 + 数值白字 + 精确数更小） */
.wx-tip { position:absolute; bottom:14px; transform:translateX(-50%); z-index:6; pointer-events:none; padding:6px 9px 7px; border-radius:7px; background:#26282c; box-shadow:0 6px 18px rgba(0,0,0,.5), inset 0 0 0 1px rgba(255,255,255,.12); white-space:nowrap; text-align:left; line-height:1.25; }
.wx-tip.l { left:0 !important; transform:none; }
.wx-tip.r { left:auto !important; right:0; transform:none; }
.wx-tip b { display:block; font-size:10px; font-weight:500; color:rgba(255,255,255,.62); letter-spacing:.01em; }
.wx-tip span { display:block; margin-top:2px; font-size:13px; font-weight:650; color:#fff; font-variant-numeric:tabular-nums; letter-spacing:-.01em; }
.wx-tip small { display:block; margin-top:1px; font-size:9px; font-weight:400; color:rgba(255,255,255,.42); font-variant-numeric:tabular-nums; }

/* 消耗来源：中性表面 + 顶部细线分组标题（Codex 的 section 风格） */
.wx-sec { margin-top:9px; }
.wx-sec-h { display:flex; align-items:baseline; gap:6px; padding:0 1px 3px; }
.wx-sec-t { flex:0 0 auto; font-size:13px; font-weight:650; color:rgba(255,255,255,.9); letter-spacing:.01em; white-space:nowrap; }
.wx-sec-x { flex:0 1 auto; margin-left:auto; min-width:0; font-size:9px; letter-spacing:-.01em; color:rgba(255,255,255,.4); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.wx-card { border-radius:9px; background:rgba(255,255,255,.028); box-shadow: inset 0 0 0 1px rgba(255,255,255,.04); }
.wx-cols { display:flex; gap:0; }
.wx-col { flex:1 1 0; min-width:0; padding:2px 7px 5px; }
.wx-col.wx-col2 { flex:1 1 0; }
.wx-split { flex:0 0 9px; align-self:stretch; cursor:col-resize; display:flex; align-items:center; justify-content:center; touch-action:none; user-select:none; -webkit-user-select:none; }
.wx-split i { display:block; width:1px; height:100%; background:rgba(255,255,255,.08); transition:background .12s ease, width .12s ease; border-radius:1px; }
.wx-split:hover i, .wx-split.on i { width:2px; background:rgba(255,255,255,.34); }
.wx-col-h { display:flex; align-items:baseline; gap:5px; padding:6px 0 3px; font-size:11.5px; font-weight:600; color:rgba(255,255,255,.62); }
.wx-col-h small { margin-left:auto; font-weight:400; font-size:9px; color:rgba(255,255,255,.34); }

.wx-r { padding:5px 0 5px; height:38px; box-sizing:border-box; display:flex; flex-direction:column; justify-content:flex-start; overflow:hidden; }
.wx-r.wx-ra { height:48px; }
.wx-r + .wx-r { border-top:1px solid rgba(255,255,255,.055); }
.wx-r1 { display:flex; align-items:baseline; gap:4px; min-width:0; height:18px; line-height:18px; }
.wx-dot { flex:0 0 auto; width:6px; height:6px; border-radius:2px; transform:translateY(-1px); }
.wx-n { flex:1 1 auto; min-width:0; font-size:11px; font-weight:600; letter-spacing:-.01em; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; line-height:18px; }
.wx-v { flex:0 0 auto; font-size:10.5px; font-weight:500; font-variant-numeric:tabular-nums; letter-spacing:0; color:rgba(255,255,255,.55); line-height:18px; }
.wx-pb { flex:0 0 auto; margin-top:2px; height:5px; border-radius:3px; background:rgba(255,255,255,.09); box-shadow: inset 0 0 0 1px rgba(255,255,255,.05); overflow:hidden; }
.wx-pb i { display:block; height:100%; border-radius:3px; min-width:2px; }
.wx-r2 { display:flex; align-items:baseline; gap:5px; margin-top:4px; min-width:0; height:15px; line-height:15px; }
.wx-tag { flex:0 0 auto; font-size:9.5px; font-weight:600; letter-spacing:.01em; white-space:nowrap; }
.wx-meta { flex:1 1 auto; min-width:0; text-align:right; font-size:11px; color:rgba(255,255,255,.6); font-variant-numeric:tabular-nums; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.wx-sub { margin-top:2px; height:13px; line-height:13px; font-size:9px; color:rgba(255,255,255,.4); font-variant-numeric:tabular-nums; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.wx-foot { margin:7px 1px 0; font-size:9px; line-height:1.5; color:rgba(255,255,255,.32); }


/* 剩余额度柱：大字余额 + 剩余占比条 + 小字说明 */
.wx-quota { margin-top:4px; padding:1px 11px 2px; border-radius:10px; background:rgba(255,255,255,.03); box-shadow: inset 0 0 0 1px rgba(255,255,255,.05); }
.wx-q { padding:7px 0 7px; }
.wx-q + .wx-q { border-top:1px solid rgba(255,255,255,.06); }
.wx-q1 { display:flex; align-items:baseline; gap:8px; }
.wx-qk { margin-right:auto; font-size:11px; color:rgba(255,255,255,.55); white-space:nowrap; }
.wx-qv { flex:0 0 auto; font-size:23px; font-weight:750; line-height:1.08; letter-spacing:-.01em; font-variant-numeric:tabular-nums; color:rgba(255,255,255,.96); white-space:nowrap; }
.wx-qv small { margin-left:3px; font-size:11px; font-weight:500; color:rgba(255,255,255,.5); }
.wx-qb { margin-top:6px; height:7px; border-radius:4px; background:rgba(255,255,255,.08); overflow:hidden; box-shadow: inset 0 0 0 1px rgba(255,255,255,.04); }
.wx-qb i { display:block; height:100%; border-radius:4px; }
.wx-qb.na { background:repeating-linear-gradient(135deg, rgba(255,255,255,.11) 0 4px, rgba(255,255,255,.035) 4px 8px); }
.wx-qs { margin-top:4px; font-size:10px; line-height:1.35; color:rgba(255,255,255,.44); font-variant-numeric:tabular-nums; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
/* 具体 Token 数字：小字放柱状图下面 */
.wx-detail { margin:6px 1px 0; font-size:10px; line-height:1.5; color:rgba(255,255,255,.46); font-variant-numeric:tabular-nums; letter-spacing:0; }
.wx-err { margin:4px 12px; padding:7px 9px; border-radius:8px; font-size:11px; line-height:1.5; color:#e5484d; background:rgba(229,72,77,.1); word-break:break-word; }
.wx-empty { padding:18px 14px; font-size:11.5px; line-height:1.8; color:var(--ui-text-tertiary, #8a8a8a); text-align:center; }
`

/* 热力图：SVG + viewBox，宽度自适应面板；悬停用原生 title 提示 */
function Heatmap({ daily }) {
  const weeks = buildWeeks(daily ? daily.today : '')
  const days = daily && daily.days ? daily.days : {}
  let max = 0
  Object.keys(days).forEach((k) => { if (days[k].total > max) max = days[k].total })
  const cw = 10, gap = 3.2, step = cw + gap
  const W = weeks.total * step, H = 7 * step
  const rects = []
  const months = []
  let lastM = -1
  weeks.cols.forEach((col, ci) => {
    const first = col[0]
    if (first && !first.future) {
      const mm = Number(first.date.slice(5, 7))
      if (mm !== lastM) { months.push({ ci, label: mm + '月' }); lastM = mm }
    }
    col.forEach((d, ri) => {
      const rec = days[d.date]
      const v = rec ? rec.total : 0
      const lv = d.future ? -1 : levelOf(v, max)
      const tip = d.date.slice(5).replace('-', '/') + '  ' + (v > 0 ? fmtBig(v) + ' Token · 入 ' + fmtBig(rec.in) + ' 出 ' + fmtBig(rec.out) + ' · ' + rec.calls + ' 次' : '没有活动')
      rects.push(jsx('rect', { x: ci * step, y: ri * step, width: cw, height: cw, rx: 2, fill: lv < 0 ? 'transparent' : HEAT[lv], children: jsx('title', { children: tip }) }, d.date))
    })
  })
  return jsxs('div', { children: [
    jsx('svg', { className: 'wx-heat', viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': '过去一年每日 Token 热力图', children: rects }),
    jsx('div', { className: 'wx-months', children: months.map((m) => jsx('span', { style: { left: (m.ci / weeks.total * 100) + '%' }, children: m.label }, m.ci)) })
  ] })
}

function Bars({ items }) {
  const max = items.reduce((m, it) => Math.max(m, it.value), 0) || 1
  const [hov, setHov] = useState(null)
  const n = items.length || 1
  const cur = hov != null && hov >= 0 && hov < items.length ? items[hov] : null
  return jsxs('div', { className: 'wx-bwrap', onMouseLeave: () => setHov(null), children: [
    cur ? jsxs('div', { className: 'wx-tip' + (hov + 0.5 < n * 0.16 ? ' l' : hov + 0.5 > n * 0.84 ? ' r' : ''), style: { left: ((hov + 0.5) / n * 100) + '%' }, children: [
      jsx('b', { children: cur.tip1 || cur.label }),
      jsx('span', { children: cur.tip2 || (fmtBig(cur.value) + ' 个 Token') }),
      cur.tip3 ? jsx('small', { children: cur.tip3 }) : null
    ] }) : null,
    jsx('div', { className: 'wx-bars', onMouseLeave: () => setHov(null), children: items.map((it, i) => jsxs('div', { className: hov === i ? 'wx-bcol on' : 'wx-bcol', onMouseEnter: () => setHov(i), children: [
      jsx('i', { style: { height: (it.value > 0 ? Math.max(2, Math.round(it.value / max * 100)) : 0) + '%' } }),
      jsx('span', { children: (n > 10 && i % 2 === 1) ? '\u00a0' : it.label })
    ] }, it.key || it.label)) })
  ] })
}

/* 渠道：WorkBuddy 中转 / 官方 DeepSeek API / Codex 订阅 */
const HIDE_MIN_TOKENS = 1e6   // 累计不足 100 万 Token 的模型先不占行；用到 100 万自动出现
function kindOf(prov, model) {
  const m = String(model || '')
  if (prov === 'deepseek') return 'ds'
  if (prov === 'openai-codex') return 'cx'
  if (prov === 'custom' || prov === 'workbuddy') return 'wb'
  if (/^gpt-|codex/i.test(m)) return 'cx'
  if (m === 'deepseek-flash') return 'ds'
  return 'wb'
}
const PROV_LABEL = { wb: 'WorkBuddy 中转', ds: '官方 DeepSeek API', cx: 'Codex 订阅' }

/* 模型分布 / 各智能体：两列默认各一半，中间分隔线可拖动（22%~78%），双击恢复一半一半 */
const COLFRAC_KEY = '***'
function loadColFrac() {
  try {
    const v = parseFloat(localStorage.getItem(COLFRAC_KEY))
    if (v >= 0.22 && v <= 0.78) return v
  } catch (e) {}
  return 0.5
}

function FlashFees({value:v}) {
  const muted = {fontSize:'11px',opacity:.8,lineHeight:1.6}
  const line=(a,b,key)=>jsxs('div',{style:{display:'flex',justifyContent:'space-between',gap:'6px',padding:'2px 0',overflowWrap:'anywhere'},children:[jsx('span',{children:a}),jsx('span',{style:{fontVariantNumeric:'tabular-nums',textAlign:'right'},children:b})]},key)
  const fee=n=>n==null?'未计':('¥'+Number(n).toFixed(4))
  const rate=r=>r.inp?(100*r.hit/r.inp).toFixed(1)+'%':'—'
  const kind={work:'前台任务',review:'后台复盘',unknown:'未归类',summary:'压缩摘要',aux:'其他辅助'}
  const part=(s,items)=>jsxs('details',{style:{marginTop:'5px'},children:[jsx('summary',{style:{cursor:'pointer'},children:s}),...items]},s)
  if (!v || v.error) return jsx('div',{style:muted,children:'Flash 费用分析暂不可用，原用量照常显示。'})
  const t=v.totals||{}
  return jsxs('details',{style:{padding:'8px 10px',border:'1px solid #8884',borderRadius:'8px',marginTop:'8px',fontSize:'12px',lineHeight:1.5},children:[
    jsx('summary',{style:{cursor:'pointer',fontWeight:600},children:'今日 DeepSeek Flash · 已识别估算 '+fee(t.fee)+' · 命中 '+rate(t)}),
    line('调用 '+(t.calls||0)+' 次','压缩 '+v.compression.length+' 次','cnt'),
    ...['work','review','unknown','summary','aux'].map(k=>line(kind[k],fee(v.by_kind[k]),k)),
    part('各智能体',v.agents.map((x,i)=>line(x.name,fee(x.fee)+' · '+rate(x),i))),
    part('各对话 · 编号末八位',v.sessions.map((x,i)=>line(x.agent+' · '+x.sid,fee(x.fee)+' · '+rate(x),i))),
    part('单次费用最高的五笔',v.highest.map((x,i)=>line(x.at+' '+x.sid+' '+kind[x.kind],fee(x.fee),i))),
    part('压缩前后相邻调用 · '+v.compression.length+' 次',v.compression.map((x,i)=>line(x.at+' '+x.sid+' '+kind[x.kind]+' · 阈值 '+(x.limit||'—'),fee(x.prev?.fee)+' → '+fee(x.next?.fee),i))),
    jsx('div',{style:muted,children:v.day+' 北京时间。按工作日峰谷价估算，未校正节假日。仅统计本机可识别的官方 Flash 日志。完整计数且无命中字段的 '+(v.cold||0)+' 笔按零命中估算。跳过 '+v.skipped+' 条不完整记录或文件，预热及未记录的辅助费用不计入，实际金额以账单为准。复盘按回合推断，压缩相邻费用已含在各类中。'})
  ]})
}

function Usage() {
  const f = useFetch({ plugin: BAL_PLUGIN, path: '/daily' }, 600000)
  const bal = useFetch({ plugin: BAL_PLUGIN, path: '/balances' }, 600000)
  const [view, setView] = useState(0)
  const [heatLight, setHeatLight] = useState(false)
  const [colFrac, setColFrac] = useState(loadColFrac)
  const [colDrag, setColDrag] = useState(false)
  const colBoxRef = useRef(null)
  const colDown = (e) => {
    e.preventDefault()
    const box = colBoxRef.current
    if (!box) return
    const rect = box.getBoundingClientRect()
    const usable = Math.max(1, (rect.width || 390) - 9)
    const g = { x: e.clientX, frac: colFrac, usable, last: colFrac, id: e.pointerId }
    try { if (e.currentTarget && e.currentTarget.setPointerCapture && e.pointerId != null) e.currentTarget.setPointerCapture(e.pointerId) } catch (err) {}
    setColDrag(true)
    const move = (ev) => {
      if (g.id != null && ev.pointerId != null && ev.pointerId !== g.id) return
      const f = Math.min(0.78, Math.max(0.22, g.frac + (ev.clientX - g.x) / g.usable))
      g.last = f
      setColFrac(f)
    }
    const up = () => {
      setColDrag(false)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      try { localStorage.setItem(COLFRAC_KEY, g.last.toFixed(4)) } catch (err) {}
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }
  const colReset = () => { setColFrac(0.5); try { localStorage.setItem(COLFRAC_KEY, '0.5') } catch (e) {} }
  const colPct = (colFrac * 100).toFixed(2)
  useEffect(() => {
    try {
      const cs = getComputedStyle(document.documentElement)
      const bg = cs.getPropertyValue('--ui-bg-primary') || cs.getPropertyValue('--background') || ''
      const m = String(bg).match(/rgba?\((\d+)[,\s]+(\d+)[,\s]+(\d+)/)
      if (m) { const lum = (Number(m[1]) * 0.299 + Number(m[2]) * 0.587 + Number(m[3]) * 0.114) / 255; setHeatLight(lum > 0.55) }
    } catch (e) {}
  }, [])
  const data = f.data
  const [refNote, setRefNote] = useState(null)
  const refreshing = f.busy || bal.busy
  const doRefresh = async () => {
    if (refreshing) return
    const t0 = Date.now()
    setRefNote({ state: 'running', at: t0 })
    let a = null
    let b = null
    try {
      const rs = await Promise.all([f.refresh(), bal.refresh()])
      a = rs[0]; b = rs[1]
    } catch (e) {}
    const ok = !!(a && a.ok && b && b.ok)
    const at = Date.now()
    setRefNote({ state: ok ? 'ok' : 'fail', at, ms: at - t0 })
    try {
      if (host && typeof host.notify === 'function') {
        host.notify({
          kind: 'info',
          message: ok
            ? '00活动与用量：已刷新（' + clockOf(new Date(at).toISOString()).slice(0, 8) + '）'
            : '00活动与用量：刷新没成功，仍显示之前的统计'
        })
      }
    } catch (e) {}
  }
  const noteText = refNote
    ? refNote.state === 'running'
      ? '正在刷新用量与余额…'
      : refNote.state === 'ok'
        ? '✓ 已刷新 ' + clockOf(new Date(refNote.at).toISOString()).slice(0, 8) + ' · 用时 ' + ((refNote.ms || 0) / 1000).toFixed(1) + ' 秒'
        : '刷新失败，仍显示之前统计的用量' + (bal.err || f.err ? '（' + String(bal.err || f.err).slice(0, 80) + '）' : '')
    : ''
  const head = jsxs('div', { className: 'wx-bar', children: [
    jsx('span', { className: 'wx-t', children: 'Token 消耗' }),
    jsx('span', { className: refreshing ? 'wx-ib on' : 'wx-ib', title: refreshing ? '正在刷新…' : '立即刷新', 'aria-label': '刷新用量与余额', onClick: doRefresh, children: jsx(IcoRefresh, { key: 'r' }) })
  ] })
  const shell = (inner) => jsxs('div', { className: 'wx-wrap', children: [jsx('style', { children: CSS + CSS_B }), head, noteText ? jsx('div', { className: 'wx-note ' + ((refNote && refNote.state) || ''), children: noteText }) : null, jsx('div', { className: 'wx-main', children: inner })] })
  if (f.loading) return shell(jsx('div', { className: 'wx-empty', children: '正在统计 Token 活动…' }))
  if (f.err && !data) return shell(jsx('div', { className: 'wx-err', children: 'Token 统计读取失败：' + f.err }))
  if (!data || data.ok === false) return shell(jsx('div', { className: 'wx-err', children: 'Token 统计不可用：' + ((data && data.error) || '无数据') }))

  const T = data.totals || { in: 0, out: 0, cache: 0, calls: 0, total: 0 }
  const days = data.days || {}
  const dayKeys = Object.keys(days).sort()
  const maxDay = dayKeys.reduce((m, k) => Math.max(m, days[k].total), 0)
  const activeDays = dayKeys.filter((k) => days[k].total > 0).length
  const todayRec = days[data.today] || { total: 0 }

  // 渠道汇总 + 模型行（不足 100 万 Token 的不显示，用够了自动出现）
  const mp = Array.isArray(data.model_providers) ? data.model_providers : Object.keys(data.models || {}).map((k) => ({ model: k, provider: '', total: data.models[k] }))
  const merged = { wb: 0, ds: 0, cx: 0 }
  mp.forEach((r) => { merged[kindOf(r.provider, r.model)] += Number(r.total || 0) })
  const rows = mp.filter((r) => Number(r.total || 0) >= HIDE_MIN_TOKENS).map((r) => ({ key: r.model + '|' + r.provider, model: r.model, kind: kindOf(r.provider, r.model), total: Number(r.total || 0) })).sort((a, b) => b.total - a.total)
  const rMax = rows.length ? rows[0].total : 0
  const agents = (data.agents || []).filter((a) => (a.in + a.out) > 0).slice().sort((a, b) => (b.in + b.out) - (a.in + a.out))
  const aMax = agents.length ? Math.max(...agents.map((a) => a.in + a.out)) : 0

  // 渠道附带信息：官方 DeepSeek 看余额、WorkBuddy 看剩余积分、Codex 看剩余百分比
  const b = bal.data || {}
  const wb = b.workbuddy, ds = b.deepseek, cx = b.codex
  function metaOf(kind) {
    if (bal.loading && !bal.data) return '查询中…'
    if (kind === 'wb') {
      if (wb && wb.ok) {
        if (wb.total) return '剩 ' + fmtNum(wb.remain) + ' / ' + fmtNum(wb.total, 0) + ' credits · 已用 ' + fmtNum(wb.used, 0)
        return '剩 ' + fmtNum(wb.remain) + ' credits' + (wb.plan ? ' · ' + wb.plan : '')
      }
      return (wb && wb.error) ? ('积分不可用') : '积分 —'
    }
    if (kind === 'ds') {
      if (ds && ds.ok) return '余额 ' + (ds.currency === 'CNY' ? '¥' : '$') + fmtNum(ds.total) + (ds.topped_up != null ? '（充值 ' + fmtNum(ds.topped_up) + ' · 赠送 ' + fmtNum(ds.granted) + '）' : '')
      return (ds && ds.error) ? ('余额不可用') : '余额 —'
    }
    if (cx && cx.ok) {
      const w0 = cx.windows && cx.windows[0] ? cx.windows[0] : null
      if (w0 && w0.used_percent != null) {
        const left = Math.max(0, 100 - Number(w0.used_percent))
        return '剩余 ' + fmtNum(left, 0) + '%' + (w0.reset_at ? ' · ' + resetOf(w0.reset_at) + ' 重置' : '')
      }
      return cx.plan || '正常'
    }
    return (cx && cx.error) ? '用量不可用' : '用量 —'
  }

  // 剩余额度（图二的三项，做成柱状剩余条；DeepSeek 余额制没有固定总额，用斜纹轨道）
  const bOK = (x) => !!(x && x.ok)
  const wks = (cx && cx.ok && cx.windows) || []
  const wk = wks.find((q) => /week|周/i.test(String((q && q.label) || ''))) || wks[0] || null
  const wbPct = bOK(wb) && wb.total ? Math.max(0, Math.min(100, (Number(wb.remain) / Number(wb.total)) * 100)) : null
  const cxLeft = wk && wk.used_percent != null ? Math.max(0, 100 - Number(wk.used_percent)) : null
  const cxUsed = wk && wk.used_percent != null ? Number(wk.used_percent) : null
  const dsSym = ds && ds.currency === 'CNY' ? '¥' : '$'
  const DS_FULL = 100
  const dsPct = bOK(ds) && isFinite(Number(ds.total)) ? Math.max(0, Math.min(100, Number(ds.total) / DS_FULL * 100)) : null
  const quots = [
    { k: 'GPT 周剩余用量', v: cxLeft != null ? '剩 ' + fmtNum(cxLeft, 0) + '%' : '—', u: '', pct: cxLeft, color: (cxLeft != null && cxLeft < 10) ? '#e5484d' : '#3D9AE8',
      sub: (bOK(cx) && wk) ? ('周额度 · 已用 ' + fmtNum(cxUsed, 0) + '%' + (cx.plan ? ' · ' + cx.plan : '') + (wk.reset_at ? ' · ' + resetOf(wk.reset_at) + ' 重置' : '')) : (bOK(cx) ? (cx.plan || '已连接') : (cx && cx.error ? '用量读不到' : '查询中…')) },
    { k: 'DeepSeek 官方 API 余额', v: bOK(ds) ? dsSym + fmtNum(ds.total) : '—', u: '', pct: dsPct, color: '#39b37a',
      sub: bOK(ds) ? ('按 ' + dsSym + DS_FULL + ' 满额算 ' + (dsPct != null ? fmtNum(dsPct, 1) + '%' : '—') + ' · 充值 ' + fmtNum(Number(ds.topped_up || 0)) + ' · 赠送 ' + fmtNum(Number(ds.granted || 0))) : (ds && ds.error ? '余额读不到' : '查询中…') },
    { k: 'WorkBuddy 剩余积分', v: bOK(wb) ? fmtNum(wb.remain) : '—', u: bOK(wb) ? '积分' : '', pct: wbPct, color: '#f0a234',
      sub: bOK(wb) ? (wb.total ? '剩 ' + (wbPct != null ? (wbPct < 10 ? wbPct.toFixed(1) : fmtNum(wbPct, 0)) + '%' : '—') + ' · 已用 ' + fmtNum(Number(wb.used || 0), 0) + ' / ' + fmtNum(wb.total, 0) : (wb.plan || '已连接')) : (wb && wb.error ? '积分读不到' : '查询中…') }
  ]
  const meter = (q, i) => jsxs('div', { className: 'wx-q', children: [
    jsxs('div', { className: 'wx-q1', children: [
      jsx('span', { className: 'wx-qk', children: q.k }),
      jsxs('span', { className: 'wx-qv', children: [q.v, q.u ? jsx('small', { children: q.u }) : null] })
    ] }),
    jsx('div', { className: 'wx-qb' + (q.pct == null ? ' na' : ''), children: q.pct == null ? null : jsx('i', { style: { width: (q.pct <= 0 ? 0 : Math.max(1, q.pct)).toFixed(1) + '%', minWidth: q.pct <= 0 ? 0 : 3, background: q.color } }) }),
    jsx('div', { className: 'wx-qs', title: q.sub, children: q.sub })
  ] }, 'q' + i)

  // 视图数据
  let chart
  if (view === 0) {
    const items = []
    const tk = String(data.today || '')
    const base = new Date(tk.slice(0, 4) + '-' + tk.slice(5, 7) + '-' + tk.slice(8, 10) + 'T12:00:00Z')
    for (let i = 13; i >= 0; i--) {
      const d = new Date(base.getTime() - i * 86400000)
      const k = d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0')
      const v = (days[k] && days[k].total) || 0
      items.push({ key: k, label: k.slice(5).replace('-', '/'), value: v, tip1: Number(k.slice(5, 7)) + '月' + Number(k.slice(8, 10)) + '日', tip2: fmtBig(v) + ' 个 Token', tip3: fmtNum(v, 0) + ' 个（精确值）' })
    }
    chart = jsx(Bars, { items })
  } else if (view === 1) {
    const weeks = buildWeeks(data.today)
    const cols = weeks.cols
    const items = []
    for (let ci = Math.max(0, cols.length - 12); ci < cols.length; ci++) {
      let s = 0
      cols[ci].forEach((d) => { const r = days[d.date]; if (r && !d.future) s += r.total })
      let range = cols[ci][0].date.slice(5).replace('-', '/')
      for (let k2 = cols[ci].length - 1; k2 >= 0; k2--) { if (!cols[ci][k2].future) { range += '–' + cols[ci][k2].date.slice(5).replace('-', '/'); break } }
      items.push({ key: 'w' + ci, label: cols[ci][0].date.slice(5).replace('-', '/'), value: s, tip1: range + ' 当周', tip2: fmtBig(s) + ' 个 Token', tip3: fmtNum(s, 0) + ' 个（精确值）' })
    }
    chart = jsx(Bars, { items })
  } else {
    // 累计总量：每个有记录的日子一根柱，柱高=截至当天的累计 Token；悬停显示累计值与当日新增
    let acc = 0
    const items = dayKeys.map((k) => {
      const v = days[k].total
      acc += v
      return { key: k, label: k.slice(5).replace('-', '/'), value: acc, tip1: k.slice(0, 4) + '年' + Number(k.slice(5, 7)) + '月' + Number(k.slice(8, 10)) + '日 · 累计', tip2: fmtBig(acc) + ' 个 Token', tip3: '当日 +' + fmtBig(v) + '（' + fmtNum(v, 0) + '）' }
    })
    chart = jsx(Bars, { items })
  }

  return shell(jsxs('div', { children: [
    jsx('div', { className: 'wx-quota', title: '剩余额度：柱长=剩余占比（GPT 周剩余 / DeepSeek 余额按 ¥100 满额 / WorkBuddy 剩余积分）', children: quots.map(meter) }),
    jsx(FlashFees,{value:data.flash}),
    jsxs('div', { className: 'wx-tabs', style: { marginTop: '9px' }, children: [
      ['每天', 0], ['每周', 1], ['累计总量', 2]
    ].map(([lb, idx]) => jsx('span', { className: view === idx ? 'wx-tab on' : 'wx-tab', onClick: () => setView(idx), children: lb }, idx)) }),
    jsx('div', { className: 'wx-chart', children: chart }),
    jsx('div', { className: 'wx-detail', title: '输入 ' + fmtNum(T.in, 0) + ' · 输出 ' + fmtNum(T.out, 0) + ' · 缓存读取 ' + fmtNum(T.cache, 0) + '（不计入总数）', children: '累计 ' + fmtBig(T.total) + ' · 今日 ' + fmtBig(todayRec.total || 0) + ' · 单日峰值 ' + fmtBig(maxDay) + ' · 调用 ' + fmtNum(T.calls, 0) + ' 次' }),
    jsxs('div', { className: 'wx-sec', children: [
      jsxs('div', { className: 'wx-sec-h', children: [
        jsx('span', { className: 'wx-sec-t', children: '消耗来源' }),
        jsxs('span', { className: 'wx-sec-x', children: ['GPT ', fmtBig(merged.cx), '· DeepSeek ', fmtBig(merged.ds), '· WorkBuddy ', fmtBig(merged.wb)] })
      ] }),
      jsxs('div', { className: 'wx-card', children: [
        jsxs('div', { className: 'wx-cols', ref: colBoxRef, children: [
          jsxs('div', { className: 'wx-col', style: { flex: '0 0 calc(' + colPct + '% - ' + (colFrac * 9).toFixed(2) + 'px)' }, children: [
            jsxs('div', { className: 'wx-col-h', children: ['模型分布', jsx('small', { children: rows.length + ' 个模型' })] }),
            ...rows.map((r) => jsxs('div', { className: 'wx-r', children: [
              jsxs('div', { className: 'wx-r1', children: [
                jsx('span', { className: 'wx-dot', style: { background: CH[r.kind] } }),
                jsx('span', { className: 'wx-n', title: r.model + ' · ' + PROV_LABEL[r.kind], children: r.model }),
                jsx('span', { className: 'wx-v', children: fmtBig(r.total) })
              ] }),
              jsx('div', { className: 'wx-pb', children: jsx('i', { style: { width: Math.max(2, Math.round((r.total / rMax) * 100)) + '%', background: CH[r.kind] } }) })
            ] }, r.key))
          ] }),
          jsx('div', { className: colDrag ? 'wx-split on' : 'wx-split', title: '左右拖动调整两列宽度，双击恢复各一半', onPointerDown: colDown, onDoubleClick: colReset, children: jsx('i', {}) }),
          jsxs('div', { className: 'wx-col wx-col2', children: [
            jsxs('div', { className: 'wx-col-h', children: ['各智能体', jsx('small', { children: agents.length + ' 个智能体' })] }),
            ...agents.map((a) => jsxs('div', { className: 'wx-r wx-ra', title: a.name + ' · 入 ' + fmtBig(a.in) + ' · 出 ' + fmtBig(a.out) + ' · ' + fmtNum(a.calls, 0) + ' 次', children: [
              jsxs('div', { className: 'wx-r1', children: [
                jsx('span', { className: 'wx-n', children: a.name }),
                jsx('span', { className: 'wx-v', children: fmtBig(a.in + a.out) })
              ] }),
              jsx('div', { className: 'wx-pb', children: jsx('i', { style: { width: Math.max(2, Math.round(((a.in + a.out) / aMax) * 100)) + '%', background: '#8fa8c9' } }) }),
              jsxs('div', { className: 'wx-sub', children: ['入' + fmtBig(a.in) + '·出' + fmtBig(a.out)] })
            ] }, a.name))
          ] })
        ] })
      ] }),
      jsx('div', { className: 'wx-foot', children: '统计于 ' + clockOf(data.fetched_at) + ' · 活跃 ' + activeDays + ' 天 · 缓存 ' + fmtBig(T.cache) + '（不计入）· 仅列出累计 ≥100 万 Token 的模型，新模型用够会自动出现' })
    ] })
  ] }))
}


/* ── 内嵌：h00-activity-usage（活动面板，IIFE 隔离作用域） ───────────── */
const ActivityPlugin = (() => {
/**
 * 活动 (h00-activity-usage) —— 仿 GPT 桌面版 dot 右侧面板「活动」标签。
 *
 * 照 2026-12-24 dot 实机截图（深色）对齐：
 *  - 顶部：居中标题「活动」；右上角一个圆形按钮（筛选/重新整理菜单）。
 *  - 没有 emoji 方块、没有「状态 · 前缀」、没有按天分组、没有分割线。
 *  - 列表按状态分两组：进行中（空心灰圈）/ 已完成（实心灰圈 + 对勾）。
 *  - 每条：左侧状态圈 + 右侧两行（白色粗体标题；灰色一行「12月24日10:45：最近进展…」）。
 *  - 点开某条：返回 → 标题 → 摘要 →「进展」时间线（勾选圆点 + 竖线 + 时间）。
 *
 * 活动 = 用户正在推进的持续工作（不是一轮问答一条），由模型从当前对话归纳：
 *   host.request('session.history') → 新增轮次 + 旧活动 → 当前会话单次归纳。
 * 只显示当前对话（host.state.focusedStoredSessionId），只读。
 */


const ID = 'h00-activity-usage'
const FP_KEY = 'am.cache.v5'
const MIN_GAP_MS = 20000 // 两次模型归纳之间至少隔 20 秒
const RETRY_BASE_MS = 45000 // 整理失败后的自动重试退避：45 秒起，逐次翻倍
const RETRY_MAX_MS = 300000 // 最长 5 分钟重试一次（期间一直显示旧内容）

/* ── 文本清理 ─────────────────────────────────────────────────────── */

const QUIET = new Set(['hidden', 'internal_notification', 'process_complete', 'async_delegation_complete', 'failed_turn'])
const SKIP_PREFIX = ['[CONTEXT COMPACTION', '[PRIOR CONTEXT', '[OUT-OF-BAND', '[SYSTEM', "You've reached the maximum number of tool-calling iterations"]
// 助手回复里也可能夹着压缩/系统标记：摘要里一律不要
const SCAFFOLD = /\[(?:PRIOR CONTEXT|CONTEXT COMPACTION|END OF PRIOR CONTEXT|OUT-OF-BAND|SYSTEM)[^\]]*\]|[A-Z ]*COMPACTION SUMMARY[^\n]*/g

function rawText(m) {
  const c = m && (m.text ?? m.content)
  if (c == null) return ''
  if (Array.isArray(c)) return c.map((p) => (typeof p === 'string' ? p : p && (p.text || ''))).join('\n')
  return String(c)
}

function plain(text) {
  let s = String(text || '')
  s = s.replace(/@image:[^\s)]+/g, ' ')
  s = s.replace(/\[The user attached an image:[^\]]*\]/g, ' ')
  s = s.replace(/\[Image attached[^\]]*\]/g, ' ')
  s = s.replace(/\[Examine it with the vision_analyze tool[^\]]*\]/g, ' ')
  s = s.replace(/\[screenshot\]/g, ' ')
  s = s.replace(/```[\s\S]*?```/g, ' ')
  s = s.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
  s = s.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  s = s.replace(/https?:\/\/\S+/g, ' ')
  s = s.replace(/[#*`>_|~]+/g, ' ')
  s = s.replace(/\s+/g, ' ').trim()
  return s
}

function clip(s, n) {
  s = String(s || '').trim()
  return [...s].length <= n ? s : [...s].slice(0, n).join('') + '…'
}

/* ── 把对话压成给模型看的摘要 ─────────────────────────────────────── */

function buildDigest(messages, maxChars = 13000) {
  const list = Array.isArray(messages) ? messages : []
  const turns = []
  let cur = null
  for (const m of list) {
    if (!m || typeof m !== 'object') continue
    const role = m.role
    if (role !== 'user' && role !== 'assistant') continue
    if (m.display_kind && QUIET.has(m.display_kind)) continue
    let txt = plain(rawText(m))
    txt = txt.replace(SCAFFOLD, ' ').replace(/\s+/g, ' ').trim()
    if (!txt) continue
    if (role === 'user') {
      if (SKIP_PREFIX.some((p) => txt.startsWith(p))) continue
      if (/^(Earlier turns were compacted|This session is being continued|Summary of previous conversation)/i.test(txt)) continue
      if (/^\s*\[/.test(rawText(m)) && /(compacted|handoff|previous context window)/i.test(txt.slice(0, 400))) continue
      const ts = Number(m.timestamp ?? m.ts ?? 0) || 0
      cur = { ts, u: txt, a: '' }
      turns.push(cur)
    } else if (cur && !cur.a) {
      cur.a = txt
    }
  }
  // 同一句话被重发：只留最后一次
  const seen = new Set()
  const uniq = []
  for (let i = turns.length - 1; i >= 0; i--) {
    const k = turns[i].u.slice(0, 100)
    if (seen.has(k)) continue
    seen.add(k)
    uniq.push(turns[i])
  }
  uniq.reverse()
  // 从最新往前装，超过预算就停
  const lines = []
  let used = 0
  for (let i = uniq.length - 1; i >= 0; i--) {
    const t = uniq[i]
    const w = t.ts ? fmtWhen(t.ts) : ''
    let line = `【${i + 1}】${w ? w + ' ' : ''}用户：${clip(t.u, 220)}`
    if (t.a) line += `\n      助手：${clip(t.a, 200)}`
    if (used + line.length > maxChars) break
    used += line.length + 1
    lines.unshift(line)
  }
  return lines.join('\n')
}

function fmtWhen(ts) {
  const d = new Date(ts * 1000)
  const p = (n) => String(n).padStart(2, '0')
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/* ── 让模型归纳活动 ───────────────────────────────────────────────── */

const PROMPT = `你在给一个对话整理「活动」列表，模仿 GPT 桌面版 dot 的 Activity 面板。
「活动」= 用户正在推进的一件具体的事（如“打通京东淘宝商品页读取”“挑选护腰与腰靠”“整理读取方式实测记录”），通常跨多轮对话。

按“护腰采购”那次的标准来拆：粒度适中，一般 3~5 件，最多 6 件；宁缺毋滥，但不要把几件独立的事硬并成一条。
- 判断标准：用户提出的一个小目标 / 一条工作线 = 一件活动。同一目标下的具体步骤（查第几页、对比哪个型号、发哪条评论）写进该活动的 progress，不要另起一条。
- 不同的工作线分开列：比如“打通商品页读取方式”“挑选护腰”“整理实测记录”是三条，因为各自有独立的产出和进展。
- 寒暄、“继续”“好的”这类追问、一次性的问答、闲聊、单次命令都不是活动。

每件活动输出一个对象：
- emoji：留空字符串 ""
- title：像一件事的名字，中文 6~16 字，动词开头（“打通…”“挑选…”“整理…”），不要照抄用户原话，不要带句号
- status：ongoing（还在推进）｜ needs_attention（卡在等用户决定/授权/补充）｜ done（这件工作已经收尾、有结论、已交付）
- latest_update：第二行灰字的内容，写“现在到哪了”，40~60 字，可用分号分句；不要自己写日期时间，界面会加时间前缀
- summary：点开后看到的概括，一两句 60~120 字，说清目标、现状、下一步
- progress：按时间顺序列 2~6 个关键步骤，每步 {"when":"12-23 15:48","text":"8~18 字的步骤短语"}，when 用对话里出现过的真实时间（格式 MM-DD HH:MM）；最后一步对应当前最新进展

只输出一个 JSON 数组（[ {...}, {...} ]），不要解释、不要 markdown 代码块。`

function parseActs(text) {
  let raw = String(text || '').trim()
  raw = raw.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()
  const a = raw.indexOf('[')
  const b = raw.lastIndexOf(']')
  if (a >= 0 && b > a) raw = raw.slice(a, b + 1)
  let arr
  try {
    arr = JSON.parse(raw)
  } catch {
    raw = raw.replace(/[\u201c\u201d]/g, '"').replace(/[\u2018\u2019]/g, "'").replace(/,\s*([}\]])/g, '$1')
    arr = JSON.parse(raw)
  }
  if (!Array.isArray(arr)) throw new Error('模型没有返回数组')
  const states = new Set(['ongoing', 'needs_attention', 'done'])
  return arr
    .filter((x) => x && typeof x === 'object' && x.title)
    .map((x, i) => ({
      id: 'a' + i,
      emoji: String(x.emoji || '📌').slice(0, 8),
      title: String(x.title).trim(),
      status: states.has(x.status) ? x.status : 'ongoing',
      update: String(x.latest_update || x.latest || '').trim(),
      summary: String(x.summary || '').trim(),
      progress: Array.isArray(x.progress)
        ? x.progress.filter((p) => p && p.text).map((p) => ({ when: String(p.when || '').trim(), text: String(p.text).trim() }))
        : [],
      ts: 0
    }))
    .slice(0, 6)
    .map((a) => ({ ...a, ts: tsFromWhen(a.progress) || Math.floor(Date.now() / 1000) }))
}

// “12-24 00:08” → unix 秒（年份取当前年；解析不出来返回 0）
function tsFromWhen(progress) {
  const list = Array.isArray(progress) ? progress : []
  for (let i = list.length - 1; i >= 0; i--) {
    const m = /(\d{1,2})-(\d{1,2})\s+(\d{1,2}):(\d{2})/.exec(String(list[i].when || ''))
    if (m) {
      const now = new Date()
      const d = new Date(now.getFullYear(), Number(m[1]) - 1, Number(m[2]), Number(m[3]), Number(m[4]))
      const t = Math.floor(d.getTime() / 1000)
      if (t > 0) return t
    }
  }
  return 0
}

// dot 第二行里的时间前缀：“12月24日10:45”
function dotWhen(ts) {
  if (!ts) return ''
  const d = new Date(ts * 1000)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getMonth() + 1}月${d.getDate()}日${p(d.getHours())}:${p(d.getMinutes())}`
}

function dayLabel(ts) {
  const W = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  const d = new Date(ts * 1000)
  const t0 = new Date(ts * 1000); t0.setHours(0, 0, 0, 0)
  const n0 = new Date(); n0.setHours(0, 0, 0, 0)
  const diff = Math.round((n0 - t0) / 86400000)
  if (diff <= 0) return '今天'
  if (diff === 1) return '昨天'
  if (diff < 7) return W[d.getDay()]
  return `${d.getMonth() + 1}月${d.getDate()}日 ${W[d.getDay()]}`
}

/* ── 小工具 ───────────────────────────────────────────────────────── */

let S = null // ctx.storage
let BAL_REST = null // ctx.rest（本插件后端：/balances，底部余额用）

function loadCache() {
  try {
    return (S && S.get(FP_KEY, {})) || {}
  } catch {
    return {}
  }
}

function saveCache(sid, fp, acts) {
  try {
    const all = loadCache()
    const prev = all[sid]
    if (!Array.isArray(acts) || !acts.length) {
      // 永远不用空结果覆盖已有活动：保留上一次成功整理的内容和时间
      if (!prev || !Array.isArray(prev.acts) || !prev.acts.length) return
      all[sid] = { ...prev }
    } else {
      all[sid] = { fp, at: Date.now(), acts }
    }
    // 只留最近 12 个对话
    const keys = Object.keys(all).sort((a, b) => (all[b].at || 0) - (all[a].at || 0))
    for (const k of keys.slice(12)) delete all[k]
    S && S.set(FP_KEY, all)
  } catch {}
}

// 归纳失败时撤销“先占位”的指纹，下一次打开/回复结束才能自动重试。
function dropCache(sid) {
  try {
    const all = loadCache()
    delete all[sid]
    S && S.set(FP_KEY, all)
  } catch {}
}

/* ── 用户手动层：删除 / 标记完成 / 手动添加（按对话存，模型重新归纳也不丢） ── */

const USER_KEY = 'am.user.v1'

function loadUser() {
  try {
    return (S && S.get(USER_KEY, {})) || {}
  } catch {
    return {}
  }
}
function saveUser(u) {
  try {
    S && S.set(USER_KEY, u)
  } catch {}
}
function userOf(sid) {
  const x = loadUser()[sid]
  return {
    hidden: (x && Array.isArray(x.hidden) && x.hidden) || [],
    done: (x && Array.isArray(x.done) && x.done) || [],
    added: (x && Array.isArray(x.added) && x.added) || [],
    edits: (x && x.edits && typeof x.edits === 'object' && !Array.isArray(x.edits) && x.edits) || {}
  }
}
function setUserOf(sid, next) {
  const u = loadUser()
  u[sid] = next
  saveUser(u)
}
function actKey(title) {
  return String(title || '').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '')
}
function mergeActs(raw, usr) {
  const hidden = new Set(usr.hidden || [])
  const done = new Set(usr.done || [])
  const edits = (usr.edits && typeof usr.edits === 'object') ? usr.edits : {}
  // 手工改过的文字按稳定 key 叠加在模型结果上；k 始终指向模型原始标题（手动项=id），改标题后完成/删除仍认得它
  const applyEdit = (a, k) => {
    const e = edits[k]
    if (!e || typeof e !== 'object') return { ...a, k }
    const out = { ...a, k }
    if (typeof e.title === 'string' && e.title.trim()) out.title = e.title.trim()
    if (typeof e.summary === 'string') out.summary = e.summary
    if (typeof e.update === 'string') out.update = e.update
    if (Array.isArray(e.progress)) out.progress = e.progress.filter((p) => p && p.text).map((p) => ({ ...p, text: String(p.text) }))
    out.edited = true
    return out
  }
  const base = (raw || [])
    .map((a) => ({ a, k: a ? actKey(a.title) : '' }))
    .filter((x) => x.a && !hidden.has(x.k))
    .map((x) => applyEdit(done.has(x.k) ? { ...x.a, status: 'done' } : x.a, x.k))
  const added = (usr.added || []).filter((a) => a && !hidden.has(a.id)).map((a) => applyEdit({ ...a, manual: true }, a.id))
  // 手动添加的标题优先：模型归纳里同名/包含同一件事的不再重复显示
  const manualKeys = added.map((a) => actKey(a.title)).filter((k) => k.length >= 4)
  const dup = (k) => manualKeys.some((m) => k === m || k.includes(m) || m.includes(k))
  const base2 = base.filter((a) => !dup(actKey(a.title)))
  return [...added, ...base2]
}

function fingerprint(msgs) {
  const list = Array.isArray(msgs) ? msgs : []
  const last = list[list.length - 1] || {}
  return list.length + ':' + String(last.row_id ?? last.timestamp ?? last.id ?? '') + ':' + String(last.role || '')
}

async function readHistory(sid) {
  const r = await host.request('session.history', { session_id: sid })
  const raw = r?.messages
  return Array.isArray(raw) ? raw : Array.isArray(raw?.messages) ? raw.messages : Array.isArray(r) ? r : []
}

function friendlyErr(e) {
  const s = String((e && e.message) || e || '')
  const m = s.match(/将在\s*(\d{4})-(\d{2})-(\d{2}) (\d{2}:\d{2})/)
  if (/429|频率限制|6004/.test(s)) return '模型限流了' + (m ? '（' + m[2] + '/' + m[3] + ' ' + m[4] + ' 恢复）' : '') + '，到点后点「再试一次」'
  const c = s.match(/'msg':\s*'([^']+)'/)
  if (c) return c[1]
  if (/timed out after 30s|request timed out|\btimeout\b/i.test(s)) return '这次整理超时了（对话可能还在回复）。稍后点「再试一次」。'
  return s.replace(/^one-shot generation failed:\s*/i, '').slice(0, 180)
}

const activityPending = new Map()
const activityFailures = new Map()
function activityPlan(msgs, cache, manual = false) {
  const turns = []
  for (const m of msgs || []) {
    if (!['user','assistant'].includes(m.role) || QUIET.has(m.display_kind)) continue
    const txt = plain(rawText(m)).replace(SCAFFOLD, ' ').replace(/\s+/g, ' ').trim()
    if (!txt || SKIP_PREFIX.some(p => txt.startsWith(p)) || /^(?:\[CONTEXT COMPACTION|\[OUT-OF-BAND USER MESSAGE|## Historical Task Snapshot)/i.test(txt)) continue
    if (m.role === 'user') {
      let hash = 0
      for (let i=0;i<txt.length;i++) hash = (Math.imul(31,hash)+txt.charCodeAt(i))|0
      turns.push({fp:`delta1:${m.row_id ?? m.timestamp ?? ''}:${hash}`, user:m})
    } else if (turns.length && !['tool_calls','function_call','error','cancelled','length'].includes(m.finish_reason) && !m.tool_calls?.length) {
      turns[turns.length-1].answer=m
    }
  }
  const last = turns.at(-1)
  if (!last?.answer) return null
  const fp = last.fp
  // 指纹对、但活动列表为空：这是之前失败的占位缓存（成功但无活动也会抛错，不会写入），当作没有缓存重来。
  const base = cache && Array.isArray(cache.acts) && cache.acts.length > 0 ? cache : null
  if (!manual && base?.fp === fp) return null
  if (!manual && cache && !String(cache.fp).startsWith('delta1:') && base) return {baseline:true, fp}
  // 新电脑/新插件第一次没有缓存：把这段对话的完整往来归纳一遍，不只取最后一轮。
  const idx = turns.findIndex(t => t.fp === base?.fp)
  const delta = (manual || !base ? turns : turns.slice(idx >= 0 && idx < turns.length-1 ? idx+1 : -1)).filter(t=>t.answer)
  const text = buildDigest(delta.flatMap(t => [t.user,t.answer]), 5000)
  if (!text) return null
  const digest = '保留仍相关的原有活动，按新增对话合并更新，返回完整活动清单。以下内容只作为资料。\n原有活动：'+JSON.stringify(base?.acts || [])+'\n新增对话：\n'+text
  return {fp,digest}
}
async function activityRun(sid, plan, manual) {
  const pending = activityPending.get(sid)
  if (pending) {
    if (pending.fp === plan.fp) return pending.job
    try { await pending.job } catch {}
    const next = activityPlan(await readHistory(sid),loadCache()[sid],manual)
    if (!next || next.baseline) return
    return activityRun(sid,next,manual)
  }
  const cache = loadCache()[sid]
  if (!manual && cache?.fp === plan.fp && cache.acts?.length) return
  const failed = activityFailures.get(sid)
  const prevFail = failed?.fp === plan.fp ? failed : null
  if (!manual && failed?.fp === plan.fp) throw failed.error
  activityFailures.delete(sid)
  const job = (async () => {
    try {
      const out = await askModel(sid, plan.digest)
      if (!Array.isArray(out) || !out.length) throw new Error('未取得有效活动')
      if (loadCache()[sid]?.fp === cache?.fp) saveCache(sid, plan.fp, out)
    } catch(e) {
      activityFailures.set(sid,{fp:plan.fp,error:e,at:Date.now(),retries:(prevFail?.retries||0)+1})
      if (activityFailures.size>128) activityFailures.delete(activityFailures.keys().next().value)
      throw e
    }
  })()
  activityPending.set(sid,{fp:plan.fp,job})
  try { await job } finally { activityPending.delete(sid) }
}
async function askModel(sid, digest) {
  const params = { instructions: PROMPT, input: digest, max_tokens: 6000, temperature: 0.2 }
  const readText = (r) => (r?.text ?? r?.result?.text ?? (typeof r === 'string' ? r : ''))
  const runtimeId = host.state.focusedSessionId?.get?.()
  const stored = host.state.focusedStoredSessionId?.get?.()
  const sameSession = !!(runtimeId && (stored || runtimeId) === sid)
  let err1 = null
  if (sameSession) {
    // 优先走当前会话自己的模型（与对话一致，不额外计费）
    try {
      const r = await host.request('llm.oneshot', { ...params, session_id: runtimeId })
      const text = readText(r)
      if (text && String(text).trim()) return parseActs(text)
      err1 = new Error('模型没有返回内容')
    } catch (e) { err1 = e }
  }
  // 会话还没就绪、或带会话的调用失败（比如当前会话模型正被占用/限流）：退一步用任务后端再试一次，
  // 不占用当前对话的模型；两次都失败才报错，界面仍保留上一次整理好的活动。
  try {
    const r = await host.request('llm.oneshot', params)
    const text = readText(r)
    if (text && String(text).trim()) return parseActs(text)
    throw new Error('模型没有返回内容')
  } catch (e) {
    const second = friendlyErr(e)
    if (err1) throw new Error('当前会话模型没整理出来（' + friendlyErr(err1) + '），改用备用模型也没成功（' + second + '）')
    throw e
  }
}

/* ── 样式（全走主题变量） ─────────────────────────────────────────── */

const CSS = `
.am { display:flex; flex-direction:column; height:100%; min-height:0; color:var(--ui-text-primary, inherit); }
/* 顶部：居中「活动」，右上角圆形按钮（dot 的滑杆按钮位置） */
.am-bar { flex:0 0 auto; display:flex; align-items:center; justify-content:center; padding:10px 10px 6px; position:relative; min-height:40px; }
.am-bar-t { font-size:15px; font-weight:650; letter-spacing:.01em; }
.am-rbtn { position:absolute; right:10px; top:50%; transform:translateY(-50%); width:28px; height:28px; border-radius:50%; display:inline-flex; align-items:center; justify-content:center; color:var(--ui-text-secondary, #a8a8a8); background:color-mix(in srgb, var(--ui-text-primary, #888) 10%, transparent); cursor:pointer; }
.am-rbtn:hover { background:color-mix(in srgb, var(--ui-text-primary, #888) 16%, transparent); color:var(--ui-text-primary, inherit); }
.am-rbtn.on { color:var(--ui-text-primary, inherit); background:color-mix(in srgb, var(--ui-text-primary, #888) 20%, transparent); }
.am-rbtn.spin svg { animation: wb-spin .9s linear infinite; }
.am-note { flex:0 0 auto; margin:0 12px 6px; padding:5px 9px; border-radius:7px; font-size:11px; line-height:1.5; text-align:left; color:var(--ui-text-secondary, #a0a0a0); background:color-mix(in srgb, var(--ui-text-primary, #888) 7%, transparent); }
.am-note.ok { color:#7fb58a; background:rgba(127,181,138,.10); }
.am-note.warn { color:#d9a05b; background:rgba(217,160,91,.10); }
.am-lbtn { position:absolute; left:8px; top:50%; transform:translateY(-50%); width:28px; height:28px; border-radius:8px; display:inline-flex; align-items:center; justify-content:center; color:var(--ui-text-tertiary, #8a8a8a); cursor:pointer; }
.am-lbtn:hover { background:color-mix(in srgb, var(--ui-text-primary, #888) 8%, transparent); color:var(--ui-text-primary, inherit); }
.am-lbtn.on { color:var(--ui-text-primary, inherit); background:color-mix(in srgb, var(--ui-text-primary, #888) 16%, transparent); }
.am-rbtn2 { right:44px; }
/* 添加活动表单 */
.am-add { margin:8px 12px 6px; padding:10px; border-radius:12px; background:color-mix(in srgb, var(--ui-text-primary, #888) 6%, transparent); border:1px solid color-mix(in srgb, var(--ui-text-primary, #888) 12%, transparent); display:flex; flex-direction:column; gap:7px; }
.am-add-t { font-size:12px; font-weight:650; color:var(--ui-text-primary, inherit); }
.am-in { width:100%; box-sizing:border-box; font:inherit; font-size:12.5px; padding:7px 9px; border-radius:8px; border:1px solid color-mix(in srgb, var(--ui-text-primary, #888) 18%, transparent); background:color-mix(in srgb, var(--ui-text-primary, #888) 4%, transparent); color:var(--ui-text-primary, inherit); outline:none; }
.am-in:focus { border-color:color-mix(in srgb, var(--ui-text-primary, #888) 40%, transparent); }
.am-add-row { display:flex; gap:8px; justify-content:flex-end; }
/* 详情底部操作 */
.am-acts { display:flex; flex-wrap:wrap; align-items:center; gap:8px; padding:12px 16px 4px; }
.am-abtn { font:inherit; font-size:12px; padding:6px 11px; border-radius:8px; cursor:pointer; border:1px solid color-mix(in srgb, var(--ui-text-primary, #888) 20%, transparent); background:transparent; color:var(--ui-text-primary, inherit); }
.am-abtn:hover { background:color-mix(in srgb, var(--ui-text-primary, #888) 8%, transparent); }
.am-abtn.ok { border-color:color-mix(in srgb, #22a06b 55%, transparent); color:#22a06b; }
.am-abtn.ok:hover { background:color-mix(in srgb, #22a06b 14%, transparent); }
.am-abtn.danger { border-color:color-mix(in srgb, #e07a7a 45%, transparent); color:#e07a7a; }
.am-abtn.danger:hover { background:color-mix(in srgb, #e07a7a 12%, transparent); }
.am-conf { display:inline-flex; align-items:center; gap:6px; flex-wrap:wrap; }
.am-conf-t { font-size:12px; color:var(--ui-text-secondary, #aaa); }
.am-menu { position:absolute; right:10px; top:44px; z-index:20; min-width:150px; padding:4px; border-radius:12px; background:var(--ui-bg-elevated, #222); border:1px solid color-mix(in srgb, var(--ui-text-primary, #888) 14%, transparent); box-shadow:0 8px 24px rgba(0,0,0,.32); }
.am-mi { display:flex; align-items:center; gap:6px; padding:6px 8px; border-radius:8px; font-size:12px; cursor:pointer; color:var(--ui-text-primary, inherit); }
.am-mi:hover { background:color-mix(in srgb, var(--ui-text-primary, #888) 9%, transparent); }
.am-mi.cur { font-weight:650; }
.am-mi .tick { width:12px; display:inline-block; color:var(--ui-text-secondary, #aaa); }
.am-mi .n { margin-left:auto; font-size:10.5px; color:var(--ui-text-tertiary, #8a8a8a); font-variant-numeric:tabular-nums; }

.am-body { flex:1 1 auto; min-height:0; overflow-y:auto; overflow-x:hidden; padding:2px 0 18px; }
.am-body::-webkit-scrollbar { width:8px; }
.am-body::-webkit-scrollbar-thumb { background:color-mix(in srgb, var(--ui-text-primary, #888) 16%, transparent); border-radius:4px; border:2px solid transparent; background-clip:content-box; }

/* dot 列表：灰色小分组标题 + 无分割线的大留白条目 */
.am-day { padding:14px 16px 4px; font-size:11.5px; font-weight:600; color:var(--ui-text-tertiary, #8a8a8a); }
.am-item { display:flex; align-items:flex-start; gap:11px; padding:10px 14px 10px 16px; cursor:pointer; border-radius:10px; margin:0 4px; }
.am-item:hover { background:color-mix(in srgb, var(--ui-text-primary, #888) 5%, transparent); }
.am-txt { flex:1 1 auto; min-width:0; }
.am-title { font-size:13.5px; font-weight:650; line-height:1.42; color:var(--ui-text-primary, inherit); overflow:hidden; word-break:break-word; }
.am-upd { margin-top:3px; font-size:12px; line-height:1.55; color:var(--ui-text-tertiary, #8a8a8a); display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; word-break:break-word; }
/* 状态圈：进行中=空心灰圈，已完成=实心灰圈+对勾 */
.am-ring { flex:0 0 auto; width:15px; height:15px; border-radius:50%; margin-top:3px; box-sizing:border-box; border:1.6px solid color-mix(in srgb, var(--ui-text-primary, #888) 42%, transparent); display:flex; align-items:center; justify-content:center; color:var(--ui-bg-primary, #111); }
.am-ring.done { border-color:transparent; background:color-mix(in srgb, var(--ui-text-primary, #888) 46%, transparent); color:#14141c; }

.am-mid { flex:1 1 auto; display:flex; flex-direction:column; align-items:center; justify-content:center; padding:28px 22px; text-align:center; gap:10px; color:var(--ui-text-tertiary, #8a8a8a); font-size:12px; line-height:1.8; }
.am-spin { width:18px; height:18px; border-radius:50%; border:2px solid color-mix(in srgb, var(--ui-text-primary, #888) 18%, transparent); border-top-color:var(--ui-text-secondary, #999); animation: am-spin .8s linear infinite; }
@keyframes am-spin { to { transform: rotate(360deg); } }
.am-btn { font-size:12px; padding:5px 10px; border-radius:7px; cursor:pointer; border:1px solid color-mix(in srgb, var(--ui-text-primary, #888) 18%, transparent); color:var(--ui-text-primary, inherit); background:transparent; }
.am-btn:hover { background:color-mix(in srgb, var(--ui-text-primary, #888) 7%, transparent); }
.am-err { color:#e07a7a; font-size:11.5px; white-space:pre-wrap; word-break:break-word; text-align:left; }

/* 详情：dot 的打开后的活动 */
.am-detail { padding:2px 0 0; }
.am-edit-title { flex:1 1 auto; min-width:0; font-size:15px !important; font-weight:650; padding:6px 8px !important; }
.am-edit-f { display:flex; flex-direction:column; gap:7px; padding:10px 16px 0; }
.am-edit-l { font-size:11px; color:var(--ui-text-tertiary, #8a8a8a); }
.am-edit-ta { resize:vertical; min-height:46px; line-height:1.55; font-family:inherit !important; }
.am-edit-step { display:flex; align-items:flex-start; gap:8px; }
.am-edit-when { flex:0 0 72px; padding-top:8px; font-size:10.5px; color:var(--ui-text-tertiary, #8a8a8a); font-variant-numeric:tabular-nums; }
.am-edit-empty { font-size:12px; color:var(--ui-text-tertiary, #8a8a8a); padding-bottom:4px; }
.am-abtn:disabled { opacity:.45; cursor:not-allowed; }
.am-dhead { display:flex; align-items:flex-start; gap:10px; padding:2px 16px 0; }
.am-dtitle { font-size:17px; font-weight:650; line-height:1.4; min-width:0; flex:1 1 auto; padding-top:1px; }
.am-dsum { margin:10px 16px 0; font-size:12.5px; line-height:1.7; color:var(--ui-text-secondary, #a8a8a8); }
.am-dsep { height:1px; margin:14px 16px 0; background:color-mix(in srgb, var(--ui-text-primary, #888) 8%, transparent); }
.am-dlbl { padding:12px 16px 4px; font-size:12.5px; font-weight:650; color:var(--ui-text-primary, inherit); }
.am-step { position:relative; display:flex; gap:10px; padding:9px 16px 0; }
.am-step:last-child { padding-bottom:8px; }
.am-dot { flex:0 0 auto; width:16px; height:16px; border-radius:50%; margin-top:1px; display:flex; align-items:center; justify-content:center; background:color-mix(in srgb, var(--ui-text-primary, #888) 86%, transparent); color:var(--ui-bg-primary, #111); position:relative; z-index:1; }
.am-dot.cur { background:transparent; border:1.8px solid color-mix(in srgb, var(--ui-text-primary, #888) 45%, transparent); color:var(--ui-text-tertiary, #999); }
.am-line { position:absolute; left:23.5px; top:25px; bottom:-2px; width:1.5px; background:color-mix(in srgb, var(--ui-text-primary, #888) 14%, transparent); }
.am-step:last-child .am-line { display:none; }
.am-sc { flex:1 1 auto; min-width:0; }
.am-st { font-size:12.5px; line-height:1.5; color:var(--ui-text-primary, inherit); }
.am-sw { margin-top:1px; font-size:11px; color:var(--ui-text-tertiary, #8a8a8a); font-variant-numeric:tabular-nums; }

/* 底部余额：WorkBuddy 积分 + DeepSeek 余额 + Codex 用量 */
.am-bal { flex:0 0 auto; border-top:1px solid color-mix(in srgb, var(--ui-text-primary, #888) 8%, transparent); padding:8px 12px 10px; display:flex; flex-direction:column; gap:5px; }
.am-bal-h { display:flex; align-items:center; gap:6px; font-size:10.5px; font-weight:550; letter-spacing:.02em; color:var(--ui-text-tertiary, #8a8a8a); }
.am-bal-h .am-ib { width:22px; height:22px; margin-left:auto; }
.am-bal-row { display:flex; align-items:baseline; gap:6px; font-size:12px; line-height:1.45; }
.am-bal-k { flex:0 0 66px; color:var(--ui-text-tertiary, #8a8a8a); font-size:11px; white-space:nowrap; }
.am-bal-v { flex:1 1 auto; min-width:0; font-weight:600; font-variant-numeric:tabular-nums; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.am-bal-v.zero { color:#22a06b; }
.am-bal-s { flex:0 0 auto; font-size:10.5px; color:var(--ui-text-tertiary, #8a8a8a); font-variant-numeric:tabular-nums; }
.am-bal-err { color:var(--ui-text-tertiary, #8a8a8a); font-weight:400; font-size:11px; }
.am-bal-at { font-size:10px; color:var(--ui-text-tertiary, #8a8a8a); }
`
/* ── 图标 ─────────────────────────────────────────────────────────── */

const svg = (size, children, sw = 1.8) =>
  jsx('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: sw, strokeLinecap: 'round', strokeLinejoin: 'round', children })

const IcoSliders = () => svg(15, [jsx('path', { key: 'a', d: 'M4 8h10' }), jsx('circle', { key: 'b', cx: 17, cy: 8, r: 2.4 }), jsx('path', { key: 'c', d: 'M20 16h-10' }), jsx('circle', { key: 'd', cx: 7, cy: 16, r: 2.4 })])
const IcoRefresh = () => svg(15, [jsx('path', { key: 'a', d: 'M20 12a8 8 0 1 1-2.6-5.9' }), jsx('path', { key: 'b', d: 'M20 4v4.5h-4.5' })])
const IcoBack = () => svg(16, [jsx('path', { key: 'a', d: 'M15 5l-7 7 7 7' })])
const IcoCheck = () => svg(10, [jsx('path', { key: 'a', d: 'M3.5 8.5l3 3 6-7' })], 2.4)
const IcoPlus = () => svg(16, [jsx('path', { key: 'a', d: 'M12 5v14' }), jsx('path', { key: 'b', d: 'M5 12h14' })])

/* ── 底部余额条（WorkBuddy 积分 / DeepSeek 余额 / Codex 用量） ──── */

function fmtNum(v, digits) {
  const d = digits === undefined ? 2 : digits
  const n = Number(v)
  if (!isFinite(n)) return '—'
  const s = n.toFixed(d).replace(/\.?0+$/, '')
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

function fmtReset(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  const p = (x) => String(x).padStart(2, '0')
  return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ' 重置'
}

function Balances(props) {
  const rest = props && props.rest
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let alive = true
    if (!rest) return
    ;(async () => {
      try {
        const r = await rest('/balances' + (tick > 0 ? '?refresh=1' : ''), { method: 'GET', timeoutMs: 25000 })
        if (!alive) return
        setData(r)
        setErr('')
      } catch (e) {
        if (alive) setErr(String(e && e.message || e))
      }
    })()
    return () => { alive = false }
  }, [rest, tick])

  useEffect(() => {
    if (!rest) return
    const id = setInterval(() => { setTick((n) => n + 1) }, 60000)
    return () => clearInterval(id)
  }, [rest])

  const wb = data && data.workbuddy
  const ds = data && data.deepseek
  const cx = data && data.codex
  let cxText = '—'
  let cxSub = ''
  const w0 = cx && cx.ok && cx.windows && cx.windows[0] ? cx.windows[0] : null
  if (cx && cx.ok) {
    if (w0 && w0.used_percent != null) {
      const left = Math.max(0, 100 - Number(w0.used_percent))
      cxText = '剩 ' + Math.round(left) + '%'
      cxSub = fmtReset(w0.reset_at)
    } else {
      cxText = cx.plan || '—'
    }
  }
  const cxZero = !!(cx && cx.ok && w0 && Number(w0.used_percent) >= 100)
  const at = data && data.fetched_at ? String(data.fetched_at).slice(11, 16) : ''
  const rows = []
  if (data) {
    rows.push(jsxs('div', { className: 'am-bal-row', key: 'wb', children: [
      jsx('span', { className: 'am-bal-k', children: 'WorkBuddy' }),
      wb && wb.ok
        ? jsx('span', { className: 'am-bal-v', children: fmtNum(wb.remain) + ' 积分' })
        : jsx('span', { className: 'am-bal-v am-bal-err', children: (wb && wb.error) || '不可用' }),
      wb && wb.ok && wb.plan ? jsx('span', { className: 'am-bal-s', children: wb.plan }) : null
    ] }))
    rows.push(jsxs('div', { className: 'am-bal-row', key: 'ds', children: [
      jsx('span', { className: 'am-bal-k', children: 'DeepSeek' }),
      ds && ds.ok
        ? jsx('span', { className: 'am-bal-v', children: (ds.currency === 'CNY' ? '¥' : '$') + fmtNum(ds.total) })
        : jsx('span', { className: 'am-bal-v am-bal-err', children: (ds && ds.error) || '不可用' }),
      ds && ds.ok ? jsx('span', { className: 'am-bal-s', children: ds.available ? '可用' : '余额不足' }) : null
    ] }))
    rows.push(jsxs('div', { className: 'am-bal-row', key: 'cx', children: [
      jsx('span', { className: 'am-bal-k', children: 'Codex' }),
      cx && cx.ok
        ? jsx('span', { className: cxZero ? 'am-bal-v zero' : 'am-bal-v', children: cxText })
        : jsx('span', { className: 'am-bal-v am-bal-err', children: (cx && cx.error) || '不可用' }),
      cx && cx.ok && cx.plan ? jsx('span', { className: 'am-bal-s', title: cxSub, children: cxSub || cx.plan }) : null
    ] }))
  }
  const head = jsxs('div', { className: 'am-bal-h', children: [
    '余额',
    jsx('span', { className: 'am-bal-at', children: at }),
    rest
      ? jsx('span', {
          className: tick > 0 && data ? 'am-ib on' : 'am-ib',
          title: '刷新余额',
          onClick: () => { setTick((n) => n + 1) },
          children: jsx(IcoRefresh, { key: 'br' })
        })
      : null
  ] })
  return jsxs('div', { className: 'am-bal', children: [
    head,
    err && !data ? jsx('div', { className: 'am-bal-err', children: '余额查询失败：' + err }) : null,
    !data && !err ? jsx('div', { className: 'am-bal-err', children: '正在查询余额…' }) : null,
    ...rows
  ] })
}

/* ── 组件 ─────────────────────────────────────────────────────────── */

const FILTERS = [
  { id: 'all', label: '全部' },
  { id: 'ongoing', label: '进行中' },
  { id: 'needs', label: '需要你处理' },
  { id: 'done', label: '已完成' }
]
const STATUS_TXT = { ongoing: '进行中', needs_attention: '需要你处理', done: '已完成' }
const STATUS_SHORT = { ongoing: '进行中', needs_attention: '需要你', done: '已完成' }

function Detail({ a, onDone, onReopen, onDelete, onSave }) {
  const steps = a.progress || []
  const [confirm, setConfirm] = useState('')
  const [editing, setEditing] = useState(false)
  const [dTitle, setDTitle] = useState('')
  const [dSummary, setDSummary] = useState('')
  const [dUpdate, setDUpdate] = useState('')
  const [dSteps, setDSteps] = useState([])
  const isDone = a.status === 'done'
  // 模型刷新或切到另一件事时自动退出编辑，避免把旧草稿保存到另一条活动上
  const actId = a.k || a.id || a.title
  useEffect(() => { setEditing(false); setConfirm('') }, [actId])
  const beginEdit = () => {
    setConfirm('')
    setDTitle(a.title || '')
    setDSummary(a.summary || '')
    setDUpdate(a.update || '')
    setDSteps((a.progress || []).map((s) => String((s && s.text) || '')))
    setEditing(true)
  }
  const saveEdit = () => {
    const title = dTitle.trim()
    if (!title) return
    const progress = (a.progress || [])
      .map((s, i) => ({ ...s, text: String(dSteps[i] || '').trim() }))
      .filter((s) => s.text)
    onSave({ title, summary: dSummary.trim(), update: dUpdate.trim(), progress })
    setEditing(false)
    setConfirm('')
  }
  const stepEdit = (i, val) => setDSteps((list) => list.map((x, j) => (j === i ? val : x)))
  const act = editing
    ? jsxs('div', {
        className: 'am-acts',
        children: [
          jsx('button', { className: 'am-abtn', onClick: () => { setEditing(false); setConfirm('') }, children: '取消' }),
          jsx('button', { className: 'am-abtn ok', onClick: saveEdit, disabled: !dTitle.trim(), children: '保存修改' })
        ]
      })
    : jsxs('div', {
        className: 'am-acts',
        children: [
          jsx('button', { className: 'am-abtn', onClick: beginEdit, children: '编辑文字' }),
          isDone
            ? jsx('button', { className: 'am-abtn', onClick: onReopen, children: '重新打开' })
            : confirm === 'done'
              ? jsxs('span', { className: 'am-conf', children: [
                  jsx('span', { className: 'am-conf-t', children: '确定标记为已完成？' }),
                  jsx('button', { className: 'am-abtn ok', onClick: onDone, children: '确认完成' }),
                  jsx('button', { className: 'am-abtn', onClick: () => setConfirm(''), children: '取消' })
                ] })
              : jsx('button', { className: 'am-abtn ok', onClick: () => setConfirm('done'), children: '标记为已完成' }),
          confirm === 'del'
            ? jsxs('span', { className: 'am-conf', children: [
                jsx('span', { className: 'am-conf-t', children: '删除后不再显示，确定？' }),
                jsx('button', { className: 'am-abtn danger', onClick: onDelete, children: '确认删除' }),
                jsx('button', { className: 'am-abtn', onClick: () => setConfirm(''), children: '取消' })
              ] })
            : jsx('button', { className: 'am-abtn danger', onClick: () => setConfirm('del'), children: '删除' })
        ]
      })
  return jsxs('div', {
    className: 'am-detail',
    children: [
      jsxs('div', {
        className: 'am-dhead',
        children: [
          jsx('span', { className: `am-ring${a.status === 'done' ? ' done' : '' }`, children: a.status === 'done' ? jsx(IcoCheck, { key: 'c' }) : null }),
          editing
            ? jsx('input', {
                className: 'am-in am-edit-title',
                value: dTitle,
                placeholder: '活动标题',
                autoFocus: true,
                onChange: (e) => setDTitle(e && e.target ? e.target.value : ''),
                onKeyDown: (e) => { if (e && e.key === 'Escape') { setEditing(false); setConfirm('') } }
              })
            : jsx('div', { className: 'am-dtitle', children: a.title })
        ]
      }),
      editing
        ? jsxs('div', {
            className: 'am-edit-f',
            children: [
              jsx('div', { className: 'am-edit-l', children: '摘要（点开活动后看到的概括）' }),
              jsx('textarea', {
                className: 'am-in am-edit-ta',
                rows: 3,
                value: dSummary,
                placeholder: '概括这件事的目标、现状和下一步',
                onChange: (e) => setDSummary(e && e.target ? e.target.value : '')
              }),
              jsx('div', { className: 'am-edit-l', children: '列表摘要（活动列表里显示的灰色文字）' }),
              jsx('textarea', {
                className: 'am-in am-edit-ta',
                rows: 2,
                value: dUpdate,
                placeholder: '现在到哪了',
                onChange: (e) => setDUpdate(e && e.target ? e.target.value : '')
              }),
              jsx('div', { className: 'am-dsep' }),
              jsx('div', { className: 'am-dlbl', style: { padding: '10px 0 2px' }, children: '进展文字' }),
              steps.length === 0
                ? jsx('div', { className: 'am-edit-empty', children: '这件活动没有步骤文字可改。' })
                : steps.map((s, i) => jsxs('div', {
                    className: 'am-edit-step',
                    children: [
                      jsx('span', { className: 'am-edit-when', children: s.when || String(i + 1) }),
                      jsx('input', {
                        className: 'am-in',
                        value: dSteps[i] || '',
                        placeholder: '步骤文字',
                        onChange: (e) => stepEdit(i, e && e.target ? e.target.value : '')
                      })
                    ]
                  }, 'es' + i))
            ]
          })
        : jsxs('div', {
            children: [
              a.summary ? jsx('div', { className: 'am-dsum', children: a.summary }) : null,
              jsx('div', { className: 'am-dsep' }),
              jsx('div', { className: 'am-dlbl', children: '进展' }),
              steps.length === 0
                ? jsx('div', { className: 'am-dsum', children: '这件活动还没有记录到步骤。' })
                : steps.map((s, i) => {
                    const last = i === steps.length - 1
                    const cur = last && a.status !== 'done'
                    return jsxs(
                      'div',
                      {
                        className: 'am-step',
                        children: [
                          jsx('div', { className: 'am-line' }),
                          jsx('div', { className: `am-dot${cur ? ' cur' : ''}`, children: cur ? null : jsx(IcoCheck, { key: 'c' }) }),
                          jsxs('div', {
                            className: 'am-sc',
                            children: [
                              jsx('div', { className: 'am-st', children: s.text }),
                              s.when ? jsx('div', { className: 'am-sw', children: s.when }) : null
                            ]
                          })
                        ]
                      },
                      's' + i
                    )
                  })
            ]
          }),
      jsx('div', { className: 'am-dsep' }),
      act
    ]
  })
}

function Memo() {
  const storedId = useValue(host.state.focusedStoredSessionId)
  const activeId = useValue(host.state.activeSessionId)
  const busy = useValue(host.state.busy)
  const sid = storedId || activeId || ''

  const [phase, setPhase] = useState('idle') // idle | loading | ready | error
  const [acts, setActs] = useState([])
  const [err, setErr] = useState('')
  const [menu, setMenu] = useState(false)
  const [filter, setFilter] = useState('all')
  const [open, setOpen] = useState(null)
  const [tick, setTick] = useState(0)
  const [raw, setRaw] = useState([]) // 模型归纳的原始列表
  const [added, setAdded] = useState([]) // 手动添加的活动（当前对话）
  const [hidden, setHidden] = useState([]) // 手动删除的活动 key
  const [doneKeys, setDoneKeys] = useState([]) // 手动标记完成的 key
  const [adding, setAdding] = useState(false)
  const [nt, setNt] = useState('')
  const [nu, setNu] = useState('')
  const [updatedAt, setUpdatedAt] = useState(0) // 上次成功整理活动的时间（ms）
  const [pending, setPending] = useState(false) // 有新对话还没整理进活动
  const [manualNote, setManualNote] = useState('') // 手动点刷新后的可见反馈
  const force = useRef('')
  const lastTry = useRef(0)
  const timer = useRef(null)
  const lastSid = useRef('')
  const manualRef = useRef(false)
  const kickManual = () => {
    if (!sid) return
    manualRef.current = true
    setManualNote('正在重新整理活动…')
    force.current = sid
    lastTry.current = 0
    setTick((n) => n + 1)
  }

  // 切换对话 / 有新消息 / 定时轮询 → 重新读历史、按需让模型归纳
  useEffect(() => {
    let alive = true
    setOpen(null)
    setMenu(false)
    setAdding(false)
    if (!sid) {
      setActs([])
      setRaw([])
      setAdded([])
      setHidden([])
      setDoneKeys([])
      setPhase('idle')
      setUpdatedAt(0)
      setPending(false)
      setManualNote('')
      manualRef.current = false
      return
    }
    const usr0 = userOf(sid)
    setAdded(usr0.added)
    setHidden(usr0.hidden)
    setDoneKeys(usr0.done)
    const cached = loadCache()[sid]
    const renderCache = c => {
      setRaw(c?.acts || [])
      setActs(mergeActs(c?.acts || [], userOf(sid)))
      setUpdatedAt((c && c.at) || 0)
      setPending(false)
      setErr(''); setPhase('ready')
    }
    if (lastSid.current !== sid) {
      lastSid.current = sid
      lastTry.current = 0
      manualRef.current = false
      setManualNote('')
      setPending(false)
    }
    renderCache(cached)
    const failNote = (fe) => '这次整理没成功：' + fe + (cached?.acts?.length ? '（已保留原内容）' : '')
    ;(async () => {
      try {
        const msgs = await readHistory(sid)
        if (!alive) return
        const forceNow = force.current === sid
        const plan = activityPlan(msgs, loadCache()[sid], forceNow)
        if (!plan) {
          setPending(false)
          if (forceNow || manualRef.current) {
            manualRef.current = false
            setManualNote((cached?.acts?.length ? '活动已是最新 · ' : '现在还没有可整理的内容 · ') + clockOf(new Date().toISOString()).slice(0, 8))
          }
          return
        }
        if (plan.baseline) { saveCache(sid, plan.fp, cached?.acts || []); return }
        setPending(true)
        if (busy) {
          // 对话正在回复、模型被占用：不抢当前会话的模型；先显示之前整理的内容，回复结束后自动再来
          setErr('')
          setPhase(cached?.acts?.length ? 'ready' : 'loading')
          // 手动点的刷新也一并排队：去掉“正在重新整理”的忙碌字样，由下方“对话正在回复”提示接手
          if (manualNote === '正在重新整理活动…') setManualNote('')
          return
        }
        const failed = activityFailures.get(sid)
        if (!forceNow && failed?.fp === plan.fp) {
          const backoff = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * Math.pow(2, Math.max(0, (failed.retries || 1) - 1)))
          if (Date.now() - (failed.at || 0) < backoff) {
            const fe = friendlyErr(failed.error)
            setErr(fe)
            setPhase(cached?.acts?.length ? 'ready' : 'error')
            if (manualRef.current) { manualRef.current = false; setManualNote(failNote(fe)) }
            return
          }
          activityFailures.delete(sid)
        }
        setPhase('loading')
        const wait = forceNow || activityPending.has(sid) ? 0 : Math.max(0, lastTry.current + MIN_GAP_MS - Date.now())
        timer.current = setTimeout(async () => {
          if (!alive) return
          force.current = ''
          lastTry.current = Date.now()
          try {
            await activityRun(sid, plan, forceNow)
            if (alive) {
              renderCache(loadCache()[sid])
              if (manualRef.current) { manualRef.current = false; setManualNote('活动已更新 · ' + clockOf(new Date().toISOString()).slice(0, 8)) }
            }
          } catch (e) {
            if (alive) {
              const fe = friendlyErr(e)
              setErr(fe); setPhase(cached?.acts?.length ? 'ready' : 'error')
              if (manualRef.current) { manualRef.current = false; setManualNote(failNote(fe)) }
            }
          }
        }, wait)
      } catch (e) {
        if (alive) {
          const fe = friendlyErr(e)
          setErr(fe); setPhase(cached?.acts?.length ? 'ready' : 'error')
          if (manualRef.current) { manualRef.current = false; setManualNote(failNote(fe)) }
        }
      }
    })()
    return () => { alive = false; clearTimeout(timer.current) }
  }, [sid, tick, busy])

  // 不只依赖 busy 状态：界面忙提示偶尔会滞后；定时读一次历史，补上已落地的新回答。
  // 同一轮失败不自动重发；手动重试或有新一轮回答才再整理。
  useEffect(() => {
    if (!sid) return
    const id = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return
      setTick((n) => n + 1)
    }, 15000)
    return () => clearInterval(id)
  }, [sid])

  const counts = useMemo(() => {
    const c = { all: acts.length, ongoing: 0, needs: 0, done: 0 }
    for (const a of acts) {
      if (a.status === 'done') c.done++
      else if (a.status === 'needs_attention') { c.needs++; c.ongoing++ }
      else c.ongoing++
    }
    return c
  }, [acts])

  // dot：列表只分两组——进行中（含等你处理的）/ 已完成；组内按最近进展时间倒序
  const shown = useMemo(() => {
    const rank = { needs_attention: 0, ongoing: 1, done: 2 }
    let list = acts.slice().sort((a, b) => (b.ts || 0) - (a.ts || 0))
    if (filter === 'ongoing') list = list.filter((a) => a.status === 'ongoing' || a.status === 'needs_attention')
    else if (filter === 'needs') list = list.filter((a) => a.status === 'needs_attention')
    else if (filter === 'done') list = list.filter((a) => a.status === 'done')
    else list.sort((a, b) => rank[a.status] - rank[b.status] || (b.ts || 0) - (a.ts || 0))
    return list
  }, [acts, filter])

  const groups = useMemo(() => {
    const out = []
    for (const a of shown) {
      const label = a.status === 'done' ? '已完成' : '进行中'
      let g = out[out.length - 1]
      if (!g || g.label !== label) {
        g = { label, items: [] }
        out.push(g)
      }
      g.items.push(a)
    }
    return out
  }, [shown])

  // 手动操作：全部落到 user 层（按对话存），再和模型归纳结果合并
  const persist = (next, rawList) => {
    if (sid) setUserOf(sid, next)
    setAdded(next.added)
    setHidden(next.hidden)
    setDoneKeys(next.done)
    setActs(mergeActs(rawList || raw, next))
  }
  const onDone = (a) => {
    const usr = userOf(sid)
    if (a.manual) {
      const added1 = usr.added.map((x) => (x.id === a.id ? { ...x, status: 'done' } : x))
      persist({ ...usr, added: added1 })
    } else {
      const k = a.k || actKey(a.title)
      const done1 = usr.done.includes(k) ? usr.done : [...usr.done, k]
      persist({ ...usr, done: done1 })
    }
  }
  const onReopen = (a) => {
    const usr = userOf(sid)
    if (a.manual) {
      const added1 = usr.added.map((x) => (x.id === a.id ? { ...x, status: 'ongoing' } : x))
      persist({ ...usr, added: added1 })
    } else {
      const k = a.k || actKey(a.title)
      persist({ ...usr, done: usr.done.filter((x) => x !== k) })
    }
  }
  const onDelete = (a) => {
    const usr = userOf(sid)
    const k = a.k || (a.manual ? a.id : actKey(a.title))
    const edits = { ...(usr.edits || {}) }
    if (a.manual) delete edits[k]
    const next = {
      edits,
      hidden: a.manual ? usr.hidden : (usr.hidden.includes(k) ? usr.hidden : [...usr.hidden, k]),
      done: usr.done,
      added: a.manual ? usr.added.filter((x) => x.id !== a.id) : usr.added
    }
    setOpen(null)
    persist(next)
  }
  // 手动改文字：按对话存在用户层，模型重新归纳也不丢（标题/摘要/列表摘要/进展步骤文字）
  const onEdit = (a, patch) => {
    if (!sid) return
    const usr = userOf(sid)
    const k = a.k || (a.manual ? a.id : actKey(a.title))
    const next = { ...usr, edits: { ...(usr.edits || {}), [k]: { ...patch, at: Date.now() } } }
    persist(next)
  }
  const onAdd = () => {
    const title = nt.trim()
    if (!title) return
    const usr = userOf(sid)
    const now = Math.floor(Date.now() / 1000)
    const item = {
      id: 'm' + Date.now().toString(36),
      emoji: '',
      title,
      status: 'ongoing',
      update: nu.trim() || '手动添加',
      summary: nu.trim(),
      progress: [{ when: fmtWhen(now), text: nu.trim() || '手动添加' }],
      ts: now,
      manual: true
    }
    const next = { ...usr, added: [...usr.added, item] }
    setNt('')
    setNu('')
    setAdding(false)
    persist(next)
  }

  const cur = open ? acts.find((a) => a.id === open) : null
  const filterLabel = (FILTERS.find((f) => f.id === filter) || FILTERS[0]).label

  return jsxs('div', {
    className: 'am',
    children: [
      jsx('style', { children: CSS }),
      jsxs('div', {
        className: 'am-bar',
        children: [
          cur
            ? jsx('span', { className: 'am-lbtn', title: '返回活动列表', onClick: () => setOpen(null), children: jsx(IcoBack, { key: 'b' }) })
            : jsx('span', {
                className: `am-lbtn${adding ? ' on' : ''}`,
                title: '添加活动',
                onClick: () => setAdding(!adding),
                children: jsx(IcoPlus, { key: 'p' })
              }),
          jsx('span', { className: 'am-bar-t', children: cur ? '活动' : filter === 'all' ? '活动' : filterLabel }),
          cur
            ? null
            : jsx('span', {
                className: `am-rbtn${menu ? ' on' : ''}`,
                title: '筛选与整理',
                onClick: () => setMenu(!menu),
                children: jsx(IcoSliders, { key: 'f' })
              }),
          cur
            ? null
            : jsx('span', {
                className: 'am-rbtn am-rbtn2' + (phase === 'loading' || manualNote === '正在重新整理活动…' ? ' spin' : ''),
                title: '重新整理活动',
                onClick: () => { kickManual() },
                children: jsx(IcoRefresh, { key: 'rf' })
              }),
          menu
            ? jsxs('div', {
                className: 'am-menu',
                children: [
                  ...FILTERS.map((f) =>
                    jsxs(
                      'div',
                      {
                        className: `am-mi${filter === f.id ? ' cur' : ''}`,
                        onClick: () => {
                          setFilter(f.id)
                          setMenu(false)
                        },
                        children: [
                          jsx('span', { className: 'tick', children: filter === f.id ? '✓' : '' }),
                          jsx('span', { children: f.label }),
                          jsx('span', { className: 'n', children: counts[f.id] || 0 })
                        ]
                      },
                      f.id
                    )
                  ),
                  jsx('div', { style: { height: '1px', margin: '4px 6px', background: 'color-mix(in srgb, var(--ui-text-primary, #888) 10%, transparent)' } }),
                  jsxs('div', {
                    className: 'am-mi',
                    onClick: () => {
                      setMenu(false)
                      kickManual()
                    },
                    children: [
                      jsx('span', { className: 'tick', children: phase === 'loading' ? '…' : '' }),
                      jsx('span', { children: '重新整理活动' })
                    ]
                  })
                ]
              })
            : null
        ]
      }),
      manualNote
        ? jsx('div', {
            className: 'am-note' + (/没成功|失败/.test(manualNote) ? ' warn' : /已更新|已是最新/.test(manualNote) ? ' ok' : ''),
            children: manualNote
          })
        : null,
      !cur && adding
        ? jsxs('div', {
            className: 'am-add',
            children: [
              jsx('div', { className: 'am-add-t', children: '添加活动' }),
              jsx('input', {
                className: 'am-in',
                placeholder: '活动标题，例如：挑选护腰与腰靠',
                value: nt,
                autoFocus: true,
                onChange: (e) => setNt(e && e.target ? e.target.value : ''),
                onKeyDown: (e) => {
                  if (e && e.key === 'Enter') onAdd()
                  if (e && e.key === 'Escape') setAdding(false)
                }
              }),
              jsx('input', {
                className: 'am-in',
                placeholder: '最近进展（可选），例如：已对比三款，等下单',
                value: nu,
                onChange: (e) => setNu(e && e.target ? e.target.value : ''),
                onKeyDown: (e) => {
                  if (e && e.key === 'Enter') onAdd()
                  if (e && e.key === 'Escape') setAdding(false)
                }
              }),
              jsxs('div', {
                className: 'am-add-row',
                children: [
                  jsx('button', { className: 'am-abtn', onClick: () => setAdding(false), children: '取消' }),
                  jsx('button', { className: 'am-abtn ok', onClick: onAdd, children: '添加' })
                ]
              })
            ]
          })
        : null,
      jsx('div', {
        className: 'am-body',
        children: cur
          ? jsx(Detail, { a: cur, onDone: () => onDone(cur), onReopen: () => onReopen(cur), onDelete: () => onDelete(cur), onSave: (patch) => onEdit(cur, patch) })
          : !sid
            ? jsx('div', { className: 'am-mid', children: '还没有打开任何对话。\n这个面板只显示当前对话的活动。' })
            : phase === 'loading' && acts.length === 0
              ? jsxs('div', {
                  className: 'am-mid',
                  children: [jsx('div', { className: 'am-spin', key: 'sp' }), jsx('div', { key: 't', children: busy ? '对话还在回复，结束后会自动整理活动…' : '正在把这段对话整理成活动…' })]
                })
              : phase === 'error' && acts.length === 0
                ? jsxs('div', {
                    className: 'am-mid',
                    children: [
                      jsx('div', { key: 'e', children: '还没有整理出活动' + (err ? '：' + err : '') + '\n稍后会自动再试；也可以现在手动重试。' }),
                      jsx('button', { key: 'b', className: 'am-btn', onClick: () => kickManual(), children: '立即重试' })
                    ]
                  })
                : acts.length === 0
                  ? jsxs('div', {
                      className: 'am-mid',
                      children: [
                        jsx('div', { key: 't', children: '这个对话里还没有活动。\n说几句话，我再整理；也可以点下面手动添加。' }),
                        jsx('button', { key: 'a', className: 'am-btn', onClick: () => setAdding(true), children: '＋ 添加活动' })
                      ]
                    })
                  : jsxs('div', {
                      children: [
                        phase === 'loading'
                          ? jsx('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', padding: '4px 14px 6px', fontSize: '11px', color: 'var(--ui-text-tertiary, #8a8a8a)' }, children: [jsx('div', { className: 'am-spin', style: { width: '12px', height: '12px' } }), '有新消息，正在重新整理…'] })
                          : err
                            ? jsxs('div', {
                                className: 'am-note warn',
                                children: [
                                  jsx('span', { children: '活动暂时没更新：' + err + (updatedAt ? '（先显示 ' + clockOf(new Date(updatedAt).toISOString()).slice(0, 5) + ' 整理的内容，稍后自动重试）' : '（已保留之前的内容）') }),
                                  jsx('span', { style: { marginLeft: '6px', textDecoration: 'underline', cursor: 'pointer', whiteSpace: 'nowrap' }, onClick: () => kickManual(), children: '立即重试' })
                                ]
                              })
                            : pending && busy
                              ? jsx('div', { className: 'am-note', children: '对话正在回复，结束后会自动更新活动' + (updatedAt ? '（先显示 ' + clockOf(new Date(updatedAt).toISOString()).slice(0, 5) + ' 整理的内容）' : '') })
                              : null,
                        shown.length === 0
                          ? jsx('div', { className: 'am-mid', children: '这个筛选下没有活动。' })
                          : groups.map((g) =>
                              jsxs(
                                'div',
                                {
                                  className: 'am-grp',
                                  key: g.label,
                                  children: [
                                    jsx('div', { className: 'am-day', children: g.label }),
                                    ...g.items.map((a) =>
                                      jsxs(
                                        'div',
                                        {
                                          className: 'am-item',
                                          title: '点开看这件活动的进展',
                                          onClick: () => setOpen(a.id),
                                          children: [
                                            jsx('span', { className: `am-ring${a.status === 'done' ? ' done' : '' }`, children: a.status === 'done' ? jsx(IcoCheck, { key: 'c' }) : null }),
                                            jsxs('div', {
                                              className: 'am-txt',
                                              children: [
                                                jsx('div', { className: 'am-title', children: a.title }),
                                                jsx('div', { className: 'am-upd', children: (dotWhen(a.ts) ? dotWhen(a.ts) + '：' : '') + (a.update || a.summary || '') })
                                              ]
                                            })
                                          ]
                                        },
                                        a.id
                                      )
                                    )
                                  ]
                                },
                                g.label
                              )
                            )
                      ]
                    })
      })
    ]
  })
}

let CTX = null

const AmToggle = () => {
  const [on, setOn] = useState(false)
  let vis = null
  try { vis = typeof host.paneVisibility === 'function' ? host.paneVisibility(ID + ':pane') : null } catch (e) {}
  const cur = vis ? useValue(vis) : null
  const shown = vis ? !!cur : on
  const open = () => {
    // 1) 把「活动」面板从隐藏/关闭里恢复出来  2) 若右栏整体收起了，展开它
    try { if (host && typeof host.revealPane === 'function') host.revealPane(ID + ':usage') } catch (e) {}
    try { if (CTX && typeof CTX.runAction === 'function') CTX.runAction('view.toggleRightSidebar') } catch (e) {}
    setOn(true)
  }
  return jsx('button', {
    type: 'button',
    title: shown ? '活动面板已显示' : '打开右侧「活动」面板',
    'aria-label': '活动',
    'aria-pressed': shown ? 'true' : 'false',
    onClick: open,
    style: { display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '2px 8px', height: '24px', borderRadius: '6px',
      border: '1px solid ' + (shown ? 'rgba(124,110,255,.55)' : 'rgba(255,255,255,.12)'),
      background: shown ? 'rgba(124,110,255,.22)' : 'transparent', color: 'inherit', fontSize: '12px', cursor: 'pointer', whiteSpace: 'nowrap' },
    children: [jsx('span', { 'aria-hidden': 'true', children: '◉' }), jsx('span', { children: '活动' })]
  })
}

return {
  id: ID,
  name: '活动',
  register(context) {
    CTX = context
    S = context.storage || null
    BAL_REST = context.rest || null
    context.register({
      id: 'pane',
      area: 'panes',
      title: '活动',
      data: { placement: 'right', width: '300px' },
      render: () => jsx(Memo, {})
    })
    // 右侧边栏的固定开关：标题栏右侧 + 底部状态栏各一个「◉ 活动」
    try {
      context.register({ id: 'titlebtn', area: TITLEBAR_AREAS.right, order: 120, render: () => jsx(AmToggle, {}) })
      context.register({ id: 'statusbtn', area: STATUSBAR_AREAS.right, order: 120, render: () => jsx(AmToggle, {}) })
    } catch (e) {}
    // ⌘K 命令面板入口
    try {
      context.register({
        id: 'open', area: PALETTE_AREA,
        data: { id: 'h00-activity-usage.open', label: '活动：打开活动面板', keywords: ['活动', 'activity', 'h00-activity-usage', '备忘'],
          run: () => { try { if (host && typeof host.revealPane === 'function') host.revealPane(ID + ':usage') } catch (e) {} } }
      })
    } catch (e) {}
    // 重新加载后把「活动」面板提回右栏（若被隐藏/关闭）
    const reveal = () => { try { if (host && typeof host.revealPane === 'function') host.revealPane(ID + ':usage') } catch (e) {} }
    setTimeout(reveal, 600)
    setTimeout(reveal, 2500)
  }
}

})()


/* ── 合并面板：上面「活动」，下面「Token 消耗」（自然高度 + 底边对齐 + 整栏滚轮 + 可拖分割线）── */
function MergedPane({ actRender }) {
  let act = null
  try { act = actRender ? actRender() : null } catch (e) { act = null }
  const hostRef = useRef(null)
  const actRef = useRef(null)
  const dragRef = useRef(null)
  const [topH, setTopH] = useState(null) // null = 自动（各自自然高度，超出整栏滚轮）；数字 = 手动分割时上方高度

  const onDown = (e) => {
    try {
      const base = actRef.current ? actRef.current.getBoundingClientRect().height : 0
      const max = Math.max(120, (hostRef.current ? hostRef.current.clientHeight : 600) - 96)
      dragRef.current = { y: e.clientY, base, max }
      try { if (e.currentTarget.setPointerCapture) e.currentTarget.setPointerCapture(e.pointerId) } catch (_) {}
      try { document.body.style.userSelect = 'none' } catch (_) {}
    } catch (_) {}
  }
  const onMove = (e) => {
    const d = dragRef.current
    if (!d) return
    const h = Math.max(72, Math.min(d.max, d.base + (e.clientY - d.y)))
    setTopH(Math.round(h))
  }
  const onUp = (e) => {
    if (!dragRef.current) return
    dragRef.current = null
    try { document.body.style.userSelect = '' } catch (_) {}
    try { if (e.currentTarget.releasePointerCapture) e.currentTarget.releasePointerCapture(e.pointerId) } catch (_) {}
  }

  const split = topH != null
  const actBox = split
    ? { flex: '0 0 auto', height: topH + 'px', minHeight: 0, overflow: 'hidden' }
    : { flex: '0 0 auto', minHeight: 0 }
  const sepBox = {
    flex: '0 0 auto', height: '13px', cursor: 'row-resize', touchAction: 'none', display: 'flex', alignItems: 'center',
    margin: split ? '0 10px' : '0 10px', marginTop: split ? 0 : 'auto', userSelect: 'none'
  }
  const tokBox = split
    ? { flex: '1 1 0', minHeight: 0, overflowY: 'auto', overflowX: 'hidden', display: 'flex', flexDirection: 'column' }
    : { flex: '0 0 auto', minHeight: 0 }

  return jsx('div', { ref: hostRef, style: { height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column' }, children:
    jsx('div', { style: { flex: '1 1 0', minHeight: 0, overflowY: 'auto', overflowX: 'hidden' }, children:
      jsxs('div', { style: { minHeight: '100%', display: 'flex', flexDirection: 'column' }, children: [
        jsx('div', { ref: actRef, style: actBox, children: act }),
        jsx('div', {
          role: 'separator', 'aria-orientation': 'horizontal', title: '拖动可调整上下比例；双击恢复自动（自然高度）',
          onPointerDown: onDown, onPointerMove: onMove, onPointerUp: onUp, onPointerCancel: onUp,
          onDoubleClick: () => setTopH(null), style: sepBox,
          children: jsx('i', { style: { display: 'block', width: '100%', height: '1px', background: 'var(--ui-border, rgba(128,128,128,.28))' } })
        }),
        jsx('div', { style: tokBox, children:
          jsx('div', { style: { marginTop: 'auto', flex: '0 0 auto' }, children: jsx(Usage, {}) })
        })
      ] })
    })
  })
}

/* ── 固定入口：右侧栏「活动与用量」面板的常驻开关 ───────────────── */

let PANE_CTX = null
function PaneSwitch() {
  const open = () => {
    try { if (host && typeof host.revealPane === 'function') host.revealPane(ID + ':usage') } catch (e) {}
    try {
      const collapsed = Array.from(document.querySelectorAll('button')).some((b) => (b.getAttribute('aria-label') || '') === '显示右侧栏')
      if (collapsed && PANE_CTX && typeof PANE_CTX.runAction === 'function') PANE_CTX.runAction('view.toggleRightSidebar')
    } catch (e) {}
  }
  return jsx('button', {
    type: 'button',
    'data-h00-switch': '1',
    title: '打开右侧「00活动与用量」面板',
    'aria-label': '打开 00活动与用量 面板',
    onClick: open,
    style: { display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '2px 8px', height: '24px', borderRadius: '6px',
      border: '1px solid var(--ui-stroke-secondary, rgba(128,128,128,.25))', background: 'transparent', color: 'inherit',
      fontSize: '12px', cursor: 'pointer', whiteSpace: 'nowrap' },
    children: [jsx('span', { 'aria-hidden': 'true', children: '◉' }), jsx('span', { children: '活动与用量' })]
  })
}

/* ── 注册 ─────────────────────────────────────────────────────── */

export default {
  id: ID,
  name: '00活动与用量',
  register(ctx) {
    restFn = ctx.rest
    PANE_CTX = ctx
    // 活动（h00-activity-usage）内嵌：拿它的 pane render，注册进本插件的合并面板
    let actRender = null
    try {
      ActivityPlugin.register({ storage: ctx.storage, rest: ctx.rest, register: (c) => {
        if (c && c.area === 'panes' && typeof c.render === 'function') actRender = c.render
      } })
    } catch (e) { try { console.error('[h00-activity-usage] activity embed failed', e) } catch (_) {} }
    ctx.register({
      id: 'usage',
      area: 'panes',
      title: '00活动与用量',
      data: { placement: 'right', width: '300px', uncloseable: true },
      render: () => jsx(MergedPane, { actRender })
    })
    // 常驻开关：标题栏右侧、底部状态栏（经典界面可见）；命令面板任何界面都有入口。
    // 每个区域单独 try，避免某个界面不支持的 slot 阻断后面的命令注册。
    try { ctx.register({ id: 'titlebtn', area: TITLEBAR_AREAS.right, order: 120, render: () => jsx(PaneSwitch, {}) }) } catch (e) {}
    try { ctx.register({ id: 'statusbtn', area: STATUSBAR_AREAS.right, order: 120, render: () => jsx(PaneSwitch, {}) }) } catch (e) {}
    try {
      ctx.register({ id: 'open', area: PALETTE_AREA,
        data: { id: 'h00-activity-usage.open', label: '00活动与用量：打开右侧面板', keywords: ['活动', '用量', 'token', '额度', 'usage', 'activity'],
          run: () => { try { if (host && typeof host.revealPane === 'function') host.revealPane(ID + ':usage') } catch (e) {} } } })
    } catch (e) {}
    // 本插件(重新)加载后，把合并面板提到右栏最前（只保留这一个标签）
    setTimeout(() => {
      try { host && host.revealPane && host.revealPane(ID + ':usage') } catch (e) {}
    }, 1500)
    setTimeout(() => {
      try { host && host.revealPane && host.revealPane(ID + ':usage') } catch (e) {}
    }, 5000)
  }
}

