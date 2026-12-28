"use strict";

// 果洞短剧（jellyhollow.com / jellyhollow.cn）站源模块
//
// 站点前端是 SPA，全部数据来自 https://api.jellyhollow.com/api（镜像 api.jellyhollow.cn/api），
// 接口返回 { code, data, msg }，code 1 表示成功。两个镜像站按响应速度自动择优，失败自动切换。
// 播放链路：POST /videos/<collectionId>/episodes/<episodeIndex>/play-auth。站点按集返回两种片源：
// 1) playAuth 非空：阿里云私有加密。用 STS 凭据按阿里云 RPC 签名调 GetPlayInfo（带 Rand 参数），
//    拿到 m3u8 地址和 Rand/Plaintext，按 Aliplayer 的算法离线派生 16 字节数据密钥；m3u8 + playlist + pesKey 交给 App，
//    由 App 的本地代理在转发 TS 分片时逐个 PES 做 AES-128-CBC 解密。
// 2) playAuth 为空、playUrl 非空（playProtocol=hls-clear）：明文 HLS。直接返回 playUrl 和 referer，由 App 自行拉取播放列表。

const channelName = "果洞短剧";
// 果洞有 .com / .cn 两个镜像站，接口路径一致。模块启动时用一次轻量请求比速，优先走响应快的那个；
// 当前站点请求失败（超时、连接被重置）时自动切到另一个再试一次。
const siteCandidates = [
  { id: "com", site: "https://jellyhollow.com", api: "https://api.jellyhollow.com/api" },
  { id: "cn", site: "https://jellyhollow.cn", api: "https://api.jellyhollow.cn/api" },
];
const sitePickKey = "site-pick";
const sitePickTtl = 12 * 60 * 60 * 1000;
// 私有加密片源（AliyunVoDEncryption）：TS 分片里的每个 PES 载荷用 AES-128-CBC（IV 全 0）加密，
// 密钥由站点播放器在页面内派生：随机串 u --RSA(512 位公钥)--> Rand 参数，GetPlayInfo 带上 Rand 后
// 返回 Rand/Plaintext，再用 MD5 + AES 解出 16 字节密钥。下面按 Aliplayer 2.37.8 的算法离线复现。
const vodEndpointTemplate = "https://vod.{region}.aliyuncs.com/";
const userAgent =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36";
const playerVersion = "2.37.8";
const randAlphabet = "ABCDEFGHJKMNPQRSTWXYZabcdefhijkmnprstwxyz234567890";
const randPublicKey = "00870b788b76c262325dc920361086a4c4c06720463be9e4d3f21d3ab84875f4518012c777276c7ed3153cd1eb46e3ca40d651b25584d6fbe0c7cd30f650a59485";
const randPublicExponent = 65537;

const pageSize = 20;
const requestTimeout = 25000;
const detailTtl = 10 * 60 * 1000;
const rankingKeyTtl = 20 * 60 * 1000;
const adultBirthday = "1995-05-20";

const categories = [
  { id: "all", name: "全部短剧", mode: "catalog" },
  { id: "feed", name: "最近更新", mode: "feed" },
  { id: "hot", name: "热播榜", mode: "hot" },
];

const sessionKey = "session";
const feedCursorKey = "feed-cursors";
const rankingKeyStore = "ranking-keys";

// ---------------------------------------------------------------- 基础工具

function text(value) {
  if (value === undefined || value === null) return "";
  return String(value);
}

function trimText(value) {
  return text(value).replace(/\s+/g, " ").trim();
}

function limitText(value, limit) {
  const body = trimText(value);
  return body.length > limit ? body.slice(0, limit - 1) + "…" : body;
}

function firstLine(value) {
  return text(value)
    .split(/[\r\n]+/)
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .join(" ");
}

function stripTitle(value) {
  return text(value)
    .replace(/^[《「『【\s]+/, "")
    .replace(/[》」』】\s]+$/, "")
    .trim();
}

function number(value, fallback) {
  const result = Number(value);
  return Number.isFinite(result) ? result : fallback;
}

function dateText(value) {
  const raw = trimText(value);
  if (raw === "") return "";
  const stamp = /^[0-9]+$/.test(raw) ? Number(raw) : Date.parse(raw);
  if (!Number.isFinite(stamp) || stamp <= 0) return raw.slice(0, 10);
  const date = new Date(stamp);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return date.getFullYear() + "-" + month + "-" + day;
}

function isoNow() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

