const { JSDOM } = require('jsdom')
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true })
const { window } = dom
global.window = window
global.document = window.document
global.navigator = window.navigator
global.HTMLElement = window.HTMLElement
global.HTMLInputElement = window.HTMLInputElement
global.HTMLTextAreaElement = window.HTMLTextAreaElement
global.Node = window.Node
global.Event = window.Event
global.MouseEvent = window.MouseEvent
global.KeyboardEvent = window.KeyboardEvent
window.IS_REACT_ACT_ENVIRONMENT = true
global.IS_REACT_ACT_ENVIRONMENT = true
require('./.build/test-bundle.cjs')
