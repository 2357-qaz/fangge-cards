const {test}=require('node:test');
const assert=require('node:assert/strict');
const F=require('../core'),english=F.catalog(require('../bank')),today=F.day();
const item=(front='同一问题',back='答')=>({front,back});
function storage(){
  const values=new Map();
  return {getItem:k=>values.get(k)??null,setItem(k,v){if(this.full)throw Error('full');values.set(k,v);}};
}
test('v2 upgrade preserves the original backup, settings, skips, retry and dates',async()=>{
  const v2={...F.blank(),version:2};
  delete v2.collections;
  const [c,next]=english.ranked;
  v2.settings={limit:5,mode:'spell',filter:'advanced'};
  F.grade(v2,c,'wrong',today);v2.skipped=[next.w];
  const disk=storage(),raw=JSON.stringify(v2);
  disk.setItem(F.PREVIOUS,raw);
  const db=F.repository(english,disk);
  assert.ok(db.needsMigration);
  await db.update(()=>{});
  assert.equal(disk.getItem(F.PREVIOUS),raw);
  const stored=JSON.parse(disk.getItem(F.KEY));
  for(const k of ['decks','days','settings','skipped'])assert.deepEqual(stored[k],v2[k]);
  assert.equal(F.build(english,stored,today).retry[0].w,c.w);
  assert.equal(stored.version,4);
});
test('equal prompts have independent identity, history and per-deck scheduling',()=>{
  const doc=F.blank(),d=F.createDeck(doc,'线代',[item(),item(undefined,'另一解法')]),other=F.createDeck(doc,'物理',[item()]);
  const cat=F.deckCatalog(d),[a,b]=cat.all;
  assert.notEqual(a.id,b.id);
  const st=F.active(doc,d.id);st.settings.limit=1;
  assert.deepEqual(F.build(cat,st,today).queue,[a]);
  F.grade(st,a,'wrong',today);
  assert.deepEqual(F.build(cat,st,today).retry,[a]);
  assert.equal(F.build(F.deckCatalog(other),other.progress,today).fresh.length,1);
  assert.equal(F.count(doc),0);assert.equal(F.count(other.progress),0);
  const before=F.get(st,a),result=F.grade(st,a,'know',today);
  F.undoGrade(st,a,{before,after:result.st,k:'know',today,retry:result.retry});
  assert.equal(F.get(st,a).pending,true);
  st.skipped.push(b.id);d.cards[0].front='修改了问题';
  assert.throws(()=>F.checkCard(d,a));
  const restored=F.parse(F.portable(doc),english).collections[0];
  assert.deepEqual(restored,d);
  assert.equal(F.get(restored.progress,F.deckCatalog(restored).all[0]).misses,1);
  F.removeCard(restored,b.id);F.removeCard(restored,a.id);
  assert.deepEqual(restored.progress.skipped,[]);assert.equal(F.count(restored.progress),0);
  assert.equal(restored.progress.days[today].fresh,1);
  assert.equal(F.parse(F.portable({...doc,collections:[restored]}),english).collections[0].cards.length,0);
});
test('invalid or conflicting rows cannot create partial cards or malformed backups',()=>{
  const doc=F.blank(),d=F.createDeck(doc,'甲',[item()]);
  assert.throws(()=>F.createDeck(doc,' 甲 '));assert.throws(()=>F.createDeck(doc,'大学英语六级'));
  assert.throws(()=>F.addCards(d,[item('另一个'),item('','')]));
  assert.equal(d.cards.length,1);
  const parse=d=>F.parse(JSON.stringify(d),english);
  for(const change of [
    x=>x.cards.push(x.cards[0]),
    x=>x.cards[0].id=[x.cards[0].id],
    x=>x.progress.skipped.push('missing'),
    x=>x.progress.settings.mode='unsupported',
    x=>x.cards[0].frontImage='https://example.invalid/image',
    x=>x.cards[0].back=' '.repeat(12001),
    x=>x.progress.decks={'bad':{}}
  ]) {
    const copy=structuredClone(doc);change(copy.collections[0]);
    assert.throws(()=>parse(copy));
  }
  assert.deepEqual(parse(doc).collections,doc.collections);
});
test('failed durable edits and stale previews leave another window’s changes intact',async()=>{
  const disk=storage(),db=F.repository(english,disk);
  await db.update(doc=>{F.createDeck(doc,'甲',[item()]);},{durable:true});
  const other=F.repository(english,disk),before=disk.getItem(F.KEY);
  disk.full=true;
  await assert.rejects(db.update(d=>{d.collections=[];},{durable:true}),/空间不足/);
  assert.equal(disk.getItem(F.KEY),before);
  assert.equal(db.data.collections.length,1);assert.ok(!db.temporary);
  disk.full=false;
  await other.update(doc=>{F.createDeck(doc,'乙');},{durable:true});
  await assert.rejects(db.update(d=>{d.collections=[];},{durable:true}),/重新预览/);
  assert.equal(db.data.collections.length,2);
  const cards=db.data.collections[0].cards;
  await db.replace(F.blank(),db.data.revision);
  assert.deepEqual(F.parse(db.backup(F.SAFETY),english).collections[0].cards,cards);
});

