const I18N = {
  zh: {
    subtitle: "按类型清理 X 上的推文、转推、回复和喜欢。",
    idle: "未运行",
    language: "语言",
    warningTitle: "不可逆操作",
    warningText: "删除推文和回复后通常无法恢复。转推和喜欢会被撤销。请先确认当前页面展示的是你要清理的内容。",
    tweets: "推文",
    reposts: "转推",
    replies: "回复",
    likes: "喜欢",
    keywords: "关键词筛选",
    keywordsPlaceholder: "多个关键词用逗号分隔；留空则不限制关键词",
    dateStart: "开始日期",
    dateEnd: "结束日期",
    scanLimit: "扫描数量",
    maxActions: "最多删除",
    delayMs: "操作间隔（毫秒）",
    start: "开始清理当前页面",
    stop: "停止",
    tweetsDone: "推文",
    repostsDone: "转推",
    repliesDone: "回复",
    likesDone: "喜欢",
    scanned: "已扫描",
    skipped: "跳过",
    unsupported: "非 X 页面",
    ready: "可启动",
    running: "运行中",
    stopped: "已停止",
    done: "已完成",
    failed: "启动失败",
    initFailed: "初始化失败",
    openX: "请先打开 x.com 或 twitter.com 页面。建议进入个人资料、回复或喜欢列表页后再启动。",
    xReady: "已识别 X 页面。请选择要清理的类型后启动。",
    started: "开始清理。不要关闭当前 X 标签页，必要时可点击停止。",
    accepted: "内容脚本已接收任务。页面会自动滚动以发现更多条目。",
    startFailed: "启动失败：{message}。刷新 X 页面后重试。",
    stopSent: "已发送停止指令。当前正在进行的单次点击可能会先完成。",
    stopFailed: "停止失败：{message}",
    noTab: "没有可用的活动标签页"
  },
  en: {
    subtitle: "Clean tweets, reposts, replies, and likes on X by type.",
    idle: "Idle",
    language: "Language",
    warningTitle: "Irreversible action",
    warningText: "Deleted tweets and replies usually cannot be restored. Reposts and likes will be undone. Make sure the current page contains the items you want to clean.",
    tweets: "Tweets",
    reposts: "Reposts",
    replies: "Replies",
    likes: "Likes",
    keywords: "Keyword filter",
    keywordsPlaceholder: "Separate keywords with commas; leave empty to match all",
    dateStart: "Start date",
    dateEnd: "End date",
    scanLimit: "Scan limit",
    maxActions: "Max deletes",
    delayMs: "Delay (ms)",
    start: "Clean current page",
    stop: "Stop",
    tweetsDone: "Tweets",
    repostsDone: "Reposts",
    repliesDone: "Replies",
    likesDone: "Likes",
    scanned: "Scanned",
    skipped: "Skipped",
    unsupported: "Not X",
    ready: "Ready",
    running: "Running",
    stopped: "Stopped",
    done: "Done",
    failed: "Failed",
    initFailed: "Init failed",
    openX: "Open x.com or twitter.com first. Prefer your profile, replies, or likes page.",
    xReady: "X page detected. Select the types you want to clean, then start.",
    started: "Cleaning started. Do not close the current X tab. You can stop anytime.",
    accepted: "Content script accepted the task. The page will auto-scroll to find more items.",
    startFailed: "Start failed: {message}. Refresh the X page and retry.",
    stopSent: "Stop command sent. The current click may finish first.",
    stopFailed: "Stop failed: {message}",
    noTab: "No active tab is available"
  }
};

const elements = {
  stateBadge: document.querySelector("#stateBadge"),
  languageSelect: document.querySelector("#languageSelect"),
  cleanTweets: document.querySelector("#cleanTweets"),
  cleanReposts: document.querySelector("#cleanReposts"),
  cleanReplies: document.querySelector("#cleanReplies"),
  cleanLikes: document.querySelector("#cleanLikes"),
  keywordInput: document.querySelector("#keywordInput"),
  startDate: document.querySelector("#startDate"),
  endDate: document.querySelector("#endDate"),
  scanLimit: document.querySelector("#scanLimit"),
  maxActions: document.querySelector("#maxActions"),
  delayMs: document.querySelector("#delayMs"),
  startBtn: document.querySelector("#startBtn"),
  stopBtn: document.querySelector("#stopBtn"),
  scannedCount: document.querySelector("#scannedCount"),
  tweetCount: document.querySelector("#tweetCount"),
  repostCount: document.querySelector("#repostCount"),
  replyCount: document.querySelector("#replyCount"),
  likeCount: document.querySelector("#likeCount"),
  skippedCount: document.querySelector("#skippedCount"),
  log: document.querySelector("#log")
};

