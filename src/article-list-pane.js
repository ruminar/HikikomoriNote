// SPDX-License-Identifier: GPL-3.0-only
(() => {
  "use strict";
  const articleList = globalThis.HikikomoriNoteArticleList;
  const owned = "data-hikikomori-note-owned";
  const minimumWidth = 220;
  const maximumWidth = 320;
  const gap = 16;
  const magazineSaveWait = 500;
  const displayModes = ["list", "actions", "button"];
  const displayAction = {
    list: "記事一覧を折りたたむ", actions: "操作ボタンを折りたたむ", button: "記事一覧を開く"
  };

  function create(doc, win, platform, noteUi) {
    const documentId = win.crypto.randomUUID();
    let pageUrl = win.location.href;
    const navigation = win.performance.getEntriesByType("navigation")[0];
    let arrival = {
      kind: navigation?.type === "navigate" ? "link" : "history", from: doc.referrer,
      time: Date.now(), documentId
    };
    let article = articleList.articleUrl(pageUrl);
    let requested = false, snapshot, pane, scroll, revision = 0;
    let displayMode = "list";
    let editPending = false;
    let account, watchAccount = false;
    let currentItem, viewedLikeAccount;
    let likeButtons = new Map();
    const likeMarks = new Map();
    const cardFrames = new Map();
    let checkedEditorUrl, editorDeadline = 0, active = false;
    let navigationRevision = 0;
    const unsubscribeEditor = platform.onArticleListMagazineEditor?.(() => {
      if (!active) return;
      checkedEditorUrl = undefined;
      checkMagazineEditor();
    });

    function rememberScroll() {
      if (pane && !pane.hidden && displayMode === "list") scroll = pane.querySelector("ul").scrollTop;
    }
    function clear() {
      rememberScroll();
      pane?.remove();
      pane = undefined;
      likeMarks.clear();
      for (const detach of cardFrames.values()) detach();
      cardFrames.clear();
    }
    function reset() {
      revision++;
      clear();
      snapshot = undefined;
      currentItem = undefined;
      viewedLikeAccount = undefined;
      likeButtons.clear();
      requested = false;
      watchAccount = false;
    }
    function transition(url, history) {
      if (url === pageUrl && !history) return;
      const from = pageUrl;
      pageUrl = url;
      article = articleList.articleUrl(url);
      arrival = { kind: history ? "history" : "spa", from, time: Date.now(), documentId };
      reset();
      checkedEditorUrl = undefined;
      editorDeadline = 0;
    }
    function stage(link, settings, url, event) {
      const click = ++navigationRevision;
      const time = Date.now();
      const source = articleList.sourceType(url), destination = link.href;
      if (!articleList.articleUrl(destination) || !source || link.closest("[" + owned + "]")) return;
      const candidate = noteUi.captureArticleList(link, settings, url);
      if (!candidate) return;
      if (event?.ctrlKey || event?.shiftKey) {
        carryListToNewTab(link, event, candidate, url);
        return;
      }
      const handoff = articleList.usesSameTabHandoff(source) && event?.cancelable ? win.crypto.randomUUID() : null;
      const saving = platform.articleList("stage-article-list", { ...candidate, pageUrl: url, time, documentId, handoff });
      if (!handoff) {
        void saving.catch(() => {});
        return;
      }
      // 文書ごと移動する一覧では、送信元が消える前に候補を受け渡す。
      event.preventDefault();
      event.stopImmediatePropagation();
      let finished = false;
      const navigate = saved => {
        if (finished) return;
        finished = true;
        if (click === navigationRevision && win.location.href === url) {
          win.location.assign(saved ? articleList.magazineDestination(destination, handoff) : destination);
        }
      };
      const timeout = win.setTimeout(() => navigate(false), magazineSaveWait);
      void saving.catch(() => false).then(saved => {
        win.clearTimeout(timeout);
        navigate(saved === true);
      });
    }
    function carryListToNewTab(link, event, candidate, sourceUrl = pageUrl) {
      const sourceList = candidate?.snapshot ?? snapshot;
      if (!sourceList || (!candidate && !article) || !event.isTrusted || event.defaultPrevented || event.button !== 0 ||
          event.altKey || event.metaKey || link.hasAttribute("download")) return;
      const target = link.href;
      if (!articleList.articleUrl(target)) return;
      const handoff = win.crypto.randomUUID(), original = link.getAttribute("href");
      const marked = articleList.linkCardDestination(target, handoff);
      const account = sourceList.magazineAccount ? noteUi.articleLikeAccount() : null;
      if (sourceList.magazineAccount && account !== sourceList.magazineAccount) return;
      // hrefだけを一時的に変え、ブラウザー標準のタブ・ウィンドウ操作をそのまま使う。
      void platform.articleList("stage-article-list-link-card", { ...candidate, pageUrl: sourceUrl, target, handoff, account }).catch(() => {});
      link.setAttribute("href", marked);
      win.setTimeout(() => { if (link.getAttribute("href") === marked) link.setAttribute("href", original); }, 0);
    }
    function carryLinkCard(link, event) {
      const target = link.getAttribute("target") || link.ownerDocument.querySelector("base[target]")?.getAttribute("target");
      if ((!event.ctrlKey || event.shiftKey) && target?.toLowerCase() === "_blank") carryListToNewTab(link, event);
    }
    function carryModifiedLink(link, event) {
      if (event.ctrlKey || event.shiftKey) carryListToNewTab(link, event);
    }
    function followLinkCard(link, event) {
      if (!snapshot || !article) return;
      const body = noteUi.currentArticleBody(article.articleId), card = link.closest("figure[embedded-service]");
      if (!card || !body?.contains(card) || link.closest("figcaption, [" + owned + "]") ||
          !["note", "external-article"].includes(card.getAttribute("embedded-service"))) return;
      carryLinkCard(link, event);
    }
    function watchLinkCards(body) {
      for (const [frame, detach] of cardFrames) {
        if (body.contains(frame)) continue;
        detach();
        cardFrames.delete(frame);
      }
      for (const frame of body.querySelectorAll('iframe[class~="note-embed"]')) {
        if (cardFrames.has(frame) || !frame.closest('figure[embedded-service="note"]')) continue;
        let child;
        const click = event => {
          const link = event.composedPath().find(node => node?.tagName === "A");
          if (link?.classList.contains("p-noteEmbed__link") && body.contains(frame) &&
              new URL(child.URL).pathname === "/embed/notes/" + articleList.articleUrl(link.href)?.articleId) carryLinkCard(link, event);
        };
        const connect = () => {
          child?.removeEventListener("click", click, true);
          child = undefined;
          try {
            const embedded = frame.contentDocument;
            if (!embedded) return;
            const url = new URL(embedded.URL);
            if (url.origin !== "https://note.com" || !/^\/embed\/notes\/n[a-zA-Z0-9]+$/.test(url.pathname)) return;
            child = embedded;
            child.addEventListener("click", click, true);
          } catch { /* 未読込または別オリジンの埋め込みは通常のリンク操作を使う。 */ }
        };
        cardFrames.set(frame, () => {
          frame.removeEventListener("load", connect);
          child?.removeEventListener("click", click, true);
        });
        frame.addEventListener("load", connect);
        connect();
      }
    }
    function clearHandoff() {
      const handoff = articleList.magazineHandoff(pageUrl) ?? articleList.linkCardHandoff(pageUrl);
      if (!handoff) return;
      const previous = pageUrl;
      pageUrl = handoff.url;
      try { win.history.replaceState(win.history.state, "", pageUrl); }
      catch { pageUrl = previous; }
    }
    async function edit(button, status) {
      if (editPending) return;
      editPending = true;
      button.disabled = true;
      status.textContent = "";
      const editingPage = pageUrl;
      try {
        const nativeUrl = await platform.articleList("open-article-list-magazine", {
          pageUrl, account: snapshot?.magazineAccount ? noteUi.magazineAccount() : null
        });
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
    function paintLike(item) {
      const mark = likeMarks.get(item.articleId);
      if (!mark) return;
      const liked = viewedLikeAccount && snapshot.likeAccount === viewedLikeAccount ? item.liked : undefined;
      if (liked === undefined) {
        mark.textContent = "";
        mark.removeAttribute("data-liked");
        mark.removeAttribute("role");
        mark.removeAttribute("aria-label");
        mark.removeAttribute("title");
      } else {
        const label = liked ? "スキ済み" : "未スキ";
        mark.textContent = liked ? "♥" : "♡";
        mark.setAttribute("data-liked", String(liked));
        mark.setAttribute("role", "img");
        mark.setAttribute("aria-label", label);
        mark.title = label;
      }
    }
    function syncLike(body) {
      const profile = noteUi.articleLikeAccount();
      if (profile !== viewedLikeAccount) {
        viewedLikeAccount = profile;
        likeButtons.clear();
        for (const item of snapshot.articles) paintLike(item);
      }
      if (!profile || !currentItem) return;
      const buttons = noteUi.currentArticleLikeButtons(body);
      const states = new Map(buttons.map(button => [button, button.getAttribute("aria-pressed") === "true"]));
      const changed = [...states].find(([button, liked]) => likeButtons.has(button) && likeButtons.get(button) !== liked);
      // 追従バーの表示や差し替えだけで、本文側で観測済みのスキ状態を戻さない。
      const hasPreviousButton = buttons.some(button => likeButtons.has(button));
      const liked = changed ? changed[1] : hasPreviousButton ? undefined : states.values().next().value;
      likeButtons = states;
      if (typeof liked !== "boolean") return;
      if (snapshot.likeAccount !== profile) {
        for (const item of snapshot.articles) delete item.liked;
        snapshot.likeAccount = profile;
      }
      if (currentItem.liked === liked) return;
      currentItem.liked = liked;
      paintLike(currentItem);
      void platform.articleList("update-article-list-like", {
        pageUrl, sourceUrl: snapshot.sourceUrl, account: profile, liked
      }).catch(() => {});
    }
    function render(width, host) {
      const aside = doc.createElement("aside");
      aside.setAttribute(owned, "");
      aside.setAttribute("aria-label", "遷移元の記事一覧");
      aside.className = "hikikomori-note-article-list";
      aside.style.width = width;
      const actions = doc.createElement("div");
      actions.className = "hikikomori-note-article-list-actions";
      const toolbar = doc.createElement("div"), toggle = doc.createElement("button");
      toolbar.className = "hikikomori-note-article-list-toolbar";
      toggle.className = "hikikomori-note-article-list-toggle";
      toggle.type = "button";
      toggle.textContent = "・";
      toggle.setAttribute("aria-controls", "hikikomori-note-article-list-items");
      toolbar.append(actions, toggle);
      const back = doc.createElement("a");
      back.href = snapshot.sourceUrl;
      back.textContent = "遷移元に戻る";
      actions.append(back);
      if (snapshot.sourceHasMagazineEditLink) {
        const editButton = doc.createElement("button"), status = doc.createElement("span");
        editButton.type = "button";
        editButton.textContent = "並び替え・削除";
        status.setAttribute("role", "status");
        editButton.onclick = () => { void edit(editButton, status); };
        actions.append(editButton, status);
      }
      const heading = doc.createElement("h2");
      heading.textContent = [snapshot.sourceTitle, snapshot.articles.length + "件"].filter(Boolean).join("　");
      const list = doc.createElement("ul");
      list.id = "hikikomori-note-article-list-items";
      const oneAuthor = snapshot.articles.every(item => item.userName === snapshot.articles[0].userName);
      for (const item of snapshot.articles) {
        const row = doc.createElement("li"), link = doc.createElement("a");
        link.href = item.url;
        link.onclick = event => carryModifiedLink(link, event);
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
        title.className = "hikikomori-note-article-list-title";
        title.textContent = item.title;
        title.title = item.title;
        const likeRow = doc.createElement("span"), heart = doc.createElement("span");
        likeRow.className = "hikikomori-note-article-list-like-row";
        heart.className = "hikikomori-note-article-list-like";
        if (oneAuthor) {
          likeRow.append(title);
        } else {
          const author = doc.createElement("small");
          author.textContent = item.authorName || "@" + item.userName;
          text.append(title);
          likeRow.append(author);
        }
        likeRow.append(heart);
        text.append(likeRow);
        likeMarks.set(item.articleId, heart);
        paintLike(item);
        link.append(text);
        row.append(link);
        list.append(row);
      }
      let hasShownList = false;
      function restoreList() {
        list.scrollTop = scroll ?? 0;
        if (hasShownList) return;
        hasShownList = true;
        const current = list.querySelector('[aria-current="page"]');
        if (current) {
          const itemBox = current.getBoundingClientRect(), listBox = list.getBoundingClientRect();
          if (itemBox.top < listBox.top || itemBox.bottom > listBox.bottom) list.scrollTop += itemBox.top - listBox.top;
        }
      }
      function display() {
        const showList = displayMode === "list";
        actions.hidden = displayMode === "button";
        heading.hidden = list.hidden = !showList;
        aside.setAttribute("data-display", displayMode);
        toggle.setAttribute("aria-expanded", String(showList));
        toggle.setAttribute("aria-label", displayAction[displayMode]);
        toggle.title = displayAction[displayMode];
      }
      toggle.onclick = () => {
        const body = article && noteUi.currentArticleBody(article.articleId);
        if (!body || pane !== aside) return;
        rememberScroll();
        displayMode = displayModes[(displayModes.indexOf(displayMode) + 1) % displayModes.length];
        void platform.saveArticleListDisplay?.(displayMode).catch(() => {});
        display();
        layout(body);
        if (displayMode === "list" && !aside.hidden) restoreList();
      };
      aside.append(toolbar, heading, list);
      display();
      host.append(aside);
      if (displayMode === "list") restoreList();
      return aside;
    }
    function layout(body) {
      const right = body.getBoundingClientRect().right;
      const width = Math.floor(Math.min(maximumWidth, doc.documentElement.clientWidth - right - gap * 2));
      if (width < minimumWidth) {
        if (pane && !pane.hidden) {
          rememberScroll();
          pane.hidden = true;
        }
        return;
      }
      const size = displayMode === "button" ? "max-content" : width + "px";
      if (!pane?.isConnected) {
        // 公式ヘッダーのポップアップと同じ重なり順の中に配置する。
        const host = body.closest('main[id="main-content"]')?.parentElement ?? doc.body;
        pane = render(size, host);
      }
      if (pane.style.width !== size) pane.style.width = size;
      if (pane.hidden) {
        pane.hidden = false;
        if (displayMode === "list") pane.querySelector("ul").scrollTop = scroll ?? 0;
      }
    }
    function read(current, retries) {
      account = noteUi.magazineAccount();
      const loadingDisplay = platform.loadArticleListDisplay?.().catch(() => undefined);
      const loadingList = platform.articleList("read-article-list", { pageUrl, arrival, account });
      void Promise.all([loadingList, loadingDisplay]).then(([result, savedDisplay]) => {
        if (current !== revision || win.location.href !== pageUrl) return;
        const next = result?.snapshot;
        // 先に本文側の要求が着いた場合に備え、対応一覧を起点とする場合だけ一度読み直す。
        if (retries > 0 && (!result || result.retry) && arrival.kind !== "history" &&
            (articleList.sourceType(arrival.from) || articleList.magazineHandoff(pageUrl) || articleList.linkCardHandoff(pageUrl))) {
          win.setTimeout(() => { if (current === revision && win.location.href === pageUrl) read(current, retries - 1); }, 150);
          return;
        }
        watchAccount = Boolean(next?.magazineAccount || result?.waitForAccount);
        if (next?.magazineAccount && noteUi.magazineAccount() !== next.magazineAccount) {
          requested = false;
          return;
        }
        if (!result?.waitForAccount) clearHandoff();
        if (displayModes.includes(savedDisplay)) displayMode = savedDisplay;
        snapshot = next;
        currentItem = next?.articles.find(item => item.articleId === article.articleId);
        const body = noteUi.currentArticleBody(article.articleId);
        if (snapshot && body) {
          watchLinkCards(body);
          syncLike(body);
          layout(body);
        }
      }).catch(() => {});
    }
    function checkMagazineEditor() {
      if (articleList.sourceType(pageUrl) !== "magazine") return;
      if (editorDeadline > Date.now() && noteUi.openMagazineEditor(pageUrl)) editorDeadline = 0;
      if (checkedEditorUrl === pageUrl) return;
      checkedEditorUrl = pageUrl;
      const current = revision;
      void platform.articleList("take-article-list-magazine-editor", { pageUrl }).then(expires => {
        if (!expires || current !== revision || !active || win.location.href !== pageUrl) return;
        editorDeadline = expires;
        if (editorDeadline > Date.now() && noteUi.openMagazineEditor(pageUrl)) editorDeadline = 0;
      }).catch(() => {});
    }
    function update(enabled, url, history = false) {
      active = enabled;
      transition(url, history);
      if (!enabled) { if (requested || pane) reset(); return; }
      if (!article) { checkMagazineEditor(); return; }
      const body = noteUi.currentArticleBody(article.articleId);
      if (!body) { clear(); return; }
      if (watchAccount && account !== noteUi.magazineAccount()) reset();
      if (snapshot) {
        watchLinkCards(body);
        syncLike(body);
        layout(body);
      }
      if (requested) return;
      requested = true;
      read(revision, articleList.linkCardHandoff(pageUrl) ? 3 : 1);
    }
    return {
      stage, followLinkCard, carryModifiedLink, update, suspend: reset,
      stop() { reset(); navigationRevision++; active = false; unsubscribeEditor?.(); }
    };
  }
  globalThis.HikikomoriNoteArticleListPane = Object.freeze({ create });
})();
