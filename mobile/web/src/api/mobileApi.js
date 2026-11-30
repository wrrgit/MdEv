// MdEv 移动端 window.api 垫片 —— tauri-spike src/api/tauriApi.js 的移动端移植版。
// 唯一替换的是 invoke 后端：Tauri core.invoke → window.MdEvBridge.invoke
//（契约见 mobile/docs/JSBRIDGE.md v1.0，本文件不扩展任何方法名）。
// window.api 的方法名 / 参数 / 返回结构保持与 tauriApi.js 一致，上层组件零改动。
//
// 映射原则：
//   1. 契约已有能力 → 逐一映射：readFile / writeFile / createFile / listDirectory /
//      pickFile / pickDirectory / getSettings / setSettings / exportFile / openExternal。
//      BridgeResult.data 会解包成 tauri 命令的顶层字段（如 readFile 的 content、
//      exportHtml 的 filePath），同时保留 data 字段供新代码取用。
//   2. 契约没有的能力（draft / history / search / watch / rename / delete / exists /
//      save_blob / resolve_path / 保存对话框 / 窗口控制等）→ 明确返回
//      { success: false, error: 'unsupported_method' }，绝不静默 undefined。
//      事件类方法在 tauri 版返回同步 unsubscribe 函数，这里返回 no-op unsubscribe。
//   3. DOM 弹窗沿用 dialogHost + dialogModel（与 Tauri 版同源）。
//   4. PDF / PNG：JSBridge 无二进制写契约 → 降级为导出 HTML 并 toast 提示；
//      exportUtils.js 保留原样，待原生补齐二进制写契约后可零改动接回。

import { createDropPathQueue } from './dragDropPaths.js'
import { showModal } from './dialogHost.js'
import {
  resolveInputBox,
  resolveFormDialog,
  resolveTableDialog,
  resolveConfirmUnsaved
} from './dialogModel.js'

const warned = new Set()

function warnOnce(key, message) {
  if (warned.has(key)) return
  warned.add(key)
  console.warn(message)
}

/** 统一取桥接实例；未注入时返回明确错误，而不是让上层拿到 undefined */
function getBridge() {
  return typeof window !== 'undefined' ? window.MdEvBridge : null
}

function bridgeInvoke(method, args = {}) {
  const bridge = getBridge()
  if (!bridge || typeof bridge.invoke !== 'function') {
    return Promise.resolve({ success: false, error: 'bridge_unavailable' })
  }
  let result
  try {
    result = bridge.invoke(method, args)
  } catch (e) {
    return Promise.resolve({ success: false, error: (e && e.message) || String(e) })
  }
  return Promise.resolve(result).then(
    (r) => (r && typeof r === 'object' ? r : { success: false, error: 'io_error' }),
    (e) => ({ success: false, error: (e && e.message) || String(e) })
  )
}

function unsupported(method) {
  warnOnce(method, `[MdEv] window.api.${method}: JSBridge 契约不支持，返回 unsupported_method`)
  return Promise.resolve({ success: false, error: 'unsupported_method' })
}

/** 契约无事件通道：保持 tauri 版「同步返回 unsubscribe」的形态 */
function unsupportedEvent(method) {
  return () => {
    warnOnce(method, `[MdEv] window.api.${method}: JSBridge 契约无事件通道，监听已忽略`)
    return () => {}
  }
}

/** BridgeResult → tauri 命令的顶层字段形态 */
function toCommandResult(result, pick) {
  if (!result || result.success !== true) {
    return {
      success: false,
      error: (result && result.error) || 'io_error',
      canceled: !!(result && result.canceled)
    }
  }
  const out = { success: true, data: result.data }
  const data = result.data
  if (pick && data && typeof data === 'object') Object.assign(out, pick(data))
  return out
}

function toast(message) {
  bridgeInvoke('showToast', { message }).catch(() => {})
}

function splitPath(filePath) {
  const p = String(filePath || '').replace(/\\/g, '/')
  const i = p.lastIndexOf('/')
  return { parentPath: i > 0 ? p.slice(0, i) : '/', name: p.slice(i + 1) }
}

function showInputBox(options) {
  const o = options || {}
  return showModal({
    title: o.title || '输入',
    fields: [{ name: 'v', label: o.label, value: o.value, placeholder: o.placeholder }],
    buttons: [{ id: 'ok', label: '确定' }, { id: 'cancel', label: '取消' }]
  }).then(resolveInputBox)
}

function showFormDialog(options) {
  const o = options || {}
  const fields = (o.fields || []).map((f) => ({
    name: f.name || 'field',
    label: f.label,
    value: f.value,
    placeholder: f.placeholder
  }))
  return showModal({
    title: o.title || '输入',
    fields,
    buttons: [{ id: 'ok', label: '确定' }, { id: 'cancel', label: '取消' }]
  }).then(resolveFormDialog)
}