const SETTINGS_KEY = "xCleanerSettings";

const state = {
  activeTabId: null,
  isSupportedPage: false,
  language: "zh",
  status: "idle"
};

let saveTimer = 0;

function t(key, values = {}) {
  let text = I18N[state.language]?.[key] ?? I18N.zh[key] ?? key;
  for (const [name, value] of Object.entries(values)) {
    text = text.replace(`{${name}}`, String(value));
  }
  return text;
}

function applyLanguage() {
  document.documentElement.lang = state.language === "zh" ? "zh-CN" : "en";
  for (const node of document.querySelectorAll("[data-i18n]")) {
    node.textContent = t(node.dataset.i18n);
  }
  for (const node of document.querySelectorAll("[data-i18n-placeholder]")) {
    node.placeholder = t(node.dataset.i18nPlaceholder);
  }
  renderBadge();
}

function writeLog(message) {
  const locale = state.language === "zh" ? "zh-CN" : "en-US";
  const time = new Date().toLocaleTimeString(locale, { hour12: false });
  elements.log.textContent = `[${time}] ${message}\n${elements.log.textContent}`.slice(0, 4000);
}

function setBadge(status, className = "") {
  state.status = status;
  elements.stateBadge.dataset.badgeClass = className;
  renderBadge();
}

function renderBadge() {
  const className = elements.stateBadge.dataset.badgeClass || "";
  elements.stateBadge.textContent = t(state.status);
  elements.stateBadge.className = `badge ${className}`.trim();
}

function hasSelectedType() {
  return elements.cleanTweets.checked || elements.cleanReposts.checked || elements.cleanReplies.checked || elements.cleanLikes.checked;
}

function updateStartState() {
  elements.startBtn.disabled = !state.isSupportedPage || !hasSelectedType();
}

function normalizeConfig() {
  const { startDate, endDate } = normalizeDateRange(elements.startDate.value, elements.endDate.value);

  return {
    cleanTweets: elements.cleanTweets.checked,
    cleanReposts: elements.cleanReposts.checked,
    cleanReplies: elements.cleanReplies.checked,
    cleanLikes: elements.cleanLikes.checked,
    keywords: normalizeKeywordText(elements.keywordInput.value),
    startDate,
    endDate,
    language: state.language,
    scanLimit: clamp(Number(elements.scanLimit.value), 1, 2000),
    maxActions: clamp(Number(elements.maxActions.value), 1, 500),
    delayMs: clamp(Number(elements.delayMs.value), 500, 10000)
  };
}

function normalizeKeywordText(value) {
  return String(value || "")
    .split(/[\n,，;；]+/)
    .map((keyword) => keyword.trim())
    .filter(Boolean)
    .join(", ");
}

function normalizeDateRange(startValue, endValue) {
  let startDate = isValidDateInput(startValue) ? startValue : "";
  let endDate = isValidDateInput(endValue) ? endValue : "";

  if (startDate && endDate && startDate > endDate) {
    [startDate, endDate] = [endDate, startDate];
  }

  return { startDate, endDate };
}

function isValidDateInput(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))) {
    return false;
  }
  return !Number.isNaN(new Date(`${value}T00:00:00`).getTime());
}

function normalizeFilterInputs() {
  const config = normalizeConfig();
  elements.keywordInput.value = config.keywords;
  elements.startDate.value = config.startDate;
  elements.endDate.value = config.endDate;
  return config;
}

