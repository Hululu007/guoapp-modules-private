const RELEASE_URL = "https://gscenes.net/";
const PERMANENT_ORIGINS = ["https://www.gscenes.com", "https://gscenes.com"];
const ORIGIN_CACHE_KEY = "jise-v140-origin";
const FILTERS_CACHE_KEY = "jise-v140-filters";
const TAGS_CACHE_KEY = "jise-v140-content-tags";
const RANK_CACHE_PREFIX = "jise-v140-rank-";
const ACCOUNT_STATE_KEY = "jise-v140-account";
const GUEST_STATE_KEY = "jise-v140-guest";
const ORIGIN_TTL_MS = 10 * 60 * 1000;
const LIST_TTL_MS = 10 * 60 * 1000;
const RANK_TTL_MS = 5 * 60 * 1000;
const PAGE_SIZE = 20;
const CHANNEL_NAME = "基色短剧";
const CLIENT_USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const API_ACCEPT_STATUS = [200, 201, 400, 401, 402, 403, 404, 409, 410, 422, 429];
const CONTENT_TYPE_NAMES = {
  ai_drama: "AI短剧",
  ai_comic: "AI漫剧",
  real_drama: "真人短剧",
  adult_drama: "成人短剧",
  ai: "AI短剧"
};
const RANKING_BOARDS = {
  overall_day: { board: "overall", window: "day", name: "综合日榜", hostId: "jise-overall-day" },
  overall_week: { board: "overall", window: "week", name: "综合周榜", hostId: "jise-overall-week" },
  overall_month: { board: "overall", window: "month", name: "综合月榜", hostId: "jise-overall-month" },
  trending_day: { board: "trending", window: "day", name: "飙升日榜", hostId: "jise-trending-day" },
  trending_week: { board: "trending", window: "week", name: "飙升周榜", hostId: "jise-trending-week" },
  trending_month: { board: "trending", window: "month", name: "飙升月榜", hostId: "jise-trending-month" }
};
const RANKING_ALIASES = {
  "rank-total": "overall_month",
  "rank-month": "overall_month",
  "rank-week": "trending_week"
};

function trimmed(value) {
  return String(value === undefined || value === null ? "" : value).trim();
}

function parseJson(text) {
  try {
    return JSON.parse(String(text || ""));
  } catch (error) {
    return null;
  }
}

function readJsonState(name) {
  var raw = "";
  try {
    raw = host.loadState(name);
  } catch (error) {
    return null;
  }
  if (!raw) {
    return null;
  }
  return parseJson(raw);
}

function writeJsonState(name, value) {
  host.saveState(name, JSON.stringify(value));
}

function readJsonCache(key) {
  var raw = host.cacheGet(key);
  if (raw === null || raw === undefined || raw === "") {
    return null;
  }
  if (typeof raw === "object") {
    return raw;
  }
  return parseJson(raw);
}

function makeApiError(status, payload, fallback) {
  var message = payload && (payload.message || payload.error) ? String(payload.message || payload.error) : fallback;
  var error = new Error(message);
  error.status = status;
  if (payload && payload.code !== undefined) {
    error.code = payload.code;
  }
  return error;
}

function apiRequest(method, path, options) {
  options = options || {};
  var lastError = null;
  for (var attempt = 0; attempt < 2; attempt++) {
    var origin = getOrigin(attempt > 0);
    var headers = {
      Accept: "application/json",
      Referer: origin + "/",
      "User-Agent": CLIENT_USER_AGENT,
      "x-client-platform": "web"
    };
    if (method !== "GET") {
      headers.Origin = origin;
    }
    if (options.token) {
      headers.Authorization = "Bearer " + options.token;
    }
    if (options.deviceId) {
      headers["server-device-id"] = options.deviceId;
    }
    var request = {
      url: origin + path,
      method: method,
      headers: headers,
      timeoutMs: 15000,
      acceptStatus: API_ACCEPT_STATUS
    };
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      request.body = JSON.stringify(options.body);
    }
    var response = null;
    try {
      response = host.fetch(request);
    } catch (error) {
      lastError = error;
      if (attempt === 0) {
        clearOriginCache();
        continue;
      }
      var failureBody = parseJson(error && error.body);
      if (error && error.status) {
        throw makeApiError(error.status, failureBody, "基色短剧接口请求失败（HTTP " + error.status + "）");
      }
      throw new Error("基色短剧线路连接失败：" + trimmed(error && error.message ? error.message : error));
    }
    if (response.status >= 500 && attempt === 0) {
      lastError = new Error("HTTP " + response.status);
      clearOriginCache();
      continue;
    }
    var payload = parseJson(response.body);
    if (response.status >= 200 && response.status < 300 && payload && payload.code === 0) {
      return { origin: origin, data: payload.data, response: response };
    }
    throw makeApiError(response.status, payload, "基色短剧接口请求失败（HTTP " + response.status + "）");
  }
  throw new Error("基色短剧线路连接失败：" + trimmed(lastError && lastError.message ? lastError.message : lastError));
}

function clearOriginCache() {
  host.cacheSet(ORIGIN_CACHE_KEY, null, 0);
}

function getOrigin(force) {
  if (!force) {
    var cached = host.cacheGet(ORIGIN_CACHE_KEY);
    if (typeof cached === "string" && /^https:\/\/[^/]+$/i.test(cached)) {
      return cached;
    }
  }
  return discoverOrigin();
}

