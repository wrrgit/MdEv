# MdEv Mobile 构建指南

## 0. 本机限制（先读）

**当前机器未安装 Android SDK / DevEco SDK。** 本仓库只能保证产出**可编译源码**，不能在本机产出 APK / HAP。

| 产物 | 能否在本机产出 | 需要什么 |
|---|---|---|
| `mobile/web/dist/`（H5） | ✅ 可以 | Node.js ≥ 18 |
| Android APK | ❌ 不可以 | 装有 Android SDK 35 的机器 |
| HarmonyOS HAP | ❌ 不可以 | 装有 DevEco Studio / HarmonyOS SDK API 12 的机器 |

下文是**在具备相应 SDK 的机器上**的完整构建流程。

---

## 1. 环境要求

| 端 | 要求 |
|---|---|
| H5 | Node.js ≥ 18（推荐 20 LTS）、npm ≥ 9 |
| Android | Android Studio（含 Android SDK 35）、JDK 17、Gradle Wrapper（仓库内 `gradlew`）；首次构建需联网拉依赖 |
| HarmonyOS | DevEco Studio（支持 HarmonyOS NEXT / API 12）、HarmonyOS SDK API 12；调试 HAP 需登录华为开发者账号 |
| 通用 | 建议工程路径与系统用户名均为纯 ASCII（见 §6「中文路径」） |

三端源码分别位于 `mobile/web/`、`mobile/android/`、`mobile/harmony/`。JSBridge 方法名与错误码以 [JSBRIDGE.md](./JSBRIDGE.md) 为准，构建不会生成或改写契约内容。

---

## 2. 完整构建步骤

所有命令中的路径均相对仓库根目录 `I:/github/MdEv`（下称「仓库根」）。

### 2.1 构建 H5

```bash
cd mobile/web
npm install
npm run build
```

产物：`mobile/web/dist/`，入口应为 `dist/index.html`。

> Vite 的 `base` 必须配置为相对路径（`base: './'`），确保资源能在 `file:///android_asset/` 与 `resource://rawfile/` 下加载。

### 2.2 同步 dist 到两端资源目录

```bash
# 在仓库根执行；脚本自身会定位到 mobile/，可从任意目录调用
sh mobile/scripts/sync-web.sh          # macOS / Linux / Git Bash
# Windows CMD / PowerShell:
mobile\scripts\sync-web.bat
```

同步目标：

| 平台 | 目标目录 | WebView 加载地址 |
|---|---|---|
| Android | `mobile/android/app/src/main/assets/` | `file:///android_asset/index.html` |
| HarmonyOS | `mobile/harmony/entry/src/main/resources/rawfile/` | `resource://rawfile/index.html` |

脚本行为：

1. 检查 `mobile/web/dist/` 是否存在，不存在则报错退出并提示先执行 `npm run build`；
2. 清空目标目录中的旧 H5 文件（含子目录），**保留 `README.txt`**；
3. 复制 `dist/` 全部内容到目标目录（含隐藏文件）；
4. 逐目录输出 `Synced: ...`。

每次改完 H5 并重新 `npm run build` 后，都要重新执行同步，再构建原生包。

### 2.3 构建 Android APK

在装有 Android SDK 的机器上：

```bash
cd mobile/android
./gradlew assembleDebug        # macOS / Linux / Git Bash
# Windows: gradlew.bat assembleDebug
```

产物：

```
mobile/android/app/build/outputs/apk/debug/app-debug.apk
```

安装到设备：