function showTableDialog() {
  return showModal({
    title: '插入表格',
    fields: [
      { name: 'rows', label: '行数', type: 'number', value: 3, min: 1, max: 20 },
      { name: 'cols', label: '列数', type: 'number', value: 3, min: 1, max: 10 }
    ],
    buttons: [{ id: 'ok', label: '确定' }, { id: 'cancel', label: '取消' }]
  }).then(resolveTableDialog)
}

function confirmUnsaved(fileName) {
  return showModal({
    title: '未保存的文档',
    fields: [{ type: 'message', value: `“${fileName || '未命名'}” 尚未保存为文件，是否保存？` }],
    buttons: [
      { id: 'save', label: '保存' },
      { id: 'discard', label: '不保存' },
      { id: 'cancel', label: '取消' }
    ]
  }).then(resolveConfirmUnsaved)
}

// 纯 DOM 能力，不依赖 JSBridge / Tauri，原样保留
async function copyHtmlToClipboard(html, text) {
  try {
    if (!navigator.clipboard || !window.ClipboardItem) return false
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/html': new Blob([html || ''], { type: 'text/html' }),
        'text/plain': new Blob([text || ''], { type: 'text/plain' })
      })
    ])
    return true
  } catch {
    return false
  }
}

/** 导出 HTML：对应 tauri 的 export_html（Rust 包 CSS 后落盘），这里走契约 exportFile */
function wrapExportHtml(content, theme) {
  const bg = theme === 'dark' ? '#0d1117' : '#ffffff'
  const fg = theme === 'dark' ? '#e6edf3' : '#24292f'
  return (
    '<!DOCTYPE html>\n<html>\n<head>\n<meta charset="UTF-8">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1.0">\n' +
    '<title>MdEv Export</title>\n<style>' +
    `body{margin:0;padding:24px;background:${bg};color:${fg};` +
    'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;line-height:1.6}' +
    'img{max-width:100%}pre{overflow:auto}table{border-collapse:collapse}' +
    '</style>\n</head>\n<body>\n<div class="markdown-body">' +
    content +
    '</div>\n</body>\n</html>'
  )
}

async function exportHtml(options) {
  const o = options || {}
  if (!o.content) return { success: false, error: 'No content to export' }
  const name =
    typeof o.defaultPath === 'string' && o.defaultPath ? o.defaultPath : 'export.html'
  const result = await bridgeInvoke('exportFile', {
    name,
    content: wrapExportHtml(o.content, o.theme),
    mime: 'text/html'
  })
  return toCommandResult(result, (d) => ({ filePath: d.path }))
}

/** PDF / PNG 降级：二进制写盘不在契约内，改导出 HTML 并明确提示 */
async function exportBinaryFallback(kind, options) {
  const o = options || {}
  const defaultPath = String(o.defaultPath || `export.${kind.toLowerCase()}`)
  const htmlPath = defaultPath.replace(/\.[^.]+$/, '') + '.html'
  const result = await exportHtml({ ...o, defaultPath: htmlPath })
  const message = `当前移动端不支持 ${kind} 二进制导出，已改为导出 HTML`
  toast(message)
  if (!result.success) return result
  return { ...result, warning: message, fallback: 'html' }
}

