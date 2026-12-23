"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const { documentFromHtml } = require("./helpers/dom.cjs");
const source = name => fs.readFileSync(path.join(__dirname, "..", name), "utf8");
const hidden = { userId: "hidden_id", displayName: "非表示の作者", action: "hide" };

function fixture(extra = {}) {
  const c = vm.createContext({ URL, URLSearchParams, ...extra });
  vm.runInContext(source("src/common.js"), c);
  const name = c.HikikomoriNote ? "HikikomoriNote" : "OshaberiNote";
  return { c, name, core: c[name] };
}

test("非表示の作者を単独で指定した記事検索のみ停止する", () => {
  const { core } = fixture();
  const settings = core.readSettings({
    ...core.defaultSettings(), noteUserId: "myself",
    authorDisplayRules: [hidden, { userId: "public_id", action: "allow", displayName: "" }]
  });
  const url = "https://note.com/search?q=from%3A%40HIDDEN_ID+";
  assert.equal(core.hiddenAuthorSearch(url + "&context=note", settings)?.userId, hidden.userId);
  assert.equal(core.hiddenAuthorSearch(url, settings)?.userId, hidden.userId);
  for (const destination of [
    url + "&context=magazine", url + "&context=note&context=note",
    url + "&q=other", url + "keyword", url.replace("HIDDEN_ID", ""),
    url.replace("HIDDEN_ID", "hidden_id2"), url.replace("HIDDEN_ID", "public_id"),
    url.replace("note.com", "example.com")
  ]) assert.equal(core.hiddenAuthorSearch(destination, settings), null, destination);
  for (const changes of [{ enabled: false }, { noteUserId: "" }, { noteUserId: hidden.userId }, { authorWarning: "invalid" }]) {
    assert.equal(core.hiddenAuthorSearch(url, { ...settings, ...changes }), null);
  }
});

async function pageFixture(patch = {}, hash = "#hidden_id") {
  const document = documentFromHtml(source("author-search.html"));
  document.documentElement = document.querySelector("html");
  const moves = [];
  const { c, name, core } = fixture({ document, location: { hash, assign: url => moves.push(url), replace: url => moves.push(url) },
    history: { length: 2 }, navigation: { canGoBack: false } });
  const home = "chrome-extension://test/home.html";
  let settings = { ...core.defaultSettings(), noteUserId: "myself", authorDisplayRules: [hidden], ...patch };
  c[name + "Platform"] = { homeUrl: () => home, load: async () => settings, goBackUnrestricted: () => moves.push("back") };
  vm.runInContext(source("src/author-search.js"), c);
  await new Promise(resolve => setImmediate(resolve));
  const node = id => document.getElementById("author-search-" + id);
  const submit = () => node("form").onsubmit({ preventDefault() {} });
  return { core, home, moves, node, submit, change: patch => { settings = { ...settings, ...patch }; } };
}

test("有料検索の案内で手動再検索する場合だけ、検索語と並び順をすべての記事へ引き継ぐ", async () => {
  for (const reason of ["paid-only", "all-hidden"]) {
    const query = "#桐生競艇 + & ";
    const hash = "#" + new URLSearchParams({ search: reason, q: query, sort: "hot", mode: "search", next: "https://example.com" });
    const { moves, node } = await pageFixture({}, hash);
    assert.equal(node("form").hidden, true);
    assert.equal(node("settings").hidden, true);
    assert.equal(node("all-articles").hidden, false);
    assert.match(node("notice").textContent, reason === "paid-only" ? /有料記事に絞った検索/ : /追加読み込み/);
    assert.deepEqual(moves, []);
    node("all-articles").onclick();
    const [url] = moves.map(value => new URL(value));
    assert.equal(url.origin + url.pathname, "https://note.com/search");
    assert.deepEqual(Object.fromEntries(url.searchParams), { context: "note", q: query, sort: "hot", mode: "search" });
  }
});
test("案内に作者名を表示し、有効な別の作者検索だけ送信する", async () => {
  const { core, moves, node, submit, change } = await pageFixture();
  assert.match(node("notice").textContent, /非表示の作者（@hidden_id）/);
  const input = node("query");
  assert.equal(input.getAttribute("value"), "from:@");
  for (const query of ["from:@", "from:@hidden_id", "from:@other keyword"]) {
    input.value = query;
    await submit();
    assert.deepEqual(moves, []);
  }
  input.value = "from:@another";
  change({ authorDisplayRules: [hidden, { userId: "another", action: "hide", displayName: "もう一人" }] });
  await submit();
  assert.match(node("notice").textContent, /もう一人（@another）/);
  assert.deepEqual(moves, []);
  input.value = "from:@public_id";
  await submit();
  assert.deepEqual(moves, [core.authorSearchUrl("public_id")]);
});

test("案内のブラウザバックは別オリジンの履歴も扱う", async () => {
  const { moves, node } = await pageFixture();
  node("back").onclick();
  assert.deepEqual(moves, ["back"]);
});

test("案内のボタンから現在表示している作者の表示管理、設定、フォロー中のTLを開く", async () => {
  const { home, moves, node, submit, change } = await pageFixture();
  assert.equal(node("following").hidden, false);
  change({ authorDisplayRules: [hidden, { userId: "another", action: "hide", displayName: "" }] });
  node("query").value = "from:@another";
  await submit();
  for (const id of ["settings", "options", "following"]) {
    const button = node(id);
    assert.equal(button.tagName, "BUTTON");
    button.onclick();
  }
  assert.deepEqual(moves, [home + "#authors/another", home + "#settings", "https://note.com/following"]);
});

test("ミュートの案内から現在表示している作者のクリエイターページを開く", async () => {
  const { moves, node, submit, change } = await pageFixture();
  const button = node("profile");
  assert.equal(button.hidden, false);
  await button.onclick();
  assert.deepEqual(moves, ["https://note.com/hidden_id"]);
  change({ authorDisplayRules: [hidden, { userId: "another", action: "hide", displayName: "" }] });
  node("query").value = "from:@another";
  await submit();
  await button.onclick();
  assert.deepEqual(moves, ["https://note.com/hidden_id", "https://note.com/another"]);
});

test("完全ブロックではボタンを隠し、案内を開いた後に設定が変わった場合も遷移しない", async () => {
  const blocked = await pageFixture({ strictUserBlockEnabled: true });
  assert.equal(blocked.node("profile").hidden, true);
  await blocked.node("profile").onclick();
  assert.deepEqual(blocked.moves, []);
  const muted = await pageFixture();
  muted.change({ strictUserBlockEnabled: true });
  await muted.node("profile").onclick();
  assert.equal(muted.node("profile").hidden, true);
  assert.deepEqual(muted.moves, []);
});

test("重度ひきこもりモードではフォロー中のTLを表示しない", async () => {
  const { node } = await pageFixture({ mode: "severe" });
  assert.equal(node("following").hidden, true);
});
