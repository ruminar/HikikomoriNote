"use strict";
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const homeFixture=require('./helpers/home.cjs');
const settingsData=require('./helpers/settings.cjs');
const groups=settingsData.groups;
const {documentFromHtml}=require('./helpers/dom.cjs');
const root=path.resolve(__dirname,'..');
const source=file=>fs.readFileSync(path.join(root,file),'utf8');
const plain=value=>JSON.parse(JSON.stringify(value));
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(initial={},options={}) {
 let stored={...settingsData(),...initial},rules=[],writes=0;
 const context=vm.createContext({URL,console});
 for(const file of ['src/common.js','src/routing.js'])vm.runInContext(source(file),context);
 function restart(){return context.HikikomoriNoteRouting.createController({load:async()=>stored,store:async next=>{if(options.fail)throw Error('save failed');stored=plain(next);writes++;},setRules:async next=>{rules=plain(next);}});}
 return {core:context.HikikomoriNote,controller:restart(),restart,options,get stored(){return stored;},get rules(){return rules;},get writes(){return writes;}};
}
function eightGroups(tags=[]){return {tagSchemaVersion:7,tagGroups:Array.from({length:8},(_,i)=>({id:`group${i+1}`,name:'',tags:i===7?tags:[]})),selectedTagGroupId:'group1',groupSelectionRevision:0,tagGroupsRevision:0};}
test('お気に入りの全削除は選択中の番号と件数を確認し、承認後にその項目だけを削除する', async () => {
 const favorites = eightGroups(['Tag', {type:'user', userId:'writer', displayName:'作者'}]);
 favorites.tagGroups[0].tags = ['Keep'];
 favorites.tagGroups[7].name = '読みたいもの';
 const h = homeFixture({hash:'#tags', state:{...favorites, mode:'normal-double'}, confirm:() => false});
 await flush();
 const clear = h.nodes.get('clear-favorite-group');
 assert.equal(clear.textContent, '①の項目を全削除');
 h.nodes.get('edit-groups').querySelector('[data-group-id="group8"]').onclick();
 await flush();
 assert.equal(clear.textContent, '⑧の項目を全削除');
 const destination = h.nodes.get('favorite-destination');
 destination.value = 'group1';
 destination.onchange();
 await clear.onclick();
 assert.match(h.confirmations.at(-1), /⑧ 読みたいものの2件/);
 assert.deepEqual(h.state.tagGroups, favorites.tagGroups);
 h.options.confirm = () => true;
 await clear.onclick();
 assert.deepEqual(h.state.tagGroups, favorites.tagGroups.map(group => group.id === 'group8' ? {...group, tags:[]} : group));
 assert.equal(h.state.selectedTagGroupId, 'group8');
 assert.equal(clear.disabled, true);
 assert.match(h.nodes.get('favorite-operation-status').textContent, /⑧の項目をすべて削除/);
});
test('お気に入りの全削除は確認後に項目やグループ選択が変わった場合に保存しない', async () => {
 const f = fixture(groups(['Keep']));
 const operation = {type:'CLEAR_TAG_GROUP', groupId:'group1', expectedTagGroupsRevision:0, expectedGroupSelectionRevision:0};
 await f.controller.tag({type:'ADD_TAG', groupId:'group1', tag:'New'});
 await assert.rejects(f.controller.tag(operation), {code:'CONFLICT'});
 const currentOperation = {...operation, expectedTagGroupsRevision:f.stored.tagGroupsRevision};
 await f.controller.tag({type:'SELECT_TAG_GROUP', groupId:'group2'});
 await f.controller.tag({type:'SELECT_TAG_GROUP', groupId:'group1'});
 await assert.rejects(f.controller.tag({...currentOperation, expectedTagGroupsRevision:f.stored.tagGroupsRevision}), {code:'CONFLICT'});
 assert.equal(f.writes, 3);
 assert.deepEqual(f.stored.tagGroups[0].tags, ['Keep', 'New']);
});
test('2段モード保存で旧4グループを8へ一度だけ補完し、初期状態と読取のみは変更しない',async()=>{
 const f=fixture({...groups(['Keep'])});
 assert.equal(f.core.defaultSettings().mode,'normal');assert.equal(f.core.defaultSettings().tagGroups.length,4);
 await f.controller.getState();assert.equal(f.writes,0);
 const normalized=f.core.readSettings({...f.stored,mode:'normal-double'});
 assert.equal(normalized.tagSchemaVersion,7);assert.deepEqual(plain(f.core.readSettings(normalized)),plain(normalized));assert.equal(f.writes,0);
 let state=await f.controller.save({mode:'normal-double'});
 assert.equal(state.tagGroups.length,8);assert.equal(state.tagWarning,undefined);assert.equal(f.stored.tagSchemaVersion,7);assert.deepEqual(f.stored.tagGroups[0].tags,['Keep']);
 const original=plain(f.stored.tagGroups);await f.controller.save({mode:'normal-double'});assert.deepEqual(f.stored.tagGroups,original);
 for(const mode of ['social','severe','normal','normal-double']){state=await f.controller.save({mode});assert.equal(state.mode,mode);assert.deepEqual(f.stored.tagGroups,original);}
});
test('後半で5種の追加・名前変更・順序変更・移動・削除を共用し、通常へ戻すと非表示グループ操作を拒否',async()=>{
 const f=fixture({...eightGroups(),mode:'normal-double'}),groupId='group8';
 await f.controller.tag({type:'SELECT_TAG_GROUP',groupId});
 await f.controller.tag({type:'ADD_TAG',groupId,tag:'First'});
 await f.controller.tag({type:'ADD_USER',groupId,userId:'author',displayName:'Author'},{currentUser:'author',validateCurrent:async()=>true});
 await f.controller.tag({type:'ADD_MAGAZINE',groupId,userId:'author',magazineId:'m123',displayName:'Magazine'},{currentUser:'author',currentMagazineId:'m123',validateCurrent:async()=>true});
 await f.controller.tag({type:'ADD_MEMBERSHIP',groupId,userId:'author',displayName:'Membership'},{currentMembership:true,currentUser:'author',validateCurrent:async()=>true});
 await f.controller.tag({type:'ADD_ARTICLE',groupId,articleId:'n123',url:'https://note.com/author/n/n123',title:'Article'},{currentArticleId:'n123',currentArticleUrl:'https://note.com/author/n/n123',validateCurrent:async()=>true});
 assert.equal(f.stored.tagGroups[7].tags.length,5);
 await f.controller.tag({type:'RENAME_TAG_GROUP',groupId,name:'Last',expectedName:''});
 await f.controller.tag({type:'MOVE_TAG',groupId,tag:'First',beforeTag:null});assert.equal(f.stored.tagGroups[7].tags.at(-1),'First');
 await f.controller.tag({type:'TRANSFER_TAG',groupId,targetGroupId:'group5',tag:'First'});
 await f.controller.tag({type:'REMOVE_TAG',groupId:'group5',tag:'First'});
 const before=plain(f.stored.tagGroups),revision=f.stored.groupSelectionRevision;
 await f.controller.save({mode:'normal'});assert.equal(f.stored.selectedTagGroupId,'group1');assert.equal(f.stored.groupSelectionRevision,revision+1);
 for(const op of [{type:'SELECT_TAG_GROUP',groupId},{type:'ADD_TAG',groupId,tag:'Oops'},{type:'RENAME_TAG_GROUP',groupId,name:'Oops',expectedName:'Last'},{type:'REMOVE_TAG',groupId,tag:before[7].tags[0]},{type:'MOVE_TAG',groupId,tag:before[7].tags[0],beforeTag:null},{type:'TRANSFER_TAG',groupId:'group1',targetGroupId:'group5',tag:'Missing'}])await assert.rejects(f.controller.tag(op),{code:'MODE_RESTRICTED'});
 assert.deepEqual(f.stored.tagGroups,before);
 await f.controller.save({mode:'normal-double'});assert.deepEqual(f.stored.tagGroups,before);
});
test('8グループJSONは形式9でモードから独立し、旧4グループJSONの部分取込で後半を失わない',async()=>{
 const f=fixture({...eightGroups(['Hidden']),mode:'normal-double'}),core=f.core;
 for(const mode of ['normal-double','normal','social','severe']){
  const state=await f.controller.save({mode}),json=core.exportSettings(state),data=JSON.parse(json);
  assert.equal(data.schemaVersion,9);assert.equal(data.settings.tagGroups.length,8);assert.deepEqual(data.settings.tagGroups[7].items,[{type:'tag',tag:'Hidden'}]);
  const imported=core.parseSettingsExport(json);assert.equal(imported.tagGroups.length,8);assert.deepEqual(plain(imported.tagGroups[7].tags),['Hidden']);assert.equal(imported.mode,mode);
 }
 const current=core.readSettings(f.stored),old=JSON.parse(core.exportSettings(core.readSettings(groups(['Old']))));
 const report=core.inspectSettingsImport(JSON.stringify(old),current);assert.deepEqual(plain(report.settings.tagGroups[7].tags),['Hidden']);assert.deepEqual(plain(report.settings.tagGroups[0].tags),['Old']);
 const again=core.parseSettingsExport(core.exportSettings(report.settings));assert.deepEqual(plain(again.tagGroups),plain(report.settings.tagGroups));
 for(const text of [JSON.stringify({selectedTagGroupId:'group8',mode:'normal-double'}),JSON.stringify({mode:'normal-double',selectedTagGroupId:'group8'})]){const parsed=core.parseSettingsExport(text);assert.equal(parsed.selectedTagGroupId,'group8');assert.equal(parsed.tagGroups.length,8);}
 const partial=core.inspectSettingsImport(JSON.stringify({format:'other',schemaVersion:999,settings:{tagGroups:[{id:'group6',name:'Six',items:[{type:'tag',tag:'Valid'},null]}],selectedTagGroupId:'group6'}}));
 assert.equal(partial.settings.tagGroups.length,8);assert.deepEqual(plain(partial.settings.tagGroups[5].tags),['Valid']);assert.equal(partial.settings.selectedTagGroupId,'group1');assert.ok(partial.ignored.length>=2);
});
test('8グループ形式の破損と未知版は保護し、旧画面の操作とモード変更の競合で後半へ書かない',async()=>{
 for(const patch of [{tagSchemaVersion:99},{tagGroups:eightGroups().tagGroups.slice(0,7)},{tagGroups:eightGroups().tagGroups.map((g,i)=>i===7?{...g,id:'group7'}:g)}]){
  const f=fixture({...eightGroups(['Keep']),mode:'normal-double',...patch}),before=plain(f.stored.tagGroups);assert.ok((await f.controller.getState()).tagWarning);
  await f.controller.save({mode:'normal'});assert.deepEqual(f.stored.tagGroups,before);await assert.rejects(f.controller.tag({type:'ADD_TAG',groupId:'group1',tag:'No'}),{code:'INVALID_TAGS'});
 }
 const f=fixture({...eightGroups(['Keep']),mode:'normal-double',selectedTagGroupId:'group8'});
 const tasks=await Promise.allSettled([f.controller.save({mode:'normal'}),f.controller.tag({type:'ADD_TAG',groupId:'group8',tag:'Stale'})]);
 assert.equal(tasks[1].reason.code,'MODE_RESTRICTED');assert.deepEqual(f.stored.tagGroups[7].tags,['Keep']);
});
test('形式番号なしの後半グループJSONを保存・再読込し、items空配列と省略を区別する',async()=>{
 const f=fixture(),load=async settings=>f.controller.importSettings({json:JSON.stringify(settings),expectedToken:f.core.settingsToken(f.core.readSettings(f.stored))});
 const article={type:'article',articleId:'n123',url:'https://note.com/author/n/n123',title:'Article'};
 await load({tagGroups:[{id:'group8',name:'Last',items:[article,{type:'tag',tag:'Keep'}]}]});
 assert.equal(f.stored.mode,'normal');assert.equal(f.stored.tagSchemaVersion,7);assert.equal(f.stored.tagGroups.length,8);
 let state=await f.restart().getState();assert.equal(state.tagWarning,undefined);assert.deepEqual(plain(state.tagGroups[7].tags),[article,'Keep']);
 await load({mode:'normal-double',selectedTagGroupId:'group8'});assert.equal(f.stored.selectedTagGroupId,'group8');
 await assert.rejects(f.controller.tag({type:'ADD_ARTICLE',groupId:'group1',articleId:article.articleId,url:article.url,title:article.title},{currentArticleId:article.articleId,currentArticleUrl:article.url,validateCurrent:async()=>true}),{code:'CONFLICT'});
 const old=JSON.parse(f.core.exportSettings(f.core.readSettings(groups(['Legacy']))));
 await load(old);await load(old);assert.deepEqual(f.stored.tagGroups[7].tags,[article,'Keep']);assert.equal(f.stored.mode,'normal');assert.equal(f.stored.selectedTagGroupId,'group1');
 await load({tagGroups:[{id:'group8',items:[]}]});assert.deepEqual(f.stored.tagGroups[7].tags,[]);assert.equal(f.stored.tagGroups[7].name,'Last');assert.deepEqual(f.stored.tagGroups[0].tags,['Legacy']);
});

test('タグ正規化は前後空白と#だけ。大小・全半角・内部空白・Unicode表現を保存',()=>{
 const {core}=fixture();
 assert.equal(core.normalizeTag('  #ComfyUI  '),'ComfyUI');
 for(const tag of ['comfyui','ComfyUI','ＡＩ','AI','a b','a  b','e\u0301','é'])assert.equal(core.normalizeTag(tag),tag);
 for(const tag of ['', '  ', '#  ', null, 3,'\ud800'])assert.throws(()=>core.normalizeTag(tag));
 assert.equal(core.tagUrl('a/b?# x'),'https://note.com/search?q=%23a%2Fb%3F%23%20x&context=note&mode=search&sort=new');
 assert.equal(core.tagUrl('るみなー先生'),'https://note.com/search?q=%23%E3%82%8B%E3%81%BF%E3%81%AA%E3%83%BC%E5%85%88%E7%94%9F&context=note&mode=search&sort=new');
});
test('現行設定の読み込みは保存を発生させずユーザー名とOFFを維持',async()=>{
 const f=fixture({enabled:false,noteUserId:'ruminar',dashboardDisabled:true});
 const settings=await f.controller.getState();
 assert.equal(settings.mode,'normal');assert.deepEqual(plain(settings.tagGroups[0].tags),[]);assert.equal(settings.enabled,false);assert.equal(settings.dashboardDisabled,true);
 assert.equal(f.writes,0);assert.equal(f.stored.tagSchemaVersion,2);
});
test('異なる2タブの追加と通常設定保存を直列化し、11件以上も保持',async()=>{
 const f=fixture({noteUserId:'ruminar'});
 await Promise.all([...Array.from({length:15},(_,i)=>f.controller.tag({groupId:'group1',type:'ADD_TAG',tag:`tag${i}`})),f.controller.save({dashboardDisabled:true}),f.controller.save({enabled:false})]);
 assert.equal(f.stored.tagGroups[0].tags.length,15);assert.equal(f.stored.dashboardDisabled,true);assert.equal(f.stored.enabled,false);assert.equal(f.stored.noteUserId,'ruminar');
});
test('同じタグの同時追加は1件だけ保存し、完全一致だけ重複とする',async()=>{
 const f=fixture();const results=await Promise.allSettled([f.controller.tag({groupId:'group1',type:'ADD_TAG',tag:'AI'}),f.controller.tag({groupId:'group1',type:'ADD_TAG',tag:'AI'})]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.find(r=>r.status==='rejected').reason.code,'CONFLICT');
 await f.controller.tag({groupId:'group1',type:'ADD_TAG',tag:'ＡＩ'});await f.controller.tag({groupId:'group1',type:'ADD_TAG',tag:'ai'});
 assert.deepEqual(f.stored.tagGroups[0].tags,['AI','ＡＩ','ai']);
});
test('移動はタグ名・移動先を最新配列へ適用し、移動先削除の競合で保存しない',async()=>{
 const f=fixture({...groups(['A','B','C'])});
 await f.controller.tag({groupId:'group1',type:'REMOVE_TAG',tag:'B'});
 await assert.rejects(f.controller.tag({groupId:'group1',type:'MOVE_TAG',tag:'A',beforeTag:'B'}),{code:'CONFLICT'});
 assert.deepEqual(f.stored.tagGroups[0].tags,['A','C']);assert.equal(f.writes,1);
 await f.controller.tag({groupId:'group1',type:'MOVE_TAG',tag:'A',beforeTag:null});assert.deepEqual(f.stored.tagGroups[0].tags,['C','A']);
 await f.controller.tag({groupId:'group1',type:'MOVE_TAG',tag:'A',beforeTag:'C'});assert.deepEqual(f.stored.tagGroups[0].tags,['A','C']);
});
test('不正保存値は正常な項目を残して報告し、他設定の保存でも元データを消さない',async()=>{
 for(const tags of [['A',null,'A','','B'],{broken:true}]) {
  const f=fixture({...groups(tags),noteUserId:'ruminar'});const settings=await f.controller.getState();
  assert.ok(settings.tagWarning);assert.deepEqual(plain(settings.tagGroups[0].tags),Array.isArray(tags)?['A','B']:[]);
  await assert.rejects(f.controller.tag({groupId:'group1',type:'ADD_TAG',tag:'C'}),{code:'INVALID_TAGS'});
  await f.controller.save({mode:'severe'});assert.deepEqual(f.stored.tagGroups[0].tags,tags);assert.equal(f.stored.noteUserId,'ruminar');
 }
});
test('配列の一括保存・不正なモード型・未知の操作を受け付けない',async()=>{
 const f=fixture();
 for(const patch of [{tagGroups:[]},{mode:'true'}])await assert.rejects(f.controller.save(patch));
 for(const operation of [{type:'BOGUS',tag:'A'},{groupId:'group1',type:'ADD_TAG',tag:null},{groupId:'group1',type:'MOVE_TAG',tag:'A',index:2}])await assert.rejects(f.controller.tag(operation));
 assert.equal(f.writes,0);
});
test('モード変更とタグ操作は同じキュー。先の保存を保持し後のタグ操作を拒否',async()=>{
 const f=fixture({...groups(['A'])});
 const results=await Promise.allSettled([f.controller.tag({groupId:'group1',type:'ADD_TAG',tag:'B'}),f.controller.save({mode:'severe'}),f.controller.tag({groupId:'group1',type:'ADD_TAG',tag:'C'})]);
 assert.equal(results[2].reason.code,'MODE_RESTRICTED');assert.deepEqual(f.stored.tagGroups[0].tags,['A','B']);
 await f.controller.save({enabled:false});assert.equal(f.stored.mode,'severe');assert.equal(f.rules.length,0);
 await f.controller.save({enabled:true,dashboardDisabled:true});assert.equal(f.stored.mode,'severe');assert.equal(f.rules.length,4);
 await f.controller.save({mode:'normal'});assert.deepEqual(f.stored.tagGroups[0].tags,['A','B']);
});
test('保存失敗ではタグ・モードを確定せず、背景再起動後は保存状態から再開',async()=>{
 const f=fixture({...groups(['A'])},{fail:true});
 await assert.rejects(f.controller.tag({groupId:'group1',type:'ADD_TAG',tag:'B'}));await assert.rejects(f.controller.save({mode:'severe'}));
 assert.deepEqual(f.stored,{...settingsData(['A'])});f.options.fail=false;
 await f.restart().tag({groupId:'group1',type:'ADD_TAG',tag:'C'});assert.deepEqual(f.stored.tagGroups[0].tags,['A','C']);
});
test('左メニューでタグ管理と設定を切替。重度では設定入口とキャッチコピーだけにする',async()=>{
 const f=homeFixture({state:{...groups(['A'])}});await flush();const n=f.nodes;
 assert.match(n.get('mode').textContent,/ひとみしりモード（通常）/);
 assert.equal(n.get('panel-settings').hidden,false);assert.equal(n.get('nav-settings').getAttribute('aria-current'),'page');
 for(const id of ['tabs','tab-main','panel-main','quick-access','main-tags'])assert.equal(n.has(id),false);
 assert.equal(n.get('home-menu').contains(n.get('nav-settings')),true);assert.equal(n.get('home-menu').contains(n.get('following')),false);
 n.get('nav-settings').onclick();assert.equal(n.get('panel-settings').hidden,false);assert.equal(n.get('panel-tags').hidden,true);
 n.get('nav-tags').onclick();n.get('favorite-destination').focus();
 f.changed({mode:'severe'});assert.match(n.get('mode').textContent,/重度ひきこもりモード/);
 assert.equal(n.get('nav-tags').hidden,true);assert.equal(n.get('page-links').hidden,false);assert.equal(n.get('following').hidden,true);assert.equal(n.get('profile').href,'https://note.com/ruminar');assert.equal(n.get('profile').hidden,false);
 assert.equal(n.get('panel-intro').hidden,false);assert.equal(n.get('panel-settings').hidden,true);assert.equal(n.get('panel-tags').hidden,true);
 assert.equal(n.has('tag-input'),false);assert.equal(f.document.activeElement,n.get('nav-settings'));assert.equal(n.get('edit-tags').children.length,0);
 n.get('nav-settings').onclick();assert.equal(n.get('panel-settings').hidden,false);assert.equal(n.get('panel-intro').hidden,false);
 f.changed({mode:'normal'});assert.equal(n.get('nav-tags').hidden,false);assert.equal(n.get('following').hidden,false);assert.equal(n.get('panel-settings').hidden,false);assert.equal(n.get('edit-tags').children.length,1);
 f.changed({enabled:false,mode:'severe'});assert.match(n.get('mode').textContent,/拡張OFF：通常のnote/);assert.doesNotMatch(n.get('mode').textContent,/ひきこもりモード|ひとみしりモード/);
});

test('重度の初期表示はキャッチコピーだけ。設定から解除しタグ一覧を保持する',async()=>{
 const f=homeFixture({state:{mode:'severe',...groups(['A'])}});await flush();const n=f.nodes;
 assert.equal(n.get('panel-intro').hidden,false);assert.equal(n.get('panel-settings').hidden,true);assert.equal(n.get('nav-tags').hidden,true);
 assert.equal(n.get('panel-intro').querySelector('form'),null);assert.equal(n.get('panel-intro').querySelector('p').className,'catchphrase');
 n.get('nav-settings').onclick();assert.equal(n.get('panel-settings').hidden,false);
 assert.equal(n.get('panel-intro').hidden,false);
 n.get('operation-mode').value='normal';n.get('operation-mode').fire('change');n.get('settings').fire('submit');await flush();
 assert.equal(n.get('panel-intro').hidden,true);
 assert.deepEqual(f.patches,[{mode:'normal'}]);assert.deepEqual(f.state.tagGroups[0].tags,['A']);assert.equal(n.get('nav-tags').hidden,false);
 f.changed({noteUserId:'other_user',enabled:false});assert.equal(n.get('profile').href,'https://note.com/other_user');assert.equal(n.get('page-links').hidden,false);
 f.changed({noteUserId:'',mode:'severe'});assert.equal(n.get('profile').getAttribute('href'),'#settings');assert.equal(n.get('profile').getAttribute('aria-disabled'),null);assert.equal(n.get('profile').hidden,false);
});

test('未設定の自分のページから設定とユーザー名欄へ移り、保存せず入力途中の文字も保持',async()=>{
 for(const state of [{noteUserId:''},{noteUserId:'',mode:'severe'},{noteUserId:'',enabled:false}]){
  const f=homeFixture({state});await flush();const n=f.nodes,link=n.get('profile');
  assert.equal(link.getAttribute('href'),'#settings');assert.equal(link.getAttribute('aria-disabled'),null);
  n.get('note-user').value='入力途中';n.get('note-user').fire('input');
  const event=link.fire('click');assert.equal(event.defaultPrevented,true);assert.equal(n.get('panel-settings').hidden,false);
  assert.equal(n.get('nav-settings').getAttribute('aria-current'),'page');assert.equal(f.document.activeElement,n.get('note-user'));
  assert.equal(n.get('note-user').value,'入力途中');assert.deepEqual(f.patches,[]);assert.deepEqual(f.moves,[]);
  f.changed({noteUserId:'ruminar'});assert.equal(link.href,'https://note.com/ruminar');assert.equal(link.fire('click').defaultPrevented,undefined);
 }
});

test('別タブの更新は編集中グループ名と既存設定の未保存入力を消さない',async()=>{
 const f=homeFixture();await flush();const n=f.nodes;
 n.get('group-name').value='Comfy';n.get('group-name').fire('input');n.get('note-user').value='draft_user';n.get('note-user').fire('input');
 f.changed({...groups(['A']),noteUserId:'remote_user',dashboardDisabled:true});
 assert.equal(n.get('group-name').value,'Comfy');assert.equal(n.get('note-user').value,'draft_user');assert.equal(n.get('dashboard-disabled').checked,true);
 n.get('settings').fire('submit');await flush();assert.deepEqual(f.patches,[{noteUserId:'draft_user'}]);assert.equal(f.state.dashboardDisabled,true);
});
test('背景処理からの破損データ診断を表示し、正常項目は残すがタグ編集は停止',async()=>{
 const f=homeFixture({state:{...groups(['A',null,'B'])}});await flush();const n=f.nodes;
 assert.equal(n.get('tag-warning').hidden,false);assert.match(n.get('tag-warning').textContent,/異常/);
 assert.equal(n.get('group-name').disabled,true);assert.equal(n.get('favorite-destination').disabled,true);assert.equal(n.get('edit-tags').children.length,2);
 assert.equal(n.get('edit-tags').children[0].draggable,false);assert.equal(n.get('edit-tags').children[0].querySelectorAll('button').at(-1).disabled,true);
 n.get('operation-mode').value='severe';n.get('operation-mode').fire('change');n.get('settings').fire('submit');await flush();
 assert.deepEqual(f.state.tagGroups[0].tags,['A',null,'B']);assert.equal(n.get('tag-warning').hidden,false);
});
test('整理保存中も名前ドラフトを保持し、別のお気に入り操作を受け付けない',async()=>{
 let resolve;const gate=new Promise(r=>{resolve=r;}),f=homeFixture({state:{...groups(['A','B'])},saveGate:gate});await flush();const n=f.nodes;
 n.get('edit-tags').children[0].querySelectorAll('button')[1].onclick();
 n.get('group-name').value='Draft';n.get('group-name').fire('input');
 assert.equal(n.get('favorite-destination').disabled,true);n.get('edit-tags').children[1].querySelectorAll('button')[2].onclick();
 resolve();await flush();assert.deepEqual(f.state.tagGroups[0].tags,['B','A']);assert.equal(n.get('group-name').value,'Draft');
});
test('結果未確認時は整理操作を止め、再取得するまで自動再送も成功表示もしない',async()=>{
 const f=homeFixture({state:{...groups(['A'])},unconfirmed:true});await flush();const n=f.nodes;
 n.get('edit-tags').querySelectorAll('button')[2].onclick();await flush();
 assert.equal(n.get('favorite-destination').disabled,true);assert.match(n.get('favorite-operation-status').textContent,/未確認/);assert.deepEqual(f.state.tagGroups[0].tags,['A']);
 n.get('edit-tags').querySelectorAll('button')[2].onclick();await flush();assert.deepEqual(f.state.tagGroups[0].tags,['A']);
 f.options.unconfirmed=false;n.get('retry').onclick();await flush();assert.equal(n.get('favorite-destination').disabled,false);
});
test('初回の設定読込失敗でも設定タブに再確認を表示し、再試行で復旧できる',async()=>{
 const f=homeFixture({stateError:true});await flush();const n=f.nodes;
 assert.equal(n.get('panel-settings').hidden,false);assert.equal(n.get('home-menu').hidden,false);
 assert.equal(n.get('retry').disabled,false);assert.equal(n.get('save').disabled,true);
 assert.equal(n.get('save').parentElement,n.get('retry').parentElement);assert.equal(n.get('retry').getAttribute('type'),'button');
 f.options.stateError=false;n.get('retry').onclick();await flush();
 assert.equal(n.get('save').disabled,false);assert.equal(n.get('nav-tags').hidden,false);
 assert.equal(n.get('profile').href,'https://note.com/ruminar');
});
test('上下ボタンとドラッグの移動を保存し、キーボードで左メニューを選択できる',async()=>{
 const f=homeFixture({state:{...groups(['A','B','C'])}});await flush();const n=f.nodes;
 n.get('edit-tags').children[1].querySelectorAll('button')[0].onclick();await flush();assert.deepEqual(f.state.tagGroups[0].tags,['B','A','C']);
 const rows=n.get('edit-tags').children;rows[2].fire('dragstart',{dataTransfer:{setData(){}}});rows[0].fire('drop');await flush();assert.deepEqual(f.state.tagGroups[0].tags,['C','B','A']);
 const moved=n.get('edit-tags').children;moved[0].fire('dragstart',{dataTransfer:{setData(){}}});moved[2].fire('drop',{clientY:39});await flush();assert.deepEqual(f.state.tagGroups[0].tags,['B','A','C']);
 n.get('home-menu').fire('keydown',{key:'End'});assert.equal(n.get('panel-transfer').hidden,false);assert.equal(f.document.activeElement,n.get('nav-transfer'));
});
function uiFixture(html,actions){const doc=documentFromHtml(html);const win={matchMedia:query=>({matches:query.includes("max-width")?!win.wide:win.wide}),wide:true,getComputedStyle:()=>({display:'block'})};const context=vm.createContext({URL,console});vm.runInContext(source('src/common.js'),context);vm.runInContext(source('src/note-ui.js'),context);return {doc,win,core:context.HikikomoriNote,isLogo:context.HikikomoriNoteUi.isOfficialHeaderLogo,ui:context.HikikomoriNoteUi.create(doc,win,{settingsUrl:()=>"chrome-extension://self/home.html",...actions})};}
const sidebarHtml='<aside class="sticky w-[11.375rem]"><div><nav aria-label="急上昇"></nav></div></aside><main><article></article></main>';

const accountMenuHtml='<div id="account-menu" class="min-w-[262px] py-6 md:py-0"><div class="border-border-weak border-t"><a href="/sample"><span data-name="avatar"></span></a><a href="https://note.com/settings/account"></a></div><div id="account-points" class="border-border-weak border-t py-2"><div class="relative"><a href="https://note.com/settings/point_history"><svg aria-label="所持noteポイント"></svg></a><div><a id="account-charge" href="https://note.com/settings/point_purchase"></a></div></div></div><div class="border-border-weak border-t"><a id="account-purchased" href="/notes/purchased"></a><a href="/membership/settings"></a><a href="/magazines/all"></a></div><div class="border-border-weak border-t"><a id="account-logout" href="https://note.com/logout"></a></div><div class="border-border-weak border-t border-none"><ul class="px-6"><li id="account-premium-item"><a id="account-premium" data-name="Button" href="https://premium.lp-note.com/"></a></li></ul><div class="flex items-center justify-center px-6"><a id="account-guide" href="/help"></a><span id="account-slash"></span><a id="account-help" href="https://help-note.com/hc/ja"></a></div></div></div>';
function accountMenuFixture(html=accountMenuHtml){
 const f=uiFixture(html);
 for(const [id,text] of Object.entries({'account-charge':'チャージ','account-logout':'ログアウト','account-premium':'noteプレミアムサービス','account-guide':'note活用術','account-slash':'/','account-help':'ヘルプ'}))f.doc.getElementById(id).textContent=text;
 return f;
}
const accountHidden='data-hikikomori-note-account-menu-hidden';
test('アカウントメニューの本人検索はダッシュボード非表示のときだけ設定の左に出る',()=>{
 const html=accountMenuHtml.replace(
  '<a href="/sample"><span data-name="avatar"></span></a><a href="https://note.com/settings/account"></a>',
  '<ul><li><a href="/sample"><span data-name="avatar"><img alt="サンプルさん"></span>クリエイターページ</a></li></ul><div id="account-controls"><a href="https://note.com/dashboard">ダッシュボード</a><a href="https://note.com/settings/account">設定</a></div>'
 );
 const f=accountMenuFixture(html),url='https://note.com/following';
 const settings=f.core.readSettings({...groups(),noteUserId:'different_id',dashboardDisabled:true,hidePaidArticles:false,hideArticleRecommendations:false});
 const row=f.doc.getElementById('account-controls'), profile=f.doc.querySelector('a[href="/sample"]');
 const shortcut=()=>f.doc.querySelector('[class~="hikikomori-note-account-search"]');
 f.ui.update({...settings,dashboardDisabled:false},url);
 assert.equal(shortcut(),null);
 f.ui.update(settings,url);
 const link=shortcut();
 assert.equal(row.children[0],link);
 assert.equal(row.children[2].href,'https://note.com/settings/account');
 assert.equal(link.textContent,'＠サンプルさん');
 assert.equal(link.href,f.core.authorSearchUrl('sample'));
 assert.equal(link.getAttribute('title'),'自分の記事を新着順で検索');
 assert.equal(profile.href,'https://note.com/sample');
 const refresh=()=>{f.ui.invalidatePaidCards();f.ui.update(settings,url);};
 profile.href='/second_user';
 profile.querySelector('img').setAttribute('alt','別の名前');
 refresh();
 assert.equal(shortcut(),link);
 assert.equal(link.href,f.core.authorSearchUrl('second_user'));
 assert.equal(link.textContent,'＠別の名前');
 const root=f.doc.getElementById('account-menu');
 root.remove();refresh();
 assert.equal(link.parentElement,null);
 f.doc.root.append(root);refresh();
 assert.equal(f.doc.querySelectorAll('[class~="hikikomori-note-account-search"]').length,1);
 f.ui.update({...settings,enabled:false},url);
 assert.equal(shortcut(),null);
 f.ui.update(settings,url);
 f.ui.update({...settings,dashboardDisabled:false},url);
 assert.equal(shortcut(),null);
 f.ui.update(settings,url);
 f.ui.stop();
 assert.equal(shortcut(),null);
});
test('アカウントメニューは有料非表示とおすすめ非表示を個別に適用し、全モードで履歴・ヘルプ・ログアウトを残す',()=>{
 for(const mode of ['normal','normal-double','social','severe'])for(const paid of [false,true])for(const recommendations of [false,true]){
  const f=accountMenuFixture(),settings=f.core.readSettings({...groups(),mode,hidePaidArticles:paid,hideArticleRecommendations:recommendations});f.ui.update(settings,'https://note.com/search');
  assert.equal(f.doc.getElementById('account-points').hasAttribute(accountHidden),paid);
  for(const id of ['account-premium-item','account-guide','account-slash'])assert.equal(f.doc.getElementById(id).hasAttribute(accountHidden),recommendations);
  for(const id of ['account-help','account-purchased','account-logout','account-menu'])assert.equal(f.doc.getElementById(id).hasAttribute(accountHidden),false);
  f.ui.update({...settings,enabled:false},'https://note.com/search');assert.equal(f.doc.querySelectorAll(`[${accountHidden}]`).length,0);
 }
});
test('メニューの後挿入・交換・設定変更・停止で非表示を更新し、初期メニューのない画面でも再検出する',()=>{
 const f=accountMenuFixture(),root=f.doc.getElementById('account-menu'),s=f.core.readSettings({...groups(),hidePaidArticles:true,hideArticleRecommendations:true}),url='https://note.com/following';
 root.remove();f.ui.update(s,url);f.doc.root.append(root);f.ui.invalidatePaidCards();f.ui.update(s,url);assert.equal(f.doc.getElementById('account-points').hasAttribute(accountHidden),true);
 f.ui.update({...s,hidePaidArticles:false},url);assert.equal(f.doc.getElementById('account-points').hasAttribute(accountHidden),false);assert.equal(f.doc.getElementById('account-guide').hasAttribute(accountHidden),true);
 root.remove();f.ui.invalidatePaidCards();f.ui.update(s,url);assert.equal(f.doc.getElementById('account-guide').hasAttribute(accountHidden),false);
 f.doc.root.append(root);f.ui.invalidatePaidCards();f.ui.update(s,url);f.ui.stop();assert.equal(f.doc.querySelectorAll(`[${accountHidden}]`).length,0);
});
test('本文・拡張所有・未知のメニューや外部の同名リンクを隠さず、ポイント欄に別機能があればその機能を残す',()=>{
 for(const wrapper of ['article','owned','unknown']){
  const f=accountMenuFixture(),root=f.doc.getElementById('account-menu');
  if(wrapper==='unknown')root.className='other';else{const block=f.doc.createElement(wrapper==='article'?'article':'div');if(wrapper==='owned')block.setAttribute('data-hikikomori-note-owned','');f.doc.root.append(block);block.append(root);}
  f.ui.update(f.core.readSettings({...groups(),hidePaidArticles:true,hideArticleRecommendations:true}),'https://note.com/following');assert.equal(f.doc.querySelectorAll(`[${accountHidden}]`).length,0);
 }
 const f=accountMenuFixture(),s=f.core.readSettings({...groups(),hidePaidArticles:true,hideArticleRecommendations:true});
 f.doc.getElementById('account-premium').href='https://other.test/';f.doc.getElementById('account-guide').href='https://other.test/help';
 const extra=f.doc.createElement('button');f.doc.getElementById('account-points').append(extra);f.ui.update(s,'https://note.com/following');
 assert.equal(f.doc.getElementById('account-points').hasAttribute(accountHidden),false);assert.equal(extra.hasAttribute(accountHidden),false);
 assert.equal(f.doc.getElementById('account-points').children[0].hasAttribute(accountHidden),true);assert.equal(f.doc.getElementById('account-premium-item').hasAttribute(accountHidden),false);assert.equal(f.doc.getElementById('account-guide').hasAttribute(accountHidden),false);
});
test('helpとhelp/pg配下を共通メニューとして認識し、外部ヘルプと未知パスを作者扱いしない',()=>{
 const {core}=fixture();
 for(const path of ['/help','/help/','/help/pg/event','/help/pg/membership/?a=1','/help/pg/event/details'])assert.equal(core.pageKind('https://note.com'+path)?.type,'help',path);
 for(const url of ['https://help-note.com/hc/ja','https://other.test/help','https://note.com/help/all','https://note.com/help/unknown','https://note.com/help/pg/'])assert.equal(core.pageKind(url),null,url);
});
test('活用術も通常・2段のグループと重度の自己リンクを共用し、本文タブを保ち狭幅と社会復帰に追従する',()=>{
 for(const mode of ['normal','normal-double','severe'])for(const path of ['/help','/help/pg/event']){
  const f=uiFixture(logoHeaderHtml+categorySidebarHtml),settings=f.core.readSettings({...groups(['Sample']),mode,noteUserId:'sample'}),url='https://note.com'+path;
  const main=f.doc.getElementById('category-main'),tabs=f.doc.createElement('nav');main.append(tabs);f.ui.update(settings,url);
  const menu=()=>f.doc.querySelector('[class="hikikomori-note-navigation"]');assert.ok(menu());assert.equal(main.contains(tabs),true);assert.equal(tabs.hasAttribute('data-hikikomori-note-menu-hidden'),false);
  assert.equal(menu().querySelectorAll('[data-group-id]').length,mode==='severe'?0:mode==='normal-double'?8:4);
  f.doc.getElementById('category-sidebar').width=0;f.win.wide=false;f.ui.update(settings,url);const panel=f.doc.querySelector('[class="hikikomori-note-mobile-panel"]');assert.ok(panel.contains(menu()));
  f.ui.update({...settings,mode:'social'},url);assert.equal(menu(),null);assert.equal(main.contains(tabs),true);
 }
});

test('2段版の共通メニューは8個、通常版は4個。幅変更でも同じデータと選択を使う',()=>{
 const f=uiFixture(logoHeaderHtml+sidebarHtml),settings=f.core.readSettings({...eightGroups(['Last']),mode:'normal-double',selectedTagGroupId:'group8'}),url='https://note.com/following';
 const selector=()=>f.doc.querySelector('[class="hikikomori-note-group-selector"]');
 f.ui.update(settings,url);assert.equal(selector().children.length,8);assert.equal(selector().getAttribute('data-group-count'),'8');
 assert.equal(selector().children[7].textContent,'⑧');assert.equal(selector().children[7].getAttribute('aria-pressed'),'true');
 f.win.wide=false;f.doc.querySelector('aside').width=0;f.ui.update(settings,url);
 const panel=f.doc.querySelector('[class="hikikomori-note-mobile-panel"]');assert.ok(panel.contains(selector()));assert.equal(selector().children.length,8);
 assert.ok(panel.querySelector('ul').textContent.includes('Last'));
 f.ui.update(f.core.readSettings({...settings,mode:'normal'}),url);assert.equal(selector().children.length,4);assert.equal(selector().children[0].getAttribute('aria-pressed'),'true');assert.ok(!panel.querySelector('ul').textContent.includes('Last'));
 f.ui.update(settings,url);assert.equal(selector().children[7].getAttribute('aria-pressed'),'true');
 f.ui.update({...settings,mode:'severe'},url);assert.equal(selector(),null);
});
test('専用ホームも8グループを編集・移動し、通常版では後半の選択と移動先を出さない',async()=>{
 const f=homeFixture({state:{...eightGroups(['Last']),mode:'normal-double',selectedTagGroupId:'group8'},hash:'#tags'});await flush();
 const buttons=()=>f.nodes.get('edit-groups').querySelectorAll('button');
 assert.equal(f.nodes.get('operation-mode').querySelectorAll('option').length,4);
 assert.equal(buttons().length,8);assert.equal(buttons()[7].textContent,'⑧');assert.equal(buttons()[7].getAttribute('aria-pressed'),'true');
 assert.equal(f.nodes.get('favorite-destination').children.length,8);
 f.changed({mode:'normal'});assert.equal(buttons().length,4);assert.equal(f.nodes.get('edit-tags').children.length,0);
 f.changed({mode:'normal-double'});assert.equal(buttons().length,8);assert.equal(f.nodes.get('edit-tags').children.length,1);
 buttons()[4].onclick();await flush();assert.equal(f.state.selectedTagGroupId,'group5');
 f.nodes.get('group-name').value='Fifth';f.nodes.get('group-name').fire('input');f.nodes.get('group-name-form').fire('submit');await flush();assert.equal(f.state.tagGroups[4].name,'Fifth');
 f.changed({mode:'normal'});assert.equal(buttons().length,4);assert.equal(f.state.tagGroups[7].tags[0],'Last');
});
test('作者登録先も2段版は8個。通常へ変更すると隠れた登録先を解除する',()=>{
 const f=uiFixture('<aside class="w-full lg:w-96"><div><h1></h1><button data-name="avatar"></button><a href="https://note.com/creator/followings"></a></div></aside>',{addCurrentUser:async()=>{}}),settings=f.core.readSettings({...eightGroups(),mode:'normal-double'}),url='https://note.com/creator';
 f.doc.querySelector('h1').textContent='作者';f.ui.update(settings,url);
 const block=f.doc.querySelector('[class~="hikikomori-note-favorite-profile"]'),select=block.querySelector('select'),button=block.querySelector('button');
 assert.equal(select.children.length,9);select.value='group8';select.onchange();assert.equal(button.disabled,false);
 f.ui.update({...settings,mode:'normal'},url);assert.equal(select.children.length,5);assert.equal(select.value,'');assert.equal(button.disabled,true);
});

const streamingLayout='<div class="min-h-screen lg:grid lg:grid-cols-[202px_minmax(0,1fr)]"><div class="py-4"></div><main id="main-content"><div class="py-4"></div></main></div>';
test('ローダーしかないSSR親へクラスを付け、後から現れる公式asideにも引き継ぐ',()=>{
 const f=uiFixture(streamingLayout),layout=f.doc.root.children[0],url='https://note.com/following',settings=f.core.readSettings({...groups()});
 assert.equal(f.doc.querySelector('aside'),null);f.ui.prepareSidebar(url,settings);assert.equal(layout.classList.contains('hikikomori-note-navigation-root'),true);
 assert.equal(f.doc.querySelector('main').classList.contains('hikikomori-note-navigation-root'),false);
 const aside=f.doc.createElement('aside');aside.className='sticky w-[11.375rem]';const outer=f.doc.createElement('div'),official=f.doc.createElement('div');official.className='flex flex-col gap-4';outer.append(official);aside.append(outer);layout.append(aside);
 f.ui.update(settings,url);assert.equal(layout.classList.contains('hikikomori-note-navigation-root'),true);assert.equal(aside.children.length,1);
 const nav=f.doc.createElement('nav');nav.setAttribute('aria-label','急上昇');official.append(nav);f.ui.update(settings,url);
 assert.equal(aside.children[0].hasAttribute('data-hikikomori-note-owned'),true);assert.equal(aside.children[0].classList.contains('flex'),false);assert.equal(f.doc.querySelector('main').isConnected,true);
});

test('先行ルートのクラスはOFF・社会復帰・対象外・親の交換・停止で片付ける',()=>{
 const f=uiFixture(streamingLayout),layout=f.doc.root.children[0],url='https://note.com/search',settings=f.core.readSettings({...groups()});
 for(const next of [{...settings,enabled:false},{...settings,mode:'social'}]){
  f.ui.prepareSidebar(url,settings);assert.equal(layout.classList.contains('hikikomori-note-navigation-root'),true);f.ui.update(next,url);assert.equal(layout.classList.contains('hikikomori-note-navigation-root'),false);
 }
 f.ui.update(settings,url);f.ui.update(settings,'https://note.com/ruminar');assert.equal(layout.classList.contains('hikikomori-note-navigation-root'),false);
 f.ui.prepareSidebar(url,settings);layout.remove();f.ui.prepareSidebar(url,settings);assert.equal(layout.classList.contains('hikikomori-note-navigation-root'),false);
 f.doc.root.append(layout);f.ui.prepareSidebar(url,settings);f.ui.stop();assert.equal(layout.classList.contains('hikikomori-note-navigation-root'),false);assert.equal(layout.classList.contains('min-h-screen'),true);
});

test('フォロー中だけカテゴリ非表示用ルートを準備し、検索・タグ等へのSPA遷移では解除する',()=>{
 const f=uiFixture(streamingLayout),root=f.doc.root.children[0],settings=f.core.readSettings(groups());
 const marked=()=>root.classList.contains('hikikomori-note-following-root');
 for(const mode of ['normal','severe']){
  f.ui.prepareSidebar('https://note.com/following',{...settings,mode});assert.equal(marked(),true);
  // カテゴリnavの完成前に印を付けるため、後挿入や幅変更にもCSSが適用される。
  f.win.wide=false;f.ui.update({...settings,mode},'https://note.com/following');assert.equal(marked(),true);
  for(const path of ['/search?q=test','/tag/test','/topic/challenge','/example/n/n123']){
   f.ui.prepareSidebar('https://note.com/following',{...settings,mode});
   f.ui.update({...settings,mode},'https://note.com'+path);assert.equal(marked(),false,path);
  }
 }
});

test('フォロー中カテゴリの印はOFF・社会復帰・レイアウト交換・停止で復元する',()=>{
 const f=uiFixture(streamingLayout),root=f.doc.root.children[0],settings=f.core.readSettings(groups()),url='https://note.com/following';
 const marked=()=>root.classList.contains('hikikomori-note-following-root');
 for(const patch of [{enabled:false},{mode:'social'}]){
  f.ui.prepareSidebar(url,settings);assert.equal(marked(),true);
  f.ui.update({...settings,...patch},url);assert.equal(marked(),false);
 }
 f.ui.prepareSidebar(url,settings);root.remove();f.ui.prepareSidebar(url,settings);assert.equal(marked(),false);
 f.doc.root.append(root);f.ui.prepareSidebar(url,settings);assert.equal(marked(),true);
 f.ui.stop();assert.equal(marked(),false);assert.equal(root.classList.contains('min-h-screen'),true);
});

test('rem表記・lg:contentsと検索のlg:blockラッパーでも共通レイアウトを先行制御する',()=>{
 for(const wrapperClass of ['hidden lg:contents','hidden lg:block']) for(const path of ['/following','/hashtag/ComfyUI','/tag/ComfyUI','/search?q=%23ComfyUI&context=note','/topic/education_learning']){
  const f=uiFixture('<div class="min-h-screen lg:grid lg:grid-cols-[12.625rem_minmax(0,1fr)]"><div class="'+wrapperClass+'"><div class="py-4"></div></div><main id="main-content"><div class="py-4"></div></main></div>');
  const root=f.doc.root.children[0],wrapper=root.children[0],url='https://note.com'+path,settings=f.core.readSettings({...groups()});
  f.ui.prepareSidebar(url,settings);assert.equal(root.classList.contains('hikikomori-note-navigation-root'),true);
  const aside=f.doc.createElement('aside');aside.className='sticky w-[11.375rem]';const outer=f.doc.createElement('div'),official=f.doc.createElement('div'),nav=f.doc.createElement('nav');official.className='flex flex-col gap-4';nav.setAttribute('aria-label','急上昇');official.append(nav);outer.append(official);aside.append(outer);wrapper.append(aside);
  f.ui.update(settings,url);assert.equal(aside.children[0].hasAttribute('data-hikikomori-note-owned'),true);assert.equal(f.doc.querySelector('main').hasAttribute('data-hikikomori-note-menu-hidden'),false);
  f.ui.update({...settings,enabled:false},url);assert.equal(root.classList.contains('hikikomori-note-navigation-root'),false);
 }
});

test('お気に入りの#検索は全検索対象でハイライトを維持し、検索語の変更で切り替える',()=>{
 const f=uiFixture(sidebarHtml),settings=f.core.readSettings({...groups(['るみなー先生','ComfyUI'])});
 const current=()=>f.doc.querySelector('aside').querySelector('[aria-current="page"]');
 f.ui.update(settings,f.core.tagUrl('るみなー先生'));assert.equal(current().textContent,'# るみなー先生');
 f.ui.update(settings,f.core.tagUrl('ComfyUI'));assert.equal(current().textContent,'# ComfyUI');
 f.ui.update(settings,'https://note.com/search?q=%23ComfyUI&context=note&sort=popular');assert.equal(current().textContent,'# ComfyUI');
 for(const context of ['note','magazine','user','circle']){
  f.ui.update(settings,`https://note.com/search?context=${context}&q=${encodeURIComponent('#るみなー先生')}`);assert.equal(current().textContent,'# るみなー先生');assert.equal(f.doc.querySelector('[data-tag-add]'),null);
 }
 for(const url of ['https://note.com/search?q=ComfyUI&context=note','https://note.com/search?q=ComfyUI&context=user','https://note.com/search?q=%23ComfyUI%20%23AI&context=note','https://note.com/search?q=%23Other&context=note']){
  f.ui.update(settings,url);assert.equal(current(),null);assert.equal(Boolean(f.doc.querySelector('[data-tag-add]')),url.includes('q=%23Other'));
 }
 f.ui.update(settings,'https://note.com/tag/ComfyUI');assert.equal(current().textContent,'# ComfyUI');
});

test('トピック配下だけを共通メニュー対象とし、topic直下・類似パス・外部を除外',()=>{
 const {core}=fixture();
 for(const url of ['https://note.com/topic/education_learning','https://note.com/topic/education_learning/?mode=new#main','https://note.com/topic/education_learning/sub'])assert.equal(core.pageKind(url).type,'topic');
 for(const url of ['https://note.com/topic','https://note.com/topic/','https://note.com/topics/education_learning','https://other.test/topic/education_learning'])assert.equal(core.pageKind(url),null);
});

test('トピックの既存asideにTLとグループ・タグを表示し、OFF・社会復帰・対象外遷移で公式表示へ戻す',()=>{
 const f=uiFixture(sidebarHtml,{async selectGroup(){}}),settings=f.core.readSettings({...groups(['ComfyUI'])}),url='https://note.com/topic/education_learning';
 const aside=f.doc.querySelector('aside'),original=aside.children[0],article=f.doc.querySelector('article');
 f.ui.update(settings,url);const menu=aside.children[0];assert.equal(menu.querySelector('a').textContent,'フォロー中のTL');assert.equal(menu.querySelectorAll('button').length,4);
 assert.equal(menu.querySelector('ul').querySelector('a').href,f.core.tagUrl('ComfyUI'));assert.equal(menu.querySelector('[data-tag-add]'),null);assert.equal(article.isConnected,true);
 for(const [state,target] of [[{...settings,enabled:false},url],[{...settings,mode:'social'},url],[settings,'https://note.com/topic']]){
  f.ui.update(state,target);assert.equal(aside.children.length,1);assert.equal(aside.children[0],original);assert.equal(original.hasAttribute('data-hikikomori-note-menu-hidden'),false);
  f.ui.update(settings,url);
 }
});

test('トピックからの背景操作はグループ選択だけ許可し、タグ追加は応答付きで拒否',async()=>{
 const f=fixture();let handler,answer;
 const port={onInstalled(){},onStartup(){},onAction(){},onMessage(fn){handler=fn;},isHomeSender:()=>false,isNoteSender:()=>true,currentMenuPage:async()=>({type:'topic'})};
 const context=vm.createContext({console,HikikomoriNoteBackgroundPlatform:port,HikikomoriNoteRouting:{createController:()=>f.controller}});
 vm.runInContext(source('src/background.js'),context);await flush();
 handler({type:'select-tag-group',patch:{groupId:'group2'}},{},value=>{answer=value;});await flush();assert.equal(answer.ok,true);assert.equal(f.stored.selectedTagGroupId,'group2');
 const writes=f.writes;handler({type:'add-current-tag',patch:{groupId:'group2',selectionRevision:1}},{},value=>{answer=value;});await flush();assert.equal(answer.code,'CONFLICT');assert.equal(f.writes,writes);
});

const searchHeaderHtml='<header data-header-state="navbar"><form role="search" action="/search"><div data-name="Field"><div><div data-name="TextFieldBase"><input type="search" name="q" aria-label="キーワードやクリエイターで検索"></div></div></div></form></header>';
function searchClearFixture(html=searchHeaderHtml){
 const f=uiFixture(html);
 f.win.HTMLInputElement=class {set value(value){this._nativeValue=value;}};
 f.win.Event=class {constructor(type,options){this.type=type;Object.assign(this,options);}};
 for(const input of f.doc.querySelectorAll('input')){
  input._nativeValue='';input.trackedWrites=0;
  Object.defineProperty(input,'value',{get(){return this._nativeValue;},set(value){this.trackedWrites++;this._nativeValue=value;}});
 }
 return f;
}

test('ヘッダーの検索クリアは値がある場合だけ表示。標準setterとinput通知で消しフォーカスを戻す',()=>{
 const f=searchClearFixture(),input=f.doc.querySelector('input'),settings=f.core.readSettings({...groups()});
 f.ui.update(settings,'https://note.com/search?q=AI');const button=f.doc.querySelector('button'),form=f.doc.querySelector('form');
 assert.equal(button.hidden,true);assert.equal(form.hasAttribute('data-hikikomori-note-search-clear-layout'),false);
 input.value='AI';input.fire('input');assert.equal(button.hidden,false);assert.equal(button.type,'button');assert.equal(button.getAttribute('aria-label'),'検索欄をクリア');assert.ok(button.querySelector('svg'));
 let inputs=0,submits=0;input.addEventListener('input',event=>{inputs++;assert.equal(event.bubbles,true);});form.addEventListener('submit',()=>{submits++;});
 const writes=input.trackedWrites;const event=button.fire('click');
 assert.equal(input.value,'');assert.equal(input.trackedWrites,writes);assert.equal(inputs,1);assert.equal(submits,0);assert.equal(event.defaultPrevented,true);assert.equal(f.doc.activeElement,input);assert.equal(button.hidden,true);
});

test('ヘッダー検索クリアは重度でも利用可能、IME中は無効、OFF・停止で公式フォームへ復元',()=>{
 const f=searchClearFixture(),input=f.doc.querySelector('input'),settings=f.core.readSettings({...groups(),mode:'severe'});input.value='日本語';
 f.ui.update(settings,'https://note.com/ruminar');const button=f.doc.querySelector('button');input.fire('compositionstart');assert.equal(button.disabled,true);
 button.fire('click');assert.equal(input.value,'日本語');input.fire('compositionend');assert.equal(button.disabled,false);
 f.ui.update({...settings,enabled:false},'https://note.com/ruminar');assert.equal(button.isConnected,false);assert.equal(input.value,'日本語');assert.equal(input.listeners.input.length,0);assert.equal(f.doc.querySelector('form').hasAttribute('data-hikikomori-note-search-clear-layout'),false);
 f.ui.update(settings,'https://note.com/ruminar');assert.ok(f.doc.querySelector('button'));f.ui.stop();assert.equal(f.doc.querySelector('button'),null);
});

test('本文検索・未確認のヘッダー構造・外部送信フォームにはクリアボタンを追加しない',()=>{
 for(const html of [searchHeaderHtml.replace('<header data-header-state="navbar">','<main>').replace('</header>','</main>'),searchHeaderHtml.replace('action="/search"','action="https://other.test/search"'),searchHeaderHtml.replace('data-name="TextFieldBase"','data-name="unknown"'),searchHeaderHtml.replace('type="search"','type="password"')]){
  const f=searchClearFixture(html);f.ui.update(f.core.readSettings({...groups()}),'https://note.com/search');assert.equal(f.doc.querySelector('button'),null);
 }
});

test('検索欄の後挿入・差し替え・値のプログラム変更に対応し、重複ボタンや古いイベントを残さない',()=>{
 const f=searchClearFixture(),input=f.doc.querySelector('input'),settings=f.core.readSettings({...groups()});
 f.ui.update(settings,'https://note.com/search');input.value='AI';f.ui.update(settings,'https://note.com/search');assert.equal(f.doc.querySelector('button').hidden,false);
 f.ui.update(settings,'https://note.com/search');assert.equal(f.doc.querySelectorAll('button').length,1);
 const replacement=f.doc.createElement('input');for(const name of ['type','name','aria-label'])replacement.setAttribute(name,input.getAttribute(name));replacement.value='ComfyUI';const parent=input.parentElement;input.remove();parent.append(replacement);
 f.ui.update(settings,'https://note.com/search');assert.equal(f.doc.querySelectorAll('button').length,1);assert.equal(input.listeners.input.length,0);assert.equal(f.doc.querySelector('button').hidden,false);
});

test('新規保存領域は空の4グループで開始し、読込では書かず最初の設定保存で現行形式を保存',async()=>{
 const context=vm.createContext({URL,console});for(const file of ['src/common.js','src/routing.js'])vm.runInContext(source(file),context);
 let stored,writes=0;const controller=context.HikikomoriNoteRouting.createController({load:async()=>stored,store:async value=>{stored=plain(value);writes++;},setRules:async()=>{}});
 const state=await controller.getState();assert.equal(writes,0);assert.deepEqual(plain(state.tagGroups),settingsData().tagGroups);assert.equal(state.selectedTagGroupId,'group1');assert.equal(context.HikikomoriNote.settingsKey,'hikikomoriNote.settings.v2');
 await controller.save({enabled:false});assert.equal(writes,1);assert.equal(stored.enabled,false);assert.equal(stored.tagSchemaVersion,2);assert.deepEqual(stored.tagGroups,settingsData().tagGroups);
 const defaults=context.HikikomoriNote.defaultSettings();defaults.tagGroups[0].tags.push('X');assert.equal(context.HikikomoriNote.defaultSettings().tagGroups[0].tags.length,0);
});

test('幅のある記事画面は本文外の固定帰還リンクを1つだけ追加し、幅・余白・モード・離脱で除去',()=>{
 const f=uiFixture('<body><article id="note-article"><div id="note-body"></div></article></body>');
 f.doc.body=f.doc.querySelector('body');const article=f.doc.getElementById('note-article');let left=270;
 article.getBoundingClientRect=()=>({left,width:620,top:-500,height:3000});
 const settings=f.core.readSettings({...groups(),}),url='https://note.com/ruminar/n/n36b92cdcd987?x=1#body';
 const links=()=>f.doc.querySelectorAll('[data-hikikomori-note-owned]');
 f.ui.update(settings,url);assert.equal(links().length,1);assert.equal(links()[0].textContent,'フォロー中のTL');assert.equal(links()[0].href,'https://note.com/following');assert.equal(links()[0].parentElement,f.doc.body);assert.equal(article.children.length,1);
 f.ui.update(settings,url);assert.equal(links().length,1);
 f.win.wide=false;f.ui.update(settings,url);assert.equal(links().length,0);f.win.wide=true;
 left=220;f.ui.update(settings,url);assert.equal(links().length,0);left=270;
 for(const patch of [{enabled:false},{mode:'severe'}]){f.ui.update(settings,url);f.ui.update({...settings,...patch},url);assert.equal(links().length,0);}
 f.ui.update(settings,url);f.ui.update(settings,'https://note.com/ruminar');assert.equal(links().length,0);
 f.ui.update(settings,url);f.ui.stop();assert.equal(links().length,0);
});

test('記事URLでも本文領域が未挿入・非表示の場合や編集画面では固定ボタンを出さない',()=>{
 const f=uiFixture('<body></body>');f.doc.body=f.doc.querySelector('body');const settings=f.core.readSettings({...groups(),});
 f.ui.update(settings,'https://note.com/ruminar/n/n123');assert.equal(f.doc.body.children.length,0);
 const article=f.doc.createElement('article');article.setAttribute('id','note-article');f.doc.body.append(article);
 article.getBoundingClientRect=()=>({left:270,width:0});f.ui.update(settings,'https://note.com/ruminar/n/n123');assert.equal(f.doc.body.children.length,1);
 article.getBoundingClientRect=()=>({left:270,width:620});f.ui.update(settings,'https://note.com/ruminar/n/n123/edit');assert.equal(f.doc.body.children.length,1);
});

const authorHeaderHtml='<div id="author-header"><a href="https://note.com/ruminar"><span data-name="avatar"><img src="https://assets.st-note.com/profile.jpg"></span></a><div><a id="author-name" href="https://note.com/ruminar"></a><div><time></time></div></div></div>';
function authorFixture(){
 const f=uiFixture('<body><article id="note-article">'+authorHeaderHtml+'<div id="note-body"></div></article></body>');
 f.doc.body=f.doc.querySelector('body');f.doc.getElementById('author-name').textContent='るみなー先生';
 f.doc.getElementById('note-article').getBoundingClientRect=()=>({left:270,width:620});
 return f;
}

test('公式の固定作者プロフィールを追加ボタンの下へずらし、後挿入・作者なし・OFF等で復元',()=>{
 const f=authorFixture(),settings=f.core.readSettings(groups()),url='https://note.com/ruminar/n/n123';
 const container=f.doc.createElement('div');container.className='fixed top-24 left-8 max-[1124px]:hidden print:hidden';container.setAttribute('style','padding: 0');
 const profile=f.doc.createElement('div');profile.setAttribute('data-testid','side-creator-profile');profile.setAttribute('aria-hidden','false');
 const follow=f.doc.createElement('button');profile.append(follow);container.append(profile);
 f.ui.update(settings,url);f.doc.body.append(container);f.ui.update(settings,url);
 const marker='data-hikikomori-note-side-profile-offset';assert.equal(container.getAttribute(marker),'author-search');assert.equal(follow.isConnected,true);assert.equal(profile.parentElement,container);assert.equal(container.getAttribute('style'),'padding: 0');
 f.doc.getElementById('author-header').remove();f.ui.update(settings,url);assert.equal(container.getAttribute(marker),'following');
 for(const patch of [{enabled:false},{mode:'severe'}]){f.ui.update({...settings,...patch},url);assert.equal(container.hasAttribute(marker),false);f.ui.update(settings,url);}
 f.win.wide=false;f.ui.update(settings,url);assert.equal(container.hasAttribute(marker),false);f.win.wide=true;
 f.ui.update(settings,url);f.ui.update(settings,'https://note.com/search');assert.equal(container.hasAttribute(marker),false);
 f.ui.update(settings,url);container.remove();f.ui.update(settings,url);assert.equal(container.hasAttribute(marker),false);
 f.doc.body.append(container);f.ui.update(settings,url);f.ui.stop();assert.equal(container.hasAttribute(marker),false);assert.equal(container.getAttribute('style'),'padding: 0');
});

test('公式プロフィールでも本文内や未確認の固定枠は移動しない',()=>{
 const f=authorFixture(),settings=f.core.readSettings(groups()),url='https://note.com/ruminar/n/n123';
 for(const [parent,classes] of [[f.doc.getElementById('note-body'),'fixed top-24 left-8'],[f.doc.body,'fixed top-24 right-8']]){
  const container=f.doc.createElement('div');container.className=classes;const profile=f.doc.createElement('div');profile.setAttribute('data-testid','side-creator-profile');container.append(profile);parent.append(container);
  f.ui.update(settings,url);assert.equal(container.hasAttribute('data-hikikomori-note-side-profile-offset'),false);
 }
});
test('記事の固定作者情報にだけフォロー非表示ルートを付け、後挿入・重度・OFF・離脱・停止に追従',()=>{
 const f=authorFixture(),settings=f.core.readSettings(groups()),url='https://note.com/ruminar/n/n123',marker='data-hikikomori-note-side-profile-follow-hidden';
 const container=f.doc.createElement('div');container.className='fixed top-24 left-8';
 const profile=f.doc.createElement('div');profile.setAttribute('data-testid','side-creator-profile');container.append(profile);
 f.ui.update(settings,url);f.doc.body.append(container);f.ui.update(settings,url);assert.equal(profile.hasAttribute(marker),true);
 const inner=f.doc.createElement('div'),button=f.doc.createElement('button');button.setAttribute('data-name','ToggleButton');button.setAttribute('type','button');button.setAttribute('aria-pressed','false');button.setAttribute('aria-haspopup','dialog');inner.append(button);profile.append(inner);
 assert.equal(profile.hasAttribute(marker),true);assert.equal(button.isConnected,true);
 const headerLink=f.doc.createElement('a');headerLink.href='https://note.com/ruminar';f.doc.getElementById('author-header').append(headerLink);
 const hover=f.doc.createElement('div');hover.setAttribute('data-testid','side-creator-profile');f.doc.body.append(hover);f.ui.update({...settings,mode:'severe'},url);
 assert.equal(profile.hasAttribute(marker),true);assert.equal(hover.hasAttribute(marker),false);assert.equal(headerLink.isConnected,true);
 f.ui.update({...settings,enabled:false},url);assert.equal(profile.hasAttribute(marker),false);
 f.ui.update(settings,'https://note.com/preview/n123');assert.equal(profile.hasAttribute(marker),true);
 f.ui.update(settings,'https://note.com/ruminar');assert.equal(profile.hasAttribute(marker),false);
 f.ui.update(settings,url);container.remove();f.ui.update(settings,url);assert.equal(profile.hasAttribute(marker),false);
 f.doc.body.append(container);f.ui.update(settings,url);f.ui.stop();assert.equal(profile.hasAttribute(marker),false);
 const css=source('src/content.css');assert.ok(css.includes('[data-hikikomori-note-side-profile-follow-hidden] > div > button[data-name="ToggleButton"][type="button"][aria-pressed="false"][aria-haspopup="dialog"]'));
});
test('本文内や未知の配置のユーザー情報にはフォロー非表示ルートを付けない',()=>{
 const f=authorFixture(),settings=f.core.readSettings(groups());
 for(const [parent,classes] of [[f.doc.getElementById('note-body'),'fixed top-24 left-8'],[f.doc.body,'fixed top-24 right-8']]){
   const container=f.doc.createElement('div');container.className=classes;const profile=f.doc.createElement('div');profile.setAttribute('data-testid','side-creator-profile');container.append(profile);parent.append(container);
   f.ui.update(settings,'https://note.com/ruminar/n/n123');assert.equal(profile.hasAttribute('data-hikikomori-note-side-profile-follow-hidden'),false);
 }
});

test('プレビューURLはnoteの正しい記事パスだけを対象にし、通常記事の判定を広げない',()=>{
 const {core}=fixture();
 for(const url of ['https://note.com/preview/n123','https://note.com/preview/n123/?prev_access_key=test-only#body']){
  assert.equal(core.isPreviewArticle(url),true);assert.equal(core.isArticle(url),false);
 }
 for(const url of ['https://other.test/preview/n123','http://note.com/preview/n123','https://note.com/preview','https://note.com/preview/n123/edit','https://note.com/preview/not-an-id','broken'])assert.equal(core.isPreviewArticle(url),false);
});

test('プレビューの作者を本文外のアバターと名前から特定し、動的な挿入・切り替えに対応',()=>{
 const f=authorFixture(),settings=f.core.readSettings(groups()),url='https://note.com/preview/n123?prev_access_key=test-only';
 const author=()=>f.doc.querySelector('[class~="hikikomori-note-article-author"]');
 f.ui.update(settings,url);const first=author();assert.equal(first.href,'https://note.com/ruminar');
 assert.equal(first.textContent,'るみなー先生');assert.equal(f.doc.querySelector('[class="hikikomori-note-article-following"]').href,'https://note.com/following');
 f.ui.update(settings,url);assert.equal(author(),first);
 const header=f.doc.getElementById('author-header');header.remove();f.ui.update(settings,url);assert.equal(author(),null);
 f.doc.getElementById('note-article').prepend(header);
 for(const a of header.querySelectorAll('a[href]'))a.href='https://note.com/other_user';
 f.doc.getElementById('author-name').textContent='別の作者';f.ui.update(settings,'https://note.com/preview/n456');
 assert.equal(author().href,'https://note.com/other_user');assert.equal(author().textContent,'別の作者');
 f.doc.getElementById('note-body').append(header);f.ui.update(settings,url);assert.equal(author(),null);
});

test('プレビューも狭幅・余白不足・OFF・離脱で固定リンクを除去し、不正な作者リンクは使わない',()=>{
 const f=authorFixture(),settings=f.core.readSettings(groups()),url='https://note.com/preview/n123';
 const following=()=>f.doc.querySelector('[class="hikikomori-note-article-following"]');
 const author=()=>f.doc.querySelector('[class~="hikikomori-note-article-author"]');
 for(const patch of [{enabled:false}]){
  f.ui.update(settings,url);assert.ok(author());f.ui.update({...settings,...patch},url);assert.equal(author(),null);assert.equal(following(),null);
 }
 f.win.wide=false;f.ui.update(settings,url);assert.equal(following(),null);f.win.wide=true;
 const article=f.doc.getElementById('note-article');article.getBoundingClientRect=()=>({left:200,width:620});f.ui.update(settings,url);assert.equal(following(),null);
 article.getBoundingClientRect=()=>({left:270,width:620});
 for(const bad of ['https://other.test/ruminar','https://note.com/search','https://note.com/ruminar/n/n999']){
  for(const a of f.doc.getElementById('author-header').querySelectorAll('a[href]'))a.href=bad;
  f.ui.update(settings,url);assert.ok(following());assert.equal(author(),null);
 }
 f.ui.update(settings,'https://note.com/search');assert.equal(following(),null);
 f.ui.update(settings,url);f.ui.stop();assert.equal(following(),null);
});

const logoHeaderHtml='<header data-header-state="navbar"><div><a href="/" target="_self"><svg role="img" aria-label="note"></svg></a></div></header>';
const notificationAvatarHtml='<div id="notifications"><ul><li><a href="https://note.com/example"><button id="notice-avatar" data-name="avatar"><span><img alt="通知の作者"></span></button></a><a href="/other"><button id="notice-other" data-name="avatar" title="公式の説明"><img alt="別の作者"></button></a></li></ul></div>';
test('通知の各作者に名前とID、非表示だけに！を付け、全モード・設定変更・OFFに追従する',()=>{
 const f=uiFixture(notificationAvatarHtml),settings=f.core.readSettings(groups()),url='https://note.com/following';
 for(const mode of ['normal','severe','social']){
  f.ui.update({...settings,mode,authorDisplayRules:[{userId:'EXAMPLE',displayName:'保存名',action:'hide'},{userId:'other',displayName:'',action:'allow'}]},url);
  assert.equal(f.doc.getElementById('notice-avatar').getAttribute('title'),'　！通知の作者（@example）');
  assert.equal(f.doc.getElementById('notice-other').getAttribute('title'),'　別の作者（@other）');
 }
 f.ui.update({...settings,authorDisplayRules:[]},url);
 assert.equal(f.doc.getElementById('notice-avatar').getAttribute('title'),'　通知の作者（@example）');
 assert.equal(f.doc.getElementById('notice-avatar').closest('a').href,'https://note.com/example');
 f.ui.update({...settings,enabled:false},url);
 assert.equal(f.doc.getElementById('notice-avatar').getAttribute('title'),null);
 assert.equal(f.doc.getElementById('notice-other').getAttribute('title'),'公式の説明');
});
test('通知の遅延挿入・作者変更をDOM通知後に反映し、定期同期では再走査しない',()=>{
 const f=uiFixture(''),settings=f.core.readSettings(groups()),url='https://note.com/search';
 f.ui.update(settings,url);
 const panel=f.doc.createElement('div');panel.setAttribute('id','notifications');
 const row=f.doc.createElement('li'),link=f.doc.createElement('a'),button=f.doc.createElement('button'),img=f.doc.createElement('img');
 link.href='https://note.com/example';button.setAttribute('data-name','avatar');img.setAttribute('alt','初期名');
 button.append(img);link.append(button);row.append(link);panel.append(row);f.doc.root.append(panel);
 f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(button.getAttribute('title'),'　初期名（@example）');
 img.setAttribute('alt','更新名');link.href='https://note.com/other';
 f.ui.update(settings,url);assert.equal(button.getAttribute('title'),'　初期名（@example）');
 f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(button.getAttribute('title'),'　更新名（@other）');
 img.setAttribute('alt','');f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(button.getAttribute('title'),'　other（@other）');
 panel.remove();f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(button.getAttribute('title'),null);
 f.doc.root.append(panel);f.ui.invalidatePaidCards();f.ui.update(settings,url);f.ui.stop();assert.equal(button.getAttribute('title'),null);
});
test('通知外・記事URL・外部URLは変更せず、公式側が更新したtitleを停止時に壊さない',()=>{
 const f=uiFixture(notificationAvatarHtml+'<a href="/example"><button id="outside" data-name="avatar"><img alt="通知外"></button></a>'),settings=f.core.readSettings(groups()),url='https://note.com/following';
 const button=f.doc.getElementById('notice-avatar'),link=button.closest('a');
 for(const href of ['https://other.test/example','https://note.com/example/n/n123','https://note.com/search','https://user:pass@note.com/example']){
  link.href=href;f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(button.getAttribute('title'),null);
 }
 assert.equal(f.doc.getElementById('outside').getAttribute('title'),null);
 link.href='https://note.com/example';f.ui.invalidatePaidCards();f.ui.update(settings,url);
 button.setAttribute('title','公式の新しい説明');f.ui.stop();assert.equal(button.getAttribute('title'),'公式の新しい説明');
});

test('狭幅の共通メニューはロゴ左のボタンで開閉し、広幅へ戻すと撤去・再狭幅では閉じる',()=>{
 const f=uiFixture(logoHeaderHtml+sidebarHtml),settings=f.core.readSettings(groups(['AI'])),url='https://note.com/following';
 const aside=f.doc.querySelector('aside');aside.width=0;f.win.wide=false;
 const toggle=()=>f.doc.querySelector('[class="hikikomori-note-mobile-toggle"]');
 const panel=()=>f.doc.querySelector('[class="hikikomori-note-mobile-panel"]');
 f.ui.update(settings,url);assert.ok(toggle());assert.equal(toggle().parentElement.children[0],toggle());assert.equal(panel().hidden,true);
 assert.equal(f.doc.querySelectorAll('[class="hikikomori-note-navigation"]').length,1);assert.equal(aside.children.length,1);
 toggle().fire('click');assert.equal(panel().hidden,false);assert.equal(toggle().getAttribute('aria-expanded'),'true');
 panel().fire('keydown',{key:'Escape'});assert.equal(panel().hidden,true);assert.equal(f.doc.activeElement,toggle());
 toggle().fire('click');aside.width=180;f.win.wide=true;f.ui.update(settings,url);
 assert.equal(toggle(),null);assert.equal(panel(),null);assert.equal(aside.querySelectorAll('[class="hikikomori-note-navigation"]').length,1);
 aside.width=0;f.win.wide=false;f.ui.update(settings,url);assert.equal(panel().hidden,true);
});

test('TL・タグのモバイル検索は公式欄に追従し、入力保持・対象外へのSPA移動で撤去',()=>{
 const f=uiFixture(logoHeaderHtml+sidebarHtml),settings=f.core.readSettings(groups()),url='https://note.com/following';
 f.doc.querySelector('aside').width=0;f.win.wide=false;f.ui.update(settings,url);
 const panel=()=>f.doc.querySelector('[class="hikikomori-note-mobile-panel"]');
 const form=()=>panel().querySelector('form');
 assert.equal(form().getAttribute('action'),'https://note.com/search');assert.equal(form().getAttribute('method'),'get');
 const input=form().querySelector('input[name="q"]');assert.equal(input.value,'');input.value='入力途中';
 f.ui.update(settings,url);assert.equal(form().querySelector('input[name="q"]'),input);assert.equal(input.value,'入力途中');
 assert.equal(form().querySelector('input[name="context"]').value,'note');
 const official=f.doc.createElement('input');official.setAttribute('name','q');official.setAttribute('type','search');
 const wrapper=f.doc.createElement('div');wrapper.append(official);f.doc.querySelector('header').prepend(wrapper);
 f.ui.update(settings,url);assert.equal(form(),null);
 f.win.getComputedStyle=e=>({display:e===wrapper?'none':'block'});f.ui.update(settings,url);assert.ok(form());
 f.win.getComputedStyle=()=>({display:'block'});wrapper.remove();f.ui.update(settings,url);assert.ok(form());
 for(const target of ['https://note.com/tag/AI','https://note.com/hashtag/AI']){
  f.ui.update(settings,target);assert.ok(form());assert.equal(form().querySelector('input[name="q"]').value,'');
  f.doc.querySelector('header').prepend(wrapper);f.ui.update(settings,target);assert.equal(form(),null);
  wrapper.remove();f.ui.update(settings,target);assert.ok(form());
 }
 for(const target of ['https://note.com/search?q=%23AI','https://note.com/topic/challenge']){
  f.ui.update(settings,target);assert.equal(form(),null);assert.ok(panel().querySelector('nav'));
  f.ui.update(settings,url);assert.ok(form());
 }
});

test('モバイルでもグループ操作とタグ追加を既存処理へ送り、SPAでは閉じて新しいタグを示す',async()=>{
 let selected,added;const f=uiFixture(logoHeaderHtml+sidebarHtml,{selectGroup:async id=>{selected=id;},addCurrentTag:async(...args)=>{added=args;}});
 const settings=f.core.readSettings(groups(['AI']));f.doc.querySelector('aside').width=0;f.win.wide=false;
 const url='https://note.com/tag/NewTag';f.ui.update(settings,url);
 const panel=f.doc.querySelector('[class="hikikomori-note-mobile-panel"]');
 f.doc.querySelector('[class="hikikomori-note-mobile-toggle"]').fire('click');
 panel.querySelector('[data-group-id="group2"]').fire('click');await flush();assert.equal(selected,'group2');assert.equal(panel.hidden,false);
 panel.querySelector('[data-tag-add]').fire('click');await flush();assert.deepEqual(plain(added),['group1',0,'end']);
 f.ui.update(settings,'https://note.com/search?q=%23AI&context=user');assert.equal(panel.hidden,true);
 assert.equal(panel.querySelector('ul').querySelector('a').getAttribute('aria-current'),'page');
 assert.equal(panel.querySelector('[data-tag-add]'),null);
 f.doc.querySelector('[class="hikikomori-note-mobile-toggle"]').fire('click');panel.fire('click',{target:panel.querySelector('a')});assert.equal(panel.hidden,true);
});

test('モバイルの追加UIは社会復帰・OFF・対象外・終了・ヘッダー差し替えで除去し、ロゴの歯車を維持',()=>{
 const f=uiFixture(logoHeaderHtml+sidebarHtml),settings=f.core.readSettings({...groups(),noteLogoBrowserBack:true});
 f.doc.querySelector('aside').width=0;f.win.wide=false;const url='https://note.com/search';
 const toggle=()=>f.doc.querySelector('[class="hikikomori-note-mobile-toggle"]');
 for(const patch of [{enabled:false},{mode:'social'}]){
  f.ui.update(settings,url);assert.ok(toggle());f.ui.update({...settings,...patch},url);assert.equal(toggle(),null);
 }
 f.ui.update(settings,url);const gear=f.doc.querySelector('[class="hikikomori-note-header-settings"]');assert.equal(gear.href,'chrome-extension://self/home.html');
 const header=f.doc.querySelector('header'),logo=header.querySelector('a');assert.equal(logo.hasAttribute('data-hikikomori-note-logo-back-unavailable'),true);header.remove();f.ui.update(settings,url);assert.equal(toggle(),null);assert.equal(logo.hasAttribute('data-hikikomori-note-logo-back-unavailable'),false);
 f.doc.root.prepend(header);f.ui.update(settings,url);assert.ok(toggle());
 f.ui.update(settings,'https://note.com/settings/account');assert.equal(toggle(),null);
 f.ui.update(settings,url);f.ui.stop();assert.equal(toggle(),null);assert.equal(f.doc.querySelector('[class="hikikomori-note-mobile-panel"]'),null);assert.equal(logo.hasAttribute('data-hikikomori-note-logo-back-unavailable'),false);assert.equal(header.querySelector('[class="hikikomori-note-header-settings"]'),null);
 const unknown=uiFixture('<header><a href="/"></a></header>'+sidebarHtml);unknown.win.wide=false;unknown.doc.querySelector('aside').width=0;
 unknown.ui.update(unknown.core.readSettings(groups()),url);assert.equal(unknown.doc.querySelector('button'),null);
});

test('設定ONで公式ロゴ横に歯車を追加。重度・左メニューなしでも使え、OFFで撤去',()=>{
 for(const mode of ["normal","severe","social"]){
  const f=uiFixture(logoHeaderHtml+sidebarHtml),settings=f.core.readSettings({...groups(),noteLogoBrowserBack:true,mode});
  f.ui.update(settings,'https://note.com/search');const parent=f.doc.querySelector('header').children[0],gear=parent.children[1];
  assert.equal(gear.getAttribute('aria-label'),'設定画面を表示');assert.equal(gear.href,'chrome-extension://self/home.html');assert.ok(gear.querySelector('svg'));assert.equal(parent.children[0].href,'https://note.com/');
  assert.equal(parent.hasAttribute('data-hikikomori-note-logo-settings-layout'),true);
  const aside=f.doc.querySelector('aside');assert.equal(aside.querySelector('[class="hikikomori-note-navigation-settings"]'),null);
  f.ui.update(settings,'https://note.com/settings');assert.equal(gear.isConnected,true);assert.equal(parent.children.length,2);
  f.ui.update({...settings,noteLogoBrowserBack:false},'https://note.com/settings');assert.equal(gear.isConnected,mode==='social');assert.equal(parent.hasAttribute('data-hikikomori-note-logo-settings-layout'),mode==='social');
  f.ui.update(settings,'https://note.com/settings');f.ui.update({...settings,enabled:false},'https://note.com/settings');assert.equal(parent.children.length,1);
 }
});

test('ダッシュボード・設定の本体と配下では管理ヘッダーロゴを認識し歯車を表示',()=>{
 const logo='<a href="/"><svg role="img" aria-label="note"></svg></a>';
 for(const html of ['<header>'+logo+'</header>','<header><div>'+logo+'</div></header>']){
  for(const url of ['https://note.com/dashboard','https://note.com/dashboard/','https://note.com/dashboard/suggestions','https://note.com/dashboard/sales/report?year=2026','https://note.com/settings','https://note.com/settings/','https://note.com/settings/account','https://note.com/settings/account/notifications/','https://note.com/user_verification','https://note.com/user_verification/?test=1']){
   const f=uiFixture(html),settings=f.core.readSettings({...groups(),noteLogoBrowserBack:true,mode:'severe'});
   const anchor=f.doc.querySelector('a');assert.equal(f.isLogo(anchor,url),true);
   f.ui.update(settings,url);const gear=f.doc.querySelector('[class="hikikomori-note-header-settings"]');assert.ok(gear);assert.equal(gear.href,'chrome-extension://self/home.html');
   f.ui.update(settings,url);assert.equal(f.doc.querySelectorAll('[class="hikikomori-note-header-settings"]').length,1);
   f.ui.update({...settings,noteLogoBrowserBack:false},url);assert.equal(gear.isConnected,false);
   f.ui.update(settings,url);f.ui.update({...settings,enabled:false},url);assert.equal(f.doc.querySelector('[class="hikikomori-note-header-settings"]'),null);
   f.ui.update(settings,url);f.ui.update(settings,'https://note.com/search');assert.equal(f.doc.querySelector('[class="hikikomori-note-header-settings"]'),null);
  }
 }
});

test('管理画面ヘッダーの追加対応は対象パスと公式ロゴだけで、本文・外部・類似パスを除外',()=>{
 const html='<header><a href="/"><svg role="img" aria-label="note"></svg></a></header>';
 for(const url of ['https://other.test/settings/account','https://note.com/dashboarding','https://note.com/settings-other/account','https://note.com/user_verification_other','https://note.com/user_verification/other','https://note.com/login','https://note.com/search']){
  const f=uiFixture(html),settings=f.core.readSettings({...groups(),noteLogoBrowserBack:true});
  assert.equal(f.isLogo(f.doc.querySelector('a'),url),false);f.ui.update(settings,url);assert.equal(f.doc.querySelector('[class="hikikomori-note-header-settings"]'),null);
 }
 for(const content of ['<article>'+html+'</article>',html.replace('aria-label="note"','aria-label="other"'),html.replace('href="/"','href="https://other.test/"')]){
  const f=uiFixture(content);assert.equal(f.isLogo(f.doc.querySelector('a'),'https://note.com/settings/account'),false);
 }
});

test('ロゴ戻り先がない・API未対応なら矢印用属性を付け、履歴・設定・DOM変更で解除',()=>{
 const marker='data-hikikomori-note-logo-back-unavailable';
 for(const [html,url] of [[logoHeaderHtml,'https://note.com/search'],['<header><a href="/"><svg role="img" aria-label="note"></svg></a></header>','https://note.com/settings/account']]){
  const f=uiFixture(html),settings=f.core.readSettings({...groups(),noteLogoBrowserBack:true});const logo=f.doc.querySelector('a');
  f.ui.update(settings,url);assert.equal(logo.hasAttribute(marker),true);
  const gear=f.doc.querySelector('[class="hikikomori-note-header-settings"]');assert.equal(gear.hasAttribute(marker),false);
  f.win.navigation={canGoBack:true,back(){}};f.ui.update(settings,url);assert.equal(logo.hasAttribute(marker),false);
  f.win.navigation.canGoBack=false;f.ui.update(settings,url);assert.equal(logo.hasAttribute(marker),true);
  f.ui.update({...settings,mode:'severe'},url);assert.equal(logo.hasAttribute(marker),true);
  for(const patch of [{enabled:false},{noteLogoBrowserBack:false}]){
   f.ui.update({...settings,...patch},url);assert.equal(logo.hasAttribute(marker),false);f.ui.update(settings,url);
  }
  logo.remove();f.ui.update(settings,url);assert.equal(logo.hasAttribute(marker),false);
  f.doc.querySelector('header').append(logo);f.ui.update(settings,url);assert.equal(logo.hasAttribute(marker),true);
  f.ui.stop();assert.equal(logo.hasAttribute(marker),false);
 }
});

test('記事のTL・作者に設定リンクを追加せず、ロゴ設定ONでも固定位置をずらさない',()=>{
 const f=authorFixture(),settings=f.core.readSettings({...groups(),noteLogoBrowserBack:true}),url='https://note.com/ruminar/n/n123';
 f.ui.update(settings,url);assert.equal(f.doc.querySelector('[class="hikikomori-note-article-settings"]'),null);
 for(const name of ['following','author','author-search'])assert.equal(f.doc.querySelector(`[class="hikikomori-note-article-${name}"]`).hasAttribute('data-hikikomori-note-settings-offset'),false);
 assert.equal(f.doc.querySelectorAll('[data-hikikomori-note-owned]').length,3);
});

test('公式ロゴが差し替われば歯車も付け直し、未確認のロゴ親構造には挿入しない',()=>{
 const f=uiFixture(logoHeaderHtml),settings=f.core.readSettings({...groups(),noteLogoBrowserBack:true});f.ui.update(settings,'https://note.com/search');
 const parent=f.doc.querySelector('header').children[0],logo=parent.children[0],oldGear=parent.children[1];
 logo.remove();const replacement=f.doc.createElement('a');replacement.href='/';const svg=f.doc.createElement('svg');svg.setAttribute('role','img');svg.setAttribute('aria-label','note');replacement.append(svg);parent.append(replacement);
 f.ui.update(settings,'https://note.com/search');assert.equal(oldGear.isConnected,false);assert.equal(parent.children.length,2);assert.equal(parent.children[0],replacement);
 f.ui.stop();assert.equal(parent.children.length,1);assert.equal(parent.hasAttribute('data-hikikomori-note-logo-settings-layout'),false);
 const unknown=uiFixture(logoHeaderHtml);unknown.doc.querySelector('header').children[0].append(unknown.doc.createElement('button'));
 unknown.ui.update(unknown.core.readSettings({...groups(),noteLogoBrowserBack:true}),'https://note.com/search');assert.equal(unknown.doc.querySelector('[class="hikikomori-note-header-settings"]'),null);
});

test('専用ホームの左メニューで設定を開き、#settingsは重度でも設定を直接表示する',async()=>{
 const f=homeFixture();await flush();assert.equal(f.nodes.get('panel-settings').hidden,false);
 f.nodes.get('nav-settings').onclick();assert.equal(f.nodes.get('panel-settings').hidden,false);assert.equal(f.nodes.get('nav-settings').getAttribute('aria-current'),'page');
 for(const mode of ["normal","severe","social"]){
  const direct=homeFixture({hash:'#settings',state:{mode}});await flush();assert.equal(direct.nodes.get('panel-settings').hidden,false);assert.equal(direct.nodes.get('panel-tags').hidden,true);assert.equal(direct.nodes.get('panel-intro').hidden,mode!=="severe");
 }
});

test('ロゴ戻る設定は初期OFF・保存再起動と他タブ同期。失敗時は従来値を維持',async()=>{
 const f=homeFixture();await flush();const input=f.nodes.get('note-logo-browser-back');assert.equal(input.checked,false);
 input.checked=true;input.fire('change');f.nodes.get('settings').fire('submit');await flush();assert.equal(f.state.noteLogoBrowserBack,true);
 f.changed({noteLogoBrowserBack:false});assert.equal(input.checked,false);
 const saved=fixture();await saved.controller.save({noteLogoBrowserBack:true});assert.equal((await saved.restart().getState()).noteLogoBrowserBack,true);
 saved.options.fail=true;await assert.rejects(saved.controller.save({noteLogoBrowserBack:false}));assert.equal(saved.stored.noteLogoBrowserBack,true);
 await assert.rejects(saved.controller.save({confirmNoteLogoClick:true}));
});

test('専用ホームの戻るボタンは自分のページの上。通常・重度・OFFでも設定保存なしに戻る',async()=>{
 for(const state of [{},{mode:'severe'},{enabled:false}]){
  const f=homeFixture({state});await flush();const links=f.nodes.get('page-links');
  assert.equal(links.hidden,false);assert.equal(links.children[0],f.nodes.get('previous-page'));assert.equal(links.children[1],f.nodes.get('profile'));
  assert.equal(f.nodes.get('previous-page').getAttribute('type'),'button');f.nodes.get('previous-page').onclick();
  assert.deepEqual(f.moves,['back']);assert.deepEqual(f.patches,[]);
 }
});

test('専用ホーム用の戻るAPIはオリジン判定なしにhistory.backを1回呼ぶ',()=>{
 let calls=0;const context=vm.createContext({URL,chrome:{runtime:{id:'self'}},history:{back(){calls++;}},navigation:{get canGoBack(){assert.fail('オリジン判定しない');}}});
 for(const file of ['src/common.js','src/platform/browser-api.js'])vm.runInContext(source(file),context);
 context.HikikomoriNotePlatform.goBackUnrestricted();assert.equal(calls,1);
});

test('Navigation APIで同一オリジンへ戻れる場合だけbackし、完了まで成功扱いにしない',async()=>{
 let calls=0,finish;const navigation={canGoBack:true,back(){calls++;return {finished:new Promise(resolve=>{finish=resolve;}),committed:Promise.resolve()};}};
 const context=vm.createContext({URL,chrome:{runtime:{id:'self'}},navigation,history:{back(){assert.fail('history.backは禁止');}}});
 for(const file of ['src/common.js','src/platform/browser-api.js'])vm.runInContext(source(file),context);
 let done=false;const result=context.HikikomoriNotePlatform.goBack().then(value=>{done=true;return value;});assert.equal(calls,1);await flush();assert.equal(done,false);finish();assert.equal(await result,true);
});

test('Navigation APIなし・外部直前履歴・同期例外・完了失敗はfalse。履歴URLを参照しない',async()=>{
 for(const navigation of [undefined,{canGoBack:false,back(){assert.fail('外部へ戻さない');}},{canGoBack:true},{get canGoBack(){throw Error('unsupported');}},{canGoBack:true,back(){throw Error('failed');}},{canGoBack:true,back(){return {committed:Promise.reject(Error('failed')),finished:Promise.reject(Error('failed'))};}}]){
  const context=vm.createContext({URL,chrome:{runtime:{id:'self'}},navigation,history:{back(){assert.fail('history.backは禁止');}}});
  for(const file of ['src/common.js','src/platform/browser-api.js'])vm.runInContext(source(file),context);
  assert.equal(await context.HikikomoriNotePlatform.goBack(),false);
 }
});

test('記事作者の名前・アイコンをTLの下の独立リンクへ表示し、元の欄を保持。更新・削除・復帰に追随',()=>{
 const f=authorFixture(),settings=f.core.readSettings({...groups(),}),url='https://note.com/ruminar/n/n123';
 const author=()=>f.doc.querySelector('[class~="hikikomori-note-article-author"]');
 f.ui.update(settings,url);const link=author();assert.equal(link.href,'https://note.com/ruminar');assert.equal(link.textContent,'るみなー先生');assert.equal(link.querySelector('img').getAttribute('src'),'https://assets.st-note.com/profile.jpg');assert.equal(link.getAttribute('aria-label'),'るみなー先生のクリエーターページ');
 assert.equal(f.doc.body.children[1].textContent,'フォロー中のTL');assert.equal(f.doc.body.children[2],link);assert.equal(f.doc.getElementById('author-header').isConnected,true);
 f.ui.update(settings,url);assert.equal(author(),link);
 f.doc.getElementById('author-name').textContent='新しい表示名';f.ui.update(settings,url);assert.equal(author().textContent,'新しい表示名');
 f.doc.getElementById('author-header').remove();f.ui.update(settings,url);assert.equal(author(),null);assert.equal(f.doc.querySelector('[class="hikikomori-note-article-following"]').isConnected,true);
});

test('作者リンクはURLの作者と一致する記事上部だけ。本文内の同形欄・外部リンクをコピーしない',()=>{
 const f=authorFixture(),settings=f.core.readSettings({...groups(),}),url='https://note.com/ruminar/n/n123';
 const author=()=>f.doc.querySelector('[class~="hikikomori-note-article-author"]');
 const header=f.doc.getElementById('author-header');f.doc.getElementById('note-body').append(header);f.ui.update(settings,url);assert.equal(author(),null);
 header.remove();f.doc.getElementById('note-article').prepend(header);
 f.doc.getElementById('author-name').href='https://other.test/ruminar';f.ui.update(settings,url);assert.equal(author(),null);
 f.doc.getElementById('author-name').href='https://note.com/ruminar';header.querySelector('img').setAttribute('src','https://other.test/image.jpg');f.ui.update(settings,url);assert.equal(author().textContent,'るみなー先生');assert.equal(author().querySelector('img'),null);
 f.ui.update(settings,'https://note.com/other_user/n/n456');assert.equal(author(),null);
});

test('作者固定リンクは狭幅・左余白不足・OFF・SPA離脱・停止で除去する',()=>{
 const f=authorFixture(),settings=f.core.readSettings({...groups(),}),url='https://note.com/ruminar/n/n123';
 const author=()=>f.doc.querySelector('[class~="hikikomori-note-article-author"]');
 for(const patch of [{enabled:false}]){f.ui.update(settings,url);assert.ok(author());f.ui.update({...settings,...patch},url);assert.equal(author(),null);}
 f.ui.update(settings,url);f.win.wide=false;f.ui.update(settings,url);assert.equal(author(),null);f.win.wide=true;
 f.doc.getElementById('note-article').getBoundingClientRect=()=>({left:200,width:620});f.ui.update(settings,url);assert.equal(author(),null);
 f.doc.getElementById('note-article').getBoundingClientRect=()=>({left:270,width:620});f.ui.update(settings,url);assert.ok(author());
 f.ui.update(settings,'https://note.com/search');assert.equal(author(),null);f.ui.update(settings,url);f.ui.stop();assert.equal(author(),null);
});

test('検索URLは検索語・対象・並び順・末尾スラッシュに関わらず専用種別。別パスと外部は対象外',()=>{
 const {core}=fixture();
 for(const url of ['https://note.com/search','https://note.com/search/?q=きのころ&context=note&mode=search#results','https://note.com/search?context=user&q=AI'])assert.equal(core.pageKind(url).type,'search');
 for(const url of ['https://note.com/search/other','https://note.com/searching/child','https://other.test/search?q=AI'])assert.equal(core.pageKind(url),null);
});

test('検索の左メニューだけを差し替え、検索フォーム・結果タブを維持。単一語だけタグ追加、OFFと社会復帰で復帰',()=>{
 const f=uiFixture(sidebarHtml+'<form id="search-form"><input></form><nav id="search-tabs"><a href="/search?context=user"></a></nav>'),settings=f.core.readSettings({...groups(),...groups(['AI'])});
 const aside=f.doc.querySelector('aside'),original=aside.children[0],form=f.doc.getElementById('search-form'),tabs=f.doc.getElementById('search-tabs'),article=f.doc.querySelector('article');
 for(const url of ['https://note.com/search','https://note.com/search?q=きのころ&context=note&mode=search']){
  f.ui.update(settings,url);assert.equal(aside.children.length,2);assert.equal(original.hasAttribute('data-hikikomori-note-menu-hidden'),true);
  const links=aside.children[0].querySelectorAll('a');assert.equal(links[0].textContent,'フォロー中のTL');assert.equal(links[1].href,'https://note.com/search?q=%23AI&context=note&mode=search&sort=new');
  assert.equal(Boolean(aside.querySelector('[data-tag-add]')),url.includes('q='));assert.equal(form.isConnected,true);assert.equal(tabs.isConnected,true);assert.equal(article.isConnected,true);
  assert.equal(tabs.hasAttribute('data-hikikomori-note-menu-hidden'),false);
  for(const patch of [{enabled:false},{mode:'social'}]){f.ui.update({...settings,...patch},url);assert.equal(aside.children.length,1);assert.equal(original.hasAttribute('data-hikikomori-note-menu-hidden'),false);}
 }
 f.ui.update(settings,'https://note.com/search');f.ui.update(settings,'https://note.com/settings');assert.equal(aside.children.length,1);
 const unknown=uiFixture('<aside class="sticky w-[11.375rem]"><nav></nav></aside>');unknown.ui.update(settings,'https://note.com/search');assert.equal(unknown.doc.querySelector('aside').children.length,1);
});
test('実DOM境界に一致するasideだけ差し替え、モード/OFF/記事遷移で公式UIを復帰',()=>{
 const f=uiFixture(sidebarHtml),settings=f.core.readSettings({...groups(),...groups(['A'])});const aside=f.doc.querySelector('aside'),original=aside.children[0],article=f.doc.querySelector('article');
 f.ui.update(settings,'https://note.com/tag/A?mode=new');assert.equal(original.hasAttribute('data-hikikomori-note-menu-hidden'),true);assert.equal(aside.children.length,2);
 assert.equal(aside.children[0].querySelector('[aria-current="page"]').textContent,'# A');
 f.ui.update(settings,'https://note.com/tag/A');assert.equal(aside.children.length,2);
 f.ui.update({...settings,mode:'social'},'https://note.com/tag/A');assert.equal(aside.children.length,1);assert.equal(original.hasAttribute('data-hikikomori-note-menu-hidden'),false);
 f.ui.update(settings,'https://note.com/following');assert.equal(aside.children[0].querySelector('[aria-current="page"]').textContent,'フォロー中のTL');
 f.ui.update({...settings,enabled:false},'https://note.com/following');assert.equal(aside.children.length,1);
 f.ui.update(settings,'https://note.com/tag/A');f.ui.update(settings,'https://note.com/user/n/id');assert.equal(aside.children.length,1);assert.equal(article.parentElement.tagName,'MAIN');
});
test('DOM再生成後の公式メニューも処理し、構造不一致なら推測で非表示にしない',()=>{
 const f=uiFixture(sidebarHtml),settings=f.core.readSettings({...groups(),});const aside=f.doc.querySelector('aside');
 f.ui.update(settings,'https://note.com/tag/A');const later=f.doc.createElement('div');aside.append(later);f.ui.update(settings,'https://note.com/tag/A');assert.equal(later.hasAttribute('data-hikikomori-note-menu-hidden'),true);
 aside.className='changed';f.ui.update(settings,'https://note.com/tag/A');assert.equal(later.hasAttribute('data-hikikomori-note-menu-hidden'),false);assert.equal(aside.children.length,2);
});
test('プロフィール情報の先頭に幅を問わず追加し、非表示領域やモードではTLを解除',()=>{
 const f=uiFixture('<aside class="w-full lg:w-96"><div id="official-profile"><button data-name="avatar"></button><h1></h1><a href="/ruminar/followings"></a></div></aside>'),settings=f.core.readSettings({...groups()});const aside=f.doc.querySelector('aside'),official=f.doc.getElementById('official-profile');
 const navigation=()=>f.doc.querySelector('[class~="hikikomori-note-profile-navigation"]');
 for(const page of ['all','all','followings','followers','']){f.ui.update(settings,`https://note.com/ruminar/${page}`);assert.equal(navigation().textContent,'フォロー中のTL');assert.equal(navigation().querySelector('a').href,'https://note.com/following');assert.equal(aside.children.length,1);assert.equal(official.children[0].className,'hikikomori-note-profile-controls');}
 f.win.wide=false;f.ui.update(settings,'https://note.com/ruminar');assert.ok(navigation());
 aside.width=0;f.ui.update(settings,'https://note.com/ruminar');assert.equal(navigation(),null);aside.width=180;
 f.win.wide=true;f.ui.update(settings,'https://note.com/ruminar');f.ui.update({...settings,mode:'severe'},'https://note.com/ruminar');assert.equal(navigation(),null);
 f.ui.update(settings,'https://note.com/ruminar/n/article');assert.equal(f.doc.querySelector('[class="hikikomori-note-profile-controls"]'),null);assert.equal(aside.children.length,1);
});

test('タグ・プロフィール判定は予約パスや記事・外部URL・壊れたエンコードを除外',()=>{
 const {core}=fixture();
 for(const url of ['https://note.com/settings','https://note.com/dashboard','https://note.com/ruminar/n/id','https://other.test/ruminar','https://note.com/tag/%xx'])assert.equal(core.pageKind(url),null);
 assert.equal(core.pageKind('https://note.com/hashtag/AI?mode=new').tag,'AI');assert.equal(core.pageKind('https://note.com/ruminar/likes').type,'profile');
 for(const user of ['ruminar','other_user'])for(const page of ['followings','followers'])assert.equal(core.pageKind(`https://note.com/${user}/${page}?page=2`).user,user);
});
test('タグの確認済み関連商品sectionだけを隠し、サイドバーなしでもOFF・モード・離脱で復帰',()=>{
 const f=uiFixture('<section id="product"><h2 class="sr-only"></h2><div data-aicn-thing-card="true"></div></section><section id="other"><h2></h2></section><article></article>');
 const product=f.doc.getElementById('product'),other=f.doc.getElementById('other');product.querySelector('h2').textContent='関連商品';other.querySelector('h2').textContent='関連キーワード';
 const settings=f.core.readSettings({...groups(),}),marker='data-hikikomori-note-product-hidden';
 f.ui.update(settings,'https://note.com/tag/ComfyUI?mode=new');assert.equal(product.hasAttribute(marker),true);assert.equal(other.hasAttribute(marker),false);
 for(const override of [{enabled:false},{mode:'severe'}]){f.ui.update({...settings,...override},'https://note.com/tag/ComfyUI');assert.equal(product.hasAttribute(marker),false);f.ui.update(settings,'https://note.com/tag/ComfyUI');assert.equal(product.hasAttribute(marker),true);}
 f.ui.update(settings,'https://note.com/ruminar/n/article');assert.equal(product.hasAttribute(marker),false);
 f.ui.update(settings,'https://note.com/hashtag/ComfyUI');f.ui.stop();assert.equal(product.hasAttribute(marker),false);
});
test('後挿入の商品枠に追随し、見出し・構造が違う枠や記事本文を隠さない',()=>{
 const f=uiFixture('<section id="region"><h2 class="sr-only"></h2></section>'),settings=f.core.readSettings({...groups(),}),section=f.doc.getElementById('region'),marker='data-hikikomori-note-product-hidden';
 section.querySelector('h2').textContent='関連商品';f.ui.update(settings,'https://note.com/tag/A');assert.equal(section.hasAttribute(marker),false);
 const card=f.doc.createElement('div');card.setAttribute('data-testid','aicn-thing-card');section.append(card);
 f.ui.update(settings,'https://note.com/tag/A');assert.equal(section.hasAttribute(marker),true);
 section.querySelector('h2').textContent='記事';f.ui.update(settings,'https://note.com/tag/A');assert.equal(section.hasAttribute(marker),false);
 section.querySelector('h2').textContent='関連商品';section.append(f.doc.createElement('article'));f.ui.update(settings,'https://note.com/tag/A');assert.equal(section.hasAttribute(marker),false);
});

test('記事おすすめ設定は既定で表示。型検証・再起動・OFF・タグ操作でも保存値を維持',async()=>{
 const f=fixture({...groups(['A'])});
 assert.equal((await f.controller.getState()).hideArticleRecommendations,false);
 await assert.rejects(f.controller.save({hideArticleRecommendations:'true'}));assert.equal(f.writes,0);
 await f.controller.save({hideArticleRecommendations:true});
 await f.controller.tag({groupId:'group1',type:'ADD_TAG',tag:'B'});
 await f.controller.save({mode:'severe',enabled:false});
 assert.equal((await f.restart().getState()).hideArticleRecommendations,true);assert.deepEqual(f.stored.tagGroups[0].tags,['A','B']);assert.equal(f.rules.length,0);
});

test('記事おすすめ設定の保存失敗は確定せず、設定UIの未保存値を保って再試行できる',async()=>{
 const f=homeFixture({saveError:true});await flush();const n=f.nodes;
 const checkbox=n.get('hide-article-recommendations');assert.equal(checkbox.checked,false);
 checkbox.checked=true;checkbox.fire('change');n.get('settings').fire('submit');await flush();
 assert.notEqual(f.state.hideArticleRecommendations,true);assert.equal(checkbox.checked,true);assert.match(n.get('status').textContent,/save failed/);
 f.options.saveError=false;n.get('settings').fire('submit');await flush();
 assert.equal(f.state.hideArticleRecommendations,true);assert.deepEqual(f.patches,[{hideArticleRecommendations:true},{hideArticleRecommendations:true}]);
});

test('別タブの記事おすすめ設定を同期し、モードでも表示。未保存入力は部分保存する',async()=>{
 const f=homeFixture({state:{mode:'severe'}});await flush();const n=f.nodes,checkbox=n.get('hide-article-recommendations');
 assert.equal(checkbox.disabled,false);f.changed({hideArticleRecommendations:true});assert.equal(checkbox.checked,true);
 checkbox.checked=false;checkbox.fire('change');f.changed({noteUserId:'remote_user',hideArticleRecommendations:true});
 assert.equal(checkbox.checked,false);n.get('settings').fire('submit');await flush();
 assert.deepEqual(f.patches,[{hideArticleRecommendations:false}]);assert.equal(f.state.noteUserId,'remote_user');assert.equal(f.state.mode,'severe');
});

const recommendationHtml='<div class="pt-6 px-4 md:px-0"><div><h2></h2></div><aside aria-label="記事"></aside></div>';
const articleUrl='https://note.com/ruminar/n/n36b92cdcd987';
const recommendationMarker='data-hikikomori-note-recommendations-hidden';
const notesBannerHtml='<div class="hidden md:block"><div class="flex flex-nowrap gap-2 overflow-x-auto md:flex-wrap md:gap-4 mx-2 md:mx-0"><div class="relative flex w-60 min-w-60 flex-1 items-stretch md:w-full md:min-w-0"><img alt="月額サブスクつくるなら noteメンバーシップ"><a class="absolute inset-0" aria-label="月額サブスクつくるなら noteメンバーシップ" title="月額サブスクつくるなら noteメンバーシップ" href="https://note.com/lp/membership/start?sub_rt=notelist_banner"></a></div></div></div>';
const notesSuggestionHtml='<div class="flex flex-col gap-4"><div class="border-border-default border-b bg-background-primary md:hidden"><details><summary id="notes-mobile-heading"></summary><div><article><a href="https://note.com/monetization-guide"></a></article></div></details></div><section class="hidden rounded-lg bg-surface-normal p-6 md:block"><h2 id="notes-desktop-heading"></h2><div><article><a href="https://note.com/monetization-guide"></a></article></div></section></div>';
const notesMarker='data-hikikomori-note-notes-promotions';
function notesPromotionsFixture(content=notesBannerHtml+notesSuggestionHtml){
 const f=uiFixture('<main><div id="notes-promotions" class="flex flex-col gap-4">'+content+'</div><div id="actual-posts"></div></main>');
 for(const id of ['notes-mobile-heading','notes-desktop-heading'])if(f.doc.getElementById(id))f.doc.getElementById(id).textContent='あなたへの提案';return f;
}
test('おすすめ設定でnotesの運営バナーとPC/スマホ提案を対象にし、解除・OFF・他画面で復元',()=>{
 for(const mode of ["normal","severe","social"]){
   const f=notesPromotionsFixture(),root=f.doc.getElementById('notes-promotions'),settings=f.core.readSettings({...groups(),mode,hideArticleRecommendations:true,hidePaidArticles:false});
   f.ui.update({...settings,hideArticleRecommendations:false},'https://note.com/notes');assert.equal(root.hasAttribute(notesMarker),false);
   for(const url of ['https://note.com/notes','https://note.com/notes/?status=draft']){f.ui.update(settings,url);assert.equal(root.hasAttribute(notesMarker),true);}
   assert.equal(f.doc.getElementById('actual-posts').hasAttribute(notesMarker),false);
   for(const url of ['https://note.com/notes/purchased','https://note.com/notes/edit','https://note.com/search','https://evil.test/notes']){f.ui.update(settings,url);assert.equal(root.hasAttribute(notesMarker),false);}
   f.ui.update(settings,'https://note.com/notes');f.ui.update({...settings,enabled:false},'https://note.com/notes');assert.equal(root.hasAttribute(notesMarker),false);
   f.ui.update(settings,'https://note.com/notes');f.ui.stop();assert.equal(root.hasAttribute(notesMarker),false);
 }
 const css=source('src/content.css');assert.ok(css.includes('[data-hikikomori-note-notes-promotions] > div[class~="hidden"][class~="md:block"]'));assert.ok(css.includes('[class~="md:hidden"]'));assert.ok(css.includes('> section[class~="hidden"][class~="rounded-lg"][class~="bg-surface-normal"][class~="p-6"][class~="md:block"]'));
});
test('運営バナーの内容変更と提案の後挿入に親ルートで対応し、ルート撤去時は解除',()=>{
 const f=notesPromotionsFixture(notesBannerHtml),root=f.doc.getElementById('notes-promotions'),settings=f.core.readSettings({...groups(),hideArticleRecommendations:true});
 f.ui.update(settings,'https://note.com/notes');assert.equal(root.hasAttribute(notesMarker),true);
 root.querySelector('img').setAttribute('alt','記事ネタ、見つかる！');root.querySelector('a').href='https://note.com/notemag/n/n123';
 const group=documentFromHtml(notesSuggestionHtml).root.children[0];for(const h of group.querySelectorAll('summary,h2'))h.textContent='あなたへの提案';root.append(group);
 assert.equal(root.hasAttribute(notesMarker),true);f.ui.invalidatePaidCards();f.ui.update(settings,'https://note.com/notes');assert.equal(root.hasAttribute(notesMarker),true);
 root.remove();f.ui.invalidatePaidCards();f.ui.update(settings,'https://note.com/notes');assert.equal(root.hasAttribute(notesMarker),false);
});
test('notesの追加ラッパーと新しいヘルプリンクでもPC・スマホ提案を検出する',()=>{
 const help='https://www.help-note.com/hc/ja/articles/61862132738969--about';
 const html=notesSuggestionHtml.replace('gap-4">','gap-4"><div>').replaceAll('https://note.com/monetization-guide',help)+'</div>';
 const url='https://note.com/notes';
 for(const headingId of ['notes-mobile-heading','notes-desktop-heading']){
  const f=notesPromotionsFixture(html),root=f.doc.getElementById('notes-promotions');
  const heading=f.doc.getElementById(headingId),other=root.querySelectorAll('summary,h2').find(item=>item!==heading);
  other.textContent='別の見出し';
  const settings=f.core.readSettings({...groups(),hideArticleRecommendations:true});
  f.ui.update(settings,'https://note.com/dashboard');
  assert.equal(root.hasAttribute(notesMarker),false);
  f.ui.update(settings,url);
  assert.equal(root.hasAttribute(notesMarker),true);
  assert.equal(f.doc.getElementById('actual-posts').hasAttribute(notesMarker),false);
  for(const link of root.querySelectorAll('a[href]'))link.href=help.replace('www.help-note.com','example.com');
  f.ui.invalidatePaidCards();f.ui.update(settings,url);
  assert.equal(root.hasAttribute(notesMarker),false);
 }
 assert.match(source('src/content.css'),/> div\.flex\.flex-col\.gap-4 > div > :is\(div[^\n]+section[^\n]+:has\(a:is\([^\n]+61862132738969/);
});
test('未知のバナー・本文・通常の記事一覧は投稿一覧の運営案内として隠さない',()=>{
 for(const kind of ['external','missing-label','unknown-layout','body']){
   const f=notesPromotionsFixture(notesBannerHtml),root=f.doc.getElementById('notes-promotions');
   if(kind==='external')root.querySelector('a').href='https://evil.test/promo';
   if(kind==='missing-label')root.querySelector('a').removeAttribute('aria-label');
   if(kind==='unknown-layout')root.children[0].className='unrelated';
   if(kind==='body'){const article=f.doc.createElement('article');f.doc.root.append(article);article.append(root);}
   f.ui.update(f.core.readSettings({...groups(),hideArticleRecommendations:true}),'https://note.com/notes');assert.equal(root.hasAttribute(notesMarker),false,kind);
 }
});

test('有料記事設定は既定OFF。型検証・保存・再起動と他設定の維持',async()=>{
 const f=fixture();assert.equal((await f.controller.getState()).hidePaidArticles,false);
 await assert.rejects(f.controller.save({hidePaidArticles:'true'}));assert.equal(f.writes,0);
 await f.controller.save({hidePaidArticles:true});await f.controller.save({mode:'severe',enabled:false});
 assert.equal((await f.restart().getState()).hidePaidArticles,true);
 f.options.fail=true;await assert.rejects(f.controller.save({hidePaidArticles:false}));assert.equal(f.stored.hidePaidArticles,true);
});

test('有料記事設定UIは未保存値を維持し、保存成功後に同期、失敗時には確定しない',async()=>{
 const f=homeFixture({saveError:true});await flush();const n=f.nodes,checkbox=n.get('hide-paid-articles');
 assert.equal(checkbox.checked,false);checkbox.checked=true;checkbox.fire('change');n.get('settings').fire('submit');await flush();
 assert.equal(f.state.hidePaidArticles,false);assert.equal(checkbox.checked,true);
 f.options.saveError=false;n.get('settings').fire('submit');await flush();assert.equal(f.state.hidePaidArticles,true);
 f.changed({hidePaidArticles:false});assert.equal(checkbox.checked,false);
});

const paidCardHtml='<div class="grid-rows-subgrid"><div class="flex"><a class="absolute inset-0" aria-label="記事" title="記事" href="https://note.com/ai_urawaza_lab/n/n1cefb1215779"></a><div><h3></h3><div><div><span class="text-text-success text-sm"></span></div></div></div></div></div>';
const paidMarker='data-hikikomori-note-paid-hidden';

test('通常検索の全結果が有料ならカードを折り畳む前に検索を中止する',()=>{
 const row='<div><div class="mb-0 w-full min-w-0 border-b-0 pb-0"><div class="contents">'+paidCardHtml+'</div></div></div>';
 const html='<main id="main-content"><div id="tab-host"><a id="search-article-tab" data-id="NavigationItem" aria-current="page" href="/search?context=note&q=sample"></a></div><div><div aria-label="検索結果の並び順"><button id="search-active-sort" data-key="hot" aria-pressed="true"></button></div></div><div id="search-article-grid" class="grid grid-cols-1">'+row+row+
  '<div class="col-span-full"><div data-testid="infinite-scroll-trigger"></div></div></div></main>';
 const url='https://note.com/search?context=note&q=sample&sort=hot';
 for(const variant of ['paid','late','mixed','allowed','unknown','disabled','other-tab','old-query','old-sort']){
  const calls=[];
  const f=uiFixture(html,{stopPaidSearch:requested=>{calls.push(requested);return true;}});
  const grid=f.doc.getElementById('search-article-grid'), slots=grid.children.slice(0,2);
  for(const slot of slots)slot.querySelector('span').textContent='¥200';
  const paidSlots=slots;
  if(variant==='mixed')paidSlots[1].querySelector('span').remove();
  if(variant==='unknown')grid.append(f.doc.createElement('aside'));
  if(variant==='old-query')f.doc.getElementById('search-article-tab').href='/search?context=note&q=old';
  if(variant==='old-sort')f.doc.getElementById('search-active-sort').setAttribute('data-key','new');
  const settings=f.core.readSettings({...groups(),noteUserId:'me',hidePaidArticles:variant!=='disabled'});
  if(variant==='allowed')settings.authorDisplayRules=[{userId:'ai_urawaza_lab',displayName:'作者',action:'allow'}];
  if(variant==='allowed')for(const slot of paidSlots){
   const author=f.doc.createElement('a');author.setAttribute('data-name','avatar');author.href='https://note.com/ai_urawaza_lab';
   slot.querySelector('h3').parentElement.append(author);
  }
  if(variant==='late'){
   for(const slot of paidSlots)slot.remove();
   f.ui.update(settings,url);assert.deepEqual(calls,[]);
   grid.prepend(paidSlots[0]);grid.prepend(paidSlots[1]);f.ui.invalidatePaidCards();
  }
  const target=variant==='other-tab'?url.replace('context=note','context=magazine'):url;
  f.ui.update(settings,target);f.ui.update(settings,target);
  if(variant==='paid'||variant==='late'){
   assert.deepEqual(calls,[url]);
   assert.equal(f.doc.querySelector('['+paidMarker+']'),null);
  }else{
   assert.deepEqual(calls,[],variant);
   if(variant==='mixed')assert.equal(paidSlots[0].hasAttribute(paidMarker),true);
   if(variant==='mixed')assert.equal(paidSlots[1].hasAttribute(paidMarker),false);
  }
 }
});

test('有料非表示で特集のメンバーシップ一覧を隠し、混在時は該当カードだけを隠す',()=>{
 const url='https://note.com/topic/kanshasai_2026';
 const card=(id,href,price='')=>`<div id="${id}"><div><a class="absolute inset-0" href="${href}"></a><h3>カード</h3>${price}</div></div>`;
 const group=(id,cards)=>`<div id="${id}" class="group/inline-list relative"><div class="flex overflow-x-auto overflow-y-hidden">${cards}</div><button type="button">右へ</button></div>`;
 const all=group('memberships',card('one','https://note.com/creator/membership/join')+card('two','https://kensuu.com/membership/join','<span id="monthly-price" class="text-text-success"><span></span><span></span></span>'));
 const mixed=group('mixed',card('member','https://note.com/creator/membership/join')+card('free','https://note.com/creator/n/n123')+card('foreign','https://other.test/membership/join','<span id="single-price" class="text-text-success"></span>'));
 const body=group('article-carousel',card('body-card','https://note.com/creator/membership/join'));
 const f=uiFixture(`<main>${all}${mixed}<div id="note-body">${body}</div><div data-hikikomori-note-owned>${group('owned-carousel',card('owned-card','https://note.com/creator/membership/join'))}</div></main>`);
 const monthly=f.doc.getElementById('monthly-price');
 monthly.children[0].textContent='¥';monthly.children[1].textContent='500〜';
 const unit=f.doc.createElement('span');unit.textContent=' / 月';monthly.append(unit);
 f.doc.getElementById('single-price').textContent='¥500';
 const hidden=id=>f.doc.getElementById(id).hasAttribute(paidMarker);
 const settings=f.core.readSettings({...groups(),hidePaidArticles:true,hideArticleRecommendations:false});
 const expectVisible=()=>{for(const id of ['memberships','member'])assert.equal(hidden(id),false,id);};
 for(const mode of ['normal','normal-double','social','severe']){
  f.ui.update({...settings,mode},url);
  for(const id of ['memberships','member'])assert.equal(hidden(id),true,id);
  for(const id of ['one','two','mixed','free','foreign','article-carousel','owned-carousel'])assert.equal(hidden(id),false,id);
 }
 for(const variant of [{enabled:false},{hidePaidArticles:false}]){
  f.ui.update({...settings,...variant},url);expectVisible();
  f.ui.update(settings,url);
 }
 for(const target of ['https://note.com/creator','https://note.com/creator/membership','https://note.com/creator/membership/join','https://note.com/search?context=circle&q=AI','https://note.com/notes/purchased']){
  f.ui.update(settings,target);expectVisible();
  f.ui.update(settings,url);
 }
 const delayed=f.doc.getElementById('memberships').children[0];
 delayed.append(f.doc.getElementById('free'));
 f.ui.invalidatePaidCards();
 f.ui.update(settings,url);
 assert.equal(hidden('memberships'),false);assert.equal(hidden('one'),true);assert.equal(hidden('two'),true);assert.equal(hidden('free'),false);
 f.ui.stop();
 for(const id of ['one','two','member'])assert.equal(hidden(id),false,id);
});
function paidFixture(){const f=uiFixture(paidCardHtml);f.doc.querySelector('span').textContent='¥300';return f;}

function discountedZeroFixture(){
 const f=paidFixture(),price=f.doc.querySelector('span'),holder=price.parentElement,row=holder.parentElement;
 holder.className='flex items-center gap-1 text-text-success';row.className='mt-2 flex items-center gap-2 text-sm empty:hidden';
 const currency=f.doc.createElement('span'),amount=f.doc.createElement('span'),badge=f.doc.createElement('span');
 currency.textContent='¥';amount.textContent='0〜';price.replaceChildren(currency,amount);
 badge.className='inline-flex bg-surface-offer rounded-full';badge.textContent='割引あり';row.append(badge);
 const author=f.doc.createElement('a');author.setAttribute('data-name','avatar');author.href='https://note.com/ai_urawaza_lab';row.parentElement.append(author);
 return {...f,price,amount,row,badge,card:f.doc.root.children[0]};
}
test('条件付き無料の¥0〜＋割引ありを各モードで隠し、許可作者・設定OFF・購入済み・停止は維持',()=>{
 for(const mode of ['normal','severe','social']){
  const f=discountedZeroFixture(),settings=f.core.readSettings({...groups(),mode,hidePaidArticles:true,noteUserId:'viewer'}),url='https://note.com/search?q=test';
  for(const suffix of ['〜','～','~']){
   f.amount.textContent='0'+suffix;f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(f.card.hasAttribute(paidMarker),true);
  }
  f.ui.update({...settings,authorDisplayRules:[{userId:'ai_urawaza_lab',displayName:'',action:'allow'}]},url);assert.equal(f.card.hasAttribute(paidMarker),false);
  f.ui.update(settings,url);assert.equal(f.card.hasAttribute(paidMarker),true);
  for(const patch of [{enabled:false},{hidePaidArticles:false}]){f.ui.update({...settings,...patch},url);assert.equal(f.card.hasAttribute(paidMarker),false);f.ui.update(settings,url);}
  f.ui.update(settings,'https://note.com/notes/purchased');assert.equal(f.card.hasAttribute(paidMarker),false);
  f.ui.update(settings,url);f.ui.stop();assert.equal(f.card.hasAttribute(paidMarker),false);
 }
});
test('0円だけ・別行の割引・不明バッジ・本文内は隠さず、後挿入と価格変更を再判定する',()=>{
 const f=discountedZeroFixture(),settings=f.core.readSettings({...groups(),hidePaidArticles:true}),url='https://note.com/following';
 const hidden=()=>f.card.hasAttribute(paidMarker),refresh=()=>{f.ui.invalidatePaidCards();f.ui.update(settings,url);};
 f.badge.remove();refresh();assert.equal(hidden(),false);f.row.append(f.badge);refresh();assert.equal(hidden(),true);
 f.amount.textContent='0';refresh();assert.equal(hidden(),false);f.amount.textContent='0〜';
 f.badge.textContent='割引についての説明';refresh();assert.equal(hidden(),false);f.badge.textContent='割引あり';
 f.badge.className='rounded-full';refresh();assert.equal(hidden(),false);f.badge.className='bg-surface-offer rounded-full';
 f.card.append(f.badge);refresh();assert.equal(hidden(),false);f.row.append(f.badge);refresh();assert.equal(hidden(),true);
 const article=f.doc.createElement('article');f.doc.root.append(article);article.append(f.card);refresh();assert.equal(hidden(),false);
});

test('価格付き記事カードを両モードで隠し、OFF・購入済み一覧へのSPA遷移・停止で復元',()=>{
 for(const mode of ["normal","severe","social"]){
  const f=paidFixture(),card=f.doc.root.children[0],settings=f.core.readSettings({...groups(),mode,hidePaidArticles:true});
  f.ui.update({...settings,hidePaidArticles:false},'https://note.com/search?q=AI');assert.equal(card.hasAttribute(paidMarker),false);
  f.ui.update(settings,'https://note.com/search?q=AI');assert.equal(card.hasAttribute(paidMarker),true);
  for(const url of ['https://note.com/notes/purchased','https://note.com/notes/purchased?mode=new','https://note.com/notes/purchased/']){
   f.ui.update(settings,url);assert.equal(card.hasAttribute(paidMarker),false);
  }
  f.ui.update(settings,'https://note.com/following');assert.equal(card.hasAttribute(paidMarker),true);
  f.ui.update({...settings,enabled:false},'https://note.com/following');assert.equal(card.hasAttribute(paidMarker),false);
  f.ui.update(settings,'https://note.com/ruminar');assert.equal(card.hasAttribute(paidMarker),true);
  f.ui.stop();assert.equal(card.hasAttribute(paidMarker),false);
 }
});

const membershipLockPath='M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2Zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2Zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2Z';
function membershipFixture(){
 const f=paidFixture();f.doc.querySelector('span').remove();
 const svg=f.doc.createElement('svg'),path=f.doc.createElement('path');path.setAttribute('d',membershipLockPath);svg.append(path);f.doc.querySelector('h3').append(svg);
 return {f,svg,path,card:f.doc.root.children[0]};
}
test('価格のない鍵付きメンバーシップ記事も両モードで余白ごと隠し、購入済み・OFF・設定解除で復元',()=>{
 for(const mode of ["normal","severe","social"]){
  const {f,card}=membershipFixture(),settings=f.core.readSettings({...groups(),hidePaidArticles:true,mode});
  const wrapper=f.doc.createElement('div');wrapper.className='contents';card.remove();wrapper.append(card);f.doc.root.append(wrapper);
  const url='https://note.com/search?q=%23ComfyUI&context=note&mode=search&sort=new';
  f.ui.update({...settings,hidePaidArticles:false},url);assert.equal(wrapper.hasAttribute(paidMarker),false);
  f.ui.update(settings,url);assert.equal(wrapper.hasAttribute(paidMarker),true);assert.equal(card.hasAttribute(paidMarker),false);
  f.ui.update(settings,'https://note.com/notes/purchased?mode=new');assert.equal(wrapper.hasAttribute(paidMarker),false);
  f.ui.update(settings,url);f.ui.update({...settings,enabled:false},url);assert.equal(wrapper.hasAttribute(paidMarker),false);
  f.ui.update(settings,url);f.ui.stop();assert.equal(wrapper.hasAttribute(paidMarker),false);
 }
});
test('価格なしの検索結果は新しい公式鍵を認識し、割引バッジ単独では隠さない',()=>{
 const f=discountedZeroFixture(),url='https://note.com/search?q=ChatGPT&context=note&mode=search';
 f.price.parentElement.remove();
 const svg=f.doc.createElement('svg'),path=f.doc.createElement('path');
 path.setAttribute('d','M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2m-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2m3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1s3.1 1.39 3.1 3.1z');
 svg.append(path);
 const settings=f.core.readSettings({...groups(),noteUserId:'ruminar',hidePaidArticles:true});
 const refresh=value=>{f.ui.invalidatePaidCards();f.ui.update(value,url);};
 refresh(settings);
 assert.equal(f.card.hasAttribute(paidMarker),false);
 f.doc.querySelector('h3').append(svg);refresh(settings);
 assert.equal(f.card.hasAttribute(paidMarker),true);
 refresh({...settings,authorDisplayRules:[{userId:'ai_urawaza_lab',displayName:'作者',action:'allow'}]});
 assert.equal(f.card.hasAttribute(paidMarker),false);
 refresh(settings);assert.equal(f.card.hasAttribute(paidMarker),true);
 refresh({...settings,hidePaidArticles:false});assert.equal(f.card.hasAttribute(paidMarker),false);
});
test('鍵の後挿入・除去を再評価し、タイトル以外の鍵・絵文字・未知のアイコンは隠さない',()=>{
 const {f,svg,path,card}=membershipFixture(),settings=f.core.readSettings({...groups(),hidePaidArticles:true}),url='https://note.com/search';
 svg.remove();f.ui.update(settings,url);assert.equal(card.hasAttribute(paidMarker),false);
 f.doc.querySelector('h3').append(svg);f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(card.hasAttribute(paidMarker),true);
 svg.remove();card.append(svg);f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(card.hasAttribute(paidMarker),false);
 f.doc.querySelector('h3').append(svg);path.setAttribute('d','unknown');f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(card.hasAttribute(paidMarker),false);
 svg.remove();f.doc.querySelector('h3').textContent='🔒タイトル';f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(card.hasAttribute(paidMarker),false);
 const bad=membershipFixture();bad.f.doc.querySelector('a').href='https://other.test/article';bad.f.ui.update(settings,url);assert.equal(bad.card.hasAttribute(paidMarker),false);
 const body=membershipFixture(),article=body.f.doc.createElement('article');body.card.remove();article.append(body.card);body.f.doc.root.append(article);body.f.ui.update(settings,url);assert.equal(body.card.hasAttribute(paidMarker),false);
});

test('割引価格の¥300〜・全角波線・入れ子の通貨記号も判定し、購入済み一覧と解除では復元',()=>{
 for(const amount of ['300〜','300～','1,200〜',' 300 〜 ']){
  const f=paidFixture(),card=f.doc.root.children[0],price=f.doc.querySelector('span'),settings=f.core.readSettings({...groups(),hidePaidArticles:true});
  const symbol=f.doc.createElement('span');symbol.textContent='¥';const value=f.doc.createElement('span');value.textContent=amount;price.replaceChildren(symbol,value);
  const badge=f.doc.createElement('span');badge.textContent='割引あり';price.parentElement.append(badge);
  const url='https://note.com/search?q=%23ComfyUI&context=note&mode=search&sort=new';
  f.ui.update(settings,url);assert.equal(card.hasAttribute(paidMarker),true);
  f.ui.update(settings,'https://note.com/notes/purchased');assert.equal(card.hasAttribute(paidMarker),false);
  f.ui.update(settings,url);f.ui.update({...settings,hidePaidArticles:false},url);assert.equal(card.hasAttribute(paidMarker),false);
 }
});

test('無料・価格不明・本文中の価格・商品・不明なカード構造を隠さない',()=>{
 for(const value of ['無料','300円','¥0','¥0〜','¥〜','¥300〜月額','¥300から','¥300 月額','おすすめ商品 ¥300']){
  const f=paidFixture();f.doc.querySelector('span').textContent=value;
  f.ui.update(f.core.readSettings({...groups(),hidePaidArticles:true}),'https://note.com/search');assert.equal(f.doc.root.children[0].hasAttribute(paidMarker),false);
 }
 for(const change of [f=>f.doc.querySelector('a').href='https://amazon.co.jp/item',f=>f.doc.querySelector('h3').remove(),f=>f.doc.root.children[0].className='unknown',f=>{const article=f.doc.createElement('article');article.append(f.doc.root.children[0]);f.doc.root.append(article);},f=>f.doc.querySelector('span').className='unknown']){
  const f=paidFixture(),card=f.doc.root.children[0];change(f);f.ui.update(f.core.readSettings({...groups(),hidePaidArticles:true}),'https://note.com/search');assert.equal(card.hasAttribute(paidMarker),false);
 }
});

test('後から追加された価格・カードをDOM更新時だけ再判定し、価格の消失で復元',()=>{
 const f=paidFixture(),card=f.doc.root.children[0],settings=f.core.readSettings({...groups(),hidePaidArticles:true});
 f.doc.querySelector('span').textContent='無料';f.ui.update(settings,'https://note.com/search');assert.equal(card.hasAttribute(paidMarker),false);
 f.doc.querySelector('span').textContent='¥1,200';f.ui.invalidatePaidCards();f.ui.update(settings,'https://note.com/search');assert.equal(card.hasAttribute(paidMarker),true);
 f.doc.querySelector('span').textContent='無料';f.ui.invalidatePaidCards();f.ui.update(settings,'https://note.com/search');assert.equal(card.hasAttribute(paidMarker),false);
 const added=f.doc.createElement('div');added.className='grid-rows-subgrid';const inner=f.doc.createElement('div');added.append(inner);
 const a=f.doc.createElement('a');a.className='absolute inset-0';a.href='https://note.com/ruminar/n/n123';a.setAttribute('title','記事');a.setAttribute('aria-label','記事');
 const price=f.doc.createElement('span');price.className='text-text-success';price.textContent='¥500';inner.append(a,f.doc.createElement('h3'),price);f.doc.root.append(added);
 f.ui.invalidatePaidCards();f.ui.update(settings,'https://note.com/search');assert.equal(added.hasAttribute(paidMarker),true);
});

test('非表示は提供HTMLの一覧アイテム外枠まで。無料カードや一覧全体を隠さず購入済み画面で復元',()=>{
 const f=uiFixture('<div class="grid"><div><div class="mb-0 w-full min-w-0 border-b-0 pb-0"><div class="contents">'+paidCardHtml+'</div></div></div><div id="free"></div></div>');
 const grid=f.doc.root.children[0],item=grid.children[0],free=grid.children[1],price=f.doc.querySelector('span');price.textContent='¥300';
 const settings=f.core.readSettings({...groups(),hidePaidArticles:true});
 f.ui.update(settings,'https://note.com/search');assert.equal(item.hasAttribute(paidMarker),true);
 assert.equal(grid.hasAttribute(paidMarker),false);assert.equal(free.hasAttribute(paidMarker),false);
 f.ui.update(settings,'https://note.com/notes/purchased');assert.equal(item.hasAttribute(paidMarker),false);
 f.ui.update(settings,'https://note.com/search');assert.equal(item.hasAttribute(paidMarker),true);
 price.textContent='無料';f.ui.invalidatePaidCards();f.ui.update(settings,'https://note.com/search');assert.equal(item.hasAttribute(paidMarker),false);
 price.textContent='¥300';f.ui.invalidatePaidCards();f.ui.update(settings,'https://note.com/search');f.ui.stop();assert.equal(item.hasAttribute(paidMarker),false);
});
test('記事おすすめ枠だけを両モードで隠し、設定解除・全体OFF・画面離脱・停止で戻す',()=>{
 const f=uiFixture('<article id="note-article"><h2></h2></article><section aria-labelledby="comment"><h2></h2></section>'+recommendationHtml);
 const article=f.doc.getElementById('note-article'),comment=f.doc.querySelector('section'),region=f.doc.root.children.at(-1);
 for(const h of f.doc.querySelectorAll('h2'))h.textContent='あなたへのおすすめ';
 const settings=f.core.readSettings({...groups(),hideArticleRecommendations:true});
 f.ui.update({...settings,hideArticleRecommendations:false},articleUrl);assert.equal(region.hasAttribute(recommendationMarker),false);
 for(const mode of ["normal","severe","social"]){
  f.ui.update({...settings,mode},articleUrl+'?x=1#comments');assert.equal(region.hasAttribute(recommendationMarker),true);
  assert.equal(article.hasAttribute(recommendationMarker),false);assert.equal(comment.hasAttribute(recommendationMarker),false);
  for(const override of [{enabled:false},{hideArticleRecommendations:false}]){
   f.ui.update({...settings,mode,...override},articleUrl);assert.equal(region.hasAttribute(recommendationMarker),false);
   f.ui.update({...settings,mode},articleUrl);
  }
 }
 f.ui.update(settings,'https://note.com/tag/A');assert.equal(region.hasAttribute(recommendationMarker),false);
 f.ui.update(settings,articleUrl);f.ui.stop();assert.equal(region.hasAttribute(recommendationMarker),false);
});

test('後挿入・構造変更に追随し、記事本文内の同形枠や別サイトは対象外',()=>{
 const f=uiFixture('<article>'+recommendationHtml+'</article><div id="note-body">'+recommendationHtml+'</div><div id="later"></div>');
 for(const h of f.doc.querySelectorAll('h2'))h.textContent='あなたへのおすすめ';
 const settings=f.core.readSettings({...groups(),hideArticleRecommendations:true});
 f.ui.update(settings,articleUrl);assert.equal(f.doc.querySelectorAll('['+recommendationMarker+']').length,0);
 const region=documentFromHtml(recommendationHtml).root.children[0];region.querySelector('h2').textContent='あなたへのおすすめ';
 f.doc.getElementById('later').append(region);f.ui.update(settings,articleUrl);assert.equal(region.hasAttribute(recommendationMarker),true);
 region.querySelector('h2').textContent='コメント';f.ui.update(settings,articleUrl);assert.equal(region.hasAttribute(recommendationMarker),false);
 region.querySelector('h2').textContent='あなたへのおすすめ';region.querySelector('aside').setAttribute('aria-label','その他');f.ui.update(settings,articleUrl);assert.equal(region.hasAttribute(recommendationMarker),false);
 region.querySelector('aside').setAttribute('aria-label','記事');
 for(const url of ['https://other.test/ruminar/n/n123','https://note.com/ruminar','https://note.com/ruminar/n/n123/edit','invalid']){
  f.ui.update(settings,url);assert.equal(region.hasAttribute(recommendationMarker),false);
 }
});

test('タグページからの追加も同じキューで末尾へ保存し、重複・OFF・モード・保存失敗を拒否',async()=>{
 const f=fixture({...groups(['A'])});
 await Promise.all([f.controller.tag({groupId:'group1',type:'ADD_TAG',tag:'みじんこ123'},{requireEnabled:true}),f.controller.tag({groupId:'group1',type:'ADD_TAG',tag:'B'})]);
 assert.deepEqual(f.stored.tagGroups[0].tags,['A','みじんこ123','B']);
 await assert.rejects(f.controller.tag({groupId:'group1',type:'ADD_TAG',tag:'みじんこ123'},{requireEnabled:true}),{code:'CONFLICT'});
 await f.controller.save({enabled:false});await assert.rejects(f.controller.tag({groupId:'group1',type:'ADD_TAG',tag:'C'},{requireEnabled:true}),{code:'DISABLED'});
 await f.controller.save({enabled:true,mode:'severe'});await assert.rejects(f.controller.tag({groupId:'group1',type:'ADD_TAG',tag:'C'},{requireEnabled:true}),{code:'MODE_RESTRICTED'});
 await f.controller.save({mode:'normal'});f.options.fail=true;
 await assert.rejects(f.controller.tag({groupId:'group1',type:'ADD_TAG',tag:'C'},{requireEnabled:true}));assert.deepEqual(f.stored.tagGroups[0].tags,['A','みじんこ123','B']);
});

test('コンテンツ送信元は自拡張・note・最上位タブだけ。現在のタブURLを安全にデコード',async()=>{
 let tab;
 const context=vm.createContext({URL,chrome:{runtime:{id:'self',getURL:file=>'chrome-extension://self/'+file},tabs:{get:async id=>{assert.equal(id,12);return tab;}}}});
 vm.runInContext(source('src/common.js'),context);vm.runInContext(source('src/platform/browser-api.js'),context);
 const check=context.HikikomoriNoteBackgroundPlatform.currentMenuPage;
 const sender={id:'self',frameId:0,tab:{id:12},url:'https://note.com/hashtag/%E3%81%BF%E3%81%98%E3%82%93%E3%81%93123?mode=new'};
 tab={url:sender.url};assert.equal((await check(sender,sender.url)).tag,'みじんこ123');
 for(const patch of [{id:'other'},{frameId:1},{tab:undefined},{url:'https://other.test/tag/A'}])assert.equal(await check({...sender,...patch},sender.url),null);
 for(const url of ['https://note.com/ruminar','https://note.com/tag/%xx','https://other.test/tag/A']){tab={url};assert.equal(await check(sender,url),null);}
});

test('背景処理は表示中のタグだけを追加し、コンテンツからの任意タグ・削除・設定保存を許可しない',async()=>{
 const f=fixture();let handler;
 const port={onInstalled(){},onStartup(){},onAction(){},onMessage(fn){handler=fn;},isHomeSender:()=>false,isNoteSender:sender=>sender.url.startsWith('https://note.com/'),currentMenuPage:async()=>({type:'tag',tag:'実際のタグ'})};
 const context=vm.createContext({console,HikikomoriNoteBackgroundPlatform:port,HikikomoriNoteRouting:{createController:()=>f.controller}});
 vm.runInContext(source('src/background.js'),context);await flush();const sender={url:'https://note.com/tag/実際のタグ'};let answer;
 for(const type of ['tag-operation','save-settings','get-state'])assert.equal(handler({type,patch:{groupId:'group1',type:'REMOVE_TAG',tag:'A'}},sender,()=>{}),false);
 assert.equal(handler({type:'add-current-tag'},{url:'https://other.test/tag/A'},()=>{}),false);
 assert.equal(handler({type:'add-current-tag',patch:{tag:'偽のタグ',groupId:'group1',selectionRevision:0}},sender,value=>{answer=value;}),true);await flush();
 assert.equal(answer.ok,true);assert.deepEqual(f.stored.tagGroups[0].tags,['実際のタグ']);
 await f.controller.save({enabled:false});handler({type:'add-current-tag',patch:{groupId:'group1',selectionRevision:0}},sender,value=>{answer=value;});await flush();assert.equal(answer.code,'DISABLED');
});

test('表示中の日本語タグを左メニューで追加し、二重クリックを止めて登録済みを同期',async()=>{
 let complete,calls=0;const url='https://note.com/hashtag/%E3%81%BF%E3%81%98%E3%82%93%E3%81%93123';
 const f=uiFixture(sidebarHtml,{async addCurrentTag(){calls++;await new Promise(resolve=>{complete=resolve;});settings=f.core.readSettings({...groups(),...groups(['みじんこ123'])});f.ui.update(settings,url);}});
 let settings=f.core.readSettings({...groups(),});f.ui.update(settings,url);
 const button=f.doc.querySelector('[data-tag-add]');assert.match(button.getAttribute('aria-label'),/みじんこ123/);assert.equal(button.disabled,false);
 assert.equal(button.textContent,'＃');assert.match(button.getAttribute('title'),/CtrlまたはShift/);
 const row=button.parentElement;assert.equal(row.className,'hikikomori-note-profile-actions');
 assert.equal(row.children[0],button);assert.equal(row.children[1].className,'hikikomori-note-navigation-following');
 button.onclick();button.onclick();assert.equal(calls,1);assert.equal(f.doc.querySelector('[data-tag-add]').disabled,true);
 complete();await flush();assert.equal(f.doc.querySelector('[data-tag-add]'),null);
 assert.equal(f.doc.querySelector('[aria-current="page"]').href,'https://note.com/search?q=%23%E3%81%BF%E3%81%98%E3%82%93%E3%81%93123&context=note&mode=search&sort=new');
 f.ui.update(f.core.readSettings({...groups(),}),url);assert.equal(f.doc.querySelector('[data-tag-add]').disabled,false);
 for(const target of ['https://note.com/following','https://note.com/ruminar/n/n123']){f.ui.update(settings,target);assert.equal(f.doc.querySelector('[data-tag-add]'),null);}
});

test('追加結果未確認では自動再送せず、再確認が成功するまで別タグでも追加を停止',async()=>{
 let calls=0,refreshes=0;const f=uiFixture(sidebarHtml,{async addCurrentTag(){calls++;throw Object.assign(Error('保存結果未確認'),{code:'UNCONFIRMED'});},async refresh(){refreshes++;}}),settings=f.core.readSettings({...groups(),});
 f.ui.update(settings,'https://note.com/tag/A');f.doc.querySelector('[data-tag-add]').onclick();await flush();
 assert.equal(f.doc.querySelector('[data-tag-add]').disabled,true);assert.equal(calls,1);
 f.ui.update(settings,'https://note.com/tag/B');assert.equal(f.doc.querySelector('[data-tag-add]').disabled,true);assert.equal(calls,1);
 f.doc.querySelectorAll('button').find(button=>button.textContent==='状態を再確認').onclick();await flush();assert.equal(refreshes,1);assert.equal(f.doc.querySelector('[data-tag-add]').disabled,false);
});

test('既知の追加失敗は表示して再試行可能。破損タグ・空タグ・OFF・重度では登録しない',async()=>{
 let calls=0;const f=uiFixture(sidebarHtml,{async addCurrentTag(){calls++;throw Error('保存失敗');}}),settings=f.core.readSettings({...groups(),});
 f.ui.update(settings,'https://note.com/tag/A');f.doc.querySelector('[data-tag-add]').onclick();await flush();
 assert.equal(f.doc.querySelector('[data-tag-add]').disabled,false);assert.match(f.doc.root.textContent,/保存失敗/);
 f.ui.update(f.core.readSettings({...groups(),...groups(['A',null])}),'https://note.com/tag/B');assert.equal(f.doc.querySelector('[data-tag-add]').disabled,true);
 f.ui.update(settings,'https://note.com/tag/%23');assert.equal(f.doc.querySelector('[data-tag-add]').disabled,true);
 for(const patch of [{enabled:false},{mode:'severe'}]){f.ui.update({...settings,...patch},'https://note.com/tag/A');assert.equal(f.doc.querySelector('[data-tag-add]'),null);}
 assert.equal(calls,1);
});

test('現行グループ形式の破損はrawを保持して変更停止',async()=>{
 for(const patch of [{tagSchemaVersion:9,tagGroups:[]},{tagGroups:[]},{tagSchemaVersion:2,tagGroups:[]}]){
  const initial={...settingsData(),...patch},f=fixture(initial);const state=await f.controller.getState();assert.ok(state.tagWarning);assert.deepEqual(f.stored,initial);
  await assert.rejects(f.controller.tag({type:'ADD_TAG',groupId:'group1',tag:'X'}),{code:'INVALID_TAGS'});
  await f.controller.save({noteLogoBrowserBack:true});for(const key of ['tagSchemaVersion','tagGroups','selectedTagGroupId','groupSelectionRevision','tagGroupsRevision'])assert.deepEqual(f.stored[key],initial[key]);
 }
});

test('グループ選択と別グループへの同時追加は互いに上書きせず、同一タグを各枠に登録可能',async()=>{
 const f=fixture({...groups(['A'])});await f.controller.getState();
 await Promise.all([f.controller.tag({type:'SELECT_TAG_GROUP',groupId:'group2'}),f.controller.tag({type:'ADD_TAG',groupId:'group1',tag:'B'}),f.controller.tag({type:'ADD_TAG',groupId:'group2',tag:'A'})]);
 assert.equal(f.stored.selectedTagGroupId,'group2');assert.deepEqual(f.stored.tagGroups[0].tags,['A','B']);assert.deepEqual(f.stored.tagGroups[1].tags,['A']);
 await assert.rejects(f.controller.tag({type:'ADD_TAG',groupId:'group2',tag:'A'}),{code:'CONFLICT'});
 const state=await f.restart().getState();assert.equal(state.selectedTagGroupId,'group2');assert.equal(state.groupSelectionRevision,1);
});

test('グループ間移動は一度の保存。移動先重複・保存失敗で元タグを失わない',async()=>{
 const f=fixture({...groups(['A','B'])});await f.controller.getState();const before=f.writes;
 await f.controller.tag({type:'TRANSFER_TAG',groupId:'group1',targetGroupId:'group2',tag:'A'});assert.equal(f.writes,before+1);assert.deepEqual(f.stored.tagGroups[0].tags,['B']);assert.deepEqual(f.stored.tagGroups[1].tags,['A']);
 await f.controller.tag({type:'ADD_TAG',groupId:'group1',tag:'A'});await assert.rejects(f.controller.tag({type:'TRANSFER_TAG',groupId:'group1',targetGroupId:'group2',tag:'A'}),{code:'CONFLICT'});
 f.options.fail=true;await assert.rejects(f.controller.tag({type:'TRANSFER_TAG',groupId:'group1',targetGroupId:'group2',tag:'B'}));assert.deepEqual(f.stored.tagGroups[0].tags,['B','A']);assert.deepEqual(f.stored.tagGroups[1].tags,['A']);
});

test('改名は入力検証とexpectedName競合を確認し、不正操作・グループ配列保存を拒否',async()=>{
 const f=fixture();await f.controller.getState();
 await f.controller.tag({type:'RENAME_TAG_GROUP',groupId:'group2',name:' 技術系 ',expectedName:''});assert.equal(f.stored.tagGroups[1].name,'技術系');
 await assert.rejects(f.controller.tag({type:'RENAME_TAG_GROUP',groupId:'group2',name:'創作',expectedName:''}),{code:'CONFLICT'});
 for(const name of ['a\nb','x'.repeat(41),'\ud800'])await assert.rejects(f.controller.tag({type:'RENAME_TAG_GROUP',groupId:'group2',name,expectedName:'技術系'}));
 await assert.rejects(f.controller.tag({type:'ADD_TAG',tag:'X'}));await assert.rejects(f.controller.save({tagGroups:[]}));assert.equal(f.stored.tagGroups[1].name,'技術系');
});

test('選択①→②→①でもタグページの古い選択番号を拒否し、現在グループへだけ追加',async()=>{
 const f=fixture();await f.controller.getState();await f.controller.tag({type:'SELECT_TAG_GROUP',groupId:'group2'});await f.controller.tag({type:'SELECT_TAG_GROUP',groupId:'group1'});
 await assert.rejects(f.controller.tag({type:'ADD_TAG',groupId:'group1',tag:'X'},{requireEnabled:true,selectionRevision:0}),{code:'CONFLICT'});
 await f.controller.tag({type:'ADD_TAG',groupId:'group1',tag:'X'},{requireEnabled:true,selectionRevision:2});assert.deepEqual(f.stored.tagGroups[0].tags,['X']);
});

test('ホームの4番号・改名ドラフト・共通宛先による移動を実ソースで検証',async()=>{
 const f=homeFixture({state:{...groups(['A'])}});await flush();const n=f.nodes;
 assert.equal(n.get('edit-groups').querySelectorAll('button').length,4);
 n.get('group-name').value='Draft1';n.get('group-name').fire('input');
 n.get('edit-groups').querySelectorAll('button')[1].onclick();await flush();assert.equal(f.state.selectedTagGroupId,'group2');
 n.get('group-name').value='技術系';n.get('group-name').fire('input');n.get('group-name-form').fire('submit');await flush();assert.equal(f.state.tagGroups[1].name,'技術系');
 n.get('edit-groups').querySelectorAll('button')[0].onclick();await flush();assert.equal(n.get('group-name').value,'Draft1');
 n.get('favorite-destination').value='group2';n.get('favorite-destination').fire('change');n.get('edit-tags').querySelectorAll('button')[3].onclick();await flush();assert.deepEqual(f.state.tagGroups[0].tags,[]);assert.deepEqual(f.state.tagGroups[1].tags,['A']);
 n.get('edit-groups').querySelectorAll('button')[1].onclick();await flush();assert.equal(n.get('favorite-destination').value,'');assert.equal(n.get('group-name').value,'技術系');assert.deepEqual(f.moves,[]);
});

test('サイドバーのグループ選択はページ遷移せず保存結果を反映し、追加に選択IDとrevisionを送る',async()=>{
 let settings,added;const f=uiFixture(sidebarHtml,{async selectGroup(groupId){settings={...settings,tagSchemaVersion:2,selectedTagGroupId:groupId,groupSelectionRevision:1};f.ui.update(settings,'https://note.com/tag/A');},async addCurrentTag(...args){added=args;}});
 settings=f.core.readSettings({...groups(),});f.ui.update(settings,'https://note.com/tag/A');f.doc.querySelector('[data-group-id="group2"]').onclick();await flush();
 assert.equal(f.doc.querySelector('[data-group-id="group2"]').getAttribute('aria-pressed'),'true');f.doc.querySelector('[data-tag-add]').onclick();await flush();assert.deepEqual(added,['group2',1,'end']);
});

test('ロゴ識別は公式headerのnote SVGだけ。本文内・通常ホームリンクは除外',()=>{
 const f=uiFixture('<header data-header-state="navbar"><a id="logo" href="/"><svg role="img" aria-label="note"></svg></a><a id="other" href="/"></a></header><article><header data-header-state="navbar"><a id="fake" href="/"><svg role="img" aria-label="note"></svg></a></header></article>');
 assert.equal(f.isLogo(f.doc.getElementById('logo')),true);assert.equal(f.isLogo(f.doc.getElementById('other')),false);assert.equal(f.isLogo(f.doc.getElementById('fake')),false);
});

test('選択IDだけの破損は番号選択で修復し、壊れたrevisionは保存せず停止',async()=>{
 const f=fixture({...groups(['A'])});await f.controller.getState();const raw=plain(f.stored);
 const broken=fixture({...raw,selectedTagGroupId:'missing'});assert.equal((await broken.controller.getState()).groupSelectionInvalid,true);
 await assert.rejects(broken.controller.tag({type:'ADD_TAG',groupId:'group1',tag:'X'}),{code:'CONFLICT'});
 await broken.controller.tag({type:'SELECT_TAG_GROUP',groupId:'group2'});assert.equal(broken.stored.selectedTagGroupId,'group2');assert.deepEqual(broken.stored.tagGroups,raw.tagGroups);
 const invalid=fixture({...raw,tagGroupsRevision:-1});await assert.rejects(invalid.controller.tag({type:'SELECT_TAG_GROUP',groupId:'group2'}),{code:'INVALID_TAGS'});assert.equal(invalid.writes,0);
});

test('検索サイドバーでもグループ選択の結果未確認を案内し、再確認で操作復帰',async()=>{
 const f=uiFixture(sidebarHtml,{async selectGroup(){throw Object.assign(Error('選択結果未確認'),{code:'UNCONFIRMED'});},async refresh(){}}),settings=f.core.readSettings({...groups(),});
 f.ui.update(settings,'https://note.com/search?q=AI');f.doc.querySelector('[data-group-id="group2"]').onclick();await flush();
 assert.match(f.doc.root.textContent,/選択結果未確認/);assert.equal(f.doc.querySelector('[data-group-id="group1"]').disabled,true);
 f.doc.querySelectorAll('button').find(button=>button.textContent==='状態を再確認').onclick();await flush();assert.equal(f.doc.querySelector('[data-group-id="group1"]').disabled,false);
});

test('noteのグループ選択は現在の共通メニュー対象URLとトップフレームを確認',async()=>{
 let tab;
 const context=vm.createContext({URL,chrome:{runtime:{id:'self',getURL:file=>'chrome-extension://self/'+file},tabs:{get:async()=>tab}}});
 vm.runInContext(source('src/common.js'),context);vm.runInContext(source('src/platform/browser-api.js'),context);
 const check=context.HikikomoriNoteBackgroundPlatform.currentMenuPage,sender={id:'self',frameId:0,tab:{id:1},url:'https://note.com/ruminar'};
 for(const url of ['https://note.com/following','https://note.com/tag/AI','https://note.com/search?q=AI','https://note.com/topic/education_learning','https://note.com/help','https://note.com/help/pg/event']){tab={url};assert.ok(await check(sender,url));}
 for(const url of ['https://note.com/ruminar','https://note.com/ruminar/n/n123','https://other.test/search']){tab={url};assert.equal(await check(sender,url),null);}
 tab={url:'https://note.com/search'};
 for(const patch of [{id:'other'},{frameId:1}])assert.equal(await check({...sender,...patch},tab.url),null);
});

test('検索→hashtag→tagのSPA遷移後、古いsender.urlでも現在タグを登録しグループを選べる',async()=>{
 const f=fixture();let handler,answer;
 const pageUrl='https://note.com/tag/ComfyUI';
 const context=vm.createContext({URL,console,location:{href:pageUrl},chrome:{
  runtime:{id:'self',getURL:file=>'chrome-extension://self/'+file,onMessage:{addListener:fn=>{handler=fn;}},onInstalled:{addListener(){}},onStartup:{addListener(){}}},
  action:{onClicked:{addListener(){}}},tabs:{get:async()=>({url:pageUrl})}
 }});
 for(const file of ['src/common.js','src/platform/browser-api.js'])vm.runInContext(source(file),context);
 context.HikikomoriNoteRouting={createController:()=>f.controller};vm.runInContext(source('src/background.js'),context);await flush();
 const sender={id:'self',frameId:0,tab:{id:1},url:'https://note.com/search?q=ComfyUI&context=note&mode=search'};
 const send=async(type,patch)=>{answer=undefined;assert.equal(handler({type,patch},sender,value=>{answer=value;}),true);assert.equal(answer,undefined);await flush();return answer;};
 assert.equal((await send('select-tag-group',{pageUrl,groupId:'group2'})).ok,true);
 assert.equal((await send('add-current-tag',{pageUrl,groupId:'group2',selectionRevision:1,tag:'偽タグ'})).ok,true);
 assert.deepEqual(f.stored.tagGroups[1].tags,['ComfyUI']);
 const writes=f.writes;
 assert.equal((await send('add-current-tag',{pageUrl:'https://note.com/tag/AI',groupId:'group2',selectionRevision:1})).code,'CONFLICT');
 assert.equal(f.writes,writes);
});

test('現在URLの不一致・遷移中・閉じたタブは登録対象とせず、タブ取得失敗も処理する',async()=>{
 let tab={url:'https://note.com/tag/ComfyUI'},fail=false;
 const context=vm.createContext({URL,chrome:{runtime:{id:'self'},tabs:{get:async()=>{if(fail)throw Error('closed');return tab;}}}});
 for(const file of ['src/common.js','src/platform/browser-api.js'])vm.runInContext(source(file),context);
 const check=context.HikikomoriNoteBackgroundPlatform.currentMenuPage,sender={id:'self',frameId:0,tab:{id:1},url:'https://note.com/hashtag/ComfyUI'};
 for(const pageUrl of [undefined,'invalid','https://note.com/tag/AI','https://other.test/tag/ComfyUI'])assert.equal(await check(sender,pageUrl),null);
 tab.pendingUrl='https://note.com/tag/AI';assert.equal(await check(sender,tab.url),null);
 delete tab.pendingUrl;fail=true;assert.equal(await check(sender,tab.url),null);
 tab={};fail=false;assert.equal(await check(sender,'https://note.com/tag/ComfyUI'),null);
});

test('コンテンツ操作はクリック時のURLを送信し、次のSPA遷移では新しいURLを使う',async()=>{
 const sent=[],location={href:'https://note.com/hashtag/ComfyUI'};
 const context=vm.createContext({URL,location,chrome:{runtime:{id:'self',sendMessage:async message=>{sent.push(plain(message));return {ok:true,settings:{}};}}}});
 for(const file of ['src/common.js','src/platform/browser-api.js'])vm.runInContext(source(file),context);
 await context.HikikomoriNotePlatform.addCurrentTag('group1',0);location.href='https://note.com/tag/AI';await context.HikikomoriNotePlatform.selectGroup('group2');
 assert.equal(sent[0].patch.pageUrl,'https://note.com/hashtag/ComfyUI');assert.equal(sent[1].patch.pageUrl,location.href);
});

const tipHtml='<div class="mx-4 mt-6 mb-4 empty:hidden"><div><section class="flex flex-col bg-surface-quaternary"><h2></h2><div><span></span></div><button type="button" data-name="Button"><span></span></button></section></div></div>';
function tipFixture(){const f=uiFixture(tipHtml);f.doc.querySelector('h2').textContent='いいなと思ったら応援しよう！';f.doc.querySelector('button').textContent='チップで応援する';return f;}
test('新しいdiv内ボタンのチップ枠も全モードで余白ごと隠し、OFF・離脱・停止で戻す',()=>{
 for(const mode of ['normal','normal-double','social','severe']){
  const f=tipFixture(),section=f.doc.querySelector('section'),button=f.doc.querySelector('button'),wrapper=f.doc.createElement('div');wrapper.append(button);section.append(wrapper);
  const outer=f.doc.root.children[0],marker='data-hikikomori-note-tip-hidden',url='https://note.com/sample_author/n/n123',settings=f.core.readSettings({...groups(),hidePaidArticles:true,mode});
  f.ui.update(settings,url);assert.equal(outer.hasAttribute(marker),true);assert.equal(button.isConnected,true);
  for(const patch of [{hidePaidArticles:false},{enabled:false}]){f.ui.update({...settings,...patch},url);assert.equal(outer.hasAttribute(marker),false);f.ui.update(settings,url);assert.equal(outer.hasAttribute(marker),true);}
  f.ui.update(settings,'https://note.com/search');assert.equal(outer.hasAttribute(marker),false);f.ui.update(settings,url);f.ui.stop();assert.equal(outer.hasAttribute(marker),false);
 }
});
test('新チップ枠の後挿入を隠し、本文内・深い入れ子・他要素を含むラッパーは対象外',()=>{
 const marker='data-hikikomori-note-tip-hidden',url='https://note.com/sample_author/n/n123';
 for(const kind of ['known','body','deep','siblings','other']){
  const f=tipFixture(),section=f.doc.querySelector('section'),button=f.doc.querySelector('button'),wrapper=f.doc.createElement('div'),outer=f.doc.root.children[0];wrapper.append(button);section.append(wrapper);
  if(kind==='body'){const body=f.doc.createElement('div');body.setAttribute('id','note-body');body.append(outer);f.doc.root.append(body);}
  if(kind==='deep'){const inner=f.doc.createElement('div');inner.append(button);wrapper.append(inner);}
  if(kind==='siblings')wrapper.append(f.doc.createElement('span'));
  if(kind==='other')button.textContent='別の操作';
  const settings=f.core.readSettings({...groups(),hidePaidArticles:true});
  if(kind==='known'){outer.remove();f.ui.update(settings,url);f.doc.root.append(outer);f.ui.invalidatePaidCards();}
  f.ui.update(settings,url);assert.equal(outer.hasAttribute(marker),kind==='known',kind);assert.equal(section.hasAttribute(marker),false);
 }
});
test('有料記事非表示でチップ枠も両モードで余白ごと隠し、設定解除・OFF・画面移動・停止で復元',()=>{
 for(const mode of ["normal","severe","social"]){
  const f=tipFixture(),container=f.doc.root.children[0],marker='data-hikikomori-note-tip-hidden',url='https://note.com/ichigo_mon/n/n123';
  const settings=f.core.readSettings({...groups(),hidePaidArticles:true,mode});
  f.ui.update({...settings,hidePaidArticles:false},url);assert.equal(container.hasAttribute(marker),false);
  f.ui.update(settings,url);assert.equal(container.hasAttribute(marker),true);
  f.ui.update({...settings,enabled:false},url);assert.equal(container.hasAttribute(marker),false);
  f.ui.update(settings,url);f.ui.update(settings,'https://note.com/search');assert.equal(container.hasAttribute(marker),false);
  f.ui.update(settings,url);f.ui.update(settings,'https://note.com/notes/purchased');assert.equal(container.hasAttribute(marker),false);
  f.ui.update(settings,'https://note.com/preview/n123');assert.equal(container.hasAttribute(marker),true);
  f.ui.stop();assert.equal(container.hasAttribute(marker),false);assert.equal(f.doc.querySelector('button').textContent,'チップで応援する');
 }
});
test('チップ枠の後挿入・構造変更に追従し、本文や不明な枠・他のボタンを誤って隠さない',()=>{
 const f=tipFixture(),container=f.doc.root.children[0],marker='data-hikikomori-note-tip-hidden',url='https://note.com/ruminar/n/n123',settings=f.core.readSettings({...groups(),hidePaidArticles:true});
 container.remove();f.ui.update(settings,url);f.doc.root.append(container);f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(container.hasAttribute(marker),true);
 f.doc.querySelector('button').textContent='別のボタン';f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(container.hasAttribute(marker),false);
 for(const change of [f=>f.doc.querySelector('h2').textContent='記事の見出し',f=>f.doc.querySelector('section').className='unknown',f=>{const body=f.doc.createElement('div');body.setAttribute('id','note-body');const wrapper=f.doc.root.children[0];wrapper.remove();body.append(wrapper);f.doc.root.append(body);}]){
  const other=tipFixture(),wrapper=other.doc.root.children[0];change(other);other.ui.update(settings,url);assert.equal(wrapper.hasAttribute(marker),false);assert.equal(other.doc.querySelector('section').hasAttribute(marker),false);
 }
});

test('有料部分の吹き出し型チップ欄を遅延表示時も隠し、設定解除で戻す',()=>{
 const url='https://note.com/sample_author/n/n123',marker='data-hikikomori-note-tip-hidden';
 const html='<article id="note-article"><div id="note-body"><div id="tip-box" class="mb-4 empty:hidden sm:mb-8 print:hidden"><div><div><div id="tip-banner" class="relative flex items-center justify-between gap-2 bg-background-secondary p-3"><p></p><div><div><button type="button" data-name="Button"><span id="tip-label"></span></button></div></div><span class="absolute top-full left-8 border-8 border-transparent border-t-background-secondary"></span></div></div></div></div></div></article>';
 const f=uiFixture(html),outer=f.doc.getElementById('tip-box'),banner=f.doc.getElementById('tip-banner'),label=f.doc.getElementById('tip-label'),body=f.doc.getElementById('note-body');
 const settings=f.core.readSettings({...groups(),hidePaidArticles:true,hideArticleRecommendations:false});
 const marked=element=>element.hasAttribute(marker);
 label.textContent='チップで応援';outer.remove();
 f.ui.update(settings,url);assert.equal(marked(outer),false);
 body.append(outer);f.ui.invalidatePaidCards();f.ui.update(settings,url);
 assert.equal(marked(outer),true);assert.equal(marked(body),false);
 assert.equal(marked(banner),false);
 for(const patch of [{hidePaidArticles:false},{enabled:false}]){
  f.ui.update({...settings,...patch},url);assert.equal(marked(outer),false);
  f.ui.update(settings,url);assert.equal(marked(outer),true);
 }
 label.textContent='別の操作';f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(marked(outer),false);
 label.textContent='チップで応援';outer.setAttribute('data-hikikomori-note-owned','');
 f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(marked(outer),false);
 outer.removeAttribute('data-hikikomori-note-owned');
 const neighbor=f.doc.createElement('p');outer.append(neighbor);
 f.ui.invalidatePaidCards();f.ui.update(settings,url);
 assert.equal(marked(outer),false);assert.equal(marked(banner),true);assert.equal(marked(neighbor),false);
 f.ui.update(settings,'https://note.com/search');assert.equal(marked(banner),false);
 f.ui.update(settings,url);assert.equal(marked(banner),true);
 f.ui.stop();assert.equal(marked(banner),false);
});

test('コメント欄がない記事では前後リンクの後、前後リンクもなければピックアップ欄から隠す',()=>{
 const url='https://note.com/info/n/n17b468a26b73',marker='data-hikikomori-note-article-tail-boundary';
 const f=uiFixture('<main><div><article id="note-article"><div id="note-body"></div></article><div class="border-t print:hidden"><div class="divide-y divide-border-default" id="tail"><section id="pickup"><h2></h2></section><div id="banner"></div></div></div></div></main>');
 const tail=f.doc.getElementById('tail'),pickup=f.doc.getElementById('pickup'),banner=f.doc.getElementById('banner');
 pickup.querySelector('h2').textContent='ピックアップされています';
 const settings=f.core.readSettings({...groups(),hideArticleRecommendations:true});
 f.ui.update(settings,url);assert.equal(pickup.getAttribute(marker),'start');assert.equal(banner.hasAttribute(marker),false);
 const fragment=documentFromHtml('<section id="adjacent"><div class="flex"><div class="relative flex basis-1/2"><a class="absolute inset-0" target="_self" href="https://note.com/info/n/n123"></a><p></p></div></div></section>');
 const adjacent=fragment.getElementById('adjacent');adjacent.querySelector('p').textContent='次の記事';tail.prepend(adjacent);
 f.ui.update(settings,url);assert.equal(adjacent.getAttribute(marker),'after');assert.equal(pickup.hasAttribute(marker),false);
 const comment=f.doc.createElement('section');comment.setAttribute('aria-labelledby','comment');adjacent.after(comment);
 f.ui.update(settings,url);assert.equal(adjacent.hasAttribute(marker),false);
 comment.remove();f.ui.update(settings,url);assert.equal(adjacent.getAttribute(marker),'after');
 f.ui.update({...settings,hideArticleRecommendations:false},url);assert.equal(adjacent.hasAttribute(marker),false);
 f.ui.update(settings,url);f.ui.update(settings,'https://note.com/search');assert.equal(adjacent.hasAttribute(marker),false);
 f.ui.update(settings,url);f.ui.stop();assert.equal(adjacent.hasAttribute(marker),false);
});
test('記事末尾のおすすめ非表示CSSは公開記事で先行適用し、解除・離脱・停止で元に戻す',()=>{
 const f=uiFixture('<main><article id="note-article"><div id="note-body"></div></article></main>');
 const settings=f.core.readSettings({...groups(),hideArticleRecommendations:true,hidePaidArticles:false});
 const url='https://note.com/ruminar/n/n156c073a9676', marker='data-hikikomori-note-article-recommendations-hidden';
 f.ui.update({...settings,hideArticleRecommendations:false,hidePaidArticles:true},url);assert.equal(f.doc.root.hasAttribute(marker),false);
 f.ui.update(settings,url);assert.equal(f.doc.root.hasAttribute(marker),true);
 f.ui.update({...settings,hideArticleRecommendations:false},url);assert.equal(f.doc.root.hasAttribute(marker),false);
 f.ui.update(settings,url);f.ui.update({...settings,enabled:false},url);assert.equal(f.doc.root.hasAttribute(marker),false);
 f.ui.update(settings,url);f.ui.update(settings,'https://note.com/search');assert.equal(f.doc.root.hasAttribute(marker),false);
 f.ui.update(settings,'https://example.com/ruminar/n/n156c073a9676');assert.equal(f.doc.root.hasAttribute(marker),false);
 f.ui.update(settings,url);f.ui.stop();assert.equal(f.doc.root.hasAttribute(marker),false);
});
test('おすすめが未挿入でも記事の親へ先行クラスを付け、OFF・離脱・親の差し替え・停止で除去',()=>{
 const f=uiFixture('<div id="article-root"><article id="note-article"><div id="note-body"></div></article></div>');
 const settings=f.core.readSettings({...groups(),hideArticleRecommendations:true}),url='https://note.com/ruminar/n/n123',root=f.doc.getElementById('article-root'),marker='hikikomori-note-recommendations-root';
 f.ui.update(settings,url);assert.equal(root.classList.contains(marker),true);assert.equal(f.doc.getElementById('note-body').classList.contains(marker),false);
 f.ui.update({...settings,mode:'severe'},url);assert.equal(root.classList.contains(marker),true);
 for(const patch of [{enabled:false},{hideArticleRecommendations:false}]){f.ui.update({...settings,...patch},url);assert.equal(root.classList.contains(marker),false);f.ui.update(settings,url);}
 f.ui.update(settings,'https://note.com/search');assert.equal(root.classList.contains(marker),false);f.ui.update(settings,url);
 const next=f.doc.createElement('div');next.append(f.doc.getElementById('note-article'));f.doc.root.append(next);f.ui.update(settings,url);assert.equal(root.classList.contains(marker),false);assert.equal(next.classList.contains(marker),true);
 f.ui.stop();assert.equal(next.classList.contains(marker),false);
});
test('ラベルなしの新しいおすすめasideも隠し、本文・コメントや未知のasideは維持',()=>{
 const f=uiFixture('<div class="pt-6"><div><h2></h2></div><aside class="p-8" aria-busy="true"></aside></div>');
 const section=f.doc.root.children[0],heading=f.doc.querySelector('h2'),aside=f.doc.querySelector('aside'),settings=f.core.readSettings({...groups(),hideArticleRecommendations:true}),url='https://note.com/ruminar/n/n123';
 heading.textContent='あなたへのおすすめ';f.ui.update(settings,url);assert.equal(section.hasAttribute(recommendationMarker),true);
 aside.setAttribute('aria-busy','false');f.ui.update(settings,url);assert.equal(section.hasAttribute(recommendationMarker),true);
 aside.className='unknown';f.ui.update(settings,url);assert.equal(section.hasAttribute(recommendationMarker),false);
 heading.textContent='コメント';aside.className='p-8';f.ui.update(settings,url);assert.equal(section.hasAttribute(recommendationMarker),false);
});

test('設定JSONは全設定と4グループを往復し、内部番号・診断・未対応項目を持ち込まない',()=>{
 const f=fixture({...groups(['AI','ComfyUI']),noteUserId:'ruminar',enabled:false,mode:'severe',hidePaidArticles:true,hideArticleRecommendations:true,noteLogoBrowserBack:true,dashboardDisabled:true,selectedTagGroupId:'group3',groupSelectionRevision:12,tagGroupsRevision:20});
 const json=f.core.exportSettings(f.stored),document=JSON.parse(json);assert.equal(document.format,'hikikomori-note-settings');assert.equal(document.schemaVersion,7);
 assert.equal(Object.hasOwn(document.settings,'tagGroupsRevision'),false);assert.equal(Object.hasOwn(document.settings,'tagSchemaVersion'),false);
 const parsed=f.core.parseSettingsExport(json);assert.equal(parsed.enabled,false);assert.equal(parsed.mode,'severe');assert.equal(parsed.selectedTagGroupId,'group3');assert.deepEqual(plain(parsed.tagGroups[0].tags),['AI','ComfyUI']);
 assert.equal(f.core.exportSettings({...f.stored,groupSelectionRevision:99}),json);assert.throws(()=>f.core.exportSettings({...f.stored,tagWarning:'invalid'}));
 const mutate=fn=>{const doc=JSON.parse(json);fn(doc);return JSON.stringify(doc);};
 for(const text of ['[]','null','broken'])assert.throws(()=>f.core.parseSettingsExport(text));
 for(const text of ['{}',mutate(d=>d.schemaVersion=99),mutate(d=>d.format='other'),mutate(d=>delete d.settings.enabled),mutate(d=>d.settings.enabled='true'),mutate(d=>d.settings.extra=true),mutate(d=>d.settings.tagGroups.pop()),mutate(d=>d.settings.tagGroups.reverse())])assert.doesNotThrow(()=>f.core.parseSettingsExport(text));
 const invalid=f.core.inspectSettingsImport(mutate(d=>{d.settings.enabled='true';d.settings.selectedTagGroupId='group5';}),f.stored);assert.equal(invalid.settings.enabled,false);assert.ok(invalid.ignored.some(x=>x.path==='enabled'));assert.ok(invalid.ignored.some(x=>x.path==='selectedTagGroupId'));

 const doc=JSON.parse(json);doc.settings.tagGroups[1].items=[{type:'tag',tag:'AI'}];assert.doesNotThrow(()=>f.core.parseSettingsExport(JSON.stringify(doc)));
 assert.throws(()=>f.core.parseSettingsExport(' '.repeat(1048577)));
});

test('設定読み込みは1回の保存で全置換し、更新番号を進め、古いタグ操作と競合する',async()=>{
 const f=fixture({...groups(['old']),groupSelectionRevision:5,tagGroupsRevision:8}),target=fixture({...groups(['new']),noteUserId:'new_user',enabled:false,dashboardDisabled:true});
 const json=target.core.exportSettings(target.stored),expectedToken=f.core.settingsToken(f.stored);
 const state=await f.controller.importSettings({json,expectedToken});assert.equal(f.writes,1);assert.equal(state.noteUserId,'new_user');assert.equal(state.enabled,false);assert.deepEqual(plain(state.tagGroups[0].tags),['new']);assert.deepEqual(f.rules,[]);
 assert.equal(state.groupSelectionRevision,6);assert.equal(state.tagGroupsRevision,9);
 await assert.rejects(f.controller.tag({type:'ADD_TAG',tag:'late',groupId:'group1'},{selectionRevision:5}),/変わりました/);
 await assert.rejects(f.controller.importSettings({json,expectedToken}),/変更されました/);assert.equal(f.writes,1);
});

test('保存キューで先行した設定変更を検知し、読み込みで黙って上書きしない',async()=>{
 const f=fixture(),json=f.core.exportSettings(f.stored),expectedToken=f.core.settingsToken(f.stored);
 const save=f.controller.save({noteUserId:'other_user'}),imported=f.controller.importSettings({json,expectedToken});
 await save;await assert.rejects(imported,/変更されました/);assert.equal(f.stored.noteUserId,'other_user');assert.equal(f.writes,1);
});

test('読み込みの検証・ルール適用・保存失敗はデータを変えず、保存失敗時は転送ルールを復元',async()=>{
 const core=fixture().core,original=settingsData(),target={...settingsData(),enabled:false,dashboardDisabled:true};let stored=plain(original),stores=0,calls=0,failRules=false,failStore=false,ruleValues=[];
 const context=vm.createContext({URL});for(const file of ['src/common.js','src/routing.js'])vm.runInContext(source(file),context);
 const controller=context.HikikomoriNoteRouting.createController({load:async()=>stored,store:async value=>{stores++;if(failStore)throw Error('store failed');stored=plain(value);},setRules:async value=>{calls++;if(failRules)throw Error('rules failed');ruleValues.push(plain(value));}});
 const patch={json:core.exportSettings(target),expectedToken:core.settingsToken(original)};
 const empty=await controller.importSettings({...patch,json:'{}'});assert.equal(empty.importReport.applied.length,0);assert.equal(calls,0);assert.equal(stores,0);
 failRules=true;await assert.rejects(controller.importSettings(patch),/rules failed/);assert.equal(stores,0);
 failRules=false;failStore=true;await assert.rejects(controller.importSettings(patch),/store failed/);assert.deepEqual(stored,original);assert.equal(ruleValues.at(-1).length,2);
 failStore=false;await controller.importSettings(patch);assert.equal(stored.enabled,false);assert.equal(stores,2);
});

test('移行画面は重度・OFFでも開け、保存済みJSONの表示・コピー・手動コピー案内が使える',async()=>{
 for(const state of [{},{mode:'severe'},{enabled:false}]){
  const f=homeFixture({state});await flush();const n=f.nodes;
  n.get('nav-transfer').fire('click');assert.equal(n.get('panel-transfer').hidden,false);assert.equal(n.get('nav-transfer').getAttribute('aria-current'),'page');
  n.get('note-user').value='unsaved';n.get('note-user').fire('input');
  await n.get('export-settings').onclick();const json=n.get('settings-json').value;assert.equal(JSON.parse(json).settings.noteUserId,'ruminar');assert.equal(n.get('import-settings').disabled,false);
  await n.get('copy-settings').onclick();assert.deepEqual(f.copies,[json]);assert.match(n.get('transfer-status').textContent,/コピーしました/);
  f.options.copyError=true;await n.get('copy-settings').onclick();assert.match(n.get('transfer-status').textContent,/手動でコピー/);assert.equal(n.get('settings-json').value,json);
  f.options.confirm=()=>false;await n.get('export-settings').onclick();assert.equal(n.get('settings-json').value,json);assert.deepEqual(f.patches,[]);
  const saved=plain(f.state);n.get('clear-settings-json').fire('click');assert.equal(n.get('settings-json').value,'');assert.equal(n.get('transfer-status').textContent,'');assert.equal(n.get('import-settings').disabled,true);assert.equal(n.get('copy-settings').disabled,true);assert.equal(n.get('clear-settings-json').disabled,true);assert.equal(f.document.activeElement,n.get('settings-json'));assert.deepEqual(plain(f.state),saved);
 }
});

test('JSON検証と確認後に全置換し、未保存入力を破棄するがJSONと移行画面は維持',async()=>{
 const f=homeFixture({notifyOnStore:true});await flush();const n=f.nodes,core=f.c.HikikomoriNote;
 n.get('nav-transfer').fire('click');n.get('settings-json').value='{}';n.get('settings-json').fire('input');assert.equal(n.get('import-settings').disabled,true);
 const target={...settingsData(),enabled:false,mode:'severe',noteUserId:'imported',...groups(['new'])},json=core.exportSettings(target);
 n.get('settings-json').value=json;n.get('settings-json').fire('input');assert.equal(n.get('import-settings').disabled,false);
 n.get('note-user').value='draft';n.get('note-user').fire('input');n.get('favorite-destination').value='group2';n.get('favorite-destination').fire('change');
 f.options.confirm=()=>false;n.get('import-settings').fire('click');await flush();assert.equal(f.state.noteUserId,'ruminar');
 f.options.confirm=()=>true;n.get('import-settings').fire('click');await flush();
 assert.equal(f.state.noteUserId,'imported');assert.equal(f.state.enabled,false);assert.equal(n.get('note-user').value,'imported');assert.equal(n.get('favorite-destination').value,'');
 assert.equal(n.get('settings-json').value,json);assert.equal(n.get('panel-transfer').hidden,false);assert.deepEqual(f.moves,[]);assert.match(n.get('transfer-status').textContent,/読み込みました/);
});

test('読み込みの失敗・結果未確認でもJSONと既存設定を維持し、未確認時は再確認を要求',async()=>{
 for(const options of [{saveError:true},{importUnconfirmed:true}]){
  const f=homeFixture(options);await flush();const n=f.nodes;
  const json=f.c.HikikomoriNote.exportSettings({...f.state,noteUserId:'new_user'});n.get('settings-json').value=json;n.get('settings-json').fire('input');
  n.get('import-settings').fire('click');await flush();assert.equal(f.state.noteUserId,'ruminar');assert.equal(n.get('settings-json').value,json);assert.match(n.get('transfer-status').textContent,/完了できません/);
  if(options.importUnconfirmed)assert.equal(n.get('import-settings').disabled,true);
 }
});

test('設定の読み込みは専用ホームのメッセージだけ許可し、note側からの置き換えを拒否',async()=>{
 const f=fixture();let handler,answer;
 const port={onInstalled(){},onStartup(){},onAction(){},onMessage(fn){handler=fn;},isHomeSender:sender=>sender.url==='extension-home',isNoteSender:()=>true};
 const context=vm.createContext({console,HikikomoriNoteBackgroundPlatform:port,HikikomoriNoteRouting:{createController:()=>f.controller}});vm.runInContext(source('src/background.js'),context);await flush();
 const patch={json:f.core.exportSettings({...f.stored,noteUserId:'imported'}),expectedToken:f.core.settingsToken(f.stored)};
 assert.equal(handler({type:'import-settings',patch},{url:'https://note.com/search'},value=>{answer=value;}),false);assert.equal(f.writes,0);assert.equal(answer,undefined);
 assert.equal(handler({type:'import-settings',patch},{url:'extension-home'},value=>{answer=value;}),true);await flush();assert.equal(answer.ok,true);assert.equal(f.stored.noteUserId,'imported');assert.equal(f.writes,1);
});

// 0.2.4: 公式ナビゲーションを返すモードと、独立した支援機能の境界。
test('社会復帰の保存はホームDNRだけ除去し、再起動・OFF・通常復帰でも設定とタグを保持',async()=>{
 const f=fixture({...groups(['keep']),noteUserId:'ruminar',dashboardDisabled:true,noteLogoBrowserBack:true});
 await f.controller.getState();assert.deepEqual(f.rules.map(r=>r.id),[1,2,3,4]);
 await f.controller.save({mode:'social'});assert.deepEqual(f.rules.map(r=>r.id),[3,4]);
 assert.equal(f.stored.noteLogoBrowserBack,true);assert.deepEqual(f.stored.tagGroups[0].tags,['keep']);
 await f.restart().getState();assert.deepEqual(f.rules.map(r=>r.id),[3,4]);
 await f.controller.save({enabled:false});assert.deepEqual(f.rules,[]);assert.equal(f.stored.mode,'social');
 await f.controller.save({enabled:true,dashboardDisabled:false});assert.deepEqual(f.rules,[]);
 for(const mode of ['normal','severe']){await f.controller.save({mode});assert.deepEqual(f.rules.map(r=>r.id),[1,2]);}
});
test('社会復帰への変更と復帰の保存失敗では、元のモード・DNR・タグを復旧',async()=>{
 for(const [before,after] of [['normal','social'],['social','severe']]){
  const f=fixture({mode:before,...groups(['keep'])});await f.controller.getState();const rules=plain(f.rules),stored=plain(f.stored);f.options.fail=true;
  await assert.rejects(f.controller.save({mode:after}));assert.deepEqual(f.rules,rules);assert.deepEqual(f.stored,stored);
 }
});
test('未知・未設定のmodeは通常。旧ストレージを自動移行せずタグを破壊しない',async()=>{
 for(const mode of [undefined,'invalid',true,null]){
  const f=fixture({mode,legacyMode:true,...groups(['keep'])});assert.equal((await f.controller.getState()).mode,'normal');assert.equal(f.writes,0);
  await f.controller.save({dashboardDisabled:true});assert.equal(f.stored.mode,'normal');assert.equal(Object.hasOwn(f.stored,'legacyMode'),false);assert.deepEqual(f.stored.tagGroups[0].tags,['keep']);
 }
});
test('社会復帰ではタグ編集を背景処理でも拒否し、通常に戻せば保存データで再開',async()=>{
 const f=fixture({mode:'social',...groups(['keep'])});
 for(const operation of [{type:'ADD_TAG',tag:'B'},{type:'SELECT_TAG_GROUP'},{type:'RENAME_TAG_GROUP',name:'new',expectedName:''}])await assert.rejects(f.controller.tag({groupId:'group1',...operation}),{code:'MODE_RESTRICTED'});
 assert.equal(f.writes,0);await f.controller.save({mode:'normal'});await f.controller.tag({groupId:'group1',type:'ADD_TAG',tag:'B'});assert.deepEqual(f.stored.tagGroups[0].tags,['keep','B']);
});
test('社会復帰は未確定時も公式サイドバーを隠さず、通常からの切替で全印と狭幅UIを解除',()=>{
 for(const wide of [true,false]){
  const f=uiFixture(logoHeaderHtml+streamingLayout),settings=f.core.readSettings(groups()),root=f.doc.querySelector('main').parentElement,url='https://note.com/following';f.win.wide=wide;
  f.ui.prepareSidebar(url);assert.equal(root.classList.contains('hikikomori-note-navigation-root'),false);
  f.ui.update(settings,url);assert.equal(root.classList.contains('hikikomori-note-navigation-root'),true);
  f.ui.update({...settings,mode:'social'},url);assert.equal(root.classList.contains('hikikomori-note-navigation-root'),false);
  assert.equal(f.doc.querySelector('[class="hikikomori-note-mobile-toggle"]'),null);assert.equal(f.doc.querySelector('[class="hikikomori-note-mobile-panel"]'),null);
  assert.equal(f.doc.querySelector('[class="hikikomori-note-navigation"]'),null);
  f.ui.update(settings,url);assert.equal(root.classList.contains('hikikomori-note-navigation-root'),true);
 }
});
test('3モードの記事・プレビューで作者とTLを分離し重度では作者だけ上詰め、OFFで全撤去',()=>{
 for(const url of ['https://note.com/ruminar/n/n123','https://note.com/preview/n123?prev_access_key=test']){
  const f=authorFixture(),settings=f.core.readSettings(groups()),author=()=>f.doc.querySelector('[class~="hikikomori-note-article-author"]'),following=()=>f.doc.querySelector('[class="hikikomori-note-article-following"]');
  const container=f.doc.createElement('div');container.className='fixed top-24 left-8';const official=f.doc.createElement('div');official.setAttribute('data-testid','side-creator-profile');container.append(official);f.doc.body.append(container);
  for(const mode of ['normal','severe','social','normal']){
   f.ui.update({...settings,mode},url);assert.ok(author());assert.equal(Boolean(following()),mode!=='severe');assert.equal(author().classList.contains('hikikomori-note-article-author-only'),mode==='severe');assert.equal(container.getAttribute('data-hikikomori-note-side-profile-offset'),mode==='severe'?'author-search-only':'author-search');
   f.ui.update({...settings,mode},url);assert.equal(f.doc.querySelectorAll('[class~="hikikomori-note-article-author"]').length,1);
  }
  f.ui.update({...settings,enabled:false},url);assert.equal(author(),null);assert.equal(following(),null);assert.equal(container.hasAttribute('data-hikikomori-note-side-profile-offset'),false);
 }
});
test('社会復帰の設定画面はタグへ入れず、未保存モードは動作を変えず保存後だけ切替',async()=>{
 const f=homeFixture({hash:'#tags',state:{mode:'social',...groups(['keep'])}});await flush();const n=f.nodes;
 assert.equal(n.get('panel-settings').hidden,false);assert.equal(n.get('nav-tags').hidden,true);assert.equal(n.get('panel-intro').hidden,true);assert.equal(n.get('official-home').hidden,false);assert.equal(n.get('official-home').href,'https://note.com/');
 n.get('nav-tags').onclick();assert.equal(n.get('panel-tags').hidden,true);assert.equal(n.get('panel-settings').hidden,false);
 n.get('operation-mode').value='normal';n.get('operation-mode').fire('change');assert.equal(f.state.mode,'social');assert.equal(n.get('nav-tags').hidden,true);assert.match(n.get('operation-mode-help').textContent,/専用ホーム/);
 n.get('settings').fire('submit');await flush();assert.equal(f.state.mode,'normal');assert.equal(n.get('nav-tags').hidden,false);assert.deepEqual(f.state.tagGroups[0].tags,['keep']);assert.deepEqual(f.moves,[]);
 n.get('nav-tags').onclick();n.get('favorite-destination').focus();f.changed({mode:'social'});assert.equal(f.document.activeElement,n.get('nav-settings'));assert.equal(n.get('panel-settings').hidden,false);
});

test('社会復帰でもプロフィールのTLだけ追加し公式情報と関連商品の独立制御を維持',()=>{
 const f=uiFixture('<aside class="w-full lg:w-96"><div id="official-profile"><button data-name="avatar"></button><h1></h1><a href="/ruminar/followings"></a></div></aside><section id="product"><h2 class="sr-only"></h2><div data-aicn-thing-card="true"></div></section>');
 const settings=f.core.readSettings({...groups(),mode:'social'}),aside=f.doc.querySelector('aside'),official=f.doc.getElementById('official-profile'),product=f.doc.getElementById('product');product.querySelector('h2').textContent='関連商品';
 f.ui.update(settings,'https://note.com/ruminar');assert.equal(aside.children.length,1);assert.equal(official.children[0].querySelector('[class~="hikikomori-note-profile-navigation"]').textContent,'フォロー中のTL');assert.equal(official.hasAttribute('data-hikikomori-note-menu-hidden'),false);
 f.ui.update(settings,'https://note.com/ruminar');assert.equal(aside.children.length,1);assert.equal(f.doc.querySelectorAll('[class="hikikomori-note-profile-controls"]').length,1);
 f.ui.update(settings,'https://note.com/tag/AI');assert.equal(aside.children.length,1);assert.equal(product.hasAttribute('data-hikikomori-note-product-hidden'),true);assert.equal(f.doc.querySelector('[data-tag-add]'),null);
 f.ui.update({...settings,enabled:false},'https://note.com/tag/AI');assert.equal(product.hasAttribute('data-hikikomori-note-product-hidden'),false);
});

test('設定メニューは設定を先頭に並べ、タグ直行は#tagsだけ。社会復帰と重度はタグを開かない',async()=>{
 const f=homeFixture();await flush();const n=f.nodes;
 assert.deepEqual(n.get('home-menu').children.map(x=>x.getAttribute('id')),['nav-settings','nav-tags','nav-discovery','nav-authors','nav-transfer']);assert.equal(n.get('panel-settings').hidden,false);
 n.get('home-menu').fire('keydown',{key:'ArrowDown'});assert.equal(n.get('panel-tags').hidden,false);n.get('home-menu').fire('keydown',{key:'Home'});assert.equal(n.get('panel-settings').hidden,false);
 for(const mode of ['normal','social','severe']){
  const direct=homeFixture({hash:'#tags',state:{mode}});await flush();assert.equal(direct.nodes.get('panel-tags').hidden,mode!=='normal');
 }
});

// 2026-10-31: note公式マガジン検索のDOMを参照。名前・IDはテスト用。
const magazineHtml='<main><div class="flex flex-col gap-4 md:grid"><div id="magazine" class="relative mb-[6px] mr-[6px] flex w-[calc(100%-6px)]"><a class="absolute inset-0" title="マガジン" aria-label="マガジン" href="https://note.com/creator/m/m123"></a><div class="before:-z-20 after:-z-10 flex w-full flex-col rounded-lg border border-border-default bg-surface-normal"><div class="flex flex-1 flex-col justify-between gap-3 overflow-hidden p-4"><div class="w-full"><div><h3></h3></div></div><div class="isolate w-full"><div class="flex gap-2 isolate flex-row justify-between"><a data-name="avatar" href="https://note.com/creator"></a><div class="flex items-center gap-1 text-text-success"><span id="magazine-price" class="text-text-success text-sm"><span>¥</span>1,200<span></span></span></div></div></div></div></div></div><div id="free-magazine"></div></div></main>';
function magazineFixture(){const f=uiFixture(magazineHtml),price=f.doc.getElementById('magazine-price');price.children[0].textContent='¥';price.children[1].textContent='1,200';return {...f,card:f.doc.getElementById('magazine'),price};}
test('価格付きマガジンは全モードで1件分を隠し、無料・購入済み例外と設定OFFを維持',()=>{
 for(const mode of ['normal','social','severe']){
  const f=magazineFixture(),settings=f.core.readSettings({...groups(),mode,hidePaidArticles:true}),marker='data-hikikomori-note-paid-hidden',url='https://note.com/search?context=magazine&q=AI';
  f.ui.update(settings,url);assert.equal(f.card.hasAttribute(marker),true);assert.equal(f.doc.getElementById('free-magazine').hasAttribute(marker),false);assert.equal(f.card.parentElement.hasAttribute(marker),false);
  for(const override of [{enabled:false},{hidePaidArticles:false}]){f.ui.update({...settings,...override},url);assert.equal(f.card.hasAttribute(marker),false);f.ui.update(settings,url);}
  f.ui.update(settings,'https://note.com/notes/purchased');assert.equal(f.card.hasAttribute(marker),false);f.ui.update(settings,url);f.ui.stop();assert.equal(f.card.hasAttribute(marker),false);
 }
});
test('許可したマガジン作者は価格付きでも表示し、解除と作者の変更を再評価',()=>{
 const f=magazineFixture(),settings=f.core.readSettings({...groups(),noteUserId:'me',hidePaidArticles:true,authorDisplayRevision:0,authorDisplayRules:[{userId:'creator',displayName:'作者',action:'allow'}]}),url='https://note.com/search?context=magazine&q=AI',marker='data-hikikomori-note-paid-hidden';
 f.ui.update(settings,url);assert.equal(f.card.hasAttribute(marker),false);f.ui.update({...settings,authorDisplayRules:[]},url);assert.equal(f.card.hasAttribute(marker),true);
 f.ui.update(settings,url);assert.equal(f.card.hasAttribute(marker),false);f.card.querySelector('a').href='https://note.com/other/m/m123';f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(f.card.hasAttribute(marker),true);
});
test('後挿入のマガジンと価格変更に追従し、無料化・未知構造・本文・外部リンクを誤判定しない',()=>{
 const url='https://note.com/search?context=magazine&q=AI',marker='data-hikikomori-note-paid-hidden';
 for(const change of [f=>{f.price.textContent='¥0';},f=>{f.price.remove();},f=>{f.card.className='unknown';},f=>{f.card.querySelector('a').href='https://other.test/creator/m/m123';},f=>{f.card.querySelector('a').href='https://note.com/creator';},f=>{const body=f.doc.createElement('article');f.card.parentElement.append(body);body.append(f.card);},f=>{f.price.parentElement.className='unknown';}]){
  const f=magazineFixture(),settings=f.core.readSettings({...groups(),hidePaidArticles:true});f.ui.update(settings,url);assert.equal(f.card.hasAttribute(marker),true);change(f);f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(f.card.hasAttribute(marker),false);
 }
 const f=magazineFixture(),settings=f.core.readSettings({...groups(),hidePaidArticles:true}),parent=f.card.parentElement;f.card.remove();f.ui.update(settings,url);parent.append(f.card);f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(f.card.hasAttribute(marker),true);
});

const profileAmazon='<section class="relative flex rounded-lg border border-border-default bg-surface-normal p-4"><a class="absolute inset-0" title="商品" aria-label="商品" href="https://www.amazon.co.jp/dp/1234567890?tag=test"></a><img alt="商品画像"><div><h3></h3><footer><a href="https://www.amazon.co.jp">Amazon</a></footer></div></section>';
const profileShopItem='<div class="w-full flex relative rounded-lg border border-solid border-border-strong p-4 items-center"><a class="absolute inset-0" title="商品" aria-label="商品" href="https://sample.base.shop/items/123"></a><img><div><h3></h3><span class="text-text-success"></span></div></div>';
const profileShopButton='<a data-name="Button" href="https://creator/store"></a>'.replace('https://creator/store','https://note.com/creator/store');
function profilePromotionFixture(){
 const f=uiFixture('<main id="main-content"><aside class="w-full lg:w-96"><div><button data-name="avatar"></button><h1></h1><a href="https://note.com/creator/followings"></a><a id="bio-amazon" href="https://www.amazon.co.jp/dp/1234567890"></a></div><div class="mt-8 hidden lg:block"><div class="mb-8 flex flex-col items-stretch justify-start gap-4 empty:mb-0" id="amazon-group"><div id="amazon-wrapper">'+profileAmazon+'</div></div><div class="mb-8 flex flex-col items-stretch justify-start gap-4 empty:mb-0" id="shop-group"><div id="shop-wrapper">'+profileShopItem+'</div><div>'+profileShopButton+'</div></div></div></aside><div id="mobile-promotions" class="mt-4 block px-4 empty:hidden lg:hidden"><div class="-mr-4 flex flex-nowrap gap-2 overflow-auto pr-4"><div class="flex items-stretch gap-2"><div class="flex w-72 min-w-72">'+profileAmazon+'</div><div class="flex w-72 min-w-72">'+profileShopItem+'</div><div class="flex w-72 min-w-72">'+profileShopButton+'</div></div></div></div><nav><a id="store-tab" href="https://note.com/creator/store" data-id="NavigationItem"></a></nav><article><a id="article-amazon" href="https://www.amazon.co.jp/dp/1234567890"></a></article></main>');
 for(const price of f.doc.querySelectorAll('span[class]'))if(price.classList.contains('text-text-success'))price.textContent='¥1,500';
 for(const a of f.doc.querySelectorAll('a[data-name="Button"]'))a.textContent='ストアをみる';
 return f;
}
const promotionMarker='data-hikikomori-note-profile-promotion-hidden';
test('作者未許可かつ有料非表示ONだけ、PCと狭幅のAmazon商品・ストア枠を余白ごと隠す',()=>{
 for(const mode of ['normal','social','severe']){
  const f=profilePromotionFixture(),settings=f.core.readSettings({...groups(),mode,noteUserId:'me',hidePaidArticles:true});f.ui.update(settings,'https://note.com/creator');
  for(const id of ['amazon-wrapper','amazon-group','shop-wrapper','shop-group','mobile-promotions'])assert.equal(f.doc.getElementById(id).hasAttribute(promotionMarker),true,id);
  for(const id of ['bio-amazon','article-amazon','store-tab','main-content'])assert.equal(f.doc.getElementById(id).hasAttribute(promotionMarker),false,id);
 }
});
test('作者許可・自己・OFF・未設定・破損設定では販促を隠さず、許可解除で再評価',()=>{
 const f=profilePromotionFixture(),settings=f.core.readSettings({...groups(),noteUserId:'me',hidePaidArticles:true}),url='https://note.com/creator';
 for(const patch of [{enabled:false},{hidePaidArticles:false},{noteUserId:''},{noteUserId:'creator'},{authorWarning:'broken'},{authorDisplayRules:[{userId:'creator',displayName:'作者',action:'allow'}]}]){
  f.ui.update(settings,url);assert.equal(f.doc.getElementById('shop-group').hasAttribute(promotionMarker),true);f.ui.update({...settings,...patch},url);assert.equal(f.doc.getElementById('shop-group').hasAttribute(promotionMarker),false);
 }
 f.ui.update({...settings,authorDisplayRules:[{userId:'creator',displayName:'作者',action:'hide'}]},url);assert.equal(f.doc.getElementById('shop-group').hasAttribute(promotionMarker),true);
});
test('販促の後挿入・構造変更・作者移動・停止で再評価し、未知の枠や混在コンテンツを隠さない',()=>{
 const f=profilePromotionFixture(),settings=f.core.readSettings({...groups(),noteUserId:'me',hidePaidArticles:true}),url='https://note.com/creator',group=f.doc.getElementById('shop-group'),wrapper=f.doc.getElementById('shop-wrapper'),parent=group.parentElement;
 group.remove();f.ui.update(settings,url);parent.append(group);f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(group.hasAttribute(promotionMarker),true);
 const unknown=f.doc.createElement('p');group.append(unknown);f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(group.hasAttribute(promotionMarker),false);assert.equal(unknown.hasAttribute(promotionMarker),false);assert.equal(wrapper.hasAttribute(promotionMarker),true);
 f.doc.getElementById('amazon-wrapper').querySelector('a').href='https://www.amazon.co.jp.evil.test/dp/1234567890';f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(f.doc.getElementById('amazon-group').hasAttribute(promotionMarker),false);
 f.ui.update(settings,'https://note.com/other');assert.equal(wrapper.hasAttribute(promotionMarker),false);f.ui.update(settings,url);assert.equal(wrapper.hasAttribute(promotionMarker),true);f.ui.stop();assert.equal(wrapper.hasAttribute(promotionMarker),false);
});
test('販促カードの本文内・未知の親・記事画面・ストア直接表示は変更しない',()=>{
 for(const url of ['https://note.com/creator/n/n123','https://note.com/creator/store','https://note.com/search']){
  const f=profilePromotionFixture(),settings=f.core.readSettings({...groups(),noteUserId:'me',hidePaidArticles:true});f.ui.update(settings,url);assert.equal(f.doc.getElementById('shop-group').hasAttribute(promotionMarker),false);
 }
 const f=profilePromotionFixture(),settings=f.core.readSettings({...groups(),noteUserId:'me',hidePaidArticles:true});f.doc.getElementById('shop-group').className='unknown';f.doc.getElementById('amazon-wrapper').querySelector('section').className='unknown';f.ui.update(settings,'https://note.com/creator');assert.equal(f.doc.getElementById('shop-wrapper').hasAttribute(promotionMarker),false);assert.equal(f.doc.getElementById('amazon-group').hasAttribute(promotionMarker),false);
});

test('販促は作者設定と同じ識別を使い、TL用asideクラスがないプロフィールでも隠す',()=>{
 const f=profilePromotionFixture(),settings=f.core.readSettings({...groups(),noteUserId:'me',hidePaidArticles:true}),url='https://note.com/creator';
 f.doc.querySelector('aside').className='profile-layout';f.ui.update(settings,url);
 assert.ok(f.doc.querySelector('[class="hikikomori-note-author-profile"]'));assert.equal(f.doc.getElementById('shop-group').hasAttribute(promotionMarker),true);assert.equal(f.doc.getElementById('amazon-group').hasAttribute(promotionMarker),true);
 f.ui.update({...settings,authorDisplayRules:[{userId:'creator',displayName:'作者',action:'allow'}]},url);assert.equal(f.doc.getElementById('shop-group').hasAttribute(promotionMarker),false);
 f.doc.querySelector('h1').remove();f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(f.doc.getElementById('amazon-group').hasAttribute(promotionMarker),false);
});

function membershipPlansFixture(){
 const f=profilePromotionFixture(),section=f.doc.createElement('section'),heading=f.doc.createElement('h2'),link=f.doc.createElement('a');link.href='https://note.com/creator/membership';heading.append(link);section.append(heading);
 const intro=f.doc.createElement('div');intro.setAttribute('id','membership-intro');section.append(intro);
 const list=f.doc.createElement('div');list.className='my-4 flex flex-col gap-4';list.setAttribute('id','membership-plans');section.append(list);f.doc.querySelector('aside').append(section);
 function plan(text='参加手続きへ',price='¥500 / 月'){
  const card=f.doc.createElement('div');card.className='relative';const join=f.doc.createElement('a');join.className='absolute inset-0';join.href='https://note.com/creator/membership/join';const h=f.doc.createElement('h3'),amount=f.doc.createElement('p'),button=f.doc.createElement('button');amount.className='font-bold text-text-success text-xs';amount.textContent=price;button.setAttribute('data-name','Button');button.textContent=text;button.disabled=text==='募集終了';card.append(join,h,amount,button);return card;
 }
 return {...f,list,section,intro,plan};
}
test('作者ホームの有料参加プランは募集終了も一覧と区切り線ごと隠し、紹介欄と許可作者は残す',()=>{
 for(const mode of ['normal','social','severe']){
  const f=membershipPlansFixture(),a=f.plan(),b=f.plan('募集終了','¥7,980 / 月'),hr=f.doc.createElement('hr');hr.className='border-border-default';f.list.append(a,hr,b);
  const settings=f.core.readSettings({...groups(),mode,noteUserId:'me',hidePaidArticles:true}),url='https://note.com/creator';f.ui.update(settings,url);
  assert.equal(f.list.hasAttribute(promotionMarker),true);assert.equal(a.hasAttribute(promotionMarker),true);assert.equal(b.hasAttribute(promotionMarker),true);assert.equal(f.intro.hasAttribute(promotionMarker),false);assert.equal(f.section.hasAttribute(promotionMarker),false);
  for(const patch of [{enabled:false},{hidePaidArticles:false},{noteUserId:'creator'},{authorDisplayRules:[{userId:'creator',displayName:'作者',action:'allow'}]}]){f.ui.update({...settings,...patch},url);assert.equal(f.list.hasAttribute(promotionMarker),false);assert.equal(a.hasAttribute(promotionMarker),false);f.ui.update(settings,url);}
  f.ui.update(settings,'https://note.com/creator/membership');assert.equal(f.list.hasAttribute(promotionMarker),false);
 }
});
test('後挿入プランを隠し、無料プラン・未知の子が混ざる一覧や本文は丸ごと隠さない',()=>{
 const f=membershipPlansFixture(),settings=f.core.readSettings({...groups(),noteUserId:'me',hidePaidArticles:true}),url='https://note.com/creator';f.ui.update(settings,url);assert.equal(f.list.hasAttribute(promotionMarker),false);
 const a=f.plan();f.list.append(a);f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(f.list.hasAttribute(promotionMarker),true);
 const free=f.plan('参加手続きへ','¥0 / 月');f.list.append(free);f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(f.list.hasAttribute(promotionMarker),false);assert.equal(a.hasAttribute(promotionMarker),true);assert.equal(free.hasAttribute(promotionMarker),false);
 const unknown=f.doc.createElement('p');f.list.append(unknown);f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(unknown.hasAttribute(promotionMarker),false);
 f.doc.querySelector('article').append(f.section);f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(a.hasAttribute(promotionMarker),false);
});
test('参加先の作者・見出し・月額・ボタン・一覧構造を確認できないプランは非表示にしない',()=>{
 for(const change of [f=>{f.list.querySelector('a').href='https://note.com/other/membership/join';},f=>{f.section.querySelector('h2').remove();},f=>{f.list.querySelector('p').textContent='¥500';},f=>{f.list.querySelector('button').textContent='別の操作';},f=>{f.list.className='unknown';}]){
  const f=membershipPlansFixture(),card=f.plan();f.list.append(card);change(f);f.ui.update(f.core.readSettings({...groups(),noteUserId:'me',hidePaidArticles:true}),'https://note.com/creator');assert.equal(card.hasAttribute(promotionMarker),false);assert.equal(f.list.hasAttribute(promotionMarker),false);
 }
});

test('作者の/all・/magazines・/likes・/archivesで参加プラン制御と許可・解除・直接表示の境界を維持',()=>{
 for(const mode of ['normal','social','severe']){
  const f=membershipPlansFixture(),card=f.plan(),settings=f.core.readSettings({...groups(),mode,noteUserId:'me',hidePaidArticles:true});f.list.append(card);
  for(const url of ['https://note.com/creator/all','https://note.com/creator/all/?page=2#top','https://note.com/creator/magazines','https://note.com/creator/magazines/?page=2#top','https://note.com/creator/likes','https://note.com/creator/likes/?page=2#top','https://note.com/creator/archives','https://note.com/creator/archives/?page=2#top']){
   f.ui.update(settings,url);assert.equal(f.list.hasAttribute(promotionMarker),true);assert.equal(card.hasAttribute(promotionMarker),true);assert.equal(f.intro.hasAttribute(promotionMarker),false);
   f.ui.update({...settings,authorDisplayRules:[{userId:'creator',displayName:'作者',action:'allow'}]},url);assert.equal(f.list.hasAttribute(promotionMarker),false);assert.equal(card.hasAttribute(promotionMarker),false);
   f.ui.update({...settings,hidePaidArticles:false},url);assert.equal(f.list.hasAttribute(promotionMarker),false);
  }
  f.ui.update(settings,'https://note.com/creator/all');f.ui.update(settings,'https://note.com/creator/membership');assert.equal(f.list.hasAttribute(promotionMarker),false);assert.equal(card.hasAttribute(promotionMarker),false);
 }
});

test('ストアを作者ページとして認識し、独自TL導線だけ追加。商品枠やプランは非表示にしない',()=>{
 for(const mode of ['normal','social','severe']){
  const f=membershipPlansFixture(),settings=f.core.readSettings({...groups(),mode,noteUserId:'me',hidePaidArticles:true}),card=f.plan();f.list.append(card);
  for(const url of ['https://note.com/creator/store','https://note.com/creator/store/?page=2']){
   assert.equal(f.core.pageKind(url).type,'profile');assert.equal(f.core.pageKind(url).user,'creator');f.ui.update(settings,url);
   const navigation=f.doc.querySelector('[class~="hikikomori-note-profile-navigation"]');assert.equal(Boolean(navigation),mode!=='severe');if(navigation)assert.equal(navigation.querySelector('a').href,'https://note.com/following');
   assert.ok(f.doc.querySelector('[class="hikikomori-note-author-profile"]'));for(const id of ['shop-group','amazon-group','mobile-promotions','membership-plans'])assert.equal(f.doc.getElementById(id).hasAttribute(promotionMarker),false,id);assert.equal(card.hasAttribute(promotionMarker),false);
  }
  f.ui.update({...settings,enabled:false},'https://note.com/creator/store');assert.equal(f.doc.querySelector('[class~="hikikomori-note-profile-navigation"]'),null);
 }
 const f=fixture();for(const url of ['https://note.com/creator/store/item','https://other.test/creator/store'])assert.equal(f.core.pageKind(url),null);
});

test('社会復帰の有料非表示ONだけホームのおすすめメンバーシップをCSSで先行非表示にする',()=>{
 const f=uiFixture('<html><body><main id="main-content"></main></body></html>'),root=f.doc.querySelector('html');f.doc.documentElement=root;
 const settings=f.core.readSettings({...groups(),mode:'social',hidePaidArticles:true}),marker='data-hikikomori-note-home-paid-hidden';
 assert.equal(f.doc.querySelector('[data-testid="recommended-memberships"]'),null);f.ui.update(settings,'https://note.com/?x=1#top');assert.equal(root.hasAttribute(marker),true);
 const line=f.doc.createElement('div');line.className='mb-5';const padding=f.doc.createElement('div');padding.className='px-4 lg:px-0';const recommendations=f.doc.createElement('div');recommendations.setAttribute('data-testid','recommended-memberships');padding.append(recommendations);line.append(padding);f.doc.querySelector('main').append(line);f.ui.invalidatePaidCards();f.ui.update(settings,'https://note.com/?x=1#top');assert.equal(root.hasAttribute(marker),true);assert.equal(line.isConnected,true);
 for(const patch of [{enabled:false},{hidePaidArticles:false},{mode:'normal'},{mode:'severe'}]){f.ui.update({...settings,...patch},'https://note.com/');assert.equal(root.hasAttribute(marker),false);f.ui.update(settings,'https://note.com/');}
 for(const url of ['https://note.com/following','https://note.com/search','https://note.com/nontsu','https://note.com/notes/purchased','https://other.test/']){f.ui.update(settings,url);assert.equal(root.hasAttribute(marker),false);f.ui.update(settings,'https://note.com/');}
 f.ui.stop();assert.equal(root.hasAttribute(marker),false);
});
test('ホームのおすすめメンバーシップは作者許可・自己設定・記事おすすめ設定から独立して行単位で隠す',()=>{
 const f=uiFixture('<html><body></body></html>');f.doc.documentElement=f.doc.querySelector('html');
 const settings=f.core.readSettings({...groups(),mode:'social',hidePaidArticles:true,hideArticleRecommendations:false,noteUserId:'me',authorDisplayRevision:0,authorDisplayRules:[{userId:'creator',displayName:'作者',action:'allow'}]});
 f.ui.update(settings,'https://note.com/');assert.equal(f.doc.documentElement.hasAttribute('data-hikikomori-note-home-paid-hidden'),true);
 const replacement=f.doc.createElement('html');f.doc.root.append(replacement);const old=f.doc.documentElement;f.doc.documentElement=replacement;f.ui.update(settings,'https://note.com/');assert.equal(old.hasAttribute('data-hikikomori-note-home-paid-hidden'),false);assert.equal(replacement.hasAttribute('data-hikikomori-note-home-paid-hidden'),true);
});

const homeArticleHtml='<main><div id="home-list" class="relative flex overflow-x-auto overflow-y-hidden gap-2"><div id="paid-slot" class="h-auto shrink-0 w-36 sm:w-48"><div id="home-paid-card" class="relative w-full border-b-0 py-0"><div class="flex w-full rounded md:rounded-lg bg-surface-normal [grid-row:2] min-w-0 flex-col"><a class="absolute inset-0" title="記事" aria-label="記事" href="https://note.com/creator/n/n123"></a><div><h3></h3><div><div><span class="text-text-success text-sm" id="home-price"><span></span><span></span></span></div></div><a data-name="avatar" href="https://note.com/creator"></a></div></div></div></div><div id="free-slot" class="h-auto shrink-0 w-36 sm:w-48"><div class="relative w-full"><div class="flex w-full bg-surface-normal [grid-row:2] min-w-0"><a class="absolute inset-0" title="無料" aria-label="無料" href="https://note.com/free/n/n234"></a><h3></h3><a data-name="avatar" href="https://note.com/free"></a></div></div></div></div></main>';
function homeArticleFixture(){const f=uiFixture(homeArticleHtml),price=f.doc.getElementById('home-price');price.children[0].textContent='¥';price.children[1].textContent='300';return f;}
test('公式ホームの価格付き記事は横並びの1件分ごと隠し、無料と周辺一覧を残す',()=>{
 const f=homeArticleFixture(),settings=f.core.readSettings({...groups(),mode:'social',hidePaidArticles:true}),slot=f.doc.getElementById('paid-slot'),card=f.doc.getElementById('home-paid-card'),url='https://note.com/?test=1#top';
 f.ui.update(settings,url);assert.equal(slot.hasAttribute(paidMarker),true);for(const id of ['home-list','free-slot'])assert.equal(f.doc.getElementById(id).hasAttribute(paidMarker),false);assert.equal(card.hasAttribute(paidMarker),false);
 for(const patch of [{hidePaidArticles:false},{enabled:false}]){f.ui.update({...settings,...patch},url);assert.equal(slot.hasAttribute(paidMarker),false);f.ui.update(settings,url);}
 f.ui.update(settings,'https://note.com/search');assert.equal(slot.hasAttribute(paidMarker),false);f.ui.update(settings,url);f.ui.stop();assert.equal(slot.hasAttribute(paidMarker),false);
});
test('ホームの有料記事も許可作者は表示。許可解除・価格変更・後挿入を再評価',()=>{
 const f=homeArticleFixture(),settings=f.core.readSettings({...groups(),mode:'social',hidePaidArticles:true,noteUserId:'me',authorDisplayRevision:0,authorDisplayRules:[{userId:'creator',displayName:'作者',action:'allow'}]}),slot=f.doc.getElementById('paid-slot'),url='https://note.com/';
 f.ui.update(settings,url);assert.equal(slot.hasAttribute(paidMarker),false);const hidden={...settings,authorDisplayRules:[]};f.ui.update(hidden,url);assert.equal(slot.hasAttribute(paidMarker),true);
 f.doc.getElementById('home-price').textContent='¥0';f.ui.invalidatePaidCards();f.ui.update(hidden,url);assert.equal(slot.hasAttribute(paidMarker),false);
 f.doc.getElementById('home-price').textContent='¥1,200〜';const parent=slot.parentElement;slot.remove();f.ui.invalidatePaidCards();f.ui.update(hidden,url);parent.append(slot);f.ui.invalidatePaidCards();f.ui.update(hidden,url);assert.equal(slot.hasAttribute(paidMarker),true);
});
test('ホームの通常グリッドも同じ価格判定を使い、鍵のみの会員限定カードも隠す',()=>{
 const f=homeArticleFixture(),slot=f.doc.getElementById('paid-slot'),card=f.doc.getElementById('home-paid-card'),settings=f.core.readSettings({...groups(),mode:'social',hidePaidArticles:true});slot.className='grid-cell';
 f.ui.update(settings,'https://note.com/');assert.equal(card.hasAttribute(paidMarker),true);assert.equal(slot.hasAttribute(paidMarker),false);
 f.doc.getElementById('home-price').remove();const svg=f.doc.createElement('svg'),path=f.doc.createElement('path');path.setAttribute('d',membershipLockPath);svg.append(path);card.querySelector('h3').append(svg);f.ui.invalidatePaidCards();f.ui.update(settings,'https://note.com/');assert.equal(card.hasAttribute(paidMarker),true);
});
test('ホームの新カードも本文内・別origin・未知構造・購入済みでは隠さない',()=>{
 for(const change of [f=>{f.doc.getElementById('home-paid-card').querySelector('a').href='https://other.test/creator/n/n123';},f=>{f.doc.getElementById('home-paid-card').children[0].className='unknown';},f=>{const article=f.doc.createElement('article');const slot=f.doc.getElementById('paid-slot');slot.parentElement.append(article);article.append(slot);}]){
  const f=homeArticleFixture();change(f);f.ui.update(f.core.readSettings({...groups(),mode:'social',hidePaidArticles:true}),'https://note.com/');assert.equal(f.doc.getElementById('paid-slot').hasAttribute(paidMarker),false);
 }
 const f=homeArticleFixture();f.ui.update(f.core.readSettings({...groups(),mode:'social',hidePaidArticles:true}),'https://note.com/notes/purchased');assert.equal(f.doc.getElementById('paid-slot').hasAttribute(paidMarker),false);
});

const homeBannerHtml='<main><div id="banner-row" class="mb-5"><div class="px-4 lg:px-0"><div id="home-banner" class="relative mx-auto max-w-[960px]"><img alt="運営のお知らせ" width="960" height="158" src="https://assets.st-note.com/poc-image/manual/production/campaign.png"><div class="absolute inset-0"></div><a class="absolute inset-0" aria-label="運営のお知らせ" title="運営のお知らせ" href="https://note.com/topic/campaign" target="_blank"></a></div></div></div><div id="home-posts"></div></main>';
const homeBannerMarker='data-hikikomori-note-home-banner-hidden';
test('公式ホームの運営バナーはおすすめ非表示だけで行と余白を隠し、設定解除・OFF・離脱・停止で復元',()=>{
 const f=uiFixture(homeBannerHtml),settings=f.core.readSettings({...groups(),mode:'social',hideArticleRecommendations:true,hidePaidArticles:false}),row=f.doc.getElementById('banner-row'),url='https://note.com/?x=1#top';
 f.ui.update(settings,url);assert.equal(row.hasAttribute(homeBannerMarker),true);assert.equal(f.doc.getElementById('home-posts').hasAttribute(homeBannerMarker),false);
 for(const patch of [{hideArticleRecommendations:false},{enabled:false}]){f.ui.update({...settings,...patch},url);assert.equal(row.hasAttribute(homeBannerMarker),false);f.ui.update(settings,url);}
 for(const target of ['https://note.com/search','https://note.com/nontsu','https://note.com/notes','https://other.test/']){f.ui.update(settings,target);assert.equal(row.hasAttribute(homeBannerMarker),false);f.ui.update(settings,url);}
 f.ui.stop();assert.equal(row.hasAttribute(homeBannerMarker),false);
});
test('運営バナーの後挿入・画像と文言の変更に追従し、未知の混在内容は丸ごと隠さない',()=>{
 const f=uiFixture(homeBannerHtml),settings=f.core.readSettings({...groups(),mode:'social',hideArticleRecommendations:true}),row=f.doc.getElementById('banner-row'),parent=row.parentElement,banner=f.doc.getElementById('home-banner'),url='https://note.com/';row.remove();f.ui.update(settings,url);parent.prepend(row);f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(row.hasAttribute(homeBannerMarker),true);
 const img=banner.querySelector('img');img.setAttribute('alt','次のキャンペーン');img.setAttribute('src','https://assets.st-note.com/poc-image/manual/production/next.png');banner.querySelector('a').setAttribute('title','次のキャンペーン');f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(row.hasAttribute(homeBannerMarker),true);
 const unknown=f.doc.createElement('p');row.append(unknown);f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(row.hasAttribute(homeBannerMarker),false);assert.equal(banner.hasAttribute(homeBannerMarker),true);assert.equal(unknown.hasAttribute(homeBannerMarker),false);
});
test('本文や未知の画像・外部リンク・未知構造は運営バナーと判定しない',()=>{
 for(const change of [f=>{f.doc.querySelector('img').setAttribute('src','https://assets.st-note.com/production/uploads/images/user.png');},f=>{f.doc.querySelector('img').setAttribute('src','https://assets.st-note.com.evil.test/poc-image/manual/production/x.png');},f=>{f.doc.querySelector('a').href='https://note.com.evil.test/topic/campaign';},f=>{f.doc.getElementById('home-banner').className='unknown';},f=>{const article=f.doc.createElement('article'),row=f.doc.getElementById('banner-row');row.parentElement.append(article);article.append(row);}]){
  const f=uiFixture(homeBannerHtml);change(f);f.ui.update(f.core.readSettings({...groups(),mode:'social',hideArticleRecommendations:true,hidePaidArticles:true}),'https://note.com/');assert.equal(f.doc.getElementById('banner-row').hasAttribute(homeBannerMarker),false);assert.equal(f.doc.getElementById('home-banner').hasAttribute(homeBannerMarker),false);
 }
 const f=uiFixture(homeBannerHtml);f.ui.update(f.core.readSettings({...groups(),mode:'social',hideArticleRecommendations:false,hidePaidArticles:true}),'https://note.com/');assert.equal(f.doc.getElementById('banner-row').hasAttribute(homeBannerMarker),false);
});

function pinnedPaidFixture(){
 const f=homeArticleFixture(),card=f.doc.getElementById('home-paid-card'),slot=f.doc.getElementById('paid-slot');
 card.className='relative w-full grid grid-rows-subgrid gap-y-1 [grid-row:span_2] border-b py-2';slot.className='contents';
 const pin=f.doc.createElement('div');pin.textContent='固定された記事';card.prepend(pin);return {...f,card,slot,pin};
}

const pinnableHeaderHtml=logoHeaderHtml.replace('data-header-state="navbar"','data-header-state="navbar" class="relative with-navbar-layout_navbarContainer__test with-navbar-layout_creatorRowOnly__test" style="transform: translateY(-65px)"');
const headerPinnedMarker='data-hikikomori-note-header-pinned';
test('ヘッダ常時表示は初期OFF。全モードで公式ヘッダだけ印を付け、解除・OFF・停止で公式状態を残す',()=>{
 for(const mode of ['normal','social','severe']){
  const f=uiFixture(pinnableHeaderHtml+'<article>'+pinnableHeaderHtml+'</article>'),header=f.doc.querySelector('header'),original=header.getAttribute('style'),settings=f.core.readSettings({...groups(),mode}),url='https://note.com/creator/n/n123';
  f.ui.update(settings,url);assert.equal(header.hasAttribute(headerPinnedMarker),false);
  const active={...settings,keepNoteHeaderVisible:true};f.ui.update(active,url);assert.equal(header.hasAttribute(headerPinnedMarker),true);
  assert.equal(f.doc.querySelector('article').querySelector('header').hasAttribute(headerPinnedMarker),false);
  for(const patch of [{enabled:false},{keepNoteHeaderVisible:false}]){f.ui.update({...active,...patch},url);assert.equal(header.hasAttribute(headerPinnedMarker),false);f.ui.update(active,url);}
  assert.equal(header.getAttribute('style'),original);assert.match(header.className,/creatorRowOnly/);
  f.ui.stop();assert.equal(header.hasAttribute(headerPinnedMarker),false);assert.equal(header.getAttribute('style'),original);
 }
 const css=source('src/content.css');assert.match(css,/@media screen\s*\{\s*header\[data-hikikomori-note-header-pinned\]\s*\{\s*position: sticky !important;\s*top: 0 !important;\s*transform: none !important;/);
});
test('スクロールのnavbar→creator-row-only→navbarでもヘッダ常時表示を外さず、隠れた状態からONにできる',()=>{
 for(const initial of ['navbar','creator-row-only']){
  const f=uiFixture(pinnableHeaderHtml.replace('data-header-state="navbar"',`data-header-state="${initial}"`)),header=f.doc.querySelector('header'),settings=f.core.readSettings({...groups(),keepNoteHeaderVisible:true}),url='https://note.com/ruminar/n/na68901f3be0b';
  for(const state of [initial,'creator-row-only','navbar']){
   header.setAttribute('data-header-state',state);f.ui.update(settings,url);assert.equal(header.hasAttribute(headerPinnedMarker),true,state);
  }
  header.setAttribute('data-header-state','creator-row-only');f.ui.update({...settings,enabled:false},url);assert.equal(header.hasAttribute(headerPinnedMarker),false);
 }
});
test('ヘッダ後生成・差し替え・公式クラス変更・SPA移動に対応し、未知の構造と外部では解除',()=>{
 const f=uiFixture(pinnableHeaderHtml),settings=f.core.readSettings({...groups(),keepNoteHeaderVisible:true}),header=f.doc.querySelector('header'),parent=header.parentElement;
 header.remove();f.ui.update(settings,'https://note.com/following');parent.append(header);f.ui.update(settings,'https://note.com/following');assert.equal(header.hasAttribute(headerPinnedMarker),true);
 header.className='with-navbar-layout_navbarContainer__new with-navbar-layout_creatorRowOnly__new';
 for(const url of ['https://note.com/search','https://note.com/tag/AI','https://note.com/creator','https://note.com/','https://note.com/preview/n123']){f.win.wide=false;f.ui.update(settings,url);assert.equal(header.hasAttribute(headerPinnedMarker),true);}
 f.ui.update(settings,'https://other.test/');assert.equal(header.hasAttribute(headerPinnedMarker),false);
 f.ui.update(settings,'https://note.com/search');const replacement=f.doc.createElement('header');replacement.className=header.className;replacement.setAttribute('data-header-state','navbar');while(header.children.length)replacement.append(header.children[0]);header.remove();parent.append(replacement);f.ui.update(settings,'https://note.com/search');assert.equal(header.hasAttribute(headerPinnedMarker),false);assert.equal(replacement.hasAttribute(headerPinnedMarker),true);
 replacement.className='unknown';f.ui.update(settings,'https://note.com/search');assert.equal(replacement.hasAttribute(headerPinnedMarker),false);
});
test('スクロール状態が変わっても全モードで歯車とロゴ識別を維持する',()=>{
 for(const mode of ['normal','social','severe']){
  const f=uiFixture(pinnableHeaderHtml),header=f.doc.querySelector('header'),logo=f.doc.querySelector('a'),settings=f.core.readSettings({...groups(),mode,noteLogoBrowserBack:true,keepNoteHeaderVisible:true}),url='https://note.com/ruminar/n/na68901f3be0b';
  f.ui.update(settings,url);const gear=f.doc.querySelector('[class="hikikomori-note-header-settings"]');assert.ok(gear);
  for(const state of ['creator-row-only','navbar','creator-row-only']){
   header.setAttribute('data-header-state',state);f.ui.update(settings,url);assert.equal(f.isLogo(logo,url),true);assert.equal(gear.isConnected,true);assert.equal(f.doc.querySelector('[class="hikikomori-note-header-settings"]'),gear);
  }
  f.ui.update({...settings,keepNoteHeaderVisible:false},url);assert.equal(gear.isConnected,true);assert.equal(header.hasAttribute(headerPinnedMarker),false);
  f.ui.update({...settings,enabled:false},url);assert.equal(gear.isConnected,false);
 }
 const css=source('src/content.css');assert.match(css,/header\[data-hikikomori-note-header-pinned\] > div\[class\*="with-navbar-layout_creatorRow__"\]\s*\{\s*display: none !important;/);
});
test('狭幅スクロールで☰・開いたメニュー・補完検索の入力を再生成せず、広幅復帰とOFFで撤去',()=>{
 const f=uiFixture(pinnableHeaderHtml+sidebarHtml),header=f.doc.querySelector('header'),settings=f.core.readSettings({...groups(['AI']),keepNoteHeaderVisible:true,noteLogoBrowserBack:true}),url='https://note.com/following';f.doc.querySelector('aside').width=0;f.win.wide=false;
 f.ui.update(settings,url);const button=f.doc.querySelector('[class="hikikomori-note-mobile-toggle"]'),panel=f.doc.querySelector('[class="hikikomori-note-mobile-panel"]'),input=panel.querySelector('input[name="q"]');button.onclick();input.value='入力中';
 for(const state of ['creator-row-only','navbar','creator-row-only']){
  header.setAttribute('data-header-state',state);f.ui.update(settings,url);assert.equal(f.doc.querySelector('[class="hikikomori-note-mobile-toggle"]'),button);assert.equal(button.getAttribute('aria-expanded'),'true');assert.equal(panel.hidden,false);assert.equal(input.isConnected,true);assert.equal(input.value,'入力中');
 }
 f.doc.querySelector('aside').width=182;f.win.wide=true;f.ui.update(settings,url);assert.equal(button.isConnected,false);assert.equal(panel.isConnected,false);
 f.doc.querySelector('aside').width=0;f.win.wide=false;f.ui.update(settings,url);assert.ok(f.doc.querySelector('[class="hikikomori-note-mobile-toggle"]'));f.ui.update({...settings,enabled:false},url);assert.equal(f.doc.querySelector('[class="hikikomori-note-mobile-toggle"]'),null);
});
test('ヘッダ状態が変わっても公式検索欄のクリアボタンを維持する',()=>{
 const html=searchHeaderHtml.replace('data-header-state="navbar"','data-header-state="navbar" class="with-navbar-layout_navbarContainer__test"'),f=uiFixture(html),header=f.doc.querySelector('header'),settings=f.core.readSettings({...groups(),keepNoteHeaderVisible:true}),url='https://note.com/search?q=AI';
 f.ui.update(settings,url);const button=f.doc.querySelector('[class="hikikomori-note-search-clear"]');assert.ok(button);
 header.setAttribute('data-header-state','creator-row-only');f.ui.update(settings,url);assert.equal(button.isConnected,true);assert.equal(f.doc.querySelector('[class="hikikomori-note-search-clear"]'),button);
});
test('ヘッダ設定の保存・再起動・失敗・他タブ同期で既存のタグや未保存入力を保持する',async()=>{
 const f=fixture({...groups(['keep'])});assert.equal((await f.controller.getState()).keepNoteHeaderVisible,false);
 await assert.rejects(f.controller.save({keepNoteHeaderVisible:'true'}));assert.equal(f.writes,0);
 await f.controller.save({keepNoteHeaderVisible:true});assert.equal((await f.restart().getState()).keepNoteHeaderVisible,true);assert.deepEqual(f.stored.tagGroups[0].tags,['keep']);
 f.options.fail=true;await assert.rejects(f.controller.save({keepNoteHeaderVisible:false}));assert.equal(f.stored.keepNoteHeaderVisible,true);
 const h=homeFixture();await flush();const checkbox=h.nodes.get('keep-note-header-visible');assert.equal(checkbox.checked,false);
 checkbox.checked=true;checkbox.fire('change');h.changed({keepNoteHeaderVisible:false,noteUserId:'remote'});assert.equal(checkbox.checked,true);
 h.nodes.get('settings').fire('submit');await flush();assert.equal(h.state.keepNoteHeaderVisible,true);assert.equal(h.state.noteUserId,'remote');
 h.changed({keepNoteHeaderVisible:false});assert.equal(checkbox.checked,false);
});
const profileFixedBarHtml='<div id="profile-fixed-bar" class="visible fixed top-0 left-0 z-[11] w-full transition-transform" style="transform: translateY(0)"><div class="grid min-h-[49px] border-b bg-background-primary"><button data-name="avatar"></button><nav><h2>作者のコンテンツナビゲーション</h2><a data-id="NavigationItem" href="https://note.com/creator">ホーム</a><a data-id="NavigationItem" href="https://note.com/creator/all">記事</a></nav></div></div>';
const profileFixedBarMarker='data-hikikomori-note-profile-fixed-bar-hidden';
test('ヘッダ常時表示中は作者固定バーだけ隠し、通常のタブと公式styleを保持。解除・OFF・離脱・停止で戻す',()=>{
 for(const mode of ['normal','social','severe']){
  const f=uiFixture(pinnableHeaderHtml+profileFixedBarHtml+'<nav id="original-tabs"><a href="https://note.com/creator/all">記事</a></nav>'),bar=f.doc.getElementById('profile-fixed-bar'),settings=f.core.readSettings({...groups(),mode,keepNoteHeaderVisible:true}),url='https://note.com/creator';
  f.ui.update({...settings,keepNoteHeaderVisible:false},url);assert.equal(bar.hasAttribute(profileFixedBarMarker),false);
  f.ui.update(settings,url);assert.equal(bar.hasAttribute(profileFixedBarMarker),true);assert.equal(f.doc.getElementById('original-tabs').hasAttribute(profileFixedBarMarker),false);assert.equal(f.doc.querySelector('style'),null);
  f.win.wide=false;f.ui.update(settings,url);assert.equal(bar.hasAttribute(profileFixedBarMarker),true);assert.equal(bar.getAttribute('style'),'transform: translateY(0)');
  for(const target of ['https://note.com/creator/all','https://note.com/creator/archives','https://note.com/creator/store']){f.ui.update(settings,target);assert.equal(bar.hasAttribute(profileFixedBarMarker),true);}
  for(const patch of [{enabled:false},{keepNoteHeaderVisible:false}]){f.ui.update({...settings,...patch},url);assert.equal(bar.hasAttribute(profileFixedBarMarker),false);f.ui.update(settings,url);}
  f.ui.update(settings,'https://note.com/creator/n/n123');assert.equal(bar.hasAttribute(profileFixedBarMarker),false);f.ui.update(settings,url);f.ui.stop();assert.equal(bar.hasAttribute(profileFixedBarMarker),false);assert.equal(bar.getAttribute('style'),'transform: translateY(0)');
 }
 const css=source('src/content.css');assert.match(css,/header\[data-hikikomori-note-header-pinned\]\s*\{[^}]*z-index: 21 !important;/);assert.match(css,/div\[data-hikikomori-note-profile-fixed-bar-hidden\]\s*\{\s*display: none !important;/);
});
test('作者固定バーの後生成・作者移動・未知構造・ヘッダ消失では非表示を安全に再評価する',()=>{
 const f=uiFixture(pinnableHeaderHtml+profileFixedBarHtml),header=f.doc.querySelector('header'),bar=f.doc.getElementById('profile-fixed-bar'),parent=bar.parentElement,settings=f.core.readSettings({...groups(),keepNoteHeaderVisible:true}),url='https://note.com/creator';bar.remove();f.ui.update(settings,url);assert.equal(bar.hasAttribute(profileFixedBarMarker),false);
 parent.append(bar);f.ui.update(settings,url);assert.equal(bar.hasAttribute(profileFixedBarMarker),true);
 f.ui.update(settings,'https://note.com/other');assert.equal(bar.hasAttribute(profileFixedBarMarker),false);f.ui.update(settings,url);assert.equal(bar.hasAttribute(profileFixedBarMarker),true);
 const nav=bar.querySelector('nav'),grid=nav.parentElement;nav.remove();f.ui.update(settings,url);assert.equal(bar.hasAttribute(profileFixedBarMarker),false);
 grid.append(nav);f.ui.update(settings,url);assert.equal(bar.hasAttribute(profileFixedBarMarker),true);header.remove();f.ui.update(settings,url);assert.equal(bar.hasAttribute(profileFixedBarMarker),false);assert.equal(bar.getAttribute('style'),'transform: translateY(0)');
});

const headerSidebarHtml=sidebarHtml.replace('sticky w-[11.375rem]','sticky top-3 hidden h-full max-h-screen w-[11.375rem] overflow-y-auto pr-4 lg:block');
test('通常と社会復帰で左メニューを実測ヘッダ高+12pxへ固定し、リサイズ・解除・OFF・停止に追従する',()=>{
 for(const mode of ['normal','social']){
  const f=uiFixture(pinnableHeaderHtml+headerSidebarHtml),header=f.doc.querySelector('header'),aside=f.doc.querySelector('aside'),settings=f.core.readSettings({...groups(),mode,keepNoteHeaderVisible:true}),url='https://note.com/following';let height=65;header.getBoundingClientRect=()=>({height,width:1280});
  const marker='data-hikikomori-note-header-sidebar',original=aside.className;
  f.ui.update(settings,url);assert.equal(aside.hasAttribute(marker),true);const style=f.doc.querySelector('style');assert.match(style.textContent,/--hikikomori-note-sidebar-top: 77px/);
  assert.equal(Boolean(aside.querySelector('[class="hikikomori-note-navigation"]')),mode==='normal');
  height=49;f.win.wide=false;aside.width=0;f.ui.update(settings,url);assert.equal(f.doc.querySelector('style'),style);assert.match(style.textContent,/--hikikomori-note-sidebar-top: 61px/);
  for(const patch of [{enabled:false},{keepNoteHeaderVisible:false}]){f.ui.update({...settings,...patch},url);assert.equal(aside.hasAttribute(marker),false);assert.equal(f.doc.querySelector('style'),null);f.ui.update(settings,url);}
  for(const target of ['https://note.com/search?q=AI','https://note.com/tag/AI','https://note.com/topic/ai','https://note.com/']){f.ui.update(settings,target);assert.equal(aside.hasAttribute(marker),true);}
  f.ui.update(settings,'https://note.com/creator');assert.equal(aside.hasAttribute(marker),false);f.ui.update(settings,url);f.ui.stop();assert.equal(aside.hasAttribute(marker),false);assert.equal(f.doc.querySelector('style'),null);assert.equal(aside.className,original);
 }
 const css=source('src/content.css');assert.match(css,/\[data-hikikomori-note-header-sidebar\]\s*\{\s*top: var\(--hikikomori-note-sidebar-top\) !important;\s*max-height: calc\(100vh - var\(--hikikomori-note-sidebar-top\)\) !important;/);
});
test('左メニューの後生成・未知構造・ヘッダ消失では位置調整を安全に解除する',()=>{
 const f=uiFixture(pinnableHeaderHtml+headerSidebarHtml),header=f.doc.querySelector('header'),aside=f.doc.querySelector('aside'),parent=aside.parentElement,settings=f.core.readSettings({...groups(),keepNoteHeaderVisible:true}),url='https://note.com/following',marker='data-hikikomori-note-header-sidebar',original=aside.className;
 aside.remove();f.ui.update(settings,url);assert.equal(f.doc.querySelector('style'),null);parent.append(aside);f.ui.update(settings,url);assert.equal(aside.hasAttribute(marker),true);
 aside.className='sticky w-[11.375rem] unknown';f.ui.update(settings,url);assert.equal(aside.hasAttribute(marker),false);assert.equal(f.doc.querySelector('style'),null);
 aside.className=original;f.ui.update(settings,url);assert.equal(aside.hasAttribute(marker),true);header.remove();f.ui.update(settings,url);assert.equal(aside.hasAttribute(marker),false);assert.equal(f.doc.querySelector('style'),null);
});
test('設定形式7はヘッダ設定を往復し、旧形式1～3はOFF。不正な型や欠落は保存しない',async()=>{
 const f=fixture({...groups(['keep']),keepNoteHeaderVisible:true}),json=f.core.exportSettings(f.stored),doc=JSON.parse(json);assert.equal(doc.schemaVersion,7);assert.equal(f.core.parseSettingsExport(json).keepNoteHeaderVisible,true);
 for(const version of [1,2,3]){
  const old=JSON.parse(json);old.schemaVersion=version;delete old.settings.hideLikeCounts;for(const g of old.settings.tagGroups){g.tags=g.items.map(x=>x.tag);delete g.items;}delete old.settings.keepNoteHeaderVisible;
  if(version<3){old.settings.legacyMode=false;delete old.settings.mode;}if(version===1)delete old.settings.authorDisplayRules;
  const parsed=f.core.parseSettingsExport(JSON.stringify(old));assert.equal(parsed.keepNoteHeaderVisible,false);assert.deepEqual(plain(parsed.tagGroups[0].tags),['keep']);
 }
 for(const value of [undefined,'true',1,null]){
  const bad=JSON.parse(json);if(value===undefined)delete bad.settings.keepNoteHeaderVisible;else bad.settings.keepNoteHeaderVisible=value;
  const report=f.core.inspectSettingsImport(JSON.stringify(bad),f.stored);assert.equal(report.settings.keepNoteHeaderVisible,true);if(value!==undefined)assert.ok(report.ignored.some(x=>x.path==='keepNoteHeaderVisible'));assert.equal(f.writes,0);
 }
 const target=fixture();await target.controller.importSettings({json,expectedToken:target.core.settingsToken(target.stored)});assert.equal(target.stored.keepNoteHeaderVisible,true);
});
test('固定有料記事は作者ページでも非表示。ホームと共通の内側構造で既存判定を除外しない',()=>{
 for(const mode of ['normal','social','severe'])for(const url of ['https://note.com/creator','https://note.com/creator/all']){
  const f=pinnedPaidFixture(),settings=f.core.readSettings({...groups(),mode,hidePaidArticles:true});f.ui.update(settings,url);
  assert.equal(f.slot.hasAttribute(paidMarker),true);assert.equal(f.doc.getElementById('free-slot').hasAttribute(paidMarker),false);assert.equal(f.doc.getElementById('home-list').hasAttribute(paidMarker),false);
  f.ui.update({...settings,hidePaidArticles:false},url);assert.equal(f.slot.hasAttribute(paidMarker),false);f.ui.update(settings,url);f.ui.stop();assert.equal(f.slot.hasAttribute(paidMarker),false);
 }
});
test('固定有料記事も許可作者は表示し、無料化・鍵・後挿入と許可解除を再評価',()=>{
 const f=pinnedPaidFixture(),settings=f.core.readSettings({...groups(),mode:'social',hidePaidArticles:true,noteUserId:'me',authorDisplayRevision:0,authorDisplayRules:[{userId:'creator',displayName:'作者',action:'allow'}]}),url='https://note.com/creator';
 f.ui.update(settings,url);assert.equal(f.slot.hasAttribute(paidMarker),false);const hidden={...settings,authorDisplayRules:[]};f.ui.update(hidden,url);assert.equal(f.slot.hasAttribute(paidMarker),true);
 f.doc.getElementById('home-price').remove();f.ui.invalidatePaidCards();f.ui.update(hidden,url);assert.equal(f.slot.hasAttribute(paidMarker),false);
 const svg=f.doc.createElement('svg'),path=f.doc.createElement('path');path.setAttribute('d',membershipLockPath);svg.append(path);f.card.querySelector('h3').append(svg);f.ui.invalidatePaidCards();f.ui.update(hidden,url);assert.equal(f.slot.hasAttribute(paidMarker),true);
 const parent=f.slot.parentElement;f.slot.remove();f.ui.invalidatePaidCards();f.ui.update(hidden,url);parent.prepend(f.slot);f.ui.invalidatePaidCards();f.ui.update(hidden,url);assert.equal(f.slot.hasAttribute(paidMarker),true);
 f.ui.update(settings,url);assert.equal(f.slot.hasAttribute(paidMarker),false);
});


// 0.2.7: 作者の共通マガジン欄。検索用とは別の2構造。
function profileMagazinesFixture(){
 const f=profilePromotionFixture(),doc=f.doc,sideList=doc.createElement('div'),grid=doc.createElement('ul');sideList.className='flex flex-col gap-4';grid.className='grid grid-cols-1 gap-x-4';doc.querySelector('aside').append(sideList);doc.getElementById('main-content').append(grid);
 function base(){const card=doc.createElement('div'),link=doc.createElement('a'),h=doc.createElement('h3'),img=doc.createElement('img');link.className='absolute inset-0';link.href='https://note.com/creator/m/m123';link.setAttribute('title','マガジン');link.setAttribute('aria-label','マガジン');card.append(link);return {card,link,h,img};}
 function side(value){const b=base(),layout=doc.createElement('div'),row=doc.createElement('div'),count=doc.createElement('div'),icon=doc.createElement('svg'),price={value};b.card.className='relative';layout.className='flex items-center gap-2';row.className='flex items-center gap-1 font-bold text-text-success text-xs';count.className='flex items-center gap-1 font-bold text-text-primary';count.append(icon);Object.defineProperty(count,'textContent',{get:()=> '3件'});row.append(count);Object.defineProperty(row,'textContent',{get:()=>count.textContent+price.value});layout.append(b.img,b.h,row);b.card.append(layout);sideList.append(b.card);return {...b,row,count,price};}
 function main(value){const b=base(),slot=doc.createElement('li'),area=doc.createElement('div'),price=doc.createElement('span');b.card.className='relative flex items-start gap-4 bg-surface-normal py-4';slot.className='border-border-default border-b';area.className='relative z-10 ml-auto';price.className='text-text-success text-sm';price.textContent=value;area.append(price);b.card.append(b.img,b.h,area);slot.append(b.card);grid.append(slot);return {...b,slot,price};}
 return {...f,sideList,grid,sidePaid:side('¥2,480'),sideFree:side(''),mainPaid:main('¥29,800'),mainFree:main('')};
}
test('作者の有料マガジンは全モードの共通欄と一覧で非表示にし、無料・一覧全体は残す',()=>{
 for(const mode of ['normal','social','severe']){
  const f=profileMagazinesFixture(),settings=f.core.readSettings({...groups(),mode,noteUserId:'me',hidePaidArticles:true});
  for(const suffix of ['', '/all','/magazines','/likes','/archives','/all/?page=2#top']){
   f.ui.update(settings,'https://note.com/creator'+suffix);assert.equal(f.sidePaid.card.hasAttribute(promotionMarker),true);assert.equal(f.mainPaid.slot.hasAttribute(promotionMarker),true);
   for(const node of [f.sideFree.card,f.mainFree.slot,f.sideList,f.grid])assert.equal(node.hasAttribute(promotionMarker),false);
  }
 }
});
test('作者マガジンは許可・自己・未設定・異常・設定解除・OFFで表示し、直接表示・離脱・停止も復元',()=>{
 const f=profileMagazinesFixture(),settings=f.core.readSettings({...groups(),noteUserId:'me',hidePaidArticles:true}),url='https://note.com/creator/all';
 for(const patch of [{enabled:false},{hidePaidArticles:false},{noteUserId:''},{noteUserId:'creator'},{authorWarning:'broken'},{authorDisplayRules:[{userId:'creator',displayName:'作者',action:'allow'}]}]){f.ui.update(settings,url);assert.equal(f.sidePaid.card.hasAttribute(promotionMarker),true);f.ui.update({...settings,...patch},url);assert.equal(f.sidePaid.card.hasAttribute(promotionMarker),false);assert.equal(f.mainPaid.slot.hasAttribute(promotionMarker),false);}
 for(const target of ['https://note.com/creator/store','https://note.com/creator/m/m123','https://note.com/creator/membership','https://note.com/other','https://note.com/search']){f.ui.update(settings,url);f.ui.update(settings,target);assert.equal(f.sidePaid.card.hasAttribute(promotionMarker),false);assert.equal(f.mainPaid.slot.hasAttribute(promotionMarker),false);}
 f.ui.update(settings,url);f.ui.stop();assert.equal(f.sidePaid.card.hasAttribute(promotionMarker),false);assert.equal(f.mainPaid.slot.hasAttribute(promotionMarker),false);
});
test('マガジンの後挿入・無料化・価格変更・狭幅・再挿入を再評価し、件数や説明文の価格を誤認しない',()=>{
 const f=profileMagazinesFixture(),settings=f.core.readSettings({...groups(),noteUserId:'me',hidePaidArticles:true}),url='https://note.com/creator';const parent=f.sidePaid.card.parentElement;f.sidePaid.card.remove();f.ui.update(settings,url);parent.append(f.sidePaid.card);f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(f.sidePaid.card.hasAttribute(promotionMarker),true);
 for(const price of ['', '¥0','3件','¥2,480円相当の紹介']){f.sidePaid.price.value=price;f.mainPaid.price.textContent=price;f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(f.sidePaid.card.hasAttribute(promotionMarker),false);assert.equal(f.mainPaid.slot.hasAttribute(promotionMarker),false);}
 f.sidePaid.price.value='¥2,480';f.mainPaid.price.textContent='¥29,800';f.win.wide=false;f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(f.sidePaid.card.hasAttribute(promotionMarker),true);assert.equal(f.mainPaid.slot.hasAttribute(promotionMarker),true);
});
test('別作者・外部リンク・未知構造・本文内のマガジンは推測で非表示にしない',()=>{
 for(const change of [f=>{f.sidePaid.link.href='https://note.com/other/m/m123';f.mainPaid.link.href='https://note.com/other/m/m123';},f=>{f.sidePaid.link.href='https://other.test/creator/m/m123';f.mainPaid.link.href='https://other.test/creator/m/m123';},f=>{f.sidePaid.row.className='unknown';f.mainPaid.card.className='unknown';},f=>{f.sidePaid.link.removeAttribute('title');f.mainPaid.link.removeAttribute('title');},f=>{f.doc.querySelector('article').append(f.sideList,f.grid);}]){
  const f=profileMagazinesFixture();change(f);f.ui.update(f.core.readSettings({...groups(),noteUserId:'me',hidePaidArticles:true}),'https://note.com/creator');assert.equal(f.sidePaid.card.hasAttribute(promotionMarker),false);assert.equal(f.mainPaid.slot.hasAttribute(promotionMarker),false);
 }
});


const favoriteCreator={type:'user',userId:'kinokoro',displayName:'きのころ'};
const addFavorite=(groupId='group1',user=favoriteCreator)=>({type:'ADD_USER',groupId,userId:user.userId,displayName:user.displayName});
const favoriteOptions=(id='kinokoro')=>({requireEnabled:true,currentUser:id,validateCurrent:async()=>true});
test('作者登録は選択中グループを変えず、旧タグの順序を保持して種類を分け、ID重複だけ拒否',async()=>{
 const f=fixture({...groups(['AI','@きのころ']),selectedTagGroupId:'group3'});await f.controller.tag(addFavorite('group2'),favoriteOptions());
 assert.equal(f.stored.tagSchemaVersion,3);assert.deepEqual(f.stored.tagGroups[0].tags,['AI','@きのころ']);assert.deepEqual(f.stored.tagGroups[1].tags,[favoriteCreator]);assert.equal(f.stored.selectedTagGroupId,'group3');assert.equal(f.stored.groupSelectionRevision,0);assert.equal((await f.controller.getState()).authorDisplayRules.length,0);
 await assert.rejects(f.controller.tag(addFavorite('group2',{...favoriteCreator,userId:'KINOKORO'}),favoriteOptions()),/既に登録/);
 await f.controller.tag(addFavorite('group4'),favoriteOptions());assert.deepEqual(f.stored.tagGroups[3].tags,[favoriteCreator]);
 const saved=plain(f.stored);await f.restart().getState();assert.deepEqual(f.stored,saved);
});
test('タグと作者を混在で並べ替え・グループ移動・削除し、保存失敗・競合で元データを保持',async()=>{
 const f=fixture({...groups(['A','B'])});await f.controller.tag(addFavorite(),favoriteOptions());
 await f.controller.tag({type:'MOVE_TAG',groupId:'group1',tag:favoriteCreator,beforeTag:'B'});assert.deepEqual(f.stored.tagGroups[0].tags,['A',favoriteCreator,'B']);
 await f.controller.tag({type:'TRANSFER_TAG',groupId:'group1',targetGroupId:'group2',tag:favoriteCreator});assert.deepEqual(f.stored.tagGroups[0].tags,['A','B']);assert.deepEqual(f.stored.tagGroups[1].tags,[favoriteCreator]);
 f.options.fail=true;await assert.rejects(f.controller.tag({type:'REMOVE_TAG',groupId:'group2',tag:favoriteCreator}));assert.deepEqual(f.stored.tagGroups[1].tags,[favoriteCreator]);f.options.fail=false;
 await f.controller.tag({type:'REMOVE_TAG',groupId:'group2',tag:favoriteCreator});assert.deepEqual(f.stored.tagGroups[1].tags,[]);await assert.rejects(f.controller.tag({type:'REMOVE_TAG',groupId:'group2',tag:favoriteCreator}),/削除/);
});
test('作者登録も保存キューで直列化し、モード・OFF・作者移動・偽の直接登録を拒否',async()=>{
 const f=fixture({...groups(['A'])});await Promise.all([f.controller.tag(addFavorite(),favoriteOptions()),f.controller.tag({type:'ADD_TAG',groupId:'group1',tag:'B'}),f.controller.save({dashboardDisabled:true})]);assert.deepEqual(f.stored.tagGroups[0].tags,['A',favoriteCreator,'B']);assert.equal(f.stored.dashboardDisabled,true);
 for(const initial of [{enabled:false},{mode:'social'},{mode:'severe'}]){const x=fixture(initial);await assert.rejects(x.controller.tag(addFavorite(),favoriteOptions()));assert.equal(x.writes,0);}
 const x=fixture();await assert.rejects(x.controller.tag(addFavorite()));await assert.rejects(x.controller.tag(addFavorite(),{...favoriteOptions(),validateCurrent:async()=>false}));assert.equal(x.writes,0);
});
test('形式7は種類付き項目を順序通り往復し、旧形式4の明示読込と破損データ保持も維持',async()=>{
 const f=fixture({...groups(['A'])});await f.controller.tag(addFavorite(),favoriteOptions());const json=f.core.exportSettings(await f.controller.getState()),d=JSON.parse(json);assert.equal(d.schemaVersion,7);assert.deepEqual(d.settings.tagGroups[0].items,[{type:'tag',tag:'A'},favoriteCreator]);assert.equal(Object.hasOwn(d.settings.tagGroups[0],'tags'),false);
 const target=fixture();await target.controller.importSettings({json,expectedToken:target.core.settingsToken(target.stored)});assert.deepEqual(target.stored.tagGroups[0].tags,['A',favoriteCreator]);assert.equal(target.stored.tagSchemaVersion,3);
 for(const change of [d=>{d.settings.tagGroups[0].items.push({...favoriteCreator,userId:'KINOKORO'});},d=>{d.settings.tagGroups[0].items[1].userId='https://evil.test/';},d=>{d.settings.tagGroups[0].items[1].type='other';},d=>{d.settings.tagGroups[0].items[1].displayName='bad\nname';}]){const bad=JSON.parse(json);change(bad);assert.ok(f.core.inspectSettingsImport(JSON.stringify(bad),f.stored).ignored.length>0);}
 const old=JSON.parse(f.core.exportSettings({...settingsData(),keepNoteHeaderVisible:true,...groups(['old'])}));old.schemaVersion=4;delete old.settings.hideLikeCounts;for(const g of old.settings.tagGroups){g.tags=g.items.map(x=>x.tag);delete g.items;}await target.controller.importSettings({json:JSON.stringify(old),expectedToken:target.core.settingsToken(target.stored)});assert.deepEqual(target.stored.tagGroups[0].tags,['old']);assert.equal(target.stored.keepNoteHeaderVisible,true);
 const broken=fixture({tagSchemaVersion:3,...groups(),tagGroups:[{id:'group1',name:'',tags:[{...favoriteCreator,extra:true}]}]});await broken.controller.save({dashboardDisabled:true});assert.equal(broken.stored.tagGroups[0].tags[0].extra,true);await assert.rejects(broken.controller.tag(addFavorite(),favoriteOptions()));
});
test('作者ページの登録先は未選択から明示選択し、登録済み判定は選んだグループだけ。切替・OFFでも安全',async()=>{
 let settings,calls=[];
 // 実際の登録アクションを備えた同じプロフィールDOMを別fixtureで用意する。
 const p=uiFixture('<main id="main-content"><aside class="w-full lg:w-96"><div><h1>作者</h1><button data-name="avatar"></button><a href="https://note.com/creator/followings"></a></div></aside></main>',{async addCurrentUser(groupId,userId,displayName,position){calls.push([groupId,userId,displayName,position]);settings={...settings,tagSchemaVersion:3,tagGroups:settings.tagGroups.map(g=>({...g,tags:g.id===groupId?[...g.tags,{type:'user',userId,displayName}]:g.tags}))};p.ui.update(settings,'https://note.com/creator');},async refresh(){}});
 p.doc.querySelector('h1').textContent='作者';settings=p.core.readSettings({...groups(['A']),selectedTagGroupId:'group3'});p.ui.update(settings,'https://note.com/creator');const block=p.doc.querySelector('[class~="hikikomori-note-favorite-profile"]'),select=block.querySelector('select'),button=block.querySelector('button');assert.equal(select.value,'');assert.equal(button.disabled,true);const toggle=p.doc.querySelector('[class="hikikomori-note-favorite-toggle"]');assert.equal(block.hidden,true);assert.equal(toggle.getAttribute('aria-expanded'),'false');assert.equal(toggle.parentElement.children[0],toggle);assert.equal(toggle.parentElement.children[1].href,'https://note.com/following');toggle.onclick();assert.equal(block.hidden,false);assert.equal(toggle.getAttribute('aria-expanded'),'true');
 select.value='group2';select.onchange();assert.equal(settings.selectedTagGroupId,'group3');assert.equal(button.disabled,false);await button.onclick({ctrlKey:true});assert.deepEqual(calls,[['group2','creator','作者','start']]);assert.match(block.textContent,/登録済み/);assert.equal(button.disabled,true);assert.equal(settings.selectedTagGroupId,'group3');toggle.onclick();assert.equal(block.hidden,true);toggle.onclick();assert.equal(select.value,'group2');select.value='group1';select.onchange();assert.equal(button.disabled,false);
 for(const patch of [{enabled:false},{mode:'social'},{mode:'severe'}]){p.ui.update({...settings,...patch},'https://note.com/creator');assert.equal(block.isConnected,false);}
});
test('作者登録の結果未確認は再確認まで再送せず、左メニューと設定管理でタグと作者を同じ順序で表示',async()=>{
 const user={type:'user',userId:'creator',displayName:'作者'},state={...groups(['A',user,'B']),tagSchemaVersion:3};let calls=0;
 const p=uiFixture('<aside class="w-full lg:w-96"><div><h1></h1><button data-name="avatar"></button><a href="https://note.com/creator/followings"></a></div></aside>',{async addCurrentUser(){calls++;throw Object.assign(Error('結果未確認'),{code:'UNCONFIRMED'});},async refresh(){}}),settings=p.core.readSettings(state);p.ui.update(settings,'https://note.com/creator');const block=p.doc.querySelector('[class~="hikikomori-note-favorite-profile"]'),select=block.querySelector('select'),button=block.querySelector('button');select.value='group2';select.onchange();await button.onclick();assert.equal(button.disabled,true);await button.onclick();assert.equal(calls,1);await block.querySelectorAll('button')[1].onclick();assert.equal(button.disabled,false);
 const menu=uiFixture(sidebarHtml);menu.ui.update(menu.core.readSettings(state),'https://note.com/following');const list=menu.doc.querySelector('[class="hikikomori-note-navigation"]').querySelector('ul');assert.deepEqual(list.children.map(li=>li.querySelector('a').textContent),['# A','＠作者','# B']);assert.equal(list.children[1].querySelector('a').href,menu.core.authorSearchUrl('creator'));assert.equal(list.children[1].querySelector('a').getAttribute('target'),'_self');assert.equal(list.children[1].querySelector('a').getAttribute('rel'),null);assert.equal(list.children[0].querySelector('a').getAttribute('target'),null);
 const home=homeFixture({state});await flush();const rows=home.nodes.get('edit-tags').children;assert.deepEqual(rows.map(row=>row.children[0].textContent),['# A','＠作者 (creator)','# B']);assert.equal(rows[1].children[0].tagName,'A');assert.equal(rows[1].children[0].href,'https://note.com/creator');assert.equal(rows[1].children[0].getAttribute('target'),'_self');assert.equal(rows[0].children[0].href,home.c.HikikomoriNote.tagUrl('A'));assert.equal(rows[0].children[0].getAttribute('target'),'_self');rows[1].querySelectorAll('button')[0].onclick();await flush();assert.deepEqual(home.state.tagGroups[0].tags,[user,'A','B']);
});

test('作者お気に入りは実際の背景メッセージで現在ページと保存直前を照合し、専用ホームからの新規登録を拒否',async()=>{
 const f=fixture();let handler,page={type:'profile',user:'kinokoro'},checks=0,changeDuringSave=false;
 const port={onInstalled(){},onStartup(){},onAction(){},onMessage(fn){handler=fn;},isHomeSender:s=>s.home===true,isNoteSender:s=>s.note===true,currentAuthorPage:async()=>{checks++;return changeDuringSave&&checks>1?{type:'profile',user:'other'}:page;}};
 const c=vm.createContext({console,HikikomoriNoteBackgroundPlatform:port,HikikomoriNoteRouting:{createController:()=>f.controller}});vm.runInContext(source('src/background.js'),c);await flush();
 const patch={groupId:'group2',userId:'kinokoro',displayName:'きのころ',pageUrl:'https://note.com/kinokoro'};
 const send=(body,sender={note:true})=>new Promise(resolve=>{if(handler(body,sender,resolve)===false)resolve(null);});
 assert.equal(await send({type:'add-current-user',patch},{home:true}),null);assert.equal(await send({type:'add-current-user',patch},{note:false}),null);
 let answer=await send({type:'add-current-user',patch:{...patch,userId:'other'}});assert.equal(answer.ok,false);assert.equal(f.writes,0);
 f.stored.tagGroups[1].tags=['Existing'];
 answer=await send({type:'add-current-user',patch:{...patch,position:'start'}});assert.equal(answer.ok,true);assert.deepEqual(f.stored.tagGroups[1].tags,[favoriteCreator,'Existing']);assert.equal(f.stored.selectedTagGroupId,'group1');
 checks=0;changeDuringSave=true;answer=await send({type:'add-current-user',patch:{...patch,groupId:'group3'}});assert.equal(answer.ok,false);assert.equal(f.writes,1);
 page={type:'article',user:'kinokoro'};checks=0;changeDuringSave=false;answer=await send({type:'add-current-user',patch});assert.equal(answer.ok,false);
});

test('旧JSONでお気に入りユーザーが解除されることを確認し、キャンセルなら保存しない',async()=>{
 const h=homeFixture({state:{...groups(['A',favoriteCreator]),tagSchemaVersion:3}});await flush();const c=h.c.HikikomoriNote,d=JSON.parse(c.exportSettings({...settingsData(),...groups(['old'])}));d.schemaVersion=4;delete d.settings.hideLikeCounts;for(const g of d.settings.tagGroups){g.tags=g.items.map(x=>x.tag);delete g.items;}
 h.nodes.get('settings-json').value=JSON.stringify(d);h.nodes.get('settings-json').oninput();h.options.confirm=()=>false;h.nodes.get('import-settings').onclick();await flush();assert.match(h.confirmations.at(-1),/指定された一覧/);assert.deepEqual(h.state.tagGroups[0].tags,['A',favoriteCreator]);
});

test('作者お気に入りの＠は通常だけ初期閉状態で出し、Escapeでフォーカスを戻し、作者移動で開状態を引き継がない',()=>{
 const f=uiFixture('<aside class="w-full lg:w-96"><div><h1></h1><button data-name="avatar"></button><a id="followings" href="https://note.com/creator/followings"></a></div></aside>',{async addCurrentUser(){},async refresh(){}}),settings=f.core.readSettings({...groups()});
 f.ui.update(settings,'https://note.com/creator');const toggle=f.doc.querySelector('[class="hikikomori-note-favorite-toggle"]'),panel=f.doc.querySelector('[class~="hikikomori-note-favorite-profile"]');assert.equal(panel.hidden,true);assert.equal(toggle.getAttribute('aria-controls'),panel.id);
 toggle.onclick();panel.querySelector('select').focus();panel.fire('keydown',{key:'Escape'});assert.equal(panel.hidden,true);assert.equal(toggle.getAttribute('aria-expanded'),'false');assert.equal(f.doc.activeElement,toggle);toggle.onclick();assert.equal(panel.hidden,false);
 f.doc.getElementById('followings').href='https://note.com/other/followings';f.ui.invalidatePaidCards();f.ui.update(settings,'https://note.com/other');assert.equal(toggle.isConnected,false);assert.equal(panel.isConnected,false);const replacement=f.doc.querySelector('[class="hikikomori-note-favorite-toggle"]');assert.ok(replacement);assert.equal(replacement.getAttribute('aria-expanded'),'false');assert.equal(f.doc.querySelector('[class~="hikikomori-note-favorite-profile"]').hidden,true);
 f.ui.stop();assert.equal(replacement.isConnected,false);assert.match(source('src/content.css'),/\.hikikomori-note-favorite-profile\[hidden\]\s*\{ display: none !important;/);
});

const favoriteMagazine=Object.freeze({type:'magazine',userId:'kinokoro',magazineId:'m95cee8dfaa5e',displayName:'きのころコミック'});
const magazineUrl='https://note.com/kinokoro/m/m95cee8dfaa5e';
const addMagazine=(groupId='group1',item=favoriteMagazine)=>({type:'ADD_MAGAZINE',groupId,userId:item.userId,magazineId:item.magazineId,displayName:item.displayName});
const magazineOptions=()=>({...favoriteOptions(),currentMagazineId:favoriteMagazine.magazineId});

test('マガジンは既知のURLだけ識別し、IDからURLを生成する。タグ・作者とは重複しない',()=>{
 const c=fixture().core;
 for(const tail of ['', '/', '/archive','/hashtag?tag=AI'])assert.deepEqual(plain(c.pageKind(magazineUrl+tail)),{type:'magazine',user:'kinokoro',magazineId:'m95cee8dfaa5e'});
 for(const url of [magazineUrl+'/unknown',magazineUrl.replace('/m/m','/m/n'),magazineUrl.replace('https://','http://'),magazineUrl.replace('note.com','evil.test'),magazineUrl.replace('kinokoro','settings')])assert.equal(c.pageKind(url),null);
 assert.equal(c.favoriteUrl(favoriteMagazine),magazineUrl);assert.notEqual(c.favoriteKey(favoriteMagazine),c.favoriteKey(favoriteCreator));assert.notEqual(c.favoriteKey(favoriteMagazine),c.favoriteKey('きのころコミック'));
 for(const patch of [{magazineId:'m1/../../evil'},{magazineId:'m'},{userId:'settings'},{displayName:'bad\nname'},{url:'https://evil.test'}])assert.throws(()=>c.favoriteMagazine({...favoriteMagazine,...patch}));
});

test('マガジンを混在順序のまま追加・並べ替え・移動・削除し、選択グループと作者ルールを変えない',async()=>{
 const f=fixture({...groups(['A',favoriteCreator,'B']),tagSchemaVersion:3,selectedTagGroupId:'group3'});await f.controller.tag(addMagazine(),magazineOptions());
 assert.equal(f.stored.tagSchemaVersion,4);assert.deepEqual(f.stored.tagGroups[0].tags,['A',favoriteCreator,'B',favoriteMagazine]);assert.equal(f.stored.selectedTagGroupId,'group3');assert.equal(f.stored.groupSelectionRevision,0);assert.deepEqual(plain((await f.controller.getState()).authorDisplayRules),[]);
 await assert.rejects(f.controller.tag(addMagazine('group1',{...favoriteMagazine,userId:'KINOKORO'}),magazineOptions()),/既に登録/);await f.controller.tag(addMagazine('group2'),magazineOptions());
 await f.controller.tag({type:'MOVE_TAG',groupId:'group1',tag:favoriteMagazine,beforeTag:favoriteCreator});assert.deepEqual(f.stored.tagGroups[0].tags,['A',favoriteMagazine,favoriteCreator,'B']);
 await assert.rejects(f.controller.tag({type:'TRANSFER_TAG',groupId:'group1',targetGroupId:'group2',tag:favoriteMagazine}),/既に登録/);
 await f.controller.tag({type:'TRANSFER_TAG',groupId:'group1',targetGroupId:'group4',tag:favoriteMagazine});await f.controller.tag({type:'REMOVE_TAG',groupId:'group4',tag:favoriteMagazine});assert.deepEqual(f.stored.tagGroups[0].tags,['A',favoriteCreator,'B']);assert.deepEqual(f.stored.tagGroups[3].tags,[]);
 const stored=plain(f.stored);await f.restart().getState();assert.deepEqual(f.stored,stored);
});

test('マガジン保存の失敗・モード・OFF・偽登録を拒否し、既存キューで競合を直列化する',async()=>{
 for(const patch of [{enabled:false},{mode:'social'},{mode:'severe'}]){const f=fixture(patch);await assert.rejects(f.controller.tag(addMagazine(),magazineOptions()));assert.equal(f.writes,0);}
 const f=fixture({...groups(['A'])});for(const options of [{},{...magazineOptions(),currentMagazineId:'mOther'},{...magazineOptions(),validateCurrent:async()=>false}])await assert.rejects(f.controller.tag(addMagazine(),options));assert.equal(f.writes,0);
 f.options.fail=true;await assert.rejects(f.controller.tag(addMagazine(),magazineOptions()));assert.deepEqual(f.stored.tagGroups[0].tags,['A']);f.options.fail=false;
 await Promise.all([f.controller.tag(addMagazine(),magazineOptions()),f.controller.tag(addFavorite(),favoriteOptions()),f.controller.save({hidePaidArticles:true})]);assert.deepEqual(f.stored.tagGroups[0].tags,['A',favoriteMagazine,favoriteCreator]);assert.equal(f.stored.hidePaidArticles,true);
});

test('形式7で3種類を順序通り往復し、不正マガジンだけを無視する',async()=>{
 const f=fixture({...groups(['keep',favoriteCreator,favoriteMagazine]),tagSchemaVersion:4}),json=f.core.exportSettings(await f.controller.getState()),d=JSON.parse(json);assert.equal(d.schemaVersion,7);assert.deepEqual(d.settings.tagGroups[0].items,[{type:'tag',tag:'keep'},favoriteCreator,favoriteMagazine]);
 const target=fixture();await target.controller.importSettings({json,expectedToken:target.core.settingsToken(target.stored)});assert.deepEqual(target.stored.tagGroups[0].tags,['keep',favoriteCreator,favoriteMagazine]);assert.equal(target.stored.tagSchemaVersion,4);assert.equal(target.core.exportSettings(await target.controller.getState()),json);
 const before=plain(target.stored);
 for(const change of [x=>x.items.push({...favoriteMagazine,userId:'KINOKORO'}),x=>{x.items[2].magazineId='../bad';},x=>{x.items[2].extra=true;},x=>{x.items[2].type='unknown';}]){const bad=JSON.parse(json);change(bad.settings.tagGroups[0]);const report=target.core.inspectSettingsImport(JSON.stringify(bad),before);assert.ok(report.ignored.length>0);assert.ok(report.settings.tagGroups[0].tags.length>=2);}

 const broken=fixture({...before,tagGroups:[{id:'group1',name:'',tags:[{...favoriteMagazine,extra:true}]}]});await broken.controller.save({dashboardDisabled:true});assert.equal(broken.stored.tagGroups[0].tags[0].extra,true);await assert.rejects(broken.controller.tag(addMagazine(),magazineOptions()));
});

function favoriteMagazineUiFixture(actions={},paid=false){
 const button=paid?'<div><button data-name="Button" id="official-buy"></button></div>':'<button data-name="ToggleButton" aria-pressed="false" id="official-follow"></button>';
 const f=uiFixture(`<main><div id="magazine-root"><div class="flex flex-col gap-4 px-4 md:row-span-2 md:px-0" id="magazine-details"><div><h1></h1></div><div id="mobile-actions"><div class="flex flex-wrap justify-end gap-4" id="mobile-row"><div class="min-w-0 flex-1">${button.replaceAll('official-', 'mobile-')}</div></div></div><div id="desktop-actions"><div class="flex flex-wrap justify-end gap-4" id="desktop-row"><div class="min-w-0 flex-1">${button}</div></div></div></div><dl><a aria-label="きのころのクリエイターページへ" href="https://note.com/kinokoro"></a></dl></div><nav><a data-id="NavigationItem" href="https://note.com/kinokoro/m/m95cee8dfaa5e"></a></nav></main>`,actions);
 f.doc.querySelector('h1').textContent='きのころコミック';for(const b of f.doc.querySelectorAll('button'))b.textContent=paid?'購入手続きへ':'フォロー';f.doc.getElementById('mobile-actions').hidden=true;return f;
}

test('本アイコンは公式フォローの隣で初期閉。選択先だけに登録し、公式操作・閲覧グループを変更しない',async()=>{
 let state,calls=[];const f=favoriteMagazineUiFixture({async addCurrentMagazine(groupId,userId,magazineId,displayName,position){calls.push([groupId,userId,magazineId,displayName,position]);state={...state,tagSchemaVersion:4,tagGroups:state.tagGroups.map(g=>({...g,tags:g.id===groupId?[...g.tags,favoriteMagazine]:g.tags}))};f.ui.update(state,magazineUrl);},async refresh(){}});state=f.core.readSettings({...groups([favoriteCreator]),tagSchemaVersion:3,selectedTagGroupId:'group3'});f.ui.update(state,magazineUrl);
 const toggle=f.doc.querySelector('[class~="hikikomori-note-magazine-toggle"]'),panel=f.doc.querySelector('[class~="hikikomori-note-favorite-profile"]');assert.ok(toggle.querySelector('svg'));assert.equal(toggle.parentElement,f.doc.getElementById('desktop-row'));assert.equal(toggle.parentElement.children[0],toggle);assert.equal(panel.hidden,true);assert.equal(toggle.getAttribute('aria-expanded'),'false');assert.equal(f.doc.querySelector('[class="hikikomori-note-navigation"]'),null);
 const official=f.doc.getElementById('official-follow');assert.equal(official.getAttribute('aria-pressed'),'false');assert.equal(official.getAttribute('data-hikikomori-note-owned'),null);
 toggle.onclick();const select=panel.querySelector('select'),save=panel.querySelector('button');assert.equal(select.value,'');assert.equal(save.disabled,true);select.value='group1';select.onchange();assert.equal(save.disabled,false);await save.onclick();assert.deepEqual(calls,[['group1','kinokoro','m95cee8dfaa5e','きのころコミック','end']]);assert.match(panel.textContent,/登録済み/);assert.equal(save.disabled,true);assert.equal(state.selectedTagGroupId,'group3');assert.equal(official.textContent,'フォロー');
 select.value='group2';select.onchange();assert.equal(save.disabled,false);select.focus();panel.fire('keydown',{key:'Escape'});assert.equal(panel.hidden,true);assert.equal(f.doc.activeElement,toggle);
});

test('狭幅では本アイコンを表示中の公式列へ移す。フォロー中・有料にも対応し、DOM再生成と離脱で撤去',()=>{
 for(const paid of [false,true]){const f=favoriteMagazineUiFixture({async addCurrentMagazine(){}},paid),state=f.core.readSettings({...groups()});if(!paid)f.doc.getElementById('official-follow').textContent='フォロー中';f.ui.update(state,magazineUrl);const toggle=f.doc.querySelector('[class~="hikikomori-note-magazine-toggle"]'),panel=f.doc.querySelector('[class~="hikikomori-note-favorite-profile"]');assert.ok(toggle);assert.equal(toggle.parentElement.children[0],toggle);toggle.onclick();const select=panel.querySelector('select');select.value='group4';select.onchange();
 f.doc.getElementById('desktop-actions').hidden=true;f.doc.getElementById('mobile-actions').hidden=false;f.ui.update(state,magazineUrl);assert.equal(toggle.parentElement,f.doc.getElementById('mobile-row'));assert.equal(toggle.parentElement.children[0],toggle);assert.equal(panel.hidden,false);assert.equal(select.value,'group4');assert.equal(f.doc.querySelectorAll('[class~="hikikomori-note-magazine-toggle"]').length,1);
 panel.remove();f.ui.update(state,magazineUrl);assert.equal(toggle.isConnected,false);const replacement=f.doc.querySelector('[class~="hikikomori-note-magazine-toggle"]');assert.ok(replacement);assert.equal(replacement.getAttribute('aria-expanded'),'false');f.ui.update(state,'https://note.com/kinokoro');assert.equal(replacement.isConnected,false);
 }
});

test('マガジンの未知DOM・別作者・本文・モード/OFF・停止では登録UIを安全に出さない',()=>{
 for(const change of [f=>{f.doc.getElementById('magazine-details').className='unknown';},f=>{f.doc.querySelector('a').href='https://note.com/other';},f=>{f.doc.querySelector('h1').textContent='';},f=>{f.doc.getElementById('official-follow').textContent='unknown';},f=>{const a=f.doc.createElement('article');f.doc.root.append(a);a.append(f.doc.getElementById('magazine-root'));}]){const f=favoriteMagazineUiFixture({async addCurrentMagazine(){}});change(f);f.ui.update(f.core.readSettings({...groups()}),magazineUrl);assert.equal(f.doc.querySelector('[class~="hikikomori-note-magazine-toggle"]'),null);}
 const f=favoriteMagazineUiFixture({async addCurrentMagazine(){}}),state=f.core.readSettings({...groups()});for(const patch of [{enabled:false},{mode:'social'},{mode:'severe'}]){f.ui.update(state,magazineUrl);const toggle=f.doc.querySelector('[class~="hikikomori-note-magazine-toggle"]');assert.ok(toggle);f.ui.update({...state,...patch},magazineUrl);assert.equal(toggle.isConnected,false);}f.ui.update(state,magazineUrl);f.ui.stop();assert.equal(f.doc.querySelector('[class~="hikikomori-note-magazine-toggle"]'),null);
});

test('マガジン登録の未確認は再確認まで再送せず、別マガジン移動で欄を作り直す',async()=>{
 let calls=0;const f=favoriteMagazineUiFixture({async addCurrentMagazine(){calls++;throw Object.assign(Error('結果未確認'),{code:'UNCONFIRMED'});},async refresh(){}}),state=f.core.readSettings({...groups()});f.ui.update(state,magazineUrl);const panel=f.doc.querySelector('[class~="hikikomori-note-favorite-profile"]'),select=panel.querySelector('select'),save=panel.querySelector('button');select.value='group1';select.onchange();await save.onclick();await save.onclick();assert.equal(calls,1);assert.equal(save.disabled,true);await panel.querySelectorAll('button')[1].onclick();assert.equal(save.disabled,false);
 f.ui.update(state,magazineUrl.replace('m95cee8dfaa5e','mOther'));assert.equal(panel.isConnected,false);assert.equal(f.doc.querySelector('[class~="hikikomori-note-favorite-profile"]'),null);f.doc.querySelector('[data-id="NavigationItem"]').href=magazineUrl.replace('m95cee8dfaa5e','mOther');f.ui.update(state,magazineUrl.replace('m95cee8dfaa5e','mOther'));assert.equal(f.doc.querySelector('[class~="hikikomori-note-favorite-profile"]').hidden,true);
});

test('マガジンのお気に入りは左メニューで本SVG・新しいタブ、設定では同じタブでID付きリンク',async()=>{
 const state={...groups(['A',favoriteMagazine,favoriteCreator]),tagSchemaVersion:4},f=uiFixture(sidebarHtml);f.ui.update(f.core.readSettings(state),'https://note.com/following');const link=f.doc.querySelector('ul').children[1].querySelector('a');assert.equal(link.href,magazineUrl);assert.equal(link.getAttribute('target'),'_blank');assert.equal(link.getAttribute('rel'),'noopener noreferrer');assert.ok(link.querySelector('svg'));assert.equal(link.textContent,'きのころコミック');
 const h=homeFixture({state});await flush();const rows=h.nodes.get('edit-tags').children;assert.equal(rows[1].children[0].textContent,'きのころコミック (kinokoro/m95cee8dfaa5e)');assert.ok(rows[1].children[0].querySelector('svg'));assert.equal(rows[1].children[0].href,magazineUrl);assert.equal(rows[1].children[0].getAttribute('target'),'_self');rows[1].querySelector('button').onclick();await flush();assert.deepEqual(h.state.tagGroups[0].tags,[favoriteMagazine,'A',favoriteCreator]);
 h.nodes.get('export-settings').onclick();await flush();assert.equal(JSON.parse(h.nodes.get('settings-json').value).schemaVersion,7);assert.equal(JSON.parse(h.nodes.get('settings-json').value).settings.tagGroups[0].items[0].type,'magazine');
});

test('形式7のマガジンを移行画面で読み込める。不正なIDは無視して報告する',async()=>{
 const h=homeFixture();await flush();const c=h.c.HikikomoriNote,d=JSON.parse(c.exportSettings(c.readSettings(h.state)));d.settings.tagGroups[1].items.push({...favoriteMagazine});h.nodes.get('settings-json').value=JSON.stringify(d);h.nodes.get('settings-json').oninput();assert.equal(h.nodes.get('import-settings').disabled,false);h.nodes.get('import-settings').onclick();await flush();assert.deepEqual(h.state.tagGroups[1].tags,[favoriteMagazine]);
 const before=plain(h.state);d.settings.tagGroups[1].items[0].magazineId='bad';h.nodes.get('settings-json').value=JSON.stringify(d);h.nodes.get('settings-json').oninput();assert.equal(h.nodes.get('import-settings').disabled,false);assert.match(h.nodes.get('transfer-report').textContent,/無視/);assert.deepEqual(h.state,before);
});
test('マガジン登録メッセージは現在のタブ・保存直前・フレームを照合する',async()=>{
 let tab={url:magazineUrl},failed=false;
 const c=vm.createContext({URL,chrome:{runtime:{id:'self'},tabs:{get:async()=>{if(failed)throw Error('closed');return tab;}}}});for(const file of ['src/common.js','src/platform/browser-api.js'])vm.runInContext(source(file),c);
 const check=c.HikikomoriNoteBackgroundPlatform.currentMagazinePage,sender={id:'self',frameId:0,tab:{id:1},url:magazineUrl};assert.equal((await check(sender,magazineUrl)).magazineId,'m95cee8dfaa5e');
 for(const invalid of [{...sender,id:'other'},{...sender,frameId:1},{...sender,url:'https://other.test'},{...sender,tab:{}}])assert.equal(await check(invalid,magazineUrl),null);
 for(const claimed of [undefined,'bad',magazineUrl+'/archive','https://other.test'])assert.equal(await check(sender,claimed),null);tab.pendingUrl=magazineUrl+'/archive';assert.equal(await check(sender,magazineUrl),null);delete tab.pendingUrl;failed=true;assert.equal(await check(sender,magazineUrl),null);
 const f=fixture();let handler,checks=0,change=false;
 const port={onInstalled(){},onStartup(){},onAction(){},onMessage(fn){handler=fn;},isHomeSender:s=>s.home===true,isNoteSender:s=>s.note===true,currentMagazinePage:async()=>{checks++;return {type:'magazine',user:'kinokoro',magazineId:change&&checks>1?'mOther':'m95cee8dfaa5e'};}};
 const bg=vm.createContext({console,HikikomoriNoteBackgroundPlatform:port,HikikomoriNoteRouting:{createController:()=>f.controller}});vm.runInContext(source('src/background.js'),bg);await flush();
 const patch={...favoriteMagazine,groupId:'group2',pageUrl:magazineUrl};delete patch.type;
 const send=(patch,sender={note:true},type='add-current-magazine')=>new Promise(resolve=>{if(handler({type,patch},sender,resolve)===false)resolve(null);});
 assert.equal(await send(patch,{home:true}),null);assert.equal(await send(patch,{note:false}),null);assert.equal((await send({...patch,magazineId:'mOther'})).ok,false);assert.equal((await send({...patch,userId:'other'})).ok,false);assert.equal(f.writes,0);
 f.stored.tagGroups[1].tags=['Existing'];
 const answer=await send({...patch,position:'start'});assert.equal(answer.ok,true,JSON.stringify(answer));assert.deepEqual(f.stored.tagGroups[1].tags,[favoriteMagazine,'Existing']);checks=0;change=true;assert.equal((await send({...patch,groupId:'group3'})).ok,false);assert.equal(f.writes,1);
 assert.equal((await send(addMagazine('group3'),{home:true},'tag-operation')).ok,false);assert.equal(f.writes,1);
});

test('旧JSON全置換はマガジンの解除も確認し、キャンセルでは現在の設定を保持する',async()=>{
 const h=homeFixture({state:{...groups([favoriteMagazine]),tagSchemaVersion:4}});await flush();const c=h.c.HikikomoriNote,d=JSON.parse(c.exportSettings(c.readSettings({...settingsData(),...groups(['old'])})));d.schemaVersion=4;delete d.settings.hideLikeCounts;for(const g of d.settings.tagGroups){g.tags=g.items.map(x=>x.tag);delete g.items;}
 h.nodes.get('settings-json').value=JSON.stringify(d);h.nodes.get('settings-json').oninput();h.options.confirm=()=>false;h.nodes.get('import-settings').onclick();await flush();assert.match(h.confirmations.at(-1),/指定された一覧/,h.nodes.get('transfer-validation').textContent+' '+h.nodes.get('status').textContent);assert.deepEqual(h.state.tagGroups[0].tags,[favoriteMagazine]);
});
const profileLayoutHtml='<aside class="w-full lg:w-96"><div id="profile-identity"><button data-name="avatar"></button><h1></h1><a id="profile-followings" href="https://note.com/creator/followings"></a></div></aside>';
const profileRoot=f=>f.doc.querySelector('[class="hikikomori-note-profile-controls"]');
const profilePanel=f=>f.doc.querySelector('[class~="hikikomori-note-favorite-profile"]');
function assertProfileOrder(f){
 const root=profileRoot(f);assert.ok(root);assert.deepEqual(root.children.map(n=>n.getAttribute('data-hikikomori-note-profile-slot')),['navigation','favorites','author']);
 assert.equal(root.children[0].querySelector('a').href,'https://note.com/following');assert.equal(root.children[1].querySelector('[class~="hikikomori-note-favorite-profile"]'),profilePanel(f));assert.ok(root.children[2].querySelector('button[data-author-save]'));assert.equal(f.doc.querySelectorAll('[class="hikikomori-note-profile-controls"]').length,1);return root;
}

test('作者表示の保存・解除で欄を再生成しても、開いているお気に入りの位置・入力・フォーカスを維持',async()=>{
 let state;const f=uiFixture(profileLayoutHtml,{async addCurrentUser(){},async setAuthor(op){state={...state,authorDisplayRevision:state.authorDisplayRevision+1,authorDisplayRules:op.action?[{userId:'creator',displayName:'作者',action:op.action}]:[]};f.ui.update(state,'https://note.com/creator');}});f.doc.querySelector('h1').textContent='作者';state=f.core.readSettings({...groups(),noteUserId:'me'});f.ui.update(state,'https://note.com/creator');const root=assertProfileOrder(f),panel=profilePanel(f),select=panel.querySelector('select');f.doc.querySelector('[class="hikikomori-note-favorite-toggle"]').onclick();select.value='group2';select.onchange();select.focus();
 for(const action of ['allow','hide','']){const before=f.doc.querySelector('button[data-author-save]');root.children[2].querySelector('select').value=action;before.onclick();await flush();assert.equal(assertProfileOrder(f),root);assert.equal(before.isConnected,false);assert.equal(profilePanel(f),panel);assert.equal(panel.hidden,false);assert.equal(select.value,'group2');assert.equal(f.doc.activeElement,select);}
 assert.deepEqual(state.authorDisplayRules,[]);
});

test('お気に入り保存・グループ更新・再描画でも3領域の順序と作者表示の入力を保持',async()=>{
 let state;const f=uiFixture(profileLayoutHtml,{async addCurrentUser(groupId,userId,displayName){state={...state,tagSchemaVersion:3,tagGroups:state.tagGroups.map(g=>({...g,tags:g.id===groupId?[{type:'user',userId,displayName}]:g.tags}))};f.ui.update(state,'https://note.com/creator');}});f.doc.querySelector('h1').textContent='作者';state=f.core.readSettings({...groups(),noteUserId:'me'});f.ui.update(state,'https://note.com/creator');const root=assertProfileOrder(f),panel=profilePanel(f),authorSelect=root.children[2].querySelector('select');authorSelect.value='hide';panel.querySelector('select').value='group3';panel.querySelector('select').onchange();await panel.querySelector('button').onclick();assert.match(panel.textContent,/登録済み/);assert.equal(authorSelect.value,'hide');assert.equal(assertProfileOrder(f),root);
 state={...state,tagGroups:state.tagGroups.map(g=>({...g,name:'変更後'}))};for(let i=0;i<3;i++){f.ui.invalidatePaidCards();f.ui.update(state,'https://note.com/creator');assert.equal(assertProfileOrder(f),root);assert.equal(authorSelect.value,'hide');}f.ui.stop();assert.equal(profileRoot(f),null);assert.equal(f.doc.querySelector('h1').isConnected,true);
});

test('公式DOMと拡張親・子領域の差し替えから順序を復元し、別作者・ページ離脱で古い欄を残さない',()=>{
 const f=uiFixture(profileLayoutHtml,{async addCurrentUser(){}}),state=f.core.readSettings({...groups(),noteUserId:'me'});f.ui.update(state,'https://note.com/creator');
 for(const remove of [root=>root.remove(),root=>root.children[2].remove()]){const old=assertProfileOrder(f);remove(old);f.ui.update(state,'https://note.com/creator');assert.equal(old.isConnected,false);assertProfileOrder(f);assert.equal(profilePanel(f).hidden,true);}
 const official=f.doc.getElementById('profile-identity'),replacement=f.doc.createElement('div');const avatar=f.doc.createElement('button');avatar.setAttribute('data-name','avatar');const h=f.doc.createElement('h1'),a=f.doc.createElement('a');a.href='https://note.com/other/followings';replacement.append(avatar,h,a);official.parentElement.append(replacement);official.remove();f.ui.update(state,'https://note.com/other');const root=assertProfileOrder(f);assert.equal(root.parentElement,replacement);assert.equal(profilePanel(f).hidden,true);f.ui.update(state,'https://note.com/search');assert.equal(root.isConnected,false);assert.equal(profileRoot(f),null);
});

test('社会復帰・重度・OFF・自分の例外を維持し、空になった作者用の親は撤去する',()=>{
 const f=uiFixture(profileLayoutHtml,{async addCurrentUser(){}}),state=f.core.readSettings({...groups(),noteUserId:'me'});f.ui.update(state,'https://note.com/creator');assertProfileOrder(f);
 for(const patch of [{mode:'social'},{enabled:false}]){f.ui.update({...state,...patch},'https://note.com/creator');const root=profileRoot(f);assert.ok(root);assert.equal(profilePanel(f),null);assert.equal(root.children[0].children.length,patch.mode==='social'?1:0);assert.ok(root.children[2].querySelector('button[data-author-save]'));}
 f.ui.update({...state,noteUserId:'creator',mode:'severe'},'https://note.com/creator');assert.equal(profileRoot(f),null);f.ui.update({...state,noteUserId:'creator'},'https://note.com/creator');const root=profileRoot(f);assert.ok(root.children[0].querySelector('a'));assert.ok(root.children[1].querySelector('select'));assert.equal(root.children[2].children.length,0);
});
const memberFavorite=Object.freeze({type:'membership',userId:'akb428',displayName:'AI活用実践ラボ'});
const memberUrl='https://note.com/akb428/membership';
const memberOperation=(groupId='group1',item=memberFavorite)=>({type:'ADD_MEMBERSHIP',groupId,userId:item.userId,displayName:item.displayName});
const memberOptions=()=>({requireEnabled:true,currentMembership:true,currentUser:'akb428',validateCurrent:async()=>true});
const memberHtml='<header class="w-full"><div class="flex items-start gap-2 px-4"><div id="membership-identity" class="min-w-0 flex-1"><h1></h1><div id="membership-creator"><a aria-label="作者さんのクリエイターページ" href="https://note.com/akb428"><img></a></div></div></div></header><main><button id="join-membership" data-name="Button"></button></main>';
function memberUi(actions={}){const f=uiFixture(memberHtml,actions);f.doc.querySelector('h1').textContent=memberFavorite.displayName;f.doc.getElementById('join-membership').textContent='参加手続きへ';return f;}

test('メンバーシップはホームとjoinだけ登録対象。URLを正規化し、同じ作者や同名タグとは区別',()=>{
 const c=fixture().core;for(const tail of ['', '/', '/join','/join/?x=1'])assert.deepEqual(plain(c.membershipPage(memberUrl+tail)),{type:'membership',user:'akb428'});
 for(const url of [memberUrl+'/join/confirm',memberUrl+'/unknown',memberUrl.replace('akb428','settings'),memberUrl.replace('https:','http:'),memberUrl.replace('note.com','evil.test'),'https://note.com/akb428'])assert.equal(c.membershipPage(url),null);
 assert.equal(c.favoriteUrl(memberFavorite),memberUrl);assert.equal(c.favoriteLabel(memberFavorite),'AI活用実践ラボ');assert.notEqual(c.favoriteKey(memberFavorite),c.favoriteKey({type:'user',userId:'akb428',displayName:'作者'}));assert.notEqual(c.favoriteKey(memberFavorite),c.favoriteKey('AI活用実践ラボ'));
 for(const patch of [{userId:'https://evil.test'},{displayName:'bad\nname'},{type:'unknown'},{extra:true}])assert.throws(()=>c.favoriteMembership({...memberFavorite,...patch}));
});

test('4種類の追加・順序・移動・削除を共用し、メンバーシップの重複と選択グループ独立を維持',async()=>{
 const f=fixture({...groups(['A',favoriteCreator,favoriteMagazine]),tagSchemaVersion:4,selectedTagGroupId:'group3',authorDisplayRules:[{userId:'akb428',displayName:'作者',action:'hide'}],authorDisplayRevision:1});await f.controller.tag(memberOperation(),memberOptions());assert.equal(f.stored.tagSchemaVersion,5);assert.deepEqual(f.stored.tagGroups[0].tags,['A',favoriteCreator,favoriteMagazine,memberFavorite]);assert.equal(f.stored.selectedTagGroupId,'group3');assert.equal(f.stored.groupSelectionRevision,0);assert.equal(f.stored.authorDisplayRules[0].action,'hide');
 await assert.rejects(f.controller.tag(memberOperation('group1',{...memberFavorite,userId:'AKB428'}),memberOptions()),/既に登録/);await f.controller.tag(memberOperation('group2'),memberOptions());await f.controller.tag({type:'MOVE_TAG',groupId:'group1',tag:memberFavorite,beforeTag:favoriteMagazine});assert.deepEqual(f.stored.tagGroups[0].tags,['A',favoriteCreator,memberFavorite,favoriteMagazine]);
 await f.controller.tag({type:'TRANSFER_TAG',groupId:'group1',targetGroupId:'group4',tag:memberFavorite});await f.controller.tag({type:'REMOVE_TAG',groupId:'group4',tag:memberFavorite});assert.equal(f.stored.tagGroups[3].tags.length,0);assert.equal(f.stored.tagSchemaVersion,5);assert.deepEqual(plain((await f.restart().getState()).tagGroups),f.stored.tagGroups);
});

test('メンバーシップ保存も直列化し、OFF・別モード・偽登録・移動中・保存失敗では変更しない',async()=>{
 for(const patch of [{enabled:false},{mode:'social'},{mode:'severe'}]){const f=fixture(patch);await assert.rejects(f.controller.tag(memberOperation(),memberOptions()));assert.equal(f.writes,0);}
 const f=fixture({...groups(['A'])});for(const options of [{},{...memberOptions(),currentMembership:false},{...memberOptions(),currentUser:'other'},{...memberOptions(),validateCurrent:async()=>false}])await assert.rejects(f.controller.tag(memberOperation(),options));assert.equal(f.writes,0);f.options.fail=true;await assert.rejects(f.controller.tag(memberOperation(),memberOptions()));assert.deepEqual(f.stored.tagGroups[0].tags,['A']);f.options.fail=false;
 await Promise.all([f.controller.tag(memberOperation(),memberOptions()),f.controller.tag({type:'ADD_TAG',groupId:'group1',tag:'B'}),f.controller.save({dashboardDisabled:true})]);assert.deepEqual(f.stored.tagGroups[0].tags,['A',memberFavorite,'B']);assert.equal(f.stored.dashboardDisabled,true);
});

test('形式7で4種類を往復し、形式5の旧データにも対応。不正な項目だけを無視する',async()=>{
 const f=fixture({...groups(['A',favoriteCreator,favoriteMagazine,memberFavorite]),tagSchemaVersion:5}),json=f.core.exportSettings(await f.controller.getState()),d=JSON.parse(json);assert.equal(d.schemaVersion,7);const t=fixture();await t.controller.importSettings({json,expectedToken:t.core.settingsToken(t.stored)});assert.deepEqual(t.stored.tagGroups[0].tags,['A',favoriteCreator,favoriteMagazine,memberFavorite]);assert.equal(t.stored.tagSchemaVersion,5);assert.equal(t.core.exportSettings(await t.controller.getState()),json);
 const before=plain(t.stored);for(const change of [x=>x.settings.tagGroups[0].items.push({...memberFavorite,userId:'AKB428'}),x=>x.settings.tagGroups[0].items[3].userId='settings',x=>x.settings.tagGroups[0].items[3].url=memberUrl,x=>x.settings.tagGroups[0].items[3].type='other']){const bad=JSON.parse(json);change(bad);const report=t.core.inspectSettingsImport(JSON.stringify(bad),before);assert.ok(report.ignored.length>0);assert.ok(report.settings.tagGroups[0].tags.length>=3);}

 d.schemaVersion=5;delete d.settings.hideLikeCounts;d.settings.tagGroups[0].items.pop();await t.controller.importSettings({json:JSON.stringify(d),expectedToken:t.core.settingsToken(t.stored)});assert.deepEqual(t.stored.tagGroups[0].tags,['A',favoriteCreator,favoriteMagazine]);assert.equal(t.stored.tagSchemaVersion,4);
 const broken=fixture({...groups([memberFavorite]),tagSchemaVersion:4});assert.ok((await broken.controller.getState()).tagWarning);await broken.controller.save({dashboardDisabled:true});assert.deepEqual(broken.stored.tagGroups[0].tags,[memberFavorite]);await assert.rejects(broken.controller.tag(memberOperation(),memberOptions()));
});

test('人のSVGは作者名の下で初期閉。参加操作に触れず登録先だけに追加し、Escapeで閉じる',async()=>{
 const b=fixture({...groups(),selectedTagGroupId:'group3',noteUserId:'akb428'});let calls=[];const f=memberUi({async addCurrentMembership(groupId,userId,displayName,position){calls.push([groupId,userId,displayName,position]);const state=await b.controller.tag(memberOperation(groupId,{type:'membership',userId,displayName}),memberOptions());f.ui.update(state,memberUrl);}});f.ui.update(f.core.readSettings(b.stored),memberUrl);const mount=f.doc.querySelector('[class="hikikomori-note-membership-controls"]'),toggle=mount.children[0],panel=mount.children[1];assert.equal(mount.parentElement.children.at(-1),mount);assert.equal(mount.parentElement.children[1].getAttribute('id'),'membership-creator');assert.ok(toggle.querySelector('svg'));assert.equal(toggle.getAttribute('aria-label'),'このメンバーシップをお気に入りに追加');assert.equal(panel.hidden,true);toggle.onclick();assert.equal(panel.hidden,false);const select=panel.querySelector('select'),save=panel.querySelector('button');assert.equal(save.disabled,true);select.value='group2';select.onchange();await save.onclick({shiftKey:true});assert.deepEqual(calls,[['group2','akb428','AI活用実践ラボ','start']]);assert.match(panel.textContent,/登録済み/);assert.equal(save.disabled,true);assert.equal(b.stored.selectedTagGroupId,'group3');assert.equal(f.doc.getElementById('join-membership').textContent,'参加手続きへ');assert.equal(f.doc.getElementById('join-membership').getAttribute('data-hikikomori-note-owned'),null);
 select.value='group1';select.onchange();assert.equal(save.disabled,false);select.focus();panel.fire('keydown',{key:'Escape'});assert.equal(panel.hidden,true);assert.equal(f.doc.activeElement,toggle);f.win.wide=false;f.ui.update(f.core.readSettings(b.stored),memberUrl);assert.equal(mount.isConnected,true);assert.equal(select.value,'group1');assert.equal(f.doc.querySelectorAll('[class="hikikomori-note-membership-controls"]').length,1);
});

test('join画面でも登録し、DOM差し替え・別作者・モード/OFF・未知構造では安全に縮退する',()=>{
 const f=memberUi({async addCurrentMembership(){}}),state=f.core.readSettings({...groups()});f.ui.update(state,memberUrl+'/join');let mount=f.doc.querySelector('[class="hikikomori-note-membership-controls"]');assert.ok(mount);mount.remove();f.ui.update(state,memberUrl+'/join');assert.notEqual(f.doc.querySelector('[class="hikikomori-note-membership-controls"]'),mount);
 for(const patch of [{enabled:false},{mode:'social'},{mode:'severe'}]){f.ui.update({...state,...patch},memberUrl);assert.equal(f.doc.querySelector('[class="hikikomori-note-membership-controls"]'),null);f.ui.update(state,memberUrl);assert.equal(profilePanel(f).hidden,true);}
 f.doc.querySelector('a').href='https://note.com/other';f.ui.update(state,memberUrl);assert.equal(f.doc.querySelector('[class="hikikomori-note-membership-controls"]'),null);f.ui.update(state,memberUrl.replace('akb428','other'));assert.ok(f.doc.querySelector('[class="hikikomori-note-membership-controls"]'));f.ui.update(state,'https://note.com/search');assert.equal(f.doc.querySelector('[class="hikikomori-note-membership-controls"]'),null);
 for(const change of [x=>x.doc.getElementById('membership-identity').className='unknown',x=>x.doc.querySelector('a').removeAttribute('aria-label'),x=>x.doc.querySelector('img').remove(),x=>x.doc.querySelector('h1').textContent='',x=>{const article=x.doc.createElement('article');x.doc.root.append(article);article.append(x.doc.querySelector('header'));}]){const p=memberUi({async addCurrentMembership(){}});change(p);p.ui.update(p.core.readSettings({...groups()}),memberUrl);assert.equal(p.doc.querySelector('[class="hikikomori-note-membership-controls"]'),null);}
 f.doc.querySelector('a').href='https://note.com/akb428';f.ui.update(state,memberUrl);mount=f.doc.querySelector('[class="hikikomori-note-membership-controls"]');f.ui.stop();assert.equal(mount.isConnected,false);
});

test('メンバーシップ登録の未確認結果は再確認まで自動再送しない',async()=>{
 let calls=0;const f=memberUi({async addCurrentMembership(){calls++;throw Object.assign(Error('結果不明'),{code:'UNCONFIRMED'});},async refresh(){}});f.ui.update(f.core.readSettings({...groups()}),memberUrl);const panel=profilePanel(f),select=panel.querySelector('select'),save=panel.querySelector('button');select.value='group2';select.onchange();await save.onclick();await save.onclick();assert.equal(calls,1);assert.equal(save.disabled,true);await panel.querySelectorAll('button')[1].onclick();assert.equal(save.disabled,false);
});

test('メンバーシップは左メニューで人SVGと新しいタブ、設定で同じタブのリンクと共通管理',async()=>{
 const state={...groups(['A',memberFavorite,favoriteMagazine,favoriteCreator]),tagSchemaVersion:5},f=uiFixture(sidebarHtml);f.ui.update(f.core.readSettings(state),'https://note.com/following');const link=f.doc.querySelector('ul').children[1].querySelector('a');assert.equal(link.href,memberUrl);assert.equal(link.getAttribute('target'),'_blank');assert.equal(link.getAttribute('rel'),'noopener noreferrer');assert.equal(link.querySelector('path').getAttribute('d'),f.core.membershipIconPath);assert.match(link.getAttribute('aria-label'),/メンバーシップ/);
 const h=homeFixture({state});await flush();const row=h.nodes.get('edit-tags').children[1],name=row.children[0];assert.equal(name.textContent,'AI活用実践ラボ (akb428)');assert.equal(name.href,memberUrl);assert.equal(name.getAttribute('target'),'_self');assert.equal(name.querySelector('path').getAttribute('d'),h.c.HikikomoriNote.membershipIconPath);row.querySelector('button').onclick();await flush();assert.deepEqual(h.state.tagGroups[0].tags,[memberFavorite,'A',favoriteMagazine,favoriteCreator]);
 const d=JSON.parse(h.c.HikikomoriNote.exportSettings(h.c.HikikomoriNote.readSettings(h.state)));d.schemaVersion=5;delete d.settings.hideLikeCounts;d.settings.tagGroups[0].items.shift();h.nodes.get('settings-json').value=JSON.stringify(d);h.nodes.get('settings-json').oninput();h.options.confirm=()=>false;h.nodes.get('import-settings').onclick();await flush();assert.match(h.confirmations.at(-1),/指定された一覧/);assert.equal(h.state.tagGroups[0].tags[0].type,'membership');
});

test('メンバーシップ登録メッセージは現在URL・pendingUrl・フレームと保存直前を照合',async()=>{
 let tab={url:memberUrl+'/join'};const c=vm.createContext({URL,location:{href:tab.url},chrome:{runtime:{id:'self',sendMessage:async m=>({ok:true,settings:m})},tabs:{get:async()=>tab}}});for(const file of ['src/common.js','src/platform/browser-api.js'])vm.runInContext(source(file),c);const check=c.HikikomoriNoteBackgroundPlatform.currentMembershipPage,sender={id:'self',frameId:0,tab:{id:1},url:memberUrl};assert.equal((await check(sender,tab.url)).user,'akb428');assert.equal(await check(sender,memberUrl),null);tab.pendingUrl='https://note.com/other/membership';assert.equal(await check(sender,tab.url),null);delete tab.pendingUrl;for(const bad of [{...sender,frameId:1},{...sender,id:'other'},{...sender,url:'https://evil.test'}])assert.equal(await check(bad,tab.url),null);const sent=await c.HikikomoriNotePlatform.addCurrentMembership('group2','akb428','ラボ');assert.equal(sent.patch.pageUrl,tab.url);
 const b=fixture();let handler,checks=0,change=false;const port={onInstalled(){},onStartup(){},onAction(){},onMessage(fn){handler=fn;},isHomeSender:s=>s.home===true,isNoteSender:s=>s.note===true,currentMembershipPage:async()=>({type:'membership',user:change&&++checks>1?'other':'akb428'})};const bg=vm.createContext({console,HikikomoriNoteBackgroundPlatform:port,HikikomoriNoteRouting:{createController:()=>b.controller}});vm.runInContext(source('src/background.js'),bg);await flush();const patch={groupId:'group2',userId:'akb428',displayName:'AI活用実践ラボ',pageUrl:memberUrl};const send=(patch,sender={note:true},type='add-current-membership')=>new Promise(resolve=>{if(handler({type,patch},sender,resolve)===false)resolve(null);});assert.equal(await send(patch,{home:true}),null);assert.equal(await send(patch,{note:false}),null);assert.equal((await send({...patch,userId:'other'})).ok,false);b.stored.tagGroups[1].tags=['Existing'];assert.equal((await send({...patch,position:'start'})).ok,true);assert.deepEqual(b.stored.tagGroups[1].tags,[memberFavorite,'Existing']);change=true;assert.equal((await send({...patch,groupId:'group3'})).ok,false);assert.equal(b.writes,1);assert.equal((await send(memberOperation(),{home:true},'tag-operation')).ok,false);
});
test('メンバーシップ画面は残存する作者用DOMに登録・表示管理を差し込まず、メンバーシップだけを扱う',()=>{
 const f=memberUi({async addCurrentMembership(){},async addCurrentUser(){}}),aside=f.doc.createElement('aside');aside.className='w-full lg:w-96';const identity=f.doc.createElement('div'),h=f.doc.createElement('h1'),avatar=f.doc.createElement('button'),a=f.doc.createElement('a');avatar.setAttribute('data-name','avatar');a.href='https://note.com/akb428/followings';identity.append(h,avatar,a);aside.append(identity);f.doc.root.append(aside);f.ui.update(f.core.readSettings({...groups(),noteUserId:'me'}),memberUrl);assert.ok(f.doc.querySelector('[class="hikikomori-note-membership-controls"]'));assert.equal(f.doc.querySelector('[class="hikikomori-note-profile-controls"]'),null);assert.equal(f.doc.querySelector('button[data-author-save]'),null);
});
const membershipExamplesHtml='<main><div id="membership-settings-form"><input name="title"></div><aside id="reference-aside" class="order-2 w-full flex-none py-2 md:order-3 md:max-w-[12.5rem] md:py-0 lg:max-w-[18rem]"><div id="reference-group" class="flex flex-col gap-y-4"><div id="reference-box" class="flex flex-col gap-y-4 bg-background-primary p-4 md:p-6"><div class="block md:hidden"><details class="group"><summary></summary><div><form action="/search" method="get" target="_blank" rel="noopener"><label></label><input name="q"><input type="hidden" value="circle" name="context"></form><ul role="tabpanel"><li><a href="https://note.com/creator/membership"></a></li></ul></div></details></div><div class="hidden md:block"><details class="group" open=""><summary></summary><div><form action="/search" method="get" target="_blank" rel="noopener"><input name="q"><input type="hidden" value="circle" name="context"></form><ul role="tabpanel"><li><a href="https://custom.test/membership"></a></li></ul></div></details></div></div></div></aside></main>';
const membershipExamplesMarker='data-hikikomori-note-membership-examples-hidden';
function examplesFixture(){const f=uiFixture(membershipExamplesHtml);for(const summary of f.doc.querySelectorAll('summary'))summary.textContent='参考事例';return f;}

test('メンバーシップ設定の参考事例はどちらかの非表示設定ONでPC・スマホの箱全体を隠す',()=>{
 for(const mode of ['normal','social','severe'])for(const path of ['/membership/settings','/membership/settings/manage/'])for(const hidePaidArticles of [false,true])for(const hideArticleRecommendations of [false,true]){
  const f=examplesFixture(),s=f.core.readSettings({...groups(),mode,hidePaidArticles,hideArticleRecommendations});f.ui.update(s,'https://note.com'+path+'?x=1');assert.equal(f.doc.getElementById('reference-aside').hasAttribute(membershipExamplesMarker),hidePaidArticles||hideArticleRecommendations);assert.equal(f.doc.getElementById('membership-settings-form').hasAttribute(membershipExamplesMarker),false);assert.equal(f.doc.querySelectorAll('form').length,2);f.win.wide=false;f.ui.update(s,'https://note.com'+path+'?x=1');assert.equal(f.doc.getElementById('reference-aside').hasAttribute(membershipExamplesMarker),hidePaidArticles||hideArticleRecommendations);
 }
 assert.ok(source('src/content.css').includes('[data-hikikomori-note-membership-examples-hidden] { display: none !important; }'));
});

test('参考事例の非表示は両方OFF・拡張OFF・対象外URL・停止で復元し、作者の許可等に依存しない',()=>{
 const f=examplesFixture(),s=f.core.readSettings({...groups(),hidePaidArticles:true,noteUserId:'creator',authorDisplayRules:[{userId:'other',displayName:'許可',action:'allow'}],authorDisplayRevision:1}),aside=f.doc.getElementById('reference-aside');
 for(const patch of [{hidePaidArticles:false,hideArticleRecommendations:false},{enabled:false}]){f.ui.update(s,'https://note.com/membership/settings');assert.equal(aside.hasAttribute(membershipExamplesMarker),true);f.ui.update({...s,...patch},'https://note.com/membership/settings');assert.equal(aside.hasAttribute(membershipExamplesMarker),false);}
 for(const url of ['https://note.com/creator/membership','https://note.com/membership/settings/other','https://note.com/membership/settings/manage/other','https://note.com/settings','https://note.com/notes/purchased','https://evil.test/membership/settings','broken']){f.ui.update(s,'https://note.com/membership/settings/manage');f.ui.update(s,url);assert.equal(aside.hasAttribute(membershipExamplesMarker),false,url);}
 f.ui.update(s,'https://note.com/membership/settings');f.ui.stop();assert.equal(aside.hasAttribute(membershipExamplesMarker),false);assert.equal(aside.isConnected,true);
});

test('参考事例の後挿入・後から増える候補・全体の差し替えを既存のDOM通知で処理する',()=>{
 const f=examplesFixture(),s=f.core.readSettings({...groups(),hideArticleRecommendations:true}),aside=f.doc.getElementById('reference-aside'),parent=aside.parentElement;aside.remove();f.ui.update(s,'https://note.com/membership/settings');parent.append(aside);f.ui.invalidatePaidCards();f.ui.update(s,'https://note.com/membership/settings');assert.equal(aside.hasAttribute(membershipExamplesMarker),true);
 const item=f.doc.createElement('li');f.doc.querySelector('ul').append(item);assert.equal(aside.hasAttribute(membershipExamplesMarker),true);f.ui.invalidatePaidCards();f.ui.update(s,'https://note.com/membership/settings');assert.equal(aside.hasAttribute(membershipExamplesMarker),true);
 const other=examplesFixture(),replacement=other.doc.getElementById('reference-aside');aside.remove();parent.append(replacement);f.ui.invalidatePaidCards();f.ui.update(s,'https://note.com/membership/settings');assert.equal(aside.hasAttribute(membershipExamplesMarker),false);assert.equal(replacement.hasAttribute(membershipExamplesMarker),true);
});

test('未知構造・本文・拡張所有の参考事例は隠さず、同じaside内の別の設定枠を巻き込まない',()=>{
 for(const change of [f=>f.doc.getElementById('reference-aside').className='unknown',f=>f.doc.getElementById('reference-box').className='unknown',f=>{for(const title of f.doc.querySelectorAll('summary'))title.textContent='別の案内';},f=>{for(const form of f.doc.querySelectorAll('form'))form.setAttribute('action','https://evil.test/search');},f=>{for(const input of f.doc.querySelectorAll('input[name="context"]'))input.setAttribute('value','note');},f=>{const a=f.doc.createElement('article');f.doc.root.append(a);a.append(f.doc.getElementById('reference-aside'));},f=>f.doc.getElementById('reference-aside').setAttribute('data-hikikomori-note-owned','')]){const f=examplesFixture();change(f);f.ui.update(f.core.readSettings({...groups(),hidePaidArticles:true}),'https://note.com/membership/settings');assert.equal(f.doc.getElementById('reference-aside').hasAttribute(membershipExamplesMarker),false);assert.equal(f.doc.getElementById('reference-box').hasAttribute(membershipExamplesMarker),false);}
 const f=examplesFixture(),s=f.core.readSettings({...groups(),hideArticleRecommendations:true}),aside=f.doc.getElementById('reference-aside'),group=f.doc.getElementById('reference-group'),box=f.doc.getElementById('reference-box'),other=f.doc.createElement('div');group.append(other);f.ui.update(s,'https://note.com/membership/settings/manage');assert.equal(aside.hasAttribute(membershipExamplesMarker),false);assert.equal(box.hasAttribute(membershipExamplesMarker),true);assert.equal(other.hasAttribute(membershipExamplesMarker),false);other.remove();f.ui.invalidatePaidCards();f.ui.update(s,'https://note.com/membership/settings/manage');assert.equal(box.hasAttribute(membershipExamplesMarker),false);assert.equal(aside.hasAttribute(membershipExamplesMarker),true);
});
const magazinePromotionsHtml='<main><section id="actual-magazines"></section><aside id="magazine-promotions" class="w-full [grid-area:aside] md:max-w-[17.5rem]"><div id="magazine-promotion-group" class="space-y-2 md:space-y-4"><div id="magazine-membership-banner" class="relative mx-2 flex overflow-hidden rounded-lg md:mx-0"><img alt="月額サブスクつくるならnoteメンバーシップ" src="https://assets.st-note.com/poc-image/manual/note-common-images/production/banner/banner_membership_lp.png?width=620&amp;dpr=2"><div></div><a class="absolute inset-0" aria-label="メンバーシップについて詳しく見る" title="メンバーシップについて詳しく見る" href="https://note.com/lp/membership/start" target="_blank" rel="noopener"></a></div><div id="magazine-guide" class="rounded-lg bg-background-primary p-6"><h3></h3><div><section><h4></h4><ul><li><a href="https://help-note.com/hc/ja/articles/360000383501"></a></li></ul></section><section><h4></h4><ul><li><a href="https://note.com/notemag/n/n7eaea77c4dc6"></a></li></ul></section></div></div></div></aside></main>';
const magazinePromotionMarker='data-hikikomori-note-magazine-promotion-hidden';
function magazinePromotionsFixture(){const f=uiFixture(magazinePromotionsHtml);f.doc.querySelector('h3').textContent='マガジンをもっと活用するには';return f;}

test('指定5種のマガジン一覧ではおすすめ非表示だけでバナーと案内枠をまとめて隠す',()=>{
 for(const mode of ['normal','social','severe'])for(const page of ['all','my','follow','editable','readable']){
  const f=magazinePromotionsFixture(),aside=f.doc.getElementById('magazine-promotions'),s=f.core.readSettings({...groups(),mode,hideArticleRecommendations:true,hidePaidArticles:false});
  for(const url of [`https://note.com/magazines/${page}`,`https://note.com/magazines/${page}/?p=2#list`]){f.ui.update(s,url);assert.equal(aside.hasAttribute(magazinePromotionMarker),true);f.win.wide=false;f.ui.update(s,url);assert.equal(aside.hasAttribute(magazinePromotionMarker),true);assert.equal(f.doc.getElementById('actual-magazines').hasAttribute(magazinePromotionMarker),false);}
  f.ui.update({...s,hideArticleRecommendations:false,hidePaidArticles:true},`https://note.com/magazines/${page}`);assert.equal(aside.hasAttribute(magazinePromotionMarker),false);
 }
 assert.ok(source('src/content.css').includes('[data-hikikomori-note-magazine-promotion-hidden] { display: none !important; }'));
});

test('マガジン一覧の運営案内は設定解除・OFF・対象外URL・停止で復元する',()=>{
 const f=magazinePromotionsFixture(),aside=f.doc.getElementById('magazine-promotions'),s=f.core.readSettings({...groups(),hideArticleRecommendations:true});
 for(const patch of [{enabled:false},{hideArticleRecommendations:false}]){f.ui.update(s,'https://note.com/magazines/all');f.ui.update({...s,...patch},'https://note.com/magazines/all');assert.equal(aside.hasAttribute(magazinePromotionMarker),false);}
 for(const url of ['https://note.com/magazines','https://note.com/magazines/all/other','https://note.com/magazines/other','https://note.com/creator/magazines','https://note.com/creator/m/m123','https://evil.test/magazines/all','broken']){f.ui.update(s,'https://note.com/magazines/all');f.ui.update(s,url);assert.equal(aside.hasAttribute(magazinePromotionMarker),false,url);}
 f.ui.update(s,'https://note.com/magazines/all');f.ui.stop();assert.equal(aside.hasAttribute(magazinePromotionMarker),false);assert.equal(aside.isConnected,true);
});

test('マガジン案内枠の後挿入・差し替え・バナー内容更新にも追従する',()=>{
 const f=magazinePromotionsFixture(),aside=f.doc.getElementById('magazine-promotions'),parent=aside.parentElement,s=f.core.readSettings({...groups(),hideArticleRecommendations:true});aside.remove();f.ui.update(s,'https://note.com/magazines/all');parent.append(aside);f.ui.invalidatePaidCards();f.ui.update(s,'https://note.com/magazines/all');assert.equal(aside.hasAttribute(magazinePromotionMarker),true);
 f.doc.querySelector('img').setAttribute('alt','次のメンバーシップキャンペーン');f.doc.querySelector('img').setAttribute('src','https://assets.st-note.com/poc-image/manual/production/next.png');f.ui.invalidatePaidCards();f.ui.update(s,'https://note.com/magazines/all');assert.equal(aside.hasAttribute(magazinePromotionMarker),true);
 const replacement=magazinePromotionsFixture().doc.getElementById('magazine-promotions');aside.remove();parent.append(replacement);f.ui.invalidatePaidCards();f.ui.update(s,'https://note.com/magazines/all');assert.equal(aside.hasAttribute(magazinePromotionMarker),false);assert.equal(replacement.hasAttribute(magazinePromotionMarker),true);
});

test('本文・未知構造・外部リンクは隠さず、同じasideの別枠は巻き込まない',()=>{
 for(const change of [f=>f.doc.getElementById('magazine-promotions').className='unknown',f=>{f.doc.getElementById('magazine-membership-banner').className='unknown';f.doc.getElementById('magazine-guide').className='unknown';},f=>{for(const a of f.doc.querySelectorAll('a'))a.href='https://evil.test/promo';},f=>{const article=f.doc.createElement('article');f.doc.root.append(article);article.append(f.doc.getElementById('magazine-promotions'));},f=>f.doc.getElementById('magazine-promotions').setAttribute('data-hikikomori-note-owned','')]){const f=magazinePromotionsFixture();change(f);f.ui.update(f.core.readSettings({...groups(),hideArticleRecommendations:true}),'https://note.com/magazines/all');for(const id of ['magazine-promotions','magazine-membership-banner','magazine-guide'])assert.equal(f.doc.getElementById(id).hasAttribute(magazinePromotionMarker),false,id);}
 const f=magazinePromotionsFixture(),aside=f.doc.getElementById('magazine-promotions'),group=f.doc.getElementById('magazine-promotion-group'),other=f.doc.createElement('div'),s=f.core.readSettings({...groups(),hideArticleRecommendations:true});group.append(other);f.ui.update(s,'https://note.com/magazines/all');assert.equal(aside.hasAttribute(magazinePromotionMarker),false);assert.equal(other.hasAttribute(magazinePromotionMarker),false);for(const id of ['magazine-membership-banner','magazine-guide'])assert.equal(f.doc.getElementById(id).hasAttribute(magazinePromotionMarker),true);other.remove();f.ui.invalidatePaidCards();f.ui.update(s,'https://note.com/magazines/all');assert.equal(aside.hasAttribute(magazinePromotionMarker),true);for(const id of ['magazine-membership-banner','magazine-guide'])assert.equal(f.doc.getElementById(id).hasAttribute(magazinePromotionMarker),false);
});
const categorySidebarHtml='<div id="category-grid" class="min-h-screen lg:grid lg:grid-cols-[202px_minmax(0,1fr)]"><div id="horizontal"><nav aria-label="カテゴリナビゲーション" class="hidden-scrollbar h-full overflow-x-auto"><a href="https://note.com/trend"></a></nav></div><div id="category-sidebar" class="sticky top-3 hidden h-full max-h-screen w-[11.375rem] overflow-y-auto pr-4 lg:block"><div id="category-original"><div class="flex flex-col gap-4"><nav id="category-nav" aria-label="カテゴリナビゲーション" class="flex flex-col gap-4"><a href="https://note.com/trend"></a><a href="https://note.com/contests"></a></nav><nav aria-label="noteについて"></nav></div></div></div><main id="category-main"><article></article></main></div>';
test('新しいDIVのカテゴリ左メニューも通常モードで差し替え、スキ数設定に依存しない',()=>{
 for(const hideLikeCounts of [false,true]){
  const f=uiFixture(categorySidebarHtml),settings=f.core.readSettings({...groups(['AI']),hideLikeCounts}),url='https://note.com/following';f.ui.update(settings,url);
  const host=f.doc.getElementById('category-sidebar'),menu=host.querySelector('[class="hikikomori-note-navigation"]');assert.ok(menu);assert.ok(menu.textContent.includes('AI'));
  assert.equal(f.doc.getElementById('category-original').hasAttribute('data-hikikomori-note-menu-hidden'),true);
  for(const id of ['category-main','horizontal'])assert.equal(f.doc.getElementById(id).hasAttribute('data-hikikomori-note-menu-hidden'),false);
  f.ui.update(settings,url);assert.equal(host.querySelectorAll('[class="hikikomori-note-navigation"]').length,1);
 }
});
test('新しい左メニューでも社会復帰・拡張OFF・停止時は公式表示へ復元',()=>{
 const f=uiFixture(categorySidebarHtml),settings=f.core.readSettings({...groups(['AI'])}),url='https://note.com/following',original=f.doc.getElementById('category-original'),host=f.doc.getElementById('category-sidebar');
 for(const patch of [{mode:'social'},{enabled:false}]){
  f.ui.update(settings,url);assert.ok(host.querySelector('[class="hikikomori-note-navigation"]'));f.ui.update({...settings,...patch},url);
  assert.equal(original.hasAttribute('data-hikikomori-note-menu-hidden'),false);assert.equal(host.querySelector('[class="hikikomori-note-navigation"]'),null);
 }
 f.ui.update(settings,url);f.ui.stop();assert.equal(original.hasAttribute('data-hikikomori-note-menu-hidden'),false);
});
test('新しい左カラムの後挿入・公式DOM差し替えでもメニューを復元する',()=>{
 const f=uiFixture(''),settings=f.core.readSettings({...groups(['AI'])}),url='https://note.com/following';f.ui.update(settings,url);
 const first=documentFromHtml(categorySidebarHtml);f.doc.root.append(first.root.children[0]);f.ui.update(settings,url);assert.ok(first.getElementById('category-sidebar').querySelector('[class="hikikomori-note-navigation"]'));
 first.getElementById('category-grid').remove();const next=documentFromHtml(categorySidebarHtml);f.doc.root.append(next.root.children[0]);f.ui.update(settings,url);
 assert.ok(next.getElementById('category-sidebar').querySelector('[class="hikikomori-note-navigation"]'));assert.equal(first.getElementById('category-original').hasAttribute('data-hikikomori-note-menu-hidden'),false);
});
test('カテゴリ名だけや幅だけの未知DIV、本文・横並びナビを左メニューと誤認しない',()=>{
 for(const change of [f=>f.doc.getElementById('category-grid').className='',f=>f.doc.getElementById('category-nav').className='flex gap-4',f=>f.doc.getElementById('category-nav').querySelector('a').href='https://example.org/trend',f=>f.doc.getElementById('category-main').append(f.doc.getElementById('category-sidebar')),f=>f.doc.getElementById('category-sidebar').classList.remove('overflow-y-auto')]){
  const f=uiFixture(categorySidebarHtml);change(f);f.ui.update(f.core.readSettings({...groups(['AI'])}),'https://note.com/following');assert.equal(f.doc.querySelector('[class="hikikomori-note-navigation"]'),null);assert.equal(f.doc.getElementById('category-original').hasAttribute('data-hikikomori-note-menu-hidden'),false);
 }
});
test('DIVの左カラムもヘッダ固定の位置調整と狭幅ハンバーガーに対応する',()=>{
 const f=uiFixture(pinnableHeaderHtml+categorySidebarHtml),host=f.doc.getElementById('category-sidebar'),settings=f.core.readSettings({...groups(['AI']),keepNoteHeaderVisible:true}),url='https://note.com/following';
 f.doc.querySelector('header').getBoundingClientRect=()=>({height:65,width:1280});f.ui.update(settings,url);assert.equal(host.hasAttribute('data-hikikomori-note-header-sidebar'),true);assert.match(f.doc.querySelector('style').textContent,/77px/);
 host.width=0;f.win.wide=false;f.ui.update(settings,url);assert.ok(f.doc.querySelector('[class="hikikomori-note-mobile-toggle"]'));assert.equal(host.querySelector('[class="hikikomori-note-navigation"]'),null);
 host.width=182;f.win.wide=true;f.ui.update(settings,url);assert.ok(host.querySelector('[class="hikikomori-note-navigation"]'));assert.equal(f.doc.querySelector('[class="hikikomori-note-mobile-toggle"]'),null);
 f.ui.stop();assert.equal(host.hasAttribute('data-hikikomori-note-header-sidebar'),false);
});
test('共通左メニューは検索のlg:block・タグのlg:contentsラッパーと直下配置を同じ処理で扱う',()=>{
 const sideStart=categorySidebarHtml.indexOf('<div id="category-sidebar"'),mainStart=categorySidebarHtml.indexOf('<main id="category-main"');
 const htmlFor=wrapper=>categorySidebarHtml.slice(0,sideStart)+(wrapper?`<div id="sidebar-wrapper" class="${wrapper}">`:'')+categorySidebarHtml.slice(sideStart,mainStart)+(wrapper?'</div>':'')+categorySidebarHtml.slice(mainStart);
 for(const [url,wrapper,columns] of [
  ['https://note.com/following','',false],
  ['https://note.com/search?q=%23%E3%82%8B%E3%81%BF%E3%81%AA%E3%83%BC%E5%85%88%E7%94%9F&context=note&mode=search&sort=new','hidden lg:block',false],
  ['https://note.com/tag/ComfyUI','hidden lg:contents',true],
  ['https://note.com/topic/challenge','',false]
 ])for(const hideLikeCounts of [false,true]){
  const f=uiFixture(pinnableHeaderHtml+htmlFor(wrapper)),settings=f.core.readSettings({...groups(['AI']),hideLikeCounts,keepNoteHeaderVisible:true}),host=f.doc.getElementById('category-sidebar'),original=f.doc.getElementById('category-original');
  if(columns)f.doc.getElementById('category-grid').className='min-h-screen lg:grid lg:grid-cols-[12.625rem_minmax(0,1fr)]';
  f.ui.update(settings,url);assert.ok(host.querySelector('[class="hikikomori-note-navigation"]'),url);assert.equal(original.hasAttribute('data-hikikomori-note-menu-hidden'),true);assert.equal(host.hasAttribute('data-hikikomori-note-header-sidebar'),true);
  if(wrapper)assert.equal(f.doc.getElementById('sidebar-wrapper').hasAttribute('data-hikikomori-note-menu-hidden'),false);
  assert.equal(f.doc.getElementById('category-main').hasAttribute('data-hikikomori-note-menu-hidden'),false);
  host.width=0;f.win.wide=false;f.ui.update(settings,url);assert.ok(f.doc.querySelector('[class="hikikomori-note-mobile-toggle"]'),url);
  host.width=182;f.win.wide=true;f.ui.update(settings,url);assert.ok(host.querySelector('[class="hikikomori-note-navigation"]'));
  f.ui.update({...settings,enabled:false},url);assert.equal(original.hasAttribute('data-hikikomori-note-menu-hidden'),false);assert.equal(host.hasAttribute('data-hikikomori-note-header-sidebar'),false);
 }
});
test('検索・タグの共通検出でも未知ラッパー・二重ラッパー・main内は変更しない',()=>{
 for(const kind of ['unknown','nested','main']){
  const f=uiFixture(categorySidebarHtml),host=f.doc.getElementById('category-sidebar'),grid=f.doc.getElementById('category-grid'),wrapper=f.doc.createElement('div');
  wrapper.className=kind==='unknown'?'flex':'hidden lg:block';grid.prepend(wrapper);wrapper.append(host);
  if(kind==='nested'){const outer=f.doc.createElement('div');outer.className='hidden lg:block';grid.prepend(outer);outer.append(wrapper);}
  if(kind==='main')f.doc.getElementById('category-main').append(wrapper);
  f.ui.update(f.core.readSettings({...groups(['AI'])}),'https://note.com/search?q=test');assert.equal(host.querySelector('[class="hikikomori-note-navigation"]'),null);assert.equal(f.doc.getElementById('category-original').hasAttribute('data-hikikomori-note-menu-hidden'),false);
 }
});
test('重度モードの共通左メニューは設定済みの自分のページ1件だけ。お気に入りとTLは出さない',()=>{
 for(const html of [sidebarHtml,categorySidebarHtml])for(const url of ['https://note.com/following','https://note.com/search?q=%23AI&sort=new','https://note.com/tag/AI','https://note.com/topic/challenge']){
  const f=uiFixture(html),settings=f.core.readSettings({...groups(['AI','創作']),mode:'severe',noteUserId:'ruminar'}),before=JSON.stringify(settings.tagGroups);f.ui.update(settings,url);
  const menu=f.doc.querySelector('[class="hikikomori-note-navigation"]');assert.ok(menu,url);assert.equal(menu.children.length,1);assert.equal(menu.querySelectorAll('a').length,1);assert.equal(menu.querySelector('a').textContent,'ruminarのページ');assert.equal(menu.querySelector('a').href,'https://note.com/ruminar');assert.equal(menu.querySelector('a').getAttribute('target'),null);
  assert.equal(menu.querySelectorAll('button').length,0);assert.equal(menu.querySelector('ul'),null);assert.equal(menu.querySelector('[data-tag-add]'),null);assert.equal(JSON.stringify(settings.tagGroups),before);
  assert.equal(f.doc.querySelector('main').hasAttribute('data-hikikomori-note-menu-hidden'),false);
 }
});
test('通常・重度の切替と自己ID変更・未設定でメニューを再描画し、保存済みお気に入りを保持',()=>{
 const f=uiFixture(categorySidebarHtml),settings=f.core.readSettings({...groups(['AI']),noteUserId:'ruminar'}),url='https://note.com/search?q=AI';const menu=()=>f.doc.querySelector('[class="hikikomori-note-navigation"]');
 f.ui.update(settings,url);assert.equal(menu().querySelector('a').textContent,'フォロー中のTL');assert.ok(menu().querySelector('ul'));
 f.ui.update({...settings,mode:'severe'},url);assert.equal(menu().children.length,1);assert.equal(menu().querySelector('a').textContent,'ruminarのページ');
 f.ui.update({...settings,mode:'severe',noteUserId:'other_user'},url);assert.equal(menu().querySelector('a').href,'https://note.com/other_user');assert.equal(menu().querySelector('a').textContent,'other_userのページ');
 f.ui.update({...settings,mode:'severe',noteUserId:''},url);assert.equal(menu().querySelector('a').textContent,'自分のページ（未設定）');assert.equal(menu().querySelector('a').href,'chrome-extension://self/home.html#settings');
 f.ui.update(settings,url);assert.equal(menu().querySelector('a').textContent,'フォロー中のTL');assert.equal(menu().querySelector('ul').querySelector('a').textContent,'# AI');
 f.ui.update({...settings,mode:'social'},url);assert.equal(menu(),null);assert.equal(f.doc.getElementById('category-original').hasAttribute('data-hikikomori-note-menu-hidden'),false);
 f.ui.update({...settings,mode:'severe'},url);f.ui.update({...settings,enabled:false},url);assert.equal(menu(),null);
});
test('重度の狭幅メニューも自分のページだけ。追加検索・グループ・TLは表示しない',()=>{
 const f=uiFixture(logoHeaderHtml+categorySidebarHtml),settings=f.core.readSettings({...groups(['AI']),noteUserId:'ruminar'}),host=f.doc.getElementById('category-sidebar'),url='https://note.com/following';host.width=0;f.win.wide=false;
 f.ui.update(settings,url);assert.ok(f.doc.querySelector('[class="hikikomori-note-mobile-search"]'));
 f.ui.update({...settings,mode:'severe'},url);const panel=f.doc.querySelector('[class="hikikomori-note-mobile-panel"]'),toggle=f.doc.querySelector('[class="hikikomori-note-mobile-toggle"]');assert.ok(toggle);assert.equal(panel.querySelector('form'),null);assert.equal(panel.querySelectorAll('a').length,1);assert.equal(panel.querySelector('a').textContent,'ruminarのページ');assert.equal(panel.querySelectorAll('button').length,0);
 toggle.onclick();assert.equal(panel.hidden,false);assert.equal(toggle.getAttribute('aria-expanded'),'true');
 host.width=182;f.win.wide=true;f.ui.update({...settings,mode:'severe'},url);assert.equal(f.doc.querySelector('[class="hikikomori-note-mobile-toggle"]'),null);assert.equal(host.querySelector('[class="hikikomori-note-navigation"]').children.length,1);
 f.ui.stop();assert.equal(f.doc.getElementById('category-original').hasAttribute('data-hikikomori-note-menu-hidden'),false);
});
test('重度でも先行非表示・公式DOM交換に対応し、未知構造と対象外では推測で隠さない',()=>{
 const f=uiFixture(categorySidebarHtml),settings=f.core.readSettings({...groups(['AI']),mode:'severe',noteUserId:'ruminar'}),url='https://note.com/search';const grid=f.doc.getElementById('category-grid');f.ui.prepareSidebar(url,settings);assert.equal(grid.classList.contains('hikikomori-note-navigation-root'),true);
 f.ui.update(settings,url);assert.equal(f.doc.getElementById('category-original').hasAttribute('data-hikikomori-note-menu-hidden'),true);grid.remove();const next=documentFromHtml(categorySidebarHtml);f.doc.root.append(next.root.children[0]);f.ui.update(settings,url);assert.equal(next.getElementById('category-sidebar').querySelector('a').textContent,'ruminarのページ');
 f.ui.update(settings,'https://note.com/ruminar/n/n123');assert.equal(next.getElementById('category-original').hasAttribute('data-hikikomori-note-menu-hidden'),false);assert.equal(next.getElementById('category-grid').classList.contains('hikikomori-note-navigation-root'),false);
 const unknown=uiFixture('<aside class="sticky w-[11.375rem]"><nav></nav></aside>');unknown.ui.update(settings,url);assert.equal(unknown.doc.querySelector('[class="hikikomori-note-navigation"]'),null);assert.equal(unknown.doc.querySelector('nav').hasAttribute('data-hikikomori-note-menu-hidden'),false);
});
test('作者新着検索URLは公式from指定を生成し、不正ID・外部URL・重複パラメータを除外する',()=>{
 const {core}=fixture(),url=core.authorSearchUrl('kinokoro'),p=new URL(url);assert.equal(p.origin,'https://note.com');assert.equal(p.pathname,'/search');assert.equal(p.searchParams.get('q'),'from:@kinokoro ');assert.equal(p.searchParams.get('context'),'note');assert.equal(p.searchParams.get('mode'),'search');assert.equal(p.searchParams.get('sort'),'new');assert.equal(p.searchParams.has('autofocus'),false);assert.equal(core.searchedAuthor(url),'kinokoro');
 for(const target of ['https://note.com/search?q=from%3A%40kinokoro%20&context=note&mode=search&autofocus=1','https://note.com/search/?q=%20from%3A%40KINOKORO%20&context=note&sort=popular','https://note.com/search?q=from:@kinokoro'])assert.equal(core.searchedAuthor(target).toLowerCase(),'kinokoro');
 for(const q of ['from:kinokoro','from:＠kinokoro','from:@kinokoro/other','from:@kinokoro.com','from:@settings','from:@','FROM:@kinokoro'])assert.equal(core.searchedAuthor('https://note.com/search?context=note&q='+encodeURIComponent(q)),null,q);
 for(const target of ['https://other.test/search?q=from:@kinokoro','https://note.com/search/other?q=from:@kinokoro','https://note.com/search?q=from:@kinokoro&q=from:@other','https://note.com/search?q=from:@kinokoro&context=note&context=note','https://note.com/search?q=from%3A%2540kinokoro','not a URL'])assert.equal(core.searchedAuthor(target),null,target);
 for(const id of ['','settings','https://other.test/user'])assert.throws(()=>core.authorSearchUrl(id));
});
test('左メニューの作者お気に入りだけ同じタブの新着検索へ変更し、設定画面と保存JSONを維持',async()=>{
 const state={...groups(['AI',favoriteCreator,favoriteMagazine,memberFavorite]),tagSchemaVersion:5},f=uiFixture(sidebarHtml),settings=f.core.readSettings(state),before=f.core.exportSettings(settings);f.ui.update(settings,'https://note.com/following');const links=f.doc.querySelector('ul').children.map(e=>e.querySelector('a'));
 assert.equal(links[0].href,f.core.tagUrl('AI'));assert.equal(links[1].href,f.core.authorSearchUrl('kinokoro'));assert.equal(links[1].getAttribute('target'),'_self');assert.equal(links[1].getAttribute('rel'),null);assert.match(links[1].getAttribute('title'),/新着記事を検索/);assert.doesNotMatch(links[1].getAttribute('aria-label'),/新しいタブ/);
 assert.equal(links[2].href,magazineUrl);assert.equal(links[2].getAttribute('target'),'_blank');assert.equal(links[3].href,memberUrl);assert.equal(links[3].getAttribute('target'),'_blank');assert.equal(f.core.exportSettings(settings),before);
 const h=homeFixture({state});await flush();assert.equal(h.nodes.get('edit-tags').children[1].querySelector('a').href,'https://note.com/kinokoro');assert.equal(h.nodes.get('edit-tags').children[1].querySelector('a').getAttribute('target'),'_self');
});
test('公式の作者検索は未登録作者でもTL直下にページリンクを表示し、SPAの作者・検索語変更で更新',()=>{
 const f=uiFixture(categorySidebarHtml),settings=f.core.readSettings({...groups(['AI'])}),menu=()=>f.doc.querySelector('[class="hikikomori-note-navigation"]'),profile=()=>menu().querySelector('[class="hikikomori-note-navigation-profile"]');
 f.ui.update(settings,'https://note.com/search?q=from%3A%40kinokoro%20&context=note&mode=search&autofocus=1');assert.equal(menu().children[0].textContent,'フォロー中のTL');assert.equal(menu().children[1],profile());assert.equal(profile().textContent,'kinokoroのページ');assert.equal(profile().href,'https://note.com/kinokoro');assert.equal(profile().getAttribute('target'),null);
 f.ui.update(settings,'https://note.com/search?q=from:@other_user&context=note');assert.equal(profile().href,'https://note.com/other_user');assert.equal(profile().textContent,'other_userのページ');
 for(const url of ['https://note.com/search?q="from:@other_user"&context=note','https://note.com/search?q=from:@other_user&context=user']){f.ui.update(settings,url);assert.equal(profile().href,'https://note.com/other_user');}
 for(const url of ['https://note.com/search?q=AI','https://note.com/following']){f.ui.update(settings,url);assert.equal(profile(),null);}
});
test('作者検索で一致するお気に入りだけを強調し、グループ切替・通常検索で解除',()=>{
 const other={type:'user',userId:'other_user',displayName:'他の作者'},f=uiFixture(sidebarHtml),raw={...groups([favoriteCreator,other,'AI']),tagSchemaVersion:3},settings=f.core.readSettings(raw),url='https://note.com/search?q=from:@KINOKORO&context=note';f.ui.update(settings,url);const links=()=>f.doc.querySelector('ul').children.map(e=>e.querySelector('a'));
 assert.equal(links()[0].getAttribute('aria-current'),'page');assert.equal(links()[1].getAttribute('aria-current'),null);assert.equal(links()[2].getAttribute('aria-current'),null);
 f.ui.update({...settings,selectedTagGroupId:'group2'},url);assert.equal(links().length,0);assert.equal(f.doc.querySelector('[class="hikikomori-note-navigation-profile"]').href,'https://note.com/KINOKORO');
 f.ui.update(settings,'https://note.com/search?q=from:@other_user&context=note');assert.equal(links()[0].getAttribute('aria-current'),null);assert.equal(links()[1].getAttribute('aria-current'),'page');
 f.ui.update(settings,'https://note.com/search?q=AI');assert.ok(links().every(a=>!a.hasAttribute('aria-current')));
});
test('作者検索の導線は狭幅でもTL直下。重度の自己リンクと社会復帰・OFF・未知DOMを維持',()=>{
 const f=uiFixture(logoHeaderHtml+categorySidebarHtml),settings=f.core.readSettings({...groups(),noteUserId:'ruminar'}),url='https://note.com/search?q=from:@kinokoro&context=note',host=f.doc.getElementById('category-sidebar');host.width=0;f.win.wide=false;f.ui.update(settings,url);const panel=f.doc.querySelector('[class="hikikomori-note-mobile-panel"]'),menu=panel.querySelector('[class="hikikomori-note-navigation"]');assert.equal(menu.children[0].textContent,'フォロー中のTL');assert.equal(menu.children[1].textContent,'kinokoroのページ');
 f.ui.update({...settings,mode:'severe'},url);assert.equal(menu.children.length,1);assert.equal(menu.querySelector('a').textContent,'ruminarのページ');assert.equal(panel.querySelectorAll('a').length,1);
 for(const patch of [{mode:'social'},{enabled:false}]){f.ui.update({...settings,...patch},url);assert.equal(f.doc.querySelector('[class="hikikomori-note-navigation"]'),null);assert.equal(f.doc.querySelector('[class="hikikomori-note-mobile-panel"]'),null);}
 const unknown=uiFixture('<aside class="sticky w-[11.375rem]"><nav></nav></aside>');unknown.ui.update(settings,url);assert.equal(unknown.doc.querySelector('[class="hikikomori-note-navigation-profile"]'),null);
});
function appendSearchAvatar(f,id='kinokoro',name='きのころ',image='https://assets.st-note.com/profile.png'){
 const a=f.doc.createElement('a');a.setAttribute('data-name','avatar');a.href=`https://note.com/${id}`;a.setAttribute('aria-label',`${name}のプロフィールへのリンク`);const img=f.doc.createElement('img');img.setAttribute('src',image);a.append(img);f.doc.getElementById('category-main').append(a);return a;
}
test('作者検索のページリンクは一致する作者だけの表示名と丸型画像用IMGを表示する',()=>{
 const f=uiFixture(categorySidebarHtml),settings=f.core.readSettings(groups()),url='https://note.com/search?q=from:@kinokoro&context=note';appendSearchAvatar(f,'other','別作者','https://assets.st-note.com/other.png');const source=appendSearchAvatar(f);f.ui.update(settings,url);
 const menu=f.doc.querySelector('[class="hikikomori-note-navigation"]'),link=menu.children[1];assert.equal(link.getAttribute('data-hikikomori-note-author-card'),'');assert.equal(link.href,'https://note.com/kinokoro');assert.equal(link.textContent,'きのころ');assert.equal(link.querySelector('img').getAttribute('src'),'https://assets.st-note.com/profile.png');assert.equal(link.querySelector('img').getAttribute('width'),'32');assert.equal(link.querySelector('img').getAttribute('alt'),'');assert.equal(link.getAttribute('aria-label'),'きのころのクリエーターページ');assert.equal(source.isConnected,true);assert.notEqual(link.querySelector('img'),source.querySelector('img'));
});
test('作者情報の後挿入・表示名変更・画像変更を再描画し、無変更時は検索とDOM再生成を省く',()=>{
 const f=uiFixture(categorySidebarHtml),settings=f.core.readSettings(groups()),url='https://note.com/search?q=from:@kinokoro&context=note';f.ui.update(settings,url);let link=f.doc.querySelector('[class="hikikomori-note-navigation-profile"]');assert.equal(link.textContent,'kinokoroのページ');
 const a=appendSearchAvatar(f);f.ui.invalidatePaidCards();f.ui.update(settings,url);link=f.doc.querySelector('[class="hikikomori-note-navigation-profile"]');assert.equal(link.textContent,'きのころ');
 let reads=0;const query=f.doc.querySelectorAll.bind(f.doc);f.doc.querySelectorAll=selector=>{if(selector==='a[data-name="avatar"]')reads++;return query(selector);};f.ui.update(settings,url);assert.equal(reads,0);assert.equal(f.doc.querySelector('[class="hikikomori-note-navigation-profile"]'),link);
 a.setAttribute('aria-label','新しい表示名のプロフィールへのリンク');a.querySelector('img').setAttribute('src','https://assets.st-note.com/new.png');f.ui.invalidatePaidCards();f.ui.update(settings,url);link=f.doc.querySelector('[class="hikikomori-note-navigation-profile"]');assert.equal(link.textContent,'新しい表示名');assert.equal(link.querySelector('img').getAttribute('src'),'https://assets.st-note.com/new.png');assert.equal(reads,1);
 f.ui.update(settings,'https://note.com/search?q=from:@other_user&context=note');link=f.doc.querySelector('[class="hikikomori-note-navigation-profile"]');assert.equal(link.textContent,'other_userのページ');assert.equal(link.querySelector('img'),null);
});
test('作者名は検索結果を優先し、欠けた場合は保存済み名・ユーザーIDへ縮退。外部画像や不正名は使わない',()=>{
 for(const image of ['https://evil.test/avatar.png','http://assets.st-note.com/avatar.png','https://assets.st-note.com.evil.test/avatar.png','data:image/png;base64,abc','https://user:pass@assets.st-note.com/avatar.png']){
  const f=uiFixture(categorySidebarHtml),settings=f.core.readSettings({...groups([favoriteCreator]),tagSchemaVersion:3});const a=appendSearchAvatar(f,'kinokoro','現在の名前',image);f.ui.update(settings,'https://note.com/search?q=from:@kinokoro&context=note');let link=f.doc.querySelector('[class="hikikomori-note-navigation-profile"]');assert.equal(link.textContent,'現在の名前');assert.equal(link.querySelector('img'),null);
  a.setAttribute('aria-label','不正\n名のプロフィールへのリンク');f.ui.invalidatePaidCards();f.ui.update(settings,'https://note.com/search?q=from:@kinokoro&context=note');link=f.doc.querySelector('[class="hikikomori-note-navigation-profile"]');assert.equal(link.textContent,favoriteCreator.displayName);
 }
 const f=uiFixture(categorySidebarHtml),settings=f.core.readSettings({...groups([favoriteCreator]),tagSchemaVersion:3});f.ui.update(settings,'https://note.com/search?q=from:@kinokoro&context=note');assert.equal(f.doc.querySelector('[class="hikikomori-note-navigation-profile"]').textContent,'きのころ');
});
test('作者カードは狭幅も同じ情報で、重度の自己リンク・通常検索・OFFへ表示名と画像が漏れない',()=>{
 const f=uiFixture(logoHeaderHtml+categorySidebarHtml),settings=f.core.readSettings({...groups(),noteUserId:'ruminar'}),url='https://note.com/search?q=from:@kinokoro&context=note';appendSearchAvatar(f);f.doc.getElementById('category-sidebar').width=0;f.win.wide=false;f.ui.update(settings,url);const panel=f.doc.querySelector('[class="hikikomori-note-mobile-panel"]');assert.equal(panel.querySelector('span').textContent,'きのころ');assert.ok(panel.querySelector('img'));
 f.ui.update({...settings,mode:'severe'},url);assert.equal(panel.querySelector('a').textContent,'ruminarのページ');assert.equal(panel.querySelector('[data-hikikomori-note-author-card]'),null);assert.equal(panel.querySelector('img'),null);
 f.ui.update(settings,'https://note.com/search?q=AI');assert.equal(f.doc.querySelector('[data-hikikomori-note-author-card]'),null);f.ui.update(settings,url);f.ui.update({...settings,enabled:false},url);assert.equal(f.doc.querySelector('[data-hikikomori-note-author-card]'),null);
});
test('作者指定は検索語先頭だけを読み、引用・後続語・複数指定・検索対象で戻り先を失わない',()=>{
 const {core}=fixture();
 for(const context of [null,'note','magazine','user','circle','future'])for(const q of ['from:@kinokoro 創作','from:@kinokoro from:@KINOKORO 創作','from:@kinokoro -from:@other_user','from:@kinokoro from:@other_user','from:@kinokoro OR from:@other_user','from:@kinokoro "未閉じ','"from:@kinokoro"',"'from:@kinokoro'",'"from:@kinokoro 創作"','"from:@kinokoro',"'from:@kinokoro",'from:@kinokoro from:@settings','from:@kinokoro from:@','from:@kinokoro from:other','  from:@kinokoro  ']){
  const url=new URL('https://note.com/search');url.searchParams.set('q',q);if(context)url.searchParams.set('context',context);assert.equal(core.searchedAuthor(url.href),'kinokoro',q);
 }
 for(const q of ['"from:@other_user" from:@kinokoro',"'from:@other_user' from:@kinokoro"]){const u=new URL('https://note.com/search');u.searchParams.set('q',q);assert.equal(core.searchedAuthor(u.href),'other_user');}
});
test('先頭以外のfrom・除外・不正ID・埋め込み文字列は作者の戻り先として認識しない',()=>{
 const {core}=fixture();
 for(const q of ['創作 from:@kinokoro','前置き\tfrom:@kinokoro\n後置き','-from:@kinokoro 創作','"文章 from:@kinokoro 文章"','文章from:@kinokoro','"引用"from:@kinokoro','from:@kinokoro"引用"','from:@kinokoro.com 創作','from:@settings from:@kinokoro','from:@ from:@kinokoro','"from:@kinokoro.com"','from:@kinokoro/other','from:@kinokoro?x','FROM:@kinokoro']){
  const url=new URL('https://note.com/search');url.searchParams.set('q',q);url.searchParams.set('context','magazine');assert.equal(core.searchedAuthor(url.href),null,q);
 }
});
test('先頭作者のカードと強調を全検索対象で維持し、作者変更・先頭以外で更新と解除',()=>{
 const f=uiFixture(categorySidebarHtml),settings=f.core.readSettings({...groups([favoriteCreator]),tagSchemaVersion:3});appendSearchAvatar(f);const link=()=>f.doc.querySelector('[class="hikikomori-note-navigation-profile"]'),favorite=()=>f.doc.querySelector('ul').querySelector('a');
 for(const [q,context] of [['from:@kinokoro 創作','note'],['"from:@kinokoro"','user'],['from:@kinokoro from:@KINOKORO','magazine'],['from:@kinokoro from:@other_user','circle'],['from:@kinokoro "未閉じ','note']]){
  const url=new URL('https://note.com/search');url.searchParams.set('q',q);url.searchParams.set('context',context);f.ui.update(settings,url.href);assert.equal(link().textContent,'きのころ');assert.equal(link().href,'https://note.com/kinokoro');assert.ok(link().querySelector('img'));assert.equal(favorite().getAttribute('aria-current'),'page');
 }
 const other=new URL('https://note.com/search');other.searchParams.set('q','"from:@other_user" from:@kinokoro');f.ui.update(settings,other.href);assert.equal(link().href,'https://note.com/other_user');assert.equal(link().querySelector('img'),null);assert.equal(favorite().getAttribute('aria-current'),null);
 for(const q of ['創作 from:@kinokoro','-from:@kinokoro','"文章 from:@kinokoro"']){const url=new URL('https://note.com/search');url.searchParams.set('q',q);url.searchParams.set('context','magazine');f.ui.update(settings,url.href);assert.equal(link(),null);assert.equal(favorite().getAttribute('aria-current'),null);}
});
test('複合作者検索も狭幅のTL直下に置き、重度・社会復帰・OFFのモード差を維持',()=>{
 const f=uiFixture(logoHeaderHtml+categorySidebarHtml),settings=f.core.readSettings({...groups(),noteUserId:'ruminar'}),url='https://note.com/search?q=from%3A%40kinokoro+%E5%89%B5%E4%BD%9C&context=magazine';appendSearchAvatar(f);f.doc.getElementById('category-sidebar').width=0;f.win.wide=false;f.ui.update(settings,url);
 const panel=f.doc.querySelector('[class="hikikomori-note-mobile-panel"]'),menu=panel.querySelector('[class="hikikomori-note-navigation"]');assert.equal(menu.children[0].textContent,'フォロー中のTL');assert.equal(menu.children[1].textContent,'きのころ');
 f.ui.update({...settings,mode:'severe'},url);assert.equal(menu.children.length,1);assert.equal(menu.querySelector('a').textContent,'ruminarのページ');assert.equal(menu.querySelector('[data-hikikomori-note-author-card]'),null);
 for(const patch of [{mode:'social'},{enabled:false}]){f.ui.update({...settings,...patch},url);assert.equal(f.doc.querySelector('[class="hikikomori-note-navigation"]'),null);}
});
const qaRootHtml='<body><div id="qa-owner" class="mx-auto w-full max-w-content-small"><div data-name="avatar"><img id="qa-image" src="https://assets.st-note.com/profile.png" alt="古性のち | Noci Kosho"></div><ul><li><a id="qa-account" aria-label="note アカウント" href="https://note.com/nontsu"></a></li></ul></div><main id="main"><div id="qa-content" class="mx-auto w-full max-w-content-small"><h1></h1><textarea id="qa-input"></textarea><button id="qa-submit"></button></div></main></body>';
const qaDetailHtml='<body><main id="main"><div id="qa-content" class="mx-auto max-w-content-small space-y-12"><a id="qa-owner-link" href="https://note.com/qa/nontsu"><div data-name="avatar"><img id="qa-image" src="https://assets.st-note.com/profile.png" alt="古性のち | Noci Kosho のアイコン"></div></a><h1></h1><textarea id="qa-input"></textarea><a id="qa-account" aria-label="note アカウント" href="https://note.com/nontsu"></a></div></main></body>';
function qaFixture(html=qaRootHtml){const f=uiFixture(html);f.doc.body=f.doc.querySelector('body');for(const id of ['qa-owner','qa-content'])if(f.doc.getElementById(id))f.doc.getElementById(id).getBoundingClientRect=()=>({left:270,width:620,height:200});return f;}
const qaAuthor=f=>f.doc.querySelector('[class="hikikomori-note-question-author"]');
test('質問箱URLは一覧と質問詳細だけを認識し、外部・予約ID・未知の配下を除外',()=>{
 const {core}=fixture();for(const url of ['https://note.com/qa/nontsu','https://note.com/qa/nontsu/?x=1#main','https://note.com/qa/nontsu/q/26c41bdca7726b67b54680210100ab03/'])assert.equal(core.questionPage(url).user,'nontsu');
 assert.equal(core.questionPage('https://note.com/qa/nontsu').questionId,null);assert.equal(core.questionPage('https://note.com/qa/nontsu/q/abc123').questionId,'abc123');
 for(const url of ['https://note.com/qa','https://note.com/qa/settings','https://note.com/qa/nontsu/admin','https://note.com/qa/nontsu/q/abc/edit','https://note.com/qa/nontsu/q/','https://evil.test/qa/nontsu','broken'])assert.equal(core.questionPage(url),null,url);
});
test('質問箱に全モードで作者の画像と名前のリンク1件だけを追加し、質問フォームを保持',()=>{
 for(const mode of ['normal','severe','social']){
  const f=qaFixture(),settings=f.core.readSettings({...groups(['AI']),mode});const form=f.doc.getElementById('qa-input');f.ui.update(settings,'https://note.com/qa/nontsu');const link=qaAuthor(f);assert.ok(link);assert.equal(link.href,'https://note.com/nontsu');assert.equal(link.textContent,'古性のち | Noci Kosho');assert.equal(link.getAttribute('target'),null);assert.equal(link.querySelector('img').getAttribute('src'),'https://assets.st-note.com/profile.png');assert.equal(link.querySelector('img').getAttribute('alt'),'');assert.equal(form.isConnected,true);
  assert.equal(f.doc.querySelector('[class="hikikomori-note-article-following"]'),null);assert.equal(f.doc.querySelector('[class="hikikomori-note-navigation"]'),null);f.ui.update(settings,'https://note.com/qa/nontsu');assert.equal(qaAuthor(f),link);assert.equal(f.doc.querySelectorAll('[class="hikikomori-note-question-author"]').length,1);
 }
});
test('質問詳細もURLと公式アカウント・作者の質問箱リンクを照合し、他作者は流用しない',()=>{
 const f=qaFixture(qaDetailHtml),settings=f.core.readSettings(groups()),url='https://note.com/qa/nontsu/q/abc123';f.ui.update(settings,url);assert.equal(qaAuthor(f).textContent,'古性のち | Noci Kosho');assert.equal(qaAuthor(f).href,'https://note.com/nontsu');
 f.doc.getElementById('qa-owner-link').href='https://note.com/qa/other';f.ui.update(settings,url);assert.equal(qaAuthor(f),null);f.doc.getElementById('qa-owner-link').href='https://note.com/qa/nontsu';f.doc.getElementById('qa-account').href='https://note.com/other';f.ui.update(settings,url);assert.equal(qaAuthor(f),null);
});
test('質問箱は狭幅または左余白不足なら撤去し、余白を確保したら再表示する',()=>{
 const f=qaFixture(),settings=f.core.readSettings(groups()),url='https://note.com/qa/nontsu';f.ui.update(settings,url);assert.ok(qaAuthor(f));f.win.wide=false;f.ui.update(settings,url);assert.equal(qaAuthor(f),null);f.win.wide=true;
 for(const id of ['qa-content','qa-owner']){const region=f.doc.getElementById(id);region.getBoundingClientRect=()=>({left:227,width:620});f.ui.update(settings,url);assert.equal(qaAuthor(f),null);region.getBoundingClientRect=()=>({left:228,width:620});f.ui.update(settings,url);assert.ok(qaAuthor(f));}
 f.doc.getElementById('qa-content').remove();f.ui.update(settings,url);assert.equal(qaAuthor(f),null);
});
test('質問箱の作者情報更新・後挿入・DOM交換を反映し、OFF・離脱・停止で撤去',()=>{
 const f=qaFixture(),settings=f.core.readSettings(groups()),url='https://note.com/qa/nontsu';f.ui.update(settings,url);const first=qaAuthor(f);f.doc.getElementById('qa-image').setAttribute('alt','新しい作者名');f.doc.getElementById('qa-image').setAttribute('src','https://assets.st-note.com/new.png');f.ui.update(settings,url);assert.equal(qaAuthor(f).textContent,'新しい作者名');assert.notEqual(qaAuthor(f),first);
 const owner=f.doc.getElementById('qa-owner');owner.remove();f.ui.update(settings,url);assert.equal(qaAuthor(f),null);f.doc.body.prepend(owner);f.ui.update(settings,url);assert.ok(qaAuthor(f));qaAuthor(f).remove();f.ui.update(settings,url);assert.ok(qaAuthor(f));
 f.ui.update({...settings,enabled:false},url);assert.equal(qaAuthor(f),null);f.ui.update(settings,url);f.ui.update(settings,'https://note.com/qa/other');assert.equal(qaAuthor(f),null);f.ui.update(settings,url);f.ui.update(settings,'https://note.com/search');assert.equal(qaAuthor(f),null);f.ui.update(settings,url);f.ui.stop();assert.equal(qaAuthor(f),null);
});
test('質問箱の未確認画像・不正名は使わず、作者確認やレイアウトを失った場合は表示しない',()=>{
 const f=qaFixture(),settings=f.core.readSettings(groups()),url='https://note.com/qa/nontsu';for(const src of ['https://evil.test/a.png','http://assets.st-note.com/a.png','data:image/png;base64,a','https://user:pass@assets.st-note.com/a.png']){f.doc.getElementById('qa-image').setAttribute('src',src);f.ui.update(settings,url);assert.ok(qaAuthor(f));assert.equal(qaAuthor(f).querySelector('img'),null);}
 f.doc.getElementById('qa-image').setAttribute('alt','不正\n名前');f.ui.update(settings,url);assert.equal(qaAuthor(f).textContent,'nontsuのページ');f.doc.getElementById('qa-account').remove();f.ui.update(settings,url);assert.equal(qaAuthor(f),null);
 const unknown=qaFixture(qaRootHtml.replace('class="mx-auto w-full max-w-content-small"','class="unknown"'));unknown.ui.update(settings,url);assert.equal(qaAuthor(unknown),null);
});

const qaSelf=f=>f.doc.querySelector('[class="hikikomori-note-question-self"]');
test('質問箱の作者リンクの次に自分のクリエーターページを全モードで追加する',()=>{
 for(const mode of ['normal','social','severe'])for(const html of [qaRootHtml,qaDetailHtml]){
  const f=qaFixture(html),settings=f.core.readSettings({...groups(),mode,noteUserId:'ruminar'}),url=html===qaRootHtml?'https://note.com/qa/nontsu':'https://note.com/qa/nontsu/q/abc123';f.ui.update(settings,url);
  const author=qaAuthor(f),self=qaSelf(f);assert.ok(author);assert.ok(self);assert.equal(self.href,'https://note.com/ruminar');assert.equal(self.textContent,'自分のクリエーターページ');assert.equal(self.getAttribute('target'),null);assert.equal(f.doc.body.children.indexOf(self),f.doc.body.children.indexOf(author)+1);
  f.ui.update(settings,url);assert.equal(qaSelf(f),self);assert.equal(f.doc.querySelectorAll('[class="hikikomori-note-question-self"]').length,1);
 }
});
test('質問箱の自分リンクはユーザー名設定の追加・変更・解除と切断に追従する',()=>{
 const f=qaFixture(),settings=f.core.readSettings(groups()),url='https://note.com/qa/nontsu';f.ui.update(settings,url);assert.equal(qaSelf(f),null);assert.ok(qaAuthor(f));
 for(const noteUserId of ['ruminar','other_user','nontsu']){f.ui.update({...settings,noteUserId},url);assert.equal(qaSelf(f).href,'https://note.com/'+noteUserId);qaSelf(f).remove();f.ui.update({...settings,noteUserId},url);assert.ok(qaSelf(f));}
 f.ui.update(settings,url);assert.equal(qaSelf(f),null);assert.ok(qaAuthor(f));
});
test('質問箱の自分リンクも狭幅・余白不足・作者未確認・OFF・離脱・停止で撤去する',()=>{
 const f=qaFixture(),settings=f.core.readSettings({...groups(),noteUserId:'ruminar'}),url='https://note.com/qa/nontsu';
 const absent=()=>{assert.equal(qaSelf(f),null);assert.equal(qaAuthor(f),null);};
 f.ui.update(settings,url);f.win.wide=false;f.ui.update(settings,url);absent();f.win.wide=true;f.ui.update(settings,url);assert.ok(qaSelf(f));
 const content=f.doc.getElementById('qa-content');content.getBoundingClientRect=()=>({left:227,width:620});f.ui.update(settings,url);absent();content.getBoundingClientRect=()=>({left:270,width:620});
 const account=f.doc.getElementById('qa-account');account.href='https://note.com/other';f.ui.update(settings,url);absent();account.href='https://note.com/nontsu';
 f.ui.update(settings,url);f.ui.update({...settings,enabled:false},url);absent();f.ui.update(settings,url);f.ui.update(settings,'https://note.com/search');absent();f.ui.update(settings,url);f.ui.stop();absent();
});

// /notes/viewed の提供DOMを再現。ホームと同じカードに価格・作者・スキ操作がある。
const viewedCardHtml='<main><div id="viewed-list"><div id="viewed-card" class="relative w-full border-b-0 py-0"><div class="flex w-full rounded md:rounded-lg bg-surface-normal [grid-row:2] min-w-0 flex-col items-stretch justify-normal gap-0"><a id="viewed-article" class="absolute inset-0" aria-label="記事" title="記事" href="https://note.com/yeku/n/n3d8afae640a0"></a><div class="block basis-auto overflow-visible mt-3"><div><h3></h3><p id="viewed-description"></p></div><div class="mt-2 flex items-center gap-2 text-sm empty:hidden"><div class="flex items-center gap-1 text-text-success"><span id="viewed-price" class="text-text-success text-sm"><span class="text-sm"></span></span></div></div><div class="pointer-events-none relative mt-2"><div class="relative flex items-start justify-between flex-col justify-start gap-2"><div class="pointer-events-auto flex w-full"><a id="viewed-avatar" data-name="avatar" href="https://note.com/yeku"></a></div><div class="pointer-events-auto flex h-6 items-center gap-3"><button id="viewed-heart" type="button" aria-pressed="false"><svg data-id="Icon" aria-label="スキ" role="img"></svg></button></div></div></div></div></div></div><div id="viewed-free"></div></div></main>';
function viewedFixture(){const f=uiFixture(viewedCardHtml);f.doc.getElementById('viewed-price').textContent='¥200';return f;}
function tagModernPaidFixture(){
 const f=viewedFixture(),card=f.doc.getElementById('viewed-card'),price=f.doc.getElementById('viewed-price');
 card.className='relative w-full border-b border-b-border-default border-b-solid py-2 sm:border-b-0 sm:py-0';
 card.children[0].className='flex w-full rounded md:rounded-lg bg-surface-normal [grid-row:2] min-w-0 flex-row items-start justify-between gap-3 sm:flex-col sm:items-stretch sm:justify-normal sm:gap-0';
 price.textContent='';const yen=f.doc.createElement('span'),amount=f.doc.createElement('span');yen.textContent='¥';amount.textContent='300';price.append(yen,amount);return f;
}
test('タグの新構造の300円カードを全モード・tagとhashtagで隠し、無料枠・OFF・停止を保持',()=>{
 for(const mode of ['normal','normal-double','severe','social'])for(const url of ['https://note.com/tag/Tag','https://note.com/hashtag/Tag?sort=new#top']){
  const f=tagModernPaidFixture(),card=f.doc.getElementById('viewed-card'),free=f.doc.getElementById('viewed-free'),settings=f.core.readSettings({...groups(),hidePaidArticles:true,mode});
  f.ui.update(settings,url);assert.equal(card.hasAttribute(paidMarker),true);assert.equal(free.hasAttribute(paidMarker),false);assert.equal(f.doc.getElementById('viewed-heart').isConnected,true);
  for(const patch of [{enabled:false},{hidePaidArticles:false}]){f.ui.update({...settings,...patch},url);assert.equal(card.hasAttribute(paidMarker),false);f.ui.update(settings,url);assert.equal(card.hasAttribute(paidMarker),true);}
  f.ui.update(settings,'https://note.com/notes/purchased');assert.equal(card.hasAttribute(paidMarker),false);f.ui.update(settings,url);f.ui.stop();assert.equal(card.hasAttribute(paidMarker),false);
 }
});
test('ランキング・特集・注目の記事では既存のカード判定で有料記事を隠す',()=>{
 const layouts = [
  ['https://note.com/topic/challenge', ['grid-cell', 'sm:w-48']],
  ['https://note.com/topic/career', ['grid-cell', 'sm:w-48', 'sm:w-64', 'sm:w-80']],
  ['https://note.com/recommend', ['sm:w-48']],
  ['https://note.com/ranking/AI基盤モデル/2026/年間', ['grid-cell', 'sm:w-48']],
  ['https://note.com/ranking/買ってよかったもの/くらしのアイテム/2026/年間/?tab=brands', ['grid-cell', 'sm:w-48']]
 ];
 for (const [url, classes] of layouts) for (const width of classes) {
  const horizontal = width !== 'grid-cell';
  const f = homeArticleFixture();
  const settings = f.core.readSettings({...groups(), hidePaidArticles:true, noteUserId:'me'});
  const slot = f.doc.getElementById('paid-slot'), card = f.doc.getElementById('home-paid-card');
  slot.className = horizontal ? 'h-auto shrink-0 w-36 ' + width : width;
  if (url.endsWith('/career') && width === 'sm:w-48') card.querySelector('a').className = 'absolute z-0 overflow-hidden -inset-2';
  const target = horizontal ? slot : card;
  f.ui.update(settings,url);
  assert.equal(target.hasAttribute(paidMarker),true,url + " " + width);
  assert.equal((horizontal ? card : slot).hasAttribute(paidMarker),false);
  for (const id of ['home-list', 'free-slot']) assert.equal(f.doc.getElementById(id).hasAttribute(paidMarker),false);
  f.ui.update({...settings, authorDisplayRules:[{userId:'creator', displayName:'作者', action:'allow'}]},url);
  assert.equal(target.hasAttribute(paidMarker),false);
  f.ui.update(settings,url);
  assert.equal(target.hasAttribute(paidMarker),true);
  f.ui.update({...settings, hidePaidArticles:false},url);
  assert.equal(target.hasAttribute(paidMarker),false);
  f.ui.update(settings,url);
  f.ui.update(settings,'https://note.com/notes/purchased');
  assert.equal(target.hasAttribute(paidMarker),false);
 }
});
test('関連記事一覧の有料カードはPC・スマートフォンの両方の枠ごと隠す',()=>{
 const url = 'https://note.com/interests/%E3%82%84%E3%81%A3%E3%81%A6%E3%81%BF%E3%81%9F';
 for (const layout of ['hidden sm:block', 'block sm:hidden']) {
  const f = homeArticleFixture();
  const settings = f.core.readSettings({...groups(), hidePaidArticles:true});
  const list = f.doc.getElementById('home-list'), paid = f.doc.getElementById('paid-slot'), free = f.doc.getElementById('free-slot');
  list.className = 'grid-cols-[repeat(auto-fit,_minmax(12.5rem,1fr))] gap-x-4 gap-y-8 sm:grid';
  paid.className = free.className = layout;
  f.ui.update(settings,url);
  assert.equal(paid.hasAttribute(paidMarker),true,layout);
  assert.equal(free.hasAttribute(paidMarker),false);
  assert.equal(list.hasAttribute(paidMarker),false);
  f.ui.update({...settings,hidePaidArticles:false},url);
  assert.equal(paid.hasAttribute(paidMarker),false);
  f.ui.update(settings,'https://note.com/interests/sample/unknown');
  assert.equal(paid.hasAttribute(paidMarker),false);
  assert.equal(f.doc.getElementById('home-paid-card').hasAttribute(paidMarker),false);
 }
});
test('投稿企画の既定・新着・人気・急上昇で有料カードを隠す',()=>{
 const url='https://note.com/contest/AIで広がった2026';
 for(const suffix of ['', '?f=new', '?f=popular', '?f=hot']){
  const f=viewedFixture(),card=f.doc.getElementById('viewed-card'),free=f.doc.getElementById('viewed-free');
  const settings=f.core.readSettings({...groups(),hidePaidArticles:true,noteUserId:'ruminar'});
  f.ui.update(settings,url+suffix);
  assert.equal(card.hasAttribute(paidMarker),true,suffix);
  assert.equal(free.hasAttribute(paidMarker),false);
  f.ui.update({...settings,authorDisplayRules:[{userId:'yeku',displayName:'Sample',action:'allow'}]},url+suffix);
  assert.equal(card.hasAttribute(paidMarker),false);
  f.ui.update(settings,url+suffix);
  assert.equal(card.hasAttribute(paidMarker),true);
  f.ui.update({...settings,hidePaidArticles:false},url+suffix);
  assert.equal(card.hasAttribute(paidMarker),false);
 }
 const f=viewedFixture(),card=f.doc.getElementById('viewed-card');
 const settings=f.core.readSettings({...groups(),hidePaidArticles:true});
 for(const otherUrl of ['https://note.com/contest',url+'/admin','https://example.org/contest/sample']){
  f.ui.update(settings,otherUrl);
  assert.equal(card.hasAttribute(paidMarker),false);
 }
});
test('タグの新カードでも作者の表示許可と解除を反映し、作者不一致には許可を流用しない',()=>{
 const f=tagModernPaidFixture(),card=f.doc.getElementById('viewed-card'),url='https://note.com/tag/Tag',settings=f.core.readSettings({...groups(),hidePaidArticles:true,noteUserId:'ruminar',authorDisplayRevision:0,authorDisplayRules:[{userId:'yeku',displayName:'Sample',action:'allow'}]});
 f.ui.update(settings,url);assert.equal(card.hasAttribute(paidMarker),false);
 f.ui.update({...settings,authorDisplayRules:[]},url);assert.equal(card.hasAttribute(paidMarker),true);
 f.doc.getElementById('viewed-avatar').href='https://note.com/other';f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(card.hasAttribute(paidMarker),true);
});
test('タグの新カードの後挿入と価格変化に追従し、contentsの1件枠を余白ごと隠す',()=>{
 const f=tagModernPaidFixture(),card=f.doc.getElementById('viewed-card'),list=card.parentElement,slot=f.doc.createElement('div'),url='https://note.com/tag/Tag',settings=f.core.readSettings({...groups(),hidePaidArticles:true});slot.className='contents';slot.append(card);
 f.ui.update(settings,url);list.append(slot);f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(slot.hasAttribute(paidMarker),true);assert.equal(list.hasAttribute(paidMarker),false);
 f.doc.getElementById('viewed-price').textContent='¥0';f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(slot.hasAttribute(paidMarker),false);
 f.doc.getElementById('viewed-price').textContent='¥300';f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(slot.hasAttribute(paidMarker),true);
});
test('タグの本文・未知構造・外部記事・見出し内だけの価格を誤って隠さない',()=>{
 for(const change of [f=>{f.doc.getElementById('viewed-card').className='unknown';},f=>{f.doc.getElementById('viewed-article').href='https://evil.test/yeku/n/n123';},f=>{f.doc.getElementById('viewed-article').removeAttribute('title');},f=>{f.doc.getElementById('viewed-card').setAttribute('id','note-body');},f=>{const p=f.doc.getElementById('viewed-price');p.className='text-sm';f.doc.querySelector('h3').append(p);}]){
  const f=tagModernPaidFixture(),card=f.doc.getElementById('viewed-card');change(f);f.ui.update(f.core.readSettings({...groups(),hidePaidArticles:true}),'https://note.com/tag/Tag');assert.equal(card.hasAttribute(paidMarker),false);
 }
});
test('閲覧履歴の新構造の有料カードを全モードで隠し、一覧・無料枠・OFFと購入済みを保持',()=>{
 for(const mode of ['normal','social','severe'])for(const url of ['https://note.com/notes/viewed','https://note.com/notes/viewed/?sort=new#top']){
  const f=viewedFixture(),settings=f.core.readSettings({...groups(),mode,hidePaidArticles:true}),card=f.doc.getElementById('viewed-card');f.doc.getElementById('viewed-price').textContent='¥200';
  f.ui.update(settings,url);assert.equal(card.hasAttribute(paidMarker),true);for(const id of ['viewed-list','viewed-free'])assert.equal(f.doc.getElementById(id).hasAttribute(paidMarker),false);
  for(const patch of [{hidePaidArticles:false},{enabled:false}]){f.ui.update({...settings,...patch},url);assert.equal(card.hasAttribute(paidMarker),false);f.ui.update(settings,url);}
  f.ui.update(settings,'https://note.com/notes/purchased');assert.equal(card.hasAttribute(paidMarker),false);f.ui.update(settings,url);f.ui.stop();assert.equal(card.hasAttribute(paidMarker),false);
 }
});
test('閲覧履歴も作者の表示許可と解除を反映し、作者不一致には許可を流用しない',()=>{
 const f=viewedFixture(),settings=f.core.readSettings({...groups(),hidePaidArticles:true,noteUserId:'ruminar',authorDisplayRevision:0,authorDisplayRules:[{userId:'yeku',displayName:'作者',action:'allow'}]}),url='https://note.com/notes/viewed',card=f.doc.getElementById('viewed-card');f.doc.getElementById('viewed-price').textContent='¥200';f.ui.update(settings,url);assert.equal(card.hasAttribute(paidMarker),false);
 const hidden={...settings,authorDisplayRules:[]};f.ui.update(hidden,url);assert.equal(card.hasAttribute(paidMarker),true);f.ui.update(settings,url);assert.equal(card.hasAttribute(paidMarker),false);f.doc.getElementById('viewed-avatar').href='https://note.com/other';f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(card.hasAttribute(paidMarker),true);
});
test('閲覧履歴の後挿入・価格変更と鍵付き限定カードを再判定し、操作イベントは保持',()=>{
 const f=viewedFixture(),settings=f.core.readSettings({...groups(),hidePaidArticles:true}),url='https://note.com/notes/viewed',card=f.doc.getElementById('viewed-card'),price=f.doc.getElementById('viewed-price'),list=card.parentElement;price.textContent='¥200';card.remove();f.ui.update(settings,url);list.append(card);f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(card.hasAttribute(paidMarker),true);
 price.textContent='¥0';f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(card.hasAttribute(paidMarker),false);price.remove();const svg=f.doc.createElement('svg'),lock=f.doc.createElement('path');lock.setAttribute('d',membershipLockPath);svg.append(lock);card.querySelector('h3').append(svg);f.ui.invalidatePaidCards();f.ui.update(settings,url);assert.equal(card.hasAttribute(paidMarker),true);
 let clicks=0;const heart=f.doc.getElementById('viewed-heart');heart.addEventListener('click',()=>clicks++);f.ui.update({...settings,hidePaidArticles:false},url);assert.equal(heart.fire('click').defaultPrevented,undefined);assert.equal(clicks,1);assert.equal(card.isConnected,true);
});
test('閲覧履歴の未知構造・本文内・外部記事や対象外URLの新カードを隠さない',()=>{
 for(const change of [f=>f.doc.getElementById('viewed-card').children[0].className='unknown',f=>f.doc.getElementById('viewed-article').href='https://example.org/yeku/n/n123',f=>{const a=f.doc.createElement('article'),card=f.doc.getElementById('viewed-card');card.parentElement.append(a);a.append(card);}]){
  const f=viewedFixture();f.doc.getElementById('viewed-price').textContent='¥200';change(f);f.ui.update(f.core.readSettings({...groups(),hidePaidArticles:true}),'https://note.com/notes/viewed');assert.equal(f.doc.getElementById('viewed-card').hasAttribute(paidMarker),false);
 }
 for(const url of ['https://note.com/notes/viewed/admin','https://evil.test/notes/viewed','https://note.com/search']){const f=viewedFixture();f.doc.getElementById('viewed-price').textContent='¥200';f.ui.update(f.core.readSettings({...groups(),hidePaidArticles:true}),url);assert.equal(f.doc.getElementById('viewed-card').hasAttribute(paidMarker),false);}
});

test('クリエイター・メンバーシップ検索も狭幅で作者カードをTL直下に置き、未知領域には追加しない',()=>{
 for(const context of ['user','circle']){
  const f=uiFixture(logoHeaderHtml+categorySidebarHtml),settings=f.core.readSettings({...groups([favoriteCreator]),tagSchemaVersion:3,noteUserId:'ruminar'}),url='https://note.com/search?q=%22from%3A%40kinokoro%22&context='+context;f.doc.getElementById('category-sidebar').width=0;f.win.wide=false;f.ui.update(settings,url);
  const panel=f.doc.querySelector('[class="hikikomori-note-mobile-panel"]'),menu=panel.querySelector('[class="hikikomori-note-navigation"]');assert.equal(menu.children[0].textContent,'フォロー中のTL');assert.equal(menu.children[1].textContent,'きのころ');assert.equal(menu.children[1].href,'https://note.com/kinokoro');
  f.ui.update({...settings,mode:'severe'},url);assert.equal(menu.children.length,1);assert.equal(menu.querySelector('a').href,'https://note.com/ruminar');for(const patch of [{mode:'social'},{enabled:false}]){f.ui.update({...settings,...patch},url);assert.equal(f.doc.querySelector('[class="hikikomori-note-navigation"]'),null);}
  const unknown=uiFixture('<main><h1></h1></main><aside><nav></nav></aside>');unknown.ui.update(settings,url);assert.equal(unknown.doc.querySelector('[data-hikikomori-note-author-card]'),null);
 }
});

const articleSearch=f=>f.doc.querySelector('[class~="hikikomori-note-article-author-search"]');
test('記事とプレビューの作者ボタン直下に＠作者名の新着検索リンクを全モードで追加する',()=>{
 for(const mode of ['normal','social','severe'])for(const url of ['https://note.com/dreamy_bear8625/n/nfa64d1911cd6','https://note.com/preview/n123?prev_access_key=test']){
  const f=authorFixture(),settings=f.core.readSettings({...groups(),mode});for(const a of f.doc.getElementById('author-header').querySelectorAll('a'))a.href='https://note.com/dreamy_bear8625';f.doc.getElementById('author-name').textContent='カピバラさん';f.ui.update(settings,url);
  const link=articleSearch(f),author=f.doc.querySelector('[class~="hikikomori-note-article-author"]');assert.ok(link);assert.equal(link.textContent,'＠カピバラさん');assert.equal(link.getAttribute('aria-label'),'カピバラさんの新着記事を検索');assert.equal(link.href,f.core.authorSearchUrl('dreamy_bear8625'));assert.equal(link.getAttribute('target'),null);assert.equal(author.href,'https://note.com/dreamy_bear8625');assert.equal(f.doc.body.children.indexOf(link),f.doc.body.children.indexOf(author)+1);assert.equal(link.classList.contains('hikikomori-note-article-author-search-only'),mode==='severe');
  const params=new URL(link.href).searchParams;assert.equal(params.get('q'),'from:@dreamy_bear8625 ');assert.equal(params.get('context'),'note');assert.equal(params.get('sort'),'new');assert.equal(params.has('prev_access_key'),false);f.ui.update(settings,url);assert.equal(articleSearch(f),link);assert.equal(f.doc.querySelectorAll('[class~="hikikomori-note-article-author-search"]').length,1);
 }
});
test('記事の作者検索ボタンは表示名変更・要素切断・作者変更に追従し、未確認の作者では撤去する',()=>{
 const f=authorFixture(),settings=f.core.readSettings(groups()),url='https://note.com/ruminar/n/n123';f.ui.update(settings,url);const first=articleSearch(f);f.doc.getElementById('author-name').textContent='新しい名前';f.ui.update(settings,url);assert.equal(articleSearch(f).textContent,'＠新しい名前');assert.notEqual(articleSearch(f),first);articleSearch(f).remove();f.ui.update(settings,url);assert.ok(articleSearch(f));
 for(const a of f.doc.getElementById('author-header').querySelectorAll('a'))a.href='https://note.com/other_user';f.doc.getElementById('author-name').textContent='別の作者';f.ui.update(settings,'https://note.com/other_user/n/n456');assert.equal(articleSearch(f).href,f.core.authorSearchUrl('other_user'));assert.equal(articleSearch(f).textContent,'＠別の作者');
 f.ui.update(settings,url);assert.equal(articleSearch(f),null);f.ui.update(settings,'https://note.com/other_user/n/n456');f.doc.getElementById('author-header').remove();f.ui.update(settings,'https://note.com/other_user/n/n456');assert.equal(articleSearch(f),null);
});
test('記事の作者検索ボタンも狭幅・余白不足・OFF・離脱・停止で撤去して復元できる',()=>{
 const f=authorFixture(),settings=f.core.readSettings(groups()),url='https://note.com/ruminar/n/n123';f.ui.update(settings,url);assert.ok(articleSearch(f));f.win.wide=false;f.ui.update(settings,url);assert.equal(articleSearch(f),null);f.win.wide=true;
 f.doc.getElementById('note-article').getBoundingClientRect=()=>({left:227,width:620});f.ui.update(settings,url);assert.equal(articleSearch(f),null);f.doc.getElementById('note-article').getBoundingClientRect=()=>({left:270,width:620});f.ui.update(settings,url);assert.ok(articleSearch(f));
 f.ui.update({...settings,enabled:false},url);assert.equal(articleSearch(f),null);f.ui.update(settings,url);f.ui.update(settings,'https://note.com/search');assert.equal(articleSearch(f),null);f.ui.update(settings,url);f.ui.stop();assert.equal(articleSearch(f),null);
});

const qaFollowing=f=>f.doc.querySelector('[class="hikikomori-note-question-following"]');
test('質問箱の通常・社会復帰はTL→作者→自己の順、重度はTLなしで作者と自己を上詰めする',()=>{
 for(const html of [qaRootHtml,qaDetailHtml]){
  const f=qaFixture(html),settings=f.core.readSettings({...groups(),noteUserId:'ruminar'}),url=html===qaRootHtml?'https://note.com/qa/nontsu':'https://note.com/qa/nontsu/q/abc123';
  for(const mode of ['normal','social','severe','normal']){
   f.ui.update({...settings,mode},url);const following=qaFollowing(f),author=qaAuthor(f),self=qaSelf(f);assert.equal(Boolean(following),mode!=='severe');assert.equal(author.hasAttribute('data-hikikomori-note-question-following'),mode!=='severe');assert.equal(self.hasAttribute('data-hikikomori-note-question-following'),mode!=='severe');
   if(following){assert.equal(following.href,'https://note.com/following');assert.equal(following.textContent,'フォロー中のTL');assert.equal(following.getAttribute('target'),null);assert.equal(f.doc.body.children.indexOf(following)+1,f.doc.body.children.indexOf(author));f.ui.update({...settings,mode},url);assert.equal(qaFollowing(f),following);assert.equal(f.doc.querySelectorAll('[class="hikikomori-note-question-following"]').length,1);}
   assert.equal(f.doc.body.children.indexOf(author)+1,f.doc.body.children.indexOf(self));
  }
 }
});
test('質問箱のTLは自己ID未設定でも表示し、切断・狭幅・余白不足・OFF・離脱・停止に追従',()=>{
 const f=qaFixture(),settings=f.core.readSettings(groups()),url='https://note.com/qa/nontsu';f.ui.update(settings,url);assert.ok(qaFollowing(f));assert.equal(qaSelf(f),null);qaFollowing(f).remove();f.ui.update(settings,url);assert.ok(qaFollowing(f));f.win.wide=false;f.ui.update(settings,url);assert.equal(qaFollowing(f),null);f.win.wide=true;
 f.doc.getElementById('qa-content').getBoundingClientRect=()=>({left:227,width:620});f.ui.update(settings,url);assert.equal(qaFollowing(f),null);f.doc.getElementById('qa-content').getBoundingClientRect=()=>({left:270,width:620});f.ui.update(settings,url);assert.ok(qaFollowing(f));
 f.ui.update({...settings,enabled:false},url);assert.equal(qaFollowing(f),null);f.ui.update(settings,url);f.ui.update(settings,'https://note.com/search');assert.equal(qaFollowing(f),null);f.ui.update(settings,url);f.doc.getElementById('qa-account').remove();f.ui.update(settings,url);assert.equal(qaFollowing(f),null);
 const stopped=qaFixture();stopped.ui.update(settings,url);stopped.ui.stop();assert.equal(qaFollowing(stopped),null);
});

const joinNavigationHtml='<body><header class="w-full"><div id="join-header-layout" class="mx-auto max-w-[30rem] lg:flex lg:max-w-screen-lg lg:items-start lg:gap-4 lg:px-4 lg:pt-8"><div></div><div><div class="min-w-0 flex-1"><h1 id="join-title"></h1><div><a id="join-creator" href="https://note.com/nontsu" aria-label="古性のち | Noci Koshoさんのクリエイターページ"><div><img id="join-avatar" src="https://assets.st-note.com/profile.png"></div><span></span></a></div></div></div></div></header><main id="main-content"><div class="w-full"><h2></h2><div id="join-content" class="mx-auto my-4 max-w-[30rem] lg:my-6 lg:max-w-[58.75rem]"><section><form><input id="join-input"><button id="join-submit"></button></form></section></div></div></main></body>';
function joinNavigationFixture(){const f=uiFixture(joinNavigationHtml);f.doc.body=f.doc.querySelector('body');f.doc.getElementById('join-title').textContent='古性のちの頭の中';for(const id of ['join-header-layout','join-content'])f.doc.getElementById(id).getBoundingClientRect=()=>({left:270,width:940,height:200});return f;}
test('メンバーシップ参加画面に質問箱と同じTL・作者・自己リンクを追加し、申込DOMを維持',()=>{
 for(const mode of ['normal','social','severe'])for(const url of ['https://note.com/nontsu/membership/join','https://note.com/nontsu/membership/join/?plan=123#top']){
  const f=joinNavigationFixture(),settings=f.core.readSettings({...groups(),mode,noteUserId:'ruminar'}),input=f.doc.getElementById('join-input'),submit=f.doc.getElementById('join-submit');let clicks=0;submit.addEventListener('click',()=>clicks++);input.value='保持する';f.ui.update(settings,url);
  assert.equal(Boolean(qaFollowing(f)),mode!=='severe');assert.equal(qaAuthor(f).href,'https://note.com/nontsu');assert.equal(qaAuthor(f).textContent,'古性のち | Noci Kosho');assert.equal(qaAuthor(f).querySelector('img').getAttribute('src'),'https://assets.st-note.com/profile.png');assert.equal(qaSelf(f).href,'https://note.com/ruminar');assert.equal(qaAuthor(f).getAttribute('target'),null);assert.equal(qaSelf(f).hasAttribute('data-hikikomori-note-question-following'),mode!=='severe');
  if(mode!=='severe'){assert.equal(qaFollowing(f).href,'https://note.com/following');assert.equal(f.doc.body.children.indexOf(qaFollowing(f))+1,f.doc.body.children.indexOf(qaAuthor(f)));}assert.equal(f.doc.body.children.indexOf(qaAuthor(f))+1,f.doc.body.children.indexOf(qaSelf(f)));const author=qaAuthor(f);f.ui.update(settings,url);assert.equal(qaAuthor(f),author);assert.equal(f.doc.querySelectorAll('[class="hikikomori-note-question-author"]').length,1);assert.equal(input.isConnected,true);assert.equal(input.value,'保持する');submit.fire('click');assert.equal(clicks,1);
 }
});
test('参加画面の左メニューはヘッダと本文の余白・狭幅・作者照合・既知DOMを確認する',()=>{
 const settings=fixture().core.readSettings({...groups(),noteUserId:'ruminar'}),url='https://note.com/nontsu/membership/join';
 for(const id of ['join-header-layout','join-content']){const f=joinNavigationFixture();f.doc.getElementById(id).getBoundingClientRect=()=>({left:227,width:940});f.ui.update(settings,url);assert.equal(qaAuthor(f),null);assert.equal(qaFollowing(f),null);f.doc.getElementById(id).getBoundingClientRect=()=>({left:228,width:940});f.ui.update(settings,url);assert.ok(qaAuthor(f));}
 for(const change of [f=>f.win.wide=false,f=>f.doc.getElementById('join-creator').href='https://note.com/other',f=>f.doc.getElementById('join-header-layout').className='unknown',f=>f.doc.getElementById('join-content').className='unknown',f=>f.doc.getElementById('join-title').remove()]){const f=joinNavigationFixture();change(f);f.ui.update(settings,url);assert.equal(qaAuthor(f),null);assert.equal(qaSelf(f),null);assert.equal(qaFollowing(f),null);}
 for(const url of ['https://note.com/nontsu/membership/unknown','https://note.com/nontsu/membership/join/admin','https://evil.test/nontsu/membership/join']){const f=joinNavigationFixture();f.ui.update(settings,url);assert.equal(qaAuthor(f),null);}
});
test('参加画面の作者変更・切断・OFF・画面移動・停止を反映し、未確認画像は使用しない',()=>{
 const f=joinNavigationFixture(),settings=f.core.readSettings({...groups(),noteUserId:'ruminar'}),url='https://note.com/nontsu/membership/join';f.ui.update(settings,url);f.doc.getElementById('join-avatar').setAttribute('src','https://user:pass@assets.st-note.com/profile.png');f.doc.getElementById('join-creator').setAttribute('aria-label','新しい作者名さんのクリエイターページ');f.ui.update(settings,url);assert.equal(qaAuthor(f).textContent,'新しい作者名');assert.equal(qaAuthor(f).querySelector('img'),null);qaAuthor(f).remove();f.ui.update(settings,url);assert.ok(qaAuthor(f));f.ui.update({...settings,noteUserId:''},url);assert.equal(qaSelf(f),null);
 f.ui.update({...settings,enabled:false},url);assert.equal(qaAuthor(f),null);assert.equal(qaFollowing(f),null);f.ui.update(settings,url);f.ui.update(settings,'https://note.com/nontsu/membership/unknown');assert.equal(qaAuthor(f),null);f.ui.update(settings,url);f.ui.stop();assert.equal(qaAuthor(f),null);assert.equal(qaSelf(f),null);assert.equal(qaFollowing(f),null);
});

function magazineNavigationFixture(actions={}){
 const f=favoriteMagazineUiFixture(actions),main=f.doc.querySelector('main'),root=f.doc.getElementById('magazine-root'),layout=f.doc.createElement('div'),content=f.doc.createElement('div'),body=f.doc.createElement('body');
 layout.id='magazine-layout';layout.setAttribute('id',layout.id);layout.className='mx-auto box-content max-w-[58.75rem] md:px-4 md:py-6';root.className='box-border flex flex-col gap-y-4 md:grid md:grid-cols-[27rem_1fr] md:grid-rows-[14.125rem_1fr] md:gap-x-9';root.remove();layout.append(root);main.prepend(layout);content.id='magazine-content';content.setAttribute('id',content.id);content.className='mx-auto max-w-[58.75rem]';main.append(content);main.remove();body.append(main);f.doc.root.append(body);f.doc.body=body;
 const creator=root.querySelector('a');creator.setAttribute('id','magazine-nav-creator');creator.setAttribute('data-name','avatar');const image=f.doc.createElement('img');image.setAttribute('src','https://assets.st-note.com/kinokoro.png');creator.append(image);
 for(const e of [layout,content])e.getBoundingClientRect=()=>({left:270,width:940,height:200});return f;
}
test('マガジン本体・月別・タグへ質問箱と同じTL・作者・自己リンクを全モードで追加',()=>{
 for(const mode of ['normal','social','severe'])for(const suffix of ['','/archive','/hashtag/?sort=new#top']){
  const f=magazineNavigationFixture({async addCurrentMagazine(){}}),settings=f.core.readSettings({...groups(),mode,noteUserId:'ruminar'}),url=magazineUrl+suffix,button=f.doc.getElementById('official-follow');let clicks=0;button.addEventListener('click',()=>clicks++);f.ui.update(settings,url);
  assert.equal(Boolean(qaFollowing(f)),mode!=='severe');assert.equal(qaAuthor(f).href,'https://note.com/kinokoro');assert.equal(qaAuthor(f).textContent,'きのころ');assert.equal(qaAuthor(f).querySelector('img').getAttribute('src'),'https://assets.st-note.com/kinokoro.png');assert.equal(qaSelf(f).href,'https://note.com/ruminar');assert.equal(qaAuthor(f).getAttribute('target'),null);assert.equal(qaAuthor(f).hasAttribute('data-hikikomori-note-question-following'),mode!=='severe');
  if(mode!=='severe')assert.equal(f.doc.body.children.indexOf(qaFollowing(f))+1,f.doc.body.children.indexOf(qaAuthor(f)));assert.equal(f.doc.body.children.indexOf(qaAuthor(f))+1,f.doc.body.children.indexOf(qaSelf(f)));const author=qaAuthor(f);f.ui.update(settings,url);assert.equal(qaAuthor(f),author);assert.equal(f.doc.querySelectorAll('[class="hikikomori-note-question-author"]').length,1);assert.equal(button.isConnected,true);button.fire('click');assert.equal(clicks,1);assert.equal(Boolean(f.doc.querySelector('[class~="hikikomori-note-magazine-toggle"]')),mode==='normal');
 }
});
test('マガジンの左側導線は見出し・作者・公式タブと左右余白を照合し、未知構造では表示しない',()=>{
 const settings=fixture().core.readSettings({...groups(),noteUserId:'ruminar'});
 for(const id of ['magazine-layout','magazine-content']){const f=magazineNavigationFixture();f.doc.getElementById(id).getBoundingClientRect=()=>({left:227,width:940});f.ui.update(settings,magazineUrl);assert.equal(qaAuthor(f),null);f.doc.getElementById(id).getBoundingClientRect=()=>({left:228,width:940});f.ui.update(settings,magazineUrl);assert.ok(qaAuthor(f));}
 for(const change of [f=>f.win.wide=false,f=>f.doc.getElementById('magazine-layout').className='unknown',f=>f.doc.getElementById('magazine-content').className='unknown',f=>f.doc.getElementById('magazine-root').className='unknown',f=>f.doc.getElementById('magazine-nav-creator').href='https://note.com/other',f=>f.doc.querySelector('h1').remove(),f=>f.doc.querySelector('nav').remove()]){const f=magazineNavigationFixture();change(f);f.ui.update(settings,magazineUrl);assert.equal(qaAuthor(f),null);assert.equal(qaFollowing(f),null);assert.equal(qaSelf(f),null);}
 for(const url of ['https://note.com/kinokoro/m/mOther','https://note.com/kinokoro/m/m95cee8dfaa5e/edit','https://evil.test/kinokoro/m/m95cee8dfaa5e']){const f=magazineNavigationFixture();f.ui.update(settings,url);assert.equal(qaAuthor(f),null);}
});
test('マガジンの作者名更新・画像縮退・自己ID未設定・切断・モード変更・OFF・離脱・停止に追従',()=>{
 const f=magazineNavigationFixture(),settings=f.core.readSettings({...groups(),noteUserId:'ruminar'}),creator=f.doc.getElementById('magazine-nav-creator');f.ui.update(settings,magazineUrl);creator.setAttribute('aria-label','新しい作者名のクリエイターページへ');creator.querySelector('img').setAttribute('src','https://example.org/avatar.png');f.ui.update(settings,magazineUrl);assert.equal(qaAuthor(f).textContent,'新しい作者名');assert.equal(qaAuthor(f).querySelector('img'),null);qaFollowing(f).remove();f.ui.update(settings,magazineUrl);assert.ok(qaFollowing(f));
 f.ui.update({...settings,noteUserId:''},magazineUrl);assert.equal(qaSelf(f),null);f.ui.update({...settings,mode:'severe'},magazineUrl);assert.equal(qaFollowing(f),null);assert.equal(qaAuthor(f).hasAttribute('data-hikikomori-note-question-following'),false);f.ui.update(settings,magazineUrl);assert.ok(qaFollowing(f));f.ui.update({...settings,enabled:false},magazineUrl);assert.equal(qaAuthor(f),null);f.ui.update(settings,magazineUrl);f.ui.update(settings,'https://note.com/kinokoro');assert.equal(qaAuthor(f),null);f.ui.update(settings,magazineUrl);f.ui.stop();assert.equal(qaAuthor(f),null);assert.equal(qaFollowing(f),null);assert.equal(qaSelf(f),null);
});

function memberHomeNavigationFixture(actions={}){
 const f=joinNavigationFixture();f.doc.getElementById('join-title').textContent='AI活用実践ラボ';const creator=f.doc.getElementById('join-creator');creator.href='https://note.com/akb428';creator.setAttribute('aria-label','秋葉原IT戦略研究所さんのクリエイターページ');f.doc.getElementById('join-content').className='mx-auto mt-5 max-w-[30rem] lg:max-w-[58.75rem]';return f;
}
test('メンバーシップ本体にも質問箱と同じ作者メニューを追加し、参加画面との移動で重複しない',()=>{
 for(const mode of ['normal','social','severe'])for(const url of ['https://note.com/akb428/membership','https://note.com/akb428/membership/?x=1#top']){
  const f=memberHomeNavigationFixture(),settings=f.core.readSettings({...groups(),mode,noteUserId:'ruminar'});f.ui.update(settings,url);assert.equal(qaAuthor(f).textContent,'秋葉原IT戦略研究所');assert.equal(qaAuthor(f).href,'https://note.com/akb428');assert.equal(Boolean(qaFollowing(f)),mode!=='severe');assert.equal(qaSelf(f).href,'https://note.com/ruminar');const author=qaAuthor(f);
  f.ui.update(settings,'https://note.com/akb428/membership/join');assert.equal(qaAuthor(f),author);f.ui.update(settings,url);assert.equal(qaAuthor(f),author);assert.equal(f.doc.querySelectorAll('[class="hikikomori-note-question-author"]').length,1);assert.equal(f.doc.getElementById('join-input').isConnected,true);f.ui.update({...settings,enabled:false},url);assert.equal(qaAuthor(f),null);assert.equal(qaFollowing(f),null);assert.equal(qaSelf(f),null);
 }
});
test('メンバーシップ本体の可視コンテンツは全枠の左余白を確認し、非表示枠は巻き込まない',()=>{
 const f=memberHomeNavigationFixture(),settings=f.core.readSettings({...groups(),noteUserId:'ruminar'}),url='https://note.com/akb428/membership',wrapper=f.doc.getElementById('join-content').parentElement,extra=f.doc.createElement('div');extra.className='mx-auto mt-10 max-w-[30rem] lg:max-w-[58.75rem]';extra.getBoundingClientRect=()=>({left:227,width:940});wrapper.append(extra);f.ui.update(settings,url);assert.equal(qaAuthor(f),null);extra.hidden=true;f.ui.update(settings,url);assert.ok(qaAuthor(f));extra.hidden=false;extra.getBoundingClientRect=()=>({left:270,width:940});f.ui.update(settings,url);assert.ok(qaAuthor(f));f.win.wide=false;f.ui.update(settings,url);assert.equal(qaAuthor(f),null);f.win.wide=true;f.doc.getElementById('join-creator').href='https://note.com/other';f.ui.update(settings,url);assert.equal(qaAuthor(f),null);
});

function authenticatedMembershipFixture(){
 const f=memberHomeNavigationFixture(),header=f.doc.querySelector('header'),main=f.doc.getElementById('main-content'),body=f.doc.body;
 const root=f.doc.createElement('div');root.className='min-h-screen';body.append(root);root.append(header);
 const nav=f.doc.createElement('nav');nav.setAttribute('aria-label','メンバーシップページメニュー');const link=f.doc.createElement('a');link.href='https://note.com/akb428/membership';nav.append(link);root.append(nav);
 const content=f.doc.getElementById('join-content');content.className='space-y-6 md:space-y-10';
 const frame=f.doc.createElement('div');frame.className='mx-auto mt-4 max-w-screen-lg px-4';frame.setAttribute('id','authenticated-frame');frame.getBoundingClientRect=()=>({left:270,width:1024});
 const grid=f.doc.createElement('div');grid.className='grid grid-cols-1 gap-8';const inner=f.doc.createElement('div');inner.append(main);grid.append(inner);frame.append(grid);root.append(frame);return f;
}
test('提供されたログイン済み本体のmain外側の幅枠で固定メニューを表示する',()=>{
 for(const mode of ['normal','social','severe']){
  const f=authenticatedMembershipFixture(),settings=f.core.readSettings({...groups(),mode,noteUserId:'ruminar'}),url='https://note.com/akb428/membership';f.ui.update(settings,url);
  assert.equal(Boolean(qaAuthor(f)),true);assert.equal(qaAuthor(f).href,'https://note.com/akb428');assert.equal(qaAuthor(f).textContent,'秋葉原IT戦略研究所');assert.equal(Boolean(qaFollowing(f)),mode!=='severe');assert.equal(qaSelf(f).href,'https://note.com/ruminar');
  qaAuthor(f).remove();f.ui.update(settings,url);assert.equal(Boolean(qaAuthor(f)),true);assert.equal(f.doc.getElementById('join-input').isConnected,true);
  f.ui.update({...settings,enabled:false},url);assert.equal(Boolean(qaAuthor(f)),false);assert.equal(Boolean(qaSelf(f)),false);assert.equal(Boolean(qaFollowing(f)),false);
 }
});
test('ログイン済み本体も余白不足・狭幅・別枠・未知構造では撤去し再表示できる',()=>{
 const f=authenticatedMembershipFixture(),settings=f.core.readSettings({...groups(),noteUserId:'ruminar'}),url='https://note.com/akb428/membership',frame=f.doc.getElementById('authenticated-frame');
 const update=()=>f.ui.update(settings,url);update();assert.equal(Boolean(qaAuthor(f)),true);
 frame.getBoundingClientRect=()=>({left:227,width:1024});update();assert.equal(Boolean(qaAuthor(f)),false);frame.getBoundingClientRect=()=>({left:270,width:1024});update();assert.equal(Boolean(qaAuthor(f)),true);
 f.win.wide=false;update();assert.equal(Boolean(qaAuthor(f)),false);f.win.wide=true;
 frame.children[0].className='unknown';update();assert.equal(Boolean(qaAuthor(f)),false);frame.children[0].className='grid grid-cols-1 gap-8';update();assert.equal(Boolean(qaAuthor(f)),true);
 f.doc.body.append(frame);update();assert.equal(Boolean(qaAuthor(f)),false);
});

test('ログイン済み本体は対応する公式メニューを確認し、joinや別作者に流用しない',()=>{
 const f=authenticatedMembershipFixture(),settings=f.core.readSettings({...groups()}),url='https://note.com/akb428/membership',nav=f.doc.querySelector('nav[aria-label="メンバーシップページメニュー"]'),link=nav.querySelector('a');
 link.href='https://note.com/other/membership';f.ui.update(settings,url);assert.equal(Boolean(qaAuthor(f)),false);
 link.href=url;f.ui.update(settings,url);assert.equal(Boolean(qaAuthor(f)),true);
 f.ui.update(settings,url+'/join');assert.equal(Boolean(qaAuthor(f)),false);
 f.ui.update(settings,url);assert.equal(Boolean(qaAuthor(f)),true);f.ui.stop();assert.equal(Boolean(qaAuthor(f)),false);
});
// 未ログイン時もお気に入りへ戻れる帰還リンク。サンプル個人情報は使わない。
const guestReturnUrl='https://note.com/search?q=&context=note&mode=search&sort=new';
function guestAccountHeader(f){
 const header=f.doc.createElement('header');header.setAttribute('data-header-state','navbar');
 const logoRow=f.doc.createElement('div'),logo=f.doc.createElement('a'),icon=f.doc.createElement('svg');logo.href='https://note.com/';icon.setAttribute('role','img');icon.setAttribute('aria-label','note');logo.append(icon);logoRow.append(logo);header.append(logoRow);
 const nav=f.doc.createElement('nav');nav.setAttribute('aria-label','アカウント');
 const login=f.doc.createElement('a'),signup=f.doc.createElement('a');login.href='/login?redirectPath=https%3A%2F%2Fnote.com%2Fsearch';login.textContent='ログイン';signup.href='/signup';signup.textContent='会員登録';nav.append(login,signup);header.append(nav);f.doc.root.prepend(header);
 return {header,nav,login,signup};
}
const returnLink=f=>f.doc.querySelector('a[data-hikikomori-note-following]');
test('公式ヘッダのログイン・会員登録が揃った場合だけ追加TLリンクを空欄新着検索へ切り替える',()=>{
 const f=uiFixture(sidebarHtml),g=guestAccountHeader(f),state=f.core.readSettings(groups()),url='https://note.com/search?q=';
 const official=f.doc.createElement('a');official.href='https://note.com/following';official.textContent='フォロー中';f.doc.querySelector('main').append(official);
 f.ui.update(state,url);const link=returnLink(f);assert.equal(link.href,guestReturnUrl);assert.equal(link.textContent,'フォロー中のTL');assert.match(link.getAttribute('title'),/未ログイン/);assert.equal(official.href,'https://note.com/following');
 const before=JSON.stringify(state);g.nav.remove();f.ui.invalidatePaidCards();f.ui.update(state,url);assert.equal(returnLink(f),link);assert.equal(link.href,'https://note.com/following');assert.equal(link.hasAttribute('title'),false);assert.equal(JSON.stringify(state),before);
});
test('ヘッダ遅延表示でもクリック直前・修飾クリック・中クリック・右クリック時に現DOMで遷移先を更新する',()=>{
 const f=uiFixture(sidebarHtml),state=f.core.readSettings(groups());f.ui.update(state,'https://note.com/search');const link=returnLink(f);assert.equal(link.href,'https://note.com/following');const g=guestAccountHeader(f);
 for(const [type,event] of [['pointerdown',{}],['mousedown',{button:1}],['focus',{}],['contextmenu',{button:2}],['click',{button:0,ctrlKey:true}],['click',{button:0,metaKey:true}],['auxclick',{button:1}]]){
  g.login.href='/login';const result=link.fire(type,event);assert.equal(link.href,guestReturnUrl);assert.notEqual(result.defaultPrevented,true);
  g.login.href='/not-login';link.fire(type);assert.equal(link.href,'https://note.com/following');
 }
});
test('ヘッダの再描画・未ログイン表示の消失・ログイン済みとの矛盾は判定結果を保持せず追従する',()=>{
 const f=uiFixture(sidebarHtml),g=guestAccountHeader(f),state=f.core.readSettings(groups());f.ui.update(state,'https://note.com/search');const link=returnLink(f);assert.equal(link.href,guestReturnUrl);
 const signed=f.doc.createElement('nav');signed.setAttribute('aria-label','自分のコンテンツや通知');g.header.append(signed);link.fire('click');assert.equal(link.href,'https://note.com/following');signed.hidden=true;link.fire('click');assert.equal(link.href,guestReturnUrl);
 g.header.remove();link.fire('click');assert.equal(link.href,'https://note.com/following');guestAccountHeader(f);link.fire('click');assert.equal(link.href,guestReturnUrl);
});
test('本文・外部リンク・不正ラベル・片側だけ・不可視・拡張UIの未ログイン表示を誤認しない',()=>{
 const cases=[
  (f,g)=>g.login.remove(),(f,g)=>g.signup.remove(),(f,g)=>{g.login.href='https://outside.test/login';},(f,g)=>{g.signup.href='https://u:p@note.com/signup';},
  (f,g)=>{g.signup.textContent='投稿';},(f,g)=>{g.login.href='/login-other';},(f,g)=>{g.nav.setAttribute('aria-label','別の領域');},(f,g)=>{g.header.removeAttribute('data-header-state');},
  (f,g)=>{g.header.hidden=true;},(f,g)=>{g.signup.hidden=true;},(f,g)=>{g.nav.setAttribute('aria-hidden','true');},(f,g)=>{f.win.getComputedStyle=n=>({display:'block',opacity:n===g.login?'0':'1'});},
  (f,g)=>{g.header.setAttribute('data-hikikomori-note-owned','');},(f,g)=>{f.doc.querySelector('article').append(g.header);},(f,g)=>{f.win.location={href:'chrome-extension://self/home.html'};}
 ];
 for(const mutate of cases){const f=uiFixture(sidebarHtml),g=guestAccountHeader(f);mutate(f,g);f.ui.update(f.core.readSettings(groups()),'https://note.com/search');assert.equal(returnLink(f).href,'https://note.com/following');}
});
test('共通ハンバーガーと作者ページにも未ログイン用帰還リンクを適用する',()=>{
 const f=uiFixture(sidebarHtml),g=guestAccountHeader(f),state=f.core.readSettings(groups());f.doc.querySelector('aside').width=0;f.win.wide=false;f.ui.update(state,'https://note.com/search');assert.equal(returnLink(f).href,guestReturnUrl);assert.ok(returnLink(f).closest('[class="hikikomori-note-mobile-panel"]'));
 const profile=uiFixture('<aside class="lg:w-96"><div><h1></h1><span data-name="avatar"></span><a href="https://note.com/creator/followings"></a></div></aside>'),h=guestAccountHeader(profile);profile.ui.update(profile.core.readSettings(groups()),'https://note.com/creator');assert.equal(returnLink(profile).href,guestReturnUrl);h.nav.remove();returnLink(profile).fire('click');assert.equal(returnLink(profile).href,'https://note.com/following');
});
test('記事・プレビュー・質問箱・メンバーシップ・マガジンのTL導線にも共通適用する',()=>{
 for(const [make,url] of [[authorFixture,'https://note.com/ruminar/n/n123'],[authorFixture,'https://note.com/preview/n123'],[qaFixture,'https://note.com/qa/nontsu'],[joinNavigationFixture,'https://note.com/nontsu/membership/join'],[magazineNavigationFixture,magazineUrl],[memberHomeNavigationFixture,'https://note.com/akb428/membership']]){
  const f=make(),g=guestAccountHeader(f),state=f.core.readSettings(groups());f.ui.update(state,url);assert.equal(returnLink(f)?.href,guestReturnUrl,url);g.nav.remove();returnLink(f).fire('click');assert.equal(returnLink(f).href,'https://note.com/following');
 }
});
test('OFF・停止で追加TLリンクを撤去し、外した操作要素に未ログイン判定を残さない',()=>{
 const f=uiFixture(sidebarHtml),g=guestAccountHeader(f),state=f.core.readSettings(groups());f.ui.update(state,'https://note.com/search');let link=returnLink(f);f.ui.update({...state,enabled:false},'https://note.com/search');assert.equal(returnLink(f),null);assert.equal(link.href,'https://note.com/following');
 f.ui.update(state,'https://note.com/search');link=returnLink(f);assert.equal(link.href,guestReturnUrl);f.ui.stop();assert.equal(link.href,'https://note.com/following');link.fire('click');assert.equal(link.href,'https://note.com/following');assert.equal(returnLink(f),null);
});


test('DOM変更がない画面同期では未ログインヘッダを再走査せず、変更通知後に一度だけ確認する',()=>{
 const f=uiFixture(sidebarHtml),g=guestAccountHeader(f),state=f.core.readSettings(groups()),url='https://note.com/search';let scans=0;
 const query=g.header.querySelectorAll.bind(g.header);g.header.querySelectorAll=selector=>{if(selector==='nav[aria-label="アカウント"]')scans++;return query(selector);};
 f.ui.update(state,url);assert.equal(returnLink(f).href,guestReturnUrl);scans=0;
 for(let i=0;i<8;i++)f.ui.update(state,url);assert.equal(scans,0);
 g.login.textContent='読み込み中';f.ui.invalidatePaidCards();f.ui.invalidatePaidCards();f.ui.update(state,url);assert.equal(scans,1);assert.equal(returnLink(f).href,'https://note.com/following');
 scans=0;for(let i=0;i<8;i++)f.ui.update(state,url);assert.equal(scans,0);
 g.login.textContent='ログイン';returnLink(f).fire('click');assert.equal(scans,1);assert.equal(returnLink(f).href,guestReturnUrl);
});
test('DOM変更フラグがなくてもURL変更時には現在のヘッダでTL帰還先を再確認する',()=>{
 const f=uiFixture(sidebarHtml),g=guestAccountHeader(f),state=f.core.readSettings(groups());f.ui.update(state,'https://note.com/search?q=one');assert.equal(returnLink(f).href,guestReturnUrl);
 g.nav.remove();f.ui.update(state,'https://note.com/search?q=two');assert.equal(returnLink(f).href,'https://note.com/following');
});

const organizerArticle={type:"article",articleId:"n123",url:"https://note.com/sample/n/n123",title:"Article"};
test('整理画面は手入力欄と行ごとの宛先を撤去し、初回は移動先未選択で始まる',async()=>{
 const f=homeFixture({state:{tagGroups:fixture().core.defaultSettings().tagGroups.map((g,i)=>({...g,tags:i===0?['A','B']:[]}))}});await flush();const n=f.nodes;
 assert.equal(n.has('tag-input'),false);assert.equal(n.has('tag-form'),false);assert.equal(n.get('favorite-destination').value,'');
 assert.equal(n.get('favorite-list').contains(n.get('favorite-destination')),false);
 for(const row of n.get('edit-tags').children){assert.equal(row.querySelector('select'),null);assert.equal(row.querySelectorAll('button').length,4);assert.equal(row.querySelectorAll('button')[3].disabled,true);}
});

test('同じ宛先へ5種類を連続移動し、宛先・スクロール・次のボタンへのフォーカスを維持する',async()=>{
 const f=fixture(),items=['Tag',{type:'user',userId:'sample',displayName:'Author'},{type:'magazine',userId:'sample',magazineId:'m123',displayName:'Magazine'},{type:'membership',userId:'sample',displayName:'Membership'},organizerArticle];
 const raw=plain(f.core.defaultSettings());raw.tagGroups[0].tags=items;raw.tagSchemaVersion=6;
 const h=homeFixture({state:raw}),n=h.nodes;await flush();n.get('favorite-destination').value='group4';n.get('favorite-destination').fire('change');n.get('favorite-list').scrollTop=180;
 for(let i=0;i<items.length;i++){
  n.get('edit-tags').children[0].querySelectorAll('button')[3].onclick();await flush();
  assert.equal(n.get('favorite-destination').value,'group4');assert.equal(n.get('favorite-list').scrollTop,180);assert.match(n.get('favorite-operation-status').textContent,/④ グループ4へ移動しました/);
  if(i<items.length-1)assert.equal(h.document.activeElement,n.get('edit-tags').children[0].querySelectorAll('button')[3]);else assert.equal(h.document.activeElement,n.get('favorite-list'));
 }
 assert.deepEqual(h.state.tagGroups[3].tags,items);assert.deepEqual(h.state.tagGroups[0].tags,[]);
});

test('移動先が移動元と同じになる切替・非表示化で未選択に戻し、残りの宛先は維持する',async()=>{
 const f=fixture();await f.controller.save({mode:'normal-double'});const h=homeFixture({state:f.stored}),n=h.nodes;await flush();
 const choose=value=>{n.get('favorite-destination').value=value;n.get('favorite-destination').fire('change');};
 choose('group8');n.get('edit-groups').querySelector('[data-group-id="group2"]').onclick();await flush();assert.equal(n.get('favorite-destination').value,'group8');
 n.get('edit-groups').querySelector('[data-group-id="group8"]').onclick();await flush();assert.equal(n.get('favorite-destination').value,'');
 choose('group7');h.changed({mode:'normal'});assert.equal(n.get('favorite-destination').value,'');assert.equal(n.get('favorite-destination').children.length,4);
 h.changed({mode:'normal-double'});assert.equal(n.get('favorite-destination').value,'');
});

test('グループ別の一覧位置は切替と外部同期を経ても保持し、移動先はJSONに含めない',async()=>{
 const h=homeFixture(),n=h.nodes;await flush();n.get('favorite-list').scrollTop=100;
 n.get('edit-groups').querySelector('[data-group-id="group2"]').onclick();await flush();assert.equal(n.get('favorite-list').scrollTop,0);n.get('favorite-list').scrollTop=220;
 n.get('edit-groups').querySelector('[data-group-id="group1"]').onclick();await flush();assert.equal(n.get('favorite-list').scrollTop,100);
 n.get('favorite-destination').value='group3';n.get('favorite-destination').fire('change');h.changed({theme:'dark'});assert.equal(n.get('favorite-list').scrollTop,100);assert.equal(n.get('favorite-destination').value,'group3');
 const exported=JSON.parse(h.c.HikikomoriNote.exportSettings(h.state));assert.equal(Object.hasOwn(exported.settings,'favoriteDestination'),false);assert.equal(Object.hasOwn(exported.settings,'favoriteScrolls'),false);
});

test('移動先の重複・保存失敗では元項目を消さず、宛先を保持して成功表示しない',async()=>{
 for(const saveError of [false,true]){
  const raw=plain(fixture().core.defaultSettings());raw.tagGroups[0].tags=['A'];if(!saveError)raw.tagGroups[1].tags=['A'];
  const h=homeFixture({state:raw,saveError}),n=h.nodes;await flush();n.get('favorite-destination').value='group2';n.get('favorite-destination').fire('change');n.get('favorite-list').scrollTop=75;
  n.get('edit-tags').querySelectorAll('button')[3].onclick();await flush();assert.deepEqual(h.state.tagGroups[0].tags,['A']);assert.equal(n.get('favorite-destination').value,'group2');assert.equal(n.get('favorite-list').scrollTop,75);
  assert.match(n.get('favorite-operation-status').textContent,/処理できませんでした/);assert.doesNotMatch(n.get('favorite-operation-status').textContent,/へ移動しました/);
 }
});

test('お気に入りの移動中と成功時は右側だけ通知し、左メニューの状態文を変更しない',async()=>{
 let release;const gate=new Promise(resolve=>{release=resolve;}),raw=plain(fixture().core.defaultSettings());raw.tagGroups[0].tags=['Sample'];
 const h=homeFixture({state:raw,saveGate:gate}),n=h.nodes;await flush();const initial=n.get('status').textContent;
 n.get('favorite-destination').value='group2';n.get('favorite-destination').fire('change');n.get('edit-tags').querySelectorAll('button')[3].onclick();
 assert.equal(n.get('status').textContent,initial);assert.equal(n.get('favorite-operation-status').textContent,'保存しています…');
 release();await flush();assert.equal(n.get('status').textContent,initial);assert.match(n.get('favorite-operation-status').textContent,/Sampleを② グループ2へ移動しました/);
});

const searchedFavoriteUrl='https://note.com/search?q=from%3A%40sample_author+&context=note&mode=search&sort=new';
const searchedFavorite={type:'user',userId:'sample_author',displayName:'Sample'};
test('作者検索は結果の本人名が出るまで待ち、同じ検索ページで補完を連打しない',async()=>{
 const unnamed={...searchedFavorite,displayName:''},calls=[];
 const f=uiFixture(categorySidebarHtml,{async completeFavoriteUserName(...args){calls.push(args);}});
 const settings=f.core.readSettings({...groups([unnamed]),tagSchemaVersion:3});
 const refresh=()=>{f.ui.invalidatePaidCards();f.ui.update(settings,searchedFavoriteUrl);};
 appendSearchAvatar(f,'other','別人');
 const outside=appendSearchAvatar(f,'sample_author','検索結果の外');
 f.doc.root.append(outside);
 refresh();assert.deepEqual(calls,[]);
 appendSearchAvatar(f,'SAMPLE_AUTHOR','Sample');
 refresh();refresh();await flush();
 assert.deepEqual(calls,[['sample_author','Sample',searchedFavoriteUrl]]);
});
test('表示名の補完は現在の検索作者の空欄だけを一度に更新し、別名・非表示グループ・順序を保持する',async()=>{
 const unnamed={...searchedFavorite,displayName:''},initial=eightGroups([unnamed]);
 initial.tagGroups[0].tags=['Before',{...unnamed,userId:'SAMPLE_AUTHOR'},'After'];
 initial.tagGroups[1].tags=[{...searchedFavorite,displayName:'既存の名前'}];
 initial.tagGroups[2].tags=[unnamed];
 const back=fixture(initial);let handler,checks=0,changedPage=false;
 const port={onInstalled(){},onStartup(){},onAction(){},onMessage(fn){handler=fn;},isHomeSender:s=>s.home===true,isNoteSender:s=>s.note===true,
  currentMenuPage:async(sender,url)=>{checks++;return url===searchedFavoriteUrl&&!(changedPage&&checks>1)?{type:'search'}:null;}};
 const context=vm.createContext({console,HikikomoriNote:back.core,HikikomoriNoteBackgroundPlatform:port,HikikomoriNoteRouting:{createController:()=>back.controller}});
 vm.runInContext(source('src/background.js'),context);await flush();
 const patch={userId:'sample_author',displayName:'Sample',pageUrl:searchedFavoriteUrl};
 const send=(value=patch,sender={note:true})=>new Promise(resolve=>{
  if(handler({type:'complete-favorite-user-name',patch:value},sender,resolve)===false)resolve(null);
 });
 assert.equal(await send(patch,{home:true}),null);
 assert.equal((await send({...patch,userId:'other'})).ok,false);
 assert.equal((await send({...patch,displayName:''})).ok,false);
 checks=0;changedPage=true;
 assert.equal((await send()).code,'CONFLICT');
 assert.equal(back.writes,0);
 changedPage=false;
 assert.equal((await send()).ok,true);
 assert.equal((await send({...patch,displayName:'上書きしない'})).ok,true);
 assert.equal(back.writes,1);
 assert.deepEqual(back.stored.tagGroups[0].tags,['Before',{...searchedFavorite,userId:'SAMPLE_AUTHOR'},'After']);
 assert.deepEqual(back.stored.tagGroups[1].tags,initial.tagGroups[1].tags);
 assert.deepEqual(back.stored.tagGroups[2].tags,[searchedFavorite]);
 assert.deepEqual(back.stored.tagGroups[7].tags,[unnamed]);
});
test('作者検索の＠はTL直前の同じ行。作者名と選択グループを明示し、保存後に消える',async()=>{
 const back=fixture(groups(['Existing'])),calls=[];let settings;
 const f=uiFixture(categorySidebarHtml,{async addSearchedUser(groupId,selectionRevision,userId,displayName,position){calls.push({groupId,selectionRevision,userId,displayName,position});settings=await back.controller.tag({type:'ADD_USER',groupId,userId,displayName,position},{requireEnabled:true,currentUser:userId,selectionRevision,validateCurrent:async()=>true});f.ui.update(settings,searchedFavoriteUrl);}});
 settings=f.core.readSettings(back.stored);appendSearchAvatar(f,'sample_author','Sample');f.ui.update(settings,searchedFavoriteUrl);
 const button=f.doc.querySelector('[data-author-search-add]'),row=button.parentElement;
 assert.equal(button.textContent,'＠');assert.equal(row.children[0],button);assert.equal(row.children[1].textContent,'フォロー中のTL');assert.equal(row.className,'hikikomori-note-profile-actions');
 assert.equal(button.getAttribute('aria-label'),'Sampleを① グループ1に追加');assert.match(button.getAttribute('title'),/CtrlまたはShift/);
 button.onclick();await flush();assert.deepEqual(calls,[{groupId:'group1',selectionRevision:0,userId:'sample_author',displayName:'Sample',position:'end'}]);
 assert.deepEqual(back.stored.tagGroups[0].tags,['Existing',searchedFavorite]);assert.equal(f.doc.querySelector('[data-author-search-add]'),null);assert.match(f.doc.querySelector('[role="status"]').textContent,/Sampleを① グループ1に追加/);
 const exported=f.core.inspectSettingsImport(f.core.exportSettings(settings));assert.deepEqual(plain(exported.settings.tagGroups[0].tags),['Existing',searchedFavorite]);
});
test('作者は選択中のグループだけを重複判定し、他グループへも追加できる',async()=>{
 const initial={...groups([{...searchedFavorite,userId:'SAMPLE_AUTHOR'}]),tagSchemaVersion:3},back=fixture(initial);let settings;
 const f=uiFixture(categorySidebarHtml,{async addSearchedUser(groupId,selectionRevision,userId,displayName){settings=await back.controller.tag({type:'ADD_USER',groupId,userId,displayName},{currentUser:userId,selectionRevision,validateCurrent:async()=>true});f.ui.update(settings,searchedFavoriteUrl);}});
 settings=f.core.readSettings(back.stored);f.ui.update(settings,searchedFavoriteUrl);assert.equal(f.doc.querySelector('[data-author-search-add]'),null);
 settings=await back.controller.tag({type:'SELECT_TAG_GROUP',groupId:'group2'});f.ui.update(settings,searchedFavoriteUrl);
 const button=f.doc.querySelector('[data-author-search-add]');assert.ok(button);assert.match(button.getAttribute('title'),/② グループ2/);button.onclick();await flush();
 assert.deepEqual(back.stored.tagGroups[0].tags,initial.tagGroups[0].tags);assert.deepEqual(back.stored.tagGroups[1].tags,[searchedFavorite]);assert.equal(f.doc.querySelector('[data-author-search-add]'),null);
});
test('作者検索の追加は2段の⑧と狭幅でも利用でき、作者情報なしならIDで案内する',async()=>{
 const back=fixture({...eightGroups(),mode:'normal-double',selectedTagGroupId:'group8'}),calls=[];
 const f=uiFixture(logoHeaderHtml+categorySidebarHtml,{async addSearchedUser(...args){calls.push(args);}});f.doc.getElementById('category-sidebar').width=0;f.win.wide=false;
 f.ui.update(f.core.readSettings(back.stored),searchedFavoriteUrl);const panel=f.doc.querySelector('[class="hikikomori-note-mobile-panel"]'),button=panel.querySelector('[data-author-search-add]');
 assert.equal(button.getAttribute('aria-label'),'sample_authorを⑧ グループ8に追加');assert.equal(panel.querySelector('[data-hikikomori-note-author-card]').querySelector('img'),null);
 for(const event of [{ctrlKey:true},{shiftKey:true}]){
  panel.querySelector('[data-author-search-add]').fire('click',event);await flush();
 }
 assert.deepEqual(calls,[['group8',0,'sample_author','','start'],['group8',0,'sample_author','','start']]);
});
test('保存中の連打・グループ操作を抑止し、失敗では作者追加ボタンを残す',async()=>{
 let release,count=0;const f=uiFixture(categorySidebarHtml,{addSearchedUser:()=>{count++;return new Promise((resolve,reject)=>{release=()=>reject(Error('保存失敗'));});},selectGroup:async()=>{throw Error('must not select');}}),settings=f.core.readSettings(groups());
 f.ui.update(settings,searchedFavoriteUrl);const click=f.doc.querySelector('[data-author-search-add]').onclick;click();click();assert.equal(count,1);
 assert.equal(f.doc.querySelector('[data-author-search-add]').disabled,true);assert.ok(f.doc.querySelector('[class="hikikomori-note-group-selector"]').querySelectorAll('button').every(b=>b.disabled));
 release();await flush();assert.equal(f.doc.querySelector('[data-author-search-add]').disabled,false);assert.match(f.doc.querySelector('[role="status"]').textContent,/保存失敗/);
});
test('作者追加の保存結果不明は再送せず、状態を再確認してから再開する',async()=>{
 let calls=0;const f=uiFixture(categorySidebarHtml,{async addSearchedUser(){calls++;throw Object.assign(Error('保存結果不明'),{code:'UNCONFIRMED'});},async refresh(){}}),settings=f.core.readSettings(groups());
 f.ui.update(settings,searchedFavoriteUrl);f.doc.querySelector('[data-author-search-add]').onclick();await flush();const button=f.doc.querySelector('[data-author-search-add]');assert.equal(button.disabled,true);button.onclick();assert.equal(calls,1);
 const refresh=f.doc.querySelector('[class="hikikomori-note-navigation"]').querySelectorAll('button').find(b=>b.textContent==='状態を再確認');assert.ok(refresh);refresh.onclick();await flush();assert.equal(f.doc.querySelector('[data-author-search-add]').disabled,false);
});
test('作者追加は作者を識別できない検索・対象外モードでは出ず、警告・不正選択では無効',()=>{
 const f=uiFixture(categorySidebarHtml,{async addSearchedUser(){throw Error('must not add');}}),settings=f.core.readSettings({...groups(),noteUserId:'ruminar'});
 for(const url of ['https://note.com/search?q=Tag','https://note.com/search?q=Tag+from:@sample_author','https://note.com/following']){f.ui.update(settings,url);assert.equal(f.doc.querySelector('[data-author-search-add]'),null);}
 for(const patch of [{mode:'severe'},{mode:'social'},{enabled:false}]){f.ui.update({...settings,...patch},searchedFavoriteUrl);assert.equal(f.doc.querySelector('[data-author-search-add]'),null);}
 for(const patch of [{tagWarning:'破損'},{groupSelectionInvalid:true}]){f.ui.update({...settings,...patch},searchedFavoriteUrl);assert.equal(f.doc.querySelector('[data-author-search-add]').disabled,true);}
 f.ui.update(settings,searchedFavoriteUrl);assert.equal(f.doc.querySelector('[data-author-search-add]').disabled,false);
});
test('検索作者追加メッセージは現在の検索URL・作者・選択リビジョン・送信元を検証する',async()=>{
 const back=fixture(groups(['Existing']));let handler,checks=0,changeDuringSave=false;
 const port={onInstalled(){},onStartup(){},onAction(){},onMessage(fn){handler=fn;},isHomeSender:s=>s.home===true,isNoteSender:s=>s.note===true,currentMenuPage:async(sender,pageUrl)=>{checks++;return pageUrl===searchedFavoriteUrl&&!(changeDuringSave&&checks>1)?{type:'search'}:null;}};
 const c=vm.createContext({console,HikikomoriNote:back.core,HikikomoriNoteBackgroundPlatform:port,HikikomoriNoteRouting:{createController:()=>back.controller}});vm.runInContext(source('src/background.js'),c);await flush();
 const patch={groupId:'group1',selectionRevision:0,userId:'sample_author',displayName:'Sample',pageUrl:searchedFavoriteUrl};
 const send=(p=patch,sender={note:true})=>new Promise(resolve=>{if(handler({type:'add-searched-user',patch:p},sender,resolve)===false)resolve(null);});
 assert.equal(await send(patch,{home:true}),null);assert.equal(await send(patch,{}),null);
 for(const invalid of [{userId:'other'},{selectionRevision:undefined},{selectionRevision:1},{groupId:'group2'},{pageUrl:'https://note.com/sample_author'},{position:'middle'}]){assert.equal((await send({...patch,...invalid})).ok,false);}
 checks=0;changeDuringSave=true;assert.equal((await send()).ok,false);assert.equal(back.writes,0);
 checks=0;changeDuringSave=false;assert.equal((await send({...patch,position:'start'})).ok,true);assert.deepEqual(back.stored.tagGroups[0].tags,[searchedFavorite,'Existing']);
 assert.equal((await send()).ok,false);assert.equal(back.writes,1);
 const selected=await back.controller.tag({type:'SELECT_TAG_GROUP',groupId:'group2'});assert.equal((await send()).ok,false);
 assert.equal((await send({...patch,groupId:'group2',selectionRevision:selected.groupSelectionRevision})).ok,true);assert.deepEqual(back.stored.tagGroups[1].tags,[searchedFavorite]);
});
test('検索作者追加はブラウザAPIで現在URLと選択リビジョンを送り、既存プロフィール追加を変更しない',async()=>{
 const requests=[],page=searchedFavoriteUrl,c=vm.createContext({location:{href:page},HikikomoriNote:{settingsKey:'settings'},browser:{runtime:{id:'self',sendMessage:async message=>{requests.push(plain(message));return{ok:true,settings:{enabled:true}};}}}});
 vm.runInContext(source('src/platform/browser-api.js'),c);await c.HikikomoriNotePlatform.addSearchedUser('group3',8,'sample_author','Sample','start');
 assert.deepEqual(requests,[{type:'add-searched-user',patch:{groupId:'group3',selectionRevision:8,userId:'sample_author',displayName:'Sample',position:'start',pageUrl:page}}]);
 await c.HikikomoriNotePlatform.addCurrentUser('group1','sample_author','Sample');assert.equal(requests[1].type,'add-current-user');assert.equal(Object.hasOwn(requests[1].patch,'selectionRevision'),false);
});


test('単一語検索ではタグ追加を表示し、複合条件は登録せずタグとして再訪する',async()=>{
 let calls=0;const f=uiFixture(sidebarHtml,{async addCurrentTag(){calls++;}}),settings=f.core.readSettings({...groups()});
 for(const q of ['恋愛小説','#恋愛小説',' 恋愛小説 ']){
  const url='https://note.com/search?context=note&q='+encodeURIComponent(q);f.ui.update(settings,url);
  assert.equal(f.core.addableTag(url),'恋愛小説');const add=f.doc.querySelector('[data-tag-add]');assert.equal(add.textContent,'＃');
  assert.match(add.getAttribute('title'),/恋愛小説/);await add.onclick();await flush();
 }
 assert.equal(calls,3);assert.match(f.core.tagUrl('恋愛小説'),/q=%23/);
 for(const q of ['', '恋愛 小説','恋愛　小説','from:@ruminar','-恋愛小説','"恋愛小説"','#恋愛 #小説','##恋愛小説']){
  const url='https://note.com/search?q='+encodeURIComponent(q);f.ui.update(settings,url);assert.equal(f.core.addableTag(url),null);assert.equal(f.doc.querySelector('[data-tag-add]'),null);
 }
 f.ui.update(f.core.readSettings({...groups(['恋愛小説'])}),'https://note.com/search?q='+encodeURIComponent('恋愛小説'));assert.equal(f.doc.querySelector('[data-tag-add]'),null);
});

test('SPAで単一検索語を変更するとタグ追加ボタンの表示と登録対象も更新する',async()=>{
 const calls=[],f=uiFixture(sidebarHtml,{async addCurrentTag(...args){calls.push(args);}}),settings=f.core.readSettings({...groups()});
 f.ui.update(settings,'https://note.com/search?q=Tea&context=note');
 assert.match(f.doc.querySelector('[data-tag-add]').getAttribute('title'),/Tea/);
 f.ui.update(settings,'https://note.com/search?q=Space&context=note');
 const add=f.doc.querySelector('[data-tag-add]');assert.match(add.getAttribute('title'),/Space/);assert.doesNotMatch(add.getAttribute('title'),/Tea/);
 await add.onclick();await flush();assert.equal(calls.length,1);
 for(const q of ['Space Tea','']){
  f.ui.update(settings,'https://note.com/search?context=note&q='+encodeURIComponent(q));assert.equal(f.doc.querySelector('[data-tag-add]'),null);
 }
});

test('タグ追加の＃はCtrlかShift付きで先頭、通常クリックで末尾を指定する',async()=>{
 const calls=[];
 const f=uiFixture(logoHeaderHtml+sidebarHtml,{async addCurrentTag(...args){calls.push(args);}});
 const settings=f.core.readSettings(groups(['Existing']));
 f.ui.update(settings,'https://note.com/search?q=NewTag&context=note');
 f.doc.querySelector('[data-tag-add]').fire('click',{ctrlKey:true});
 await flush();
 f.win.wide=false;
 f.doc.querySelector('aside').width=0;
 f.ui.update(settings,'https://note.com/tag/NewTag');
 f.doc.querySelector('[class="hikikomori-note-mobile-toggle"]').fire('click');
 const panel=f.doc.querySelector('[class="hikikomori-note-mobile-panel"]');
 panel.querySelector('[data-tag-add]').fire('click',{shiftKey:true});
 await flush();
 panel.querySelector('[data-tag-add]').fire('click');
 await flush();
 assert.deepEqual(calls,[['group1',0,'start'],['group1',0,'start'],['group1',0,'end']]);
});

test('背景処理は確認済み検索URLの単一語だけをタグとして登録する',async()=>{
 const f=fixture();let handler,current='https://note.com/search?q='+encodeURIComponent('恋愛小説');
 const port={onInstalled(){},onStartup(){},onAction(){},onMessage(fn){handler=fn;},isHomeSender:()=>false,isNoteSender:()=>true,currentMenuPage:async(sender,url)=>url===current?{type:'search'}:null};
 const context=vm.createContext({console,HikikomoriNote:f.core,HikikomoriNoteBackgroundPlatform:port,HikikomoriNoteRouting:{createController:()=>f.controller}});vm.runInContext(source('src/background.js'),context);await flush();
 let answer;const send=async(url,position)=>{handler({type:'add-current-tag',patch:{pageUrl:url,groupId:'group1',selectionRevision:0,tag:'偽タグ',position}},{},value=>{answer=value;});await flush();return answer;};
 assert.equal((await send(current)).ok,true);assert.deepEqual(f.stored.tagGroups[0].tags,['恋愛小説']);
 for(const q of ['from:@ruminar','恋愛 小説','']){current='https://note.com/search?q='+encodeURIComponent(q);assert.equal((await send(current)).code,'CONFLICT');}
 assert.equal((await send('https://note.com/search?q=other')).code,'CONFLICT');assert.deepEqual(f.stored.tagGroups[0].tags,['恋愛小説']);
 current='https://note.com/search?q=NewTag';
 assert.equal((await send(current,'unknown')).ok,false);
 assert.deepEqual(f.stored.tagGroups[0].tags,['恋愛小説']);
 assert.equal((await send(current,'start')).ok,true);
 assert.deepEqual(f.stored.tagGroups[0].tags,['NewTag','恋愛小説']);
});


const searchMembershipTabsHtml='<main id="main-content"><ul id="search-types"><li id="search-note"><a data-id="NavigationItem" href="/search?context=note&q=AI">記事</a></li><li id="search-magazine"><a data-id="NavigationItem" href="/search?context=magazine&q=AI">マガジン</a></li><li id="search-user"><a data-id="NavigationItem" href="/search?context=user&q=AI">クリエイター</a></li><li id="search-circle"><a data-id="NavigationItem" href="/search?context=circle&q=AI">メンバーシップ</a></li></ul><section id="membership-result"><a href="/author/membership">メンバーシップ結果</a><a href="/search?context=circle&q=AI">メンバーシップ検索リンク</a></section></main>';
const searchTabHidden='data-hikikomori-note-search-membership-tab-hidden';
test('有料非表示は検索メンバーシップタブだけ隠し、直接URLの結果と他タブを維持',()=>{
 for(const mode of ['normal','normal-double','social','severe']){
  const f=uiFixture(searchMembershipTabsHtml),settings=f.core.readSettings({...groups(),mode,hidePaidArticles:true});
  const url='https://note.com/search?context=circle&q=AI';f.ui.update(settings,url);
  assert.equal(f.doc.getElementById('search-circle').hasAttribute(searchTabHidden),true);
  for(const id of ['search-note','search-magazine','search-user','membership-result'])assert.equal(f.doc.getElementById(id).hasAttribute(searchTabHidden),false);
  assert.equal(f.doc.getElementById('membership-result').isConnected,true);assert.equal(f.doc.querySelectorAll(`[${searchTabHidden}]`).length,1);
  for(const patch of [{enabled:false},{hidePaidArticles:false}]){f.ui.update({...settings,...patch},url);assert.equal(f.doc.querySelectorAll(`[${searchTabHidden}]`).length,0);f.ui.update(settings,url);}
  f.ui.update(settings,'https://note.com/author');assert.equal(f.doc.querySelectorAll(`[${searchTabHidden}]`).length,0);
  f.ui.update(settings,url);f.ui.stop();assert.equal(f.doc.querySelectorAll(`[${searchTabHidden}]`).length,0);
 }
});
test('検索タブの遅延追加と再描画を反映し、本文リンク・外部リンク・未知構造は隠さない',()=>{
 const f=uiFixture(searchMembershipTabsHtml),settings=f.core.readSettings({...groups(),hidePaidArticles:true}),url='https://note.com/search?q=AI';
 const late=f.doc.querySelector('main');late.remove();f.ui.update(settings,url);f.doc.root.append(late);f.ui.update(settings,url);
 const old=f.doc.getElementById('search-circle');assert.equal(old.hasAttribute(searchTabHidden),true);old.remove();
 const item=f.doc.createElement('li'),link=f.doc.createElement('a');link.setAttribute('data-id','NavigationItem');link.setAttribute('href','https://other.test/search?context=circle');item.append(link);f.doc.getElementById('search-types').append(item);f.ui.update(settings,url);
 assert.equal(old.hasAttribute(searchTabHidden),false);assert.equal(item.hasAttribute(searchTabHidden),false);
 link.setAttribute('href','/search?context=circle');f.ui.update(settings,url);assert.equal(item.hasAttribute(searchTabHidden),true);
 f.doc.getElementById('search-note').remove();f.ui.update(settings,url);assert.equal(item.hasAttribute(searchTabHidden),false);
});


const relatedTopicsHtml='<main id="main-content"><section aria-labelledby="aicn-banner-title" id="related-test-region"><h2 id="aicn-banner-title"></h2><div id="related-card"><a href="/tag/SpaceSF"></a></div><ul id="related-chips"><li><a href="/tag/Other"></a></li></ul><hr></section><div id="sort-row"><div data-name="ButtonGroup" role="group" aria-label="検索結果の並び順" id="sort-group"><button data-name="ButtonGroupItem" data-key="popular" id="sort-popular" aria-pressed="false"></button><button data-name="ButtonGroupItem" data-key="hot"></button><button data-name="ButtonGroupItem" data-key="new" id="sort-new" aria-pressed="true"></button></div><div id="search-filter"><button></button></div></div><article id="search-result"></article></main>';
const relatedMarker='data-hikikomori-note-related-hidden';
function relatedFixture(){const f=uiFixture(relatedTopicsHtml);f.doc.getElementById('aicn-banner-title').textContent='関連する話題';f.doc.getElementById('sort-new').textContent='新着';return f;}
const relatedToggle=f=>f.doc.querySelector('[class="hikikomori-note-related-toggle"]');
test('検索の関連は初期OFFで新着の隣。公式の並び順と結果を保ち、開閉を切り替える',()=>{
 for(const mode of ['normal','normal-double','social','severe'])for(const hideArticleRecommendations of [true,false]){
  const f=relatedFixture(),s=f.core.readSettings({...groups(),mode,hideArticleRecommendations}),url='https://note.com/search?q=%23SpaceSF&context=note&sort=new';f.ui.update(s,url);
  const region=f.doc.getElementById('related-test-region'),button=relatedToggle(f),row=f.doc.getElementById('sort-row'),sort=f.doc.getElementById('sort-group');
  assert.equal(region.hasAttribute(relatedMarker),true);assert.equal(button.getAttribute('aria-pressed'),'false');assert.equal(button.getAttribute('aria-expanded'),'false');assert.equal(button.getAttribute('aria-controls'),'related-test-region');
  assert.equal(row.children[0],sort);assert.equal(row.children[1],button);assert.equal(row.children[2],f.doc.getElementById('search-filter'));assert.equal(sort.children.length,3);
  button.onclick();assert.equal(region.hasAttribute(relatedMarker),false);assert.equal(button.getAttribute('aria-pressed'),'true');assert.equal(f.doc.getElementById('sort-new').getAttribute('aria-pressed'),'true');assert.equal(f.doc.getElementById('sort-popular').getAttribute('aria-pressed'),'false');
  button.onclick();assert.equal(region.hasAttribute(relatedMarker),true);assert.equal(f.doc.getElementById('search-result').isConnected,true);assert.equal(f.doc.getElementById('related-chips').isConnected,true);
 }
});
test('関連の開閉は同じ検索の並び順・DOM更新で維持し、検索語・対象変更とOFF・停止で解除',()=>{
 const f=relatedFixture(),s=f.core.readSettings({...groups()}),url='https://note.com/search?q=SpaceSF&context=note&sort=new';const region=f.doc.getElementById('related-test-region');region.removeAttribute('id');f.ui.update(s,url);
 const originalId=region.getAttribute('id'),old=relatedToggle(f);assert.ok(originalId.startsWith('hikikomori-note-related-topics-'));old.onclick();f.ui.update(s,url.replace('sort=new','sort=popular'));assert.equal(region.hasAttribute(relatedMarker),false);assert.equal(relatedToggle(f),old);
 old.remove();f.ui.update(s,url);assert.equal(region.hasAttribute(relatedMarker),false);assert.notEqual(relatedToggle(f),old);assert.equal(region.getAttribute('id')!==null,true);
 f.ui.update(s,url.replace('SpaceSF','Other'));assert.equal(region.hasAttribute(relatedMarker),true);relatedToggle(f).onclick();f.ui.update(s,url.replace('context=note','context=magazine'));assert.equal(region.hasAttribute(relatedMarker),true);
 f.ui.update({...s,enabled:false},url);assert.equal(region.hasAttribute(relatedMarker),false);assert.equal(region.hasAttribute('id'),false);assert.equal(relatedToggle(f),null);assert.equal(f.doc.getElementById('sort-row').hasAttribute('data-hikikomori-note-related-row'),false);
 f.ui.update(s,url);relatedToggle(f).onclick();f.ui.update(s,'https://note.com/following');assert.equal(region.hasAttribute(relatedMarker),false);assert.equal(relatedToggle(f),null);
 f.ui.update(s,url);f.ui.stop();assert.equal(region.hasAttribute(relatedMarker),false);assert.equal(relatedToggle(f),null);old.onclick();assert.equal(region.hasAttribute(relatedMarker),false);
});
test('関連領域は遅延挿入に追従し、不明な見出し・本文・並び順不明では変更しない',()=>{
 const f=relatedFixture(),s=f.core.readSettings({...groups()}),url='https://note.com/search?q=SpaceSF';const region=f.doc.getElementById('related-test-region');region.remove();f.ui.update(s,url);assert.equal(relatedToggle(f),null);
 f.doc.getElementById('main-content').prepend(region);f.ui.update(s,url);assert.equal(region.hasAttribute(relatedMarker),true);
 region.remove();f.ui.update(s,url);assert.equal(region.hasAttribute(relatedMarker),false);assert.equal(relatedToggle(f),null);
 for(const change of [g=>{g.doc.getElementById('aicn-banner-title').textContent='別の話題';},g=>{g.doc.getElementById('sort-new').remove();},g=>{g.doc.getElementById('search-result').append(g.doc.getElementById('related-test-region'));}]){
  const g=relatedFixture();change(g);g.ui.update(s,url);assert.equal(relatedToggle(g),null);assert.equal(g.doc.querySelectorAll(`[${relatedMarker}]`).length,0);
 }
});
test('関連領域の後挿入を待たずルートの子孫CSSを有効化し、開閉・離脱・OFF・停止で同期する',()=>{
 const f=relatedFixture(),s=f.core.readSettings({...groups()}),url='https://note.com/search?q=SpaceSF',state='data-hikikomori-note-search-related-state';
 const region=f.doc.getElementById('related-test-region');region.remove();f.ui.update(s,url);
 assert.equal(f.doc.root.getAttribute(state),'closed');assert.equal(relatedToggle(f),null);
 f.doc.getElementById('main-content').prepend(region);
 // この時点では要素個別の属性はなくても、既存のルート属性による子孫CSSが適用される。
 assert.equal(region.hasAttribute(relatedMarker),false);assert.equal(f.doc.root.getAttribute(state),'closed');
 const css=source('src/content.css');assert.ok(css.includes('[data-hikikomori-note-search-related-state="closed"] main#main-content section[aria-labelledby="aicn-banner-title"]:not(article *):not([data-hikikomori-note-owned] *)'));
 f.ui.update(s,url);relatedToggle(f).onclick();assert.equal(f.doc.root.getAttribute(state),'open');relatedToggle(f).onclick();assert.equal(f.doc.root.getAttribute(state),'closed');
 f.ui.update({...s,enabled:false},url);assert.equal(f.doc.root.hasAttribute(state),false);
 f.ui.update(s,url);f.ui.update(s,'https://note.com/following');assert.equal(f.doc.root.hasAttribute(state),false);
 f.ui.update(s,url);f.ui.stop();assert.equal(f.doc.root.hasAttribute(state),false);
});


const searchFilterHtml='<main id="main-content"><div id="filter-row"><div role="group" aria-label="検索結果の並び順" id="filter-sort"><button></button></div><div class="w-36 shrink-0" id="paid-filter-box"><div data-name="Field"><div aria-hidden="true"><label><select id="paid-filter-native"><option value="note"></option><option value="note_for_sale"></option></select></label></div><button data-name="FieldButton" aria-label="記事の絞り込み" id="paid-filter-button"></button></div></div></div><article id="filter-results"><button aria-label="記事の絞り込み" id="body-filter"></button></article></main>';
const searchFilterMarker='data-hikikomori-note-search-filter-hidden',searchFilterRoot='data-hikikomori-note-search-paid-filter-hidden';
test('有料非表示は検索の有料/すべて絞り込みを裏側selectごと隠し、並び順・本文・結果を残す',()=>{
 for(const mode of ['normal','normal-double','social','severe']){
  const f=uiFixture(searchFilterHtml),s=f.core.readSettings({...groups(),mode,hidePaidArticles:true}),url='https://note.com/search?q=AI&context=note';f.ui.update(s,url);
  const box=f.doc.getElementById('paid-filter-box');assert.equal(box.hasAttribute(searchFilterMarker),true);assert.equal(f.doc.root.hasAttribute(searchFilterRoot),true);
  assert.equal(box.contains(f.doc.getElementById('paid-filter-native')),true);assert.equal(box.contains(f.doc.getElementById('paid-filter-button')),true);
  for(const id of ['filter-sort','body-filter','filter-results'])assert.equal(f.doc.getElementById(id).hasAttribute(searchFilterMarker),false);
  for(const patch of [{enabled:false},{hidePaidArticles:false}]){f.ui.update({...s,...patch},url);assert.equal(box.hasAttribute(searchFilterMarker),false);assert.equal(f.doc.root.hasAttribute(searchFilterRoot),false);f.ui.update(s,url);}
  f.ui.update(s,'https://note.com/following');assert.equal(box.hasAttribute(searchFilterMarker),false);assert.equal(f.doc.root.hasAttribute(searchFilterRoot),false);
  f.ui.update(s,url);f.ui.stop();assert.equal(box.hasAttribute(searchFilterMarker),false);assert.equal(f.doc.root.hasAttribute(searchFilterRoot),false);
 }
});
test('検索の絞り込みは後挿入へ先行CSSを適用し、再描画・未知の選択欄を区別する',()=>{
 const f=uiFixture(searchFilterHtml),s=f.core.readSettings({...groups(),hidePaidArticles:true}),url='https://note.com/search?q=AI',box=f.doc.getElementById('paid-filter-box');box.remove();f.ui.update(s,url);
 assert.equal(f.doc.root.hasAttribute(searchFilterRoot),true);f.doc.getElementById('filter-row').append(box);assert.equal(box.hasAttribute(searchFilterMarker),false);f.ui.update(s,url);assert.equal(box.hasAttribute(searchFilterMarker),true);
 box.remove();f.ui.update(s,url);assert.equal(box.hasAttribute(searchFilterMarker),false);
 for(const change of [g=>g.doc.getElementById('paid-filter-button').setAttribute('aria-label','別の絞り込み'),g=>g.doc.getElementById('paid-filter-box').className='other',g=>g.doc.getElementById('paid-filter-native').remove(),g=>g.doc.getElementById('filter-results').append(g.doc.getElementById('paid-filter-box'))]){
  const g=uiFixture(searchFilterHtml);change(g);g.ui.update(s,url);assert.equal(g.doc.querySelectorAll(`[${searchFilterMarker}]`).length,0);
 }
 const css=source('src/content.css');assert.ok(css.includes('[data-hikikomori-note-search-paid-filter-hidden] main#main-content'));assert.ok(css.includes('option[value="note_for_sale"]'));
});
