const site = "https://www.netfuck.net";
const siteName = "Netfuck";
const embedReferer = "https://www.gayporntube.net/";
const embedPagePrefix = "https://www.gayporntube.net/embed/";
const embedScheme = "netfuck-embed://";
// slug 允许百分号编码，也允许原始 Unicode——host.parseUrl 可能会把假名/汉字解码回原样，
// 只认 ASCII 会把这类视频整条过滤掉。
const slugPattern = /^(?:[A-Za-z0-9._~%-]|[\u00a0-\uffff]){1,300}$/;
// 详情标识允许电影路径（movies/<slug>），普通视频仍是单段 slug。
const sourceIdPattern = /^(?:movies\/)?(?:[A-Za-z0-9._~%-]|[\u00a0-\uffff]){1,300}$/;
// 拼 URL 前把 slug 统一回百分号编码：已是编码形式（含 %xx）的原样保留，原始假名/汉字重新编码。
function encodeSlugSegment(value) {
  return /%[0-9a-fA-F]{2}/.test(value) ? value : encodeURIComponent(value);
}
// sourceId 可能是 movies/<slug> 两段，逐段编码。
function sourceIdPath(slug) {
  return slug.split("/").map(encodeSlugSegment).join("/");
}
const declaredHosts = [
  "my3cloud.com",
  "www.my3cloud.com",
  "*.my3cloud.com",
  "netfuck.net",
  "www.netfuck.net",
  "gayporntube.net",
  "www.gayporntube.net",
  "*.gayporntube.net",
  "gayporntube.com",
  "www.gayporntube.com",
  "*.gayporntube.com",
  "playmogo.com",
  "www.playmogo.com",
  "dood.to",
  "dood.watch",
  "doodstream.com",
  "ds2play.com",
  "*.doodcdn.io",
  "*.cloudatacdn.com",
  "1069.website",
  "www.1069.website",
  "hypeboy.link",
  "www.hypeboy.link",
  "voe.sx",
  "*.voe.sx",
  "javboys.tv",
  "www.javboys.tv",
  "streamtape.com",
  "www.streamtape.com",
  "*.streamtape.com",
  "*.tnmr.org",
  "loritrainingstate.com",
  "*.loritrainingstate.com",
  "*.cloudwindow-route.com",
  "*.playmogo.com",
  "*.mxcontent.net",
  "1069jp.com",
  "www.1069jp.com",
  "*.1069jp.com",
  "hgcloud.to",
  "www.hgcloud.to",
  "*.hgcloud.to",
  "luluvdo.com",
  "www.luluvdo.com",
  "*.luluvdo.com",
  "dsvplay.com",
  "www.dsvplay.com",
  "*.dsvplay.com",
  "boynextdoors.link",
  "www.boynextdoors.link",
  "*.boynextdoors.link",
  "*.hypeboy.link",
  "onecdns.com",
  "*.onecdns.com",
  "jgvcdn.com",
  "*.jgvcdn.com",
  "gaystream.link",
  "*.gaystream.link",
  "cdn-centaurus.com",
  "*.cdn-centaurus.com",
  "portfoliodigital.cyou",
  "*.portfoliodigital.cyou",
];
const listingPath = "/videos/";
const moviesPath = "/movies/";
const oldMoviesPath = "/category/movies/";
const latestCategoryId = "videos";
// 首页 TOP 20 Rankings 的三个周期面板（data-jhvr-panel），排行数字也直接从首页取。
const topRankingPeriods = {
  "rank-today": "day",
  "rank-week": "week",
  "rank-month": "month",
};
const countryPaths = {
  "movies-jp": "/movies/country/japan/",
  "movies-us": "/movies/country/usa/",
};
const specialCategories = [
  { id: latestCategoryId, name: "最新视频" },
  { id: "rank-today", name: "TOP20 · 今日" },
  { id: "rank-week", name: "TOP20 · 7天" },
  { id: "rank-month", name: "TOP20 · 本月" },
  { id: "movies-jp", name: "新片 · 日本" },
  { id: "movies-us", name: "新片 · 欧美" },
  { id: "new-movies", name: "新片" },
  { id: "old-movies", name: "老片" },
];
const studioPrefix = "movies~studio~";
const categoriesCacheKey = "categories-v3";
const categoriesCacheTTL = 12 * 60 * 60 * 1000;
const topRankingCachePrefix = "top20:";
const topRankingCacheTTL = 10 * 60 * 1000;
const studiosEndpoint = site + "/wp-json/wp/v2/jh_movie_studio?per_page=100";
const taxonomyFields = "&_fields=id,slug,name,parent,count";
const movieListingNames = ["", "page", "feed", "today", "this-week", "this-month", "last-month", "top-100", "studio", "country"];
const ignoredCardClasses = ["video-categories", "video-tags", "videopost-inner"];
const signaturePrefix = "page-signature:";
const gridPageSize = 6;
const pageLimit = 2000;

function classTokens(node) {
  const value = node && node.attrs ? node.attrs.class : "";
  return typeof value === "string" && value !== "" ? value.split(/\s+/) : [];
}

function hasClass(node, name) {
  return classTokens(node).indexOf(name) >= 0;
}

function hasAnyClass(node, names) {
  const tokens = classTokens(node);
  for (let index = 0; index < names.length; index++) {
    if (tokens.indexOf(names[index]) >= 0) {
      return true;
    }
  }
  return false;
}

function attribute(node, name) {
  const value = node && node.attrs ? node.attrs[name] : "";
  return typeof value === "string" ? value : "";
}

function htmlUnescape(text) {
  return String(text === undefined || text === null ? "" : text)
    .replace(/&#x([0-9a-fA-F]+);/g, (entity, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#([0-9]+);/g, (entity, decimal) => String.fromCodePoint(parseInt(decimal, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function clean(text) {
  return htmlUnescape(text).replace(/\s+/g, " ").trim();
}

function truncate(text, limit) {
  const trimmed = String(text).trim();
  const characters = Array.from(trimmed);
  return characters.length <= limit ? trimmed : characters.slice(0, limit).join("") + "...";
}

function nodeText(node) {
  let text = "";
  const stack = [node];
  while (stack.length > 0) {
    const current = stack.pop();
    const tag = String(current.tag || "").toLowerCase();
    if (tag === "rt" || tag === "rp" || tag === "script" || tag === "style") {
      continue;
    }
    if (typeof current.text === "string" && current.text !== "") {
      text += current.text;
    }
    const children = current.children || [];
    for (let index = children.length - 1; index >= 0; index--) {
      stack.push(children[index]);
    }
  }
  return text;
}

function collect(node, predicate, limit) {
  const found = [];
  const stack = [node];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current !== node && predicate(current)) {
      found.push(current);
      if (limit > 0 && found.length >= limit) {
        return found;
      }
    }
    const children = current.children || [];
    for (let index = children.length - 1; index >= 0; index--) {
      stack.push(children[index]);
    }
  }
  return found;
}

function first(node, predicate) {
  const found = collect(node, predicate, 1);
  return found.length > 0 ? found[0] : null;
}

function documentOf(body) {
  return host.parseHtml(body);
}

function isRankingCategory(category) {
  return typeof category === "string" && topRankingPeriods[category] !== undefined;
}

function categoryPathSlug(category) {
  const value = String(category === undefined || category === null ? "" : category).trim();
  if (!slugPattern.test(value)) {
    return "";
  }
  return value.split("~").map(encodeSlugSegment).join("/");
}

