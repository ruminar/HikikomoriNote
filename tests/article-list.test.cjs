"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { documentFromHtml } = require("./helpers/dom.cjs");

const note = "https://note.com";
const timeline = note + "/following";
const search = note + "/search?q=tag&context=note&sort=new";
const magazine = note + "/writer/m/m123";
const first = note + "/writer/n/n1";
const second = note + "/other/n/n2";
const settle = () => new Promise(resolve => setImmediate(resolve));

function modules() {
  const context = vm.createContext({ URL, Date, console });
  for (const file of ["common", "articles", "article-list", "note-ui", "article-list-pane"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "src", file + ".js"), "utf8"), context);
  }
  return context;
}
function snapshot(sourceUrl, sourceType, url, editable = false) {
  return {
    schemaVersion: 1, sourceUrl, sourceType, sourceHasMagazineEditLink: editable,
    articles: [{ url, articleId: new URL(url).pathname.split("/").at(-1), title: "記事" }]
  };
}
function background() {
  const context = modules(), data = new Map(), tabs = new Map([[1, timeline], [2, first]]), opened = [];
  let remove, delay, failSnapshot = false;
  const port = {
    onArticleListTabRemoved: listener => { remove = listener; },
    articleListTab: async sender => ({ id: sender.tab.id, url: tabs.get(sender.tab.id) }),
    getArticleList: async keys => Object.fromEntries(keys.map(key => [key, data.get(key)])),
    setArticleList: async (key, value) => {
      if (key.endsWith(":pending")) await delay;
      if (key.endsWith(":snapshot") && failSnapshot) throw Error("quota");
      data.set(key, structuredClone(value));
    },
    removeArticleList: async keys => { for (const key of keys) data.delete(key); },
    openArticleListMagazine: async (tab, url) => { opened.push([tab.id, url]); }
  };
  const handle = context.HikikomoriNoteArticleList.createStore(port);
  const send = (type, patch, tabId = 1) => handle({ type, patch }, { tab: { id: tabId } });
  const stage = (pageUrl, target, list, extra = {}) => send("stage-article-list", {
    pageUrl, target, snapshot: list, time: Date.now() - 10, documentId: "source-document", ...extra
  });
  const read = (pageUrl, kind, from, tabId = 1) => {
    tabs.set(tabId, pageUrl);
    return send("read-article-list", {
      pageUrl, arrival: { kind, from, time: Date.now(), documentId: kind === "spa" ? "source-document" : "article-document" }
    }, tabId);
  };
  return { stage, read, send, data, tabs, opened, remove, delay: promise => { delay = promise; }, failSnapshot: () => { failSnapshot = true; } };
}

test("一覧クリックだけでは更新せず、本文到着後に確定する。履歴からはそのタブの最新一覧を読む", async () => {
  const f = background();
  await f.stage(timeline, first, snapshot(timeline, "timeline", first));
  assert.equal(f.data.has("article-list:1:snapshot"), false);
  assert.equal((await f.read(first, "link", "", 2)).snapshot, null);
  assert.equal((await f.read(first, "link", timeline)).snapshot.sourceUrl, timeline);
  f.tabs.set(1, search);
  await f.stage(search, second, snapshot(search, "search", second));
  assert.equal((await f.read(second, "spa", search)).snapshot.sourceUrl, search);
  assert.equal((await f.read(first, "history", "")).snapshot.sourceUrl, search);
  f.remove(1);
  await settle();
  assert.equal(f.data.size, 0);
});

test("キャンセル後の直接アクセス・別の遷移先・異なるmagazine_keyで一覧を置換しない", async () => {
  const f = background();
  await f.stage(timeline, first, snapshot(timeline, "timeline", first));
  await f.read(first, "link", timeline);
  for (const [destination, referrer] of [[second, ""], [first, magazine], [second + "?magazine_key=m999", magazine]]) {
    const target = second + "?magazine_key=m123";
    f.tabs.set(1, magazine);
    await f.stage(magazine, target, snapshot(magazine, "magazine", target), { publicMagazine: true });
    assert.equal((await f.read(destination, "link", referrer)).snapshot.sourceUrl, timeline);
  }
});

test("候補の保存を待って本文確認を処理し、容量不足では確定済み一覧を残す", async () => {
  const f = background();
  let release;
  f.delay(new Promise(resolve => { release = resolve; }));
  const waiting = f.stage(timeline, first, snapshot(timeline, "timeline", first));
  const arriving = f.read(first, "link", timeline);
  await settle();
  assert.equal(f.data.size, 0);
  release();
  await waiting;
  assert.equal((await arriving).snapshot.sourceUrl, timeline);
  f.tabs.set(1, search);
  await f.stage(search, second, snapshot(search, "search", second));
  f.failSnapshot();
  assert.equal((await f.read(second, "spa", search)).snapshot.sourceUrl, timeline);
  assert.equal(f.data.has("article-list:1:pending"), false);
});

test("公開マガジンで編集リンクを記録した場合だけ、保存済みの正規URLを別タブに渡す", async () => {
  const f = background(), target = first + "?magazine_key=m123";
  f.tabs.set(1, magazine);
  await f.stage(magazine, target, snapshot(magazine, "magazine", target, true));
  assert.equal(f.data.size, 0);
  await f.stage(magazine, target, snapshot(magazine, "magazine", target, true), { publicMagazine: true });
  assert.equal((await f.read(target, "link", magazine)).snapshot.sourceHasMagazineEditLink, true);
  await f.send("open-article-list-magazine", { pageUrl: target, url: "https://example.com/" });
  assert.deepEqual(f.opened, [[1, magazine]]);
  await f.send("open-article-list-magazine", { pageUrl: first });
  assert.equal(f.opened.length, 1);
});

