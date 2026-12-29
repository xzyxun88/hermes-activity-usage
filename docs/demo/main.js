// 文档截图专用入口：在普通网页里挂载「00活动与用量」面板，数据全部来自 ./sdk.js 的假数据。
// 重新生成截图（仓库根目录）：
//   npx esbuild docs/demo/main.js --bundle --format=iife --alias:@hermes/plugin-sdk=./docs/demo/sdk.js --outfile=docs/demo/bundle.js
// 然后用 Chrome 打开 docs/demo/index.html 截图。
import React from 'react'
import { createRoot } from 'react-dom/client'
import plugin from '../../desktop/plugin.js'
import { REST } from './sdk.js'

const store = {}
const panes = []
const ctx = {
  storage: {
    get: (k, d) => (k in store ? store[k] : d),
    set: (k, v) => { store[k] = v; return true }
  },
  async rest(path) {
    const key = String(path || '').split('?')[0]
    if (REST[key]) return REST[key]
    return { ok: false, error: '演示数据里没有 ' + key }
  },
  register(c) { if (c && c.area === 'panes' && typeof c.render === 'function') panes.push(c) },
  runAction() {}
}

plugin.register(ctx)
const root = createRoot(document.getElementById('pane'))
root.render(React.createElement(panes[0].render, {}))
