"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { documentFromHtml } = require("./helpers/dom.cjs");
const homeFixture = require("./helpers/home.cjs");

const hidden = "data-hikikomori-note-user-block-hidden";
const disabled = "data-hikikomori-note-user-block-link";
const page = "data-hikikomori-note-user-block-page";
const screen = "data-hikikomori-note-user-block-screen";
const hide = userId => ({ userId, displayName: "", action: "hide" });
const allow = userId => ({ userId, displayName: "", action: "allow" });

function fixture(html = "", patch = {}) {
  const context = vm.createContext({ URL });
  for (const file of ["common", "routing", "note-ui", "user-block"]) {
    vm.runInContext(fs.readFileSync(path.resolve(__dirname, "../src", file + ".js"), "utf8"), context);
  }
  const core = context.HikikomoriNote;
  const raw = { ...core.defaultSettings(), noteUserId: "Me", strictUserBlockEnabled: true,
    authorDisplayRules: [hide("blocked"), allow("friend")], ...patch };
  const doc = documentFromHtml(`<html><body>${html}</body></html>`);
  doc.documentElement = doc.querySelector("html");
  doc.body = doc.querySelector("body");
  const moves = [];
  const win = { history: { length: 3 }, location: { assign: url => moves.push(url) } };
  const control = context.HikikomoriNoteUserBlock.create(doc, win, {
    homeUrl: () => "moz-extension://extension/home.html",
    goBackUnrestricted: () => moves.push("back")
  });
  let stored = raw;
  const routing = context.HikikomoriNoteRouting.createController({
    load: async () => stored, store: async next => { stored = next; }, setRules: async () => {}
  });
  return { context, core, doc, win, raw, control, moves, routing, stored: () => stored };
}

function articleCard(id, user, variant = "grid-rows-subgrid") {
  return `<div id="${id}" class="${variant}"><div class="flex w-full bg-surface-normal [grid-row:2] min-w-0"><a class="absolute inset-0" href="https://note.com/${user}/n/n123" title="記事" aria-label="記事"></a><h3></h3></div></div>`;
}

test("完全ブロックは既定OFFで、読み込み時に自己IDと予約語だけを除去する", () => {
  const mixed = [hide("ME"), hide("QA"), hide("contests"), hide("embed"), hide("contest"), hide("qa_writer"), allow("friend")];
  const f = fixture("", { strictUserBlockEnabled: undefined, authorDisplayRules: mixed });
  const settings = f.core.readSettings(f.raw);
  assert.equal(settings.strictUserBlockEnabled, false);
  assert.deepEqual(Array.from(settings.authorDisplayRules, rule => rule.userId), ["contest", "qa_writer", "friend"]);
  assert.equal(f.stored().authorDisplayRules.length, mixed.length);
  assert.equal(settings.authorWarning, undefined);
  const bad = f.core.readSettings({ ...f.raw, authorDisplayRules: [...mixed, hide("not valid")] });
  assert.ok(bad.authorWarning);
});

test("設定保存と自己IDの変更で正規化を保存し、リビジョンを進める", async () => {
  const f = fixture("", { authorDisplayRules: [hide("ME"), hide("QA"), hide("next"), hide("contest")] });
  await assert.rejects(f.routing.save({ strictUserBlockEnabled: "true" }));
  const settings = await f.routing.save({ noteUserId: "NEXT", strictUserBlockEnabled: false });
  assert.equal(settings.strictUserBlockEnabled, false);
  assert.deepEqual(Array.from(f.stored().authorDisplayRules, rule => rule.userId), ["contest"]);
  assert.equal(f.stored().authorDisplayRevision, 1);
  await f.routing.save({ noteUserId: "another" });
  assert.deepEqual(Array.from(f.stored().authorDisplayRules, rule => rule.userId), ["contest"]);
  assert.equal(f.stored().authorDisplayRevision, 1);
});

test("JSONの新フラグを往復し、省略を保持して変更後のIDでリストを正規化する", () => {
  const f = fixture(), settings = f.core.readSettings(f.raw);
  const json = f.core.exportSettings(settings);
  assert.equal(JSON.parse(json).settings.strictUserBlockEnabled, true);
  assert.equal(f.core.parseSettingsExport(json).strictUserBlockEnabled, true);
  for (const patch of [{}, { strictUserBlockEnabled: "false" }, { strictUserBlockEnabled: false }]) {
    const report = f.core.inspectSettingsImport(JSON.stringify(patch), settings);
    assert.equal(report.settings.strictUserBlockEnabled, patch.strictUserBlockEnabled !== false);
  }
  const rules = [hide("next"), hide("contests"), hide("qa_writer"), hide("contest")];
  for (const patch of [{ authorDisplayRules: rules, noteUserId: "NEXT" }, { noteUserId: "NEXT", authorDisplayRules: rules }]) {
    const report = f.core.inspectSettingsImport(JSON.stringify(patch), settings);
    assert.deepEqual(Array.from(report.settings.authorDisplayRules, rule => rule.userId), ["qa_writer", "contest"]);
  }
});

