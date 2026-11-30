// ── JSBridge H5 adapter ──
// Contract: mobile/docs/JSBRIDGE.md (v1.0). Do not invent method names here.
//
// Native channel:
//   window.MdEvBridgeNative.invoke(method, argsJson, callbackId)
//   window.__MdEvBridgeCallback(callbackId, resultJson)
// H5 business API:
//   window.MdEvBridge.invoke(method, args) -> Promise<{ success, data, error }>
//
// When no native bridge is injected (plain browser / npm run dev), every method
// runs a localStorage-backed fallback with identical shapes and error codes.

const METHODS = new Set([
  'getPlatform',
  'getDocumentsDir',
  'readFile',
  'writeFile',
  'createFile',
  'pickFile',
  'pickDirectory',
  'listDirectory',
  'getSettings',
  'setSettings',
  'exportFile',
  'showToast',
  'openExternal'
])

const TIMEOUT_MS = 10000
const FS_KEY = 'mdev.fallback.fs.v1'
const SETTINGS_KEY = 'mdev.fallback.settings.v1'
const DOCS_DIR = '/Documents'

export const DEFAULT_SETTINGS = {
  theme: 'light',
  fontSize: 16,
  lineHeight: 1.6,
  tabSize: 2,
  autoSave: true,
  autoSaveDelay: 1500
}

const WELCOME_MD = [
  '# 欢迎使用 MdEv',
  '',
  '这是移动端 H5 内核的示例文档，可直接编辑并自动保存。',
  '',
  '## 快捷操作', '',
  '- 底部标签栏切换 文件 / 编辑 / 预览 / 设置',
  '- 编辑页工具栏可插入标题、加粗、斜体、链接与代码块',
  '- 顶部「保存」按钮可保存到本地，右上角「更多」可导出 Markdown',
  '',
  '> 在原生壳中，文件读写由 JSBridge 交给 Android / HarmonyOS 实现。',
  '',
  '```js',
  "const r = await window.MdEvBridge.invoke('getPlatform')",
  'console.log(r.data)',
  '```'
].join('\n')

const pendingCalls = new Map()
let seq = 0
let installed = false

function ok(data) {
  return { success: true, data }
}

function fail(error) {
  return { success: false, error }
}

function normalizeResult(result, fallbackError) {
  if (!result || typeof result !== 'object') {
    return { success: false, data: undefined, error: fallbackError }
  }
  if (result.success !== true) {
    return { success: false, data: undefined, error: result.error || fallbackError }
  }
  return { success: true, data: result.data, error: undefined }
}

function hasNativeBridge() {
  return !!(typeof window !== 'undefined' &&
    window.MdEvBridgeNative &&
    typeof window.MdEvBridgeNative.invoke === 'function')
}

function safeArgs(args) {
  return args && typeof args === 'object' && !Array.isArray(args) ? args : {}
}

function withTimeout(promise) {
  return new Promise((resolve) => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      resolve({ success: false, data: undefined, error: 'bridge_timeout' })
    }, TIMEOUT_MS)
    Promise.resolve(promise).then(
      (r) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(normalizeResult(r, 'io_error'))
      },
      () => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve({ success: false, data: undefined, error: 'io_error' })
      }
    )
  })
}