test('chapter moves, renames and removal preserve IDs, grades and the retry queue',()=>{
  const doc=F.blank(),d=F.createDeck(doc,'线代',[item('方程'),item('向量'),item('矩阵')]);
  const [first,second,third]=F.deckCatalog(d).all;
  F.grade(d.progress,first,'wrong',today);
  d.progress.skipped.push(second.id);
  const before=structuredClone(d);
  assert.deepEqual(F.parse(F.portable(doc),english).collections[0],before);
  const a=F.setChapter(d,' 线性方程组 '),b=F.setChapter(d,'向量组');
  F.moveCards(d,[first.id,second.id],a);
  assert.throws(()=>F.checkCard(d,first),/更改/);
  F.moveCards(d,[second.id],b);
  F.setChapter(d,'向量空间',b);
  assert.deepEqual(F.chapterGroups(d).map(g=>[g.name,...g.cards.map(c=>c.id)]),
    [['线性方程组',first.id],['向量空间',second.id],['未分章',third.id]]);
  const saved=F.parse(F.portable(doc),english).collections[0];
  assert.deepEqual(d,saved);
  assert.deepEqual(saved.progress,before.progress);
  assert.deepEqual(F.build(F.deckCatalog(saved),saved.progress,today).retry.map(c=>c.id),[first.id]);
  F.removeChapter(d,a);F.moveCards(d,[second.id],'');
  assert.deepEqual(d.cards,before.cards);
  F.removeChapter(d,b);
  assert.deepEqual(d,before);
});

test('chapter imports merge exact names and reject incomplete batches and invalid references',()=>{
  const doc=F.blank(),d=F.createDeck(doc,'电路');
  const id=F.setChapter(d,'译码器');
  F.addRows(d,[{...item('甲'),chapter:'译码器'},{...item('乙'),chapter:'加法器'},{...item('丙'),chapter:'加法器'},item('丁')]);
  assert.equal(d.cards[0].chapterId,id);
  assert.equal(d.cards[1].chapterId,d.cards[2].chapterId);
  assert.equal(d.chapters.length,2);
  const before=structuredClone(d);
  assert.throws(()=>F.addRows(d,[{...item(),chapter:'逻辑门'},item('')]));
  assert.throws(()=>F.moveCards(d,[d.cards[0].id,'missing'],d.chapters[1].id));
  assert.throws(()=>F.setChapter(d,'加法器',id));
  for(const text of [' ','未分章','a'.repeat(49),'a\nb',null])assert.throws(()=>F.setChapter(d,text));
  assert.deepEqual(d,before);
  for (const change of [
    x=>x.chapters.push(x.chapters[0]),
    x=>x.chapters[1].name='译码器 ',
    x=>x.cards[0].chapterId='h-other',
    x=>x.cards[1].chapterId=[],
    x=>delete x.chapters
  ]) {
    const copy=structuredClone(doc);change(copy.collections[0]);
    assert.throws(()=>F.parse(F.portable(copy),english));
  }
});

test('CET-6 supplements share a quota but keep separate identities, skips, retries and history',()=>{
  const doc=F.blank(), stock=english.ranked[0];
  assert.equal(F.cetCatalog(english,doc),english);
  assert.equal(F.personalDeck(doc).id,F.SUPPLEMENT);
  assert.equal(doc.collections.length,0);
  const other=F.createDeck(doc,'六级 · 我的补充',[item()]);
  const extra=F.personalDeck(doc,true);
  assert.notEqual(extra.name,other.name);
  F.addRows(extra,[{...item(stock.w,'另一个含义'),kind:'vocabulary',chapter:'语境'},item('提示','答案')]);
  const cat=F.cetCatalog(english,doc), [a,b]=cat.groups.get(F.SUPPLEMENT).cards;
  assert.equal(a.w,stock.w);assert.equal(b.w,undefined);
  assert.equal(english.byWord.has(a.id),false);assert.equal(cat.byWord.get(stock.w),stock);
  assert.equal(cat.byWord.get(a.id),a);
  doc.settings.limit=3;
  assert.deepEqual(F.build(cat,doc,today).fresh,[a,stock,b]);
  for(const filter of ['advanced','core','original']){
    doc.settings.filter=filter;
    assert.deepEqual(F.build(cat,doc,today).fresh,F.build(english,doc,today).fresh);
  }
  doc.settings.filter='all';
  F.grade(doc,a,'wrong',today);
  assert.equal(F.get(doc,stock),undefined);
  const {st,retry}=F.grade(doc,stock,'know',today);
  const plan=F.build(cat,doc,today);
  assert.deepEqual(plan.retry,[a]);
  assert.deepEqual(plan.fresh,[b]);assert.equal(plan.stats.fresh,2);
  assert.equal(F.count(doc),2);assert.equal(F.count(other.progress),0);
  assert.equal(doc.days[today].fresh,1);
  F.undoGrade(doc,stock,{today,before:undefined,after:st,retry,k:'know'});
  assert.equal(F.count(doc),1);
  extra.progress.skipped=[a.id];
  assert.deepEqual(F.build(cat,doc,today).queue,[stock,b]);
  assert.deepEqual(F.parse(F.portable(doc),english).collections,doc.collections);
  extra.progress.skipped=[];
  doc.settings.filter='advanced';
  assert.ok(F.build(cat,doc,today+1).queue.includes(a));
  F.removeCard(extra,a.id);
  assert.equal(F.count(doc),0);assert.equal(F.dayStats(doc,today).fresh,1);
  assert.equal(F.parse(F.portable(doc),english).collections[1].cards.length,1);
});
