const siteName = "GagaOOLala";
const origin = "https://www.gagaoolala.com";
const apiBase = origin + "/api";
const language = "sc";
const userAgent = "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";
const pageSize = 24;

const categories = [
  { id: "vertical", name: "竖屏" },
  { id: "free", name: "免费" },
  { id: "movie", name: "电影" },
  { id: "short", name: "短片" },
  { id: "bl", name: "BL" },
  { id: "gay", name: "男同" },
  { id: "lesbian", name: "女同" },
  { id: "queer", name: "酷儿" },
];

const categoryEndpoints = {
  vertical: { kind: "playlists", path: "/v3.0/" + language + "/playlists/vertical" },
  free: { kind: "playlists", path: "/v3.0/" + language + "/playlists/free" },
  // 网页的 /sc/category/1/tag=电影（短片）是前端按 video.tags 客户端过滤的，
  // 接口对 tag 参数不响应、返回该分类全量；模块同样拉全量再按影片类型标签过滤，
  // 结果与网页一致。
  movie: { kind: "videos", path: "/v3.0/" + language + "/playlists/categories/1/gay", tag: "电影" },
  short: { kind: "videos", path: "/v3.0/" + language + "/playlists/categories/1/gay", tag: "短片" },
  bl: { kind: "videos", path: "/v3.0/" + language + "/playlists/categories/4/bl" },
  gay: { kind: "videos", path: "/v3.0/" + language + "/playlists/categories/1/gay" },
  lesbian: { kind: "videos", path: "/v3.0/" + language + "/playlists/categories/2/lesbian" },
  queer: { kind: "videos", path: "/v3.0/" + language + "/playlists/categories/3/queer" },
};

function cleanText(value) {
  return String(value === undefined || value === null ? "" : value).replace(/\s+/g, " ").trim();
}

function absoluteUrl(raw) {
  const text = cleanText(raw);
  if (text === "") {
    return "";
  }
  try {
    const resolved = host.resolveUrl(origin + "/", text);
    return /^https?:\/\//i.test(resolved) ? resolved : "";
  } catch (error) {
    return "";
  }
}

function coverOf(video) {
  const poster = video && video.poster ? video.poster : null;
  const pics = video && Array.isArray(video.pics) ? video.pics : [];
  const first = pics.length > 0 ? pics[0] : null;
  return absoluteUrl(poster && (poster.url || poster.thumb_url)) || absoluteUrl(first && (first.url || first.thumb_url));
}

function describe(video) {
  return cleanText(video.description || video.intro).slice(0, 1600);
}

// 详情页显示影片原名：站点用 name_local 承载原语种标题（如繁体原文、英文原名）。
// App 的剧集模型没有专门的「原名」展示位，简介是详情页独占区域（列表卡片不显示
// 简介），所以把「原名：xxx」放在简介首行，只在详情页里见到。
function originalName(video) {
  const local = cleanText(video.name_local);
  const name = cleanText(video.name);
  if (local === "" || local === name) {
    return "";
  }
  return "原名：" + local;
}

function withOriginal(description, video) {
  const prefix = originalName(video);
  if (prefix === "") {
    return description;
  }
  return description === "" ? prefix : prefix + "\n\n" + description;
}

function readState(name) {
  let raw = "";
  try {
    raw = host.loadState(name);
  } catch (error) {
    return null;
  }
  if (!raw) {
    return null;
  }
  try {
    return JSON.parse(raw);
  } catch (error) {
    return null;
  }
}

function writeState(name, value) {
  try {
    host.saveState(name, JSON.stringify(value));
  } catch (error) {
    host.log(siteName + " 写入状态失败：" + error.message);
  }
}

function session() {
  return readState("session") || {};
}

function saveSession(value) {
  writeState("session", value || {});
}

// ---- Cookie jar 持久化 ----
// 站点会话只有 PHPSESSID（8 小时滑动，闲置会被服务器回收），Set-Cookie 还带 lang
// 这类长期 cookie。旧实现只存 PHPSESSID，既会顶掉其它 cookie，又只在播放 / 查状态
// 时才带 cookie —— 翻列表不续期，超过 8 小时必然掉线。
// 这里把整个 cookie jar 一起保存：任何带 Cookie 的请求（列表 / 搜索 / 详情 / 播放）
// 都全量携带并同步响应里的新 cookie。登录后只要经常打开模块就会一直滑动续期。