function probeOrigin(origin, timeoutMs) {
  try {
    var response = host.fetch({
      url: origin + "/api/v1/library/filters",
      method: "GET",
      headers: { Accept: "application/json", "User-Agent": CLIENT_USER_AGENT, "x-client-platform": "web" },
      timeoutMs: Math.max(1200, Math.min(Number(timeoutMs) || 3000, 6000))
    });
    if (response.status !== 200) {
      return "";
    }
    var payload = parseJson(response.body);
    return payload && payload.code === 0 && payload.data ? origin : "";
  } catch (error) {
    return "";
  }
}

function findLinesToken(source) {
  var pattern = /["'`]([^"'`\s<>]*lines(?:\.[A-Za-z0-9_-]+)?\.js(?:\?[^"'`\s<>]*)?)["'`]/i;
  var match = pattern.exec(String(source || ""));
  return match ? match[1] : "";
}

function findFieldPosition(source, key) {
  var pattern = new RegExp("(?:^|[,\\s{])" + key + "\\s*:\\s*");
  var match = pattern.exec(source);
  return match ? match.index + match[0].length : -1;
}

function readQuotedText(source, position) {
  var quote = source.charAt(position);
  if (quote !== "'" && quote !== '"') {
    return "";
  }
  var value = "";
  for (var index = position + 1; index < source.length; index++) {
    var character = source.charAt(index);
    if (character === "\\") {
      index++;
      if (index < source.length) {
        value += source.charAt(index);
      }
    } else if (character === quote) {
      break;
    } else {
      value += character;
    }
  }
  return value;
}

function readStringField(source, key) {
  var position = findFieldPosition(source, key);
  if (position < 0) {
    return "";
  }
  return readQuotedText(source, position);
}

function readNumberField(source, key, fallback) {
  var position = findFieldPosition(source, key);
  if (position < 0) {
    return fallback;
  }
  var value = parseFloat(source.slice(position));
  return isFinite(value) ? value : fallback;
}

function readStringArrayField(source, key) {
  var position = findFieldPosition(source, key);
  if (position < 0 || source.charAt(position) !== "[") {
    return [];
  }
  var values = [];
  for (var index = position + 1; index < source.length; index++) {
    var character = source.charAt(index);
    if (character === "]") {
      break;
    }
    if (character === "'" || character === '"') {
      values.push(readQuotedText(source, index));
      var quote = character;
      index++;
      while (index < source.length) {
        character = source.charAt(index);
        if (character === "\\") {
          index += 2;
          continue;
        }
        if (character === quote) {
          break;
        }
        index++;
      }
    }
  }
  return values;
}

function parseLinesConfig(source) {
  var text = String(source || "");
  return {
    version: readStringField(text, "version"),
    primary: readStringArrayField(text, "primary"),
    backup: readStringArrayField(text, "backup"),
    words: readStringArrayField(text, "words"),
    count: Math.round(readNumberField(text, "count", 4)),
    timeoutMs: Math.round(readNumberField(text, "timeoutMs", 3000)),
    protocol: readStringField(text, "protocol") || "https",
    cf: readStringField(text, "cf")
  };
}

function loadReleaseConfig() {
  var release = host.fetch({
    url: RELEASE_URL,
    method: "GET",
    headers: { Accept: "text/html,application/xhtml+xml", "User-Agent": CLIENT_USER_AGENT },
    timeoutMs: 10000
  });
  if (release.status < 200 || release.status >= 300) {
    throw new Error("发布页请求失败（HTTP " + release.status + "）");
  }
  var releaseHtml = String(release.body || "");
  var token = findLinesToken(releaseHtml);
  if (!token) {
    var scriptPattern = /<script[^>]+src=["']([^"']+\.js[^"']*)["']/i;
    var scriptMatch = scriptPattern.exec(releaseHtml);
    if (!scriptMatch) {
      throw new Error("发布页缺少入口脚本");
    }
    var entryUrl = host.resolveUrl(RELEASE_URL, scriptMatch[1]);
    var entry = host.fetch({
      url: entryUrl,
      method: "GET",
      headers: { Accept: "*/*", "User-Agent": CLIENT_USER_AGENT },
      timeoutMs: 10000
    });
    if (entry.status < 200 || entry.status >= 300) {
      throw new Error("发布页入口脚本请求失败（HTTP " + entry.status + "）");
    }
    token = findLinesToken(entry.body);
  }
  if (!token) {
    throw new Error("发布页未找到线路配置");
  }
  var linesUrl = host.resolveUrl(RELEASE_URL, token);
  linesUrl += (linesUrl.indexOf("?") >= 0 ? "&" : "?") + "t=" + Date.now();
  var linesResponse = host.fetch({
    url: linesUrl,
    method: "GET",
    headers: { Accept: "*/*", Referer: RELEASE_URL, "User-Agent": CLIENT_USER_AGENT },
    timeoutMs: 10000
  });
  if (linesResponse.status < 200 || linesResponse.status >= 300) {
    throw new Error("线路配置请求失败（HTTP " + linesResponse.status + "）");
  }
  return parseLinesConfig(linesResponse.body);
}

