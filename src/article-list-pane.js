// SPDX-License-Identifier: GPL-3.0-only
(() => {
  "use strict";
  const articleList = globalThis.HikikomoriNoteArticleList;
  const owned = "data-hikikomori-note-owned";
  const minimumWidth = 220;
  const gap = 16;

  function create(doc, win, platform, noteUi) {
    const documentId = win.crypto.randomUUID();
    let pageUrl = win.location.href;
    const navigation = win.performance.getEntriesByType("navigation")[0];
    let arrival = {
      kind: navigation?.type === "navigate" ? "link" : "history", from: doc.referrer,
      time: win.performance.timeOrigin, documentId
    };
    let article = articleList.articleUrl(pageUrl);
    let requested = false, snapshot, pane, scroll, revision = 0;
    let editPending = false;

    function clear() {
      if (pane && !pane.hidden) scroll = pane.querySelector("ul").scrollTop;
      pane?.remove();
      pane = undefined;
    }
    function reset() {
      revision++;
      clear();
      snapshot = undefined;
      requested = false;
    }
    function transition(url, history) {
      if (url === pageUrl && !history) return;
      const from = pageUrl;
      pageUrl = url;
      article = articleList.articleUrl(url);
      arrival = { kind: history ? "history" : "spa", from, time: Date.now(), documentId };
      reset();
    }
    function stage(link, settings, url) {
      const time = Date.now();
      if (!articleList.articleUrl(link.href) || !articleList.sourceType(url) || link.closest("[" + owned + "]")) return;
      const candidate = noteUi.captureArticleList(link, settings, url);
      if (candidate) void platform.articleList("stage-article-list", { ...candidate, pageUrl: url, time, documentId }).catch(() => {});
    }
    async function edit(button, status) {
      if (editPending) return;
      editPending = true;
      button.disabled = true;
      status.textContent = "";
      const editingPage = pageUrl;
      try {
        const nativeUrl = await platform.articleList("open-article-list-magazine", { pageUrl });
        if (nativeUrl && pageUrl === editingPage && snapshot?.sourceUrl === nativeUrl && button.isConnected) {
          const link = doc.createElement("a");
          link.setAttribute(owned, "");
          link.hidden = true;
          link.href = nativeUrl;
          link.target = "_blank";
          link.rel = "noopener";
          button.after(link);
          link.click();
          link.remove();
        }
      } catch { status.textContent = "マガジンを開けませんでした。"; }
      finally { editPending = false; button.disabled = false; }
    }
    function render(width) {
      const aside = doc.createElement("aside");
      aside.setAttribute(owned, "");
      aside.setAttribute("aria-label", "遷移元の記事一覧");
      aside.className = "hikikomori-note-article-list";
      aside.style.width = width;
      const actions = doc.createElement("div");
      actions.className = "hikikomori-note-article-list-actions";
      const back = doc.createElement("a");
      back.href = snapshot.sourceUrl;
      back.textContent = "遷移元に戻る";
      actions.append(back);
      if (snapshot.sourceHasMagazineEditLink) {
        const editButton = doc.createElement("button"), status = doc.createElement("span");
        editButton.type = "button";
        editButton.textContent = "マガジン編集";
        status.setAttribute("role", "status");
        editButton.onclick = () => { void edit(editButton, status); };
        actions.append(editButton, status);
      }
      const heading = doc.createElement("h2");
      heading.textContent = [snapshot.sourceTitle, snapshot.articles.length + "件"].filter(Boolean).join("　");
      const list = doc.createElement("ul");
      const oneAuthor = snapshot.articles.every(item => item.userName === snapshot.articles[0].userName);
      for (const item of snapshot.articles) {
        const row = doc.createElement("li"), link = doc.createElement("a");
        link.href = item.url;
        if (item.articleId === article.articleId) link.setAttribute("aria-current", "page");
        if (item.thumbnailUrl) {
          const img = doc.createElement("img");
          img.alt = "";
          img.loading = "lazy";
          img.decoding = "async";
          img.referrerPolicy = "no-referrer";
          img.src = item.thumbnailUrl;
          link.append(img);
        }
        const text = doc.createElement("span"), title = doc.createElement("span");
        title.textContent = item.title;
        title.title = item.title;
        text.append(title);
        if (!oneAuthor) {
          const author = doc.createElement("small");
          author.textContent = item.authorName || "@" + item.userName;
          text.append(author);
        }
        link.append(text);
        row.append(link);
        list.append(row);
      }
      aside.append(actions, heading, list);
      doc.body.append(aside);
      if (scroll) list.scrollTop = scroll;
      const current = list.querySelector('[aria-current="page"]');
      if (current) {
        const itemBox = current.getBoundingClientRect(), listBox = list.getBoundingClientRect();
        if (itemBox.top < listBox.top || itemBox.bottom > listBox.bottom) list.scrollTop += itemBox.top - listBox.top;
      }
      return aside;
    }
    function layout(body) {
      const right = body.getBoundingClientRect().right;
      const width = Math.floor(Math.min(300, doc.documentElement.clientWidth - right - gap * 2));
      if (width < minimumWidth) {
        if (pane && !pane.hidden) {
          scroll = pane.querySelector("ul").scrollTop;
          pane.hidden = true;
        }
        return;
      }
      const size = width + "px";
      if (!pane?.isConnected) pane = render(size);
      if (pane.style.width !== size) pane.style.width = size;
      if (pane.hidden) {
        pane.hidden = false;
        pane.querySelector("ul").scrollTop = scroll ?? 0;
      }
    }
    function read(current, mayRetry) {
      void platform.articleList("read-article-list", { pageUrl, arrival }).then(result => {
        if (current !== revision || win.location.href !== pageUrl) return;
        const next = result?.snapshot;
        // 先に本文側の要求が着いた場合に備え、対応一覧を起点とする場合だけ一度読み直す。
        if (mayRetry && (!result || result.retry) && arrival.kind !== "history" && articleList.sourceType(arrival.from)) {
          win.setTimeout(() => { if (current === revision && win.location.href === pageUrl) read(current, false); }, 150);
          return;
        }
        snapshot = next;
        const body = noteUi.currentArticleBody(article.articleId);
        if (snapshot && body) layout(body);
      }).catch(() => {});
    }
    function update(enabled, url, history = false) {
      transition(url, history);
      if (!enabled) { if (requested || pane) reset(); return; }
      if (!article) return;
      const body = noteUi.currentArticleBody(article.articleId);
      if (!body) { clear(); return; }
      if (snapshot) layout(body);
      if (requested) return;
      requested = true;
      read(revision, true);
    }
    return { stage, update, stop: reset, suspend: reset };
  }
  globalThis.HikikomoriNoteArticleListPane = Object.freeze({ create });
})();
