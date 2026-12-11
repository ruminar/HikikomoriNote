(() => {
  "use strict";
  const core = globalThis.HikikomoriNote ?? globalThis.OshaberiNote;
  const platform = globalThis.HikikomoriNotePlatform ?? globalThis.OshaberiNotePlatform;
  const byId = id => document.getElementById(id);
  const input = byId("author-search-query");
  const submit = byId("author-search-submit");
  const status = byId("status");
  const notice = byId("author-search-notice");
  const settingsLink = byId("author-search-settings");
  const requestedId = /^#([a-zA-Z0-9_]+)$/.exec(location.hash)?.[1];

  function showAuthor(rule) {
    const id = "@" + rule.userId;
    const name = rule.displayName ? `${rule.displayName}（${id}）` : id;
    notice.textContent = `${name} は非表示に設定されているため、記事検索を中止しました。`;
    settingsLink.href = platform.homeUrl() + "#authors/" + encodeURIComponent(rule.userId);
  }

  byId("author-search-back").onclick = () => {
    if (history.length > 1 && globalThis.navigation?.canGoBack !== false) platform.goBackUnrestricted();
    else location.assign(platform.homeUrl());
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
        showAuthor(rule);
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
      const rule = requestedId ? core.authorRule(settings, requestedId) : null;
      if (rule?.action === "hide") showAuthor(rule);
    } catch {
      status.textContent = "設定を読み込めませんでした。";
    } finally {
      submit.disabled = false;
    }
  })();
})();
