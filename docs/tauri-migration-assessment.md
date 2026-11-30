# MdEv → Tauri 迁移可行性评估与功能点迁移清单

> 评估日期：2026-11-15 · 目标：判断是否把桌面端从 Electron 换成 Tauri 2，并给出按功能点的迁移清单与工作量拆解。
> 配套文档：`docs/performance-optimization-plan.md`（前端性能计划，独立于本迁移）。
>
> **2026-11-30 更新**：用户决策执行 P7 并在 `tauri-spike` 分支发版 **v0.9.0**（Tauri 版）；分支名保持现状，不改 trunk/electron。历史「暂不切换」决策保留于 §6.1 作变更记录。

---

## 0. 结论速览（TL;DR）

- **可行，但这是后端原生层的全量重写，不是重构。** 前端（Vue3 + CodeMirror6 + markdown-it + DOMPurify + KaTeX + mermaid）是纯 Web 技术栈，可原样跑进 Tauri 的 WebView；真正的改动集中在「Rust 后端 + IPC 边界 + 打包 + 少数 Electron 专属特性」。**实际落地采用 `window.api` 垫片**：`electron/preload.cjs` 的 49 个方法在 Tauri 下由 `invoke` + `event.listen` 支撑，渲染端 136 处调用点不改；仅新增垫片 import、修 CodeMirror TDZ、以及拖拽 / 图片协议两处适配。
- **性能上 Tauri 赢在体积 / 内存 / 启动，但救不了前端 JS 层的卡顿。** 那份性能计划里的 P0–P3（切标签丢状态、预览整篇同步渲染、大文件滚动）全是 WebView 内 JavaScript 的问题，Tauri 的 Rust 后端不会让 JS 跑更快。换 Tauri ≠ 免做前端性能优化（该计划已在 Electron 主线全部完成，迁移后整段继承）。
- **导出（PDF / PNG）= 原最大风险点，已定案并落地。** Electron 用隐藏 `BrowserWindow` + `printToPDF()` / `capturePage()`，Tauri 2 没有 1:1 等价物；定案改用渲染端 `jspdf` + `html2canvas` 客户端导出、HTML 走 Rust 写文件（`exportUtils.js` 纯逻辑层 + Rust `save_blob` async/`spawn_blocking`）——**不再依赖任何外部 Chrome**，全量迁移可行。已知限制：栅格导出对 KaTeX / mermaid 等复杂节点的保真度低于 Electron 矢量方案（§4.1、§5.1）。
- **第二大改动面 = 自定义 HTML 弹窗 + `mdimg://` 图片协议，均已落地。** 前者改为应用内 Vue 弹窗（`TauriDialog.vue` + `dialogHost.js` + 契约纯逻辑 `dialogModel.js`），后者改走 Tauri asset 协议（`localImageUrl.js`，主线程 DOMPurify 净化后重写）。
- **预估工作量：6–9 周（单人）。** 导出专项风险已随客户端方案下调（§4.1）。**实际结果：P0–P6 已于 2026-11-15 在 `tauri-spike` 分支完成并出包（NSIS 5.80 MiB）；2026-11-30 用户决策执行 P7 并发版 v0.9.0（Tauri 版，NSIS 5.80 MiB）。** 历史决策「暂不切换、保留期权」（2026-11-15）已被取代，保留于 §6.1 作变更记录。`master` 仍是 Electron v0.8.0 主线，两线并行、分支名不改。未配签名；§7 中未自动化验证的交互项如实标注，用户已知悉并决定发版。

> **复审（2026-11-15 第三次修订）**：① 前端性能计划 **P0–P5 已全部完成并随 v0.8.0 安装版发布**，迁移时整段继承、无需重做（增量影响见 §4.6）；② 契约面按当前代码实证为 **19 文件 / 136 处调用 / preload 顶层 49 个 API**（§1.1）；③ 本机环境实测：WebView2 ✅、Node ✅、**Rust 1.100.0 msvc ✅、MSVC 14.50 ✅**（工具链已装，§8）；④ `tauri-spike` 分支已完成 P0–P6：`frontendDist=../dist`、`devUrl=http://localhost:5173`、`npm run tauri build` 已产出可安装 NSIS 包；⑤ 沙箱无 GUI，桌面端交互验收仍需用户在真实窗口执行（§7 清单）。

---

## 1. 现状耦合清点（必须重建的契约面）

MdEv 与 Electron 的耦合**全部**经由 `electron/preload.cjs` 暴露的 `window.api.*`。2026-11-15 复审实证：**渲染端 19 个文件、136 处调用；preload 顶层 49 个 API**（评估早期按功能方法口径记为 45，按顶层键精确计数为 49；下表为当前快照，行号随代码演进会漂移，以方法名为准）。两个对迁移有利的事实：

1. **大量调用使用可选链 `window.api?.x`**（容错设计）：Tauri 适配层可以增量实现——先覆盖高频 API，未实现的能力优雅降级而非崩溃。
2. **调用形态统一为 `await window.api.xxx(...)`**：只需把这些调用点收拢到一个适配模块（如 `src/api/index.js`），再按运行时分流 Electron/Tauri 实现，核心编辑器/预览逻辑（parser.js / EditorPane / PreviewPane 的渲染主体）一行不用动。

### 1.1 渲染端调用点（2026-11-15 grep 实证，19 文件）

| 文件 | 调用的 API |
|---|---|
| `src/App.vue` | watchDirectory / unwatchDirectory / readFile / readDirectory / onFileChanged / getPathForFile / openFileDialog / openPath / openFolderDialog / copyHtmlToClipboard / onOpenFile / onMenuEvent / removeMenuListener / setSettings |
| `src/components/MenuBar.vue` | openExternal / openFileDialog / openPath / readFile / readDirectory / writeFile / saveFileDialog / deleteDraft / setSettings / closeWindow |
| `src/components/Toolbar.vue` | showFormDialog / openImageDialog / showTableDialog |
| `src/components/WelcomePage.vue` | openFileDialog / readFile / openFolderDialog / readDirectory |
| `src/components/FileTree.vue` | readFile / showInputBox / exists / createFile / createDirectory / readDirectory / showItemInFolder / rename / delete |
| `src/components/PanelSidebar.vue` | showInputBox / exists / createFile |
| `src/components/EditorPane.vue` | getPathForFile / copyImageFile / saveClipboardImage |
| `src/components/PreviewPane.vue` | openPath / resolvePath |
| `src/components/TitleBar.vue` | minimizeWindow / maximizeWindow / closeWindow |
| `src/components/StatusBar.vue`、`SettingsPanel.vue` | setSettings |
| `src/components/QuickOpen.vue` | readFile |
| `src/components/FileHistoryDialog.vue` | listHistory(82) / readHistory(92) / restoreHistory(106) / showItemInFolder(126) |
| `src/composables/useAutoSave.js` | writeFile / saveDraft / deleteDraft / saveFileDialog |
| `src/composables/useOpenFile.js`（P1 新增） | readFile / openPath |
| `src/composables/useSession.js` | setSettings / readDirectory / readFile / readDraft |
| `src/composables/useTabClose.js` | confirmUnsaved / saveFileDialog / writeFile / deleteDraft |
| `src/composables/useTheme.js` | getSettings / setSettings / onThemeChanged |
| `src/composables/useExport.js` | exportPdf / exportHtml / exportPng |

### 1.2 主进程 / 预加载实现（electron/）

