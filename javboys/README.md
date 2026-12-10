# JavBoys

小果影视（guoapp）站源模块，接口第 1 版。

- 内容：日本、韩国、欧美男同影片，按片商分类
- 功能：分类浏览、分页（自动加载更多）、搜索、详情、播放
- 限制级：是

## 安装

在应用「模块」页从 zip 安装，或把本目录放到数据目录的 `modules/javboys/`。

## 说明

- 目录和搜索走站点的 WordPress 列表页（`/` 首页、`/category/<分类>/`、`/?s=<关键词>`），分页形如 `/category/movies/page/2/`。页面没有翻页链接时按满页推定还有下一页，并用 `?paged=N` 兜底；同一页内容重复就停，不会一直加载。
- 详情页可能使用 `gayporntube`、1069、JGV、OneCDNS、GayStream 等第三方播放器，也可能是页面里的 `<video>` 直链。模块读取播放器配置中的 `file`、`sources`、HLS 候选地址及旧式 packer 配置，并为相对 HLS 路径按播放器域名补全；播放器换到未声明的域名时，报错会直接写出那个域名。
- 线路顺序按当前网络下实际能播的概率排：StreamTape（mp4 直链；嵌入页静态 HTML 里的 token 是诱饵，模块会执行页内脚本表达式算出真实 `get_video` 地址）→ VOE（解码嵌入页 `application/json` 配置得到 HLS）→ LuluStream（解 1069jp 的 packer 脚本得到 HLS）→ DOOD / 嵌入 → BYSE（发布者可限制代理/VPN 出口播放，排最后）。选中的线路解析失败时自动顺延到下一条。
- 详情页的片商、演员、简介只取正文 `.single-detail` 区块（`포르노 스타 ：` 行是演员，`크리에이터 ：` 行是片商，`더보기 :` 后面是简介），不再误取页面下方相关影片卡片里的分类和标签；详情页没有时长，沿用列表页的时长。这套字段口径与 gaypornhot、netfuck 共用，规则和同步改法见 [`docs/detail-fields.md`](../docs/detail-fields.md)。
- 嵌入页对 `Referer` 有白名单：只能是 javboys、gaypornhot、netfuck 这几个站域，所以请求时固定带本站 `Referer`；播放直链再用嵌入站自己的 `Referer` 请求。
- 列表页和嵌入页都要过站点的 TLS 指纹检查（普通 HTTP 客户端握手阶段就被重置）。清单开 `browserFingerprint` 后，`hosts` 里声明的域名都走应用的 Chrome 指纹通道；嵌入域名在三个站源里是共用的，放 `hosts` 不放 `aliases`，标识不冲突，三个可以同时安装（需要 2.0.3+115 及以后的应用）。
- 直链带 `v-acctoken` 时效签名，每次播放都重新解析，不缓存播放地址；封面和标题可以缓存。
- 分类名、演员名用站点原文（日文、韩文），片名里的注音（`<ruby>` 的 `rt`）会被去掉。