function collectCookieJar(response) {
  const headers = response && response.headers ? response.headers : {};
  const jar = {};
  const values = [];
  Object.keys(headers).forEach((key) => {
    if (key.toLowerCase() !== "set-cookie") {
      return;
    }
    const raw = headers[key];
    if (Array.isArray(raw)) {
      raw.forEach((item) => values.push(String(item)));
    } else {
      values.push(String(raw));
    }
  });
  values.forEach((item) => {
    const pair = /^([^=;]+)=([^;]*)/.exec(item);
    if (!pair) {
      return;
    }
    const name = pair[1].trim();
    const value = pair[2].trim();
    if (value.toLowerCase() === "deleted" || /(?:^|;\s*)max-age\s*=\s*0/i.test(item)) {
      jar[name] = "";
    } else {
      jar[name] = value;
    }
  });
  return jar;
}

function jarToString(jar) {
  const parts = [];
  Object.keys(jar || {}).forEach((key) => {
    const value = jar[key];
    if (key !== "" && value !== "" && value !== "deleted") {
      parts.push(key + "=" + value);
    }
  });
  return parts.join("; ");
}

function cookieJar() {
  const current = session();
  const stored = current.cookies && typeof current.cookies === "object" ? current.cookies : {};
  const values = {};
  Object.keys(stored).forEach((key) => {
    const value = stored[key];
    if (key !== "" && value !== "" && value !== "deleted") {
      values[key] = value;
    }
  });
  if (Object.keys(values).length > 0) {
    return values;
  }
  // 旧格式会话：cookie 字段里只有一段 name=value，拆回 jar 兼容。
  const legacy = cleanText(current.cookie).replace(/;.*$/, "").trim();
  const eq = legacy.indexOf("=");
  if (eq > 0) {
    const jar = {};
    jar[legacy.slice(0, eq).trim()] = legacy.slice(eq + 1).trim();
    return jar;
  }
  return {};
}

function sessionCookie() {
  return jarToString(cookieJar());
}

function syncSessionCookie(response) {
  const fresh = collectCookieJar(response);
  const keys = Object.keys(fresh);
  if (keys.length === 0) {
    return;
  }
  const merged = cookieJar();
  keys.forEach((key) => {
    const value = fresh[key];
    if (value === "") {
      delete merged[key];
    } else {
      merged[key] = value;
    }
  });
  const cookie = jarToString(merged);
  if (cookie === "") {
    return;
  }
  const current = session();
  writeState("session", Object.assign({}, current, { cookie, cookies: merged }));
}

function apiRequest(path, options) {
  const input = options || {};
  const request = {
    url: apiBase + path,
    method: input.method || "GET",
    headers: {
      Accept: "application/json",
      "X-Requested-With": "XMLHttpRequest",
      "User-Agent": userAgent,
      Referer: origin + "/" + language + "/home",
    },
    timeoutMs: input.timeoutMs || 25000,
    limit: input.limit || 16 << 20,
  };
  if (input.cookie) {
    request.headers.Cookie = input.cookie;
  }
  if (input.body !== undefined) {
    request.headers["Content-Type"] = "application/json";
    request.body = JSON.stringify(input.body);
  }
  const response = host.fetch(request);
  if (input.cookie) {
    syncSessionCookie(response);
  }
  let parsed = null;
  try {
    parsed = JSON.parse(typeof response.body === "string" ? response.body : "");
  } catch (error) {
    throw new Error(siteName + " 接口返回内容无法解析");
  }
  if (!parsed || typeof parsed !== "object") {
    throw new Error(siteName + " 接口返回异常");
  }
  const result = { json: parsed, response };
  return result;
}

function requireSuccess(result) {
  const json = result.json;
  if (json.success !== 1) {
    throw new Error(cleanText(json.msg) || siteName + " 接口返回异常");
  }
  return json.data;
}

