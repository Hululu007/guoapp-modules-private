const siteName = "GagaOOLala";
const origin = "https://www.gagaoolala.com";
const apiBase = origin + "/api";
const language = "sc";
const userAgent = "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";
const pageSize = 24;

const categories = [
  { id: "vertical", name: "竖屏" },
  { id: "free", name: "免费" },
  { id: "bl", name: "BL" },
  { id: "gay", name: "男同" },
  { id: "lesbian", name: "女同" },
  { id: "queer", name: "酷儿" },
];

const categoryEndpoints = {
  vertical: { kind: "playlists", path: "/v3.0/" + language + "/playlists/vertical" },
  free: { kind: "playlists", path: "/v3.0/" + language + "/playlists/free" },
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

function cookieOf(value) {
  return cleanText(value).replace(/;.*$/, "").trim();
}

function rememberCookie(response) {
  const headers = response && response.headers ? response.headers : {};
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
  for (const item of values) {
    const match = /(?:^|;\s*)(PHPSESSID=[^;]+)/i.exec(item);
    if (match) {
      return cookieOf(match[1]);
    }
  }
  return "";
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

function videoList(data) {
  const videos = data && Array.isArray(data.videos) ? data.videos : [];
  const seen = new Set();
  const result = [];
  videos.forEach((video) => {
    if (!video || !video.id) {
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
      if (!video || !video.id) {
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
  const result = apiRequest(endpoint.path);
  const data = requireSuccess(result);
  return endpoint.kind === "playlists" ? playlistVideos(data) : videoList(data);
}

function detailOf(sourceId) {
  const parsed = splitSourceId(sourceId);
  if (!parsed) {
    throw new Error(siteName + " 视频标识无效，请刷新列表");
  }
  const path = "/v3.0/" + language + "/videos/" + encodeURIComponent(parsed.id) + "/" + encodeURIComponent(parsed.slug);
  const video = requireSuccess(apiRequest(path));
  if (!video || !video.id) {
    throw new Error(siteName + " 详情不存在");
  }
  const drama = dramaOf(video);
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
  return { drama, chapters };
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
  if (cleanText(current.cookie) === "") {
    return status;
  }
  try {
    const response = host.fetch({
      url: origin + "/" + language + "/home",
      method: "GET",
      headers: { Cookie: current.cookie, "User-Agent": userAgent, "X-Requested-With": "XMLHttpRequest" },
      timeoutMs: 15000,
      limit: 1 << 20,
    });
    const body = typeof response.body === "string" ? response.body : "";
    const match = /"isLoggedIn"\s*:\s*(true|false)/.exec(body);
    status.loggedIn = match !== null && match[1] === "true";
    if (!status.loggedIn) {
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
  const response = host.fetch({
    url: origin + "/" + language + "/user/login",
    method: "GET",
    headers: { "User-Agent": userAgent, Referer: origin + "/" + language + "/home" },
    timeoutMs: 20000,
    limit: 1 << 20,
  });
  const body = typeof response.body === "string" ? response.body : "";
  const csrfMatch = /"csrf"\s*:\s*"([a-f0-9]+)"/i.exec(body);
  const csrf = csrfMatch ? csrfMatch[1] : "";
  const cookie = rememberCookie(response);
  return { csrf, cookie };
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
  if (page.csrf === "") {
    throw new Error(siteName + " 登录页未取得安全令牌，请稍后重试");
  }
  const response = formRequest("/" + language + "/user/login", {
    csrf: page.csrf,
    email,
    passwd: secret,
  }, page.cookie);
  const cookie = rememberCookie(response) || page.cookie;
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
  if (cookie === "") {
    throw new Error(siteName + " 登录成功但未取得会话，请重试");
  }
  saveSession({ cookie, email, name: email, loggedIn: true });
  return accountStatus();
}

function logoutAccount() {
  saveSession(null);
  return accountStatus();
}

function playUrl(task) {
  const parsed = chapterKey(task);
  if (!parsed) {
    throw new Error(siteName + " 播放标识无效，请刷新详情");
  }
  const current = session();
  if (cleanText(current.cookie) === "") {
    throw new Error(siteName + " 需要登录后播放，请先在模块账号中登录");
  }
  const path = "/v1.0/" + language + "/videos/" + encodeURIComponent(parsed.id) + "/" + encodeURIComponent(parsed.slug) + "/play";
  const result = apiRequest(path, { cookie: current.cookie });
  const data = requireSuccess(result);
  if (!data || typeof data !== "object") {
    throw new Error(siteName + " 未返回播放地址");
  }
  const address = absoluteUrl(data.m3u8) || absoluteUrl(data.dash);
  if (address === "") {
    throw new Error(siteName + " 该片暂无可播放地址");
  }
  const media = {
    url: address,
    referer: origin + "/",
    credentials: {
      cookie: current.cookie,
      origin,
      referer: origin + "/",
      userAgent,
    },
  };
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
    const data = requireSuccess(apiRequest(path));
    return pageOf(videoList(data), page);
  },

  detail(sourceId) {
    return detailOf(sourceId);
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
