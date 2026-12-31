# 第三方许可和资源

本项目的原创代码按 [MIT](LICENSE) 发布。下列组件保留各自的许可及版权声明。重新分发时请保留适用的声明。

| 组件 | 用途 | 许可文件 |
| --- | --- | --- |
| [ws](https://github.com/websockets/ws) | Node.js 对局连接 | [MIT](licenses/ws-LICENSE.txt) |
| [qrcode](https://github.com/soldair/node-qrcode) | 邀请二维码 | [MIT](licenses/qrcode-LICENSE.txt) |
| [dijkstrajs](https://github.com/tcort/dijkstrajs) | QR 编码路径 | [MIT](licenses/dijkstrajs-LICENSE.md) |
| [Archivo Black](https://github.com/Omnibus-Type/ArchivoBlack) | 拉丁字母字体 | [SIL OFL 1.1](app/assets/archivo-LICENSE.txt) |
| [Barlow Condensed](https://github.com/jpt/barlow) | 数字和角度显示 | [SIL OFL 1.1](app/assets/barlow-LICENSE.txt) |

`scripts/qr.mjs` 通过 esbuild 从锁定的 npm 依赖生成二维码模块。其他构建和测试工具的版本可在 `package-lock.json` 中核对。仓库不含 Node.js、cloudflared、WebView2 SDK、Android SDK 及相应工具链的可执行文件。附有 [Node.js 许可](licenses/Node.js-LICENSE.txt) 和 [cloudflared 许可](licenses/cloudflared-LICENSE.txt) 供可选的桌面分发参考。实际分发须核对所用版本及随包许可。

球房插画、图标和截图随项目展示，第三方字体及其名称按原许可处理。分支发布时请使用自己的应用标识和服务地址，避免混淆正式站与自行部署的版本。
