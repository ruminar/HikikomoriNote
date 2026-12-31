"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { randomUUID } = require("node:crypto");
const { documentFromHtml } = require("./helpers/dom.cjs");

const note = "https://note.com";
const timeline = note + "/following";
const search = note + "/search?q=tag&context=note&sort=new";
const magazine = note + "/writer/m/m123";
const creatorMagazines = note + "/writer/magazines";
const ownNotes = note + "/notes?status=published";
const first = note + "/writer/n/n1";
const second = note + "/other/n/n2";
const account = "/production/uploads/images/1234/profile_test.png";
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
  const containers = new Map();
  const windows = new Map();
  let remove, delay, failSnapshot = false;
  const port = {
    onArticleListTabRemoved: listener => { remove = listener; },
    articleListTab: async sender => ({
      id: sender.tab.id, url: tabs.get(sender.tab.id), cookieStoreId: containers.get(sender.tab.id), windowId: windows.get(sender.tab.id)
    }),
    getArticleList: async keys => Object.fromEntries(keys.map(key => [key, data.get(key)])),
    setArticleList: async (key, value) => {
      if (key.endsWith(":pending")) await delay;
      if (key.endsWith(":snapshot") && failSnapshot) throw Error("quota");
      data.set(key, structuredClone(value));
    },
    removeArticleList: async keys => { for (const key of keys) data.delete(key); },
    openArticleListMagazine: async (tab, url, prepare) => {
      opened.push([tab.id, url]);
      tabs.set(3, url);
      await prepare(3);
    }
  };
  const handle = context.HikikomoriNoteArticleList.createStore(port);
  const send = (type, patch, tabId = 1) => handle({ type, patch }, { tab: { id: tabId } });
  const stage = (pageUrl, target, list, extra = {}) => send("stage-article-list", {
    pageUrl, target, snapshot: list, time: Date.now() - 10, documentId: "source-document", ...extra
  });
  const read = (pageUrl, kind, from, tabId = 1, profile = null) => {
    tabs.set(tabId, pageUrl);
    return send("read-article-list", {
      pageUrl, account: profile, arrival: { kind, from, time: Date.now(), documentId: kind === "spa" ? "source-document" : "article-document" }
    }, tabId);
  };
  return { stage, read, send, data, tabs, containers, windows, opened, remove, delay: promise => { delay = promise; }, failSnapshot: () => { failSnapshot = true; } };
}

test("対応一覧から別ウィンドウの本文に渡し、元タブの確定済み一覧には触れない", async () => {
  const f = background(), list = modules().HikikomoriNoteArticleList, handoff = randomUUID();
  await f.stage(timeline, first, snapshot(timeline, "timeline", first));
  await f.read(first, "link", timeline);
  f.tabs.set(1, search);
  f.windows.set(1, 10);
  f.windows.set(2, 20);
  const patch = { pageUrl: search, target: second, handoff, snapshot: snapshot(search, "search", second) };
  assert.equal(await f.send("stage-article-list-link-card", { ...patch, target: first }), false);
  assert.equal(await f.send("stage-article-list-link-card", patch), true);
  const opened = await f.read(list.linkCardDestination(second, handoff), "link", "", 2);
  assert.equal(opened.snapshot.sourceUrl, search);
  assert.equal(opened.snapshot.articles[0].articleId, "n2");
  assert.equal((await f.read(first, "history", "")).snapshot.sourceUrl, timeline);
});

test("非公開マガジン一覧から別タブに渡すには元と遷移先のアカウントが一致する", async () => {
  const f = background(), list = modules().HikikomoriNoteArticleList, handoff = randomUUID();
  const target = first + "?magazine_key=m123";
  f.tabs.set(1, magazine);
  const patch = {
    pageUrl: magazine, target, handoff,
    snapshot: { ...snapshot(magazine, "magazine", target), magazineAccount: account }
  };
  assert.equal(await f.send("stage-article-list-link-card", patch), false);
  assert.equal(await f.send("stage-article-list-link-card", { ...patch, account }), true);
  const url = list.linkCardDestination(target, handoff);
  assert.equal((await f.read(url, "link", "", 2)).waitForAccount, true);
  assert.equal((await f.read(url, "link", "", 2, account)).snapshot.sourceUrl, magazine);
});

test("本文内カードの別タブに一覧を一度だけコピーし、元タブと他のコンテナーに影響しない", async () => {
  const f = background(), list = modules().HikikomoriNoteArticleList, id = randomUUID();
  await f.stage(timeline, first, snapshot(timeline, "timeline", first));
  await f.read(first, "link", timeline);
  const destination = list.linkCardDestination(second + "#heading", id);
  assert.deepEqual({ ...list.linkCardHandoff(destination) }, { id, url: second + "#heading" });
  assert.equal(await f.send("stage-article-list-link-card", { pageUrl: first, target: second, handoff: id }), true);
  f.containers.set(2, "firefox-container-2");
  assert.equal((await f.read(destination, "link", "", 2)).snapshot, null);
  f.containers.delete(2);
  assert.equal((await f.read(list.linkCardDestination(first, id), "link", "", 2)).snapshot, null);
  assert.equal((await f.read(destination, "link", "", 2)).snapshot.sourceUrl, timeline);
  assert.equal((await f.read(destination, "link", "", 3)).snapshot, null);
  assert.equal((await f.read(first, "history", "", 1)).snapshot.sourceUrl, timeline);
  f.remove(1);
  await settle();
  assert.equal((await f.read(second, "history", "", 2)).snapshot.sourceUrl, timeline);
});

