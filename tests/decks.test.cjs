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
  assert.equal(stored.version,3);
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
    x=>x.progress.settings.mode='spell',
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
