// ── 工具栏图标：统一为单色线性 SVG（24 视框，stroke 1.7）──
// 曾经这里混用彩色 emoji（📝💡⚠🔴🔗🖼🌐📊🗑👁…）与文本字形，同一条栏里
// 出现三种笔触/配色，是快捷功能栏观感不统一的根因。emoji 一律换成同源 SVG；
// 只保留承载语义的排印标记（B / I / S / U / H1–H6 / ∑ / ∫ / ½ 等），
// 它们本身是单色的，作为「Markdown 写法预览」存在。
const ICONS = {
  type: ['M5 6.4V5h14v1.4', 'M12 5v14', 'M9 19h6'],
  heading: ['M6 5v14', 'M18 5v14', 'M6 12h12'],
  paragraph: ['M5 7h14', 'M5 12h14', 'M5 17h8'],
  plus: ['M12 5.5v13', 'M5.5 12h13'],
  sigma: ['M17.5 6h-10l5 6-5 6h10'],

  bold: ['M7.5 5h4.7a3.5 3.5 0 0 1 0 7H7.5z', 'M7.5 12h5.4a3.5 3.5 0 0 1 0 7H7.5z'],
  italic: ['M10 5.5h7', 'M7 18.5h7', 'M13.8 5.5l-3.6 13'],
  h1: ['M4.5 6v12', 'M11.5 6v12', 'M4.5 12h7', 'M16 10.5l2-1.5V18'],
  h2: ['M4.5 6v12', 'M11.5 6v12', 'M4.5 12h7', 'M16 11.2a2 2 0 0 1 3.9.6c0 2-3.9 3-3.9 5.2h4'],

  link: [
    'M10.6 13.4a4 4 0 0 0 5.6 0l2.6-2.6a4 4 0 0 0-5.6-5.6l-1.4 1.4',
    'M13.4 10.6a4 4 0 0 0-5.6 0l-2.6 2.6a4 4 0 0 0 5.6 5.6l1.4-1.4'
  ],
  image: ['M4 5.5h16v13H4z', 'M8.6 10.4a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2z', 'M20 15.2l-4.6-4.6L6.4 19.5'],
  globe: [
    'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z',
    'M3.6 12h16.8',
    'M12 3.5c2.4 2.4 3.6 5.3 3.6 8.5s-1.2 6.1-3.6 8.5c-2.4-2.4-3.6-5.3-3.6-8.5s1.2-6.1 3.6-8.5z'
  ],
  code: [
    'M9.6 4.8H8a2 2 0 0 0-2 2v3.1L4.6 12l1.4 2.1v3.1a2 2 0 0 0 2 2h1.6',
    'M14.4 4.8H16a2 2 0 0 1 2 2v3.1l1.4 2.1-1.4 2.1v3.1a2 2 0 0 1-2 2h-1.6'
  ],
  table: ['M4 6h16v12H4z', 'M4 10.5h16', 'M10 10.5V18'],
  undo: ['M9.2 7.4L4.6 12l4.6 4.6', 'M4.6 12h9a4.8 4.8 0 0 1 4.8 4.8v.8'],
  redo: ['M14.8 7.4L19.4 12l-4.6 4.6', 'M19.4 12h-9a4.8 4.8 0 0 0-4.8 4.8v.8'],

  flow: ['M5 5.5h5.2v4.6H5z', 'M13.8 13.9H19v4.6h-5.2z', 'M7.6 10.1v2.4a2 2 0 0 0 2 2h4.2'],
  branch: ['M6 4.8v14.4', 'M6 9.6h4.8a3.6 3.6 0 0 0 3.6-3.6', 'M6 14.4h4.8a3.6 3.6 0 0 1 3.6 3.6'],
  gantt: ['M4 4.5v15', 'M4 7.5h9', 'M4 12h13', 'M4 16.5h7'],
  uml: ['M5 5h14v14H5z', 'M5 10h14', 'M12 10v9'],

  task: ['M4 5.6h4.6V10H4z', 'M11.2 7.8h8.6', 'M4 14h4.6v4.4H4z', 'M11.2 16.2h8.6'],
  trash: ['M5 7h14', 'M9.4 7V5.2h5.2V7', 'M6.6 7l.9 12.4h9l.9-12.4', 'M10.4 10.6v5.6', 'M13.6 10.6v5.6'],
  eye: [
    'M2.6 12S6.1 5.8 12 5.8 21.4 12 21.4 12 17.9 18.2 12 18.2 2.6 12 2.6 12z',
    'M12 14.8a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6z'
  ],
  info: ['M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z', 'M12 11.2v5', 'M12 8h.01'],
  bulb: [
    'M9.6 17.4h4.8',
    'M10.4 20.2h3.2',
    'M12 3.6a5.4 5.4 0 0 1 3.3 9.7c-.6.5-1 1.2-1 2H9.7c0-.8-.4-1.5-1-2A5.4 5.4 0 0 1 12 3.6z'
  ],
  warning: ['M12 4.4l8.1 14.2H3.9z', 'M12 10v4', 'M12 16.4h.01'],
  danger: ['M8.4 4h7.2L20 8.4v7.2L15.6 20H8.4L4 15.6V8.4z', 'M12 8v4.6', 'M12 15.6h.01']
}

