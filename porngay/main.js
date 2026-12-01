const site = "https://porngay.com";
const siteName = "PornGay";
const homeReferer = site + "/";

const listCount = 40;
const pageLimit = 400;
const searchPageLimit = 200;

const categoriesCacheKey = "categories";
const categoriesCacheTTL = 12 * 60 * 60 * 1000;
const pageStatePrefix = "page-";

const builtinCategories = [
  { id: "", name: "最新" },
  { id: "best", name: "最佳" },
];

const slugPattern = /^[a-z0-9][a-z0-9-]{0,180}$/;
const channelPrefix = "/channels/";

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
        referer: referer || homeReferer,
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

function slugOfVideoHref(href) {
  const text = String(href === undefined || href === null ? "" : href).trim();
  const match = /\/videos\/([A-Za-z0-9._~%-]{1,200})\/?$/i.exec(text);
  if (!match) {
    return "";
  }
  let slug = match[1];
  try {
    slug = decodeURIComponent(slug);
  } catch (error) {
    return "";
  }
  if (!slugPattern.test(slug)) {
    return "";
  }
  return /-[0-9]{1,18}$/.test(slug) ? slug : "";
}

function videoIdOfSlug(slug) {
  const match = /-([0-9]{1,18})$/.exec(String(slug));
  return match ? match[1] : "";
}

function categorySlugOfHref(href) {
  const text = String(href === undefined || href === null ? "" : href).trim();
  const match = /\/categories\/([A-Za-z0-9-]{1,80})\/?$/.exec(text);
  if (!match) {
    return "";
  }
  const slug = match[1].toLowerCase();
  return slugPattern.test(slug) ? slug : "";
}

function cardNodes(doc) {
  return collect(
    doc,
    (node) =>
      node.tag === "div" &&
      hasClass(node, "th") &&
      hasClass(node, "th-p") &&
      collect(node, (child) => child.tag === "a" && hasClass(child, "th-title"), 1).length > 0
  );
}

function coverOfCard(node) {
  const image = first(node, (child) => child.tag === "img" && hasClass(child, "th-image"));
  if (!image) {
    return "";
  }
  for (const name of ["src", "data-src", "data-original"]) {
    const value = clean(attribute(image, name));
    if (/^https?:\/\//i.test(value)) {
      return value;
    }
  }
  return "";
}

function durationOfCard(node) {
  const holder = first(node, (child) => hasClass(child, "th-duration"));
  return holder ? normalizeDuration(nodeText(holder)) : "";
}

function viewsOfCard(node) {
  for (const holder of collect(node, (child) => child.tag === "span" && hasClass(child, "item"))) {
    const match = /([0-9][0-9.,]*)\s*([KMB])?\s*views?/i.exec(nodeText(holder));
    if (!match) {
      continue;
    }
    const base = parseFloat(match[1].replace(/,/g, ""));
    if (!isFinite(base) || base <= 0) {
      continue;
    }
    const unit = match[2] ? match[2].toUpperCase() : "";
    const factor = unit === "K" ? 1000 : unit === "M" ? 1000000 : unit === "B" ? 1000000000 : 1;
    return String(Math.round(base * factor));
  }
  return "";
}

function channelOfCard(node) {
  const anchor = first(
    node,
    (child) => child.tag === "a" && hasClass(child, "item") && attribute(child, "href").indexOf(channelPrefix) >= 0
  );
  if (!anchor) {
    return "";
  }
  return truncate(nodeText(anchor) || attribute(anchor, "title"), 40);
}

function cardDrama(node, categoryLabel) {
  const anchor = first(node, (child) => child.tag === "a" && hasClass(child, "th-title"));
  if (!anchor) {
    return null;
  }
  const slug = slugOfVideoHref(attribute(anchor, "href"));
  if (slug === "") {
    return null;
  }
  const title = truncate(attribute(anchor, "title") || nodeText(anchor), 512) || slug;
  const cover = coverOfCard(node);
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
    sourceUrl: site + "/videos/" + slug,
  };
  const duration = durationOfCard(node);
  if (duration !== "") {
    drama.duration = duration;
    drama.remark = duration;
  }
  const channel = channelOfCard(node);
  if (channel !== "" && drama.categoryName === "") {
    drama.categoryName = channel;
  }
  const views = viewsOfCard(node);
  if (views !== "" && views !== "0") {
    drama.views = views;
  }
  return drama;
}

function dramasOf(body, categoryLabel) {
  const doc = documentOf(body);
  const items = [];
  const seen = new Set();
  for (const node of cardNodes(doc)) {
    const drama = cardDrama(node, categoryLabel);
    if (drama === null || seen.has(drama.sourceId)) {
      continue;
    }
    seen.add(drama.sourceId);
    items.push(drama);
  }
  return items;
}

function lastPageOf(body) {
  const tags = String(body).match(/<a\b[^>]*data-gtag-pagination="Last"[^>]*>/g);
  if (!tags) {
    return 0;
  }
  for (const tag of tags) {
    const href = /href="([^"]+)"/.exec(tag);
    if (!href) {
      continue;
    }
    const match = /([0-9]+)\/?$/.exec(href[1]);
    if (match) {
      return parseInt(match[1], 10) || 0;
    }
  }
  return 0;
}

function hasMorePages(body, page, count) {
  if (count <= 0) {
    return false;
  }
  const last = lastPageOf(body);
  if (last > 0) {
    return page < last;
  }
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
  if (value === "" || value === "best") {
    return true;
  }
  return /^[a-z0-9][a-z0-9-]{0,80}$/.test(value.toLowerCase());
}

function listPath(category, page) {
  let base = "/newest";
  if (category === "best") {
    base = "/best";
  } else if (category !== "") {
    base = "/categories/" + category;
  }
  return page <= 1 ? base : base + "/" + page;
}