test("非公開マガジンのリンク先では同じログインを確認し、コピー先でも対象記事を限定する", async () => {
  const f = background(), list = modules().HikikomoriNoteArticleList, source = first + "?magazine_key=m123";
  f.tabs.set(1, magazine);
  await f.stage(magazine, source, { ...snapshot(magazine, "magazine", source), magazineAccount: account });
  await f.read(source, "link", magazine, 1, account);
  const stageCard = async () => {
    const handoff = randomUUID();
    assert.equal(await f.send("stage-article-list-link-card", { pageUrl: source, target: second, handoff, account }), true);
    return list.linkCardDestination(second, handoff);
  };
  const wrongAccount = account.replace("_test", "_other");
  assert.equal((await f.read(await stageCard(), "link", "", 2, wrongAccount)).snapshot, null);
  const destination = await stageCard();
  assert.equal((await f.read(destination, "link", "", 2)).waitForAccount, true);
  assert.equal((await f.read(destination, "link", "", 2, account)).snapshot.sourceUrl, magazine);
  assert.equal((await f.read(second, "history", "", 2, account)).snapshot.sourceUrl, magazine);
  assert.equal((await f.read(note + "/other/n/n3", "spa", second, 2, account)).snapshot, null);
  assert.equal((await f.read(second, "history", "", 2, "guest")).snapshot, null);
});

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
  f.tabs.set(2, magazine);
  assert.equal(await f.send("take-article-list-magazine-editor", { pageUrl: magazine }, 2), null);
  assert.ok(await f.send("take-article-list-magazine-editor", { pageUrl: magazine }, 3) > Date.now());
  assert.equal(await f.send("take-article-list-magazine-editor", { pageUrl: magazine }, 3), null);
  await f.send("open-article-list-magazine", { pageUrl: first });
  assert.equal(f.opened.length, 1);
});

test("非公開マガジンは本文で同じマガジンキーとアカウントを確認するまで表示せず、切替時に破棄する", async () => {
  const f = background(), target = first + "?magazine_key=m123";
  f.tabs.set(1, magazine);
  await f.stage(magazine, target, { ...snapshot(magazine, "magazine", target, true), magazineAccount: account });
  const waiting = await f.read(target, "link", magazine);
  assert.equal(waiting.snapshot, null);
  assert.equal(waiting.waitForAccount, true);
  assert.equal((await f.read(target, "link", magazine, 1, account)).snapshot.sourceUrl, magazine);
  assert.equal((await f.read(first, "spa", target, 1, account)).snapshot, null);
  assert.equal((await f.read(target, "history", "", 2, account)).snapshot, null);
  assert.equal((await f.read(target, "history", "", 1, "/production/uploads/images/5678/profile_other.png")).snapshot, null);
  assert.equal((await f.read(target, "history", "", 1, account)).snapshot, null);
});

