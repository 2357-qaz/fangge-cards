const {test}=require('node:test');
const assert=require('node:assert/strict');
const F=require('../core'),D=require('../drafts'),bank=F.catalog(require('../bank'));
const today=F.day();
const rows=[
  {kind:'qa',front:'问题',back:'回答'},
  {kind:'concept',front:'逸出功',back:'使电子逸出所需的最小能量',gap:'逸出功常用【W】表示。'},
  {kind:'formula',front:'德布罗意关系',back:'$λ=h/p$',detail:'动量非零'},
  {kind:'contrast',front:'动量相同则波长相同。',verdict:'正确',back:'波长与动量成反比'},
  {kind:'cloze',front:'真空中光速用 ___ 表示。',back:'c'},
  {kind:'vocabulary',front:'wave function',back:'波函数',detail:'The wave function is normalized.'}
];
test('the same six facts expose the same prompts in any deck and survive a full backup',()=>{
  const doc=F.blank(),deck=F.createDeck(doc,'近代物理',rows),sup=F.personalDeck(doc,true);
  F.addRows(sup,rows);
  const a=F.deckCatalog(deck),b=F.cetCatalog(bank,doc).groups.get(F.SUPPLEMENT);
  assert.deepEqual(a.all.map(F.prompts),b.cards.map(F.prompts));
  assert.deepEqual(a.all.map(c=>F.pickPrompt(c,'mixed')),['read','read','read','judge','gap','read']);
  assert.equal(F.pickPrompt(a.all[2],'condition'),'condition');
  assert.equal(F.pickPrompt(a.all[2],'spell'),'read');
  assert.equal(F.pickPrompt(a.all[5],'spell'),'spell');
  assert.deepEqual(F.gapFor(a.all[1]),{prompt:'逸出功常用＿＿＿表示。',answer:'W'});
  assert.doesNotMatch(F.gapFor(a.all[5]).prompt,/wave function/i);
  assert.equal(bank.all.every(c=>c.kind==='vocabulary'),true);
  assert.equal(F.gapFor(bank.ranked[0]).answer,'intervention');
  assert.deepEqual(F.parse(F.portable(doc),bank).collections,doc.collections);
});
test('one quota per fact, separate prompt performance, retry, reload and atomic undo',()=>{
  const doc=F.blank(),deck=F.createDeck(doc,'同一知识点',[rows[2]]);
  const c=F.deckCatalog(deck).all[0],p=deck.progress;
  const first=F.grade(p,c,'know',today,'read').st;
  assert.equal(F.pickPrompt(c,'mixed',first),'reverse');
  const day=first.due;
  const wrong=F.grade(p,c,'wrong',day,'condition').st;
  assert.equal(F.pickPrompt(c,'mixed',wrong),'condition');
  assert.deepEqual(F.build(F.deckCatalog(deck),p,day).retry.map(F.idOf),[c.id]);
  assert.equal(first.tasks.condition,undefined);
  const retry=F.grade(p,c,'know',day,'condition').st;
  assert.equal(F.count(p),1);assert.equal(p.days[today].fresh,1);
  assert.equal(p.days[day].fresh,0);assert.equal(p.days[day].retries,1);
  assert.equal(retry.tasks.condition.misses,1);assert.equal(retry.tasks.read.misses,0);
  const restored=F.parse(F.portable(doc),bank).collections[0].progress;
  assert.ok(F.same(F.get(restored,c),retry));
  F.undoGrade(restored,c,{today:day,k:'know',before:wrong,after:retry,retry:true});
  assert.deepEqual(F.get(restored,c),wrong);
  assert.throws(()=>F.grade(restored,c,'know',day,'listen'));
});
test('old storage is read once and never overwritten by the new client',async()=>{
  const old=F.blank();old.version=3;old.settings.mode='read';
  const ex=F.personalDeck(old,true);F.addCards(ex,[rows[5]]);delete ex.cards[0].kind;
  const learned=F.grade(old,bank.ranked[0],'know',today).st;delete learned.tasks;delete learned.lastTask;
  const raw=JSON.stringify(old),map=new Map([[F.V3,raw]]);
  const disk={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)};
  const repo=F.repository(bank,disk);
  assert.ok(repo.needsMigration);
  await repo.update(doc=>{doc.settings.mode='mixed';});
  assert.equal(map.get(F.V3),raw);
  assert.equal(JSON.parse(map.get(F.KEY)).version,4);
  const now=F.repository(bank,disk).data;
  assert.equal(F.get(now,bank.ranked[0]).seen,1);
  assert.equal(F.supplement(now).cards[0].kind,'vocabulary');
  assert.equal(now.settings.mode,'mixed');
});
test('invalid type, forged prompt history and ambiguous blanks cannot enter storage',()=>{
  const doc=F.blank(),deck=F.createDeck(doc,'测试');
  for(const invalid of [
    {...rows[0],kind:'constructor'},{...rows[1],gap:'【甲】和【乙】'},{...rows[2],detail:[]},
    {...rows[3],verdict:'maybe'},{...rows[4],front:'没有空格'},{...rows[5],front:'中文'}
  ]) {
    assert.throws(()=>F.addRows(deck,[rows[0],invalid]));
    assert.throws(()=>D.read(JSON.stringify({cards:[invalid]})));
    assert.equal(deck.cards.length,0);
  }
  F.addRows(deck,rows);
  const st=F.grade(deck.progress,F.deckCatalog(deck).all[0],'know',today).st;
  st.tasks.read.seen=4;
  assert.throws(()=>F.parse(F.portable(doc),bank));
});
test('API and pasted JSON use one typed spec and exclude external IDs and progress',()=>{
  assert.deepEqual(D.schema.properties.cards.items.properties.kind.enum,Object.keys(F.KINDS));
  const cards=D.read(JSON.stringify({cards:rows.map(c=>({...c,id:'injected',chapter:'本节',tasks:{},source:'第 4 页'}))}));
  assert.equal(cards.length,6);
  for(const [i,c] of cards.entries()){
    assert.equal(c.kind,rows[i].kind);
    assert.equal(c.source,'第 4 页');
    assert.ok(!('tasks' in c) && !('id' in c));
    assert.ok(D.prompt('资料',c.kind).includes('本批只生成 '+c.kind));
  }
});
