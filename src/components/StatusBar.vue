<template>
  <div class="status-bar" v-if="store.tabs.length > 0">
    <!-- ── 左侧：光标 / 文档统计 / 体量徽标 ── -->
    <div class="sb-side">
      <span class="sb-item" title="光标位置（行、列）">行 {{ store.cursorLine }}，列 {{ store.cursorCol }}</span>

      <template v-if="docStats.chars > 0">
        <span class="sb-divider"></span>
        <button
          ref="statsBtn"
          class="sb-action sb-stats"
          :class="{ 'is-open': showStatsDetail }"
          :aria-expanded="showStatsDetail ? 'true' : 'false'"
          aria-haspopup="dialog"
          title="字数统计详情"
          @click.stop="toggleStats"
        >
          <svg class="sb-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 5h16M4 12h10M4 19h7" />
          </svg>
          <span>{{ docStats.chars }} 字 · {{ docStats.lines }} 行 · 约 {{ docStats.readMin }} 分钟</span>
        </button>
        <span class="sb-item sb-size" v-if="fileSizeText" title="当前文档体积">{{ fileSizeText }}</span>
      </template>

      <span class="sb-badge is-warning" v-if="fileTier === 'large'" title="大文件：已启用轻量渲染策略">大文件</span>
      <span class="sb-badge is-danger" v-if="fileTier === 'huge'" title="超大文件：已启用轻量渲染策略">超大文件</span>

      <template v-if="selectionChars > 0">
        <span class="sb-divider"></span>
        <span class="sb-badge is-accent">已选 {{ selectionChars }} 字</span>
      </template>
    </div>

    <!-- ── 右侧：通知 / 视图 / 写作模式 / 保存 / 文档属性 ── -->
    <div class="sb-side is-right">
      <transition name="sb-fade">
        <span class="sb-notice" v-if="store.fileChangeNotice" role="status" aria-live="polite">
          <span class="sb-dot"></span>{{ store.fileChangeNotice }}
        </span>
      </transition>

      <div class="sb-seg" role="group" aria-label="视图模式">
        <button
          v-for="mode in viewModes"
          :key="mode.id"
          class="sb-seg-btn"
          :class="{ 'is-active': store.settings.viewMode === mode.id }"
          :aria-pressed="store.settings.viewMode === mode.id ? 'true' : 'false'"
          :title="mode.label"
          @click="store.settings.viewMode = mode.id"
        >
          <svg class="sb-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path v-for="(d, i) in mode.paths" :key="i" :d="d" />
          </svg>
        </button>
      </div>

      <span class="sb-divider"></span>

      <button
        class="sb-action"
        :class="{ 'is-active': store.settings.focusMode }"
        :aria-pressed="store.settings.focusMode ? 'true' : 'false'"
        title="专注模式：淡化当前段落以外的内容"
        @click="store.settings.focusMode = !store.settings.focusMode"
      >专注</button>

      <button
        class="sb-action"
        :class="{ 'is-active': store.settings.typewriterMode }"
        :aria-pressed="store.settings.typewriterMode ? 'true' : 'false'"
        title="打字机模式：光标行保持垂直居中"
        @click="store.settings.typewriterMode = !store.settings.typewriterMode"
      >打字机</button>

      <span class="sb-divider"></span>

      <button
        class="sb-action sb-save"
        :class="saveState"
        :disabled="saveState === 'readonly'"
        :title="saveTitle"
        @click="onSaveClick"
      >
        <span class="sb-dot"></span>{{ saveLabel }}
      </button>

      <button
        class="sb-action"
        :class="{ 'is-active': store.settings.autoSaveEnabled }"
        :aria-pressed="store.settings.autoSaveEnabled ? 'true' : 'false'"
        :title="store.settings.autoSaveEnabled
          ? '自动保存：内容变更后自动写入磁盘（点击切换为手动保存）'
          : '手动保存：需按 Ctrl+S 保存（点击切换为自动保存）'"
        @click="toggleAutoSave"
      >{{ store.settings.autoSaveEnabled ? '自动保存' : '手动保存' }}</button>

      <span class="sb-divider"></span>

      <span class="sb-item sb-meta" title="文件编码">UTF-8</span>
      <span class="sb-item sb-meta" title="文档语法">Markdown</span>
    </div>
  </div>

  <!-- 字数统计详情弹层（对标 Obsidian 字数详情） -->
  <teleport to="body">
    <transition name="sb-pop">
      <div v-if="showStatsDetail" class="sb-stats-layer" @click="closeStats">
        <div class="sb-popover" :style="popoverStyle" @click.stop role="dialog" aria-label="字数统计详情">
          <div class="sb-popover-head">
            <span class="sb-popover-title">文档统计</span>
            <span class="sb-popover-sub">{{ store.activeTab?.fileName }}</span>
          </div>
          <dl class="sb-rows">
            <div class="sb-row"><dt>字数（中文字符 + 西文单词）</dt><dd>{{ detail.chars }}</dd></div>
            <div class="sb-row"><dt>字符数（不含空格）</dt><dd>{{ detail.charsNoSpace }}</dd></div>
            <div class="sb-row"><dt>字符数（含空格）</dt><dd>{{ detail.charsWithSpace }}</dd></div>
            <div class="sb-row"><dt>段落数</dt><dd>{{ detail.paragraphs }}</dd></div>
            <div class="sb-row"><dt>行数</dt><dd>{{ detail.lines }}</dd></div>
            <div class="sb-row"><dt>预计阅读时长</dt><dd>约 {{ detail.readMin }} 分钟</dd></div>
          </dl>
          <div class="sb-popover-foot" v-if="selectionChars > 0">
            <span>当前选中</span><b>{{ selectionChars }} 字</b>
          </div>
          <span class="sb-popover-arrow" :style="{ left: arrowLeft + 'px' }"></span>
        </div>
      </div>
    </transition>
  </teleport>