// ── localStorage virtual file system ──
function readFs() {
  try {
    const raw = localStorage.getItem(FS_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    return {
      files: parsed.files && typeof parsed.files === 'object' ? parsed.files : {},
      dirs: parsed.dirs && typeof parsed.dirs === 'object' ? parsed.dirs : {},
      meta: parsed.meta && typeof parsed.meta === 'object' ? parsed.meta : {}
    }
  } catch {
    return null
  }
}

function writeFs(fs) {
  try {
    localStorage.setItem(FS_KEY, JSON.stringify(fs))
  } catch {
    // Storage full or disabled: keep the in-memory copy usable for this session.
  }
}

function ensureFs() {
  const fs = readFs() || { files: {}, dirs: {}, meta: {} }
  let changed = false
  if (!fs.dirs['/']) { fs.dirs['/'] = Date.now(); changed = true }
  if (!fs.dirs[DOCS_DIR]) { fs.dirs[DOCS_DIR] = Date.now(); changed = true }
  if (Object.keys(fs.files).length === 0) {
    const name = DOCS_DIR + '/welcome.md'
    fs.files[name] = WELCOME_MD
    fs.meta[name] = Date.now()
    changed = true
  }
  if (changed) writeFs(fs)
  return fs
}

function normalizePath(value) {
  if (typeof value !== 'string' || !value.trim()) return null
  const p = value.trim().replace(/\\/g, '/')
  if (!p.startsWith('/')) return null
  const parts = []
  for (const seg of p.split('/')) {
    if (!seg || seg === '.') continue
    if (seg === '..') return null
    parts.push(seg)
  }
  return '/' + parts.join('/')
}

function parentOf(path) {
  if (path === '/') return '/'
  const i = path.lastIndexOf('/')
  return i <= 0 ? '/' : path.slice(0, i)
}

function baseName(path) {
  return path.slice(path.lastIndexOf('/') + 1)
}

function byteSize(text) {
  const value = String(text == null ? '' : text)
  if (typeof TextEncoder !== 'undefined') {
    try { return new TextEncoder().encode(value).length } catch { /* fall through */ }
  }
  return value.length
}

function ensureParents(fs, path) {
  let p = parentOf(path)
  while (p !== '/' && !fs.dirs[p]) {
    fs.dirs[p] = Date.now()
    fs.meta[p] = Date.now()
    p = parentOf(p)
  }
}

function openFileInput(options = {}) {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.style.cssText = 'position:fixed;left:-9999px;top:-9999px;opacity:0;'
    if (options.accept) input.accept = options.accept
    if (options.directory) input.setAttribute('webkitdirectory', '')
    document.body.appendChild(input)

    let settled = false
    const finish = (files) => {
      if (settled) return
      settled = true
      window.removeEventListener('focus', onFocus)
      if (input.parentNode) input.parentNode.removeChild(input)
      resolve(files && files.length ? files : null)
    }
    const onFocus = () => {
      // If no change fired shortly after the picker closed, the user cancelled.
      setTimeout(() => {
        if (!settled && (!input.files || input.files.length === 0)) finish(null)
      }, 500)
    }

    input.addEventListener('change', () => finish(input.files))
    window.addEventListener('focus', onFocus)
    try {
      input.click()
    } catch {
      finish(null)
    }
  })
}

function readTextFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('io_error'))
    reader.readAsText(file, 'UTF-8')
  })
}

// ── fallback implementations ──
function fallbackGetPlatform() {
  return ok('web')
}

function fallbackGetDocumentsDir() {
  ensureFs()
  return ok({ path: DOCS_DIR, name: 'Documents' })
}

function fallbackReadFile(args) {
  const path = normalizePath(args.path)
  if (!path) return fail('invalid_path')
  const fs = ensureFs()
  if (fs.dirs[path] !== undefined) return fail('unsupported_type')
  if (fs.files[path] === undefined) return fail('file_not_found')
  const content = String(fs.files[path])
  return ok({ content, name: baseName(path), size: byteSize(content) })
}

function fallbackWriteFile(args) {
  const path = normalizePath(args.path)
  if (!path || path === '/') return fail('invalid_path')
  const content = args.content == null ? '' : String(args.content)
  const fs = ensureFs()
  if (fs.dirs[path] !== undefined) return fail('unsupported_type')
  ensureParents(fs, path)
  fs.files[path] = content
  fs.meta[path] = Date.now()
  writeFs(fs)
  return ok({ path, size: byteSize(content) })
}

function fallbackCreateFile(args) {
  const parent = normalizePath(args.parentPath || DOCS_DIR)
  const name = typeof args.name === 'string' ? args.name.trim() : ''
  if (!parent || !name || name === '.' || name === '..' || /[\\/]/.test(name)) {
    return fail('invalid_path')
  }
  const path = parent === '/' ? '/' + name : parent + '/' + name
  const fs = ensureFs()
  if (fs.files[path] !== undefined || fs.dirs[path] !== undefined) return fail('already_exists')
  if (!fs.dirs[parent]) return fail('file_not_found')
  const content = args.content == null ? '' : String(args.content)
  fs.files[path] = content
  fs.meta[path] = Date.now()
  writeFs(fs)
  return ok({ path, name })
}

