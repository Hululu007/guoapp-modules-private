var BASE_ORIGIN = "https://nushort.net";
var BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36 Edg/142.0.0.0";
var PAGE_SIZE = 24;
var SESSION_KEY = "nushort.session.v1";
var FACETS_CACHE_KEY = "nushort.facets.v1";
var FACETS_TTL_MS = 10 * 60 * 1000;
var DANMAKU_TTL_MS = 60 * 1000;
var DANMAKU_PAGE_LIMIT = 90;
var DANMAKU_CACHE_EPISODES = 8;
var ACCEPT_STATUS = [200, 201, 400, 401, 403, 404, 409, 422, 429, 500, 502, 503];
var LOGIN_FIELDS = [
  { key: "account", label: "账号", type: "text", required: true, maxLength: 128 },
  { key: "password", label: "密码", type: "password", required: true, maxLength: 128 }
];
var facetsMemo = null;
var danmakuMemo = {};
var danmakuMemoOrder = [];

function trim(value) {
  return value === undefined || value === null ? "" : String(value).replace(/^\s+|\s+$/g, "");
}

function finiteNumber(value, fallback) {
  var number = Number(value);
  return isFinite(number) ? number : fallback;
}

function parseJson(value) {
  if (value && typeof value === "object") {
    return value;
  }
  var text = trim(value);
  if (text === "") {
    return null;
  }
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch (error) {
    return null;
  }
}

function readState(key) {
  try {
    var raw = host.loadState(key);
    if (!raw) {
      return null;
    }
    var value = parseJson(raw);
    return value && typeof value === "object" ? value : null;
  } catch (error) {
    return null;
  }
}

function writeState(key, value) {
  try {
    host.saveState(key, JSON.stringify(value));
  } catch (error) {
    host.log("NUShort 保存本地状态失败：" + (error && error.message ? error.message : error));
  }
}

function headerValues(headers, name) {
  var values = [];
  if (!headers || typeof headers !== "object") {
    return values;
  }
  var wanted = String(name).toLowerCase();
  for (var key in headers) {
    if (!Object.prototype.hasOwnProperty.call(headers, key) || String(key).toLowerCase() !== wanted) {
      continue;
    }
    var value = headers[key];
    if (Object.prototype.toString.call(value) === "[object Array]") {
      for (var index = 0; index < value.length; index++) {
        values.push(String(value[index]));
      }
    } else if (value !== undefined && value !== null) {
      values.push(String(value));
    }
  }
  return values;
}

function applySetCookies(jar, headers) {
  var lines = headerValues(headers, "set-cookie");
  var changed = false;
  for (var index = 0; index < lines.length; index++) {
    var parts = lines[index].split(";");
    var pair = parts[0];
    var equal = pair.indexOf("=");
    if (equal <= 0) {
      continue;
    }
    var name = trim(pair.slice(0, equal));
    var value = trim(pair.slice(equal + 1));
    if (name === "") {
      continue;
    }
    var remove = false;
    for (var partIndex = 1; partIndex < parts.length; partIndex++) {
      var attribute = trim(parts[partIndex]);
      var lower = attribute.toLowerCase();
      if (lower.indexOf("max-age=") === 0) {
        remove = Number(trim(attribute.slice(8))) <= 0;
      } else if (lower.indexOf("expires=") === 0) {
        var expires = Date.parse(trim(attribute.slice(8)));
        if (!isNaN(expires) && expires <= Date.now()) {
          remove = true;
        }
      }
    }
    if (remove) {
      if (Object.prototype.hasOwnProperty.call(jar, name)) {
        delete jar[name];
        changed = true;
      }
    } else if (jar[name] !== value) {
      jar[name] = value;
      changed = true;
    }
  }
  return changed;
}

function cookieHeader(jar) {
  var parts = [];
  if (!jar || typeof jar !== "object") {
    return "";
  }
  for (var name in jar) {
    if (Object.prototype.hasOwnProperty.call(jar, name)) {
      parts.push(name + "=" + jar[name]);
    }
  }
  return parts.join("; ");
}

function loadSession() {
  var raw = readState(SESSION_KEY) || {};
  return {
    cookies: raw.cookies && typeof raw.cookies === "object" ? raw.cookies : {},
    user: raw.user && typeof raw.user === "object" ? raw.user : null,
    loggedIn: raw.loggedIn === true,
    savedAt: finiteNumber(raw.savedAt, 0)
  };
}

