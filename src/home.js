// SPDX-License-Identifier: GPL-3.0-only
(() => {
  "use strict";
  const core = globalThis.HikikomoriNote;
  const platform = globalThis.HikikomoriNotePlatform;
  const byId = id => document.getElementById(id);
  const views = ["settings", "tags", "discovery", "authors", "transfer"];
  const discovery = globalThis.HikikomoriNoteTagDiscovery;
  const tagDialog = discovery?.createDialog(document, {
    async save(groupId, items, position) {
      if (busy || uncertain) throw new Error("状態を再確認してから登録してください。");
      busy = true; controls(); const before = revision;
      try {
        const result = await platform.tag({ type: "ADD_FAVORITES", groupId, items, position });
        if (before === revision) show(result);
        return { ...state, bulkTagReport: result.bulkTagReport };
      } finally { busy = false; controls(); }
    },
    async refresh() { const value = await platform.getState(); uncertain = false; show(value); return state; }
  });
  const fields = { theme: "theme", hideLikeCounts: "hide-like-counts", hidePaidArticles: "hide-paid-articles", noteUserId: "note-user", dashboardDisabled: "dashboard-disabled", hideArticleRecommendations: "hide-article-recommendations", noteLogoBrowserBack: "note-logo-browser-back", keepNoteHeaderVisible: "keep-note-header-visible", mode: "operation-mode" };
  const modeNames = { normal: "ひとみしりモード（通常）", "normal-double": "ひとみしりモード（2段）", severe: "重度ひきこもりモード", social: "社会復帰モード" };
  function updateModeHelp() {
    byId("operation-mode-help").textContent = { normal: "専用ホームと4グループのお気に入りから、見たい記事を選んで閲覧します。", "normal-double": "8グループのお気に入りを使います。左メニューは4個×2段、ハンバーガー内は8個×1段です。", severe: "公式ホームを開かず、左メニューには自分のページだけを表示します。お気に入りグループやTLへのリンクは表示しません。", social: "note公式ホームと左メニューを使用し、記事の非表示設定や追加導線は使います。" }[byId("operation-mode").value] || "";
  }
  let favoriteDestination = "", renderedGroupId;
  const favoriteScrolls = new Map();
  const drafts = new Map();
  function draft(id) { if (!drafts.has(id)) drafts.set(id, { name: "", nameDirty: false, expectedName: "" }); return drafts.get(id); }
  const dirty = new Set();
  let copying = false, copyingPrompt = false, copyingFavorites = false, parsedImport;
  function renderImportReport(report, applied = false) {
    const lines = [`${applied ? "適用した項目" : "適用予定の項目"}（${report.applied.length}件）：`, ...report.applied.map(path => `・${path}`),
      `無視した項目（${report.ignored.length}件）：`, ...report.ignored.map(item => `・${item.path}：${item.reason}`)];
    byId("transfer-report").textContent = lines.join("\n");
  }
  function transferControls() {
    const text = byId("settings-json").value;
    parsedImport = undefined;
    let message = "設定JSONを入力してください。";
    if (text.trim()) {
      try {
        parsedImport = core.inspectSettingsImport(text, state ?? core.defaultSettings());
        message = parsedImport.applied.length ? `読み込み可能です。適用予定${parsedImport.applied.length}項目・無視${parsedImport.ignored.length}項目。` : "適用できる項目はありません。現在の設定は変更しません。";
        if (!byId("transfer-status").textContent) renderImportReport(parsedImport);
      } catch (error) { message = error.message; if (!byId("transfer-status").textContent) byId("transfer-report").textContent = ""; }
    } else if (!byId("transfer-status").textContent) byId("transfer-report").textContent = "";
    byId("transfer-validation").textContent = message;
    let healthy = false;
    try { if (state) { core.settingsToken(state); healthy = true; } } catch { /* 破損した保存値を正常として書き出さない。 */ }
    const blocked = !healthy || busy || uncertain || copying;
    byId("export-settings").disabled = blocked;
    byId("save-settings-file").disabled = blocked;
    byId("load-settings-file").disabled = blocked;
    byId("import-settings").disabled = blocked || !parsedImport?.applied.length;
    byId("copy-settings").disabled = busy || copying || !text.trim();
    byId("clear-settings-json").disabled = busy || copying || !text.length;
    byId("settings-json").disabled = busy && ["import", "export", "read-file"].includes(pendingState);
  }
  async function confirmChange(message) {
    const dialog = byId("confirm-dialog");
    if (typeof dialog.showModal !== "function") return confirm(message);
    byId("confirm-message").textContent = message;
    return new Promise(resolve => {
      let settled = false;
      const finish = value => { if (settled) return; settled = true; dialog.onclose = null; dialog.close(); resolve(value); };
      byId("confirm-accept").onclick = () => finish(true);
      byId("confirm-cancel").onclick = () => finish(false);
      dialog.oncancel = event => { event.preventDefault(); finish(false); };
      dialog.onclose = () => finish(false);
      dialog.showModal(); byId("confirm-cancel").focus();
    });
  }
  const authorsLocation = /^#authors(?:\/([a-zA-Z0-9_]+))?$/.exec(location.hash);
  const targetAuthorId = authorsLocation?.[1]?.toLowerCase();
  let state, selected = authorsLocation ? "authors" : location.hash === "#tags" ? "tags" : "settings", busy = false, uncertain = false, pendingState = false, dragTag = null, revision = 0;
  function clearFavoriteDrag() {
    dragTag = null;
    for (const button of byId("edit-groups").querySelectorAll("button")) {
      const id = button.getAttribute("data-group-id"), group = state?.tagGroups.find(group => group.id === id);
      button.removeAttribute("data-favorite-drop"); button.removeAttribute("data-drag-over");
      button.textContent = core.groupSymbols[core.groupIds.indexOf(id)];
      if (group) {
        button.setAttribute("title", core.groupName(group));
        button.setAttribute("aria-label", `${button.textContent} ${core.groupName(group)}`);
      }
    }
  }
  function favoriteDragValid() {
    return Boolean(dragTag && state && !busy && !uncertain && core.usesTags(state) && !state.tagWarning && !state.groupSelectionInvalid &&
      dragTag.groupId === state.selectedTagGroupId && dragTag.selectionRevision === state.groupSelectionRevision &&
      core.selectedGroup(state).tags.some(item => core.favoriteKey(item) === core.favoriteKey(dragTag.tag)));
  }
  function favoriteDropTarget(groupId) {
    if (!favoriteDragValid()) return null;
    const group = core.availableGroups(state).find(group => group.id === groupId);
    if (!group) return null;
    const remove = group.id === dragTag.groupId;
    return { group, remove, duplicate: !remove && group.tags.some(item => core.favoriteKey(item) === core.favoriteKey(dragTag.tag)) };
  }
  function paintFavoriteDropTargets() {
    for (const button of byId("edit-groups").querySelectorAll("button")) {
      const target = favoriteDropTarget(button.getAttribute("data-group-id"));
      if (!target) continue;
      button.setAttribute("data-favorite-drop", target.remove ? "delete" : target.duplicate ? "blocked" : "move");
      if (target.remove) button.textContent = "🗑";
      const description = target.remove ? `${core.favoriteLabel(dragTag.tag)}をお気に入りから削除（ここへドロップ）` :
        target.duplicate ? `${core.groupName(target.group)}には登録済みのため移動できません` : `${core.groupName(target.group)}へ移動（ここへドロップ）`;
      button.setAttribute("title", description); button.setAttribute("aria-label", description);
    }
  }
  function selectView(name, focus = false) {
    if (dragTag) clearFavoriteDrag();
    if (!state && name !== "settings") return;
    selected = state && !core.usesTags(state) && (name === "tags" || name === "discovery") ? (core.modeOf(state) === "severe" ? "intro" : "settings") : name;
    for (const view of views) {
      const button = byId(`nav-${view}`);
      if (view === selected) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
      byId(`panel-${view}`).hidden = view !== selected;
    }
    byId("panel-intro").hidden = (core.modeOf(state) !== "severe");
    if (focus) byId(`nav-${selected === "intro" ? "settings" : selected}`).focus();
  }
  function controls() {
    const blocked = !state || busy || uncertain;
    const tagBlocked = blocked || (state && !core.usesTags(state)) || Boolean(state?.tagWarning) || Boolean(state?.groupSelectionInvalid);
    if (tagBlocked && dragTag) clearFavoriteDrag();
    for (const id of ["normal", "save"]) byId(id).disabled = blocked;
    for (const id of Object.values(fields)) byId(id).disabled = !state || uncertain || (busy && ["settings", "import"].includes(pendingState));
    byId("favorite-destination").disabled = tagBlocked;
    const items = tagBlocked ? [] : core.selectedGroup(state).tags;
    byId("clear-favorite-group").disabled = !items.length;
    byId("copy-group-tags").disabled = copyingFavorites || !discovery || !items.some(item => typeof item === "string");
    byId("copy-group-users").disabled = copyingFavorites || !discovery || !items.some(item => item?.type === "user");
    byId("group-name").disabled = !state || uncertain || !core.usesTags(state) || Boolean(state.tagWarning) || (busy && pendingState === "import");
    byId("save-group-name").disabled = tagBlocked;
    for (const id of ["edit-groups"]) byId(id).querySelectorAll("button").forEach(button => { button.disabled = blocked || (state && !core.usesTags(state)) || Boolean(state?.tagWarning); });
    byId("edit-tags").querySelectorAll("button").forEach(button => { button.disabled = tagBlocked || button.dataset.edge === "true" || (button.dataset.favoriteAction === "transfer" && !favoriteDestination); });
    for (const row of byId("edit-tags").children) row.draggable = !tagBlocked;
    byId("retry").disabled = busy;
    byId("nav-transfer").disabled = !state;
    const discoveryBlocked = blocked || !core.usesTags(state);
    byId("nav-discovery").disabled = !state || !core.usesTags(state);
    byId("tag-discovery-check").disabled = discoveryBlocked || !discovery;
    byId("tag-discovery-clear").disabled = discoveryBlocked || copyingPrompt;
    byId("tag-discovery-copy").disabled = discoveryBlocked || copyingPrompt || !discovery || Boolean(state?.tagWarning);
    byId("nav-authors").disabled = !state;
    byId("strict-user-block").disabled = blocked;
    byId("strict-user-block").checked = state?.strictUserBlockEnabled === true;
    const authorBlocked = blocked || !state?.noteUserId || Boolean(state?.authorWarning);
    for (const id of ["authors-hidden", "authors-allowed"]) for (const button of byId(id).querySelectorAll("button")) {
      button.disabled = blocked || Boolean(state?.authorWarning) || (button.dataset.remove !== "true" && (authorBlocked || button.dataset.self === "true"));
    }
    byId("edit-tags").setAttribute("aria-busy", String(busy));
    transferControls();
  }
  function renderTags() {
    if (dragTag) clearFavoriteDrag();
    const editor = byId("edit-tags"), scroll = byId("favorite-list");
    if (renderedGroupId) favoriteScrolls.set(renderedGroupId, scroll.scrollTop);
    editor.replaceChildren();
    if (!core.usesTags(state)) { byId("edit-groups").replaceChildren(); return; }
    const group = core.selectedGroup(state), tags = group.tags;
    const destinations = core.availableGroups(state).filter(item => item.id !== group.id);
    if (!destinations.some(item => item.id === favoriteDestination)) favoriteDestination = "";
    byId("clear-favorite-group").textContent = `${core.groupSymbols[core.groupIds.indexOf(group.id)]}の項目を全削除`;
    const destination = byId("favorite-destination"); destination.replaceChildren();
    const placeholder = document.createElement("option"); placeholder.value = ""; placeholder.textContent = "移動先を選択"; destination.append(placeholder);
    for (const item of destinations) {
      const option = document.createElement("option"); option.value = item.id;
      option.textContent = `${core.groupSymbols[core.groupIds.indexOf(item.id)]} ${core.groupName(item)}`; destination.append(option);
    }
    destination.value = favoriteDestination;
    for (const id of ["edit-groups"]) {
      const container = byId(id), focused = container.contains(document.activeElement) ? document.activeElement?.getAttribute("data-group-id") : null;
      container.replaceChildren(); container.setAttribute("role", "group"); container.setAttribute("aria-label", "お気に入りのグループ");
      core.availableGroups(state).forEach((item, index) => {
        const button = document.createElement("button"); button.type = "button"; button.textContent = core.groupSymbols[index];
        button.setAttribute("data-group-id", item.id); button.setAttribute("aria-label", `${button.textContent} ${core.groupName(item)}`);
        button.setAttribute("data-favorite-touch-drop", "");
        button.setAttribute("aria-pressed", String(item.id === group.id)); button.setAttribute("title", core.groupName(item));
        button.onclick = () => { if (!dragTag) void perform(() => platform.tag({ type: "SELECT_TAG_GROUP", groupId: item.id }), { focusGroup: [id, item.id] }); };
        button.ondragenter = button.ondragover = event => {
          const target = favoriteDropTarget(item.id);
          if (!target) return;
          if (event.dataTransfer) event.dataTransfer.dropEffect = target.duplicate ? "none" : "move";
          button.setAttribute("data-drag-over", "");
          if (!target.duplicate) event.preventDefault();
        };
        button.ondragleave = event => { if (!button.contains(event.relatedTarget)) button.removeAttribute("data-drag-over"); };
        button.ondrop = event => {
          const target = favoriteDropTarget(item.id), source = dragTag;
          if (!target) { if (dragTag) clearFavoriteDrag(); return; }
          event.preventDefault(); event.stopPropagation(); clearFavoriteDrag();
          if (target.duplicate) { byId("favorite-operation-status").textContent = "移動先には既に登録されています。元の項目は変更していません。"; return; }
          const operation = target.remove ? { type: "REMOVE_TAG", groupId: source.groupId, tag: source.tag } :
            { type: "TRANSFER_TAG", groupId: source.groupId, targetGroupId: target.group.id, tag: source.tag };
          void mutateTag(operation, {
            successMessage: target.remove ? `${core.favoriteLabel(source.tag)}をお気に入りから削除しました。` :
              `${core.favoriteLabel(source.tag)}を${core.groupSymbols[core.groupIds.indexOf(target.group.id)]} ${core.groupName(target.group)}へ移動しました。`,
            focusFavorite: { key: core.favoriteKey(source.tag), index: source.index, action: target.remove ? "remove" : "transfer" }
          });
        };
        container.append(button);
      });
      const name = document.createElement("span"); name.textContent = core.groupName(group); name.setAttribute("title", name.textContent); container.append(name);
      if (focused) container.querySelector(`[data-group-id="${focused}"]`)?.focus();
    }
    byId("tags-empty").hidden = tags.length !== 0;
    tags.forEach((tag, index) => {
      const row = document.createElement("li"); row.className = "tag-row"; row.dataset.favoriteKey = core.favoriteKey(tag); row.draggable = true;
      row.setAttribute("data-favorite-touch-drop", "");
      const name = document.createElement("a");
      name.textContent = typeof tag === "string" || tag.type === "article" ? core.favoriteLabel(tag) : tag.type === "membership" ? `${core.favoriteLabel(tag)} (${tag.userId})` : tag.type === "magazine" ? `${core.favoriteLabel(tag)} (${tag.userId}/${tag.magazineId})` : tag.displayName ? `＠${tag.displayName} (${tag.userId})` : `＠${tag.userId}`;
      if (["magazine", "membership"].includes(tag?.type)) {
        const ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg"), path = document.createElementNS(ns, "path");
        svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("width", "20"); svg.setAttribute("height", "20");
        svg.setAttribute("fill", "none"); svg.setAttribute("stroke", "currentColor"); svg.setAttribute("stroke-width", "1.6");
        svg.setAttribute("aria-hidden", "true"); svg.setAttribute("focusable", "false"); svg.setAttribute("class", "favorite-book-icon");
        svg.setAttribute("stroke-linecap", "round"); svg.setAttribute("stroke-linejoin", "round");
        path.setAttribute("d", tag.type === "membership" ? core.membershipIconPath : core.bookIconPath); svg.append(path); name.prepend(svg);
      }
      name.href = core.favoriteUrl(tag); name.setAttribute("target", "_self");
      name.setAttribute("title", name.textContent); name.className = "tag-name"; row.append(name);
      const actions = document.createElement("div"); actions.className = "favorite-row-actions"; row.append(actions);
      function action(text, label, operation, edge = false) {
        const button = document.createElement("button"); button.type = "button"; button.className = "secondary";
        button.textContent = text; button.setAttribute("aria-label", `${core.favoriteLabel(tag)}：${label}`); button.dataset.edge = String(edge); button.dataset.favoriteAction = operation.type === "REMOVE_TAG" ? "remove" : text === "↑" ? "up" : "down";
        button.onclick = () => { void mutateTag({ ...operation, groupId: group.id }, { focusFavorite: { key: core.favoriteKey(tag), index, action: button.dataset.favoriteAction } }); }; actions.append(button);
      }
      action("↑", "上へ移動", { type: "MOVE_TAG", tag, beforeTag: tags[index - 1] ?? null }, index === 0);
      action("↓", "下へ移動", { type: "MOVE_TAG", tag, beforeTag: tags[index + 2] ?? null }, index === tags.length - 1);
      action("削除", "削除", { type: "REMOVE_TAG", tag });
      const transfer = document.createElement("button"); transfer.type = "button"; transfer.textContent = "移動"; transfer.className = "favorite-transfer"; transfer.dataset.favoriteAction = "transfer";
      transfer.setAttribute("aria-label", `${core.favoriteLabel(tag)}を別グループへ移動`);
      transfer.onclick = () => {
        const target = core.availableGroups(state).find(item => item.id === favoriteDestination && item.id !== group.id);
        if (!target) return;
        void mutateTag({ type: "TRANSFER_TAG", groupId: group.id, targetGroupId: target.id, tag }, {
          successMessage: `${core.favoriteLabel(tag)}を${core.groupSymbols[core.groupIds.indexOf(target.id)]} ${core.groupName(target)}へ移動しました。`,
          focusFavorite: { key: core.favoriteKey(tag), index, action: "transfer" }
        });
      }; actions.append(transfer);
      function startDrag() {
        if (busy || uncertain || !core.usesTags(state) || state.tagWarning || state.groupSelectionInvalid || group.id !== state.selectedTagGroupId || !row.isConnected) return false;
        clearFavoriteDrag(); dragTag = { row, tag, groupId: group.id, index, selectionRevision: state.groupSelectionRevision };
        paintFavoriteDropTargets();
        return true;
      }
      row.ondragstart = event => {
        if (row.hasAttribute("data-favorite-touch-active") || !event.dataTransfer || !startDrag()) { event.preventDefault(); return; }
        event.dataTransfer.setData("text/plain", core.favoriteKey(tag)); event.dataTransfer.effectAllowed = "move";
      };
      row.ondragover = event => { if (favoriteDragValid()) event.preventDefault(); };
      row.ondrop = event => {
        if (!favoriteDragValid()) return;
        event.preventDefault(); event.stopPropagation(); const source = dragTag; clearFavoriteDrag();
        const rect = row.getBoundingClientRect();
        const beforeTag = Number.isFinite(event.clientY) && event.clientY > rect.top + rect.height / 2
          ? tags[index + 1] ?? null : tag;
        if (source.groupId !== state.selectedTagGroupId) return;
        void mutateTag({ type: "MOVE_TAG", groupId: source.groupId, tag: source.tag, beforeTag });
      };
      row.ondragend = clearFavoriteDrag;
      row.append(core.favoriteTouchHandle(row, byId("panel-tags"), scroll, startDrag, () => favoriteDragValid() && dragTag.row === row));
      editor.append(row);
    });
    renderedGroupId = group.id; scroll.scrollTop = favoriteScrolls.get(group.id) ?? 0;
  }
  function authorOperation(rule, action) {
    return { userId: rule.userId, displayName: rule.displayName, action,
      expectedAction: core.authorRule(state, rule.userId)?.action ?? null,
      expectedRevision: state.authorDisplayRevision, expectedSelf: state.noteUserId };
  }
  function renderAuthors() {
    let targetRow;
    byId("authors-state").textContent = state.authorWarning || (!state.noteUserId
      ? "自分を対象外にするため、設定で自分のnoteユーザー名を登録してください。登録の解除は可能です。"
      : "");
    byId("authors-state").hidden = !byId("authors-state").textContent;
    for (const [id, action] of [["authors-hidden", "hide"], ["authors-allowed", "allow"]]) {
      const list = byId(id); list.replaceChildren();
      const rules = core.sortAuthors(state.authorDisplayRules.filter(rule => rule.action === action));
      byId(`${id}-heading`).textContent = `${action === "hide" ? "非表示" : "表示を許可"}（${rules.length}件）`;
      for (const rule of rules) {
        const row = document.createElement("li"); row.className = "author-row";
        if (targetAuthorId === rule.userId.toLowerCase()) {
          row.setAttribute("data-author-target", "");
          row.setAttribute("tabindex", "-1");
          targetRow = row;
        }
        const link = document.createElement("a"); link.href = core.profileUrl(rule.userId); link.textContent = core.authorLabel(rule); row.append(link);
        const self = core.isSelf(state, rule.userId);
        if (self) { const note = document.createElement("span"); note.textContent = "自分のため対象外"; row.append(note); }
        for (const [label, next] of [[action === "hide" ? "表示を許可" : "非表示", action === "hide" ? "allow" : "hide"], ["登録を解除", null]]) {
          const button = document.createElement("button"); button.type = "button"; button.className = "secondary"; button.textContent = label;
          button.dataset.remove = String(next === null); button.dataset.self = String(self);
          button.setAttribute("aria-label", `${core.authorLabel(rule)}：${label}`);
          const operation = authorOperation(rule, next);
          button.onclick = () => { void perform(() => platform.author(operation), { kind: "author" }); }; row.append(button);
        }
        list.append(row);
      }
      if (!rules.length) { const empty = document.createElement("li"); empty.textContent = "登録はありません。"; list.append(empty); }
    }
    return targetRow;
  }
  function show(value) {
    const firstLoad = !state;
    const previous = state?.selectedTagGroupId;
    state = core.readSettings(value);
    document.querySelector("html").setAttribute("data-theme", core.themeOf(state));
    // 背景処理が正常項目と一緒に返した診断を、再正規化で消さない。
    if (typeof value?.tagWarning === "string" && value.tagWarning) state.tagWarning = value.tagWarning;
    if (value?.groupSelectionInvalid) state.groupSelectionInvalid = true;
    if (value?.authorWarning) state.authorWarning = value.authorWarning;
    const group = core.selectedGroup(state), currentDraft = draft(group.id);
    if (previous !== group.id) { dragTag = null; byId("favorite-operation-status").textContent = ""; }
    byId("group-name").value = currentDraft.nameDirty ? currentDraft.name : group.name;
    byId("group-name-form").hidden = !core.usesTags(state);
    tagDialog?.update(state);
    const active = document.activeElement;
    const hiddenFocus = (!core.usesTags(state) &&
      (byId("panel-tags").contains(active) || active === byId("nav-tags") ||
        byId("panel-discovery").contains(active) || active === byId("nav-discovery"))) ||
      (!core.usesFollowing(state) && active === byId("following")) ||
      (core.modeOf(state) !== "social" && active === byId("official-home"));
    if (!core.usesTags(state) && firstLoad && !authorsLocation && location.hash !== "#settings") selected = core.modeOf(state) === "severe" ? "intro" : "settings";
    if (core.modeOf(state) === "social" && selected === "intro") selected = "settings";
    if (core.usesTags(state) && selected === "intro") selected = "tags";
    for (const [field, id] of Object.entries(fields)) {
      if (dirty.has(field)) continue;
      if (["noteUserId", "mode", "theme"].includes(field)) byId(id).value = state[field];
      else byId(id).checked = state[field];
    }
    byId("home-menu").hidden = false;
    byId("nav-tags").hidden = !core.usesTags(state);
    byId("nav-discovery").hidden = !core.usesTags(state);
    byId("page-links").hidden = false;
    byId("following").hidden = !core.usesFollowing(state);
    byId("official-home").hidden = core.modeOf(state) !== "social";
    updateModeHelp();
    const profile = core.profileUrl(state.noteUserId);
    byId("profile").textContent = profile ? `${state.noteUserId}のページ` : "自分のページ（未設定）";
    if (profile) { byId("profile").href = profile; byId("profile").removeAttribute("aria-disabled"); }
    else { byId("profile").setAttribute("href", "#settings"); byId("profile").removeAttribute("aria-disabled"); }
    byId("mode").textContent = state.enabled
      ? `拡張ON：${core.modeOf(state) === "social" ? "note公式ホームを表示します。" : "通常ホームを専用ホームへ転送します。"} ${modeNames[core.modeOf(state)]}`
      : "拡張OFF：通常のnoteを利用できます。拡張アイコンからONへ戻せます。";
    const warning = state.tagWarning || (state.groupSelectionInvalid ? "保存済みの選択に異常があります。グループを選び直してください。" : "");
    byId("tag-warning").hidden = !warning; byId("tag-warning").textContent = warning;
    selectView(selected, hiddenFocus);
    renderTags();
    const authorRow = renderAuthors();
    controls();
    if (firstLoad && selected === "authors" && authorRow) {
      authorRow.scrollIntoView?.({ block: "center" });
      authorRow.focus({ preventScroll: true });
    }
  }
  async function refresh() {
    if (busy) return;
    busy = true; controls();
    const before = revision;
    byId("status").textContent = "設定と転送状態を確認しています…";
    try {
      const value = await platform.getState(); uncertain = false; if (before === revision) show(value);
      byId("status").textContent = location.hash === "#activation-failed" && !state.enabled
        ? "ONへの切り替えに失敗しました。拡張アイコンを押して再度お試しください。" : "設定と転送状態を確認しました。";
    } catch (error) {
      uncertain = true; byId("status").textContent = `確認できませんでした。${error.message} 「設定」の「状態を再確認」で再試行できます。`;
      if (!state) {
        byId("home-menu").hidden = false;
        byId("nav-tags").hidden = true;
        byId("page-links").hidden = true;
      }
      selectView("settings");
    }
    finally { busy = false; controls(); }
  }
  async function perform(task, options = {}) {
    if (busy || uncertain || !state) return;
    busy = true; pendingState = options.kind ?? "tag"; controls();
    const before = revision; let completed = false;
    byId(pendingState === "tag" ? "favorite-operation-status" : "status").textContent = "保存しています…";
    try {
      const result = await task();
      if (options.kind === "settings" || options.kind === "import") dirty.clear();
      if (options.kind === "import") {
        drafts.clear(); dragTag = null; favoriteDestination = ""; favoriteScrolls.clear(); renderedGroupId = undefined;
        byId("favorite-destination").value = "";
      }
      if (options.rename && draft(options.rename.groupId).name === options.rename.name) draft(options.rename.groupId).nameDirty = false;
      show(before === revision ? result : state);
      byId(pendingState === "tag" ? "favorite-operation-status" : "status").textContent = options.successMessage || "保存しました。";
      if (options.kind === "import") { byId("transfer-status").textContent = "設定を読み込みました。各画面へ反映しました。"; renderImportReport(result.importReport ?? options.importReport, true); }
      if (options.off) location.assign("https://note.com/");
      if (options.focusGroup) byId(options.focusGroup[0]).querySelector(`[data-group-id="${options.focusGroup[1]}"]`)?.focus();
      completed = true;
    } catch (error) {
      uncertain = error.code === "UNCONFIRMED";
      byId("status").textContent = `処理できませんでした。${error.message}`;
      if (pendingState === "tag") byId("favorite-operation-status").textContent = `処理できませんでした。${error.message}`;
      if (options.kind === "import") byId("transfer-status").textContent = `読み込みを完了できませんでした。${error.message}`;
      if (uncertain) selectView("settings", true);
      if (["CONFLICT", "MODE_RESTRICTED", "INVALID_TAGS", "INVALID_AUTHORS"].includes(error.code)) {
        try { show(await platform.getState()); } catch { uncertain = true; }
      }
    } finally {
      busy = false; pendingState = false; controls();
      if (completed && options.focusFavorite && core.usesTags(state)) {
        const scroll = byId("favorite-list"), top = scroll.scrollTop, rows = [...byId("edit-tags").children];
        const row = rows.find(item => item.dataset.favoriteKey === options.focusFavorite.key) || rows[Math.min(options.focusFavorite.index, rows.length - 1)];
        const button = row && [...row.querySelectorAll("button")].find(item => item.dataset.favoriteAction === options.focusFavorite.action && !item.disabled);
        (button || row?.querySelector("a") || scroll).focus({ preventScroll: true }); scroll.scrollTop = top;
      }
    }
  }
  function mutateTag(operation, options) { return perform(() => platform.tag(operation), options); }
  byId("strict-user-block").onchange = event => {
    const strictUserBlockEnabled = event.target.checked;
    void perform(() => platform.save({ strictUserBlockEnabled }), { kind: "author" });
  };
  for (const [field, id] of Object.entries(fields)) {
    byId(id).addEventListener(field === "noteUserId" ? "input" : "change", () => { dirty.add(field); if (field === "mode") updateModeHelp(); });
  }
  byId("settings").onsubmit = event => {
    event.preventDefault();
    const patch = {};
    for (const field of dirty) patch[field] = ["noteUserId", "mode", "theme"].includes(field) ? byId(fields[field]).value : byId(fields[field]).checked;
    try { if (Object.hasOwn(patch, "noteUserId")) patch.noteUserId = core.normalizeUserId(patch.noteUserId); }
    catch (error) { byId("status").textContent = error.message; byId("note-user").focus(); return; }
    void perform(() => platform.save(patch), { kind: "settings" });
  };
  byId("favorite-destination").onchange = () => {
    const value = byId("favorite-destination").value;
    favoriteDestination = core.availableGroups(state).some(group => group.id === value && group.id !== state.selectedTagGroupId) ? value : "";
    byId("favorite-destination").value = favoriteDestination; controls();
  };
  byId("clear-favorite-group").onclick = async () => {
    if (byId("clear-favorite-group").disabled || byId("confirm-dialog").open) return;
    const group = core.selectedGroup(state);
    const symbol = core.groupSymbols[core.groupIds.indexOf(group.id)];
    const operation = {
      type: "CLEAR_TAG_GROUP",
      groupId: group.id,
      expectedTagGroupsRevision: state.tagGroupsRevision,
      expectedGroupSelectionRevision: state.groupSelectionRevision
    };
    if (!await confirmChange(`${symbol} ${core.groupName(group)}の${group.tags.length}件をすべて削除しますか？`)) return;
    await mutateTag(operation, {
      successMessage: `${symbol}の項目をすべて削除しました。`,
      focusFavorite: { index: 0 }
    });
  };
  byId("edit-tags").setAttribute("data-favorite-touch-drop", "");
  byId("edit-tags").ondragover = event => { if (favoriteDragValid()) event.preventDefault(); };
  byId("edit-tags").ondrop = event => {
    if (!favoriteDragValid()) return;
    event.preventDefault(); const tag = dragTag; clearFavoriteDrag();
    if (tag.groupId !== state.selectedTagGroupId) return;
    void mutateTag({ type: "MOVE_TAG", groupId: tag.groupId, tag: tag.tag, beforeTag: null });
  };
  byId("group-name").addEventListener("input", () => {
    const group = core.selectedGroup(state), value = draft(group.id);
    if (!value.nameDirty) value.expectedName = group.name;
    value.nameDirty = true; value.name = byId("group-name").value;
  });
  byId("group-name-form").onsubmit = event => {
    event.preventDefault(); const group = core.selectedGroup(state), value = draft(group.id);
    void perform(() => platform.tag({ type: "RENAME_TAG_GROUP", groupId: group.id, name: byId("group-name").value, expectedName: value.nameDirty ? value.expectedName : group.name }), { rename: { groupId: group.id, name: value.name } });
  };
  async function copyGroupList(button, type, label) {
    if (button.disabled) return;
    const group = core.selectedGroup(state);
    const { text, count, skipped } = discovery.shareList(group.tags, type);
    const status = byId("favorite-operation-status");
    if (!count) { status.textContent = `${label}${skipped}件を共有形式にできませんでした。`; return; }
    copyingFavorites = true; controls();
    let message;
    try {
      await navigator.clipboard.writeText(text);
      message = `${label}を${count}件クリップボードにコピーしました。${skipped ? `共有形式にできなかった${skipped}件は省きました。` : ""}`;
    } catch { message = `${label}をコピーできませんでした。`; }
    finally { copyingFavorites = false; controls(); }
    if (core.selectedGroup(state)?.id === group.id) status.textContent = message;
  }
  const copyGroupTags = byId("copy-group-tags"), copyGroupUsers = byId("copy-group-users");
  copyGroupTags.onclick = () => copyGroupList(copyGroupTags, "tag", "タグ");
  copyGroupUsers.onclick = () => copyGroupList(copyGroupUsers, "user", "ユーザーID");
  for (const name of views) byId(`nav-${name}`).onclick = () => selectView(name);
  byId("home-menu").onkeydown = event => {
    const visible = !state ? ["settings"] : !core.usesTags(state) ? ["settings", "authors", "transfer"] : views;
    if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    let index = visible.indexOf(selected);
    if (event.key === "Home") index = 0;
    else if (event.key === "End") index = visible.length - 1;
    else index = (index + (event.key === "ArrowDown" ? 1 : -1) + visible.length) % visible.length;
    selectView(visible[index], true);
  };
  byId("previous-page").onclick = () => platform.goBackUnrestricted();
  byId("profile").onclick = event => {
    if (state?.noteUserId) return;
    event.preventDefault();
    selectView("settings");
    byId(byId("note-user").disabled ? "nav-settings" : "note-user").focus();
  };
  byId("normal").onclick = () => { void perform(() => platform.save({ enabled: false }), { off: true }); };
  byId("retry").onclick = () => { void refresh(); };
  byId("settings-json").oninput = () => { byId("transfer-status").textContent = ""; transferControls(); };
  byId("clear-settings-json").onclick = () => {
    if (byId("clear-settings-json").disabled) return;
    byId("settings-json").value = "";
    byId("transfer-status").textContent = "";
    transferControls();
    byId("settings-json").focus();
  };
  async function exportSettings(toFile = false) {
    if (byId(toFile ? "save-settings-file" : "export-settings").disabled) return;
    if (!toFile && byId("settings-json").value && !await confirmChange("テキストエリアの内容を、保存済み設定のJSONで置き換えますか？")) return;
    busy = true; pendingState = "export"; controls();
    const before = revision;
    try {
      const saved = await platform.getState();
      if (before === revision) show(saved);
      const json = core.exportSettings(before === revision ? saved : state, { pretty: toFile });
      core.parseSettingsExport(json);
      if (toFile) {
        const url = URL.createObjectURL(new Blob([json], { type: "application/json;charset=utf-8" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = "hikikomori-note-settings.json";
        document.body.append(link);
        try { link.click(); }
        finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
        byId("transfer-status").textContent = "設定ファイルのダウンロードを開始しました。";
      } else {
        byId("settings-json").value = json;
        byId("transfer-status").textContent = "JSONを表示しました。「コピー」またはテキストの選択でコピーして保存してください。";
      }
    } catch (error) { byId("transfer-status").textContent = `書き出せませんでした。${error.message}`; }
    finally { busy = false; pendingState = false; controls(); }
  }
  byId("export-settings").onclick = () => exportSettings();
  byId("save-settings-file").onclick = () => exportSettings(true);
  byId("copy-settings").onclick = async () => {
    if (byId("copy-settings").disabled) return;
    copying = true; transferControls();
    try {
      await navigator.clipboard.writeText(byId("settings-json").value);
      byId("transfer-status").textContent = "設定をクリップボードにコピーしました。移行先の「設定の移行」に貼り付けるか、テキストファイルやnoteの下書きなどに保存してください。";
    } catch { byId("transfer-status").textContent = "コピーできませんでした。テキストエリアから手動でコピーしてください。"; }
    finally { copying = false; transferControls(); }
  };
  async function importSettings() {
    transferControls();
    if (byId("import-settings").disabled) return;
    const json = byId("settings-json").value, expectedToken = core.settingsToken(state), report = parsedImport;
    if (!await confirmChange(`有効な${report.applied.length}項目を適用します。指定のない項目と不正な項目の現在値は維持します。指定された一覧は有効な内容で置き換えます。お気に入りはタグ・作者・マガジン・メンバーシップ、作者の表示設定を含みます。明示された空配列は一覧を解除します。未保存の入力は破棄します。読み込みますか？`)) return;
    return perform(() => platform.importSettings({ json, expectedToken }), { kind: "import", importReport: report });
  }
  byId("import-settings").onclick = importSettings;
  const settingsFile = byId("settings-file");
  byId("load-settings-file").onclick = () => {
    if (!byId("load-settings-file").disabled) settingsFile.click();
  };
  settingsFile.onchange = async () => {
    const file = settingsFile.files?.[0];
    settingsFile.value = "";
    if (!file || byId("load-settings-file").disabled) return;
    busy = true; pendingState = "read-file"; controls();
    let text;
    try {
      const limit = byId("settings-json").maxLength;
      // UTF-8のバイト数はUTF-16のコード単位数の最大3倍。BOMの3バイトも許容する。
      if (file.size > limit * 3 + 3) throw new Error("設定JSONは1,048,576文字以内で入力してください。");
      text = await file.text();
      if (text.length > limit) throw new Error("設定JSONは1,048,576文字以内で入力してください。");
    } catch (error) { byId("transfer-status").textContent = `ファイルを読み込めませんでした。${error.message}`; return; }
    finally { busy = false; pendingState = false; controls(); }
    byId("settings-json").value = text;
    byId("settings-json").oninput();
    return importSettings();
  };
  byId("tag-discovery-check").onclick = () => {
    if (byId("tag-discovery-check").disabled) return;
    try {
      const items = discovery.extract(byId("tag-discovery-text").value);
      byId("tag-discovery-status").textContent = items.length ? "" : discovery.emptyMessage;
      if (items.length) tagDialog.open(items, state);
    } catch (error) { byId("tag-discovery-status").textContent = error.message; }
  };
  byId("tag-discovery-clear").onclick = () => {
    if (byId("tag-discovery-clear").disabled) return;
    byId("tag-discovery-text").value = "";
    byId("tag-discovery-status").textContent = "";
    byId("tag-discovery-text").focus();
  };
  byId("tag-discovery-copy").onclick = async () => {
    if (byId("tag-discovery-copy").disabled) return;
    copyingPrompt = true; controls();
    try { await navigator.clipboard.writeText(discovery.prompt(state)); byId("tag-discovery-status").textContent = "タグ提案用プロンプトをコピーしました。チャットAIに貼り付けてください。"; }
    catch { byId("tag-discovery-status").textContent = "プロンプトをコピーできませんでした。もう一度お試しください。"; }
    finally { copyingPrompt = false; controls(); }
  };
  platform.subscribe(value => { revision++; show(value); });
  void refresh();
})();