test("ユーザーの表示管理から完全ブロックを切り替えて保存できる", async () => {
  const f = homeFixture({ hash: "#authors" });
  await new Promise(resolve => setImmediate(resolve));
  const checkbox = f.nodes.get("strict-user-block");
  assert.equal(checkbox.checked, false);
  checkbox.checked = true;
  checkbox.fire("change");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.state.strictUserBlockEnabled, true);
  assert.equal(checkbox.checked, true);
});

test("対象記事カードとフォロワー行を隠し、本文内ではリンクだけを無効化して復元する", () => {
  const html = `<main><section>${articleCard("legacy", "blocked")}${articleCard("modern", "blocked", "relative w-full")}${articleCard("friend", "friend")}</section>
    <ul><li id="follower" data-creator-key="c"><a class="absolute inset-0" href="/blocked" title="作者"></a><span data-name="avatar"></span></li></ul>
    <article><div id="note-body"><a id="inline" href="/blocked" aria-disabled="false"></a><a id="unrelated" href="https://example.com/blocked"></a></div></article>
    <nav data-hikikomori-note-owned=""><a id="favorite" href="/search?q=from%3A%40blocked%20"></a></nav>
    <a id="search" href="/search?q=from%3A%40blocked%20"></a></main>`;
  const f = fixture(html), settings = f.core.readSettings(f.raw);
  const byId = id => f.doc.getElementById(id);
  const url = "https://note.com/notes/purchased";
  assert.equal(f.control.update(settings, url), false);
  f.control.flush();
  for (const id of ["legacy", "modern", "follower"]) assert.ok(byId(id).hasAttribute(hidden));
  for (const id of ["friend", "note-body"]) assert.ok(!byId(id).hasAttribute(hidden));
  for (const id of ["inline", "favorite"]) assert.ok(byId(id).hasAttribute(disabled) && !byId(id).hasAttribute("href"));
  for (const id of ["unrelated", "search"]) assert.ok(byId(id).hasAttribute("href"));
  const click = { type: "auxclick", composedPath: () => [byId("inline")], preventDefault() { this.prevented = true; }, stopImmediatePropagation() {} };
  assert.equal(f.control.intercept(click), true);
  assert.equal(click.prevented, true);
  f.control.update({ ...settings, strictUserBlockEnabled: false }, url);
  assert.equal(byId("inline").getAttribute("aria-disabled"), "false");
  assert.equal(byId("inline").getAttribute("href"), "/blocked");
  assert.equal(byId("legacy").hasAttribute(hidden), false);
});

test("専用画面は対象の記事・プロフィール・所有者付きルートで出し、元URL・復帰導線を維持する", () => {
  const f = fixture("<main></main>"), settings = f.core.readSettings(f.raw);
  for (const pathname of ["/blocked", "/blocked/n/n123", "/blocked/m/m123", "/blocked/membership/join", "/qa/blocked/q/123"]) {
    assert.equal(f.control.update(settings, "https://note.com" + pathname), true, pathname);
    assert.ok(f.doc.documentElement.hasAttribute(page));
    const panel = f.doc.querySelector(`[${screen}]`);
    assert.equal(panel.querySelector("a").href, "moz-extension://extension/home.html#authors/blocked");
    panel.querySelector("button").onclick();
    assert.equal(f.moves.at(-1), "back");
    f.win.history.length = 1;
    panel.querySelector("button").onclick();
    assert.equal(f.moves.at(-1), "moz-extension://extension/home.html");
    const following = [...panel.querySelectorAll("button")].find(button => button.textContent === "フォロー中のTL");
    assert.equal(following?.type, "button");
    following.onclick();
    assert.equal(f.moves.at(-1), "https://note.com/following");
    f.win.history.length = 3;
  }
  assert.equal(f.control.update({ ...settings, enabled: false }, "https://note.com/blocked"), false);
  assert.equal(f.doc.documentElement.hasAttribute(page), false);
  assert.equal(f.doc.querySelector(`[${screen}]`), null);
  assert.equal(f.doc.querySelector("main").isConnected, true);
});

