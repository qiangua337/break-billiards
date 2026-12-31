# Windows 社区版

在 Windows 10 或 11 x64 上使用 PowerShell 7.2 或更新版本。准备 .NET Framework 4.8、[Node.js 24](https://nodejs.org/) 及 [WebView2 Evergreen 运行时](https://developer.microsoft.com/microsoft-edge/webview2/)。游戏启动时从系统 PATH 查找 Node.js，运行游戏的电脑也需要安装它。

## 构建

在仓库根目录运行以下命令。也可从 [Microsoft.Web.WebView2 1.0.4443.33](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.4443.33) 下载原始 NuGet 包，将其路径传给 `-WebViewArchive`。脚本会检查包的 SHA-256，只提取需要的 DLL 和许可证。

```powershell
npm ci
$sdk = Join-Path $env:TEMP 'microsoft.web.webview2.1.0.4443.33.nupkg'
Invoke-WebRequest -Uri 'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.4443.33/microsoft.web.webview2.1.0.4443.33.nupkg' -OutFile $sdk
./desktop/build.ps1 -WebViewArchive $sdk -Verify
./desktop/out/Break/Break.exe
```

自测使用临时回环端口，不启动图形界面。正常启动使用 18789 端口并允许局域网好友访问，端口被占用时改用临时端口。战绩跟随 WebView2 配置目录 `%LOCALAPPDATA%\BreakBilliardsCommunity\WebView` 和网页端口。正式版与社区版存档相互独立。跨版本迁移请用游戏内的导出和导入。

分发时保留 `out/Break` 整个目录及许可文件。默认构建不含公网中继。如需从 Windows 直接发起临时异地邀请，可自行下载 [Cloudflare 官方 Windows x64 客户端](https://github.com/cloudflare/cloudflared/releases)，放在 `out/Break/data/cloudflared.exe`，再从房间内手动开启。不要公开转发带房间凭据的邀请。

## 可选的安卓扫码工具

```powershell
./desktop/wifi/build.ps1 -Verify
```

自测使用内存样例，不需要 APK。二维码校验需要 Node.js 依赖 `qrcode`、`jsqr`、`sharp`。如未安装，可按需安装后测试。只编译可省略 `-Verify`。

把自己构建的安卓包复制为 `desktop/out/Wifi/BREAK-1.9-Android.apk`。打开同目录的 `AndroidDownload.exe`，手机连接同一局域网后扫码。该工具通过本地 HTTP 分享单个安装包，关闭窗口或满 30 分钟后停止。