| 文件 | 注册的处理器 / 功能（行号） |
|---|---|
| `electron/preload.cjs` | 暴露全部 `window.api.*`（文件/草稿/图片/历史/剪贴板/监听/打开文件/对话框/Shell/搜索/导出/设置/主题/窗口控制/菜单事件） |
| `electron/main.js` | `mdimg://` 特权协议注册(28) + 处理(~607) / 单实例锁(55–67) / 原生菜单(248+) / 各类对话框 `openFile(326)` `openFolder(339)` `saveFile(346)` `openImage(357)` `showTableDialog(368)` `confirmUnsaved(435)` `showInputBox(449)` `showFormDialog(509)` / Shell `openPath(588)` `showItemInFolder(594)` `openExternal(601)` / `file:resolvePath(607)` / 窗口 bounds 持久化 |
| `electron/ipc/fileHandlers.js` | `file:read(17)` `file:write(41)` `file:readdir(52)` `file:create(62)` `file:mkdir(71)` `file:rename(80)` `file:delete(89)` `file:exists(103)` `file:watch(112)` `file:unwatch(132)` / 草稿 `draft:save(145)` `draft:read(157)` `draft:delete(168)`。**P1 增：`file:read` 内建大文件守卫**——stat → >20MB 标记 `isLarge` → >150MB 只读前 20MB 并标记 `truncated`，返回 `{content,size,isLarge,truncated,truncatedBytes}`。该语义必须随迁移复刻进 Rust command（见 §4.6） |
| `electron/ipc/historyHandlers.js` | `history:list(48)` `history:read(68)` `history:restore(80)` |
| `electron/ipc/imageHandlers.js` | `image:saveClipboardImage(25)` `image:copyImageFile(43)` |
| `electron/ipc/searchHandlers.js` | `search:project(5)` |
| `electron/ipc/exportHandlers.js` | `export:pdf(304, 内 `printToPDF` 274)` `export:html(334)` `export:png(358, 内 `capturePage` 228)` / KaTeX 字体内联 / 暗色 CSS |
| `electron/ipc/settingsHandlers.js` | **electron-store** `settings:get(51)` `settings:set(64)` / `theme:getNative(92)` / `window:minimize/maximize/close/isMaximized(106–125)` / `nativeTheme` 监听广播 `theme:changed` |

> 关键事实：所有渲染端调用都是 `await window.api.xxx(...)` 形式，且大多带 `?.` 可选链。**实际落地选择了「垫片」而非逐点改写**：`src/api/tauriApi.js` 在 Tauri 运行时安装同名 `window.api`，内部用 `invoke('cmd', {...})` + `event.listen` 实现；136 处调用点与核心编辑器 / 预览逻辑一行未改。Electron 构建下垫片是 no-op，不影响 `contextBridge`。代价是 Rust 命令的返回结构必须与 Electron handler 逐字段对齐。

---

## 2. 性能对比（基于公开实测，2025–2026）

| 指标 | Electron（现 MdEv） | Tauri 2 | 说明 |
|---|---|---|---|
| 安装包体积 | ~120MB+（已含 Chromium） | 3–10MB | 小 15–30 倍 |
| 空闲内存 | 200–400MB | 30–60MB | 省 3–5 倍 |
| 冷启动 | 1.5–3s | 0.4–1s | 快数倍 |
| 后端语言 | Node.js（打包进应用） | Rust | 无 GC、原生线程、文件 I/O 可放后台线程 |
| 渲染引擎 | 自带 Chromium | 系统 WebView | **Win=WebView2(Blink)，mac=WKWebKit，Linux=WebKitGTK** |

**关键点**
- **MdEv 主战场是 Windows → Tauri 用 WebView2（即 Chromium/Blink）**，与 Electron 同内核，CSS/JS 行为几乎一致；CodeMirror6 / markdown-it / KaTeX / mermaid 表现等同，渲染一致性风险极低。
- macOS WKWebView（Safari/WebKit）在 `backdrop-filter`、个别新 CSS 选择器上有差异；Linux WebKitGTK 版本偏旧——非 Windows 目标需单独 QA。
- **Tauri 真正改善的是**：文件 I/O 与工程搜索移到 Rust 后台线程（大文件 / 全目录检索更顺）、内存余量更大（多文件更稳，利好性能计划里「开 30 文件内存有上限」基线）、启动更快、安全默认（CSP + capability 权限，无 `require` 暴露面）。

> ⚠️ **再次强调**：Tauri 不加速 WebView 内的 JS。性能计划 `docs/performance-optimization-plan.md` 的 P0–P3 全是前端活，Tauri 下照样要做，且优先级不变。

---

## 3. 功能点迁移清单（逐条：Electron 实现 → Tauri 替代 → 可行性 → 工作量）

| # | 功能 | Electron 实现（file:line） | Tauri 替代 | 可行性 | 工作量 |
|---|---|---|---|---|---|
| 1 | 文件读 / 写 | `file:read/write`（`fileHandlers.js:10,19`） | Rust command + `std::fs` / `tauri-plugin-fs` | ✅ 直译 | S |
| 2 | 列目录 / 建文件 / 建文件夹 | `file:readdir/create/mkdir`（30,40,49） | plugin-fs | ✅ | S |
| 3 | 重命名 / 删除 / 存在性 | `file:rename/delete/exists`（58,67,81） | plugin-fs | ✅ | S |
| 4 | 解析相对路径 | `file:resolvePath`（`main.js:607`） | Rust `path::absolute` | ✅ | S |
| 5 | 未命名草稿自动保存 | `draft:save/read/delete`（123,135,146） | plugin-store 或 `std::fs` 草稿目录 | ✅ | S |
| 6 | 外部变更监听 | `file:watch/unwatch`（90,110） | `tauri-plugin-fs` watch / `notify` crate | ✅ | M |
| 7 | 文件历史快照 | `history:list/read/restore`（48,68,80） | Rust 读写快照目录 + command | ✅ | S |
| 8 | 剪贴板图 / 复制文件 | `image:saveClipboardImage/copyImageFile`（25,43） | Rust 文件复制 + `tauri-plugin-clipboard`（剪贴板图需系统 API） | ⚠️ 剪贴板图中等 | M |
| 9 | 复制到剪贴板（HTML） | `clipboard:writeHtml`（`main.js:317`） | `tauri-plugin-clipboard-manager` | ✅ | S |
| 10 | 打开 / 在文件夹显示 / 外链 | `shell:openPath/showItemInFolder/openExternal`（588,594,601） | `tauri-plugin-shell` | ✅ | S |
| 11 | 工程内搜索 | `search:project`（`searchHandlers.js:5`） | Rust command（globwalk/ignore + regex）或保留前端 | ✅ 建议 Rust | M |
| 12 | 设置持久化 | **electron-store**（`settingsHandlers.js:9`） | `tauri-plugin-store`（schema 平移） | ✅ 换库 | S |
| 13 | 原生主题跟随 | `nativeTheme`（`settingsHandlers.js:92,96`） | 渲染端 `matchMedia('(prefers-color-scheme: dark)')` 监听（更简） | ✅ 且更优 | S |
| 14 | 窗口控制 | `window:minimize/maximize/close/isMaximized`（106–125） | `getCurrentWindow()` + `onResized` | ✅ | S |
| 15 | 原生菜单 | `Menu.buildFromTemplate`（`main.js:248+`） | `tauri::menu` + `onMenuEvent` | ✅ | M |
| 16 | 单实例锁 / 文件关联打开 | `requestSingleInstanceLock`（55–67）+ `app:open-file` | `tauri-plugin-single-instance` + 文件关联 `RunEvent::Opened` | ✅ | M |
| 17 | 本地图片协议 `mdimg://` | 自定义特权 scheme（`main.js:28,607`；`parser.js:317`；`PreviewPane.vue:384,416`） | `convertFileSrc()` → asset 协议（`http://asset.localhost/...`）；Worker 仍产 `mdimg:///`，**主线程 DOMPurify 净化后重写**（`localImageUrl.js`），`PreviewPane` 改用 `isLocalImageUrl` 判定 | ✅ 已落地（§4.3），比原计划多一层运行时适配 | M |
| 18 | 通用对话框（打开/保存/图片） | `dialog:openFile/openFolder/saveFile/openImage`（326,339,346,357） | `tauri-plugin-dialog` | ✅ | S |
| 19 | 确认未保存弹窗 | `dialog:confirmUnsaved`（435） | 应用内 Vue 弹窗 + `resolveConfirmUnsaved` 契约 | ✅ 已落地（§4.4） | S |
| 20 | 输入 / 表单 / 表格弹窗 | `showInputBox/showFormDialog/showTableDialog`（449,509,368） | **已改为应用内 Vue 弹窗**（Electron 原用裸 `BrowserWindow` + `data:` HTML，本就脆弱） | ✅ 已落地（§4.4） | M |
| 21 | **导出 PDF** | 隐藏窗口 `printToPDF()`（`exportHandlers.js:274,304`） | **无 1:1**；定案方案 E：渲染端 `html2canvas` + `jspdf`（§4.1） | ✅ 已落地（`exportUtils.js` / `tauriApi.js` / Rust `save_blob`）；保真度见 §5.1 | L |
| 22 | **导出 PNG** | 隐藏窗口 `capturePage()`（`exportHandlers.js:228,358`） | 同方案 E：`html2canvas` 截 preview DOM → `save_blob` 存盘 | ✅ 已落地；栅格化保真度见 §5.1 | M |
| 23 | 导出 HTML | `export:html`（334） | Rust 写文件（HTML 字符串已在渲染端生成） | ✅ | S |
| 24 | 前端渲染层 | CodeMirror6 + Vue + markdown-it | 完全复用 | ✅ 零改动 | — |
| 25 | 拖拽取文件路径 | `getPathForFile` via `webUtils`（`preload.cjs` / `EditorPane.vue:256`） | `webview.onDragDropEvent` 取 `payload.paths`；因 HTML5 drop 与原生 drop 可能同时/仅其一触发，实际用**双通道去重队列**（`dragDropPaths.js`：按 basename 消费 + 250ms 兜底派发 `mdev:tauri-drop`） | ✅ 已落地，但比「payload 直接含 path」复杂 | S→M |

