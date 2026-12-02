# MdEv 开发记录

---

## 未发布 · 2026-12-03（状态栏统一改造）

### 统一字阶与交互语汇（对标 VS Code / Obsidian 状态栏）

**问题**：底部状态栏字号默认 16px，而界面字阶 13px、选项卡 12px，整窗里最下方一条字最大；所有元素都是无边框纯文本，可点项（专注 / 打字机 / 视图 / 自动保存）与信息项（编码 / 语法）无法区分；深色主题信息文字用 `--text-muted`（#484f58 on #161b22，约 2.3:1）不达 WCAG AA。

**改造**：
- 状态栏字阶默认改为 12px，栏高 = 字号 + 16px（任何字号下留白比例一致）；旧默认值 16px 一次性迁移到 12px（`uiV2Migrated` 标记，用户自定义的其它字号不动）
- 新增语义色 token：`--success-color` / `--warning-color` / `--danger-color` 与 `--*-soft`、`--accent-soft`，替换状态栏内散落的硬编码 hex
- 统一盒模型：信息项与操作项同一高度 / 内边距 / 圆角，只有 hover / active / focus-visible 态不同；分隔线改为 `currentColor` 22% 细线，深浅主题都可见
- 视图模式由「点一下轮换一次」改为三段图标分段控件（编辑 / 双栏 / 预览），带槽底与白色活动段，三选一语义可发现
- 保存状态接入 store（`saveStatus`，与 `useAutoSave` 共用事实源）：已保存 / 未保存 / 保存中（呼吸点）/ 只读 / 草稿，点击立即保存
- 文件外部变更通知改为带状态点的浮层 chip（`role=status`）；字数详情弹层锚定统计项、带指向箭头、Esc 关闭、数字等宽
- 无障碍：`aria-pressed` / `aria-expanded` / `role=status`、键盘焦点环、`prefers-reduced-motion` 降级；深色主题信息文字改用 `--text-secondary`（约 5.3:1）

**验证**：`npm run build:electron` 通过；启动打包产物 + CDP 冒烟：状态栏高 28.99px、状态项 12 个、分段切换生效、字数弹层 6 行、无双栏白屏；浅色 / 深色 / 外部变更通知 / 字数弹层截图逐一核对。

### 快捷功能栏统一（Toolbar）

**问题**：同一条栏里并存三套控件语言——分组按钮 30px 通高无圆角、快捷按钮 26px 圆角、A-/A+ 24px 带边框白底；图标混用彩色 emoji（📝💡⚠🔴🔗🖼🌐📊🗑👁…）、文本字形与 SVG 三种笔触；分隔线、字阶、hover/focus 态各不相同；`transition: all` 全属性过渡。

**改造**：
- 新增 `--control-height: 24px` / `--control-radius: 4px` 通用控件度量；工具栏固定 34px 高，所有控件（分组 / 快捷 / 字号步进 / 滚动联动）统一 24px 高、4px 圆角、12px 字阶
- 图标统一为单色线性 SVG（24 视框、stroke 1.7、`currentColor`），分组 7 个 + 快捷栏 10 个全部换源；下拉菜单内彩色 emoji 一并替换（info / bulb / warning / octagon / image / globe / flow / branch / gantt / uml / trash / eye / task），只保留承载语义的单色排印标记（B、I、S、U、H1–H6、∑、∫、½ 等）
- 交互态收敛为三种：hover 底色、open 激活底色、`is-active` 主题色浅底（滚动联动沿用状态栏的 accent-soft 语义）
- 字号步进去掉边框白底，改为与其它按钮同源的幽灵按钮 + 等宽数字；分隔线与状态栏同强度（`currentColor` 22%、14px 高）
- 无障碍：`role=toolbar` / `role=menu` / `menuitem`、`aria-expanded`、`aria-pressed`、图标按钮 `aria-label`、焦点环、Esc 关闭分组菜单、`prefers-reduced-motion` 降级

**验证**：清理 `dist` / `dist-electron` / `D:\mdev-release` 后重新构建并打包，启动 `win-unpacked\MdEv.exe` 跑 CDP 冒烟：栏高 34px、20 个按钮高度全为 24px、栏内 SVG 18 / 字形 0 / 无 emoji、hover 底色 `rgb(243,244,246)`、下拉 8 项 × 30px、Esc 可关闭、无控制台报错；浅色 / 深色 / 悬停 / 下拉四态截图核对。