function cleanHostname(raw) {
  var value = trimmed(raw).toLowerCase();
  value = value.replace(/^https?:\/\//, "");
  value = value.split("/")[0].split("?")[0].split("#")[0].split(":")[0];
  value = value.replace(/^\.+|\.+$/g, "");
  if (!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(value) || value.indexOf(".") < 1) {
    return "";
  }
  return value;
}

function configuredCandidates(config) {
  var roots = [];
  var seenRoots = {};
  var rawRoots = (config.primary || []).concat(config.backup || []);
  for (var index = 0; index < rawRoots.length; index++) {
    var root = cleanHostname(rawRoots[index]);
    if (root && !seenRoots[root]) {
      seenRoots[root] = true;
      roots.push(root);
    }
  }
  var words = [];
  for (var wordIndex = 0; wordIndex < (config.words || []).length; wordIndex++) {
    var word = trimmed(config.words[wordIndex]).toLowerCase();
    if (/^[a-z0-9-]+$/.test(word)) {
      words.push(word);
    }
  }
  var count = Math.max(1, Math.min(config.count || 4, 8));
  var fixed = cleanHostname(config.cf);
  var candidates = [];
  var seen = {};
  for (var route = 1; route <= count; route++) {
    var hostname = "";
    if (route === 4 && fixed) {
      hostname = fixed;
    } else if (roots.length > 0) {
      for (var tries = 0; tries < 8; tries++) {
        var base = words.length > 0 ? words[Math.floor(Math.random() * words.length)] : ("r" + Math.floor(Math.random() * 1e8).toString(36));
        var number = ("0" + Math.floor(Math.random() * 90 + 10)).slice(-2);
        var proposed = base + number + "." + roots[(route - 1) % roots.length];
        if (!seen[proposed]) {
          hostname = proposed;
          break;
        }
      }
    }
    if (hostname && !seen[hostname] && candidates.length < 8) {
      seen[hostname] = true;
      candidates.push(hostname);
    }
  }
  return candidates;
}

function discoverOrigin() {
  var previous = [];
  try {
    if (typeof host.dynamicHosts === "function") {
      previous = host.dynamicHosts() || [];
    }
  } catch (error) {
    previous = [];
  }
  var generated = [];
  var timeoutMs = 3000;
  try {
    var config = loadReleaseConfig();
    timeoutMs = Math.max(1200, Math.min(config.timeoutMs || 3000, 6000));
    generated = configuredCandidates(config);
    if (generated.length > 0 && typeof host.setDynamicHosts === "function") {
      host.setDynamicHosts(generated);
    }
  } catch (error) {
    generated = [];
  }
  var current = [];
  try {
    if (typeof host.dynamicHosts === "function") {
      current = host.dynamicHosts() || [];
    }
  } catch (error) {
    current = [];
  }
  var hostnames = [];
  var seen = {};
  var all = generated.concat(current, previous);
  for (var index = 0; index < all.length && hostnames.length < 8; index++) {
    var hostname = cleanHostname(all[index]);
    if (hostname && !seen[hostname]) {
      seen[hostname] = true;
      hostnames.push(hostname);
    }
  }
  for (var hostIndex = 0; hostIndex < hostnames.length; hostIndex++) {
    var origin = "https://" + hostnames[hostIndex];
    if (probeOrigin(origin, timeoutMs)) {
      host.cacheSet(ORIGIN_CACHE_KEY, origin, ORIGIN_TTL_MS);
      return origin;
    }
  }
  for (var permanentIndex = 0; permanentIndex < PERMANENT_ORIGINS.length; permanentIndex++) {
    var permanent = PERMANENT_ORIGINS[permanentIndex];
    if (probeOrigin(permanent, Math.max(timeoutMs, 5000))) {
      host.cacheSet(ORIGIN_CACHE_KEY, permanent, ORIGIN_TTL_MS);
      return permanent;
    }
  }
  throw new Error("基色短剧线路暂不可用，请检查网络后重试");
}

function decodeJwt(token) {
  var parts = trimmed(token).split(".");
  if (parts.length !== 3) {
    return null;
  }
  try {
    var encoded = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    while (encoded.length % 4 !== 0) {
      encoded += "=";
    }
    return parseJson(host.utf8Decode(host.base64Decode(encoded)));
  } catch (error) {
    return null;
  }
}

function newDeviceId() {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (character) {
    var random = Math.floor(Math.random() * 16);
    var value = character === "x" ? random : (random & 3) | 8;
    return value.toString(16);
  });
}

function normalizeSession(data, previous, kind) {
  if (!data || !data.access_token) {
    throw new Error("基色短剧登录响应缺少访问令牌");
  }
  var now = Date.now();
  var accessToken = String(data.access_token);
  var refreshToken = String(data.refresh_token || (previous && previous.refreshToken) || "");
  var accessClaims = decodeJwt(accessToken) || {};
  var refreshClaims = decodeJwt(refreshToken) || {};
  var accessExpiresAt = Number(accessClaims.exp) > 0 ? Number(accessClaims.exp) * 1000 : now + 60 * 60 * 1000;
  var refreshExpiresAt = Number(refreshClaims.exp) > 0 ? Number(refreshClaims.exp) * 1000 : (previous && previous.refreshExpiresAt) || now + 30 * 24 * 60 * 60 * 1000;
  var user = data.user || (kind === "account" && previous && previous.user && previous.user.account_kind !== "guest" ? previous.user : null);
  if (kind === "account" && !user) {
    user = { account_kind: "registered" };
  }
  return {
    accountKind: kind,
    accessToken: accessToken,
    refreshToken: refreshToken,
    deviceId: String(data.server_device_id || data.device_id || (previous && previous.deviceId) || newDeviceId()),
    user: user,
    accessExpiresAt: accessExpiresAt,
    refreshExpiresAt: refreshExpiresAt,
    savedAt: now
  };
}

function sessionStateKey(kind) {
  return kind === "account" ? ACCOUNT_STATE_KEY : GUEST_STATE_KEY;
}

function readSession(kind) {
  var session = readJsonState(sessionStateKey(kind));
  if (!session || !session.accessToken) {
    return null;
  }
  return session;
}

function saveSession(kind, session) {
  writeJsonState(sessionStateKey(kind), session);
}

function clearSession(kind) {
  host.saveState(sessionStateKey(kind), "");
}

function sessionUsable(session) {
  return !!(session && session.accessToken && Number(session.accessExpiresAt || 0) > Date.now() + 15000);
}

