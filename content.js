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
        progress: ({ tweets, reposts, replies, likes, skipped }) => `进度：推文 ${tweets}，转推 ${reposts}，回复 ${replies}，喜欢 ${likes}，跳过 ${skipped}。`,
        error: (message) => `任务异常停止：${message}`
      },
      en: {
        start: "Cleaning started.",
        alreadyRunning: "A cleaning task is already running.",
        stopped: "Stop command received.",
        done: "Cleaning finished.",
        stoppedDone: "Cleaning stopped.",
        noTargets: "No cleanable items found for several rounds. Finishing soon.",
        progress: ({ tweets, reposts, replies, likes, skipped }) => `Progress: tweets ${tweets}, reposts ${reposts}, replies ${replies}, likes ${likes}, skipped ${skipped}.`,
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
    maxActions: 50,
    delayMs: 1200
  };

  const runtime = {
    running: false,
    stopRequested: false,
    config: { ...DEFAULT_CONFIG },
    stats: createStats(),
    processedKeys: new Set()
  };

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

    notify("running", logText("start"), runtime.stats);

    try {
      await runLoop();
      const done = !runtime.stopRequested;
      runtime.running = false;
      notify(done ? "done" : "stopped", logText(done ? "done" : "stoppedDone"), runtime.stats);
    } catch (error) {
      runtime.running = false;
      notify("stopped", logText("error", error.message), runtime.stats);
    }
  }

  function createStats() {
    return {
      tweets: 0,
      reposts: 0,
      replies: 0,
      likes: 0,
      skipped: 0
    };
  }

  function normalizeConfig(config = {}) {
    return {
      cleanTweets: Boolean(config.cleanTweets),
      cleanReposts: Boolean(config.cleanReposts),
      cleanReplies: Boolean(config.cleanReplies),
      cleanLikes: Boolean(config.cleanLikes),
      language: config.language === "en" ? "en" : "zh",
      maxActions: clamp(Number(config.maxActions), 1, 500),
      delayMs: clamp(Number(config.delayMs), 500, 10000)
    };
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
        idleRounds += 1;
        if (idleRounds >= 5) {
          notify("running", `${logText("noTargets")} ${getScanSummary()}`, runtime.stats);
          break;
        }
        window.scrollBy({ top: Math.round(window.innerHeight * 0.85), behavior: "smooth" });
        await sleep(runtime.config.delayMs);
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
    }
  }

  function totalActions() {
    return runtime.stats.tweets + runtime.stats.reposts + runtime.stats.replies + runtime.stats.likes;
  }

  function getScanSummary() {
    const enabledTypes = [];
    if (runtime.config.cleanTweets) enabledTypes.push(runtime.config.language === "en" ? "tweets" : "推文");
    if (runtime.config.cleanReposts) enabledTypes.push(runtime.config.language === "en" ? "reposts" : "转推");
    if (runtime.config.cleanReplies) enabledTypes.push(runtime.config.language === "en" ? "replies" : "回复");
    if (runtime.config.cleanLikes) enabledTypes.push(runtime.config.language === "en" ? "likes" : "喜欢");
    const articleCount = getArticles().length;
    return runtime.config.language === "en"
      ? `Scanned ${articleCount} articles. Enabled: ${enabledTypes.join(", ") || "none"}.`
      : `本轮扫描到 ${articleCount} 条。已启用：${enabledTypes.join("、") || "无"}。`;
  }

  function findNextTarget() {
    const articles = getArticles();

    for (const article of articles) {
      const key = getArticleKey(article);
      if (isProcessed(key, "repost") && isProcessed(key, "tweet") && isProcessed(key, "reply") && isProcessed(key, "like")) {
        continue;
      }

      const meta = getArticleMeta(article);

      if (runtime.config.cleanReposts && meta.isRepost && !isProcessed(key, "repost")) {
        return { type: "repost", article, key };
      }

      if (runtime.config.cleanLikes && meta.isLiked && !isProcessed(key, "like")) {
        return { type: "like", article, key };
      }

      if (runtime.config.cleanReplies && meta.isReplyCandidate && !isProcessed(key, "reply")) {
        return { type: "reply", article, key };
      }

      if (runtime.config.cleanTweets && meta.isTweetCandidate && !isProcessed(key, "tweet")) {
        return { type: "tweet", article, key };
      }
    }

    return null;
  }

  function getArticleKey(article) {
    const link = article.querySelector('a[href*="/status/"]');
    if (link?.href) {
      return link.href;
    }
    return textOf(article).slice(0, 240);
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

    return {
      isRepost,
      isLiked: Boolean(findUnlikeButton(article)),
      isReplyCandidate: hasMore && !isRepost && isReply,
      isTweetCandidate: hasMore && !isRepost && !isReply
    };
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

    safeClick(moreButton);
    const deleteMenuItem = await waitForElement(() => findMenuItem(TEXT.deleteMenu), 2500);
    if (!deleteMenuItem) {
      closeMenus();
      return false;
    }

    safeClick(deleteMenuItem);
    const confirmButton = await waitForElement(() => findDialogButton(TEXT.deleteConfirm, "button[data-testid='confirmationSheetConfirm']"), 2500);
    if (!confirmButton) {
      closeMenus();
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

    closeMenus();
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

  function closeMenus() {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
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