async function fallbackPickFile(args) {
  const exts = Array.isArray(args.extensions)
    ? args.extensions.filter(x => typeof x === 'string' && /^[a-z0-9]+$/i.test(x)).map(x => x.replace(/^\./, '').toLowerCase())
    : []
  const accept = exts.length ? exts.map(x => '.' + x).join(',') : ''
  const files = await openFileInput({ accept })
  if (!files) return ok(null)

  const file = files[0]
  const content = await readTextFile(file)
  const fs = ensureFs()
  let path = DOCS_DIR + '/' + file.name
  if (fs.files[path] !== undefined || fs.dirs[path] !== undefined) {
    const dot = file.name.lastIndexOf('.')
    const stem = dot > 0 ? file.name.slice(0, dot) : file.name
    const ext = dot > 0 ? file.name.slice(dot) : ''
    let n = 2
    while (fs.files[path] !== undefined || fs.dirs[path] !== undefined) {
      path = DOCS_DIR + '/' + stem + ' ' + (n++) + ext
    }
  }
  fs.files[path] = content
  fs.meta[path] = Date.now()
  writeFs(fs)
  return ok({ path, name: file.name, content })
}

async function fallbackPickDirectory() {
  const files = await openFileInput({ directory: true })
  if (!files) return ok(null)

  const first = files[0]
  const partsOf = (f) => String(f.webkitRelativePath || f.name).split('/').filter(Boolean)
  const rootName = partsOf(first)[0] || first.name
  const rootPath = DOCS_DIR + '/' + rootName
  const fs = ensureFs()
  fs.dirs[rootPath] = Date.now()
  fs.meta[rootPath] = Date.now()

  for (const file of files) {
    const parts = partsOf(file)
    let dir = rootPath
    for (let i = 1; i < parts.length - 1; i++) {
      dir += '/' + parts[i]
      if (!fs.dirs[dir]) { fs.dirs[dir] = Date.now(); fs.meta[dir] = Date.now() }
    }
    const path = dir + '/' + (parts[parts.length - 1] || file.name)
    fs.files[path] = await readTextFile(file)
    fs.meta[path] = Date.now()
  }
  writeFs(fs)
  return ok({ path: rootPath, name: rootName })
}

function fallbackListDirectory(args) {
  const dir = normalizePath(args.path)
  if (!dir) return fail('invalid_path')
  const fs = ensureFs()
  if (dir !== '/' && fs.dirs[dir] === undefined && fs.files[dir] === undefined) {
    return fail('file_not_found')
  }
  if (fs.files[dir] !== undefined) return fail('unsupported_type')

  const entries = []
  for (const [path, modified] of Object.entries(fs.dirs)) {
    if (path === '/' || parentOf(path) !== dir) continue
    const name = baseName(path)
    if (name.startsWith('.')) continue
    entries.push({ name, path, isDirectory: true, size: 0, modified: Number(modified) || Date.now() })
  }
  for (const [path, content] of Object.entries(fs.files)) {
    if (parentOf(path) !== dir) continue
    const name = baseName(path)
    if (name.startsWith('.')) continue
    entries.push({
      name,
      path,
      isDirectory: false,
      size: byteSize(content),
      modified: Number(fs.meta[path]) || Date.now()
    })
  }
  entries.sort((a, b) => {
    if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1
    return a.name.localeCompare(b.name, 'zh-CN')
  })
  return ok({ entries })
}

function fallbackGetSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (!raw) return ok({ ...DEFAULT_SETTINGS })
    const parsed = JSON.parse(raw)
    const saved = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
    return ok({ ...DEFAULT_SETTINGS, ...saved })
  } catch {
    return ok({ ...DEFAULT_SETTINGS })
  }
}