function domFixture(html) {
  const context = modules(), doc = documentFromHtml(html);
  doc.body = doc.root;
  doc.documentElement = { clientWidth: 1100 };
  doc.title = "一覧";
  const win = {
    getComputedStyle: () => ({ display: "block", visibility: "visible" }),
    crypto: { randomUUID }, location: { href: first },
    performance: { getEntriesByType: () => [{ type: "navigate" }], timeOrigin: Date.now() }, setTimeout, clearTimeout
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

test("自分の記事から同じ一覧の公開行だけ取得し、他の管理画面や編集リンクを取得しない", () => {
  const makeRow = (id, url, isHidden = false) => '<li' + (isHidden ? ' hidden' : '') + '><div class="relative flex min-w-0 bg-surface-normal">' +
    '<a id="' + id + '" class="absolute inset-0" aria-label="記事 ' + id + '" title="記事 ' + id + '" href="' + url + '"></a>' +
    '<div><input type="checkbox" aria-label="記事を選択"></div>' +
    '<div><h3></h3><div><span><span class="bg-surface-success" aria-hidden="true"></span></span></div></div>' +
    '<div><img src="https://assets.st-note.com/img/sample.png" width="48"></div><div><button type="button"></button></div></div></li>';
  const { context, doc, ui } = domFixture('<main><ul>' +
    makeRow("first", first) + makeRow("draft", note + "/notes/n3/edit") + makeRow("second", second) +
    makeRow("duplicate", second) + makeRow("hidden", note + "/writer/n/n4", true) +
    makeRow("preview", note + "/writer/n/n5?preview=1") + makeRow("unpublished", note + "/writer/n/n6") +
    '</ul><aside><ul>' + makeRow("other-list", note + "/writer/n/n7") + '</ul></aside></main>');
  for (const anchor of doc.querySelectorAll("a[href]")) {
    const heading = anchor.parentElement.querySelector("h3");
    heading.textContent = anchor.getAttribute("title");
    const label = heading.parentElement.querySelector("span");
    const indicator = label.children[0];
    label.textContent = ["draft", "unpublished"].includes(anchor.getAttribute("id")) ? "下書き" : "公開中";
    label.append(indicator);
  }
  const settings = context.HikikomoriNote.readSettings({ enabled: true });
  const selected = doc.getElementById("second");
  const captured = ui.captureArticleList(selected, settings, ownNotes);
  assert.equal(captured.target, second);
  assert.equal(captured.snapshot.sourceTitle, "自分の記事");
  assert.equal(captured.snapshot.sourceUrl, ownNotes);
  assert.equal(captured.snapshot.sourceType, "own-notes");
  assert.deepEqual(Array.from(captured.snapshot.articles, item => [item.articleId, item.thumbnailUrl]), [
    ["n1", "https://assets.st-note.com/img/sample.png"], ["n2", "https://assets.st-note.com/img/sample.png"]
  ]);
  for (const id of ["draft", "preview", "unpublished", "other-list"]) {
    assert.equal(ui.captureArticleList(doc.getElementById(id), settings, ownNotes), null);
  }
  assert.equal(ui.captureArticleList(selected, settings, note + "/notes/viewed"), null);
  assert.equal(ui.captureArticleList(selected, settings, "https://else.test/notes"), null);
});

test("自分の記事の候補は同じタブの本文に引き継ぎ、照合IDから絞り込み付きの遷移元へ戻れる", async () => {
  const f = background(), list = modules().HikikomoriNoteArticleList, handoff = randomUUID();
  f.tabs.set(1, ownNotes);
  assert.equal(await f.stage(ownNotes, first, snapshot(ownNotes, "own-notes", first), { handoff }), true);
  assert.equal((await f.read(list.magazineDestination(first, handoff), "link", "", 2)).snapshot, null);
  const confirmed = await f.read(list.magazineDestination(first, handoff), "link", "");
  assert.equal(confirmed.snapshot.sourceUrl, ownNotes);
  assert.equal(confirmed.snapshot.sourceHasMagazineEditLink, false);
});

test("本文内のカードの通常クリックと遅延表示された埋め込みのShiftクリックで一覧を引き継ぐ", async () => {
  const { context, doc, win, ui } = domFixture(
    '<article id="note-article"><div data-note-key="n1"><div id="note-body" data-name="body">' +
    '<figure embedded-service="note"><a id="card" href="/other/n/n2" target="_blank"></a><iframe class="note-embed"></iframe></figure>' +
    '<a id="plain" href="/other/n/n2" target="_blank"></a></div></div></article>'
  );
  const calls = [], received = [];
  const pane = context.HikikomoriNoteArticleListPane.create(doc, win, {
    async articleList(type, message) {
      if (type === "read-article-list") return { snapshot: snapshot(timeline, "timeline", first) };
      calls.push(type); received.push(message);
    }
  }, ui);
  pane.update(true, first);
  await settle();
  const link = doc.getElementById("card");
  const click = { button: 0, isTrusted: true, composedPath: () => [link] };
  pane.followLinkCard(doc.getElementById("plain"), click);
  pane.followLinkCard(link, { ...click, ctrlKey: true });
  assert.equal(calls.length, 0);
  pane.followLinkCard(link, click);
  assert.equal(click.defaultPrevented, undefined);
  assert.equal(received[0].target, second);
  assert.match(link.href, /#.*-link=/);
  const frame = doc.querySelector("iframe");
  const child = documentFromHtml('<a class="p-noteEmbed__link" href="/other/n/n2" target="_blank"></a>');
  child.URL = note + "/embed/notes/n2";
  child.addEventListener = (...args) => child.root.addEventListener(...args);
  child.removeEventListener = (...args) => child.root.removeEventListener(...args);
  frame.contentDocument = child;
  frame.fire("load");
  const embeddedLink = child.querySelector("a");
  child.root.fire("click", { ...click, shiftKey: true, composedPath: () => [embeddedLink] });
  assert.deepEqual(calls, ["stage-article-list-link-card", "stage-article-list-link-card"]);
  assert.match(embeddedLink.href, /#.*-link=/);
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(link.getAttribute("href"), "/other/n/n2");
  assert.equal(embeddedLink.getAttribute("href"), "/other/n/n2");
  pane.stop();
  child.root.fire("click", { ...click, composedPath: () => [embeddedLink] });
  assert.equal(calls.length, 2);
});

test("右一覧のCtrl・Shiftクリックで一覧を渡し、通常クリックを保つ", async () => {
  const { context, doc, win, ui } = domFixture(
    '<article id="note-article"><div data-note-key="n1"><div id="note-body" data-name="body"></div></div></article>'
  );
  doc.documentElement.clientWidth = 1440;
  doc.querySelector('[id="note-body"]').getBoundingClientRect = () => ({ width: 620, right: 890 });
  const list = snapshot(timeline, "timeline", first);
  list.articles.push({ articleId: "n2", url: second, title: "次の記事" });
  const requests = [];
  const pane = context.HikikomoriNoteArticleListPane.create(doc, win, {
    async articleList(type, patch) {
      if (type === "read-article-list") return { snapshot: list };
      requests.push({ type, ...patch });
    }
  }, ui);
  pane.update(true, first);
  await settle();
  const link = doc.querySelector("ul").querySelectorAll("a")[1];
  const click = { button: 0, isTrusted: true };
  link.fire("click", { ...click });
  link.fire("click", { ...click, ctrlKey: true, altKey: true });
  link.fire("click", { ...click, ctrlKey: true, defaultPrevented: true });
  assert.equal(requests.length, 0);
  const event = link.fire("click", { ...click, ctrlKey: true });
  assert.equal(event.defaultPrevented, undefined);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].target, second);
  assert.deepEqual({ ...context.HikikomoriNoteArticleList.linkCardHandoff(link.href) }, { id: requests[0].handoff, url: second });
  await new Promise(resolve => setTimeout(resolve, 10));
  const shifted = link.fire("click", { ...click, shiftKey: true });
  assert.equal(shifted.defaultPrevented, undefined);
  assert.equal(requests.length, 2);
  assert.deepEqual({ ...context.HikikomoriNoteArticleList.linkCardHandoff(link.href) }, { id: requests[1].handoff, url: second });
});

test("対応一覧のCtrl・Shiftクリックは既存のブラウザー操作を妨げず、クリック時点の一覧を渡す", async () => {
  const { context, doc, win } = domFixture('<main><a href="/other/n/n2"></a></main>');
  const candidate = snapshot(timeline, "timeline", second), requests = [];
  win.location.href = timeline;
  const pane = context.HikikomoriNoteArticleListPane.create(doc, win, {
    async articleList(type, patch) { requests.push({ type, ...patch }); }
  }, { captureArticleList: () => ({ target: second, snapshot: candidate }) });
  const link = doc.querySelector("a");
  for (const modifier of ["ctrlKey", "shiftKey"]) {
    const event = { button: 0, isTrusted: true, cancelable: true, [modifier]: true,
      preventDefault() { assert.fail("ブラウザー標準の操作を妨げない"); } };
    pane.stage(link, {}, timeline, event);
    const request = requests.at(-1);
    assert.equal(request.type, "stage-article-list-link-card");
    assert.equal(request.snapshot, candidate);
    assert.equal(context.HikikomoriNoteArticleList.linkCardHandoff(link.href).url, second);
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(link.href, second);
  }
  assert.equal(requests.length, 2);
});
function signedInHeader() {
  return '<header data-header-state="navbar"><nav aria-label="自分のコンテンツや通知"></nav>' +
    '<button><img src="https://assets.st-note.com' + account + '"></button></header>';
}
function nativeLike(id, liked) {
  return '<button type="button" id="' + id + '" aria-pressed="' + liked + '">' +
    '<svg data-id="Icon" role="img" aria-label="' + (liked ? "スキを取り消す" : "スキ") + '"></svg></button>';
}

test("カードからスキ済み・未スキを取得し、カウントのみ・未ログインは状態不明にする", () => {
  const { context, doc, ui } = domFixture(signedInHeader() + '<main>' + card("n1") +
    card("n1", "writer", nativeLike("liked", true)) + card("n2", "other", nativeLike("unliked", false)) +
    card("n3", "writer", '<svg aria-label="スキの数"></svg>') + '</main>');
  doc.querySelectorAll("h3").forEach(heading => { heading.textContent = "記事"; });
  const settings = context.HikikomoriNote.readSettings({ enabled: true });
  const capture = () => ui.captureArticleList(doc.querySelector("main").querySelector("a[href]"), settings, timeline).snapshot;
  const state = capture();
  assert.equal(state.likeAccount, account);
  assert.deepEqual(Array.from(state.articles, item => item.liked), [true, false, undefined]);
  doc.querySelector("header").remove();
  assert.deepEqual(Array.from(capture().articles, item => item.liked), [undefined, undefined, undefined]);
});

test("右一覧の対象記事だけ本文のスキを保持し、別アカウントの状態を引き継がない", async () => {
  const f = background(), list = snapshot(timeline, "timeline", first);
  list.likeAccount = account;
  list.articles.push({ articleId: "n2", url: second, title: "二番目", liked: true });
  await f.stage(timeline, first, list);
  await f.read(first, "link", timeline, 1, account);
  const update = (patch = {}, tab = 1) => f.send("update-article-list-like", {
    pageUrl: first, sourceUrl: timeline, account, liked: true, ...patch
  }, tab);
  assert.equal(await update({ sourceUrl: search }), false);
  assert.equal(await update({ liked: "true" }), false);
  assert.equal(await update({ account: "guest" }), false);
  assert.equal(await update({}, 2), false);
  assert.equal(await update(), true);
  assert.deepEqual(Array.from((await f.read(second, "history", first)).snapshot.articles, item => item.liked), [true, true]);
  f.tabs.set(1, first);
  assert.equal(await update({ liked: false }), true);
  assert.deepEqual(Array.from((await f.read(first, "history", second)).snapshot.articles, item => item.liked), [false, true]);
  assert.equal(await update({ account: account.replace("_test", "_other") }), true);
  assert.deepEqual(Array.from((await f.read(first, "history", second)).snapshot.articles, item => item.liked), [true, undefined]);
});

test("本文と右下の純正ハートを同じ行に反映し、スクロールと既存のリンクを維持する", async () => {
  const { context, doc, win, ui } = domFixture(signedInHeader() +
    '<article id="note-article"><div data-note-key="n1"><div id="note-body" data-name="body">' + nativeLike("embedded", true) +
    '</div><div data-comment-id="1">' + nativeLike("comment", true) + '</div>' + nativeLike("inline", false) + '</div></article>' +
    '<div class="fixed right-4 bottom-0" hidden>' + nativeLike("fixed", false) +
    '<button aria-label="記事を追加"></button><button aria-label="シェア"></button></div>');
  doc.documentElement.clientWidth = 1440;
  doc.querySelector('[id="note-body"]').getBoundingClientRect = () => ({ width: 620, right: 890 });
  const list = snapshot(timeline, "timeline", first);
  list.likeAccount = account;
  list.articles[0].userName = "writer";
  list.articles[0].liked = false;
  list.articles.push({ articleId: "n2", url: second, title: "二番目", userName: "other" });
  const requests = [];
  const pane = context.HikikomoriNoteArticleListPane.create(doc, win, {
    async articleList(type, patch) {
      requests.push({ type, ...patch });
      if (type === "read-article-list") return { snapshot: list };
      return true;
    }
  }, ui);
  pane.update(true, first);
  await settle();
  const menu = doc.querySelector("aside").querySelector("ul"), link = menu.querySelector("a"), other = menu.querySelectorAll("a")[1];
  const mark = element => element.querySelector('[class~="hikikomori-note-article-list-like"]');
  assert.equal(mark(link).textContent, "♡");
  assert.equal(mark(other).textContent, "");
  assert.ok(mark(link).parentElement.querySelector("small"));
  menu.scrollTop = 75;
  doc.getElementById("inline").setAttribute("aria-pressed", "true");
  pane.update(true, first);
  assert.equal(mark(link).textContent, "♥");
  assert.equal(mark(link).getAttribute("aria-label"), "スキ済み");
  assert.equal(menu.scrollTop, 75);
  assert.equal(menu.querySelector("a"), link);
  const fixed = doc.getElementById("fixed");
  fixed.setAttribute("aria-pressed", "true");
  fixed.parentElement.hidden = false;
  pane.update(true, first);
  assert.equal(mark(link).textContent, "♥");
  fixed.setAttribute("aria-pressed", "false");
  pane.update(true, first);
  pane.update(true, first);
  assert.equal(mark(link).textContent, "♡");
  assert.deepEqual(requests.slice(1).map(request => [request.type, request.liked]), [
    ["update-article-list-like", true], ["update-article-list-like", false]
  ]);
  doc.querySelector("header").remove();
  pane.update(true, first);
  assert.equal(mark(link).textContent, "");
  assert.equal(requests.length, 3);
});

test("クリエイターのマガジン一覧からは同じ収録枠の表示済みカードを取り込み、元のURLを保つ", () => {
  const preview = (key, ids) => '<section><div><h2><a href="/writer/m/' + key + '"></a></h2></div>' +
    '<div class="group/inline-list"><div>' +
    ids.map(id => '<div class="relative w-full border-b-0 py-0"><div class="flex w-full bg-surface-normal [grid-row:2] min-w-0">' +
      '<a id="' + id + '" class="absolute inset-0" href="/writer/n/' + id + '"></a><h3></h3></div></div>').join("") +
    '</div></div></section>';
  const { context, doc, ui } = domFixture('<script></script><main>' +
    '<a data-id="NavigationItem" aria-current="page" href="/writer/magazines"></a>' +
    preview("m123", ["n1", "n2", "n3"]) + preview("m456", ["n4"]) + card("n5") + '</main>');
  doc.querySelector("script").textContent = JSON.stringify(JSON.stringify({ isPublic: true, isSignupStopped: false, key: "m123" }));
  doc.querySelector("h2").querySelector("a").textContent = "選択したマガジン";
  doc.querySelectorAll("h3").forEach((heading, index) => { heading.textContent = "収録記事" + index; });
  const hiddenCard = doc.getElementById("n3").parentElement;
  hiddenCard.hidden = true;
  const settings = context.HikikomoriNote.readSettings({ enabled: true });
  const captured = ui.captureArticleList(doc.getElementById("n2"), settings, creatorMagazines);
  assert.equal(captured.target, note + "/writer/n/n2");
  assert.equal(captured.snapshot.sourceType, "creator-magazines");
  assert.equal(captured.snapshot.sourceUrl, creatorMagazines);
  assert.equal(captured.snapshot.sourceTitle, "選択したマガジン");
  assert.equal(captured.snapshot.sourceHasMagazineEditLink, false);
  assert.deepEqual(Array.from(captured.snapshot.articles, article => article.articleId), ["n1", "n2"]);
  assert.equal(ui.captureArticleList(doc.getElementById("n4"), settings, creatorMagazines), null);
  assert.equal(ui.captureArticleList(doc.getElementById("n2"), settings, creatorMagazines + "/all"), null);
  assert.equal(ui.captureArticleList(doc.getElementById("n2"), settings, note + "/other/magazines"), null);
  doc.querySelector('a[data-id="NavigationItem"]').removeAttribute("aria-current");
  assert.equal(ui.captureArticleList(doc.getElementById("n2"), settings, creatorMagazines).target, captured.target);
});

test("マガジン一覧からの直接遷移は参照元が空でも復元し、編集先として扱わない", async () => {
  const f = background(), list = modules().HikikomoriNoteArticleList, id = randomUUID();
  f.tabs.set(1, creatorMagazines);
  await f.stage(creatorMagazines, first, snapshot(creatorMagazines, "creator-magazines", first, true), { publicMagazine: true, handoff: id });
  const destination = list.magazineDestination(first, id);
  const result = await f.read(destination, "link", "");
  assert.equal(result.snapshot.sourceUrl, creatorMagazines);
  assert.equal(result.snapshot.articles[0].url, first);
  assert.equal(result.snapshot.sourceHasMagazineEditLink, false);
  await f.send("open-article-list-magazine", { pageUrl: destination });
  assert.deepEqual(f.opened, []);
});

test("公開性を確認できない収録プレビューは同じアカウントでその一覧内の記事を開いた場合に限る", async () => {
  const f = background(), list = modules().HikikomoriNoteArticleList, id = randomUUID();
  f.tabs.set(1, creatorMagazines);
  await f.stage(creatorMagazines, first, { ...snapshot(creatorMagazines, "creator-magazines", first), magazineAccount: account }, { handoff: id });
  const destination = list.magazineDestination(first, id);
  assert.equal((await f.read(destination, "link", "", 1)).snapshot, null);
  assert.equal((await f.read(destination, "link", "", 1, account)).snapshot.sourceUrl, creatorMagazines);
  assert.equal((await f.read(second, "link", first, 1, account)).snapshot, null);
});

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
  const robots = doc.createElement("meta");
  robots.setAttribute("name", "robots");
  robots.content = "noindex";
  doc.root.prepend(robots);
  script.textContent = JSON.stringify(JSON.stringify({ isPublic: true, isSignupStopped: false, key: "m123" }));
  assert.equal(ui.captureArticleList(link, settings, magazine).publicMagazine, true);
  define("private");
  assert.equal(ui.captureArticleList(link, settings, magazine), null);
  script.textContent = "";
  assert.equal(ui.captureArticleList(link, settings, magazine), null);
});

