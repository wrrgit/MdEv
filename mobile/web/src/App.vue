<template>
  <div class="app-shell">
    <MobileHeader
      :title="title"
      :dirty="!!store.activeTab?.isDirty"
      :saving="store.saving"
      :status-text="statusText"
      @save="onSave"
      @more="moreOpen = !moreOpen"
    />

    <div v-if="moreOpen" class="menu-backdrop" @click="moreOpen = false">
      <div class="more-menu" @click.stop>
        <button class="menu-item" @click="menuAction('new')">新建文件</button>
        <button class="menu-item" @click="menuAction('open')">打开文件</button>
        <button class="menu-item" @click="menuAction('saveAs')">另存为</button>
        <button class="menu-item" @click="menuAction('export')">导出 Markdown</button>
        <button class="menu-item" @click="menuAction('refresh')">刷新文件列表</button>
      </div>
    </div>

    <main class="app-main">
      <div v-if="!store.ready" class="loading-screen">正在初始化工作区...</div>
      <template v-else>
        <FileList v-if="activeNav === 'files'" />
        <MobileEditor v-else-if="activeNav === 'edit'" />
        <MobilePreview v-else-if="activeNav === 'preview'" />
        <SettingsView v-else />
        <InsertBar v-if="activeNav === 'edit'" />
      </template>
    </main>

    <nav class="tab-bar" aria-label="主导航">
      <button
        v-for="item in navItems"
        :key="item.key"
        class="tab-item"
        :class="{ active: activeNav === item.key }"
        @click="selectNav(item.key)"
      >
        <span class="tab-label">{{ item.label }}</span>
      </button>
    </nav>

    <div v-if="saveDialog" class="modal-backdrop" @click.self="saveDialog = false">
      <div class="save-modal">
        <h3>保存为</h3>
        <input
          v-model="saveName"
          class="text-input"
          placeholder="文件名，例如 notes.md"
          @keyup.enter="confirmSave"
        />
        <div class="modal-actions">
          <button class="action-btn" @click="saveDialog = false">取消</button>
          <button class="action-btn primary" @click="confirmSave">保存</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import MobileHeader from './components/MobileHeader.vue'
import FileList from './components/FileList.vue'
import MobileEditor from './components/MobileEditor.vue'
import MobilePreview from './components/MobilePreview.vue'
import SettingsView from './components/SettingsView.vue'
import InsertBar from './components/InsertBar.vue'
import { useEditorStore } from './stores/editorStore'

const store = useEditorStore()
const activeNav = ref('edit')
const moreOpen = ref(false)
const saveDialog = ref(false)
const saveName = ref('')

const navItems = [
  { key: 'files', label: '文件' },
  { key: 'edit', label: '编辑' },
  { key: 'preview', label: '预览' },
  { key: 'settings', label: '设置' }
]

const title = computed(() => store.activeTab?.fileName || 'MdEv')
const statusText = computed(() => {
  if (store.platform === 'android') return 'Android 原生内核'
  if (store.platform === 'harmony') return 'HarmonyOS 原生内核'
  return '浏览器调试模式'
})

const darkMedia = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null

function applyTheme() {
  let theme = store.settings.theme
  if (theme === 'system') theme = darkMedia?.matches ? 'dark' : 'light'
  document.documentElement.setAttribute('data-theme', theme)
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#14171c' : '#ffffff')
}

watch(() => store.settings.theme, applyTheme, { immediate: true })
watch(() => store.settings.fontSize, (size) => {
  document.documentElement.style.setProperty('--preview-font-size', Number(size) + 'px')
}, { immediate: true })
watch(() => store.viewMode, (mode) => {
  if (mode === 'edit' || mode === 'preview') activeNav.value = mode
})

function selectNav(key) {
  activeNav.value = key
  if (key === 'edit' || key === 'preview') store.viewMode = key
  moreOpen.value = false
}

function onSave() {
  moreOpen.value = false
  if (!store.activeTab) {
    store.toast('请先新建或打开文件')
    return
  }
  if (!store.activeTab.filePath) {
    saveName.value = store.activeTab.fileName || '未命名.md'
    saveDialog.value = true
    return
  }
  store.saveActiveFile()
}

async function confirmSave() {
  const ok = await store.saveAs(saveName.value)
  if (ok) saveDialog.value = false
}

async function menuAction(action) {
  moreOpen.value = false
  if (action === 'new') {
    store.openUntitled()
    selectNav('edit')
  } else if (action === 'open') {
    await store.pickAndOpenFile()
    selectNav('edit')
  } else if (action === 'saveAs') {
    if (!store.activeTab) {
      store.toast('请先新建或打开文件')
      return
    }
    saveName.value = store.activeTab.fileName || '未命名.md'
    saveDialog.value = true
  } else if (action === 'export') {
    store.exportActive()
  } else if (action === 'refresh') {
    store.refreshFileTree()
  }
}

function onPageHide() {
  store.flushAutoSave()
  if (store.activeTab?.isDirty) store.saveActiveFile(true)
}

onMounted(() => {
  darkMedia?.addEventListener?.('change', applyTheme)
  window.addEventListener('pagehide', onPageHide)
  store.init()
})

onBeforeUnmount(() => {
  darkMedia?.removeEventListener?.('change', applyTheme)
  window.removeEventListener('pagehide', onPageHide)
})
</script>
