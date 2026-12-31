# BREAK 台球 iOS 客户端

这个 Swift 工程用 WKWebView 加载球房，支持横屏、复制邀请和系统分享。它需要联网加载网页，不包含服务器、开发者签名或可直接安装的 IPA。

## 配置球房

默认连接[公开球房](https://break-pool-club-17.guaqian6.chatgpt.site/)。如需运行自己部署的版本，在 [BREAK/Info.plist](BREAK/Info.plist) 修改 `BREAKSiteURL`，例如 `https://pool.example.org/`，然后重新构建。请填写 HTTPS 根网址，使用默认端口，不附加账号、路径、查询参数或邀请信息。

游戏网页与好友房 API 应位于同一站点。双方使用同一部署才能用邀请链接加入对局。网页跳转和原生分享均只接受配置的球房域名。

## 构建

1. 在装有 Xcode 的 Mac 上打开 `BREAK.xcodeproj`，选择共享方案 `BREAK`。
2. 选择 iOS 16 或更新版本的 iPhone 或 iPad 模拟器，按 ⌘R 启动。
3. 如需在实体设备上运行，在目标的 **Signing & Capabilities** 中选择自己的开发团队，替换示例 Bundle Identifier 并启用自动签名。签名材料请保存在仓库之外。

## 验证

横屏打开「好友对战」，创建房间，用「分享给好友」或「复制邀请链接」传递完整网址。在另一设备上打开链接或粘贴到「加入房间」，确认双方比分和回合一致。不要把含 `#pair=` 的真实邀请贴到公开问题中。

本机战绩由 WKWebView 持久化保存，与 Safari 及主屏幕网页版分开。重装、切换站点或更换设备前，请在游戏的战绩页备份。