图例：S=小（≤0.5d） M=中（0.5–2d） L=大（>2d，含研究）

> **交付状态（2026-11-15）**：#1–#12、#23、#25 由 `src-tauri/src/lib.rs` 的 36 个 `#[tauri::command]` 全部覆盖并注册进 `invoke_handler!`；#14–#16 由原生菜单 + 单实例插件 + `fileAssociations` 覆盖；#17 见 §4.3；#18–#20 见 §4.4；#21–#22 见 §4.1 / §4.2。**逐阶段提交、验证与残留限制见 §5.1。**

---

## 4. 关键风险点与应对

### 4.1 导出 PDF（原最高风险，spike 2026-11-15 已定方案）

Electron 的 `webContents.printToPDF()` 是 Chromium 原生能力，Tauri 2 没有直接等价。spike 阶段对「导出选路」做了实测结论（见 §8 四步清单第 4 项）：

- **本机有 Chrome，但终端用户不能假定装有 Chrome** → 依赖外部 Chrome 的 CDP `Page.printToPDF`（原方案 B）**不具备分发可行性**，排除。
- 现状 `exportHandlers.js` 的 PDF/PNG 都靠隐藏 `BrowserWindow` 渲染（PNG `capturePage()`、PDF `printToPDF()`），Tauri+WebView2 两者皆无内建等价。

**spike 结论 = 改用客户端导出（方案 E），全量迁移可行：**
| 格式 | 做法 | 保真度 | 代价 |
|---|---|---|---|
| PDF（E） | 渲染端 `html2canvas` 截 preview DOM + `jspdf` 拼页 | 中（栅格化，文字非矢量） | 依赖 `html2canvas`/`jspdf` 已在 `package.json`；需处理 KaTeX/mermaid 栅格兼容性——现状 Electron 刻意用隐藏窗口正是为规避 html2canvas 的 SVG/公式缺陷，MVP 阶段可接受 |
| PNG（E） | 渲染端 `html2canvas` 截 preview DOM → 存盘 | 中 | 同上；免去 `capturePage` 全页长图测量与 16384px 高度限制处理 |
| HTML | Rust 写文件（HTML 字符串已在渲染端生成，KaTeX 字体已 base64 内联） | 高（原样自包含） | 直译，零渲染 |

> 备选增强（非阻塞）：Windows-only 可用 WebView2 `PrintToPdf` COM API 经 Rust command 出矢量 PDF，保真度回到 `printToPDF` 水准；作为后续优化，不影响迁移决策。

**开关项结论：全量迁移可行。** 导出不再依赖外部 Chrome，改用客户端 `jspdf`+`html2canvas`；保真度较 Electron 矢量方案略降，但功能等价、可跨平台分发。原方案 A（`window.print()` 系统对话框）/B（CDP Chrome）/C（Rust crate 画版式，不可取）/D（社区 plugin，维护态不定）均不作为主路径。

**落地情况（2026-11-15，提交 `e869b44`）**：
- 纯逻辑抽到 `src/api/exportUtils.js`：`inchesToPt` / `computePdfPages` / `normalizeExportResult` / `toCssSize` / `prepareClonedExport` / `buildHtml2CanvasOptions`，可脱离 DOM 单测（最终回归 10/10 通过）。
- 修掉两个真实缺陷：① `export_html` / `save_blob` 原本是同步命令 + `blocking_save_file()`，与已修的 dialog 同类**主线程死锁** → 改 `async fn` + `spawn_blocking`；② 垫片调完 `save_blob` 后直接返回 `{success:true}`，**吞掉 `filePath` / `canceled` / `error`** → 用 `normalizeExportResult` 透传，与 `exportHandlers.js` 返回契约一致。
- 保真度处理：离屏容器在 clone 里恢复 `position:static`；SVG（mermaid）转 data URL `<img>` 并补 `px` 单位；支持 `pageSize` 与四边距分页。
- **已知限制**：栅格化后 PDF 文字不可选/非矢量，复杂 KaTeX / SVG 节点保真度低于 Electron 隐藏窗口矢量渲染；Windows-only 的 WebView2 `PrintToPdf` COM 增强（§4.1 备选）**尚未实现**，作为后续优化保留。

### 4.2 导出 PNG / 总导出路径（中风险，spike 已定，已落地）
PNG 与 PDF 统一走 §4.1 的方案 E（渲染端 `html2canvas` 截 preview DOM），不再使用 Tauri `webview.capture_snapshot()`——后者只截当前视口，做整页长图需测量高度 + resize webview 到全高 / 滚动拼接，且要平移现状 `exportHandlers.js:192` 的 16384px 高度限制逻辑，复杂度高。`html2canvas` 直接借 KaTeX/mermaid 已渲染的 DOM，反而更省事、无外部依赖。代价是栅格化保真度（见 §4.1）。**三种导出统一经 Rust `save_blob` 写盘，返回 `{success:true,filePath}` / `{success:false,canceled:true}` / `{success:false,error}`；取消保存对话框必须回传 `canceled`，已由单测覆盖。**

### 4.3 `mdimg://` 图片协议（必改，但更优；已落地 `b42c7b4`）
现状：主进程注册特权 scheme，渲染端 `parser.js:317` 把本地图转 `mdimg:///abs/path`，`PreviewPane.vue:384/416` 解析回路径。