function splitSourceId(sourceId) {
  const parts = String(sourceId || "").split("|");
  if (parts.length < 2 || !/^[0-9]{1,12}$/.test(parts[0]) || cleanText(parts[1]) === "") {
    return null;
  }
  return { id: parts[0], slug: parts.slice(1).join("|") };
}

function chapterKey(task) {
  const sourceId = String((task && task.dramaId) || "").replace(host.source + ":", "");
  const prefix = host.chapterId(sourceId, "");
  const chapter = (task && task.chapter) || {};
  const id = typeof chapter.id === "string" ? chapter.id : "";
  if (id.indexOf(prefix) !== 0) {
    return null;
  }
  return splitSourceId(id.slice(prefix.length));
}

function dramaOf(video) {
  const id = String(video.id);
  const slug = cleanText(video.slug);
  const sourceId = slug === "" ? id : id + "|" + slug;
  const title = cleanText(video.name) || cleanText(video.name_local) || siteName + " " + id;
  const description = describe(video);
  const drama = {
    id: host.dramaId(sourceId),
    source: host.source,
    sourceId,
    title,
    name: title,
    desc: description,
    intro: description,
    cover: coverOf(video),
    coverUrl: coverOf(video),
    poster: coverOf(video),
    channelName: siteName,
    categoryName: cleanText(video.category_name),
    tags: Array.isArray(video.tags) ? video.tags.slice(0, 12) : [],
    sourceUrl: cleanText(video.url) || origin + "/" + language + "/videos/" + id + "/" + slug,
    year: String(video.year_released || ""),
    remark: cleanText(video.duration_min) ? String(video.duration_min) + " 分钟" : "",
  };
  const free = parseInt(video.is_free, 10);
  if (free === 0) {
    drama.vip = true;
  }
  const episodeCount = parseInt(video.episode, 10);
  if (episodeCount > 0) {
    drama.totalEpisode = episodeCount;
  }
  return drama;
}

// 封面上标「即将上架」的视频播放接口会拒绝，列表直接过滤，避免点了看不了。
function isWatchable(video) {
  return parseInt(video.is_coming_soon, 10) !== 1;
}

function videoList(data) {
  const videos = data && Array.isArray(data.videos) ? data.videos : [];
  const seen = new Set();
  const result = [];
  videos.forEach((video) => {
    if (!video || !video.id || !isWatchable(video)) {
      return;
    }
    const key = String(video.id);
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    result.push(video);
  });
  return result;
}

function playlistVideos(data) {
  const playlists = Array.isArray(data) ? data : [];
  const seen = new Set();
  const result = [];
  playlists.forEach((playlist) => {
    (Array.isArray(playlist && playlist.videos) ? playlist.videos : []).forEach((video) => {
      if (!video || !video.id || !isWatchable(video)) {
        return;
      }
      const key = String(video.id);
      if (seen.has(key)) {
        return;
      }
      seen.add(key);
      result.push(video);
    });
  });
  return result;
}

function pageOf(videos, page) {
  if (!(page >= 1) || page > 1000) {
    return { items: [], hasMore: false };
  }
  const start = (page - 1) * pageSize;
  const slice = videos.slice(start, start + pageSize);
  return { items: slice.map(dramaOf), hasMore: start + pageSize < videos.length };
}

function catalogVideos(category) {
  const endpoint = categoryEndpoints[category];
  if (!endpoint) {
    throw new Error(siteName + " 没有分类 " + category);
  }
  const result = apiRequest(endpoint.path, { cookie: sessionCookie() });
  const data = requireSuccess(result);
  const videos = endpoint.kind === "playlists" ? playlistVideos(data) : videoList(data);
  if (endpoint.tag) {
    return videos.filter((video) => Array.isArray(video.tags) && video.tags.indexOf(endpoint.tag) >= 0);
  }
  return videos;
}

