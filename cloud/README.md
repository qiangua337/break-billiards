# 自行部署好友房

同一个 HTTPS 域名提供网页和 `POST /api/quick`。网页根据当前域名生成邀请。移动端壳使用构建时提供的域名，支持玩家在内置大厅粘贴邀请。

## 本地验证

在仓库根目录执行 `npm ci`、`npm run build:mobile`、`npm run preview:mobile`，访问 http://127.0.0.1:8788/ 。这套预览服务复用 Worker 路由和实际的对局处理器，用内存 SQLite 模拟 D1。两个测试玩家需要独立的浏览器存储。

## Cloudflare Worker 与 D1

1. 安装并登录自己的 Wrangler CLI，创建一个 D1 数据库。默认示例名为 `break-billiards`。
2. 将根目录的 `wrangler.example.toml` 复制为 `wrangler.toml`，填入自己的 Worker 名称、数据库名和数据库 ID。保留 `DB`、`ASSETS` 绑定。不要将凭据写进源码。
3. 在仓库根目录运行以下命令。先检查所选账户和数据库。迁移文件位于 `cloud/migrations`。

```sh
npm ci
npm run build:mobile
wrangler d1 migrations apply break-billiards --remote
wrangler deploy
```

4. 用新的 HTTPS 域名打开安装页 `/download.html`，分别验证两个浏览器进房、轮流击球、刷新恢复和退出。使用持久化缓存时，需要保留静态资源的内容及 MIME 类型。

要提供自己的安卓下载，先按照 [Android 构建说明](../android/README.md) 将 `MOBILE_ROOT` 设为自己的 HTTPS 根地址并构建 APK。再设置 `MOBILE_APK` 指向自己的已签名文件，重新执行 `npm run build:mobile` 后部署。未指定文件时安装页默认引导使用浏览器。发布前检查 `direct18/static/` 中的全部文件，勿混入旧包。

## 数据边界

- 每台设备首次连接时创建随机座位凭据，保存在该浏览器。房主另有一份用于邀请的随机值。服务端只保存座位凭据的摘要。
- 表 `break_pair17` 保存进行中的球房快照和版本。击球、摆球和重开都需要匹配当前序号，状态落库时使用版本号做并发检查。
- 房间 24 小时未活动后不再接受进入，过期行在创建其他房间时分批清理。主动退出会关闭房间。
- 长期个人战绩在客户端。部署新站不会把之前域名的浏览器存储带过来。
- 此示例没有账号注册或付费功能。公网运行请按访问量配置额度和请求限速，避免记录带有座位凭据的请求正文。