function domFixture(html) {
  const context = modules(), doc = documentFromHtml(html);
  doc.body = doc.root;
  doc.documentElement = { clientWidth: 1100 };
  doc.title = "一覧";
  const win = {
    getComputedStyle: () => ({ display: "block", visibility: "visible" }),
    crypto: { randomUUID: () => "document" }, location: { href: first },
    performance: { getEntriesByType: () => [{ type: "navigate" }], timeOrigin: Date.now() }, setTimeout
  };
  const create = doc.createElement;
  doc.createElement = function (tag) {
    const element = create.call(this, tag);
    element.style = {};
    return element;
  };
  return { context, doc, win, ui: context.HikikomoriNoteUi.create(doc, win) };
}
function card(id, author = "writer", extra = "", linkSuffix = "") {
  return '<div class="grid-rows-subgrid"><div><a class="absolute inset-0" href="/' +
    author + '/n/' + id + linkSuffix + '"></a><h3></h3>' + extra + '</div></div>';
}

test("検索の取得済みカードから有料・ミュート・非表示・重複を除き、旧検索条件の一覧を採用しない", () => {
  const { context, doc, ui } = domFixture(
    '<main id="main-content"><a data-id="NavigationItem" href="/search?q=tag&amp;context=note" aria-current="page"></a>' +
    '<div><div aria-label="検索結果の並び順"><button aria-pressed="true" data-key="new"></button></div></div>' +
    '<div class="grid-cols-1 grid">' + card("n1") + card("n1") + card("n2", "paid", '<span class="text-text-success"></span>') +
    card("n3", "muted") + card("n4", "writer", "", "?magazine_key=m123") + card("n5") + '</div></main>'
  );
  const [tab, selected, , paid, , , hidden] = doc.querySelectorAll("a[href]");
  tab.href = search;
  paid.parentElement.querySelector("span").textContent = "¥300";
  hidden.parentElement.hidden = true;
  doc.querySelectorAll("h3").forEach((heading, index) => { heading.textContent = "記事" + index; });
  const settings = context.HikikomoriNote.readSettings({
    enabled: true, noteUserId: "self", hidePaidArticles: true, authorDisplayRevision: 0,
    authorDisplayRules: [{ userId: "muted", action: "hide", displayName: "ミュート" }]
  });
  const captured = ui.captureArticleList(selected, settings, search);
  assert.deepEqual(Array.from(captured.snapshot.articles, item => item.articleId), ["n1", "n4"]);
  assert.equal(captured.snapshot.articles[1].url, note + "/writer/n/n4?magazine_key=m123");
  assert.equal(ui.captureArticleList(selected, settings, search.replace("q=tag", "q=old")), null);
  assert.equal(ui.captureArticleList(selected, settings, search.replace("sort=new", "sort=hot")), null);
});

test("公開マガジンの実DOMに合わせ、aria-labelのないカードと純正編集リンクを認識する", () => {
  const { context, doc, ui } = domFixture(
    '<script></script><main><div><div class="flex flex-col gap-4 px-4 md:row-span-2"><h1></h1><button></button></div>' +
    '<a href="/writer" aria-label="作者のクリエイターページへ"></a></div>' +
    '<nav><a data-id="NavigationItem" href="/writer/m/m123"></a></nav>' +
    card("n1", "writer", "", "?magazine_key=m123") + '</main>'
  );
  doc.querySelector("h1").textContent = "マガジン";
  doc.querySelector("button").textContent = "並び替え・削除";
  doc.querySelector("h3").textContent = "記事";
  const script = doc.querySelector("script");
  const link = doc.querySelector('a[class~="inset-0"]');
  const settings = context.HikikomoriNote.readSettings({ enabled: true });
  const define = status => {
    script.textContent = JSON.stringify(JSON.stringify({ magazine: { id: 123, key: "m123", status } }));
  };
  define("public");
  assert.equal(ui.captureArticleList(link, settings, magazine).snapshot.sourceHasMagazineEditLink, true);
  doc.querySelector("button").textContent = "設定";
  assert.equal(ui.captureArticleList(link, settings, magazine).snapshot.sourceHasMagazineEditLink, false);
  define("private");
  assert.equal(ui.captureArticleList(link, settings, magazine), null);
  script.textContent = "";
  assert.equal(ui.captureArticleList(link, settings, magazine), null);
});

test("狭幅でも一覧を読み込み、拡大・縮小時には再取得せず右ペインと選択行を切り替える", async () => {
  const { context, doc, win, ui } = domFixture(
    '<article id="note-article"><div data-note-key="n1"><div id="note-body" data-name="body"></div></div></article>'
  );
  doc.querySelector('[id="note-body"]').getBoundingClientRect = () => ({ width: 620, right: 890 });
  let reads = 0;
  const pane = context.HikikomoriNoteArticleListPane.create(doc, win, {
    async articleList() { reads++; return { snapshot: snapshot(timeline, "timeline", first) }; }
  }, ui);
  pane.update(true, first);
  await settle();
  assert.equal(doc.querySelector("aside"), null);
  doc.documentElement.clientWidth = 1440;
  pane.update(true, first);
  assert.equal(doc.querySelector('[aria-current="page"]').href, first);
  assert.equal(doc.querySelector("aside").querySelector("a").href, timeline);
  doc.documentElement.clientWidth = 1100;
  pane.update(true, first);
  assert.equal(doc.querySelector("aside").hidden, true);
  assert.equal(reads, 1);
  pane.update(false, first);
  assert.equal(doc.querySelector("aside"), null);
});