function saveSession(session) {
  writeState(SESSION_KEY, session);
}

function clearSession() {
  writeState(SESSION_KEY, { cookies: {}, user: null, loggedIn: false });
}

function baseHeaders() {
  return {
    "Accept": "application/json, text/plain, */*",
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.6",
    "Referer": BASE_ORIGIN + "/",
    "User-Agent": BROWSER_UA
  };
}

function request(method, path, body, options) {
  options = options || {};
  var headers = baseHeaders();
  var session = loadSession();
  var cookie = cookieHeader(session.cookies);
  if (cookie !== "") {
    headers.Cookie = cookie;
  }
  var payload = {
    url: BASE_ORIGIN + path,
    method: method,
    headers: headers,
    timeoutMs: options.timeoutMs || 20000,
    acceptStatus: ACCEPT_STATUS,
    anyStatus: true
  };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload.body = JSON.stringify(body);
  }
  if (method !== "GET") {
    headers.Origin = BASE_ORIGIN;
  }
  var response = null;
  try {
    response = host.fetch(payload);
  } catch (error) {
    if (error && Number(error.status) > 0) {
      response = { status: Number(error.status), headers: {}, body: error.body || "", url: payload.url };
    } else {
      var failure = new Error("NUShort 线路连接失败：" + (error && error.message ? error.message : String(error)));
      failure.network = true;
      throw failure;
    }
  }
  if (!response || typeof response !== "object") {
    throw new Error("NUShort 接口返回为空");
  }
  if (response.headers) {
    session = loadSession();
    if (applySetCookies(session.cookies, response.headers)) {
      saveSession(session);
    }
  }
  return response;
}

function serverMessage(response, fallback) {
  var data = parseJson(response && response.body);
  if (data && typeof data === "object") {
    var message = trim(data.error || data.message || data.msg || data.detail);
    if (message !== "") {
      return message;
    }
  }
  return fallback;
}

function requireObject(response, action) {
  var status = Number(response && response.status);
  if (status < 200 || status >= 300) {
    if (status === 429) {
      throw new Error("NUShort 请求过于频繁，请稍后重试");
    }
    throw new Error(serverMessage(response, "NUShort " + action + "失败（HTTP " + status + "）"));
  }
  var data = parseJson(response.body);
  if (!data || typeof data !== "object") {
    throw new Error("NUShort " + action + "返回数据无效");
  }
  return data;
}

function absoluteUrl(value) {
  var address = trim(value);
  if (address === "") {
    return "";
  }
  if (/^https?:\/\//i.test(address)) {
    return address;
  }
  if (address.indexOf("//") === 0) {
    return "https:" + address;
  }
  try {
    return host.resolveUrl(BASE_ORIGIN + "/", address);
  } catch (error) {
    return BASE_ORIGIN + (address.charAt(0) === "/" ? address : "/" + address);
  }
}

function tagsOf(item) {
  var tags = [];
  var seen = {};
  function add(value) {
    var tag = trim(value);
    if (tag !== "" && !Object.prototype.hasOwnProperty.call(seen, tag)) {
      seen[tag] = true;
      tags.push(tag);
    }
  }
  if (Object.prototype.toString.call(item.tags) === "[object Array]") {
    for (var index = 0; index < item.tags.length; index++) {
      add(item.tags[index]);
    }
  } else if (typeof item.tags === "string") {
    var parts = item.tags.split(/\s+/);
    for (var partIndex = 0; partIndex < parts.length; partIndex++) {
      add(parts[partIndex]);
    }
  }
  if (Object.prototype.toString.call(item.tagInfo) === "[object Array]") {
    for (var infoIndex = 0; infoIndex < item.tagInfo.length; infoIndex++) {
      var info = item.tagInfo[infoIndex];
      add(info && (info.name || info.tag));
    }
  }
  return tags;
}

