# GagaOOLala

小果影视（guoapp）站源模块，接口第 1 版。

- 内容：LGBTQ+ 正版串流，站点 https://www.gagaoolala.com/
- 功能：八标签分类、搜索、详情、账号登录、应用内播放
- 限制级：是（站点含成人向内容）

## 安装

在应用「模块」页从 zip 安装，或把本目录放到数据目录的 `modules/gagaoolala/`。

## 分类

| 分类 | 数据来源 |
| --- | --- |
| 竖屏 | `GET /api/v3.0/sc/playlists/vertical`（合并各歌单并去重） |
| 免费 | `GET /api/v3.0/sc/playlists/free` |
| 电影 | `GET /api/v3.0/sc/playlists/categories/1/gay`，按 `tags` 含「电影」过滤 |
| 短片 | `GET /api/v3.0/sc/playlists/categories/1/gay`，按 `tags` 含「短片」过滤 |
| BL | `GET /api/v3.0/sc/playlists/categories/4/bl` |
| 男同 | `GET /api/v3.0/sc/playlists/categories/1/gay` |
| 女同 | `GET /api/v3.0/sc/playlists/categories/2/lesbian` |
| 酷儿 | `GET /api/v3.0/sc/playlists/categories/3/queer` |

分类与搜索接口一次返回全量视频，模块按 24 条一页在本地分页；同一视频在多个歌单里出现时按 ID 去重。视频名称取简中数据（`sc`）的 `name`，回退到 `name_local`。

网页的 `/sc/category/1/tag=电影`（短片）是前端按 `video.tags` 客户端过滤的，接口不响应 `tag` 参数、返回该分类全量；模块按同样规则在本端过滤，结果与网页一致。

## 列表过滤

- 封面上标「即将上架」的视频（`is_coming_soon` 为 1）播放接口会拒绝，列表直接剔除不显示，避免点了看不了。
- 竖屏微剧封面只有 324x426 竖版图（CDN 后缀 `r`，如 `217ea9b1-29357r-lg.jpg`，无横向版本），网页是 CSS `object-fit: cover` 裁切成 16:9；这个裁剪在模块层做不了（改动需进 APP 本体，本轮不改），所以竖屏分类封面按素材原样 324x426 显示。电影 / 短片 / 影集封面本来就是 1280x720 16:9，与网页一致。

搜索走 `GET /api/v3.0/sc/playlists/search?q=...`。

## 详情与分集

详情走 `GET /api/v3.0/sc/videos/<id>/<slug>`。有分集的影片把 `episodes` 排成分集列表，分集标题按网页显示为 `EP1`、`EP2`、`EP3`（只取集数，不带剧名）；分集 ID 编进 `chapter.id`（`视频ID|slug` 的播放标识），没有分集的影片生成一个「正片」分集。

## 免费与 VIP 角标

站点在免费视频左上角标「免费 / 部分免费 / 首集免费」（`is_free` 为 1/2/3），未标注的（`is_free` 为 0）需要 VIP。模块按此对应到 App：免费视频**不标注**，需要 VIP 的视频由 App 在右上角显示金色 VIP 角标（`drama.vip = true`）。

## 账号

- 站点所有影片（含免费）播放都需要登录，因此模块提供账号登录：邮箱 + 密码。
- 登录完全照搬网页表单流程：先 `GET /sc/user/login` 取 `PHPSESSID`，再以表单方式 `POST /sc/user/login`（只提交 `email` / `passwd`，`application/x-www-form-urlencoded`）并带上会话 Cookie；成功后把会话 Cookie 存入模块状态 `session`。
- 浏览器抓包确认：网页虽然会在登录页 HTML 里输出 `csrf`，但真实登录请求**不带** `csrf` 字段；旧版本多带 `csrf` 会被站点直接判为「登入失败」，v0.1.2 已修正。
- 注意：站点的 `/api/v2.0/<lang>/user/login` 是另一套接口，用网页账号登录会回「登入失败 / Incorrect email or password」，所以模块不走它。
- 登录失败时把站点返回的 `msg` 原样提示给用户。
- 登录状态通过带会话 Cookie 请求 `/sc/home`，解析页面里的 `isLoggedIn` 校验；失效时清掉本地会话。
- 退出登录只清本地会话，不改站点服务端状态。
- 注册入口：`https://www.gagaoolala.com/sc/landing`，模块在账号页给出注册链接。

如果网页上用同一账号密码也登不进去，那是站点账号本身的问题（密码错误、第三方账号未设密码、或被风控），模块改不了；请先在网页确认能登录。

## 播放

播放走 `GET /api/v1.0/sc/videos/<id>/<slug>/play`，必须带登录会话 Cookie。未登录时接口会返回「需要登录」，模块提示先在模块账号里登录。播放地址每次现取，不缓存，并把会话 Cookie 一并传给播放代理。

v0.1.3 起返回 `drm` 与 `subtitles`，交给应用的 license-based DRM 链路：

