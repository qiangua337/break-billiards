# Android 社区版

这是横屏 WebView 客户端，最低支持 Android 8.0（API 26）。应用默认从 APK 内置的单文件网页启动，离线可与 AI 对战。好友联机使用构建时指定的 HTTPS 球房。应用只声明网络权限，战绩的导入和导出均由系统文件选择器完成。

社区版包名为 `club.breakgame.billiards.community`。它可与原版共存，二者分别保存战绩。需要迁移时，在旧版「对战记录」中导出 JSON，再到新版导入。不要把战绩文件放进仓库。

## 本地构建

需要 Windows x64、PowerShell 7.2 或更新版本，以及根目录说明中的 Node.js 和 npm。首次编译时，`tools.ps1` 使用 `curl.exe` 下载 Microsoft OpenJDK 17、Android SDK Platform 36 和 Build Tools 36，用 SHA-256 核对各压缩包，再通过 `tar.exe` 解包到本目录。不需要全局配置 JDK 或 SDK。使用 Android SDK 前请阅读并接受适用的 [Android SDK 许可](https://developer.android.com/studio/terms)。

从仓库根目录执行以下命令。把示例域名替换为自己的 HTTPS 球房根地址，网页与 APK 需要使用同一地址。仅编译和测试离线 AI 时，可以保留示例地址，联机则需要真实服务。

```powershell
npm ci
$env:MOBILE_ROOT = 'https://your-site.example'
npm run build:mobile
./android/build.ps1 -Check
./android/build.ps1
```

`-Check` 仅检查地址和输入文件，不下载工具、不生成密钥。默认输入为 `direct18/offline.html` 和 `app/assets/icon512.png`，可通过 `-FallbackHtml` 指定另一份完整离线网页。可以用 `-Url` 显式传入与 `MOBILE_ROOT` 相同的 HTTPS 根地址，不接受路径、账号、查询参数或片段。

默认输出为 `android/build/BREAK-community-1.9.0-debug.apk`。脚本检查签名、对齐、包名、横屏方向、权限和内置网页的哈希，并打印 APK 的 SHA-256。

## 签名与发布

第一次普通构建会在 `android/.local/` 生成仅用于本地测试的签名身份。密码以 Windows 当前用户的 DPAPI 保护。以后在同一工作副本构建会复用这份身份。若要覆盖安装，请保留该目录，不要将其提交或发送给其他人。其他工作副本生成的签名不同，安装前应先导出已有战绩。

正式分发时可只生成已对齐的未签名 APK。此路径不生成也不访问本地测试密钥。

```powershell
./android/build.ps1 -Unsigned -VersionName 1.9.0 -VersionCode 8
```

输出为 `android/build/BREAK-community-1.9.0-unsigned.apk`。请在自己的发布环境使用 [apksigner](https://developer.android.com/tools/apksigner) 签名并验证，再分发给用户。发布新版本时沿用自己的发布签名并递增 `VersionCode`。构建目录、工具、下载缓存和本地密钥均已加入本目录的忽略规则。