function detailOf(sourceId) {
  const parsed = splitSourceId(sourceId);
  if (!parsed) {
    throw new Error(siteName + " 视频标识无效，请刷新列表");
  }
  const path = "/v3.0/" + language + "/videos/" + encodeURIComponent(parsed.id) + "/" + encodeURIComponent(parsed.slug);
  const video = requireSuccess(apiRequest(path, { cookie: sessionCookie() }));
  if (!video || !video.id) {
    throw new Error(siteName + " 详情不存在");
  }
  const drama = dramaOf(video);
  const described = withOriginal(describe(video), video);
  if (described !== drama.desc) {
    drama.desc = described;
    drama.intro = described;
  }
  const episodes = Array.isArray(video.episodes) ? video.episodes : [];
  const chapters = [];
  if (episodes.length > 0) {
    episodes.forEach((episode, index) => {
      const episodeId = String(episode.id || "");
      const episodeSlug = cleanText(episode.slug);
      if (episodeId === "" || episodeSlug === "") {
        return;
      }
      chapters.push({
        id: host.chapterId(drama.sourceId, episodeId + "|" + episodeSlug),
        source: host.source,
        title: "EP" + (parseInt(episode.episode, 10) || index + 1),
        currentEpisode: parseInt(episode.episode, 10) || index + 1,
        pageUrl: cleanText(episode.url),
      });
    });
  }
  if (chapters.length === 0) {
    chapters.push({
      id: host.chapterId(drama.sourceId, String(video.id) + "|" + cleanText(video.slug)),
      source: host.source,
      title: "正片",
      currentEpisode: 1,
      pageUrl: cleanText(video.url),
    });
  }
  drama.totalEpisode = chapters.length;
  drama.remark = "共 " + chapters.length + " 集";
  // 聚合条目(剧集)的 episode 字段是 0，详情页头部的「共 N 集」靠 drama.episodes；
  // 已取到分集后按实有集数补上（单季与多季的当前季都成立）。
  drama.episodes = chapters.length;
  return { drama, chapters, video };
}

// ---- 多季 ----
// 站点的「多季」是每季一个独立作品条目：聚合条目详情带 seasons 数组，每项是该季的
// 入口（id/slug/season/episode/name）。App 的季能力把每季当独立 drama，点季卡后
// 重新拉取该季详情，所以这里返回的列表要包含所有季入口 + 当前条目自身（App 要求
// 列表里出现当前条目且至少两项，否则整组丢弃）。

function seasonEntryDrama(entry, base, seasonNumber) {
  const id = String(entry.id || "");
  const slug = cleanText(entry.slug);
  if (id === "" || slug === "") {
    return null;
  }
  let video = {
    id,
    slug,
    name: cleanText(entry.name) || cleanText(base.name),
    poster: base.poster,
    pics: base.pics,
    description: base.description,
    intro: base.intro,
    tags: base.tags,
    category_name: base.category_name,
    is_free: base.is_free,
    url: cleanText(entry.url) || cleanText(base.url),
  };
  try {
    // 拉一次各季详情，拿到该季真实集数（episode）与封面，季卡上才能显示「共 N 集」。
    const path = "/v3.0/" + language + "/videos/" + encodeURIComponent(id) + "/" + encodeURIComponent(slug);
    const fresh = requireSuccess(apiRequest(path, { cookie: sessionCookie() }));
    if (fresh && fresh.id) {
      video = fresh;
    }
  } catch (error) {
    host.log(siteName + " 第 " + seasonNumber + " 季详情获取失败，用列表信息兜底：" + error.message);
  }
  const drama = dramaOf(video);
  // 季卡上的「共 N 集」读 drama.episodes；dramaOf 只填了 totalEpisode，这里补全。
  const seasonEpisodes = parseInt(video.episode, 10);
  if (seasonEpisodes > 0) {
    drama.episodes = seasonEpisodes;
  }
  // 基准剧名：聚合条目名是纯剧名；若当前条目是季条目，名字带「：第N季 第M集」后缀，
  // 需要剥掉才能得到剧名（「杀死你的旅程：第2季 第1集」→「杀死你的旅程」）。
  const title = seriesTitleOf(base);
  if (title !== "") {
    drama.title = title + " 第" + seasonNumber + "季";
    drama.name = drama.title;
  }
  return drama;
}

