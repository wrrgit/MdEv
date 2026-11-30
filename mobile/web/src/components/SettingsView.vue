<template>
  <section class="settings-wrap">
    <h2 class="settings-heading">外观</h2>
    <div class="setting-row">
      <span class="setting-label">主题</span>
      <div class="segmented">
        <button
          v-for="item in themes"
          :key="item.value"
          class="segment"
          :class="{ active: store.settings.theme === item.value }"
          @click="store.applySettings({ theme: item.value })"
        >{{ item.label }}</button>
      </div>
    </div>

    <div class="setting-row column">
      <div class="setting-line">
        <span class="setting-label">正文字号</span>
        <span class="setting-value">{{ store.settings.fontSize }} px</span>
      </div>
      <div class="stepper">
        <button class="step-btn" :disabled="store.settings.fontSize <= 12" @click="changeFontSize(-1)">−</button>
        <input
          class="range-input"
          type="range"
          min="12"
          max="24"
          step="1"
          :value="store.settings.fontSize"
          @change="onFontSizeInput"
        />
        <button class="step-btn" :disabled="store.settings.fontSize >= 24" @click="changeFontSize(1)">+</button>
      </div>
    </div>

    <div class="setting-row">
      <span class="setting-label">自动保存</span>
      <button
        class="switch"
        :class="{ on: store.settings.autoSave }"
        role="switch"
        :aria-checked="store.settings.autoSave ? 'true' : 'false'"
        @click="store.applySettings({ autoSave: !store.settings.autoSave })"
      ><span class="switch-knob" /></button>
    </div>

    <div class="setting-row">
      <span class="setting-label">保存延迟</span>
      <select class="select-input" :value="store.settings.autoSaveDelay" @change="onDelayChange">
        <option :value="1000">1 秒</option>
        <option :value="1500">1.5 秒</option>
        <option :value="3000">3 秒</option>
        <option :value="5000">5 秒</option>
      </select>
    </div>

    <h2 class="settings-heading">文档</h2>
    <div class="setting-row">
      <span class="setting-label">导出当前文件</span>
      <button class="action-btn primary" @click="exportDocument()">导出文档</button>
    </div>
    <div class="setting-row">
      <span class="setting-label">清空最近记录</span>
      <button class="action-btn" @click="clearRecents">清空</button>
    </div>

    <div class="info-card">
      <div>运行平台：<strong>{{ platformLabel }}</strong></div>
      <div>文档目录：<span class="info-path">{{ store.currentDir }}</span></div>
      <div>编辑器：CodeMirror 6 · Markdown-it</div>
    </div>
  </section>
</template>

<script setup>
import { computed } from 'vue'
import { useEditorStore } from '../stores/editorStore'
import { parseMarkdown } from '../core/parser'

const store = useEditorStore()
const themes = [
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
  { value: 'system', label: '跟随系统' }
]

const platformLabel = computed(() => {
  if (store.platform === 'android') return 'Android'
  if (store.platform === 'harmony') return 'HarmonyOS'
  return '浏览器'
})

function changeFontSize(delta) {
  const next = Math.min(24, Math.max(12, Number(store.settings.fontSize) + delta))
  store.applySettings({ fontSize: next })
}

function onFontSizeInput(event) {
  store.applySettings({ fontSize: Number(event.target.value) })
}

function onDelayChange(event) {
  store.applySettings({ autoSaveDelay: Number(event.target.value) })
}

function clearRecents() {
  store.recentFiles.forEach(item => store.removeRecentFile(item.path))
  store.toast('已清空最近记录')
}

/**
 * 导出当前文档：优先走 tauri 兼容层的 window.api.exportHtml（JSBridge exportFile），
 * 失败或垫片不可用时回退到 store.exportActive()（原 exportFile 直调）。
 */
async function exportDocument() {
  const tab = store.activeTab
  if (!tab) {
    store.toast('没有可导出的文件')
    return false
  }

  const name = /\.md$/i.test(tab.fileName) ? tab.fileName : tab.fileName + '.md'
  const htmlName = name.replace(/\.md$/i, '.html')
  const api = typeof window !== 'undefined' ? window.api : null

  if (api && typeof api.exportHtml === 'function') {
    try {
      const content = await parseMarkdown(tab.content, {
        filePath: tab.filePath,
        projectRoot: store.documentsDir?.path
      })
      const r = await api.exportHtml({
        defaultPath: htmlName,
        content,
        theme: store.settings.theme === 'dark' ? 'dark' : 'light'
      })
      if (r && r.success) {
        store.toast('已导出: ' + htmlName)
        return true
      }
      if (r && r.error && r.error !== 'unsupported_method') {
        console.warn('[MdEv] window.api.exportHtml 导出失败，回退 Markdown 导出', r.error)
      }
    } catch (err) {
      console.warn('[MdEv] window.api.exportHtml 异常，回退 Markdown 导出', err)
    }
  }

  return store.exportActive()
}
</script>
