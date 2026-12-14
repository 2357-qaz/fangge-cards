const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const F=require('../core'), cat=F.catalog(require('../bank'));
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const code=['bank.js','core.js','content.js','drafts.js','service.js','materials.js','assistant.js','workshop.js','plan.js','app.js'].map(read).join('\n');
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function page(t,{limit=2,legacy,seed,voice=false,hash=''}={}) {
  const dom=new JSDOM(read('index.html'),{runScripts:'outside-only',url:'https://example.test/cards/'+hash});
  const w=dom.window, $=selector=>w.document.querySelector(selector);
  t.after(()=>w.close());
  w.indexedDB=new (require('fake-indexeddb').IDBFactory)();
  Object.defineProperty(w,'crypto',{value:require('node:crypto').webcrypto});
  w.TextDecoder=TextDecoder;w.TextEncoder=TextEncoder;
  w.scrollTo=()=>{};
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;};
  w.matchMedia=()=>({matches:false});
  const speech=[];
  if(voice) {
    w.SpeechSynthesisUtterance=class { constructor(text){this.text=text;} };
    w.speechSynthesis={getVoices:()=>[],cancel(){},speak:u=>speech.push(u.text)};
  }
  const jobs=new Map();
  let handle=0;
  w.setTimeout=(fn,ms)=>{jobs.set(++handle,{fn,ms});return handle;};
  w.clearTimeout=id=>jobs.delete(id);
  const tick=async()=>{
    for (let i=0;i<4;i++){
      const job=Array.from(jobs).find(([,j])=>j.ms<1000);
      if(!job)break;
      jobs.delete(job[0]);job[1].fn();await flush();
    }
  };
  if(legacy)w.localStorage.setItem(F.LEGACY,JSON.stringify(legacy));
  else{
    const db=seed||F.blank();
    db.settings.limit=limit;
    w.localStorage.setItem(F.KEY,JSON.stringify(db));
  }
  w.eval(code);
  const raw=()=>w.localStorage.getItem(F.KEY), state=()=>JSON.parse(raw());
  const click=async selector=>{
    const button=typeof selector==='string'?$(selector):selector;
    assert.ok(button,String(selector));button.click();await flush();
  };
  const rate=async k=>{await click('#card');await click('[data-rate='+k+']');await tick();};
  const touch=async(x,y)=>{
    for(const [type,key,dx,dy] of [['touchstart','touches',130,150],['touchend','changedTouches',x,y]]){
      const e=new w.Event(type,{bubbles:true,cancelable:true});
      Object.defineProperty(e,key,{value:[{clientX:dx,clientY:dy}]});
      $('#card').dispatchEvent(e);
    }
    await flush();
  };
  const button=label=>[...w.document.querySelectorAll($('#panel').open?'#panelBody button':'#pageBody button')].find(b=>b.textContent===label);
  return {w,$,click,button,rate,tick,touch,raw,state,speech};
}
test('flip, double click, square review, undo, retries and free practice',async t=>{
  const {$,click,rate,tick,state,raw}=page(t);
  await click('#start');
  assert.equal($('#answer').textContent,'');
  assert.equal($('#front .word').textContent,'intervention');
  assert.ok($('[data-rate=wrong]').disabled);
  await click('#card');
  assert.match($('#answer').textContent,/干预/);
  await click('[data-rate=wrong]');await click('[data-rate=know]');await tick();
  assert.equal($('#front .word').textContent,'irrational');
  assert.equal($('#answer').textContent,'');
  assert.equal($('#answer').getAttribute('aria-hidden'),'true');
  await click('#squares .wrong');assert.match($('#panelBody').textContent,/intervention/);
  await click('[data-action=close]');await click('#undo');
  assert.equal(F.count(state()),0);assert.deepEqual(state().days,{});
  await rate('wrong');await rate('fuzzy');
  assert.match($('#round').textContent,/二刷/);
  await rate('know');
  assert.equal($('#finishTitle').textContent,'今日任务 · 2 词');
  assert.match($('#finishSub').textContent,/二刷记住 1 \/ 1/);
  await click('#endUndo');
  assert.equal(state().days[F.day()].retries,0);
  assert.ok(F.get(state(),cat.ranked[0]).pending);
  await rate('know');
  const before=raw();
  assert.ok($('#retry').hidden); // The same two cards would be offered twice.
  await click('[data-action=again]');await rate('know');await rate('know');
  assert.equal(raw(),before);
  await click('#return');
  assert.equal($('#homeTitle').textContent,'今日已完成');
  assert.ok($('#start').hidden && !$('#extra').hidden);
  assert.equal($('#missCount').textContent,'1');
  await click('[href="#errors"]');assert.match($('#pageBody').textContent,/intervention/);
  await click('.main-nav a[href="#home"]');await click('#extra');
  assert.match($('#remaining').textContent,/10 \/ 10/);
  assert.equal($('#front .word').textContent,'transformation');
});
test('cancel both swipe and stamp timers when switching decks',async t=>{
  const {$,click,rate,tick,touch,state}=page(t);
  await click('#start');await touch(32,146);
  assert.equal(F.get(state(),cat.ranked[0]).grade,'wrong');
  await click('#study [data-action=home]');
  await click('.main-nav a[href="#library"]');await click($('#books details:nth-child(3) .deck'));await tick();
  assert.equal($('#front .word').textContent,'cancel');
  await click('#card');await click('[data-rate=know]');
  await click('#study [data-action=home]');
  await click('.main-nav a[href="#home"]');await click('#start');await tick();
  assert.equal($('#front .word').textContent,'intervention');
  await rate('know');
  assert.match($('#finishSub').textContent,/二刷记住 1 \/ 1/);
  assert.equal(state().days[F.day()].fresh,2);
});
test('99 of 100 already learned gives a one-word result',async t=>{
  const seed=F.blank(),items=cat.groups.get('cet6-1').cards;
  for(const c of items.slice(1)) F.grade(seed,c,'know',F.day());
  const {$,click,rate}=page(t,{seed,hash:'#library'});
  await click('#books details:nth-child(3) .deck');
  assert.equal($('#front .word').textContent,'cancel');
  await rate('know');assert.match($('#finishTitle').textContent,/ · 1 词$/);
});
test('skip, undo skip, restore from search, change plan and inspect calendar',async t=>{
  const {$,w,click,state,button}=page(t);
  await click('#start');await click('#skipBtn');
  assert.deepEqual(state().skipped,['intervention']);
  await click('#undo');assert.deepEqual(state().skipped,[]);
  await click('#skipBtn');await click('#study [data-action=home]');
  await click('.main-nav a[href="#library"]');await click('#skippedBtn');await click('#pageBody .wordline');await click(button('恢复学习'));
  assert.equal($('#panel').open,false);assert.deepEqual(state().skipped,[]);
  await click('.main-nav a[href="#library"]');
  await click('#searchToggle');
  $('#search').value='推断';$('#search').dispatchEvent(new w.Event('input'));
  assert.match($('#books').textContent,/infer/);
  await click('.main-nav a[href="#home"]');await click('[href="#plan"]');$('#pageBody input').value='0';
  $('#pageBody select').value='advanced';await click(button('保存计划'));
  assert.equal($('#start').disabled,true);assert.equal(state().settings.filter,'advanced');
  await click('[href="#calendar"]');
  assert.equal($('.forecast').childElementCount,7);
});
test('speech, reverse and spelling prompts hide answers until requested',async t=>{
  const {$,click,speech,button}=page(t,{voice:true});
  await click('#modes button:nth-child(4)');await click('#start');
  assert.deepEqual(speech,['intervention']);assert.doesNotMatch($('#card').textContent,/intervention/);
  await click('#modeBtn');await click(button('中译英'));
  assert.match($('#front').textContent,/干预/);assert.doesNotMatch($('#card').textContent,/intervention/);
  await click('#modeBtn');await click(button('拼写'));
  $('#spellingInput').value=' Intervention ';await click('#spelling button');
  assert.match($('#answer').textContent,/拼写正确/);
});
test('one cloze for each pair, retry only mistakes, no change to progress',async t=>{
  const {$,click,button,raw}=page(t);
  const before=raw(),seen=new Set();
  await click('#deckDrill');await click('#pairsLink');
  for(let i=0;i<16;i++) {
    const c=cat.all.find(c=>c.cloze===$('.cloze').textContent);
    assert.ok(c);seen.add([c.w,c.pair].sort().join('-'));
    await click(button(i?c.w:c.pair));
    assert.match($('.cloze').textContent,new RegExp(c.w));
    await click(button(i===15?'查看结果':'下一题'));
  }
  assert.equal(seen.size,16);assert.match($('#pageBody').textContent,/15 \/ 16/);
  await click(button('重练错题'));assert.match($('#pageBody').textContent,/1 \/ 1/);
  assert.equal(raw(),before);
});
test('legacy pinned before first answer, preview backup, cancel and restore',async t=>{
  const legacy={decks:{'cet6-1':{cancel:{iv:3,seen:1,lapse:0,due:21000}}}};
  const {$,w,click,state,button}=page(t,{legacy});await flush();
  assert.deepEqual(JSON.parse(w.localStorage.getItem(F.LEGACY)),legacy);
  assert.equal(F.count(state()),1);
  await click('.main-nav a[href="#plan"]');await click('#backupBtn');await click(button('清空所有学习进度'));
  await click(button('取消'));assert.equal(F.count(state()),1);
  await click(button('清空所有学习进度'));await click(button('确认清空'));
  assert.equal(F.count(state()),0);
  assert.match($('#pageBody').textContent,/暂无学习进度可导出/);
  await click('#pageBody .backup');await click(button('确认恢复'));assert.equal(F.count(state()),1);
});
test('mode and notebook radios keep one tab stop, selection and focus without glass',async t=>{
  const {w,$,click,rate,state}=page(t);
  const choose=async (root,key,name)=>{
    const old=$(root+' [aria-checked=true]');
    old.focus();
    old.dispatchEvent(new w.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
    await flush();
    const selected=$(root+' [aria-checked=true]');
    assert.equal(selected.textContent,name);
    assert.equal(w.document.activeElement,selected);
    assert.equal($(root).querySelectorAll('[tabindex="0"]').length,1);
    assert.equal($(root).querySelectorAll('[data-glass-highlight]').length,1);
    assert.ok(selected.querySelector('[data-glass-highlight]'));
  };
  await choose('#modes','ArrowLeft','拼写');
  assert.equal(state().settings.mode,'spell');
  await choose('#modes','Home','混合');
  await choose('#modes','ArrowRight','英译中');
  await click('#start');await rate('wrong');await click('#study .back');
  await click('[href="#errors"]');
  const search=$('#pageBody input');
  search.value='inter';search.dispatchEvent(new w.Event('input'));
  await choose('#pageBody .choices','End','全部错词 1');
  assert.equal($('#pageBody input').value,'inter');
  assert.match($('#pageBody .wordline').textContent,/intervention/);
});

test('every route has a single entrance, and the old menu link opens settings',async t=>{
  const {$,w,click,raw}=page(t,{hash:'#menu'});
  assert.equal($('#featureTitle').textContent,'设置');
  assert.equal($('#tabs [aria-selected=true]').hash,'#plan');
  const before=raw();
  const routes=['home','library','calendar','plan','errors','skipped','backup'];
  const anchors=[...w.document.querySelectorAll('a[href^="#"]')];
  assert.deepEqual(anchors.map(a=>a.hash.slice(1)).sort(),routes.sort());
  for (const key of ['backup','calendar','home','errors','home','pairs','library','skipped','plan']) {
    if(key==='pairs')await click('#deckDrill');
    await click('a[href="#'+key+'"]');
    assert.equal(w.location.hash,'#'+key);
    assert.equal($('#panel').open,false);
    assert.equal($('#tabs').querySelectorAll('[aria-selected=true]').length,1);
    assert.equal($('#tabs').querySelectorAll('[data-glass-highlight]').length,1);
    if (!$('#feature').hidden) {
      assert.ok($('#pageBody').childElementCount);
      assert.equal(w.document.activeElement,$('#featureTitle'));
    }
  }
  w.history.replaceState(null,'','#calendar');
  w.dispatchEvent(new w.HashChangeEvent('hashchange'));
  assert.equal(w.document.title,'学习日历 · 方格记忆卡');
  assert.equal($('#tabs').dataset.selection,'calendar');
  assert.equal(before,raw());
});
test('tabs support arrow keys, focus and settings with glass disabled',async t=>{
  const {w,$}=page(t);
  for(const [key,target] of [['ArrowLeft','plan'],['Home','home'],['ArrowRight','library'],['End','plan']]) {
    const old=$('#tabs [aria-selected=true]');
    old.focus();
    old.dispatchEvent(new w.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
    await flush();
    assert.equal(w.document.activeElement,$('#tab-'+target));
    assert.equal($('#tabs').dataset.selection,target);
    assert.equal($('#tabs').querySelectorAll('[tabindex="0"]').length,1);
  }
  assert.equal($('#pageBody .field input').value,'2');
});
test('mixed ratings still offer a separate focused retry',async t=>{
  const {$,click,rate,raw}=page(t);
  await click('#start');await rate('fuzzy');await rate('know');
  assert.ok(!$('#retry').hidden);
  const before=raw();
  await click('#retry');
  assert.equal($('#front .word').textContent,'intervention');
  assert.match($('#remaining').textContent,/1 \/ 1/);
  await rate('know');
  assert.equal(raw(),before);
});

test('built-in and optional samples render offline with no external images or active markup',async t=>{
  const {w,$,click,state}=page(t,{hash:'#library'});
  for(const index of [0,1]){
    await click('#newDeck');
    await click(w.document.querySelectorAll('#panelBody .deck-option')[index]);
    const d=state().collections[index];assert.equal(d.cards.length,6);
    assert.equal($('#libraryDeck').textContent,d.name);
    for(const c of d.cards)for(const key of ['front','back']){
      const view=w.FanggeContent.side(c,key);
      assert.ok(!view.querySelector('.math-error'),c[key]);
      assert.ok(!view.textContent.includes('$'),c[key]);
    }
  }
  const view=w.FanggeContent.side({front:'<img src=x> ![img](https://example.test) [link](https://example.test) **定义** \\(v=x/t\\)\n\n$$\n\\frac{x}{y}\n$$'},'front');
  assert.ok(!view.querySelector('img,a,iframe,script'));
  assert.equal(view.querySelector('strong').textContent,'定义');
  assert.equal(view.querySelectorAll('.katex').length,2);
  assert.ok(w.FanggeContent.side({front:'$\\badFormula$'},'front').querySelector('.math-error'));
});
test('CSV quoting, tabs, Markdown, pasted pairs, Anki TXT, duplicates and limits',async t=>{
  const {w}=page(t);
  const {readCards,checkRows}=w.FanggeContent;
  const read=async(text,name)=>checkRows(await readCards(name&&{name,size:Buffer.byteLength(text),arrayBuffer:async()=>new TextEncoder().encode(text)},text),{cards:[{front:'A',back:'1'}]});
  const csv=await read('\uFEFF正面,背面,来源\r\n"重力,大小","答案\n第二行",教材\r\nA,1,x\r\nB,,x\r\nC,1,,extra','study.csv');
  assert.equal(csv.cards.length,1);assert.equal(csv.cards[0].back,'答案\n第二行');
  assert.equal(csv.duplicate,1);assert.deepEqual([...csv.invalid],[4,5]);
  const chapters=await read('正面,背面,来源,章节\nA,1,,重复\nB,2,第 1 页, 代数 \nC,3,,','chapters.csv');
  assert.equal(chapters.duplicate,1);
  assert.equal(chapters.cards[0].chapter,'代数');assert.equal(chapters.cards[1].chapter,undefined);
  const md=await read('## 第一题\n**概念**\n\n---\n## 第二题\n$y=x$','study.md');
  assert.equal(md.cards.length,2);assert.equal(md.cards[0].back,'**概念**');
  assert.equal((await read('f :: g\nf :: g\nbad')).duplicate,1);
  assert.equal((await read('\tB\tC\nA\t2\nD\t','a.tsv')).invalid.length,2);
  assert.equal((await read('#separator:tab\n#html:true\n题\t<b>解</b><br>思路\t其他','a.txt')).cards[0].back,'解\n思路');
  assert.throws(()=>checkRows(Array.from({length:3001},(_,i)=>['q'+i,'a']),{cards:[]}));
  await assert.rejects(readCards({name:'huge.csv',size:17*1024*1024}));
});
test('old snapshots only replace English, reset and undo keep every custom card',async t=>{
  const seed=F.blank(),d=F.createDeck(seed,'笔记',[{front:'问题',back:'答案'}]);
  F.grade(d.progress,F.deckCatalog(d).all[0],'know',F.day());
  const {w,$,click,button,state}=page(t,{seed});
  const old={...F.blank(),version:2};delete old.collections;
  F.grade(old,cat.ranked[0],'wrong',F.day());
  w.localStorage.setItem(F.PREVIOUS,JSON.stringify(old));
  await click('#tab-plan');await click('#backupBtn');await click('#pageBody .backup');await click(button('确认恢复'));
  assert.equal(F.count(state()),1);assert.deepEqual(state().collections,[d]);
  await click(button('清空所有学习进度'));await click(button('确认清空'));
  assert.equal(F.count(state().collections[0].progress),0);assert.deepEqual(state().collections[0].cards,d.cards);
  await click('#pageBody .backup');await click(button('确认恢复'));
  assert.equal(F.count(state().collections[0].progress),1);
  assert.equal($('#toast').hidden,false);
});

test('native pickers share deck names, progress and selection with no dialog or extra writes',async t=>{
  const seed=F.blank();
  const added=F.createDeck(seed,'矩阵',[{front:'列数',back:'n'}]);
  F.grade(added.progress,F.deckCatalog(added).all[0],'know',F.day());
  const {w,$,click,raw}=page(t,{seed});
  const before=raw();
  for(const id of ['#homeDeck','#libraryPicker']){
    assert.equal($(id).tagName,'SELECT');
    assert.equal($(id).options[1].textContent,'矩阵　1 / 1');
  }
  const switchTo=(id,key)=>{
    $(id).value=key;$(id).dispatchEvent(new w.Event('change'));
    assert.ok(!$('#panel').open);
    assert.equal($('#homeDeck').value,key);
    assert.equal($('#libraryPicker').value,key);
  };
  switchTo('#homeDeck',added.id);
  await click('#tab-library');
  assert.equal($('#libraryDeck').textContent,'矩阵');
  switchTo('#libraryPicker','');
  assert.equal($('#deckCount').textContent,'0 / 2889');
  assert.equal(raw(),before);
});
test('combined search scopes match deck titles and active contents and keep the query on cancel',async t=>{
  const seed=F.blank();
  F.createDeck(seed,'intervention',[{front:'力',back:'F'}]);
  const {$,w,click,raw}=page(t,{seed,hash:'#library'});
  const before=raw();
  await click('#searchToggle');
  assert.equal($('#deckBar').dataset.droplet,'apart');
  assert.equal(w.document.activeElement,$('#search'));
  $('#search').value='intervention';$('#search').dispatchEvent(new w.Event('input'));
  assert.ok($('.found-deck'));assert.ok($('#books div .wordline'));
  await click('[data-scope=cards]');
  assert.ok(!$('.found-deck'));assert.ok($('#books div .wordline'));
  await click('[data-scope=decks]');
  assert.ok($('.found-deck'));assert.ok(!$('#books div .wordline'));
  await click('#newDeck');
  assert.equal($('#panelBody input').value,'intervention');
  await click('#panel .close');
  assert.equal($('#search').value,'intervention');
  await click('.found-deck');
  assert.ok($('#search').hidden);assert.equal($('#libraryDeck').textContent,'intervention');
  assert.equal(raw(),before);
});
test('disclosures are independent and survive searches as well as navigation',async t=>{
  const {$,click,raw}=page(t,{hash:'#library'});
  const before=raw();
  await click('details:nth-child(1) summary');
  await click('details:nth-child(3) summary');
  await click('#searchToggle');await click('#searchToggle');
  await click('#tab-home');await click('#tab-library');
  assert.ok($('details:nth-child(1)').open);
  assert.ok(!$('details:nth-child(2)').open);
  assert.ok($('details:nth-child(3)').open);
  await click('details:nth-child(3) summary');
  assert.ok(!$('details:nth-child(3)').open);
  assert.equal(raw(),before);
});

test('daily deck selection chains two independent one-card sessions without mixing grades',async t=>{
  const seed=F.blank(),d=F.createDeck(seed,'线性代数',[{front:'秩',back:'极大无关组的向量个数'}]);
  const off=F.createDeck(seed,'暂停',[{front:'a',back:'b'}]);
  d.progress.settings.mode='reverse';
  const {$,w,click,state,rate}=page(t,{seed,limit:1,hash:'#plan'});
  const rows=[...w.document.querySelectorAll('.plan-row')];
  assert.equal(rows.length,3);
  assert.equal(rows[0].querySelector('.plan-check').getAttribute('aria-checked'),'true');
  await click(rows[1].querySelector('summary'));
  await click(rows[1].querySelector('.plan-check'));
  rows[1].querySelector('input').value='1';
  assert.equal(rows[1].querySelector('select'),null);
  await click('#savePlan');
  assert.equal(w.location.hash,'#home');
  assert.equal(state().revision,1);
  assert.equal(state().collections[1].progress.settings.inPlan,false);
  assert.match($('#detail').textContent,/2 组 · 今日还剩 2 张/);
  await click('#start');await rate('know');
  assert.equal($('#nextDeck').hidden,false);
  assert.match($('#nextDeck').textContent,/线性代数/);
  await click('#nextDeck');
  assert.equal($('#deckTitle').textContent,'线性代数');
  assert.match($('#front').textContent,/极大无关/);
  await rate('fuzzy');
  assert.equal($('#nextDeck').hidden,true);
  const saved=F.parse(F.portable(state()),cat);
  assert.equal(F.count(saved),1);
  assert.equal(F.count(F.active(saved,d.id)),1);
  assert.equal(F.count(F.active(saved,off.id)),0);
  assert.equal(F.active(saved,d.id).days[F.day()].fuzzy,1);
  assert.equal(saved.days[F.day()].know,1);
  await click('#endUndo');
  assert.equal(F.count(state()),1);
  assert.equal(F.count(state().collections[0].progress),0);
  await click('#study .back');await click('#tab-plan');
  assert.equal($('#pageBody [role=checkbox][aria-checked=false]').getAttribute('aria-label'),'暂停加入每日计划');
});

test('invalid quota blocks the whole save, zero keeps reviews, and other decks keep their extras',async t=>{
  const seed=F.blank(),d=F.createDeck(seed,'微积分',[{front:'a',back:'b'}]);
  F.grade(seed,cat.ranked[0],'fuzzy',F.day()-1);
  seed.days[F.day()]={...F.emptyDay(),extra:4};
  d.progress.days[F.day()]={...F.emptyDay(),extra:5};
  const {$,w,click,raw,state}=page(t,{seed,hash:'#plan'});
  const before=raw(),inputs=w.document.querySelectorAll('.plan-drum input');
  inputs[0].value='0';
  inputs[1].value='101';
  await click('#savePlan');
  assert.equal(raw(),before);assert.equal(w.location.hash,'#plan');
  assert.equal(inputs[1].closest('details').open,true);
  inputs[1].value='20';
  await click('#savePlan');
  assert.equal(state().days[F.day()].extra,0);
  assert.equal(state().collections[0].progress.days[F.day()].extra,5);
  const p=F.build(cat,state(),F.day());
  assert.equal(p.dueCount,1);assert.equal(p.fresh.length,0);
  await click('#start');assert.equal($('#front .word').textContent,cat.ranked[0].w);
});

test('editing a quota selects that deck, scroll clamps at both ends, and plans round-trip',async t=>{
  const seed=F.blank(),d=F.createDeck(seed,'公式',[{front:'E',back:'mc²'}]);
  d.progress.settings.limit=99;
  const {$,w,click,state}=page(t,{seed,hash:'#plan'});
  await click('.plan-check');
  const second=w.document.querySelectorAll('.plan-row')[1];
  await click(second.querySelector('summary'));
  const field=second.querySelector('input');
  const wheel=dy=>field.dispatchEvent(new w.WheelEvent('wheel',{deltaY:dy,bubbles:true,cancelable:true}));
  wheel(-120);wheel(-120);
  assert.equal(field.value,'100');
  assert.equal(second.querySelector('.plan-check').getAttribute('aria-checked'),'true');
  field.value='0';wheel(100);assert.equal(field.value,'0');
  wheel(-120);assert.equal(field.value,'1');
  await click('#savePlan');
  assert.equal($('#scope').textContent,'公式');
  const doc=F.parse(F.portable(state()),cat);
  assert.equal(doc.settings.inPlan,false);
  assert.deepEqual(doc.collections[0].progress.settings,{limit:1,filter:'all',mode:'mixed',inPlan:true});
  doc.settings.inPlan='yes';
  assert.throws(()=>F.parse(F.portable(doc),cat));
});

test('a conflicting plan from another window cannot be overwritten by a stale draft',async t=>{
  const {$,w,click,state}=page(t,{hash:'#plan'});
  let started=false;
  w.FanggePlan.sweep=()=>{ started=true; };
  $('#pageBody input').value='5';
  const other=state();
  other.settings.limit=9;other.revision++;
  w.localStorage.setItem(F.KEY,JSON.stringify(other));
  await click('#savePlan');
  assert.equal(state().settings.limit,9);assert.equal(w.location.hash,'#plan');
  assert.match($('#toast').textContent,/另一窗口/);
  assert.equal(started,false);
});

test('save commits once before Sweep and ignores a late reveal after leaving Settings',async t=>{
  const {$,w,click,state}=page(t,{hash:'#plan'});
  const calls=[];
  w.FanggePlan.sweep=(button,change)=>{
    calls.push({button,change,limit:state().settings.limit});
    return true;
  };
  $('#pageBody input').value='7';
  await click('#savePlan');
  await click('#savePlan');
  assert.equal(calls.length,1);
  assert.equal(calls[0].button,$('#savePlan'));
  assert.equal(calls[0].limit,7);
  assert.equal(state().revision,1);
  await click('#tab-library');
  calls[0].change();
  assert.equal(w.location.hash,'#library');
  await click('#tab-plan');
  await click('#savePlan');
  calls[1].change();calls[1].change();
  assert.equal(w.location.hash,'#home');
  assert.equal(state().revision,2);
  assert.equal($('#toast').textContent,'每日计划已保存');
});

test('a renderer failure cannot prevent a successful save',async t=>{
  const {$,w,click,state}=page(t,{hash:'#plan'});
  w.FanggePlan.sweep=()=>{throw new Error('renderer unavailable');};
  $('#pageBody input').value='8';
  await click('#savePlan');
  assert.equal(w.location.hash,'#home');
  assert.equal(state().settings.limit,8);
  assert.equal($('#toast').textContent,'每日计划已保存');
});

test('custom chapters use filtered selections, keep skipped cards out of practice and survive edits',async t=>{
  const seed=F.blank(),d=F.createDeck(seed,'线代',[
    {front:'矩阵乘法',back:'结合律'},{front:'方程',back:'矩阵'},{front:'向量组',back:'秩'}]);
  d.progress.skipped=[d.cards[1].id];d.progress.settings.mode='reverse';
  const {$,w,click,button,rate,state,raw}=page(t,{seed,hash:'#library'});
  $('#libraryPicker').value=d.id;$('#libraryPicker').dispatchEvent(new w.Event('change'));
  assert.equal($('#books .chapter-row'),null);
  await click('[data-action=newChapter]');
  $('[aria-label=章节名]').value='第一章';
  const search=$('[aria-label=筛选待移动卡片]');
  search.value='矩阵';search.dispatchEvent(new w.Event('input'));
  await click(button('全选 2 张'));await click(button('创建章节'));
  const before=raw();
  assert.deepEqual(F.chapterGroups(state().collections[0]).map(g=>g.cards.length),[2,1]);
  await click('.chapter-row summary');
  assert.equal(w.document.querySelectorAll('.chapter-row .card-line').length,2);
  await click('.chapter-play');
  assert.equal($('#front .rich').textContent.trim(),'结合律');
  assert.equal($('#round').textContent,'自由练习');
  assert.equal($('#remaining').textContent,'剩余 1 / 1');
  assert.equal($('#deckTitle').textContent,'第一章');
  await rate('know');
  assert.equal($('#finishTitle').textContent,'第一章 · 1 张');
  await click('[data-action=again]');await rate('know');await click('#return');
  assert.equal(raw(),before);
  await click('#organize');await click('.deck-option');
  $('[aria-label=章节名]').value='矩阵代数';await click(button('保存名称'));
  await click('#searchToggle');$('#search').value='矩阵代数';$('#search').dispatchEvent(new w.Event('input'));
  assert.equal(w.document.querySelectorAll('#books .card-line').length,2);
  await click('#searchToggle');await click('#organize');await click('.deck-option');
  await click(button('移除章节'));await click(button('移除章节'));
  assert.deepEqual(state().collections[0],d);
});

test('ChatGPT drafts allow corrections before one write and ignore duplicates and unchecked cards',async t=>{
  const {$,w,click,button,state,raw}=page(t,{hash:'#library'});
  await click('#newDeck');await click('.deck-option');
  const original=state().collections[0],before=raw();
  const card={front:'矩阵的秩',back:'待修改',chapter:'临时'};
  const rows=[card,card,original.cards[0],{front:'向量',back:'未选中',chapter:'另一章'}];
  await click('[data-action=aiCards]');
  const box=$('[aria-label="ChatGPT 整理结果"]');
  box.value='{"cards":';await click(button('预览卡片'));
  assert.match($('#toast').textContent,/JSON/);
  box.value=JSON.stringify({cards:rows});await click(button('预览卡片'));
  assert.equal(w.document.querySelectorAll('.draft-check:disabled').length,2);
  await click('.draft-item:last-child input');await click('.draft-open');
  $('[aria-label=背面]').value='极大无关行组的行数';$('[aria-label=章节名]').value='矩阵与向量';
  await click(button('完成'));await click(button('返回'));await click(button('预览卡片'));
  assert.match($('.draft-list').textContent,/极大无关行组/);
  assert.equal(raw(),before);
  // Correcting the first answer must not auto-select the former duplicate.
  assert.equal($('.draft-item:nth-child(2) input').checked,false);
  await click(button('加入 1 张'));
  const next=state().collections[0];
  assert.deepEqual(next.chapters,original.chapters);
  assert.equal(next.cards.length,7);
  assert.equal(next.cards.at(-1).chapterId,original.chapters[1].id);
  assert.equal(next.cards.at(-1).back,'极大无关行组的行数');
  assert.deepEqual(next.progress,original.progress);
});

async function until(fn){
  for(let i=0;i<250;i++){
    if(fn())return;
    await new Promise(resolve=>setTimeout(resolve,4));
  }
  assert.fail('Timed out waiting for '+fn);
}
test('API configuration persists outside backups, rejects raw keys, and can be revoked',async t=>{
  const {$,w,click,button,raw,state}=page(t,{hash:'#plan'});
  const before=raw(),token='temporary-user-token',url='https://example.test/v1/cards';
  w.localStorage.setItem('fangge-extraction-url',url);
  let calls=0;
  w.fetch=async()=>{calls++;};
  await click('#apiSettings');
  const address=$('[aria-label=制卡服务地址]'),code=$('[aria-label=服务访问码]');
  await until(()=>!address.disabled);
  assert.equal(address.value,url);
  code.value='sk-never-send';await click(button('保存设置'));
  assert.match($('#toast').textContent,/模型密钥/);
  code.value=token;await click(button('保存设置'));await until(()=>!$('#panel').open);
  assert.equal(code.value,'');
  assert.equal(w.localStorage.getItem('fangge-extraction-url'),null);
  assert.ok(!JSON.stringify(w.localStorage).includes(token));
  assert.ok(!F.portable(state()).includes(token));
  assert.equal(raw(),before);
  const config=await w.FanggeService.describe();
  assert.equal(config.url,url);assert.equal(await w.FanggeService.authorize(config),token);
  await assert.rejects(w.FanggeService.authorize({...config,url:'https://other.test'}),/变化/);
  await click('#apiSettings');await until(()=>!$('[aria-label=制卡服务地址]').disabled);
  assert.equal($('[aria-label=服务访问码]').value,'');
  const next=$('[aria-label=制卡服务地址]');next.value='https://other.test/v1/cards';
  next.dispatchEvent(new w.Event('input'));await click(button('保存设置'));
  assert.equal((await w.FanggeService.describe()).url,url);
  w.confirm=()=>true;await click(button('清除本机配置'));await until(()=>!$('#panel').open);
  assert.equal((await w.FanggeService.describe()).url,'');
  await assert.rejects(w.FanggeService.authorize(config),/变化/);
  assert.equal(raw(),before);assert.equal(calls,0);
});

test('API uses the saved service, preserves pending notes, and ignores delayed results on cancel',async t=>{
  const {$,w,click,button,raw}=page(t,{hash:'#library'});
  await click('#newDeck');await click('.deck-option');
  const before=raw(),calls=[],url='https://example.test/v1/cards',token='temporary-user-token';
  let finish;
  w.fetch=(address,options)=>{calls.push({address,options});return new Promise(resolve=>{finish=resolve;});};
  await click('[data-action=aiCards]');
  $('[aria-label=笔记]').value=' 复习笔记 ';
  await click('#panel [role=radio]:last-of-type');
  await until(()=>button('去设置'));
  await click(button('去设置'));await until(()=>!$('[aria-label=制卡服务地址]').disabled);
  $('[aria-label=制卡服务地址]').value=url;
  $('[aria-label=服务访问码]').value=token;
  await click(button('保存设置'));await until(()=>button('发送并预览')?.hidden===false);
  assert.equal(calls.length,0);
  await click(button('发送并预览'));await until(()=>calls.length===1);
  const sent=calls[0].options;
  assert.equal(calls[0].address,url);
  assert.deepEqual(JSON.parse(sent.body),{notes:'复习笔记',images:[]});
  assert.equal(sent.headers.Authorization,'Bearer '+token);
  assert.equal(sent.redirect,'error');assert.equal(sent.credentials,'omit');
  await click(button('取消请求'));assert.ok(sent.signal.aborted);
  const response=()=>new Response(JSON.stringify({cards:[{front:'题',back:'答'}]}));
  finish(response());await until(()=>button('发送并预览')?.disabled===false);
  assert.equal($('.draft-item'),null);assert.equal(raw(),before);
  w.fetch=async()=>new Response('',{status:401});await click(button('发送并预览'));
  await until(()=>$('#toast').textContent.includes('访问码无效'));assert.equal(raw(),before);
  w.fetch=async()=>response();await click(button('发送并预览'));await until(()=>$('.draft-item'));
  assert.equal(raw(),before);
  await click('#panel .close');$('#panel').dispatchEvent(new w.Event('close'));
  assert.equal(raw(),before);assert.ok(!JSON.stringify(w.localStorage).includes(token));
});

test('an updated deck requires another confirmation and a new duplicate check, without losing drafts',async t=>{
  const {$,w,click,button,state,raw}=page(t,{hash:'#library'});
  await click('#newDeck');await click('.deck-option');await click('[data-action=aiCards]');
  const cards=[{front:'补充',back:'答'},{front:'练习',back:'另一个',chapter:'新章节'}];
  $('[aria-label="ChatGPT 整理结果"]').value=JSON.stringify({cards});
  await click(button('预览卡片'));
  const other=state();F.addCards(other.collections[0],cards.slice(0,1));other.revision++;
  w.localStorage.setItem(F.KEY,JSON.stringify(other));
  await click(button('加入 2 张'));
  assert.equal(raw(),JSON.stringify(other));
  assert.match($('#toast').textContent,/重新确认/);
  assert.equal($('.draft-check').disabled,true);
  await click(button('加入 1 张'));
  assert.equal(state().collections[0].cards.length,8);
  assert.equal(state().collections[0].chapters.at(-1).name,'新章节');
});

test('CET-6 can add, learn, undo, skip and restore without a second deck or plan',async t=>{
  const {w,$,click,button,rate,state,raw}=page(t,{hash:'#library'});
  const before=raw();
  assert.equal($('#authorTools').hidden,false);
  assert.equal($('[data-action=manageDeck]').hidden,true);
  await click('[data-action=newCard]');await click('#panel [data-action=close]');
  assert.equal(raw(),before);
  await click('[data-action=newCard]');
  for(const [label,value] of [['正面','photosynthesis'],['背面','光合作用']]){
    const field=$('[aria-label='+label+']');
    field.value=value;field.dispatchEvent(new w.Event('input'));
  }
  await click(button('保存卡片'));
  assert.equal($('#libraryPicker').length,1);
  assert.equal($('#libraryDeck').textContent,'大学英语六级');
  assert.equal($('#deckCount').textContent,'0 / 2890');
  assert.match($('.personal-row .card-line').textContent,/photosynthesis/);
  await click('.personal-row .chapter-play');
  assert.equal($('#deckTitle').textContent,'我的补充');
  await rate('know');
  assert.equal(F.count(state()),1);
  await click('#endUndo');assert.equal(F.count(state()),0);
  await click('#skipBtn');await click('#return');
  assert.equal(F.skipped(state()).length,1);assert.deepEqual(state().skipped,[]);
  await click('#skippedBtn');await click('#pageBody .wordline');await click(button('恢复学习'));
  assert.deepEqual(F.skipped(state()),[]);
  await click('#tab-home');await click('#start');await rate('know');
  assert.equal($('#front .word').textContent,'intervention');
  await click('#study [data-action=home]');await click('#tab-plan');
  assert.equal(w.document.querySelectorAll('.plan-section .plan-row').length,1);
  assert.ok($('.plan-section #savePlan'));assert.ok($('.settings-links #apiSettings'));
  assert.match($('.plan-row select').textContent,/含我的补充/);
  const cards=F.supplement(state()).cards;
  await click('.settings-links #backupBtn');await click(button('清空所有学习进度'));await click(button('确认清空'));
  assert.equal(F.count(state()),0);assert.deepEqual(F.supplement(state()).cards,cards);
});

test('CET-6 confirms ChatGPT and table previews into searchable chapters and keeps practice ungraded',async t=>{
  const {w,$,click,button,state,raw,rate}=page(t,{hash:'#library'});
  const before=raw();
  await click('[data-action=aiCards]');
  $('[aria-label="ChatGPT 整理结果"]').value=JSON.stringify({cards:[{front:'orthogonal',back:'正交的',chapter:'数学词汇'}]});
  await click(button('预览卡片'));assert.equal(raw(),before);
  await click(button('加入 1 张'));
  await click('[data-action=importCards]');
  $('[aria-label=粘贴卡片]').value='正面,背面,来源,章节\nquasiparticle,准粒子,,物理词汇';
  await click(button('预览导入'));assert.equal(F.supplement(state()).cards.length,1);
  await click(button('导入 1 张'));
  assert.equal(w.document.querySelectorAll('.personal-row .chapter-row').length,2);
  const after=raw();
  await click('.personal-row .chapter-row .chapter-play');await rate('know');
  assert.equal(raw(),after);
  await click('#return');
  await click('#searchToggle');$('#search').value='物理词汇';$('#search').dispatchEvent(new w.Event('input'));
  assert.match($('#books').textContent,/quasiparticle/);
  assert.doesNotMatch($('#books').textContent,/orthogonal/);
  await click('#books .wordline');await click(button('编辑卡片'));
  const answer=$('[aria-label=背面]');answer.value='准粒子（物理）';answer.dispatchEvent(new w.Event('input'));
  await click(button('保存更改'));
  const last=F.supplement(state()).cards[1];
  assert.equal(last.id,F.supplement(JSON.parse(after)).cards[1].id);
  assert.equal(last.back,'准粒子（物理）');
});

test('CET-6 personal phrases support audio and masked spelling, rich prompts use recall for that card only',async t=>{
  const seed=F.blank(),d=F.personalDeck(seed,true);
  F.addCards(d,[{kind:'vocabulary',front:'set out',back:'出发。They SET OUT early.'},{front:'请写出公式',back:'$a=b$'},{kind:'vocabulary',front:'plane',back:'平面'}]);
  seed.settings.mode='listen';
  const {$,click,button,speech,tick,state}=page(t,{hash:'#library',voice:true,seed});
  await click('.personal-row .chapter-play');
  assert.deepEqual(speech,['set out']);assert.doesNotMatch($('#front').textContent,/set out/i);
  await click('#modeBtn');await click(button('拼写'));
  assert.match($('#front').textContent,/出发/);assert.doesNotMatch($('#card').textContent,/set out/i);
  $('#spellingInput').value='SET OUT';await click('#spelling button');
  assert.match($('#answer').textContent,/拼写正确/);
  await click('[data-rate=know]');await tick();
  assert.match($('#front').textContent,/请写出公式/);
  assert.equal($('#spelling').hidden,true);assert.equal(state().settings.mode,'spell');
  await click('#card');await click('[data-rate=know]');await tick();
  assert.equal($('#spelling').hidden,false);assert.match($('#front').textContent,/平面/);
});

test('the dialog blocks repeated dismissal, aborts work on exit and cleans up if motion is interrupted',async t=>{
  const {w,$,click,raw}=page(t,{hash:'#library'});
  const pane=$('#panel'),before=raw(),exits=[];
  let dismissed=0;
  pane.addEventListener('paneldismiss',()=>dismissed++);
  pane.animate=(frames,timing)=>{
    const animation={frames,timing,cancel(){this.oncancel?.();}};
    exits.push(animation);
    return animation;
  };
  await click('[data-action=aiCards]');
  const cancel=new w.Event('cancel',{cancelable:true});
  pane.dispatchEvent(cancel);
  assert.ok(cancel.defaultPrevented);
  assert.equal(dismissed,1);
  assert.ok(pane.open && pane.inert && pane.hasAttribute('data-closing'));
  pane.dispatchEvent(new w.Event('cancel',{cancelable:true}));
  assert.equal(exits.length,1);
  assert.equal(exits[0].frames.at(-1).transform,'scale(.97)');
  exits[0].cancel();
  assert.ok(!pane.open && !pane.inert && !pane.hasAttribute('data-closing'));
  await click('#newDeck');await click('#panel .close');
  exits[1].onfinish();
  assert.equal(pane.open,false);
  assert.equal(raw(),before);
  w.matchMedia=()=>({matches:true});
  await click('#newDeck');await click('#panel .close');
  assert.equal(pane.open,false);assert.equal(exits.length,2);
});

test('switching study mode waits for the modal to release focus before showing the spelling field',async t=>{
  const {$,click,button}=page(t);
  await click('#start');await click('#modeBtn');
  let exit;
  $('#panel').animate=()=>exit={cancel(){}};
  await click(button('拼写'));
  assert.ok($('#panel').inert);
  assert.ok($('#spelling').hidden);
  exit.onfinish();await flush();
  assert.equal($('#panel').open,false);
  assert.equal($('#spelling').hidden,false);
  $('#spellingInput').value='intervention';
  await click('#spelling button');
  assert.equal($('#answer .good').textContent,'拼写正确');
});

test('mixed deck switches the mode labels and drills conditions, judgments and blanks without grading',async t=>{
  const {w,$,click,raw,state,tick,speech}=page(t,{hash:'#library',voice:true});
  await click('#newDeck');await click('#panelBody .deck-option:last-child');
  const before=raw(),deck=state().collections[0];
  assert.equal(deck.chapters.length,2);
  assert.equal(deck.cards.length,8);
  assert.equal(new Set(deck.cards.map(c=>c.kind)).size,6);
  await click('#tab-home');
  assert.match($('#modes').textContent,/混合正向反向听音拼写/);
  const drill=async name=>{
    await click('#deckDrill');
    const option=[...w.document.querySelectorAll('#panelBody .deck-option')].find(o=>o.querySelector('b').textContent===name);
    await click(option);
    assert.equal($('#answer').textContent,'');
    assert.equal($('#modeBtnLabel').textContent,name);
  };
  await drill('适用条件');
  assert.ok($('#front .katex'));
  assert.match($('#front').textContent,/条件/);
  await click('#card');assert.match($('#answer').textContent,/单光子|动量的大小/);
  await click('#study .back');
  await drill('判断');
  for(let i=0;i<2;i++){
    assert.equal($('#judgment button').disabled,false);
    assert.equal($('#answer').textContent,'');
    await click('[data-verdict=正确]');
    assert.match($('#answer').textContent,/判断正确|你的判断/);
    await click('[data-rate=know]');await tick();
  }
  assert.equal($('#finish').hidden,false);
  await click('#return');
  await drill('填空');
  assert.ok($('#front').textContent.includes('＿'));
  assert.equal($('#spellingInput').getAttribute('aria-label'),'填空答案');
  await click('#study .back');
  await drill('拼写');
  assert.ok(!$('#front').textContent.includes('work function'));
  $('#spellingInput').value='Work function';await click('#spelling button');
  assert.equal($('#answer .good').textContent,'拼写正确');
  await click('[data-rate=know]');await tick();
  await click('[data-action=again]');
  assert.equal($('#spelling').hidden,false);
  assert.equal($('#modeBtnLabel').textContent,'拼写');
  assert.deepEqual(speech,[]);
  assert.equal(raw(),before);
});

test('a one-card prompt override stays on the retry and updates only the matching history',async t=>{
  const {w,$,click,button,state,tick}=page(t,{limit:1});
  await click('#start');await click('#modeBtn');await click(button('本张练填空'));
  assert.equal($('#modeBtnLabel').textContent,'填空');
  assert.doesNotMatch($('#front').textContent,/intervention/i);
  $('#spellingInput').value='false';await click('#spelling button');
  assert.match($('#answer').textContent,/你的填空/);
  await click('[data-rate=wrong]');await tick();
  assert.match($('#round').textContent,/二刷/);
  assert.equal($('#modeBtnLabel').textContent,'填空');
  $('#spellingInput').value='intervention';await click('#spelling button');
  assert.equal($('#answer .good').textContent,'填空正确');
  await click('[data-rate=know]');await tick();
  const st=F.get(state(),cat.ranked[0]);
  assert.equal(st.tasks.gap.misses,1);
  assert.equal(st.tasks.gap.seen,2);
  assert.equal(state().days[F.day()].fresh,1);
  assert.equal(state().settings.mode,'mixed');
  await click('#endUndo');
  assert.equal(F.get(state(),cat.ranked[0]).tasks.gap.seen,1);
  await click('#modeBtn');
  await click(button('拼写'));
  assert.equal($('#modeBtnLabel').textContent,'拼写');
  assert.equal(w.document.querySelector('#spellingInput').placeholder,'输入英文拼写');
});

test('mixed AI drafts remain editable and uncommitted until confirmed, typed CSV keeps all extra fields',async t=>{
  const {w,$,click,button,raw,state}=page(t,{hash:'#library'});
  await click('#newDeck');await click('.deck-option');
  const before=raw();
  await click('[data-action=aiCards]');
  assert.equal($('[aria-label=整理类型]').value,'');
  const cards=[
    {kind:'formula',front:'质量能量关系',back:'$E_0=mc^2$',chapter:'能量',detail:'待改'},
    {kind:'contrast',front:'质量等于能量。',back:'二者量纲不同。',verdict:'错误',chapter:'能量'}
  ];
  $('[aria-label="ChatGPT 整理结果"]').value=JSON.stringify({cards});
  await click(button('预览卡片'));await click('.draft-open');
  assert.equal($('[aria-label=卡片类型]').value,'formula');
  $('[aria-label=补充内容]').value='静止能量';
  $('[aria-label=挖空例句]').value='光速用【c】表示。';
  await click(button('完成'));
  assert.equal(raw(),before);
  await click(button('加入 2 张'));
  const d=state().collections[0];
  const [formula,contrast]=d.cards.slice(-2);
  assert.equal(formula.detail,'静止能量');assert.equal(contrast.verdict,'错误');
  assert.equal(formula.chapterId,contrast.chapterId);
  const {readCards,checkRows}=w.FanggeContent;
  const text='正面,背面,来源,章节,类型,补充,挖空,正误\n质量能量关系,$E_0=mc^2$,,能量,公式,静止能量,光速用【c】表示。,\n质量等于能量。,二者量纲不同。,,能量,辨析,,,错误';
  const result=checkRows(await readCards({name:'types.csv',size:Buffer.byteLength(text),arrayBuffer:async()=>new TextEncoder().encode(text)}),{cards:[]});
  assert.equal(result.invalid.length,0);
  assert.equal(result.cards[0].gap,formula.gap);
  assert.equal(result.cards[0].detail,formula.detail);
  assert.equal(result.cards[1].verdict,contrast.verdict);
  assert.equal(result.cards[1].kind,'contrast');
});
