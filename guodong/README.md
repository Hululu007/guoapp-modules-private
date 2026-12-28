# 果洞短剧

小果影视（guoapp）站源模块，接口第 1 版。

- 内容：耽美短剧、双男主短剧、AI 漫剧；站点 https://jellyhollow.com/
- 功能：分类浏览、分页、搜索、详情、播放、**账号登录 / 自动建号**
- 限制级：是（站点内容全部 18+，播放前需要年龄验证）

## 安装

在应用「模块」页从 zip 安装，或把本目录放到数据目录的 `modules/guodong/`。

## 分类

| 分类 | 数据来源 | 分页 |
| --- | --- | --- |
| 全部短剧 | `GET /api/v2/search?type=video&q=&page=N&pageSize=20` | 站点共 180 部，9 页 |
| 最近更新 | `GET /api/v2/home/feed?pageSize=20&cursor=…` 游标链 | 9 页，正好走完全站 |
| 热播榜 | `GET /api/rankings/hot` | 每日更新的热度榜，通常 10 条 |

站点没有分类接口（`/categories`、`/videos?page=` 都是 404），导航里的 `/topics/bl`、`/topics/ai` 只是落地页，
所以这里不做分类浏览，用「全部 / 最近更新 / 热播榜」三个入口代替。

## 分页的两个坑

- `/api/v2/search` 第 1 页正常，但从第 2 页起必须带上第 1 页返回的 `rankingKey`，否则站点直接回
  `{"code":400,"msg":"请求参数不正确"}`。模块会把第 1 页的 `rankingKey` 存在状态 `ranking-keys` 里（20 分钟），
  过期或失效时自动重新取一次第 1 页再继续。
- `pageSize` 最大 50，超过按 50 返回；用 20 保持和应用其他站源一致的分页手感。

## 播放

**0.5.0 起果洞可以在应用内直接播放，0.5.1 修复了音频解密，0.5.2 兼容明文 HLS 片源**（私有加密集需要 App 已带上 PES 解密代理，见下文）。详情页底部的 **复制链接**
按钮仍然保留，浏览器里也能用站点自己的播放器看。

- 分集地址是 hash 路由：`https://jellyhollow.com/#/play/<collectionId>?ep=<episodeIndex>`（`ep` 是 **0 基**）。
- 老版本 App 没有 PES 解密能力，模块会照旧提示「果洞片源为阿里云私有加密，当前 App 版本解不了…」并给出复制链接，这是预期行为。

### 两种片源（0.5.2）

站点按集返回的 `play-auth` 有两种形态，同一部剧里也会混着出现（例如 323 前几集是私有加密、第 29 集起是明文）：

- `playAuth` 非空：阿里云私有加密，走下面的 STS + `GetPlayInfo` + 派生密钥流程。
- `playAuth` 为空、`playUrl` 非空（`playProtocol` 为 `hls-clear`）：明文 HLS，m3u8 里没有 `#EXT-X-KEY`。
  模块直接返回 `{ url: playUrl, referer }`，不带 `pesKey` / `playlist`，由 App 按普通 m3u8 自行拉取播放列表和 TS 分片。
- 两者都为空才提示「该集暂无可播放地址」；未解锁的集仍由 `play-auth` 返回 `403`，转成解锁提示。

### 双镜像站自动择优

- 站点有 `jellyhollow.com`（接口 `api.jellyhollow.com`）和 `jellyhollow.cn`（接口 `api.jellyhollow.cn`）两个镜像，接口路径完全一致。
- 模块第一次运行时对两个站点各发一个轻量请求（`/banners`）比速，取最快成功的作为当前站点，结果缓存 12 小时。
- 当前站点请求失败（超时、连接被重置、返回非 JSON）时自动切到另一个镜像重试一次，成功就把它记为新的当前站点。
- 登录状态失效（`401`）时清掉本地会话重新登录再试一次。

### 阿里云私有加密的解法

果洞片源是阿里云私有加密（`EncryptType=AliyunVoDEncryption`）：TS 分片的框架是明文，但每个 PES 包的载荷
按 16 字节块独立用 AES-128-ECB 加密（旧版误当成 CBC/IV=0，只解对第一块，音频会报解码错误），
密钥不在网络上传输，由 Aliplayer 在页面内派生。模块按 Aliplayer 2.37.8 的算法离线复现了派生过程：

1. `POST /api/videos/<collectionId>/episodes/<episodeIndex>/play-auth` 取 `playAuth`（base64 JSON，含阿里云 STS 临时凭据）。
2. 随机生成 16 位字符串 `u`，用播放器内置的 512 位 RSA 公钥做 PKCS#1 v1.5 加密，作为 `Rand` 参数。
3. 带上 `Rand`（以及 `AuthInfo`、`PlayConfig` 等）调阿里云 `GetPlayInfo`；此时每条 `PlayInfo` 会附带
   `Rand` / `Plaintext`（没有 `Rand` 时只返回播放地址）。
4. 派生数据密钥：`k1 = md5(u)`，`iv = k1[8..24]`，`s = AES-128-CBC(rand, key=iv, iv=iv)`，
   `k2 = md5(u + s)[8..24]`，`dataKey = base64decode(AES-128-CBC(plaintext, key=k2, iv=iv))`，得到 16 字节密钥。
5. 把 m3u8 地址、去掉 `#EXT-X-KEY:MEATHOD=…` 行的播放列表和 `pesKey` 一起交给 App，App 的本地代理在转发
   TS 分片时逐个 PES 做 AES-128-ECB 解密，ExoPlayer / mpv 就能正常播放。播放列表拉取失败会同步重试 3 次。

RSA、MD5、AES 都在模块里用 `host.md5` / `host.aesCbcDecrypt` 加 BigInt 模幂实现，不依赖页面。

### 分集与解锁

- 免费集、试看集直接给流；未解锁的集 `play-auth` 返回 `403`，模块转成「该集需要金币或会员解锁后才能播放」。
- 详情里 `chapter.vip = true` 表示该集需要解锁，应用会按付费集展示。
- 不做自动解锁、不做自动签到：解锁要花站点金币，这站的金币是充值得来的，不替用户自动花。

## 账号

- 站点 `POST /api/auth/account-login` 在账号不存在时**直接建号并返回令牌**，所以不需要注册流程。
- 没登录过时第一次播放会自动建一个 `guodong_<随机>@example.com` 的账号（密码随机，存在模块状态里），
  之后一直复用；也可以在「我的 › 模块 › 果洞短剧」里点登录，换成自己的站点账号。
- 令牌是 JWT（`aud:"h5"`，约 60 天），存在状态 `session` 里，过期前两分钟自动续登。
- 首次使用会把生日写成 `1995-05-20`，让账号通过站点的年龄验证（`adultVerified`）；没这一步 `play-auth` 一律 `460`。
- 点「退出登录」调 `POST /api/auth/logout` 并清本地状态，下次用到站源重新自动建号。
- 登录接口有频率限制，短时间内反复请求会回 `429`，模块会提示「请求过于频繁」。

## 说明

- 详情缓存 10 分钟（剧集信息和分集表），播放地址**不缓存**：`play-auth` 的凭据有效 300 秒，每次播放现取。
- 站点接口统一 `{ code, data, msg }`，`code` 1 才算成功；`401` 登录失效、`403` 需解锁、`404` 内容不存在、`429` 限流、`460` 未过年龄验证。
- 列表项的 `desc` 用站点返回的简介，部分剧的简介就是剧名本身，这是站点数据问题。
- 搜不到就不返回结果，不把空搜索当错误。