function categoryPath(category) {
  if (category === "" || category === latestCategoryId) {
    return listingPath;
  }
  if (category === "new-movies") {
    return moviesPath;
  }
  if (category === "old-movies") {
    return oldMoviesPath;
  }
  if (countryPaths[category] !== undefined) {
    return countryPaths[category];
  }
  if (isRankingCategory(category)) {
    // TOP20 排行直接读首页面板，不走列表页。
    return listingPath;
  }
  if (category.indexOf(studioPrefix) === 0) {
    const slug = category.slice(studioPrefix.length);
    if (!slugPattern.test(slug)) {
      return "";
    }
    // 默认厂牌页只带精选视频，必须显式切到 videos 视图才有完整列表和分页。
    return moviesPath + "studio/" + encodeSlugSegment(slug) + "/?jh_studio_view=videos";
  }
  const slug = categoryPathSlug(category);
  if (slug === "") {
    return "";
  }
  return "/category/" + slug + "/";
}

function pagePath(path, page) {
  if (page <= 1) {
    return path;
  }
  // 厂牌页带查询串（?jh_studio_view=videos），分页要插在查询串之前。
  const query = path.indexOf("?");
  if (query >= 0) {
    return path.slice(0, query) + "page/" + page + "/" + path.slice(query);
  }
  return path + "page/" + page + "/";
}

function alternatePagePath(path, page) {
  return path + (path.indexOf("?") >= 0 ? "&" : "?") + "paged=" + page;
}

function fetchPage(path) {
  const url = site + path;
  const response = host.fetchText({ url, referer: site + "/" });
  return { url: response.url || url, body: response.body };
}

function searchPath(keyword, page) {
  const encoded = encodeURIComponent(keyword).replace(/\+/g, "%20");
  if (page <= 1) {
    return "/?s=" + encoded;
  }
  return "/page/" + page + "/?s=" + encoded;
}

