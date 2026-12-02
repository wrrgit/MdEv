<template>
  <div
    class="toolbar"
    role="toolbar"
    aria-label="格式工具栏"
    v-if="store.tabs.length > 0"
    @mouseleave="closeAll"
  >
    <div
      v-for="(group, gIdx) in toolbarConfig"
      :key="gIdx"
      class="toolbar-group-wrap"
    >
      <button
        class="tb-btn tb-group"
        :class="{ active: openGroup === gIdx }"
        :aria-expanded="openGroup === gIdx ? 'true' : 'false'"
        aria-haspopup="menu"
        @click.stop="toggleGroup(gIdx)"
        @mouseenter="onGroupHover(gIdx)"
      >
        <svg v-if="group.iconPath" class="tb-svg" viewBox="0 0 24 24" aria-hidden="true">
          <path v-for="(d, i) in group.iconPath" :key="i" :d="d" />
        </svg>
        <span v-else class="tb-glyph" v-html="group.icon"></span>
        <span class="tb-label">{{ group.label }}</span>
        <svg class="tb-caret" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 10l4 4 4-4" /></svg>
      </button>
      <div class="toolbar-dropdown" v-if="openGroup === gIdx" role="menu">
        <template v-for="(item, iIdx) in group.items" :key="iIdx">
          <div class="dropdown-separator" v-if="item.separator" role="separator"></div>
          <button
            v-else
            class="dropdown-item"
            role="menuitem"
            @click.stop="executeItem(item)"
          >
            <span class="item-icon">
              <svg v-if="item.iconPath" class="tb-svg" viewBox="0 0 24 24" aria-hidden="true">
                <path v-for="(d, i) in item.iconPath" :key="i" :d="d" />
              </svg>
              <span v-else class="tb-glyph" v-html="item.icon"></span>
            </span>
            <span class="item-label">{{ item.label }}</span>
            <span class="item-shortcut" v-if="item.shortcut">{{ item.shortcut }}</span>
          </button>
        </template>
      </div>
    </div>

    <span class="tb-sep"></span>

    <!-- 快捷按钮栏 -->
    <div class="quick-bar">
      <button
        v-for="(item, qIdx) in quickBarConfig"
        :key="qIdx"
        class="tb-btn tb-icon"
        :title="item.title"
        :aria-label="item.label"
        @click.stop="executeQuickItem(item)"
      >
        <svg v-if="item.iconPath" class="tb-svg" viewBox="0 0 24 24" aria-hidden="true">
          <path v-for="(d, i) in item.iconPath" :key="i" :d="d" />
        </svg>
        <span v-else class="tb-glyph" v-html="item.icon"></span>
      </button>
    </div>

    <span class="tb-sep"></span>

    <!-- 字号步进（与左侧按钮同一套幽灵按钮语言）-->
    <div class="tb-stepper" role="group" aria-label="字号">
      <button class="tb-btn tb-step" @click="decreaseFontSize" title="缩小字体" aria-label="缩小字体">A-</button>
      <span class="tb-font-size" :title="`编辑 / 预览字号 ${store.settings.editorFontSize}px`">{{ store.settings.editorFontSize }}</span>
      <button class="tb-btn tb-step" @click="increaseFontSize" title="增大字体" aria-label="增大字体">A+</button>
    </div>

    <button
      class="tb-btn tb-icon tb-sync"
      :class="{ 'is-active': store.settings.scrollSync }"
      :aria-pressed="store.settings.scrollSync ? 'true' : 'false'"
      @click="toggleScrollSync"
      :title="store.settings.scrollSync ? '滚动联动：开（编辑/预览同步滚动）' : '滚动联动：关（编辑/预览独立滚动）'"
      aria-label="滚动联动"
    >
      <!-- 联动开启：连接（link）图标；关闭：断开（unlink）图标，形状差异一目了然 -->
      <svg v-if="store.settings.scrollSync" class="tb-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
      <svg v-else class="tb-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M18.84 12.25l1.72-1.71a5.003 5.003 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M5.17 11.75l-1.71 1.71a5.003 5.003 0 0 0 7.07 7.07l1.71-1.71"/><line x1="8" y1="2.5" x2="22" y2="16.5"/></svg>
    </button>
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted } from 'vue'
import { useEditorStore } from '@/stores/editorStore'
import { toolbarConfig, quickBarConfig } from '@/config/toolbar'
import { EditorView } from '@codemirror/view'
import { undo as cmUndo, redo as cmRedo } from '@codemirror/commands'

