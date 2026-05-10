(() => {
  const TEXT = {
    more: ["更多", "更多操作", "More"],
    deleteMenu: ["删除", "Delete"],
    deleteConfirm: ["删除", "Delete"],
    reposted: ["已转发", "已转帖", "已转推", "Reposted", "Undo repost", "撤销转发", "撤销转帖", "撤销转推"],
    undoRepostMenu: ["撤销转发", "撤销转帖", "撤销转推", "Undo repost"],
    repostButton: ["转发", "转帖", "转推", "Repost"],
    replyContext: ["回复给", "正在回复", "Replying to"],
    liked: ["已喜欢", "已点赞", "取消喜欢", "取消点赞", "Liked", "Unlike"],
    logs: {
      zh: {
        start: "清理任务启动。",
        alreadyRunning: "已有清理任务正在运行。",
        stopped: "停止指令已接收。",
        done: "清理任务完成。",
        stoppedDone: "清理任务已停止。",
        noTargets: "连续多轮未发现可处理条目，任务即将结束。",
        scanLimitReached: "已达到扫描数量上限，停止继续滚动和查找。",
        progress: ({ scanned, tweets, reposts, replies, likes, skipped }) => `进度：已扫描 ${scanned}，推文 ${tweets}，转推 ${reposts}，回复 ${replies}，喜欢 ${likes}，跳过 ${skipped}。`,
        pageDone: ({ scanned, total, skipped, reason }) => `X Cleaner 已完成：扫描 ${scanned} 条，处理 ${total} 条，跳过 ${skipped} 条。${reason}`,
        pageStopped: ({ scanned, total, skipped }) => `X Cleaner 已停止：扫描 ${scanned} 条，处理 ${total} 条，跳过 ${skipped} 条。`,
        pageError: (message) => `X Cleaner 任务异常停止：${message}`,
        error: (message) => `任务异常停止：${message}`
      },
      en: {
        start: "Cleaning started.",
        alreadyRunning: "A cleaning task is already running.",
        stopped: "Stop command received.",
        done: "Cleaning finished.",
        stoppedDone: "Cleaning stopped.",
        noTargets: "No cleanable items found for several rounds. Finishing soon.",
        scanLimitReached: "Scan limit reached. Stopping scroll and search.",
        progress: ({ scanned, tweets, reposts, replies, likes, skipped }) => `Progress: scanned ${scanned}, tweets ${tweets}, reposts ${reposts}, replies ${replies}, likes ${likes}, skipped ${skipped}.`,
        pageDone: ({ scanned, total, skipped, reason }) => `X Cleaner finished: scanned ${scanned}, processed ${total}, skipped ${skipped}. ${reason}`,
        pageStopped: ({ scanned, total, skipped }) => `X Cleaner stopped: scanned ${scanned}, processed ${total}, skipped ${skipped}.`,
        pageError: (message) => `X Cleaner stopped with error: ${message}`,
        error: (message) => `Task stopped with error: ${message}`
      }
    }
  };

  const DEFAULT_CONFIG = {
    cleanTweets: true,
    cleanReposts: true,
    cleanReplies: true,
    cleanLikes: false,
    language: "zh",
    scanLimit: 50,
    maxActions: 50,
    delayMs: 1200,
    keywords: "",
    startDate: "",
    endDate: ""
  };

  const RESERVED_ROUTE_HANDLES = new Set([
    "compose",
    "explore",
    "home",
    "i",
    "messages",
    "notifications",
    "search",
    "settings"
  ]);

  const runtime = {
    running: false,
    stopRequested: false,
    config: { ...DEFAULT_CONFIG },
    stats: createStats(),
    processedKeys: new Set(),
    scannedKeys: new Set()
  };

  clearSavedFormOnPageReload();

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "X_CLEANER_START") {
      startCleaner(message.config);
      sendResponse({ accepted: true });
      return true;
    }

    if (message?.type === "X_CLEANER_STOP") {
      runtime.stopRequested = true;
      runtime.running = false;
      notify("stopped", logText("stopped"), runtime.stats);
      sendResponse({ accepted: true });
      return true;
    }

    return false;
  });

  async function startCleaner(config) {
    if (runtime.running) {
      notify("running", logText("alreadyRunning"), runtime.stats);
      return;
    }

    runtime.running = true;
    runtime.stopRequested = false;
    runtime.config = normalizeConfig(config);
    runtime.stats = createStats();
    runtime.processedKeys = new Set();
    runtime.scannedKeys = new Set();

    notify("running", logText("start"), runtime.stats);

    try {
      await runLoop();
      const done = !runtime.stopRequested;
      runtime.running = false;
      notify(done ? "done" : "stopped", logText(done ? "done" : "stoppedDone"), runtime.stats);
      showPageNotice(logText(done ? "pageDone" : "pageStopped", getCompletionPayload()), done ? "done" : "stopped");
    } catch (error) {
      runtime.running = false;
      notify("stopped", logText("error", error.message), runtime.stats);
      showPageNotice(logText("pageError", error.message), "stopped");
    }
  }

  function createStats() {
    return {
      scanned: 0,
      tweets: 0,
      reposts: 0,
      replies: 0,
      likes: 0,
      skipped: 0
    };
  }

  function clearSavedFormOnPageReload() {
    const navigationEntries = typeof performance.getEntriesByType === "function" ? performance.getEntriesByType("navigation") : [];
    const isReload = navigationEntries.some((entry) => entry.type === "reload") || Boolean(performance.navigation && performance.navigation.type === 1);

    if (!isReload) {
      return;
    }

    chrome.runtime.sendMessage({ type: "X_CLEANER_PAGE_RELOADED" }).catch(() => undefined);
  }

  function normalizeConfig(config = {}) {
    const { startDate, endDate } = normalizeDateRange(config.startDate, config.endDate);

    return {
      cleanTweets: Boolean(config.cleanTweets),
      cleanReposts: Boolean(config.cleanReposts),
      cleanReplies: Boolean(config.cleanReplies),
      cleanLikes: Boolean(config.cleanLikes),
      language: config.language === "en" ? "en" : "zh",
      scanLimit: clamp(Number(config.scanLimit), 1, 2000),
      maxActions: clamp(Number(config.maxActions), 1, 500),
      delayMs: clamp(Number(config.delayMs), 500, 10000),
      keywords: normalizeKeywords(config.keywords),
      startDate,
      endDate
    };
  }

  function normalizeKeywords(value) {
    return String(value || "")
      .split(/[\n,，;；]+/)
      .map((keyword) => normalizeText(keyword))
      .filter(Boolean);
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

  function clamp(value, min, max) {
    if (!Number.isFinite(value)) {
      return min;
    }
    return Math.min(Math.max(Math.floor(value), min), max);
  }

  async function runLoop() {
    let idleRounds = 0;

    while (!runtime.stopRequested && totalActions() < runtime.config.maxActions) {
      const target = findNextTarget();

      if (!target) {
        if (isScanLimitReached()) {
          notify("running", logText("scanLimitReached"), runtime.stats);
          break;
        }

        const loadedMore = await requestMoreItems();
        if (loadedMore) {
          idleRounds = 0;
          continue;
        }

        idleRounds += 1;
        if (idleRounds >= 5) {
          notify("running", `${logText("noTargets")} ${getScanSummary()}`, runtime.stats);
          break;
        }
        continue;
      }

      idleRounds = 0;
      const ok = await handleTarget(target);
      if (!ok) {
        runtime.stats.skipped += 1;
        markProcessed(target.article, target.key, target.type);
      }
      notify("running", logText("progress", runtime.stats), runtime.stats);
      await sleep(runtime.config.delayMs);

      if (ok && !isScanLimitReached() && shouldPrefetchMoreItems()) {
        await requestMoreItems();
      }
    }
  }

  function totalActions() {
    return runtime.stats.tweets + runtime.stats.reposts + runtime.stats.replies + runtime.stats.likes;
  }

  function isScanLimitReached() {
    return runtime.stats.scanned >= runtime.config.scanLimit;
  }

  function getCompletionPayload() {
    return {
      ...runtime.stats,
      total: totalActions(),
      reason: getCompletionReason()
    };
  }

  function getCompletionReason() {
    if (totalActions() >= runtime.config.maxActions) {
      return runtime.config.language === "en" ? "Max delete limit reached." : "已达到最多删除上限。";
    }
    if (isScanLimitReached()) {
      return runtime.config.language === "en" ? "Scan limit reached." : "已达到扫描数量上限。";
    }
    return "";
  }

  function getScanSummary() {
    const enabledTypes = [];
    if (runtime.config.cleanTweets) enabledTypes.push(runtime.config.language === "en" ? "tweets" : "推文");
    if (runtime.config.cleanReposts) enabledTypes.push(runtime.config.language === "en" ? "reposts" : "转推");
    if (runtime.config.cleanReplies) enabledTypes.push(runtime.config.language === "en" ? "replies" : "回复");
    if (runtime.config.cleanLikes) enabledTypes.push(runtime.config.language === "en" ? "likes" : "喜欢");
    const articleCount = getArticles().length;
    return runtime.config.language === "en"
      ? `Scanned ${runtime.stats.scanned}/${runtime.config.scanLimit} articles. Loaded: ${articleCount}. Enabled: ${enabledTypes.join(", ") || "none"}.`
      : `已扫描 ${runtime.stats.scanned}/${runtime.config.scanLimit} 条。本轮加载 ${articleCount} 条。已启用：${enabledTypes.join("、") || "无"}。`;
  }

  function findNextTarget() {
    const articles = getArticles();

    for (const article of articles) {
      const key = getArticleKey(article);
      if (!isScanned(key)) {
        if (isScanLimitReached()) {
          break;
        }
        markScanned(article, key);
      }

      if (isProcessed(key, "repost") && isProcessed(key, "tweet") && isProcessed(key, "reply") && isProcessed(key, "like")) {
        continue;
      }

      const meta = getArticleMeta(article);

      if (!matchesFilters(article, meta)) {
        markSkipped(article, key);
        continue;
      }

      for (const type of getCandidateTypes(meta, runtime.config)) {
        if (!isProcessed(key, type)) {
          return { type, article, key };
        }
      }
    }

    return null;
  }

  function matchesFilters(article, meta) {
    if (runtime.config.keywords.length > 0 && !matchesKeywords(article)) {
      return false;
    }

    if (runtime.config.startDate || runtime.config.endDate) {
      return Boolean(meta.dateKey && isWithinDateRange(meta.dateKey));
    }

    return true;
  }

  function matchesKeywords(article) {
    const searchableText = normalizeText(getArticleSearchText(article));
    return runtime.config.keywords.some((keyword) => searchableText.includes(keyword));
  }

  function getArticleSearchText(article) {
    const parts = [];
    const tweetTextNodes = Array.from(article.querySelectorAll('[data-testid="tweetText"]'));
    for (const node of tweetTextNodes) {
      parts.push(textOf(node));
    }
    parts.push(textOf(article));
    return parts.join(" ");
  }

  function isWithinDateRange(dateKey) {
    if (runtime.config.startDate && dateKey < runtime.config.startDate) {
      return false;
    }
    if (runtime.config.endDate && dateKey > runtime.config.endDate) {
      return false;
    }
    return true;
  }

  function markSkipped(article, key) {
    let added = false;
    for (const type of ["repost", "tweet", "reply", "like"]) {
      if (!isProcessed(key, type)) {
        runtime.processedKeys.add(`${type}:${key}`);
        added = true;
      }
    }
    if (added) {
      runtime.stats.skipped += 1;
      article.dataset.xCleanerProcessed = "true";
    }
  }

  function getCandidateTypes(meta, config) {
    const types = [];
    if (config.cleanReposts && meta.isRepost) {
      types.push("repost");
    }
    if (config.cleanLikes && meta.isLiked) {
      types.push("like");
    }
    if (config.cleanReplies && meta.isReplyCandidate) {
      types.push("reply");
    }
    if (config.cleanTweets && meta.isTweetCandidate) {
      types.push("tweet");
    }
    return types;
  }

  async function requestMoreItems() {
    const before = getFeedSnapshot();
    const lastArticle = getLastArticle();

    if (lastArticle) {
      lastArticle.scrollIntoView({ block: "end", behavior: "smooth" });
      await sleep(350);
    }

    for (let index = 0; index < 3 && !runtime.stopRequested; index += 1) {
      forceScrollDown();
      await sleep(Math.max(500, Math.floor(runtime.config.delayMs / 2)));
    }

    await sleep(runtime.config.delayMs);
    return hasFeedChanged(before, getFeedSnapshot());
  }

  function shouldPrefetchMoreItems() {
    const articles = getArticles();
    if (articles.length <= 2) {
      return true;
    }
    return !articles.some((article) => {
      const rect = article.getBoundingClientRect();
      return rect.bottom > 80 && rect.top < window.innerHeight - 80;
    });
  }

  function forceScrollDown() {
    const scrollElement = getScrollElement();
    const delta = Math.max(Math.round(window.innerHeight * 0.95), 700);
    scrollElement.scrollTop += delta;
    window.scrollBy({ top: delta, behavior: "smooth" });
    window.dispatchEvent(new Event("scroll", { bubbles: true }));
    document.dispatchEvent(new WheelEvent("wheel", { deltaY: delta, bubbles: true, cancelable: true, view: window }));
  }

  function getScrollElement() {
    return document.scrollingElement || document.documentElement || document.body;
  }

  function getLastArticle() {
    const articles = getArticles();
    return articles[articles.length - 1] || null;
  }

  function getFeedSnapshot() {
    const articles = getArticles();
    const scrollElement = getScrollElement();
    return {
      count: articles.length,
      firstKey: articles[0] ? getArticleKey(articles[0]) : "",
      lastKey: articles[articles.length - 1] ? getArticleKey(articles[articles.length - 1]) : "",
      scrollTop: Math.round(scrollElement.scrollTop || window.scrollY || 0),
      scrollHeight: Math.round(scrollElement.scrollHeight || document.documentElement.scrollHeight || 0)
    };
  }

  function hasFeedChanged(before, after) {
    return before.count !== after.count
      || before.firstKey !== after.firstKey
      || before.lastKey !== after.lastKey
      || Math.abs(before.scrollHeight - after.scrollHeight) > 20;
  }

  function getArticleKey(article) {
    const link = findStatusLink(article);
    if (link?.href) {
      return link.href;
    }
    return textOf(article).slice(0, 240);
  }

  function findStatusLink(article) {
    return Array.from(article.querySelectorAll('a[href*="/status/"]'))
      .find((link) => Boolean(getStatusAuthorHandle(link.href)));
  }

  function isArticleFromCurrentProfile(article) {
    const currentProfileHandle = getCurrentProfileHandle();
    if (!currentProfileHandle) {
      return true;
    }

    const articleAuthorHandle = getArticleAuthorHandle(article);
    return Boolean(articleAuthorHandle && articleAuthorHandle === currentProfileHandle);
  }

  function getCurrentProfileHandle() {
    const [handle] = location.pathname.split("/").filter(Boolean);
    return normalizeHandle(handle);
  }

  function getArticleAuthorHandle(article) {
    const statusLink = findStatusLink(article);
    if (statusLink?.href) {
      const handle = getStatusAuthorHandle(statusLink.href);
      if (handle) {
        return handle;
      }
    }

    const profileLinks = Array.from(article.querySelectorAll('a[href^="/"], a[href^="https://x.com/"], a[href^="https://twitter.com/"]'));
    for (const link of profileLinks) {
      const handle = getHandleFromUrl(link.href);
      if (handle) {
        return handle;
      }
    }

    return "";
  }

  function getStatusAuthorHandle(href) {
    try {
      const parts = new URL(href, location.origin).pathname.split("/").filter(Boolean);
      const statusIndex = parts.indexOf("status");
      return statusIndex > 0 ? normalizeHandle(parts[statusIndex - 1]) : "";
    } catch {
      return "";
    }
  }

  function getHandleFromUrl(href) {
    try {
      const [handle] = new URL(href, location.origin).pathname.split("/").filter(Boolean);
      return normalizeHandle(handle);
    } catch {
      return "";
    }
  }

  function normalizeHandle(handle) {
    const normalized = String(handle || "").replace(/^@/, "").toLowerCase();
    if (!/^[a-z0-9_]{1,15}$/.test(normalized) || RESERVED_ROUTE_HANDLES.has(normalized)) {
      return "";
    }
    return normalized;
  }

  function getArticles() {
    return Array.from(document.querySelectorAll('article[data-testid="tweet"], article[role="article"]'));
  }

  function getArticleMeta(article) {
    const socialContext = article.querySelector('[data-testid="socialContext"]');
    const contextText = textOf(socialContext);
    const articleText = textOf(article);
    const hasMore = Boolean(findMoreButton(article));
    const isRepost = Boolean(findActiveRepostButton(article)) || includesAny(contextText, TEXT.reposted);
    const isReply = includesAny(articleText, TEXT.replyContext);
    const isOwnProfileArticle = isArticleFromCurrentProfile(article);

    return {
      dateKey: getArticleDateKey(article),
      isRepost,
      isLiked: Boolean(findUnlikeButton(article)),
      isReplyCandidate: isOwnProfileArticle && hasMore && !isRepost && isReply,
      isTweetCandidate: isOwnProfileArticle && hasMore && !isRepost && !isReply
    };
  }

  function getArticleDateKey(article) {
    const time = article.querySelector("time[datetime]");
    if (!time?.dateTime) {
      return "";
    }

    const date = new Date(time.dateTime);
    if (Number.isNaN(date.getTime())) {
      return "";
    }

    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  async function handleTarget(target) {
    scrollIntoView(target.article);
    await sleep(300);

    if (target.type === "repost") {
      const result = await cleanRepost(target.article);
      if (result.unliked) {
        runtime.stats.likes += 1;
        markProcessed(target.article, target.key, "like");
      }
      if (result.ok) {
        runtime.stats.reposts += 1;
        markProcessed(target.article, target.key, target.type);
      }
      return result.ok;
    }

    if (target.type === "like") {
      const ok = await unlikeArticle(target.article);
      if (ok) {
        runtime.stats.likes += 1;
        markProcessed(target.article, target.key, target.type);
      }
      return ok;
    }

    if (target.type === "reply" || target.type === "tweet") {
      const ok = await deleteTweet(target.article);
      if (ok) {
        runtime.stats[target.type === "reply" ? "replies" : "tweets"] += 1;
        markProcessed(target.article, target.key, target.type);
      }
      return ok;
    }

    return false;
  }

  async function cleanRepost(article) {
    let unliked = false;
    if (isLikedArticle(article)) {
      unliked = await unlikeArticle(article);
      if (unliked) {
        await sleep(500);
      }
    }

    const ok = await undoRepost(article);
    return { ok, unliked };
  }

  async function deleteTweet(article) {
    const moreButton = findMoreButton(article);
    if (!moreButton) {
      return false;
    }

    await closeMenus();
    safeClick(moreButton);
    const deleteMenuItem = await waitForElement(() => findMenuItem(TEXT.deleteMenu), 2500);
    if (!deleteMenuItem) {
      await closeMenus();
      return false;
    }

    safeClick(deleteMenuItem);
    const confirmButton = await waitForElement(() => findDialogButton(TEXT.deleteConfirm, "button[data-testid='confirmationSheetConfirm']"), 2500);
    if (!confirmButton) {
      await closeMenus();
      return false;
    }

    safeClick(confirmButton);
    await sleep(800);
    return true;
  }

  async function undoRepost(article) {
    const repostButton = findActiveRepostButton(article);
    if (!repostButton) {
      return false;
    }

    await closeMenus();
    safeClick(repostButton);
    const undoMenuItem = await waitForElement(() => findMenuItem(TEXT.undoRepostMenu), 2500);
    if (undoMenuItem) {
      safeClick(undoMenuItem);
      await sleep(800);
      return true;
    }

    const confirmButton = await waitForElement(() => findDialogButton(TEXT.undoRepostMenu), 1200);
    if (confirmButton) {
      safeClick(confirmButton);
      await sleep(800);
      return true;
    }

    await closeMenus();
    return false;
  }

  async function unlikeArticle(article) {
    const unlikeButton = findUnlikeButton(article);
    if (!unlikeButton) {
      return false;
    }

    safeClick(unlikeButton);
    await sleep(500);
    return true;
  }

  function isLikedArticle(article) {
    return Boolean(findUnlikeButton(article));
  }

  function findUnlikeButton(article) {
    return article.querySelector('[data-testid="unlike"]') || findButtonByText(article, TEXT.liked);
  }

  function findRepostButton(article) {
    return article.querySelector('[data-testid="unretweet"]') || findButtonByText(article, TEXT.reposted) || findButtonByText(article, TEXT.repostButton);
  }

  function findActiveRepostButton(article) {
    return article.querySelector('[data-testid="unretweet"]') || findButtonByText(article, TEXT.reposted);
  }

  function findMoreButton(article) {
    return article.querySelector('[data-testid="caret"]') || findButtonByText(article, TEXT.more);
  }

  function findMenuItem(labels) {
    const menuItems = Array.from(document.querySelectorAll('[role="menuitem"], [data-testid="Dropdown"] [role="button"], div[role="button"]'));
    return menuItems.find((item) => includesAny(textOf(item), labels));
  }

  function hasOpenMenu() {
    return Boolean(document.querySelector('[role="menu"], [data-testid="Dropdown"]'));
  }

  function findDialogButton(labels, preferredSelector) {
    if (preferredSelector) {
      const preferred = document.querySelector(preferredSelector);
      if (preferred && includesAny(textOf(preferred), labels)) {
        return preferred;
      }
    }

    const dialog = document.querySelector('[role="dialog"]') || document.body;
    const buttons = Array.from(dialog.querySelectorAll('[role="button"], button'));
    return buttons.find((button) => includesAny(textOf(button), labels));
  }

  function findButtonByText(root, labels) {
    const buttons = Array.from(root.querySelectorAll('[role="button"], button'));
    return buttons.find((button) => includesAny(textOf(button), labels));
  }

  function includesAny(value, labels) {
    const normalized = normalizeText(value);
    return labels.some((label) => normalized.includes(normalizeText(label)));
  }

  function normalizeText(value) {
    return String(value || "").replace(/\s+/g, " ").trim().toLowerCase();
  }

  function textOf(element) {
    if (!element) {
      return "";
    }
    return [element.innerText, element.textContent, element.getAttribute?.("aria-label"), element.getAttribute?.("title")].filter(Boolean).join(" ");
  }

  function safeClick(element) {
    element.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, cancelable: true, view: window }));
    element.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, view: window }));
    element.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true, view: window }));
    element.click();
  }

  async function closeMenus() {
    for (let index = 0; index < 3 && hasOpenMenu(); index += 1) {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
      await sleep(120);
    }

    if (hasOpenMenu()) {
      document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, view: window, clientX: 4, clientY: 4 }));
      document.body.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true, view: window, clientX: 4, clientY: 4 }));
      document.body.click();
      await sleep(120);
    }
  }

  function scrollIntoView(element) {
    element.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  function isProcessed(key, type) {
    return runtime.processedKeys.has(`${type}:${key}`);
  }

  function markProcessed(article, key, type) {
    runtime.processedKeys.add(`${type}:${key}`);
    article.dataset.xCleanerProcessed = "true";
  }

  function isScanned(key) {
    return runtime.scannedKeys.has(key);
  }

  function markScanned(article, key) {
    runtime.scannedKeys.add(key);
    runtime.stats.scanned += 1;
    article.dataset.xCleanerScanned = "true";
  }

  function showPageNotice(message, variant = "done") {
    const existing = document.querySelector("#x-cleaner-page-notice");
    if (existing) {
      existing.remove();
    }

    const notice = document.createElement("div");
    notice.id = "x-cleaner-page-notice";
    notice.setAttribute("role", "status");
    notice.textContent = message;

    const isStopped = variant === "stopped";
    Object.assign(notice.style, {
      position: "fixed",
      right: "18px",
      bottom: "18px",
      zIndex: "2147483647",
      maxWidth: "360px",
      padding: "12px 14px",
      borderRadius: "12px",
      color: isStopped ? "#991b1b" : "#14532d",
      background: isStopped ? "#fee2e2" : "#dcfce7",
      boxShadow: "0 12px 30px rgba(15, 23, 42, 0.18)",
      fontSize: "14px",
      fontWeight: "700",
      lineHeight: "1.45"
    });

    document.documentElement.appendChild(notice);
    setTimeout(() => notice.remove(), 8000);
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function waitForElement(getter, timeoutMs) {
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
      const element = getter();
      if (element) {
        return element;
      }
      await sleep(100);
    }
    return null;
  }

  function logText(key, payload) {
    const messages = TEXT.logs[runtime.config.language] || TEXT.logs.zh;
    const value = messages[key];
    return typeof value === "function" ? value(payload) : value;
  }

  function notify(status, log, stats) {
    chrome.runtime.sendMessage({
      type: "X_CLEANER_STATUS",
      status,
      log,
      stats
    }).catch(() => undefined);
  }
})();