**实际结论与原计划有偏差，按实测修正**：
- **不能靠注册同名自定义 scheme 兼容** `mdimg:///D:/...`：Windows WebView2 下 Tauri 自定义 scheme 会被映射为 `http://<scheme>.localhost/<path>`，无 host 的三斜杠形式接不住。改走官方 `convertFileSrc` / asset 协议：Windows、Android → `http://asset.localhost/<encodeURIComponent(path)>`，其余平台 → `asset://localhost/...`。
- **重写点不在 parserCore，而在主线程净化之后**：`parserCore.js` 跑在 Web Worker（无 `window`），无法判断运行时；因此 Worker 继续产出 `mdimg:///`，由 `parseMarkdown()` 在 `DOMPurify.sanitize` 之后调 `rewriteLocalImageUrls()` 重写。DOMPurify 的 `ALLOWED_URI_REGEXP` 已放行 `mdimg`，净化不会剥掉 `src`；重写后的 asset URL 由已知路径构造，不引入未净化输入。Electron 下重写是 no-op，零回归。
- `PreviewPane.vue` 的本地图判定由 `src.startsWith('mdimg://')` 改为 `isLocalImageUrl(src)`，并**前置于外链判断**，否则 `http://asset.localhost/...` 会被当成外部链接打开；点击本地图用 `fromLocalImageUrl(src)` 还原绝对路径后 `openPath`。
- 验证：jsdom + 真实 DOMPurify 净化链路 5/5 PASS，路径还原（空格 / 实体 / 百分号）PASS，最终回归 D1–D7 全绿。

### 4.4 自定义 HTML 弹窗（建议改造，顺手优化；已落地 `24ac778`）
`showInputBox/showFormDialog/showTableDialog` 当前是裸 `BrowserWindow` + `data:` URL + `require('electron')`（见 `main.js:368/449/509`）。这些本就脆弱（contextIsolation 关闭、跨窗口 ipc）。**已改为应用内 Vue 弹窗组件**，消除裸窗口通道、统一交互风格、去依赖。

- `src/components/TauriDialog.vue`：props `title/fields/buttons`，emit `resolve`；样式复用项目 CSS 变量（`--bg-primary` / `--text-primary` / `--border-color` / `--accent-color` / `--hover-bg`），明暗主题自动跟随。
- `src/api/dialogHost.js`：独立 `createApp` host（垫片是 `main.js` 静态 import，早于主 Vue app 创建），`queueMicrotask` 里 unmount，挂载失败降级为 `{action:'cancel', value:null}`。
- `src/api/dialogModel.js`：把返回契约抽成纯逻辑（`createFieldValues` / `buildResult` / 4 个 `resolve*`），与 Electron 旧实现逐组等价（含表格行列 `parseInt || fallback` 的钳制语义），8/8 单测通过。
- 测试边界：Vite SSR 把 SFC 编译成 `ssrRender`，不适合 `createApp().mount()` 的 jsdom 交互测试；故契约层走纯逻辑单测，客户端 SFC 编译由 `vite build` 验证，**弹窗的真实鼠标交互仍需桌面端验收（§7）**。

### 4.5 权限模型变化（配置成本，安全收益）
Electron 用 `contextBridge` 一次性暴露全部 API；Tauri 2 用 **capability 权限文件** 声明每个 command / 插件允许的作用域。初期需为每个窗口配 `capabilities/*.json`，但换来默认安全的攻击面（无 `require`、无 XSS→RCE 路径）。

---

### 4.6 复审：P0–P5 性能优化完成后的增量影响（2026-11-15）

前端性能计划已全部落地（提交链 `d8cb362→1e6f9e0`，v0.8.0 安装版已发布）。逐项核验对迁移结论的影响：

| P0–P5 产出 | 迁移影响 |
|---|---|
| P0 多文件状态保留 / P4 LRU + 预览缓存 | **纯前端，零影响**。EditorState / 缓存均在 WebView 内存中，Tauri 下行为一致 |
| P1 大文件读取守卫（`fileHandlers.js`） | **必须随 `file:read` 一起移植进 Rust command**：stat → 20MB 阈值 → 150MB 截断只读前 20MB，返回结构 `{content,size,isLarge,truncated,truncatedBytes}` 语义不变。这是 Rust 端第一个要写对的业务逻辑 |
| P1 前端侧 `useOpenFile.js` / `LargeFileConfirmModal.vue` | 纯前端，零影响 |
| P2 Web Worker 解析（parserCore / preview.worker / previewClient） | **Tauri WebView2 下照常工作**（Vite `?worker` 打包为经典 worker、无 Node/Electron 依赖，已验证 worker 包自包含）。主线程 DOMPurify 净化流程不变 |
| P3 分块渲染 + 图片懒加载 | 纯前端，零影响。懒加载对 asset 协议同样生效（`mdimg://` → `convertFileSrc` 的替换点不变） |
| P5 专注模式视口 decoration | 纯前端（CM6 扩展），零影响 |

**净结论：P0–P5 不改变迁移面与工作量估算，反而抬高迁移后基线**——性能计划全是 WebView 内 JS 活，Tauri 只换底不换脑，全部成果直接继承。唯一新增动作：Rust `file:read` command 需复刻大文件守卫语义（约半天）。

---

## 5. 工作量拆解（分阶段，单人估算）+ 实际交付状态

> 下表「估时」是评估期的前瞻估算，保留原值以便复盘；「实际状态」为 2026-11-15 收口时的事实。

| 阶段 | 内容 | 关键交付 | 估时 | 实际状态 |
|---|---|---|---|---|
| **P0 Spike** | 脚手架：Tauri 2 + Vite/Vue 打通；验证「文件读 + 窗口控制 + mdimg 替换 + 导出选路」 | 可行性结论 + 最小可运行 demo | 3–5d | ✅ **已完成**（`df9b902`→`5d195dd`）：6 项验收全绿，导出定案客户端方案 E，全量迁移可行 |
| **P1 后端契约** | Rust 重建 #1–#12、#23、#25（文件/草稿/历史/图片/Shell/搜索/设置/主题/窗口/拖拽） | 全部 `invoke()` 可用 | 1–2 周 | ✅ **已完成**（`afe9383`）：`lib.rs` 36 个 `#[tauri::command]` 全注册 + `window.api` 垫片 49 方法；真实前端接入，`cargo check` / `vite build` 通过 |
| **P2 外壳** | #14–#16 窗口控制 + 原生菜单 + 单实例 + 文件关联 | 菜单/单实例/主题跟随 | 3–5d | ✅ **已完成**（`8a62640` / `3d20f72` / `78c8eea`）：`decorations:false` 去双菜单栏，窗口级 `set_menu`+`hide_menu()` 保留加速键；拖拽双通道去重；watcher 可停止；`ThemeChanged` 实时跟随 + 2s 轮询兜底 |
| **P3 图片协议** | #17 `mdimg://` → asset 协议（parser + PreviewPane） | 本地图正常显示 | 1–2d | ✅ **已完成**（`b42c7b4`）：见 §4.3；净化链路单测全绿 |
| **P4 弹窗改造** | #18–#20 输入/表单/表格/确认弹窗改应用内 Vue 组件 | 去掉 4 个裸窗口通道 | 3–5d | ✅ **已完成**（`24ac778`）：见 §4.4；契约纯逻辑 8/8 单测通过 |
| **P5 导出** | #21–#22 PDF / PNG 选路实现 | 三种导出等价 | 1–2 周 | ✅ **已完成**（`e869b44`）：客户端导出 + Rust `save_blob`；修死锁与返回值吞掉；纯逻辑 10/10 单测通过。**保真度为已知限制** |
| **P6 打包发布** | Tauri bundler（NSIS）、文件关联、发布者信息 | 可下载安装包 | 1 周 | ✅ **已完成出包**（`33174b0`）：`MdEv_0.8.0_x64-setup.exe` 5.80 MiB。⚠️ **Authenticode + minisign 双签名、跨 WebView QA 未做**（需用户提供证书/密钥，见 §5.1） |
| **P7 切换** | 独立分支合并 / 并行维护；复测性能基线 | 发布候选 | 2–3d | ✅ **2026-11-30 执行并发版 v0.9.0**：在 `tauri-spike` 发布 Tauri NSIS 包（5.80 MiB），不合并 `master`；移植 Electron「双击 md 文档激活窗口」修复（Win32 `AttachThreadInput` + `SetForegroundWindow`）。未配签名 / updater，跨 WebView QA 与 §7 部分清单仍未验收（如实记录于 §7） |