> 环境备注：本机 `electron-builder --win dir` 在解包 winCodeSign 的 darwin 符号链接时因非管理员权限报错退出（code 1），但 `win-unpacked` 与 `app.asar` 已完整产出、可正常启动；未以该产物作为发布件，仅用于本轮运行时验证。

### 壳层与浮层收口（菜单 / 下拉 / 对话框 / 全局焦点）

**问题**：状态栏与工具栏统一后，其余壳层仍是各自为政——菜单栏 30px 而选项卡/工具栏 32px；菜单项 hover 是整行 accent 蓝底白字（深色下白字落在浅蓝 accent 上约 2.2:1）；命令面板/快速打开/右键菜单/设置/导出/历史/大文件确认各自写死 8~12px 圆角与四套阴影；品牌色存在第三个渐变（欢迎页标题红→粉，与标题栏珊瑚→橙不一致）；18 处主按钮写死 `color: #fff`，深色主题下压在白字不可读的浅蓝上；`transition: all` 仍在对话框与关于面板里；菜单栏不支持 Esc 关闭。

**改造**：
- 补齐壳层 token：`--shell-row-h: 32px`（菜单栏 / 选项卡 / 工具栏三行同高）、`--radius-menu/-overlay/-dialog/-input`（6 / 8 / 12 / 6px）、`--shadow-menu/-overlay/-dialog` 三档、`--btn-height: 32px`（对话框按钮比工具栏控件高一档）、`--on-accent`（浅色 #fff / 深色 #0d1117）、`--mark-bg/-fg`（深色琥珀高亮）
- 菜单与下拉的 hover 由 accent 蓝底白字改为 `--hover-bg` + 常规文字色，与工具栏、侧栏同一套悬停语言；命令面板 / 快速打开的选中项改为 `accent-soft` 底 + 左侧 2px 主题条 + 标题加粗变色
- 列表选中态统一到同一语义：设置导航项、文件历史列表、侧栏搜索结果（原 accent 实底 + 白字）全部改为 accent-soft + inset 主题条
- 对话框统一 12px 圆角 + `--shadow-dialog`：设置 / 导出 / 文件历史 / 大文件确认 / 关于 / Tauri 原生对话框；浮层统一 8px + `--shadow-overlay`；按钮统一 32px 高、6px 圆角、`--on-accent` 前景 + 主题色焦点环；表单输入接 `--radius-input` 并在聚焦时描主题色边
- 品牌渐变收敛为一个 `--brand-gradient`：欢迎页标题原先的第三个渐变（红→粉）改用与标题栏、菜单栏同一支
- 大文件确认的警示图标由 `#e67e22` 改 `--warning-color`；预览横幅文字改 `--on-accent`，按钮边框改 `currentColor`（深色下不再出现白描边压在浅蓝上）
- 关于面板与空状态按钮去掉 `transition: all`，改为具体属性过渡；菜单栏补 Esc 关闭（与工具栏下拉、命令面板一致）

**验证**：清理产物后 `npm run build:electron` + `electron-builder --win dir`，启动 `win-unpacked\MdEv.exe` 跑 CDP：菜单栏 / 选项卡 / 工具栏高度均为 31.99px；菜单项 hover 底色 `rgb(243,244,246)`（浅）/ hover 文字随主题；命令面板选中项 `rgba(3,102,214,0.1)` + `inset 2px 0` 主题条、面板圆角 8px（深色为 `rgba(88,166,255,0.14)`）；设置对话框圆角 12px、阴影 `0 8px 32px rgba(0,0,0,.3)`、底部按钮 32px / 6px；浅色主按钮 `#fff on #0366d6`、深色为深色字落在浅蓝上；Esc 可关闭菜单；控制台 0 报错；浅 / 深两套菜单、命令面板、设置对话框共 5 张截图核对。

---

## v0.7.0 · 2026-10-25（第二轮）

### 对标业界产品体验增强批次（二）—— 数据安全与标签管理

**新功能**：
- **本地文件历史**（对标 Obsidian File Recovery / VS Code Timeline）：
  - 每次保存自动快照到 `userData/file-history/<hash>/<timestamp>.md`，保留最近 30 份，同一文件 1 分钟内不重复快照（新建 `electron/ipc/historyHandlers.js`，挂接 `file:write`）
  - 「文件历史…」对话框（命令面板入口）：快照列表 + 内容预览 + 一键恢复（新建 `src/components/FileHistoryDialog.vue`）