function seriesTitleOf(video) {
  const title = cleanText(video.name);
  const match = /第[0-9一二三四五六七八九十百]+季/.exec(title);
  if (match && match.index > 0) {
    return title.slice(0, match.index).replace(/[：:\s]+$/, "").trim();
  }
  return title;
}

function seasonsOfVideo(video) {
  const seasons = Array.isArray(video.seasons) ? video.seasons : [];
  if (seasons.length === 0) {
    return [];
  }
  const currentId = String(video.id);
  let currentNumber = parseInt(video.season, 10);
  if (!(currentNumber > 0)) {
    currentNumber = 1;
  }
  const items = [{ number: currentNumber, drama: dramaOf(video) }];
  const usedIds = {};
  usedIds[currentId] = true;
  seasons.forEach((entry) => {
    const id = String(entry.id || "");
    const number = parseInt(entry.season, 10);
    if (id === "" || usedIds[id] || !(number > 0)) {
      return;
    }
    if (items.some((item) => item.number === number)) {
      return;
    }
    const drama = seasonEntryDrama(entry, video, number);
    if (!drama) {
      return;
    }
    usedIds[id] = true;
    items.push({ number, drama });
  });
  if (items.length < 2) {
    return [];
  }
  items.sort((left, right) => left.number - right.number);
  return items;
}

function accountStatus() {
  const current = session();
  const status = {
    loggedIn: false,
    guest: false,
    name: cleanText(current.name || current.email),
    account: cleanText(current.email),
    hint: "免费影片也需要登录后播放；请注册 GagaOOLala 账号。",
    registerUrl: origin + "/" + language + "/landing",
    fields: [
      { key: "identifier", label: "邮箱", type: "text", hint: "GagaOOLala 注册邮箱" },
      { key: "password", label: "密码", type: "password" },
    ],
  };
  if (sessionCookie() === "") {
    return status;
  }
  try {
    // 站点会在部分请求里轮换 PHPSESSID，先同步再判断，避免拿着旧会话误判过期。
    const response = host.fetch({
      url: origin + "/" + language + "/home",
      method: "GET",
      headers: { Cookie: sessionCookie(), "User-Agent": userAgent, "X-Requested-With": "XMLHttpRequest" },
      timeoutMs: 15000,
      limit: 1 << 20,
    });
    const body = typeof response.body === "string" ? response.body : "";
    const match = /"isLoggedIn"\s*:\s*(true|false)/.exec(body);
    if (match !== null) {
      syncSessionCookie(response);
    }
    status.loggedIn = match !== null && match[1] === "true";
    if (match === null) {
      // 页面里没有登录标记（风控页、维护页等），不能据此判定登录失效。
      status.loggedIn = current.loggedIn === true;
      status.message = "登录状态暂无法验证，播放失败时请重新登录";
    } else if (!status.loggedIn) {
      saveSession(null);
      status.account = "";
      status.name = "";
      status.message = "登录已过期，请重新登录";
    }
  } catch (error) {
    status.loggedIn = current.loggedIn === true;
    status.message = "登录状态暂无法验证，播放失败时请重新登录";
  }
  return status;
}

function loginPage() {
  // 网页会在登录页 HTML 里输出 csrf，但实际提交的登录表单并不带这个字段。
  // 这里只取 GET 下发的 PHPSESSID；POST 时多带 csrf 会被站点判为「登入失败」。
  // 同时把 lang 这类长效 cookie 一并收进 jar，登录后随每次请求携带。
  const response = host.fetch({
    url: origin + "/" + language + "/user/login",
    method: "GET",
    headers: { "User-Agent": userAgent, Referer: origin + "/" + language + "/home" },
    timeoutMs: 20000,
    limit: 1 << 20,
  });
  const jar = collectCookieJar(response);
  const cookie = jarToString(jar);
  return cookie !== "" ? { cookie, cookies: jar } : { cookie: "", cookies: {} };
}

function formRequest(path, form, cookie) {
  const pairs = [];
  Object.keys(form).forEach((key) => {
    pairs.push(encodeURIComponent(key) + "=" + encodeURIComponent(form[key]));
  });
  const request = {
    url: origin + path,
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
      Accept: "application/json, text/plain, */*",
      "X-Requested-With": "XMLHttpRequest",
      "User-Agent": userAgent,
      Origin: origin,
      Referer: origin + "/" + language + "/user/login",
    },
    body: pairs.join("&"),
    timeoutMs: 25000,
    limit: 1 << 20,
  };
  if (cookie) {
    request.headers.Cookie = cookie;
  }
  return host.fetch(request);
}

