const sitePorngay = "https://porngay.com";
const siteGayporn = "https://gayporn.com";
const siteName = "PornGay + GayPorn";
const homeRefererPorngay = sitePorngay + "/";
const homeRefererGayporn = siteGayporn + "/";

const listCount = 40;
const pageLimit = 400;
const searchPageLimit = 200;

const categoriesCacheKey = "categories-v2";
const categoriesCacheTTL = 12 * 60 * 60 * 1000;
const pageStatePrefix = "page-";

const categoryTypeCacheKey = "categoryTypes";
const categoryTypeCacheTTL = 12 * 60 * 60 * 1000;

const builtinCategories = [
  { id: "", name: "最新" },
  { id: "best", name: "最佳" },
];

const slugPatternPorngay = /^[a-z0-9][a-z0-9-]{0,180}$/;
const slugPatternGayporn = /^[a-z0-9][a-z0-9-]{0,300}$/;
const channelPrefixPorngay = "/channels/";
const channelPrefixGayporn = "/channels/";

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
  const trimmed = clean(text);
  const characters = Array.from(trimmed);
  return characters.length <= limit ? trimmed : characters.slice(0, limit).join("") + "…";
}

function digitsOf(value) {
  const text = clean(value);
  return /^[0-9]{1,18}$/.test(text) ? text : "";
}

function errorText(error) {
  const message = error && error.message ? String(error.message) : String(error);
  return message.length > 160 ? message.slice(0, 160) : message;
}

function normalizeDuration(value) {
  const text = clean(value);
  const match = /^([0-9]{1,2}):([0-9]{2})(?::([0-9]{2}))?$/.exec(text);
  if (!match) {
    return "";
  }
  const head = match[1].length === 1 ? "0" + match[1] : match[1];
  return match[3] === undefined ? head + ":" + match[2] : head + ":" + match[2] + ":" + match[3];
}

function classTokens(node) {
  const value = node && node.attrs ? node.attrs.class : "";
  return typeof value === "string" && value !== "" ? value.split(/\s+/) : [];
}

function hasClass(node, name) {
  return classTokens(node).indexOf(name) >= 0;
}

function attribute(node, name) {
  const value = node && node.attrs ? node.attrs[name] : "";
  return typeof value === "string" ? value : "";
}