- **标签固定（pin）**（对标 VS Code）：TabBar 右键菜单（关闭 / 固定 / 关闭其他 / 关闭右侧 / 复制路径），固定标签排最左、防误关、中键点击不关闭、会话恢复保留 pin 状态
- **图片保存目录可配置**（Typora 式资产化）：设置 → 文件 →「图片保存目录」，粘贴/拖入图片存入指定子目录（默认 assets），拒绝 `..` 越权路径
- **复制为 HTML**：命令面板执行，渲染后的 HTML 写入剪贴板（主进程 `clipboard:writeHtml`，纯文本 Markdown 兜底）
- **Ctrl+P 无项目兜底**：未打开文件夹时也可搜索/打开最近文件（Obsidian 快速切换器行为）
- 新增 `docs/BENCHMARK.md`：Typora / Obsidian / MarkText / VS Code / Joplin / Zettlr 完整对标分析

**验证**：清理旧产物 → `npm run build:electron` → `electron-builder --win dir` → 启动 + CDP 渲染层冒烟（App 挂载 / 新设置项 / 无白屏）全部通过。
**环境备注**：WorkBuddy 终端启动 exe 必须先清 `ELECTRON_RUN_AS_NODE`/`NODE_OPTIONS`；本沙箱内 GPU/Chromium 沙箱进程会崩溃（0xC0000005），加 `--no-sandbox --disable-gpu` 可运行，正常桌面环境无需此参数。

---

## 2026-10-25

### 对标业界产品（Typora / Obsidian / VS Code / MarkText）体验增强批次

**新功能**：
- **命令面板**（VS Code 风格）：`Ctrl+Shift+P` 呼出，聚合文件/编辑/格式/插入/视图/主题/导出/应用共 35+ 条命令，支持模糊搜索与键盘导航（新建 `src/components/CommandPalette.vue`，命令注册在 `App.vue`）
- **Markdown 渲染增强**（`src/core/markdown/parser.js`）：
  - Emoji 短代码：`:smile:` → 😄（markdown-it-emoji v3）
  - 定义列表（markdown-it-deflist）
  - `[TOC]` 目录块：渲染为嵌套标题目录，复用 markdown-it-anchor 锚点，点击平滑滚动到对应章节（预览区新增页内锚点跳转处理与 `.md-toc` 样式）
- **智能粘贴链接**（Typora 行为）：选中文本状态下粘贴裸 URL，自动包成 `[选中](url)`（`EditorPane.vue` paste handler）
- **表格源码格式化**：`Shift+Alt+F`（与 VS Code 一致）或命令面板触发，按显示宽度（CJK 记 2）对齐管道符，保留列对齐方式（新建 `src/core/markdown/tableFormat.js`）
- **拖拽文件到窗口打开**：.md 等文本文件直接拖入窗口即打开为标签页（`App.vue` drop 处理）
- **状态栏字数统计详情**：点击状态栏字数弹出详情（字数/字符数含空格与不含空格/段落数/行数/阅读时长），对标 Obsidian
- **preload**：新增 `webUtils.getPathForFile` 桥接，兜住 Electron 32+ 移除 `File.path` 后的图片拖拽与文件拖入

**依赖**：新增 `markdown-it-emoji@3`、`markdown-it-deflist@3`

**验证**：清理旧产物 → `npm run build:electron` → `electron-builder --win dir` → 启动 `D:\mdev-release\win-unpacked\MdEv.exe` 正常运行

---

## 2026-07-19

### 1. 修复 PDF/图片导出内容为截图而非 Markdown 渲染内容

**问题**：
- 导出 PDF 时，输出的是预览区域的截图（html2canvas），而非完整的 Markdown 渲染内容
- 导出图片时同样是截图，且缺少样式、代码高亮、数学公式、Mermaid 图表等

**根本原因**：
- `useExport.js` 中 `exportImage` 使用 `html2canvas` 截取 `.markdown-body` DOM 元素
- `exportPdf` 调用主进程 `printToPDF()` 直接打印当前窗口，包含编辑器/工具栏等 UI 元素
- 两者都依赖渲染进程现有的预览 DOM，无法获取完整的打印样式 CSS

**修复**：
- 新建 `electron/ipc/sanitizeHtml.js`：使用 jsdom + DOMPurify 在主进程安全清洗 HTML
- 重写 `electron/ipc/exportHandlers.js`：
  - 生成包含 GitHub Flavored Markdown 完整样式的独立 HTML 页面（含亮/暗主题、代码高亮、表格、KaTeX、Mermaid 样式）
  - PDF 导出：创建隐藏 `BrowserWindow` 加载 HTML，调用 `printToPDF()` 并支持页边距/纸张大小
  - 图片导出：新增 `export:image:markdown`，创建隐藏窗口渲染 HTML，使用 `capturePage()` 截取 PNG（支持缩放倍率）
  - ZIP 导出保持不变