test("ブロック画面は保存済みの表示名とIDを表示し、対象や表示名の変更に追従する", () => {
  const f = fixture("", { authorDisplayRules: [{ ...hide("Blocked"), displayName: "作者名 <表示>" }, hide("another")] });
  const settings = f.core.readSettings(f.raw);
  const url = "https://note.com/blocked/n/n123";
  const identity = () => f.doc.querySelector("[data-hikikomori-note-user-block-author]");
  const settingsLink = () => f.doc.querySelector(`[${screen}]`).querySelector("a");
  assert.equal(f.control.update(settings, url), true);
  assert.equal(identity().textContent, "作者名 <表示>（@Blocked）");
  assert.equal(identity().children.length, 0, "表示名はテキストのみ");
  assert.equal(settingsLink().href, "moz-extension://extension/home.html#authors/Blocked");
  const updated = { ...settings, authorDisplayRules: [{ ...hide("Blocked"), displayName: "新しい表示名" }, hide("another")] };
  f.control.update(updated, url);
  assert.equal(identity().textContent, "新しい表示名（@Blocked）");
  f.control.update(updated, "https://note.com/another");
  assert.equal(identity().textContent, "@another");
  assert.equal(settingsLink().href, "moz-extension://extension/home.html#authors/another");
  assert.equal(f.doc.querySelectorAll(`[${screen}]`).length, 1);
});

test("非表示ユーザへの管理リンクは重度モードでも対象行を強調してフォーカスする", async () => {
  const state = { mode: "severe", authorDisplayRevision: 0,
    authorDisplayRules: [hide("target2"), { ...hide("target"), displayName: "対象の作者" }] };
  const f = homeFixture({ hash: "#authors/TARGET", state });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.nodes.get("panel-authors").hidden, false);
  const list = f.nodes.get("authors-hidden");
  const targets = list.querySelectorAll("[data-author-target]");
  assert.equal(targets.length, 1);
  assert.equal(targets[0].querySelector("a").href, "https://note.com/target");
  assert.equal(f.document.activeElement, targets[0]);
  f.changed({ authorDisplayRevision: 1, authorDisplayRules: [hide("target2")] });
  assert.equal(list.querySelector("[data-author-target]"), null);

  const missing = homeFixture({ hash: "#authors/missing", state });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(missing.nodes.get("panel-authors").hidden, false);
  assert.equal(missing.nodes.get("authors-hidden").querySelector("[data-author-target]"), null);
});

test("投稿企画と判定不能な下位URLはブロック画面に置き換えない", () => {
  const f = fixture('<main><a id="contest-list" href="/contest/all"></a><a id="contest-author" href="/contest"></a></main>', {
    authorDisplayRules: [hide("contest"), hide("contests")]
  });
  const settings = f.core.readSettings(f.raw);
  for (const url of ["https://note.com/contest/all", "https://note.com/contests", "https://note.com/search?q=from%3A%40contest", "https://example.com/contest"]) {
    assert.equal(f.control.update(settings, url), false, url);
  }
  f.control.update(settings, "https://note.com/contest/all");
  f.control.flush();
  assert.equal(f.doc.getElementById("contest-list").hasAttribute("href"), true);
  assert.equal(f.doc.getElementById("contest-author").hasAttribute(disabled), true);
  assert.equal(f.control.update(settings, "https://note.com/contest"), true);
});

test("混在の通知と返信、後挿入、DOM再利用で対象部分だけを更新する", () => {
  const html = `<main><section id="articles"></section><section><h2 id="comment"></h2><ul>
      <li id="blocked-comment"><div id="comment-text"><a href="/blocked"><span data-name="avatar"></span></a></div>
        <ul><li id="friend-reply"><a href="/friend"><span data-name="avatar"></span></a></li></ul></li></ul></section>
      <ul id="notifications"><li id="mixed"><a data-link-type="row" href="/friend/n/n123"></a>
        <a id="blocked-avatar" href="/blocked"><button data-name="avatar"></button></a>
        <a id="friend-avatar" href="/friend"><button data-name="avatar"></button></a></li>
        <li id="single"><a data-link-type="row" href="/friend/n/n123"></a><a href="/blocked"><button data-name="avatar"></button></a></li></ul></main>`;
  const f = fixture(html), settings = f.core.readSettings(f.raw);
  const byId = id => f.doc.getElementById(id);
  const url = "https://note.com/friend/n/n123";
  f.control.update(settings, url);
  f.control.flush();
  for (const id of ["comment-text", "blocked-avatar", "single"]) assert.ok(byId(id).hasAttribute(hidden), id);
  for (const id of ["blocked-comment", "friend-reply", "mixed", "friend-avatar"]) assert.ok(!byId(id).hasAttribute(hidden), id);
  const target = byId("articles");
  const card = documentFromHtml(articleCard("late", "blocked")).querySelector("div");
  target.append(card);
  f.control.observe([{ target, addedNodes: [card], removedNodes: [] }]);
  f.control.update(settings, url);
  f.control.flush();
  assert.ok(card.hasAttribute(hidden) || target.hasAttribute(hidden));
  const link = card.querySelector("a");
  link.href = "https://note.com/friend/n/n123";
  f.control.observe([{ target: link }]);
  f.control.update(settings, url);
  f.control.flush();
  assert.ok(!card.hasAttribute(hidden) && !target.hasAttribute(hidden));
  assert.equal(link.href, "https://note.com/friend/n/n123");
  f.control.stop();
  assert.ok(!byId("single").hasAttribute(hidden) && !byId("blocked-avatar").hasAttribute(disabled));
});

