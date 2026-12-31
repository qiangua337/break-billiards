# BREAK 台球

一款无广告的横屏台球游戏。可以和朋友分享房间，也可以离线打 AI。支持中式八球、美式九球和六红斯诺克。

[在线开局](https://break-pool-club-17.guaqian6.chatgpt.site/) · [安卓下载和 iPhone 安装](https://break-pool-club-17.guaqian6.chatgpt.site/download.html) · [MIT 许可](LICENSE)

![手机横屏实测，左侧拉杆和右侧微调，中间显示单机训练的参考球路](docs/images/table.png)

## 先打一局

- 点一颗球瞄准球心，或点台布选择方向。在台布上滑动可以继续转杆。
- 左手下拉蓄力，右手可以同时微调角度。松开左手出杆。把力度推回起点或向旁边滑出，看到“松手取消”后再放手。
- 单机开球后长按目标球，点金圈选择袋口，试试按参考力度击球。残局选袋会计为使用辅助。好友局没有选袋辅助。
- 电脑上可用左右方向键微调，按住 Shift 精调。上下键设置力度，空格出杆，R 回放，单机按 H 查看建议。

| 好友对战 | 单机残局 |
| --- | --- |
| ![好友联机和计分](docs/images/friends.png) | ![残局结算与回看](docs/images/score.png) |

好友可以用不同系统的手机。在公开球房选择「好友对战」创建房间，分享**完整邀请链接**或点「复制口令」，由朋友粘贴进「加入房间」。两种邀请都只发给受邀者。链接的 `#pair` 部分是入房凭据，别删掉，也不要贴进公开 Issue。点「暂离」可以保留席位，在原设备和原浏览器从最近 3 间球房返回。选择「结束双方对局」会关闭房间，连续 24 小时没有操作也会过期。

## 自由练球

打开「单机 AI」→「自由练球」，可选直线、薄切、走位、借球和整架开球。每杆都可以拖动白球，球停稳后可点「重打」还原上一杆。计分牌显示进球和出杆次数，清台后记录本机最少杆数。练球不覆盖标准赛和残局进度。

![自由练球与球位预览](docs/images/practice.png)

## 从源码运行

需要 Node.js 24 LTS 和 npm。以下命令在仓库根目录执行。

```sh
git clone https://github.com/qiangua337/break-billiards.git
cd break-billiards
npm ci
npm start
```

打开 [本机球房](http://127.0.0.1:8787/)。`npm ci` 会执行 `prepare`，从 npm 依赖生成二维码模块。默认只监听本机。要和同一局域网内的朋友玩，停止服务器再用以下命令启动。

```powershell
# Windows PowerShell
$env:HOST = "0.0.0.0"
npm start
```

```sh
# macOS 或 Linux
HOST=0.0.0.0 npm start
```

房主仍从本机地址进入，再分享页面中的局域网地址或二维码。局域网模式使用 WebSocket，由房主电脑统一判定。异地对战可以使用上方在线入口，或[自行部署好友房](cloud/README.md)。

## 构建和测试

```sh
npm test
npm run build:mobile
npm run preview:mobile
```

- `npm test` 覆盖球路、玩法、AI、手机手势、回放、战绩和房间并发等。未安装可选 Windows 中继组件时，相关的一个测试会跳过。
- `npm run build:mobile` 生成 PWA 静态资源 `direct18/static/`、安卓内嵌网页 `direct18/offline.html`、单文件客户端 `mobile/offline.html`，以及局域网邀请页的压缩资源。自行构建安卓时请先设置 `MOBILE_ROOT`。
- `npm run preview:mobile` 在 [127.0.0.1:8788](http://127.0.0.1:8788/) 提供 PWA 和临时 SQLite 房间服务。用两个不同的浏览器或不同浏览器配置文件测试，避免两边共享同一个座位。重启预览服务会清空临时房间。

| 平台 | 构建入口 |
| --- | --- |
| Android | [WebView 社区版](android/README.md)，独立包名，使用自己的签名 |
| iPhone | Safari 打开游戏，点「共享」→「添加到主屏幕」。另附 [Xcode 工程](ios/README.md)，需在 Mac 上配置签名 |
| Windows | [WebView2 客户端和局域网安装工具](desktop/README.md) |
| Web | [静态资源、Worker 和 D1 部署](cloud/README.md) |

## 代码结构

| 路径 | 内容 |
| --- | --- |
| `app/shared/` | 120 Hz 固定步长物理引擎、三种玩法和胜负判定 |
| `app/assets/` | 触控、瞄准、AI 规划、程序化音效、进袋特效、战绩和回放 |
| `app/server.mjs` | 本机及局域网球房 |
| `cloud/`、`mobile/room.js` | 公开邀请房接口、数据库迁移和权威对局状态 |
| `pwa/`、`mobile/bundle.mjs` | 主屏幕安装、离线缓存和移动端构建 |
| `tests/` | 自动化回归测试，云端接口测试另见 `cloud/quick.test.mjs` |

## 数据和反馈

公开版战绩保存在本机，换机、换浏览器或清理应用数据前，请到「对战记录」导出 JSON 备份。新设备可在同一菜单导入。请不要公开自己的备份、座位凭据或签名文件。

欢迎提 Issue。请提供玩法、设备、操作步骤和预期结果。涉及联机时请说明房主和客人的操作顺序，并隐藏邀请链接、房间号和昵称。

原创代码采用 [MIT](LICENSE)，字体及其他组件见[第三方许可](THIRD_PARTY_NOTICES.md)。