function dramaOf(item) {
  item = item || {};
  var sourceId = trim(item.id || item.sourceId);
  var title = trim(item.name || item.title) || "未命名短剧";
  var cover = absoluteUrl(item.cover || item.coverUrl || item.poster);
  var description = trim(item.desc || item.description || item.intro || item.synopsis || item.tagline);
  var total = finiteNumber(item.eps || item.totalEpisode || item.episodeCount || item.total_episodes, 0);
  var rating = item.rating && typeof item.rating === "object" ? finiteNumber(item.rating.avg, 0) : finiteNumber(item.rating, 0);
  if (rating <= 0) {
    rating = finiteNumber(item.score, 0);
  }
  var views = finiteNumber(item.views || item.viewCount, 0);
  var contentTags = tagsOf(item);
  var remark = "";
  if (total > 0) {
    remark = item.finished === true ? "全 " + total + " 集" : "更新至 " + total + " 集";
  }
  var releaseStatus = item.finished === true ? "已完结" : (total > 0 ? "连载中" : "");
  return {
    id: host.dramaId(sourceId),
    source: host.source,
    sourceId: sourceId,
    title: title,
    name: title,
    cover: cover,
    coverUrl: cover,
    channelName: trim(item.group) || "NUShort",
    categoryName: trim(item.type) || "短剧",
    typeName: trim(item.type) || "短剧",
    remark: remark,
    badge: trim(item.badges || item.badge),
    sourceUrl: BASE_ORIGIN + "/",
    desc: description,
    intro: description,
    synopsis: description,
    score: rating > 0 ? rating.toFixed(1) : "",
    views: views > 0 ? String(views) : "",
    tags: contentTags,
    totalEpisode: total,
    episodeCount: total,
    releaseStatus: releaseStatus
  };
}

function normalizePage(page) {
  var value = Number(page);
  if (!(value >= 1) || Math.floor(value) !== value || value > 10000) {
    return 0;
  }
  return value;
}

function mapDramas(rows) {
  var items = [];
  var seen = {};
  if (Object.prototype.toString.call(rows) !== "[object Array]") {
    return items;
  }
  for (var index = 0; index < rows.length; index++) {
    var row = rows[index] || {};
    var sourceId = trim(row.id || row.sourceId);
    if (sourceId === "" || Object.prototype.hasOwnProperty.call(seen, sourceId)) {
      continue;
    }
    seen[sourceId] = true;
    items.push(dramaOf(row));
  }
  return items;
}

function pageResult(rows, data, page) {
  var items = mapDramas(rows);
  var total = finiteNumber(data && data.total, 0);
  var hasMore = rows.length > 0 && (total > 0 ? page * PAGE_SIZE < total : rows.length >= PAGE_SIZE);
  return { items: items, hasMore: hasMore };
}

function validCategory(category) {
  var id = trim(category);
  if (id.length > 128 || /[|\/\\\x00\r\n]/.test(id)) {
    return false;
  }
  if (id === "" || id === "hot" || id === "score" || id === "created" || id === "push") {
    return true;
  }
  var prefixes = ["type:", "area:", "tag:"];
  for (var index = 0; index < prefixes.length; index++) {
    if (id.indexOf(prefixes[index]) === 0) {
      var value = id.slice(prefixes[index].length);
      if (value === "") {
        return false;
      }
      try {
        return trim(decodeURIComponent(value)) !== "";
      } catch (error) {
        return false;
      }
    }
  }
  return false;
}

function normalizeFacets(site) {
  var types = [];
  var areas = [];
  var tags = [];
  var seenTypes = {};
  var seenAreas = {};
  var seenTags = {};
  var rawTypes = Object.prototype.toString.call(site.types) === "[object Array]" ? site.types : [];
  for (var typeIndex = 0; typeIndex < rawTypes.length; typeIndex++) {
    var type = rawTypes[typeIndex] || {};
    var typeKey = trim(type.k || type.value || type.id || type.label || type.name);
    if (typeKey === "" || type.show === false || Object.prototype.hasOwnProperty.call(seenTypes, typeKey)) {
      continue;
    }
    seenTypes[typeKey] = true;
    types.push({ key: typeKey, label: trim(type.label || type.name) || typeKey });
  }
  var rawAreas = Object.prototype.toString.call(site.areas) === "[object Array]" ? site.areas : [];
  for (var areaIndex = 0; areaIndex < rawAreas.length; areaIndex++) {
    var area = rawAreas[areaIndex];
    var areaKey = trim(area && typeof area === "object" ? (area.label || area.name || area.value || area.k) : area);
    if (areaKey === "" || Object.prototype.hasOwnProperty.call(seenAreas, areaKey)) {
      continue;
    }
    seenAreas[areaKey] = true;
    areas.push(areaKey);
  }
  function addTag(value) {
    var tag = trim(value);
    if (tag !== "" && !Object.prototype.hasOwnProperty.call(seenTags, tag)) {
      seenTags[tag] = true;
      tags.push(tag);
    }
  }
  var rawTags = Object.prototype.toString.call(site.tags) === "[object Array]" ? site.tags : [];
  for (var tagIndex = 0; tagIndex < rawTags.length; tagIndex++) {
    var tagged = rawTags[tagIndex];
    addTag(tagged && typeof tagged === "object" ? (tagged.t || tagged.name || tagged.tag) : tagged);
  }
  var rawGroups = Object.prototype.toString.call(site.tagGroups) === "[object Array]" ? site.tagGroups : [];
  for (var groupIndex = 0; groupIndex < rawGroups.length; groupIndex++) {
    var group = rawGroups[groupIndex] || {};
    var groupTags = Object.prototype.toString.call(group.tags) === "[object Array]" ? group.tags : [];
    for (var groupTagIndex = 0; groupTagIndex < groupTags.length; groupTagIndex++) {
      var grouped = groupTags[groupTagIndex];
      addTag(grouped && typeof grouped === "object" ? (grouped.t || grouped.name || grouped.tag) : grouped);
    }
  }
  return { types: types, areas: areas, tags: tags };
}