const store = useEditorStore()
const openGroup = ref(null)

function decreaseFontSize() {
  const s = store.settings
  s.editorFontSize = Math.max(10, s.editorFontSize - 1)
  s.previewFontSize = Math.max(10, s.previewFontSize - 1)
}

function increaseFontSize() {
  const s = store.settings
  s.editorFontSize = Math.min(32, s.editorFontSize + 1)
  s.previewFontSize = Math.min(32, s.previewFontSize + 1)
}

function toggleScrollSync() {
  store.settings.scrollSync = !store.settings.scrollSync
}

function toggleGroup(idx) {
  openGroup.value = openGroup.value === idx ? null : idx
}

function onGroupHover(idx) {
  if (openGroup.value !== null) {
    openGroup.value = idx
  }
}

function closeAll() {
  openGroup.value = null
}

// 快捷按钮直接执行对应 action
async function executeQuickItem(item) {
  // 复用 executeItem 的 switch 逻辑，构造一个伪 item 传入
  const fakeItem = { action: item.action, icon: item.icon, label: item.label }
  await executeItem(fakeItem)
}

onMounted(() => {
  document.addEventListener('click', closeAll)
  document.addEventListener('keydown', onKeydown)
})
onUnmounted(() => {
  document.removeEventListener('click', closeAll)
  document.removeEventListener('keydown', onKeydown)
})

// Esc 关闭分组菜单（与命令面板 / 字数弹层同一键盘语义）
function onKeydown(e) {
  if (e.key === 'Escape' && openGroup.value !== null) {
    openGroup.value = null
  }
}

function getView() {
  if (window.editorRef) return window.editorRef
  const cmEl = document.querySelector('.cm-editor')
  if (cmEl?.cmView?.view) return cmEl.cmView.view
  return null
}

function computeRelativePath(basePath, targetPath) {
  const norm = (p) => p.replace(/\\/g, '/').replace(/\/+$/, '')
  const baseParts = norm(basePath).split('/')
  const targetParts = norm(targetPath).split('/')
  let i = 0
  while (i < baseParts.length && i < targetParts.length &&
    baseParts[i].toLowerCase() === targetParts[i].toLowerCase()) i++
  const up = baseParts.length - i
  const rest = targetParts.slice(i)
  const parts = []
  for (let j = 0; j < up; j++) parts.push('..')
  parts.push(...rest)
  return parts.join('/')
}

// ── 表格操作辅助函数 ──
function parseTableCells(lineText) {
  let text = lineText.trim()
  if (text.startsWith('|')) text = text.slice(1)
  if (text.endsWith('|')) text = text.slice(0, -1)
  return text.split('|').map(c => c.trim())
}

function rebuildTableRow(cells) {
  return '| ' + cells.map(c => c || '   ').join(' | ') + ' |'
}

function getTableAtCursor(view) {
  const state = view.state
  const cursor = state.selection.main.head
  const line = state.doc.lineAt(cursor)
  const lineText = state.sliceDoc(line.from, line.to)
  if (!lineText.trim().startsWith('|')) return null

  let startLine = line.number
  while (startLine > 1) {
    const prev = state.doc.line(startLine - 1)
    if (!state.sliceDoc(prev.from, prev.to).trim().startsWith('|')) break
    startLine--
  }
  let endLine = line.number
  while (endLine < state.doc.lines) {
    const next = state.doc.line(endLine + 1)
    if (!state.sliceDoc(next.from, next.to).trim().startsWith('|')) break
    endLine++
  }
  if (endLine - startLine < 1) return null

  const rows = []
  for (let i = startLine; i <= endLine; i++) {
    const l = state.doc.line(i)
    rows.push(parseTableCells(state.sliceDoc(l.from, l.to)))
  }
  let sepIdx = -1
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].length > 0 && rows[i].every(c => /^[-:]+$/.test(c.trim()))) { sepIdx = i; break }
  }
  if (sepIdx === -1) return null

  const curRow = line.number - startLine
  let curCol = 0
  for (let i = 0; i < lineText.length; i++) {
    if (i >= (cursor - line.from)) break
    if (lineText[i] === '|') curCol++
  }
  curCol = Math.max(0, Math.min(curCol - 1, rows[0].length - 1))

  return {
    rows, sepIdx, curRow, curCol,
    numCols: rows[0].length,
    tableFrom: state.doc.line(startLine).from,
    tableTo: state.doc.line(endLine).to
  }
}

