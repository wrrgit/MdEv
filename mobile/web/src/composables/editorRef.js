// Shared CodeMirror view handle: the editor toolbar and the bottom insert bar
// both act on the same view without prop drilling through App.vue.
import { shallowRef } from 'vue'
import {
  toggleWrap,
  insertLink,
  insertCodeBlock,
  setHeading
} from '../core/editing.js'

export const editorView = shallowRef(null)

function insertPrefix(view, prefix) {
  const { from, to } = view.state.selection.main
  const doc = view.state.doc
  const first = doc.lineAt(from).number
  const last = doc.lineAt(to).number
  const marker = prefix.trim()
  const changes = []
  for (let n = first; n <= last; n++) {
    const line = doc.line(n)
    if (line.text.startsWith(marker)) {
      changes.push({ from: line.from, to: line.from + marker.length, insert: '' })
    } else {
      changes.push({ from: line.from, insert: prefix })
    }
  }
  view.dispatch({ changes })
}

function insertSnippet(view, text, selectOffset = 0, selectLength = 0) {
  const { from, to } = view.state.selection.main
  view.dispatch({
    changes: { from, to, insert: text },
    selection: { anchor: from + selectOffset, head: from + selectOffset + selectLength }
  })
}

export function runEditorAction(action, arg) {
  const view = editorView.value
  if (!view) return false
  switch (action) {
    case 'bold':
      toggleWrap(view, '**', '**', '加粗文字')
      break
    case 'italic':
      toggleWrap(view, '*', '*', '斜体文字')
      break
    case 'heading':
      setHeading(view, arg || 2)
      break
    case 'link':
      insertLink(view)
      break
    case 'code':
      insertCodeBlock(view)
      break
    case 'list':
      insertPrefix(view, '- ')
      break
    case 'task':
      insertPrefix(view, '- [ ] ')
      break
    case 'quote':
      insertPrefix(view, '> ')
      break
    case 'table':
      insertSnippet(view, '| 列 1 | 列 2 |\n| --- | --- |\n| 内容 | 内容 |\n')
      break
    case 'image':
      insertSnippet(view, '![图片描述](url)', 2, 4)
      break
    case 'math':
      insertSnippet(view, '$$\n\n$$\n', 3, 0)
      break
    case 'hr':
      insertSnippet(view, '\n---\n')
      break
    default:
      return false
  }
  view.focus()
  return true
}