</template>

<script setup>
import { computed, ref, watch, nextTick, onMounted, onUnmounted } from 'vue'
import { useEditorStore } from '@/stores/editorStore'
import { useAutoSave } from '@/composables/useAutoSave'
import { classifyContent, byteSize, formatBytes } from '@/core/perf'

const store = useEditorStore()
const { saveNow } = useAutoSave()

// ── 视图模式：分段控件（替代「点一下轮换一次」的不可发现交互）──
const viewModes = [
  { id: 'edit', label: '编辑模式（仅源码）', paths: ['M12 20h9', 'M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z'] },
  { id: 'dual', label: '双栏模式（源码 + 预览）', paths: ['M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5z', 'M12 4.5v15'] },
  { id: 'preview', label: '预览模式（仅渲染结果）', paths: ['M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'] }
]

// ── 自动保存开关 ──
function toggleAutoSave() {
  store.settings.autoSaveEnabled = !store.settings.autoSaveEnabled
  // 立即持久化，下次启动保持
  window.api?.setSettings({ settings: { ...store.settings } })
}

// ── 保存状态（不与 tab 的 isDirty 抢事实源：isDirty 决定「是否有未落盘修改」）──
const saveState = computed(() => {
  const tab = store.activeTab
  if (!tab) return 'saved'
  if (tab.truncated) return 'readonly'
  if (store.saveStatus === 'saving') return 'saving'
  if (tab.isDirty) return 'unsaved'
  if (!tab.filePath && store.saveStatus === 'draft') return 'draft'
  return 'saved'
})

const SAVE_LABELS = { saved: '已保存', unsaved: '未保存', saving: '保存中', readonly: '只读', draft: '草稿' }
const SAVE_TITLES = {
  saved: '已保存到磁盘（点击立即保存）',
  unsaved: '有未保存的修改（点击立即保存）',
  saving: '正在写入磁盘…',
  readonly: '大文件截断只读：当前仅加载了前段内容，禁止写回',
  draft: '未命名文档已自动存为草稿（Ctrl+S 另存为正式文件）'
}
const saveLabel = computed(() => SAVE_LABELS[saveState.value])
const saveTitle = computed(() => SAVE_TITLES[saveState.value])

async function onSaveClick() {
  if (saveState.value === 'readonly') return
  await saveNow()
}