function nodeText(node) {
  let text = "";
  const stack = [node];
  while (stack.length > 0) {
    const current = stack.pop();
    const tag = String(current.tag || "").toLowerCase();
    if (tag === "script" || tag === "style") {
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

function fetchHtml(url, referer) {
  let response = null;
  try {
    response = host.fetch({
      url: url,
      method: "GET",
      headers: {
        accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "accept-language": "en-US,en;q=0.9",
        referer: referer || homeRefererPorngay,
      },
      followRedirects: true,
      anyStatus: true,
      timeoutMs: 20000,
      limit: 8 << 20,
    });
  } catch (error) {
    throw new Error(siteName + " 页面读取失败：" + errorText(error));
  }
  const status = parseInt(response && response.status, 10) || 0;
  const body = String((response && response.body) || "");
  if (status >= 400) {
    throw new Error(siteName + " 返回状态 " + status);
  }
  if (body === "") {
    throw new Error(siteName + " 返回空页面");
  }
  return body;
}

function documentOf(body) {
  return host.parseHtml(body);
}

function isPorngaySlug(slug) {
  return /-[0-9]{1,18}$/.test(slug);
}

function isGaypornSlug(slug) {
  return !isPorngaySlug(slug) && slugPatternGayporn.test(slug);
}

function siteOfSlug(slug) {
  if (isPorngaySlug(slug)) return "porngay";
  if (isGaypornSlug(slug)) return "gayporn";
  return "porngay";
}

function baseUrlOf(site) {
  return site === "porngay" ? sitePorngay : siteGayporn;
}

function refererOf(site) {
  return site === "porngay" ? homeRefererPorngay : homeRefererGayporn;
}

function slugOfVideoHrefPorngay(href) {
  const text = String(href === undefined || href === null ? "" : href).trim();
  const match = /\/videos\/([A-Za-z0-9._~%-]{1,200})\/?$/i.exec(text);
  if (!match) return "";
  let slug = match[1];
  try { slug = decodeURIComponent(slug); } catch (error) { return ""; }
  return slugPatternPorngay.test(slug) && /-[0-9]{1,18}$/.test(slug) ? slug : "";
}

function slugOfVideoHrefGayporn(href) {
  const text = String(href === undefined || href === null ? "" : href).trim();
  const match = /\/video\/([A-Za-z0-9._~%-]{1,200})\/?$/i.exec(text);
  if (!match) return "";
  let slug = match[1];
  try { slug = decodeURIComponent(slug); } catch (error) { return ""; }
  return slugPatternGayporn.test(slug) ? slug : "";
}

function videoIdOfSlug(slug) {
  const match = /-([0-9]{1,18})$/.exec(String(slug));
  return match ? match[1] : "";
}

function categorySlugOfHrefPorngay(href) {
  const text = String(href === undefined || href === null ? "" : href).trim();
  const match = /\/categories\/([A-Za-z0-9-]{1,80})\/?$/.exec(text);
  if (!match) return "";
  const slug = match[1].toLowerCase();
  return slugPatternPorngay.test(slug) ? slug : "";
}

function categorySlugOfHrefGayporn(href) {
  const text = String(href === undefined || href === null ? "" : href).trim();
  const match = /\/categories\/([A-Za-z0-9-]{1,80})\/?$/.exec(text);
  if (!match) return "";
  const slug = match[1].toLowerCase();
  return slugPatternGayporn.test(slug) ? slug : "";
}

function cardNodesPorngay(doc) {
  return collect(
    doc,
    (node) =>
      node.tag === "div" &&
      hasClass(node, "th") &&
      hasClass(node, "th-p") &&
      collect(node, (child) => child.tag === "a" && hasClass(child, "th-title"), 1).length > 0
  );
}

function isUCard(node) {
  return (
    node.tag === "article" &&
    hasClass(node, "u-card") &&
    collect(node, (child) => child.tag === "a" && attribute(child, "href").indexOf("/video/") === 0, 1).length > 0
  );
}

function hasAttr(node, name) {
  return Boolean(node && node.attrs && Object.prototype.hasOwnProperty.call(node.attrs, name));
}

function cardNodesGayporn(doc) {
  const containers = collect(doc, (node) => hasAttr(node, "data-card-list") && !hasClass(node, "u-best-of-list"), 6);
  let best = null;
  let bestCount = 0;
  for (const container of containers) {
    const count = collect(container, isUCard, 0).length;
    if (count > bestCount) {
      best = container;
      bestCount = count;
    }
  }
  if (best !== null) return collect(best, isUCard, 0);
  const loose = collect(doc, isUCard, 0);
  if (loose.length > 0) return loose;
  return collect(
    doc,
    (node) =>
      node.tag === "a" &&
      hasClass(node, "th") &&
      hasClass(node, "th-p") &&
      attribute(node, "href").indexOf("/video/") === 0
  );
}

function coverOfCardPorngay(node) {
  const image = first(node, (child) => child.tag === "img" && hasClass(child, "th-image"));
  if (!image) return "";
  for (const name of ["src", "data-src", "data-original"]) {
    const value = clean(attribute(image, name));
    if (/^https?:\/\//i.test(value)) return value;
  }
  return "";
}

function coverOfCardGayporn(node) {
  const preferred = first(node, (child) => child.tag === "img" && (hasClass(child, "u-card-media-img") || hasClass(child, "th-image")));
  const image = preferred || first(node, (child) => child.tag === "img");
  if (!image) return "";
  for (const name of ["src", "data-src", "data-original"]) {
    const value = clean(attribute(image, name));
    if (/^https?:\/\//i.test(value)) return value;
  }
  return "";
}

function durationFromSeconds(value) {
  const total = parseInt(clean(value), 10);
  if (!isFinite(total) || total <= 0) return "";
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  const hours = Math.floor(minutes / 60);
  const pad = (number) => (number < 10 ? "0" + number : String(number));
  if (hours > 0) return pad(hours) + ":" + pad(minutes % 60) + ":" + pad(seconds);
  return pad(minutes) + ":" + pad(seconds);
}

function durationOfCardPorngay(node) {
  const holder = first(node, (child) => hasClass(child, "th-duration"));
  return holder ? normalizeDuration(nodeText(holder)) : "";
}

function durationOfCardGayporn(node) {
  const seconds = durationFromSeconds(attribute(node, "data-duration"));
  if (seconds !== "") return seconds;
  const holder = first(node, (child) => hasClass(child, "th-duration") || hasClass(child, "duration"));
  return holder ? normalizeDuration(nodeText(holder)) : "";
}

function viewsOfCardPorngay(node) {
  for (const holder of collect(node, (child) => child.tag === "span" && hasClass(child, "item"))) {
    const match = /([0-9][0-9.,]*)\s*([KMB])?\s*views?/i.exec(nodeText(holder));
    if (!match) continue;
    const base = parseFloat(match[1].replace(/,/g, ""));
    if (!isFinite(base) || base <= 0) continue;
    const unit = match[2] ? match[2].toUpperCase() : "";
    const factor = unit === "K" ? 1000 : unit === "M" ? 1000000 : unit === "B" ? 1000000000 : 1;
    return String(Math.round(base * factor));
  }
  return "";
}

function viewsOfCardGayporn(node) {
  for (const holder of collect(node, (child) => child.tag === "div" && hasClass(child, "views"))) {
    const match = /([0-9][0-9.,]*)\s*([KMB])?/i.exec(nodeText(holder));
    if (!match) continue;
    const base = parseFloat(match[1].replace(/,/g, ""));
    if (!isFinite(base) || base <= 0) continue;
    const unit = match[2] ? match[2].toUpperCase() : "";
    const factor = unit === "K" ? 1000 : unit === "M" ? 1000000 : unit === "B" ? 1000000000 : 1;
    return String(Math.round(base * factor));
  }
  const text = nodeText(node);
  const match = /([0-9][0-9.,]*)\s*([KMB])?\s*views?/i.exec(text);
  if (!match) return "";
  const base = parseFloat(match[1].replace(/,/g, ""));
  if (!isFinite(base) || base <= 0) return "";
  const unit = match[2] ? match[2].toUpperCase() : "";
  const factor = unit === "K" ? 1000 : unit === "M" ? 1000000 : unit === "B" ? 1000000000 : 1;
  return String(Math.round(base * factor));
}

function channelOfCardPorngay(node) {
  const anchor = first(
    node,
    (child) => child.tag === "a" && hasClass(child, "item") && attribute(child, "href").indexOf(channelPrefixPorngay) >= 0
  );
  if (!anchor) return "";
  return truncate(nodeText(anchor) || attribute(anchor, "title"), 40);
}

function channelOfCardGayporn(node) {
  const anchor = first(
    node,
    (child) => child.tag === "a" && attribute(child, "href").indexOf(channelPrefixGayporn) >= 0
  );
  if (!anchor) return "";
  return truncate(nodeText(anchor) || attribute(anchor, "title"), 40);
}

function cardDramaPorngay(node, categoryLabel) {
  const anchor = first(node, (child) => child.tag === "a" && hasClass(child, "th-title"));
  if (!anchor) return null;
  const slug = slugOfVideoHrefPorngay(attribute(anchor, "href"));
  if (slug === "") return null;
  const title = truncate(attribute(anchor, "title") || nodeText(anchor), 512) || slug;
  const cover = coverOfCardPorngay(node);
  const drama = {
    id: host.dramaId(slug),
    source: host.source,
    sourceId: slug,
    title: title,
    name: title,
    cover: cover,
    coverUrl: cover,
    channelName: siteName,
    categoryName: categoryLabel,
    sourceUrl: sitePorngay + "/videos/" + slug,
  };
  const duration = durationOfCardPorngay(node);
  if (duration !== "") {
    drama.duration = duration;
    drama.remark = duration;
  }
  const channel = channelOfCardPorngay(node);
  if (channel !== "" && drama.categoryName === "") {
    drama.categoryName = channel;
  }
  const views = viewsOfCardPorngay(node);
  if (views !== "" && views !== "0") {
    drama.views = views;
  }
  return drama;
}

function cardDramaGayporn(node, categoryLabel) {
  const anchor =
    first(node, (child) => child.tag === "a" && attribute(child, "href").indexOf("/video/") >= 0) || node;
  const slug = slugOfVideoHrefGayporn(attribute(anchor, "href"));
  if (slug === "") return null;
  const heading = first(node, (child) => child.tag === "h2" || hasClass(child, "u-card-title") || hasClass(child, "title") || hasClass(child, "th-title"));
  const title =
    truncate(
      attribute(anchor, "title") ||
        attribute(node, "data-url-title") ||
        (heading ? attribute(heading, "title") || nodeText(heading) : ""),
      512
    ) || slug;
  const cover = coverOfCardGayporn(node);
  const drama = {
    id: host.dramaId(slug),
    source: host.source,
    sourceId: slug,
    title: title,
    name: title,
    cover: cover,
    coverUrl: cover,
    channelName: siteName,
    categoryName: categoryLabel,
    sourceUrl: siteGayporn + "/video/" + slug,
  };
  const duration = durationOfCardGayporn(node);
  if (duration !== "") {
    drama.duration = duration;
    drama.remark = duration;
  }
  const channel = channelOfCardGayporn(node);
  if (channel !== "" && drama.categoryName === "") {
    drama.categoryName = channel;
  }
  const views = viewsOfCardGayporn(node);
  if (views !== "" && views !== "0") {
    drama.views = views;
  }
  return drama;
}

function dramasOf(body, categoryLabel, site) {
  const doc = documentOf(body);
  const items = [];
  const seen = new Set();
  const cardNodes = site === "porngay" ? cardNodesPorngay(doc) : cardNodesGayporn(doc);
  const cardDrama = site === "porngay" ? cardDramaPorngay : cardDramaGayporn;
  for (const node of cardNodes) {
    const drama = cardDrama(node, categoryLabel);
    if (drama === null || seen.has(drama.sourceId)) continue;
    seen.add(drama.sourceId);
    items.push(drama);
  }
  return items;
}

function lastPageOfPorngay(body) {
  const tags = String(body).match(/<a\b[^>]*data-gtag-pagination="Last"[^>]*>/g);
  if (!tags) return 0;
  for (const tag of tags) {
    const href = /href="([^"]+)"/.exec(tag);
    if (!href) continue;
    const match = /([0-9]+)\/?$/.exec(href[1]);
    if (match) return parseInt(match[1], 10) || 0;
  }
  return 0;
}

function lastPageOfGayporn(body) {
  const text = String(body);
  const anchors = text.match(/<a\b[^>]*href="[^"]*[?&]page=[0-9]+"[^>]*>/gi) || [];
  let max = 0;
  for (const anchor of anchors) {
    const href = /href="([^"]+)"/i.exec(anchor);
    if (!href) continue;
    const match = /[?&]page=([0-9]+)/i.exec(href[1]);
    if (!match) continue;
    const number = parseInt(match[1], 10);
    if (number > max) max = number;
  }
  return max;
}

function lastPageOf(body, site) {
  return site === "porngay" ? lastPageOfPorngay(body) : lastPageOfGayporn(body);
}

function hasMorePages(body, page, count, site) {
  if (count <= 0) return false;
  const last = lastPageOf(body, site);
  if (last > 0) return page < last;
  return count >= listCount;
}

function signatureOf(items) {
  const parts = [];
  for (const item of items.slice(0, 6)) {
    parts.push(item.sourceId);
  }
  return parts.join("|");
}

function readPageState(key) {
  try {
    const raw = host.loadState(pageStatePrefix + key);
    const parsed = raw === "" ? null : JSON.parse(raw);
    return parsed && typeof parsed.page === "number" && typeof parsed.signature === "string" ? parsed : null;
  } catch (error) {
    return null;
  }
}

function writePageState(key, page, signature) {
  try {
    host.saveState(pageStatePrefix + key, JSON.stringify({ page: page, signature: signature }));
  } catch (error) {
    return;
  }
}

function pageKeyOf(category) {
  return category === "" ? "newest" : category;
}

function validCategory(category) {
  const value = typeof category === "string" ? category.trim() : "";
  if (value === "" || value === "best") return true;
  return /^[a-z0-9][a-z0-9-]{0,80}$/.test(value.toLowerCase());
}

function listPathPorngay(category, page) {
  let base = "/newest";
  if (category === "best") base = "/best";
  else if (category !== "") base = "/categories/" + category;
  return page <= 1 ? base : base + "/" + page;
}

function readCategoryTypes() {
  const cached = host.cacheGet(categoryTypeCacheKey);
  if (typeof cached !== "string" || cached === "") return {};
  try {
    const parsed = JSON.parse(cached);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (error) {
    return {};
  }
}

function gaypornCategoryType(category) {
  const types = readCategoryTypes();
  return types[category] === "tag" ? "tag" : "category";
}

function listPathGayporn(category, page) {
  let base = "/newest";
  if (category === "best") base = "/newest";
  else if (category !== "") {
    base = (gaypornCategoryType(category) === "tag" ? "/tags/" : "/categories/") + category;
  }
  return page <= 1 ? base : base + "?page=" + page;
}

function listPath(category, page, site) {
  return site === "porngay" ? listPathPorngay(category, page) : listPathGayporn(category, page);
}

function searchPathPorngay(keyword, page) {
  const text = String(keyword)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const slug = text === "" ? encodeURIComponent(String(keyword).trim()) : text.slice(0, 100);
  return page <= 1 ? "/search/" + slug : "/search/" + slug + "/" + page;
}

function searchPathGayporn(keyword, page) {
  const term = encodeURIComponent(String(keyword).trim());
  return page <= 1 ? "/search?query=" + term : "/search?query=" + term + "&page=" + page;
}

function searchPath(keyword, page, site) {
  return site === "porngay" ? searchPathPorngay(keyword, page) : searchPathGayporn(keyword, page);
}

function baseCategories() {
  const items = [];
  for (const entry of builtinCategories) {
    items.push({ id: entry.id, name: entry.name });
  }
  return items;
}

function readCachedCategories() {
  const cached = host.cacheGet(categoriesCacheKey);
  if (typeof cached !== "string" || cached === "") return null;
  try {
    const parsed = JSON.parse(cached);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : null;
  } catch (error) {
    return null;
  }
}

function remoteCategoriesPorngay() {
  const body = fetchHtml(sitePorngay + "/categories", homeRefererPorngay);
  const doc = documentOf(body);
  const anchors = collect(
    doc,
    (node) => node.tag === "a" && hasClass(node, "th-title") && categorySlugOfHrefPorngay(attribute(node, "href")) !== "",
    400
  );
  const items = [];
  const seen = new Set();
  for (const anchor of anchors) {
    const id = categorySlugOfHrefPorngay(attribute(anchor, "href"));
    const name = truncate(nodeText(anchor) || attribute(anchor, "title"), 40);
    if (id === "" || name === "" || seen.has(id)) continue;
    seen.add(id);
    items.push({ id: id, name: name });
  }
  return items;
}

function remoteCategoriesGayporn() {
  const items = [];
  const seen = new Set();
  const typeMap = {};

  // 1) /categories 页面
  try {
    const body = fetchHtml(siteGayporn + "/categories", homeRefererGayporn);
    const doc = documentOf(body);
    const anchors = collect(
      doc,
      (node) => node.tag === "a" && attribute(node, "href").indexOf("/categories/") === 0,
      400
    );
    for (const anchor of anchors) {
      const id = categorySlugOfHrefGayporn(attribute(anchor, "href"));
      const name = truncate(nodeText(anchor) || attribute(anchor, "title"), 40);
      if (id === "" || name === "" || seen.has(id)) continue;
      seen.add(id);
      items.push({ id: id, name: name });
      typeMap[id] = "category";
    }
  } catch (error) {
    host.log(siteName + " gayporn categories 取失败：" + errorText(error));
  }

  // 2) /tags 页面（字母分页 A-Z）
  try {
    const body = fetchHtml(siteGayporn + "/tags", homeRefererGayporn);
    const doc = documentOf(body);
    const anchors = collect(
      doc,
      (node) => node.tag === "a" && attribute(node, "href").indexOf("/tags/") === 0,
      800
    );
    for (const anchor of anchors) {
      const href = attribute(anchor, "href");
      const match = /\/tags\/([A-Za-z0-9-]{1,80})\/?$/.exec(href);
      if (!match) continue;
      const id = match[1].toLowerCase();
      const name = truncate(nodeText(anchor) || attribute(anchor, "title"), 40);
      if (id === "" || name === "" || seen.has(id)) continue;
      seen.add(id);
      items.push({ id: id, name: name });
      typeMap[id] = "tag";
    }
  } catch (error) {
    host.log(siteName + " gayporn tags 取失败：" + errorText(error));
  }

  // 缓存类型映射
  try {
    host.cacheSet(categoryTypeCacheKey, JSON.stringify(typeMap), categoryTypeCacheTTL);
  } catch (error) {
    host.log(siteName + " gayporn 类型缓存写入失败：" + errorText(error));
  }

  return items;
}

function mergeCategories(list1, list2) {
  const map = new Map();
  for (const item of list1.concat(list2)) {
    const key = item.name.toLowerCase();
    if (!map.has(key)) map.set(key, item);
  }
  return Array.from(map.values());
}

function categoryNameOf(category) {
  if (category === "") return "最新";
  const value = category === "best" ? "best" : category;
  for (const entry of builtinCategories) {
    if (entry.id === value) return entry.name;
  }
  const cached = readCachedCategories();
  if (cached) {
    for (const item of cached) {
      if (item.id === value) return item.name;
    }
  }
  return value
    .replace(/[-_]+/g, " ")
    .replace(/(^|\s)[a-z]/g, (text) => text.toUpperCase());
}

function jsString(body, name) {
  const pattern = new RegExp("(?:^|[^A-Za-z0-9_])" + name + ":\\s*'((?:[^'\\\\]|\\\\.)*)'");
  const match = pattern.exec(String(body));
  if (!match) return "";
  return htmlUnescape(match[1].replace(/\\'/g, "'").replace(/\\\\/g, "\\"));
}

function splitNames(raw) {
  const names = [];
  const text = clean(raw);
  if (text === "") return names;
  for (const part of text.split(",")) {
    const name = clean(part);
    if (name !== "" && names.indexOf(name) < 0 && Array.from(name).length <= 40) {
      names.push(name);
    }
  }
  return names;
}

function detailFieldsPorngay(body) {
  return {
    title: jsString(body, "video_title"),
    categories: splitNames(jsString(body, "video_categories")),
    tags: splitNames(jsString(body, "video_tags")),
    models: splitNames(jsString(body, "video_models")),
    videoUrl: jsString(body, "video_url"),
    altUrl: jsString(body, "video_alt_url"),
    preview: jsString(body, "preview_url"),
  };
}

function jsonLdVideo(body) {
  const text = htmlUnescape(String(body));
  const blocks = text.match(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi) || [];
  for (const block of blocks) {
    const inner = /<script[^>]*>([\s\S]*?)<\/script>/i.exec(block);
    if (!inner) continue;
    let data = null;
    try {
      data = JSON.parse(inner[1]);
    } catch (error) {
      continue;
    }
    const graph = data && Array.isArray(data["@graph"]) ? data["@graph"] : [data];
    for (const node of graph) {
      if (node && String(node["@type"]) === "VideoObject") return node;
    }
  }
  return null;
}

function pickHlsMaster(body) {
  const text = htmlUnescape(String(body));
  const pattern = /https:\/\/vcdn\d*\.gayporn\.com\/[^"'<>\\\s]*?__TPL_\.mp4[^"'<>\\\s]*/gi;
  const match = pattern.exec(text);
  return match ? match[0] : "";
}

function isHlsTemplate(url) {
  return /__TPL_\.mp4|\/media=hls/i.test(url);
}

function pickMp4(body) {
  const text = htmlUnescape(String(body));
  const urls = [];
  const pattern = /https:\/\/[^"'<>\\\s]+?\.mp4/gi;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    const url = match[0];
    if (/\/preview\//i.test(url)) continue;
    if (isHlsTemplate(url)) continue;
    if (urls.indexOf(url) < 0) urls.push(url);
  }
  if (urls.length === 0) return "";
  const rank = (url) => {
    if (/_720\.mp4$/i.test(url)) return 0;
    if (/_1080\.mp4$/i.test(url)) return 1;
    if (/_480\.mp4$/i.test(url)) return 2;
    if (/_240\.mp4$/i.test(url)) return 3;
    return 4;
  };
  urls.sort((left, right) => rank(left) - rank(right));
  return urls[0];
}

function detailFieldsGayporn(body) {
  const video = jsonLdVideo(body);
  const categories = [];
  const tags = [];
  const models = [];
  let title = "";
  let preview = "";
  if (video) {
    title = truncate(video.name, 512);
    preview = /^https?:\/\//i.test(video.thumbnailUrl) ? video.thumbnailUrl : "";
    const genre = video.genre;
    if (Array.isArray(genre)) {
      for (const name of genre) categories.push(truncate(name, 40));
    } else if (typeof genre === "string" && genre !== "") {
      categories.push(truncate(genre, 40));
    }
    if (typeof video.keywords === "string") {
      for (const name of splitNames(video.keywords)) tags.push(name);
    }
    const author = video.author && video.author.name ? video.author.name : "";
    if (author !== "") models.push(truncate(author, 40));
  }
  return { title: title, categories: categories, tags: tags, models: models, videoUrl: pickMp4(body), altUrl: "", hlsUrl: pickHlsMaster(body), preview: preview };
}

function detailFields(body, site) {
  return site === "porngay" ? detailFieldsPorngay(body) : detailFieldsGayporn(body);
}

function mediaAddressOf(fields) {
  if (/^https?:\/\//i.test(fields.altUrl)) return fields.altUrl;
  if (/^https?:\/\//i.test(fields.videoUrl)) return fields.videoUrl;
  if (/^https?:\/\//i.test(fields.hlsUrl)) return fields.hlsUrl;
  return "";
}

function headingOf(body) {
  const doc = documentOf(body);
  const heading = first(doc, (node) => node.tag === "h1" && hasClass(node, "heading"));
  if (heading) return clean(nodeText(heading));
  const other = first(doc, (node) => node.tag === "h1");
  return other ? clean(nodeText(other)) : "";
}

function slugOfTask(task) {
  const prefix = host.source + ":";
  let value = task && typeof task.dramaId === "string" ? task.dramaId.trim() : "";
  if (value.indexOf(prefix) === 0) value = value.slice(prefix.length).trim();
  if (slugPatternPorngay.test(value) && /-[0-9]{1,18}$/.test(value)) return value;
  if (slugPatternGayporn.test(value)) return value;
  const chapter = (task && task.chapter) || {};
  for (const candidate of [chapter.pageUrl, chapter.videoUrl]) {
    const slug = slugOfVideoHrefPorngay(String(candidate === undefined || candidate === null ? "" : candidate));
    if (slug !== "") return slug;
    const slug2 = slugOfVideoHrefGayporn(String(candidate === undefined || candidate === null ? "" : candidate));
    if (slug2 !== "") return slug2;
  }
  return "";
}

function pageUrlOf(slug, site) {
  return site === "porngay" ? sitePorngay + "/videos/" + slug : siteGayporn + "/video/" + slug;
}

module.exports = {
  validCategory: validCategory,

  categories() {
    const cached = readCachedCategories();
    if (cached !== null) return cached;
    let remote = [];
    try {
      const porngayCats = remoteCategoriesPorngay();
      const gaypornCats = remoteCategoriesGayporn();
      remote = mergeCategories(porngayCats, gaypornCats);
    } catch (error) {
      host.log(siteName + " 分类列表取失败：" + errorText(error));
    }
    if (remote.length === 0) {
      return baseCategories();
    }
    const items = baseCategories().concat(remote);
    try {
      host.cacheSet(categoriesCacheKey, JSON.stringify(items), categoriesCacheTTL);
    } catch (error) {
      host.log(siteName + " 分类缓存写入失败：" + errorText(error));
    }
    return items;
  },

  catalogPage(page, category) {
    const value = typeof category === "string" ? category.trim().toLowerCase() : "";
    if (!validCategory(value)) {
      throw new Error(siteName + "没有分类 " + value);
    }
    if (!(page >= 1) || page > pageLimit) {
      return { items: [], hasMore: false };
    }
    const key = pageKeyOf(value);
    const previous = readPageState(key);
    let allItems = [];
    let hasMore = false;
    for (const site of ["porngay", "gayporn"]) {
      if (site === "porngay" && gaypornCategoryType(value) === "tag") continue;
      let body = "";
      try {
        body = fetchHtml(baseUrlOf(site) + listPath(value, page, site), refererOf(site));
      } catch (error) {
        host.log(siteName + " " + site + " 分类 " + value + " 第 " + page + " 页取失败：" + errorText(error));
        continue;
      }
      const items = dramasOf(body, categoryNameOf(value), site);
      const signature = signatureOf(items);
      const repeated = previous !== null && previous.page === page - 1 && previous.signature === signature;
      hasMore = hasMore || (hasMorePages(body, page, items.length, site) && !repeated);
      allItems = allItems.concat(items);
    }
    writePageState(key, page, signatureOf(allItems));
    return { items: allItems, hasMore: hasMore };
  },

  search(page, query) {
    const keyword = clean(query);
    if (!(page >= 1) || keyword === "" || page > searchPageLimit) {
      return { items: [], hasMore: false };
    }
    let allItems = [];
    let hasMore = false;
    for (const site of ["porngay", "gayporn"]) {
      let body = "";
      try {
        body = fetchHtml(baseUrlOf(site) + searchPath(keyword, page, site), refererOf(site));
      } catch (error) {
        host.log(siteName + " " + site + " 搜索「" + keyword + "」第 " + page + " 页取失败：" + errorText(error));
        continue;
      }
      const items = dramasOf(body, "", site);
      hasMore = hasMore || hasMorePages(body, page, items.length, site);
      allItems = allItems.concat(items);
    }
    return { items: allItems, hasMore: hasMore };
  },

  detail(sourceId) {
    const slug = String(sourceId === undefined || sourceId === null ? "" : sourceId).trim();
    if (!slugPatternPorngay.test(slug) && !slugPatternGayporn.test(slug)) {
      throw new Error(siteName + "影片地址无效");
    }
    const site = siteOfSlug(slug);
    const pageUrl = pageUrlOf(slug, site);
    const body = fetchHtml(pageUrl, refererOf(site));
    const fields = detailFields(body, site);
    const title = truncate(fields.title, 512) || truncate(headingOf(body), 512) || slug;
    const cover = /^https?:\/\//i.test(fields.preview) ? fields.preview : "";
    const categoryName = fields.categories.length > 0 ? fields.categories[0] : "";
    const notes = [];
    if (fields.categories.length > 0) {
      notes.push("分类：" + fields.categories.join(" / "));
    }
    if (fields.models.length > 0) {
      notes.push("演员：" + fields.models.join(" / "));
    }
    if (fields.tags.length > 0) {
      notes.push("标签：" + fields.tags.join(" / "));
    }
    const intro = notes.length > 0 ? notes.join(" · ") : "男同影片";
    const drama = {
      id: host.dramaId(slug),
      source: host.source,
      sourceId: slug,
      title: title,
      name: title,
      desc: truncate(intro, 1500),
      intro: truncate(intro, 1500),
      cover: cover,
      coverUrl: cover,
      channelName: siteName,
      categoryName: categoryName,
      sourceUrl: pageUrl,
    };
    const tags = fields.tags.concat(fields.models).concat(fields.categories);
    if (tags.length > 0) {
      const uniq = [];
      for (const tag of tags) {
        if (uniq.indexOf(tag) < 0) uniq.push(tag);
      }
      drama.tags = uniq.slice(0, 16);
    }
    drama.totalEpisode = 1;
    drama.episodeCount = 1;
    const chapters = [
      {
        id: host.chapterId(slug, "1"),
        source: host.source,
        title: truncate(title, 128),
        currentEpisode: 1,
        pageUrl: pageUrl,
        referer: refererOf(site),
        videoUrl: pageUrl,
      },
    ];
    return { drama: drama, chapters: chapters };
  },

  resolveMedia(task) {
    const slug = slugOfTask(task);
    if (slug === "") {
      throw new Error(siteName + "播放信息无效，请刷新详情后重试");
    }
    const site = siteOfSlug(slug);
    const pageUrl = pageUrlOf(slug, site);
    const body = fetchHtml(pageUrl, refererOf(site));
    const fields = detailFields(body, site);
    const address = mediaAddressOf(fields);
    if (address === "") {
      host.log(siteName + " 详情页没有播放地址：" + pageUrl);
      throw new Error(siteName + "没有取到播放地址，可能这部影片已下架");
    }
    const media = { url: address, referer: pageUrl };
    if (isHlsTemplate(address)) {
      // gayporn.com 的播放地址是 HLS 主列表模板（扩展名叫 .mp4，内容其实是 #EXTM3U），
      // 必须把列表正文一并交给播放器，否则播放器会按 mp4 渐进式打开，拖动进度条失效。
      let fetched = null;
      try {
        fetched = host.fetchPlaylist({ url: address, referer: refererOf(site) });
      } catch (error) {
        host.log(siteName + " 读取 HLS 主列表失败：" + errorText(error));
        throw new Error(siteName + "读取播放列表失败，请刷新后重试");
      }
      const playlist = fetched && typeof fetched.playlist === "string" ? fetched.playlist : "";
      if (!/^\s*#EXTM3U/.test(playlist)) {
        throw new Error(siteName + "播放列表无效，请刷新后重试");
      }
      media.url = /^https?:\/\//i.test(fetched.url || "") ? fetched.url : address;
      media.playlist = playlist;
      if (fetched.durationMs > 0) media.durationMs = fetched.durationMs;
    }
    return host.prepareWebMedia(media, siteName);
  },
};