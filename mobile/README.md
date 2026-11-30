# MdEv Mobile

MdEv 的移动端版本：**一套 H5 内核 + 两个原生壳**。H5 负责编辑与预览，原生壳负责 WebView 承载、文件系统与系统能力；两端通过固定的 JSBridge 协议通信。

> 三端对接契约见 [docs/JSBRIDGE.md](./docs/JSBRIDGE.md)，任何方法名/错误码的变更都必须先改契约文档并同步三端。  
> 构建与安装步骤见 [docs/BUILD.md](./docs/BUILD.md)。



---

## 整体架构

```
┌───────────────────────────────────────────────────────────────────┐
│                     H5 内核  mobile/web/                          │
│              Vue 3 + Vite + Pinia + CodeMirror 6                  │
│                                                                   │
│  components/   UI 组件（编辑 / 预览 / 文件树 / 设置）              │
│  core/markdown/  Markdown 解析渲染核心（复用主项目）              │
│  stores/      editorStore（从桌面端精简移植）                     │
│  bridge/      window.MdEvBridge.invoke(method, args) → Promise    │
└───────────────────────────────┬───────────────────────────────────┘
                                │
                 JSBridge：JSON 字符串参数 + callbackId 回调
                                │
                ┌───────────────┴───────────────┐
                ▼                               ▼
┌───────────────────────────────┐ ┌───────────────────────────────┐
│ Android 原生壳  mobile/android/│ │ HarmonyOS 原生壳 mobile/harmony/│
│ Kotlin + android.webkit.WebView│ │ ArkTS + @ohos.web.webview.Web  │
│ addJavascriptInterface 注入   │ │ javaScriptProxy 注入           │
│ SAF 选择器 / MediaStore 导出  │ │ DocumentViewPicker / preferences│
│ 沙箱：filesDir                │ │ 沙箱：context.filesDir         │
└───────────────────────────────┘ └───────────────────────────────┘
```

数据流：

```
用户输入 → CodeMirror 6 → Pinia editorStore
                              ├─ core/markdown/* → 预览 HTML（H5 本地计算）
                              └─ bridge.invoke('writeFile', ...) → 原生沙箱写盘
原生能力（选择器 / 平台信息 / 设置）→ bridge 回调 → H5 Promise → 更新 UI
```

原生侧只做两件事：注入 `window.MdEvBridgeNative.invoke(method, argsJson, callbackId)`，以及回调 `window.__MdEvBridgeCallback(callbackId, resultJson)`。其余逻辑都在 H5。浏览器中没有原生注入时，`bridge` 自动降级为 localStorage / IndexedDB 实现，便于直接在桌面浏览器调试。

---

## 目录结构

```
mobile/
├── README.md                     # 本文件：架构、范围、快速开始
├── docs/
│   ├── JSBRIDGE.md               # 三端唯一对接契约（方法清单 / 错误码 / 安全约束）
│   └── BUILD.md                  # 各端构建、签名、安装与常见问题
├── scripts/
│   ├── sync-web.sh               # POSIX：把 web/dist 同步到两个原生资源目录
│   └── sync-web.bat              # Windows：同上（仅 ASCII 字符）
├── web/                          # H5 内核（Vue 3 + Vite）
│   ├── src/
│   │   ├── bridge/               # JSBridge 封装 + 浏览器 fallback
│   │   ├── components/           # UI 组件
│   │   ├── core/markdown/        # 复用主项目的 Markdown 解析核心
│   │   ├── stores/               # 精简版 editorStore
│   │   └── styles/               # 主题与样式
│   └── dist/                     # npm run build 产物（同步源）
├── android/                      # Kotlin WebView 壳
│   └── app/src/main/
│       ├── assets/               # H5 资源落地目录（file:///android_asset/）
│       ├── java/                 # WebView、Bridge、文件能力实现
│       └── res/                  # 图标与资源
└── harmony/                      # ArkTS Web 壳
    └── entry/src/main/
        ├── ets/                  # Web 组件、Bridge、文件能力实现
        └── resources/rawfile/    # H5 资源落地目录（resource://rawfile/）
```

四份目录由不同 agent 并行维护：`web/`、`android/`、`harmony/` 是三端源码；本目录的 `README.md`、`docs/BUILD.md`、`scripts/` 是构建配置与文档。

---

## 复用策略

