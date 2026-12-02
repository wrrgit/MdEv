import { defineStore } from 'pinia'
import { ref, computed } from 'vue'

function generateId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID()
  }
  return Date.now().toString(36) + Math.random().toString(36).slice(2)
}

export const useEditorStore = defineStore('editor', () => {
  // ── 多标签 ──
  const tabs = ref([])
  const activeTabId = ref(null)

  const activeTab = computed(() => {
    return tabs.value.find(t => t.id === activeTabId.value) || null
  })

  // ── 项目 ──
  const projectRoot = ref(null)
  const fileTree = ref([])
  const expandedPaths = ref(new Set())

  function isPathExpanded(path) {
    return expandedPaths.value.has(path)
  }

  function togglePathExpanded(path) {
    const s = expandedPaths.value
    if (s.has(path)) {
      s.delete(path)
    } else {
      s.add(path)
    }
    expandedPaths.value = new Set(s)
  }

  function collapseAllPaths() {
    expandedPaths.value = new Set()
  }

  function expandPath(path) {
    const s = expandedPaths.value
    s.add(path)
    expandedPaths.value = new Set(s)
  }

  // 递归展开文件树中所有目录（用于「展开全部」）
  function expandAllPaths() {
    const s = new Set(expandedPaths.value)
    const walk = (nodes) => {
      for (const n of nodes) {
        if (n.type === 'directory') {
          s.add(n.path)
          if (n.children && n.children.length) walk(n.children)
        }
      }
    }
    walk(fileTree.value)
    expandedPaths.value = s
  }

  // ── 搜索 ──
  const searchQuery = ref('')
  const searchResults = ref([])
  const searchMode = ref('file')
  // 预览区搜索词高亮
  const searchHighlightTerm = ref('')
  // 右键菜单等处发起的搜索请求：{ term, scope: 'file' | 'open' }，由搜索面板监听消费
  const searchRequest = ref(null)
  // Ctrl+F / 命令面板 / 菜单发起的「聚焦搜索框」请求：自增计数触发 PanelSidebar 聚焦；
  // searchActivateScope 指定预置范围（'file' | 'open' | 'project'），null 表示沿用当前范围
  const searchFocusRequest = ref(0)
  const searchActivateScope = ref(null)

  // ── UI ──
  const showWelcome = ref(true)
  const sidebarPanel = ref('filetree')
  const sidebarVisible = ref(true)
  const sidebarWidth = ref(260)
  const showSettings = ref(false)
  const showExport = ref(false)
  const showAbout = ref(false)
  const showQuickOpen = ref(false)
  const showCommandPalette = ref(false)
  const showHistory = ref(false)
  const exportFormat = ref('pdf')

  // ── 设置 ──
  const settings = ref({
    theme: 'system',
    uiFontFamily: "-apple-system, 'Microsoft YaHei', 'PingFang SC', sans-serif",
    uiFontSize: 13,
    statusBarFontFamily: "-apple-system, 'Microsoft YaHei', 'PingFang SC', sans-serif",
    statusBarFontSize: 12,
    // 状态栏/界面字阶统一迁移标记（见 loadSettings）
    uiV2Migrated: false,
    editorFontFamily: "'JetBrains Mono', 'Cascadia Code', 'Fira Code', monospace",
    editorFontSize: 15,
    previewFontFamily: "-apple-system, 'Microsoft YaHei', 'PingFang SC', sans-serif",
    previewFontSize: 16,
    lineHeight: 1.6,
    tabSize: 4,
    wordWrap: false,
    focusMode: false,
    typewriterMode: false,
    showLineNumbers: true,
    showPreviewLineNumbers: true,
    highlightActiveLine: true,
    matchBrackets: true,
    codeFolding: true,
    scrollSync: true,
    viewMode: 'dual',
    autoSaveEnabled: true,
    autoSaveInterval: 3,
    defaultPanelFocus: 'filetree',
    recentFilesMax: 20,
    assetFolder: 'assets',
    exportFileName: ''
  })

  // ── 最近文件 ──
  const recentFiles = ref([])
  const recentFolders = ref([])

  // ── 当前内容快捷访问 ──
  const content = computed({
    get: () => activeTab.value?.content || '',
    set: (val) => {
      if (activeTab.value) {
        activeTab.value.content = val
        activeTab.value.isDirty = true
      }
    }
  })

  // ── 光标位置 ──
  const cursorLine = ref(1)
  const cursorCol = ref(1)

  // ── 选中文本（状态栏选中统计用）──
  const selectionText = ref('')

  // ── 滚动联动（源码行映射：{source: 'editor'|'preview', line: 文档行号}）──
  const scrollSyncSource = ref(null)

  // ── TOC 当前章节所在行（滚动时自动更新）──
  const currentTocLine = ref(0)

  // ── 保存状态（useAutoSave 写入，状态栏展示：saved / unsaved / saving / readonly / draft）──
  const saveStatus = ref('saved')
  function setSaveStatus(status) { saveStatus.value = status }

  // ── 文件外部变更通知（状态栏短暂显示）──
  const fileChangeNotice = ref('')
  let fileChangeNoticeTimer = null
  function notifyFileChange(msg, ms = 4000) {
    fileChangeNotice.value = msg
    if (fileChangeNoticeTimer) clearTimeout(fileChangeNoticeTimer)
    fileChangeNoticeTimer = setTimeout(() => { fileChangeNotice.value = '' }, ms)
  }

  // 应用内最近一次保存时间戳（用于忽略 watcher 自触发）
  const lastAppSaveTime = ref(0)
  function markAppSave() { lastAppSaveTime.value = Date.now() }

  // 外部重载时短暂抑制自动保存（内容来自磁盘，无需回写）
  const suppressAutoSave = ref(false)

  // ── 标签操作 ──
  // 未命名文档名：未命名.md、未命名 2.md、未命名 3.md …（避开当前已打开的临时文档名）
  function nextUntitledName() {
    const used = new Set(tabs.value.filter(t => !t.filePath).map(t => t.fileName))
    if (!used.has('未命名.md')) return '未命名.md'
    let n = 2
    while (used.has(`未命名 ${n}.md`)) n++
    return `未命名 ${n}.md`
  }

  function addTab(filePath = null, content = '', fileName = '未命名.md') {
    // 去重：同一路径的文件已打开时，直接激活已有标签页（避免重复标签）
    if (filePath) {
      const existing = tabs.value.find(t => t.filePath === filePath)
      if (existing) {
        activeTabId.value = existing.id
        showWelcome.value = false
        return existing.id
      }
    } else if (fileName === '未命名.md') {
      fileName = nextUntitledName()
    }
    const id = generateId()
    const tab = {
      id,
      filePath,
      fileName,
      content,
      isDirty: false,
      hasDraft: false,
      pinned: false,
      scrollPos: 0,
      cursorPos: { line: 0, col: 0 }
    }
    tabs.value.push(tab)
    activeTabId.value = id
    showWelcome.value = false
    return id
  }

  // 会话恢复：以原有 id 重建未命名标签（沿用同一草稿文件）
  function restoreTab({ id, fileName, content, hasDraft = false, pinned = false }) {
    if (!id || tabs.value.some(t => t.id === id)) return null
    tabs.value.push({
      id,
      filePath: null,
      fileName,
      content,
      isDirty: false,
      hasDraft,
      pinned,
      scrollPos: 0,
      cursorPos: { line: 0, col: 0 }
    })
    activeTabId.value = id
    showWelcome.value = false
    return id
  }

  function closeTab(tabId) {
    const idx = tabs.value.findIndex(t => t.id === tabId)
    if (idx === -1) return
    // 固定标签不响应关闭（需先取消固定）
    if (tabs.value[idx].pinned) return

    tabs.value.splice(idx, 1)

    if (activeTabId.value === tabId) {
      if (tabs.value.length > 0) {
        const newIdx = Math.min(idx, tabs.value.length - 1)
        activeTabId.value = tabs.value[newIdx].id
      } else {
        activeTabId.value = null
        showWelcome.value = true
      }
    }
  }

  function closeOtherTabs(tabId) {
    // 保留目标标签 + 全部固定标签
    tabs.value = tabs.value.filter(t => t.id === tabId || t.pinned)
    if (!tabs.value.some(t => t.id === activeTabId.value)) activeTabId.value = tabId
  }

  function closeRightTabs(tabId) {
    const idx = tabs.value.findIndex(t => t.id === tabId)
    if (idx !== -1) {
      // 右侧的固定标签保留（固定标签始终不被关闭）
      const keep = tabs.value.filter((t, i) => i <= idx || t.pinned)
      const removed = tabs.value.length - keep.length
      tabs.value = keep
      if (!tabs.value.some(t => t.id === activeTabId.value)) activeTabId.value = tabId
      return removed
    }
    return 0
  }

  // ── 标签固定（pin）：固定标签排最左、防误关 ──
  function togglePinTab(tabId) {
    const idx = tabs.value.findIndex(t => t.id === tabId)
    if (idx === -1) return
    const tab = tabs.value[idx]
    tab.pinned = !tab.pinned
    const [moved] = tabs.value.splice(idx, 1)
    if (tab.pinned) {
      // 移到固定区块末尾（最后一个固定标签之后）
      const lastPinned = tabs.value.reduce((acc, t, i) => t.pinned ? i + 1 : acc, 0)
      tabs.value.splice(lastPinned, 0, moved)
    } else {
      // 移到未固定区块开头
      const firstUnpinned = tabs.value.findIndex(t => !t.pinned)
      tabs.value.splice(firstUnpinned === -1 ? tabs.value.length : firstUnpinned, 0, moved)
    }
  }

  function setActiveTab(tabId) {
    activeTabId.value = tabId
    showWelcome.value = false
  }

  function updateTabOrder(newOrder) {
    tabs.value = newOrder
  }

  function markAsSaved() {
    if (activeTab.value) {
      activeTab.value.isDirty = false
    }
  }

  // ── 最近文件 ──
  function addRecentFile(filePath) {
    const existing = recentFiles.value.findIndex(f => f.path === filePath)
    if (existing !== -1) {
      const f = recentFiles.value.splice(existing, 1)[0]
      f.lastOpened = new Date().toISOString()
      recentFiles.value.unshift(f)
    } else {
      recentFiles.value.unshift({
        path: filePath,
        fileName: filePath.split(/[\\/]/).pop(),
        pinned: false,
        lastOpened: new Date().toISOString()
      })
      if (recentFiles.value.length > settings.value.recentFilesMax) {
        recentFiles.value = recentFiles.value.slice(0, settings.value.recentFilesMax)
      }
    }
  }

  function addRecentFolder(folderPath) {
    const existing = recentFolders.value.findIndex(f => f.path === folderPath)
    if (existing !== -1) {
      const f = recentFolders.value.splice(existing, 1)[0]
      f.lastOpened = new Date().toISOString()
      recentFolders.value.unshift(f)
    } else {
      recentFolders.value.unshift({
        path: folderPath,
        folderName: folderPath.split(/[\\/]/).pop(),
        pinned: false,
        lastOpened: new Date().toISOString()
      })
    }
  }

  function toggleRecentPin(type, path) {
    const list = type === 'file' ? recentFiles.value : recentFolders.value
    const item = list.find(f => f.path === path)
    if (item) item.pinned = !item.pinned
  }

  function reorderRecent(type, newList) {
    if (type === 'file') recentFiles.value = newList
    else recentFolders.value = newList
  }

  // ── 项目 ──
  function setProjectRoot(path) {
    projectRoot.value = path
    addRecentFolder(path)
  }

  function applyExpandedToTree(nodes) {
    for (const n of nodes) {
      if (n.type === 'directory') {
        n.isExpanded = expandedPaths.value.has(n.path)
        if (n.children) applyExpandedToTree(n.children)
      }
    }
  }

  // ── 会话恢复 ──
  const savedSession = ref(null)   // 上次退出时的标签快照（loadSavedSettings 写入）
  const restoringSession = ref(false)  // 恢复期间抑制会话持久化

  // ── 文件树重命名/删除联动 ──
  function isPathUnder(childPath, parentPath) {
    return childPath.startsWith(parentPath + '\\') || childPath.startsWith(parentPath + '/')
  }

  function handlePathRenamed(oldPath, newPath) {
    const newName = newPath.split(/[\\/]/).pop()
    // 更新已打开标签的文件路径（含目录重命名时其下所有文件）
    for (const t of tabs.value) {
      if (!t.filePath) continue
      if (t.filePath === oldPath) {
        t.filePath = newPath
        t.fileName = newName
      } else if (isPathUnder(t.filePath, oldPath)) {
        t.filePath = newPath + t.filePath.slice(oldPath.length)
      }
    }
    // 同步展开状态
    const s = new Set()
    for (const p of expandedPaths.value) {
      if (p === oldPath) s.add(newPath)
      else if (isPathUnder(p, oldPath)) s.add(newPath + p.slice(oldPath.length))
      else s.add(p)
    }
    expandedPaths.value = s
  }

  function handlePathDeleted(targetPath) {
    // 关闭被删除文件（或目录下文件）的标签页
    const toClose = tabs.value.filter(t => t.filePath && (t.filePath === targetPath || isPathUnder(t.filePath, targetPath)))
    for (const t of toClose) closeTab(t.id)
    // 清理展开状态
    const s = new Set()
    for (const p of expandedPaths.value) {
      if (p !== targetPath && !isPathUnder(p, targetPath)) s.add(p)
    }
    expandedPaths.value = s
  }

  // ── 持久化 ──
  function loadSettings(saved) {
    if (!saved) return
    const next = { ...saved }
    // 一次性迁移：状态栏字号旧默认值 16px 与界面字阶（13px）不一致，
    // 统一改为 12px；用户手动设过其它值的不动，迁移只跑一次。
    if (!next.uiV2Migrated) {
      if (next.statusBarFontSize === 16) next.statusBarFontSize = 12
      next.uiV2Migrated = true
    }
    Object.assign(settings.value, next)
  }

  function loadRecentData(data) {
    if (data?.recentFiles) recentFiles.value = data.recentFiles
    if (data?.recentFolders) recentFolders.value = data.recentFolders
  }

  return {
    tabs, activeTabId, activeTab,
    projectRoot, fileTree, expandedPaths,
    isPathExpanded, togglePathExpanded, collapseAllPaths, expandPath, expandAllPaths,
    applyExpandedToTree,
    searchQuery, searchResults, searchMode, searchHighlightTerm, searchRequest,
    searchFocusRequest, searchActivateScope,
    showWelcome, sidebarPanel, sidebarVisible, sidebarWidth, showSettings, showExport, showAbout, showQuickOpen, showCommandPalette, showHistory, exportFormat,
    settings,
    recentFiles, recentFolders,
    content,
    cursorLine, cursorCol,
    selectionText,
    scrollSyncSource,
    currentTocLine,
    fileChangeNotice, notifyFileChange,
    saveStatus, setSaveStatus,
    lastAppSaveTime, markAppSave,
    suppressAutoSave,
    addTab, restoreTab, closeTab, closeOtherTabs, closeRightTabs, setActiveTab,
    togglePinTab, updateTabOrder, markAsSaved,
    addRecentFile, addRecentFolder, toggleRecentPin, reorderRecent,
    setProjectRoot,
    handlePathRenamed, handlePathDeleted,
    savedSession, restoringSession,
    loadSettings, loadRecentData
  }
})