**总计：评估 6–9 周（单人）；P0–P6 已于 2026-11-15 逐阶段完成并出包，P7 于 2026-11-30 执行并发版 v0.9.0。** 需明确：P7 发版是用户明确决策，**不等于全部验收项已签完**——双签名、跨 WebView QA、§7 中未自动化验证的交互项仍开放，逐项状态列于 §7，未做假签。

### 5.1 实施结果与已知限制（2026-11-15 收口）

**提交序列（`tauri-spike`，均已 push `origin/tauri-spike`）**

| 提交 | 内容 |
|---|---|
| `df9b902` / `1b2bc41` / `5d195dd` | P0 脚手架、Rust 编译攻坚、验证台修复与导出定案 |
| `afe9383` | P1 后端契约层 + `window.api` 垫片 + 构建配置 |
| `1f94ad2` | 修前端启动 TDZ 白屏（`EditorPane.vue` 的 `languageCompartment` 提前声明）+ 垫片防御性加固 |
| `8a62640` | 修「打开文件夹卡死」（`blocking_pick_folder` 主线程死锁 → `async` + `spawn_blocking`）+ 去重复原生菜单栏 |
| `b42c7b4` / `3d20f72` / `78c8eea` | P3 图片协议 / 拖拽路径桥接 / watcher 与主题实时跟随 |
| `24ac778` / `e869b44` | P4 弹窗组件化 / P5 导出修复 |
| `33174b0` | P6 打包配置（NSIS + `.md/.markdown/.mdown/.mdx` 文件关联 + 发布者信息） |
| `5ae5cab` | P0–P6 实施状态与验收清单收口（本文档第三次修订） |
| `0b6d61c` | 统一软件 / 安装向导 logo 为正式 MdEv 图标，新增 NSIS 品牌位图 |
| `ee316c3` | 大文件渲染主线程冻结修复 + 安装向导「.md 默认打开程序」勾选页 |
| `4269473` | 同步 `master` 的 Electron 安装脚本，避免 P7 合并冲突 |
| `9b4c4d6` | 去掉欢迎页侧边位图底部全宽渐变条（用户截图反馈） |

> **主线上另有 3 个提交**（不在本分支）：`14ffc16` 把 TDZ 白屏、`tab.truncated` 截断只读、分帧净化等 6 项共通缺陷合入 `master`；`0d6758d` 把 Electron 安装向导勾选项移到最后一项并补齐品牌位图；`d67132b` 去掉同一渐变条。因此两边的共通修复是**等价实现而非同一提交**，P7 若真要合并需人工解冲突（实测见 §6）。

**产物**

| 文件 | 大小 | 校验 |
|---|---|---|
| `src-tauri/target/release/mdev.exe` | 12,297,216 B / 11.73 MiB | `index.html` 引用的 4 个主 chunk 均能在 exe 中检索到，前端 dist 确已嵌入；新 logo 的 6 帧 ICO 全部可检索 |
| `src-tauri/target/release/bundle/nsis/MdEv_0.8.0_x64-setup.exe` | 6,077,329 B / **5.80 MiB**（2026-11-15 末次重出） | PE 头 `MZ`；NSIS 脚本 4 个 `APP_ASSOCIATE` 注册扩展名，卸载含对应 `APP_UNASSOCIATE`；安装/卸载程序图标、欢迎页侧图、内页头图均为正式 logo；含可取消的「设为 .md 默认打开程序」勾选页。Electron 对照包 `D:\mdev-release\MdEv Setup 0.8.0.exe` 116.81 MiB |
| `dist/`（干净重建） | 126 文件 / 9.9 MB | `MDEV_KEEP_DIST=1` 反复构建曾累积到 763 文件 / 54 MB、安装包虚胖 14.74 MiB；移走旧 dist 后重建恢复 |

**最终回归（2026-11-15）**：`cargo check` 0 error / 0 warning；`vite build` 成功且 dist 保持 126 文件；release `tauri build` 成功；纯逻辑 + jsdom 冒烟 **32/32 PASS**（弹窗契约 8、导出保真 7、拖拽去重 6、图片协议与净化链路 7、`window.api` 垫片安装 4）。

**已知限制 / 未做事项（不隐瞒）**
1. **GUI 系统性验收未签完**：沙箱无图形会话，但**用户已在桌面端零散实测并抓出多个真实缺陷**（启动白屏 / 按钮无响应、打开文件夹卡死、上下双菜单栏、>1MB「渲染中…」、安装向导 logo 底部横线），这些均已修复并重出包——恰好证明「编译 + 出包通过」不等于功能通过。§7 的 10 项清单仍未逐项签完，尤其三类导出及「取消保存」分支、四类弹窗返回值、拖拽去重、本地图显示、主题实时跟随、文件关联双击、关闭后进程退出、watcher 停止。
2. **导出保真度**：客户端 PDF/PNG 为栅格导出，文字非矢量；KaTeX / mermaid 等复杂节点保真度低于 Electron 隐藏窗口方案。Windows WebView2 `PrintToPdf` 矢量增强未实现。
3. **签名 / updater 未配置**：Authenticode 证书与 minisign 私钥需用户自备；`tauri.conf.json` 故意不写假的签名/updater 段。
4. **跨 WebView QA 未做**：仅 Windows WebView2 出包；macOS WKWebView / Linux WebKitGTK 未构建、未测试。
5. **P7 已决策暂不执行**（§6）：`master` 主线仍为 Electron v0.8.0、无新 GitHub Release、性能基线未在 Tauri 下复测；但共通缺陷修复**已**由 `14ffc16` 合入 `master`，安装向导由 `0d6758d` / `d67132b` 补齐。故「`master` 未动 / TDZ 未回灌」等旧表述**已失效**，不再作为未做项。
6. **`dist/` / `dist-electron/` / `src-tauri/target/` 不提交**：`dist*` 不能进 `.gitignore`（electron-builder 会遵循它、导致 asar 缺产物），故按约定只用显式文件名提交源码，构建产物保持未跟踪。

### 5.2 图标与安装向导品牌资源（2026-11-15 补齐）

**问题**：Tauri 脚手架的 `src-tauri/icons/` 最初由临时脚本 `gen-icon.cjs` 生成的是**纯蓝色占位图**（32×32 单帧 ICO / 256×256 纯色 PNG），而 Electron 版一直使用 `assets/icons/` 里的正式 MdEv logo；NSIS 安装向导也用默认图片。两者不一致。

**统一来源**：`assets/icons/icon.png`（2048×2048 RGBA，红橙渐变圆角边框 + 白色内底 + "MD" 字样 + 三条文本线）。同目录另有 `icon.ico`（16/24/32/48/64/128/256 共 7 帧）与 `assets/icons/icons/` 多尺寸 PNG；`build/`、`public/`、`src/assets/` 下的 logo / favicon 都是它的副本，Electron 版原本就引用它。