function readJson(key) {
  try {
    const raw = host.loadState(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch (error) {
    host.log("果洞短剧读取本地状态失败：" + error.message);
    return null;
  }
}

function writeJson(key, value) {
  try {
    host.saveState(key, JSON.stringify(value));
  } catch (error) {
    host.log("果洞短剧写入本地状态失败：" + error.message);
  }
}

// ---------------------------------------------------------------- 站点选择

function siteById(id) {
  for (const candidate of siteCandidates) {
    if (candidate.id === id) return candidate;
  }
  return null;
}

function siteByIdOrFirst(id) {
  return siteById(id) || siteCandidates[0];
}

function pickedSite() {
  const saved = readJson(sitePickKey) || {};
  return siteByIdOrFirst(text(saved.id));
}

function activeSite() {
  return currentSite || siteCandidates[0];
}

function rememberSite(site) {
  currentSite = site;
  writeJson(sitePickKey, { id: site.id, at: Date.now() });
}

function probeSite(site) {
  const started = Date.now();
  let response;
  try {
    response = host.fetch({
      url: site.api + "/banners",
      method: "GET",
      headers: {
        Accept: "application/json, text/plain, */*",
        "User-Agent": userAgent,
        Origin: site.site,
        Referer: site.site + "/",
      },
      timeoutMs: 8000,
      limit: 1 << 20,
    });
  } catch (error) {
    return { site: site, ok: false, cost: 0, error: error };
  }
  const cost = Date.now() - started;
  const ok = !!response && (number(response.status, 0) === 0 || number(response.status, 200) < 500);
  return { site: site, ok: ok, cost: cost, error: null };
}

// 比速：对两个站点各发一个轻量请求，取最快成功的；都失败就保留原顺序。
function chooseSite(force) {
  if (!force) {
    const saved = readJson(sitePickKey) || {};
    if (siteById(text(saved.id)) && Date.now() - number(saved.at, 0) < sitePickTtl) {
      currentSite = siteById(text(saved.id));
      return currentSite;
    }
  }
  const results = [];
  for (const candidate of siteCandidates) results.push(probeSite(candidate));
  const usable = results.filter((item) => item.ok).sort((a, b) => a.cost - b.cost);
  const winner = usable.length > 0 ? usable[0].site : results[0].site;
  rememberSite(winner);
  if (usable.length === 0) {
    for (const item of results) host.log("果洞短剧站点探测失败 " + item.site.id + "：" + errorMessage(item.error));
  }
  return winner;
}

function otherSite(site) {
  for (const candidate of siteCandidates) {
    if (candidate.id !== site.id) return candidate;
  }
  return null;
}

let currentSite = null;

// ---------------------------------------------------------------- 接口请求

function queryOf(params) {
  const keys = Object.keys(params || {});
  if (keys.length === 0) return "";
  const parts = [];
  for (const key of keys) {
    const value = params[key];
    if (value === undefined || value === null) continue;
    parts.push(encodeURIComponent(key) + "=" + encodeURIComponent(text(value)));
  }
  return parts.length === 0 ? "" : "?" + parts.join("&");
}

function siteMessage(code, message) {
  const body = limitText(message, 100);
  if (code === 401) return "登录状态已失效，请重新登录果洞短剧";
  if (code === 403) return "该集需要金币或会员解锁后才能播放";
  if (code === 404) return "果洞短剧找不到这个内容，可能已下架";
  if (code === 429) return "果洞短剧请求过于频繁，请稍后再试";
  if (code === 460) return "该内容需要先完成年龄验证";
  if (code === 462) return "该账号已被站点限制访问";
  if (body !== "") return body;
  return "果洞短剧接口请求失败（" + code + "）";
}

function errorMessage(error) {
  const raw = text(error && error.body);
  if (raw !== "") {
    try {
      const parsed = JSON.parse(raw);
      const code = number(parsed && parsed.code, 0);
      if (code !== 0) return siteMessage(code, parsed.msg || parsed.message);
      if (trimText(parsed && (parsed.msg || parsed.message)) !== "") return trimText(parsed.msg || parsed.message);
    } catch (ignored) {
      // 非 JSON 响应，继续用 error.message
    }
  }
  const message = trimText(error && error.message);
  if (message !== "") return message;
  return "果洞短剧网络请求失败";
}

function apiRequestOn(site, path, opts) {
  const headers = {
    Accept: "application/json, text/plain, */*",
    "Accept-Language": "zh-CN,zh;q=0.9",
    "User-Agent": userAgent,
    Origin: site.site,
    Referer: site.site + "/",
  };
  const token = text(opts.token);
  if (token !== "") headers.Authorization = "Bearer " + token;
  const request = {
    url: site.api + path + queryOf(opts.query),
    method: opts.method || "GET",
    headers: headers,
    timeoutMs: requestTimeout,
    limit: 8 << 20,
  };
  if (opts.body !== undefined) {
    headers["Content-Type"] = "application/json";
    request.body = JSON.stringify(opts.body);
  }
  let response;
  try {
    response = host.fetch(request);
  } catch (error) {
    const wrapped = new Error(errorMessage(error));
    wrapped.network = true;
    throw wrapped;
  }
  let parsed;
  try {
    parsed = JSON.parse(text(response && response.body));
  } catch (error) {
    const wrapped = new Error("果洞短剧接口返回内容无法解析");
    wrapped.network = true;
    throw wrapped;
  }
  if (!parsed || typeof parsed !== "object") throw new Error("果洞短剧接口返回内容为空");
  const code = number(parsed.code, 0);
  if (code !== 1 && code !== 0) throw new Error(siteMessage(code, parsed.msg));
  const data = parsed.data;
  return data === undefined || data === null ? {} : data;
}

// 统一入口：先走当前站点；网络层失败就切到另一个镜像站重试一次；
// 登录态失效（401）就清掉本地会话重新登录后再试一次。
function apiRequest(path, options) {
  const opts = options || {};
  if (!currentSite) chooseSite(false);
  const site = activeSite();
  try {
    return apiRequestOn(site, path, opts);
  } catch (error) {
    const message = text(error && error.message);
    if (number(error && error.code, 0) === 401 || message.indexOf("登录状态已失效") >= 0) {
      if (opts.token !== undefined && opts.token !== "") {
        writeJson(sessionKey, {});
        const retry = Object.assign({}, opts, { token: ensureToken() });
        return apiRequestOn(site, path, retry);
      }
      throw error;
    }
    if (!(error && error.network === true)) throw error;
    const fallback = otherSite(site);
    if (!fallback) throw error;
    host.log("果洞短剧站点 " + site.id + " 请求失败，切换到 " + fallback.id + "：" + limitText(message, 80));
    try {
      const data = apiRequestOn(fallback, path, opts);
      rememberSite(fallback);
      return data;
    } catch (second) {
      throw new Error(errorMessage(second));
    }
  }
}

// ---------------------------------------------------------------- 账号会话

function loadSession() {
  const raw = readJson(sessionKey) || {};
  return {
    token: text(raw.token),
    expiresAt: number(raw.expiresAt, 0),
    account: text(raw.account),
    password: text(raw.password),
    name: text(raw.name),
    email: text(raw.email),
    userId: number(raw.userId, 0),
    adult: raw.adult === true,
    membership: raw.membership === true,
    manual: raw.manual === true,
  };
}

function storeSession(session) {
  writeJson(sessionKey, session);
  return session;
}

function sessionValid(session) {
  return session.token !== "" && session.expiresAt > Date.now() + 120000;
}

function createAccount() {
  const suffix = hexOf(host.randomBytes(9));
  return {
    account: "guodong_" + suffix + "@example.com",
    password: "Gd" + suffix + "9Kd",
  };
}

function signIn(account, password) {
  let data;
  try {
    data = apiRequest("/auth/account-login", {
      method: "POST",
      body: { account: account, password: password, registeredFromApp: false },
    });
  } catch (error) {
    const raw = text(error && error.body);
    if (raw.indexOf('"code":401') >= 0 || raw.indexOf('"code": 401') >= 0) {
      throw new Error("果洞短剧账号或密码错误，请重试");
    }
    throw error;
  }
  const token = text(data && data.token);
  if (token === "") throw new Error("果洞短剧登录失败，站点没有返回登录状态");
  const user = (data && data.user) || {};
  const previous = loadSession();
  return storeSession({
    token: token,
    expiresAt: number(data.expiresAt, Date.now() + 30 * 86400000),
    account: trimText(user.email) || account,
    password: password,
    name: text(user.nickname) || previous.name,
    email: trimText(user.email) || previous.email,
    userId: number(user.id, previous.userId),
    adult: previous.adult === true,
    membership: previous.membership === true,
    manual: previous.manual === true,
  });
}

function refreshProfile(token) {
  let profile = null;
  try {
    profile = apiRequest("/user/profile", { token: token });
  } catch (error) {
    return null;
  }
  if (!profile || typeof profile !== "object") return null;
  const next = loadSession();
  const name = trimText(profile.nickname);
  if (name !== "") next.name = name;
  const email = trimText(profile.email);
  if (email !== "") next.email = email;
  next.userId = number(profile.id, next.userId);
  next.adult = profile.adultVerified === true;
  storeSession(next);
  return profile;
}

function ensureToken() {
  const session = loadSession();
  if (sessionValid(session)) return session.token;
  if (session.account !== "" && session.password !== "") return signIn(session.account, session.password).token;
  const created = createAccount();
  return signIn(created.account, created.password).token;
}

function verifyAdult() {
  const session = loadSession();
  const token = sessionValid(session) ? session.token : ensureToken();
  if (session.adult) return token;
  const profile = refreshProfile(token);
  if (profile && profile.adultVerified === true) return token;
  apiRequest("/user/birthday", {
    method: "PUT",
    token: token,
    body: { birthDate: session.account.indexOf("guodong_") === 0 ? adultBirthday : adultBirthday },
  });
  const next = loadSession();
  next.adult = true;
  storeSession(next);
  return token;
}

function ensureSession() {
  const token = ensureToken();
  if (loadSession().adult) return token;
  return verifyAdult();
}

function activeToken() {
  const session = loadSession();
  return sessionValid(session) ? session.token : "";
}

function loginAccount(account, password) {
  signIn(account, password);
  const next = loadSession();
  next.manual = true;
  storeSession(next);
  verifyAdult();
  return accountStatus();
}

function logoutAccount() {
  const session = loadSession();
  if (sessionValid(session)) {
    try {
      apiRequest("/auth/logout", { method: "POST", token: session.token });
    } catch (error) {
      host.log("果洞短剧退出登录失败：" + error.message);
    }
  }
  writeJson(sessionKey, {});
  return accountStatus();
}

function accountStatus() {
  const session = loadSession();
  if (!sessionValid(session)) {
    const status = {
      loggedIn: false,
      guest: true,
      account: session.account,
      name: session.name,
      points: 0,
    };
    if (session.account !== "") status.message = "登录状态已失效，重新播放时会自动登录";
    return status;
  }
  const status = {
    loggedIn: true,
    guest: false,
    account: session.account,
    name: session.name,
    points: 0,
    membership: session.membership === true,
    adult: session.adult === true,
  };
  try {
    const profile = refreshProfile(session.token);
    if (profile) {
      status.account = trimText(profile.email) || status.account;
      status.name = trimText(profile.nickname) || status.name;
      status.adult = profile.adultVerified === true;
    }
    const balance = apiRequest("/user/points/balance", { token: session.token });
    status.points = number(balance && balance.balance, 0);
    const membership = apiRequest("/user/membership/status", { token: session.token });
    status.membership = !!(membership && membership.active === true);
    const latest = loadSession();
    if (latest.membership !== status.membership) {
      latest.membership = status.membership;
      storeSession(latest);
    }
  } catch (error) {
    status.message = error.message;
  }
  return status;
}

// ---------------------------------------------------------------- 剧集映射

function listDramaOf(video, index) {
  const sourceId = text(video.collectionId || video.videoId).trim();
  const title = stripTitle(video.collectionTitle || video.title) || "果洞短剧 " + sourceId;
  const updated = number(video.updatedEpisodes, 0);
  const free = video.free === true || text(video.effectivePricing) === "free";
  const pointCost = number(video.pointCost, 0);
  const creator = video.creator || {};
  return {
    id: host.dramaId(sourceId),
    source: host.source,
    sourceId: sourceId,
    title: title,
    name: title,
    desc: limitText(firstLine(video.description), 300),
    cover: text(video.thumbnailUrl),
    channelName: trimText(creator.nickname),
    tags: [],
    badge: free ? "免费" : pointCost > 0 ? pointCost + " 金币" : "",
    remark: updated > 0 ? "更新至 " + updated + " 集" : "",
    totalEpisode: updated,
    onlineDate: dateText(video.publishedAt),
    views: "0",
    score: "0",
    index: index,
  };
}

function rankedDramaOf(item, index) {
  const sourceId = text(item.videoId).trim();
  const title = stripTitle(item.title) || "果洞短剧 " + sourceId;
  const updated = number(item.updatedEpisodes, 0);
  const total = number(item.totalEpisodes, 0);
  return {
    id: host.dramaId(sourceId),
    source: host.source,
    sourceId: sourceId,
    title: title,
    name: title,
    desc: limitText(firstLine(item.overview), 300),
    cover: text(item.posterPath),
    channelName: trimText(item.creatorNickname),
    tags: [],
    badge: item.rank ? "TOP " + number(item.rank, index + 1) : "",
    remark: trimText(item.episodeProgressText) || (updated > 0 ? "更新至 " + updated + " 集" : ""),
    totalEpisode: updated > 0 ? updated : total,
    onlineDate: "",
    views: String(number(item.heatValue, 0)),
    score: "0",
    index: index,
  };
}

function listDramas(items) {
  if (!Array.isArray(items)) return [];
  const seen = {};
  const result = [];
  for (let i = 0; i < items.length; i++) {
    const entry = items[i] || {};
    const video = entry.video || entry;
    const sourceId = text(video.collectionId || video.videoId).trim();
    if (sourceId === "" || seen[sourceId]) continue;
    seen[sourceId] = true;
    const drama = listDramaOf(video, i);
    if (drama.cover === "") delete drama.cover;
    result.push(drama);
  }
  return result;
}

function dramaSourceId(task) {
  const raw = text(task && task.dramaId);
  const cut = raw.indexOf(":");
  const value = cut >= 0 ? raw.slice(cut + 1) : raw;
  const trimmed = value.trim();
  if (trimmed !== "") return trimmed;
  const drama = (task && task.drama) || {};
  return text(drama.sourceId).trim();
}

function chapterIndexOf(task) {
  const chapter = (task && task.chapter) || {};
  const rawId = text(chapter.id);
  const parts = rawId.split(":");
  if (parts.length >= 3) {
    const value = Number(parts[2]);
    if (Number.isInteger(value) && value >= 0) return value;
  }
  const fromUrl = text(chapter.videoUrl).match(/^guodong-episode:\/\/[^/]+\/([0-9]+)$/);
  if (fromUrl) return Number(fromUrl[1]);
  const pageUrl = text(chapter.pageUrl) + " " + text(chapter.videoUrl);
  const fromPage = pageUrl.match(/[?&]ep=([0-9]+)/);
  if (fromPage) return Number(fromPage[1]);
  const current = number(chapter.currentEpisode, 0);
  if (current >= 1) return current - 1;
  const index = number(task && task.index, -1);
  if (index >= 0) return index;
  throw new Error("果洞短剧分集信息无效，请刷新详情");
}

// ---------------------------------------------------------------- 分类与列表

function categoryOf(category) {
  const id = trimText(category);
  if (id === "") return categories[0];
  for (const entry of categories) {
    if (entry.id === id) return entry;
  }
  return categories[0];
}

function readCursors() {
  const raw = readJson(feedCursorKey);
  return raw || {};
}

function cursorForPage(page) {
  if (page <= 1) return "";
  const map = readCursors();
  if (map[String(page)] !== undefined) return text(map[String(page)]);
  let start = 1;
  for (let current = page - 1; current >= 1; current--) {
    if (map[String(current)] !== undefined) {
      start = current;
      break;
    }
  }
  let cursor = text(map[String(start)]);
  for (let current = start; current < page; current++) {
    const data = apiRequest("/v2/home/feed", {
      query: { pageSize: String(pageSize), cursor: cursor },
    });
    cursor = text(data && data.nextCursor);
    map[String(current + 1)] = cursor;
    if (cursor === "") {
      writeJson(feedCursorKey, map);
      return null;
    }
  }
  writeJson(feedCursorKey, map);
  return cursor;
}

function feedPage(page) {
  let cursor = "";
  if (page > 1) {
    const cached = cursorForPage(page);
    if (cached === null) return { items: [], hasMore: false };
    cursor = cached;
  }
  const data = apiRequest("/v2/home/feed", {
    query: { pageSize: String(pageSize), cursor: cursor },
  });
  const map = readCursors();
  map[String(page)] = cursor;
  map[String(page + 1)] = text(data && data.nextCursor);
  writeJson(feedCursorKey, map);
  const items = listDramas(data && data.items);
  return { items: items, hasMore: data && data.hasMore === true && items.length > 0 };
}

function rememberRankingKey(query, rankingKey) {
  const key = trimText(rankingKey);
  const raw = readJson(rankingKeyStore) || {};
  if (key === "") {
    delete raw[query];
    writeJson(rankingKeyStore, raw);
    return;
  }
  raw[query] = { key: key, at: Date.now() };
  writeJson(rankingKeyStore, raw);
}

function loadRankingKey(query) {
  const raw = readJson(rankingKeyStore) || {};
  const entry = raw[query];
  if (!entry || typeof entry !== "object") return "";
  if (number(entry.at, 0) + rankingKeyTtl < Date.now()) return "";
  return trimText(entry.key);
}

function requestSearch(query, page, rankingKey) {
  const params = { type: "video", q: query, page: String(page), pageSize: String(pageSize) };
  if (trimText(rankingKey) !== "") params.rankingKey = trimText(rankingKey);
  return apiRequest("/v2/search", { query: params });
}

// /v2/search 从第 2 页起必须带上第 1 页返回的 rankingKey，否则站点直接回「请求参数不正确」。
function searchPageOf(page, query) {
  const keyword = trimText(query);
  let rankingKey = "";
  if (page > 1) {
    rankingKey = loadRankingKey(keyword);
    if (rankingKey === "") {
      const first = requestSearch(keyword, 1, "");
      rankingKey = trimText(first && first.rankingKey);
      rememberRankingKey(keyword, rankingKey);
      if (rankingKey === "") return { items: [], hasMore: false };
    }
  }
  let data;
  try {
    data = requestSearch(keyword, page, rankingKey);
  } catch (error) {
    if (page <= 1) throw error;
    const first = requestSearch(keyword, 1, "");
    const fresh = trimText(first && first.rankingKey);
    rememberRankingKey(keyword, fresh);
    if (fresh === "") throw error;
    data = requestSearch(keyword, page, fresh);
  }
  if (page <= 1) rememberRankingKey(keyword, data && data.rankingKey);
  const items = listDramas(data && data.list);
  const totalPages = number(data && data.totalPages, 0);
  const hasMore = totalPages > 0 ? page < totalPages : items.length >= pageSize;
  return { items: items, hasMore: hasMore };
}

function allPage(page) {
  return searchPageOf(page, "");
}

function hotPage(page) {
  const data = apiRequest("/rankings/hot", {
    query: { page: String(page), pageSize: String(pageSize) },
  });
  const list = Array.isArray(data && data.items) ? data.items : [];
  const items = [];
  const seen = {};
  for (let i = 0; i < list.length; i++) {
    const drama = rankedDramaOf(list[i] || {}, i);
    if (drama.sourceId === "" || seen[drama.sourceId]) continue;
    seen[drama.sourceId] = true;
    items.push(drama);
  }
  const totalPages = number(data && data.totalPages, 0);
  const hasMore = totalPages > 0 ? page < totalPages : items.length >= pageSize;
  return { items: items, hasMore: hasMore };
}

function searchPage(page, query) {
  if (trimText(query) === "") return { items: [], hasMore: false };
  return searchPageOf(page, query);
}

// ---------------------------------------------------------------- 详情

function tagsOf(detail) {
  const result = [];
  const seen = {};
  const push = (value) => {
    const body = trimText(value);
    if (body === "" || seen[body]) return;
    seen[body] = true;
    result.push(body);
  };
  const genres = Array.isArray(detail.genres) ? detail.genres : [];
  for (const genre of genres) {
    text(genre && genre.name)
      .split(/[，,、/|]+/)
      .forEach((piece) => push(piece));
  }
  const categoryNames = Array.isArray(detail.categoryNames) ? detail.categoryNames : [];
  for (const name of categoryNames) push(name);
  return result.slice(0, 8);
}

function playPageUrl(sourceId, index) {
  return activeSite().site + "/#/play/" + encodeURIComponent(sourceId) + "?ep=" + String(index);
}

function videoPageUrl(sourceId) {
  return activeSite().site + "/#/video/" + encodeURIComponent(sourceId);
}

function nativeDecryptSupported() {
  return typeof host.supports === "function" && host.supports("pesKey") === true;
}

function detailOf(sourceId) {
  const session = loadSession();
  const token = sessionValid(session) ? session.token : "";
  const bucket = token === "" ? "guest" : String(session.userId || session.account || "user");
  const key = "detail:" + sourceId + ":" + bucket;
  const cached = host.cacheGet(key);
  if (cached) {
    try {
      return JSON.parse(cached);
    } catch (error) {
      host.log("果洞短剧详情缓存损坏，重新拉取");
    }
  }
  const id = encodeURIComponent(sourceId);
  const info = apiRequest("/videos/" + id, { token: token });
  const episodes = apiRequest("/videos/" + id + "/episodes", { token: token });

  const title = stripTitle(info.title) || "果洞短剧 " + sourceId;
  const creator = info.creator || {};
  const chapters = [];
  const list = Array.isArray(episodes && episodes.episodes) ? episodes.episodes : [];
  let playableCount = 0;
  for (const item of list) {    const index = number(item && item.episodeIndex, -1);
    if (index < 0) continue;
    const episodeNo = number(item.episodeNo, index + 1);
    const subtitle = trimText(item.episodeName);
    const free = item.free === true || item.unlocked === true || text(item.accessSource) === "free";
    const playable = free || item.locked === false;
    if (playable) playableCount += 1;
    const chapter = {
      id: host.chapterId(sourceId, String(index)),
      source: host.source,
      title: subtitle !== "" && subtitle !== String(episodeNo) ? "第 " + episodeNo + " 集 " + subtitle : "第 " + episodeNo + " 集",
      currentEpisode: episodeNo,
      videoUrl: playPageUrl(sourceId, index),
      pageUrl: playPageUrl(sourceId, index),
      referer: activeSite().site + "/",
    };
    if (!playable) chapter.vip = true;
    chapters.push(chapter);
  }

  const serialText = trimText(info.serialStatusText);
  const episodeLabel = trimText(episodes && episodes.episodeLabel);
  const remark = [serialText, episodeLabel].filter((piece) => piece !== "").join(" · ");
  const synopsis = limitText(firstLine(info.overview) || firstLine(info.description), 600);
  const browserHint = nativeDecryptSupported()
    ? ""
    : "▶ 当前 App 版本还解不了果洞的阿里云私有加密。点下方「复制链接」，把链接粘到浏览器里打开即可观看；升级 App 后可在 App 内直接播放。";
  const drama = {
    id: host.dramaId(sourceId),
    source: host.source,
    sourceId: sourceId,
    title: title,
    name: title,
    desc: synopsis,
    intro: browserHint === "" ? synopsis : synopsis === "" ? browserHint : synopsis + "\n\n" + browserHint,
    sourceUrl: videoPageUrl(sourceId),
    cover: text(info.posterPath) || text(info.backdropPath),
    channelName: trimText(creator.displayName) || trimText(creator.nickname),
    categoryName: Array.isArray(info.categoryNames) ? info.categoryNames.join(" · ") : trimText(info.categoryName),
    tags: tagsOf(info),
    remark: remark,
    badge: info.free === true ? "免费" : "",
    views: String(number(info.playCount, 0)),
    score: String(number(info.voteAverage, 0)),
    onlineDate: dateText(info.releaseDate),
    totalEpisode: number(episodes && episodes.totalEpisodes, 0) || number(episodes && episodes.updatedEpisodes, 0) || chapters.length,
    episodeCount: chapters.length,
  };
  if (drama.cover === "") delete drama.cover;
  const result = { drama: drama, chapters: chapters };
  host.cacheSet(key, JSON.stringify(result), detailTtl);
  return result;
}

// ---------------------------------------------------------------- 阿里云取流

function utf8Bytes(value) {
  return Array.prototype.slice.call(host.hexDecode(host.hexEncode(text(value))));
}

function hexOf(bytes) {
  return host.hexEncode(bytes);
}

const base64Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function base64Of(bytes) {
  const data = Array.prototype.slice.call(bytes);
  let out = "";
  for (let i = 0; i < data.length; i += 3) {
    const b0 = data[i] & 0xff;
    const b1 = i + 1 < data.length ? data[i + 1] & 0xff : 0;
    const b2 = i + 2 < data.length ? data[i + 2] & 0xff : 0;
    out += base64Alphabet[b0 >> 2];
    out += base64Alphabet[((b0 & 3) << 4) | (b1 >> 4)];
    out += i + 1 < data.length ? base64Alphabet[((b1 & 15) << 2) | (b2 >> 6)] : "=";
    out += i + 2 < data.length ? base64Alphabet[b2 & 63] : "=";
  }
  return out;
}

function sha1Bytes(input) {
  const data = Array.prototype.slice.call(input).map((byte) => byte & 0xff);
  const bitLength = data.length * 8;
  data.push(0x80);
  while (data.length % 64 !== 56) data.push(0);
  const high = Math.floor(bitLength / 4294967296);
  data.push((high >>> 24) & 0xff, (high >>> 16) & 0xff, (high >>> 8) & 0xff, high & 0xff);
  data.push((bitLength >>> 24) & 0xff, (bitLength >>> 16) & 0xff, (bitLength >>> 8) & 0xff, bitLength & 0xff);

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;
  const w = new Array(80);

  for (let offset = 0; offset < data.length; offset += 64) {
    for (let i = 0; i < 16; i++) {
      const base = offset + i * 4;
      w[i] = ((data[base] << 24) | (data[base + 1] << 16) | (data[base + 2] << 8) | data[base + 3]) >>> 0;
    }
    for (let i = 16; i < 80; i++) {
      const value = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16];
      w[i] = ((value << 1) | (value >>> 31)) >>> 0;
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    for (let i = 0; i < 80; i++) {
      let f;
      let k;
      if (i < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }
      const temp = ((((a << 5) | (a >>> 27)) >>> 0) + (f >>> 0) + e + k + w[i]) >>> 0;
      e = d;
      d = c;
      c = ((b << 30) | (b >>> 2)) >>> 0;
      b = a;
      a = temp;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
  }

  const out = [];
  for (const word of [h0, h1, h2, h3, h4]) {
    out.push((word >>> 24) & 0xff, (word >>> 16) & 0xff, (word >>> 8) & 0xff, word & 0xff);
  }
  return out;
}

function hmacSha1Bytes(keyBytes, messageBytes) {
  let key = Array.prototype.slice.call(keyBytes).map((byte) => byte & 0xff);
  if (key.length > 64) key = sha1Bytes(key);
  while (key.length < 64) key.push(0);
  const inner = [];
  const outer = [];
  for (let i = 0; i < 64; i++) {
    inner.push(key[i] ^ 0x36);
    outer.push(key[i] ^ 0x5c);
  }
  const innerDigest = sha1Bytes(inner.concat(Array.prototype.slice.call(messageBytes).map((byte) => byte & 0xff)));
  return sha1Bytes(outer.concat(innerDigest));
}

function encodeParam(value) {
  return encodeURIComponent(text(value)).replace(/[!'()*]/g, (ch) => "%" + ch.charCodeAt(0).toString(16).toUpperCase());
}

function signAliyun(params, secret) {
  const keys = Object.keys(params).sort();
  const canonical = keys.map((key) => encodeParam(key) + "=" + encodeParam(params[key])).join("&");
  const stringToSign = "GET&" + encodeParam("/") + "&" + encodeParam(canonical);
  return base64Of(hmacSha1Bytes(utf8Bytes(secret + "&"), utf8Bytes(stringToSign)));
}

function decodePlayAuth(playAuth) {
  const raw = text(playAuth).trim();
  if (raw === "") throw new Error("果洞短剧播放凭据为空");
  let parsed;
  try {
    parsed = JSON.parse(host.utf8Decode(host.base64Decode(raw)));
  } catch (error) {
    throw new Error("果洞短剧播放凭据解析失败");
  }
  if (!parsed || typeof parsed !== "object") throw new Error("果洞短剧播放凭据无效");
  return parsed;
}

// AES-128-CBC（PKCS7）。key/iv 都是 16 字节的 ASCII 片段，密文是 base64。
function aesDecryptPart(cipherText, keyPart, ivPart) {
  const data = host.base64Decode(trimText(cipherText));
  if (!data || data.length === 0 || data.length % 16 !== 0) throw new Error("AES 密文长度无效");
  const plain = host.aesCbcDecrypt(utf8Bytes(keyPart), utf8Bytes(ivPart), data);
  const length = plain ? plain.length : 0;
  if (length === 0) throw new Error("AES 解密结果为空");
  const pad = plain[length - 1] & 0xff;
  if (pad < 1 || pad > 16 || pad > length) throw new Error("AES 填充无效");
  return Array.prototype.slice.call(plain, 0, length - pad);
}

function md5Hex(input) {
  return hexOf(host.md5(utf8Bytes(input)));
}

// 对应 Aliplayer 的 _yekced(u, rand, plaintext)：
// k1 = md5(u)，iv = k1[8..24)；s = AES(rand, key=iv, iv=iv)；
// k2 = md5(u + s)[8..24]；dataKey = base64decode(AES(plaintext, key=k2, iv=iv))。
function dataKeyOf(u, rand, plaintext) {
  const k1 = md5Hex(u);
  const iv = k1.slice(8, 24);
  const s = host.utf8Decode(aesDecryptPart(rand, iv, iv));
  const k2 = md5Hex(u + s).slice(8, 24);
  const key = host.base64Decode(host.utf8Decode(aesDecryptPart(plaintext, k2, iv)));
  if (!key || key.length !== 16) throw new Error("派生出的数据密钥长度异常");
  return Array.prototype.slice.call(key);
}

function bytesToBigInt(bytes) {
  let value = BigInt(0);
  for (let i = 0; i < bytes.length; i++) value = (value << BigInt(8)) | BigInt(bytes[i] & 0xff);
  return value;
}

function bigIntToBytes(value, length) {
  const out = new Array(length);
  for (let i = length - 1; i >= 0; i--) {
    out[i] = Number(value & BigInt(0xff));
    value >>= BigInt(8);
  }
  return out;
}

function modPow(base, exponent, modulus) {
  let result = BigInt(1);
  let b = base % modulus;
  let e = exponent;
  while (e > BigInt(0)) {
    if (e & BigInt(1)) result = (result * b) % modulus;
    b = (b * b) % modulus;
    e >>= BigInt(1);
  }
  return result;
}

function randomU() {
  const raw = host.randomBytes(16);
  let out = "";
  for (let i = 0; i < raw.length; i++) out += randAlphabet[(raw[i] & 0xff) % randAlphabet.length];
  return out;
}

// 对应 Aliplayer 的 _dnaRekam(u)：用播放器内置的 512 位 RSA 公钥做 PKCS#1 v1.5 加密，得到 GetPlayInfo 的 Rand 参数。
function randParamOf(u) {
  const modulus = BigInt("0x" + randPublicKey);
  const size = 64;
  const message = utf8Bytes(u);
  const padLength = size - 3 - message.length;
  if (padLength < 8) throw new Error("Rand 参数生成失败");
  const pad = [];
  while (pad.length < padLength) {
    const raw = host.randomBytes(padLength - pad.length + 4);
    for (let i = 0; i < raw.length && pad.length < padLength; i++) {
      const byte = raw[i] & 0xff;
      if (byte !== 0) pad.push(byte);
    }
  }
  const em = [0x00, 0x02].concat(pad, [0x00], message);
  const cipher = modPow(bytesToBigInt(em), BigInt(randPublicExponent), modulus);
  return base64Of(bigIntToBytes(cipher, size));
}

function pickStream(list) {
  const streams = Array.isArray(list) ? list : [list];
  let best = null;
  for (const stream of streams) {
    if (!stream) continue;
    const address = trimText(stream.PlayURL);
    if (address === "") continue;
    const record = {
      url: address,
      format: trimText(stream.Format),
      durationMs: Math.round(number(stream.Duration, 0) * 1000),
      bitrate: number(stream.Bitrate, 0),
      encrypted: number(stream.Encrypt, 0) === 1,
      rand: trimText(stream.Rand),
      plaintext: trimText(stream.Plaintext),
    };
    if (!best) {
      best = record;
      continue;
    }
    const preferHls = record.format === "m3u8" && best.format !== "m3u8";
    const sameFormat = record.format === best.format;
    const preferKeyed = record.encrypted && record.plaintext !== "" && !(best.encrypted && best.plaintext !== "");
    if (preferHls || preferKeyed || (sameFormat && record.bitrate > best.bitrate)) best = record;
  }
  return best;
}

// GetPlayInfo：带上 Rand 参数后，阿里云会在每条 PlayInfo 里附带 Rand / Plaintext，用来派生数据密钥。
function playInfoOf(blob, randParam) {
  const region = trimText(blob.Region) || "cn-shanghai";
  const accessKeyId = trimText(blob.AccessKeyId);
  const accessKeySecret = trimText(blob.AccessKeySecret);
  const securityToken = trimText(blob.SecurityToken);
  const videoMeta = blob.VideoMeta || {};
  const videoId = trimText(videoMeta.VideoId) || trimText(blob.VideoId);
  if (accessKeyId === "" || accessKeySecret === "" || securityToken === "" || videoId === "") {
    throw new Error("果洞短剧播放凭据不完整，无法取流");
  }
  const params = {
    AccessKeyId: accessKeyId,
    Action: "GetPlayInfo",
    AuthTimeout: "7200",
    Channel: "HTML5",
    Format: "JSON",
    Formats: "",
    PlayConfig: JSON.stringify({ PlayDomain: trimText(blob.PlayDomain) || "video-sh.cloakaigc.com", EncryptType: "AliyunVoDEncryption" }),
    PlayerVersion: playerVersion,
    Rand: randParam,
    ReAuthInfo: "{}",
    SecurityToken: securityToken,
    SignatureMethod: "HMAC-SHA1",
    SignatureNonce: hexOf(host.randomBytes(16)),
    SignatureVersion: "1.0",
    StreamType: "video",
    Timestamp: isoNow(),
    Version: "2017-03-21",
    VideoId: videoId,
  };
  if (trimText(blob.AuthInfo) !== "") params.AuthInfo = trimText(blob.AuthInfo);
  params.Signature = signAliyun(params, accessKeySecret);
  const query = Object.keys(params)
    .map((key) => encodeParam(key) + "=" + encodeParam(params[key]))
    .join("&");
  const url = vodEndpointTemplate.replace("{region}", region) + "?" + query;

  let response;
  try {
    response = host.fetch({
      url: url,
      method: "GET",
      headers: {
        Accept: "application/json, text/plain, */*",
        "User-Agent": userAgent,
        Origin: activeSite().site,
        Referer: activeSite().site + "/",
      },
      timeoutMs: requestTimeout,
      limit: 4 << 20,
    });
  } catch (error) {
    throw new Error("果洞短剧取流失败：" + errorMessage(error));
  }
  let parsed;
  try {
    parsed = JSON.parse(text(response && response.body));
  } catch (error) {
    throw new Error("果洞短剧取流返回内容无法解析");
  }
  if (parsed && parsed.Code) {
    throw new Error("果洞短剧取流失败：" + limitText(parsed.Message || parsed.Code, 80));
  }
  const playInfo = parsed && parsed.PlayInfoList && parsed.PlayInfoList.PlayInfo;
  const picked = pickStream(playInfo);
  if (!picked) throw new Error("果洞短剧该集暂无可播放地址");
  const durationMs = picked.durationMs > 0 ? picked.durationMs : Math.round(number(videoMeta.Duration, 0) * 1000);
  return { url: picked.url, durationMs: durationMs, rand: picked.rand, plaintext: picked.plaintext };
}

// 私有加密的 m3u8 里有一行 #EXT-X-KEY:MEATHOD=AES-128（拼写是错的，且不是标准 HLS 加密），
// 播放器会忽略它；这里直接取掉，密钥改由 pesKey 字段交给 App。
function playlistOf(url, referer) {
  // CDN 偶发连接重置；同步重试三次，后续请求禁用缓存，避免拿到半成品列表。
  let body = "";
  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = host.fetchText({
        url: url,
        referer: referer,
        userAgent: userAgent,
        noCache: attempt > 0,
      });
      body = text(response && response.body);
      if (body.indexOf("#EXTM3U") >= 0) break;
    } catch (error) {
      lastError = error;
    }
    body = "";
  }
  if (body.indexOf("#EXTM3U") < 0) {
    const reason = lastError ? limitText(errorMessage(lastError), 100) : "返回内容为空或格式异常";
    throw new Error("果洞短剧取播放列表失败：" + reason);
  }
  return body
    .split(/\r?\n/)
    .filter((line) => !/^\s*#EXT-X-KEY:/i.test(line))
    .join("\n")
    .trim() + "\n";
}

// ---------------------------------------------------------------- 播放入口

// play-auth 返回 playUrl（hls-clear）时直接交给 App 播放；返回 playAuth 时走阿里云 STS -> GetPlayInfo(带 Rand) -> 派生数据密钥 -> { url, playlist, pesKey }。
function nativeMedia(task) {
  const sourceId = dramaSourceId(task);
  if (sourceId === "") throw new Error("果洞短剧播放信息无效，请刷新详情");
  const index = Math.max(0, chapterIndexOf(task));
  const token = ensureSession();
  const path = "/videos/" + encodeURIComponent(sourceId) + "/episodes/" + index + "/play-auth";
  let data;
  try {
    data = apiRequest(path, { method: "POST", token: token });
  } catch (error) {
    if (text(error && error.message).indexOf("年龄") < 0) throw error;
    verifyAdult();
    data = apiRequest(path, { method: "POST", token: loadSession().token });
  }
  const playAuth = text(data && data.playAuth);
  if (playAuth === "") {
    const playUrl = text(data && data.playUrl).trim();
    if (playUrl !== "") {
      return {
        url: playUrl,
        referer: activeSite().site + "/",
      };
    }
    throw new Error("果洞短剧该集暂无可播放地址");
  }
  const blob = decodePlayAuth(playAuth);
  const u = randomU();
  const picked = playInfoOf(blob, randParamOf(u));
  const media = {
    url: picked.url,
    referer: activeSite().site + "/",
    durationMs: picked.durationMs,
  };
  if (picked.rand !== "" && picked.plaintext !== "") {
    const key = dataKeyOf(u, picked.rand, picked.plaintext);
    media.pesKey = base64Of(key);
    media.playlist = playlistOf(picked.url, media.referer);
  }
  return media;
}

function browserHint(sourceId, index) {
  return (
    "果洞片源为阿里云私有加密" +
    (nativeDecryptSupported() ? "" : "，当前 App 版本解不了") +
    "。点详情页下方「复制链接」，把 " +
    playPageUrl(sourceId, index) +
    " 粘到浏览器里打开即可观看"
  );
}

function resolveMedia(task) {
  const sourceId = dramaSourceId(task);
  if (sourceId === "") throw new Error("果洞短剧播放信息无效，请刷新详情");
  const index = Math.max(0, chapterIndexOf(task));
  if (!nativeDecryptSupported()) throw new Error(browserHint(sourceId, index));
  try {
    return nativeMedia(task);
  } catch (error) {
    const message = limitText(error && error.message, 80);
    host.log("果洞短剧解密取流失败：" + message);
    throw new Error("果洞片源取流失败：" + message + "。" + browserHint(sourceId, index));
  }
}
// ---------------------------------------------------------------- 导出

module.exports = {
  validCategory(category) {
    const id = trimText(category);
    if (id === "") return true;
    return categories.some((entry) => entry.id === id);
  },

  categories() {
    return categories.map((entry) => ({ id: entry.id, name: entry.name }));
  },

  catalogPage(page, category) {
    const current = Math.max(1, Math.floor(number(page, 1)) || 1);
    const selected = categoryOf(category);
    if (selected.mode === "feed") return feedPage(current);
    if (selected.mode === "hot") return hotPage(current);
    return allPage(current);
  },

  search(page, query) {
    const current = Math.max(1, Math.floor(number(page, 1)) || 1);
    return searchPage(current, query);
  },

  detail(sourceId) {
    const id = trimText(sourceId);
    if (id === "") throw new Error("果洞短剧剧集 ID 为空");
    return detailOf(id);
  },

  account(command, payload) {
    const name = trimText(command).toLowerCase();
    const body = payload && typeof payload === "object" ? payload : {};
    if (name === "" || name === "status") return accountStatus();
    if (name === "login" || name === "register") {
      const account = trimText(body.identifier || body.account || body.username || body.email || body.name);
      const password = text(body.password);
      if (account === "" || password === "") throw new Error("请填写果洞短剧账号与密码");
      signIn(account, password);
      verifyAdult();
      return accountStatus();
    }
    if (name === "logout") {
      const session = loadSession();
      if (sessionValid(session)) {
        try {
          apiRequest("/auth/logout", { method: "POST", token: session.token });
        } catch (error) {
          host.log("果洞短剧退出登录失败：" + error.message);
        }
      }
      writeJson(sessionKey, {});
      return accountStatus();
    }
    if (name === "auto") {
      ensureSession();
      return accountStatus();
    }
    throw new Error("果洞短剧不支持的账号操作 " + name);
  },

  resolveMedia(task) {
    return resolveMedia(task || {});
  },
};
