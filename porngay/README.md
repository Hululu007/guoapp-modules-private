# PornGay + GayPorn

小果影视（guoapp）站源模块，接口第 1 版。

- 内容：欧美男同影片，合并 porngay.com 与 gayporn.com，约 2.5 万条
- 功能：分类浏览（115+ 个分类 + 最新 / 最佳）、分页、关键词搜索、详情、直接取 mp4
- 限制级：是

## 安装

在应用「模块」页从 zip 安装，或把本目录放到数据目录的 `modules/porngay/`。

## 说明

### porngay.com

- 站点是 KVS 但没有可用的 JSON 接口（`/api/json/categories/...` 返回 404），目录、搜索、详情都解析网页。
- 目录：`/newest`、`/best`、`/categories/<slug>`，第 2 页起在末尾加 `/<页码>`（如 `/newest/2`），每页 40 条。卡片取 `div.th.th-p` 里的 `a.th-title` 标题与 `a.th-link-image` 的 `href`；封面取 `img.th-image` 的 `src`（站点会随机给 180x101 或 360x203 的截图），时长取 `div.th-duration`，来源取频道链接（默认 PornGay），播放量取 `span.item` 里的 `N views`（`6.2K` 这类缩写换算成 6200）。
- 分页是否还有下一页按页脚的 `<a data-gtag-pagination="Last" href="/newest/314">` 页码判定，不靠「下一页」按钮是否存在；`/newest` 页脚还列出了 158 这类中间页，实测 `/newest/159` 照常返回 40 条。翻页请求与上一页内容完全相同时停止。
- 搜索：`/search/<关键词>`，关键词按站点的地址规则转成小写连字符（`muscle hunk` → `/search/muscle-hunk`），分页同样追加页码。
- 分类列表取自 `/categories` 页的 `a.th-title.bold.big[href="/categories/<slug>"]`，共 115 个（Anal、Twink、Riding、Tattoo…），另加「最新」「最佳」两项；缓存 12 小时，取不到时只留这两项。分类名在缓存未就绪时由 slug 还原成标题式（`muscle-men` → `Muscle Men`）。
- 详情：视频地址是 `/videos/<slug>-<id>`，纯 `/videos/<id>` 会 404，所以 `sourceId` 直接存 slug，详情与播放时都靠它重建地址。页面里的播放器变量名每次随机，用 `video_id: '...'`、`video_categories: '...'`、`video_models: '...'`、`video_url: '...'`、`video_alt_url: '...'` 这类单引号字段取值；分类与演员写进简介和标签（站点没有单独的分类区块）。封面优先 `preview_url`，没有再退回网页里的分享图。
- 播放地址：`video_url` 是 480p、`video_alt_url` 是 720p，后者存在且非空时优先；两者都是 `/get_file/...` 路径。该地址带 Referer 请求会 302 到 `cdn.privatehost.com` 的签名直链（`exp_time` 有时效），播放器和下载都跟随跳转；每次播放重新解析，不缓存直链。站点只提供这两档 mp4。

### gayporn.com

- 目录：`/newest`、`/categories/<slug>`、`/tags/<slug>`，分页用查询参数 `?page=N`（如 `/newest?page=2`）。站点已无 `/best`、`/top`（均 404），模块里的「最佳」也落到 `/newest`。
- 列表卡片是 `article.u-card`，视频链接在内部的 `a.u-card-link[href^="/video/"]`；标题取链接 `title`，封面取 `img.u-card-media-img` 的 `src`，时长取卡片上的 `data-duration`（秒，换算成 `mm:ss`），频道取 `a[href^="/channels/"]`。页面里还有 `u-best-of-list` 推荐横条，只取 `div[data-card-list]` 主列表，不混入推荐位。
- 分页判末页：把页脚 `u-pagination` 里所有 `href` 带 `page=N` 的链接取最大值；标签页没有 `Last` 链接，但同样有 1/2/3/4 页码。
- 搜索：搜索框模板是 `/search?query=__TERM__`，所以用 `/search?query=<encodeURIComponent(关键词)>`，分页追加 `&page=N`；旧的 `/search/<slug>` 已 404。
- 分类列表取自 `/categories` 页的 `a[href^="/categories/"]`；`/tags` 页里既有 `/categories/...` 也有真正的 `/tags/...`，两类都合并进分类列表，并把 slug→category/tag 的类型缓存 12 小时，浏览时按类型拼 `/categories/` 或 `/tags/`。纯标签的分类只走 gayporn，不去请求 porngay（那边必然 404）。
- 详情：`/video/<slug>`，slug 无尾部数字 id。标题、分类、关键词取页面里的 `ld+json` `VideoObject`（`name`、`genre`、`keywords`、`author.name`、`thumbnailUrl`）。
- 播放：站点已改成 Astro 播放器，页面没有 `video_url` 字段；播放地址在播放器 props 的 `"mp4":[[0,"...240.mp4"],[0,"...480.mp4"],[0,"...720.mp4"],[0,"...1080.mp4"]]` 里（`hls` 是同一文件的模板地址）。模块把这些 URL 取出后优先 720p，其次 1080p/480p/240p；实测带 Referer 请求会 302 到 `ahcdn.com` 的签名直链并返回 206。

### 合并策略

- 同一 `sourceId`（slug）在两站同时存在时，去重保留 porngay 版（因有更完整的 720p/480p 双档）。
- 分类按名称去重合并（不区分大小写），显示统一分类列表，不标注来源站点。
- 目录/搜索/详情/播放自动按 slug 识别所属站点并走对应解析路径。
- 版本 0.2.0：新增 gayporn.com 支持，模块重命名为 "PornGay + GayPorn"。