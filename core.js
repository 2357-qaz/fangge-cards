/* Scheduling and portable progress. A revision of a card only has one graded
   first pass per local calendar day. A failed first pass owns a single retry. */
(function (root) {
  'use strict';
  const DAY = 86400000;
  const APP = 'fangge-cards';
  const KEY = APP + '-v4';
  const V3 = APP + '-v3';
  const PREVIOUS = APP + '-v2';
  const LEGACY = APP + '-v1';
  const DAILY = KEY + '-daily';
  const SAFETY = KEY + '-safety';
  const MODES = ['mixed','read','reverse','listen','spell'];
  const KINDS = Object.freeze({qa:'问答',vocabulary:'词汇',concept:'概念',formula:'公式',cloze:'填空',contrast:'辨析'});
  const TASKS = Object.freeze({read:'正向',reverse:'反向',listen:'听音',spell:'拼写',gap:'填空',judge:'判断',condition:'适用条件'});
  const FILTERS = ['all', 'advanced', 'core', 'original'];
  const GRADES = ['wrong', 'fuzzy', 'know'];
  const defaults = () => ({ limit: 20, filter: 'all', mode: 'mixed' });
  const uid = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  const day = (date = new Date()) => Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY);
  const dateOf = n => new Date(n * DAY + 12 * 3600000);
  const clone = x => JSON.parse(JSON.stringify(x));
  const plain = o => !!o && typeof o === 'object' && !Array.isArray(o);
  const int = (v, max = 1e7) => Number.isSafeInteger(v) && v >= 0 && v <= max;
  const emptyDay = () => ({ fresh: 0, wrong: 0, fuzzy: 0, know: 0, extra: 0, retries: 0 });
  const total = d => d.know + d.fuzzy + d.wrong;
  const emptyProgress = () => ({settings:defaults(), decks:{}, days:{}, skipped:[]});
  const blank = () => ({app:APP, version:4, epoch:uid(), revision:0,
    ...emptyProgress(), collections:[], updated:0});
  const idOf = c => c.id ?? c.w;
  const newId = prefix => prefix+'-'+(root.crypto?.randomUUID?.() || uid());
  const hasData = doc => !!(count(doc) || doc.skipped.length || doc.collections.length);
  const collection = (doc,id) => doc.collections.find(d=>d.id===id);
  // The bundled dictionary stays immutable. Personal cards use the same
  // schema and learning engine as cards in every other collection.
  const SUPPLEMENT='d-cet6-personal';
  const supplement=doc=>doc.collections?.find(d=>d.id===SUPPLEMENT);
  function personalDeck(doc,create=false) {
    const saved=supplement(doc);
    if(saved)return saved;
    const base='六级 · 我的补充';
    let name=base,n=1;
    while(doc.collections.some(d=>d.name===name))name=base+' '+(++n);
    const deck={id:SUPPLEMENT,name,cards:[],progress:emptyProgress()};
    if(create)doc.collections.push(deck);
    return deck;
  }
  function cetCatalog(bank,doc) {
    const deck=supplement(doc);
    if(!deck?.cards.length)return bank;
    const cards=deck.cards.map(c=>studyCard(c,SUPPLEMENT,'personal'));
    const byWord=new Map(bank.byWord),groups=new Map(bank.groups);
    for(const c of cards)byWord.set(c.id,c);
    groups.set(SUPPLEMENT,{id:SUPPLEMENT,name:'我的补充',cards});
    // Preserve the original order of both sources and let neither starve.
    const ranked=[];
    for(let i=0;i<Math.max(cards.length,bank.ranked.length);i++){
      if(cards[i])ranked.push(cards[i]);
      if(bank.ranked[i])ranked.push(bank.ranked[i]);
    }
    return {byWord,groups,ranked,all:bank.all.concat(cards)};
  }
  // Scheduling shares one quota. Card histories and skips are owned by
  // their source so identical prompts can be edited and graded separately.
  function cardProgress(db,c) {
    if(c.deckId!==SUPPLEMENT || !db.collections)return db;
    const deck=supplement(db);
    check(deck,'补充卡片已变更，请重新打开');
    return deck.progress;
  }
  function skipped(db) {
    const extra=supplement(db)?.progress.skipped;
    return extra?.length?db.skipped.concat(extra):db.skipped;
  }
  function dayStats(db,today) {
    const stats=db.days[today]||emptyDay();
    const more=supplement(db)?.progress.days[today];
    if(!more)return stats;
    const sum={...stats};
    for(const k of ['fresh','retries',...GRADES])sum[k]+=more[k];
    return sum;
  }
  const active = (doc,id) => {
    if (!id) return doc;
    const deck=collection(doc,id);
    check(deck,'卡组已被移除，请切换卡组');
    return deck.progress;
  };
  function deckCatalog(deck) {
    const all=deck.cards.map(c=>studyCard(c,deck.id));
    return {all,ranked:all,byWord:new Map(all.map(c=>[c.id,c])),
      groups:new Map([[deck.id,{id:deck.id,name:deck.name,cards:all}]])};
  }
  // Chapters organize cards, never own their history. Grades stay keyed
  // by the parent deck and the original card ID, even after a move.
  function chapterName(value) {
    check(typeof value==='string' && value.trim() && value.trim().length<=48 &&
      !/[\r\n\0]/.test(value),'章节名需为 1–48 字');
    const name=value.trim();
    check(name!=='未分章','请换一个章节名');
    return name;
  }
  function setChapter(deck,raw,id) {
    const name=chapterName(raw);
    const list=deck.chapters ||= [];
    check(!list.some(x=>x.name===name && x.id!==id),'已有同名章节');
    if (!id) {
      id=newId('h');
      list.push({id,name});
    } else {
      const chapter=list.find(x=>x.id===id);
      check(chapter,'章节已移除');
      chapter.name=name;
    }
    return id;
  }
  function removeChapter(deck,id) {
    check(deck.chapters?.some(x=>x.id===id),'章节已移除');
    deck.chapters=deck.chapters.filter(x=>x.id!==id);
    if (!deck.chapters.length) delete deck.chapters;
    for (const card of deck.cards) if(card.chapterId===id) delete card.chapterId;
  }
  function moveCards(deck,ids,chapterId) {
    check(chapterId==='' || deck.chapters?.some(x=>x.id===chapterId),'找不到目标章节');
    const selected=new Set(ids);
    const cards=deck.cards.filter(c=>selected.has(c.id));
    check(selected.size && cards.length===selected.size,'卡片已变化，请重新选择');
    for (const c of cards) {
      if (chapterId) c.chapterId=chapterId;
      else delete c.chapterId;
    }
  }
  function chapterGroups(deck,cards=deck.cards) {
    const groups=new Map((deck.chapters||[]).map(ch=>[ch.id,{...ch,cards:[]}]));
    for (const card of cards) {
      const id=card.chapterId || '';
      if (!id && !groups.has('')) groups.set('',{id:'',name:'未分章',cards:[]});
      check(groups.has(id),'卡片的章节无效');
      groups.get(id).cards.push(card);
    }
    return [...groups.values()];
  }
  // A single fact can be asked several ways without multiplying its quota.
  // The authored record contains no generated questions or study history.
  const wordHead=value=>/^[A-Za-z][A-Za-z0-9 '.’–-]{0,119}$/.test(value);
  function studyCard(c,deckId,series) {
    const item={...c,deckId,series};
    if(c.kind==='vocabulary'){item.w=c.front;item.m=c.back;}
    return item;
  }
  function maskWord(text,word) {
    const phrase=word.replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/ +/g,'\\s+');
    return text.replace(new RegExp('\\b'+phrase+'(?![a-z0-9])','gi'),'＿＿＿');
  }
  // Keep markup outside the hidden term. Render only the masked sentence
  // until the answer is requested, including for examples from the bank.
  function gapFor(c) {
    if(c.kind==='cloze')return {prompt:c.front.replace(/_{3,}/g,'＿＿＿'),answer:c.back};
    if(c.gap) {
      const match=c.gap.match(/【([^【】]+)】/);
      if(match)return {prompt:c.gap.replace(match[0],'＿＿＿'),answer:match[1].trim()};
    }
    if(c.kind==='vocabulary') {
      if(c.cloze)return {prompt:c.cloze.replace(/_{3,}/g,'＿＿＿'),answer:c.front};
      const example=c.detail || c.ex || c.phrase;
      if(example) {
        const prompt=maskWord(example,c.front);
        if(prompt!==example)return {prompt,answer:c.front};
      }
    }
  }
  function prompts(c) {
    if(c.kind==='cloze')return ['gap'];
    const modes=c.kind==='contrast'?['judge']:['read','reverse'];
    if(c.kind==='vocabulary')modes.push('listen','spell');
    if(c.kind==='formula' && c.detail)modes.push('condition');
    if(gapFor(c))modes.push('gap');
    return modes;
  }
  function pickPrompt(c,mode,st) {
    const options=prompts(c);
    if(mode!=='mixed')return options.includes(mode)?mode:options[0];
    // Audio is always opt-in. Keep a failed prompt for the retry, then
    // sample other angles before revisiting the weakest and oldest.
    if(st && st.grade!=='know' && st.lastTask!=='listen' && options.includes(st.lastTask))return st.lastTask;
    const allowed=options.filter(k=>k!=='listen');
    const history=st?.tasks || {};
    const urgent=allowed.find(k=>history[k]?.grade==='wrong');
    if(urgent)return urgent;
    const unseen=allowed.find(k=>!history[k]);
    if(unseen)return unseen;
    const priority=k=>{
      const row=history[k];
      return (row.grade==='fuzzy'?1:0)+row.misses/row.seen+(st.lastTask===k?-2:0);
    };
    return allowed.sort((a,b)=>priority(b)-priority(a)||history[a].last-history[b].last)[0];
  }
  function cardKey(c) {
    return JSON.stringify([c.kind||'qa',c.front,c.back,c.verdict||'']);
  }
  function cardFields(input) {
    const kind=input.kind===undefined?'qa':input.kind;
    check(typeof kind==='string' && Object.hasOwn(KINDS,kind),'卡片类型无效');
    const fields={kind};
    for(const key of ['front','back','source']) {
      const value=input[key] ?? '';
      check(typeof value==='string' && value.length<=(key==='source'?500:12000),'每面最多 12000 字，来源最多 500 字');
      fields[key]=value.trim();
    }
    for(const key of ['frontImage','backImage']) {
      if (!input[key]) continue;
      check(typeof input[key]==='string' && input[key].length<=300000 &&
        /^data:image\/jpeg;base64,[a-zA-Z0-9+\/=]+$/.test(input[key]),'卡片图片无效或过大');
      fields[key]=input[key];
    }
    check((fields.front || fields.frontImage) && (fields.back || fields.backImage),'请填写正面和背面');
    if(kind==='vocabulary')check(wordHead(fields.front),'词汇正面请填写英文单词或短语');
    if(kind==='cloze') {
      check((fields.front.match(/_{3,}/g)||[]).length===1 && fields.back,'用 ___ 标记一处空格，并填写答案');
    }
    if(kind==='contrast'){
      check(['正确','错误'].includes(input.verdict) && fields.back,'请选出正误并填写辨析依据');
      fields.verdict=input.verdict;
    }
    for(const key of ['detail','gap']){
      if(input[key]===undefined || input[key]==='')continue;
      check(typeof input[key]==='string' && input[key].length<=2000,'补充内容每项最多 2000 字');
      const text=input[key].trim();
      if(text)fields[key]=text;
    }
    if(fields.gap) {
      const match=fields.gap.match(/^[^【】]*【([^【】]+)】[^【】]*$/);
      check(kind!=='cloze' && match && match[1].trim() && fields.gap.replace(/【[^】]*】/,'').trim(),'请在完整例句中用【】标记一处答案');
    }
    if ('chapterId' in input) {
      check(typeof input.chapterId==='string' && /^h-[a-z0-9-]{5,80}$/.test(input.chapterId),'卡片的章节编号无效');
      fields.chapterId=input.chapterId;
    }
    return fields;
  }
  function deckName(doc,name,id) {
    check(typeof name==='string' && name.trim() && name.trim().length<=48,'卡组名需为 1–48 字');
    name=name.trim();
    check(name!=='大学英语六级' && !doc.collections.some(x=>x.id!==id && x.name===name),'已有同名卡组');
    return name;
  }
  function createDeck(doc,name,cards=[]) {
    const deck={id:newId('d'),name:deckName(doc,name),cards:[],progress:emptyProgress()};
    addCards(deck,cards);
    doc.collections.push(deck);
    return deck;
  }
  function addCards(deck,cards) {
    const batch=cards.map(input=>({id:newId('c'),...cardFields(input)}));
    const chapters=new Set(deck.chapters?.map(x=>x.id));
    check(batch.every(c=>!c.chapterId || chapters.has(c.chapterId)),'卡片的章节无效');
    deck.cards.push(...batch);
  }
  // Resolve chapter names from a preview only at commit. A discarded
  // preview (including invalid or duplicate rows) creates no chapters.
  function addRows(deck,rows) {
    const chapters=(deck.chapters||[]).slice();
    const known=new Map(chapters.map(ch=>[ch.name,ch.id]));
    const cards=rows.map(({chapter,...fields})=>{
      if (!chapter) return fields;
      const name=chapterName(chapter);
      if (!known.has(name)) {
        const id=newId('h');
        known.set(name,id);
        chapters.push({id,name});
      }
      return {...fields,chapterId:known.get(name)};
    });
    addCards({cards:deck.cards,chapters},cards);
    if (chapters.length) deck.chapters=chapters;
  }
  function checkCard(deck,card) {
    const stored=deck?.cards.find(c=>c.id===card.id);
    check(stored && ['kind','front','back','source','detail','gap','verdict','frontImage','backImage','chapterId'].every(k=>stored[k]===card[k]),
      '卡片已在其他页面更改，请重新打开');
  }
  function removeCard(deck,id) {
    const at=deck.cards.findIndex(c=>c.id===id);
    check(at>=0,'卡片已移除');
    deck.cards.splice(at,1);
    const progress=deck.progress;
    progress.skipped=progress.skipped.filter(k=>k!==id);
    set(progress,{id,deckId:deck.id},null);
  }
  function check(test, msg = '备份格式有误，未修改本机记录') {
    if (!test) throw new Error(msg);
  }
  function catalog(data) {
    const byWord = new Map(), groups = new Map(), all = [];
    const core = new Set(data.core);
    for (const d of data.decks) {
      check(!groups.has(d.id));
      groups.set(d.id, d);
      for (const c of d.cards) {
        check(!byWord.has(c.w));
        c.kind='vocabulary'; c.front=c.w; c.back=c.m;
        c.deckId = d.id;
        c.series = d.id.startsWith('cet6-advanced-') ? 'advanced' :
          d.id.startsWith('cet6-core-') ? 'core' : 'original';
        c.core = core.has(c.w.toLowerCase());
        byWord.set(c.w, c);
        all.push(c);
      }
    }
    const order = new Map([...data.adv, ...data.core].map((w, i) => [w, i]));
    const priority = c => order.get(c.w.toLowerCase()) ?? Infinity;
    const ranked = all.slice().sort((a, b) => priority(a) - priority(b));
    return { all, ranked, groups, byWord };
  }
  const get = (db, c) => cardProgress(db,c).decks[c.deckId]?.[idOf(c)];
  const count = db => Object.values(db.decks).reduce((sum, d) => sum + Object.keys(d).length,
    Object.keys(supplement(db)?.progress.decks[SUPPLEMENT]||{}).length);
  function set(db, c, value) {
    if (value) (db.decks[c.deckId] ||= {})[idOf(c)] = value;
    else if (db.decks[c.deckId]) delete db.decks[c.deckId][idOf(c)];
  }
  function validSettings(s) {
    return plain(s) && int(s.limit, 100) && FILTERS.includes(s.filter) && MODES.includes(s.mode);
  }
  function parse(raw, cat, { legacy = false, internal = false, now = new Date() } = {}) {
    let src;
    try { src = JSON.parse(raw); } catch { throw new Error('无法识别此文件，请选择方格记忆卡导出的 JSON'); }
    check(plain(src));
    if (legacy) {
      if (!('decks' in src) && !Object.keys(src).length) return blank();
      check(!src.app || src.app === APP);
    } else check(src.app === APP && [1,2,3,4].includes(src.version), '应用或版本不匹配，未覆盖本机进度');
    const db=blank();
    const v1=legacy || src.version===1;
    loadProgress(db,src,cat,v1,now);
    if (src.version>=3 && !legacy) {
      check(Array.isArray(src.collections));
      const ids=new Set();
      for (const item of src.collections) {
        check(plain(item) && typeof item.id==='string' && /^d-[a-z0-9-]{5,80}$/.test(item.id) && !ids.has(item.id) && Array.isArray(item.cards));
        ids.add(item.id);
        const deck={id:item.id,name:deckName(db,item.name),progress:emptyProgress(),cards:[]};
        const chapters=new Set(),names=new Set();
        if ('chapters' in item) {
          check(Array.isArray(item.chapters));
          deck.chapters=item.chapters.map(ch=>{
            check(plain(ch) && typeof ch.id==='string' && /^h-[a-z0-9-]{5,80}$/.test(ch.id));
            const name=chapterName(ch.name);
            check(!chapters.has(ch.id) && !names.has(name),'章节编号或名称重复');
            chapters.add(ch.id);names.add(name);
            return {id:ch.id,name};
          });
        }
        for(const card of item.cards) {
          check(plain(card) && typeof card.id==='string' && /^c-[a-z0-9-]{5,80}$/.test(card.id) && !ids.has(card.id),'卡片编号无效或重复');
          ids.add(card.id);
          // Infer the old supplement convention only at the import boundary.
          if(src.version===3 && !card.kind && deck.id===SUPPLEMENT && !card.frontImage && wordHead(card.front||''))card.kind='vocabulary';
          const fields=cardFields(card);
          check(!fields.chapterId || chapters.has(fields.chapterId),'卡片的章节无效');
          deck.cards.push({id:card.id,...fields});
        }
        loadProgress(deck.progress,item.progress,deckCatalog(deck),false,now);
        check(deck.progress.settings.filter==='all');
        db.collections.push(deck);
      }
    }
    if (int(src.updated,8640000000000000)) db.updated=src.updated;
    if (internal && !v1) {
      check(typeof src.epoch==='string' && int(src.revision,Number.MAX_SAFE_INTEGER) && int(src.updated,Number.MAX_SAFE_INTEGER));
      db.epoch=src.epoch; db.revision=src.revision;
    }
    if (!internal) check(hasData(db),'没有匹配的学习记录，未覆盖本机进度');
    return db;
  }
  function loadProgress(db,src,cat,v1,now) {
    check(plain(src) && plain(src.decks));
    // An old date is an absolute UTC day. Translate its boundary once on migration.
    const shift = day(now) - Math.floor(now.getTime() / DAY);
    for (const [id, rows] of Object.entries(src.decks)) {
      check(cat.groups.has(id) && plain(rows), '存在不匹配的分组，已取消导入');
      for (const [w, v] of Object.entries(rows)) {
        const c = cat.byWord.get(w);
        check(c && c.deckId === id, '词条与分组不匹配，未覆盖本机进度');
        check(plain(v) && int(v.seen) && v.seen > 0 && int(v.lapse, v.seen) &&
          int(v.iv, 99999999) && int(v.due, 99999999));
        const st = { seen: v.seen, lapse: v.lapse, iv: v.iv, due: v.due + (v1 ? shift : 0),
          misses: v.lapse, lastMiss: 0, last: 0, first: 0, grade: '', streak: 0, pending: false };
        if (!v1) {
          check(int(v.misses, v.seen) && v.misses >= v.lapse && int(v.lastMiss) &&
            int(v.last) && int(v.first) && int(v.streak, v.seen) &&
            [...GRADES, ''].includes(v.grade) && typeof v.pending === 'boolean');
          for (const k of ['misses', 'lastMiss', 'last', 'first', 'grade', 'streak', 'pending']) st[k] = v[k];
        }
        if(!v1 && v.tasks!==undefined){
          check(plain(v.tasks) && typeof v.lastTask==='string' && Object.hasOwn(v.tasks,v.lastTask));
          st.tasks={};st.lastTask=v.lastTask;
          let attempts=0;
          for(const [task,row] of Object.entries(v.tasks)){
            check(Object.hasOwn(TASKS,task) && plain(row) && int(row.seen,v.seen) && row.seen>0 &&
              int(row.misses,row.seen) && GRADES.includes(row.grade) && int(row.last,v.last));
            attempts+=row.seen;
            st.tasks[task]={seen:row.seen,misses:row.misses,grade:row.grade,last:row.last};
          }
          check(attempts<=v.seen);
        }
        set(db, c, st);
      }
    }
    if (!v1) {
      check(validSettings(src.settings) && plain(src.days) && Array.isArray(src.skipped));
      const { mode, limit, filter } = src.settings;
      db.settings = { mode, limit, filter };
      // Older files have no combined plan. Leave their per-deck settings intact.
      if ('inPlan' in src.settings) {
        check(typeof src.settings.inPlan==='boolean');
        db.settings.inPlan=src.settings.inPlan;
      }
      for (const [k, row] of Object.entries(src.days)) {
        check(/^\d{1,7}$/.test(k) && plain(row));
        const stats = emptyDay();
        for (const f of Object.keys(stats)) {
          check(int(row[f], cat.groups.size===1 ? 1000000 : cat.all.length + 100));
          stats[f] = row[f];
        }
        check(stats.fresh <= total(stats));
        db.days[k] = stats;
      }
      check(src.skipped.every(w => cat.byWord.has(w)));
      db.skipped = [...new Set(src.skipped)];
    }
  }
  function build(cat, db, today, deckId = null) {
    const stats = dayStats(db,today);
    const box = [], due = [], retry = [], pool = [], skip = new Set(skipped(db));
    const { filter, limit } = db.settings;
    for (const c of deckId ? cat.groups.get(deckId).cards : cat.ranked) {
      if (skip.has(idOf(c))) continue;
      const st = get(db, c);
      if (!st) {
        if (deckId || filter === 'all' || (filter === 'core' ? c.core : filter === c.series)) pool.push(c);
      } else if (st.last === today && st.pending) retry.push(c);
      else if (st.due <= today && st.last !== today) (st.lapse ? box : due).push(c);
    }
    const oldest = (a,b) => get(db,a).due - get(db,b).due || get(db,b).lapse - get(db,a).lapse;
    box.sort(oldest);
    due.sort(oldest);
    const target = limit + stats.extra;
    const fresh = deckId ? pool : pool.slice(0, Math.max(0, target - stats.fresh));
    const wrong = deckId ? box : box.slice(0, 10);
    const queue = [...retry, ...wrong, ...due, ...fresh];
    return { queue, retry, wrong, due, fresh, target, stats, left: pool.length,
      wrongCount: box.length, dueCount: retry.length + box.length + due.length };
  }
  // Practice sessions never call this function. A hesitant answer shortens a
  // long interval. Only a spaced, confident recall earns an increase.
  function grade(db, c, k, today, task) {
    task=task || pickPrompt(c,db.settings.mode,get(db,c));
    check(prompts(c).includes(task),'提问方式不适用于此卡片');
    db=cardProgress(db,c);
    check(GRADES.includes(k));
    const prev = get(db, c);
    const retry = !!prev && prev.last === today && prev.pending;
    check(!prev || retry || (prev.last !== today && prev.due <= today), '这张卡已评过，已保留原进度');
    const st = prev ? { ...prev } : { iv: 0, seen: 0, lapse: 0, misses: 0,
      streak: 0, lastMiss: 0, first: today };
    const d = db.days[today] ||= emptyDay();
    if (retry) d.retries++;
    else {
      d[k]++;
      if (!prev) d.fresh++;
    }
    st.last = today;
    const prior=prev?.tasks?.[task];
    st.tasks={...prev?.tasks,[task]:{seen:(prior?.seen||0)+1,misses:(prior?.misses||0)+(k==='wrong'?1:0),grade:k,last:today}};
    st.lastTask=task;
    st.seen++;
    st.grade = k;
    st.pending = k === 'wrong' && !retry;
    if (k === 'wrong') {
      st.misses++;
      st.lapse++;
      st.lastMiss = today;
      st.iv = retry ? 1 : 0;
      st.streak = 0;
    } else if (k === 'fuzzy') {
      st.iv = retry ? 1 : Math.min(7, Math.max(1, Math.round(st.iv * 0.55)));
      st.streak = 0;
    } else {
      const factor = 2.15 + Math.min(st.streak, 3) * 0.1 - Math.min(st.lapse, 4) * 0.2;
      st.iv = !prev ? 3 : retry ? 2 : Math.min(180, Math.max(2, Math.ceil(st.iv * factor)));
      st.lapse = 0;
      st.streak = retry ? 0 : st.streak + 1;
    }
    st.due = today + st.iv;
    set(db, c, st);
    return { st, retry, fresh: !prev };
  }
  function undoGrade(db, c, record) {
    db=cardProgress(db,c);
    const { before, after, today, retry, k } = record;
    check(same(get(db, c), after), '这张卡已在别处更新，不能撤销');
    const d = db.days[today];
    check(d && (retry ? d.retries : d[k]) > 0);
    if (retry) d.retries--;
    else {
      d[k]--;
      if (!before) d.fresh--;
    }
    if (!total(d) && !d.extra && !d.retries) delete db.days[today];
    set(db, c, before);
  }
  const same = (a,b) => a===b || (plain(a) && plain(b) && Object.keys(a).length===Object.keys(b).length &&
    Object.keys(a).every(k=>Object.hasOwn(b,k) && same(a[k],b[k])));
  const portable = db => JSON.stringify({ ...db, exportedAt: new Date().toISOString() }, null, 2);
  function repository(cat, disk, locks, notify = () => {}) {
    let current, saved, temporary = false, invalid = false, badSource, prior;
    const fail = () => { temporary = true; notify('进度仅在本页，离开前请导出备份'); };
    try {
      saved = disk.getItem(KEY);
      prior = saved == null ? (disk.getItem(V3) ?? disk.getItem(PREVIOUS)) : null;
      const old = saved == null && prior == null ? disk.getItem(LEGACY) : null;
      badSource = saved ?? prior ?? old;
      current = badSource != null ? parse(badSource,cat,{internal:true,legacy:old!=null}) : blank();
      if (saved == null && prior == null) current.epoch = 'initial';
    } catch {
      current = blank();
      if (badSource != null) {
        invalid = true;
        notify('原存档异常，已保护原文件。请先备份再恢复');
      } else fail();
    }
    function refresh() {
      if (temporary || invalid) return false;
      let raw;
      try { raw=disk.getItem(KEY); }
      catch { fail(); return false; }
      if (raw === saved) return false;
      check(raw != null, '本机进度已清除，请刷新页面');
      current = parse(raw, cat, { internal: true });
      saved = raw;
      return true;
    }
    // Serialize read-modify-write across installed windows and tabs. In
    // browsers without Web Locks the mutation still starts with a fresh read.
    const locked = fn => locks?.request ? locks.request(KEY, fn) : Promise.resolve().then(fn);
    function update(change, { replace = false, durable = false, expected = current.revision, epoch = current.epoch } = {}) {
      return locked(() => {
        check(!invalid || replace, '请先恢复备份，以免覆盖原存档');
        const changed = refresh();
        if (replace || durable) check(!temporary, '浏览器无法保存，未覆盖当前进度');
        if (replace || durable) check(!changed && expected === current.revision, '存档已更新，请重新预览');
        if (epoch !== current.epoch)
          throw new Error('存档已更换，请返回卡组再试');
        const draft = clone(current);
        const next = change(draft) || draft;
        next.revision = current.revision + 1;
        next.updated = Date.now();
        if (replace) next.epoch = uid();
        const raw = JSON.stringify(next);
        if (!temporary) {
          const previous = invalid ? badSource : (saved ?? JSON.stringify(current));
          try {
            if (replace) {
              check(disk.getItem(KEY) === saved, '原存档已变化，请重新打开页面');
              if (invalid || hasData(current)) {
                disk.setItem(SAFETY, previous);
                check(disk.getItem(SAFETY) === previous);
              }
            } else if (saved!=null && hasData(current) && (!current.updated || day(new Date(current.updated)) !== day())) {
              try { disk.setItem(DAILY, previous); }
              catch { notify('自动备份失败，建议手动导出'); }
            }
            disk.setItem(KEY, raw);
            check(disk.getItem(KEY) === raw);
            saved = raw;
            invalid = false;
          } catch {
            if (replace) throw new Error('无法安全备份或保存，已取消替换');
            if (durable) throw new Error('浏览器空间不足，未保存。请先导出备份，或缩小图片和导入批次');
            fail();
          }
        }
        current = next;
        return current;
      });
    }
    return { get data() { return current; }, get needsMigration() { return saved==null && !invalid && !temporary && (prior!=null || count(current)>0); },
      get temporary() { return temporary; },
      get invalid() { return invalid; }, get raw() { return invalid ? badSource : portable(current); },
      refresh, update, backup: k => disk?.getItem(k),
      replace: (db, expected) => update(() => clone(db), { replace: true, expected }) };
  }
  const api = { V3,KINDS,TASKS,prompts,pickPrompt,gapFor,maskWord,cardKey,wordHead,SUPPLEMENT,supplement,personalDeck,cetCatalog,cardProgress,skipped,dayStats,
    chapterName,setChapter,removeChapter,moveCards,chapterGroups,addRows,
    PREVIOUS,idOf,deckCatalog,active,collection,cardFields,checkCard,createDeck,addCards,removeCard,deckName,emptyProgress,hasData,day, dateOf, catalog, blank, parse, count, emptyDay, build, grade, get,
    undoGrade, repository, same, total, portable, MODES, KEY, DAILY, SAFETY, LEGACY, GRADES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Fangge = api;
})(globalThis);