function fallbackSetSettings(args) {
  const settings = args.settings && typeof args.settings === 'object' && !Array.isArray(args.settings)
    ? args.settings
    : {}
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
  } catch {
    return fail('io_error')
  }
  return ok({ success: true })
}

function fallbackExportFile(args) {
  const name = typeof args.name === 'string' && args.name.trim() ? args.name.trim() : 'untitled.md'
  const fileName = name.replace(/[\\/]/g, '_')
  const mime = typeof args.mime === 'string' && args.mime ? args.mime : 'text/markdown'
  const blob = new Blob([args.content == null ? '' : String(args.content)], { type: mime })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  if (link.parentNode) link.parentNode.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return ok({ path: 'downloads/' + fileName })
}

function fallbackShowToast(args) {
  const el = document.createElement('div')
  el.className = 'mdev-toast'
  el.textContent = String(args.message == null ? '' : args.message)
  el.style.cssText = 'position:fixed;left:50%;bottom:calc(92px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:9999;max-width:80vw;padding:10px 16px;border-radius:10px;background:rgba(24,28,36,.92);color:#fff;font-size:14px;box-shadow:0 6px 24px rgba(0,0,0,.2);'
  document.body.appendChild(el)
  setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el) }, 2400)
  return ok({})
}

function fallbackOpenExternal(args) {
  let parsed
  try {
    parsed = new URL(String(args.url || ''))
  } catch {
    return fail('invalid_url')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return fail('invalid_url')
  // With noopener the return value may be null even when the tab opened.
  window.open(parsed.href, '_blank', 'noopener,noreferrer')
  return ok({})
}

const FALLBACKS = {
  getPlatform: fallbackGetPlatform,
  getDocumentsDir: fallbackGetDocumentsDir,
  readFile: fallbackReadFile,
  writeFile: fallbackWriteFile,
  createFile: fallbackCreateFile,
  pickFile: fallbackPickFile,
  pickDirectory: fallbackPickDirectory,
  listDirectory: fallbackListDirectory,
  getSettings: fallbackGetSettings,
  setSettings: fallbackSetSettings,
  exportFile: fallbackExportFile,
  showToast: fallbackShowToast,
  openExternal: fallbackOpenExternal
}

// ── public API ──
export function invoke(method, args = {}) {
  if (!METHODS.has(method)) {
    return Promise.resolve({ success: false, data: undefined, error: 'unsupported_method' })
  }
  const safe = safeArgs(args)

  if (!hasNativeBridge()) {
    // Run synchronously inside the executor: file pickers need a live user gesture.
    return withTimeout(new Promise((resolve, reject) => {
      try {
        resolve(FALLBACKS[method](safe))
      } catch (err) {
        reject(err)
      }
    }))
  }

  return new Promise((resolve) => {
    const callbackId = 'cb_' + (++seq).toString(36) + '_' + Date.now().toString(36)
    const timer = setTimeout(() => {
      if (!pendingCalls.has(callbackId)) return
      pendingCalls.delete(callbackId)
      resolve({ success: false, data: undefined, error: 'bridge_timeout' })
    }, TIMEOUT_MS)

    pendingCalls.set(callbackId, { resolve, timer })
    try {
      window.MdEvBridgeNative.invoke(method, JSON.stringify(safe), callbackId)
    } catch {
      clearTimeout(timer)
      pendingCalls.delete(callbackId)
      resolve({ success: false, data: undefined, error: 'io_error' })
    }
  })
}

export function installBridge() {
  if (installed || typeof window === 'undefined') return
  installed = true

  window.__MdEvBridgeCallback = (callbackId, resultJson) => {
    const entry = pendingCalls.get(callbackId)
    if (!entry) return
    pendingCalls.delete(callbackId)
    clearTimeout(entry.timer)
    let result = resultJson
    if (typeof resultJson === 'string') {
      try {
        result = JSON.parse(resultJson)
      } catch {
        result = null
      }
    }
    entry.resolve(normalizeResult(result, 'io_error'))
  }

  window.MdEvBridge = {
    invoke,
    get isNative() {
      return hasNativeBridge()
    }
  }
}

installBridge()