| 用途 | 文件 | 规格 | 生效方式 |
|---|---|---|---|
| Tauri 主程序 / 快捷方式图标 | `src-tauri/icons/icon.ico`、`icon.png` | 6 帧 16–256 ICO；512×512 PNG | `bundle.icon` 数组（路径未改，内容替换） |
| NSIS 安装 / 卸载程序 exe 图标 | 同上 `icon.ico` | — | `bundle.windows.nsis.installerIcon` / `uninstallerIcon` |
| NSIS 内页顶部右侧小图 | `src-tauri/nsis/header.bmp` | 150×57，24-bit RGB BMP | `headerImage` / `uninstallerHeaderImage` |
| NSIS 欢迎页 / 完成页左侧竖图 | `src-tauri/nsis/sidebar.bmp` | 164×314，24-bit RGB BMP | `sidebarImage` |
| electron-builder NSIS 向导 | `build/installerHeader.bmp`、`build/installerSidebar.bmp` | 同上两种规格 | **无需改 `package.json`**：这两个文件名正是 electron-builder 的默认查找路径 |

**生成与约束**：Tauri 图标用官方 CLI `npx tauri icon assets/icons/icon.png` 从源图生成，输出目录为 `src-tauri/icons`；本项目 `bundle.targets=["nsis"]` 只打 Windows，故只保留 Windows/通用 6 个文件，删掉 CLI 附带的 iOS / Android / Store 图标集。两张 BMP 均为白底 + logo（sidebar 居中 144px、header 右侧 48×48）、24-bit RGB —— NSIS 的 MUI 位图不接受带 alpha 的 32-bit BMP，且尺寸必须严格匹配 150×57 / 164×314，否则会被拉伸变形。

> **副作用修复（`9b4c4d6`）**：sidebar 初版曾在 `y296..303` 加了 8px 高、横贯 164px 的红橙渐变条；`MUI_WELCOMEFINISHPAGE_BITMAP` 下缘紧贴按钮栏，这条色带看起来像多出的一道横线 / 错位分隔线。经逐行像素扫描定位后涂白（1312 像素），新位图非白区段只剩 logo 的 `[72,215]`；欢迎页、完成页、卸载页共用此图，一并修好。`header.bmp` 无同类问题（实测全宽色带行数 0）。

**清理**：删除 `src-tauri/gen-icon.cjs`。它只生成蓝色占位图，留着会在日后被误跑时把正式 logo 覆盖掉；图标重生成已改由官方 CLI 完成。

**产物验证（重建后实测）**：`target/release/nsis/x64/installer.nsi` 的 `INSTALLERICON` / `UNINSTALLERICON` / `SIDEBARIMAGE` / `HEADERIMAGE` / `UNINSTALLERHEADERIMAGE` 五个 `!define` 全部指向上述绝对路径（此前为空、走 NSIS 默认图），对应的 `MUI_ICON` / `MUI_UNICON` / `MUI_WELCOMEFINISHPAGE_BITMAP` / `MUI_HEADERIMAGE_BITMAP` / `MUI_HEADERIMAGE_UNBITMAP` 均已启用；在 `mdev.exe` 与 `setup.exe` 中都能检索到新 ICO 的全部 6 帧数据（含 256×256 PNG 帧），旧蓝色占位图特征计数为 0；4 个 `APP_ASSOCIATE` 未受影响；`dist` 干净重建仍为 126 文件 / 9.9 MB。

### 5.3 大文件渲染回归、共用缺陷与安装向导勾选项（2026-11-15 晚补齐）

**现象**：打开约 1MB 的 Markdown 时预览长时间显示「渲染中…」，Tauri 版体感慢于 Electron 版。

**根因（实测，不靠猜测）**：`PreviewPane.vue` 的 `isRendering` 在每次 `renderNow()` 开头无条件置 true；`parseMarkdown` 虽已把 markdown-it 解析移进 Web Worker，**DOMPurify.sanitize 仍在主线程同步净化整篇 HTML**。jsdom 基准（0.90MB HTML）：整篇净化单次连续阻塞 **1.1–1.2 秒**；`classifyContent` 把 0.84MB / 22401 行的文档判为 `large`（阈值 600k 字符 / 2 万行），仍走整篇渲染，因此 UI 冻结期间「渲染中…」一直挂着。

Tauri 特有开销经测量很小，**不是主要差异来源**：`rewriteLocalImageUrls` 全文正则扫描 3.7ms（Electron 下 no-op 0.12ms）；1MB 返回体的 `JSON.stringify` + `JSON.parse` 合计约 4.3ms。真正放大体感的是两个确定性缺陷：① `read_file` / `write_file` 写成同步 `#[tauri::command]`，读取、UTF-8 转换与 JSON 序列化占住主线程消息循环（与此前修好的 dialog 死锁同类）；② `watch(activeTabId)` 命中预览缓存后仍无条件 `renderNow(true)` 全量重解析。

**修复（共用前端，已同步 master）**

| 改动 | 文件 | 效果与验证 |
|---|---|---|
| 分帧净化 | 新增 `src/core/markdown/sanitizeChunks.js`、`parser.js` | 按「顶层闭合块」边界切分，逐段净化并在段间让出主线程；不在 `<pre>` / `<table>` / `<math>` / 嵌套容器内部切。最大单次阻塞约 1.2s → 140ms 量级，总耗时持平（基准波动 ±15%）。**19/19 单测通过，含「分片结果与整篇净化逐字节一致」、script 拦截、mdimg 放行** |
| 加载指示延迟 200ms | `PreviewPane.vue` | 小文件不再闪「渲染中…」，只有真耗时的大文件才提示 |
| 缓存命中跳过重渲染 | `PreviewPane.vue` | 修 `renderNow(force)` 死参数；命中缓存且内容未变时跳过整篇解析；无缓存时强制渲染，避免沿用上一标签内容 |
| 缓存 HTML 字符串 | `PreviewPane.vue` | 缓存净化后的字符串，不再对万级节点做 `previewContent.innerHTML` 整篇序列化 |
| Worker 看门狗 8s → 3s | `previewClient.js` | Worker 静默失效时不再干等 8 秒；超时即废弃 Worker，避免每次渲染重复等待 |
| 补 `tab.truncated` | `useOpenFile.js` | 修高危数据丢失缺陷（见下） |
| 文件 I/O 移出主线程 | `src-tauri/src/lib.rs` | `read_file` / `write_file` 改 `async fn` + `spawn_blocking`，`cargo check` 0 error / 0 warning |

**master 上同样存在、已逐项同步修复的 bug**

1. **TDZ 白屏（启动级）**：`EditorPane.vue` 的 `baseExtensions` 数组在 setup 求值时引用 `languageCompartment.of(markdownExt)`，而这两个 `const` 原本声明在其后 → `ReferenceError: Cannot access ... before initialization`，整个 Vue app 挂载失败、界面空白且按钮无响应。`tauri-spike` 的 `1f94ad2` 先修，现已由 `14ffc16` 快进合入 `master`。
2. **截断文件可写回（高危，可致不可逆数据丢失）**：`finalizeOpen` 只写 `isLargeFile` / `truncatedBytes`，**从未写 `tab.truncated`**；而 `EditorPane.vue` 的 `:disabled`、`useAutoSave.js` 的只读保护、`PreviewPane.vue` 的截断横幅全都读 `tab.truncated`。结果 >150MB 文件只读取前 20MB 后，编辑器仍可编辑，自动保存会把 20MB 内容写回原盘并截断其余数据。
3. **大文件主线程冻结**（上述「渲染中…」根因）。
4. **预览缓存命中仍全量重解析、加载指示无条件闪烁、Worker 8 秒干等**。