function isAuthFailure(error) {
  return !!(error && error.status && [400, 401, 403, 404, 410, 422].indexOf(error.status) >= 0);
}

function refreshSession(kind, session) {
  var result = apiRequest("POST", "/api/v1/auth/refresh", {
    token: session.accessToken,
    deviceId: session.deviceId,
    body: { refresh_token: session.refreshToken }
  });
  var next = normalizeSession(result.data, session, kind);
  saveSession(kind, next);
  return next;
}

function ensureSession(kind) {
  var session = readSession(kind);
  if (!session) {
    return null;
  }
  if (sessionUsable(session)) {
    return session;
  }
  if (!session.refreshToken || Number(session.refreshExpiresAt || 0) <= Date.now() + 5000) {
    clearSession(kind);
    return null;
  }
  try {
    return refreshSession(kind, session);
  } catch (error) {
    if (isAuthFailure(error)) {
      clearSession(kind);
    }
    return null;
  }
}

function createGuestSession() {
  var result = apiRequest("POST", "/api/v1/auth/guest", {
    deviceId: newDeviceId(),
    body: {}
  });
  var session = normalizeSession(result.data, null, "guest");
  saveSession("guest", session);
  return session;
}

function ensureGuestSession() {
  var existing = ensureSession("guest");
  return existing || createGuestSession();
}

function isMemberSession(session) {
  return !!(session && session.accountKind === "account" && session.accessToken && session.user && session.user.account_kind !== "guest");
}

function ensurePlaybackSession() {
  var member = ensureSession("account");
  if (isMemberSession(member)) {
    return member;
  }
  return ensureGuestSession();
}

function displayName(user) {
  if (!user) {
    return "已登录用户";
  }
  return trimmed(user.nickname || user.username || user.email || user.short_id) || "已登录用户";
}

function statusResult() {
  var member = ensureSession("account");
  if (isMemberSession(member)) {
    return { loggedIn: true, name: displayName(member.user) };
  }
  return {
    loggedIn: false,
    name: "",
    hint: "登录后可同步会员权益；未登录也能播放公开预览片段",
    fields: [
      { key: "username", label: "账号", type: "text", required: true, maxLength: 128 },
      { key: "password", label: "密码", type: "password", required: true, maxLength: 128 }
    ]
  };
}

function loginAccount(input) {
  var username = trimmed(input.username || input.identifier || input.account || input.userName || input.email || input.phone);
  var password = String(input.password || "");
  if (!username || !password) {
    throw new Error("请输入基色短剧的账号和密码");
  }
  var previous = readSession("account");
  var previousMember = previous && previous.accountKind === "account" ? previous : null;
  var result = apiRequest("POST", "/api/v1/auth/login", {
    deviceId: (previousMember && previousMember.deviceId) || newDeviceId(),
    body: { username: username, password: password }
  });
  var session = normalizeSession(result.data, previousMember, "account");
  saveSession("account", session);
  clearSession("guest");
  return { loggedIn: true, name: displayName(session.user) };
}

function logoutAccount() {
  var session = readSession("account");
  if (session && session.accessToken) {
    try {
      apiRequest("POST", "/api/v1/auth/logout", {
        token: session.accessToken,
        deviceId: session.deviceId,
        body: { refresh_token: session.refreshToken || "" }
      });
    } catch (error) {
    }
  }
  clearSession("account");
  clearSession("guest");
  return statusResult();
}

function getFilters(force) {
  if (!force) {
    var cached = readJsonCache(FILTERS_CACHE_KEY);
    if (cached && Array.isArray(cached.categories)) {
      return cached;
    }
  }
  var result = apiRequest("GET", "/api/v1/library/filters");
  host.cacheSet(FILTERS_CACHE_KEY, JSON.stringify(result.data), LIST_TTL_MS);
  return result.data;
}

function getContentTags(force) {
  if (!force) {
    var cached = readJsonCache(TAGS_CACHE_KEY);
    if (cached && Array.isArray(cached.items)) {
      return cached.items;
    }
  }
  var result = apiRequest("GET", "/api/v1/content-tags");
  var items = result.data && Array.isArray(result.data.items) ? result.data.items : [];
  host.cacheSet(TAGS_CACHE_KEY, JSON.stringify({ items: items }), LIST_TTL_MS);
  return items;
}

function rankingCategories() {
  var result = [];
  var order = ["overall_day", "overall_week", "overall_month", "trending_day", "trending_week", "trending_month"];
  for (var index = 0; index < order.length; index++) {
    var id = order[index];
    result.push({ id: "rank:" + RANKING_BOARDS[id].board + ":" + RANKING_BOARDS[id].window, name: RANKING_BOARDS[id].name });
  }
  return result;
}

function truncatedText(value, limit) {
  var text = trimmed(value);
  var characters = Array.from(text);
  return characters.length <= limit ? text : characters.slice(0, limit).join("") + "…";
}

