// ── Mobile editor store (trimmed for the H5 core) ──
// All file / settings I/O goes through the JSBridge contract. No desktop
// preload API, no Electron / Node APIs, no desktop-only UI state.

import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { invoke, DEFAULT_SETTINGS } from '../bridge/index.js'

const RECENTS_KEY = 'mdev.mobile.recentFiles.v1'
const MAX_RECENTS = 20
const MD_EXTENSIONS = ['md', 'markdown', 'txt', 'mdown', 'mkd']

const ERROR_LABELS = {
  permission_denied: '没有权限访问该文件',
  file_not_found: '文件不存在',
  already_exists: '同名文件已存在',
  invalid_path: '路径不合法',
  invalid_url: '链接地址不合法',
  unsupported_type: '不支持的文件类型',
  cancelled: '已取消',
  io_error: '读写失败',
  unsupported_method: '当前平台不支持此操作',
  bridge_timeout: '操作超时，请重试'
}

function generateId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID()
  return Date.now().toString(36) + Math.random().toString(36).slice(2)
}

function parentOf(path) {
  if (!path || path === '/') return '/'
  const i = path.lastIndexOf('/')
  return i <= 0 ? '/' : path.slice(0, i)
}

function baseName(path) {
  return String(path || '').split(/[\\/]/).pop() || ''
}

function numberedName(name, n) {
  const dot = name.lastIndexOf('.')
  const stem = dot > 0 ? name.slice(0, dot) : name
  const ext = dot > 0 ? name.slice(dot) : ''
  return stem + ' ' + n + ext
}

function formatBytes(size) {
  const n = Number(size) || 0
  if (n < 1024) return n + ' B'
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB'
  return (n / 1024 / 1024).toFixed(1) + ' MB'
}