function getFacets(force) {
  if (!force && facetsMemo) {
    return facetsMemo;
  }
  if (!force) {
    try {
      var cached = parseJson(host.cacheGet(FACETS_CACHE_KEY));
      if (cached && typeof cached === "object" && Object.prototype.toString.call(cached.tags) === "[object Array]") {
        facetsMemo = {
          types: Object.prototype.toString.call(cached.types) === "[object Array]" ? cached.types : [],
          areas: Object.prototype.toString.call(cached.areas) === "[object Array]" ? cached.areas : [],
          tags: cached.tags
        };
        return facetsMemo;
      }
    } catch (error) {
      host.log("NUShort 读取分类缓存失败：" + error.message);
    }
  }
  try {
    var response = request("GET", "/api/home", undefined, { timeoutMs: 20000 });
    var data = requireObject(response, "读取标签");
    if (data.site && typeof data.site === "object") {
      facetsMemo = normalizeFacets(data.site);
      try {
        host.cacheSet(FACETS_CACHE_KEY, JSON.stringify(facetsMemo), FACETS_TTL_MS);
      } catch (cacheError) {
        host.log("NUShort 写入分类缓存失败：" + cacheError.message);
      }
      return facetsMemo;
    }
  } catch (error) {
    host.log("NUShort 读取标签失败：" + error.message);
  }
  return facetsMemo || { types: [], areas: [], tags: [] };
}

function categories(force) {
  var result = [
    { id: "", name: "最新更新" },
    { id: "hot", name: "人气最高" },
    { id: "score", name: "评分最高" },
    { id: "created", name: "最新上架" },
    { id: "push", name: "众人推荐" }
  ];
  var facets = getFacets(force === true);
  var index = 0;
  for (index = 0; index < facets.types.length; index++) {
    var typeId = "type:" + encodeURIComponent(facets.types[index].key);
    if (validCategory(typeId)) {
      result.push({ id: typeId, name: facets.types[index].label });
    }
  }
  for (index = 0; index < facets.areas.length; index++) {
    var areaId = "area:" + encodeURIComponent(facets.areas[index]);
    if (validCategory(areaId)) {
      result.push({ id: areaId, name: facets.areas[index] });
    }
  }
  for (index = 0; index < facets.tags.length; index++) {
    var tagId = "tag:" + encodeURIComponent(facets.tags[index]);
    if (validCategory(tagId)) {
      result.push({ id: tagId, name: facets.tags[index] });
    }
  }
  return result;
}

function catalogQuery(category) {
  var id = trim(category);
  if (!validCategory(id)) {
    return null;
  }
  if (id === "" || id === "new") {
    return { order: "new", params: [] };
  }
  if (id === "hot" || id === "score" || id === "created" || id === "push") {
    return { order: id, params: [] };
  }
  if (id.indexOf("type:") === 0) {
    return { order: "hot", params: ["type=" + encodeURIComponent(decodeURIComponent(id.slice(5)))] };
  }
  if (id.indexOf("area:") === 0) {
    return { order: "hot", params: ["area=" + encodeURIComponent(decodeURIComponent(id.slice(5)))] };
  }
  if (id.indexOf("tag:") === 0) {
    return { order: "hot", params: ["tag=" + encodeURIComponent(decodeURIComponent(id.slice(4)))] };
  }
  return null;
}