test("非公開マガジンの純正操作を本文一覧の横の操作欄から見つけ、開いているダイアログはそのままにする", () => {
  const { context, doc, ui } = domFixture(
    '<header data-header-state="navbar"><nav aria-label="自分のコンテンツや通知"></nav><button><img src="https://assets.st-note.com' +
    account + '?width=64"></button></header><script></script><main><div><div class="flex flex-col gap-4 px-4 md:row-span-2">' +
    '<h1></h1></div><a href="/writer" aria-label="作者のクリエイターページへ"></a></div>' +
    '<nav><a data-id="NavigationItem" href="/writer/m/m123"></a></nav>' +
    '<div><button id="edit" type="button"></button></div>' + card("n1", "writer", "", "?magazine_key=m123") + '</main>'
  );
  doc.querySelector("h1").textContent = "非公開マガジン";
  doc.querySelector("h3").textContent = "記事";
  doc.querySelector("script").textContent = JSON.stringify(JSON.stringify({ magazine: { id: 123, key: "m123", status: "private" } }));
  const control = doc.getElementById("edit"), link = doc.querySelector('a[class~="inset-0"]');
  control.textContent = "並び替え・削除";
  let openings = 0;
  control.click = () => { openings++; control.setAttribute("aria-expanded", "true"); };
  const settings = context.HikikomoriNote.readSettings({ enabled: true });
  assert.equal(ui.captureArticleList(link, settings, magazine).snapshot.magazineAccount, account);
  assert.equal(ui.openMagazineEditor(magazine.replace("m123", "m456")), false);
  assert.equal(ui.openMagazineEditor(magazine), true);
  assert.equal(ui.openMagazineEditor(magazine), true);
  assert.equal(openings, 1);
  doc.querySelector("header").remove();
  assert.equal(ui.captureArticleList(link, settings, magazine), null);
});