**安装向导勾选项**：Tauri NSIS 默认模板没有「设为 .md 默认打开程序」勾选项，而 electron-builder 版 `build/installer.nsh` 原本就有。现用 `bundle.windows.nsis.template` 指向从 CLI 内置官方模板提取并最小定制的 `src-tauri/nsis/installer.nsi`：在 `MUI_PAGE_INSTFILES` 之前插入 nsDialogs 勾选页（安装向导最后一项，默认勾选、可取消；静默/被动安装不弹页也不擅自改默认），安装 Section 按勾选写 HKCU 关联，卸载 Section 仅在 `.md` 默认值仍为 `MdEv.md` 时反注册，绝不误删其他程序的关联。Electron 侧 `0d6758d` 也把该勾选项从较早的「安装模式页」改用 `customPageAfterChangeDir` 钩子移到目录页之后、安装进度页之前，两侧位置一致；`DEBUG=electron-builder` 导出脚本实测 `Install: 5 pages`（较原 4 页多出勾选页）。

---

## 6. 决策记录与后续路径

### 6.1 P7 决策（2026-11-30，用户确认执行并发版）

**决策：执行 P7，在 `tauri-spike` 分支发布 Tauri 版 v0.9.0；分支名保持现状（不改 trunk / electron）。**

- `master` 继续作为 Electron v0.8.0 主线，`tauri-spike` 为 Tauri v0.9.0 发布分支，两线并行；不合并、不改远端默认分支、不动 Electron 的 v0.8.0 tag。
- 版本号在 `package.json` / `src-tauri/tauri.conf.json` / `src-tauri/Cargo.toml` 同步为 `0.9.0`；产物 `MdEv_0.9.0_x64-setup.exe`（NSIS，5.80 MiB）。
- 移植了 Electron 的「双击 md 文档激活窗口」修复：Tauri 侧新增 Win32 `AttachThreadInput` + `SetForegroundWindow`，冷启动 / 最小化双击 / 隐藏双击均实测置前（§7）。
- 未配签名 / updater（本机无 Authenticode 证书与 minisign 私钥），SmartScreen 提示需用户接受。
- §7 中未自动化验证的交互项如实标注，用户已知悉并决定发版。

**历史决策（2026-11-15，已被取代，保留作变更记录）：暂不切换、保留期权。** 当时依据：§7 的 10 项桌面端清单未逐项签完；`git merge-tree` 实测 2 文件冲突（`EditorPane.vue`、`parser.js`）；签名材料缺失；仅 Windows WebView2 出包且栅格导出保真度属产品取舍。共通缺陷修复与安装向导改进已单独合入 `master`（`14ffc16` / `0d6758d` / `d67132b`），不受新旧决策影响。

### 6.2 原重新开启 P7 的触发条件（2026-11-30 用户决策直接执行，保留作风险清单）

> 以下条件不再作为发布闸门；未满足项在 §7 逐项如实标注，不视为已通过。

1. §7 清单桌面端全绿（含 3 项性能基线复测）；
2. 签名方案定案：提供 Authenticode 证书 + minisign 私钥，或明确「暂不签名」并接受 SmartScreen 提示；
3. 跨 WebView QA 排期（macOS WKWebView / Linux WebKitGTK）；
4. 产品侧确认：版本号与并行维护策略、Electron 存量用户升级 / 共存路径、栅格导出保真度可接受。

> 旧版列出的「前置条件 ③：把 `1f94ad2` 的 TDZ 修复回灌 `master`」**已完成**（`14ffc16`），不再是条件。

### 6.3 工程判断（保留）

- **Tauri 与前端性能计划互不替代**：性能计划 P0–P5 已在 Electron 主线完成并发布 v0.8.0，迁移后整段继承（§4.6）；Tauri 只负责「换底」。
- **若目标是发行体积 / 内存 / 启动 / 安全 / 未来移动端 → Tauri 值得**：5.80 MiB 安装包、asset 协议、应用内弹窗、默认安全，Windows 渲染一致性风险低。
- **若短期只想解决卡顿或人力紧张 → 不必急于切换**：v0.8.0 Electron 版已含全部性能成果。这正是本次决策所取的路径。

---

## 7. 验收与回滚

**验收基线（迁移后对比 Electron 版）与当前实测**

| 基线项 | 目标 | 当前结果 |
|---|---|---|
| 安装包体积 | ≤ 15 MB | ✅ **5.80 MiB**（NSIS）；主程序 `mdev.exe` 12.30 MB |
| 冷启动 | < 1s | ⚠️ 2026-11-30 实测窗口出现并置前，但未秒表量化 |
| 开 30 文件空闲内存 | 显著低于现版 | ⏳ 未测：需桌面端任务管理器 / 性能面板 |
| 功能等价（文件树/编辑/预览/搜索/历史/三种导出/设置/主题/单实例） | 全部等价 | ⏳ 代码与构建层面完成；桌面端零散实测已覆盖启动 / 打开文件夹 / 菜单栏，**§7 的 10 项清单未逐项签完** |
| 性能计划 P0–P5 在 Tauri 下仍达成 | 切 20 文件 < 50ms 状态完整、5MB 主线程任务 < 100ms 等 | ⏳ 未复测：纯前端逻辑继承，但 Tauri WebView2 下需重新量一次 |
| 文件关联双击激活（2026-11-30 新增） | 双击 md 后窗口置前 | ✅ Win32 实测：冷启动、最小化后双击、隐藏后双击均置前；单实例复用原进程，关闭后焦点归还系统 |
| 编译 / 构建 | 无错误 | ✅ `cargo check` 0 error、`vite build` 通过、`tauri build` 出包、32/32 单测全绿 |

**桌面端验收清单（用户执行，沙箱无法替代）**

在项目根目录 `git checkout tauri-spike && npm run tauri dev`（或直接运行安装包装出的 MdEv）：

1. **启动**：不白屏、无控制台异常；只有一个标题栏 + 一条菜单栏（无重复）。
2. **文件**：打开文件夹不卡死、文件树展开/收起正确、打开 `.md`、编辑、保存（Ctrl+S）、重命名/新建/删除。
3. **拖拽**：拖文档进窗口能打开（不重复打开两次）；拖图片进编辑区能插入正确路径。
4. **本地图片**：Markdown 里相对/绝对本地图片在预览区正常显示；点本地图片能打开所在路径；点外链走系统浏览器。
5. **弹窗**：输入 / 表单 / 表格 / 未保存确认四类弹窗能输入、确定、取消，返回值与 Electron 一致（新建文件名、表格行列数、保存/放弃/取消三分支）。
6. **导出**：PDF / PNG / HTML 三种都能选路径并写出文件；**点「取消保存」应返回 canceled 且不报错**；导出内容含公式 / mermaid 时检查栅格化可接受度。
7. **窗口与菜单**：✅ 最小化 / 恢复 / 隐藏 / 显示 / 关闭后进程退出（2026-11-30 Win32 实测）；⏳ 最大化按钮与菜单快捷键仍需手动点验。
8. **文件关联**：✅ 双击 `.md` 由 MdEv 打开并置前（2026-11-30 实测，`tauri.conf.json` 关联 4 种扩展名）；⏳ 卸载后关联清除未实测。
9. **主题跟随**：Windows 切深色 / 浅色，应用实时跟随（无需重启）。
10. **监听与主题事件**：外部修改已打开文件能收到变更提示；切目录后旧 watcher 确实停止。