function categories() {
  var filters = getFilters(false);
  var result = [
    { id: "", name: "最新更新" },
    { id: "hot", name: "热门推荐" }
  ];
  var types = Array.isArray(filters.content_types) ? filters.content_types : [];
  for (var typeIndex = 0; typeIndex < types.length; typeIndex++) {
    var type = types[typeIndex];
    if (type && type.value) {
      result.push({ id: "type:" + type.value, name: type.name || CONTENT_TYPE_NAMES[type.value] || type.value });
    }
  }
  var groups = Array.isArray(filters.categories) ? filters.categories : [];
  for (var groupIndex = 0; groupIndex < groups.length; groupIndex++) {
    var group = groups[groupIndex];
    if (group && group.id) {
      result.push({ id: "category:" + group.id, name: group.name || "分类" });
    }
  }
  var ranks = rankingCategories();
  for (var rankIndex = 0; rankIndex < ranks.length; rankIndex++) {
    result.push(ranks[rankIndex]);
  }
  var tags = [];
  try {
    tags = getContentTags(false);
  } catch (error) {
    tags = Array.isArray(filters.tags) ? filters.tags : [];
  }
  tags = tags.filter(function (tag) {
    return tag && tag.id && tag.is_active !== false && Number(tag.work_count === undefined ? 1 : tag.work_count) > 0;
  });
  tags.sort(function (left, right) {
    var countDiff = Number(right.work_count || 0) - Number(left.work_count || 0);
    if (countDiff !== 0) {
      return countDiff;
    }
    return String(left.name || "").localeCompare(String(right.name || ""));
  });
  var seenNames = {};
  for (var tagIndex = 0; tagIndex < tags.length; tagIndex++) {
    var tag = tags[tagIndex];
    var name = truncatedText(tag.name || tag.slug || "标签", 24);
    if (seenNames[name]) {
      continue;
    }
    seenNames[name] = true;
    result.push({ id: "tag:" + tag.id, name: name });
  }
  return result;
}

function absoluteAddress(value, origin) {
  var text = trimmed(value);
  if (!text) {
    return "";
  }
  if (/^https?:\/\//i.test(text)) {
    return text;
  }
  try {
    return host.resolveUrl(origin + "/", text);
  } catch (error) {
    return "";
  }
}

function contentTypeName(work) {
  return CONTENT_TYPE_NAMES[work.content_type] || CONTENT_TYPE_NAMES[work.type] || "短剧";
}

function badgeOf(accessMode) {
  if (accessMode === "paid") {
    return "VIP";
  }
  if (accessMode === "limited_free") {
    return "限时免费";
  }
  if (accessMode === "free") {
    return "免费";
  }
  return "";
}

function releaseStatusOf(work) {
  var status = trimmed(work.status || work.serial_status || work.release_status).toLowerCase();
  if (status === "completed" || status === "complete" || status === "finished") {
    return "已完结";
  }
  if (status === "updating" || status === "ongoing" || status === "serializing") {
    return "更新中";
  }
  return "";
}

function tagsOf(work) {
  var names = [];
  var seen = {};
  var refs = Array.isArray(work.tag_refs) ? work.tag_refs : [];
  for (var index = 0; index < refs.length; index++) {
    var ref = refs[index];
    var refName = trimmed(ref && typeof ref === "object" ? ref.name : ref);
    if (refName && !seen[refName]) {
      seen[refName] = true;
      names.push(refName);
    }
  }
  var rawTags = Array.isArray(work.tags) ? work.tags : [];
  for (var tagIndex = 0; tagIndex < rawTags.length; tagIndex++) {
    var item = rawTags[tagIndex];
    var name = trimmed(item && typeof item === "object" ? item.name : item);
    if (name && !seen[name]) {
      seen[name] = true;
      names.push(name);
    }
  }
  return names;
}

function dramaOf(work, origin) {
  work = work || {};
  var sourceId = trimmed(work.id || work.work_id);
  var title = trimmed(work.title || work.name) || "未命名短剧";
  var cover = absoluteAddress(work.cover_url || work.coverUrl || work.cover, origin);
  var description = trimmed(work.synopsis || work.description || work.desc);
  var rating = Number(work.rating || work.rating_score || 0);
  var total = Number(work.total_episodes || work.episode_count || work.totalEpisode || 0);
  var views = Number(work.view_count || work.views || 0);
  var drama = {
    id: host.dramaId(sourceId),
    source: host.source,
    sourceId: sourceId,
    title: title,
    name: title,
    cover: cover,
    coverUrl: cover,
    channelName: CHANNEL_NAME,
    categoryName: contentTypeName(work),
    remark: total > 0 ? "共 " + total + " 集" : "",
    badge: badgeOf(work.access_mode),
    sourceUrl: origin + "/watch/" + encodeURIComponent(sourceId),
    desc: description,
    intro: description,
    synopsis: description,
    score: rating > 0 ? rating.toFixed(1) : "",
    tags: tagsOf(work),
    views: views > 0 ? String(views) : "",
    totalEpisode: total,
    episodeCount: total,
    releaseStatus: releaseStatusOf(work)
  };
  return drama;
}

function parseRankingId(category) {
  var id = trimmed(category);
  if (Object.prototype.hasOwnProperty.call(RANKING_ALIASES, id)) {
    return RANKING_ALIASES[id];
  }
  for (var key in RANKING_BOARDS) {
    if (RANKING_BOARDS.hasOwnProperty(key) && RANKING_BOARDS[key].hostId === id) {
      return key;
    }
  }
  if (id.indexOf("rank:") === 0) {
    var parts = id.slice(5).split(":");
    if (parts.length === 2) {
      id = parts[0] + "_" + parts[1];
    }
  }
  return Object.prototype.hasOwnProperty.call(RANKING_BOARDS, id) ? id : "";
}

function normalizeRankingNavigation(category) {
  var id = trimmed(category);
  if (id === "rank-total" || id === "rank-month") {
    return { id: "rank:overall:month", name: RANKING_BOARDS.overall_month.name };
  }
  if (id === "rank-week") {
    return { id: "rank:trending:week", name: RANKING_BOARDS.trending_week.name };
  }
  for (var key in RANKING_BOARDS) {
    if (RANKING_BOARDS.hasOwnProperty(key) && id === "rank:" + RANKING_BOARDS[key].board + ":" + RANKING_BOARDS[key].window) {
      return { id: id, name: RANKING_BOARDS[key].name };
    }
  }
  return null;
}