export const toolbarConfig = [
  {
    iconPath: ICONS.type,
    label: '文字',
    items: [
      { icon: '<b>B</b>', label: '加粗', action: 'bold', shortcut: 'Ctrl+B' },
      { icon: '<i>I</i>', label: '斜体', action: 'italic', shortcut: 'Ctrl+I' },
      { icon: '<s>S</s>', label: '删除线', action: 'strikethrough', shortcut: 'Ctrl+Shift+S' },
      { icon: '<u>U</u>', label: '下划线', action: 'underline', shortcut: 'Ctrl+U' },
      { icon: '<code>`</code>', label: '行内代码', action: 'code', shortcut: 'Ctrl+Shift+`' },
      { separator: true },
      { icon: 'X₂', label: '下标', action: 'subscript' },
      { icon: 'X²', label: '上标', action: 'superscript' },
      { icon: '==H==', label: '高亮', action: 'highlight' }
    ]
  },
  {
    iconPath: ICONS.heading,
    label: '标题',
    items: [
      { icon: 'H1', label: '标题 1', action: 'h1' },
      { icon: 'H2', label: '标题 2', action: 'h2' },
      { icon: 'H3', label: '标题 3', action: 'h3' },
      { icon: 'H4', label: '标题 4', action: 'h4' },
      { icon: 'H5', label: '标题 5', action: 'h5' },
      { icon: 'H6', label: '标题 6', action: 'h6' },
      { separator: true },
      { icon: 'P', label: '正文段落', action: 'paragraph' }
    ]
  },
  {
    iconPath: ICONS.paragraph,
    label: '段落',
    items: [
      { icon: '❝', label: '引用块', action: 'blockquote' },
      { icon: '—', label: '水平分割线', action: 'hr' },
      { separator: true },
      { icon: '•', label: '无序列表', action: 'ul' },
      { icon: '1.', label: '有序列表', action: 'ol' },
      { iconPath: ICONS.task, label: '任务列表', action: 'task' },
      { separator: true },
      { icon: '⁽¹⁾', label: '脚注', action: 'footnote' },
      { separator: true },
      { iconPath: ICONS.info, label: '提示框 (Note)', action: 'admonition-note' },
      { iconPath: ICONS.bulb, label: '提示框 (Tip)', action: 'admonition-tip' },
      { iconPath: ICONS.warning, label: '提示框 (Warning)', action: 'admonition-warning' },
      { iconPath: ICONS.danger, label: '提示框 (Danger)', action: 'admonition-danger' }
    ]
  },
  {
    iconPath: ICONS.plus,
    label: '插入',
    items: [
      { iconPath: ICONS.link, label: '链接...', action: 'link', shortcut: 'Ctrl+K' },
      { iconPath: ICONS.image, label: '本地图片...', action: 'image-local' },
      { iconPath: ICONS.globe, label: '网络图片...', action: 'image-url' },
      { separator: true },
      { iconPath: ICONS.code, label: '代码块', action: 'codeblock' },
      { separator: true },
      { iconPath: ICONS.flow, label: 'Mermaid 图表', action: 'mermaid' },
      { iconPath: ICONS.branch, label: '流程图', action: 'flowchart' },
      { iconPath: ICONS.gantt, label: '甘特图', action: 'gantt' },
      { iconPath: ICONS.uml, label: 'PlantUML 图表', action: 'plantuml' }
    ]
  },
  {
    iconPath: ICONS.table,
    label: '表格',
    items: [
      { iconPath: ICONS.table, label: '插入表格...', action: 'table' },
      { separator: true },
      { icon: '⬆', label: '上方插入行', action: 'table-add-row-above' },
      { icon: '⬇', label: '下方插入行', action: 'table-add-row-below' },
      { icon: '⬅', label: '左侧插入列', action: 'table-add-col-left' },
      { icon: '➡', label: '右侧插入列', action: 'table-add-col-right' },
      { separator: true },
      { iconPath: ICONS.trash, label: '删除当前行', action: 'table-delete-row' },
      { iconPath: ICONS.trash, label: '删除当前列', action: 'table-delete-col' }
    ]
  },
  {
    iconPath: ICONS.sigma,
    label: '公式',
    items: [
      { icon: '$', label: '行内公式', action: 'math-inline', shortcut: 'Ctrl+M' },
      { icon: '$$', label: '块级公式', action: 'math-block', shortcut: 'Ctrl+Shift+M' },
      { separator: true },
      { icon: '∑', label: '求和 ∑', action: 'math-sum' },
      { icon: '∫', label: '积分 ∫', action: 'math-integral' },
      { icon: '½', label: '分数', action: 'math-fraction' },
      { icon: '√', label: '根号', action: 'math-sqrt' },
      { icon: 'lim', label: '极限', action: 'math-limit' },
      { icon: '⎈', label: '矩阵', action: 'math-matrix' }
    ]
  },
  {
    iconPath: ICONS.undo,
    label: '操作',
    items: [
      { iconPath: ICONS.undo, label: '撤销', action: 'undo', shortcut: 'Ctrl+Z' },
      { iconPath: ICONS.redo, label: '重做', action: 'redo', shortcut: 'Ctrl+Shift+Z' },
      { separator: true },
      { iconPath: ICONS.eye, label: '切换预览模式', action: 'toggle-preview' }
    ]
  }
]

// 快捷栏配置：直接显示在工具栏右侧的常用操作按钮（无需下拉）
export const quickBarConfig = [
  { iconPath: ICONS.bold, label: '加粗', action: 'bold', title: '加粗 (Ctrl+B)' },
  { iconPath: ICONS.italic, label: '斜体', action: 'italic', title: '斜体 (Ctrl+I)' },
  { iconPath: ICONS.h1, label: '标题1', action: 'h1', title: '标题 1' },
  { iconPath: ICONS.h2, label: '标题2', action: 'h2', title: '标题 2' },
  { iconPath: ICONS.link, label: '链接', action: 'link', title: '插入链接 (Ctrl+K)' },
  { iconPath: ICONS.image, label: '图片', action: 'image-local', title: '插入本地图片' },
  { iconPath: ICONS.code, label: '代码块', action: 'codeblock', title: '代码块' },
  { iconPath: ICONS.table, label: '表格', action: 'table', title: '插入表格' },
  { iconPath: ICONS.undo, label: '撤销', action: 'undo', title: '撤销 (Ctrl+Z)' },
  { iconPath: ICONS.redo, label: '重做', action: 'redo', title: '重做 (Ctrl+Shift+Z)' }
]