1. **`desktop/src/core/markdown/*` 原样复用。** `parser.js`、`parserCore.js`、`highlighter.js`、`preview.worker.js`、`previewClient.js`、`sanitizeChunks.js`、`frontMatter.js`、`editing.js`、`tableFormat.js` 都是纯计算模块，不依赖 Electron 或 `window.api`。H5 侧保持同一份源文件（构建时复制或相对引用），解析、渲染、安全过滤行为与桌面端一致，避免双份实现漂移。
2. **editorStore 精简移植。** 保留标签页、当前文档、项目根节点、文件树与展开状态等核心状态；去掉桌面端专属的 IPC 调用、外部变更监听、文件历史、复杂导出等流程。所有原本走 `window.api.*` 的文件读写，改由 `bridge` 调用 `readFile` / `writeFile` / `listDirectory` 等契约方法。
3. **`window.api` 全部替换为桥接。** 桌面端通过 preload 暴露 `window.api`，移动端改为 `window.MdEvBridge.invoke(method, args)`（Promise，10 秒超时，统一错误码）。例如：
   ```js
   // 桌面端
   await window.api.readFile(path)
   // 移动端
   const r = await window.MdEvBridge.invoke('readFile', { path })
   if (!r.success) throw new Error(r.error)
   ```
4. **样式与组件按触屏重排。** 双栏改为编辑/预览切换，工具栏 compress 到单排，交互以点击为主；Markdown 渲染核心不变。

---

## 功能范围与桌面端差异

移动端定位为「轻量写作 + 本地文档管理」，不是桌面端的逐项移植。首版范围以三端实际源码为准，规划如下：

| 能力    | 桌面端                                                       | 移动端                                                                                 |
| ----- | --------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| 文件访问  | `window.api` + IPC，可访问系统任意路径，`fs.watch` 外部变更检测            | 无任意路径访问；仅应用沙箱（`getDocumentsDir`）与用户通过系统选择器授权的目录/文件；无 `fs.watch`                     |
| 编辑器   | CodeMirror 6，快捷键、搜索替换、代码折叠                                | 同内核，触屏适配；物理键盘快捷键有限                                                                  |
| 预览    | markdown-it + KaTeX + highlight.js + Mermaid + PlantUML   | 同核心；PlantUML 依赖服务端，移动端默认不作为核心能力                                                     |
| 文件管理  | 工程目录树、右键菜单、重命名/删除、文件历史、最近打开                               | 沙箱目录树 + `pickFile` / `pickDirectory` / `createFile` / `listDirectory`；无文件历史与系统级右键菜单 |
| 导出    | PDF / HTML / PNG（Electron printToPDF、html2canvas + jsPDF） | 通过 `exportFile` 导出 Markdown 到下载目录；不提供 PDF/PNG 导出                                    |
| 图片    | 拖拽插入、剪贴板粘贴、本地相对路径图片                                       | 系统选择器/相册选图后复制到沙箱 `assets`，Markdown 引用沙箱路径                                           |
| 设置    | `electron-store` 持久化                                      | `getSettings` / `setSettings`，由原生（SharedPreferences / preferences）持久化               |
| 会话与标签 | 多标签、pin、会话恢复                                              | 保留精简多标签；会话恢复范围限于沙箱内文件                                                               |
| 搜索    | 文件内 + 跨文件全文搜索                                             | 文件内搜索优先；跨文件搜索受沙箱目录规模限制                                                              |

**核心差异一句话**：桌面端是「本地文件系统编辑器」，移动端是「沙箱文档编辑器 + 系统选择器入口」。所有文件路径来自桥接返回值，H5 不自行拼接系统绝对路径。

---

## 快速开始

只需要调试 H5 时，不必安装任何原生 SDK：

```bash
cd mobile/web
npm install
npm run dev
```

打开 Vite 输出的本地地址即可。此时没有原生注入，`MdEvBridge` 走浏览器 fallback（localStorage / IndexedDB），`getPlatform` 返回 `"web"`；文件操作只落在浏览器存储中，不会碰到真实磁盘。

生产构建与资源同步：

```bash
cd mobile/web
npm run build            # 生成 mobile/web/dist/
cd ..
sh scripts/sync-web.sh   # macOS / Linux / Git Bash
# Windows: scripts\sync-web.bat
```

> 同步脚本使用相对路径，可从任意工作目录调用；它会先清空两个原生资源目录中的旧 H5 文件，再复制 `dist/`，并保留目标目录中的 `README.txt`。

---

## 重要：本机构建限制

**本机未安装 Android SDK / DevEco SDK，因此这里只能产出可编译源码，不产出 APK / HAP。**

- `mobile/android/` 与 `mobile/harmony/` 的源码可在当前机器编写、检查和版本管理；
- APK（Android）与 HAP（HarmonyOS）必须在装有 Android Studio（SDK 35）或 DevEco Studio（API 12）的机器上构建；
- 具体环境要求、构建命令、签名与安装方式见 [docs/BUILD.md](./docs/BUILD.md)。

---

## 相关文档

- [docs/JSBRIDGE.md](./docs/JSBRIDGE.md) — JSBridge 契约（方法清单、错误码、安全约束）
- [docs/BUILD.md](./docs/BUILD.md) — 构建、签名、安装与常见问题
- [../README.md](../README.md) — 桌面端主项目说明
