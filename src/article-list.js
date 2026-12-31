// SPDX-License-Identifier: GPL-3.0-only
(() => {
  "use strict";
  const core = globalThis.HikikomoriNote;
  const lifetime = 30000;
  const prefix = "article-list:";
  const handoffId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
  const handoffParameter = "hikikomori-note-article-list";
  const linkCardParameter = handoffParameter + "-link";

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
    if (/^\/notes\/?$/.test(url.pathname)) return "own-notes";
    const kind = core.pageKind(url.href)?.type;
    if (kind === "following") return "timeline";
    if (kind === "profile" && /^\/\w+\/magazines\/?$/.test(url.pathname)) return "creator-magazines";
    if (kind === "profile" && /^\/\w+(?:\/(?:all|likes|archives)(?:\/[^/]+)*)?\/?$/.test(url.pathname)) return "creator";
    if (kind === "search") return core.articleSearchContext(url.href) ? "search" : null;
    if (kind === "magazine" || kind === "tag") return kind;
    return core.isHome(url.href) ? "home" : null;
  }
  function isMagazineSource(type) { return type === "magazine" || type === "creator-magazines"; }
  function usesSameTabHandoff(type) { return isMagazineSource(type) || type === "own-notes"; }
  function articleUrl(value) {
    if (!noteUrl(value)) return null;
    try {
      const { articleId, url } = globalThis.HikikomoriNoteArticles.adjacentPage(value);
      return { articleId, url, userName: core.authorId(new URL(url).pathname.split("/")[1]) };
    } catch { return null; }
  }
  function magazineDestination(value, id, parameter = handoffParameter) {
    const url = noteUrl(value);
    if (!url || !handoffId.test(id)) return value;
    const hash = url.hash.slice(1);
    url.hash = (hash ? hash + "&" : "") + parameter + "=" + id;
    return url.href;
  }
  function magazineHandoff(value, expected = handoffParameter) {
    const url = noteUrl(value);
    if (!url) return null;
    const hash = url.hash.slice(1);
    const last = hash.lastIndexOf("&") + 1;
    const [parameter, id] = hash.slice(last).split("=");
    if (parameter !== expected || !handoffId.test(id)) return null;
    url.hash = last ? hash.slice(0, last - 1) : "";
    return { id, url: url.href };
  }
  const linkCardDestination = (value, id) => magazineDestination(value, id, linkCardParameter);
  const linkCardHandoff = value => magazineHandoff(value, linkCardParameter);
  function thumbnail(value) {
    if (typeof value !== "string" || value.length > 4096) return "";
    try {
      const url = new URL(value);
      return url.origin === "https://assets.st-note.com" && !url.username && !url.password ? url.href : "";
    } catch { return ""; }
  }
  function accountMarker(value) {
    if (typeof value !== "string") return null;
    try {
      const url = new URL(value, "https://assets.st-note.com");
      return url.origin === "https://assets.st-note.com" && !url.username && !url.password &&
        /^\/production\/uploads\/images\/\d+\/profile_[\w-]+\.(?:png|jpe?g|webp|gif|avif)$/i.test(url.pathname) ? url.pathname : null;
    } catch { return null; }
  }
  const label = (value, length) => typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, length) : "";

  function readSnapshot(value, fromStorage = false) {
    if (value?.schemaVersion !== 1 || !Array.isArray(value.articles) || !value.articles.length) return null;
    const sourceUrl = noteUrl(value.sourceUrl)?.href;
    const kind = sourceType(sourceUrl);
    if (!kind || kind !== value.sourceType) return null;
    // 非公開用のトークンを含む可能性があるマガジンURLは保存しない。
    if (kind === "magazine" && /[?#]/.test(sourceUrl)) return null;
    const account = accountMarker(value.magazineAccount);
    if (value.magazineAccount && (!isMagazineSource(kind) || !account)) return null;
    const likeAccount = accountMarker(value.likeAccount);
    const linkedArticle = fromStorage && account && articleUrl(value.linkedArticle)?.url;
    const magazineKey = kind === "magazine" ? core.pageKind(sourceUrl).magazineId : null;
    const articles = [], seen = new Set();
    for (const item of value.articles) {
      const article = articleUrl(item?.url), title = label(item?.title, 1000);
      if (!article || item.articleId !== article.articleId || !title || seen.has(article.articleId)) return null;
      if (magazineKey && new URL(article.url).searchParams.get("magazine_key") !== magazineKey) return null;
      seen.add(article.articleId);
      articles.push({
        ...article, title, authorName: label(item.authorName, 200), thumbnailUrl: thumbnail(item.thumbnailUrl),
        ...(likeAccount && typeof item.liked === "boolean" && { liked: item.liked })
      });
    }
    return {
      schemaVersion: 1, sourceUrl, sourceType: kind, sourceTitle: label(value.sourceTitle, 200),
      sourceHasMagazineEditLink: kind === "magazine" && value.sourceHasMagazineEditLink === true,
      ...(account && { magazineAccount: account }), ...(likeAccount && { likeAccount }),
      ...(linkedArticle && { linkedArticle }), articles
    };
  }
  function hasMagazineAccess(snapshot, page, account) {
    if (!snapshot?.magazineAccount) return true;
    if (account !== snapshot.magazineAccount) return false;
    if (page.url === snapshot.linkedArticle) return true;
    if (snapshot.sourceType === "creator-magazines") return snapshot.articles.some(item => item.url === page.url);
    const key = core.pageKind(snapshot.sourceUrl).magazineId;
    return new URL(page.url).searchParams.get("magazine_key") === key;
  }

  function readSourceSnapshot(patch, pageUrl, target) {
    const snapshot = readSnapshot(patch.snapshot);
    if (!snapshot || snapshot.sourceUrl !== pageUrl || !snapshot.articles.some(article => article.url === target) ||
        (isMagazineSource(snapshot.sourceType) && patch.publicMagazine !== true && !snapshot.magazineAccount)) return null;
    return snapshot;
  }

  function matchesArrival(candidate, page, arrival, pageUrl) {
    if (!candidate || candidate.target !== page?.url || !Number.isFinite(arrival?.time) ||
        arrival.time < candidate.time || arrival.time - candidate.time > lifetime) return false;
    if (candidate.handoff) {
      // content script が起こす Firefox の文書遷移では document.referrer が空になることがある。
      return arrival.kind === "link" && arrival.documentId !== candidate.documentId &&
        magazineHandoff(pageUrl)?.id === candidate.handoff;
    }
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
    const linksKey = prefix + "link-cards";
    function useLinkCards(operation) {
      return enqueue(linksKey, async () => {
        const saved = (await port.getArticleList([linksKey]))[linksKey] ?? [];
        const entries = saved.filter(entry => Date.now() - entry.time <= lifetime);
        const result = operation(entries);
        if (entries.length !== saved.length || entries.some((entry, index) => entry !== saved[index])) {
          if (entries.length) await port.setArticleList(linksKey, entries.slice(-8));
          else await port.removeArticleList([linksKey]);
        }
        return result;
      });
    }
    port.onArticleListTabRemoved(tabId => {
      void enqueue(tabId, () => port.removeArticleList(["snapshot", "pending", "editor"].map(suffix => key(tabId, suffix)))).catch(() => {});
      void useLinkCards(entries => {
        for (let i = entries.length - 1; i >= 0; i--) if (entries[i].tabId === tabId) entries.splice(i, 1);
      }).catch(() => {});
    });
    async function handle(tabId, sender, type, patch) {
      const pageUrl = noteUrl(patch?.pageUrl)?.href;
      if (!pageUrl) return null;
      const pendingKey = key(tabId, "pending"), snapshotKey = key(tabId, "snapshot");
      const tab = await port.articleListTab(sender);
      if (!tab) return null;
      if (type === "take-article-list-magazine-editor") {
        if (tab.url !== pageUrl || sourceType(pageUrl) !== "magazine") return null;
        const editorKey = key(tabId, "editor");
        const intent = (await port.getArticleList([editorKey]))[editorKey];
        if (!intent) return null;
        await port.removeArticleList([editorKey]);
        return Date.now() - intent.time <= lifetime && intent.url === pageUrl ? intent.time + lifetime : null;
      }
      if (type === "stage-article-list") {
        const target = articleUrl(patch.target)?.url;
        const source = sourceType(pageUrl);
        if (!source || !target || (tab.url !== pageUrl && articleUrl(tab.url)?.url !== target) ||
            typeof patch.documentId !== "string" || !Number.isFinite(patch.time) || Math.abs(Date.now() - patch.time) > lifetime) return null;
        const snapshot = readSourceSnapshot(patch, pageUrl, target);
        if (!snapshot) return null;
        const handoff = usesSameTabHandoff(source) && handoffId.test(patch.handoff) ? patch.handoff : null;
        const previous = (await port.getArticleList([pendingKey]))[pendingKey];
        if (!previous || previous.time <= patch.time) {
          await port.setArticleList(pendingKey, { source: pageUrl, target, documentId: patch.documentId, time: patch.time, handoff, snapshot });
          return true;
        }
        return false;
      }
      const page = articleUrl(pageUrl);
      if (type === "stage-article-list-link-card") {
        const target = articleUrl(patch.target)?.url;
        if (tab.url !== pageUrl || !target || !handoffId.test(patch.handoff)) return false;
        const account = accountMarker(patch.account);
        let snapshot;
        if (page) {
          snapshot = readSnapshot((await port.getArticleList([snapshotKey]))[snapshotKey], true);
          if (!snapshot || !hasMagazineAccess(snapshot, page, account)) return false;
        } else {
          snapshot = readSourceSnapshot(patch, pageUrl, target);
          if (!snapshot || (snapshot.magazineAccount && snapshot.magazineAccount !== account)) return false;
        }
        return useLinkCards(entries => {
          entries.push({
            id: patch.handoff, target, time: Date.now(), tabId,
            incognito: tab.incognito, cookieStoreId: tab.cookieStoreId, snapshot
          });
          return true;
        });
      }
      const updatingLike = type === "update-article-list-like";
      // スキの直後に別の記事を開いても、送信元の記事URLを照合する。
      if (!page || (tab.url !== pageUrl && !(updatingLike && sender.url === pageUrl))) return null;
      const values = await port.getArticleList([snapshotKey, pendingKey]);
      const stored = values[snapshotKey];
      let snapshot = readSnapshot(stored, true);
      if (stored && !snapshot) await port.removeArticleList([snapshotKey]);
      const account = patch.account === "guest" ? "guest" : accountMarker(patch.account);
      if (snapshot?.magazineAccount && account && account !== snapshot.magazineAccount) {
        if (updatingLike) return false;
        await port.removeArticleList([snapshotKey]);
        snapshot = null;
      }
      if (updatingLike) {
        if (!account || account === "guest" || typeof patch.liked !== "boolean" || snapshot?.sourceUrl !== patch.sourceUrl ||
            !hasMagazineAccess(snapshot, page, account)) return false;
        const item = snapshot?.articles.find(article => article.articleId === page.articleId);
        if (!item) return false;
        if (snapshot.likeAccount !== account) {
          for (const article of snapshot.articles) delete article.liked;
          snapshot.likeAccount = account;
        }
        if (item.liked !== patch.liked) {
          item.liked = patch.liked;
          await port.setArticleList(snapshotKey, snapshot);
        }
        return true;
      }
      if (type === "open-article-list-magazine") {
        if (!snapshot?.sourceHasMagazineEditLink || !hasMagazineAccess(snapshot, page, account)) return null;
        return port.openArticleListMagazine(tab, snapshot.sourceUrl, async targetTab => {
          await port.setArticleList(key(targetTab, "editor"), { url: snapshot.sourceUrl, time: Date.now() });
        });
      }
      const handoff = patch.arrival?.kind === "link" && linkCardHandoff(pageUrl);
      if (handoff) {
        const transfer = await useLinkCards(entries => {
          const index = entries.findIndex(entry => entry.id === handoff.id && entry.target === page.url &&
            entry.tabId !== tabId && entry.incognito === tab.incognito && entry.cookieStoreId === tab.cookieStoreId);
          if (index < 0) return null;
          const candidate = readSnapshot(entries[index].snapshot, true);
          if (candidate?.magazineAccount && !account) return { waitForAccount: true };
          entries.splice(index, 1);
          if (!candidate || (candidate.magazineAccount && candidate.magazineAccount !== account)) return { rejected: true };
          if (candidate.magazineAccount) candidate.linkedArticle = page.url;
          return { snapshot: candidate };
        });
        if (transfer?.waitForAccount) return { snapshot: null, waitForAccount: true };
        if (transfer?.snapshot) {
          try {
            await port.setArticleList(snapshotKey, transfer.snapshot);
            return { snapshot: transfer.snapshot };
          } catch { return { snapshot: null }; }
        }
        if (transfer?.rejected) return { snapshot: null };
      }
      const pending = values[pendingKey];
      const consumed = pending && (Date.now() - pending.time > lifetime || pending.time <= patch.arrival?.time || patch.arrival?.kind === "history");
      if (consumed) {
        const confirmed = matchesArrival(pending, page, patch.arrival, pageUrl) ? readSnapshot(pending.snapshot) : null;
        // ヘッダーが後から表示される場合は、本人を照合できるまで候補のまま待つ。
        if (confirmed?.magazineAccount && !account) return { snapshot: null, waitForAccount: true };
        await port.removeArticleList([pendingKey]);
        if (confirmed && hasMagazineAccess(confirmed, page, account)) {
          try {
            await port.setArticleList(snapshotKey, confirmed);
            snapshot = confirmed;
          } catch { /* 容量不足でも確定済み一覧と本文への遷移を維持する。 */ }
        }
      }
      return {
        snapshot: hasMagazineAccess(snapshot, page, account) ? snapshot : null,
        waitForAccount: Boolean(snapshot?.magazineAccount && !account), retry: !consumed
      };
    }
    return (message, sender) => enqueue(sender.tab.id, () => handle(sender.tab.id, sender, message.type, message.patch));
  }

  globalThis.HikikomoriNoteArticleList = Object.freeze({
    sourceType, isMagazineSource, usesSameTabHandoff, articleUrl, thumbnail, accountMarker, magazineDestination, magazineHandoff,
    linkCardDestination, linkCardHandoff, createStore
  });
})();