function rankingPage(boardId, page) {
  var boardKey = parseRankingId(boardId) || (RANKING_BOARDS[String(boardId || "")] ? String(boardId) : "");
  if (!boardKey) {
    throw new Error("基色短剧没有排行榜 " + trimmed(boardId));
  }
  if (!(page >= 1) || Math.floor(page) !== page || page > 1000) {
    return { items: [], hasMore: false, totalPages: 0, updatedText: RANKING_BOARDS[boardKey].name };
  }
  var board = RANKING_BOARDS[boardKey];
  var cacheKey = RANK_CACHE_PREFIX + boardKey;
  var cached = readJsonCache(cacheKey);
  var origin = "";
  var rawItems = null;
  if (cached && Array.isArray(cached.items)) {
    rawItems = cached.items;
    origin = cached.origin || "";
  }
  if (!rawItems) {
    var result = apiRequest("GET", "/api/v1/rankings?board=" + encodeURIComponent(board.board) + "&window=" + encodeURIComponent(board.window));
    origin = result.origin;
    rawItems = result.data && Array.isArray(result.data.items) ? result.data.items : [];
    host.cacheSet(cacheKey, JSON.stringify({ origin: origin, items: rawItems }), RANK_TTL_MS);
  }
  if (!origin) {
    origin = getOrigin(false);
  }
  var total = rawItems.length;
  var totalPages = Math.ceil(total / PAGE_SIZE);
  var start = (page - 1) * PAGE_SIZE;
  var items = [];
  for (var index = start; index < Math.min(total, start + PAGE_SIZE); index++) {
    var entry = rawItems[index] || {};
    var work = entry.work || entry;
    var score = Number(entry.score || 0);
    var growth = Number(entry.growth || 0);
    var views = Number(work.view_count || 0);
    var metric = score > 0 ? String(score) : (growth > 0 ? String(growth) : (views > 0 ? String(views) : ""));
    items.push({
      rank: Number(entry.rank || index + 1),
      drama: dramaOf(work, origin),
      metric: metric
    });
  }
  return {
    items: items,
    hasMore: start + items.length < total,
    totalPages: totalPages,
    updatedText: board.name
  };
}

function categoryQuery(category) {
  var id = trimmed(category);
  if (id === "") {
    return { sort: "new", params: [] };
  }
  if (id === "hot") {
    return { sort: "hot", params: [] };
  }
  if (id.indexOf("type:") === 0 && id.length > 5) {
    return { sort: "new", params: ["content_type=" + encodeURIComponent(id.slice(5))] };
  }
  if (id.indexOf("category:") === 0 && id.length > 9) {
    return { sort: "new", params: ["category_id=" + encodeURIComponent(id.slice(9))] };
  }
  if (id.indexOf("tag:") === 0 && id.length > 4) {
    return { sort: "new", params: ["content_tag_ids=" + encodeURIComponent(id.slice(4))] };
  }
  return null;
}

function validCategory(category) {
  var id = trimmed(category);
  if (id === "" || id === "hot") {
    return true;
  }
  if (/^type:(ai_drama|ai_comic|real_drama|adult_drama)$/.test(id)) {
    return true;
  }
  if (/^(category|tag):[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(id)) {
    return true;
  }
  return normalizeRankingNavigation(id) !== null || parseRankingId(id) !== "";
}

function catalogPage(page, category) {
  if (!(page >= 1) || Math.floor(page) !== page || page > 1000) {
    return { items: [], hasMore: false };
  }
  var id = trimmed(category);
  var rankingNav = normalizeRankingNavigation(id);
  if (rankingNav) {
    var boardKey = parseRankingId(rankingNav.id);
    var ranking = rankingPage(boardKey, page);
    return {
      items: ranking.items.map(function (entry) { return entry.drama; }),
      hasMore: ranking.hasMore
    };
  }
  var query = categoryQuery(id);
  if (!query) {
    throw new Error("基色短剧没有分类 " + id);
  }
  var offset = (page - 1) * PAGE_SIZE;
  var params = ["limit=" + PAGE_SIZE, "offset=" + offset, "sort=" + query.sort].concat(query.params);
  var result = apiRequest("GET", "/api/v1/library/works?" + params.join("&"));
  var rawItems = result.data && Array.isArray(result.data.items) ? result.data.items : [];
  var total = Number(result.data && result.data.total || 0);
  return {
    items: rawItems.map(function (work) { return dramaOf(work, result.origin); }),
    hasMore: offset + rawItems.length < total
  };
}

function search(page, query) {
  var keyword = trimmed(query);
  if (!(page >= 1) || Math.floor(page) !== page || page > 1000 || keyword === "") {
    return { items: [], hasMore: false };
  }
  var offset = (page - 1) * PAGE_SIZE;
  var result = apiRequest("GET", "/api/v1/search?q=" + encodeURIComponent(keyword) + "&limit=" + PAGE_SIZE + "&offset=" + offset);
  var rawItems = result.data && Array.isArray(result.data.items) ? result.data.items : [];
  var total = Number(result.data && result.data.total || 0);
  var items = [];
  var seen = {};
  for (var index = 0; index < rawItems.length; index++) {
    var item = rawItems[index] || {};
    var work = item.kind === "work" ? item : (item.work || item);
    var sourceId = trimmed(work.id || item.work_id);
    if (!sourceId || seen[sourceId]) {
      continue;
    }
    seen[sourceId] = true;
    work.id = sourceId;
    items.push(dramaOf(work, result.origin));
  }
  return {
    items: items,
    hasMore: offset + rawItems.length < total
  };
}

function safeIdentifier(value, label) {
  var id = trimmed(value);
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(id)) {
    throw new Error("基色短剧" + label + "编号无效，请刷新后重试");
  }
  return id;
}