```bash
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

构建前确认：

- `local.properties` 中的 `sdk.dir` 指向本机 Android SDK，或已设置 `ANDROID_HOME` / `ANDROID_SDK_ROOT`；
- `compileSdk` / `targetSdk` 为 35，`minSdk` 与 Kotlin 插件版本与源码保持一致；
- `app/src/main/assets/` 中已存在 `index.html`（即 §2.2 已执行）。

### 2.4 构建 HarmonyOS HAP

在装有 DevEco Studio（API 12）的机器上：

1. 用 DevEco Studio 打开 `mobile/harmony/`；
2. 首次打开时等待依赖同步完成（Signing Configs 需要登录华为开发者账号并自动生成调试证书与 profile）；
3. 菜单选择 **Build → Build Hap(s)/APP(s) → Build Hap(s)**；
4. 或直接连接设备后点击 **Run**，DevEco 会构建并安装。

产物（典型路径，具体以 DevEco 版本为准）：

```
mobile/harmony/entry/build/default/outputs/default/entry-default-signed.hap
```

命令行安装（需配置 `hdc`）：

```bash
hdc install entry-default-signed.hap
```

构建前确认：

- `entry/src/main/resources/rawfile/` 中已存在 `index.html`；
- SDK 版本为 API 12，Web 组件与文件选择器接口与之匹配。

---

## 3. 签名与安装

### Android

- **Debug 包**：Gradle 默认使用 `~/.android/debug.keystore` 自动签名，无需额外配置。
- **Release 包**：需要在 `app/build.gradle` 中配置 `signingConfigs`（keystore 路径、storePassword、keyAlias、keyPassword），再执行 `./gradlew assembleRelease`。密钥文件不要提交到仓库。
- 安装：`adb install -r <apk>`；覆盖安装须保持签名一致。
- 仅调试 WebView 时可用 `adb shell run-as <包名>` 查看应用沙箱文件。

### HarmonyOS

- **Debug HAP**：DevEco Studio 登录后自动生成调试证书与调试 profile，产物已签名，可直接安装。
- **Release HAP**：需在 AppGallery Connect 创建应用、申请发布证书与 profile，在 DevEco 的 **File → Project Structure → Signing Configs** 中配置后构建。
- 安装：`hdc install <hap>` 或 DevEco 的 Run/Debug。覆盖安装需与应用签名一致。

---

## 4. 验证清单

打包前逐项确认，可避免大部分「白屏 / 桥接不通」问题：

- [ ] `mobile/web/dist/index.html` 存在；
- [ ] H5 构建使用相对 `base`；
- [ ] 已运行同步脚本，两端资源目录均有 `index.html` 且 `README.txt` 仍在；
- [ ] Android WebView 开启 JavaScript，并注入 `MdEvBridgeNative`；
- [ ] HarmonyOS Web 组件注入 `javaScriptProxy`，对象名一致；
- [ ] 原生回调调用 `window.__MdEvBridgeCallback(callbackId, resultJson)`，且仅一次、在主线程；
- [ ] H5 调用 `getPlatform` 能返回 `"android"` / `"harmony"`（浏览器 fallback 返回 `"web"`）。

---

## 5. 常见问题

### WebView 白屏

1. 确认 H5 已构建且已同步资源：`assets/index.html` / `rawfile/index.html` 是否存在；
2. 检查 Vite `base` 是否为 `'./'`，绝对 `/assets/...` 路径在原生资源协议下无法加载；
3. Android 检查 `file:///android_asset/index.html` 是否能加载、JS 是否启用；HarmonyOS 检查 `resource://rawfile/index.html`；
4. 用 `adb logcat` / DevEco 日志查看 WebView 与 JS 控制台错误；
5. 若页面加载但样式丢失，多为资源路径大小写不匹配（Linux/ArkTS 资源路径区分大小写）。

### JSBridge 不响应

1. 注入对象名必须严格为 `MdEvBridgeNative`，方法名大小写敏感，一律以 [JSBRIDGE.md](./JSBRIDGE.md) 为准；
2. 回调必须是 `window.__MdEvBridgeCallback(callbackId, resultJson)`，`callbackId` 原样回传，`resultJson` 是 **JSON 字符串**而非对象；
3. 回调必须且仅调用一次，且在主线程执行；耗时操作完成后切回主线程回调；
4. H5 侧 10 秒超时会返回 `{ success: false, error: 'bridge_timeout' }`，看到此码说明原生未回调；
5. 浏览器调试时没有原生注入，走 localStorage / IndexedDB fallback，不会调用原生方法；先用 `getPlatform` 判断环境。

### 文件权限

- Android：访问下载目录/外部存储需申请运行时权限；SAF 选中的 URI 必须调用 `takePersistableUriPermission` 并持久化，否则重启后失效；
- HarmonyOS：按需申请 `ohos.permission.READ_MEDIA` / `WRITE_MEDIA`，选择的文件复制到沙箱后再交给 H5；
- 越界路径（含 `..`）会被原生拒绝并返回 `invalid_path`；`permission_denied` 表示权限未授予；
- 用户在选择器中取消是正常结果：`{ success: true, data: null }`，不要当作异常处理。

### 中文路径

- 部分原生工具链与命令行对中文路径处理不稳定，建议把仓库放到纯 ASCII 路径（如 `I:/github/MdEv`）；
- 保持源码文件为 UTF-8；Windows 下 `gradlew.bat` / `hvigorw.bat` 输出中文乱码时，先把终端切到 UTF-8（`chcp 65001`）；
- `mobile/scripts/sync-web.bat` 刻意只用 ASCII 字符，避免 Windows 批处理编码问题；不要在其中写入中文注释或提示。

---

## 6. 相关文档

- [README.md](../README.md) — 移动端架构、复用策略与快速开始
- [JSBRIDGE.md](./JSBRIDGE.md) — 方法清单、错误码与安全约束