function catalogPage(page, category) {
  var current = normalizePage(page);
  if (!current) {
    return { items: [], hasMore: false };
  }
  var query = catalogQuery(category);
  if (!query) {
    throw new Error("NUShort 没有分类：" + trim(category));
  }
  var params = ["page=" + current, "size=" + PAGE_SIZE, "order=" + encodeURIComponent(query.order)].concat(query.params);
  var response = request("GET", "/api/films?" + params.join("&"));
  var data = requireObject(response, "读取片库");
  var rows = Object.prototype.toString.call(data.items) === "[object Array]" ? data.items : [];
  return pageResult(rows, data, current);
}

function search(page, query) {
  var current = normalizePage(page);
  var keyword = trim(query);
  if (!current || keyword === "") {
    return { items: [], hasMore: false };
  }
  var params = [
    "q=" + encodeURIComponent(keyword),
    "order=hot",
    "page=" + current,
    "size=" + PAGE_SIZE
  ];
  var response = request("GET", "/api/films?" + params.join("&"));
  var data = requireObject(response, "搜索");
  var rows = Object.prototype.toString.call(data.items) === "[object Array]" ? data.items : [];
  return pageResult(rows, data, current);
}

function safeWorkId(value) {
  var id = trim(value);
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(id)) {
    throw new Error("NUShort 作品编号无效，请刷新后重试");
  }
  return id;
}

function detail(sourceId) {
  var workId = safeWorkId(sourceId);
  var response = request("GET", "/api/film/" + encodeURIComponent(workId));
  var data = requireObject(response, "读取作品信息");
  var film = data.film && typeof data.film === "object" ? data.film : data;
  if (!film || !trim(film.id || film.name)) {
    throw new Error(serverMessage(response, "NUShort 作品信息无效"));
  }
  var drama = dramaOf(film);
  var rawEpisodes = Object.prototype.toString.call(film.episodes) === "[object Array]" ? film.episodes.slice() : [];
  rawEpisodes.sort(function (left, right) {
    return finiteNumber(left && left.no, 0) - finiteNumber(right && right.no, 0);
  });
  var chapters = [];
  var seen = {};
  for (var index = 0; index < rawEpisodes.length; index++) {
    var episode = rawEpisodes[index] || {};
    var number = Number(episode.no);
    if (!(number >= 1) || Math.floor(number) !== number || Object.prototype.hasOwnProperty.call(seen, number)) {
      continue;
    }
    seen[number] = true;
    var title = trim(episode.name || episode.title) || "第" + number + "集";
    chapters.push({
      id: host.chapterId(workId, String(number)),
      source: host.source,
      title: title,
      currentEpisode: number,
      videoUrl: "nushort-episode://" + workId + "/" + number,
      pageUrl: BASE_ORIGIN + "/",
      referer: BASE_ORIGIN + "/",
      vip: episode.vip === true,
      vertical: film.orient === "portrait"
    });
  }
  if (chapters.length > 0) {
    drama.totalEpisode = chapters.length;
    drama.episodeCount = chapters.length;
    drama.remark = film.finished === true ? "全 " + chapters.length + " 集" : "更新至 " + chapters.length + " 集";
  } else {
    drama.remark = "暂无可播放分集";
  }
  return { drama: drama, chapters: chapters };
}