test("作者設定のhidden変更で再描画が循環せず、拡張が後から作ったリンクは制限する", async () => {
  const f = fixture('<aside class="lg:w-96"><div><h1 id="name"></h1><span data-name="avatar"></span><a href="/ruminar/followings"></a><a href="/ruminar/followers"></a></div></aside>');
  const { context, doc, win } = f;
  doc.getElementById("name").textContent = "作者";
  doc.addEventListener = () => {};
  doc.removeEventListener = () => {};
  win.addEventListener = () => {};
  win.removeEventListener = () => {};
  win.matchMedia = () => ({ matches: false });
  win.getComputedStyle = () => ({ display: "block", visibility: "visible" });
  let notify, hiddenWrites = 0, blockFlushes = 0, noteUpdates = 0;
  const observed = new Set();
  const create = doc.createElement.bind(doc);
  doc.createElement = tag => {
    const node = create(tag);
    if (tag !== "button") return node;
    let value = node.hidden;
    Object.defineProperty(node, "hidden", {
      get: () => value,
      set(next) {
        value = next;
        if (!node.isConnected || !node.hasAttribute("data-author-refresh") || !observed.has("hidden")) return;
        // HTMLのboolean属性は同じ値を書き込んだ場合もMutationRecordになる。
        if (++hiddenWrites <= 8) queueMicrotask(() => notify([{ target: node, type: "attributes", attributeName: "hidden" }]));
      }
    });
    return node;
  };
  const module = context.HikikomoriNoteUserBlock;
  const uiModule = context.HikikomoriNoteUi;
  Object.assign(context, {
    location: { href: "https://note.com/ruminar" }, queueMicrotask,
    MutationObserver: class {
      constructor(callback) { notify = callback; }
      observe(_, options) { options.attributeFilter.forEach(attribute => observed.add(attribute)); }
    },
    setInterval: () => 1, clearInterval() {},
    HikikomoriNotePlatform: {
      isAvailable: () => true, load: async () => f.raw, subscribe() {},
      homeUrl: () => "moz-extension://extension/home.html"
    },
    HikikomoriNoteUserBlock: {
      create(...args) {
        const control = module.create(...args);
        return { ...control, flush() { blockFlushes++; control.flush(); } };
      }
    },
    HikikomoriNoteUi: {
      ...uiModule,
      create(...args) {
        const control = uiModule.create(...args);
        return { ...control, update(...params) { noteUpdates++; control.update(...params); } };
      }
    }
  });
  context.window = win;
  context.document = doc;
  vm.runInContext(fs.readFileSync(path.resolve(__dirname, "../src/content.js"), "utf8"), context);
  const settle = () => new Promise(resolve => setImmediate(resolve));
  await settle();
  assert.ok(doc.querySelector("button[data-author-refresh]"), "作者設定欄を描画する");
  assert.ok(hiddenWrites < 3, `再確認ボタンの属性更新が ${hiddenWrites} 回反復した`);

  const owned = doc.createElement("div");
  owned.setAttribute("data-hikikomori-note-owned", "");
  const favorite = doc.createElement("a");
  favorite.href = "https://note.com/search?q=from%3A%40blocked%20";
  owned.append(favorite);
  doc.body.append(owned);
  const before = blockFlushes;
  const updatesBefore = noteUpdates;
  notify([{ type: "childList", target: doc.body, addedNodes: [owned], removedNodes: [] }]);
  await settle();
  assert.equal(favorite.hasAttribute("href"), false);
  assert.ok(blockFlushes > before, "拡張の変更でもリンク制御は動く");
  assert.equal(noteUpdates, updatesBefore, "拡張の変更は既存UIを再描画しない");
  assert.ok(hiddenWrites < 3, "リンク制御から作者設定を再描画しない");

  const official = doc.querySelector("aside");
  notify([{ type: "attributes", target: official, attributeName: "class" }]);
  await settle();
  assert.equal(noteUpdates, updatesBefore + 1, "note側の変更は引き続き再同期する");
});