// ── 字数统计（对标 Typora：CJK 字符 + 西文单词）──
function countChars(text) {
  if (!text) return 0
  const cjk = (text.match(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g) || []).length
  const latinWords = (text.match(/[A-Za-z0-9]+(?:['\u2019-][A-Za-z0-9]+)*/g) || []).length
  return cjk + latinWords
}

const stats = ref({
  chars: 0, lines: 0, readMin: 0,
  charsNoSpace: 0, charsWithSpace: 0, paragraphs: 0
})
const docStats = stats
const fileSizeText = ref('')
const fileTier = ref('normal')

let statsTimer = null
// 全文统计做 300ms 防抖，避免大文档每次按键重算
watch(() => store.content, (val) => {
  clearTimeout(statsTimer)
  statsTimer = setTimeout(() => {
    const text = val || ''
    const chars = countChars(text)
    stats.value = {
      chars,
      lines: text ? text.split('\n').length : 0,
      readMin: chars > 0 ? Math.max(1, Math.ceil(chars / 400)) : 0,
      charsNoSpace: (text.replace(/\s/g, '') || '').length,
      charsWithSpace: text.length,
      paragraphs: text ? text.split(/\n\s*\n/).filter(p => p.trim()).length : 0
    }
    fileSizeText.value = formatBytes(byteSize(text))
    fileTier.value = classifyContent(text).tier
  }, 300)
}, { immediate: true })

onUnmounted(() => clearTimeout(statsTimer))

const selectionChars = computed(() => countChars(store.selectionText))
const detail = computed(() => stats.value)

// ── 字数统计详情弹层：锚定到统计按钮，Esc 关闭，随窗口变化重新定位 ──
const POPOVER_WIDTH = 300
const statsBtn = ref(null)
const showStatsDetail = ref(false)
const popoverStyle = ref({})
const arrowLeft = ref(24)

function positionPopover() {
  const el = statsBtn.value
  if (!el) return
  const r = el.getBoundingClientRect()
  const left = Math.max(8, Math.min(r.left, window.innerWidth - POPOVER_WIDTH - 8))
  popoverStyle.value = {
    left: `${left}px`,
    bottom: `${Math.max(8, window.innerHeight - r.top + 8)}px`
  }
  // 箭头指向统计按钮的中心
  arrowLeft.value = Math.min(Math.max(r.left - left + r.width / 2 - 6, 14), POPOVER_WIDTH - 14)
}

async function openStats() {
  showStatsDetail.value = true
  await nextTick()
  positionPopover()
  window.addEventListener('resize', positionPopover)
}

function closeStats() {
  showStatsDetail.value = false
  window.removeEventListener('resize', positionPopover)
}

function toggleStats() {
  showStatsDetail.value ? closeStats() : openStats()
}

function onKeydown(e) {
  if (e.key === 'Escape' && showStatsDetail.value) {
    closeStats()
    statsBtn.value?.focus()
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('resize', positionPopover)
})
</script>

<style scoped>
/* ─────────────────────────────────────────────────────────────
   统一度量：字号沿用设置项 --statusbar-font-size（默认 12px），
   高度 = 字号 + 16px，保证任何字号下留白比例一致。
   ───────────────────────────────────────────────────────────── */
.status-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  height: calc(var(--statusbar-font-size, var(--sb-font-size, 12px)) + 16px);
  padding: 0 8px;
  background: var(--bg-secondary);
  border-top: 1px solid var(--border-color);
  font-family: var(--statusbar-font-family, -apple-system, 'Microsoft YaHei', 'PingFang SC', sans-serif);
  font-size: var(--statusbar-font-size, var(--sb-font-size, 12px));
  line-height: 1;
  color: var(--text-secondary);
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
  user-select: none;
  overflow: hidden;
  -webkit-font-smoothing: antialiased;
}

.sb-side {
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  overflow: hidden;
}
.sb-side.is-right {
  justify-content: flex-end;
}

/* 纯信息（不可点）与可点控件共用同一盒模型，只有交互态不同 */
.sb-item,
.sb-action,
.sb-notice,
.sb-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: calc(100% - 8px);
  padding: 0 7px;
  border: none;
  border-radius: var(--sb-radius, 4px);
  background: transparent;
  font: inherit;
  color: inherit;
  white-space: nowrap;
  flex-shrink: 0;
}

.sb-action {
  cursor: pointer;
  transition: background-color 0.12s ease, color 0.12s ease;
}
.sb-action:hover {
  background: var(--hover-bg);
  color: var(--text-primary);
}
.sb-action:active {
  background: var(--active-bg);
}
.sb-action:focus-visible,
.sb-seg-btn:focus-visible,
.sb-item:focus-visible {
  outline: 2px solid var(--accent-color);
  outline-offset: -2px;
}
.sb-action.is-active {
  color: var(--accent-color);
  background: var(--accent-soft);
  font-weight: 600;
}
.sb-action.is-active:hover {
  background: var(--accent-soft);
  color: var(--accent-color);
}
.sb-action.is-open {
  background: var(--active-bg);
  color: var(--text-primary);
}
.sb-action:disabled {
  color: var(--text-muted);
  background: transparent;
  cursor: default;
}

.sb-icon {
  width: 1em;
  height: 1em;
  flex-shrink: 0;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.9;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.sb-stats .sb-icon {
  opacity: 0.75;
}

.sb-divider {
  width: 1px;
  height: 12px;
  margin: 0 5px;
  background: currentColor;
  opacity: 0.22;
  flex-shrink: 0;
}

/* ── 视图模式分段控件（带槽底，明确“三选一”语义）── */
.sb-seg {
  display: flex;
  align-items: center;
  gap: 1px;
  height: calc(100% - 8px);
  padding: 1px;
  border-radius: 5px;
  background: var(--active-bg);
  flex-shrink: 0;
}
.sb-seg-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: calc(var(--statusbar-font-size, 12px) + 11px);
  height: 100%;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
  transition: background-color 0.12s ease, color 0.12s ease, box-shadow 0.12s ease;
}
.sb-seg-btn:hover {
  color: var(--text-primary);
}
.sb-seg-btn.is-active {
  background: var(--bg-primary);
  color: var(--accent-color);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12);
}

/* ── 徽标：大文件 / 已选字数 ── */
.sb-badge {
  padding: 0 7px;
  height: calc(100% - 12px);
  border-radius: 999px;
  font-size: 0.92em;
  font-weight: 600;
}
.sb-badge.is-warning {
  color: var(--warning-color);
  background: var(--warning-soft);
}
.sb-badge.is-danger {
  color: var(--danger-color);
  background: var(--danger-soft);
}
.sb-badge.is-accent {
  color: var(--accent-color);
  background: var(--accent-soft);
  font-weight: 500;
}

/* ── 保存状态 ── */
.sb-dot {
  width: 0.5em;
  height: 0.5em;
  border-radius: 50%;
  background: currentColor;
  flex-shrink: 0;
}
.sb-save.saved .sb-dot {
  background: var(--success-color);
}
.sb-save.unsaved {
  color: var(--warning-color);
}
.sb-save.saving {
  color: var(--accent-color);
}
.sb-save.saving .sb-dot {
  animation: sb-pulse 1s ease-in-out infinite;
}
.sb-save.draft {
  color: var(--text-secondary);
}
.sb-save.draft .sb-dot {
  background: var(--accent-color);
}
@keyframes sb-pulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.35; transform: scale(0.75); }
}

