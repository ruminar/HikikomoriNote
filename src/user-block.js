// SPDX-License-Identifier: GPL-3.0-only
/* 非表示ユーザーの完全ブロック。note の操作や通信設定は変更しない。 */
(() => {
  "use strict";
  const core = globalThis.HikikomoriNote;
  const owned = "data-hikikomori-note-owned";
  const hidden = "data-hikikomori-note-user-block-hidden";
  const disabledLink = "data-hikikomori-note-user-block-link";
  const blockedPage = "data-hikikomori-note-user-block-page";
  const screenMarker = "data-hikikomori-note-user-block-screen";
  const commentItem = 'li,[data-comment-id],[id^="comment-"]';
  const creatorRow = "[data-creator-key]";
  const anchorSelector = `a[href],a[${disabledLink}]`;

  function noteAddress(value, base) {
    if (!value) return null;
    try {
      const address = new URL(value, base);
      return address.origin === "https://note.com" && !address.username && !address.password ? address : null;
    } catch { return null; }
  }

  function ownerOf(address) {
    if (!address) return null;
    const path = address.pathname;
    const user = core.isArticle(address.href) ? path.split("/")[1] :
      core.questionPage(address.href)?.user ?? core.pageKind(address.href)?.user;
    if (!user) return null;
    try { return core.authorId(user); } catch { return null; }
  }

  function profileId(address) {
    return address && /^\/[a-zA-Z0-9_]+\/?$/.test(address.pathname) ? ownerOf(address) : null;
  }

  function hasClasses(element, ...names) {
    return Boolean(element && names.every(name => element.classList.contains(name)));
  }

  function articleCard(link) {
    const inner = link.parentElement, outer = inner?.parentElement;
    if (!outer || outer.closest('article,[id="note-body"]') ||
        !hasClasses(link, "absolute", "inset-0") || !link.getAttribute("title") ||
        !link.getAttribute("aria-label") || !inner.querySelector("h3")) return null;
    if (outer.classList.contains("grid-rows-subgrid") ||
        (hasClasses(outer, "relative", "w-full") && hasClasses(inner, "flex", "w-full", "bg-surface-normal", "[grid-row:2]", "min-w-0"))) return outer;
    return null;
  }

  function create(doc, win, platform) {
    const links = new Map(), hiddenElements = new Set(), pending = new Set();
    let settings, url, active = false, fullScan = false, blockedOwner, screen, screenAuthor, focusBeforeBlock;
    const elements = (root, selector) => [...(root.matches?.(selector) ? [root] : []), ...root.querySelectorAll(selector)];
    function blocked(id) {
      return Boolean(active && id && core.authorRule(settings, id)?.action === "hide");
    }
    function address(link) {
      return noteAddress(link.getAttribute("href") ?? links.get(link)?.href, url);
    }
    function anchorOwner(link, target = address(link)) {
      if (!target) return null;
      // 作者指定の検索は拡張がその作者への導線として生成したものを扱う。
      if (link.closest(`[${owned}]`)) return core.searchedAuthor(target.href) ?? ownerOf(target);
      const owner = ownerOf(target);
      if (owner && !profileId(target) && core.pageKind(target.href)?.type === "profile" && !core.membershipPage(target.href)) {
        // 一覧用URLと衝突することがあるため、下位プロフィールリンクは同じ表示領域の本人リンクで確認する。
        const region = link.closest(`aside,header,${creatorRow}`);
        return region && [...region.querySelectorAll(anchorSelector)].some(candidate =>
          profileId(address(candidate))?.toLowerCase() === owner.toLowerCase() &&
          (candidate.getAttribute("data-name") === "avatar" || candidate.querySelector('[data-name="avatar"]'))) ? owner : null;
      }
      return owner;
    }
    function addHidden(element) {
      if (!element || hiddenElements.has(element)) return;
      element.setAttribute(hidden, "");
      hiddenElements.add(element);
    }
    function removeHidden(element) {
      element.removeAttribute(hidden);
      hiddenElements.delete(element);
    }
    function restoreLink(link, state) {
      if (link.hasAttribute(disabledLink)) {
        if (!link.hasAttribute("href")) link.setAttribute("href", state.href);
        if (link.getAttribute("aria-disabled") === "true") {
          if (state.ariaDisabled === null) link.removeAttribute("aria-disabled");
          else link.setAttribute("aria-disabled", state.ariaDisabled);
        }
        link.removeAttribute(disabledLink);
      }
      links.delete(link);
    }
    function disableLink(link) {
      const href = link.getAttribute("href");
      if (!href) return;
      const state = links.get(link);
      links.set(link, { href, ariaDisabled: state ? state.ariaDisabled : link.getAttribute("aria-disabled") });
      link.setAttribute(disabledLink, "");
      link.setAttribute("aria-disabled", "true");
      link.removeAttribute("href");
    }
    function displayTargets(root, anchors) {
      const targets = new Set();
      for (const link of anchors) {
        const target = address(link);
        if (!target) continue;
        const owner = ownerOf(target);
        if (!blocked(owner)) continue;
        if (core.isArticle(target.href)) {
          const card = articleCard(link);
          if (card) targets.add(globalThis.HikikomoriNoteUi.articleCardContainer(card));
        } else if (profileId(target)) {
          const row = link.parentElement;
          if (row?.hasAttribute("data-creator-key") && hasClasses(link, "absolute", "inset-0") &&
              link.getAttribute("title") && row.querySelector('[data-name="avatar"]')) targets.add(row);
        }
      }
      const notifications = doc.getElementById("notifications");
      if (notifications?.isConnected && (root === doc || root.contains(notifications) || notifications.contains(root))) {
        const scope = root === doc || root.contains(notifications) ? notifications : root;
        for (const row of elements(scope, "li")) {
          const rowLink = row.querySelector('a[data-link-type="row"]');
          if (!rowLink || rowLink.closest("li") !== row) continue;
          const avatars = [...row.querySelectorAll(anchorSelector)].filter(link => link.closest("li") === row &&
            link.querySelector('button[data-name="avatar"]'));
          const actors = avatars.map(link => profileId(address(link)));
          const grouped = /(?:他|ほか)\s*[\d,]+\s*(?:人|名)/.test(row.textContent);
          if (!grouped && ((actors.length > 0 && actors.every(blocked)) ||
              (!actors.length && blocked(ownerOf(address(rowLink)))))) targets.add(row);
          else avatars.forEach((link, index) => { if (blocked(actors[index])) targets.add(link); });
        }
      }
      const comments = doc.getElementById("comment")?.closest("section");
      if (core.isArticle(url) && comments?.isConnected && (root === doc || root.contains(comments) || comments.contains(root))) {
        const scope = root === doc || root.contains(comments) ? comments : root;
        for (const row of elements(scope, commentItem)) {
          if (row === comments) continue;
          const avatars = [...row.querySelectorAll(anchorSelector)].filter(link =>
            link.querySelector('[data-name="avatar"]') || link.getAttribute("data-name") === "avatar");
          const ownAvatar = avatars.find(link => link.closest(commentItem) === row);
          if (!ownAvatar || !blocked(profileId(address(ownAvatar)))) continue;
          const replies = row.querySelectorAll(commentItem);
          if (!replies.length && avatars.every(link => blocked(profileId(address(link))))) {
            targets.add(row);
            continue;
          }
          const part = [...row.children].find(child => child.contains(ownAvatar));
          if (part && [...replies].every(reply => reply !== part && !part.contains(reply)) &&
              avatars.filter(link => part.contains(link)).every(link => blocked(profileId(address(link))))) targets.add(part);
        }
      }
      return targets;
    }
    function scan(root) {
      const anchors = elements(root, anchorSelector);
      const targets = displayTargets(root, anchors);
      for (const element of elements(root, `[${hidden}]`)) {
        if (!targets.has(element)) removeHidden(element);
      }
      for (const element of targets) addHidden(element);
      for (const link of anchors) {
        if (blocked(anchorOwner(link))) disableLink(link);
        else if (links.has(link)) restoreLink(link, links.get(link));
      }
    }
    function scopeFor(node) {
      if (!node?.isConnected || node.nodeType !== 1 || node.closest(`[${screenMarker}]`)) return null;
      const row = node.closest(creatorRow);
      const item = node.closest("li");
      const region = doc.getElementById("notifications");
      if (item && region?.contains(item)) return item;
      const comments = doc.getElementById("comment")?.closest("section");
      if (comments?.contains(node)) {
        const comment = node.closest(commentItem);
        return comment?.parentElement?.closest(commentItem) ?? comment ?? comments;
      }
      const card = node.closest('[class~="grid-rows-subgrid"],[class~="[grid-row:2]"]');
      const outer = card?.classList.contains("[grid-row:2]") ? card.parentElement : card;
      return node.closest(`[${hidden}]`) ?? row ??
        (outer && globalThis.HikikomoriNoteUi.articleCardContainer(outer)) ?? node;
    }
    function observe(records) {
      if (!active || fullScan) return false;
      for (const record of records) {
        const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
        const scope = scopeFor(target);
        if (scope && scope !== doc.body && scope !== doc.documentElement) pending.add(scope);
        for (const node of record.addedNodes ?? []) {
          const added = scopeFor(node);
          if (added) pending.add(added);
        }
        if (record.removedNodes?.length) pending.add(null);
      }
      return pending.size > 0;
    }
    function flush() {
      if (!active || blockedOwner || (!fullScan && !pending.size)) return;
      for (const element of hiddenElements) if (!element.isConnected) removeHidden(element);
      for (const [link, state] of links) if (!link.isConnected) restoreLink(link, state);
      if (fullScan) scan(doc);
      else {
        for (const root of pending) {
          if (!root?.isConnected) continue;
          let covered = false;
          for (let parent = root.parentElement; parent && !covered; parent = parent.parentElement) covered = pending.has(parent);
          if (!covered) scan(root);
        }
      }
      pending.clear(); fullScan = false;
    }
    function pageOwner() {
      const target = noteAddress(url), owner = ownerOf(target);
      if (!blocked(owner)) return null;
      const kind = core.pageKind(url);
      if (kind?.type !== "profile" || profileId(target) || core.membershipPage(url)) return owner;
      // 下位URLは公式のプロフィール導線がそろえば所有者を確定できる。
      for (const heading of doc.querySelectorAll("h1")) {
        let area = heading.parentElement;
        for (let depth = 0; area && depth < 5; depth++, area = area.parentElement) {
          if (area.querySelector('[data-name="avatar"]') && [...area.querySelectorAll(anchorSelector)].some(link => {
            const path = address(link)?.pathname.replace(/\/$/, "");
            return path === `/${owner}/followers` || path === `/${owner}/followings`;
          })) return owner;
        }
      }
      return null;
    }
    function showScreen(author) {
      const root = doc.documentElement;
      if (!root) return;
      if (!root.hasAttribute(blockedPage)) root.setAttribute(blockedPage, "");
      if (!doc.body) return;
      if (screen?.isConnected && screenAuthor?.userId === author.userId && screenAuthor.displayName === author.displayName) return;
      if (!screen?.isConnected) focusBeforeBlock = doc.activeElement;
      screen?.remove();
      screen = doc.createElement("main");
      screenAuthor = author;
      screen.setAttribute(owned, "");
      screen.setAttribute(screenMarker, "");
      const title = doc.createElement("h1");
      title.textContent = "ブロックユーザにアクセスしました";
      title.setAttribute("tabindex", "-1");
      const identity = doc.createElement("p");
      identity.setAttribute("data-hikikomori-note-user-block-author", "");
      const id = `@${author.userId}`;
      identity.textContent = author.displayName ? `${author.displayName}（${id}）` : id;
      const message = doc.createElement("p");
      message.textContent = "このユーザは完全ブロックの対象になっています。";
      const back = doc.createElement("button");
      back.type = "button"; back.textContent = "ブラウザバック";
      back.onclick = () => {
        if (win.navigation?.canGoBack === false || win.history?.length <= 1) win.location.assign(platform.homeUrl());
        else platform.goBackUnrestricted();
      };
      const controls = doc.createElement("div");
      const settingsLink = doc.createElement("a");
      settingsLink.href = platform.homeUrl() + "#authors/" + encodeURIComponent(author.userId);
      settingsLink.textContent = "ユーザ表示設定を変更する";
      const homeLink = doc.createElement("a");
      homeLink.href = platform.homeUrl();
      homeLink.textContent = "専用ホーム";
      const following = doc.createElement("button");
      following.type = "button";
      following.textContent = "フォロー中のTL";
      following.onclick = () => win.location.assign("https://note.com/following");
      controls.append(back, settingsLink, homeLink, following);
      screen.append(title, identity, message, controls);
      doc.body.append(screen);
      title.focus();
    }
    function clearScreen() {
      doc.documentElement?.removeAttribute(blockedPage);
      if (!screen) return;
      const restoreFocus = screen.contains(doc.activeElement);
      screen.remove(); screen = undefined; screenAuthor = undefined;
      if (restoreFocus && focusBeforeBlock?.isConnected) focusBeforeBlock.focus({ preventScroll: true });
      focusBeforeBlock = undefined;
    }
    function clearRestrictions() {
      clearScreen();
      for (const [link, state] of links) restoreLink(link, state);
      for (const element of hiddenElements) removeHidden(element);
      pending.clear(); fullScan = false; blockedOwner = undefined;
    }
    function update(value, pageUrl) {
      if (settings !== value || url !== pageUrl) {
        settings = value; url = pageUrl;
        const next = core.strictUserBlockActive(value) && Boolean(noteAddress(pageUrl));
        if (!next && active) clearRestrictions();
        active = next;
        fullScan = next;
      }
      if (!active) return false;
      if (fullScan || pending.size) blockedOwner = pageOwner();
      if (blockedOwner) {
        showScreen(core.authorRule(settings, blockedOwner));
        pending.clear(); fullScan = false;
      } else if (screen || doc.documentElement?.hasAttribute(blockedPage)) {
        clearScreen(); fullScan = true;
      }
      return Boolean(blockedOwner);
    }
    function intercept(event) {
      if (!active || (event.type === "keydown" && !["Enter", " "].includes(event.key))) return false;
      const link = event.composedPath().find(node => node?.tagName === "A");
      if (!link || !blocked(anchorOwner(link))) return false;
      if (event.type === "contextmenu") disableLink(link);
      else event.preventDefault();
      event.stopImmediatePropagation();
      return true;
    }
    return { update, observe, flush, intercept, stop() { active = false; clearRestrictions(); } };
  }
  globalThis.HikikomoriNoteUserBlock = Object.freeze({ create });
})();