function loginAccount(identifier, password) {
  const email = String(identifier === undefined || identifier === null ? "" : identifier).trim();
  const secret = String(password === undefined || password === null ? "" : password);
  if (email === "" || secret === "") {
    throw new Error("请输入 " + siteName + " 的邮箱和密码");
  }
  const page = loginPage();
  const response = formRequest("/" + language + "/user/login", {
    email,
    passwd: secret,
  }, page.cookie);
  let parsed = null;
  try {
    parsed = JSON.parse(typeof response.body === "string" ? response.body : "");
  } catch (error) {
    throw new Error(siteName + " 登录响应无法解析");
  }
  if (!parsed || parsed.success !== 1) {
    const message = cleanText(parsed && parsed.msg);
    throw new Error(message !== "" ? message : siteName + " 登录失败，请检查邮箱和密码");
  }
  // 登录页 GET 已拿到 PHPSESSID + lang，POST 若再下发新 cookie 就合并进 jar，
  // 之后所有带 Cookie 的请求都会滑动续期，避免闲置 8 小时被服务器回收会话。
  const merged = Object.assign({}, page.cookies, collectCookieJar(response));
  const cookie = jarToString(merged);
  if (cookie === "") {
    throw new Error(siteName + " 登录成功但未取得会话，请重试");
  }
  saveSession({ cookie, cookies: merged, email, name: email, loggedIn: true });
  return accountStatus();
}

function logoutAccount() {
  saveSession(null);
  return accountStatus();
}

// 站点按 UA 下发 DRM：Android / 桌面是 Widevine + PlayReady（配 DASH CENC），
// iOS Safari 是 FairPlay（配 HLS SAMPLE-AES）。本轮只在 Android 实现 DRM 播放。
function drmConfig(data) {
  const info = data && typeof data.drm === "object" && data.drm !== null ? data.drm : null;
  if (!info) {
    return null;
  }
  const widevine = info.widevine && typeof info.widevine === "object" ? info.widevine : null;
  const playready = info.playready && typeof info.playready === "object" ? info.playready : null;
  const widevineURL = widevine ? cleanText(widevine.LA_URL) : "";
  const playreadyURL = playready ? cleanText(playready.LA_URL) : "";
  if (widevineURL !== "") {
    return { scheme: "widevine", licenseUrl: widevineURL };
  }
  if (playreadyURL !== "") {
    return { scheme: "playready", licenseUrl: playreadyURL };
  }
  return null;
}

// HLS 主清单带 11 条 #EXT-X-MEDIA:TYPE=SUBTITLES 与 5 条 #EXT-X-STREAM-INF。
// DASH 清单没有字幕轨，所以把字幕播放列表显式交给 core：回环代理会把它
// 展开成单个 WebVTT，供 Android Media3 / mpv 全平台作为外挂字幕加载。
// 同时解析变体分辨率，供清晰度面板与 ExoPlayer 视频轨切换使用。
function masterPlaylist(m3u8URL, cookie) {
  const address = absoluteUrl(m3u8URL);
  if (address === "") {
    return null;
  }
  let body = "";
  try {
    const response = host.fetch({
      url: address,
      method: "GET",
      headers: {
        Accept: "*/*",
        "User-Agent": userAgent,
        Referer: origin + "/",
        Cookie: cookie,
      },
      timeoutMs: 20000,
      limit: 1 << 20,
    });
    body = typeof response.body === "string" ? response.body : "";
  } catch (error) {
    return null;
  }
  if (body.indexOf("#EXTM3U") < 0) {
    return null;
  }
  const queryIndex = address.indexOf("?");
  const base = queryIndex >= 0 ? address.slice(0, queryIndex) : address;
  const query = queryIndex >= 0 ? address.slice(queryIndex) : "";
  const prefix = base.slice(0, base.lastIndexOf("/") + 1);
  return { body, prefix, query, address };
}

