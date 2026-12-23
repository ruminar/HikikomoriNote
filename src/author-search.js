// SPDX-License-Identifier: GPL-3.0-only
(() => {
  "use strict";
  const core = globalThis.HikikomoriNote ?? globalThis.OshaberiNote;
  const platform = globalThis.HikikomoriNotePlatform ?? globalThis.OshaberiNotePlatform;
  const byId = id => document.getElementById(id);
  const input = byId("author-search-query");
  const submit = byId("author-search-submit");
  const status = byId("status");
  const notice = byId("author-search-notice");
  const profileButton = byId("author-search-profile");
  const followingButton = byId("author-search-following");
  const requestedId = /^#([a-zA-Z0-9_]+)$/.exec(location.hash)?.[1];
  const searchParams = new URLSearchParams(location.hash.slice(1));
  const searchReason = searchParams.get("search");
  let displayedAuthorId;

  function showPaidSearch() {
    byId("author-search-heading").textContent = "記事検索を中止しました";
    document.title = "記事検索を中止しました";
    byId("author-search-form").hidden = true;
    byId("author-search-settings").hidden = true;
    const query = searchParams.get("q");
    const explanation = searchReason === "paid-only"
      ? "「有料記事を非表示」が有効なため、有料記事に絞った検索を中止しました。"
      : "読み込んだ記事がすべて有料記事の非表示対象だったため、追加読み込みを中止しました。";
    notice.textContent = query ? `${explanation} 検索語「${query}」` : explanation;
    const allArticles = byId("author-search-all-articles");
    allArticles.hidden = false;
    allArticles.onclick = () => {
      const url = new URL("https://note.com/search");
      url.searchParams.set("context", "note");
      for (const key of ["q", "sort", "mode"]) {
        if (searchParams.has(key)) url.searchParams.set(key, searchParams.get(key));
      }
      location.replace(url.href);
    };
  }

  function showAuthor(rule, settings) {
    const id = "@" + rule.userId;
    const name = rule.displayName ? `${rule.displayName}（${id}）` : id;
    notice.textContent = `${name} は非表示に設定されているため、記事検索を中止しました。`;
    displayedAuthorId = rule.userId;
    profileButton.hidden = Boolean(core.strictUserBlockActive?.(settings));
  }

  byId("author-search-back").onclick = () => platform.goBackUnrestricted();
  byId("author-search-settings").onclick = () => {
    const target = displayedAuthorId ? "/" + encodeURIComponent(displayedAuthorId) : "";
    location.assign(platform.homeUrl() + "#authors" + target);
  };
  byId("author-search-options").onclick = () => location.assign(platform.homeUrl() + "#settings");
  followingButton.onclick = () => location.assign("https://note.com/following");
  profileButton.onclick = async () => {
    const id = displayedAuthorId;
    if (!id || profileButton.hidden || profileButton.disabled) return;
    profileButton.disabled = true;
    try {
      const settings = core.readSettings(await platform.load());
      if (id !== displayedAuthorId) return;
      if (core.strictUserBlockActive?.(settings) && core.authorRule(settings, id)?.action === "hide") {
        profileButton.hidden = true;
        status.textContent = "この作者は完全ブロックの対象になっています。";
        return;
      }
      location.assign(core.profileUrl(id));
    } catch {
      status.textContent = "設定を読み込めませんでした。";
    } finally {
      profileButton.disabled = false;
    }
  };
  byId("author-search-form").onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const id = /^(?:from:@)?([a-zA-Z0-9_]+)$/.exec(input.value.trim())?.[1];
    if (!id) {
      status.textContent = "検索する作者IDを入力してください。";
      input.focus();
      return;
    }
    submit.disabled = true;
    try {
      const url = core.authorSearchUrl(id);
      const settings = core.readSettings(await platform.load());
      const rule = core.hiddenAuthorSearch(url, settings);
      if (rule) {
        showAuthor(rule, settings);
        status.textContent = "別の作者IDを入力してください。";
        input.focus();
      } else {
        location.assign(url);
      }
    } catch (error) {
      status.textContent = error.message || "検索できませんでした。";
    }
    submit.disabled = false;
  };
  if (searchReason === "paid-only" || searchReason === "all-hidden") showPaidSearch();
  void (async () => {
    try {
      const settings = core.readSettings(await platform.load());
      document.documentElement.setAttribute("data-theme", settings.theme);
      followingButton.hidden = !core.usesFollowing(settings);
      const rule = requestedId ? core.authorRule(settings, requestedId) : null;
      if (rule?.action === "hide") showAuthor(rule, settings);
    } catch {
      status.textContent = "設定を読み込めませんでした。";
    } finally {
      submit.disabled = false;
    }
  })();
})();