test("別タブの編集要求は公式操作の表示を待ち、DOM更新で二度開かない", async () => {
  const { context, doc, win, ui } = domFixture(
    '<main><div><div class="flex flex-col gap-4 px-4 md:row-span-2"><h1></h1></div>' +
    '<a href="/writer" aria-label="作者のクリエイターページへ"></a></div>' +
    '<nav><a data-id="NavigationItem" href="/writer/m/m123"></a></nav></main>'
  );
  win.location.href = magazine;
  let requests = 0, openings = 0;
  const pane = context.HikikomoriNoteArticleListPane.create(doc, win, {
    async articleList(type, patch) {
      assert.equal(type, "take-article-list-magazine-editor");
      assert.equal(patch.pageUrl, magazine);
      requests++;
      return Date.now() + 30000;
    }
  }, ui);
  pane.update(true, magazine);
  await settle();
  const control = doc.createElement("button");
  control.textContent = "並び替え・削除";
  control.click = () => { openings++; };
  doc.querySelector("main").append(control);
  pane.update(true, magazine);
  pane.update(true, magazine);
  assert.equal(requests, 1);
  assert.equal(openings, 1);
});

test("マガジンの通常クリックは候補の受け渡し後に、元のmagazine_key付きURLへ一度だけ遷移する", async () => {
  const { context, doc, win, ui } = domFixture(
    '<script></script><main><div><div class="flex flex-col gap-4 px-4 md:row-span-2"><h1></h1></div>' +
    '<a href="/writer" aria-label="作者のクリエイターページへ"></a></div>' +
    '<nav><a data-id="NavigationItem" href="/writer/m/m123"></a></nav>' +
    card("n1", "writer", "", "?magazine_key=m123") + card("n2", "other", "", "?magazine_key=m123") + '</main>'
  );
  doc.querySelector("script").textContent = JSON.stringify(JSON.stringify({ magazine: { id: 123, key: "m123", status: "public" } }));
  doc.querySelectorAll("h3").forEach((title, index) => { title.textContent = "収録記事" + index; });
  const [selected] = doc.querySelectorAll('a[class~="inset-0"]');
  const settings = context.HikikomoriNote.readSettings({ enabled: true });
  const f = background(), navigations = [];
  let complete, routeReads = [];
  win.location = { href: magazine, assign(url) { navigations.push(url); routeReads.push(f.read(url, "link", "")); } };
  f.tabs.set(1, magazine);
  const pane = context.HikikomoriNoteArticleListPane.create(doc, win, {
    articleList(type, patch) {
      assert.equal(type, "stage-article-list");
      return new Promise(resolve => { complete = () => resolve(f.send(type, patch)); });
    }
  }, ui);
  const click = { cancelable: true, preventDefault() { this.defaultPrevented = true; }, stopImmediatePropagation() {} };
  pane.stage(selected, settings, magazine, click);
  assert.equal(click.defaultPrevented, true);
  assert.deepEqual(navigations, []);
  await complete();
  await settle();
  assert.equal(navigations.length, 1);
  assert.equal(context.HikikomoriNoteArticleList.magazineHandoff(navigations[0]).url, first + "?magazine_key=m123");
  const result = await routeReads[0];
  assert.equal(result.snapshot.sourceUrl, magazine);
  assert.deepEqual(Array.from(result.snapshot.articles, article => article.articleId), ["n1", "n2"]);
});