- 站点按 UA 下发 DRM：Android / 桌面 UA 返回 `drm.widevine` + `drm.playready`（配 DASH CENC），iOS Safari UA 返回 `drm.fairplay`（配 HLS SAMPLE-AES / `skd://`）。模块固定使用 Android UA，因此优先取 `data.dash`（回退 `noccDash`、`m3u8`），并把 `widevine.LA_URL`（回退 `playready.LA_URL`）作为 `media.drm.licenseUrl`。
- 应用把 license URL 换成本机回环代理地址，Android Media3 用 `DrmConfiguration` 发起许可证挑战；`ExpressPlayToken` 只留在应用侧，诊断日志不记录 query。模块不带 `contentKeys`（Widevine L1 密钥不出 TEE），因此没有 `decryptedUrl`，只能本机播放，不能导出明文下载 / 投屏。
- 字幕：DASH 清单没有字幕轨，模块额外请求一次 `data.m3u8` 主清单，解析 `#EXT-X-MEDIA:TYPE=SUBTITLES`（共 11 条，含简中 / 繁中 / English），把字幕播放列表 URL（带主清单的 `hdnts` 签名）放进 `media.subtitles`。应用回环代理会把 WebVTT 播放列表展开合并成单个明文 VTT，供 Android Media3 / mpv 全平台加载；简中默认选中。
- DRM 播放目前只在 Android 实现；iOS / FairPlay 与桌面 DRM 待定，字幕选择是全平台的。

### v0.1.4 分辨率切换

主清单同时带 5 条 `#EXT-X-STREAM-INF` 视频变体（2534x1080 / 1690x720 / 1126x480 / 844x360 / 564x240），与 DASH MPD 的 5 个 video `Representation` 一一对应。模块在解析字幕时复用同一次主清单请求，额外解析这些变体：

- `media.qualities = [1080, 720, 480, 360, 240]`：声明档位，应用清晰度面板不再只有「自动」。
- 无 DRM 时附带 `media.variants`：HLS 子清单作为独立播放线路，core 按 `quality` 过滤；URL 同样继承主清单的 `hdnts` 签名。
- 有 DRM 时**不**给 variants：HLS 子清单是 FairPlay `SAMPLE-AES` / `skd://`，Android Widevine 解不了，当作线路会变成无法播放的兜底。此时只保留 `qualities`，由 Android ExoPlayer 在 DASH 清单内用 `TrackSelectionOverride` 无缝锁定对应高度的视频轨，不重新 open 地址、不中断 license 会话与播放进度。

### v0.1.6 登录会话

- 站点的 PHPSESSID 为 8 小时滑动会话，闲置会被回收；应用在播放期间每 20 分钟调用一次 `account("status")`（`GET /sc/home`）续期。
- 任何带 Cookie 的接口响应若下发新的 `PHPSESSID`，模块立即写回会话，避免拿着旧会话被判定为过期。
- `account("status")` 只在页面明确返回 `"isLoggedIn":false` 时清除会话；风控页 / 维护页等没有登录标记的响应按「暂无法验证」处理，不再误清登录。
- 播放接口返回登录类错误时清除会话并提示「登录已过期，请重新登录」。
- 许可证请求附带站点 `Origin`，与网页播放器的跨域许可证请求一致。

### v0.1.7 Cookie 持久会话与分类

- 会话改成完整 cookie jar：登录页 GET 的 `PHPSESSID` + `lang` 等所有 Set-Cookie 一起保存，登录 POST 若再下发新 cookie 会合并进 jar。
- 所有带 Cookie 的请求（列表 / 搜索 / 详情 / 播放 / 状态）只携带整套 jar 并同步响应里的新 cookie。PHPSESSID 是 8 小时滑动会话，只要经常打开模块就会自动续期，不再像旧版那样只在播放 / 查状态时带 cookie、翻列表 8 小时闲置后被服务器回收掉线。
- 新增「电影」「短片」两个分类：拉男同分类全量后按 `tags` 过滤，与网页 tag 页结果一致。
- 列表剔除 `is_coming_soon=1` 的「即将上架」视频。

### v0.1.8 多季剧集与影片原名

- 多季剧（如《杀死你的旅程》）在详情页显示全部季：站点把每季做成独立作品条目，聚合条目详情带 `seasons` 数组。模块启用 App 原生 `seasons` 能力（manifest `capabilities` 加 `seasons`），`seasons(sourceId)` 返回按季号排序的季列表（含当前条目自身，App 要求≥2 项否则整组丢弃）：
  - 每季入口会再请求一次该季详情，拿到真实集数与封面，季卡上显示「共 N 集」；请求失败时用聚合条目的信息兜底，季卡仍可点击。
  - 季卡标题取剧名 + 「第 N 季」（如「杀死你的旅程 第2季」），点卡后切到该季详情并加载该季全部分集；追剧记录按季分别追踪。
  - 聚合条目 `episode` 字段为 0，模块在拿到分集后按实有集数补 `drama.episodes`，详情页头部恢复显示「共 N 集」。
- 详情页简介区显示影片原名：站点 `name_local` 承载原语种标题（繁中原文 / 英文原名），与 `name` 不同时在简介首行显示「原名：xxx」，列表卡片不显示简介，保持列表整洁。

## 说明

- 站点接口统一 `{ success, msg, data }`，`success` 为 1 才算成功。
- 列表接口数据量较大（免费 1MB、分类约 0.5MB），请求上限设为 16MB。
- 标题、简介、封面、演员、标签等信息取站点返回的字段，缺项自动留空。