function playbackTarget(task) {
  task = task || {};
  var chapter = task.chapter || {};
  var workId = "";
  var episodeNumber = 0;
  var prefix = String(host.source || "nushort") + ":";
  var dramaId = trim(task.dramaId);
  if (dramaId.indexOf(prefix) === 0) {
    workId = dramaId.slice(prefix.length);
  }
  var schemeMatch = /^nushort-episode:\/\/([^\/?#]+)\/([0-9]+)$/.exec(String(chapter.videoUrl || ""));
  if (schemeMatch) {
    if (workId === "") {
      workId = schemeMatch[1];
    }
    episodeNumber = Number(schemeMatch[2]);
  }
  var current = Number(chapter.currentEpisode);
  if (current >= 1 && Math.floor(current) === current) {
    episodeNumber = current;
  }
  if (!(episodeNumber >= 1) && workId !== "") {
    try {
      var chapterPrefix = host.chapterId(workId, "");
      var chapterId = trim(chapter.id);
      if (chapterPrefix && chapterId.indexOf(chapterPrefix) === 0) {
        var suffix = chapterId.slice(chapterPrefix.length);
        if (/^[0-9]+$/.test(suffix)) {
          episodeNumber = Number(suffix);
        }
      }
    } catch (error) {
      host.log("NUShort 解析章节编号失败：" + error.message);
    }
  }
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(workId) || !(episodeNumber >= 1) || Math.floor(episodeNumber) !== episodeNumber) {
    throw new Error("NUShort 播放任务无效，请刷新详情后重试");
  }
  return { workId: workId, episodeNo: episodeNumber };
}

function loginRequiredError(message) {
  var error = new Error(message);
  error.loginRequired = true;
  return error;
}

function resolveMedia(task) {
  var target = playbackTarget(task);
  var path = "/api/film/" + encodeURIComponent(target.workId) + "?ep=" + target.episodeNo;
  var response = request("GET", path, undefined, { timeoutMs: 20000 });
  if (response.status === 401 || response.status === 403) {
    throw loginRequiredError("登录 NUShort 账号后可观看本集");
  }
  var data = requireObject(response, "获取播放地址");
  var film = data.film && typeof data.film === "object" ? data.film : data;
  var episodes = Object.prototype.toString.call(film.episodes) === "[object Array]" ? film.episodes : [];
  var episode = null;
  for (var index = 0; index < episodes.length; index++) {
    if (Number(episodes[index] && episodes[index].no) === target.episodeNo) {
      episode = episodes[index];
      break;
    }
  }
  if (!episode) {
    throw new Error("NUShort 未找到第 " + target.episodeNo + " 集");
  }
  var session = loadSession();
  var src = trim(episode.src);
  if (src === "") {
    if (session.loggedIn !== true || cookieHeader(session.cookies) === "") {
      throw loginRequiredError("登录 NUShort 账号后可观看本集");
    }
    var profileResponse = request("GET", "/api/me");
    var profile = parseJson(profileResponse.body);
    if (!(profileResponse.status >= 200 && profileResponse.status < 300 && profile && profile.user)) {
      clearSession();
      throw loginRequiredError("登录状态已失效，请重新登录后观看");
    }
    throw new Error("本集暂不可播放：" + (trim(episode.name) || "第 " + target.episodeNo + " 集"));
  }
  var videoUrl = absoluteUrl(src);
  var rawSubtitles = Object.prototype.toString.call(episode.subs) === "[object Array]" ? episode.subs : [];
  var subtitles = [];
  var hasDefault = false;
  for (var subIndex = 0; subIndex < rawSubtitles.length; subIndex++) {
    var rawSubtitle = rawSubtitles[subIndex] || {};
    var subtitleSrc = trim(rawSubtitle.src || rawSubtitle.url);
    if (subtitleSrc === "") {
      continue;
    }
    var language = trim(rawSubtitle.lang || rawSubtitle.language);
    var label = trim(rawSubtitle.label || rawSubtitle.name) || language || "字幕";
    var subtitle = {
      url: absoluteUrl(subtitleSrc),
      label: label,
      language: language,
      mimeType: trim(rawSubtitle.mime || rawSubtitle.mimeType) || "text/vtt",
      headers: {
        "Referer": BASE_ORIGIN + "/",
        "User-Agent": BROWSER_UA
      }
    };
    if (!hasDefault && (language === "zh-Hans" || language === "zh-CN" || label.indexOf("简") >= 0)) {
      subtitle.default = true;
      hasDefault = true;
    }
    subtitles.push(subtitle);
  }
  if (!hasDefault && subtitles.length > 0) {
    subtitles[0].default = true;
  }
  var cookie = cookieHeader(session.cookies);
  var credentials = {
    origin: BASE_ORIGIN,
    referer: BASE_ORIGIN + "/",
    userAgent: BROWSER_UA
  };
  if (cookie !== "") {
    credentials.cookie = cookie;
  }
  var media = {
    url: videoUrl,
    referer: BASE_ORIGIN + "/",
    subtitles: subtitles,
    credentials: credentials
  };
  var duration = Number(episode.dur);
  if (isFinite(duration) && duration > 0) {
    media.durationMs = Math.round(duration * 1000);
  }
  return media;
}

function normalizedDanmakuItems(raw) {
  var list = [];
  for (var index = 0; index < raw.length; index++) {
    var entry = raw[index] || {};
    var text = trim(entry.text || entry.content);
    if (text === "") {
      continue;
    }
    var timeMs = 0;
    if (entry.time !== undefined && entry.time !== null && isFinite(Number(entry.time))) {
      timeMs = Math.round(Number(entry.time) * 1000);
    } else {
      timeMs = Math.round(finiteNumber(entry.timeMs, -1));
    }
    if (timeMs < 0) {
      continue;
    }
    var id = trim(entry.id || entry.danmakuId);
    if (id === "" || id.length > 120) {
      id = "nushort-" + index + "-" + timeMs;
    }
    list.push({ id: id, text: text, timeMs: timeMs, order: index });
  }
  list.sort(function (left, right) {
    if (left.timeMs !== right.timeMs) {
      return left.timeMs - right.timeMs;
    }
    return left.order - right.order;
  });
  return list.map(function (entry) {
    return { id: entry.id, text: entry.text, timeMs: entry.timeMs };
  });
}

function loadDanmaku(series, video) {
  var key = series + "/" + video;
  var now = Date.now();
  var cached = danmakuMemo[key];
  if (cached && now - cached.at < DANMAKU_TTL_MS) {
    return cached.items;
  }
  var response = request("GET", "/api/danmaku/" + encodeURIComponent(series) + "/" + encodeURIComponent(video), undefined, { timeoutMs: 15000 });
  if (response.status === 404) {
    return [];
  }
  var data = requireObject(response, "读取弹幕");
  var raw = Object.prototype.toString.call(data) === "[object Array]" ? data : (Object.prototype.toString.call(data.items) === "[object Array]" ? data.items : []);
  var items = normalizedDanmakuItems(raw);
  if (!Object.prototype.hasOwnProperty.call(danmakuMemo, key)) {
    danmakuMemoOrder.push(key);
    while (danmakuMemoOrder.length > DANMAKU_CACHE_EPISODES) {
      var oldest = danmakuMemoOrder.shift();
      delete danmakuMemo[oldest];
    }
  }
  danmakuMemo[key] = { at: now, items: items };
  return items;
}

function danmakuIds(task) {
  try {
    var target = playbackTarget(task);
    return { series: target.workId, video: String(target.episodeNo) };
  } catch (error) {
    return null;
  }
}

function danmaku(series, video, startMS, durationMS) {
  var workId = trim(series);
  var episodeId = trim(video);
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(workId) || !/^[0-9]+$/.test(episodeId)) {
    throw new Error("NUShort 弹幕剧集参数无效");
  }
  var start = Math.round(finiteNumber(startMS, 0));
  var duration = Math.round(finiteNumber(durationMS, 0));
  if (start < 0 || !(duration > start)) {
    throw new Error("NUShort 弹幕时间范围无效");
  }
  var all = loadDanmaku(workId, episodeId);
  var candidates = [];
  for (var index = 0; index < all.length; index++) {
    if (all[index].timeMs >= start && all[index].timeMs < duration) {
      candidates.push(all[index]);
    }
  }
  var next = duration;
  var selected = candidates;
  if (candidates.length > DANMAKU_PAGE_LIMIT) {
    var cut = candidates[DANMAKU_PAGE_LIMIT].timeMs;
    if (cut > start) {
      next = cut;
      selected = [];
      for (var cutIndex = 0; cutIndex < candidates.length && candidates[cutIndex].timeMs < next && selected.length < DANMAKU_PAGE_LIMIT; cutIndex++) {
        selected.push(candidates[cutIndex]);
      }
    } else {
      next = Math.min(duration, start + 1);
      selected = [];
      for (var tieIndex = 0; tieIndex < candidates.length && selected.length < DANMAKU_PAGE_LIMIT; tieIndex++) {
        if (candidates[tieIndex].timeMs < next) {
          selected.push(candidates[tieIndex]);
        }
      }
    }
  }
  if (next <= start) {
    next = Math.min(duration, start + 1);
  }
  return {
    episodeId: episodeId,
    items: selected,
    startMs: start,
    nextMs: next,
    total: all.length
  };
}