test("遷移元を送らないFirefoxでも一致する使い切りIDで確定し、直接遷移では候補を確定しない", async () => {
  const list = modules().HikikomoriNoteArticleList;
  const f = background(), target = first + "?magazine_key=m123", handoff = randomUUID();
  f.tabs.set(1, magazine);
  await f.stage(magazine, target, snapshot(magazine, "magazine", target, true), { publicMagazine: true, handoff });
  assert.equal((await f.read(target, "link", "")).snapshot, null);
  f.tabs.set(1, magazine);
  await f.stage(magazine, target, snapshot(magazine, "magazine", target, true), { publicMagazine: true, handoff });
  const actual = list.magazineDestination(target + "#headline", handoff);
  assert.equal(list.magazineHandoff(actual).url, target + "#headline");
  const confirmed = await f.read(actual, "link", "");
  assert.equal(confirmed.snapshot.sourceUrl, magazine);
  assert.equal(f.data.has("article-list:1:pending"), false);
});

test("マガジン候補の保存に失敗しても本文へ進み、待機中に別画面へ移ったタブは移動させない", async () => {
  const context = modules();
  const target = first + "?magazine_key=m123";
  let reject, destinations = [];
  const win = {
    location: { href: magazine, assign(url) { destinations.push(url); } },
    crypto: { randomUUID: () => "document" },
    performance: { getEntriesByType: () => [] }, setTimeout, clearTimeout
  };
  const pane = context.HikikomoriNoteArticleListPane.create({ referrer: "" }, win, {
    articleList() { return new Promise((resolve, fail) => { reject = fail; }); }
  }, {
    captureArticleList() { return { target, snapshot: snapshot(magazine, "magazine", target), publicMagazine: true }; }
  });
  const click = { cancelable: true, preventDefault() {}, stopImmediatePropagation() {} };
  pane.stage({ href: target, closest: () => null }, {}, magazine, click);
  reject(Error("unconfirmed"));
  await settle();
  assert.deepEqual(destinations, [target]);
  pane.stage({ href: target, closest: () => null }, {}, magazine, click);
  win.location.href = timeline;
  reject(Error("unconfirmed"));
  await settle();
  assert.deepEqual(destinations, [target]);
});