function paginationHint(body, page) {
  const text = String(body);
  const next = page + 1;
  const hints = ["/page/" + next + "/", "/page/" + next + '"', "/page/" + next + "'", "paged=" + next, "page=" + next];
  for (const hint of hints) {
    if (text.indexOf(hint) >= 0) {
      return true;
    }
  }
  return /rel=["']next["']/i.test(text);
}

function pageSignature(items) {
  const parts = [];
  for (const item of items.slice(0, 5)) {
    parts.push(item.sourceId);
  }
  return parts.join("|");
}

function signatureKey(category) {
  return signaturePrefix + (category === "" ? "latest" : category);
}

function readPageSignature(category) {
  try {
    const raw = host.loadState(signatureKey(category));
    const parsed = raw === "" ? null : JSON.parse(raw);
    return parsed && typeof parsed.page === "number" && typeof parsed.signature === "string" ? parsed : null;
  } catch (error) {
    return null;
  }
}

function writePageSignature(category, page, signature) {
  try {
    host.saveState(signatureKey(category), JSON.stringify({ page, signature }));
  } catch (error) {
    return;
  }
}

function siteHost() {
  return host.parseUrl(site).host;
}

function cardNode(node) {
  // 列表卡片有 div.videopost 和 article.videopost 两种（/videos/today/ 等排行页用 article）。
  if (node.tag !== "div" && node.tag !== "article") {
    return false;
  }
  if (ignoredCardClasses.some((name) => hasClass(node, name))) {
    return false;
  }
  if (hasClass(node, "videopost")) {
    return true;
  }
  if (!hasClass(node, "video")) {
    return false;
  }
  return collect(node, (child) => hasClass(child, "thumb-video"), 1).length > 0;
}

function postFromHref(raw) {
  const address = clean(raw);
  if (address === "") {
    return null;
  }
  let resolved;
  try {
    resolved = host.resolveUrl(site + "/", address);
  } catch (error) {
    return null;
  }
  let parsed;
  try {
    parsed = host.parseUrl(resolved);
  } catch (error) {
    return null;
  }
  if (parsed.hostname !== siteHost()) {
    return null;
  }
  const path = String(parsed.path || "/").replace(/^\/+/, "").replace(/\/+$/, "");
  if (path === "") {
    return null;
  }
  const segments = path.split("/");
  if (segments.length > 2) {
    return null;
  }
  if (segments.length === 1) {
    if (/^(category|tag|page|videos|models|movies|feed)$/i.test(segments[0]) || !slugPattern.test(segments[0])) {
      return null;
    }
    const slug = encodeSlugSegment(segments[0]);
    return { slug, url: "https://" + parsed.host + "/" + slug + "/" };
  }
  // 电影详情页是 /movies/<slug>/，排行榜和列表页（/movies/today/ 等）不是影片。
  if (segments[0] !== "movies" || movieListingNames.indexOf(segments[1].toLowerCase()) >= 0 || !slugPattern.test(segments[1])) {
    return null;
  }
  const movieSlug = encodeSlugSegment(segments[1]);
  return {
    slug: "movies/" + movieSlug,
    url: "https://" + parsed.host + "/movies/" + movieSlug + "/",
  };
}

function postAddress(node) {
  const anchors = collect(node, (child) => child.tag === "a" && hasClass(child, "thumb-video"), 1);
  const anchor = anchors.length > 0 ? anchors[0] : null;
  let address = anchor ? attribute(anchor, "href") : "";
  if (address === "") {
    const anyAnchor = first(node, (child) => child.tag === "a" && attribute(child, "href") !== "");
    address = anyAnchor ? attribute(anyAnchor, "href") : "";
  }
  return postFromHref(address);
}

function cardTitle(node) {
  const anchor = first(node, (child) => child.tag === "a" && hasClass(child, "thumb-video"));
  const fromAttribute = anchor ? clean(attribute(anchor, "title")) : "";
  if (fromAttribute !== "") {
    return fromAttribute;
  }
  const titleNode = first(node, (child) => hasAnyClass(child, ["title", "video-title"]));
  if (titleNode) {
    const text = clean(nodeText(titleNode));
    if (text !== "") {
      return text;
    }
  }
  const anchorWithTitle = first(node, (child) => child.tag === "a" && attribute(child, "title") !== "");
  return anchorWithTitle ? clean(attribute(anchorWithTitle, "title")) : "";
}

function cardCover(node) {
  const images = collect(node, (child) => child.tag === "img", 6);
  for (const image of images) {
    for (const name of ["src", "data-src", "data-original", "data-lazy-src"]) {
      const raw = clean(attribute(image, name));
      if (raw === "" || raw.indexOf("data:image") === 0) {
        continue;
      }
      try {
        return host.resolveUrl(site + "/", raw);
      } catch (error) {
        continue;
      }
    }
  }
  return "";
}

function durationText(text) {
  const match = String(text).match(/\b[0-9]{1,2}:[0-9]{2}(?::[0-9]{2})?\b/);
  return match ? match[0] : "";
}

function cardDuration(node) {
  const marked = collect(node, (child) => hasAnyClass(child, ["time-desc", "ratings", "duration"]), 4);
  for (const entry of marked) {
    const text = durationText(clean(nodeText(entry)));
    if (text !== "" && text.indexOf(":") > 0) {
      return text;
    }
  }
  return "";
}

function categoryNames(node, blockClass) {
  const names = [];
  const block = first(node, (child) => hasClass(child, blockClass));
  if (!block) {
    return names;
  }
  for (const anchor of collect(block, (child) => child.tag === "a", 12)) {
    const name = clean(nodeText(anchor));
    if (name !== "" && names.indexOf(name) < 0 && Array.from(name).length <= 40) {
      names.push(name);
    }
  }
  return names;
}

function parseCards(body) {
  const items = [];
  const seen = new Set();
  const cards = collect(documentOf(body), cardNode);
  for (const card of cards) {
    const post = postAddress(card);
    if (!post || seen.has(post.slug)) {
      continue;
    }
    const title = cardTitle(card);
    if (title === "") {
      continue;
    }
    seen.add(post.slug);
    const cover = cardCover(card);
    const duration = cardDuration(card);
    const names = categoryNames(card, "video-categories");
    const tags = categoryNames(card, "video-tags");
    const drama = {
      id: host.dramaId(post.slug),
      source: host.source,
      sourceId: post.slug,
      title: truncate(title, 512),
      name: truncate(title, 512),
      cover,
      coverUrl: cover,
      channelName: siteName,
      categoryName: names.length > 0 ? names[0] : "",
      sourceUrl: post.url,
    };
    if (names.length > 0) {
      drama.tags = names.concat(tags).filter((entry, index, all) => all.indexOf(entry) === index).slice(0, 8);
    } else if (tags.length > 0) {
      drama.tags = tags.slice(0, 8);
    }
    if (duration !== "") {
      drama.duration = duration;
      drama.remark = duration;
    }
    items.push(drama);
    if (items.length >= 300) {
      break;
    }
  }
  return items;
}

// 电影/排行榜页（/movies/、/movies/today/ 等）用 article.jh-movies-card，
// 链接是 /movies/<slug>/，与 /videos/ 的普通视频卡片（.videopost）不同。
function parseMovieCards(body) {
  const items = [];
  const seen = new Set();
  const cards = collect(documentOf(body), (node) => node.tag === "article" && hasClass(node, "jh-movies-card"));
  for (const card of cards) {
    const anchor = first(card, (child) => child.tag === "a" && hasClass(child, "jh-movies-card-link"));
    if (!anchor) {
      continue;
    }
    const post = postFromHref(attribute(anchor, "href"));
    if (!post || seen.has(post.slug)) {
      continue;
    }
    const titleNode = first(card, (child) => hasClass(child, "jh-movies-card-title"));
    const image =
      first(card, (child) => child.tag === "img" && hasClass(child, "jh-movies-card-image")) ||
      first(card, (child) => child.tag === "img");
    let title = clean(attribute(anchor, "aria-label"));
    if (title === "" && titleNode) {
      title = clean(nodeText(titleNode));
    }
    if (title === "" && image) {
      title = clean(attribute(image, "alt"));
    }
    if (title === "") {
      title = post.slug.replace(/^movies\//, "");
    }
    seen.add(post.slug);
    const cover = image ? absoluteUrl(attribute(image, "data-src") || attribute(image, "src"), site + "/") : "";
    const metaNode = first(card, (child) => hasClass(child, "jh-movies-card-meta"));
    const metaParts = metaNode ? clean(nodeText(metaNode)).split("·") : [];
    const studio = metaParts.length > 1 ? clean(metaParts[metaParts.length - 1]) : "";
    const rankNode = first(card, (child) => hasClass(child, "jh-movies-card-rank"));
    const rankMatch = rankNode ? /([0-9]{1,4})/.exec(clean(nodeText(rankNode))) : null;
    const drama = {
      id: host.dramaId(post.slug),
      source: host.source,
      sourceId: post.slug,
      title: truncate(title, 512),
      name: truncate(title, 512),
      cover,
      coverUrl: cover,
      channelName: siteName,
      categoryName: studio,
      sourceUrl: post.url,
    };
    if (rankMatch) {
      drama.badge = "第 " + rankMatch[1] + " 名";
    }
    items.push(drama);
    if (items.length >= 300) {
      break;
    }
  }
  return items;
}

function parseListing(body) {
  // 厂牌页同时有视频区和电影区，优先取站点主列表的视频卡片；/movies/ 系列页只有电影卡片。
  const videos = parseCards(body);
  return videos.length > 0 ? videos : parseMovieCards(body);
}

// ─── 播放器解析链路（与 javboys 模块同步：StreamTape / VOE / LuluStream / DOOD / 嵌入 / BYSE）───
function normalizeText(text) {
  return String(text === undefined || text === null ? "" : text)
    .replace(/\\\//g, "/")
    .replace(/\\u0026/gi, "&")
    .replace(/&amp;/g, "&");
}

function absoluteUrl(raw, base) {
  const value = clean(raw);
  if (value === "" || /^data:/i.test(value) || /^javascript:/i.test(value) || value.indexOf("about:") === 0) {
    return "";
  }
  try {
    return host.resolveUrl(base, value);
  } catch (error) {
    return "";
  }
}

function isMediaAddress(address) {
  const lower = String(address).toLowerCase();
  if (!/^https?:\/\//.test(lower)) {
    return false;
  }
  return (
    /\.(mp4|m3u8|webm|mpd)(?=[/?#]|$)/.test(lower) ||
    /\/get_file\//.test(lower) ||
    /\/get_video(?=[?#]|$)/.test(lower)
  );
}

function declaredHost(address) {
  let parsed;
  try {
    parsed = host.parseUrl(address);
  } catch (error) {
    return false;
  }
  const name = String(parsed.hostname || "").toLowerCase();
  for (const pattern of declaredHosts) {
    if (pattern.indexOf("*.") === 0) {
      if (name === pattern.slice(2) || name.slice(-(pattern.length - 1)) === pattern.slice(1)) {
        return true;
      }
      continue;
    }
    if (name === pattern) {
      return true;
    }
  }
  return false;
}

function hostNameOf(address) {
  try {
    return String(host.parseUrl(address).hostname || "").toLowerCase();
  } catch (error) {
    return "";
  }
}

function mediaCandidates(body) {
  const candidates = [];
  const push = (address) => {
    if (address !== "" && candidates.indexOf(address) < 0) {
      candidates.push(address);
    }
  };
  const doc = documentOf(body);
  const nodes = collect(doc, (child) => ["video", "source", "iframe", "embed", "a"].indexOf(String(child.tag || "").toLowerCase()) >= 0);
  for (const node of nodes) {
    for (const name of ["src", "data-src", "data-video", "data-url", "data-file", "href"]) {
      push(absoluteUrl(attribute(node, name), site + "/"));
    }
  }
  const pattern = /https?:\/\/[^\s"'\\<>()]+/gi;
  const text = normalizeText(body);
  let match;
  while ((match = pattern.exec(text)) !== null) {
    const address = match[0].replace(/[\\.,;]+$/, "");
    if (isMediaAddress(address)) {
      push(address);
    }
  }
  return candidates;
}

function mediaIn(body) {
  for (const address of mediaCandidates(body)) {
    if (isMediaAddress(address) && declaredHost(address)) {
      return address;
    }
  }
  return "";
}

function configMedia(body, base, trustHost) {
  const text = normalizeText(body);
  const linksMatch = /\blinks\s*=\s*\{([^}]*)\}/i.exec(text);
  const sourceMatch = /\bfile\s*:\s*((?:links\.[\w$]+\s*(?:\|\|\s*links\.[\w$]+\s*)*))/i.exec(text);
  if (!linksMatch || !sourceMatch) {
    return "";
  }
  const links = Object.create(null);
  const propertyPattern = /["']?([\w$]+)["']?\s*:\s*["']([^"']+)["']/g;
  let property;
  while ((property = propertyPattern.exec(linksMatch[1])) !== null) {
    links[property[1]] = property[2];
  }
  const referencePattern = /links\.([\w$]+)/g;
  let reference;
  while ((reference = referencePattern.exec(sourceMatch[1])) !== null) {
    const raw = links[reference[1]];
    if (!raw) {
      continue;
    }
    const address = absoluteUrl(raw, base);
    if (address !== "" && isMediaAddress(address) && (trustHost || declaredHost(address))) {
      return address;
    }
  }
  return "";
}

function keyedMedia(body, base, trustHost) {
  const text = normalizeText(body);
  const configured = configMedia(text, base, trustHost);
  if (configured !== "") {
    return configured;
  }
  const patterns = [
    /video_url\s*:\s*['"]([^'"]+)['"]/i,
    /["']file["']\s*:\s*["']([^"']+)["']/i,
    /sources\s*:\s*\[\s*\{[^}]*["']?(?:file|src)["']?\s*:\s*["']([^"']+)["']/i,
    /["']?hls["']?\s*:\s*["']([^"']+)["']/i,
    /https?:\/\/[^\s"'\\<>()]*\.m3u8[^\s"'\\<>()]*/i,
    /https?:\/\/[^\s"'\\<>()]*\.mp4[^\s"'\\<>()]*[?#][^\s"'\\<>()]*/i,
    /https?:\/\/[^\s"'\\<>()]*\.mp4(?=[^\s"'\\<>().]|$)/i,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (!match) {
      continue;
    }
    const raw = match.length > 1 && match[1] ? match[1] : match[0];
    const address = absoluteMedia(raw);
    if (/test-videos\.co\.uk/i.test(address)) {
      continue;
    }
    if (address !== "" && isMediaAddress(address) && (trustHost || declaredHost(address))) {
      return address;
    }
  }
  return "";
}

function absoluteMedia(raw) {
  let address = normalizeText(raw).trim();
  if (address.indexOf("//") === 0) {
    address = "https:" + address;
  }
  return /^https?:\/\//i.test(address) ? address : "";
}

function originOf(address) {
  try {
    const parsed = host.parseUrl(address);
    return parsed.scheme + "://" + parsed.host;
  } catch (error) {
    return "";
  }
}

function errorText(error) {
  const message = error && error.message ? String(error.message) : String(error);
  return message.length > 160 ? message.slice(0, 160) : message;
}

function playerIn(body) {
  const doc = documentOf(body);
  const frames = collect(doc, (child) => ["iframe", "embed"].indexOf(String(child.tag || "").toLowerCase()) >= 0, 8);
  for (const frame of frames) {
    for (const name of ["src", "data-src", "data-iframe", "data-player", "data-url"]) {
      const address = absoluteUrl(attribute(frame, name), site + "/");
      if (address !== "" && !isMediaAddress(address)) {
        return address;
      }
    }
  }
  const match = /https?:\/\/(?:www\.)?gayporntube\.(?:net|com)\/embed\/[0-9]{1,15}[^\s"'\\<>()]*/i.exec(normalizeText(body));
  return match ? match[0].replace(/[\\.,;]+$/, "") : "";
}

const doodHosts = ["playmogo.com", "dood.to", "dood.watch", "doodstream.com", "dood.so", "ds2play.com", "my3cloud.com"];

function isPlayerContainer(node) {
  const tokens = classTokens(node);
  return tokens.indexOf("video-player") >= 0 || tokens.indexOf("player") >= 0;
}

function playerLabel(address) {
  const name = hostNameOf(address);
  if (/streamtape\./i.test(name)) {
    return "StreamTape";
  }
  if (/1069jp|lulustream/i.test(name)) {
    return "LuluStream";
  }
  if (/playmogo|dood|ds2play|hgcloud|luluvdo|my3cloud/i.test(name)) {
    return "DOOD";
  }
  if (/1069\.website|jgvcdn|byse/i.test(name)) {
    return "BYSE";
  }
  if (/hypeboy|voe|loritrainingstate|cloudwindow/i.test(name)) {
    return "VOE";
  }
  if (/gayporntube\./i.test(name)) {
    return "嵌入";
  }
  return name;
}

// 按在当前网络环境下实际能播的概率排序：StreamTape 直链 mp4 最稳；VOE 的 HLS 走普通请求即可取到；
// LuluStream 的嵌入页校验 TLS 指纹，部分环境会 403；BYSE 对代理/VPN 出口直接限制播放。
const playerOrder = ["StreamTape", "VOE", "LuluStream", "DOOD", "嵌入", "BYSE"];

function playerRank(address) {
  const index = playerOrder.indexOf(playerLabel(address));
  return index < 0 ? playerOrder.length : index;
}

function playerEntries(body) {
  const found = [];
  const add = (raw) => {
    const address = absoluteUrl(raw, site + "/");
    if (address === "" || isMediaAddress(address) || found.indexOf(address) >= 0) {
      return;
    }
    found.push(address);
  };
  const doc = documentOf(body);
  for (const node of collect(doc, (child) => ["iframe", "embed"].indexOf(String(child.tag || "").toLowerCase()) >= 0)) {
    for (const name of ["src", "data-src"]) {
      add(attribute(node, name));
    }
  }
  for (const node of collect(doc, (child) => isPlayerContainer(child) && attribute(child, "data-src") !== "")) {
    for (const name of ["data-src", "data-iframe", "data-player", "data-url"]) {
      add(attribute(node, name));
    }
  }
  found.sort((left, right) => playerRank(left) - playerRank(right));
  return found;
}

function isDoodHost(address) {
  const name = hostNameOf(address);
  for (const pattern of doodHosts) {
    if (name === pattern || name.slice(-(pattern.length + 1)) === "." + pattern) {
      return true;
    }
  }
  return false;
}

const browserHeaders = {
  accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "accept-language": "ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7",
};

function fetchPlayerPage(address, referer) {
  const headers = Object.assign({}, browserHeaders);
  if (referer !== "") {
    headers.referer = referer;
  }
  const response = host.fetch({
    url: address,
    method: "GET",
    headers,
    followRedirects: true,
    anyStatus: true,
    timeoutMs: 40000, // VOE 嵌入页从部分地区出口要 20s 以上才返回
    limit: 4 << 20,
  });
  const finalUrl = address;
  return {
    status: parseInt(response && response.status, 10) || 0,
    location: String((response && response.headers && (response.headers.location || response.headers.Location)) || ""),
    body: String((response && response.body) || ""),
    url: finalUrl,
  };
}

function randomToken(length) {
  const alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let text = "";
  for (let index = 0; index < length; index++) {
    text += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
  }
  return text;
}

function doodMedia(address, body) {
  const pass = /\/pass_md5\/[^'"\s]+/.exec(normalizeText(body));
  if (!pass) {
    return "";
  }
  const origin = originOf(address);
  if (origin === "") {
    return "";
  }
  let base = "";
  try {
    base = String(fetchPlayerPage(origin + pass[0], address).body).trim();
  } catch (error) {
    return "";
  }
  if (!/^https?:\/\//.test(base)) {
    return "";
  }
  const token = pass[0].slice(pass[0].lastIndexOf("/") + 1);
  return base + randomToken(10) + "?token=" + token + "&expiry=" + Date.now();
}

function redirectTarget(body, base) {
  const text = normalizeText(body);
  const meta = /http-equiv=["']?refresh["']?[^>]*content=["'][^"']*url=([^"'>\s]+)/i.exec(text);
  if (meta) {
    return absoluteUrl(meta[1], base);
  }
  const assigned = /(?:window\.)?location(?:\.href)?\s*=\s*["']([^"']+)["']/i.exec(text);
  if (assigned) {
    return absoluteUrl(assigned[1], base);
  }
  const replaced = /location\.replace\(\s*["']([^"']+)["']/i.exec(text);
  return replaced ? absoluteUrl(replaced[1], base) : "";
}

const packedPattern = /eval\(function\(p,a,c,k,e,d\)\{[\s\S]*?\}\('([\s\S]*?)',([0-9]+),([0-9]+),'([\s\S]*?)'\.split\('\|'\)/g;

function unpackedScripts(body) {
  const sources = [];
  const text = String(body);
  packedPattern.lastIndex = 0;
  let match;
  while ((match = packedPattern.exec(text)) !== null) {
    const radix = parseInt(match[2], 10) || 62;
    const count = parseInt(match[3], 10) || 0;
    const words = match[4].split("|");
    const token = (value) => {
      let name = "";
      let number = value;
      while (true) {
        const digit = number % radix;
        name = (digit > 35 ? String.fromCharCode(digit + 29) : digit.toString(36)) + name;
        number = Math.floor(number / radix);
        if (number <= 0) {
          break;
        }
      }
      return name;
    };
    let source = match[1];
    for (let index = count - 1; index >= 0; index--) {
      if (words[index]) {
        const replacement = words[index];
        source = source.replace(new RegExp("\\b" + token(index) + "\\b", "g"), () => replacement);
      }
    }
    sources.push(source);
  }
  return sources;
}

function packedMedia(body) {
  for (const source of unpackedScripts(body)) {
    const media = keyedMedia(source, "", false);
    if (media !== "") {
      return media;
    }
  }
  return "";
}

function packedPlayerMedia(body, base) {
  for (const source of unpackedScripts(body)) {
    const media = keyedMedia(source, base, true);
    if (media !== "") {
      return media;
    }
  }
  return "";
}

function evaluateLinkExpression(expression) {
  const tokens = [];
  const pattern = /'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|(\()|(\))|(\+)|\.(\w+)\(\s*(-?\d+)\s*(?:,\s*(-?\d+)\s*)?\)/g;
  let match;
  while ((match = pattern.exec(expression)) !== null) {
    if (match[1] !== undefined || match[2] !== undefined) {
      const literal = match[1] !== undefined ? match[1] : match[2];
      tokens.push({ kind: "text", value: literal.replace(/\\(["'\\])/g, "$1") });
    } else if (match[3] !== undefined) {
      tokens.push({ kind: "(" });
    } else if (match[4] !== undefined) {
      tokens.push({ kind: ")" });
    } else if (match[5] !== undefined) {
      tokens.push({ kind: "+" });
    } else {
      tokens.push({ kind: "cut", name: match[6], start: parseInt(match[7], 10), end: match[8] === undefined ? NaN : parseInt(match[8], 10) });
    }
  }
  let index = 0;
  let literals = 0;
  const applyCut = (value, cut) => {
    const length = Array.from(value).length;
    const end = Number.isNaN(cut.end) ? undefined : cut.end;
    if (cut.name === "slice") {
      return value.slice(cut.start, end);
    }
    if (cut.name === "substring" || cut.name === "substr") {
      const start = Math.max(0, Math.min(cut.start, length));
      if (end === undefined) {
        return value.substring(start);
      }
      return value.substring(start, Math.max(start, Math.min(end, length)));
    }
    return value;
  };
  const parseTerm = () => {
    let value = "";
    const token = tokens[index];
    if (!token) {
      return "";
    }
    if (token.kind === "text") {
      index += 1;
      value = token.value;
      literals += 1;
    } else if (token.kind === "(") {
      index += 1;
      value = parseExpression();
      if (tokens[index] && tokens[index].kind === ")") {
        index += 1;
      }
    } else {
      return "";
    }
    while (tokens[index] && tokens[index].kind === "cut") {
      value = applyCut(value, tokens[index]);
      index += 1;
    }
    return value;
  };
  const parseExpression = () => {
    let value = parseTerm();
    while (tokens[index] && tokens[index].kind === "+") {
      index += 1;
      value += parseTerm();
    }
    return value;
  };
  const result = parseExpression();
  return literals > 0 ? result : "";
}

const base64Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function base64Bytes(text) {
  const cleanText = String(text).replace(/[^A-Za-z0-9+/]/g, "");
  const bytes = [];
  let buffer = 0;
  let bits = 0;
  for (let index = 0; index < cleanText.length; index += 1) {
    buffer = (buffer << 6) | base64Alphabet.indexOf(cleanText.charAt(index));
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return bytes;
}

function utf8Text(bytes) {
  let text = "";
  for (let index = 0; index < bytes.length; ) {
    const first = bytes[index];
    let code = first;
    let length = 1;
    if (first >= 0xf0 && first <= 0xf7) {
      code = first & 0x07;
      length = 4;
    } else if (first >= 0xe0 && first <= 0xef) {
      code = first & 0x0f;
      length = 3;
    } else if (first >= 0xc0 && first <= 0xdf) {
      code = first & 0x1f;
      length = 2;
    }
    for (let offset = 1; offset < length && index + offset < bytes.length; offset += 1) {
      code = (code << 6) | (bytes[index + offset] & 0x3f);
    }
    index += length;
    text += code > 0xffff ? String.fromCharCode(0xd800 + ((code - 0x10000) >> 10), 0xdc00 + ((code - 0x10000) & 0x3ff)) : String.fromCharCode(code);
  }
  return text;
}

// VOE 嵌入页：播放地址藏在 <script type="application/json">["…"]</script> 里，
// 解码顺序与站点 loader 一致：ROT13 → 分隔符替换 → base64 → 每字节减 3 → 反转 → base64 → JSON。
function voeConfig(body) {
  const text = normalizeText(body);
  const blob = /<script[^>]*type=["']application\/json["'][^>]*>\s*(\[[\s\S]*?\])\s*<\/script>/i.exec(text);
  if (!blob) {
    return null;
  }
  let cipher = "";
  try {
    const parsed = JSON.parse(blob[1]);
    if (Array.isArray(parsed) && typeof parsed[0] === "string") {
      cipher = parsed[0];
    }
  } catch (error) {
    return null;
  }
  if (cipher.length < 40) {
    return null;
  }
  const rotated = cipher.replace(/[A-Za-z]/g, (letter) => {
    const base = letter <= "Z" ? 65 : 97;
    return String.fromCharCode((letter.charCodeAt(0) - base + 13) % 26 + base);
  });
  let flat = rotated;
  for (const separator of ["@$", "^^", "~@", "%?", "*~", "!!", "#&"]) {
    flat = flat.split(separator).join("_");
  }
  flat = flat.split("_").join("");
  const shifted = base64Bytes(flat).map((value) => value - 3);
  if (shifted.some((value) => value < 0 || value > 0xff)) {
    return null;
  }
  const reversed = shifted.reverse().map((value) => String.fromCharCode(value)).join("");
  try {
    const config = JSON.parse(utf8Text(base64Bytes(reversed)));
    return config && typeof config === "object" ? config : null;
  } catch (error) {
    return null;
  }
}

function voeMedia(body, address) {
  const config = voeConfig(body);
  if (!config) {
    return "";
  }
  const candidates = [];
  if (typeof config.source === "string") {
    candidates.push(config.source);
  }
  if (typeof config.file === "string") {
    candidates.push(config.file);
  }
  if (typeof config.direct_access_url === "string" && config.direct_access_allowed === true) {
    candidates.push(config.direct_access_url);
  }
  if (Array.isArray(config.fallback)) {
    for (const item of config.fallback) {
      candidates.push(typeof item === "string" ? item : item && item.file);
    }
  }
  for (const candidate of candidates) {
    const media = absoluteMedia(candidate || "");
    if (media !== "" && isMediaAddress(media)) {
      return media;
    }
  }
  return "";
}

function voeReferer(body, address) {
  const text = normalizeText(body);
  const roots = [/var\s+cdn_root\s*=\s*["']([^"']+)["']/i, /<meta[^>]*content=["']([^"']*\/e\/[^"']*)["'][^>]*>/i];
  for (const pattern of roots) {
    const match = pattern.exec(text);
    const origin = match ? originOf(absoluteMedia(match[1]) || "") : "";
    if (origin !== "") {
      return origin + "/";
    }
  }
  return originOf(address) ? originOf(address) + "/" : address;
}

function streamtapeMedia(body, address) {
  const text = normalizeText(body);
  if (!/streamtape\./i.test(text)) {
    return "";
  }
  let link = "";
  const assigned = /getElementById\(\s*["']robotlink["']\s*\)\s*\.innerHTML\s*=\s*([^;]+);/i.exec(text);
  if (assigned) {
    link = evaluateLinkExpression(assigned[1]);
  }
  if (link === "") {
    const staticLink = /id=["']robotlink["'][^>]*>([^<]+)</i.exec(text);
    link = staticLink ? clean(staticLink[1]) : "";
  }
  if (link === "") {
    return "";
  }
  link = link.trim();
  if (/^\/+(?:www\.)?streamtape\.com\//i.test(link)) {
    link = "https://" + link.replace(/^\/+/, "");
  } else if (/^\/\//.test(link)) {
    link = "https:" + link;
  } else if (link.charAt(0) === "/") {
    link = "https://streamtape.com" + link;
  }
  if (!/^https?:\/\/(?:[\w-]+\.)*streamtape\.com\/get_video\?/i.test(link)) {
    return "";
  }
  if (!/[?&]stream=/.test(link)) {
    link += (link.indexOf("?") < 0 ? "?" : "&") + "stream=1";
  }
  const origin = originOf(address);
  return origin !== "" && /streamtape\./i.test(origin) ? link : "";
}

function resolvePlayer(address, referer, depth) {
  if (address === "" || depth > 3) {
    return { media: "", referer: "", reason: "没有可用的播放器地址" };
  }
  if (isMediaAddress(address)) {
    return { media: address, referer, reason: "" };
  }
  const name = hostNameOf(address);
  let page = null;
  try {
    page = fetchPlayerPage(address, referer);
  } catch (error) {
    return { media: "", referer: "", reason: name + " 打不开（" + errorText(error) + "）" };
  }
  const body = page.body;
  if (body === "") {
    return { media: "", referer: "", reason: name + " 返回了空页面（状态 " + page.status + "）" };
  }
  const pass = /\/pass_md5\//.test(normalizeText(body));
  if (pass || isDoodHost(address)) {
    const media = doodMedia(address, body);
    if (media !== "") {
      return { media, referer: address, reason: "" };
    }
    if (/captcha-player|turnstile|g-recaptcha/i.test(body)) {
      return { media: "", referer: "", reason: name + " 要求人机验证（当前网络出口被 DoodStream 限制），换一条线路" };
    }
    if (pass) {
      return { media: "", referer: "", reason: name + " 的 pass_md5 没有取到直链" };
    }
  }
  const voe = voeMedia(body, address);
  if (voe !== "") {
    return { media: voe, referer: voeReferer(body, address), reason: "" };
  }
  const media = streamtapeMedia(body, address) || keyedMedia(body, address) || packedPlayerMedia(body, address) || packedMedia(body) || mediaIn(body);
  if (media !== "") {
    return { media, referer: address, reason: "" };
  }
  if (/vpn access is not allowed|VPN 连接/i.test(body)) {
    return { media: "", referer: "", reason: name + " 限制代理/VPN 出口播放（发布者设置），换一条线路" };
  }
  if (/not allowed to watch/i.test(body)) {
    return { media: "", referer: "", reason: name + " 拒绝了这个请求（嵌入白名单），换一条线路" };
  }
  const next = page.location !== "" ? absoluteUrl(page.location, address) : "";
  if (next !== "" && next !== address) {
    return resolvePlayer(next, address, depth + 1);
  }
  const redirected = redirectTarget(body, address);
  if (redirected !== "" && redirected !== address) {
    return resolvePlayer(redirected, address, depth + 1);
  }
  const frame = playerIn(body);
  if (frame !== "" && frame !== address) {
    return resolvePlayer(frame, address, depth + 1);
  }
  return { media: "", referer: "", reason: name + " 的页面里没有播放地址" };
}

function metaContent(body, property) {
  const pattern = new RegExp(
    '<meta[^>]*property=["\']' + property + '["\'][^>]*content=["\']([^"\']*)["\']',
    "i"
  );
  const match = String(body).match(pattern);
  if (match) {
    return clean(match[1]);
  }
  const reversed = new RegExp(
    '<meta[^>]*content=["\']([^"\']*)["\'][^>]*property=["\']' + property + '["\']',
    "i"
  );
  const other = String(body).match(reversed);
  return other ? clean(other[1]) : "";
}

// 详情页字段（演员 / 片商 / 简介 / 时长）：javboys、gaypornhot、netfuck 共用同一套 WordPress 主题，
// 下面 mainDetailNode / detailMetaEntries / detailDescription / detailDuration / detailPage 在三个模块里必须逐字一致，
// 改一处就三处同步；站点 DOM 对照和变更步骤见仓库 docs/detail-fields.md。
// 正文区：javboys 是 .single-detail（演员/片商在 .post-info 的 span.meta，简介在 .description-content，没有时长）；
// gaypornhot/netfuck 是 aside.video-info-box（演员/片商在 .video-info-taxonomy 的 p 行，简介在 .video-info-description，
// 时长在 .video-info-meta）。演员链接是 /tag/（或 /model/），片商链接是 /category/（或 /studio/、/series/）。
// 页面下方"相关影片"的卡片也带 .video-categories/.video-tags/.time-desc，从全页取会把第一部相关影片的
// 片商/演员/时长当成当前影片的（gaypornhot 0.1.6 与 netfuck 0.1.5 就是这么错的），所以字段一律限定在正文区里取。
function mainDetailNode(doc) {
  return first(doc, (node) => hasClass(node, "single-detail")) || first(doc, (node) => hasClass(node, "video-info-box"));
}

function detailMetaEntries(node) {
  // javboys：.post-info 下每个 span.meta 是一行 "포르노 스타 ： <a>演员</a>" / "크리에이터 ： <a>片商</a>"。
  // gaypornhot/netfuck：.video-info-taxonomy 下每个 p 是一行 "Stars:" / "Pornstars:" / "Studio:" / "Category:"。
  const actors = [];
  const makers = [];
  if (!node) {
    return { actors, makers };
  }
  const postInfo = first(node, (child) => hasClass(child, "post-info"));
  const taxonomy = postInfo ? null : first(node, (child) => hasClass(child, "video-info-taxonomy"));
  let rows = [];
  if (postInfo) {
    rows = collect(postInfo, (child) => hasClass(child, "meta") && !hasClass(child, "meta-info"), 8);
  } else if (taxonomy) {
    rows = collect(taxonomy, (child) => child.tag === "p", 8);
  }
  for (const row of rows) {
    const labelNode = first(row, (child) => hasClass(child, "meta-info") || child.tag === "strong");
    const label = labelNode ? clean(nodeText(labelNode)) : "";
    const anchorTarget = /star|actor|model|演员|포르노/i.test(label) ? actors : makers;
    for (const anchor of collect(row, (child) => child.tag === "a", 12)) {
      const name = clean(nodeText(anchor));
      if (name === "" || Array.from(name).length > 40) {
        continue;
      }
      // 链接路径优先：/tag/、/model/ 是演员；/category/、/studio/、/series/ 是片商。
      // 链接看不出来时按标签文字兜底，站点换语言只影响标签，不影响链接。
      const href = attribute(anchor, "href");
      let target;
      if (/\/(tag|model)\//i.test(href)) {
        target = actors;
      } else if (/\/(category|studio|series)\//i.test(href)) {
        target = makers;
      } else {
        target = anchorTarget;
      }
      if (target.indexOf(name) < 0) {
        target.push(name);
      }
    }
  }
  // 兜底：正文区没有可识别的行时按链接路径区分。
  if (actors.length === 0 && makers.length === 0) {
    for (const anchor of collect(node, (child) => child.tag === "a" && /\/(tag|category|studio|series|model)\//i.test(attribute(child, "href")), 24)) {
      const name = clean(nodeText(anchor));
      if (name === "" || Array.from(name).length > 40) {
        continue;
      }
      const target = /\/(tag|model)\//i.test(attribute(anchor, "href")) ? actors : makers;
      if (target.indexOf(name) < 0) {
        target.push(name);
      }
    }
  }
  return { actors, makers };
}

function detailDescription(node) {
  if (!node) {
    return "";
  }
  const content = first(node, (child) => hasClass(child, "description-content") || hasClass(child, "video-info-description"));
  const paragraphs = [];
  if (content) {
    for (const paragraph of collect(content, (child) => child.tag === "p" || child.tag === "li", 40)) {
      const text = clean(nodeText(paragraph));
      if (text !== "" && !/^(show\s*more|더보기)\s*[:：]?$/i.test(text) && paragraphs.indexOf(text) < 0) {
        paragraphs.push(text);
      }
    }
  }
  if (paragraphs.length === 0 && content) {
    // 简介没有分段（或站点用 <br> 分行）时退回整块文本，去掉 "Show more" / "더보기 ：" 前缀。
    const text = clean(nodeText(content)).replace(/^(show\s*more|더보기)\s*[:：]\s*/i, "");
    if (text !== "") {
      paragraphs.push(text);
    }
  }
  return truncate(paragraphs.join("\n"), 1500);
}

function detailDuration(node) {
  // gaypornhot/netfuck 的正文区里 .video-info-meta 是 "Duration: HD 32:18"；javboys 没有这一块，返回空，保留列表页时长。
  const meta = node ? first(node, (child) => hasClass(child, "video-info-meta")) : null;
  return meta ? durationText(clean(nodeText(meta))) : "";
}

function detailPage(slug) {
  const address = site + "/" + sourceIdPath(slug) + "/";
  const response = host.fetchText({ url: address, referer: site + "/" });
  const body = response.body;
  const doc = documentOf(body);
  const main = mainDetailNode(doc);
  const scope = main || doc;
  const mainTitle = first(scope, (node) => node.tag === "h1");
  let title = mainTitle ? clean(nodeText(mainTitle)) : "";
  if (title === "") {
    const headings = collect(doc, (node) => node.tag === "h1", 2);
    title = headings.length > 0 ? clean(nodeText(headings[0])) : "";
  }
  if (title === "") {
    title = metaContent(body, "og:title").replace(/\s*[|｜]\s*[^|｜]*$/, "").trim();
  }
  if (title === "") {
    title = slug;
  }
  let cover = metaContent(body, "og:image");
  if (cover !== "") {
    try {
      cover = host.resolveUrl(site + "/", cover);
    } catch (error) {
      cover = "";
    }
  }
  if (cover === "" && main) {
    cover = cardCover(main);
  }
  const meta = detailMetaEntries(main);
  const actors = meta.actors.slice(0, 12);
  const categories = meta.makers.slice(0, 6);
  const duration = detailDuration(main);
  const description = detailDescription(main);
  const intro = categories.length > 0 || actors.length > 0
    ? "片商：" + categories.join(" / ") + (actors.length > 0 ? "。演员：" + actors.join("、") : "")
    : "";
  const tags = categories.concat(actors).filter((entry, index, all) => all.indexOf(entry) === index).slice(0, 12);
  const descParts = [];
  if (intro !== "") {
    descParts.push(intro);
  }
  if (description !== "") {
    descParts.push(description);
  }
  const desc = descParts.join("\n");
  return {
    body,
    drama: {
      id: host.dramaId(slug),
      source: host.source,
      sourceId: slug,
      title: truncate(title, 512),
      name: truncate(title, 512),
      desc: truncate(desc, 1600),
      intro,
      cover,
      coverUrl: cover,
      channelName: siteName,
      categoryName: categories.length > 0 ? categories[0] : "",
      tags,
      remark: duration,
      duration,
      sourceUrl: address,
    },
  };
}

function readCachedCategories() {
  const cached = host.cacheGet(categoriesCacheKey);
  if (typeof cached !== "string" || cached === "") {
    return null;
  }
  try {
    const parsed = JSON.parse(cached);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : null;
  } catch (error) {
    return null;
  }
}

// 厂牌从站点的 WordPress REST 接口现取，分类走首页栏目。
function fetchTaxonomy(endpoint) {
  const raw = [];
  for (let step = 1; step <= 5; step++) {
    const response = host.fetchText({ url: endpoint + "&page=" + step + taxonomyFields, referer: site + "/" });
    let list = null;
    try {
      list = JSON.parse(response.body);
    } catch (error) {
      break;
    }
    if (!Array.isArray(list) || list.length === 0) {
      break;
    }
    for (const entry of list) {
      raw.push(entry);
    }
    if (list.length < 100) {
      break;
    }
  }
  return raw;
}

function sortedTaxonomyItems(items) {
  items.sort((left, right) => {
    if (right.count !== left.count) {
      return right.count - left.count;
    }
    return left.name < right.name ? -1 : left.name > right.name ? 1 : 0;
  });
  return items.map((item) => ({ id: item.id, name: item.name }));
}

// 分类标签按首页的栏目来：首页每个 jhlp-ranking 区块都有标题和「View All」分类链接，
// 直接按这些区块生成，不再拉 WordPress 的全量分类（129 个太多）。
function homeCategoryItems(body) {
  const items = [];
  const seen = new Set();
  const sections = collect(documentOf(body), (node) => node.tag === "section" && hasClass(node, "jhlp-ranking"));
  for (const section of sections) {
    const link = first(section, (node) => node.tag === "a" && hasClass(node, "jhlp-view-all"));
    if (!link) {
      continue;
    }
    let parsed;
    try {
      parsed = host.parseUrl(host.resolveUrl(site + "/", attribute(link, "href")));
    } catch (error) {
      continue;
    }
    const path = String(parsed.path || "").replace(/^\/+|\/+$/g, "");
    if (path.indexOf("category/") !== 0) {
      continue; // /videos/ 就是「最新视频」，不重复出标签
    }
    const category = path.slice("category/".length);
    if (category === "" || category === "movies") {
      continue;
    }
    const id = category.replace(/\//g, "~");
    if (seen.has(id)) {
      continue;
    }
    seen.add(id);
    const titleNode = first(section, (node) => node.tag === "h2" && hasClass(node, "jhvr-title"));
    const name = titleNode ? clean(nodeText(titleNode)) : category;
    items.push({ id, name: truncate("分类 · " + (name || category), 40) });
  }
  return items;
}

function studioTaxonomyItems(raw) {
  const items = [];
  const seen = new Set();
  for (const entry of raw) {
    const count = parseInt(String(entry && entry.count), 10) || 0;
    const slug = clean(entry && entry.slug);
    if (count <= 0 || slug === "" || !slugPattern.test(slug) || seen.has(slug)) {
      continue;
    }
    seen.add(slug);
    const name = clean(entry && entry.name) || slug;
    items.push({ id: studioPrefix + slug, name: truncate("厂牌 · " + name, 40), count });
  }
  return sortedTaxonomyItems(items);
}

// TOP 20 Rankings 直接用首页面板：面板里的名次是站点点名的，保证第 1 名也在列表里。
function parseTopRankingList(body, period) {
  const document = documentOf(body);
  let section = null;
  for (const candidate of collect(document, (node) => node.tag === "section" && hasClass(node, "jhvr-ranking"))) {
    if (clean(nodeText(candidate)).indexOf("TOP 20") >= 0) {
      section = candidate;
      break;
    }
  }
  if (!section) {
    return [];
  }
  const panel = first(section, (node) => node.tag === "div" && attribute(node, "data-jhvr-panel") === period);
  if (!panel) {
    return [];
  }
  const items = [];
  const seen = new Set();
  for (const card of collect(panel, (node) => node.tag === "article" && hasClass(node, "jhvr-card"))) {
    const anchor = first(card, (node) => node.tag === "a" && hasClass(node, "jhvr-thumb-link"));
    if (!anchor) {
      continue;
    }
    const post = postFromHref(attribute(anchor, "href"));
    if (!post || seen.has(post.slug)) {
      continue;
    }
    seen.add(post.slug);
    const image = first(card, (node) => node.tag === "img");
    const cover = image ? absoluteUrl(attribute(image, "src") || attribute(image, "data-src"), site + "/") : "";
    const titleNode = first(card, (node) => node.tag === "h3" && hasClass(node, "jhvr-card-title"));
    let title = clean(attribute(anchor, "title"));
    if (title === "" && titleNode) {
      title = clean(nodeText(titleNode));
    }
    if (title === "") {
      title = post.slug;
    }
    const rankNode = first(card, (node) => hasClass(node, "jhvr-rank-number"));
    const rank = rankNode ? clean(nodeText(rankNode)) : "";
    const durationNode = first(card, (node) => hasClass(node, "jhvr-duration"));
    const duration = durationNode ? durationText(clean(nodeText(durationNode))) : "";
    const drama = {
      id: host.dramaId(post.slug),
      source: host.source,
      sourceId: post.slug,
      title: truncate(title, 512),
      name: truncate(title, 512),
      cover,
      coverUrl: cover,
      channelName: siteName,
      categoryName: "",
      sourceUrl: post.url,
      remark: duration,
    };
    if (/^[0-9]{1,3}$/.test(rank)) {
      drama.badge = "第 " + rank + " 名";
    }
    items.push(drama);
  }
  return items;
}

function topRankingPage(category) {
  const period = topRankingPeriods[category];
  const key = topRankingCachePrefix + period;
  const cached = host.cacheGet(key);
  if (typeof cached === "string" && cached !== "") {
    try {
      const items = JSON.parse(cached);
      if (Array.isArray(items) && items.length > 0) {
        return { items, hasMore: false };
      }
    } catch (error) {
      // 缓存坏了就重新取
    }
  }
  let items = [];
  try {
    const response = host.fetchText({ url: site + "/", referer: site + "/" });
    items = parseTopRankingList(response.body, period);
    if (items.length > 0) {
      host.cacheSet(key, JSON.stringify(items), topRankingCacheTTL);
    }
  } catch (error) {
    host.log(siteName + " TOP20 排行取失败：" + errorText(error));
  }
  return { items, hasMore: false };
}

function remoteCategories() {
  const items = [];
  try {
    const response = host.fetchText({ url: site + "/", referer: site + "/" });
    for (const entry of homeCategoryItems(response.body)) {
      items.push(entry);
    }
  } catch (error) {
    host.log(siteName + " 首页分类取失败：" + errorText(error));
  }
  try {
    for (const entry of studioTaxonomyItems(fetchTaxonomy(studiosEndpoint))) {
      items.push(entry);
    }
  } catch (error) {
    host.log(siteName + " 厂牌列表取失败：" + errorText(error));
  }
  return items;
}

function dramaSourceId(task) {
  const prefix = host.source + ":";
  const value = task && typeof task.dramaId === "string" ? task.dramaId : "";
  if (value.indexOf(prefix) !== 0) {
    return "";
  }
  const slug = value.slice(prefix.length).trim();
  return sourceIdPattern.test(slug) ? slug : "";
}

function playerAddressOf(chapter) {
  const videoUrl = chapter && typeof chapter.videoUrl === "string" ? chapter.videoUrl : "";
  if (videoUrl.indexOf(embedScheme) === 0) {
    const value = videoUrl.slice(embedScheme.length).trim();
    if (/^https?:\/\//i.test(value)) {
      return value;
    }
    if (/^[0-9]{1,15}$/.test(value)) {
      return embedPagePrefix + value;
    }
    return "";
  }
  const pageUrl = chapter && typeof chapter.pageUrl === "string" ? chapter.pageUrl : "";
  return /^https?:\/\//i.test(pageUrl) ? pageUrl : "";
}

module.exports = {
  validCategory(category) {
    if (typeof category !== "string") {
      return false;
    }
    const value = category.trim();
    if (
      value === "" ||
      value === latestCategoryId ||
      value === "new-movies" ||
      value === "old-movies" ||
      isRankingCategory(value) ||
      countryPaths[value] !== undefined
    ) {
      return true;
    }
    if (value.indexOf(studioPrefix) === 0) {
      return slugPattern.test(value.slice(studioPrefix.length));
    }
    return categoryPathSlug(value) !== "";
  },

  categories() {
    const cached = readCachedCategories();
    if (cached !== null) {
      return cached;
    }
    const items = specialCategories.slice();
    const extra = remoteCategories();
    for (const entry of extra) {
      items.push({ id: entry.id, name: entry.name });
    }
    if (extra.length > 0) {
      try {
        host.cacheSet(categoriesCacheKey, JSON.stringify(items), categoriesCacheTTL);
      } catch (error) {
        host.log(siteName + " 分类缓存写入失败：" + errorText(error));
      }
    }
    return items;
  },

  catalogPage(page, category) {
    if (isRankingCategory(category)) {
      return page >= 1 ? topRankingPage(category) : { items: [], hasMore: false };
    }
    const path = categoryPath(category);
    if (path === "") {
      throw new Error(siteName + "没有分类 " + category);
    }
    if (!(page >= 1) || page > pageLimit) {
      return { items: [], hasMore: false };
    }
    const previous = readPageSignature(category);
    let response = fetchPage(pagePath(path, page));
    let items = parseListing(response.body);
    if (page > 1) {
      const current = pageSignature(items);
      const stale =
        items.length === 0 || (previous !== null && previous.page === page - 1 && previous.signature === current);
      if (stale) {
        const fallback = fetchPage(alternatePagePath(path, page));
        const other = parseListing(fallback.body);
        if (other.length > 0 && pageSignature(other) !== current) {
          response = fallback;
          items = other;
        }
      }
    }
    const signature = pageSignature(items);
    const repeated = previous !== null && previous.page === page - 1 && previous.signature === signature;
    writePageSignature(category, page, signature);
    return {
      items,
      hasMore: items.length > 0 && !repeated && (paginationHint(response.body, page) || items.length >= gridPageSize),
    };
  },

  search(page, query) {
    const keyword = clean(query);
    if (!(page >= 1) || keyword === "" || page > 200) {
      return { items: [], hasMore: false };
    }
    const response = fetchPage(searchPath(keyword, page));
    const items = parseCards(response.body);
    return {
      items,
      hasMore: items.length > 0 && (paginationHint(response.body, page) || items.length >= gridPageSize),
    };
  },

  detail(sourceId) {
    const slug = String(sourceId || "").trim();
    if (!sourceIdPattern.test(slug)) {
      throw new Error(siteName + "影片地址无效");
    }
    const page = detailPage(slug);
    const entries = playerEntries(page.body);
    const chapters = [];
    for (const address of entries) {
      chapters.push({
        id: host.chapterId(slug, String(chapters.length + 1)),
        source: host.source,
        title: "线路 " + (chapters.length + 1) + " · " + playerLabel(address),
        currentEpisode: chapters.length + 1,
        pageUrl: site + "/" + sourceIdPath(slug) + "/",
        referer: site + "/",
        videoUrl: embedScheme + address,
      });
    }
    if (chapters.length === 0) {
      chapters.push({
        id: host.chapterId(slug, "1"),
        source: host.source,
        title: truncate(page.drama.title, 128),
        currentEpisode: 1,
        pageUrl: site + "/" + sourceIdPath(slug) + "/",
        referer: site + "/",
        videoUrl: "",
      });
    }
    page.drama.totalEpisode = chapters.length;
    page.drama.episodeCount = chapters.length;
    return { drama: page.drama, chapters };
  },

  resolveMedia(task) {
    const slug = dramaSourceId(task);
    if (slug === "") {
      throw new Error(siteName + "播放信息无效，请刷新详情后重试");
    }
    const reasons = [];
    const stored = playerAddressOf((task && task.chapter) || {});
    if (stored !== "") {
      const result = resolvePlayer(stored, site + "/", 0);
      if (result.media !== "") {
        return host.prepareWebMedia({ url: result.media, referer: result.referer || site + "/" }, siteName);
      }
      if (result.reason !== "") {
        reasons.push(result.reason);
      }
    }
    let body = "";
    try {
      body = detailPage(slug).body;
    } catch (error) {
      reasons.push("详情页打不开（" + errorText(error) + "）");
    }
    for (const address of playerEntries(body)) {
      const result = resolvePlayer(address, site + "/", 0);
      if (result.media !== "") {
        return host.prepareWebMedia({ url: result.media, referer: result.referer || site + "/" }, siteName);
      }
      if (result.reason !== "") {
        reasons.push(result.reason);
      }
    }
    const summary = reasons.filter((item, index, all) => all.indexOf(item) === index).slice(0, 4).join("；");
    host.log(siteName + " 线路全部失败：" + (summary || "详情页里没有播放器"));
    throw new Error(siteName + "没有找到播放地址：" + (summary || "详情页里没有播放器"));
  },
};
