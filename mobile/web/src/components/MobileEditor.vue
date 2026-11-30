<template>
  <section class="editor-wrap">
    <div class="editor-toolbar" role="toolbar" aria-label="格式工具栏">
      <button
        v-for="tool in tools"
        :key="tool.action"
        class="tool-btn"
        :title="tool.title"
        @click="runEditorAction(tool.action)"
      >{{ tool.label }}</button>
    </div>
    <div class="editor-host">
      <Codemirror
        v-if="store.activeTab"
        :model-value="store.content"
        @update:model-value="onChange"
        :extensions="extensions"
        :style="{ height: '100%', fontSize: store.settings.fontSize + 'px' }"
        :indent-with-tab="true"
        :tab-size="store.settings.tabSize"
        @ready="onReady"
      />
      <div v-else class="empty-state">
        <p>还没有打开任何文件</p>
        <p class="empty-hint">点击下方「文件」新建或打开一个 Markdown 文档</p>
      </div>
    </div>
  </section>
</template>

<script setup>
import { watch, onBeforeUnmount } from 'vue'
import { Codemirror } from 'vue-codemirror'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { EditorView, keymap } from '@codemirror/view'
import { indentWithTab } from '@codemirror/commands'
import { smartEnter, smartTab, smartShiftTab } from '../core/editing.js'
import { useEditorStore } from '../stores/editorStore'
import { editorView, runEditorAction } from '../composables/editorRef'

const store = useEditorStore()

const tools = [
  { action: 'bold', label: 'B', title: '加粗' },
  { action: 'italic', label: 'I', title: '斜体' },
  { action: 'heading', label: 'H2', title: '标题' },
  { action: 'link', label: 'Link', title: '链接' },
  { action: 'code', label: '</>', title: '代码块' }
]

// vue-codemirror injects basicSetup by default; only add what mobile needs.
const extensions = [
  markdown({ base: markdownLanguage }),
  EditorView.lineWrapping,
  EditorView.theme({
    '&': {
      height: '100%',
      backgroundColor: 'var(--surface)',
      color: 'var(--text-primary)'
    },
    '.cm-scroller': {
      fontFamily: 'var(--font-mono)',
      lineHeight: '1.65'
    },
    '.cm-content': {
      caretColor: 'var(--accent)',
      padding: '12px 0 42vh'
    },
    '.cm-cursor, .cm-dropCursor': {
      borderLeftColor: 'var(--accent)'
    },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
      backgroundColor: 'var(--accent-soft)'
    },
    '.cm-activeLine': {
      backgroundColor: 'var(--surface-2)'
    },
    '.cm-gutters': {
      backgroundColor: 'var(--surface)',
      color: 'var(--text-muted)',
      border: 'none'
    },
    '.cm-activeLineGutter': {
      backgroundColor: 'var(--surface-2)'
    }
  }),
  keymap.of([
    { key: 'Enter', run: smartEnter },
    { key: 'Tab', run: smartTab },
    { key: 'Shift-Tab', run: smartShiftTab },
    indentWithTab
  ])
]

function onReady(payload) {
  editorView.value = payload?.view || null
}

function onChange(value) {
  store.updateContent(value)
}

watch(() => !!store.activeTab, (hasTab) => {
  // The Codemirror component is v-if-ed; it only re-emits ready when recreated.
  if (!hasTab) editorView.value = null
})

onBeforeUnmount(() => {
  editorView.value = null
})
</script>
