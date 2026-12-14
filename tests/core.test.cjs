const {test}=require('node:test');
const assert=require('node:assert/strict');
const F=require('../core'), bank=require('../bank');
const cat=F.catalog(bank), [a,b]=cat.ranked, today=F.day();
const grade=(db,c,k,d=today)=>F.grade(db,c,k,d);
const plan=db=>F.build(cat,db,today);
const disk=()=>({
  values:new Map(),
  getItem(key){return this.values.get(key)??null;},
  setItem(key,val){if(this.fail===key)throw Error('quota');this.values.set(key,val);}
});
const legacy={app:'fangge-cards',version:1,decks:{'cet6-1':{cancel:{iv:3,seen:1,lapse:0,due:20003}}}};
test('unique words, preserved deck IDs and pronunciation coverage',()=>{
  assert.equal(cat.all.length,2889);
  assert.equal(cat.groups.size,33);
  assert.equal(cat.all.filter(c=>c.core).length,482);
  assert.equal(cat.all.filter(c=>c.series==='advanced' && c.ex?.toLowerCase().includes(c.w)).length,242);
  assert.equal(cat.all.filter(c=>c.series==='core' && c.phrase?.toLowerCase().includes(c.w)).length,302);
  const pairs=cat.all.filter(c=>c.pair);
  assert.equal(pairs.length,32);
  for(const c of pairs) {
    assert.equal(cat.byWord.get(c.pair).pair,c.w);
    assert.equal(cat.byWord.get(c.pair).phrase,c.compare);
    assert.ok(c.cloze.includes('____'));
  }
  assert.equal(cat.all.filter(c=>!c.r||!c.m).length,0);
  assert.equal(cat.all.filter(c=>/\[[^\]]*['ˈ][^\]]*\]/.test(c.m)).length,0);
  assert.deepEqual(cat.ranked.slice(0,3).map(c=>c.w),['intervention','irrational','transformation']);
  assert.equal(cat.byWord.get('selective').deckId,'cet6-core-new-4');
  assert.equal(cat.byWord.get('money').deckId,'cet6-core-new-1');
});
test('20 new per day, not per visit, including reload and explicit deck study',()=>{
  const db=F.blank();
  const words=plan(db).queue;
  grade(db,a,'know');grade(db,b,'fuzzy');
  assert.equal(plan(db).fresh.length,18);
  assert.equal(plan(F.parse(F.portable(db),cat)).fresh.length,18);
  words.slice(2).forEach(c=>grade(db,c,'know'));
  assert.equal(plan(db).queue.length,0);
  assert.deepEqual(F.build(cat,db,today+1).due,[b]);
  assert.equal(F.build(cat,db,today+1).fresh.length,20);
  db.days[today].extra=10;
  assert.equal(plan(db).fresh.length,10);
  grade(db,cat.byWord.get('cancel'),'know');
  assert.equal(plan(db).fresh.length,9);
});
test('active filter changes only fresh words',()=>{
  const db=F.blank(),base=cat.byWord.get('cancel');
  grade(db,base,'fuzzy',today-1);
  db.settings.filter='advanced';
  db.skipped.push(a.w);
  assert.equal(plan(db).queue[0],base);
  assert.equal(plan(db).fresh[0],b);
  assert.ok(plan(db).fresh.every(c=>c.series==='advanced'));
  db.settings.limit=0;assert.deepEqual(plan(db).queue,[base]);
  db.settings.limit=100;db.settings.filter='core';assert.ok(plan(db).fresh.every(c=>c.core));
});
test('one retry only, history survives correct answer, postponement blocked',()=>{
  const db=F.blank();
  grade(db,a,'wrong');assert.equal(plan(db).retry[0],a);
  grade(db,a,'know');
  assert.equal(F.get(db,a).iv,2);
  assert.equal(F.get(db,a).lapse,0);
  assert.equal(F.get(db,a).misses,1);
  for(const n of [0,1]) assert.throws(()=>grade(db,a,'know',today+n));
  assert.equal(F.total(db.days[today]),1);assert.equal(db.days[today].retries,1);
  grade(db,b,'wrong');grade(db,b,'wrong');
  assert.equal(F.get(db,b).due,today+1);
  assert.equal(plan(db).wrong.length+plan(db).retry.length,0);
  assert.equal(F.build(cat,db,today+1).wrong[0],b);
});
test('older wrong words cannot crowd out the rest of the day',()=>{
  const db=F.blank();db.settings.limit=0;
  const words=cat.all.slice(0,12);
  for(const c of words){grade(db,c,'wrong',today-1);grade(db,c,'wrong',today-1);}
  const p=plan(db);assert.equal(p.wrong.length,10);assert.equal(p.wrongCount,12);
  for(const c of p.wrong){grade(db,c,'wrong');grade(db,c,'wrong');}
  assert.deepEqual(plan(db).wrong,words.slice(10));
});
test('hesitation shortens mature interval and confidence is capped',()=>{
  const db=F.blank();
  let d=today;
  for(let i=0;i<12;i++){grade(db,a,'know',d);d=F.get(db,a).due;}
  assert.equal(F.get(db,a).iv,180);
  grade(db,a,'fuzzy',d);
  assert.ok(F.get(db,a).iv<=7);
});
test('undo first answer or retry restores just that word and its daily counts',()=>{
  const db=F.blank();
  const {st}=grade(db,a,'wrong');
  const second=grade(db,a,'know');
  grade(db,b,'know');
  F.undoGrade(db,a,{today,before:st,after:second.st,retry:true,k:'know'});
  assert.deepEqual(plan(db).retry,[a]);assert.equal(db.days[today].retries,0);
  F.undoGrade(db,a,{today,before:undefined,after:st,retry:false,k:'wrong'});
  assert.deepEqual(db.days[today],{...F.emptyDay(),fresh:1,know:1});assert.equal(F.get(db,a),undefined);
});
test('midnight local, not 08:00, changes due day',()=>{
  const dates=[[12,23,59],[13,0,0],[13,7,59],[13,8,0]].map(([d,h,m])=>F.day(new Date(2026,11,d,h,m)));
  assert.equal(dates[0]+1,dates[1]);assert.equal(dates[1],dates[2]);assert.equal(dates[2],dates[3]);
  const db=F.blank();grade(db,a,'fuzzy',dates[2]);assert.ok(!F.build(cat,db,dates[3]).queue.includes(a));
});
test('legacy import preserves remaining days and field identities; v2 roundtrip',()=>{
  const now=new Date(20000*86400000+20*3600000);
  const db=F.parse(JSON.stringify(legacy),cat,{now});
  assert.equal(db.decks['cet6-1'].cancel.due-F.day(now),3);
  db.skipped=[b.w];db.settings.limit=13;grade(db,a,'wrong');
  const parsed=F.parse(F.portable(db),cat);
  for (const key of ['settings','decks','days','skipped'])assert.deepEqual(parsed[key],db[key]);
});
test('invalid, unrelated, unsupported, unknown, partial and empty imports fail closed',()=>{
  for (const input of [null,{}, {decks:{}},{...legacy,app:'other'},{...legacy,version:99},
    {...legacy,decks:{}},{...legacy,decks:{other:{}}},
    {...legacy,decks:{...legacy.decks,other:{}}},{...legacy,decks:{'cet6-1':{imaginary:legacy.decks['cet6-1'].cancel}}},
    {...legacy,decks:{'cet6-1':{cancel:{...legacy.decks['cet6-1'].cancel,seen:-1}}}}]){
    assert.throws(()=>F.parse(JSON.stringify(input),cat));
  }
});
test('legacy stays intact, import/reset require backup and stale preview is rejected',async()=>{
  const d=disk();d.setItem(F.LEGACY,JSON.stringify({decks:legacy.decks}));
  const repo=F.repository(cat,d);
  assert.equal(F.count(repo.data),1);
  await repo.update(db=>{grade(db,a,'know');});
  assert.equal(F.count(repo.data),2);
  await assert.rejects(repo.replace(F.blank(),0));
  await repo.replace(F.blank(),1);
  assert.equal(F.count(repo.data),0);
  assert.equal(F.count(F.parse(d.getItem(F.SAFETY),cat)),2);
  assert.equal(d.getItem(F.LEGACY),JSON.stringify({decks:legacy.decks}));
});
test('automatic snapshots capture the previous day once',async()=>{
  const d=disk(), prior=F.blank();
  grade(prior,b,'know',today-1);
  prior.updated=Date.now()-86400000*2;d.setItem(F.KEY,F.portable(prior));
  const repo=F.repository(cat,d);await repo.update(db=>{grade(db,a,'know');});
  const before=d.getItem(F.DAILY);assert.equal(F.count(F.parse(before,cat)),1);
  await repo.update(db=>{db.settings.limit=12;});
  assert.equal(before,d.getItem(F.DAILY));
});
test('quota failure preserves durable data and keeps current work exportable',async()=>{
  const d=disk();let msg;
  const repo=F.repository(cat,d,null,v=>msg=v);
  await repo.update(db=>{grade(db,a,'know');});
  d.fail=F.SAFETY;await assert.rejects(repo.replace(F.blank(),1));
  d.fail=F.KEY;await assert.rejects(repo.replace(F.blank(),1));
  assert.equal(F.count(repo.data),1);
  await repo.update(db=>{grade(db,b,'know');});
  assert.ok(repo.temporary && msg);assert.equal(F.count(F.parse(repo.raw,cat)),2);
  assert.equal(F.count(F.repository(cat,d).data),1);
});
test('separate windows merge different cards; cannot overwrite a replacement',async()=>{
  const d=disk(),A=F.repository(cat,d),B=F.repository(cat,d);
  await Promise.all([A.update(db=>{grade(db,a,'know');}),B.update(db=>{grade(db,b,'fuzzy');})]);
  A.refresh();assert.equal(F.count(A.data),2);
  await A.replace(F.blank(),A.data.revision);
  await assert.rejects(B.update(db=>{grade(db,a,'wrong');}));
  assert.equal(F.count(F.repository(cat,d).data),0);
});
test('malformed local progress protected until a confirmed recovery',async()=>{
  const d=disk();d.setItem(F.KEY,'{bad');
  const repo=F.repository(cat,d);assert.ok(repo.invalid);assert.equal(repo.raw,'{bad');
  await assert.rejects(repo.update(db=>{grade(db,a,'know');}));
  await repo.replace(F.parse(JSON.stringify(legacy),cat),0);
  assert.equal(d.getItem(F.SAFETY),'{bad');assert.equal(F.count(repo.data),1);
});
test('offline installer includes every asset and excludes unrelated caches',async()=>{
  const handlers={},removed=[],assets=[];
  const self={registration:{scope:'https://demo.test/fangge-cards/'},clients:{claim(){}},addEventListener:(k,v)=>handlers[k]=v,skipWaiting(){}};
  const caches={keys:async()=>['fangge-cards-v5','fangge-cards-v6','fangge-cards-v7','fangge-cards-v8','other-v4'],delete:async k=>removed.push(k),
    open:async()=>({addAll:items=>assets.push(...items.map(i=>i.url))})};
  const fs=require('node:fs'),path=require('node:path');
  require('node:vm').runInNewContext(fs.readFileSync(path.join(__dirname,'../sw.js'),'utf8'),{caches,self,Request,URL});
  for(const k of ['install','activate']){let work;handlers[k]({waitUntil:p=>work=p});await work;}
  for(const url of assets)assert.ok(fs.existsSync(path.join(__dirname,'..',url.split('/').pop()||'index.html')));
  for(const file of ['bank.js','app.js','core.js','style.css','glass.js'])assert.ok(assets.includes(self.registration.scope+file));
  assert.deepEqual(removed,['fangge-cards-v5','fangge-cards-v6','fangge-cards-v7','fangge-cards-v8']);
});
test('offline navigation and dependencies resolve from the app cache alone',async()=>{
  const events={},base='https://example.test/fangge-cards/';
  const self={registration:{scope:base},addEventListener:(k,f)=>events[k]=f};
  const fs=require('node:fs'), path=require('node:path');
  const map=new Map();
  const caches={open:async()=>({match:async url=>map.get(url)})};
  require('node:vm').runInNewContext(fs.readFileSync(path.join(__dirname,'../sw.js'),'utf8'),
    {caches,self,URL,Request,Response,fetch:async()=>{throw Error('offline');}});
  for (const file of ['', 'index.html','core.js','bank.js','app.js','style.css','glass.js']) {
    const url=base+file;
    map.set(url,fs.readFileSync(path.join(__dirname,'..',file||'index.html'),'utf8'));
    let handled;
    events.fetch({request:new Request(url+'?pwa=1#calendar'),respondWith:p=>handled=p});
    assert.equal(await handled,map.get(url));
  }
  events.fetch({request:new Request('https://example.test/other/'),respondWith:()=>assert.fail('unrelated scope')});
});
test('loss of storage access after launch keeps the next answer exportable',async()=>{
  const d=disk(), r=F.repository(cat,d);
  await r.update(db=>{grade(db,a,'know');});
  d.getItem=()=>{throw Error('blocked');};
  await r.update(db=>{grade(db,b,'wrong');});
  assert.equal(r.temporary,true);
  assert.equal(F.count(F.parse(r.raw,cat)),2);
  await assert.rejects(r.replace(F.blank(),2));
});
