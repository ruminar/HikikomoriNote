// SPDX-License-Identifier: GPL-3.0-only
/* ホームと、利用者が無効化したダッシュボードへの導線を扱う。 */
(() => {
  "use strict";
  const core = globalThis.HikikomoriNote;
  const platform = globalThis.HikikomoriNotePlatform;
  const userBlock = globalThis.HikikomoriNoteUserBlock?.create(document, window, platform);
  function readView(value) {
    const state = core.readSettings(value);
    if (value?.tagWarning) state.tagWarning = value.tagWarning;
    if (value?.groupSelectionInvalid) state.groupSelectionInvalid = true;
    if (value?.authorWarning) state.authorWarning = value.authorWarning;
    return state;
  }
  const noteUi = globalThis.HikikomoriNoteUi?.create(document, window, {
    settingsUrl: () => homeDestination(),
    authorSearchDestination,
    stopPaidSearch,
    carryModifiedArticleList: (link, event) => articlePane?.carryModifiedLink(link, event),
    loadArticleAdjacent: (url, signal) => globalThis.HikikomoriNoteArticles.adjacent(url, fetch,
      signal ? AbortSignal.any([signal, AbortSignal.timeout(10000)]) : AbortSignal.timeout(10000)),
    copyArticle: (article, publishedAt) => navigator.clipboard.writeText(globalThis.HikikomoriNoteArticles.copyText(article, publishedAt)),
    async bulkAddTags(groupId, tags, pageUrl, position) {
      const before = revision, result = await platform.bulkAddTags(groupId, tags, pageUrl, position);
      if (!stopped && revision === before) { settings = readView(result); checkHome(); }
      return { ...settings, bulkTagReport: result.bulkTagReport };
    },
    async refreshTagDiscovery() {
      const value = await platform.load();
      if (!stopped) { settings = readView(value); checkHome(); }
      return settings;
    },
    async addCurrentArticle(groupId, articleId, url, title, position) {
      const before = revision;
      const value = await platform.addCurrentArticle(groupId, articleId, url, title, position);
      if (!stopped && revision === before) { settings = readView(value); checkHome(); }
    },
    async addCurrentMembership(groupId, userId, displayName, position) {
      const before = revision;
      const value = await platform.addCurrentMembership(groupId, userId, displayName, position);
      if (!stopped && revision === before) { settings = readView(value); checkHome(); }
    },
    async addCurrentMagazine(groupId, userId, magazineId, displayName, position) {
      const before = revision;
      const value = await platform.addCurrentMagazine(groupId, userId, magazineId, displayName, position);
      if (!stopped && revision === before) { settings = readView(value); checkHome(); }
    },
    async addCurrentUser(groupId, userId, displayName, position) {
      const before = revision;
      const value = await platform.addCurrentUser(groupId, userId, displayName, position);
      if (!stopped && revision === before) { settings = readView(value); checkHome(); }
    },
    async addSearchedUser(groupId, selectionRevision, userId, displayName, position) {
      const before = revision;
      const value = await platform.addSearchedUser(groupId, selectionRevision, userId, displayName, position);
      if (!stopped && revision === before) { settings = readView(value); checkHome(); }
    },
    async completeFavoriteUserName(userId, displayName, pageUrl) {
      const before = revision, value = await platform.completeFavoriteUserName(userId, displayName, pageUrl);
      if (!stopped && revision === before) { settings = readView(value); checkHome(); }
    },
    async setAuthor(operation, source) {
      const before = revision;
      const value = await platform.currentAuthor(operation, source);
      if (!stopped && revision === before) { settings = readView(value); checkHome(); }
    },
    async addCurrentTag(groupId, selectionRevision, position) {
      const before = revision;
      const value = await platform.addCurrentTag(groupId, selectionRevision, position);
      if (!stopped && revision === before) { settings = readView(value); checkHome(); }
    },
    async selectGroup(groupId) {
      const before = revision;
      const value = await platform.selectGroup(groupId);
      if (!stopped && revision === before) { settings = readView(value); checkHome(); }
    },
    async menuFavoriteDrop(operation, selectionRevision, pageUrl) {
      const before = revision;
      const value = await platform.menuFavoriteDrop(operation, selectionRevision, pageUrl);
      if (!stopped && revision === before) { settings = readView(value); checkHome(); }
    },
    async refresh() {
      const before = revision;
      const value = await platform.load();
      if (!stopped && revision === before) { settings = readView(value); checkHome(); }
    }
  });
  const articlePane = globalThis.HikikomoriNoteArticleListPane?.create(document, window, platform, noteUi);
  let settings;
  let revision = 0;
  let stopped = false;
  let unsubscribe;
  let interval;
  let observer;
  let scheduled = false;
  let noteSyncPending = false;
  let syncedUrl;
  let leavingSearchUrl;
  let blockedPage = false;
  let logoBackPending = false;
  async function logoBack() {
    if (logoBackPending) return;
    logoBackPending = true;
    try {
      await platform.goBack();
    } catch {
      // 戻れない・API利用不可・失敗時は現在のページにとどまる。
    } finally { logoBackPending = false; }
  }
  const hiddenLinks = new Set();
  const dashboardMarker = "data-hikikomori-note-dashboard-hidden";
  function restoreLinks() {
    for (const anchor of hiddenLinks) anchor.removeAttribute(dashboardMarker);
    hiddenLinks.clear();
  }
  function syncDashboardLinks() {
    if (!enabled()) { restoreLinks(); return; }
    const hide = settings.dashboardDisabled === true;
    for (const anchor of hiddenLinks) {
      if (!hide || !anchor.isConnected || !core.isDashboard(anchor.href)) {
        anchor.removeAttribute(dashboardMarker);
        hiddenLinks.delete(anchor);
      }
    }
    if (!hide) return;
    for (const anchor of document.querySelectorAll("a[href]")) {
      if (core.isDashboard(anchor.href) && !hiddenLinks.has(anchor)) {
        anchor.setAttribute(dashboardMarker, "");
        hiddenLinks.add(anchor);
      }
    }
  }
  function stop() {
    stopped = true;
    clearInterval(interval);
    observer?.disconnect();
    restoreLinks();
    userBlock?.stop();
    noteUi?.stop();
    articlePane?.stop();
    try { unsubscribe?.(); } catch { /* 拡張の再読み込み */ }
    document.removeEventListener("click", onClick, true);
    for (const type of ["auxclick", "keydown", "contextmenu"]) document.removeEventListener(type, onBlockAction, true);
    window.removeEventListener("popstate", checkHome);
    window.removeEventListener("pageshow", checkHome);
    window.removeEventListener("pagehide", suspendArticleList);
    window.removeEventListener("resize", checkHome);
    window.navigation?.removeEventListener("navigate", onNavigate);
    window.navigation?.removeEventListener("currententrychange", checkHome);
  }
  function enabled() {
    if (stopped) return false;
    try { if (!platform.isAvailable()) { stop(); return false; } }
    catch { stop(); return false; }
    return settings?.enabled === true;
  }
  function homeDestination() {
    const page = core.pageKind(location.href);
    if (core.usesTags(settings) && core.membershipPage(location.href)) return platform.homeUrl() + "#tags";
    const tags = core.usesTags(settings) && (core.isArticle(location.href) || core.hasFavoriteMenu(location.href) || page?.type === "magazine");
    return platform.homeUrl() + (page?.type === "profile" ? "#authors" : tags ? "#tags" : core.modeOf(settings) === "social" ? "#settings" : "");
  }
  function authorSearchDestination(url, value = settings) {
    const author = core.hiddenAuthorSearch(url, value);
    if (!author) return null;
    const notice = new URL("author-search.html", platform.homeUrl());
    notice.hash = author.userId;
    return notice.href;
  }
  function paidSearchNotice(url, reason) {
    const query = new URL(url).searchParams, params = new URLSearchParams({ search: reason });
    for (const key of ["q", "sort", "mode"]) {
      if (query.has(key)) params.set(key, query.get(key));
    }
    const notice = new URL("author-search.html", platform.homeUrl());
    notice.hash = params.toString();
    return notice.href;
  }
  function restrictedSearchDestination(url) {
    if (settings?.enabled && settings.hidePaidArticles && core.articleSearchContext(url) === "note_for_sale") {
      return paidSearchNotice(url, "paid-only");
    }
    return authorSearchDestination(url);
  }
  function stopPaidSearch(url) {
    if (url !== location.href || !settings?.enabled || !settings.hidePaidArticles ||
        core.articleSearchContext(url) !== "note") return false;
    leavingSearchUrl = url;
    location.replace(paidSearchNotice(url, "all-hidden"));
    return true;
  }
  function suspendArticleList() { articlePane?.suspend(); }
  function checkHome(event) {
    if (leavingSearchUrl === location.href) return;
    leavingSearchUrl = undefined;
    if (enabled()) {
      const destination = restrictedSearchDestination(location.href);
      if (destination) {
        leavingSearchUrl = location.href;
        location.replace(destination);
        return;
      }
      if (core.shouldRedirect(location.href, settings)) location.replace(platform.homeUrl());
    }
    if (stopped) return;
    if (!settings) { noteUi?.prepareSidebar?.(location.href); return; }
    syncedUrl = location.href;
    const restricted = userBlock?.update(settings, syncedUrl);
    articlePane?.update(settings.enabled && !restricted, syncedUrl,
      event?.type === "popstate" || event?.navigationType === "traverse" || event?.persisted === true);
    if (restricted) {
      if (!blockedPage) noteUi?.update({ ...settings, enabled: false }, syncedUrl);
    } else {
      noteUi?.update(settings, syncedUrl);
      userBlock?.flush();
    }
    blockedPage = restricted;
  }
  function scheduleSync(records) {
    if (stopped) return;
    const blockChanged = userBlock?.observe(records ?? []);
    const own = node => {
      const element = node.nodeType === 1 ? node : node.parentElement;
      return Boolean(element?.closest?.("[data-hikikomori-note-owned]"));
    };
    const ownOnly = records?.length && records.every(record => own(record.target) ||
        (record.type === "childList" && [...record.addedNodes, ...record.removedNodes].length &&
          [...record.addedNodes, ...record.removedNodes].every(own)));
    if (ownOnly && !blockChanged) return;
    if (!ownOnly) {
      noteUi?.invalidatePaidCards?.();
      noteSyncPending = true;
    }
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (stopped) return;
      const syncNote = noteSyncPending || syncedUrl !== location.href;
      noteSyncPending = false;
      if (syncNote) {
        syncDashboardLinks();
        checkHome();
      } else {
        // 拡張の追加リンクも処理するが、拡張自身のDOM更新で既存UIを再描画しない。
        userBlock?.flush();
      }
    });
  }
  function onBlockAction(event) {
    return !stopped && userBlock?.intercept(event);
  }
  function onClick(event) {
    if (onBlockAction(event) || !enabled() || event.defaultPrevented || event.button !== 0 ||
        event.metaKey || event.altKey) return;
    const anchor = event.composedPath().find(node => node?.tagName === "A");
    if (!anchor || anchor.hasAttribute("download")) return;
    articlePane?.followLinkCard(anchor, event);
    if (event.ctrlKey || event.shiftKey) {
      if (event.isTrusted && (!anchor.target || ["_self", "_blank"].includes(anchor.target))) articlePane?.stage(anchor, settings, location.href, event);
      return;
    }
    if (anchor.target && anchor.target !== "_self") return;
    if (core.usesLogoBack(settings) && event.isTrusted === true && event.cancelable === true && core.isHome(anchor.href) &&
        globalThis.HikikomoriNoteUi?.isOfficialHeaderLogo(anchor, location.href)) {
      event.preventDefault(); event.stopImmediatePropagation();
      void logoBack();
      return;
    }
    // クリック時の委譲処理なので、SPAで後から追加された公式タブにも対応する。
    const articleTabUrl = core.usesFollowing(settings) && anchor.getAttribute?.("data-id") === "NavigationItem" &&
      anchor.textContent?.trim() === "記事" ? core.articleSearchTabUrl(location.href, anchor.href) : null;
    const searchDestination = restrictedSearchDestination(articleTabUrl || anchor.href) || articleTabUrl;
    if (searchDestination) {
      event.preventDefault(); event.stopImmediatePropagation(); location.assign(searchDestination); return;
    }
    if (!core.shouldRedirect(anchor.href, settings)) {
      if (event.isTrusted) articlePane?.stage(anchor, settings, location.href, event);
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    location.assign(homeDestination());
  }
  function onNavigate(event) {
    if (!enabled() || !event.cancelable) return;
    const destination = restrictedSearchDestination(event.destination.url);
    if (!destination && !core.shouldRedirect(event.destination.url, settings)) return;
    event.preventDefault();
    location.assign(destination || homeDestination());
  }
  async function start() {
    try {
      document.addEventListener("click", onClick, true);
      for (const type of ["auxclick", "keydown", "contextmenu"]) document.addEventListener(type, onBlockAction, true);
      window.addEventListener("popstate", checkHome);
      window.addEventListener("pageshow", checkHome);
      window.addEventListener("pagehide", suspendArticleList);
      window.addEventListener("resize", checkHome);
      window.navigation?.addEventListener("navigate", onNavigate);
      window.navigation?.addEventListener("currententrychange", checkHome);
      observer = new MutationObserver(scheduleSync);
      observer.observe(document, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ["href", "src", "alt", "class", "id", "data-name", "data-creator-key", "data-comment-id", "data-link-type", "hidden", "style", "aria-hidden", "data-header-state", "aria-label", "aria-pressed", "data-id", "role", "type", "tabindex", "onclick", "contenteditable"] });
      noteUi?.prepareSidebar?.(location.href);
      unsubscribe = platform.subscribe(value => {
        if (stopped) return;
        revision++;
        settings = core.readSettings(value);
        syncDashboardLinks();
        checkHome();
      });
      const before = revision;
      const stored = await platform.load();
      if (stopped) return;
      if (revision === before) settings = core.readSettings(stored);
      syncDashboardLinks();
      checkHome();
      interval = setInterval(checkHome, 250);
    } catch (error) { stop(); console.warn("ひきこもりnote：ホーム導線の切替を停止しました。", error); }
  }
  void start();
})();