function searchPath(keyword, page) {
  const text = String(keyword)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const slug = text === "" ? encodeURIComponent(String(keyword).trim()) : text.slice(0, 100);
  return page <= 1 ? "/search/" + slug : "/search/" + slug + "/" + page;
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

function remoteCategories() {
  const body = fetchHtml(site + "/categories", homeReferer);
  const doc = documentOf(body);
  const anchors = collect(
    doc,
    (node) => node.tag === "a" && hasClass(node, "th-title") && categorySlugOfHref(attribute(node, "href")) !== "",
    400
  );
  const items = [];
  const seen = new Set();
  for (const anchor of anchors) {
    const id = categorySlugOfHref(attribute(anchor, "href"));
    const name = truncate(nodeText(anchor) || attribute(anchor, "title"), 40);
    if (id === "" || name === "" || seen.has(id)) {
      continue;
    }
    seen.add(id);
    items.push({ id: id, name: name });
  }
  return items;
}

function categoryNameOf(category) {
  if (category === "") {
    return "最新";
  }
  const value = category === "best" ? "best" : category;
  for (const entry of builtinCategories) {
    if (entry.id === value) {
      return entry.name;
    }
  }
  const cached = readCachedCategories();
  if (cached) {
    for (const item of cached) {
      if (item.id === value) {
        return item.name;
      }
    }
  }
  return value
    .replace(/[-_]+/g, " ")
    .replace(/(^|\s)[a-z]/g, (text) => text.toUpperCase());
}

function jsString(body, name) {
  const pattern = new RegExp("(?:^|[^A-Za-z0-9_])" + name + ":\\s*'((?:[^'\\\\]|\\\\.)*)'");
  const match = pattern.exec(String(body));
  if (!match) {
    return "";
  }
  return htmlUnescape(match[1].replace(/\\'/g, "'").replace(/\\\\/g, "\\"));
}

function splitNames(raw) {
  const names = [];
  const text = clean(raw);
  if (text === "") {
    return names;
  }
  for (const part of text.split(",")) {
    const name = clean(part);
    if (name !== "" && names.indexOf(name) < 0 && Array.from(name).length <= 40) {
      names.push(name);
    }
  }
  return names;
}

function detailFields(body) {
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

function mediaAddressOf(fields) {
  if (/^https?:\/\//i.test(fields.altUrl)) {
    return fields.altUrl;
  }
  if (/^https?:\/\//i.test(fields.videoUrl)) {
    return fields.videoUrl;
  }
  return "";
}

function headingOf(body) {
  const doc = documentOf(body);
  const heading = first(doc, (node) => node.tag === "h1" && hasClass(node, "heading"));
  if (heading) {
    return clean(nodeText(heading));
  }
  const other = first(doc, (node) => node.tag === "h1");
  return other ? clean(nodeText(other)) : "";
}

function slugOfTask(task) {
  const prefix = host.source + ":";
  let value = task && typeof task.dramaId === "string" ? task.dramaId.trim() : "";
  if (value.indexOf(prefix) === 0) {
    value = value.slice(prefix.length).trim();
  }
  if (slugPattern.test(value) && /-[0-9]{1,18}$/.test(value)) {
    return value;
  }
  const chapter = (task && task.chapter) || {};
  for (const candidate of [chapter.pageUrl, chapter.videoUrl]) {
    const slug = slugOfVideoHref(String(candidate === undefined || candidate === null ? "" : candidate));
    if (slug !== "") {
      return slug;
    }
  }
  return "";
}

function pageUrlOf(slug) {
  return site + "/videos/" + slug;
}

module.exports = {
  validCategory: validCategory,

  categories() {
    const cached = readCachedCategories();
    if (cached !== null) {
      return cached;
    }
    let remote = [];
    try {
      remote = remoteCategories();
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
    const body = fetchHtml(site + listPath(value, page), homeReferer);
    const key = pageKeyOf(value);
    const previous = readPageState(key);
    const items = dramasOf(body, categoryNameOf(value));
    const signature = signatureOf(items);
    const repeated = previous !== null && previous.page === page - 1 && previous.signature === signature;
    writePageState(key, page, signature);
    return {
      items: items,
      hasMore: hasMorePages(body, page, items.length) && !repeated,
    };
  },

  search(page, query) {
    const keyword = clean(query);
    if (!(page >= 1) || keyword === "" || page > searchPageLimit) {
      return { items: [], hasMore: false };
    }
    const body = fetchHtml(site + searchPath(keyword, page), site + "/search/");
    const items = dramasOf(body, "");
    return {
      items: items,
      hasMore: hasMorePages(body, page, items.length),
    };
  },

  detail(sourceId) {
    const slug = String(sourceId === undefined || sourceId === null ? "" : sourceId).trim();
    if (!slugPattern.test(slug) || !/-[0-9]{1,18}$/.test(slug)) {
      throw new Error(siteName + "影片地址无效");
    }
    const pageUrl = pageUrlOf(slug);
    const body = fetchHtml(pageUrl, homeReferer);
    const fields = detailFields(body);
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
        if (uniq.indexOf(tag) < 0) {
          uniq.push(tag);
        }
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
        referer: homeReferer,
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
    const pageUrl = pageUrlOf(slug);
    const body = fetchHtml(pageUrl, homeReferer);
    const fields = detailFields(body);
    const address = mediaAddressOf(fields);
    if (address === "") {
      host.log(siteName + " 详情页没有播放地址：" + pageUrl);
      throw new Error(siteName + "没有取到播放地址，可能这部影片已下架");
    }
    return host.prepareWebMedia({ url: address, referer: pageUrl }, siteName);
  },
};
