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
  let displayedAuthorId;

  function showAuthor(rule, settings) {
    const id = "@" + rule.userId;
    const name = rule.displayName ? `${rule.displayName}（${id}）` : id;
    notice.textContent = `${name} は非表示に設定されているため、記事検索を中止しました。`;
    displayedAuthorId = rule.userId;
    profileButton.hidden = Boolean(core.strictUserBlockActive?.(settings));
  }

  byId("author-search-back").onclick = () => {
    if (history.length > 1 && globalThis.navigation?.canGoBack !== false) platform.goBackUnrestricted();
    else location.assign(platform.homeUrl());
  };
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
