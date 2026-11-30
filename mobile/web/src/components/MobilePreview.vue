<template>
  <section class="preview-wrap">
    <div v-if="rendering && !html" class="preview-loading">渲染中...</div>
    <article
      v-if="html"
      class="markdown-body"
      v-html="html"
      @click="onLinkClick"
    />
    <div v-else-if="!rendering" class="empty-state">
      <p>预览区为空</p>
      <p class="empty-hint">切换到「编辑」开始写作，内容会实时渲染在这里</p>
    </div>
  </section>
</template>

<script setup>
import { ref, watch, onMounted, onBeforeUnmount } from 'vue'
import { parseMarkdown } from '../core/parser'
import { setupHighlighter } from '../core/highlighter'
import { useEditorStore } from '../stores/editorStore'

const store = useEditorStore()
const html = ref('')
const rendering = ref(false)

let timer = null
let serial = 0

async function render() {
  const current = ++serial
  rendering.value = true
  try {
    const out = await parseMarkdown(store.content, {
      filePath: store.activeTab?.filePath,
      projectRoot: store.documentsDir?.path
    })
    if (current === serial) html.value = out
  } catch {
    if (current === serial) html.value = '<p>预览渲染失败</p>'
  } finally {
    if (current === serial) rendering.value = false
  }
}

watch(
  () => store.content,
  () => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(render, 180)
  },
  { immediate: true }
)

function onLinkClick(event) {
  const anchor = event.target?.closest?.('a')
  if (!anchor) return
  const href = anchor.getAttribute('href') || ''
  if (href.startsWith('#')) {
    event.preventDefault()
    const target = document.getElementById(decodeURIComponent(href.slice(1)))
    if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' })
    return
  }
  if (/^https?:\/\//i.test(href)) {
    event.preventDefault()
    store.openExternal(href)
  }
}

onMounted(() => setupHighlighter())

onBeforeUnmount(() => {
  if (timer) clearTimeout(timer)
  serial++
})
</script>