function clamp(value, min, max) {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(Math.max(Math.floor(value), min), max);
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

function isXPage(url) {
  try {
    const { hostname } = new URL(url);
    return hostname === "x.com" || hostname === "twitter.com";
  } catch {
    return false;
  }
}

async function sendToActiveTab(message) {
  if (!state.activeTabId) {
    throw new Error(t("noTab"));
  }
  return chrome.tabs.sendMessage(state.activeTabId, message);
}

async function loadPreferences() {
  const saved = await chrome.storage.local.get({ xCleanerLanguage: "zh", [SETTINGS_KEY]: {} });
  state.language = saved.xCleanerLanguage === "en" ? "en" : "zh";
  elements.languageSelect.value = state.language;
  applySettings(saved[SETTINGS_KEY]);
  applyLanguage();
}

function applySettings(settings = {}) {
  elements.cleanTweets.checked = settings.cleanTweets ?? elements.cleanTweets.checked;
  elements.cleanReposts.checked = settings.cleanReposts ?? elements.cleanReposts.checked;
  elements.cleanReplies.checked = settings.cleanReplies ?? elements.cleanReplies.checked;
  elements.cleanLikes.checked = settings.cleanLikes ?? elements.cleanLikes.checked;
  elements.keywordInput.value = settings.keywords ?? "";
  const { startDate, endDate } = normalizeDateRange(settings.startDate, settings.endDate);
  elements.startDate.value = startDate;
  elements.endDate.value = endDate;
  elements.scanLimit.value = String(settings.scanLimit ?? elements.scanLimit.value);
  elements.maxActions.value = String(settings.maxActions ?? elements.maxActions.value);
  elements.delayMs.value = String(settings.delayMs ?? elements.delayMs.value);
}

async function saveSettings() {
  await chrome.storage.local.set({ [SETTINGS_KEY]: normalizeConfig() });
}

function queueSaveSettings() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveSettings().catch((error) => writeLog(error.message));
  }, 250);
}

async function init() {
  await loadPreferences();

  const tab = await getActiveTab();
  state.activeTabId = tab?.id ?? null;
  state.isSupportedPage = Boolean(tab?.url && isXPage(tab.url));

  if (!state.isSupportedPage) {
    setBadge("unsupported", "stopped");
    writeLog(t("openX"));
  } else {
    setBadge("ready");
    writeLog(t("xReady"));
  }

  updateStartState();
}

elements.languageSelect.addEventListener("change", async () => {
  state.language = elements.languageSelect.value === "en" ? "en" : "zh";
  await chrome.storage.local.set({ xCleanerLanguage: state.language });
  applyLanguage();
});

for (const input of [elements.cleanTweets, elements.cleanReposts, elements.cleanReplies, elements.cleanLikes]) {
  input.addEventListener("change", () => {
    updateStartState();
    queueSaveSettings();
  });
}

for (const input of [elements.scanLimit, elements.maxActions, elements.delayMs]) {
  input.addEventListener("change", () => {
    const config = normalizeConfig();
    elements.scanLimit.value = String(config.scanLimit);
    elements.maxActions.value = String(config.maxActions);
    elements.delayMs.value = String(config.delayMs);
    queueSaveSettings();
  });
}

for (const input of [elements.keywordInput, elements.startDate, elements.endDate]) {
  input.addEventListener("change", () => {
    normalizeFilterInputs();
    queueSaveSettings();
  });
}

elements.keywordInput.addEventListener("input", () => {
  queueSaveSettings();
});

elements.startBtn.addEventListener("click", async () => {
  const config = normalizeFilterInputs();
  await saveSettings();
  elements.startBtn.disabled = true;
  setBadge("running", "running");
  writeLog(t("started"));

  try {
    const response = await sendToActiveTab({ type: "X_CLEANER_START", config });
    if (response?.accepted) {
      writeLog(t("accepted"));
    }
  } catch (error) {
    setBadge("failed", "stopped");
    writeLog(t("startFailed", { message: error.message }));
    updateStartState();
  }
});

elements.stopBtn.addEventListener("click", async () => {
  try {
    await sendToActiveTab({ type: "X_CLEANER_STOP" });
    setBadge("stopped", "stopped");
    writeLog(t("stopSent"));
  } catch (error) {
    writeLog(t("stopFailed", { message: error.message }));
  } finally {
    updateStartState();
  }
});

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type !== "X_CLEANER_STATUS") {
    return;
  }

  const { stats, status, log } = message;
  if (stats) {
    elements.scannedCount.textContent = String(stats.scanned ?? 0);
    elements.tweetCount.textContent = String(stats.tweets ?? 0);
    elements.repostCount.textContent = String(stats.reposts ?? 0);
    elements.replyCount.textContent = String(stats.replies ?? 0);
    elements.likeCount.textContent = String(stats.likes ?? 0);
    elements.skippedCount.textContent = String(stats.skipped ?? 0);
  }
  if (status === "running") {
    setBadge("running", "running");
  }
  if (status === "stopped") {
    setBadge("stopped", "stopped");
    updateStartState();
  }
  if (status === "done") {
    setBadge("done");
    updateStartState();
  }
  if (log) {
    writeLog(log);
  }
});

init().catch((error) => {
  setBadge("initFailed", "stopped");
  writeLog(error.message);
});
