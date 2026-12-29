// 测试替身：可写的 state 原子 + 可替换的 host.request
const atom = (v) => {
  let cur = v
  const listeners = new Set()
  return {
    get: () => cur,
    set: (x) => { cur = x; for (const fn of [...listeners]) { try { fn(x) } catch (e) {} } },
    subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
  }
}
export const host = {
  state: {
    focusedSessionId: atom(''),
    focusedStoredSessionId: atom(''),
    activeSessionId: atom(''),
    busy: atom(false)
  },
  request: async () => null,
  notify() {},
  revealPane() {}
}
export const useValue = (v) => (v && v.get ? v.get() : v)
export const PALETTE_AREA = 'palette'
export const TITLEBAR_AREAS = {}
export const STATUSBAR_AREAS = {}
export default host
