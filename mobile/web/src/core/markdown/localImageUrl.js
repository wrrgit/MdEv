// 本地图片 URL 的运行时适配层（tauri-spike 同名文件的移动端移植版）。
//
// 移动端：parserCore 仍生成 `mdimg:///<abs>`。JSBridge 契约 v1.0（mobile/docs/JSBRIDGE.md）
// 没有图片读取或 convertFileSrc 能力，WebView 又只允许加载本地打包资源，绝对路径无法
// 直接转成可加载 URL。因此这里保留 `mdimg:///`，**需要原生侧拦截 mdimg scheme 读盘返回**；
// 不扩展 JSBRIDGE.md、不新增方法名，待契约补齐图片能力后再启用到 asset URL 的重写。
//
// 架构约束：parserCore.js 运行在 Web Worker（无 window），无法在生成 URL 时判断运行时。
// 所以 Worker 一律先产出 `mdimg:///`，由主线程 parseMarkdown() 在 DOMPurify 净化之后
// 调用 rewriteLocalImageUrls()（见 parser.js）；移动端当前为 no-op。

const MDIMG_RE = /^mdimg:\/\/\//i
const ASSET_HOST_RE = /^(?:https?:\/\/asset\.localhost|asset:\/\/localhost)\//i

/**
 * 是否运行在注入了 MdEvBridge 的移动端 WebView 中
 *（Worker / 纯浏览器 / Electron / Tauri 均为 false）。
 * 保留 isTauriRuntime 名称以兼容 tauri 版的调用点，判定逻辑已改为识别 window.MdEvBridge。
 */
export function isTauriRuntime() {
  return typeof window !== 'undefined' && !!window.MdEvBridge
}

/**
 * 把绝对文件路径转换成当前运行时可加载的本地图片 URL。
 * @param {string} filePath 绝对路径（可含反斜杠）
 */
export function toLocalImageUrl(filePath) {
  const path = String(filePath || '')
  // 移动端无图片读取契约，也没有 convertFileSrc；绝对文件路径无法转成
  // WebView 可加载的 asset URL。统一保留 mdimg:///，由原生侧拦截该 scheme。
  // 不要在 JSBRIDGE.md 之外自行扩展方法名；契约补齐后再在此处接入转换。
  return 'mdimg:///' + path.replace(/\\/g, '/').replace(/^\/+/, '')
}

/** 判断 URL 是否指向本地文件（mdimg 或历史 asset 协议） */
export function isLocalImageUrl(url) {
  const s = String(url || '')
  return MDIMG_RE.test(s) || ASSET_HOST_RE.test(s)
}

/** 从本地图片 URL 还原绝对路径，供 openPath / openLocalFile 使用 */
export function fromLocalImageUrl(url) {
  const s = String(url || '')
  if (MDIMG_RE.test(s)) {
    // 与 Electron 原有实现保持一致（parserCore 未编码路径，decode 是历史兼容行为）
    try {
      return decodeURIComponent(s.replace(/^mdimg:\/\/\/?/i, '')).replace(/^\//, '')
    } catch {
      return s.replace(/^mdimg:\/\/\/?/i, '').replace(/^\//, '')
    }
  }
  const rest = s.replace(ASSET_HOST_RE, '')
  try {
    return decodeURIComponent(rest)
  } catch {
    return rest
  }
}

/**
 * 重写净化后 HTML 中的 `mdimg:///` URL。
 *
 * 移动端当前为 no-op：JSBridge 契约没有图片读取能力，无法生成 WebView 可直接加载的
 * 本地 URL。保留 `mdimg:///` 由原生 WebView 拦截该 scheme 读盘返回；禁止在此引入
 * 契约外的方法名（见 mobile/docs/JSBRIDGE.md）。
 *
 * @param {string} html 净化后的 HTML
 */
export function rewriteLocalImageUrls(html) {
  return html
}
