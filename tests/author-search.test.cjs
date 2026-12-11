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
  const c = vm.createContext({ URL, ...extra });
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

test("案内に作者名と設定へのリンクを表示し、有効な別の作者検索だけ送信する", async () => {
  const document = documentFromHtml(source("author-search.html"));
  document.documentElement = document.querySelector("html");
  const moves = [];
  const { c, name, core } = fixture({ document, location: { hash: "#hidden_id", assign: url => moves.push(url) }, history: { length: 1 } });
  const home = "chrome-extension://test/home.html";
  let settings = { ...core.defaultSettings(), noteUserId: "myself", authorDisplayRules: [hidden] };
  c[name + "Platform"] = { homeUrl: () => home, load: async () => settings };
  vm.runInContext(source("src/author-search.js"), c);
  await new Promise(resolve => setImmediate(resolve));
  const node = id => document.getElementById("author-search-" + id);
  assert.match(node("notice").textContent, /非表示の作者（@hidden_id）/);
  assert.equal(node("settings").href, home + "#authors/hidden_id");
  const input = node("query");
  assert.equal(input.getAttribute("value"), "from:@");
  const submit = () => node("form").onsubmit({ preventDefault() {} });
  for (const query of ["from:@", "from:@hidden_id", "from:@other keyword"]) {
    input.value = query;
    await submit();
    assert.deepEqual(moves, []);
  }
  input.value = "from:@another";
  settings = { ...settings, authorDisplayRules: [hidden, { userId: "another", action: "hide", displayName: "もう一人" }] };
  await submit();
  assert.match(node("notice").textContent, /もう一人（@another）/);
  assert.deepEqual(moves, []);
  input.value = "from:@public_id";
  await submit();
  assert.deepEqual(moves, [core.authorSearchUrl("public_id")]);
});