function minimalUser(raw, fallbackAccount) {
  raw = raw && typeof raw === "object" ? raw : {};
  return {
    id: raw.id || raw.userId || "",
    account: trim(raw.account || raw.username || raw.name) || trim(fallbackAccount),
    name: trim(raw.nick || raw.nickname || raw.name || raw.username || raw.account) || trim(fallbackAccount)
  };
}

function displayName(user) {
  if (!user || typeof user !== "object") {
    return "";
  }
  return trim(user.nick || user.nickname || user.name || user.username || user.account) || "NUShort 用户";
}

function loggedOutView(hint) {
  return {
    loggedIn: false,
    name: "",
    hint: hint || "使用 NUShort 网站账号登录，登录后可观看全部剧集并加载字幕与弹幕。",
    fields: LOGIN_FIELDS
  };
}

function loggedInView(session, hint) {
  return {
    loggedIn: true,
    name: displayName(session && session.user) || "NUShort 用户",
    hint: hint || "已登录 NUShort，Cookie 已保存在本机。"
  };
}

function storeUser(raw, fallbackAccount) {
  var session = loadSession();
  session.user = minimalUser(raw, fallbackAccount || (session.user && session.user.account));
  session.loggedIn = true;
  session.savedAt = Date.now();
  saveSession(session);
  return session;
}

