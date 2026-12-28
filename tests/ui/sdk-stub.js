export const host = {
  state: {
    focusedStoredSessionId: { get: () => '', subscribe: () => () => {} },
    activeSessionId: { get: () => '', subscribe: () => () => {} },
    busy: { get: () => false, subscribe: () => () => {} }
  },
  request: async () => null,
  revealPane() {}
}
export const useValue = (v) => (v && v.get ? v.get() : v)
export const PALETTE_AREA = 'palette'
export const TITLEBAR_AREAS = {}
export const STATUSBAR_AREAS = {}
export default host
