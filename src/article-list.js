// SPDX-License-Identifier: GPL-3.0-only
(() => {
  "use strict";
  const core = globalThis.HikikomoriNote;
  const lifetime = 30000;
  const prefix = "article-list:";

  function noteUrl(value) {
    if (typeof value !== "string" || value.length > 8192) return null;
    try {
      const url = new URL(value);
      return url.origin === "https://note.com" && !url.username && !url.password ? url : null;
    } catch { return null; }
  }
  function sourceType(value) {
    const url = noteUrl(value);
    if (!url) return null;
    const kind = core.pageKind(url.href)?.type;
    if (kind === "following") return "timeline";
    if (kind === "profile" && /^\/\w+(?:\/(?:all|likes|archives)(?:\/[^/]+)*)?\/?$/.test(url.pathname)) return "creator";
    if (kind === "search") return core.articleSearchContext(url.href) ? "search" : null;
    if (kind === "magazine" || kind === "tag") return kind;
    return core.isHome(url.href) ? "home" : null;
  }
  function articleUrl(value) {
    if (!noteUrl(value)) return null;
    try {
      const { articleId, url } = globalThis.HikikomoriNoteArticles.adjacentPage(value);
      return { articleId, url, userName: core.authorId(new URL(url).pathname.split("/")[1]) };
    } catch { return null; }
  }
  function thumbnail(value) {
    if (typeof value !== "string" || value.length > 4096) return "";
    try {
      const url = new URL(value);
      return url.origin === "https://assets.st-note.com" && !url.username && !url.password ? url.href : "";
    } catch { return ""; }
  }
  const label = (value, length) => typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, length) : "";

  function readSnapshot(value) {
    if (value?.schemaVersion !== 1 || !Array.isArray(value.articles) || !value.articles.length) return null;
    const sourceUrl = noteUrl(value.sourceUrl)?.href;
    const kind = sourceType(sourceUrl);
    if (!kind || kind !== value.sourceType) return null;
    // 非公開用のトークンを含む可能性があるマガジンURLは保存しない。
    if (kind === "magazine" && /[?#]/.test(sourceUrl)) return null;
    const articles = [], seen = new Set();
    for (const item of value.articles) {
      const article = articleUrl(item?.url), title = label(item?.title, 1000);
      if (!article || item.articleId !== article.articleId || !title || seen.has(article.articleId)) return null;
      seen.add(article.articleId);
      articles.push({ ...article, title, authorName: label(item.authorName, 200), thumbnailUrl: thumbnail(item.thumbnailUrl) });
    }
    return {
      schemaVersion: 1, sourceUrl, sourceType: kind, sourceTitle: label(value.sourceTitle, 200),
      sourceHasMagazineEditLink: kind === "magazine" && value.sourceHasMagazineEditLink === true, articles
    };
  }

  function matchesArrival(candidate, page, arrival) {
    if (!candidate || candidate.target !== page?.url || !Number.isFinite(arrival?.time) ||
        arrival.time < candidate.time || arrival.time - candidate.time > lifetime) return false;
    if (arrival.kind === "spa") return arrival.documentId === candidate.documentId && arrival.from === candidate.source;
    if (arrival.kind !== "link" || arrival.documentId === candidate.documentId) return false;
    const source = noteUrl(candidate.source), referrer = noteUrl(arrival.from);
    // リファラーからはフラグメントが除かれる。
    return referrer && source.origin + source.pathname + source.search === referrer.href;
  }

  function createStore(port) {
    const queues = new Map();
    function enqueue(tabId, operation) {
      const next = (queues.get(tabId) ?? Promise.resolve()).catch(() => {}).then(operation);
      queues.set(tabId, next);
      return next.finally(() => { if (queues.get(tabId) === next) queues.delete(tabId); });
    }
    const key = (tabId, suffix) => prefix + tabId + ":" + suffix;
    port.onArticleListTabRemoved(tabId => {
      void enqueue(tabId, () => port.removeArticleList([key(tabId, "snapshot"), key(tabId, "pending")])).catch(() => {});
    });
    async function handle(tabId, sender, type, patch) {
      const pageUrl = noteUrl(patch?.pageUrl)?.href;
      if (!pageUrl) return null;
      const pendingKey = key(tabId, "pending"), snapshotKey = key(tabId, "snapshot");
      const tab = await port.articleListTab(sender);
      if (!tab) return null;
      if (type === "stage-article-list") {
        const target = articleUrl(patch.target)?.url;
        const source = sourceType(pageUrl);
        if (!source || !target || (tab.url !== pageUrl && articleUrl(tab.url)?.url !== target) ||
            typeof patch.documentId !== "string" || !Number.isFinite(patch.time) || Math.abs(Date.now() - patch.time) > lifetime) return null;
        const snapshot = readSnapshot(patch.snapshot);
        if (!snapshot || snapshot.sourceUrl !== pageUrl || !snapshot.articles.some(article => article.url === target) ||
            (source === "magazine" && patch.publicMagazine !== true)) return null;
        const previous = (await port.getArticleList([pendingKey]))[pendingKey];
        if (!previous || previous.time <= patch.time) {
          await port.setArticleList(pendingKey, { source: pageUrl, target, documentId: patch.documentId, time: patch.time, snapshot });
        }
        return null;
      }
      const page = articleUrl(pageUrl);
      if (!page || tab.url !== pageUrl) return null;
      const values = await port.getArticleList([snapshotKey, pendingKey]);
      const stored = values[snapshotKey];
      let snapshot = readSnapshot(stored);
      if (stored && !snapshot) await port.removeArticleList([snapshotKey]);
      if (type === "open-article-list-magazine") {
        return snapshot?.sourceHasMagazineEditLink ? port.openArticleListMagazine(tab, snapshot.sourceUrl) : null;
      }
      const pending = values[pendingKey];
      const consumed = pending && (Date.now() - pending.time > lifetime || pending.time <= patch.arrival?.time || patch.arrival?.kind === "history");
      if (consumed) {
        await port.removeArticleList([pendingKey]);
        if (matchesArrival(pending, page, patch.arrival)) {
          const confirmed = readSnapshot(pending.snapshot);
          if (confirmed) {
            try {
              await port.setArticleList(snapshotKey, confirmed);
              snapshot = confirmed;
            } catch { /* 容量不足でも確定済み一覧と本文への遷移を維持する。 */ }
          }
        }
      }
      return { snapshot, retry: !consumed };
    }
    return (message, sender) => enqueue(sender.tab.id, () => handle(sender.tab.id, sender, message.type, message.patch));
  }

  globalThis.HikikomoriNoteArticleList = Object.freeze({ sourceType, articleUrl, thumbnail, createStore });
})();