function statusResult() {
  var session = loadSession();
  if (session.loggedIn !== true || cookieHeader(session.cookies) === "") {
    return loggedOutView();
  }
  var response = null;
  try {
    response = request("GET", "/api/me");
  } catch (error) {
    if (session.user) {
      return loggedInView(session, "网络暂不可用，当前显示本机保存的登录状态。");
    }
    return loggedOutView("网络暂不可用：" + error.message);
  }
  var data = parseJson(response.body);
  if (response.status === 401 || response.status === 403) {
    clearSession();
    return loggedOutView("登录已过期，请重新登录。");
  }
  if (response.status >= 200 && response.status < 300) {
    if (data && data.user) {
      session = storeUser(data.user, session.user && session.user.account);
      return loggedInView(session);
    }
    clearSession();
    return loggedOutView("登录状态已失效，请重新登录。");
  }
  if (session.user) {
    return loggedInView(session, "登录校验暂时失败（HTTP " + response.status + "），当前显示本机保存的登录状态。");
  }
  return loggedOutView("登录校验失败（HTTP " + response.status + "），请稍后重试。");
}

function loginAccount(input) {
  input = input && typeof input === "object" ? input : {};
  var account = trim(input.account || input.username || input.identifier || input.name);
  var password = input.password === undefined || input.password === null ? "" : String(input.password);
  if (account === "" || password === "") {
    throw new Error("请输入 NUShort 账号和密码");
  }
  var response = request("POST", "/api/auth/login", { account: account, password: password });
  if (response.status < 200 || response.status >= 300) {
    if (response.status === 409) {
      throw new Error(serverMessage(response, "该账号当前已在其他设备登录，请先在原设备退出或稍后重试"));
    }
    if (response.status === 400 || response.status === 401 || response.status === 403) {
      throw new Error(serverMessage(response, "NUShort 账号或密码错误"));
    }
    throw new Error(serverMessage(response, "NUShort 登录失败（HTTP " + response.status + "）"));
  }
  var data = parseJson(response.body);
  var session = loadSession();
  if (cookieHeader(session.cookies) === "") {
    throw new Error("NUShort 登录接口没有返回登录凭据");
  }
  storeUser(data && data.user ? data.user : null, account);
  var verified = statusResult();
  if (!verified.loggedIn) {
    clearSession();
    throw new Error("NUShort 登录未生效，请稍后重试");
  }
  return verified;
}

function logoutAccount() {
  var session = loadSession();
  if (session.loggedIn === true && cookieHeader(session.cookies) !== "") {
    try {
      request("POST", "/api/auth/logout", {});
    } catch (error) {
      host.log("NUShort 退出登录请求失败：" + error.message);
    }
  }
  writeState(SESSION_KEY, { cookies: {}, user: null, loggedIn: false });
  return loggedOutView("已退出 NUShort 登录。");
}

function account(command, payload) {
  var name = trim(command).toLowerCase();
  var input = payload;
  if (typeof input === "string") {
    input = parseJson(input) || {};
  }
  input = input && typeof input === "object" ? input : {};
  if (name === "" || name === "status") {
    return statusResult();
  }
  if (name === "login") {
    return loginAccount(input);
  }
  if (name === "logout") {
    return logoutAccount();
  }
  throw new Error("NUShort 没有账号操作：" + name);
}

module.exports = {
  categories: categories,
  validCategory: validCategory,
  catalogPage: catalogPage,
  search: search,
  detail: detail,
  resolveMedia: resolveMedia,
  danmakuIds: danmakuIds,
  danmaku: danmaku,
  account: account
};