export const useEditorStore = defineStore('editor', () => {
  const tabs = ref([])
  const activeTabId = ref(null)
  const activeTab = computed(() => tabs.value.find(t => t.id === activeTabId.value) || null)
  const hasDirtyTabs = computed(() => tabs.value.some(t => t.isDirty))

  const content = computed({
    get: () => activeTab.value?.content || '',
    set: (val) => {
      if (activeTab.value) updateContent(val)
    }
  })

  const settings = ref({ ...DEFAULT_SETTINGS })
  const recentFiles = ref([])
  const fileTree = ref([])
  const currentDir = ref('/Documents')
  const documentsDir = ref(null)
  const platform = ref('web')
  const viewMode = ref('edit')
  const ready = ref(false)
  const saving = ref(false)

  let autoSaveTimer = null

  function toast(message) {
    invoke('showToast', { message: String(message) }).catch(() => {})
  }

  function reportError(result, prefix = '') {
    const label = ERROR_LABELS[result?.error] || result?.error || '操作失败'
    toast(prefix ? prefix + ': ' + label : label)
  }

  // ── tabs ──
  function nextUntitledName() {
    const used = new Set(tabs.value.filter(t => !t.filePath).map(t => t.fileName))
    if (!used.has('未命名.md')) return '未命名.md'
    let n = 2
    while (used.has('未命名 ' + n + '.md')) n++
    return '未命名 ' + n + '.md'
  }

  function addTab(filePath = null, fileContent = '', fileName = '未命名.md') {
    if (filePath) {
      const found = tabs.value.find(t => t.filePath === filePath)
      if (found) {
        activeTabId.value = found.id
        return found.id
      }
    }
    const tab = {
      id: generateId(),
      filePath,
      fileName: fileName || baseName(filePath) || nextUntitledName(),
      content: fileContent || '',
      isDirty: false
    }
    tabs.value.push(tab)
    activeTabId.value = tab.id
    return tab.id
  }

  function openUntitled() {
    return addTab(null, '', nextUntitledName())
  }

  function setActiveTab(id) {
    if (tabs.value.some(t => t.id === id)) activeTabId.value = id
  }

  function closeTab(id) {
    const idx = tabs.value.findIndex(t => t.id === id)
    if (idx === -1) return
    if (tabs.value[idx].isDirty) {
      // Auto-save is debounced; flush the pending write before discarding the tab.
      saveTab(id, true)
    }
    tabs.value.splice(idx, 1)
    if (activeTabId.value === id) {
      const next = tabs.value[Math.min(idx, tabs.value.length - 1)]
      activeTabId.value = next ? next.id : null
    }
  }

  // ── recents ──
  function loadRecents() {
    try {
      const raw = localStorage.getItem(RECENTS_KEY)
      const parsed = raw ? JSON.parse(raw) : []
      recentFiles.value = Array.isArray(parsed) ? parsed.slice(0, MAX_RECENTS) : []
    } catch {
      recentFiles.value = []
    }
  }

  function saveRecents() {
    try {
      localStorage.setItem(RECENTS_KEY, JSON.stringify(recentFiles.value))
    } catch { /* ignore quota errors */ }
  }

  function addRecentFile(path) {
    if (!path) return
    const rest = recentFiles.value.filter(f => f.path !== path)
    rest.unshift({ path, name: baseName(path), lastOpened: Date.now() })
    recentFiles.value = rest.slice(0, MAX_RECENTS)
    saveRecents()
  }

  function removeRecentFile(path) {
    recentFiles.value = recentFiles.value.filter(f => f.path !== path)
    saveRecents()
  }

  // ── files ──
  async function init() {
    const [platformRes, dirRes, settingsRes] = await Promise.all([
      invoke('getPlatform'),
      invoke('getDocumentsDir'),
      invoke('getSettings')
    ])
    if (platformRes.success) platform.value = platformRes.data
    if (dirRes.success && dirRes.data?.path) {
      documentsDir.value = dirRes.data
      currentDir.value = dirRes.data.path
    }
    if (settingsRes.success && settingsRes.data) {
      settings.value = { ...DEFAULT_SETTINGS, ...settingsRes.data }
    }
    loadRecents()
    await refreshFileTree()
    ready.value = true
  }

  async function refreshFileTree(path = currentDir.value) {
    const r = await invoke('listDirectory', { path })
    fileTree.value = r.success && Array.isArray(r.data?.entries) ? r.data.entries : []
    return r
  }

  async function setCurrentDir(path) {
    currentDir.value = path
    await refreshFileTree(path)
  }

  async function goUp() {
    const parent = parentOf(currentDir.value)
    if (parent === currentDir.value) return
    await setCurrentDir(parent)
  }

  async function openFile(path) {
    const r = await invoke('readFile', { path })
    if (!r.success) {
      reportError(r, '打开文件失败')
      return false
    }
    addTab(path, r.data.content, r.data.name)
    addRecentFile(path)
    viewMode.value = 'edit'
    return true
  }

  async function pickAndOpenFile() {
    const r = await invoke('pickFile', { extensions: MD_EXTENSIONS })
    if (!r.success) {
      reportError(r, '选择文件失败')
      return false
    }
    if (!r.data) return false
    addTab(r.data.path, r.data.content, r.data.name)
    addRecentFile(r.data.path)
    await refreshFileTree(parentOf(r.data.path))
    return true
  }

  async function pickWorkspace() {
    const r = await invoke('pickDirectory')
    if (!r.success) {
      reportError(r, '选择目录失败')
      return false
    }
    if (!r.data) return false
    await setCurrentDir(r.data.path)
    toast('已切换到: ' + r.data.name)
    return true
  }

  async function createNewFile(name) {
    const base = String(name || '').trim() || nextUntitledName()
    let candidate = base
    for (let i = 0; i < 50; i++) {
      const r = await invoke('createFile', {
        parentPath: currentDir.value,
        name: candidate,
        content: ''
      })
      if (r.success) {
        await refreshFileTree()
        return await openFile(r.data.path)
      }
      if (r.error !== 'already_exists') {
        reportError(r, '新建文件失败')
        return false
      }
      candidate = numberedName(base, i + 2)
    }
    toast('无法生成唯一文件名')
    return false
  }

  async function saveTab(tabId, silent = false) {
    const tab = tabs.value.find(t => t.id === tabId)
    if (!tab) return false
    saving.value = true
    try {
      let path = tab.filePath
      let created = false
      if (!path) {
        let candidate = tab.fileName || nextUntitledName()
        for (let i = 0; i < 50; i++) {
          const r = await invoke('createFile', {
            parentPath: currentDir.value,
            name: candidate,
            content: tab.content
          })
          if (r.success) {
            path = r.data.path
            tab.filePath = path
            tab.fileName = r.data.name
            created = true
            addRecentFile(path)
            await refreshFileTree()
            break
          }
          if (r.error !== 'already_exists') {
            reportError(r, '保存失败')
            return false
          }
          candidate = numberedName(tab.fileName || '未命名.md', i + 2)
        }
        if (!path) {
          toast('无法生成唯一文件名')
          return false
        }
      }

      if (!created) {
        const r = await invoke('writeFile', { path, content: tab.content })
        if (!r.success) {
          reportError(r, '保存失败')
          return false
        }
      }
      tab.isDirty = false
      if (!silent) toast('已保存: ' + tab.fileName)
      return true
    } finally {
      saving.value = false
    }
  }

  function saveActiveFile(silent = false) {
    if (!activeTabId.value) {
      if (!silent) toast('没有正在编辑的文件')
      return Promise.resolve(false)
    }
    return saveTab(activeTabId.value, silent)
  }

  async function saveAs(name) {
    const tab = activeTab.value
    if (!tab) return false
    const target = String(name || '').trim()
    if (!target) {
      toast('请输入文件名')
      return false
    }
    const r = await invoke('createFile', {
      parentPath: currentDir.value,
      name: target,
      content: tab.content
    })
    if (!r.success) {
      reportError(r, '另存为失败')
      return false
    }
    tab.filePath = r.data.path
    tab.fileName = r.data.name
    tab.isDirty = false
    addRecentFile(r.data.path)
    await refreshFileTree()
    toast('已另存为: ' + tab.fileName)
    return true
  }

  async function exportActive() {
    const tab = activeTab.value
    if (!tab) {
      toast('没有可导出的文件')
      return false
    }
    const name = /\.md$/i.test(tab.fileName) ? tab.fileName : tab.fileName + '.md'
    const r = await invoke('exportFile', {
      name,
      content: tab.content,
      mime: 'text/markdown'
    })
    if (!r.success) {
      reportError(r, '导出失败')
      return false
    }
    toast('已导出: ' + name)
    return true
  }

  async function openExternal(url) {
    const r = await invoke('openExternal', { url })
    if (!r.success) reportError(r, '打开链接失败')
    return r.success
  }

  // ── editing / auto save ──
  function updateContent(value) {
    const tab = activeTab.value
    if (!tab) return
    tab.content = value == null ? '' : String(value)
    tab.isDirty = true
    scheduleAutoSave(tab.id)
  }

  function markAsSaved() {
    if (activeTab.value) activeTab.value.isDirty = false
  }

  function scheduleAutoSave(tabId) {
    if (!settings.value.autoSave) return
    if (autoSaveTimer) clearTimeout(autoSaveTimer)
    const delay = Math.max(500, Number(settings.value.autoSaveDelay) || 1500)
    autoSaveTimer = setTimeout(() => {
      autoSaveTimer = null
      saveTab(tabId, true)
    }, delay)
  }

  function flushAutoSave() {
    if (autoSaveTimer) {
      clearTimeout(autoSaveTimer)
      autoSaveTimer = null
    }
  }

  // ── settings ──
  async function applySettings(patch) {
    settings.value = { ...settings.value, ...patch }
    const r = await invoke('setSettings', { settings: { ...settings.value } })
    if (!r.success) reportError(r, '保存设置失败')
    return r.success
  }

  return {
    tabs, activeTabId, activeTab, content, hasDirtyTabs,
    settings, recentFiles, fileTree, currentDir, documentsDir, platform,
    viewMode, ready, saving,
    init, refreshFileTree, setCurrentDir, goUp,
    openFile, openUntitled, pickAndOpenFile, pickWorkspace, createNewFile,
    saveActiveFile, saveTab, saveAs, exportActive, openExternal,
    updateContent, markAsSaved, scheduleAutoSave, flushAutoSave, applySettings,
    setActiveTab, closeTab, addRecentFile, removeRecentFile, toast, formatBytes
  }
})
