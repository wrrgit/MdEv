<template>
  <section class="file-list-wrap">
    <div class="dir-bar">
      <button class="dir-up" :disabled="store.currentDir === '/'" @click="store.goUp()">向上</button>
      <span class="dir-path" :title="store.currentDir">{{ store.currentDir }}</span>
    </div>

    <div class="file-actions">
      <button class="action-btn" @click="startCreate">新建</button>
      <button class="action-btn" @click="store.pickAndOpenFile()">打开文件</button>
      <button class="action-btn" @click="store.pickWorkspace()">切换目录</button>
    </div>

    <div v-if="creating" class="inline-dialog">
      <input v-model="newName" class="text-input" placeholder="文件名，例如 notes.md" @keyup.enter="confirmCreate" />
      <button class="action-btn primary" @click="confirmCreate">创建</button>
      <button class="action-btn" @click="creating = false">取消</button>
    </div>

    <div class="list-scroll">
      <h2 class="section-title">当前目录</h2>
      <div v-if="store.fileTree.length === 0" class="empty-hint list-empty">此目录为空</div>
      <button
        v-for="entry in store.fileTree"
        :key="entry.path"
        class="entry-row"
        @click="openEntry(entry)"
      >
        <span class="entry-icon" :class="{ 'is-dir': entry.isDirectory }">{{ entry.isDirectory ? 'DIR' : 'MD' }}</span>
        <span class="entry-main">
          <span class="entry-name">{{ entry.name }}</span>
          <span class="entry-meta">
            {{ entry.isDirectory ? '文件夹' : store.formatBytes(entry.size) + ' · ' + formatTime(entry.modified) }}
          </span>
        </span>
        <span class="entry-arrow">›</span>
      </button>

      <template v-if="store.recentFiles.length">
        <h2 class="section-title">最近打开</h2>
        <button
          v-for="item in store.recentFiles"
          :key="item.path"
          class="entry-row compact"
          @click="openRecent(item)"
        >
          <span class="entry-icon">MD</span>
          <span class="entry-main">
            <span class="entry-name">{{ item.name }}</span>
            <span class="entry-meta">{{ item.path }}</span>
          </span>
          <span class="entry-remove" @click.stop="store.removeRecentFile(item.path)">×</span>
        </button>
      </template>
    </div>
  </section>
</template>

<script setup>
import { ref } from 'vue'
import { useEditorStore } from '../stores/editorStore'

const store = useEditorStore()
const creating = ref(false)
const newName = ref('')

/** 回退到原有内联输入框 */
function openInlineCreate(name = '') {
  newName.value = name
  creating.value = true
}

async function startCreate() {
  const api = typeof window !== 'undefined' ? window.api : null
  if (!api || typeof api.showInputBox !== 'function') {
    openInlineCreate()
    return
  }

  let name
  try {
    name = await api.showInputBox({
      title: '新建文件',
      label: '文件名',
      value: '',
      placeholder: '例如 notes.md'
    })
  } catch (err) {
    // showInputBox 不可用（无 dialogHost 环境等）→ 回退原逻辑
    console.warn('[MdEv] showInputBox 失败，回退到内联输入框', err)
    openInlineCreate()
    return
  }

  if (name == null) return // 用户取消，不回退
  const trimmed = String(name).trim()
  if (!trimmed) {
    openInlineCreate()
    return
  }
  const ok = await store.createNewFile(trimmed)
  if (!ok) {
    // 创建失败（如同名冲突耗尽候选名）→ 回退让用户修改文件名
    openInlineCreate(trimmed)
  }
}

async function confirmCreate() {
  const ok = await store.createNewFile(newName.value)
  if (ok) creating.value = false
}

function openEntry(entry) {
  if (entry.isDirectory) store.setCurrentDir(entry.path)
  else store.openFile(entry.path)
}

function openRecent(item) {
  store.openFile(item.path)
}

function formatTime(ms) {
  const d = new Date(Number(ms) || Date.now())
  return d.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' }) + ' ' +
    d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
}
</script>