test("狭幅でも一覧を読み込み、拡大・縮小時には再取得せず右ペインと選択行を切り替える", async () => {
  const { context, doc, win, ui } = domFixture(
    '<div class="isolate"><header data-header-state="navbar"></header><main id="main-content">' +
    '<article id="note-article"><div data-note-key="n1"><div id="note-body" data-name="body"></div></div></article></main></div>'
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
  assert.equal(doc.querySelector("aside").parentElement, doc.querySelector("header").parentElement);
  assert.equal(doc.querySelector("aside").querySelector("a").href, timeline);
  assert.equal(doc.querySelector("aside").style.width, "320px");
  doc.documentElement.clientWidth = 1180;
  pane.update(true, first);
  assert.equal(doc.querySelector("aside").style.width, "258px");
  doc.documentElement.clientWidth = 1100;
  pane.update(true, first);
  assert.equal(doc.querySelector("aside").hidden, true);
  assert.equal(reads, 1);
  pane.update(false, first);
  assert.equal(doc.querySelector("aside"), null);
});

test("中点で三段階を循環し、一覧スクロールと次の文書での表示段階を復元する", async () => {
  const local = {}, writes = [];
  let reads = 0;
  async function openArticle() {
    const { context, doc, win, ui } = domFixture(
      '<article id="note-article"><div data-note-key="n1"><div id="note-body" data-name="body"></div></div></article>'
    );
    const body = doc.querySelector('[id="note-body"]');
    body.getBoundingClientRect = () => ({ width: 620, right: 890 });
    doc.documentElement.clientWidth = 1440;
    context.chrome = {
      storage: { local: {
        get: async key => ({ [key]: local[key] }),
        set: async values => { Object.assign(local, values); writes.push(local.articleListDisplay); }
      } }
    };
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../src/platform/browser-api.js"), "utf8"), context);
    const { loadArticleListDisplay, saveArticleListDisplay } = context.HikikomoriNotePlatform;
    const pane = context.HikikomoriNoteArticleListPane.create(doc, win, {
      loadArticleListDisplay, saveArticleListDisplay,
      async articleList() { reads++; return { snapshot: snapshot(magazine, "magazine", first, true) }; }
    }, ui);
    pane.update(true, first);
    await settle();
    const aside = doc.querySelector("aside");
    return {
      doc, pane, aside,
      toggle: aside.querySelector('[class~="hikikomori-note-article-list-toggle"]'),
      actions: aside.querySelector('[class~="hikikomori-note-article-list-actions"]'),
      heading: aside.querySelector("h2"),
      list: aside.querySelector("ul")
    };
  }
  const firstPage = await openArticle();
  const { doc, pane, aside, toggle, actions, heading, list } = firstPage;
  assert.equal(toggle.textContent, "・");
  assert.equal(toggle.getAttribute("aria-expanded"), "true");
  assert.equal(actions.querySelector("button").textContent, "並び替え・削除");
  assert.equal(actions.querySelector("a").href, magazine);
  list.scrollTop = 75;
  toggle.fire("click");
  assert.equal(aside.getAttribute("data-display"), "actions");
  assert.equal(actions.hidden, false);
  assert.equal(heading.hidden, true);
  assert.equal(list.hidden, true);
  toggle.fire("click");
  assert.equal(aside.getAttribute("data-display"), "button");
  assert.equal(actions.hidden, true);
  assert.equal(aside.style.width, "max-content");
  list.scrollTop = 0;
  doc.documentElement.clientWidth = 1100;
  pane.update(true, first);
  assert.equal(aside.hidden, true);
  doc.documentElement.clientWidth = 1440;
  pane.update(true, first);
  assert.equal(aside.hidden, false);
  assert.equal(aside.getAttribute("data-display"), "button");
  assert.equal(reads, 1);
  const reloaded = await openArticle();
  assert.equal(reloaded.aside.getAttribute("data-display"), "button");
  assert.equal(reloaded.actions.hidden, true);
  assert.equal(reloaded.toggle.getAttribute("aria-label"), "記事一覧を開く");
  toggle.fire("click");
  assert.equal(aside.getAttribute("data-display"), "list");
  assert.equal(aside.style.width, "320px");
  assert.equal(list.hidden, false);
  assert.equal(list.scrollTop, 75);
  assert.deepEqual(writes, ["actions", "button", "list"]);
});