export function installMobileApi() {
  if (typeof window === 'undefined') return false
  if (window.api) {
    console.info('[MdEv] 检测到已存在的 window.api，跳过移动端垫片安装')
    return false
  }

  const menuListeners = {}
  // 拖拽路径队列保留（与 tauri 版同构）；移动端无原生 drop 路径注入，
  // 仅当 WebView 仍给 File 带 .path 时 getPathForFile 才返回非空值。
  const dropQueue = createDropPathQueue({
    dispatch: (paths) =>
      window.dispatchEvent(new CustomEvent('mdev:tauri-drop', { detail: { paths } }))
  })

  window.api = {
    // ── 拖拽文件路径 ──
    getPathForFile: (file) => dropQueue.consume(file),

    // ── 文件操作 ──
    readFile: (filePath) =>
      bridgeInvoke('readFile', { path: filePath }).then((r) =>
        toCommandResult(r, (d) => ({
          content: d.content,
          name: d.name,
          size: d.size,
          isLarge: false,
          truncated: false,
          truncatedBytes: d.size
        }))
      ),
    writeFile: (filePath, content) =>
      bridgeInvoke('writeFile', { path: filePath, content }).then((r) =>
        toCommandResult(r, (d) => ({ path: d.path, size: d.size }))
      ),
    readDirectory: (dirPath) =>
      bridgeInvoke('listDirectory', { path: dirPath }).then((r) =>
        toCommandResult(r, (d) => ({ tree: d.entries, entries: d.entries }))
      ),
    createFile: (filePath) => {
      const { parentPath, name } = splitPath(filePath)
      return bridgeInvoke('createFile', { parentPath, name }).then((r) =>
        toCommandResult(r, (d) => ({ path: d.path, name: d.name }))
      )
    },
    createDirectory: () => unsupported('createDirectory'),
    rename: () => unsupported('rename'),
    delete: () => unsupported('delete'),
    exists: () => unsupported('exists'),

    // ── 未命名文档草稿 ──
    saveDraft: () => unsupported('saveDraft'),
    readDraft: () => unsupported('readDraft'),
    deleteDraft: () => unsupported('deleteDraft'),
    confirmUnsaved: (fileName) => confirmUnsaved(fileName),

    // ── 图片 ──
    saveClipboardImage: () => unsupported('saveClipboardImage'),
    copyImageFile: () => unsupported('copyImageFile'),

    // ── 本地文件历史 ──
    listHistory: () => unsupported('listHistory'),
    readHistory: () => unsupported('readHistory'),
    restoreHistory: () => unsupported('restoreHistory'),

    // ── 剪贴板 ──
    copyHtmlToClipboard: (html, text) => copyHtmlToClipboard(html, text),

    // ── 文件监听 ──
    watchDirectory: () => unsupported('watchDirectory'),
    unwatchDirectory: () => unsupported('unwatchDirectory'),
    onFileChanged: unsupportedEvent('onFileChanged'),

    // ── 文件关联 / 第二实例打开 ──
    onOpenFile: unsupportedEvent('onOpenFile'),

    // ── 对话框 ──
    openFileDialog: () =>
      bridgeInvoke('pickFile', {}).then((r) =>
        toCommandResult(r, (d) =>
          d ? { path: d.path, name: d.name, content: d.content } : { path: null }
        )
      ),
    openFolderDialog: () =>
      bridgeInvoke('pickDirectory', {}).then((r) =>
        toCommandResult(r, (d) => (d ? { path: d.path, name: d.name } : { path: null }))
      ),
    saveFileDialog: () => unsupported('saveFileDialog'),
    showInputBox: (options) => showInputBox(options),
    showFormDialog: (options) => showFormDialog(options),
    openImageDialog: () =>
      bridgeInvoke('pickFile', { extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }).then((r) =>
        toCommandResult(r, (d) =>
          d ? { path: d.path, name: d.name, content: d.content } : { path: null }
        )
      ),
    showTableDialog: () => showTableDialog(),

    // ── Shell / 路径 ──
    openPath: () => unsupported('openPath'),
    showItemInFolder: () => unsupported('showItemInFolder'),
    openExternal: (url) =>
      bridgeInvoke('openExternal', { url }).then((r) => toCommandResult(r)),
    resolvePath: () => unsupported('resolvePath'),

    // ── 搜索 ──
    searchInProject: () => unsupported('searchInProject'),

    // ── 导出 ──
    exportPdf: (options) => exportBinaryFallback('PDF', options),
    exportHtml: (options) => exportHtml(options),
    exportPng: (options) => exportBinaryFallback('PNG', options),

    // ── 设置 ──
    getSettings: () =>
      bridgeInvoke('getSettings').then((r) =>
        toCommandResult(r, (d) => ({
          settings: d && typeof d.settings === 'object' ? d.settings : d,
          recentFiles: [],
          recentFolders: [],
          session: null
        }))
      ),
    setSettings: (settings) => {
      // tauri 版上层传 { settings: {...} }，JSBridge 契约要求 { settings: <Settings> }
      const payload =
        settings && typeof settings === 'object' && settings.settings && typeof settings.settings === 'object'
          ? settings.settings
          : settings
      return bridgeInvoke('setSettings', { settings: payload }).then((r) => toCommandResult(r))
    },

    // ── 主题 ──
    getNativeTheme: () => unsupported('getNativeTheme'),
    onThemeChanged: unsupportedEvent('onThemeChanged'),

    // ── 窗口控制 ──
    minimizeWindow: () => unsupported('minimizeWindow'),
    maximizeWindow: () => unsupported('maximizeWindow'),
    closeWindow: () => unsupported('closeWindow'),
    isMaximized: () => unsupported('isMaximized'),
    onMaximizeChange: unsupportedEvent('onMaximizeChange'),

    // ── 菜单事件监听 ──
    onMenuEvent: (channel, callback) => {
      const off = unsupportedEvent(`onMenuEvent:${channel}`)(callback)
      menuListeners[channel] = menuListeners[channel] || []
      menuListeners[channel].push(off)
      return off
    },
    removeMenuListener: (channel) => {
      const arr = menuListeners[channel] || []
      arr.forEach((fn) => fn())
      menuListeners[channel] = []
    }
  }

  return true
}

try {
  if (installMobileApi()) console.info('[MdEv] 移动端 window.api 已安装（JSBridge 后端）')
} catch (e) {
  console.error('[MdEv] window.api 垫片安装失败（已隔离，不影响页面渲染）', e)
}

export default installMobileApi
