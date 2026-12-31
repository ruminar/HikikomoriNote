// SPDX-License-Identifier: GPL-3.0-only
/* 確認済みのナビゲーション・関連商品・記事おすすめ枠を扱う。詳細はdocs/note-dom.md。 */
(() => {
  "use strict";
  const core = globalThis.HikikomoriNote;
  const owned = "data-hikikomori-note-owned";
  const hidden = "data-hikikomori-note-menu-hidden";
  const productHidden = "data-hikikomori-note-product-hidden";
  const recommendationsHidden = "data-hikikomori-note-recommendations-hidden";
  const tipHidden = "data-hikikomori-note-tip-hidden";
  const productCard = '[data-aicn-thing-card="true"], [data-testid="aicn-thing-card"]';
  const likeHidden = "data-hikikomori-note-like-hidden";
  const likeCss = `[${likeHidden}] { display: none !important; }`;
  const sidebarGridClasses = ["lg:grid-cols-[202px_minmax(0,1fr)]", "lg:grid-cols-[12.625rem_minmax(0,1fr)]"];
  function navigationSidebars(doc) {
    return [...doc.querySelectorAll('aside[class~="w-[11.375rem]"], div[class~="w-[11.375rem]"]')].filter(element => {
      if (!element.classList.contains("sticky") || element.closest("article") || element.closest('[id="note-body"]') || element.closest(`[${owned}]`)) return false;
      if (element.tagName === "ASIDE" && element.querySelector('nav[aria-label="急上昇"]')) return true;
      // 2026-11-04の公式左メニューはasideではなくdiv。横並びのカテゴリナビと区別する。
      let grid = element.parentElement;
      // 検索はhidden lg:block、タグはhidden lg:contentsを1段挟む。
      // 任意の祖先まで探すと本文中の似たDIVを拾うため、確認済みの1段だけを許可する。
      if (grid?.tagName === "DIV" && grid.classList.contains("hidden") &&
          (grid.classList.contains("lg:block") || grid.classList.contains("lg:contents"))) grid = grid.parentElement;
      if (!["top-3", "hidden", "h-full", "max-h-screen", "overflow-y-auto", "pr-4", "lg:block"].every(c => element.classList.contains(c)) ||
          !grid?.classList.contains("lg:grid") || !grid.classList.contains("min-h-screen") ||
          !sidebarGridClasses.some(c => grid.classList.contains(c)) || ![...grid.children].some(e => e.tagName === "MAIN")) return false;
      return [...element.querySelectorAll('nav[aria-label="カテゴリナビゲーション"]')].some(nav =>
        ["flex", "flex-col", "gap-4"].every(c => nav.classList.contains(c)) && [...nav.querySelectorAll("a[href]")].some(a => {
          try { const url = new URL(a.href); return url.origin === "https://note.com" && url.pathname === "/trend"; } catch { return false; }
        }));
    });
  }
  function isNoteLikeButton(button) {
    return button?.tagName === "BUTTON" && button.getAttribute("type") === "button" &&
      ["true", "false"].includes(button.getAttribute("aria-pressed")) &&
      [...button.querySelectorAll("svg[aria-label]")].some(svg =>
        ["スキ", "スキを取り消す"].includes(svg.getAttribute("aria-label")) && svg.getAttribute("role") === "img" && svg.getAttribute("data-id") === "Icon");
  }
  // 数字・ハートの外見だけで判定せず、確認済みの操作部品／埋め込みカードを照合する。
  function createLikeVisibility(doc) {
    let dirty = true, activeBefore = false;
    const targets = new Map(), frameStyles = new Map();
    const numeric = value => /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?(?:万|億|[kKmM])?$/.test(value.trim());
    const interactive = 'button, a, input, select, textarea, [role="button"], [role="link"], [tabindex], [onclick], [contenteditable]';
    function scan(document, questionBox = false) {
      const next = new Set();
      for (const count of document.querySelectorAll('button[aria-label]')) {
        if (count.closest(`[${owned}]`) || !numeric(count.textContent)) continue;
        // 質問箱の公式ラベルには末尾に余分な } が付く（2026-11-05確認）。
        const rawLabel = count.getAttribute("aria-label"), suffix = "スキ この記事にスキをつけたユーザーを見る";
        const label = questionBox && rawLabel.endsWith("}") ? rawLabel.slice(0, -1) : rawLabel;
        if (!label.endsWith(suffix) || !numeric(label.slice(0, -suffix.length))) continue;
        const group = count.parentElement;
        if (!group || !["flex", "items-center", "justify-center"].every(c => group.classList.contains(c)) || group.children.length !== 2) continue;
        const buttons = [...group.querySelectorAll("button")].filter(isNoteLikeButton);
        if (buttons.length === 1 && !count.contains(buttons[0])) next.add(count);
      }
      for (const icon of document.querySelectorAll('svg[aria-label="スキの数"]')) {
        const group = icon.parentElement, stats = group?.parentElement, card = stats?.parentElement?.parentElement;
        if (!group || group.tagName !== "DIV" || group.closest(`[${owned}]`) ||
            icon.getAttribute("role") !== "img" || icon.getAttribute("data-id") !== "Icon" ||
            !["flex", "items-center", "justify-center", "gap-1", "text-text-like"].every(c => group.classList.contains(c)) ||
            group.children.length !== 2 || group.children[0] !== icon || icon.textContent.trim() ||
            interactive.split(", ").some(selector => group.closest(selector)) || group.querySelector(interactive)) continue;
        const label = group.children[1];
        if (label.tagName !== "SPAN" || label.children.length || !label.classList.contains("text-sm") || !numeric(label.textContent) ||
            !stats || !["mt-2", "flex", "items-center", "gap-2", "text-sm"].every(c => stats.classList.contains(c)) ||
            !card || !["flex", "w-full", "bg-surface-normal", "flex-col"].every(c => card.classList.contains(c)) ||
            ![...card.querySelectorAll("a[href]")].some(a => core.isArticle(a.href))) continue;
        next.add(group);
      }
      for (const count of document.querySelectorAll('div[class~="p-noteEmbed__suki"]')) {
        const inner = count.parentElement, card = inner?.parentElement;
        if (count.closest(`[${owned}]`) || !inner?.classList.contains("p-noteEmbed__inner") || !card?.classList.contains("p-noteEmbed") ||
            interactive.split(", ").some(selector => count.closest(selector)) || count.querySelector(interactive) || count.children.length !== 2) continue;
        const [icon, label] = count.children;
        if (!icon.classList.contains("p-noteEmbed__sukiIcon") || !label.classList.contains("p-noteEmbed__sukiLabel") || !numeric(label.textContent)) continue;
        const hearts = icon.querySelectorAll('i[class~="c-icon--heart"]');
        if (hearts.length !== 1 || !hearts[0].classList.contains("c-icon") || icon.textContent.trim()) continue;
        const links = [...inner.children].filter(e => e.tagName === "A" && e.classList.contains("p-noteEmbed__link") && core.isArticle(e.href));
        if (links.length !== 1 || !inner.querySelector('div[class~="p-noteEmbed__body"]')) continue;
        next.add(count);
      }
      for (const target of targets.get(document) ?? []) if (!next.has(target)) target.removeAttribute(likeHidden);
      for (const target of next) if (!target.hasAttribute(likeHidden)) target.setAttribute(likeHidden, "");
      targets.set(document, next);
    }
    function release(document) {
      for (const target of targets.get(document) ?? []) target.removeAttribute(likeHidden);
      targets.delete(document); frameStyles.get(document)?.remove(); frameStyles.delete(document);
    }
    function clear() { for (const document of targets.keys()) release(document); activeBefore = false; dirty = true; }
    return {
      invalidate() { dirty = true; },
      stop: clear,
      update(settings, url) {
        let active = false;
        try { active = settings.enabled && settings.hideLikeCounts === true && new URL(url).origin === "https://note.com"; } catch { /* 対象外は復元 */ }
        if (!active) { if (activeBefore) clear(); return; }
        if (dirty || !activeBefore) scan(doc, Boolean(core.questionPage(url)));
        dirty = false; activeBefore = true;
        const documents = new Set([doc]);
        for (const frame of doc.querySelectorAll("iframe[src]")) {
          try {
            const src = new URL(frame.getAttribute("src"), url);
            if (src.origin !== "https://note.com" || !/^\/embed\/notes\/n[a-zA-Z0-9]+\/?$/.test(src.pathname)) continue;
            const child = frame.contentDocument;
            if (!child?.head || new URL(child.location.href).origin !== src.origin || new URL(child.location.href).pathname !== src.pathname) continue;
            // 専用document_startスクリプトが処理済みなら、親の定期走査に依存しない。
            if (child.documentElement?.hasAttribute("data-hikikomori-note-embed-ready")) {
              // 引継ぎ後の印は子側の所有物。親が復元して再表示させない。
              targets.delete(child); frameStyles.get(child)?.remove(); frameStyles.delete(child);
              continue;
            }
            documents.add(child);
            let style = frameStyles.get(child);
            if (!style?.isConnected) {
              style = child.createElement("style"); style.setAttribute(owned, ""); style.textContent = likeCss;
              child.head.append(style); frameStyles.set(child, style);
            }
            // 親のMutationObserverはiframe内を観測しない。既存の再同期で遅延読込・数字変更も確認する。
            scan(child);
          } catch { /* 外部・sandbox・読込途中のフレームには触れない */ }
        }
        for (const document of targets.keys()) if (!documents.has(document)) release(document);
      }
    };
  }
  function isManagementPage(url) {
    try {
      const parsed = new URL(url);
      return parsed.origin === "https://note.com" &&
        (/^\/(?:dashboard|settings)(?:\/|$)/.test(parsed.pathname) || /^\/user_verification\/?$/.test(parsed.pathname));
    } catch { return false; }
  }
  function isOfficialHeaderLogo(anchor, url) {
    return anchor.isConnected && core.isHome(anchor.href) &&
      !anchor.closest("article") && !anchor.closest('[id="note-body"]') && !anchor.closest(`[${owned}]`) &&
      Boolean(isOfficialNavbar(anchor.closest("header")) || (isManagementPage(url) && anchor.closest("header"))) &&
      [...anchor.querySelectorAll('svg[aria-label="note"]')].some(svg => svg.getAttribute("role") === "img");
  }
  function isNavbarContainer(header) {
    return header?.tagName === "HEADER" && header.className.split(/\s+/).some(name => name.startsWith("with-navbar-layout_navbarContainer__"));
  }
  function isOfficialNavbar(header) {
    return header?.tagName === "HEADER" && (header.getAttribute("data-header-state") === "navbar" || isNavbarContainer(header));
  }
  function selectedTag(page, url) {
    if (page?.type === "tag") return page.tag;
    if (page?.type !== "search") return null;
    const params = new URL(url).searchParams;
    const query = params.get("q");
    return query?.startsWith("#") ? query.slice(1) : null;
  }
  function articleCardContainer(card) {
    // カード内だけでなく、一覧で1件分の場所を占める既知のラッパーも隠す。
    let container = card;
    for (let depth = 0; depth < 3; depth++) {
      const parent = container.parentElement;
      if (!parent || parent.tagName !== "DIV" || parent.children.length !== 1) break;
      const classes = parent.className.trim();
      const wrapper = !classes || classes === "contents" ||
        ["mb-0", "w-full", "min-w-0", "border-b-0", "pb-0"].every(name => parent.classList.contains(name));
      if (!wrapper) break;
      container = parent;
    }
    return container;
  }
  function cardCreatorId(card, link) {
    try {
      const userId = core.authorId(new URL(link.href).pathname.split("/")[1]);
      return [...card.querySelectorAll('a[data-name="avatar"]')].some(a => {
        try { return core.authorId(a.href).toLowerCase() === userId.toLowerCase(); } catch { return false; }
      }) ? userId : null;
    } catch { return null; }
  }
  function favoriteIcon(doc, type = "magazine") {
    const ns = "http://www.w3.org/2000/svg", svg = doc.createElementNS(ns, "svg"), path = doc.createElementNS(ns, "path");
    svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("width", "20"); svg.setAttribute("height", "20");
    svg.setAttribute("fill", "none"); svg.setAttribute("stroke", "currentColor"); svg.setAttribute("stroke-width", "1.6");
    svg.setAttribute("aria-hidden", "true"); svg.setAttribute("focusable", "false"); svg.setAttribute("class", type === "membership" ? "hikikomori-note-membership-icon" : "hikikomori-note-book-icon");
    svg.setAttribute("stroke-linecap", "round"); svg.setAttribute("stroke-linejoin", "round");
    path.setAttribute("d", type === "membership" ? core.membershipIconPath : core.bookIconPath); svg.append(path); return svg;
  }
  function create(doc, win, actions = {}) {
    function authorSearchLinkUrl(userId, settings) {
      const url = core.authorSearchUrl(userId);
      return actions.authorSearchDestination?.(url, settings) ?? url;
    }
    const likeVisibility = createLikeVisibility(doc);
    const discovery = globalThis.HikikomoriNoteTagDiscovery;
    let discoveryUrl;
    const tagDialog = discovery && actions.bulkAddTags ? discovery.createDialog(doc, {
      save: (groupId, tags, position) => actions.bulkAddTags(groupId, tags, discoveryUrl, position),
      refresh: actions.refreshTagDiscovery
    }) : null;
    let profileLayout;
    // 見た目だけでなくTab移動・読み上げも同じ順序にする。各機能は自分の領域だけを更新する。
    function profileSlot(owner, name) {
      if (!profileLayout || profileLayout.host !== owner.host || profileLayout.userId !== owner.userId || !profileLayout.root.isConnected) {
        profileLayout?.root.remove();
        const root = doc.createElement("div"); root.setAttribute(owned, ""); root.className = "hikikomori-note-profile-controls";
        const slots = {};
        for (const slot of ["navigation", "favorites", "author"]) {
          const element = doc.createElement("div"); element.setAttribute("data-hikikomori-note-profile-slot", slot);
          root.append(element); slots[slot] = element;
        }
        owner.host.prepend(root); profileLayout = { root, host: owner.host, userId: owner.userId, slots };
      }
      return profileLayout.slots[name];
    }
    function pruneProfileLayout() {
      if (profileLayout && Object.values(profileLayout.slots).every(slot => !slot.children.length)) {
        profileLayout.root.remove(); profileLayout = undefined;
      }
    }
    const authorControls = createAuthorControls(doc, win, actions, profileSlot);
    let host, menu, signature, favoriteScrollHost;
    const favoriteScroll = "data-hikikomori-note-favorite-scroll", favoriteScrollList = "data-hikikomori-note-favorite-scroll-list";
    const favoriteScrollContainer = "data-hikikomori-note-favorite-scroll-host";
    const favoriteScrollKey = "hikikomori-note:favorites-scroll";
    const favoritePositions = new Map();
    let renderedFavorites, lastFavoriteGroupId;
    try {
      const saved = JSON.parse(win.sessionStorage?.getItem(favoriteScrollKey) || "{}");
      for (const id of core.groupIds) {
        const top = saved?.[id];
        if (Number.isFinite(top) && top >= 0) favoritePositions.set(id, top);
      }
    } catch { /* セッション領域を使えない場合は同じ文書内で保持する。 */ }
    function rememberFavoritePosition() {
      if (!renderedFavorites || renderedFavorites.pending) return;
      const { list, groupId } = renderedFavorites;
      if (list.isConnected && list.clientHeight > 0) favoritePositions.set(groupId, Math.max(0, list.scrollTop));
    }
    function saveFavoritePositions() {
      rememberFavoritePosition();
      if (!favoritePositions.size) return;
      try { win.sessionStorage?.setItem(favoriteScrollKey, JSON.stringify(Object.fromEntries(favoritePositions))); }
      catch { /* 同じ文書内の復元は続ける。 */ }
    }
    win.addEventListener?.("pagehide", saveFavoritePositions);
    function restoreFavoritePosition() {
      if (!renderedFavorites?.pending || !(renderedFavorites.list.clientHeight > 0)) return;
      const { list, groupId, reveal } = renderedFavorites;
      renderedFavorites.pending = false;
      list.scrollTop = favoritePositions.get(groupId) ?? 0;
      const active = reveal && list.querySelector('[aria-current="page"]');
      if (active) {
        // scrollIntoViewはページ本体まで移動させるので、一覧だけを調整する。
        const top = list.getBoundingClientRect().top + list.clientTop;
        const bottom = top + list.clientHeight;
        const rect = active.getBoundingClientRect();
        if (rect.top < top) list.scrollTop += rect.top - top;
        else if (rect.bottom > bottom) list.scrollTop += rect.bottom - bottom;
      }
    }
    function trackFavoriteList(list, groupId) {
      renderedFavorites = {
        list, groupId, pending: true,
        reveal: !favoritePositions.has(groupId) || (lastFavoriteGroupId !== undefined && lastFavoriteGroupId !== groupId)
      };
      lastFavoriteGroupId = groupId;
      list.addEventListener("scroll", () => {
        if (renderedFavorites?.list === list) rememberFavoritePosition();
      }, { passive: true });
    }
    function syncFavoriteScroll() {
      const list = menu?.querySelector(`[${favoriteScrollList}]`);
      const next = list ? host : undefined;
      if (favoriteScrollHost && favoriteScrollHost !== next) favoriteScrollHost.removeAttribute(favoriteScrollContainer);
      favoriteScrollHost = next;
      if (next) {
        if (!next.hasAttribute(favoriteScrollContainer)) {
          next.setAttribute(favoriteScrollContainer, ""); next.scrollTop = 0;
        }
        if (!menu.hasAttribute(favoriteScroll)) menu.setAttribute(favoriteScroll, "");
      } else menu?.removeAttribute(favoriteScroll);
    }
    let relatedTopics, relatedSearchKey, relatedOpen = false, relatedId = 0, relatedEarlyRoot;
    const relatedHidden = "data-hikikomori-note-related-hidden", relatedRow = "data-hikikomori-note-related-row";
    const relatedState = "data-hikikomori-note-search-related-state";
    function syncRelatedRoot(active) {
      const root = doc.documentElement || doc.root;
      if (relatedEarlyRoot && (!active || relatedEarlyRoot !== root)) {
        relatedEarlyRoot.removeAttribute(relatedState); relatedEarlyRoot = undefined;
      }
      if (active && root) {
        const value = relatedOpen ? "open" : "closed";
        if (root.getAttribute(relatedState) !== value) root.setAttribute(relatedState, value);
        relatedEarlyRoot = root;
      }
    }
    function clearRelatedTopics() {
      if (!relatedTopics) return;
      const { region, button, row, generatedId } = relatedTopics;
      region.removeAttribute(relatedHidden); row.removeAttribute(relatedRow); button.remove();
      if (generatedId && region.getAttribute("id") === generatedId) region.removeAttribute("id");
      relatedTopics = undefined;
    }
    function paintRelatedTopics() {
      syncRelatedRoot(relatedSearchKey !== undefined);
      if (!relatedTopics) return;
      const { region, button } = relatedTopics;
      if (relatedOpen) region.removeAttribute(relatedHidden);
      else if (!region.hasAttribute(relatedHidden)) region.setAttribute(relatedHidden, "");
      const expanded = String(relatedOpen);
      if (button.getAttribute("aria-expanded") !== expanded) button.setAttribute("aria-expanded", expanded);
      if (button.getAttribute("aria-pressed") !== expanded) button.setAttribute("aria-pressed", expanded);
      button.setAttribute("title", relatedOpen ? "関連する話題を非表示にする" : "関連する話題を表示する");
    }
    function syncRelatedTopics(settings, url) {
      let key;
      if (settings.enabled && core.pageKind(url)?.type === "search") {
        const params = new URL(url).searchParams;
        key = JSON.stringify([params.get("q") || "", params.get("context") || "note"]);
      }
      if (key !== relatedSearchKey || key === undefined) relatedOpen = false;
      relatedSearchKey = key;
      // sectionや並び順UIの完成より先に、後挿入DOMへ効く子孫CSSを有効にする。
      syncRelatedRoot(key !== undefined);
      if (key === undefined) { clearRelatedTopics(); return; }
      const mains = [...doc.querySelectorAll('main[id="main-content"]')];
      const main = mains.length === 1 ? mains[0] : null;
      const regions = main ? [...main.querySelectorAll('section[aria-labelledby="aicn-banner-title"]')].filter(region =>
        !region.closest("article") && !region.closest(`[${owned}]`) && [...region.children].some(heading =>
          heading.tagName === "H2" && heading.getAttribute("id") === "aicn-banner-title" && heading.textContent.trim() === "関連する話題")) : [];
      const groups = main ? [...main.querySelectorAll('[aria-label="検索結果の並び順"]')].filter(group =>
        group.getAttribute("data-name") === "ButtonGroup" && group.getAttribute("role") === "group" && !group.closest("article") && !group.closest(`[${owned}]`) &&
        [...group.children].some(button => button.tagName === "BUTTON" && button.getAttribute("data-name") === "ButtonGroupItem" && button.getAttribute("data-key") === "new" && button.textContent.trim() === "新着")) : [];
      if (regions.length !== 1 || groups.length !== 1) { clearRelatedTopics(); return; }
      const region = regions[0], group = groups[0], row = group.parentElement;
      if (!row || row === main || region.contains(row)) { clearRelatedTopics(); return; }
      if (relatedTopics && (relatedTopics.region !== region || relatedTopics.group !== group || relatedTopics.button.parentElement !== row)) clearRelatedTopics();
      if (!relatedTopics) {
        const button = doc.createElement("button"); button.type = "button"; button.textContent = "関連";
        button.className = "hikikomori-note-related-toggle"; button.setAttribute(owned, "");
        button.setAttribute("aria-label", "関連する話題の表示切り替え");
        let generatedId;
        if (!region.getAttribute("id")) {
          do { generatedId = `hikikomori-note-related-topics-${++relatedId}`; } while (doc.getElementById(generatedId));
          region.setAttribute("id", generatedId);
        }
        button.setAttribute("aria-controls", region.getAttribute("id"));
        button.onclick = () => {
          if (!relatedTopics || relatedTopics.button !== button || !currentSettings?.enabled || !button.isConnected) return;
          syncRelatedTopics(currentSettings, win.location?.href || currentUrl);
          if (relatedTopics?.button !== button) return;
          relatedOpen = !relatedOpen; paintRelatedTopics();
        };
        group.after(button); row.setAttribute(relatedRow, "");
        relatedTopics = { region, group, row, button, generatedId };
      }
      paintRelatedTopics();
    }
    const searchMembershipTabs = new Set();
    const searchArticleFilters = new Set();
    let searchArticleFilterRoot;
    const searchFilterHidden = "data-hikikomori-note-search-filter-hidden", searchFilterActive = "data-hikikomori-note-search-paid-filter-hidden";
    function syncSearchArticleFilter(settings, url) {
      const active = settings.enabled && settings.hidePaidArticles === true && core.pageKind(url)?.type === "search";
      const root = doc.documentElement || doc.root, targets = new Set();
      if (searchArticleFilterRoot && (!active || searchArticleFilterRoot !== root)) {
        searchArticleFilterRoot.removeAttribute(searchFilterActive); searchArticleFilterRoot = undefined;
      }
      if (active && root) {
        if (!root.hasAttribute(searchFilterActive)) root.setAttribute(searchFilterActive, "");
        searchArticleFilterRoot = root;
        for (const button of doc.querySelectorAll('button[aria-label="記事の絞り込み"]')) {
          if (button.getAttribute("data-name") !== "FieldButton" || button.closest("article") || button.closest(`[${owned}]`)) continue;
          const main = button.closest('main[id="main-content"]'), field = button.closest('div[data-name="Field"]'), wrapper = field?.parentElement;
          if (!main || wrapper?.tagName !== "DIV" || !hasClasses(wrapper, ["w-36", "shrink-0"]) || wrapper.children.length !== 1) continue;
          if (!field.querySelector('option[value="note"]') || !field.querySelector('option[value="note_for_sale"]')) continue;
          if (!wrapper.parentElement?.querySelector('[aria-label="検索結果の並び順"]')) continue;
          targets.add(wrapper);
        }
      }
      for (const target of searchArticleFilters) if (!targets.has(target)) target.removeAttribute(searchFilterHidden);
      searchArticleFilters.clear();
      for (const target of targets) {
        if (!target.hasAttribute(searchFilterHidden)) target.setAttribute(searchFilterHidden, "");
        searchArticleFilters.add(target);
      }
    }
    const searchMembershipTabHidden = "data-hikikomori-note-search-membership-tab-hidden";
    function syncSearchMembershipTab(settings, url) {
      const targets = new Set();
      if (settings.enabled && settings.hidePaidArticles === true && core.pageKind(url)?.type === "search") {
        const contextOf = link => {
          try {
            const target = new URL(link.getAttribute("href"), url);
            return target.origin === "https://note.com" && /^\/search\/?$/.test(target.pathname) ? target.searchParams.get("context") : null;
          } catch { return null; }
        };
        for (const link of doc.querySelectorAll('a[data-id="NavigationItem"]')) {
          if (link.closest(`[${owned}]`) || contextOf(link) !== "circle") continue;
          const item = link.parentElement, list = item?.parentElement;
          if (item?.tagName !== "LI" || list?.tagName !== "UL") continue;
          const hasArticles = [...list.querySelectorAll('a[data-id="NavigationItem"]')].some(sibling =>
            sibling.parentElement?.parentElement === list && contextOf(sibling) === "note");
          if (hasArticles) targets.add(item);
        }
      }
      for (const item of searchMembershipTabs) if (!targets.has(item)) item.removeAttribute(searchMembershipTabHidden);
      searchMembershipTabs.clear();
      for (const item of targets) {
        if (!item.hasAttribute(searchMembershipTabHidden)) item.setAttribute(searchMembershipTabHidden, "");
        searchMembershipTabs.add(item);
      }
    }
    let articleFollowing, articleActions, articleActionsKey, articleAdjacentState, articleMobile, articleRow;
    let articleAuthor, articleAuthorSearch, authorSignature;
    let questionFollowing, questionAuthor, questionSelf, questionAuthorSignature;
    let searchAuthorInfo, searchAuthorDirty = true, favoriteNameAttempted = false;
    function searchAuthor(userId, settings) {
      const userKey = userId.toLowerCase(), mode = core.modeOf(settings);
      if (!searchAuthorDirty && searchAuthorInfo?.userId === userKey && searchAuthorInfo.groups === settings.tagGroups && searchAuthorInfo.mode === mode) return searchAuthorInfo.value;
      const sameUser = item => item?.type === "user" && item.userId.toLowerCase() === userKey;
      const favorite = settings.tagGroups.flatMap(group => group.tags).find(sameUser);
      const needsName = actions.completeFavoriteUserName && core.availableGroups(settings).some(group => group.tags.some(item => sameUser(item) && !item.displayName));
      let name = favorite?.displayName || "", image = "", observedName = "";
      for (const avatar of doc.querySelectorAll('a[data-name="avatar"]')) {
        if (avatar.closest(`[${owned}]`) || avatar.closest('[id="note-body"]')) continue;
        try { if (core.authorId(avatar.href).toLowerCase() !== userKey) continue; } catch { continue; }
        const label = avatar.getAttribute("aria-label") || "", suffix = "のプロフィールへのリンク";
        if (label.endsWith(suffix)) {
          try {
            const labelName = core.authorName(label.slice(0, -suffix.length));
            if (labelName) {
              name = labelName;
              if (needsName && avatar.closest("main") && labelName.toLowerCase() !== userKey && labelName.toLowerCase() !== `@${userKey}`) observedName = labelName;
            }
          } catch { /* 不明な表示名は保存済み名へ */ }
        }
        try {
          const source = new URL(avatar.querySelector("img")?.getAttribute("src"));
          if (source.protocol === "https:" && source.hostname === "assets.st-note.com" && !source.username && !source.password) image = source.href;
        } catch { /* 確認できない画像は使わない */ }
        if (observedName || (!needsName && (name || image))) break;
      }
      const value = { name, image, observedName };
      searchAuthorInfo = { userId: userKey, mode, groups: settings.tagGroups, value }; searchAuthorDirty = false;
      return value;
    }
    let currentSettings, currentUrl, adding = false, uncertain = false, actionMessage = "", disposed = false;
    let menuFavoriteDrag;
    function clearMenuFavoriteInsertion() {
      for (const row of menu?.querySelectorAll('[data-favorite-insert]') || []) row.removeAttribute("data-favorite-insert");
      for (const list of menu?.querySelectorAll('[data-favorite-list-end]') || []) list.removeAttribute("data-favorite-list-end");
    }
    function clearMenuFavoriteDrag() {
      if (!menuFavoriteDrag) return;
      clearMenuFavoriteInsertion();
      menuFavoriteDrag.row.removeAttribute("data-favorite-dragging"); menuFavoriteDrag = undefined;
      for (const button of menu?.querySelectorAll('button[data-group-id]') || []) {
        const id = button.getAttribute("data-group-id"), group = currentSettings?.tagGroups.find(group => group.id === id);
        button.removeAttribute("data-favorite-drop"); button.removeAttribute("data-drag-over");
        button.textContent = core.groupSymbols[core.groupIds.indexOf(id)];
        if (group) { button.setAttribute("title", core.groupName(group)); button.setAttribute("aria-label", `${button.textContent} ${core.groupName(group)}`); }
      }
    }
    function menuFavoriteDragValid() {
      return Boolean(menuFavoriteDrag && !disposed && !adding && !uncertain && currentSettings?.enabled && core.usesTags(currentSettings) &&
        !currentSettings.tagWarning && !currentSettings.groupSelectionInvalid && core.hasFavoriteMenu(currentUrl) &&
        menuFavoriteDrag.url === currentUrl && menuFavoriteDrag.row.isConnected && menuFavoriteDrag.groupId === currentSettings.selectedTagGroupId &&
        menuFavoriteDrag.selectionRevision === currentSettings.groupSelectionRevision && menuFavoriteDrag.groupsRevision === currentSettings.tagGroupsRevision &&
        core.selectedGroup(currentSettings).tags.some(item => core.favoriteKey(item) === core.favoriteKey(menuFavoriteDrag.tag)));
    }
    function menuFavoriteDropTarget(groupId) {
      if (!menuFavoriteDragValid()) return null;
      const group = core.availableGroups(currentSettings).find(group => group.id === groupId);
      if (!group) return null;
      const remove = group.id === menuFavoriteDrag.groupId;
      return { group, remove, duplicate: !remove && group.tags.some(item => core.favoriteKey(item) === core.favoriteKey(menuFavoriteDrag.tag)) };
    }
    function paintMenuFavoriteDropTargets() {
      for (const button of menu.querySelectorAll('button[data-group-id]')) {
        const target = menuFavoriteDropTarget(button.getAttribute("data-group-id"));
        if (!target) continue;
        button.setAttribute("data-favorite-drop", target.remove ? "delete" : target.duplicate ? "blocked" : "move");
        if (target.remove) button.textContent = "🗑";
        const label = target.remove ? `${core.favoriteLabel(menuFavoriteDrag.tag)}をお気に入りから削除（ここへドロップ）` :
          target.duplicate ? `${core.groupName(target.group)}には登録済みのため移動できません` : `${core.groupName(target.group)}へ移動（ここへドロップ）`;
        button.setAttribute("title", label); button.setAttribute("aria-label", label);
      }
    }
    async function dropMenuFavorite(target, source) {
      const operation = target.reorder ? { type: "MOVE_TAG", groupId: source.groupId, tag: source.tag, beforeTag: target.beforeTag } :
        target.remove ? { type: "REMOVE_TAG", groupId: source.groupId, tag: source.tag } :
        { type: "TRANSFER_TAG", groupId: source.groupId, targetGroupId: target.group.id, tag: source.tag };
      adding = true; actionMessage = "保存中…"; repaint();
      try {
        await actions.menuFavoriteDrop(operation, source.selectionRevision, source.url);
        if (currentUrl === source.url) actionMessage = target.reorder ? "お気に入りの順序を変更しました。" : target.remove ? `${core.favoriteLabel(source.tag)}をお気に入りから削除しました。` :
          `${core.favoriteLabel(source.tag)}を${core.groupSymbols[core.groupIds.indexOf(target.group.id)]} ${core.groupName(target.group)}へ移動しました。`;
      } catch (error) {
        uncertain = error.code === "UNCONFIRMED"; actionMessage = error.message || "保存できませんでした。";
      } finally { adding = false; repaint(); }
    }
    function dropMenuFavoriteOrder(beforeTag) {
      if (!menuFavoriteDragValid()) return;
      const source = menuFavoriteDrag, tags = core.selectedGroup(currentSettings).tags;
      const index = tags.findIndex(tag => core.favoriteKey(tag) === core.favoriteKey(source.tag));
      const before = beforeTag === null ? tags.length : tags.findIndex(tag => core.favoriteKey(tag) === core.favoriteKey(beforeTag));
      clearMenuFavoriteDrag();
      if (index < 0 || before < 0 || before === index || before === index + 1) return;
      void dropMenuFavorite({ reorder: true, beforeTag }, source);
    }
    function bindMenuFavoriteListDrop(list) {
      list.setAttribute("data-menu-favorite-list", "");
      list.setAttribute("data-favorite-touch-drop", "");
      list.ondragover = event => {
        if (!menuFavoriteDragValid() || event.target?.closest('[data-menu-favorite-item]')) return;
        event.preventDefault(); if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
        clearMenuFavoriteInsertion(); list.setAttribute("data-favorite-list-end", "");
      };
      list.ondragleave = event => { if (!list.contains(event.relatedTarget)) clearMenuFavoriteInsertion(); };
      list.ondrop = event => {
        if (!menuFavoriteDragValid() || event.target?.closest('[data-menu-favorite-item]')) return;
        event.preventDefault(); event.stopPropagation(); dropMenuFavoriteOrder(null);
      };
    }
    function bindMenuFavoriteGroupDrop(button, groupId) {
      button.setAttribute("data-favorite-touch-drop", "");
      button.ondragenter = button.ondragover = event => {
        const target = menuFavoriteDropTarget(groupId);
        if (!target) return;
        clearMenuFavoriteInsertion();
        if (event.dataTransfer) event.dataTransfer.dropEffect = target.duplicate ? "none" : "move";
        button.setAttribute("data-drag-over", ""); if (!target.duplicate) event.preventDefault();
      };
      button.ondragleave = event => { if (!button.contains(event.relatedTarget)) button.removeAttribute("data-drag-over"); };
      button.ondrop = event => {
        const target = menuFavoriteDropTarget(groupId), source = menuFavoriteDrag;
        if (!target) { clearMenuFavoriteDrag(); return; }
        event.preventDefault(); event.stopPropagation(); clearMenuFavoriteDrag();
        if (target.duplicate) { actionMessage = "移動先には既に登録されています。元の項目は変更していません。"; repaint(); return; }
        void dropMenuFavorite(target, source);
      };
    }
    function bindMenuFavoriteDrag(row, link, tag, groupId) {
      row.setAttribute("data-menu-favorite-item", "");
      row.setAttribute("data-favorite-touch-drop", "");
      row.draggable = link.draggable = !adding && !uncertain && !currentSettings.tagWarning && !currentSettings.groupSelectionInvalid;
      function startDrag() {
        if (disposed || adding || uncertain || !currentSettings?.enabled || !core.usesTags(currentSettings) || currentSettings.tagWarning ||
            currentSettings.groupSelectionInvalid || !core.hasFavoriteMenu(currentUrl) || groupId !== currentSettings.selectedTagGroupId ||
            !row.isConnected) return false;
        clearMenuFavoriteDrag();
        menuFavoriteDrag = { row, tag, groupId, url: currentUrl, selectionRevision: currentSettings.groupSelectionRevision, groupsRevision: currentSettings.tagGroupsRevision };
        row.setAttribute("data-favorite-dragging", ""); paintMenuFavoriteDropTargets();
        return true;
      }
      row.ondragstart = event => {
        if (row.hasAttribute("data-favorite-touch-active") || !event.dataTransfer || !startDrag()) { event.preventDefault(); return; }
        event.dataTransfer.setData("text/plain", core.favoriteKey(tag)); event.dataTransfer.effectAllowed = "move";
      };
      row.ondragend = clearMenuFavoriteDrag;
      row.append(core.favoriteTouchHandle(row, menu, row.parentElement, startDrag, () => menuFavoriteDragValid() && menuFavoriteDrag.row === row));
      const position = event => {
        const tags = core.selectedGroup(currentSettings).tags, index = tags.findIndex(item => core.favoriteKey(item) === core.favoriteKey(tag));
        if (index < 0) return null;
        const rect = row.getBoundingClientRect(), after = Number.isFinite(event.clientY) && event.clientY > rect.top + rect.height / 2;
        return { beforeTag: after ? tags[index + 1] ?? null : tags[index], after };
      };
      row.ondragover = event => {
        if (!menuFavoriteDragValid() || !row.isConnected) return;
        const target = position(event); if (!target) return;
        event.preventDefault(); if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
        clearMenuFavoriteInsertion();
        for (const button of menu.querySelectorAll('[data-drag-over]')) button.removeAttribute("data-drag-over");
        row.setAttribute("data-favorite-insert", target.after ? "after" : "before");
      };
      row.ondragleave = event => { if (!row.contains(event.relatedTarget)) row.removeAttribute("data-favorite-insert"); };
      row.ondrop = event => {
        if (!menuFavoriteDragValid() || !row.isConnected) return;
        const target = position(event); if (!target) return;
        event.preventDefault(); event.stopPropagation(); dropMenuFavoriteOrder(target.beforeTag);
      };
    }
    const followingUrl = "https://note.com/following";
    const guestFollowingUrl = "https://note.com/search?q=&context=note&mode=search&sort=new";
    const followingLinks = new Map();
    let followingLinksDirty = true;
    function guestHeaderVisible(element) {
      if (!visible(element) || element.closest(`[${owned}]`)) return false;
      for (let node = element; node; node = node.parentElement) {
        const style = win.getComputedStyle(node);
        if (node.getAttribute("aria-hidden") === "true" || style.opacity === "0" || style.contentVisibility === "hidden") return false;
      }
      return true;
    }
    function hasGuestHeader() {
      try { if (new URL(win.location?.href || currentUrl).origin !== "https://note.com") return false; } catch { return false; }
      const headers = [...doc.querySelectorAll("header")].filter(header => isOfficialNavbar(header) &&
        !header.closest("article") && !header.closest('[id="note-body"]') && guestHeaderVisible(header));
      if (headers.some(header => [...header.querySelectorAll('nav[aria-label="自分のコンテンツや通知"]')].some(guestHeaderVisible))) return false;
      return headers.some(header => [...header.querySelectorAll('nav[aria-label="アカウント"]')].filter(guestHeaderVisible).some(nav => {
        const hasLink = (path, text) => [...nav.querySelectorAll("a[href]")].some(link => {
          if (link.textContent.trim() !== text || !guestHeaderVisible(link)) return false;
          try {
            const url = new URL(link.getAttribute("href"), "https://note.com");
            return url.origin === "https://note.com" && !url.username && !url.password && url.pathname.replace(/\/$/, "") === path;
          } catch { return false; }
        });
        return hasLink("/login", "ログイン") && hasLink("/signup", "会員登録");
      }));
    }
    function refreshFollowingLink(link) {
      const guest = !disposed && currentSettings?.enabled && hasGuestHeader();
      const destination = guest ? guestFollowingUrl : followingUrl;
      if (link.getAttribute("href") !== destination) link.setAttribute("href", destination);
      if (guest) {
        const title = "未ログインのため検索画面を開きます";
        if (link.getAttribute("title") !== title) link.setAttribute("title", title);
      } else if (link.hasAttribute("title")) link.removeAttribute("title");
    }
    const followingEvents = ["pointerdown", "mousedown", "focus", "contextmenu", "click", "auxclick"];
    function followingLink() {
      const link = doc.createElement("a"), refresh = () => refreshFollowingLink(link);
      link.textContent = "フォロー中のTL";
      link.setAttribute("data-hikikomori-note-following", "");
      for (const event of followingEvents) link.addEventListener(event, refresh);
      followingLinks.set(link, refresh); refresh();
      return link;
    }
    function releaseFollowingLink(link, refresh) {
      for (const event of followingEvents) link.removeEventListener(event, refresh);
      link.setAttribute("href", followingUrl); link.removeAttribute("title");
      followingLinks.delete(link);
    }
    function syncFollowingLinks() {
      const needsRefresh = followingLinksDirty;
      followingLinksDirty = false;
      for (const [link, refresh] of followingLinks) {
        if (!link.isConnected && link !== articleFollowing) releaseFollowingLink(link, refresh);
        else if (needsRefresh) refresh();
      }
    }
    let favoriteProfile;
    function membershipOwner() {
      const page = core.membershipPage(currentUrl);
      if (!page) return null;
      for (const heading of doc.querySelectorAll("h1")) {
        const header = heading.closest("header"), host = heading.parentElement;
        if (!header || isOfficialNavbar(header) || heading.closest("article") || heading.closest(`[${owned}]`) ||
            header.querySelectorAll("h1").length !== 1 || !hasClasses(host, ["min-w-0", "flex-1"])) continue;
        const creator = [...host.querySelectorAll("a[href]")].some(a => {
          try { return new URL(a.href).href.replace(/\/$/, "") === core.profileUrl(page.user) &&
            a.getAttribute("aria-label")?.endsWith("さんのクリエイターページ") && a.querySelector("img"); } catch { return false; }
        });
        if (!creator) continue;
        try {
          const item = core.favoriteMembership({ type: "membership", userId: page.user, displayName: core.authorName(heading.textContent) });
          if (item.displayName) return { ...item, host };
        } catch { /* 見出しと作者を確認できない間は登録欄を出さない */ }
      }
      return null;
    }
    function magazineDetails(url) {
      const page = core.pageKind(url);
      if (page?.type !== "magazine") return null;
      const confirmed = [...doc.querySelectorAll('a[data-id="NavigationItem"]')].some(a => {
        if (!a.closest("nav") || a.closest("article") || a.closest(`[${owned}]`)) return false;
        const target = core.pageKind(a.href);
        return target?.type === "magazine" && target.user.toLowerCase() === page.user.toLowerCase() && target.magazineId === page.magazineId;
      });
      if (!confirmed) return null;
      for (const heading of doc.querySelectorAll("h1")) {
        if (heading.closest("article") || heading.closest(`[${owned}]`)) continue;
        let host = heading.parentElement;
        for (let depth = 0; host && depth < 4; depth++, host = host.parentElement) {
          if (!hasClasses(host, ["flex", "flex-col", "gap-4", "px-4", "md:row-span-2"])) continue;
          const root = host.parentElement;
          if (!root || root.querySelectorAll("h1").length !== 1 || ![...root.querySelectorAll("a[href]")].some(a => {
            try { return new URL(a.href).href.replace(/\/$/, "") === core.profileUrl(page.user) && a.getAttribute("aria-label")?.endsWith("のクリエイターページへ"); } catch { return false; }
          })) continue;
          return { page, host, heading };
        }
      }
      return null;
    }
    function magazineOwner() {
      const details = magazineDetails(currentUrl);
      if (!details) return null;
      const { page, host, heading } = details;
      // PC/狭幅の公式操作列は両方DOMに存在する。表示中の列だけへ自分のボタンを加える。
      for (const button of host.querySelectorAll("button")) {
        if (button.closest(`[${owned}]`) || !visible(button)) continue;
        const label = button.textContent.trim(), kind = button.getAttribute("data-name");
        if (!(kind === "ToggleButton" && ["フォロー", "フォロー中", "フォローを外す"].includes(label)) && !(kind === "Button" && label === "購入手続きへ")) continue;
        let row = button.parentElement;
        for (let d = 0; row && d < 4 && host.contains(row); d++, row = row.parentElement) {
          if (!hasClasses(row, ["flex", "flex-wrap", "justify-end", "gap-4"])) continue;
          try {
            const item = core.favoriteMagazine({ type: "magazine", userId: page.user, magazineId: page.magazineId, displayName: core.authorName(heading.textContent) });
            if (item.displayName) return { ...item, host, row };
          } catch { /* 名前が取得できない間は登録欄を出さない */ }
        }
      }
      return null;
    }
    function magazineListInfo(url) {
      const details = magazineDetails(url);
      if (!details) return null;
      const { page, host, heading } = details;
      const statuses = new Set();
      // note が現在のマガジンに渡した公開状態だけを読む。埋め込みスクリプトは実行しない。
      const pattern = /\\"magazine\\":\{\\"id\\":\d+,\\"key\\":\\"(m[a-zA-Z0-9]+)\\",\\"status\\":\\"([a-z_]+)\\"/g;
      for (const script of doc.querySelectorAll("script")) {
        if (script.hasAttribute("src")) continue;
        for (const match of script.textContent.matchAll(pattern)) {
          if (match[1] === page.magazineId) statuses.add(match[2]);
        }
      }
      const operations = [...host.querySelectorAll("a[href], button")].filter(element =>
        !element.closest("[" + owned + "]") && visible(element) && !element.disabled && element.getAttribute("aria-disabled") !== "true");
      const canFollowOrBuy = operations.some(element => {
        const kind = element.getAttribute("data-name"), text = element.textContent.trim();
        return (kind === "ToggleButton" && text === "フォロー") || (kind === "Button" && text === "購入手続きへ");
      });
      const noindex = [...doc.querySelectorAll('meta[name="robots"]')].some(meta => /\bnoindex\b/i.test(meta.content));
      // SPA遷移直後にnoindexが残っていても、マガジンキーに対応する明示的な公開状態を使う。
      const isPublic = statuses.size ? statuses.size === 1 && statuses.has("public") :
        (magazinePreviewPublicStatus(page.magazineId) ?? (!noindex && canFollowOrBuy));
      const editable = Boolean(magazineEditControl(url, details));
      const account = !isPublic ? magazineAccount() : null;
      if (!isPublic && (!account || account === "guest")) return null;
      return { title: heading.textContent, editable, isPublic, account };
    }
    function magazinePreviewPublicStatus(magazineId) {
      // 一覧カードへ渡された公開状態だけを、選んだ枠のマガジンキーで照合する。
      const pattern = /\\"isPublic\\":(true|false),\\"isSignupStopped\\":(?:true|false),\\"key\\":\\"(m[a-zA-Z0-9]+)\\"/g;
      const statuses = new Set();
      for (const script of doc.querySelectorAll("script")) {
        if (script.hasAttribute("src")) continue;
        for (const match of script.textContent.matchAll(pattern)) {
          if (match[2] === magazineId) statuses.add(match[1]);
        }
      }
      return statuses.size ? statuses.size === 1 && statuses.has("true") : null;
    }
    function magazinePreviewList(link, url) {
      const row = link.closest('div[class~="group/inline-list"]'), section = row?.parentElement;
      if (section?.tagName !== "SECTION" || !section.closest("main")) return null;
      const titleLinks = [...section.querySelectorAll("h2")].flatMap(heading =>
        heading.closest("section") === section ? [...heading.querySelectorAll("a[href]")] : []);
      if (titleLinks.length !== 1) return null;
      const [title] = titleLinks, magazine = core.pageKind(title.href);
      const profile = core.pageKind(url);
      if (magazine?.type !== "magazine" || magazine.user.toLowerCase() !== profile?.user.toLowerCase()) return null;
      const account = magazineAccount();
      const isPublic = magazinePreviewPublicStatus(magazine.magazineId) ?? (account === "guest");
      if (!isPublic && (!account || account === "guest")) return null;
      return { row, title: title.textContent, isPublic, account: isPublic ? null : account };
    }
    function magazineEditControl(url, details = magazineDetails(url)) {
      if (!details) return null;
      const scope = details.heading.closest("main") ?? details.host;
      const editLabel = /^並[びべ]替え[・･]削除$/;
      const matches = [...scope.querySelectorAll("a[href], button")].filter(control => {
        if (control.closest("article, nav, aside, footer, [" + owned + "]") || !visible(control) ||
            control.disabled || control.getAttribute("aria-disabled") === "true") return false;
        if (![control.textContent, control.getAttribute("aria-label")].some(label => editLabel.test(label?.replace(/\s+/g, "")))) return false;
        if (control.tagName === "BUTTON") return true;
        try {
          const target = new URL(control.href);
          return target.origin === "https://note.com" && !target.username && !target.password &&
            target.pathname.split("/").includes(details.page.magazineId);
        } catch { return false; }
      });
      return matches.length === 1 ? matches[0] : null;
    }
    function openMagazineEditor(url) {
      const control = magazineEditControl(url);
      if (!control) return false;
      if (control.getAttribute("aria-expanded") === "true" ||
          [...doc.querySelectorAll('dialog[open], [role="dialog"]')].some(visible)) return true;
      control.click();
      return true;
    }
    function magazineAccount(includeHidden = false) {
      const list = globalThis.HikikomoriNoteArticleList, accounts = new Set();
      const available = includeHidden ? element => !element.closest(`[${owned}]`) : guestHeaderVisible;
      for (const header of doc.querySelectorAll("header")) {
        if (!isOfficialNavbar(header) || header.closest("article") || header.closest("[" + owned + "]")) continue;
        if (![...header.querySelectorAll('nav[aria-label="自分のコンテンツや通知"]')].some(available)) continue;
        for (const image of header.querySelectorAll("img")) {
          if (!image.closest('button, [data-name="avatar"]') || !available(image)) continue;
          const account = list.accountMarker(image.getAttribute("src"));
          if (account) accounts.add(account);
        }
      }
      if (accounts.size === 1) return [...accounts][0];
      return hasGuestHeader() ? "guest" : null;
    }
    function articleLikeAccount() {
      // 本文のスクロールで純正ナビバーが隠れていても、同じヘッダーのアカウントを照合する。
      return globalThis.HikikomoriNoteArticleList.accountMarker(magazineAccount() ?? magazineAccount(true));
    }
    function articleFavoriteOwner() {
      try {
        const address = core.articleAddress(currentUrl), article = doc.querySelector('article[id="note-article"]');
        const bodies = article?.querySelectorAll('[id="note-body"]'), body = bodies?.length === 1 ? bodies[0] : null;
        const region = body?.closest('[data-note-key]');
        if (!article || !visible(article) || !region || !article.contains(region) || region.getAttribute('data-note-key') !== address.articleId) return null;
        const headings = [...article.querySelectorAll('h1')].filter(h => !h.closest('[id="note-body"]') && visible(h));
        if (headings.length !== 1 || !region.contains(headings[0])) return null;
        const title = (headings[0].innerText ?? headings[0].textContent).trim().replace(/\s+/g, " ");
        return { ...core.favoriteArticle({ type: "article", ...address, title }), host: article };
      } catch { return null; }
    }
    function articleFavoriteContext() { return favoriteProfile?.owner.type === "article" ? favoriteProfile : null; }
    function syncFavoriteProfile(settings) {
      const article = core.isArticle(currentUrl);
      const magazine = core.pageKind(currentUrl)?.type === "magazine";
      const membership = Boolean(core.membershipPage(currentUrl));
      let owner = null;
      if (settings.enabled && core.usesTags(settings)) {
        if (article && actions.addCurrentArticle) owner = articleFavoriteOwner();
        else if (membership && actions.addCurrentMembership) owner = membershipOwner();
        else if (magazine && actions.addCurrentMagazine) owner = magazineOwner();
        else if (!magazine && !membership && actions.addCurrentUser) owner = authorControls.profileOwner();
      }
      if (favoriteProfile && (!owner || owner.type !== favoriteProfile.owner.type || owner.userId !== favoriteProfile.owner.userId || owner.magazineId !== favoriteProfile.owner.magazineId || owner.articleId !== favoriteProfile.owner.articleId || owner.url !== favoriteProfile.owner.url || owner.host !== favoriteProfile.owner.host || !favoriteProfile.block.isConnected)) {
        favoriteProfile.toggle.remove(); favoriteProfile.block.remove(); favoriteProfile.mount?.remove(); favoriteProfile = undefined;
      }
      if (!owner) return;
      if (!favoriteProfile) {
        const block = doc.createElement("div"); block.setAttribute(owned, ""); block.className = "hikikomori-note-author-profile hikikomori-note-favorite-profile";
        block.id = "hikikomori-note-favorite-profile"; block.setAttribute("id", block.id); block.hidden = true;
        const toggle = doc.createElement("button"); toggle.type = "button"; toggle.setAttribute(owned, "");
        toggle.className = "hikikomori-note-favorite-toggle"; toggle.textContent = article ? "&" : "＠";
        if (magazine || membership) { toggle.textContent = ""; toggle.append(favoriteIcon(doc, membership ? "membership" : "magazine")); toggle.classList.add(membership ? "hikikomori-note-membership-toggle" : "hikikomori-note-magazine-toggle"); }
        if (article) block.classList.add("hikikomori-note-article-favorite-profile");
        const title = article ? "この記事をお気に入りに追加" : membership ? "このメンバーシップをお気に入りに追加" : magazine ? "このマガジンをお気に入りに追加" : "この作者をお気に入りに追加";
        toggle.setAttribute("aria-label", title); toggle.setAttribute("title", title);
        toggle.setAttribute("aria-expanded", "false"); toggle.setAttribute("aria-controls", block.id);
        const label = doc.createElement("label"); label.textContent = "お気に入りに追加　登録先";
        const select = doc.createElement("select"); select.setAttribute("aria-label", "お気に入りの登録先グループ"); label.append(select);
        const button = doc.createElement("button"); button.type = "button";
        const status = doc.createElement("p"); status.setAttribute("role", "status");
        const refresh = doc.createElement("button"); refresh.type = "button"; refresh.textContent = "状態を再確認"; refresh.hidden = true;
        const context = { block, toggle, select, button, status, refresh, owner, groupId: "", busy: false, uncertain: false };
        toggle.onclick = () => {
          if (favoriteProfile !== context) return;
          block.hidden = !block.hidden; toggle.setAttribute("aria-expanded", String(!block.hidden));
          if (block.hidden && block.contains(doc.activeElement)) toggle.focus();
        };
        block.onkeydown = event => {
          if (event.key === "Escape") { event.preventDefault(); block.hidden = true; toggle.setAttribute("aria-expanded", "false"); toggle.focus(); }
        };
        select.onchange = () => { context.groupId = select.value; status.textContent = ""; repaint(); };
        button.onclick = async event => {
          if (favoriteProfile !== context || context.busy || context.uncertain || button.disabled) return;
          const position = core.favoriteClickPosition(event);
          context.busy = true; const groupId = context.groupId, user = context.owner; status.textContent = "保存しています…"; repaint();
          try {
            if (article) await actions.addCurrentArticle(groupId, user.articleId, user.url, user.title, position);
            else if (membership) await actions.addCurrentMembership(groupId, user.userId, user.displayName, position);
            else if (magazine) await actions.addCurrentMagazine(groupId, user.userId, user.magazineId, user.displayName, position);
            else await actions.addCurrentUser(groupId, user.userId, user.displayName, position);
            if (favoriteProfile === context) status.textContent = "お気に入りに追加しました。";
          }
          catch (error) { context.uncertain = error.code === "UNCONFIRMED"; if (favoriteProfile === context) status.textContent = `${error.message || "保存できませんでした。"} 「状態を再確認」で確認してください。`; refresh.hidden = false; }
          finally { context.busy = false; repaint(); }
        };
        refresh.onclick = async () => {
          if (context.busy || favoriteProfile !== context) return;
          context.busy = true; repaint();
          try { await actions.refresh(); context.uncertain = false; refresh.hidden = true; status.textContent = "保存済みの状態を確認しました。"; }
          catch { status.textContent = "状態を確認できませんでした。"; }
          finally { context.busy = false; repaint(); }
        };
        block.append(label, button, status, refresh);
        // 記事フォームは記事メニューの配置確定後に移す。
        if (membership) {
          const mount = doc.createElement("div"); mount.setAttribute(owned, ""); mount.className = "hikikomori-note-membership-controls";
          mount.append(toggle, block); owner.host.append(mount); context.mount = mount;
        } else if (magazine) owner.host.append(block); else if (!article) profileSlot(owner, "favorites").append(block);
        favoriteProfile = context;
      }
      const context = favoriteProfile; context.owner = owner;
      if (magazine && owner.row.children[0] !== context.toggle) owner.row.prepend(context.toggle);
      const names = JSON.stringify(core.availableGroups(settings).map(g => [g.id, core.groupName(g)]));
      if (context.names !== names) {
        if (!core.availableGroups(settings).some(group => group.id === context.groupId)) context.groupId = "";
        context.select.replaceChildren(); const placeholder = doc.createElement("option"); placeholder.value = ""; placeholder.textContent = "登録先を選択"; context.select.append(placeholder);
        core.availableGroups(settings).forEach((group, index) => { const option = doc.createElement("option"); option.value = group.id; option.textContent = `${core.groupSymbols[index]} ${core.groupName(group)}`; context.select.append(option); }); context.names = names;
      }
      context.select.value = context.groupId;
      const group = core.availableGroups(settings).find(g => g.id === context.groupId);
      const key = core.favoriteKey(article || magazine || membership ? owner : { type: "user", userId: owner.userId });
      const registeredGroup = article ? settings.tagGroups.find(g => g.tags.some(item => core.favoriteKey(item) === key)) : null;
      const registered = article ? Boolean(registeredGroup) : group?.tags.some(item => core.favoriteKey(item) === key);
      context.button.disabled = !group || registered || context.busy || context.uncertain || Boolean(settings.tagWarning);
      const addLabel = article ? "この記事を追加" : membership ? "このメンバーシップを追加" : magazine ? "このマガジンを追加" : "この作者を追加";
      context.button.textContent = context.busy ? "保存中…" : registeredGroup ? `${core.groupName(registeredGroup)}に登録済み` : registered ? "登録済み" : addLabel;
      if (registered) context.button.removeAttribute("title");
      else context.button.setAttribute("title", "CtrlまたはShift＋クリックで先頭に追加");
      context.select.disabled = context.busy || context.uncertain || Boolean(settings.tagWarning);
      context.refresh.disabled = context.busy || !actions.refresh;
    }
    const pinnedHeaders = new Set();
    const headerPinned = "data-hikikomori-note-header-pinned";
    const headerSidebars = new Set();
    const headerSidebar = "data-hikikomori-note-header-sidebar";
    let headerSidebarStyle;
    function syncHeaderSidebars(headers, url) {
      const targets = new Set();
      const height = Math.max(0, ...[...headers].map(header => header.getBoundingClientRect().height));
      if (headers.size && Number.isFinite(height) && height > 0 &&
          (core.isHome(url) || core.hasFavoriteMenu(url))) {
        for (const aside of new Set([...doc.querySelectorAll('aside[class~="w-[11.375rem]"]'), ...navigationSidebars(doc)])) {
          if (hasClasses(aside, ["sticky", "top-3", "max-h-screen", "overflow-y-auto"]) &&
              !aside.closest("article") && !aside.closest(`[${owned}]`)) targets.add(aside);
        }
      }
      for (const aside of headerSidebars) if (!targets.has(aside)) aside.removeAttribute(headerSidebar);
      headerSidebars.clear();
      for (const aside of targets) {
        if (!aside.hasAttribute(headerSidebar)) aside.setAttribute(headerSidebar, "");
        headerSidebars.add(aside);
      }
      if (!targets.size) { headerSidebarStyle?.remove(); headerSidebarStyle = undefined; return; }
      if (!headerSidebarStyle?.isConnected) {
        headerSidebarStyle = doc.createElement("style"); headerSidebarStyle.setAttribute(owned, "");
        (doc.head || doc.documentElement || doc.root).append(headerSidebarStyle);
      }
      const css = `[${headerSidebar}] { --hikikomori-note-sidebar-top: ${Math.ceil(height) + 12}px; }`;
      if (headerSidebarStyle.textContent !== css) headerSidebarStyle.textContent = css;
    }
    const profileFixedBars = new Set();
    const profileFixedBarHidden = "data-hikikomori-note-profile-fixed-bar-hidden";
    function syncProfileFixedBars(headers, url) {
      const targets = new Set(), page = core.pageKind(url);
      if (page?.type === "profile" && headers.size) {
        for (const bar of doc.querySelectorAll('div[class~="z-[11]"]')) {
          if (!hasClasses(bar, ["fixed", "top-0", "left-0", "w-full"]) || bar.closest("article") || bar.closest(`[${owned}]`)) continue;
          const grid = [...bar.children].find(child => hasClasses(child, ["grid", "min-h-[49px]", "border-b", "bg-background-primary"]));
          if (!grid?.querySelector('[data-name="avatar"]') || !grid.querySelector("nav")) continue;
          if ([...grid.querySelectorAll('a[data-id="NavigationItem"]')].some(link => {
            try { const u = new URL(link.href); return u.origin === "https://note.com" && u.pathname.replace(/\/$/, "") === `/${page.user}`; } catch { return false; }
          })) targets.add(bar);
        }
      }
      for (const bar of profileFixedBars) if (!targets.has(bar)) bar.removeAttribute(profileFixedBarHidden);
      profileFixedBars.clear();
      for (const bar of targets) {
        if (!bar.hasAttribute(profileFixedBarHidden)) bar.setAttribute(profileFixedBarHidden, "");
        profileFixedBars.add(bar);
      }
    }
    function syncPinnedHeader(settings, url) {
      const targets = new Set();
      let active = false;
      try { active = settings.enabled && settings.keepNoteHeaderVisible === true && new URL(url).origin === "https://note.com"; } catch { /* 不明なURLでは解除 */ }
      if (active) for (const header of doc.querySelectorAll("header")) {
        // data-header-stateはスクロールでcreator-row-only等へ変わる。固定の構造とロゴで識別する。
        if (isNavbarContainer(header) && [...header.querySelectorAll("a[href]")].some(anchor =>
          anchor.closest("header") === header && isOfficialHeaderLogo(anchor, url))) targets.add(header);
      }
      for (const header of pinnedHeaders) if (!targets.has(header)) header.removeAttribute(headerPinned);
      pinnedHeaders.clear();
      for (const header of targets) {
        if (!header.hasAttribute(headerPinned)) header.setAttribute(headerPinned, "");
        pinnedHeaders.add(header);
      }
      syncProfileFixedBars(targets, url);
      syncHeaderSidebars(targets, url);
    }
    function repaint() { if (!disposed && currentSettings) update(currentSettings, currentUrl); }
    async function addTag(tag, position) {
      if (adding || uncertain || !currentSettings?.enabled || !core.usesTags(currentSettings) ||
          currentSettings.tagWarning || core.addableTag(currentUrl) !== tag) return;
      adding = true; actionMessage = "保存中…"; repaint();
      const groupId = currentSettings.selectedTagGroupId, selectionRevision = currentSettings.groupSelectionRevision;
      try { await actions.addCurrentTag(groupId, selectionRevision, position); actionMessage = `# ${tag}を${core.groupName(currentSettings.tagGroups.find(group => group.id === groupId))}に追加しました。`; }
      catch (error) {
        uncertain = error.code === "UNCONFIRMED";
        actionMessage = error.message || "保存できませんでした。";
      } finally { adding = false; repaint(); }
    }
    async function addSearchedUser(userId, position) {
      if (adding || uncertain || !currentSettings?.enabled || !core.usesTags(currentSettings) || !actions.addSearchedUser ||
          currentSettings.tagWarning || currentSettings.groupSelectionInvalid || core.searchedAuthor(currentUrl)?.toLowerCase() !== userId.toLowerCase()) return;
      const group = core.selectedGroup(currentSettings), key = `user:${userId.toLowerCase()}`;
      if (!group || group.tags.some(item => core.favoriteKey(item) === key)) return;
      const source = currentUrl, selectionRevision = currentSettings.groupSelectionRevision;
      const name = searchAuthor(userId, currentSettings).name || "";
      adding = true; actionMessage = "保存中…"; repaint();
      try {
        await actions.addSearchedUser(group.id, selectionRevision, userId, name, position);
        if (currentUrl === source) actionMessage = `${name || userId}を${core.groupSymbols[core.groupIds.indexOf(group.id)]} ${core.groupName(group)}に追加しました。`;
      } catch (error) {
        uncertain = error.code === "UNCONFIRMED";
        actionMessage = error.message || "保存できませんでした。";
      } finally { adding = false; repaint(); }
    }
    async function refreshTags() {
      if (adding) return;
      adding = true; repaint();
      try { await actions.refresh(); uncertain = false; actionMessage = "保存済みの状態を確認しました。"; }
      catch { actionMessage = "状態を確認できませんでした。もう一度、状態を再確認してください。"; }
      finally { adding = false; repaint(); }
    }
    async function selectGroup(groupId) {
      if (menuFavoriteDrag || adding || uncertain || currentSettings.tagWarning || !actions.selectGroup) return;
      adding = true; repaint();
      try { await actions.selectGroup(groupId); actionMessage = ""; }
      catch (error) { uncertain = error.code === "UNCONFIRMED"; actionMessage = error.message; }
      finally {
        adding = false; repaint();
        menu?.querySelector(`[data-group-id="${groupId}"]`)?.focus();
      }
    }
    const originals = new Set();
    const products = new Set();
    const recommendations = new Set();
    const sidebarRoots = new Set();
    const accountMenuHidden = "data-hikikomori-note-account-menu-hidden", accountMenuTargets = new Set();
    const accountSearchLinks = new Map();
    let accountMenuDirty = true, accountMenuSignature;
    function syncAccountSearch(row, settingsLink, profile, settings) {
      const image = profile?.querySelector("img");
      if (!image) return false;
      let id, href;
      try {
        id = core.normalizeUserId(profile.href);
        href = authorSearchLinkUrl(id, settings);
      } catch { return false; }
      const name = image.getAttribute("alt")?.trim() || id;
      let link = accountSearchLinks.get(row);
      if (!link) {
        link = doc.createElement("a");
        link.setAttribute(owned, "");
        link.setAttribute("title", "自分の記事を新着順で検索");
        link.append(doc.createElement("span"));
        accountSearchLinks.set(row, link);
      }
      const className = `${settingsLink.className} hikikomori-note-account-search`;
      if (link.className !== className) link.className = className;
      if (link.href !== href) link.href = href;
      if (link.textContent !== `＠${name}`) link.children[0].textContent = `＠${name}`;
      if (row.children[0] !== link) row.prepend(link);
      return true;
    }
    function syncAccountMenu(settings) {
      const paid = settings.enabled && settings.hidePaidArticles === true;
      const recommendations = settings.enabled && settings.hideArticleRecommendations === true;
      const search = settings.enabled && settings.dashboardDisabled === true;
      const signature = JSON.stringify([paid, recommendations, search, settings.noteUserId, settings.authorDisplayRevision, settings.authorWarning]);
      if (!accountMenuDirty && signature === accountMenuSignature) return;
      accountMenuDirty = false; accountMenuSignature = signature;
      const targets = new Set();
      const searchRows = new Set();
      const isLink = (link, origin, path) => {
        try { const address = new URL(link.href); return address.origin === origin && !address.username && !address.password && address.pathname === path; }
        catch { return false; }
      };
      if (paid || recommendations || search) for (const root of doc.querySelectorAll('div[class~="min-w-[262px]"]')) {
        if (!hasClasses(root, ["py-6", "md:py-0"]) || root.closest("article") || root.closest('[id="note-body"]') || root.closest(`[${owned}]`)) continue;
        const links = [...root.querySelectorAll("a[href]")];
        const settingsLink = links.find(a => isLink(a, "https://note.com", "/settings/account"));
        if (!root.querySelector('[data-name="avatar"]') ||
            !settingsLink ||
            !links.some(a => isLink(a, "https://note.com", "/logout") && a.textContent.trim() === "ログアウト")) continue;
        const sectionOf = element => [...root.children].find(section => section.contains(element) && hasClasses(section, ["border-border-weak", "border-t"]));
        if (search) {
          const row = settingsLink.parentElement, section = sectionOf(row);
          if (section && links.some(a => a.parentElement === row && core.isDashboard(a.href))) {
            const profile = [...section.querySelectorAll("a[href]")].find(a => a.querySelector('[data-name="avatar"]'));
            if (syncAccountSearch(row, settingsLink, profile, settings)) searchRows.add(row);
          }
        }
        for (const link of links) {
          if (paid && isLink(link, "https://note.com", "/settings/point_history") && link.querySelector('svg[aria-label="所持noteポイント"]')) {
            const row = link.parentElement, section = sectionOf(row);
            const rowLinks = [...row.querySelectorAll("a[href]")];
            if (section && row.tagName === "DIV" && row.classList.contains("relative") && row.children.length === 2 && row.children[0] === link && rowLinks.length === 2 &&
                rowLinks.some(a => isLink(a, "https://note.com", "/settings/point_purchase") && a.textContent.trim() === "チャージ")) {
              targets.add(section.children.length === 1 && section.children[0] === row ? section : row);
            }
          }
          if (!recommendations) continue;
          const item = link.parentElement;
          if (isLink(link, "https://premium.lp-note.com", "/") && link.getAttribute("data-name") === "Button" &&
              link.textContent.trim() === "noteプレミアムサービス" && item.tagName === "LI" &&
              item.parentElement?.tagName === "UL" && item.parentElement.classList.contains("px-6") && sectionOf(item)) targets.add(item.children.length === 1 ? item : link);
          if (isLink(link, "https://note.com", "/help") && link.textContent.trim() === "note活用術" &&
              hasClasses(item, ["flex", "items-center", "justify-center", "px-6"]) && sectionOf(item)) {
            targets.add(link);
            const children = [...item.children];
            if (children.length === 3 && children[0] === link && children[1].tagName === "SPAN" && children[1].textContent.trim() === "/" &&
                isLink(children[2], "https://help-note.com", "/hc/ja") && children[2].textContent.trim() === "ヘルプ") targets.add(children[1]);
          }
        }
      }
      for (const target of accountMenuTargets) if (!targets.has(target)) target.removeAttribute(accountMenuHidden);
      accountMenuTargets.clear();
      for (const target of targets) { if (!target.hasAttribute(accountMenuHidden)) target.setAttribute(accountMenuHidden, ""); accountMenuTargets.add(target); }
      for (const [row, link] of accountSearchLinks) {
        if (searchRows.has(row)) continue;
        link.remove();
        accountSearchLinks.delete(row);
      }
    }
    const notificationTitles = new Map();
    let notificationTitlesDirty = true, notificationRules, notificationEnabled;
    function restoreNotificationTitle(button, state) {
      if (button.getAttribute("title") !== state.applied) return;
      if (state.original === null) button.removeAttribute("title");
      else button.setAttribute("title", state.original);
    }
    function syncNotificationTitles(settings) {
      const enabled = Boolean(settings.enabled);
      if (!notificationTitlesDirty && notificationEnabled === enabled && notificationRules === settings.authorDisplayRules) return;
      notificationTitlesDirty = false; notificationEnabled = enabled; notificationRules = settings.authorDisplayRules;
      const next = new Map(), panel = enabled ? doc.getElementById("notifications") : null;
      for (const button of panel?.isConnected ? panel.querySelectorAll('button[data-name="avatar"]') : []) {
        const link = button.closest("a[href]"), image = button.querySelector("img");
        if (!link || !panel.contains(link) || !button.closest("li") || button.closest(`[${owned}]`) || !image) continue;
        try {
          const address = new URL(link.href), match = /^\/([a-zA-Z0-9_]+)\/?$/.exec(address.pathname);
          if (address.origin !== "https://note.com" || address.username || address.password || !match) continue;
          const id = core.authorId(match[1]), name = core.authorName(image.getAttribute("alt") || "") || id;
          const prefix = core.authorRule(settings, id)?.action === "hide" ? "！" : "";
          next.set(button, `　${prefix}${name}（@${id}）`);
        } catch { /* プロフィールと確認できないリンクは変更しない。 */ }
      }
      for (const [button, state] of notificationTitles) {
        if (!next.has(button)) { restoreNotificationTitle(button, state); notificationTitles.delete(button); }
      }
      for (const [button, title] of next) {
        let state = notificationTitles.get(button);
        if (!state || button.getAttribute("title") !== state.applied) {
          state = { original: button.getAttribute("title"), applied: title }; notificationTitles.set(button, state);
        }
        if (button.getAttribute("title") !== title) button.setAttribute("title", title);
        state.applied = title;
      }
    }
    const rootClass = "hikikomori-note-navigation-root";
    const followingRootClass = "hikikomori-note-following-root";
    const isSidebarGrid = root => sidebarGridClasses.some(name => root.classList.contains(name));
    function prepareSidebar(url, settings) {
      if (disposed) return;
      const active = (settings?.enabled && core.modeOf(settings) !== "social") &&
        core.hasFavoriteMenu(url);
      for (const root of sidebarRoots) {
        if (!active || !root.isConnected || !isSidebarGrid(root)) {
          root.classList.remove(rootClass); root.classList.remove(followingRootClass); sidebarRoots.delete(root);
        }
      }
      if (!active) return;
      // 急上昇navやasideの完成を待たず、SSRで先に現れるレイアウトの親へ印を付ける。
      for (const root of doc.querySelectorAll('div[class~="lg:grid"]')) {
        if (!root.classList.contains("min-h-screen") || !isSidebarGrid(root) || root.closest("article")) continue;
        if (!root.classList.contains(rootClass)) root.classList.add(rootClass);
        const following = core.pageKind(url)?.type === "following";
        if (following && !root.classList.contains(followingRootClass)) root.classList.add(followingRootClass);
        else if (!following && root.classList.contains(followingRootClass)) root.classList.remove(followingRootClass);
        sidebarRoots.add(root);
      }
    }
    const headerSettings = new Map();
    const inactiveLogos = new Set();
    const inactiveLogo = "data-hikikomori-note-logo-back-unavailable";
    function syncLogoCursor(active) {
      let canGoBack = false;
      try { canGoBack = win.navigation?.canGoBack === true && typeof win.navigation.back === "function"; }
      catch { /* 判定できない場合も戻れない状態として扱う。 */ }
      for (const logo of inactiveLogos) {
        if (!active || canGoBack || !isOfficialHeaderLogo(logo, currentUrl)) {
          logo.removeAttribute(inactiveLogo); inactiveLogos.delete(logo);
        }
      }
      if (!active || canGoBack) return;
      for (const header of doc.querySelectorAll("header")) {
        for (const logo of header.querySelectorAll("a[href]")) {
          if (isOfficialHeaderLogo(logo, currentUrl) && !inactiveLogos.has(logo)) {
            logo.setAttribute(inactiveLogo, ""); inactiveLogos.add(logo);
          }
        }
      }
    }
    const settingsLayout = "data-hikikomori-note-logo-settings-layout";
    function logoContainer(logo) {
      const parent = logo.parentElement;
      return isOfficialHeaderLogo(logo, currentUrl) && (parent?.tagName === "DIV" || (isManagementPage(currentUrl) && parent?.tagName === "HEADER")) &&
        [...parent.children].filter(child => !child.hasAttribute(owned)).length === 1 ? parent : null;
    }
    function syncHeaderSettings(active) {
      for (const [logo, control] of headerSettings) {
        if (!active || logoContainer(logo) !== control.parent || !control.link.isConnected) {
          control.link.remove(); control.parent.removeAttribute(settingsLayout); headerSettings.delete(logo);
        } else if (actions.settingsUrl) {
          const destination = actions.settingsUrl();
          if (control.link.href !== destination) control.link.href = destination;
        }
      }
      if (!active || !actions.settingsUrl) return;
      for (const header of doc.querySelectorAll("header")) {
        for (const logo of header.querySelectorAll('a[href]')) {
          const parent = logoContainer(logo);
          if (!parent || headerSettings.has(logo)) continue;
          const link = doc.createElement("a"); link.className = "hikikomori-note-header-settings";
          link.href = actions.settingsUrl(); link.setAttribute(owned, "");
          link.setAttribute("aria-label", "設定画面を表示"); link.setAttribute("title", "設定画面を表示");
          const icon = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
          icon.setAttribute("viewBox", "0 0 24 24"); icon.setAttribute("aria-hidden", "true"); icon.setAttribute("focusable", "false");
          const path = doc.createElementNS("http://www.w3.org/2000/svg", "path");
          path.setAttribute("d", "M9.5 3h5l.5 3 2 1 2.5-1 2.5 4-2 2v2l2 2-2.5 4-2.5-1-2 1-.5 3h-5L9 20l-2-1-2.5 1L2 16l2-2v-2l-2-2 2.5-4L7 7l2-1Z");
          const circle = doc.createElementNS("http://www.w3.org/2000/svg", "circle");
          circle.setAttribute("cx", "12"); circle.setAttribute("cy", "13"); circle.setAttribute("r", "3");
          icon.append(path, circle); link.append(icon); parent.append(link); parent.setAttribute(settingsLayout, "");
          headerSettings.set(logo, { parent, link });
        }
      }
    }
    const searchClearControls = new Map();
    const clearLayout = "data-hikikomori-note-search-clear-layout";
    function searchForm(input) {
      const form = input.closest("form"), field = input.closest('[data-name="Field"]');
      if (!input.isConnected || input.disabled || input.readOnly ||
          !isOfficialNavbar(input.closest("header")) ||
          input.getAttribute("type") !== "search" || input.getAttribute("name") !== "q" ||
          input.getAttribute("aria-label") !== "キーワードやクリエイターで検索" ||
          input.parentElement?.getAttribute("data-name") !== "TextFieldBase" ||
          !form || form.getAttribute("role") !== "search" || field?.parentElement !== form) return null;
      try {
        const action = new URL(form.getAttribute("action"), "https://note.com");
        return action.origin === "https://note.com" && action.pathname === "/search" ? form : null;
      } catch { return null; }
    }
    function removeSearchClear(input, control) {
      control.button.remove(); control.form.removeAttribute(clearLayout);
      input.removeEventListener("input", control.refresh);
      input.removeEventListener("compositionstart", control.startComposition);
      input.removeEventListener("compositionend", control.endComposition);
      searchClearControls.delete(input);
    }
    function syncSearchClear(active) {
      for (const [input, control] of searchClearControls) {
        if (!active || searchForm(input) !== control.form || !control.button.isConnected) removeSearchClear(input, control);
      }
      if (!active) return;
      for (const input of doc.querySelectorAll('input[name="q"]')) {
        const form = searchForm(input);
        if (!form) continue;
        if (!searchClearControls.has(input)) {
          const button = doc.createElement("button"); button.type = "button";
          button.className = "hikikomori-note-search-clear"; button.setAttribute(owned, "");
          button.setAttribute("aria-label", "検索欄をクリア"); button.setAttribute("title", "検索欄をクリア");
          const icon = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
          icon.setAttribute("viewBox", "0 0 24 24"); icon.setAttribute("aria-hidden", "true"); icon.setAttribute("focusable", "false");
          const path = doc.createElementNS("http://www.w3.org/2000/svg", "path");
          path.setAttribute("d", "M6 6l12 12M18 6L6 18"); icon.append(path); button.append(icon);
          let composing = false;
          const refresh = () => {
            const empty = input.value.length === 0;
            if (button.hidden !== empty) button.hidden = empty;
            button.disabled = composing;
            if (!empty && !form.hasAttribute(clearLayout)) form.setAttribute(clearLayout, "");
            if (empty && form.hasAttribute(clearLayout)) form.removeAttribute(clearLayout);
          };
          const startComposition = () => { composing = true; refresh(); };
          const endComposition = () => { composing = false; refresh(); };
          button.onclick = event => {
            event.preventDefault(); event.stopPropagation();
            if (disposed || !currentSettings?.enabled || composing || searchForm(input) !== form) return;
            try {
              // React等が持つ入力追跡にも変更を伝える。ページ側の内部状態には触れない。
              const setter = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, "value")?.set;
              if (!setter) return;
              setter.call(input, "");
              input.dispatchEvent(new win.Event("input", { bubbles: true, composed: true }));
              if (input.isConnected) input.focus();
            } finally { refresh(); }
          };
          input.addEventListener("input", refresh);
          input.addEventListener("compositionstart", startComposition);
          input.addEventListener("compositionend", endComposition);
          form.append(button); searchClearControls.set(input, { form, button, refresh, startComposition, endComposition });
        }
        searchClearControls.get(input).refresh();
      }
    }
    const paidCards = new Map();
    // 本人の記事が並ぶトップと/allだけ、許可結果を共有する。各カードの作者照合は省略しない。
    let profilePaidAllowance;
    function prepareProfilePaidAllowance(settings, url) {
      let owner;
      try {
        const page = core.pageKind(url), path = new URL(url).pathname.replace(/\/$/, "");
        if (settings.enabled && settings.hidePaidArticles && page?.type === "profile" &&
            [`/${page.user}`, `/${page.user}/all`].includes(path)) owner = page.user;
      } catch { /* 確認できないページはカードごとの判定を維持する */ }
      if (!owner) { profilePaidAllowance = undefined; return; }
      const userId = owner.toLowerCase();
      if (profilePaidAllowance?.userId === userId && profilePaidAllowance.rules === settings.authorDisplayRules &&
          profilePaidAllowance.self === settings.noteUserId && profilePaidAllowance.warning === settings.authorWarning) return;
      const allowed = Boolean(settings.noteUserId && !settings.authorWarning && !core.isSelf(settings, owner) && core.authorRule(settings, owner)?.action === "allow");
      profilePaidAllowance = { userId, rules: settings.authorDisplayRules, self: settings.noteUserId, warning: settings.authorWarning, allowed };
    }
    function isAllowedAuthor(settings, userId) {
      if (!settings.noteUserId || settings.authorWarning || core.isSelf(settings, userId)) return false;
      return profilePaidAllowance?.userId === userId.toLowerCase() ? profilePaidAllowance.allowed : core.authorRule(settings, userId)?.action === "allow";
    }
    const paidHidden = "data-hikikomori-note-paid-hidden";
    const membershipLock = "M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2Zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2Zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2Z";
    const compactArticleLock = "M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2m-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2m3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1s3.1 1.39 3.1 3.1z";
    function isMembershipLock(path) {
      const drawing = path.getAttribute("d");
      return (drawing === membershipLock || drawing === compactArticleLock) && Boolean(path.closest("svg") && path.closest("h3"));
    }
    function isPaidPrice(price) {
      return price.classList.contains("text-text-success") && isPaidAmount(price.textContent);
    }
    function isPaidAmount(text) {
      return /^¥\s*[1-9]\d*(?:,\d{3})*\s*[〜～]?\s*$/.test(text.trim());
    }
    function isArticlePrice(price) {
      if (isPaidPrice(price)) return true;
      // 拡散等を条件に無料になる有料記事。0円だけでは無料記事と区別できない。
      if (!price.classList.contains("text-text-success") || !/^¥\s*0\s*[〜～~]\s*$/.test(price.textContent.trim())) return false;
      const holder = price.parentElement, row = holder?.parentElement;
      return holder?.tagName === "DIV" && holder.classList.contains("text-text-success") &&
        row?.tagName === "DIV" && hasClasses(row, ["flex", "items-center", "gap-2"]) &&
        [...row.children].some(badge => badge.tagName === "SPAN" &&
          hasClasses(badge, ["bg-surface-offer", "rounded-full"]) && badge.textContent.trim() === "割引あり");
    }
    let paidDirty = true, paidSignature;
    function isMagazineCard(card) {
      return card.tagName === "DIV" && ["relative", "mb-[6px]", "mr-[6px]", "flex", "w-[calc(100%-6px)]"].every(name => card.classList.contains(name));
    }
    function isHomeArticleCard(card) {
      return card.tagName === "DIV" && hasClasses(card, ["relative", "w-full"]) &&
        [...card.children].some(child => child.tagName === "DIV" &&
          hasClasses(child, ["flex", "w-full", "bg-surface-normal", "[grid-row:2]", "min-w-0"]));
    }
    function usesModernArticleCards(url) {
      if (core.isHome(url)) return true;
      const kind = core.pageKind(url)?.type;
      if (kind === "tag" || kind === "topic" || kind === "ranking") return true;
      try {
        const page = new URL(url);
        if (page.origin !== "https://note.com") return false;
        return /^\/(?:notes\/viewed|recommend)\/?$/.test(page.pathname) || /^\/(?:contest|interests)\/[^/]+\/?$/.test(page.pathname);
      } catch { return false; }
    }
    function isPaidMagazineCard(card, settings) {
      if (!isMagazineCard(card)) return false;
      const cover = [...card.children].find(child => child.tagName === "DIV" &&
        ["before:-z-20", "after:-z-10", "rounded-lg", "border-border-default"].every(name => child.classList.contains(name)));
      if (!cover?.querySelector("h3")) return false;
      const link = [...card.children].find(child => {
        if (child.tagName !== "A" || !child.classList.contains("absolute") || !child.classList.contains("inset-0") ||
            !child.getAttribute("title") || !child.getAttribute("aria-label")) return false;
        try { const url = new URL(child.href); return url.origin === "https://note.com" && /^\/[a-zA-Z0-9_]+\/m\/m[a-zA-Z0-9]+\/?$/.test(url.pathname); }
        catch { return false; }
      });
      if (!link || isAllowedCard(card, link, settings)) return false;
      return [...cover.querySelectorAll("span[class]")].some(price => {
        const holder = price.parentElement, metadata = holder?.parentElement;
        return isPaidPrice(price) && holder.tagName === "DIV" && holder.classList.contains("text-text-success") &&
          metadata?.classList.contains("isolate") && Boolean(metadata.querySelector('a[data-name="avatar"]'));
      });
    }
    function isPaidCard(card, settings, modernCards) {
      if (!card.isConnected || card.closest('article') || card.closest('[id="note-body"]')) return false;
      // 固定記事にも同じ内側構造がある。既知の既存カードはホーム以外でも扱う。
      const modernCard = isHomeArticleCard(card);
      if (!card.classList.contains("grid-rows-subgrid") && modernCard && !modernCards) return false;
      if (isPaidMagazineCard(card, settings)) return true;
      return [...card.querySelectorAll('a[href]')].some(link =>
        link.parentElement?.parentElement === card && link.classList.contains("absolute") &&
        (link.classList.contains("inset-0") || (modernCards && modernCard && hasClasses(link, ["z-0", "overflow-hidden", "-inset-2"]))) &&
        link.getAttribute("title") && link.getAttribute("aria-label") && core.isArticle(link.href) &&
        link.parentElement.querySelector("h3") &&
        !isAllowedCard(card, link, settings) &&
        hasPaidArticleIndicator(link.parentElement));
    }
    function hasPaidArticleIndicator(card) {
      return [...card.querySelectorAll("span[class]")].some(isArticlePrice) ||
        [...card.querySelectorAll("path[d]")].some(isMembershipLock);
    }
    function isAllowedCard(card, link, settings) {
      if (!settings.noteUserId || settings.authorWarning) return false;
      const userId = cardCreatorId(card, link);
      return Boolean(userId && isAllowedAuthor(settings, userId));
    }
    function paidCardContainer(card, modernCards) {
      // 横並びや画面幅別の表示では、カード1件分の枠も隠す。
      const slot = card.parentElement, list = slot?.parentElement;
      if (modernCards && isHomeArticleCard(card) && slot?.tagName === "DIV" && slot.children.length === 1) {
        const horizontal = hasClasses(slot, ["h-auto", "shrink-0", "w-36"]) &&
          hasClasses(list, ["flex", "overflow-x-auto", "overflow-y-hidden"]);
        const responsive = hasClasses(list, ["sm:grid", "gap-x-4", "gap-y-8"]) &&
          (hasClasses(slot, ["hidden", "sm:block"]) || hasClasses(slot, ["block", "sm:hidden"]));
        if (horizontal || responsive) return slot;
      }
      return articleCardContainer(card);
    }
    const homePaidHidden = "data-hikikomori-note-home-paid-hidden";
    let homePaidRoot;
    function syncHomePaidRecommendations(settings, url) {
      const root = doc.documentElement || doc.root;
      const active = settings.enabled && settings.hidePaidArticles && core.modeOf(settings) === "social" && core.isHome(url);
      if (homePaidRoot && (!active || root !== homePaidRoot)) {
        homePaidRoot.removeAttribute(homePaidHidden); homePaidRoot = undefined;
      }
      if (active && root) {
        if (!root.hasAttribute(homePaidHidden)) root.setAttribute(homePaidHidden, "");
        homePaidRoot = root;
      }
    }
    function isMembershipRecommendationLink(link) {
      try {
        const url = new URL(link.href);
        if (core.membershipPage(url.href)) return true;
        if (url.protocol !== "https:" || !/^\/membership\/join\/?$/.test(url.pathname)) return false;
        return [...link.parentElement.querySelectorAll('span[class~="text-text-success"]')].some(price => {
          const monthly = /^(.+?)\s*\/\s*月\s*$/.exec(price.textContent);
          return monthly && isPaidAmount(monthly[1]);
        });
      } catch { return false; }
    }
    const membershipRecommendations = new Set();
    function syncPaidMembershipRecommendations(active) {
      const current = new Set();
      if (active) {
        for (const carousel of doc.querySelectorAll('div[class~="group/inline-list"]')) {
          if (carousel.closest('[id="note-body"]') || carousel.closest(`[${owned}]`)) continue;
          const track = [...carousel.children].find(child =>
            child.tagName === "DIV" && hasClasses(child, ["flex", "overflow-x-auto", "overflow-y-hidden"]));
          if (!track) continue;
          const cards = [...track.children];
          const memberships = cards.filter(card => [...card.querySelectorAll("a[href]")].some(link =>
            link.parentElement?.parentElement === card && hasClasses(link, ["absolute", "inset-0"]) &&
            link.parentElement.querySelector("h3") && isMembershipRecommendationLink(link)));
          if (!memberships.length) continue;
          for (const target of memberships.length === cards.length ? [carousel] : memberships) {
            if (!target.hasAttribute(paidHidden)) target.setAttribute(paidHidden, "");
            current.add(target);
          }
        }
      }
      for (const target of membershipRecommendations) if (!current.has(target)) target.removeAttribute(paidHidden);
      membershipRecommendations.clear();
      for (const target of current) membershipRecommendations.add(target);
    }
    function searchResultGrids(url, forSnapshot = false) {
      const main = doc.querySelector('main[id="main-content"]');
      if (!main) return [];
      const current = new URL(url).searchParams;
      const currentQuery = (current.get("q") || "").trim();
      const context = core.articleSearchContext(url);
      const currentTab = [...main.querySelectorAll('a[data-id="NavigationItem"]')].some(link =>
        link.getAttribute("aria-current") === "page" && core.articleSearchContext(link.href) === "note" &&
        (new URL(link.href).searchParams.get("q") || "").trim() === currentQuery);
      if (!currentTab || !context) return [];
      const expectedSort = current.get("sort") || (forSnapshot ? "popular" : "");
      const grids = [];
      for (const grid of main.querySelectorAll('div[class~="grid-cols-1"]')) {
        if (!grid.classList.contains("grid") || grid.closest("article") || grid.closest(`[${owned}]`)) continue;
        const siblings = [...grid.parentElement.children];
        const sortRow = siblings[siblings.indexOf(grid) - 1];
        const sort = sortRow?.querySelector('[aria-label="検索結果の並び順"]');
        if (!sort || (expectedSort && ![...sort.querySelectorAll('button[aria-pressed="true"]')]
            .some(button => button.getAttribute("data-key") === expectedSort))) continue;
        const filter = forSnapshot && sortRow.querySelector('button[aria-label="記事の絞り込み"]');
        if (context === "note_for_sale" && forSnapshot && filter?.textContent.trim() !== "有料の記事") continue;
        if (context === "note" && filter && filter.textContent.trim() !== "すべての記事") continue;
        grids.push(grid);
      }
      return grids;
    }
    function allSearchResultsArePaid(targets, url) {
      if (!targets.size) return false;
      for (const grid of searchResultGrids(url)) {
        const slots = [...grid.children].filter(slot => !(slot.classList.contains("col-span-full") &&
          slot.children.length === 1 && slot.children[0].getAttribute("data-testid") === "infinite-scroll-trigger"));
        if (slots.length && slots.every(slot => targets.has(slot))) return true;
      }
      return false;
    }
    function captureOwnNotes(link, url, list) {
      const item = link.parentElement?.parentElement;
      if (item?.tagName !== "LI" || !item.parentElement || link.closest(`article, aside, nav, footer, [${owned}]`)) return null;
      const articles = new Map();
      let selected;
      for (const row of item.parentElement.children) {
        if (row.tagName !== "LI") continue;
        const content = [...row.children].find(child => hasClasses(child, ["relative", "flex", "min-w-0", "bg-surface-normal"]));
        const anchor = content && [...content.children].find(child => child.tagName === "A" && hasClasses(child, ["absolute", "inset-0"]));
        if (!anchor || !visible(anchor)) continue;
        const article = list.articleUrl(anchor.href);
        if (!article || anchor.href !== article.url) continue;
        const heading = content.querySelector("h3"), title = heading?.textContent.trim();
        if (!title || ![anchor.getAttribute("title"), anchor.getAttribute("aria-label")].includes(title)) continue;
        const published = [...heading.parentElement.querySelectorAll("span")].some(span =>
          span.textContent.trim() === "公開中" && span.querySelector('[class~="bg-surface-success"]') && visible(span));
        if (!published) continue;
        if (anchor === link) selected = article;
        if (articles.has(article.articleId)) continue;
        const image = content.querySelector("img");
        articles.set(article.articleId, { ...article, title, thumbnailUrl: list.thumbnail(image?.src || image?.getAttribute("src")) });
      }
      if (!selected) return null;
      return {
        target: selected.url,
        snapshot: { schemaVersion: 1, sourceUrl: url, sourceType: "own-notes", sourceTitle: "自分の記事", articles: [...articles.values()] }
      };
    }
    function captureArticleList(link, settings, url) {
      const list = globalThis.HikikomoriNoteArticleList, sourceType = list.sourceType(url);
      if (!sourceType || (sourceType === "home" && core.modeOf(settings) !== "social")) return null;
      if (sourceType === "own-notes") return captureOwnNotes(link, url, list);
      const preview = sourceType === "creator-magazines" ? magazinePreviewList(link, url) : null;
      const magazine = sourceType === "magazine" ? magazineListInfo(url) : preview;
      if (list.isMagazineSource(sourceType) && (!magazine || (sourceType === "magazine" && /[?#]/.test(url)))) return null;
      const scopes = preview ? [preview.row] : sourceType === "search" ? searchResultGrids(url, true) : [...doc.querySelectorAll("main")];
      if (!scopes.some(scope => scope.contains(link))) return null;
      const candidates = new Map(), sourcePage = core.pageKind(url);
      const likeAccount = magazine?.account ?? articleLikeAccount();
      let selected;
      for (const scope of scopes) {
        for (const anchor of scope.querySelectorAll("a[href]")) {
          if (!anchor.getAttribute("href").includes("/n/")) continue;
          if (anchor.closest("article, nav, footer, aside, [" + owned + "]")) continue;
          const content = anchor.parentElement, card = content?.parentElement;
          if (!card || !(card.classList.contains("grid-rows-subgrid") || isHomeArticleCard(card)) ||
              !anchor.classList.contains("absolute") ||
              !(anchor.classList.contains("inset-0") || anchor.classList.contains("-inset-2"))) continue;
          const title = content.querySelector("h3")?.textContent.trim();
          if (!title || !visible(anchor)) continue;
          const article = list.articleUrl(anchor.href);
          if (!article || (sourceType === "magazine" && new URL(article.url).searchParams.get("magazine_key") !== sourcePage.magazineId)) continue;
          const rule = settings.noteUserId && !settings.authorWarning ? core.authorRule(settings, article.userName) : null;
          if (rule?.action === "hide" && !core.isSelf(settings, article.userName)) continue;
          if (settings.hidePaidArticles && !isAllowedCard(card, anchor, settings) && hasPaidArticleIndicator(content)) continue;
          if (anchor === link) selected = article;
          const heart = likeAccount && [...card.querySelectorAll("button[aria-pressed]")].find(isNoteLikeButton);
          const liked = heart ? heart.getAttribute("aria-pressed") === "true" : undefined;
          const previous = candidates.get(article.articleId);
          if (previous) {
            if (previous.liked === undefined && liked !== undefined) previous.liked = liked;
            continue;
          }
          const author = [...card.querySelectorAll('a[data-name="avatar"]')].find(avatar => {
            try { return core.authorId(avatar.href).toLowerCase() === article.userName.toLowerCase(); } catch { return false; }
          });
          const authorName = author?.getAttribute("aria-label")?.replace(/のプロフィールへのリンク$/, "") || author?.querySelector("img")?.alt;
          const cover = [...card.querySelectorAll("img")].find(image => !image.closest('[data-name="avatar"]') && Number(image.getAttribute("width")) >= 100);
          candidates.set(article.articleId, { ...article, title, authorName, thumbnailUrl: list.thumbnail(cover?.src), liked });
        }
      }
      if (!selected) return null;
      // 複数のカードが同じ記事を示す場合、選択された記事には実際に開くURLを使う。
      candidates.get(selected.articleId).url = selected.url;
      const sourceTitle = magazine?.title || (sourceType === "search" ? new URL(url).searchParams.get("q")?.trim() : doc.title);
      return {
        target: selected.url, publicMagazine: magazine?.isPublic === true,
        snapshot: {
          schemaVersion: 1, sourceUrl: url, sourceType, sourceTitle,
          sourceHasMagazineEditLink: magazine?.editable === true,
          ...(magazine?.account && { magazineAccount: magazine.account }),
          ...(likeAccount && { likeAccount }), articles: [...candidates.values()]
        }
      };
    }
    function syncPaidCards(settings, url) {
      let active = false;
      try {
        const page = new URL(url);
        active = settings.enabled && settings.hidePaidArticles === true && page.origin === "https://note.com" &&
          !/^\/notes\/purchased(?:\/|$)/.test(page.pathname);
      } catch { /* 不明なURLでは解除 */ }
      const signature = JSON.stringify([active, url, settings.noteUserId, settings.authorDisplayRules, settings.authorWarning]);
      if (!paidDirty && paidSignature === signature) return;
      paidDirty = false; paidSignature = signature;
      const page = core.pageKind(url);
      syncPaidMembershipRecommendations(active && page?.type !== "profile" &&
        !(page?.type === "search" && new URL(url).searchParams.get("context") === "circle"));
      const next = new Map();
      if (active) {
        const modernCards = usesModernArticleCards(url);
        const prices = [...doc.querySelectorAll("span[class]")].filter(isArticlePrice);
        const locks = [...doc.querySelectorAll("path[d]")].filter(isMembershipLock);
        for (const indicator of [...prices, ...locks]) {
          let card = indicator.parentElement;
          for (let depth = 0; card && depth < 10; depth++, card = card.parentElement) {
            if (!card.classList.contains("grid-rows-subgrid") && !isMagazineCard(card) &&
                !(modernCards && isHomeArticleCard(card))) continue;
            if (!next.has(card) && isPaidCard(card, settings, modernCards)) next.set(card, paidCardContainer(card, modernCards));
            break;
          }
        }
        if (actions.stopPaidSearch && core.articleSearchContext(url) === "note" &&
            allSearchResultsArePaid(new Set(next.values()), url) && actions.stopPaidSearch(url)) return true;
      }
      for (const [card, container] of paidCards) {
        if (next.get(card) !== container) {
          container.removeAttribute(paidHidden); paidCards.delete(card);
        }
      }
      for (const [card, container] of next) {
        if (!container.hasAttribute(paidHidden)) container.setAttribute(paidHidden, "");
        paidCards.set(card, container);
      }
      return false;
    }
    function clearArticleAuthor() {
      articleAuthor?.remove(); articleAuthor = undefined; authorSignature = undefined;
      articleAuthorSearch?.remove(); articleAuthorSearch = undefined;
    }
    const sideProfiles = new Set();
    const sideProfileOffset = "data-hikikomori-note-side-profile-offset";
    const sideProfileFollowRoots = new Set();
    const sideProfileFollowHidden = "data-hikikomori-note-side-profile-follow-hidden";
    function syncSideProfileFollow(settings, url) {
      const current = new Set();
      if (settings.enabled && (core.isArticle(url) || core.isPreviewArticle(url))) {
        for (const profile of doc.querySelectorAll('[data-testid="side-creator-profile"]')) {
          const container = profile.parentElement;
          if (profile.closest("article") || profile.closest('[id="note-body"]') ||
              container?.tagName !== "DIV" || !["fixed", "top-24", "left-8"].every(name => container.classList.contains(name))) continue;
          if (!profile.hasAttribute(sideProfileFollowHidden)) profile.setAttribute(sideProfileFollowHidden, "");
          current.add(profile);
        }
      }
      for (const profile of sideProfileFollowRoots) if (!current.has(profile)) profile.removeAttribute(sideProfileFollowHidden);
      sideProfileFollowRoots.clear(); for (const profile of current) sideProfileFollowRoots.add(profile);
    }
    function syncSideProfiles(active) {
      const current = new Set();
      if (active) {
        for (const profile of doc.querySelectorAll('[data-testid="side-creator-profile"]')) {
          const container = profile.parentElement;
          if (profile.closest("article") || profile.closest('[id="note-body"]') ||
              container?.tagName !== "DIV" || !["fixed", "top-24", "left-8"].every(name => container.classList.contains(name))) continue;
          const offset = articleActions?.isConnected ? core.usesFollowing(currentSettings) ? "article-actions" : "article-actions-only" : articleAuthorSearch?.isConnected
            ? articleFollowing?.isConnected ? "author-search" : "author-search-only"
            : articleAuthor?.isConnected && articleFollowing?.isConnected ? "author" : "following";
          if (container.getAttribute(sideProfileOffset) !== offset) container.setAttribute(sideProfileOffset, offset);
          current.add(container);
        }
      }
      for (const container of sideProfiles) if (!current.has(container)) container.removeAttribute(sideProfileOffset);
      sideProfiles.clear(); for (const container of current) sideProfiles.add(container);
    }
    function syncArticleAuthor(article, url) {
      const preview = core.isPreviewArticle(url);
      let profileUrl = preview ? null : core.profileUrl(new URL(url).pathname.split("/")[1]);
      let author;
      for (const time of article.querySelectorAll("time")) {
        if (time.closest('[id="note-body"]')) continue;
        let region = time.parentElement;
        for (let depth = 0; region && region !== article && depth < 4; depth++, region = region.parentElement) {
          if (region.querySelector('[id="note-body"]')) break;
          const avatar = region.querySelector('[data-name="avatar"]');
          let candidateProfile = profileUrl;
          if (preview) {
            try {
              const link = avatar?.closest("a")?.href;
              if (core.pageKind(link)?.type !== "profile") continue;
              candidateProfile = core.profileUrl(core.normalizeUserId(link));
            } catch { continue; }
          }
          const name = [...region.querySelectorAll("a[href]")].find(a => a.href === candidateProfile && a.textContent.trim());
          if (!avatar || avatar.closest("a")?.href !== candidateProfile || !name) continue;
          let image = "";
          try {
            const source = new URL(avatar.querySelector("img")?.getAttribute("src"));
            if (source.protocol === "https:" && source.hostname === "assets.st-note.com") image = source.href;
          } catch { /* 画像が不明な場合は名前だけ表示する */ }
          profileUrl = candidateProfile;
          author = { name: name.textContent.trim(), image }; break;
        }
        if (author) break;
      }
      if (!author) { clearArticleAuthor(); return; }
      const searchUrl = authorSearchLinkUrl(core.normalizeUserId(profileUrl), currentSettings);
      const nextSignature = JSON.stringify([profileUrl, author, searchUrl]);
      if (authorSignature === nextSignature && articleAuthor?.isConnected && articleAuthorSearch?.isConnected) return;
      clearArticleAuthor();
      articleAuthor = doc.createElement("a"); articleAuthor.setAttribute(owned, "");
      articleAuthor.className = "hikikomori-note-article-author";
      articleAuthor.href = profileUrl;
      articleAuthor.setAttribute("title", author.name);
      articleAuthor.setAttribute("aria-label", `${author.name}のクリエーターページ`);
      if (author.image) {
        const image = doc.createElement("img"); image.setAttribute("src", author.image);
        image.setAttribute("alt", ""); image.setAttribute("width", "32"); image.setAttribute("height", "32");
        articleAuthor.append(image);
      }
      const name = doc.createElement("span"); name.textContent = author.name; articleAuthor.append(name);
      doc.body.append(articleAuthor); authorSignature = nextSignature;
      articleAuthorSearch = doc.createElement("a"); articleAuthorSearch.setAttribute(owned, "");
      articleAuthorSearch.className = "hikikomori-note-article-author-search";
      articleAuthorSearch.href = searchUrl;
      articleAuthorSearch.textContent = `＠${author.name}`;
      articleAuthorSearch.setAttribute("title", `${author.name}の新着記事を検索`);
      articleAuthorSearch.setAttribute("aria-label", `${author.name}の新着記事を検索`);
      doc.body.append(articleAuthorSearch);
    }
    function clearQuestionAuthor() {
      questionFollowing?.remove(); questionFollowing = undefined;
      questionAuthor?.remove(); questionAuthor = undefined; questionAuthorSignature = undefined;
      questionSelf?.remove(); questionSelf = undefined;
    }
    function membershipNavigationAuthor(page) {
      const owner = membershipOwner(), header = owner?.host.closest("header");
      const layout = [...(header?.children || [])].find(child => hasClasses(child, ["mx-auto", "max-w-[30rem]", "lg:flex", "lg:max-w-screen-lg"]));
      const main = doc.querySelector('main[id="main-content"]');
      const wrapper = [...(main?.children || [])].find(child => child.tagName === "DIV" && child.classList.contains("w-full"));
      const contents = [...(wrapper?.children || [])].filter(child => visible(child) &&
        hasClasses(child, ["mx-auto", "max-w-[30rem]", "lg:max-w-[58.75rem]"]));
      // ログイン後の本体では、本文の幅枠が main の祖先にある。
      if (!contents.length && wrapper && new URL(currentUrl).pathname.replace(/\/$/, "") === `/${page.user}/membership`) {
        const inner = main.parentElement, grid = inner?.parentElement, frame = grid?.parentElement;
        const pageRoot = header?.parentElement;
        const menu = pageRoot?.querySelector('nav[aria-label="メンバーシップページメニュー"]');
        const hasHomeLink = [...(menu?.querySelectorAll("a[href]") || [])].some(a =>
          a.href.replace(/\/$/, "") === `${core.profileUrl(page.user)}/membership`);
        if (inner?.tagName === "DIV" && hasClasses(grid, ["grid", "grid-cols-1", "gap-8"]) &&
            hasClasses(frame, ["mx-auto", "mt-4", "max-w-screen-lg", "px-4"]) &&
            frame.parentElement === pageRoot && hasHomeLink) contents.push(frame);
      }
      if (!owner || !contents.length || ![layout, ...contents].every(element => element && visible(element) &&
          Number.isFinite(element.getBoundingClientRect().left) && element.getBoundingClientRect().left >= 228)) return null;
      const suffix = "さんのクリエイターページ";
      const creator = [...owner.host.querySelectorAll("a[href]")].find(a =>
        a.href.replace(/\/$/, "") === core.profileUrl(page.user) && a.getAttribute("aria-label")?.endsWith(suffix) && a.querySelector("img"));
      if (!creator) return null;
      let name = "", image = "";
      try { name = core.authorName(creator.getAttribute("aria-label").slice(0, -suffix.length)); } catch { /* IDへ縮退 */ }
      try {
        const source = new URL(creator.querySelector("img").getAttribute("src"));
        if (source.protocol === "https:" && source.hostname === "assets.st-note.com" && !source.username && !source.password) image = source.href;
      } catch { /* 名前だけ表示 */ }
      return { name: name || `${page.user}のページ`, image };
    }
    function magazineNavigationAuthor(page) {
      const owner = magazineOwner(), root = owner?.host.parentElement, layout = root?.parentElement;
      const main = root?.closest("main");
      const content = [...(main?.children || [])].find(child => child !== layout &&
        !child.classList.contains("box-content") && hasClasses(child, ["mx-auto", "max-w-[58.75rem]"]));
      if (!owner || !hasClasses(root, ["box-border", "md:grid", "md:grid-cols-[27rem_1fr]"]) ||
          !hasClasses(layout, ["mx-auto", "box-content", "max-w-[58.75rem]", "md:px-4", "md:py-6"]) ||
          ![layout, content].every(element => element && visible(element) &&
            Number.isFinite(element.getBoundingClientRect().left) && element.getBoundingClientRect().left >= 228)) return null;
      const suffix = "のクリエイターページへ";
      const creator = [...root.querySelectorAll('a[data-name="avatar"]')].find(a =>
        a.href.replace(/\/$/, "") === core.profileUrl(page.user) && a.getAttribute("aria-label")?.endsWith(suffix));
      if (!creator) return null;
      let name = "", image = "";
      try { name = core.authorName(creator.getAttribute("aria-label").slice(0, -suffix.length)); } catch { /* IDへ縮退 */ }
      try {
        const source = new URL(creator.querySelector("img")?.getAttribute("src"));
        if (source.protocol === "https:" && source.hostname === "assets.st-note.com" && !source.username && !source.password) image = source.href;
      } catch { /* 名前だけ表示 */ }
      return { name: name || `${page.user}のページ`, image };
    }
    function syncQuestionAuthor(settings, url) {
      const membership = core.membershipPage(url);
      const kind = core.pageKind(url), magazine = kind?.type === "magazine" ? kind : null;
      const page = core.questionPage(url) || membership || magazine;
      if (!settings.enabled || !page || !doc.body || !win.matchMedia("(min-width: 1100px)").matches) { clearQuestionAuthor(); return; }
      let author;
      if (membership) author = membershipNavigationAuthor(page);
      else if (magazine) author = magazineNavigationAuthor(page);
      else {
        const main = doc.querySelector('main[id="main"]');
        const content = [...(main?.children || [])].find(child => hasClasses(child, ["mx-auto", "max-w-content-small"]));
        if (!content || !visible(content) || content.getBoundingClientRect().left < 228) { clearQuestionAuthor(); return; }
        for (const region of doc.querySelectorAll('div[class~="max-w-content-small"]')) {
          if (region.closest("article") || region.closest(`[${owned}]`) || !visible(region) || region.getBoundingClientRect().left < 228) continue;
          const account = [...region.querySelectorAll('a[aria-label="note アカウント"]')].some(a => {
            try { return core.authorId(a.href).toLowerCase() === page.user.toLowerCase(); } catch { return false; }
          });
          if (!account) continue;
          for (const avatar of region.querySelectorAll('[data-name="avatar"]')) {
            if (avatar.closest(`[${owned}]`)) continue;
            const link = avatar.closest("a"), owner = link && core.questionPage(link.href);
            if (link) {
              if (!owner || owner.user.toLowerCase() !== page.user.toLowerCase() || owner.questionId) continue;
            } else if (page.questionId || avatar.tagName !== "DIV" || avatar.closest("main")) continue;
            const image = avatar.querySelector("img");
            if (!image) continue;
            let name = "", source = "";
            try {
              const alt = image.getAttribute("alt") || "";
              name = core.authorName(link ? alt.replace(/ のアイコン$/, "") : alt);
            } catch { /* IDへ縮退 */ }
            try {
              const url = new URL(image.getAttribute("src"));
              if (url.protocol === "https:" && url.hostname === "assets.st-note.com" && !url.username && !url.password) source = url.href;
            } catch { /* 名前だけ表示 */ }
            author = { name: name || `${page.user}のページ`, image: source }; break;
          }
          if (author) break;
        }
      }
      if (!author) { clearQuestionAuthor(); return; }
      const selfUrl = core.profileUrl(settings.noteUserId);
      const showFollowing = core.usesFollowing(settings);
      const signature = JSON.stringify([membership ? "membership" : magazine ? "magazine" : "question", page.user, page.magazineId, author, selfUrl, showFollowing]);
      if (questionAuthor?.isConnected && (!selfUrl || questionSelf?.isConnected) &&
          (!showFollowing || questionFollowing?.isConnected) && questionAuthorSignature === signature) return;
      clearQuestionAuthor();
      if (showFollowing) {
        questionFollowing = followingLink(); questionFollowing.setAttribute(owned, "");
        questionFollowing.className = "hikikomori-note-question-following";
        doc.body.append(questionFollowing);
      }
      questionAuthor = doc.createElement("a"); questionAuthor.setAttribute(owned, ""); questionAuthor.className = "hikikomori-note-question-author";
      if (showFollowing) questionAuthor.setAttribute("data-hikikomori-note-question-following", "");
      questionAuthor.href = core.profileUrl(page.user); questionAuthor.setAttribute("title", author.name);
      questionAuthor.setAttribute("aria-label", `${author.name}のクリエーターページ`);
      if (author.image) {
        const image = doc.createElement("img"); image.setAttribute("src", author.image); image.setAttribute("alt", "");
        image.setAttribute("width", "32"); image.setAttribute("height", "32"); questionAuthor.append(image);
      }
      const name = doc.createElement("span"); name.textContent = author.name; questionAuthor.append(name);
      doc.body.append(questionAuthor); questionAuthorSignature = signature;
      if (selfUrl) {
        questionSelf = doc.createElement("a"); questionSelf.setAttribute(owned, "");
        questionSelf.className = "hikikomori-note-question-self";
        if (showFollowing) questionSelf.setAttribute("data-hikikomori-note-question-following", "");
        questionSelf.href = selfUrl; questionSelf.textContent = "自分のクリエーターページ";
        doc.body.append(questionSelf);
      }
    }
    function clearArticleActions() {
      articleActions?.remove(); articleActions = undefined; articleActionsKey = undefined;
      articleAdjacentState?.controller?.abort(); articleAdjacentState = undefined;
    }
    function currentArticleBody(articleId) {
      const article = doc.querySelector('article[id="note-article"]'), bodies = article?.querySelectorAll('[id="note-body"]');
      const body = bodies?.length === 1 ? bodies[0] : null, region = body?.closest('[data-note-key]');
      return body?.getAttribute("data-name") === "body" && article.contains(region) &&
        region?.getAttribute("data-note-key") === articleId && visible(body) ? body : null;
    }
    function currentArticleLikeButtons(body) {
      // 右下の公式操作バーは article の外に描画される。
      const bar = [...doc.querySelectorAll('div[class~="fixed"]')].find(element =>
        hasClasses(element, ["bottom-0", "right-4"]) && !element.closest(`article, [${owned}]`) && guestHeaderVisible(element) &&
        element.querySelector('[aria-label="記事を追加"]') && element.querySelector('[aria-label="シェア"]'));
      const region = body.closest("[data-note-key]");
      const footer = [...region.closest("article").children].find(element => element.tagName === "FOOTER");
      const inline = [...region.querySelectorAll("button[aria-pressed]")].filter(button =>
        !body.contains(button) && button.closest("[data-note-key]") === region);
      return [...inline, ...(footer?.querySelectorAll("button[aria-pressed]") ?? []),
        ...(bar?.querySelectorAll("button[aria-pressed]") ?? [])].filter(button =>
        isNoteLikeButton(button) && !button.closest(`[data-comment-id], aside, [role="dialog"], [${owned}]`));
    }
    function articleAdjacentSource(url) {
      try {
        const source = globalThis.HikikomoriNoteArticles.adjacentPage(url);
        return currentArticleBody(source.articleId) ? source : null;
      } catch { return null; }
    }
    function articleAdjacent(url) {
      const found = { previous: [], next: [] }, result = {};
      let current;
      try { current = globalThis.HikikomoriNoteArticles.page(url); } catch { return result; }
      if (!articleAdjacentSource(url)) return result;
      const article = doc.querySelector('article[id="note-article"]'), body = article?.querySelector('[id="note-body"]');
      if (body?.closest('[data-note-key]')?.getAttribute('data-note-key') !== current.articleId) return result;
      for (const card of doc.querySelectorAll('div[class~="basis-1/2"]')) {
        if (!hasClasses(card, ["relative", "flex", "min-w-0", "items-center", "gap-2", "py-4"]) ||
            !hasClasses(card.parentElement, ["flex"]) || !visible(card) || card.closest('[id="note-body"]') || card.closest(`[${owned}]`) ||
            (article.closest("main") && card.closest("main") !== article.closest("main"))) continue;
        const scope = card.closest('[data-note-key]');
        if (scope && scope.getAttribute('data-note-key') !== current.articleId) continue;
        const text = [...card.children].find(n => n.tagName === "DIV" && n.classList.contains("min-w-0"));
        const paragraphs = text && [...text.children].filter(n => n.tagName === "P");
        if (paragraphs?.length !== 2) continue;
        const label = paragraphs[0].textContent.trim(), direction = label === "前の記事" ? "previous" : label === "次の記事" ? "next" : null;
        const links = [...card.children].filter(n => n.tagName === "A" && hasClasses(n, ["absolute", "inset-0"]));
        if (!direction || links.length !== 1) continue;
        const link = links[0], title = paragraphs[1].textContent.trim();
        if (!title || link.getAttribute("title") !== title || link.getAttribute("aria-label") !== title || link.getAttribute("target") !== "_self") continue;
        try {
          const target = globalThis.HikikomoriNoteArticles.adjacentPage(new URL(link.getAttribute("href"), url).href);
          if (target.url.split("?")[0] !== current.url) found[direction].push({ url: target.url, title });
        } catch { /* 記事以外や外部サイトへのリンクは使わない。 */ }
      }
      for (const direction of ["previous", "next"]) if (found[direction].length === 1) result[direction] = found[direction][0];
      return result;
    }
    function resolvedArticleAdjacent(url) {
      const source = articleAdjacentSource(url);
      if (!source) return {};
      const cached = articleAdjacentState?.url === source.url ? articleAdjacentState.value : null;
      return { ...cached, ...articleAdjacent(url) };
    }
    function syncArticleAdjacent(wrapper, url) {
      const source = articleAdjacentSource(url);
      if (source && typeof actions.loadArticleAdjacent === "function" && articleAdjacentState?.url !== source.url) {
        articleAdjacentState?.controller?.abort();
        const controller = typeof win.AbortController === "function" ? new win.AbortController() : null;
        const state = { url: source.url, value: {}, loading: true, controller }; articleAdjacentState = state;
        Promise.resolve().then(() => {
          if (disposed || articleAdjacentState !== state || state.controller?.signal.aborted) return {};
          return actions.loadArticleAdjacent(source.url, state.controller?.signal);
        }).then(value => {
          if (!disposed && articleAdjacentState === state && articleAdjacentSource(win.location?.href || currentUrl)?.url === state.url) { state.value = value; state.loading = false; }
        }, () => {
          if (articleAdjacentState === state) { state.loading = false; state.failed = true; }
        }).then(() => {
          if (!disposed && articleAdjacentState === state && articleActions?.isConnected) syncArticleAdjacent(articleActions, currentUrl);
        });
      }
      const adjacent = resolvedArticleAdjacent(url);
      for (const link of wrapper.querySelectorAll('a[data-hikikomori-note-adjacent]')) {
        const target = adjacent[link.getAttribute('data-hikikomori-note-adjacent')];
        if (target) {
          if (link.getAttribute("href") !== target.url) link.setAttribute("href", target.url);
          if (link.getAttribute("title") !== target.title) link.setAttribute("title", target.title);
          if (link.hasAttribute("aria-disabled")) link.removeAttribute("aria-disabled");
        } else {
          if (link.hasAttribute("href")) link.removeAttribute("href");
          if (link.getAttribute("aria-disabled") !== "true") link.setAttribute("aria-disabled", "true");
          const title = articleAdjacentState?.url === source?.url && articleAdjacentState?.loading ? "前後の記事を取得しています…" :
            articleAdjacentState?.url === source?.url && articleAdjacentState?.failed ? "前後の記事を取得できませんでした。ページを再読み込みしてください" : "前後の記事のリンクがありません";
          if (link.getAttribute("title") !== title) link.setAttribute("title", title);
        }
      }
    }
    function articlePublicationDate() {
      const region = doc.querySelector('article[id="note-article"]')?.querySelector('[id="note-body"]')?.closest('[data-note-key]');
      const dates = new Set();
      for (const time of region?.querySelectorAll("time") || []) {
        if (time.closest('[id="note-body"]') || !visible(time)) continue;
        const value = time.getAttribute("datetime") || "", day = value.slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(value) || !Number.isFinite(Date.parse(value))) continue;
        if (new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) === day) dates.add(day);
      }
      return dates.size === 1 ? [...dates][0] : "";
    }
    function syncArticleTagAction(wrapper) {
      const existing = wrapper.querySelector("[data-hikikomori-note-article-tags]");
      if (!tagDialog || !core.usesTags(currentSettings)) { existing?.remove(); return; }
      if (existing) return;
      const status = wrapper.querySelector('span[role="status"]');
      const tags = doc.createElement("button"); tags.type = "button"; tags.textContent = "記事タグを確認";
      tags.setAttribute("data-hikikomori-note-article-tags", "");
      tags.onclick = () => {
        if (disposed || !currentSettings?.enabled || !core.usesTags(currentSettings) || !tags.isConnected) return;
        try {
          const url = win.location?.href || currentUrl;
          const articles = globalThis.HikikomoriNoteArticles;
          if (articles.page(url).url !== articles.page(currentUrl).url) throw new Error("現在の記事を確認してください。");
          const candidates = discovery.articleTags(doc, url);
          status.textContent = candidates.length ? "" : "この記事のタグはありません。";
          if (candidates.length) { discoveryUrl = url; tagDialog.open(candidates, currentSettings); }
        } catch (error) { status.textContent = error.message || "記事タグを取得できませんでした。"; }
      };
      wrapper.append(tags, status);
    }
    function syncArticleActions(show, url) {
      if (!show || !core.isArticle(url) || typeof actions.copyArticle !== "function" || !globalThis.HikikomoriNoteArticles) { clearArticleActions(); return; }
      let key;
      try { key = globalThis.HikikomoriNoteArticles.adjacentPage(url).url; }
      catch {
        try { key = globalThis.HikikomoriNoteArticles.page(url).url + "|invalid-context"; }
        catch { clearArticleActions(); return; }
      }
      if (key !== articleActionsKey) { clearArticleActions(); articleActionsKey = key; }
      if (articleActions?.isConnected) {
        if (core.usesFollowing(currentSettings)) articleActions.removeAttribute("data-hikikomori-note-actions-only");
        else articleActions.setAttribute("data-hikikomori-note-actions-only", "");
        syncArticleTagAction(articleActions);
        syncArticleAdjacent(articleActions, url); return;
      }
      const wrapper = doc.createElement("div"), copy = doc.createElement("button"), status = doc.createElement("span");
      wrapper.setAttribute(owned, ""); wrapper.className = "hikikomori-note-article-actions";
      if (!core.usesFollowing(currentSettings)) wrapper.setAttribute("data-hikikomori-note-actions-only", "");
      copy.type = "button"; copy.textContent = "記事全文を取得";
      copy.setAttribute("title", "現在閲覧できる記事のタイトル・著者名・投稿日・URL・本文をクリップボードへコピーします");
      status.setAttribute("role", "status");
      const articles = globalThis.HikikomoriNoteArticles;
      copy.onclick = async () => {
        if (disposed || copy.disabled || !wrapper.isConnected || !currentSettings?.enabled) return;
        const targetUrl = win.location?.href || currentUrl;
        const sameArticle = () => {
          try { return wrapper.isConnected && articleActions === wrapper && articles.page(win.location?.href || currentUrl).url === articles.page(targetUrl).url; }
          catch { return false; }
        };
        copy.disabled = true; status.textContent = "記事を取得しています…";
        try {
          const article = articles.extract(doc, win, targetUrl);
          try { await actions.copyArticle(article, articlePublicationDate()); }
          catch { throw new Error("クリップボードへのコピーに失敗しました。ページを選択してから、もう一度お試しください。"); }
          if (sameArticle()) status.textContent = "記事全文をクリップボードにコピーしました。";
        } catch (error) { if (sameArticle()) status.textContent = error.message || "記事を取得できませんでした。コピーは行いません。"; }
        finally { copy.disabled = false; }
      };
      for (const [direction, text] of [["previous", "◀ 前の記事"], ["next", "次の記事 ▶"]]) {
        const link = doc.createElement("a"); link.textContent = text; link.setAttribute("data-hikikomori-note-adjacent", direction);
        link.setAttribute("target", "_self"); link.setAttribute("role", "link");
        link.onclick = event => {
          const source = win.location?.href || currentUrl;
          const target = !disposed && currentSettings?.enabled && wrapper.isConnected && resolvedArticleAdjacent(source)[direction];
          if (!target || target.url !== link.getAttribute("href")) { event.preventDefault(); if (!disposed && wrapper.isConnected) syncArticleAdjacent(wrapper, source); return; }
          if (event.ctrlKey || event.shiftKey) actions.carryModifiedArticleList?.(link, event);
        };
        wrapper.append(link);
      }
      wrapper.append(copy, status);
      syncArticleTagAction(wrapper);
      doc.body.append(wrapper); articleActions = wrapper;
      syncArticleAdjacent(wrapper, url);
    }
    function syncArticleFollowing(settings, url) {
      const article = doc.querySelector('article[id="note-article"]');
      const articlePage = core.isArticle(url) || core.isPreviewArticle(url);
      const eligible = settings.enabled && articlePage && article && visible(article) && doc.body;
      const desktop = eligible && win.matchMedia("(min-width: 1100px)").matches && article.getBoundingClientRect().left >= 228;
      if (articleMobile && (desktop || !eligible || !articleMobile.isConnected || !mobile || logoContainer(mobile.logo) !== mobile.parent)) {
        for (const node of [articleRow || articleFollowing, articleFavoriteContext()?.block, articleAuthor, articleAuthorSearch, articleActions]) {
          if (node && node.parentElement !== doc.body) doc.body.append(node);
        }
      }
      const panel = articlePage ? syncMobile(Boolean(eligible && !desktop), url) : null;
      const show = eligible && (desktop || panel);
      syncArticleActions(show, url);
      if (!show) {
        articleFollowing?.remove(); articleFollowing = undefined; clearArticleAuthor();
        articleRow?.remove(); articleRow = undefined;
        articleFavoriteContext()?.block.remove();
        articleMobile?.remove(); articleMobile = undefined; syncSideProfiles(false); return;
      }
      if (!core.usesFollowing(settings)) { articleFollowing?.remove(); articleFollowing = undefined; }
      else if (!articleFollowing?.isConnected) {
        articleFollowing = followingLink();
        articleFollowing.setAttribute(owned, "");
        articleFollowing.className = "hikikomori-note-article-following";
        doc.body.append(articleFollowing);
      }
      const favorite = articleFavoriteContext();
      if (favorite && articleFollowing) {
        if (!articleRow) {
          articleRow = doc.createElement("div"); articleRow.setAttribute(owned, "");
          articleRow.className = "hikikomori-note-article-following-row"; doc.body.append(articleRow);
        }
        if (favorite.toggle.parentElement !== articleRow) articleRow.prepend(favorite.toggle);
        if (articleFollowing.parentElement !== articleRow) articleRow.append(articleFollowing);
      } else {
        if (articleFollowing?.parentElement === articleRow && articleRow) doc.body.append(articleFollowing);
        articleRow?.remove(); articleRow = undefined;
      }
      syncArticleAuthor(article, url);
      if (articleAuthor) {
        if (articleFollowing?.isConnected) articleAuthor.classList.remove("hikikomori-note-article-author-only");
        else articleAuthor.classList.add("hikikomori-note-article-author-only");
      }
      if (articleAuthorSearch) {
        if (articleFollowing?.isConnected) articleAuthorSearch.classList.remove("hikikomori-note-article-author-search-only");
        else articleAuthorSearch.classList.add("hikikomori-note-article-author-search-only");
      }
      if (panel) {
        if (!articleMobile?.isConnected || articleMobile.parentElement !== panel) {
          articleMobile?.remove(); articleMobile = doc.createElement("nav"); articleMobile.setAttribute(owned, "");
          articleMobile.className = "hikikomori-note-article-mobile";
          articleMobile.setAttribute("aria-label", "記事ナビゲーション"); panel.append(articleMobile);
        }
        // 同じ操作部品を移し、コピー中の状態と前後記事キャッシュを維持する。
        const ordered = [articleRow || articleFollowing, articleFavoriteContext()?.block, articleAuthor, articleAuthorSearch, articleActions].filter(Boolean);
        if (ordered.some((node, index) => articleMobile.children[index] !== node)) articleMobile.append(...ordered);
      } else {
        for (const node of [articleRow || articleFollowing, articleFavoriteContext()?.block, articleAuthor, articleAuthorSearch, articleActions]) {
          if (node && node.parentElement !== doc.body) doc.body.append(node);
        }
        articleMobile?.remove(); articleMobile = undefined;
      }
      syncSideProfiles(Boolean(desktop && (articleFollowing?.isConnected || articleAuthor?.isConnected || articleActions?.isConnected)));
    }
    function isRecommendations(element) {
      if (element.tagName !== "DIV" || !element.classList.contains("pt-6") ||
          element.closest("article") || element.closest('[id="note-body"]') || element.children.length !== 2) return false;
      const [title, list] = element.children;
      const headings = [...element.querySelectorAll("h2")];
      return title.tagName === "DIV" && title.children.length === 1 && headings.length === 1 &&
        title.children[0] === headings[0] && headings[0].textContent.trim() === "あなたへのおすすめ" &&
        list.tagName === "ASIDE" && (list.getAttribute("aria-label") === "記事" ||
          (list.classList.contains("p-8") && ["true", "false"].includes(list.getAttribute("aria-busy"))));
    }
    const recommendationRoots = new Set();
    const recommendationRoot = "hikikomori-note-recommendations-root";
    const notesPromotionRoots = new Set();
    const homeBanners = new Set();
    const homeBannerHidden = "data-hikikomori-note-home-banner-hidden";
    let homeBannersDirty = true, homeBannersSignature;
    function syncHomeBanners(settings, url) {
      const active = settings.enabled && settings.hideArticleRecommendations && core.isHome(url);
      const signature = JSON.stringify([Boolean(active), url]);
      if (!homeBannersDirty && signature === homeBannersSignature) return;
      homeBannersDirty = false; homeBannersSignature = signature;
      const targets = new Set();
      if (active) {
        for (const image of doc.querySelectorAll('img[width="960"]')) {
          if (!image.getAttribute("alt") || image.closest("article") || image.closest('[id="note-body"]') || image.closest(`[${owned}]`)) continue;
          let source;
          try { source = new URL(image.getAttribute("src")); } catch { continue; }
          if (source.origin !== "https://assets.st-note.com" || !source.pathname.startsWith("/poc-image/manual/production/")) continue;
          const banner = image.parentElement;
          if (banner?.tagName !== "DIV" || !hasClasses(banner, ["relative", "mx-auto", "max-w-[960px]"])) continue;
          if (![...banner.children].some(link => {
            if (link.tagName !== "A" || !hasClasses(link, ["absolute", "inset-0"]) || !link.getAttribute("title") || !link.getAttribute("aria-label")) return false;
            try { return new URL(link.href).origin === "https://note.com"; } catch { return false; }
          })) continue;
          const padding = banner.parentElement, row = padding?.parentElement;
          const wholeRow = padding?.tagName === "DIV" && hasClasses(padding, ["px-4", "lg:px-0"]) && padding.children.length === 1 &&
            row?.tagName === "DIV" && row.classList.contains("mb-5") && row.children.length === 1;
          targets.add(wholeRow ? row : banner);
        }
      }
      for (const target of homeBanners) if (!targets.has(target)) target.removeAttribute(homeBannerHidden);
      homeBanners.clear();
      for (const target of targets) { if (!target.hasAttribute(homeBannerHidden)) target.setAttribute(homeBannerHidden, ""); homeBanners.add(target); }
    }
    const notesPromotionRoot = "data-hikikomori-note-notes-promotions";
    let notesPromotionsDirty = true, notesPromotionsSignature;
    const membershipExamples = new Set();
    const membershipExamplesHidden = "data-hikikomori-note-membership-examples-hidden";
    let membershipExamplesDirty = true, membershipExamplesSignature;
    const magazinePromotions = new Set();
    const magazinePromotionHidden = "data-hikikomori-note-magazine-promotion-hidden";
    let magazinePromotionsDirty = true, magazinePromotionsSignature;
    function hasClasses(element, names) { return Boolean(element && names.every(name => element.classList.contains(name))); }
    function notesBanner(block) {
      if (block.tagName !== "DIV" || !hasClasses(block, ["hidden", "md:block"])) return false;
      return [...block.children].some(scroller => scroller.tagName === "DIV" &&
        hasClasses(scroller, ["flex", "flex-nowrap", "gap-2", "overflow-x-auto", "md:flex-wrap"]) &&
        [...scroller.children].some(card => card.tagName === "DIV" &&
          hasClasses(card, ["relative", "flex", "w-60", "min-w-60", "items-stretch", "md:w-full"]) &&
          [...card.children].some(child => child.tagName === "IMG" && child.getAttribute("alt")) &&
          [...card.children].some(child => {
            if (child.tagName !== "A" || !hasClasses(child, ["absolute", "inset-0"]) || !child.getAttribute("aria-label") || !child.getAttribute("title")) return false;
            try { return new URL(child.href).origin === "https://note.com"; } catch { return false; }
          })));
    }
    function notesSuggestion(group) {
      if (group.tagName !== "DIV" || !hasClasses(group, ["flex", "flex-col", "gap-4"])) return false;
      function matchesPanel(block, wrapped = false) {
        const desktop = block.tagName === "SECTION" && hasClasses(block, ["hidden", "rounded-lg", "bg-surface-normal", "p-6", "md:block"]);
        const mobile = block.tagName === "DIV" && hasClasses(block, ["border-border-default", "border-b", "bg-background-primary", "md:hidden"]);
        if (!desktop && !mobile) return false;
        const title = desktop ? [...block.children].find(n => n.tagName === "H2") : block.querySelector("summary");
        return title?.textContent.trim() === "あなたへの提案" && [...block.querySelectorAll("a[href]")].some(a => {
          try {
            const url = new URL(a.href);
            return wrapped
              ? url.origin === "https://www.help-note.com" && /^\/hc\/ja\/articles\/61862132738969(?:-.*)?$/.test(url.pathname)
              : url.origin === "https://note.com" && url.pathname === "/monetization-guide";
          } catch { return false; }
        });
      }
      return [...group.children].some(block => matchesPanel(block) ||
        (block.tagName === "DIV" && [...block.children].some(panel => matchesPanel(panel, true))));
    }
    function syncNotesPromotions(settings, url) {
      let active = false;
      try { const page = new URL(url); active = settings.enabled && settings.hideArticleRecommendations && page.origin === "https://note.com" && /^\/notes\/?$/.test(page.pathname); } catch { /* 不明なURLでは解除 */ }
      const signature = JSON.stringify([Boolean(active), url]);
      if (!notesPromotionsDirty && notesPromotionsSignature === signature) return;
      notesPromotionsDirty = false; notesPromotionsSignature = signature;
      const current = new Set();
      if (active) {
        for (const root of doc.querySelectorAll("div[class]")) {
          if (!hasClasses(root, ["flex", "flex-col", "gap-4"]) || root.closest("article") || root.closest('[id="note-body"]') || root.closest(`[${owned}]`)) continue;
          if (![...root.children].some(block => notesBanner(block) || notesSuggestion(block))) continue;
          if (!root.hasAttribute(notesPromotionRoot)) root.setAttribute(notesPromotionRoot, "");
          current.add(root);
        }
      }
      for (const root of notesPromotionRoots) if (!current.has(root)) root.removeAttribute(notesPromotionRoot);
      notesPromotionRoots.clear(); for (const root of current) notesPromotionRoots.add(root);
    }
    function syncMembershipExamples(settings, url) {
      let active = false;
      try {
        const page = new URL(url);
        active = settings.enabled && (settings.hidePaidArticles || settings.hideArticleRecommendations) &&
          page.origin === "https://note.com" && /^\/membership\/settings(?:\/manage)?\/?$/.test(page.pathname);
      } catch { /* 不明なURLでは解除 */ }
      const signature = JSON.stringify([Boolean(active), url]);
      if (!membershipExamplesDirty && membershipExamplesSignature === signature) return;
      membershipExamplesDirty = false; membershipExamplesSignature = signature;
      const targets = new Set();
      if (active) {
        for (const aside of doc.querySelectorAll("aside")) {
          if (!hasClasses(aside, ["order-2", "w-full", "flex-none", "md:order-3"]) ||
              aside.closest("article") || aside.closest('[id="note-body"]') || aside.closest(`[${owned}]`)) continue;
          for (const group of aside.children) {
            if (group.tagName !== "DIV" || !hasClasses(group, ["flex", "flex-col", "gap-y-4"])) continue;
            for (const box of group.children) {
              if (box.tagName !== "DIV" || !hasClasses(box, ["flex", "flex-col", "gap-y-4", "bg-background-primary", "p-4", "md:p-6"]) ||
                  ![...box.querySelectorAll("summary")].some(title => title.textContent.trim() === "参考事例")) continue;
              const search = [...box.querySelectorAll("form")].some(form => {
                try {
                  const action = new URL(form.getAttribute("action"), "https://note.com");
                  return action.origin === "https://note.com" && action.pathname === "/search" && form.getAttribute("method")?.toLowerCase() === "get" &&
                    [...form.querySelectorAll('input[name="context"]')].some(input => input.getAttribute("type") === "hidden" && input.getAttribute("value") === "circle");
                } catch { return false; }
              });
              if (!search) continue;
              // 参考事例だけのカラムなら余白も隠す。別の設定枠が混ざる場合は事例枠だけに留める。
              targets.add(aside.children.length === 1 && group.children.length === 1 ? aside : box);
            }
          }
        }
      }
      for (const target of membershipExamples) if (!targets.has(target)) target.removeAttribute(membershipExamplesHidden);
      membershipExamples.clear();
      for (const target of targets) { if (!target.hasAttribute(membershipExamplesHidden)) target.setAttribute(membershipExamplesHidden, ""); membershipExamples.add(target); }
    }
    function magazinePromotion(block) {
      if (block.tagName !== "DIV") return false;
      if (hasClasses(block, ["relative", "mx-2", "flex", "overflow-hidden", "rounded-lg", "md:mx-0"])) {
        const image = [...block.children].some(node => {
          if (node.tagName !== "IMG" || !node.getAttribute("alt")) return false;
          try { const url = new URL(node.getAttribute("src")); return url.origin === "https://assets.st-note.com" && url.pathname.startsWith("/poc-image/manual/"); } catch { return false; }
        });
        return image && [...block.children].some(node => {
          if (node.tagName !== "A" || !hasClasses(node, ["absolute", "inset-0"]) || !node.getAttribute("aria-label") || !node.getAttribute("title")) return false;
          try { const url = new URL(node.href); return url.origin === "https://note.com" && url.pathname === "/lp/membership/start"; } catch { return false; }
        });
      }
      return hasClasses(block, ["rounded-lg", "bg-background-primary", "p-6"]) &&
        [...block.children].some(node => node.tagName === "H3" && node.textContent.trim() === "マガジンをもっと活用するには") &&
        [...block.querySelectorAll("a[href]")].some(link => {
          try {
            const url = new URL(link.href);
            return (url.origin === "https://help-note.com" && url.pathname.startsWith("/hc/ja/articles/")) ||
              (url.origin === "https://note.com" && /^\/notemag\/n\/n[a-zA-Z0-9]+\/?$/.test(url.pathname));
          } catch { return false; }
        });
    }
    function syncMagazinePromotions(settings, url) {
      let active = false;
      try { const page = new URL(url); active = settings.enabled && settings.hideArticleRecommendations && page.origin === "https://note.com" && /^\/magazines\/(?:all|my|follow|editable|readable)\/?$/.test(page.pathname); } catch { /* 不明なURLでは解除 */ }
      const signature = JSON.stringify([Boolean(active), url]);
      if (!magazinePromotionsDirty && magazinePromotionsSignature === signature) return;
      magazinePromotionsDirty = false; magazinePromotionsSignature = signature;
      const targets = new Set();
      if (active) for (const aside of doc.querySelectorAll("aside")) {
        if (!hasClasses(aside, ["w-full", "[grid-area:aside]", "md:max-w-[17.5rem]"]) || aside.closest("article") || aside.closest('[id="note-body"]') || aside.closest(`[${owned}]`)) continue;
        for (const group of aside.children) {
          if (group.tagName !== "DIV" || !hasClasses(group, ["space-y-2", "md:space-y-4"])) continue;
          const blocks = [...group.children].filter(magazinePromotion);
          if (blocks.length && blocks.length === group.children.length && aside.children.length === 1) targets.add(aside);
          else for (const block of blocks) targets.add(block);
        }
      }
      for (const target of magazinePromotions) if (!targets.has(target)) target.removeAttribute(magazinePromotionHidden);
      magazinePromotions.clear();
      for (const target of targets) { if (!target.hasAttribute(magazinePromotionHidden)) target.setAttribute(magazinePromotionHidden, ""); magazinePromotions.add(target); }
    }
    const articleRecommendationsHidden = "data-hikikomori-note-article-recommendations-hidden";
    const articleTailBoundary = "data-hikikomori-note-article-tail-boundary";
    let articleTailStart;
    function syncArticleTail(root) {
      let start, mode;
      if (root && ![...root.querySelectorAll('section[aria-labelledby="comment"]')].some(section =>
        !section.closest('[id="note-body"]') && !section.closest(`[${owned}]`))) {
        for (const footer of root.children) {
          if (footer.tagName !== "DIV" || !hasClasses(footer, ["border-t", "print:hidden"]) || footer.hasAttribute(owned)) continue;
          const group = [...footer.children].find(node => hasClasses(node, ["divide-y", "divide-border-default"]));
          if (!group || group.hasAttribute(owned)) continue;
          const sections = [...group.children].filter(node => node.tagName === "SECTION" && !node.hasAttribute(owned));
          const navigation = sections.findLast(section => [...section.querySelectorAll('div[class~="basis-1/2"]')].some(card =>
            card.parentElement?.parentElement === section && hasClasses(card, ["relative", "flex"]) &&
            card.parentElement.classList.contains("flex") &&
            [...card.children].some(link => link.tagName === "A" && link.getAttribute("target") === "_self" &&
              hasClasses(link, ["absolute", "inset-0"]) && core.isArticle(link.href)) &&
            [...card.querySelectorAll("p")].some(label => ["前の記事", "次の記事"].includes(label.textContent.trim()))));
          start = navigation || sections.find(section => section.children[0]?.tagName === "H2" &&
            section.children[0].textContent.trim() === "ピックアップされています");
          if (start) { mode = navigation ? "after" : "start"; break; }
        }
      }
      if (articleTailStart !== start) articleTailStart?.removeAttribute(articleTailBoundary);
      if (start && start.getAttribute(articleTailBoundary) !== mode) start.setAttribute(articleTailBoundary, mode);
      articleTailStart = start;
    }
    function syncRecommendations(active) {
      const documentRoot = doc.documentElement || doc.root;
      if (documentRoot && documentRoot.hasAttribute(articleRecommendationsHidden) !== active) {
        if (active) documentRoot.setAttribute(articleRecommendationsHidden, "");
        else documentRoot.removeAttribute(articleRecommendationsHidden);
      }
      const article = doc.querySelector('article[id="note-article"]');
      const root = article?.parentElement;
      const nextRoot = active && root?.tagName === "DIV" && !root.closest("article") && !root.closest('[id="note-body"]') ? root : null;
      for (const previous of recommendationRoots) {
        if (previous !== nextRoot || !previous.isConnected) { previous.classList.remove(recommendationRoot); recommendationRoots.delete(previous); }
      }
      if (nextRoot && !recommendationRoots.has(nextRoot)) { nextRoot.classList.add(recommendationRoot); recommendationRoots.add(nextRoot); }
      syncArticleTail(nextRoot);
      for (const element of recommendations) {
        if (!active || !element.isConnected || !isRecommendations(element)) {
          element.removeAttribute(recommendationsHidden); recommendations.delete(element);
        }
      }
      if (!active) return;
      for (const heading of doc.querySelectorAll("h2")) {
        if (heading.textContent.trim() !== "あなたへのおすすめ") continue;
        const element = heading.parentElement?.parentElement;
        if (element && isRecommendations(element) && !recommendations.has(element)) {
          element.setAttribute(recommendationsHidden, ""); recommendations.add(element);
        }
      }
    }
    const tips = new Map();
    let tipsDirty = true, tipsSignature;
    function compactTipContainer(outer) {
      if (!outer.isConnected || outer.closest(`[${owned}]`) ||
          !hasClasses(outer, ["mb-4", "empty:hidden", "sm:mb-8", "print:hidden"])) return null;
      const group = outer.children[0], content = group?.children[0], banner = content?.children[0];
      if (banner?.tagName !== "DIV" || !hasClasses(banner, ["relative", "flex", "justify-between", "bg-background-secondary", "p-3"]) ||
          banner.children.length !== 3) return null;
      const [message, actions, pointer] = banner.children;
      const buttonGroup = actions.children[0], button = buttonGroup?.children[0];
      if (message.tagName !== "P" || pointer.tagName !== "SPAN" || !hasClasses(pointer, ["absolute", "top-full", "border-t-background-secondary"]) ||
          actions.tagName !== "DIV" || actions.children.length !== 1 || buttonGroup?.tagName !== "DIV" || buttonGroup.children.length !== 1 ||
          button?.tagName !== "BUTTON" || button.getAttribute("data-name") !== "Button" ||
          button.getAttribute("type") !== "button" || button.textContent.trim() !== "チップで応援") return null;
      return [outer, group, content].every(element => element.children.length === 1) ? outer : banner;
    }
    function tipContainer(section) {
      if (section.tagName === "DIV") return compactTipContainer(section);
      if (!section.isConnected || section.closest('[id="note-body"]') ||
          section.tagName !== "SECTION" || !section.classList.contains("bg-surface-quaternary") ||
          !section.classList.contains("flex-col")) return null;
      const heading = [...section.children].find(child => child.tagName === "H2");
      if (heading?.textContent.trim() !== "いいなと思ったら応援しよう！" ||
          ![...section.children].some(child => {
            // 2026-11-17：公式のボタンが単独のdiv内へ移動。旧構造も維持する。
            const button = child.tagName === "DIV" && child.children.length === 1 ? child.children[0] : child;
            return button.tagName === "BUTTON" && button.getAttribute("data-name") === "Button" &&
              button.getAttribute("type") === "button" && button.textContent.trim() === "チップで応援する";
          })) return null;
      const inner = section.parentElement, outer = inner?.parentElement;
      return inner?.tagName === "DIV" && inner.children.length === 1 && outer?.tagName === "DIV" && outer.children.length === 1 &&
        ["mx-4", "mt-6", "mb-4"].every(name => outer.classList.contains(name)) ? outer : section;
    }
    function syncTips(settings, url) {
      const active = settings.enabled && settings.hidePaidArticles && (core.isArticle(url) || core.isPreviewArticle(url));
      const signature = JSON.stringify([active, url]);
      if (!tipsDirty && tipsSignature === signature) return;
      tipsDirty = false; tipsSignature = signature;
      for (const [section, container] of tips) {
        if (!active || tipContainer(section) !== container) { container.removeAttribute(tipHidden); tips.delete(section); }
      }
      if (!active) return;
      for (const candidate of doc.querySelectorAll('section[class~="bg-surface-quaternary"], div[class~="empty:hidden"]')) {
        if (tips.has(candidate)) continue;
        const container = tipContainer(candidate);
        if (container) { container.setAttribute(tipHidden, ""); tips.set(candidate, container); }
      }
    }
    function restore() {
      clearMenuFavoriteDrag();
      rememberFavoritePosition(); renderedFavorites = undefined;
      favoriteScrollHost?.removeAttribute(favoriteScrollContainer); favoriteScrollHost = undefined;
      menu?.remove(); menu = undefined; host = undefined; signature = undefined;
      for (const element of originals) element.removeAttribute(hidden);
      originals.clear();
    }
    function isProductSection(section) {
      const headings = [...section.querySelectorAll("h2")];
      return headings.length === 1 && headings[0].classList.contains("sr-only") &&
        headings[0].textContent.trim() === "関連商品" && !section.querySelector("article") &&
        [...section.querySelectorAll(productCard)].some(card => card.closest("section") === section);
    }
    function syncProducts(active) {
      for (const section of products) {
        if (!active || !section.isConnected || !isProductSection(section)) {
          section.removeAttribute(productHidden); products.delete(section);
        }
      }
      if (!active) return;
      for (const card of doc.querySelectorAll(productCard)) {
        const section = card.closest("section");
        if (section && isProductSection(section) && !products.has(section)) {
          section.setAttribute(productHidden, ""); products.add(section);
        }
      }
    }
    function visible(element) {
      if (!element.isConnected || element.getBoundingClientRect().width <= 0) return false;
      for (let node = element; node; node = node.parentElement) {
        const style = win.getComputedStyle(node);
        if (node.hidden || style.display === "none" || style.visibility === "hidden") return false;
      }
      return true;
    }
    let mobile;
    function closeMobile(focus = false) {
      clearMenuFavoriteDrag();
      if (!mobile) return;
      if (host === mobile.panel && !mobile.panel.hidden && renderedFavorites && !renderedFavorites.pending) {
        rememberFavoritePosition();
        renderedFavorites.pending = true;
        renderedFavorites.reveal = false;
      }
      mobile.panel.hidden = true; mobile.button.setAttribute("aria-expanded", "false");
      if (focus) mobile.button.focus();
    }
    function removeMobile() {
      clearMenuFavoriteDrag();
      if (!mobile) return;
      if (host === mobile.panel) rememberFavoritePosition();
      const focusInside = mobile.panel.contains(doc.activeElement) || doc.activeElement === mobile.button;
      mobile.button.remove(); mobile.panel.remove(); mobile.parent.removeAttribute("data-hikikomori-note-mobile-logo");
      if (focusInside && mobile.logo.isConnected) mobile.logo.focus();
      mobile = undefined;
    }
    function syncMobile(active, url) {
      if (mobile && (!active || !mobile.panel.isConnected || logoContainer(mobile.logo) !== mobile.parent)) removeMobile();
      if (!active) return null;
      if (!mobile) {
        const logo = [...doc.querySelectorAll("header")].filter(isOfficialNavbar)
          .flatMap(header => [...header.querySelectorAll('a[href]')])
          .find(a => isOfficialHeaderLogo(a, currentUrl) && visible(a) && logoContainer(a));
        if (!logo) return null;
        const header = logo.closest("header"), parent = logo.parentElement;
        const panel = doc.createElement("div"); panel.setAttribute(owned, ""); panel.className = "hikikomori-note-mobile-panel";
        panel.setAttribute("id", "hikikomori-note-mobile-navigation"); panel.hidden = true;
        const button = doc.createElement("button"); button.type = "button"; button.setAttribute(owned, "");
        button.className = "hikikomori-note-mobile-toggle"; button.textContent = "☰";
        button.setAttribute("aria-label", "ナビゲーションメニュー"); button.setAttribute("aria-expanded", "false");
        button.setAttribute("aria-controls", "hikikomori-note-mobile-navigation");
        button.onclick = () => {
          if (!panel.hidden) { closeMobile(); return; }
          panel.hidden = false; button.setAttribute("aria-expanded", "true");
          restoreFavoritePosition();
        };
        const escape = event => { if (event.key === "Escape") { event.preventDefault(); closeMobile(true); } };
        button.onkeydown = escape; panel.onkeydown = escape;
        panel.onclick = event => { if (event.target?.closest("a[href]")) closeMobile(); };
        parent.prepend(button); parent.setAttribute("data-hikikomori-note-mobile-logo", ""); header.append(panel);
        mobile = { logo, parent, button, panel, url };
      }
      if (mobile.url !== url) {
        closeMobile(); mobile.url = url;
        const input = mobile.form?.querySelector('input[name="q"]');
        if (input) input.value = core.pageKind(url)?.type === "search" ? new URL(url).searchParams.get("q") || "" : "";
      }
      const header = mobile.logo.closest("header");
      const officialSearch = [...header.querySelectorAll('input[name="q"]')].some(input => !input.closest(`[${owned}]`) && visible(input));
      const needsSearch = core.usesTags(currentSettings) && ["following", "tag"].includes(core.pageKind(url)?.type) && !officialSearch;
      if (!needsSearch && mobile.form) { mobile.form.remove(); mobile.form = undefined; }
      if (needsSearch && !mobile.form) {
        const form = doc.createElement("form"); form.setAttribute("action", "https://note.com/search");
        form.setAttribute("method", "get"); form.setAttribute("role", "search"); form.className = "hikikomori-note-mobile-search";
        const input = doc.createElement("input"); input.setAttribute("type", "search"); input.setAttribute("name", "q");
        input.setAttribute("autocomplete", "off");
        input.setAttribute("aria-label", "キーワードやクリエイターで検索"); input.setAttribute("placeholder", "キーワードやクリエイターで検索");
        const params = new URL(url).searchParams; input.value = core.pageKind(url)?.type === "search" ? params.get("q") || "" : "";
        for (const [name, value] of [["context", "note"], ["mode", "search"]]) {
          const field = doc.createElement("input"); field.setAttribute("type", "hidden"); field.setAttribute("name", name); field.value = value; form.append(field);
        }
        const submit = doc.createElement("button"); submit.type = "submit"; submit.textContent = "検索";
        form.prepend(input); form.append(submit); mobile.panel.prepend(form); mobile.form = form;
      }
      return mobile.panel;
    }
    function sidebar() {
      return navigationSidebars(doc).find(visible);
    }
    function profile(user) {
      return [...doc.querySelectorAll("aside")].find(element =>
        element.classList.contains("lg:w-96") && element.querySelector("h1") &&
        element.querySelector('[data-name="avatar"]') &&
        [...element.querySelectorAll("a[href]")].some(a => {
          const url = new URL(a.href);
          return url.origin === "https://note.com" && url.pathname === `/${user}/followings`;
        }) && visible(element));
    }
    const profilePromotions = new Set();
    const profilePromotionHidden = "data-hikikomori-note-profile-promotion-hidden";
    let profilePromotionsDirty = true, profilePromotionsSignature;
    function profilePaidMagazine(link, destination, user) {
      const parts = destination.pathname.replace(/\/$/, "").split("/");
      if (destination.origin !== "https://note.com" || parts.length !== 4 || parts[1] !== user || parts[2] !== "m" || !/^m[a-zA-Z0-9]+$/.test(parts[3]) ||
          !hasClasses(link, ["absolute", "inset-0"]) || !link.getAttribute("title") || !link.getAttribute("aria-label")) return null;
      const card = link.parentElement, list = card?.parentElement;
      if (card?.tagName !== "DIV" || !card.classList.contains("relative") || !card.querySelector("h3") || !card.querySelector("img")) return null;
      if (list?.tagName === "DIV" && hasClasses(list, ["flex", "flex-col", "gap-4"]) &&
          [...card.children].some(child => hasClasses(child, ["flex", "items-center", "gap-2"]))) {
        // サイド欄は「3件¥2,480」。既知の件数要素を除いた残りだけを価格として検証する。
        const paid = [...card.querySelectorAll("div[class]")].some(row => {
          if (!hasClasses(row, ["flex", "items-center", "gap-1", "font-bold", "text-text-success", "text-xs"])) return false;
          const count = row.children[0], text = row.textContent.trim(), prefix = count?.textContent.trim();
          return count?.tagName === "DIV" && count.classList.contains("text-text-primary") && count.querySelector("svg") &&
            /^[\d,]+件$/.test(prefix) && text.startsWith(prefix) && isPaidAmount(text.slice(prefix.length));
        });
        return paid ? card : null;
      }
      if (hasClasses(card, ["flex", "items-start", "gap-4", "bg-surface-normal", "py-4"]) &&
          list?.tagName === "LI" && hasClasses(list, ["border-border-default", "border-b"]) &&
          list.children.length === 1 && list.parentElement?.tagName === "UL" && list.parentElement.classList.contains("grid")) {
        const priceArea = [...card.children].find(child => hasClasses(child, ["relative", "z-10", "ml-auto"]));
        return priceArea && [...priceArea.querySelectorAll("span[class]")].some(isPaidPrice) ? list : null;
      }
      return null;
    }
    function syncProfilePromotions(settings, url) {
      const signature = JSON.stringify([url, settings.enabled, settings.hidePaidArticles, settings.noteUserId, settings.authorDisplayRules, settings.authorWarning]);
      if (!profilePromotionsDirty && signature === profilePromotionsSignature) return;
      profilePromotionsDirty = false; profilePromotionsSignature = signature;
      const targets = new Set(), page = core.pageKind(url);
      const active = settings.enabled && settings.hidePaidArticles && settings.noteUserId && !settings.authorWarning &&
        page?.type === "profile" && new URL(url).pathname.replace(/\/$/, "") !== `/${page.user}/store` &&
        !core.isSelf(settings, page.user) && !isAllowedAuthor(settings, page.user);
      // 表示管理UIと同じ確認済み作者を使う。TL用asideの形に依存させない。
      const author = active ? authorControls.profileOwner() : null;
      const main = author && author.userId === page?.user ? author.host.closest('[id="main-content"]') : null;
      if (main) {
        const groups = new Set();
        const planGroups = new Map();
        const profileListing = [`/${page.user}`, `/${page.user}/all`, `/${page.user}/magazines`, `/${page.user}/likes`, `/${page.user}/archives`].includes(new URL(url).pathname.replace(/\/$/, ""));
        function promotionalGroup(wrapper) {
          const group = wrapper?.parentElement;
          if (group?.tagName !== "DIV") return null;
          const desktop = hasClasses(group, ["mb-8", "flex", "flex-col", "items-stretch", "gap-4", "empty:mb-0"]);
          const carousel = hasClasses(group, ["flex", "items-stretch", "gap-2"]) &&
            hasClasses(group.parentElement, ["flex", "flex-nowrap", "overflow-auto"]) &&
            hasClasses(group.parentElement.parentElement, ["mt-4", "block", "empty:hidden", "lg:hidden"]);
          return desktop || carousel ? group : null;
        }
        for (const link of main.querySelectorAll("a[href]")) {
          if (link.closest("article") || link.closest('[id="note-body"]') || link.closest(`[${owned}]`)) continue;
          let destination;
          try { destination = new URL(link.href); } catch { continue; }
          const card = link.parentElement;
          if (profileListing) {
            const magazine = profilePaidMagazine(link, destination, page.user);
            if (magazine) targets.add(magazine);
          }
          if (profileListing &&
              destination.origin === "https://note.com" && destination.pathname === `/${page.user}/membership/join` &&
              link.classList.contains("absolute") && link.classList.contains("inset-0") &&
              card.tagName === "DIV" && card.classList.contains("relative") && card.querySelector("h3")) {
            const list = card.parentElement, section = list?.parentElement;
            const membership = section?.tagName === "SECTION" && [...section.querySelectorAll("h2")].some(heading =>
              [...heading.querySelectorAll("a[href]")].some(a => {
                try { const u = new URL(a.href); return u.origin === "https://note.com" && u.pathname === `/${page.user}/membership`; } catch { return false; }
              }));
            const monthly = [...card.querySelectorAll("p[class]")].some(p => p.classList.contains("text-text-success") && /^¥\s*[1-9]\d*(?:,\d{3})*\s*\/\s*月/.test(p.textContent.trim()));
            const button = [...card.querySelectorAll('button[data-name="Button"]')].some(b => ["参加手続きへ", "募集終了"].includes(b.textContent.trim()));
            if (membership && monthly && button && list.tagName === "DIV" && hasClasses(list, ["my-4", "flex", "flex-col", "gap-4"])) {
              targets.add(card);
              if (!planGroups.has(list)) planGroups.set(list, new Set());
              planGroups.get(list).add(card);
            }
          }
          const overlay = link.classList.contains("absolute") && link.classList.contains("inset-0") && link.getAttribute("title") && link.getAttribute("aria-label");
          const amazon = overlay && destination.protocol === "https:" && ["amazon.co.jp", "www.amazon.co.jp"].includes(destination.hostname) &&
            /^\/(?:dp\/[A-Z0-9]+|[^/]+\/dp\/[A-Z0-9]+)\/?$/i.test(destination.pathname) && card.tagName === "SECTION" &&
            hasClasses(card, ["relative", "flex", "rounded-lg", "border-border-default", "bg-surface-normal", "p-4"]) && card.querySelector("h3") && card.querySelector('img[alt="商品画像"]');
          const storeItem = overlay && destination.protocol === "https:" && destination.origin !== "https://note.com" && card.tagName === "DIV" &&
            hasClasses(card, ["relative", "flex", "rounded-lg", "border-solid", "border-border-strong", "p-4", "items-center"]) &&
            card.querySelector("h3") && card.querySelector("img") && [...card.querySelectorAll("span[class]")].some(isPaidPrice);
          const storeButton = destination.origin === "https://note.com" && destination.pathname === `/${page.user}/store` &&
            link.getAttribute("data-name") === "Button" && link.textContent.trim() === "ストアをみる";
          const wrapper = storeButton ? link.parentElement : card.parentElement;
          const group = promotionalGroup(wrapper);
          if (!group || wrapper.tagName !== "DIV" || wrapper.children.length !== 1 || !(amazon || storeItem || storeButton)) continue;
          targets.add(wrapper); groups.add(group);
        }
        for (const [list, plans] of planGroups) {
          const children = [...list.children], separator = child => child.tagName === "HR" && child.classList.contains("border-border-default");
          if (children.every(child => plans.has(child) || separator(child))) targets.add(list);
          else children.forEach((child, index) => {
            if (separator(child) && plans.has(children[index - 1]) && plans.has(children[index + 1])) targets.add(child);
          });
        }
        for (const group of groups) {
          if (![...group.children].every(child => targets.has(child))) continue;
          targets.add(group);
          const scroll = group.parentElement, region = scroll?.parentElement;
          if (hasClasses(scroll, ["flex", "flex-nowrap", "overflow-auto"]) && scroll.children.length === 1 &&
              hasClasses(region, ["mt-4", "block", "empty:hidden", "lg:hidden"]) && region.children.length === 1) targets.add(region);
        }
      }
      for (const target of profilePromotions) if (!targets.has(target)) target.removeAttribute(profilePromotionHidden);
      profilePromotions.clear();
      for (const target of targets) { if (!target.hasAttribute(profilePromotionHidden)) target.setAttribute(profilePromotionHidden, ""); profilePromotions.add(target); }
    }
    function update(settings, url) {
      if (disposed) return;
      likeVisibility.update(settings, url);
      syncAccountMenu(settings);
      syncNotificationTitles(settings);
      const profilePage = core.pageKind(url);
      if (profileLayout && (profilePage?.type !== "profile" || profilePage.user !== profileLayout.userId ||
          !profileLayout.root.isConnected || Object.values(profileLayout.slots).some(slot => slot.parentElement !== profileLayout.root))) {
        profileLayout.root.remove(); profileLayout = undefined; authorControls.invalidate();
      }
      prepareSidebar(url, settings);
      if ((core.addableTag(currentUrl) !== core.addableTag(url) || core.searchedAuthor(currentUrl) !== core.searchedAuthor(url)) && !uncertain && !adding) actionMessage = "";
      if (currentUrl !== url || Boolean(currentSettings?.enabled) !== Boolean(settings.enabled)) followingLinksDirty = true;
      if (currentUrl !== url || !settings.enabled) { tagDialog?.close(); favoriteNameAttempted = false; }
      currentSettings = settings; currentUrl = url;
      tagDialog?.update(settings);
      if (menuFavoriteDrag && !menuFavoriteDragValid()) clearMenuFavoriteDrag();
      syncFollowingLinks();
      prepareProfilePaidAllowance(settings, url);
      syncPinnedHeader(settings, url);
      authorControls.update(settings, url);
      syncFavoriteProfile(settings);
      syncSearchClear(settings.enabled);
      syncHeaderSettings(settings.enabled && (core.modeOf(settings) === "social" || settings.noteLogoBrowserBack));
      syncLogoCursor(core.usesLogoBack(settings));
      const page = core.pageKind(url);
      syncArticleFollowing(settings, url);
      syncQuestionAuthor(settings, url);
      syncSideProfileFollow(settings, url);
      syncProducts(settings.enabled && core.usesFollowing(settings) && page?.type === "tag");
      syncRecommendations(settings.enabled && settings.hideArticleRecommendations === true && core.isArticle(url));
      syncNotesPromotions(settings, url);
      syncSearchMembershipTab(settings, url);
      syncSearchArticleFilter(settings, url);
      syncRelatedTopics(settings, url);
      syncMembershipExamples(settings, url);
      syncMagazinePromotions(settings, url);
      syncHomeBanners(settings, url);
      syncTips(settings, url);
      if (syncPaidCards(settings, url)) return;
      syncHomePaidRecommendations(settings, url);
      syncProfilePromotions(settings, url);
      if (core.isArticle(url) || core.isPreviewArticle(url)) { restore(); pruneProfileLayout(); return; }
      if (!settings.enabled || !page || core.membershipPage(url) || page.type === "magazine" || !(page.type === "profile" ? core.usesFollowing(settings) : core.modeOf(settings) !== "social")) { removeMobile(); restore(); pruneProfileLayout(); return; }
      const activeAuthor = core.searchedAuthor(url);
      const authorCard = core.usesTags(settings) && activeAuthor ? searchAuthor(activeAuthor, settings) : null;
      if (authorCard?.observedName && !favoriteNameAttempted && !settings.tagWarning && !settings.groupSelectionInvalid) {
        favoriteNameAttempted = true;
        void actions.completeFavoriteUserName(activeAuthor, authorCard.observedName, url).catch(() => { /* 名前が取れなければ次の検索までID表示を保つ。 */ });
      }
      const common = core.hasFavoriteMenu(url);
      const officialAside = common && (navigationSidebars(doc)[0] || [...doc.querySelectorAll("aside")].find(a => a.classList.contains("w-[11.375rem]") && a.classList.contains("sticky")));
      const compact = common && (officialAside ? !visible(officialAside) : win.matchMedia("(max-width: 1023px)").matches);
      const mobileHost = syncMobile(compact, url);
      const profileHost = page.type === "profile" ? profile(page.user) : null;
      let nextHost = mobileHost;
      if (!nextHost && profileHost) nextHost = profileSlot(authorControls.profileOwner() || { host: profileHost, userId: page.user }, "navigation");
      if (!nextHost && page.type !== "profile") nextHost = sidebar();
      if (!nextHost) { restore(); pruneProfileLayout(); return; }
      if (host !== nextHost || !menu?.isConnected) restore();
      host = nextHost;
      const severe = core.modeOf(settings) === "severe";
      const group = severe ? null : core.selectedGroup(settings);
      const activeTag = selectedTag(page, url);
      const registeredAuthor = activeAuthor && group?.tags.some(item => core.favoriteKey(item) === `user:${activeAuthor.toLowerCase()}`);
      const menuFavoriteDropEnabled = common && Boolean(actions.menuFavoriteDrop);
      const nextSignature = JSON.stringify([page, activeTag, core.addableTag(url), activeAuthor, authorCard, core.modeOf(settings), settings.noteUserId, settings.tagGroups, settings.tagGroupsRevision, settings.selectedTagGroupId, settings.groupSelectionRevision, settings.groupSelectionInvalid, settings.noteLogoBrowserBack, settings.tagWarning, settings.authorDisplayRevision, settings.authorWarning, adding, uncertain, actionMessage]);
      if (!menu) {
        menu = doc.createElement(page.type === "profile" ? "div" : "nav");
        menu.setAttribute(owned, "");
        menu.className = page.type === "profile"
          ? "hikikomori-note-navigation hikikomori-note-profile-navigation" : "hikikomori-note-navigation";
        menu.setAttribute("aria-label", page.type === "profile" ? "フォロー中のTLへの移動" : "ひきこもりnote ナビゲーション");
        if (host === mobileHost) host.append(menu);
        else host.prepend(menu);
      }
      if (signature !== nextSignature) {
        clearMenuFavoriteDrag();
        rememberFavoritePosition(); renderedFavorites = undefined;
        menu.replaceChildren();
        if (severe) {
          const profile = doc.createElement("a"), destination = core.profileUrl(settings.noteUserId);
          profile.className = "hikikomori-note-navigation-profile";
          profile.textContent = destination ? `${settings.noteUserId}のページ` : "自分のページ（未設定）";
          profile.href = destination || `${(actions.settingsUrl?.() || "").split("#")[0]}#settings`;
          menu.append(profile);
        } else {
          const following = followingLink();
          following.className = "hikikomori-note-navigation-following";
          if (page.type === "following") following.setAttribute("aria-current", "page");
          if (page.type === "profile" && favoriteProfile) {
            const row = doc.createElement("div"); row.className = "hikikomori-note-profile-actions";
            row.append(favoriteProfile.toggle, following); menu.append(row);
          } else if (activeAuthor && !registeredAuthor && actions.addSearchedUser) {
            const row = doc.createElement("div"); row.className = "hikikomori-note-profile-actions";
            const add = doc.createElement("button"); add.type = "button"; add.textContent = "＠";
            add.className = "hikikomori-note-favorite-toggle"; add.setAttribute("data-author-search-add", "");
            const label = `${authorCard.name || activeAuthor}を${core.groupSymbols[core.groupIds.indexOf(group.id)]} ${core.groupName(group)}に追加`;
            add.setAttribute("aria-label", label); add.setAttribute("title", `${label}（CtrlまたはShift＋クリックで先頭に追加）`);
            add.disabled = adding || uncertain || Boolean(settings.tagWarning) || Boolean(settings.groupSelectionInvalid);
            add.onclick = event => { void addSearchedUser(activeAuthor, core.favoriteClickPosition(event)); };
            row.append(add, following); menu.append(row);
          } else menu.append(following);
          if (activeAuthor) {
            const profile = doc.createElement("a"); profile.className = "hikikomori-note-navigation-profile";
            profile.setAttribute("data-hikikomori-note-author-card", ""); profile.href = core.profileUrl(activeAuthor);
            profile.setAttribute("title", authorCard.name || activeAuthor);
            profile.setAttribute("aria-label", `${authorCard.name || activeAuthor}のクリエーターページ`);
            if (authorCard.image) {
              const image = doc.createElement("img"); image.setAttribute("src", authorCard.image); image.setAttribute("alt", "");
              image.setAttribute("width", "32"); image.setAttribute("height", "32"); profile.append(image);
            }
            const name = doc.createElement("span"); name.textContent = authorCard.name || `${activeAuthor}のページ`; profile.append(name);
            menu.append(profile);
          }
          if (page.type !== "profile") {
            let registered = Boolean(registeredAuthor);
            const addableTag = core.addableTag(url);
            if (addableTag !== null) {
              let normalized;
              try { normalized = core.normalizeTag(addableTag); } catch { /* 空タグ等は登録不可 */ }
              registered = group.tags.includes(normalized);
              if (!registered) {
                const button = doc.createElement("button"); button.type = "button";
                button.textContent = "＃";
                button.className = "hikikomori-note-favorite-toggle";
                const label = `# ${addableTag}：${adding ? "保存中…" : "タグをお気に入りに追加"}`;
                button.setAttribute("aria-label", label); button.setAttribute("title", `${label}（CtrlまたはShift＋クリックで先頭に追加）`);
                button.disabled = !normalized || adding || uncertain || Boolean(settings.tagWarning) || settings.groupSelectionInvalid || !actions.addCurrentTag;
                button.setAttribute("data-tag-add", "");
                button.onclick = event => { void addTag(addableTag, core.favoriteClickPosition(event)); };
                const row = doc.createElement("div"); row.className = "hikikomori-note-profile-actions";
                row.append(button, following); menu.prepend(row);
              }
            }
            const status = doc.createElement("span"); status.className = "hikikomori-note-tag-status";
            status.setAttribute("role", "status"); status.textContent = settings.tagWarning || (settings.groupSelectionInvalid ? "グループを選び直してください。" : actionMessage);
            menu.append(status);
            if (actionMessage && (!registered || uncertain) && actions.refresh) {
              const refresh = doc.createElement("button"); refresh.type = "button"; refresh.textContent = "状態を再確認";
              refresh.disabled = adding; refresh.onclick = () => { void refreshTags(); }; menu.append(refresh);
            }
            const title = doc.createElement("p"); title.textContent = "お気に入り"; menu.append(title);
            const selector = doc.createElement("div"); selector.className = "hikikomori-note-group-selector";
            selector.setAttribute("data-group-count", String(core.availableGroups(settings).length));
            selector.setAttribute("role", "group"); selector.setAttribute("aria-label", "お気に入りのグループ");
            core.availableGroups(settings).forEach((item, index) => {
              const button = doc.createElement("button"); button.type = "button"; button.textContent = core.groupSymbols[index];
              button.setAttribute("data-group-id", item.id); button.setAttribute("title", core.groupName(item));
              button.setAttribute("aria-label", `${button.textContent} ${core.groupName(item)}`);
              button.setAttribute("aria-pressed", String(item.id === group.id));
              button.disabled = adding || uncertain || Boolean(settings.tagWarning) || !actions.selectGroup;
              button.onclick = () => { void selectGroup(item.id); };
              if (menuFavoriteDropEnabled) bindMenuFavoriteGroupDrop(button, item.id);
              selector.append(button);
            });
            menu.append(selector);
            const name = doc.createElement("div"); name.className = "hikikomori-note-group-name"; name.textContent = core.groupName(group); name.setAttribute("title", name.textContent); menu.append(name);
            const list = doc.createElement("ul"); list.setAttribute(favoriteScrollList, ""); menu.append(list);
            trackFavoriteList(list, group.id);
            if (menuFavoriteDropEnabled) bindMenuFavoriteListDrop(list);
            for (const tag of group.tags) {
              const item = doc.createElement("li"), link = doc.createElement("a");
              const user = tag?.type === "user";
              link.textContent = core.favoriteLabel(tag); link.href = user ? authorSearchLinkUrl(tag.userId, settings) : core.favoriteUrl(tag);
              if (["magazine", "membership"].includes(tag?.type)) link.prepend(favoriteIcon(doc, tag.type));
              link.setAttribute("title", typeof tag === "string" || tag.type === "article" ? core.favoriteLabel(tag) : user ? `${core.authorLabel(tag)}（新着記事を検索）` : `${tag.type === "magazine" ? `${core.favoriteLabel(tag)} (${tag.userId}/${tag.magazineId})` : core.authorLabel(tag)}（新しいタブで開く）`);
              if (user) {
                link.setAttribute("target", "_self"); link.setAttribute("aria-label", `${core.favoriteLabel(tag)}（新着記事を検索）`);
              } else if (typeof tag !== "string") {
                link.setAttribute("target", "_blank"); link.setAttribute("rel", "noopener noreferrer");
                link.setAttribute("aria-label", `${tag.type === "membership" ? "メンバーシップ：" : tag.type === "magazine" ? "マガジン：" : ""}${core.favoriteLabel(tag)}（新しいタブで開く）`);
              }
              if (activeTag === tag || (user && activeAuthor?.toLowerCase() === tag.userId.toLowerCase())) link.setAttribute("aria-current", "page");
              item.append(link); list.append(item);
              if (menuFavoriteDropEnabled) bindMenuFavoriteDrag(item, link, tag, group.id);
            }
          }
        }
        signature = nextSignature;
      }
      syncFavoriteScroll();
      if (page.type === "profile" && favoriteProfile) {
        let row = menu.querySelector('[class="hikikomori-note-profile-actions"]');
        if (!row) {
          const following = menu.querySelector('[class="hikikomori-note-navigation-following"]');
          row = doc.createElement("div"); row.className = "hikikomori-note-profile-actions"; row.append(following); menu.prepend(row);
        }
        if (favoriteProfile.toggle.parentElement !== row) row.prepend(favoriteProfile.toggle);
      }
      // 独自メニューを挿入できてから、確認済み左カラム直下の公式メニューだけを隠す。
      if (page.type !== "profile" && host !== mobileHost) {
        for (const element of host.children) {
          if (element === menu) continue;
          if (!originals.has(element)) { element.setAttribute(hidden, ""); originals.add(element); }
        }
      }
      for (const element of originals) if (!element.isConnected || element.parentElement !== host) { element.removeAttribute(hidden); originals.delete(element); }
      restoreFavoritePosition();
      pruneProfileLayout();
    }
    return Object.freeze({
      update, prepareSidebar, captureArticleList, currentArticleBody, currentArticleLikeButtons, articleLikeAccount,
      magazineAccount, openMagazineEditor,
      invalidatePaidCards() {
        accountMenuDirty = true;
        notificationTitlesDirty = true;
        followingLinksDirty = true;
        searchAuthorDirty = true;
        likeVisibility.invalidate();
        authorControls.invalidate();
        notesPromotionsDirty = true;
        membershipExamplesDirty = true;
        magazinePromotionsDirty = true;
        homeBannersDirty = true;
        paidDirty = true;
        tipsDirty = true;
        profilePromotionsDirty = true;
      },
      stop() {
        win.removeEventListener?.("pagehide", saveFavoritePositions);
        syncSearchArticleFilter({ enabled: false }, currentUrl);
        clearRelatedTopics(); relatedSearchKey = undefined; relatedOpen = false;
        syncRelatedRoot(false);
        tagDialog?.dispose();
        for (const target of accountMenuTargets) target.removeAttribute(accountMenuHidden);
        accountMenuTargets.clear();
        for (const link of accountSearchLinks.values()) link.remove();
        accountSearchLinks.clear();
        for (const [button, state] of notificationTitles) restoreNotificationTitle(button, state);
        notificationTitles.clear();
        clearQuestionAuthor();
        searchAuthorInfo = undefined;
        likeVisibility.stop();
        for (const root of sidebarRoots) { root.classList.remove(rootClass); root.classList.remove(followingRootClass); }
        sidebarRoots.clear();
        authorControls.stop();
        disposed = true;
        for (const [link, refresh] of followingLinks) releaseFollowingLink(link, refresh);
        profilePaidAllowance = undefined;
        favoriteProfile?.toggle.remove(); favoriteProfile?.block.remove(); favoriteProfile?.mount?.remove(); favoriteProfile = undefined;
        profileLayout?.root.remove(); profileLayout = undefined;
        syncPinnedHeader({ enabled: false }, currentUrl);
        removeMobile();
        syncHeaderSettings(false);
        syncLogoCursor(false);
        syncSearchClear(false);
        articleFollowing?.remove();
        articleFollowing = undefined;
        articleRow?.remove(); articleRow = undefined;
        clearArticleActions();
        clearArticleAuthor();
        articleMobile?.remove(); articleMobile = undefined;
        syncSideProfiles(false);
        for (const profile of sideProfileFollowRoots) profile.removeAttribute(sideProfileFollowHidden);
        sideProfileFollowRoots.clear();
        restore();
        syncProducts(false);
        syncRecommendations(false);
        for (const root of notesPromotionRoots) root.removeAttribute(notesPromotionRoot);
        notesPromotionRoots.clear();
        for (const item of searchMembershipTabs) item.removeAttribute(searchMembershipTabHidden);
        searchMembershipTabs.clear();
        for (const target of membershipExamples) target.removeAttribute(membershipExamplesHidden);
        membershipExamples.clear();
        for (const target of magazinePromotions) target.removeAttribute(magazinePromotionHidden);
        magazinePromotions.clear();
        for (const target of homeBanners) target.removeAttribute(homeBannerHidden);
        homeBanners.clear();
        for (const container of tips.values()) container.removeAttribute(tipHidden);
        tips.clear();
        for (const container of paidCards.values()) container.removeAttribute(paidHidden);
        paidCards.clear();
        syncPaidMembershipRecommendations(false);
        homePaidRoot?.removeAttribute(homePaidHidden); homePaidRoot = undefined;
        for (const target of profilePromotions) target.removeAttribute(profilePromotionHidden);
        profilePromotions.clear();
      }
    });
  }
  // 作者設定は通常のナビゲーションと独立。重度・拡張OFFでも手動管理を残す。
  function createAuthorControls(doc, win, actions, profileSlot) {
    const marker = "data-hikikomori-note-author-hidden", hiddenCards = new Map();
    let settings, url, dirty = true, cardSignature, disposed = false;
    let dialog, dialogContext, previousFocus, askedArticle, profileBlock, profileContext, profileSelect, currentProfileOwner;
    let busy = false, uncertain = false, recoveryNeeded = false, currentArticle, lastSettings;
    function visible(element) {
      if (!element?.isConnected) return false;
      for (let node = element; node; node = node.parentElement) {
        const style = win.getComputedStyle(node);
        if (node.hidden || node.hasAttribute("hidden") || style.display === "none" || style.visibility === "hidden") return false;
      }
      return true;
    }
    function idFromLink(link) {
      try { return core.authorId(link.href); } catch { return null; }
    }
    function displayName(element) {
      try { return core.authorName(element?.textContent?.trim() || ""); } catch { return ""; }
    }
    function headerAuthor(article, userId) {
      for (const time of article.querySelectorAll("time")) {
        if (time.closest('[id="note-body"]') || time.closest('[id="note-paywall"]')) continue;
        let root = time.parentElement;
        for (let depth = 0; root && root !== article && depth < 4; depth++, root = root.parentElement) {
          const links = [...root.querySelectorAll("a[href]")].filter(a => idFromLink(a)?.toLowerCase() === userId.toLowerCase());
          const name = links.map(displayName).find(Boolean);
          if (name) return { userId, displayName: name };
        }
      }
      return null;
    }
    function cardAuthor(card, link) {
      const userId = cardCreatorId(card, link);
      return userId ? { userId } : null;
    }
    function containerFor(card) { return articleCardContainer(card); }
    function syncCards() {
      const signature = JSON.stringify([url, settings.enabled, settings.noteUserId, settings.authorDisplayRules, settings.authorWarning]);
      if (!dirty && signature === cardSignature) return;
      dirty = false; cardSignature = signature;
      for (const container of hiddenCards.values()) container.removeAttribute(marker);
      hiddenCards.clear();
      let active = false;
      try { const page = new URL(url); active = page.origin === "https://note.com" && !/^\/notes\/purchased(?:\/|$)/.test(page.pathname) && core.pageKind(url)?.type !== "profile"; } catch { /* 表示を維持 */ }
      if (!active || !settings.enabled || !settings.noteUserId || settings.authorWarning || !settings.authorDisplayRules.some(rule => rule.action === "hide")) return;
      for (const link of doc.querySelectorAll("a[href]")) {
        if (!core.isArticle(link.href) || !link.classList.contains("absolute") || !link.classList.contains("inset-0") || !link.getAttribute("title") || !link.getAttribute("aria-label")) continue;
        const card = link.parentElement?.parentElement;
        if (!card?.classList.contains("grid-rows-subgrid") || !link.parentElement.querySelector("h3") || card.closest("article") || card.closest('[id="note-body"]')) continue;
        const author = cardAuthor(card, link);
        if (!author || core.isSelf(settings, author.userId) || core.authorRule(settings, author.userId)?.action !== "hide") continue;
        const container = containerFor(card); container.setAttribute(marker, ""); hiddenCards.set(card, container);
      }
    }
    function paidArticle() {
      if (!settings.enabled || !settings.hidePaidArticles || !settings.noteUserId || settings.authorWarning || !core.isArticle(url)) return null;
      const userId = new URL(url).pathname.split("/")[1];
      if (core.isSelf(settings, userId) || core.authorRule(settings, userId)) return null;
      const article = doc.querySelector('article[id="note-article"]');
      const paywall = article?.querySelector('div[id="note-paywall"]');
      if (!paywall || paywall.closest('[id="note-body"]') || !visible(paywall) || !paywall.classList.contains("note-paywall")) return null;
      const root = [...paywall.children].find(n => n.tagName === "SECTION");
      if (!root || ![...root.querySelectorAll("h2")].some(h => h.textContent.trim() === "ここから先は")) return null;
      const author = headerAuthor(article, userId);
      if (!author) return null;
      const yenPrice = /^¥\s*[1-9]\d*(?:,\d{3})*\s*$/;
      for (const block of root.querySelectorAll("section")) {
        if (!visible(block)) continue;
        const buttons = [...block.querySelectorAll('button[type="button"]')].filter(visible);
        const officialButtons = buttons.filter(button => button.getAttribute("data-name") === "Button");
        const purchase = officialButtons.some(button => button.textContent.trim() === "購入手続きへ");
        const campaignPurchase = buttons.some(button => {
          if (button.closest("section") !== block) return false;
          const labels = [...button.querySelectorAll("span")].filter(visible)
            .map(label => label.textContent.trim());
          return labels.includes("購入手続きへ") && labels.some(label => /^\d+(?:\.\d+)?\s*%\s*ポイント還元中$/.test(label));
        });
        if ((purchase || campaignPurchase) && [...block.querySelectorAll("span")].some(price =>
          yenPrice.test(price.textContent.trim()) && visible(price) &&
          (purchase || (price.closest("section") === block && !price.closest("button"))))) return author;
        const pricedPurchase = officialButtons.some(button => [...button.querySelectorAll("span")].some(label => {
          const price = /^(?:拡散で応援して購入|定価で購入)\s*[：:]\s*(¥.*)$/.exec(label.textContent.trim())?.[1];
          return price && yenPrice.test(price) && visible(label);
        }));
        if (pricedPurchase) return author;
        if (!["flex", "flex-col", "rounded-lg", "border", "border-border-strong", "px-4"].every(c => block.classList.contains(c))) continue;
        const join = officialButtons.some(b => b.textContent.trim() === "参加手続きへ");
        const membership = [...block.querySelectorAll("a[href]")].some(a => {
          try { const p = new URL(a.href); return p.origin === "https://note.com" && p.pathname === `/${userId}/membership`; } catch { return false; }
        });
        if (join && membership) return author;
      }
      return null;
    }
    function closeDialog() {
      const focus = previousFocus, modal = dialog;
      dialog = undefined; dialogContext = undefined; previousFocus = undefined;
      if (modal) { if (modal.open && typeof modal.close === "function") modal.close(); modal.remove(); }
      if (focus?.isConnected) focus.focus();
    }
    function snapshot(author) {
      // プロフィール探索結果のhost等、DOM参照をメッセージへ含めない。
      return { userId: author.userId, displayName: author.displayName, expectedAction: core.authorRule(settings, author.userId)?.action ?? null,
        expectedRevision: settings.authorDisplayRevision, expectedSelf: settings.noteUserId };
    }
    async function save(author, action, source, status, context) {
      if (busy || uncertain || disposed) return false;
      busy = true;
      const operation = { ...context, action };
      status.textContent = "保存しています…";
      try {
        if (!actions.setAuthor) throw new Error("保存処理を利用できません。");
        await actions.setAuthor(operation, source);
        recoveryNeeded = false;
        status.textContent = "保存しました。";
        return true;
      } catch (error) {
        uncertain = error.code === "UNCONFIRMED";
        recoveryNeeded = true;
        status.textContent = `保存できませんでした。${error.message} 「状態を再確認」で確認してください。`;
        return false;
      } finally { busy = false; refreshDisabled(); }
    }
    function refreshDisabled() {
      for (const block of [dialog, profileBlock]) if (block) {
        for (const button of block.querySelectorAll("button")) button.disabled = busy || (uncertain && !button.hasAttribute("data-author-refresh"));
        const refresh = block.querySelector('button[data-author-refresh]');
        if (refresh && refresh.hidden === recoveryNeeded) refresh.hidden = !recoveryNeeded;
      }
      if (profileSelect) profileSelect.disabled = busy || uncertain || !settings?.noteUserId || Boolean(settings.authorWarning);
      const saveButton = profileBlock?.querySelector('button[data-author-save]');
      if (saveButton && (!settings?.noteUserId || settings.authorWarning)) saveButton.disabled = true;
    }
    function refreshButton(block, status) {
      const button = doc.createElement("button"); button.type = "button"; button.textContent = "状態を再確認"; button.setAttribute("data-author-refresh", "");
      button.hidden = !recoveryNeeded;
      button.onclick = async () => {
        if (busy) return;
        const wasDialog = Boolean(dialog); let refreshed = false;
        busy = true; refreshDisabled();
        try { await actions.refresh(); uncertain = false; recoveryNeeded = false; refreshed = true; status.textContent = "保存済みの状態を確認しました。もう一度操作してください。"; }
        catch { recoveryNeeded = true; status.textContent = "状態を確認できませんでした。"; }
        finally {
          busy = false;
          if (refreshed) {
            closeDialog(); if (wasDialog) askedArticle = undefined;
            profileContext = undefined; dirty = true; if (!disposed && settings) update(settings, url);
          } else refreshDisabled();
        }
      };
      block.append(button);
    }
    function showDialog(author) {
      const modal = doc.createElement("dialog");
      if (typeof modal.showModal !== "function") return;
      modal.setAttribute(owned, ""); modal.className = "hikikomori-note-author-dialog";
      const heading = doc.createElement("h2"); heading.id = "hikikomori-note-author-dialog-title"; heading.setAttribute("id", heading.id); heading.textContent = "有料記事を検出しました　この作者の記事を今後どう表示しますか？";
      modal.setAttribute("aria-labelledby", heading.id);
      const creator = doc.createElement("p"); creator.textContent = `作者：${core.authorLabel(author)}。`;
      const description = doc.createElement("p"); description.textContent = "「非表示」にすると無料記事も一覧から非表示になります。記事や作者ページへの直接アクセスは制限しません。「表示を許可」した作者は、有料記事も一覧に表示します。";
      const status = doc.createElement("p"); status.setAttribute("role", "status");
      modal.append(heading, creator, description, status);
      const context = snapshot(author); let dismiss;
      for (const [text, action] of [["この作者を非表示にする", "hide"], ["この作者の表示を許可する", "allow"], ["今回は何もしない", null]]) {
        const button = doc.createElement("button"); button.type = "button"; button.textContent = text;
        button.onclick = async () => {
          if (action === null) { if (!busy) closeDialog(); return; }
          if (dialog !== modal || !core.isArticle(url) || currentArticle !== dialogContext) return;
          const result = save(author, action, "article", status, context); refreshDisabled();
          if (await result) closeDialog();
        };
        modal.append(button); if (action === null) dismiss = button;
      }
      refreshButton(modal, status);
      modal.addEventListener("cancel", event => { event.preventDefault(); if (!busy) closeDialog(); });
      modal.addEventListener("close", () => { if (dialog === modal) { modal.remove(); dialog = undefined; dialogContext = undefined; if (previousFocus?.isConnected) previousFocus.focus(); } });
      (doc.body || doc.documentElement || doc.root).append(modal);
      previousFocus = doc.activeElement; dialog = modal; dialogContext = currentArticle;
      try { modal.showModal(); dismiss.focus(); } catch { closeDialog(); }
    }
    function profileOwner() {
      const page = core.pageKind(url);
      if (page?.type !== "profile" || core.membershipPage(url)) return null;
      for (const heading of doc.querySelectorAll("h1")) {
        if (heading.closest("article") || heading.closest(`[${owned}]`)) continue;
        let root = heading.parentElement;
        for (let depth = 0; root && depth < 6; depth++, root = root.parentElement) {
          if (![...root.querySelectorAll("a[href]")].some(a => {
            try { const u = new URL(a.href); return u.origin === "https://note.com" && u.pathname === `/${page.user}/followings`; } catch { return false; }
          }) || !root.querySelector('[data-name="avatar"]')) continue;
          if (visible(root)) return { host: root, userId: core.authorId(page.user), displayName: displayName(heading) };
        }
      }
      return null;
    }
    function syncProfile() {
      const owner = profileOwner();
      currentProfileOwner = owner;
      if (!owner || core.isSelf(settings, owner.userId)) { profileBlock?.remove(); profileBlock = undefined; profileContext = undefined; return; }
      const slot = profileSlot(owner, "author");
      const context = JSON.stringify([owner.userId, owner.displayName, settings.noteUserId, settings.authorWarning, core.authorRule(settings, owner.userId)]);
      if (profileBlock?.isConnected && context === profileContext && profileBlock.parentElement === slot) { refreshDisabled(); return; }
      profileBlock?.remove(); profileContext = context;
      profileBlock = doc.createElement("div"); profileBlock.setAttribute(owned, ""); profileBlock.className = "hikikomori-note-author-profile";
      const label = doc.createElement("label"), select = doc.createElement("select");
      label.textContent = "この作者の表示"; label.append(select); profileSelect = select;
      for (const [text, value] of [["未設定", ""], ["非表示", "hide"], ["表示を許可", "allow"]]) {
        const option = doc.createElement("option"); option.textContent = text; option.value = value; select.append(option);
      }
      select.value = core.authorRule(settings, owner.userId)?.action || "";
      const saveButton = doc.createElement("button"); saveButton.type = "button"; saveButton.textContent = "変更を保存"; saveButton.setAttribute("data-author-save", "");
      const help = doc.createElement("p"); help.textContent = settings.authorWarning || (!settings.noteUserId ? "自分を対象外にするため、専用ホームでnoteユーザー名を設定してください。" : "非表示にすると無料記事も一覧から隠します。記事や作者ページは直接開けます。表示を許可した作者は、有料記事も表示します。");
      const status = doc.createElement("p"); status.setAttribute("role", "status");
      saveButton.onclick = () => { const result = save(owner, select.value || null, "profile", status, snapshot(owner)); refreshDisabled(); void result; };
      profileBlock.append(label, saveButton, help, status); refreshButton(profileBlock, status); slot.append(profileBlock); refreshDisabled();
    }
    function update(value, pageUrl) {
      if (disposed) return;
      const urlChanged = url !== pageUrl;
      settings = value; url = pageUrl;
      const articleKey = core.isArticle(url) ? new URL(url).origin + new URL(url).pathname.replace(/\/$/, "") : null;
      if (currentArticle !== articleKey) { currentArticle = articleKey; askedArticle = undefined; closeDialog(); }
      const identity = JSON.stringify([settings.noteUserId, settings.enabled, settings.hidePaidArticles, settings.authorDisplayRevision, settings.authorWarning]);
      const scan = dirty || urlChanged || lastSettings !== identity;
      if (dialog && lastSettings !== identity) closeDialog();
      lastSettings = identity;
      if (dialog && scan && !paidArticle()) closeDialog();
      syncCards(); if (scan) syncProfile(); else refreshDisabled();
      if (doc.visibilityState === "hidden") return;
      if (scan && !dialog && currentArticle && askedArticle !== currentArticle && !busy && !uncertain) {
        const author = paidArticle();
        if (author) { askedArticle = currentArticle; showDialog(author); }
      }
    }
    function onVisibility() { dirty = true; if (!disposed && settings) update(settings, url); }
    doc.addEventListener?.("visibilitychange", onVisibility);
    return { update, profileOwner: () => currentProfileOwner, invalidate() { dirty = true; }, stop() {
      disposed = true; closeDialog(); profileBlock?.remove();
      for (const container of hiddenCards.values()) container.removeAttribute(marker);
      hiddenCards.clear(); doc.removeEventListener?.("visibilitychange", onVisibility);
    } };
  }
  globalThis.HikikomoriNoteUi = Object.freeze({ create, createLikeVisibility, isOfficialHeaderLogo, articleCardContainer });
})();