/* ── 文件外部变更通知 ── */
.sb-notice {
  color: var(--accent-color);
  background: var(--accent-soft);
  max-width: 320px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sb-notice .sb-dot {
  background: var(--accent-color);
}
.sb-fade-enter-active,
.sb-fade-leave-active {
  transition: opacity 0.18s ease, transform 0.18s ease;
}
.sb-fade-enter-from,
.sb-fade-leave-to {
  opacity: 0;
  transform: translateY(3px);
}

.sb-meta {
  color: var(--text-secondary);
  opacity: 0.85;
}

/* ── 字数详情弹层 ── */
.sb-stats-layer {
  position: fixed;
  inset: 0;
  z-index: 9500;
}
.sb-popover {
  position: fixed;
  width: 300px;
  padding: 12px 14px 10px;
  background: var(--bg-primary);
  border: 1px solid var(--border-color);
  border-radius: 10px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.18), 0 2px 8px rgba(0, 0, 0, 0.06);
  color: var(--text-primary);
  font-size: 13px;
  font-family: var(--ui-font-family, -apple-system, 'Microsoft YaHei', 'PingFang SC', sans-serif);
}
.sb-popover-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--border-color);
}
.sb-popover-title {
  font-weight: 600;
  color: var(--text-primary);
}
.sb-popover-sub {
  max-width: 160px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  color: var(--text-secondary);
}
.sb-rows {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 6px 0 0;
}
.sb-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 5px 0;
}
.sb-row dt {
  color: var(--text-secondary);
  font-weight: 400;
}
.sb-row dd {
  margin: 0;
  font-weight: 600;
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
}
.sb-popover-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-top: 6px;
  padding-top: 8px;
  border-top: 1px solid var(--border-color);
  color: var(--accent-color);
  font-weight: 600;
}
.sb-popover-arrow {
  position: absolute;
  bottom: -5px;
  width: 9px;
  height: 9px;
  background: var(--bg-primary);
  border-right: 1px solid var(--border-color);
  border-bottom: 1px solid var(--border-color);
  transform: rotate(45deg);
}
.sb-pop-enter-active,
.sb-pop-leave-active {
  transition: opacity 0.14s ease, transform 0.14s ease;
}
.sb-pop-enter-from,
.sb-pop-leave-to {
  opacity: 0;
  transform: translateY(4px) scale(0.985);
}

/* 尊重系统“减少动态效果”设置 */
@media (prefers-reduced-motion: reduce) {
  .sb-action,
  .sb-seg-btn,
  .sb-fade-enter-active,
  .sb-fade-leave-active,
  .sb-pop-enter-active,
  .sb-pop-leave-active {
    transition: none !important;
  }
  .sb-save.saving .sb-dot {
    animation: none !important;
  }
}
</style>