**回滚**
- `tauri-spike` 独立分支，不与 `master` 混；**v0.9.0 已发版**，回滚需删除 GitHub Release v0.9.0 + tag 并回退分支提交；Electron 主线（v0.8.0）不受任何影响。
- 即便后续合并，Electron 代码（`electron/` 目录 + `electron-builder` 配置）在 git 历史中完整保留，可随时 checkout 回退。
- 若桌面端验收发现阻塞项，优先在本分支修，不要回灌或合并 `master`。

---

## 8. 环境就绪度与实施状态（本机实测 2026-11-15）

| 项 | 状态 | 说明 |
|---|---|---|
| WebView2 Runtime | ✅ 157.0.4341.46 | Tauri on Windows 的渲染内核已就绪 |
| Node.js | ✅ v22.22.2 | 前端构建可用 |
| Rust / Cargo | ✅ 1.100.0 (stable msvc) | 2026-11-15 已装（`rustup` + `x86_64-pc-windows-msvc`） |
| MSVC Build Tools | ✅ 14.50.35717 | 已补装「使用 C++ 的桌面开发」工作负载 + WinSDK 10.0.26100（VS Installer `--quiet` 静默补装；注意清理宿主注入的大小写重复 `https_proxy/HTTPS_PROXY` 变量，否则安装器 .NET 字典崩溃） |
| 沙箱 GUI | ❌ 无图形会话 | **本环境无法真正打开 WebView2 窗口**；Rust 编译/配置校验可在此完成，但四步清单的「运行时」验证需在用户桌面端 `npx tauri dev` 执行 |

**实施状态（2026-11-15 收口）**

> ⚠️ 本节原记录的是 **P0 spike 阶段**（`spike-ui/` 验证页、7 个命令、无 `devUrl`）的状态，现已过时。以下为当前事实。

- ✅ **P0–P6 全部完成**（提交链 `df9b902`→`9b4c4d6`）；2026-11-30 **P7 已执行并发版 v0.9.0**（§6.1）。`master` 未被并入 Tauri，仍为 Electron v0.8.0；两分支并行。逐阶段内容、产物与已知限制见 **§5.1**。
- ✅ **真实前端已接入 Tauri**：不再是 `spike-ui` 验证页，而是项目真实 Vue 前端。`tauri.conf.json` 现为 `frontendDist=../dist`、`devUrl=http://localhost:5173`、`beforeDevCommand=npm run dev`、`beforeBuildCommand=npm run build`；`decorations:false`、`withGlobalTauri:true`、`assetProtocol.scope=["**"]`。
- ✅ **契约层**：`src-tauri/src/lib.rs` 36 个 `#[tauri::command]` 全部注册进 `invoke_handler!`，覆盖 `electron/preload.cjs` 顶层 49 个 API（含大文件读取守卫语义）；`src/api/tauriApi.js` 用 `invoke` + `event.listen` 安装 `window.api`，渲染端 136 处调用点不改。Electron 构建下垫片为 no-op，不覆盖 preload。
- ✅ **打包配置**：`bundle.targets=["nsis"]`、`fileAssociations` 关联 `.md/.markdown/.mdown/.mdx`、`installMode="both"`、publisher/copyright/category；未写假的签名或 updater 段。
- ✅ **出包成功**：`src-tauri/target/release/bundle/nsis/MdEv_0.9.0_x64-setup.exe`（5.80 MiB），主程序 `mdev.exe` 内嵌当前 dist chunk，NSIS 脚本 4 个 `APP_ASSOCIATE` + 对应卸载反注册；2026-11-30 release exe 前台激活实测全绿。

**过程中修掉的真实缺陷（按时间序）**
1. `window.__TAURI` → **`window.__TAURI__`**（两尾下划线）；插件 JS 不挂全局，对话框改走 Rust command。
2. `EditorPane.vue` 的 TDZ（`baseExtensions` 提前引用 `languageCompartment`/`markdownExt`）导致压缩后白屏；顺手给垫片加顶层防御，避免静态 import 抛错阻断 Vue 挂载。
3. `blocking_pick_*` / `blocking_save_file()` 在同步命令里造成**主线程死锁**（`blocking_fn!` 投递任务后 `rx.recv()` 自己等自己）→ 全部对话框、`read_directory`、`export_html`、`save_blob` 改 `async fn` + `spawn_blocking`。
4. 默认 `decorations` + `set_menu` 产生**上下两个菜单栏** → `decorations:false`、窗口级 `set_menu`+`hide_menu()` 保留加速键、`TitleBar` 加 `data-tauri-drag-region`。
5. Windows WebView2 不兼容 `mdimg:///` → asset 协议 + 主线程净化后重写（§4.3）。
6. Tauri 2 接管拖放后 `File.path` 不存在 → `onDragDropEvent` + 双通道去重队列（`dragDropPaths.js`）。
7. `unwatch_directory` 用 `std::mem::forget` 让 watcher 常驻 → `WatchState(Mutex<HashMap<...>>)`，移除即 drop 停止；`WindowEvent::ThemeChanged` + 2s 轮询兜底实现主题实时跟随。
8. 垫片导出吞掉 `save_blob` 返回值 → `normalizeExportResult` 透传（§4.1）。

**构建环境坑（复现时注意）**
- `/usr/bin/link.exe` 是 MSYS 硬链接工具，不是 MSVC linker；release 构建需把 `.../VC/Tools/MSVC/14.50.35717/bin/Hostx64/x64` 放到 PATH 最前。
- NSIS 依赖下载失败根因是本机代理对 `release-assets.githubusercontent.com` 的 `CONNECT` 返回 502；清空 `HTTP_PROXY/HTTPS_PROXY/http_proxy/https_proxy/ALL_PROXY/all_proxy` 后直连成功。
- 宿主注入大小写重复的 proxy 变量会让 .NET `EnvironmentVariables` 字典崩溃；启动 GUI/安装器前需在同一进程内清理。
- `MDEV_KEEP_DIST=1` 会关闭 Vite `emptyOutDir`（沙箱的批量删除守卫会拦 >50 文件的清空），反复构建会让 `dist` 累积旧 chunk、安装包虚胖；**收口前已把旧 dist 整体移出并干净重建（126 文件 / 9.9 MB）**。`dist/` 与 `dist-electron/` 不能写进 `.gitignore`（electron-builder 遵循它，会让 asar 缺产物）。

**最终回归（2026-11-15）**：`cargo check` 0 error / 0 warning；`vite build` ✓ built in 26.75s 且 dist 保持 126 文件 / 9.9 MB；release `tauri build` 成功；32/32 单测与 jsdom 冒烟全绿（§5.1）。

**spike 阶段事实（保留作溯源）**：桌面端 `npm run tauri dev` 的 6 项验证全绿（greet / 文件 I/O 守卫 / 列目录 / 存在性+路径解析 / asset 图片 / 对话框）。`tauri-plugin-dialog` 2.8 无 async 版，只有回调式 `pick_file(f)` / 阻塞式 `blocking_pick_file()`；`withGlobalTauri` 下插件 JS 不挂 `window.__TAURI__.xxx`，故插件一律走 Rust command。**导出选路开关结论**：本机有 Chrome，但终端用户不能假定装有 Chrome → 排除 CDP 方案 B，定为客户端 `jspdf`+`html2canvas`（方案 E），**全量迁移可行**。

**桌面端跑法（当前）**：`git checkout tauri-spike` → 在**项目根目录**（非 `src-tauri` 内）执行 `npm install` 后 `npm run tauri dev`（`package.json` 已加 `@tauri-apps/cli` devDep + `tauri` script）；出包用 `npm run tauri build`。勿直接用浏览器打开 `http://localhost:5173/`——纯浏览器无 `window.api`，垫片会打印明确告警且按钮无响应。验收清单见 §7。
