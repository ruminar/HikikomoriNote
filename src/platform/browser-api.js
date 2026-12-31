// SPDX-License-Identifier: GPL-3.0-only
/* 拡張APIの差分はこのファイル内に閉じ込める。 */
(() => {
  "use strict";
  const api = globalThis.browser ?? globalThis.chrome;
  const key = globalThis.HikikomoriNote.settingsKey;
  const articleListDisplayKey = "articleListDisplay";
  function isNoteSender(sender) {
    if (sender?.id !== api.runtime.id || sender.frameId !== 0 || !Number.isInteger(sender.tab?.id)) return false;
    try { return new URL(sender.url).origin === "https://note.com"; }
    catch { return false; }
  }
  async function request(type, patch) {
    let result;
    try { result = await api.runtime.sendMessage({ type, patch }); }
    catch { throw Object.assign(new Error("保存結果を確認できません。状態を再確認してください。操作は自動再送しません。"), { code: "UNCONFIRMED" }); }
    if (!result?.ok) throw Object.assign(new Error(result?.error ?? "拡張の背景処理に接続できません。状態を再確認してください。"), { code: result?.code ?? "UNCONFIRMED" });
    return result.settings;
  }
  globalThis.HikikomoriNotePlatform = Object.freeze({
    isAvailable: () => Boolean(api?.runtime?.id),
    async load() {
      const result = await api.storage.local.get(key);
      return result[key];
    },
    homeUrl: () => api.runtime.getURL("home.html"),
    goBackUnrestricted: () => globalThis.history.back(),
    async goBack() {
      try {
        const navigation = globalThis.navigation;
        if (navigation?.canGoBack !== true || typeof navigation.back !== "function") return false;
        const result = navigation.back();
        // back()が返す完了結果まで確認し、history.backへの代替は行わない。
        result.committed?.catch(() => {});
        if (typeof result.finished?.then !== "function") return false;
        await result.finished;
        return true;
      } catch { return false; }
    },
    getState: () => request("get-state"),
    save: patch => request("save-settings", patch),
    importSettings: patch => request("import-settings", patch),
    articleList: (type, patch) => request(type, patch),
    loadArticleListDisplay: async () => (await api.storage.local.get(articleListDisplayKey))[articleListDisplayKey],
    saveArticleListDisplay: mode => api.storage.local.set({ [articleListDisplayKey]: mode }),
    onArticleListMagazineEditor(listener) {
      const onMessage = (message, sender) => {
        if (sender?.id === api.runtime.id && message?.type === "article-list-magazine-editor") listener();
      };
      api.runtime.onMessage.addListener(onMessage);
      return () => api.runtime.onMessage.removeListener(onMessage);
    },
    author: operation => request("author-operation", operation),
    currentAuthor: (operation, source) => request("current-author-operation", { operation, source, pageUrl: globalThis.location.href }),
    addCurrentArticle: (groupId, articleId, url, title, position) => request("add-current-article", { groupId, articleId, url, title, position, pageUrl: globalThis.location.href }),
    addCurrentUser: (groupId, userId, displayName, position) => request("add-current-user", { groupId, userId, displayName, position, pageUrl: globalThis.location.href }),
    addSearchedUser: (groupId, selectionRevision, userId, displayName, position) => request("add-searched-user", { groupId, selectionRevision, userId, displayName, position, pageUrl: globalThis.location.href }),
    completeFavoriteUserName: (userId, displayName, pageUrl) => request("complete-favorite-user-name", { userId, displayName, pageUrl }),
    addCurrentMagazine: (groupId, userId, magazineId, displayName, position) => request("add-current-magazine", { groupId, userId, magazineId, displayName, position, pageUrl: globalThis.location.href }),
    addCurrentMembership: (groupId, userId, displayName, position) => request("add-current-membership", { groupId, userId, displayName, position, pageUrl: globalThis.location.href }),
    tag: operation => request("tag-operation", operation),
    bulkAddTags: (groupId, tags, pageUrl, position) => request("bulk-add-tags", { groupId, tags, ...(pageUrl ? { pageUrl } : {}), ...(position === undefined ? {} : { position }) }),
    addCurrentTag: (groupId, selectionRevision, position) => request("add-current-tag", { groupId, selectionRevision, position, pageUrl: globalThis.location.href }),
    selectGroup: groupId => request("select-tag-group", { groupId, pageUrl: globalThis.location.href }),
    // SPA遷移直後に古いメニューを操作しても、ドラッグ開始元のURLで現在タブを検証する。
    menuFavoriteDrop: (operation, selectionRevision, pageUrl = globalThis.location.href) => request("menu-favorite-drop", { operation, selectionRevision, pageUrl }),
    subscribe(listener) {
      const onChange = (changes, area) => {
        if (area === "local" && Object.hasOwn(changes, key)) listener(changes[key].newValue);
      };
      api.storage.onChanged.addListener(onChange);
      return () => api.storage.onChanged.removeListener(onChange);
    }
  });
  // このポートは背景処理（Service Worker / Firefox Event Page）だけで使用する。
  globalThis.HikikomoriNoteBackgroundPlatform = Object.freeze({
    load: async () => (await api.storage.local.get(key))[key],
    store: settings => api.storage.local.set({ [key]: settings }),
    setRules: rules => api.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [1, 2, 3, 4], addRules: rules }),
    onMessage: listener => api.runtime.onMessage.addListener(listener),
    onInstalled: listener => api.runtime.onInstalled.addListener(listener),
    onStartup: listener => api.runtime.onStartup.addListener(listener),
    onAction: listener => api.action.onClicked.addListener(listener),
    onArticleListTabRemoved(listener) {
      api.tabs.onRemoved.addListener(listener);
      api.tabs.onReplaced?.addListener((addedId, removedId) => listener(removedId));
    },
    getArticleList: keys => api.storage.session.get(keys),
    setArticleList: (key, value) => api.storage.session.set({ [key]: value }),
    removeArticleList: keys => api.storage.session.remove(keys),
    async articleListTab(sender) {
      if (!isNoteSender(sender)) return null;
      try {
        const tab = await api.tabs.get(sender.tab.id);
        return new URL(tab.url).origin === "https://note.com" ? tab : null;
      } catch { return null; }
    },
    async openArticleListMagazine(tab, url, prepareEditor) {
      const sameMagazine = candidate => {
        if (candidate.incognito !== tab.incognito || candidate.cookieStoreId !== tab.cookieStoreId ||
            (candidate.pendingUrl && candidate.pendingUrl !== candidate.url)) return false;
        try {
          const address = new URL(candidate.url);
          const target = new URL(url);
          return address.origin === target.origin && address.pathname.replace(/\/$/, "") === target.pathname.replace(/\/$/, "") &&
            address.search === target.search && address.hash === target.hash;
        } catch { return false; }
      };
      const tabs = await api.tabs.query({ windowId: tab.windowId, url: "https://note.com/*" });
      const existing = tabs.find(sameMagazine);
      if (existing) {
        const latest = await api.tabs.get(existing.id).catch(() => null);
        if (latest?.windowId === tab.windowId && sameMagazine(latest)) {
          await prepareEditor(latest.id).catch(() => {});
          await api.tabs.update(latest.id, { active: true });
          void api.tabs.sendMessage(latest.id, { type: "article-list-magazine-editor" }, { frameId: 0 }).catch(() => {});
          return null;
        }
      }
      // コンテナを直接指定するための cookies 権限は求めず、Firefox の通常リンクで開く。
      if (tab.cookieStoreId?.startsWith("firefox-container-")) return url;
      const created = await api.tabs.create({ url: "about:blank", index: tab.index + 1, windowId: tab.windowId, openerTabId: tab.id });
      await prepareEditor(created.id).catch(() => {});
      await api.tabs.update(created.id, { url });
      return null;
    },
    openHome: (activationFailed = false) => api.tabs.create({
      url: api.runtime.getURL("home.html") + (activationFailed ? "#activation-failed" : "")
    }),
    isNoteSender,
    async currentMembershipPage(sender, pageUrl) {
      if (!isNoteSender(sender)) return null;
      try {
        const tab = await api.tabs.get(sender.tab.id), current = new URL(tab.url);
        if (current.origin !== "https://note.com" || new URL(pageUrl).href !== current.href ||
            (tab.pendingUrl && new URL(tab.pendingUrl).href !== current.href)) return null;
        return globalThis.HikikomoriNote.membershipPage(current.href);
      } catch { return null; }
    },
    async currentArticlePage(sender, pageUrl) {
      if (!isNoteSender(sender)) return null;
      try {
        const tab = await api.tabs.get(sender.tab.id), current = new URL(tab.url);
        if (new URL(pageUrl).href !== current.href || (tab.pendingUrl && new URL(tab.pendingUrl).href !== current.href)) return null;
        return globalThis.HikikomoriNote.articleAddress(current.href);
      } catch { return null; }
    },
    async currentMagazinePage(sender, pageUrl) {
      if (!isNoteSender(sender)) return null;
      try {
        const tab = await api.tabs.get(sender.tab.id), current = new URL(tab.url);
        if (current.origin !== "https://note.com" || new URL(pageUrl).href !== current.href ||
            (tab.pendingUrl && new URL(tab.pendingUrl).href !== current.href)) return null;
        const page = globalThis.HikikomoriNote.pageKind(current.href);
        return page?.type === "magazine" ? page : null;
      } catch { return null; }
    },
    async currentAuthorPage(sender, pageUrl) {
      if (!isNoteSender(sender)) return null;
      try {
        const tab = await api.tabs.get(sender.tab.id), current = new URL(tab.url);
        if (current.origin !== "https://note.com" || new URL(pageUrl).href !== current.href ||
            (tab.pendingUrl && new URL(tab.pendingUrl).href !== current.href)) return null;
        const core = globalThis.HikikomoriNote;
        if (core.isArticle(current.href)) return { type: "article", user: core.authorId(current.pathname.split("/")[1]) };
        const page = core.pageKind(current.href);
        return page?.type === "profile" ? { type: "profile", user: core.authorId(page.user) } : null;
      } catch { return null; }
    },
    async currentMenuPage(sender, pageUrl) {
      if (!isNoteSender(sender)) return null;
      try {
        // sender.urlはSPA遷移後の表示URLと異なる場合がある。ホスト権限で現在のタブを確認する。
        const tab = await api.tabs.get(sender.tab.id);
        const current = new URL(tab.url);
        if (current.origin !== "https://note.com" || new URL(pageUrl).href !== current.href) return null;
        if (tab.pendingUrl && new URL(tab.pendingUrl).href !== current.href) return null;
        const page = globalThis.HikikomoriNote.pageKind(current.href);
        return globalThis.HikikomoriNote.hasFavoriteMenu(current.href) ? page : null;
      } catch { return null; }
    },
    isHomeSender: sender => sender?.id === api.runtime.id &&
      sender.url?.split(/[?#]/)[0] === api.runtime.getURL("home.html")
  });
})();
