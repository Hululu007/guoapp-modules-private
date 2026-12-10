# 详情页字段口径（javboys / gaypornhot / netfuck）

三个站是同一套 WordPress 主题（AdentMedia），详情页的片商、演员、简介结构一致，只是语言和标签不同。为了让三份模块的行为一致，详情字段的解析代码在三个 `main.js` 里是**同一份逐字相同的块**，改动必须三处同步。

## 字段含义

| 字段 | 含义 | 来源 |
| --- | --- | --- |
| `title` | 片名 | 正文区 `h1`，退化到 `og:title`，再退化到标识 |
| `actors` | 演员 | 正文区“演员”行里的 `<a>`，最多 12 个 |
| `makers` | 片商 | 正文区“片商”行里的 `<a>`，最多 6 个 |
| `intro` | 简介开头 | `片商：A / B。演员：C、D`（缺项自动省略这一段） |
| `tags` | 标签 | 片商 + 演员去重后取 12 个 |
| `desc` | 详情 | `intro` + 换行 + 正文简介，截 1600 字 |
| `duration` | 时长 | 详情页正文的时长（javboys 没有，返回空串，应用沿用列表页时长） |
| `categoryName` | 分类名 | 片商列表第一个 |
| `remark` | 时长备注 | 同 `duration` |

演员/片商判定规则：先看链接路径，`/tag/`、`/model/` 是演员，`/category/`、`/studio/`、`/series/` 是片商；路径看不出来时再看行首标签文字（`star`/`actor`/`model`/`演员`/`포르노` 是演员，其余是片商）。

## 三站 DOM 对照

| 内容 | javboys | gaypornhot | netfuck |
| --- | --- | --- | --- |
| 正文容器 | `.single-detail` | `aside.video-info-box` | `aside.video-info-box` |
| 标题 | 容器内 `h1` | `.video-info-title` | `.video-info-title` |
| 片商行 | `.post-info .meta`，标签 `크리에이터 ：` | `.video-info-taxonomy p`，标签 `Category:` | 同 gaypornhot，标签 `Studio:` |
| 演员行 | 同左，标签 `포르노 스타 ：` | 同左，标签 `Stars:` | 同左，标签 `Stars:` 或 `Pornstars:` |
| 简介 | `.description-content`，开头 `더보기 :` | `.video-info-description`，后面 `Show more` 按钮 | 同 gaypornhot |
| 时长 | 无 | `.video-info-meta`（`HD 32:18`） | 同 gaypornhot |

正文容器之外的相关影片卡片也带 `.video-categories`、`.video-tags`、`.time-desc`，**不能**全页 `first()` 抓取，必须只解析正文容器内部。

## 必须同步的代码

三个 `main.js` 里这五个函数是同一份实现，改一处就要三处一起改：

- `mainDetailNode(doc)`
- `detailMetaEntries(node)`
- `detailDescription(node)`
- `detailDuration(node)`
- `detailPage(slug)`

用函数名在各模块里搜索即可定位；文件末尾的模块入口不在这份同步块里。

## 改动步骤

1. 先改 `javboys/main.js` 的同步块，确认行为正确。
2. 把同一段代码原样复制到 `gaypornhot/main.js`、`netfuck/main.js`（替换旧块，不要只改一行）。
3. 三个模块 `manifest.json` 的 `version` 依次递增（javboys 0.1.8、gaypornhot 0.1.7、netfuck 0.1.6 起）；哪个模块实际改了才升哪个，但字段口径同步改动通常三个都要升。
4. 跑回归测试：见下节。
5. 浏览器抽查三个站的详情页（方法见下节“抓服务端 HTML”）。
6. 在本文件“变更记录”里补一行，写清改了什么、三个模块各升到哪个版本。

## 回归测试

`tests/detail/` 里有一套不依赖应用的解析回归：用 jsdom 把 fixture HTML 解析成应用给模块的节点树（`host.parseHtml` 的形状），再用 `vm` 加载三个模块的 `main.js`，断言 `detailPage()` 的输出。

```powershell
cd tests/detail
pnpm install
node run-tests.js
```

fixture 取自三个站真实详情页的正文区：`fixtures/javboys.html`（`coco569-04`）、`fixtures/gaypornhot.html`、`fixtures/netfuck.html`，并且在正文区之后故意放了一张相关影片卡片（片商 `Evil Studio`、演员 `Evil Actor`、时长 `05:00`），断言这些数据不会串进详情。

期望值（改动前先看这里，改完必须仍然成立）：

| 模块 | title | duration | tags |
| --- | --- | --- | --- |
| javboys | `COCO569-04` | 空 | `CKオリジナル`、`大周 Taishu`、`雄星 Yusei` |
| gaypornhot | `Dragon Rojo & Milo Kleos` | `32:18` | `OnlyFans`、`Dragon Rojo`、`Milo Kleos` |
| netfuck | `Chxnos @TxChxnos #4` | `26:22` | `Onlyfans`、`Chxnos @TxChxnos` |

## 抓服务端 HTML

站点的浏览器 DOM 会被广告脚本改动（正文区可能整个消失），核对结构要用页面内 fetch 拿原始 HTML：

```js
fetch("https://www.javboys.tv/coco569-04/")
  .then((r) => r.text())
  .then((t) => {
    const d = new DOMParser().parseFromString(t, "text/html");
    const box = d.querySelector(".single-detail") || d.querySelector(".video-info-box");
    console.log((box?.textContent || "").replace(/\s+/g, " ").slice(0, 300));
  });
```

普通 HTTP 客户端会被 TLS 指纹拦住，这段要放在应用/浏览器的页面环境里跑。

## 已知边界

- javboys 正文没有时长，`detailPage` 返回空串，列表页时长保留在 `remark` 里；不要为了“补时长”去抓相关卡片。
- `Stars:` 行可能是空的（没有登记演员），此时演员为空，`intro` 只写片商。
- 简介可能为空（只有 `Show more` 按钮或注释），此时 `desc` 只有 `intro`。
- 这三个站点的演员页在 `/tag/` 下、片商页在 `/category/` 下；主题换版后如果路径变了，改 `detailMetaEntries` 的路径正则并三处同步。

## 变更记录

| 日期 | 改动 | javboys | gaypornhot | netfuck |
| --- | --- | --- | --- | --- |
| 2026-12 | 详情页演员/片商/简介改取正文容器，三模块统一成同一份解析块，补详情页时长解析，新增本文件与回归测试 | 0.1.8 | 0.1.7 | 0.1.6 |