function applyTableChange(view, table, newRows, newCursorRow) {
  const newText = newRows.map(r => rebuildTableRow(r)).join('\n')
  view.dispatch({
    changes: { from: table.tableFrom, to: table.tableTo, insert: newText }
  })
  if (newCursorRow !== undefined && newCursorRow >= 0 && newCursorRow < newRows.length) {
    const lines = newText.split('\n')
    let offset = 0
    for (let i = 0; i < newCursorRow; i++) offset += lines[i].length + 1
    view.dispatch({ selection: { anchor: table.tableFrom + offset + 2 } })
  }
  view.focus()
}

async function executeItem(item) {
  closeAll()
  if (typeof item.action === 'function') {
    item.action(store)
    return
  }

  const view = getView()
  if (!view) {
    console.warn('[Toolbar] Editor not ready')
    return
  }

  const { state, dispatch } = view
  const sel = state.selection.main
  const selectedText = state.sliceDoc(sel.from, sel.to)
  const cursor = sel.from

  const insert = (text, selFrom, selTo) => {
    dispatch({
      changes: { from: cursor, to: cursor, insert: text },
      selection: { anchor: cursor + (selFrom || 0), head: cursor + (selTo || 0) }
    })
    view.focus()
  }

  const wrap = (before, after) => {
    const placeholder = '文本'
    if (sel.from === sel.to) {
      dispatch({
        changes: [{ from: sel.from, to: sel.to, insert: before + placeholder + after }],
        selection: { anchor: sel.from + before.length, head: sel.from + before.length + placeholder.length }
      })
    } else {
      dispatch({
        changes: [
          { from: sel.from, to: sel.from, insert: before },
          { from: sel.to, to: sel.to, insert: after }
        ],
        selection: { anchor: sel.from + before.length, head: sel.to + before.length }
      })
    }
    view.focus()
  }

  const toggleLinePrefix = (prefix) => {
    const line = state.doc.lineAt(cursor)
    const lineText = state.sliceDoc(line.from, line.to)
    const trimmed = lineText.trimStart()
    const leadingLen = lineText.length - trimmed.length

    if (prefix === '' && trimmed === '') return
    if (trimmed.startsWith(prefix + ' ')) {
      dispatch({ changes: { from: line.from + leadingLen, to: line.from + leadingLen + prefix.length + 1, insert: '' } })
    } else if (trimmed === prefix) {
      dispatch({ changes: { from: line.from + leadingLen, to: line.from + leadingLen + prefix.length, insert: '' } })
    } else {
      dispatch({ changes: { from: line.from, insert: prefix + ' ' } })
    }
    view.focus()
  }

  const insertFormulaTemplate = (latex) => {
    if (selectedText) {
      dispatch({ changes: { from: sel.from, to: sel.to, insert: '$$\n' + latex + '\n$$' } })
    } else {
      const text = '$$\n' + latex + '\n$$'
      insert(text, 3, 3 + latex.length)
    }
  }

  switch (item.action) {
    case 'bold': wrap('**', '**'); break
    case 'italic': wrap('*', '*'); break
    case 'strikethrough': wrap('~~', '~~'); break
    case 'underline': wrap('<u>', '</u>'); break
    case 'code': wrap('`', '`'); break
    case 'subscript': wrap('~', '~'); break
    case 'superscript': wrap('^', '^'); break
    case 'highlight': wrap('==', '=='); break
    case 'h1': toggleLinePrefix('#'); break
    case 'h2': toggleLinePrefix('##'); break
    case 'h3': toggleLinePrefix('###'); break
    case 'h4': toggleLinePrefix('####'); break
    case 'h5': toggleLinePrefix('#####'); break
    case 'h6': toggleLinePrefix('######'); break
    case 'paragraph': {
      const line = state.doc.lineAt(cursor)
      const lineText = state.sliceDoc(line.from, line.to)
      const trimmed = lineText.trimStart()
      const leadingLen = lineText.length - trimmed.length
      const headingMatch = trimmed.match(/^#{1,6}\s/)
      if (headingMatch) {
        dispatch({ changes: { from: line.from + leadingLen, to: line.from + leadingLen + headingMatch[0].length, insert: '' } })
      }
      view.focus()
      break
    }
    case 'blockquote': toggleLinePrefix('>'); break
    case 'hr': insert('\n---\n'); break
    case 'ul': toggleLinePrefix('-'); break
    case 'ol': toggleLinePrefix('1.'); break
    case 'task': toggleLinePrefix('- [ ]'); break
    case 'footnote': {
      const docText = state.doc.toString()
      let maxId = 0
      const re = /\[\^(\d+)\]/g
      let m
      while ((m = re.exec(docText)) !== null) {
        maxId = Math.max(maxId, parseInt(m[1]))
      }
      const fnId = maxId + 1
      const refText = `[^${fnId}]`
      const lastLine = state.doc.line(state.doc.lines)
      const defText = `\n\n[^${fnId}]: 脚注内容`
      dispatch({
        changes: [
          { from: sel.from, to: sel.to, insert: refText },
          { from: lastLine.to, insert: defText }
        ],
        selection: { anchor: lastLine.to + defText.length - 4 }
      })
      view.focus()
      break
    }
    case 'link': {
      const linkResult = await window.api?.showFormDialog({
        title: '插入链接',
        fields: [
          { name: 'text', label: '链接描述', value: selectedText, placeholder: '链接显示文本' },
          { name: 'url', label: '链接地址', value: '', placeholder: 'https://' }
        ]
      })
      if (!linkResult) { view.focus(); break }
      const linkText = linkResult.text || '链接文本'
      const linkUrl = linkResult.url || 'https://'
      dispatch({ changes: { from: sel.from, to: sel.to, insert: `[${linkText}](${linkUrl})` } })
      view.focus()
      break
    }
    case 'image-local': {
      const imagePath = await window.api?.openImageDialog()
      if (!imagePath) { view.focus(); break }
      const basePath = store.activeTab?.filePath
        ? store.activeTab.filePath.replace(/[\\/][^\\/]+$/, '')
        : store.projectRoot || ''
      const relPath = basePath ? computeRelativePath(basePath, imagePath) : imagePath
      const fileName = imagePath.split(/[\\/]/).pop().replace(/\.[^.]+$/, '')
      insert(`![${fileName}](${relPath})`, 2, 2 + fileName.length)
      break
    }
    case 'image-url': {
      const imgResult = await window.api?.showFormDialog({
        title: '插入网络图片',
        fields: [
          { name: 'alt', label: '图片描述', value: selectedText, placeholder: '图片替代文字' },
          { name: 'url', label: '图片地址', value: '', placeholder: 'https://' }
        ]
      })
      if (!imgResult) { view.focus(); break }
      const imgAlt = imgResult.alt || '图片描述'
      const imgUrl = imgResult.url || 'https://'
      dispatch({ changes: { from: sel.from, to: sel.to, insert: `![${imgAlt}](${imgUrl})` } })
      view.focus()
      break
    }
    case 'table': {
      const result = await window.api?.showTableDialog()
      if (!result) { view.focus(); break }
      const { rows, cols } = result
      let table = '\n'
      table += '| ' + Array.from({ length: cols }, (_, i) => '列' + (i + 1)).join(' | ') + ' |\n'
      table += '| ' + Array(cols).fill('---').join(' | ') + ' |\n'
      for (let r = 0; r < rows; r++) {
        table += '| ' + Array(cols).fill('   ').join(' | ') + ' |\n'
      }
      insert(table)
      break
    }
    case 'table-add-row-above': {
      const t = getTableAtCursor(view)
      if (!t) { view.focus(); break }
      const newRow = Array(t.numCols).fill('')
      const newRows = [...t.rows]
      newRows.splice(t.curRow, 0, newRow)
      applyTableChange(view, t, newRows, t.curRow)
      break
    }
    case 'table-add-row-below': {
      const t = getTableAtCursor(view)
      if (!t) { view.focus(); break }
      const newRow = Array(t.numCols).fill('')
      const newRows = [...t.rows]
      const insertAfter = t.curRow < t.sepIdx ? t.sepIdx : t.curRow
      newRows.splice(insertAfter + 1, 0, newRow)
      applyTableChange(view, t, newRows, insertAfter + 1)
      break
    }
    case 'table-delete-row': {
      const t = getTableAtCursor(view)
      if (!t || t.rows.length <= 2) { view.focus(); break }
      const newRows = t.rows.filter((_, i) => i !== t.curRow)
      applyTableChange(view, t, newRows)
      break
    }
    case 'table-add-col-left': {
      const t = getTableAtCursor(view)
      if (!t) { view.focus(); break }
      const newRows = t.rows.map((row, i) => {
        const newRow = [...row]
        newRow.splice(t.curCol, 0, i === t.sepIdx ? '---' : '')
        return newRow
      })
      applyTableChange(view, t, newRows)
      break
    }
    case 'table-add-col-right': {
      const t = getTableAtCursor(view)
      if (!t) { view.focus(); break }
      const newRows = t.rows.map((row, i) => {
        const newRow = [...row]
        newRow.splice(t.curCol + 1, 0, i === t.sepIdx ? '---' : '')
        return newRow
      })
      applyTableChange(view, t, newRows)
      break
    }
    case 'table-delete-col': {
      const t = getTableAtCursor(view)
      if (!t || t.numCols <= 1) { view.focus(); break }
      const newRows = t.rows.map(row => {
        const newRow = [...row]
        newRow.splice(t.curCol, 1)
        return newRow
      })
      applyTableChange(view, t, newRows)
      break
    }
    case 'codeblock':
      if (selectedText) {
        dispatch({ changes: { from: sel.from, to: sel.to, insert: '```\n' + selectedText + '\n```' } })
      } else {
        insert('```\n\n```', 4, 4)
      }
      break
    case 'math-inline':
      if (selectedText) { wrap('$', '$') }
      else { insert('$E=mc^2$', 1, 6) }
      break
    case 'math-block':
      if (selectedText) {
        dispatch({ changes: { from: sel.from, to: sel.to, insert: '$$\n' + selectedText + '\n$$' } })
      } else {
        insert('$$\n\n$$', 4, 4)
      }
      break
    case 'math-sum': insertFormulaTemplate('\\sum_{i=1}^{n} x_i'); break
    case 'math-integral': insertFormulaTemplate('\\int_{a}^{b} f(x)\\,dx'); break
    case 'math-fraction': insertFormulaTemplate('\\frac{a}{b}'); break
    case 'math-sqrt': insertFormulaTemplate('\\sqrt{x}'); break
    case 'math-limit': insertFormulaTemplate('\\lim_{x \\to \\infty} f(x)'); break
    case 'math-matrix': insertFormulaTemplate('\\begin{pmatrix}\na & b \\\\\nc & d\n\\end{pmatrix}'); break
    case 'mermaid': insert('```mermaid\ngraph TD\n    A-->B\n```'); break
    case 'flowchart': insert('```mermaid\nflowchart LR\n    A[开始] --> B{条件判断}\n    B -->|是| C[执行操作]\n    B -->|否| D[跳过]\n    C --> E[结束]\n    D --> E\n```'); break
    case 'gantt': insert('```mermaid\ngantt\n    title 项目计划\n    dateFormat  YYYY-MM-DD\n    section 设计阶段\n    需求分析    :a1, 2024-01-01, 7d\n    原型设计    :after a1, 5d\n    section 开发阶段\n    前端开发    :2024-01-15, 14d\n    后端开发    :2024-01-15, 14d\n    section 测试上线\n    测试         :2024-02-01, 7d\n    上线         :after 测试, 2d\n```'); break
    case 'plantuml':
      insert('\n```plantuml\n@startuml\nAlice -> Bob: Hello\nBob --> Alice: Hi!\n@enduml\n```\n')
      break
    case 'admonition-note': insert('\n::: note\n\n:::\n', 10, 10); break
    case 'admonition-tip': insert('\n::: tip\n\n:::\n', 9, 9); break
    case 'admonition-warning': insert('\n::: warning\n\n:::\n', 13, 13); break
    case 'admonition-danger': insert('\n::: danger\n\n:::\n', 12, 12); break
    case 'undo': cmUndo(view); view.focus(); break
    case 'redo': cmRedo(view); view.focus(); break
    case 'toggle-preview': {
      const modes = ['dual', 'edit', 'preview']
      const idx = modes.indexOf(store.settings.viewMode)
      store.settings.viewMode = modes[(idx + 1) % modes.length]
      break
    }
    default: break
  }
}
</script>

<style scoped>
/* ────────────────────────────────────────────────
   快捷功能栏：与状态栏同一套控件语言
   控件高 24px / 圆角 4px / 12px 字阶 / 单色线性图标
   交互只有三种：hover 底色、open 激活底色、is-active 主题色浅底
   ──────────────────────────────────────────────── */
.toolbar {
  display: flex;
  align-items: center;
  gap: 2px;
  height: var(--shell-row-h, 32px);
  padding: 0 6px;
  background: var(--bg-secondary);
  border-bottom: 1px solid var(--border-color);
  font-family: var(--ui-font-family, inherit);
  font-size: var(--ui-font-size, 13px);
  color: var(--text-secondary);
  flex-shrink: 0;
  user-select: none;
}

.tb-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: var(--control-height, 24px);
  padding: 0 8px;
  border: none;
  border-radius: var(--control-radius, 4px);
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 12px;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 0.12s ease, color 0.12s ease;
}
.tb-btn:hover {
  background: var(--hover-bg);
  color: var(--text-primary);
}
.tb-btn:active {
  background: var(--active-bg);
}
.tb-btn:focus-visible {
  outline: 2px solid var(--accent-color);
  outline-offset: -2px;
}
.tb-btn.active {
  background: var(--active-bg);
  color: var(--text-primary);
}

