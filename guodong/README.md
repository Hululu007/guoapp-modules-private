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

**果洞在应用内播不了，正确用法是「复制链接」到浏览器看。**

详情页底部有一个 **复制链接** 按钮（应用对带 `drama.sourceUrl` 的站源会自动显示），复制下来的是

```
https://jellyhollow.com/#/video/<collectionId>
```

粘到浏览器（Edge / Chrome）里打开，用站点自己的 Aliplayer 播放。第一次要在这里登录站点账号。

- 分集地址是 hash 路由：`https://jellyhollow.com/#/play/<collectionId>?ep=<episodeIndex>`（`ep` 是 **0 基**）。
- 直接点「立即播放」会看到「果洞片源为阿里云私有加密，App 内解码不了…」的提示，这是预期行为，不是故障。
- 简介里也会带一行同样的提示，方便第一次用的人知道去哪看。

### 为什么原生播不了：阿里云私有加密 + ExoPlayer 解析不过

1. `GetPlayInfo` 只给出 `Encrypt=1 / EncryptType=AliyunVoDEncryption` 的 HLS，m3u8 里是

   ```
   #EXT-X-KEY:MEATHOD=AES-128,URI="<base64 密文>",meta_hash="…"
   ```

   `MEATHOD` 是站点/阿里云的拼写错误，Aliplayer 容忍，ExoPlayer 严格匹配 `METHOD=` 直接把清单判成损坏
   （`ERROR_CODE_PARSING_MANIFEST_MALFORMED … Couldn't match METHOD=`）。
2. 分片是「TS 框架完好 + ES 载荷加密」：每 188 字节都有 `0x47` 同步头、首包是明文 PAT/PMT，但载荷是密的，
   不是标准 AES-128 整段加密，ffmpeg 报 `channel element N.M is not allocated`。
3. 浏览器网络面板从头到尾**没有一次 key 请求**，密钥由 Aliplayer 用 playauth 里的 `AuthInfo` 在页面内派生后
   直接写进 MSE（明文只存在于 `blob:` 缓冲里）。全站 180 部采样只有 `playMode=aliyun-vod`，没有任何标准 HLS 线路。
4. App 侧 `libduanju_core.so` 里 `aliyun` / `playauth` 命中 0，也没有集成阿里云播放器。

### 原生取流链路（模块保留，供支持阿里云私有加密的播放器使用）

1. `POST /api/videos/<collectionId>/episodes/<episodeIndex>/play-auth`，`episodeIndex` 是 **0 基**索引（用 `episodeId` 会 404）。
2. 响应里的 `playAuth` 是 base64(JSON)，含阿里云 STS 临时凭据（`AccessKeyId`、`AccessKeySecret`、`SecurityToken`、`Region`、`VideoMeta.VideoId`）。
3. 用这组凭据按阿里云 RPC 签名规则（HMAC-SHA1）调 `GetPlayInfo`，取 `video-sh.cloakaigc.com` 上的 m3u8 地址。
4. 这条链路实现在 `nativeMedia()` 里（当前 `resolveMedia` 不再调用它）。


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