function chapterOf(origin, workId, episode, fallbackNumber) {
  var episodeId = trimmed(episode && episode.id);
  if (!episodeId) {
    return null;
  }
  var number = Number(episode.no || episode.episode_no || episode.episodeNo || fallbackNumber);
  var title = trimmed(episode.title || episode.name).replace(/\.[A-Za-z0-9]{2,5}$/, "");
  if (!title) {
    title = "第" + number + "集";
  }
  return {
    id: host.chapterId(workId, episodeId),
    source: host.source,
    title: title,
    currentEpisode: number,
    videoUrl: "jise-episode://" + workId + "/" + episodeId,
    pageUrl: origin + "/watch/" + encodeURIComponent(workId),
    referer: origin + "/"
  };
}

function detail(sourceId) {
  var workId = safeIdentifier(sourceId, "作品");
  var workResult = apiRequest("GET", "/api/v1/works/" + encodeURIComponent(workId));
  var work = workResult.data && workResult.data.work ? workResult.data.work : workResult.data;
  if (!work || !work.id) {
    throw new Error("基色短剧作品信息无效");
  }
  var episodeResult = apiRequest("GET", "/api/v1/works/" + encodeURIComponent(workId) + "/episodes");
  var rawEpisodes = episodeResult.data && Array.isArray(episodeResult.data.items) ? episodeResult.data.items.slice() : [];
  rawEpisodes.sort(function (left, right) {
    return Number(left.no || left.episode_no || 0) - Number(right.no || right.episode_no || 0);
  });
  var chapters = [];
  var seen = {};
  for (var index = 0; index < rawEpisodes.length; index++) {
    var chapter = chapterOf(workResult.origin, workId, rawEpisodes[index], index + 1);
    if (chapter && !seen[chapter.id]) {
      seen[chapter.id] = true;
      chapters.push(chapter);
    }
  }
  var drama = dramaOf(work, workResult.origin);
  if (chapters.length > 0) {
    drama.totalEpisode = chapters.length;
    drama.episodeCount = chapters.length;
    drama.remark = "共 " + chapters.length + " 集";
  } else {
    drama.remark = "暂无可播放分集";
  }
  return { drama: drama, chapters: chapters };
}