function subtitleTracks(master) {
  if (!master) {
    return [];
  }
  const tracks = [];
  for (const line of master.body.split(/\r?\n/)) {
    if (line.indexOf("#EXT-X-MEDIA:") !== 0 || line.indexOf("TYPE=SUBTITLES") < 0) {
      continue;
    }
    const uri = /URI="([^"]+)"/.exec(line);
    if (!uri) {
      continue;
    }
    const name = /NAME="([^"]+)"/.exec(line);
    const lang = /LANGUAGE="([^"]+)"/.exec(line);
    const reference = uri[1];
    const url = /^https?:\/\//i.test(reference)
      ? reference
      : master.prefix + reference.replace(/^\.\//, "") + master.query;
    tracks.push({
      url,
      label: cleanText(name ? name[1] : "") || cleanText(lang ? lang[1] : "") || "字幕",
      language: cleanText(lang ? lang[1] : ""),
      mimeType: "text/vtt",
      headers: {},
    });
  }
  for (const track of tracks) {
    if (track.language === "zh-Hans" || track.label === "简体中文") {
      track.default = true;
      break;
    }
  }
  return tracks;
}

// 主清单的 #EXT-X-STREAM-INF 与 DASH Representation 一一对应：
// 2534x1080 / 1690x720 / 1126x480 / 844x360 / 564x240。
// 子清单只有视频：音频与字幕是独立的 #EXT-X-MEDIA 渲染，直接把子清单当线路
// 会丢声音和字幕。所以每个档位合成一份「该视频层 + 全部渲染」的主清单交给
// core（playlist 字段），回环代理按主清单地址改写后再播放。
function videoVariants(master) {
  if (!master) {
    return { variants: [], qualities: [] };
  }
  const lines = master.body.split(/\r?\n/);
  const header = [];
  const renditions = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (line.indexOf("#EXT-X-MEDIA:") === 0) {
      renditions.push(line);
    } else if (line.indexOf("#EXT-X-VERSION:") === 0 || line.indexOf("#EXT-X-INDEPENDENT-SEGMENTS") === 0) {
      header.push(line);
    }
  }
  const inline = renditions.length > 0 && master.address !== "";
  const variants = [];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].trim();
    if (line.indexOf("#EXT-X-STREAM-INF:") !== 0) {
      continue;
    }
    const resolution = /RESOLUTION=\d+x(\d+)/.exec(line);
    const height = resolution ? parseInt(resolution[1], 10) : 0;
    let child = "";
    for (let next = index + 1; next < lines.length; next++) {
      const candidate = lines[next].trim();
      if (candidate === "" || candidate.charAt(0) === "#") {
        continue;
      }
      child = candidate;
      break;
    }
    if (child === "" || !(height > 0)) {
      continue;
    }
    if (inline) {
      variants.push({
        url: master.address,
        playlist: ["#EXTM3U", ...header, ...renditions, line, child].join("\n") + "\n",
        quality: height,
        referer: origin + "/",
      });
      continue;
    }
    const url = /^https?:\/\//i.test(child)
      ? child
      : master.prefix + child.replace(/^\.\//, "") + master.query;
    variants.push({ url, quality: height, referer: origin + "/" });
  }
  variants.sort((left, right) => right.quality - left.quality);
  const qualities = [];
  for (const variant of variants) {
    if (qualities.indexOf(variant.quality) < 0) {
      qualities.push(variant.quality);
    }
  }
  return { variants, qualities };
}

