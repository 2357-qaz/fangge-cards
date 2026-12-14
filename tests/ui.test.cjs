const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const F=require('../core'), cat=F.catalog(require('../bank'));
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const code=['bank.js','core.js','app.js'].map(read).join('\n');
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function page(t,{limit=2,legacy,seed,voice=false,hash=''}={}) {
  const dom=new JSDOM(read('index.html'),{runScripts:'outside-only',url:'https://example.test/cards/'+hash});
  const w=dom.window, $=selector=>w.document.querySelector(selector);
  t.after(()=>w.close());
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
  await click('#modes button:nth-child(3)');await click('#start');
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
  await click('.tools a[href="#pairs"]');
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
  await click('.main-nav a[href="#plan"]');await click('#backupBtn');await click(button('清空当前进度'));
  await click(button('取消'));assert.equal(F.count(state()),1);
  await click(button('清空当前进度'));await click(button('确认清空'));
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
  await choose('#modes','Home','英译中');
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
  assert.equal($('#featureTitle').textContent,'每日计划');
  assert.equal($('#tabs [aria-selected=true]').hash,'#plan');
  const before=raw();
  const routes=['home','library','calendar','plan','errors','pairs','skipped','backup'];
  const anchors=[...w.document.querySelectorAll('a[href^="#"]')];
  assert.deepEqual(anchors.map(a=>a.hash.slice(1)).sort(),routes.sort());
  for (const key of ['backup','calendar','home','errors','home','pairs','library','skipped','plan']) {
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