- 更新 `src/composables/useExport.js`：
  - `exportPdf` 传入 markdown 内容 + 主题，不再依赖 `print-export` CSS 类
  - `exportImage` 调用新的 `exportImageMarkdown` API，直接传 markdown 内容
- 更新 `preload.cjs` 暴露 `exportImageMarkdown`
- `vite.config.js`：electron 构建外部化 `jsdom`、`dompurify`

### 2. 首页 MdEv 标题渐变色适配 Logo 红色配色

**改动**（WelcomePage.vue）：
- `.welcome-title` 从单色 `var(--text-primary)` 改为渐变：`linear-gradient(135deg, #f02c2e 0%, #ff6672 50%, #ff7673 100%)`
- 配色取自 `logo.png` 主色调（深红 #f02c2e、珊瑚红 #ff6672、浅珊瑚 #ff7673）

---

## 2026-07-15

### 1. 预览视图滚动条修复

**问题**：预览视图上下滚动条只在窗口扩大后才显示；左右滚动条一直不显示

**根本原因**：
- `.preview-pane` 用 `height: 100%`，在嵌套 flex 布局中无法正确解析父容器高度 → 滚动容器无高度约束 → 内容撑大不溢出 → 上下滚动条不显示
- `github-markdown-css` 的 `word-wrap: break-word` 让文字自动换行，永远不产生水平溢出 → 左右滚动条不触发
- `pre/table` 各自 `overflow: auto` 不撑大父容器，需改为 `overflow: visible` 由外层统一滚动

**修复**：
- `.preview-pane`：`height: 100%` → `flex: 1; min-height: 0`
- `.markdown-body`：`min-width: max-content !important; word-wrap: normal !important; overflow-wrap: normal !important`
- `.markdown-body pre/table`：`overflow: visible !important`
- 移除 `.preview-pane` 重复的 `border-left`

### 2. 预览视图滚动条样式优化

**改动**（PreviewPane.vue 非scoped `<style>`）：
- 滚动条宽度：10px → 14px
- 滑块最小尺寸：默认 → `min-height: 60px; min-width: 60px`
- 滑块边框：2px → 3px，圆角 5px → 7px
- 轨道：`border: 3px solid var(--bg-primary)` 使滚动条视觉内缩，不贴右边界
- 滚动条角落：背景色改为 `var(--bg-primary)` 融入背景

### 3. 格式栏添加字体控制按钮

**改动**（Toolbar.vue）：
- 在"操作"组右侧添加 `A-` / 字号数字 / `A+` 内联按钮组
- 范围：10~32px，编辑器字号和预览字号同步增减
- 按钮样式：24px高度、1px边框、hover时边框变主题色

### 4. 状态栏行列号修复

**问题**：左下角显示"行 1, 列 1"始终不变

**根本原因**：`cursorLine/cursorCol` 是静态 ref，从未连接 CodeMirror 光标事件

**修复**：
- `editorStore.js`：新增响应式 `cursorLine`/`cursorCol`
- `EditorPane.vue`：通过 `@update` 回调，每次 CodeMirror 更新时计算光标行列写入 store
- `StatusBar.vue`：直接读取 `store.cursorLine`/`store.cursorCol` 显示

### 5. 编辑器↔预览滚动联动

**改动**：
- `editorStore.js`：新增 `scrollSyncSource` ref，记录滚动来源（editor/preview）和百分比
- `EditorPane.vue`：
  - `onEditorUpdate` 时计算 CodeMirror 滚动百分比写入 store（source='editor'）
  - `watch scrollSyncSource`，当来源为 preview 时同步滚动编辑器
- `PreviewPane.vue`：
  - `onPreviewScroll` 时计算滚动百分比写入 store（source='preview'）
  - `watch scrollSyncSource`，当来源为 editor 时同步滚动预览
  - 双方用 `isSyncing` 标记防止循环触发
- `Toolbar.vue`：字体按钮组右侧添加 🖇 滚动联动开关按钮，点击切换 `scrollSync`，激活时高亮
- 删除 PreviewPane 的 `defineExpose({ editorScrollHandler })`，不再需要父组件中转

---

## 待办 / 后续

- [ ] 验证水平滚动条在长代码行、宽表格场景下的实际表现
- [ ] winCodeSign 符号链接权限问题（需管理员权限打包或关闭签名）
- [ ] 保存状态实时更新（StatusBar 的 saveStatus 仍为静态值）
- [ ] 自动保存后 isDirty 状态同步