function extractEpisodeIds(task) {
  task = task || {};
  var dramaId = trimmed(task.dramaId);
  var prefix = host.source + ":";
  if (dramaId.indexOf(prefix) !== 0) {
    throw new Error("基色短剧播放任务无效，请刷新后重试");
  }
  var workId = dramaId.slice(prefix.length);
  var chapter = task.chapter || {};
  var chapterPrefix = host.chapterId(workId, "");
  var chapterId = trimmed(chapter.id);
  var episodeId = "";
  if (chapterId.indexOf(chapterPrefix) === 0) {
    episodeId = chapterId.slice(chapterPrefix.length);
  }
  if (!episodeId && typeof chapter.videoUrl === "string") {
    var schemeMatch = /^jise-episode:\/\/([^/]+)\/([^/?#]+)$/.exec(chapter.videoUrl);
    if (schemeMatch && schemeMatch[1] === workId) {
      episodeId = schemeMatch[2];
    }
  }
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(workId) || !/^[A-Za-z0-9_-]{8,80}$/.test(episodeId)) {
    throw new Error("基色短剧播放分集信息无效，请刷新详情");
  }
  return { workId: workId, episodeId: episodeId };
}

function responseCookies(headers) {
  var cookies = [];
  if (!headers || typeof headers !== "object") {
    return cookies;
  }
  for (var key in headers) {
    if (!headers.hasOwnProperty(key) || key.toLowerCase() !== "set-cookie") {
      continue;
    }
    var values = Array.isArray(headers[key]) ? headers[key] : [headers[key]];
    for (var index = 0; index < values.length; index++) {
      var part = trimmed(values[index]).split(";")[0];
      if (part) {
        cookies.push(part);
      }
    }
  }
  return cookies;
}

function trimPreviewPlaylist(text, limitSeconds) {
  var lines = String(text || "").replace(/^\uFEFF/, "").split(/\r?\n/);
  var output = [];
  var index = 0;
  var hasHeader = false;
  for (; index < lines.length; index++) {
    var line = trimmed(lines[index]);
    if (!line) {
      continue;
    }
    if (line.indexOf("#EXTM3U") === 0) {
      hasHeader = true;
      output.push(line);
      continue;
    }
    if (line.indexOf("#EXTINF:") === 0) {
      break;
    }
    if (line.charAt(0) === "#") {
      output.push(line);
      continue;
    }
    throw new Error("基色短剧预览清单格式无效");
  }
  if (!hasHeader) {
    throw new Error("基色短剧播放清单无效");
  }
  var totalSeconds = 0;
  var segments = 0;
  var pending = [];
  while (index < lines.length) {
    var current = trimmed(lines[index]);
    if (!current) {
      index++;
      continue;
    }
    if (current.indexOf("#EXTINF:") === 0) {
      var group = pending.concat([current]);
      pending = [];
      index++;
      var duration = parseFloat(current.slice(8).split(",")[0]);
      if (!isFinite(duration) || duration < 0) {
        duration = 0;
      }
      var uri = "";
      while (index < lines.length) {
        var next = trimmed(lines[index]);
        if (!next) {
          index++;
          continue;
        }
        if (next.charAt(0) === "#") {
          group.push(next);
          index++;
          continue;
        }
        uri = next;
        index++;
        break;
      }
      if (!uri) {
        throw new Error("基色短剧预览清单缺少媒体分段");
      }
      if (totalSeconds + duration <= limitSeconds + 0.0001) {
        for (var groupIndex = 0; groupIndex < group.length; groupIndex++) {
          output.push(group[groupIndex]);
        }
        output.push(uri);
        totalSeconds += duration;
        segments++;
      } else {
        break;
      }
    } else if (current.charAt(0) === "#") {
      if (current.indexOf("#EXT-X-ENDLIST") === 0) {
        break;
      }
      pending.push(current);
      index++;
    } else {
      throw new Error("基色短剧预览清单格式无效");
    }
  }
  output.push("#EXT-X-ENDLIST");
  return { text: output.join("\n") + "\n", seconds: totalSeconds, segments: segments };
}

function resolvePlayback(ids, session) {
  var result = apiRequest("POST", "/api/v1/works/" + encodeURIComponent(ids.workId) + "/episodes/" + encodeURIComponent(ids.episodeId) + "/playback", {
    token: session.accessToken,
    deviceId: session.deviceId,
    body: {}
  });
  var playback = result.data || {};
  var rawPlayUrl = trimmed(playback.play_url);
  if (!rawPlayUrl) {
    throw new Error("基色短剧该集没有可用播放地址");
  }
  var playUrl = host.resolveUrl(result.origin + "/", rawPlayUrl);
  var cookie = responseCookies(result.response.headers).join("; ");
  var playlistHeaders = { Accept: "*/*", Referer: result.origin + "/", "User-Agent": CLIENT_USER_AGENT };
  if (cookie) {
    playlistHeaders.Cookie = cookie;
  }
  var playlistResponse = null;
  try {
    playlistResponse = host.fetch({
      url: playUrl,
      method: "GET",
      headers: playlistHeaders,
      timeoutMs: 15000,
      acceptStatus: [200, 206, 401, 403, 404, 410]
    });
  } catch (playlistError) {
    if (playlistError && (playlistError.status === 401 || playlistError.status === 403)) {
      var playlistDenied = new Error("基色短剧播放凭证已失效，请重新加载");
      playlistDenied.status = playlistError.status;
      throw playlistDenied;
    }
    throw playlistError;
  }
  if (playlistResponse.status === 401 || playlistResponse.status === 403) {
    var denied = new Error("基色短剧播放凭证已失效，请重新加载");
    denied.status = playlistResponse.status;
    throw denied;
  }
  if (playlistResponse.status !== 200 && playlistResponse.status !== 206) {
    throw new Error("基色短剧播放清单获取失败（HTTP " + playlistResponse.status + "）");
  }
  var playlist = String(playlistResponse.body || "").replace(/^\uFEFF/, "");
  if (playlist.indexOf("#EXTM3U") !== 0) {
    throw new Error("基色短剧播放清单无效");
  }
  var isGuest = session.accountKind !== "account";
  var playbackAccess = playback.access && typeof playback.access === "object" ? playback.access : {};
  var previewSeconds = Number(playbackAccess.preview_seconds || playback.preview_seconds || 0);
  var accessReason = trimmed(playbackAccess.access_reason || playback.access_reason).toLowerCase();
  var fullAccess = accessReason === "free";
  if (fullAccess) {
    previewSeconds = 0;
  } else {
    if (!(previewSeconds > 0) && (isGuest || /preview/.test(accessReason))) {
      previewSeconds = 30;
    }
    if (isGuest && previewSeconds > 30) {
      previewSeconds = 30;
    }
  }
  var media = {
    url: playUrl,
    playlist: playlist,
    referer: result.origin + "/",
    durationMs: 0
  };
  if (previewSeconds > 0) {
    var trimmedPlaylist = trimPreviewPlaylist(playlist, previewSeconds);
    if (trimmedPlaylist.segments === 0) {
      throw new Error("基色短剧预览分段异常");
    }
    media.playlist = trimmedPlaylist.text;
    media.durationMs = Math.round(trimmedPlaylist.seconds * 1000);
  } else {
    delete media.durationMs;
  }
  if (cookie) {
    var originMatch = /^(https?:\/\/[^/]+)/.exec(playUrl);
    var expires = Date.parse(playback.expires_at || "");
    if (!isFinite(expires) || expires <= Date.now()) {
      var ttlSeconds = Number(playback.ttl_seconds || 0);
      expires = Date.now() + (ttlSeconds > 0 ? ttlSeconds : 15 * 60) * 1000;
    }
    media.credentials = {
      cookie: cookie,
      origin: originMatch ? originMatch[1] : result.origin,
      referer: result.origin + "/",
      expiresMs: Math.round(expires)
    };
  }
  return media;
}

function resolveMedia(task) {
  var ids = extractEpisodeIds(task);
  var lastError = null;
  for (var attempt = 0; attempt < 2; attempt++) {
    var session = ensurePlaybackSession();
    if (!session) {
      throw new Error("基色短剧暂时无法建立播放会话");
    }
    var guest = session.accountKind !== "account";
    try {
      return resolvePlayback(ids, session);
    } catch (error) {
      lastError = error;
      var retryable = error && (error.status === 401 || error.status === 403);
      if (retryable && attempt === 0) {
        clearSession(guest ? "guest" : "account");
        continue;
      }
      throw error;
    }
  }
  throw lastError || new Error("基色短剧播放失败");
}

module.exports = {
  categories: categories,
  validCategory: validCategory,
  catalogPage: catalogPage,
  search: search,
  rankingPage: rankingPage,
  detail: detail,

  account: function (command, payload) {
    var name = trimmed(command).toLowerCase();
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
    throw new Error("基色短剧没有账号操作 " + name);
  },

  resolveMedia: resolveMedia
};