function playUrl(task) {
  const parsed = chapterKey(task);
  if (!parsed) {
    throw new Error(siteName + " 播放标识无效，请刷新详情");
  }
  const cookie = sessionCookie();
  if (cookie === "") {
    throw new Error(siteName + " 需要登录后播放，请先在模块账号中登录");
  }
  const path = "/v1.0/" + language + "/videos/" + encodeURIComponent(parsed.id) + "/" + encodeURIComponent(parsed.slug) + "/play";
  const result = apiRequest(path, { cookie });
  if (result.json.success !== 1 && /登[录入]|login/i.test(cleanText(result.json.msg))) {
    saveSession(null);
    throw new Error(siteName + " 登录已过期，请重新登录");
  }
  const data = requireSuccess(result);
  if (!data || typeof data !== "object") {
    throw new Error(siteName + " 未返回播放地址");
  }
  const drm = drmConfig(data);
  // Widevine / PlayReady 必须配 DASH（CENC）；HLS 是 FairPlay SAMPLE-AES，
  // Android Media3 无法用 Widevine 解它。
  const address = drm
    ? absoluteUrl(data.dash) || absoluteUrl(data.noccDash) || absoluteUrl(data.m3u8)
    : absoluteUrl(data.m3u8) || absoluteUrl(data.dash);
  if (address === "") {
    throw new Error(siteName + " 该片暂无可播放地址");
  }
  const media = {
    url: address,
    referer: origin + "/",
    credentials: {
      cookie,
      origin,
      referer: origin + "/",
      userAgent,
    },
  };
  if (drm) {
    media.drm = {
      scheme: drm.scheme,
      licenseUrl: drm.licenseUrl,
      // ExpressPlay 靠 licenseUrl 里的 ExpressPlayToken 鉴权，不需要额外请求头；
      // 站点 Cookie 只用于 /api，回环 license 代理不会把它发给第三方，
      // 只带上站点 Origin，与网页播放器的跨域许可证请求一致。
      requestMode: "arraybuffer",
      licenseHeaders: { Origin: origin },
      multiSession: false,
    };
  }
  const master = masterPlaylist(data.m3u8, cookie);
  const subtitles = subtitleTracks(master);
  if (subtitles.length > 0) {
    media.subtitles = subtitles;
  }
  const levels = videoVariants(master);
  if (levels.qualities.length > 0) {
    // 声明同一个 DASH/HLS 清单里的分辨率档位，让清晰度面板不再只有「自动」。
    media.qualities = levels.qualities;
  }
  // 无 DRM 时各档位以合成主清单作为独立线路（含音频与字幕渲染），core 按 quality
  // 过滤；每条线路都带上外挂字幕，保证切到任一档位 plan.subtitles 都完整。
  // 有 DRM 时只保留档位声明，由 ExoPlayer 在 DASH 清单内做 TrackSelectionOverride。
  if (!drm && levels.variants.length > 0) {
    media.variants = levels.variants;
    if (media.subtitles) {
      for (const variant of media.variants) {
        variant.subtitles = media.subtitles;
      }
    }
  }
  if (data.duration) {
    const seconds = parseInt(data.duration, 10);
    if (seconds > 0) {
      media.durationMs = seconds * 1000;
    }
  }
  return host.prepareWebMedia(media, siteName);
}

module.exports = {
  validCategory(category) {
    return category === "" || categories.some((entry) => entry.id === category);
  },

  categories() {
    return categories;
  },

  catalogPage(page, category) {
    const selected = cleanText(category) === "" ? categories[0].id : category;
    return pageOf(catalogVideos(selected), page);
  },

  search(page, query) {
    const keyword = cleanText(query);
    if (keyword === "" || !(page >= 1) || page > 1000) {
      return { items: [], hasMore: false };
    }
    const path = "/v3.0/" + language + "/playlists/search?q=" + encodeURIComponent(keyword);
    const data = requireSuccess(apiRequest(path, { cookie: sessionCookie() }));
    return pageOf(videoList(data), page);
  },

  detail(sourceId) {
    const { drama, chapters } = detailOf(sourceId);
    return { drama, chapters };
  },

  seasons(sourceId) {
    return seasonsOfVideo(detailOf(sourceId).video);
  },

  account(command, payload) {
    const name = cleanText(command);
    const input = payload && typeof payload === "object" ? payload : {};
    if (name === "" || name === "status") {
      return accountStatus();
    }
    if (name === "login") {
      return loginAccount(input.identifier || input.email || input.account, input.password || input.passwd);
    }
    if (name === "logout") {
      return logoutAccount();
    }
    throw new Error(siteName + " 不支持的账号操作 " + name);
  },

  resolveMedia(task) {
    return playUrl(task);
  },
};
