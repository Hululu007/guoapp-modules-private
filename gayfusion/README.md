# GayFusion

聚合 Pornhub、IceGay、XVideos、BoyfriendTV、GoodGay 五个男同影片站点，但不再一次性合并所有站点的首页。

## 分站加载

- 每个站点一个标签，点哪个标签就只请求哪个站点，其他站点不会跟着刷新。
- 标签由站点配置生成，不写死分类名。
- 某个站点请求失败会被记为不可用，后续刷新分类时自动跳过；只有成功返回内容的站点会出现在标签里。
- 应用固定提供的「全部」标签只取一个当前可用站点作为默认内容，不并发抓取全部站点，避免首屏等待。

## GoodGay 解析

- 列表页：首页 `/new`，翻页是 `/new/free-gay-porn-<页码>.html`；卡片是 `article.thumb-item`，详情链接形如 `/video-3235411/` 或 `/mateus-souza-mr-dark-3235412/`。
- 搜索走 `/s.php?search=<关键词>`，翻页追加 `&page=<页码>`。
- 详情页直接带 `<video><source src="...mp4">`，模块从源码里取直链播放，不需要浏览器验证。

## 搜索

搜索会依次尝试当前可用的站点，失败站点自动跳过并继续下一个；整体超过约 45 秒会提前结束。

## 本地打包

```powershell
python .github/scripts/modules_release.py plan --only gayfusion
```

生成 `dist/gayfusion-0.2.5.zip`，从应用「模块」页选择该 ZIP 安装。
