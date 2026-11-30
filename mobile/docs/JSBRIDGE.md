# MdEv Mobile JSBridge 契约 v1.0

三端唯一对接协议。**Android / HarmonyOS 原生只实现一个注入方法 + 一个回调；H5 侧统一封装为 Promise API。** 任何端不得自行扩展方法名，扩展需先改本文档并同步三端。

---

## 1. 通道约定

### 原生 → H5 注入

原生向 WebView 注入对象，名称固定为 `MdEvBridgeNative`：

```js
window.MdEvBridgeNative.invoke(method: string, argsJson: string, callbackId: string): void
```

- `method`：下表方法名，大小写敏感
- `argsJson`：JSON 字符串；无参数时传 `"{}"`
- `callbackId`：原生原样回传的字符串 ID

### 原生 → H5 回调

原生执行完成后调用：

```js
window.__MdEvBridgeCallback(callbackId: string, resultJson: string): void
```

- `resultJson` 为 JSON 字符串，结构固定：

```ts
type BridgeResult<T = any> = {
  success: boolean
  data?: T
  error?: string   // 失败时的错误码，见 §4
}
```

- 回调必须**且仅调用一次**；即使失败也要回调
- 回调必须在主线程执行；耗时操作在原生子线程完成后切回主线程回调

### H5 → 业务代码

H5 适配层（`mobile/web/src/bridge/index.js`）暴露：

```ts
window.MdEvBridge.invoke<T>(method: string, args?: object): Promise<BridgeResult<T>>
```

- 超时 10 秒，超时返回 `{ success: false, error: 'bridge_timeout' }`
- 浏览器调试环境（无原生注入）走 localStorage / IndexedDB fallback，行为与原生一致

---

## 2. 方法清单

### 2.1 `getPlatform`

- args: `{}`
- data: `"android" | "harmony" | "web"`
- 说明：H5 据此切换平台相关 UI 文案

### 2.2 `getDocumentsDir`

- args: `{}`
- data: `{ path: string, name: string }`
- 说明：应用私有文档根目录，不存在时由原生创建。H5 启动时调用，作为默认工作区

### 2.3 `readFile`

- args: `{ path: string }`
- data: `{ content: string, name: string, size: number }`
- 说明：仅 UTF-8 文本；二进制文件返回 `unsupported_type`

### 2.4 `writeFile`

- args: `{ path: string, content: string }`
- data: `{ path: string, size: number }`
- 说明：覆盖写；父目录不存在时原生创建；写失败不得产生半截文件（先写临时文件再原子替换）

### 2.5 `createFile`

- args: `{ parentPath: string, name: string, content?: string }`
- data: `{ path: string, name: string }`
- 说明：同名文件存在时返回 `already_exists`

### 2.6 `pickFile`

- args: `{ extensions?: string[] }`（如 `["md","markdown","txt"]`，空数组表示不限）
- data: `{ path: string, name: string, content: string } | null`
- 说明：
  - 用户取消时 `success: true, data: null`
  - Android 用 SAF（`ACTION_OPEN_DOCUMENT`），须 `takePersistableUriPermission` 并把 URI 持久化到可复用路径
  - HarmonyOS 用 `@ohos.file.picker.DocumentViewPicker`，选中的文件复制到应用沙箱后返回沙箱路径

### 2.7 `pickDirectory`

- args: `{}`
- data: `{ path: string, name: string } | null`
- 说明：用户取消时 `success: true, data: null`；Android 用 `ACTION_OPEN_DOCUMENT_TREE`

### 2.8 `listDirectory`

- args: `{ path: string }`
- data: `{ entries: FileEntry[] }`

```ts
type FileEntry = {
  name: string
  path: string
  isDirectory: boolean
  size: number        // 目录为 0
  modified: number    // 毫秒时间戳
}
```

- 排序：目录在前、文件在后，各自按名称升序
- 过滤：隐藏文件（`.` 开头）不返回；Markdown 相关文件优先由 H5 侧过滤

### 2.9 `getSettings`

- args: `{}`
- data: `Settings`（H5 定义的 JSON 对象，原生原样存取，不解释字段）

### 2.10 `setSettings`

- args: `{ settings: object }`
- data: `{ success: true }`

### 2.11 `exportFile`

- args: `{ name: string, content: string, mime?: string }`（mime 默认 `text/markdown`）
- data: `{ path: string }`
- 说明：写入应用公开下载目录；Android 用 `MediaStore.Downloads`，HarmonyOS 用 `@ohos.file.picker` 保存选择器

### 2.12 `showToast`

- args: `{ message: string }`
- data: `{}`

### 2.13 `openExternal`

- args: `{ url: string }`
- data: `{}`
- 说明：仅允许 `http/https`，其他协议返回 `invalid_url`

---

## 3. H5 侧最小调用示例

```js
const r = await window.MdEvBridge.invoke('readFile', { path: '/docs/a.md' })
if (!r.success) return showError(r.error)
console.log(r.data.content)
```

---

## 4. 错误码

| code | 含义 |
|---|---|
| `permission_denied` | 权限被拒绝或未授予 |
| `file_not_found` | 文件/目录不存在 |
| `already_exists` | 目标文件已存在 |
| `invalid_path` | 路径非法或越权 |
| `invalid_url` | URL 协议不允许 |
| `unsupported_type` | 不支持的文件类型 |
| `cancelled` | 用户取消（仅选择器类方法） |
| `io_error` | 底层读写异常 |
| `unsupported_method` | 未知方法名 |
| `bridge_timeout` | H5 侧超时（原生不会返回此码） |

**约定：用户取消不是异常。** 选择器类方法用 `success: true, data: null` 表示取消；`cancelled` 仅用于原生内部主动中断场景。

---

## 5. 安全约束

1. WebView **只允许加载本地打包资源**（Android `file:///android_asset/...`、HarmonyOS `resource://rawfile/...`），禁止远程 URL。
2. 注入对象 `MdEvBridgeNative` 仅对本地页面可用；不得对任意网页启用。
3. 文件读写限定在应用沙箱目录，或用户通过系统选择器明确授权的目录/URI。
4. 原生对 `path` 做规范化校验，拒绝 `..` 路径穿越。
5. `invoke` 参数用 JSON 字符串传递，原生解析失败时返回 `{ success: false, error: 'invalid_path' }`。

---

## 6. 平台实现对照

| 能力 | Android | HarmonyOS |
|---|---|---|
| WebView | `android.webkit.WebView` + `addJavascriptInterface` | `@ohos.web.webview.Web` + `javaScriptProxy` |
| 文件选择 | SAF `ACTION_OPEN_DOCUMENT` / `ACTION_OPEN_DOCUMENT_TREE` | `picker.DocumentViewPicker` / `DirectoryViewPicker` |
| 沙箱读写 | `Context.filesDir` / `getExternalFilesDir` | `context.filesDir` / `context.cacheDir` |
| 设置持久化 | `SharedPreferences` | `@ohos.data.preferences` |
| 导出到下载 | `MediaStore.Downloads` | `picker.DocumentViewPicker` (save mode) |
| Toast | `Toast.makeText` | `promptAction.showToast` |
| 权限 | `READ/WRITE_EXTERNAL_STORAGE`（按需） | `ohos.permission.READ/WRITE_MEDIA`（按需） |