/* ── 图标：单色线性 SVG + 排印标记共用一个 15px 格位 ── */
.tb-svg {
  width: 15px;
  height: 15px;
  flex-shrink: 0;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.tb-glyph {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 15px;
  height: 15px;
  font-family: var(--ui-font-family, inherit);
  font-size: 12px;
  font-weight: 600;
  line-height: 1;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
}
.tb-glyph :deep(b),
.tb-glyph :deep(strong) {
  font-weight: 800;
}
.tb-glyph :deep(i) {
  font-style: italic;
  font-family: Georgia, 'Times New Roman', serif;
  font-weight: 600;
}
.tb-glyph :deep(code) {
  font-family: var(--editor-font-family, monospace);
  font-size: 11px;
  background: transparent;
  padding: 0;
}

/* ── 分组按钮 ── */
.toolbar-group-wrap {
  position: relative;
}
.tb-group {
  padding-right: 6px;
}
.tb-label {
  font-size: 12px;
}
.tb-caret {
  width: 12px;
  height: 12px;
  flex-shrink: 0;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
  opacity: 0.5;
  transition: transform 0.15s ease;
}
.tb-btn.active .tb-caret {
  transform: rotate(180deg);
  opacity: 0.8;
}

/* ── 下拉菜单（与菜单栏同一观感）── */
.toolbar-dropdown {
  position: absolute;
  top: 100%;
  left: 0;
  min-width: 210px;
  max-height: calc(100vh - 140px);
  overflow-y: auto;
  background: var(--bg-primary);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-menu, 6px);
  box-shadow: var(--shadow-menu);
  z-index: 200;
  padding: 4px 0;
}
.dropdown-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  height: 30px;
  padding: 0 14px;
  border: none;
  background: transparent;
  color: var(--text-primary);
  cursor: pointer;
  font: inherit;
  font-size: 13px;
  text-align: left;
  white-space: nowrap;
  transition: background-color 0.1s ease, color 0.1s ease;
}
.dropdown-item:hover,
.dropdown-item:focus-visible {
  background: var(--hover-bg);
  color: var(--text-primary);
  outline: none;
}
.dropdown-item:hover .item-shortcut,
.dropdown-item:focus-visible .item-shortcut {
  color: var(--text-secondary);
}
.item-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  flex-shrink: 0;
  font-size: 12px;
  font-weight: 600;
}
.item-label {
  flex: 1;
}
.item-shortcut {
  margin-left: auto;
  font-size: 11px;
  color: var(--text-secondary);
  font-variant-numeric: tabular-nums;
}
.dropdown-separator {
  height: 1px;
  margin: 4px 8px;
  background: var(--border-color);
}

/* ── 快捷按钮 / 图标按钮 ── */
.quick-bar {
  display: flex;
  align-items: center;
  gap: 1px;
}
.tb-icon {
  min-width: 26px;
  padding: 0 5px;
  gap: 0;
}
.tb-sync.is-active {
  background: var(--accent-soft);
  color: var(--accent-color);
}
.tb-sync.is-active:hover {
  background: var(--accent-soft);
  color: var(--accent-color);
}

/* ── 字号步进 ── */
.tb-stepper {
  display: flex;
  align-items: center;
  gap: 1px;
}
.tb-step {
  padding: 0 6px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.01em;
  font-variant-numeric: tabular-nums;
}
.tb-font-size {
  min-width: 26px;
  text-align: center;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
}

/* ── 分隔线：与状态栏同一强度（currentColor 22%）── */
.tb-sep {
  width: 1px;
  height: 14px;
  margin: 0 6px;
  background: currentColor;
  opacity: 0.22;
  flex-shrink: 0;
}

@media (prefers-reduced-motion: reduce) {
  .tb-btn,
  .tb-caret,
  .dropdown-item {
    transition: none !important;
  }
}
</style>
