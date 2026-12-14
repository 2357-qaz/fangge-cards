(() => {
  'use strict';
  const F=window.Fangge, english=F.catalog(FANGGE_BANK), idOf=F.idOf;
  const content=window.FanggeContent;
  const $ = id => document.getElementById(id);
  const actions = {};
  const names = {...F.TASKS,mixed:'智能混合'};
  const vocabNames={...names,read:'英译中',reverse:'中译英'};
  const taskName=(c,k)=>(c.kind==='vocabulary'?vocabNames:names)[k];
  const generalLabels={skipped:'已跳过',wrong:'没想起',fuzzy:'模糊',know:'记得'};
  const gradeLabel=k=>(isCustom()?generalLabels:labels)[k];
  const filters = {all:'全部词库 · 进阶优先', advanced:'只学进阶词', core:'只学真题核心词', original:'只学原六级词库'};
  const labels = {skipped:'已跳过', wrong:'不认识', fuzzy:'眼熟', know:'认识'};
  const reduce = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  // A rate of .8 takes 1.25 times as long. Share it with the lens spring.
  const slideSpeed = Number(document.body.dataset.slideSpeed) || 1;
  const slideMs = ms => ms / slideSpeed;
  const dateText = day => {
    const d = F.dateOf(day);
    return (d.getUTCMonth()+1)+' 月 '+d.getUTCDate()+' 日';
  };
  let disk;
  try { disk = window.localStorage; } catch {}
  function warning(msg) {
    $('warning').hidden = !msg;
    $('warning').querySelector('span').textContent = msg;
  }
  const db = F.repository(english, disk, navigator.locks, warning);
  const selectionKey='fangge-active-deck-v4';
  let activeId='',cat=english;
  const isCustom=()=>!!activeId;
  const emptyPersonal=F.personalDeck({collections:[]});
  const selected=()=>isCustom()?F.collection(db.data,activeId):F.supplement(db.data)||emptyPersonal;
  const deckTitle=()=>isCustom()?selected().name:'大学英语六级';
  const authoredCards=()=>cat.groups.get(selected().id)?.cards||[];
  const units=()=>isCustom()?' 张':' 词';
  function availableModes(cards) {
    const vocab=cards.some(c=>c.kind==='vocabulary');
    const labels=vocab && cards.every(c=>c.kind==='vocabulary')?vocabNames:names;
    const keys=['mixed','read'];
    if(cards.some(c=>!['contrast','cloze'].includes(c.kind)))keys.push('reverse');
    if(vocab)keys.push('listen','spell');
    return keys.map(k=>[k,k==='mixed' && keys.length>3?'混合':labels[k]]);
  }
  // A deleted word card must not leave a hidden audio preference active.
  function deckMode() {
    const mode=data().settings.mode;
    return availableModes(cat.all).some(([k])=>k===mode)?mode:'mixed';
  }
  const data=()=>F.active(db.data,activeId);
  const frontText=c=>c.front??c.w;
  const backText=c=>c.back??c.m;
  const answerLabel=()=>isCustom()?'错题本':'错词本';
  function selectDeck(id) {
    const deck=id!==F.SUPPLEMENT && F.collection(db.data,id);
    activeId=deck?.id || '';
    cat=deck ? F.deckCatalog(deck) : F.cetCatalog(english,db.data);
    try { disk?.setItem(selectionKey,activeId); } catch {}
  }
  let remembered;
  try { remembered=disk?.getItem(selectionKey)??disk?.getItem('fangge-active-deck'); } catch {}
  selectDeck(remembered);
  async function updateActive(fn) {
    const id=activeId;
    try {
      await db.update(doc=>fn(F.active(doc,id),doc));
    } finally {
      if (id===activeId && (id || F.supplement(db.data) || cat.groups.has(F.SUPPLEMENT))) selectDeck(id);
    }
  }
  const state = c => F.get(data(),c);
  const byName = name => cat.byWord.get(name);
  const skips=()=>F.skipped(data());
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const note = t => el('p','',t);
  const row = (...items) => {
    const n = el('div','row'); n.append(...items); return n;
  };
  const safe = fn => async (...args) => {
    try { await fn(...args); }
    catch (err) { toast(err.message || '操作未完成，请重试'); }
  };
  const button = (text, fn, cls = 'outline') => {
    const b = el('button', cls, text);
    b.type = 'button';
    if (b.matches('.primary, .outline, .quiet, .link')) {
      b.dataset.glassHost = '';
      b.replaceChildren(el('span','',text));
    }
    b.addEventListener('click',safe(fn));
    return b;
  };
  const panel = $('panel'), body = $('panelBody');
  let toastHandle;
  function toast(text) {
    const t = $('toast');
    clearTimeout(toastHandle);
    (panel.open && !panel.inert ? panel : document.body).append(t);
    t.textContent = text;
    t.hidden = false;
    reveal(t);
    toastHandle = setTimeout(() => { t.hidden = true; }, 3000);
  }
  // Keep a single native dialog, including when the next step reuses live
  // inputs. Change its height without stretching text or cloning forms.
  let resizePane, lastHeight=0;
  const paneMotion=()=>panel.animate && !reduce() && !matchMedia('(forced-colors: active)').matches;
  function stopResize() {
    resizePane?.cancel();
    resizePane=null;
    delete panel.dataset.resizing;
  }
  // Watch the natural content, not the animated scrollport. This also
  // covers AI route switches and preview toggles inside an open form.
  if(window.ResizeObserver) {
    const fit=new ResizeObserver(()=>{
      if(!panel.open || panel.inert || !lastHeight || !paneMotion())return;
      const from=resizePane?panel.offsetHeight:lastHeight;
      stopResize();
      const to=lastHeight=panel.offsetHeight;
      if(Math.abs(from-to)<4)return;
      panel.dataset.resizing='';
      const motion=panel.animate([{height:from+'px'},{height:to+'px'}],
        {duration:slideMs(260),easing:'cubic-bezier(.22,.82,.25,1)'});
      resizePane=motion;
      motion.onfinish=motion.oncancel=()=>{if(resizePane===motion)stopResize();};
    });
    fit.observe(body);
    fit.observe(panel.querySelector('header'));
    window.addEventListener('resize',()=>{
      stopResize();
      if(panel.open)lastHeight=panel.offsetHeight;
    });
  }
  function modal(title,...items) {
    if(panel.inert)return;
    $('toast').hidden=true;
    const heading=$('panelTitle');
    heading.textContent = title;
    body.replaceChildren(...items.filter(Boolean));
    $('panelScroll').scrollTop=0;
    if (!panel.open) {
      panel.style.setProperty('--rise',slideMs(600)+'ms');
      panel.style.setProperty('--fade',slideMs(200)+'ms');
      panel.style.setProperty('--sink',slideMs(150)+'ms');
      panel.showModal();
      lastHeight=panel.offsetHeight;
      return;
    }
    heading.focus({preventScroll:true});
    if(paneMotion()){reveal(body);reveal(heading);}
  }
  function close() {
    if(!panel.open || panel.inert)return;
    panel.dispatchEvent(new Event('paneldismiss'));
    if(!paneMotion())return panel.close();
    // Hold the modal barrier through the exit. A second tap cannot hit
    // either the action again or an unrelated control on the page.
    panel.inert=true;
    panel.dataset.closing='';
    const {transform,opacity}=getComputedStyle(panel);
    const exit=panel.animate([{transform,opacity},{transform:'scale(.97)',opacity:0}],
      {duration:slideMs(150),easing:'cubic-bezier(.23,1,.32,1)',fill:'forwards'});
    return new Promise(resolve=>{
      exit.oncancel=exit.onfinish=()=>{
        exit.oncancel=exit.onfinish=null;
        exit.cancel();
        stopResize();
        panel.inert=false;
        delete panel.dataset.closing;
        panel.close();
        resolve();
      };
    });
  }
  actions.close = close;
  panel.addEventListener('cancel',e=>{e.preventDefault();close();});
  panel.addEventListener('keydown',e=>{
    if(e.metaKey && e.key==='.') {e.preventDefault();close();}
  });
  panel.addEventListener('click', e => {
    if (e.target !== panel) return;
    const r = panel.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close();
  });
  // Move the native highlight even if the optional glass engine is unavailable.
  function highlight(item, selected) {
    const mark = item.querySelector('[data-glass-highlight]');
    if (!selected) mark?.remove();
    else if (!mark) {
      const span=el('span');
      span.dataset.glassHighlight='';
      span.setAttribute('aria-hidden','true');
      item.prepend(span);
    }
  }
  function moveFallback(box, previous) {
    if (!previous || reduce() || box.querySelector(':scope > canvas')) return;
    const mark=box.querySelector('[data-glass-highlight]');
    if (!mark?.animate || previous===mark.parentElement) return;
    const x=previous.offsetLeft-mark.parentElement.offsetLeft;
    if (x) mark.animate([{transform:'translateX('+x+'px)'},{transform:'none'}],
      {duration:slideMs(240),easing:'cubic-bezier(.23,1,.32,1)'});
  }
  function keySelect(event, items) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    const i=items.indexOf(event.target), n=items.length;
    const next={ArrowLeft:i-1,ArrowUp:i-1,ArrowRight:i+1,ArrowDown:i+1,Home:0,End:n-1}[event.key];
    if (i<0 || next===undefined) return;
    event.preventDefault();
    const b=items[(next+n)%n];
    b.click();
    b.focus({preventScroll:true});
  }
  // Keep the same radio group while the selection moves. GlassLens reads
  // the selected highlight, and the native controls work without the bundle.
  function choices(options, current, fn, box = el('div','choices'), label = '学习方式') {
    box.setAttribute('role','radiogroup');
    box.setAttribute('aria-label',label);
    box.dataset.glassHost = '';
    box.classList.toggle('compact',options.length>3);
    const previous=box.querySelector('[aria-checked=true]');
    if(box.querySelectorAll('button').length!==options.length) {
      box.querySelectorAll('button').forEach(b=>b.remove());
    }
    const buttons = Array.from(box.querySelectorAll('button'));
    options.forEach(([key,title],i) => {
      if (!buttons[i]) {
        const b = el('button');
        b.type = 'button';
        b.setAttribute('role','radio');
        b.append(el('span','choice-label',title));
        box.append(b);
        buttons.push(b);
      }
      const b = buttons[i], selected = key === current;
      const caption=b.querySelector('.choice-label');
      if(caption.textContent!==title)caption.textContent=title;
      b.onclick = safe(() => fn(key));
      b.tabIndex = selected ? 0 : -1;
      b.setAttribute('aria-checked',String(selected));
      highlight(b,selected);
    });
    box.onkeydown = e => keySelect(e, buttons);
    box.dataset.selection = current;
    moveFallback(box,previous);
    return box;
  }
  function fieldFor(input) {
    const field=el('span','field');
    field.dataset.glassHost='';
    field.append(input);
    return field;
  }
  const features = {
    errors:'错词本', skipped:'已跳过的熟词', calendar:'学习日历',
    pairs:'易混词填空', plan:'设置', backup:'备份与恢复'
  };
  const routes = new Set(['home','library',...Object.keys(features)]);
  const routeOf = () => {
    const key = location.hash.slice(1);
    if (key==='menu') return 'plan'; // Preserve old bookmarks.
    return routes.has(key) ? key : 'home';
  };
  const tabs = [...$('tabs').querySelectorAll('a')];
  $('tabs').onkeydown = e => {
    if (e.key===' ') {e.preventDefault();e.target.click();}
    else keySelect(e,tabs);
  };
  const parentTab = {skipped:'library', errors:'home', pairs:'home', backup:'plan'};
  // Use the kit's swap timing without delaying route, focus or card updates.
  function reveal(node, offset=0) {
    if (reduce() || !node.animate) return;
    const style=getComputedStyle(node);
    const duration=parseFloat(style.getPropertyValue('--glass-swap-time'))*1000 || 250;
    const easing=style.getPropertyValue('--glass-swap-ease').trim() || 'cubic-bezier(.23,1,.32,1)';
    node.animate([{opacity:.35,translate:offset+'px '+(offset?0:8)+'px'},
      {opacity:1,translate:'0px 0px'}],{duration,easing});
  }
  let route = routeOf(), routeVersion = 0, sessionOrigin = 'home', pendingRoute = null;
  const pageBody = $('pageBody');
  // Keep the old surface alive for its exit. No screenshot, duplicate IDs
  // or navigation timeout. Only the newest page can receive input.
  let activePage, stopMotion;
  const tabIndex = key => tabs.findIndex(a=>a.hash==='#'+key);
  function movePage(from, to, tap) {
    stopMotion?.();
    if (tap?.sweep || !from || from.key===to.key || reduce() || !to.node.animate) return;
    const bounds=from.node.getBoundingClientRect();
    let old=from.node;
    if (old===$('feature')) {
      // All feature routes share the same outlet. Move its contents once
      // so the next render can fill it immediately, even on fast taps.
      old=$('outgoing');
      old.querySelector('h1').textContent=$('featureTitle').textContent;
      old.querySelector('.feature-deck').textContent=$('featureDeck').textContent;
      old.querySelector('.page-body').replaceChildren(...pageBody.childNodes);
    }
    old.inert=true;
    old.dataset.leaving='';
    old.dataset.glassSkip='';
    for (const prop of ['top','left','width']) old.style.setProperty('--old-'+prop,bounds[prop]+'px');

    const action=from.key==='plan' && tap?.plan;
    const full=action && tap.full && !matchMedia('(forced-colors: active), (prefers-reduced-transparency: reduce)').matches;
    const across=!action && !from.playing && !to.playing && from.tab!==to.tab;
    const back=(from.playing && !to.playing) || parentTab[from.key]===to.key || from.key==='finish';
    const sign=across ? Math.sign(tabIndex(to.tab)-tabIndex(from.tab)) : 0;
    // A full viewport on phones, one content column plus gutters on desktop.
    const travel=Math.min(innerWidth,bounds.width+60)*sign;
    const enter=across ? 'translateX('+travel+'px)' :
      back ? 'translateY(-8px) scale(.98)' : 'translateY(18px) scale(.98)';
    const exit=across ? 'translateX('+(-travel)+'px)' :
      back ? 'translateY(18px) scale(.98)' : 'translateY(-8px) scale(.98)';

    // A child remembers the tap that opened it. Back closes toward the same
    // point, unless a resize, scrolling or a direct link made it irrelevant.
    const mask=!across && window.CSS?.supports('mask-clip','no-clip') && !matchMedia('(forced-colors: active)').matches;
    if (tap && (action || parentTab[to.key]===from.key)) to.origin={...tap,width:innerWidth};
    const origin=back && parentTab[from.key]===to.key ? from.origin : to.origin;
    const radial=mask && origin?.width===innerWidth && origin.y<innerHeight &&
      CSS.supports('mask-composite','exclude') && (!back || !window.scrollY);

    // Without WebGL or view transitions, keep the save reveal tied to the
    // farthest corner of the viewport, even when the plan has been scrolled.
    const radius=full && 1.25*Math.hypot(Math.max(origin.x,innerWidth-origin.x),Math.max(origin.y,innerHeight-origin.y));
    const waveEase='cubic-bezier(.32,.48,.4,1)';
    function frames(incoming,start,end) {
      // Both panes travel the same distance, keeping the gutter between
      // them intact. Fade only at the outer edge of wide layouts.
      if (across) {
        const slide=[{transform:start},{transform:end}];
        if (innerWidth>Math.abs(travel)) {
          slide[incoming?0:1].opacity=0;
          slide.splice(1,0,{offset:incoming ? .18 : .82,opacity:1});
        }
        return slide;
      }
      if (radial) {
        const x=origin.x-bounds.left;
        const y=origin.y-bounds.top-(incoming ? window.scrollY : 0);
        const reach=radius || Math.hypot(Math.max(x,bounds.width-x),Math.max(origin.y,innerHeight-origin.y))*1.25;
        const inside=incoming!==back;
        const edge=(r,transform)=>({
          transform, maskRepeat:'no-repeat', maskClip:'no-clip',
          maskImage:'radial-gradient(closest-side,black 82%,transparent)'+(inside?'':',linear-gradient(black,black)'),
          maskComposite:inside?'add':'exclude',
          maskPosition:(x-r)+'px '+(y-r)+'px,50% 50%',
          maskSize:2*r+'px '+2*r+'px,calc(100% + 100px) calc(100% + 100px)'
        });
        const first=edge(back?reach:1,start),last=edge(back?1:reach,end);
        // A short lead-in keeps the running light visible on a quick tap.
        // The route, save and tab selection have already taken effect.
        if (full) return [first,{...first,offset:.13,easing:waveEase},last];
        if (action) return [first,{...first,offset:.24,easing:'cubic-bezier(.25,.45,.3,1)'},last];
        return [first,last];
      }
      return [{opacity:incoming?0:1,transform:start},{opacity:incoming?1:0,transform:end}];
    }
    const shared=full ? {duration:1840,easing:radial?'linear':waveEase} :
      radial && action ? {duration:slideMs(480),easing:'linear'} :
      radial ? {duration:slideMs(back?285:350),easing:back?'cubic-bezier(.5,0,.35,1)':'cubic-bezier(.25,.45,.3,1)'} :
      across ? {duration:slideMs(300),easing:'cubic-bezier(.32,.12,.23,1)'} : null;
    const out=old.animate(frames(false,'none',exit),{
      ...(shared || {duration:slideMs(135),easing:'cubic-bezier(.28,.1,.48,1)'}),fill:'forwards'});
    const incoming=to.node.animate(frames(true,enter,'none'),
      shared || {duration:slideMs(270),delay:slideMs(64),easing:'cubic-bezier(.22,.8,.24,1)',fill:'backwards'});
    let wave, tail;
    if (full) {
      wave=el('div','save-wave');
      wave.setAttribute('aria-hidden','true');
      wave.dataset.glassSkip='';
      wave.style.setProperty('--cx',origin.x+'px');
      wave.style.setProperty('--cy',origin.y+'px');
      wave.style.setProperty('--diameter',2*radius+'px');
      wave.style.setProperty('--spread',waveEase);
      document.body.append(wave);
      tail=wave.animate([{opacity:1},{opacity:1,offset:.39},{opacity:0}],{duration:4180,easing:'ease-out'});
      window.addEventListener('pointerdown',stop,true);
      window.addEventListener('keydown',stop,true);
    } else if (radial && !back) {
      wave=el('div',action?'tap-wave plan-wave':'tap-wave');
      wave.setAttribute('aria-hidden','true');
      wave.dataset.glassSkip='';
      wave.style.left=origin.x+'px';
      wave.style.top=origin.y+'px';
      document.body.append(wave);
      wave.animate([{transform:'scale(.08)',opacity:.9},{transform:'scale(.56)',opacity:.68,offset:.55},{transform:'scale(1)',opacity:0}],
        {duration:slideMs(action?380:330),delay:action?slideMs(90):0,easing:'cubic-bezier(.2,.55,.33,1)',fill:'both'});
    }
    function retire() {
      out.onfinish=null;
      out.cancel();
      delete old.dataset.leaving;
      if (old!==$('outgoing')) delete old.dataset.glassSkip;
      for (const k of ['top','left','width']) old.style.removeProperty('--old-'+k);
      if (old===$('outgoing')) old.querySelector('.page-body').replaceChildren();
      else old.inert=false;
    }
    out.onfinish=retire;
    function stop() {
      if (stopMotion!==stop) return;
      stopMotion=null;
      if (old.hasAttribute('data-leaving')) retire();
      incoming.cancel();
      if (tail) {
        window.removeEventListener('pointerdown',stop,true);
        window.removeEventListener('keydown',stop,true);
        tail.cancel();
      }
      wave?.remove();
    }
    stopMotion=stop;
    (tail || incoming).onfinish=stop;
    incoming.oncancel=stop;
  }
  window.matchMedia?.('(prefers-reduced-motion: reduce)').addEventListener?.('change',()=>stopMotion?.());
  window.addEventListener('pagehide',()=>stopMotion?.());
  window.addEventListener('resize',()=>stopMotion?.());

  function view(target,tap) {
    const playing = target === 'study' || target === 'finish';
    const key=playing ? target : route;
    const next={node:$(target),key,playing,tab:parentTab[key] || key};
    movePage(activePage,next,tap);
    activePage=next;
    for (const id of ['home','library','feature','study','finish']) $(id).hidden = id !== target;
    $('shell').hidden = playing;
    $('app').classList.toggle('playing', playing);
    window.scrollTo(0,0);
  }
  function fillPage(...items) {
    pageBody.replaceChildren(...items.filter(Boolean));
  }
  function showRoute(focus = false, tap) {
    features.errors=answerLabel();
    features.skipped=isCustom()?'已跳过的卡片':'已跳过的熟词';
    const sub = features[route];
    const target = sub ? 'feature' : route;
    view(target,tap);
    $('featureDeck').textContent=['backup','pairs','plan'].includes(route)?'':deckTitle();
    const tab = parentTab[route] || route;
    const prev = $('tabs').dataset.selection;
    $('featureTitle').textContent = sub || '';
    $('feature').setAttribute('aria-labelledby','tab-'+tab);
    for (const parent of ['home','library']) {
      $('tab-'+parent).setAttribute('aria-controls',sub && tab===parent ? 'feature' : parent);
    }
    document.title = route === 'home' ? '方格记忆卡' : (sub || '卡组') + ' · 方格记忆卡';
    for (const a of tabs) {
      const active = a.hash === '#'+tab;
      a.tabIndex = active ? 0 : -1;
      a.setAttribute('aria-selected',String(active));
      if (active) a.setAttribute('aria-current', route===tab ? 'page' : 'true');
      else a.removeAttribute('aria-current');
      highlight(a,active);
    }
    $('tabs').dataset.selection = tab;
    if (prev!==tab) moveFallback($('tabs'),$('tab-'+prev));
    pageBody.replaceChildren();
    if (route === 'home') renderHome();
    if (route === 'library') { renderHome(); books(); }
    if (sub) renderFeature[route]();
    if (focus) $(target+'Title').focus({preventScroll:true});
    if (!prev) reveal($(target));
  }
  function navigate(key, fromHistory = false, tap) {
    if (busy && !timer) {
      if (fromHistory) {
        pendingRoute = key;
        setTimeout(applyPendingRoute, 60);
      }
      return;
    }
    if (session) {
      invalidate();session=null;busy=false;lastAction=null;
    }
    close();
    if (!fromHistory && routeOf() !== key) history.pushState(null,'','#'+key);
    route = key;routeVersion++;
    refresh();showRoute(true,tap);
  }
  function applyPendingRoute() {
    if (!pendingRoute) return;
    if (busy && !timer) { setTimeout(applyPendingRoute,60);return; }
    const next=pendingRoute;pendingRoute=null;
    if (routeOf()===next && next!==route) navigate(next,true);
  }
  window.addEventListener('hashchange',()=>{if(routeOf()!==route)navigate(routeOf(),true);});
  document.addEventListener('click',e=>{
    const a=e.target.closest('a[href^="#"]');
    if (!a || !routes.has(a.hash.slice(1)) || e.button!==0 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    if (a.hash.slice(1)!==route) {
      const origin=a.id==='backupBtn' ? planTap(a,e) : e.detail ? {x:e.clientX,y:e.clientY} : null;
      navigate(a.hash.slice(1),false,origin);
    }
  });
  const renderFeature = {};
  function refresh() {
    try {
      const changed=db.refresh();
      if (changed) selectDeck(activeId);
      return changed;
    }
    catch (err) { warning(err.message || '无法刷新本机进度'); return false; }
  }
  function wordList(container, words, onPick, empty = '暂无单词', chapterNames) {
    container.replaceChildren();
    if (!words.length) { container.append(el('p','empty',empty)); return; }
    const skipped=new Set(skips());
    let offset = 0;
    function appendBatch() {
      for (const c of words.slice(offset, offset+40)) {
        const st = state(c);
        const b = button('', () => onPick(c), 'wordline');
        const info = el(c.id?'div':'span');
        if (c.id) {
          const line=el('div','card-question');
          const snippet=c.front.split('\n')[0];
          if(snippet && snippet.length<=300) line.append(content.side({front:snippet},'front'));
          else line.textContent=snippet || '图片卡';
          const caption=[F.KINDS[c.kind],chapterNames?.get(c.chapterId),c.source || (c.frontImage || c.backImage?'含配图':'')];
          info.append(line,el('small','',caption.filter(Boolean).join(' · ')));
          info.className='card-line';
        } else info.append(el('b','',c.w),el('small','',c.m));
        b.append(info);
        if (skipped.has(idOf(c))) b.append(el('span','badge','已跳过'));
        else if (st?.misses) b.append(el('span',st.lapse ? 'badge hot':'badge','错 '+st.misses+' 次'));
        container.append(b);
      }
      offset += 40;
      if (offset < words.length) {
        const more = button('再看 '+Math.min(40,words.length-offset)+' 个',()=>{more.remove();appendBatch();},'link');
        container.append(more);
      }
    }
    appendBatch();
  }
  function filtered(words,q) {
    q = q.trim().toLowerCase();
    if (!q) return words;
    const names=new Map(selected()?.chapters?.map(ch=>[ch.id,ch.name]));
    const matches = words.filter(c => [frontText(c),backText(c),c.detail,c.gap,c.verdict,F.KINDS[c.kind],c.source,names.get(c.chapterId)].some(v=>v?.toLowerCase().includes(q)));
    const order = c => frontText(c).toLowerCase() === q ? 0 : frontText(c).toLowerCase().startsWith(q) ? 1 : 2;
    return matches.sort((a,b)=>order(a)-order(b));
  }
  // Keep the native menu, touch target and accessible name intact. Its closed
  // caption can place the current title and progress on opposite ends.
  const pickers=[$('homeDeck'),$('libraryPicker')];
  const deckBar=$('deckBar'),search=$('search'),searchToggle=$('searchToggle');
  const scopes=[...deckBar.querySelectorAll('[data-scope]')];
  let scope='all';
  function deckChoices() {
    const size=english.all.length+(F.supplement(db.data)?.cards.length||0);
    return [['','大学英语六级',db.data,size],
      ...db.data.collections.filter(d=>d.id!==F.SUPPLEMENT).map(d=>[d.id,d.name,d.progress,d.cards.length])];
  }
  // Each session still belongs to exactly one deck, including a retry.
  // Never intermingle cards, modes, or undo records across decks.
  function todayGroups(today=F.day(),current) {
    return deckChoices().filter(([, ,d])=>d.settings.inPlan).map(([id,name,d])=>{
      const p=id===activeId && current ? current :
        F.build(id?F.deckCatalog(F.collection(db.data,id)):F.cetCatalog(english,db.data),d,today);
      return {id,name,left:p.dueCount+p.fresh.length};
    });
  }
  function nextGroup(groups) {
    const index=groups.findIndex(g=>g.id===activeId);
    if(index===-1 || groups[index].left) return;
    return groups.slice(index+1).concat(groups.slice(0,index)).find(g=>g.left);
  }
  function renderPickers() {
    const choices=deckChoices();
    const labels=choices.map(([id,name,progress,total])=>[id,name+'　'+F.count(progress)+' / '+total+
      (choices.length>1 && progress.settings.inPlan?' · 每日':'')]);
    for(const field of pickers) {
      if (field.length!==labels.length || labels.some(([id,text],i)=>
        field.options[i].value!==id || field.options[i].textContent!==text)) {
        field.replaceChildren(...labels.map(([id,text])=>new Option(text,id)));
      }
      field.value=activeId;
    }
    $('scope').textContent=$('libraryDeck').textContent=deckTitle();
  }
  function activateDeck(id) {
    close();
    const changed=activeId!==id;
    if(changed && !search.hidden) setSearch(false);
    selectDeck(id);
    renderHome();
    if(route==='library') books();
    else if(route!=='home') showRoute();
    if(changed && (route==='home'||route==='library')) reveal($(route==='home'?'summary':'books'));
  }
  for(const field of pickers) field.addEventListener('change',()=>{
    const id=field.value;
    refresh();
    activateDeck(id);
  });

  function setSearch(on) {
    if(!on) { search.value='';scope='all'; }
    search.hidden=!on;
    $('deckCaption').hidden=on;
    deckBar.toggleAttribute('data-searching',on);
    searchToggle.setAttribute('aria-expanded',String(on));
    searchToggle.title=on?'退出搜索':'搜索卡组或卡片';
    searchToggle.setAttribute('aria-label',searchToggle.title);
    for(const b of scopes) b.inert=!on;
    updateScope();
  }
  function updateScope() {
    const labels={all:'综合搜索',decks:'搜索卡组',cards:'本组卡片'};
    search.placeholder=labels[scope];
    search.setAttribute('aria-label',scope==='all'?'搜索卡组或本组卡片':scope==='decks'?'搜索卡组':'搜索'+deckTitle()+'中的卡片');
    for(const b of scopes) b.setAttribute('aria-pressed',String(scope===b.dataset.scope));
    const state=!search.hidden && !search.value ? 'apart':'merged';
    if(deckBar.dataset.droplet!==state) deckBar.dataset.droplet=state;
  }
  function toggleSearch(on) {
    setSearch(on);
    (on?search:searchToggle).focus({preventScroll:true});
    books();
    reveal($('books'));
  }
  searchToggle.addEventListener('click',()=>toggleSearch(search.hidden));
  for(const b of scopes) b.addEventListener('click',()=>{
    scope=scope===b.dataset.scope?'all':b.dataset.scope;
    search.focus({preventScroll:true});
    books();
  });
  search.addEventListener('input',()=>{
    if(search.hidden) setSearch(true);
    books();
  });
  deckBar.addEventListener('keydown',e=>{
    if(search.hidden || e.isComposing) return;
    if(e.key==='Escape'){
      e.preventDefault();
      if(search.value){search.value='';books();}
      else toggleSearch(false);
    } else if(e.target===search && e.key==='ArrowDown') {
      const first=$('books').querySelector('.wordline');
      if(first){e.preventDefault();first.focus();}
    } else if(e.target===search && e.key==='Enter' && search.value.trim()){
      e.preventDefault();
      $('books').querySelector('.wordline')?.click();
    } else if(e.target===search && e.key==='Backspace' && !search.value && scope!=='all'){
      scope='all';books();
    }
  });
  function searchResults(list,q) {
    const names=scope==='cards'?[]:deckChoices().filter(([,name])=>name.toLowerCase().includes(q.toLowerCase()));
    const cards=scope==='decks' || (!q && scope==='all')?[]:filtered(cat.all,q);
    list.replaceChildren();
    const heading=(title,count)=>{
      const h=el('h3','result-heading',title);
      h.append(el('small','',count));
      list.append(h);
    };
    if(names.length) {
      heading('卡组',names.length);
      for(const [id,name,progress,total] of names) {
        const option=button('',()=>{
          setSearch(false);
          activateDeck(id);
          $('libraryPicker').focus({preventScroll:true});
        },'wordline found-deck');
        option.append(el('b','',name),el('small','',F.count(progress)+' / '+total));
        if(id===activeId) option.setAttribute('aria-current','true');
        list.append(option);
      }
    }
    if(cards.length) {
      heading(deckTitle(),cards.length);
      const hits=el('div');
      wordList(hits,cards,c=>entry(c),'',new Map(selected()?.chapters?.map(ch=>[ch.id,ch.name])));
      list.append(hits);
    }
    if(!names.length && !cards.length) list.append(el('p','empty','没有匹配项'));
  }

  // Keep each section independent across searches and in-page navigation.
  const expanded=new Set();
  function disclosure(section,key,title,body,prepare) {
    let motion;
    section.open=expanded.has(key);
    if (section.open) prepare?.();
    function remember(open) {
      if(open) expanded.add(key); else expanded.delete(key);
    }
    section.addEventListener('toggle',()=>{
      if(section.isConnected && !motion) remember(section.open);
    });
    title.addEventListener('click',event=>{
      if(event.defaultPrevented) return;
      event.preventDefault();
      const opening=!section.open || section.dataset.folding==='close';
      remember(opening);
      if(opening) prepare?.();
      // Reverse from the height currently on screen, including mid-gesture.
      const start=section.open ? body.getBoundingClientRect().height : 0;
      const opacity=section.open ? +getComputedStyle(body).opacity : .35;
      motion?.cancel();
      motion=null;
      const finish=()=>{
        section.open=opening;
        delete section.dataset.folding;
        body.inert=false;
        motion?.cancel();
        motion=null;
      };
      if(reduce() || !body.animate) return finish();
      section.open=true;
      section.dataset.folding=opening?'open':'close';
      body.inert=!opening;
      const end=opening ? body.offsetHeight : 0;
      const distance=Math.abs(end-start);
      if(distance<1) return finish();
      const duration=slideMs((opening?240:190)+Math.min(65,distance*.07));
      const animation=body.animate([
        {height:start+'px',opacity},{height:end+'px',opacity:opening?1:.35}
      ],{duration,fill:'both',easing:opening?'cubic-bezier(.24,.76,.26,1)':'cubic-bezier(.42,0,.27,1)'});
      motion=animation;
      animation.onfinish=()=>{if(motion===animation) finish();};
    });
  }
  function chapterPractice(deckId,chapterId) {
    refresh();
    if(selected().id!==deckId) return navigate('library');
    const chapter=F.chapterGroups(selected(),authoredCards()).find(group=>group.id===chapterId);
    if(!chapter) { books(); return toast('章节已更改'); }
    const skipped=new Set(skips());
    const cards=chapter.cards.filter(c=>!skipped.has(c.id));
    if(!cards.length) return toast('没有可练习的卡片');
    begin(shuffle(cards),chapter.name,true,chapter.name);
  }
  function customBooks(list,deck) {
    const grouped=!!deck.chapters?.length;
    $('chapterTitle').textContent=grouped?'章节':'全部卡片';
    $('organize').hidden=!grouped;
    if(!grouped) return wordList(list,cat.all,c=>entry(c),'还没有卡片');
    list.replaceChildren();
    chapterRows(list,deck);
  }
  function chapterRows(list,deck){
    const skip=new Set(skips());
    for (const group of F.chapterGroups(deck,authoredCards())) {
      const {cards,id,name}=group;
      const wrap=el('div','chapter-row');
      const section=el('details','series'),title=el('summary'),body=el('div','series-body');
      const seen=cards.filter(c=>state(c)).length;
      const label=el('span','series-name',name);
      const total=el('small','series-total',cards.length?seen+' / '+cards.length:'空');
      total.style.setProperty('--progress',(cards.length?seen/cards.length*100:0)+'%');
      total.setAttribute('aria-label','已学 '+seen+' 张，共 '+cards.length+' 张');
      title.append(label,total);
      section.append(title,body);
      // Render formulas only as a chapter is opened. Keep each list paged.
      disclosure(section,'chapter:'+deck.id+':'+id,title,body,()=>{
        if(!body.childElementCount) wordList(body,cards,c=>entry(c),'还没有卡片');
      });
      const available=cards.filter(c=>!skip.has(c.id)).length;
      const play=button(cards.length?'练习':'添加',()=>cards.length?
        chapterPractice(deck.id,id):workshop.edit({chapterId:id}),'chapter-play');
      play.disabled=!!cards.length && !available;
      play.setAttribute('aria-label',!cards.length?'添加卡片到'+name:
        available?'练习'+name+'，'+available+' 张':name+'已全部跳过');
      wrap.append(section,play);
      list.append(wrap);
    }
  }
  function personalBooks(list) {
    const deck=selected(),cards=authoredCards();
    if(!cards.length && !deck.chapters?.length)return;
    const wrap=el('div','chapter-row personal-row');
    const section=el('details','series'),title=el('summary'),body=el('div','series-body');
    const seen=cards.filter(c=>state(c)).length;
    const total=el('small','series-total',seen+' / '+cards.length);
    total.style.setProperty('--progress',(cards.length?seen/cards.length*100:0)+'%');
    title.append(el('span','series-name','我的补充'),total);
    section.append(title,body);
    disclosure(section,F.SUPPLEMENT,title,body,()=>{
      if(body.childElementCount)return;
      if(deck.chapters?.length)chapterRows(body,deck);
      else wordList(body,cards,c=>entry(c));
    });
    wrap.append(section);
    if(cards.length){
      const plan=F.build(cat,data(),F.day(),F.SUPPLEMENT);
      const label=plan.dueCount?'复习':plan.left?'学习':'练习';
      const play=button(label,()=>fromDeck(F.SUPPLEMENT),'chapter-play');
      const skipped=new Set(skips());
      play.disabled=cards.every(c=>skipped.has(c.id));
      play.setAttribute('aria-label',play.disabled?'补充卡片已全部跳过':label+'我的补充');
      wrap.append(play);
    }
    list.append(wrap);
  }
  function books() {
    const list=$('books'),q=search.value.trim();
    const custom=isCustom();
    const searching=!search.hidden;
    const flat=custom && !selected().chapters?.length;
    list.classList.toggle('custom',flat && !searching);
    list.classList.toggle('searching',searching);
    $('authorTools').hidden=searching;
    $('chapterTools').hidden=!custom || searching;
    const manage=$('authorTools').querySelector('[data-action=manageDeck]');
    manage.hidden=!custom && !selected().cards.length && !selected().chapters?.length;
    manage.setAttribute('aria-label',custom?'管理卡组':'管理补充卡片');
    $('seriesMaterial').hidden=flat || searching;
    if(searching) {
      updateScope();
      return searchResults(list,q);
    }
    if(custom) return customBooks(list,selected());
    list.replaceChildren();
    personalBooks(list);
    const today = F.day(), dbNow = data(), skip = new Set(skips());
    for (const [series,name] of [['advanced','真题进阶'],['core','真题核心 · 新增'],['original','六级词库']]) {
      const section=el('details','series'),title=el('summary'),body=el('div','series-body');
      title.append(el('span','series-name',name));
      section.append(title,body);
      disclosure(section,series,title,body);
      let n=0,seen=0;
      for (const deck of cat.groups.values()) {
        if (deck.id===F.SUPPLEMENT || deck.cards[0].series !== series) continue;
        const plan = F.build(cat, dbNow, today, deck.id);
        const studied = deck.cards.filter(c=>state(c)).length;
        const active = deck.cards.filter(c=>!skip.has(idOf(c)));
        n += deck.cards.length;
        seen += studied;
        const line = button('', () => fromDeck(deck.id), 'deck');
        const info = el('span');
        const summary='已学 '+studied+' / '+deck.cards.length+(plan.left?' · 新词 '+plan.left:'');
        info.append(el('b','',deck.name.split(' · ').pop().replace('新增 ', '')+' 词'),
          el('small','',summary));
        const text = !active.length ? '均已跳过' : plan.dueCount ? '待复习 '+plan.dueCount :
          plan.queue.length ? '学习' : '自由练习';
        line.disabled = !active.length;
        line.append(info,el('span','deck-state'+(plan.dueCount?' red':''),text));
        body.append(line);
      }
      const total=el('small','series-total',seen+' / '+n);
      total.style.setProperty('--progress',(seen/n*100)+'%');
      title.append(total);
      list.append(section);
    }
  }
  let renderedDay = F.day();
  function renderHome() {
    renderedDay = F.day();
    const s = data();
    const p = F.build(cat,s,renderedDay);
    const {stats,target} = p;
    const done = F.total(stats);
    const day=F.dateOf(renderedDay);
    $('ledgerDate').dateTime=day.toISOString().slice(0,10);
    $('ledgerDate').textContent = dateText(renderedDay)+' · 周'+'日一二三四五六'[day.getUTCDay()];
    const custom=isCustom();
    renderPickers();
    $('errorsLabel').textContent=answerLabel();
    $('deckDrill').hidden=false;
    const skipped=new Set(skips());
    $('deckDrill').disabled=custom && skipped.size===cat.all.length;
    $('deckCount').textContent = F.count(s)+' / '+cat.all.length;
    $('skippedBtnLabel').textContent = '已跳过 '+skipped.size;
    $('missCount').textContent = cat.all.filter(c=>state(c)?.misses && !skipped.has(idOf(c))).length;
    const meta = (label,a,b) => {
      const span = el('span','metric');
      span.append(el('span','',label),el('b','',a));
      if (b !== undefined) span.append(el('span','goal','/ '+b));
      return span;
    };
    const total=Math.max(stats.fresh,Math.min(target,p.left+stats.fresh));
    $('summary').replaceChildren(meta(custom?'新卡':'新词',stats.fresh,total),meta('待复习',p.dueCount));
    // Each square is one word. After a very long session keep the count exact
    // and cap the drawing at five rows, including on narrow screens.
    const grid=$('dailyGrid'), num=Math.min(total,100);
    const filled=Math.floor(num*stats.fresh/Math.max(1,total));
    grid.replaceChildren(...Array.from({length:num},(_,i)=>el('i',i<filled?'filled':'')));
    grid.hidden = !num;
    const detail=[];
    const groups=s.settings.inPlan ? todayGroups(renderedDay,p) : [];
    const next=nextGroup(groups);
    if(groups.length>1) detail.push(groups.length+' 组 · 今日还剩 '+groups.reduce((n,g)=>n+g.left,0)+' 张');
    if (p.wrongCount>10) detail.push('待复习'+(custom?'错题 ':'错词 ')+p.wrongCount+'，本轮 10');
    if (p.retry.length) detail.push('待二刷 '+p.retry.length);
    if (!custom && !p.queue.length && !p.left && stats.fresh < target) detail.push('当前范围已无新词');
    $('detail').textContent=detail.join(' · ');
    $('detail').hidden=!detail.length;
    const modes=availableModes(cat.all);
    choices(modes,deckMode(),changeMode,$('modes'));
    $('startLabel').textContent = p.queue.length ? (done?'继续学习':'开始学习') : '暂无任务';
    const empty=custom && !cat.all.length;
    $('modes').hidden=empty || modes.length<3;
    if(empty) $('startLabel').textContent='添加卡片';
    $('start').disabled = !p.queue.length && !empty;
    $('extra').hidden = p.queue.length>0 || !p.left;
    if (!$('extra').hidden) $('extraLabel').textContent = '追加 '+Math.min(10,p.left)+units();
    $('start').hidden = !$('extra').hidden;
    if(next) {
      $('startLabel').textContent='下一组 · '+next.name;
      $('start').disabled=$('start').hidden=false;
      $('extra').hidden=true;
    }
    const manual=!s.settings.inPlan && db.data.settings.inPlan!==undefined;
    $('homeTitle').textContent=manual?'单组学习':!p.queue.length && done && !next?'今日已完成':'今日任务';
  }
  async function changeMode(k) {
    if (busy) return;
    if (k==='listen' && !canSpeak()) { toast('此浏览器不支持朗读，请选择其他模式');return; }
    if(!session?.practice && k!==data().settings.mode)await updateActive(d=>{d.settings.mode=k;});
    await close();
    if (session && !$('study').hidden) {
      session.mode=k;
      session.override=k==='mixed'?null:k;
      draw();
    } else renderHome();
  }
  const studyMode=()=>session.presented;
  const typed=mode=>mode==='spell' || mode==='gap';
  actions.mode = () => {
    const c=current(),s=session;
    if(!c || busy)return;
    const tasks=F.prompts(c);
    const options=availableModes([c]).filter(([k])=>k==='mixed'||tasks.includes(k));
    const extra=tasks.filter(k=>!F.MODES.includes(k)).map(k=>button('本张练'+names[k],async()=>{
      await close();
      if(current()===c){s.override=k;draw();}
    }));
    const choice=options.some(([k])=>k===s.mode)?s.mode:'mixed';
    modal('学习方式',options.length>1 && choices(options,choice,changeMode),...extra);
  };
  function planTap(host,e) {
    const r=host.getBoundingClientRect();
    const point=e.type==='pointerdown' || e.detail>0;
    const x=point?e.clientX:r.left+r.width/2, y=point?e.clientY:r.top+r.height/2;
    const tap={x,y,plan:true};
    if(reduce() || !r.width || matchMedia('(forced-colors: active)').matches) return tap;
    const last=host.querySelector('.plan-light');
    if (last && e.type==='click' && point) return tap;
    last?.remove();
    const light=el('span','plan-light');
    light.setAttribute('aria-hidden','true');
    light.dataset.glassSkip='';
    light.style.setProperty('--x',(x-r.left)/r.width*100+'%');
    light.style.setProperty('--y',(y-r.top)/r.height*100+'%');
    light.style.setProperty('--aspect',r.height/r.width);
    light.style.setProperty('--orbit',slideMs(520)+'ms');
    light.append(el('span','plan-rim'));
    light.addEventListener('animationend',event=>{if(event.target===light) light.remove();});
    host.append(light);
    return tap;
  }
  renderFeature.plan = () => {
    const version=routeVersion,epoch=db.data.epoch;
    const ranges=F.supplement(db.data)?.cards.length?{...filters,all:'全部词库 · 含我的补充'}:filters;
    const plan=window.FanggePlan.build({el,button,fieldFor,disclosure},deckChoices(),activeId,ranges);
    let saving=false;
    const save = button('保存计划', async e=>{
      if(saving) return;
      planTap(save,e);
      const apply=plan.read();
      saving=true;
      try { await db.update(apply,{epoch}); }
      catch (error) { saving=false; throw error; }
      if(routeVersion!==version) return;
      stopMotion?.();
      let watchdog;
      const showToday = motion => {
        clearTimeout(watchdog);
        if(routeVersion!==version) return;
        const groups=todayGroups();
        const first=groups.find(g=>g.id===activeId && g.left) || groups.find(g=>g.left) ||
          groups.find(g=>g.id===activeId) || groups[0];
        selectDeck(first?.id ?? activeId);
        navigate('home',false,motion);
        toast('每日计划已保存');
      };
      // Replace the page inside the wave's view transition, without also
      // starting a tab slide. A suspended renderer must never strand a save.
      const change=()=>showToday({sweep:true});
      let started=false;
      try { started=window.FanggePlan.sweep?.(save,change); } catch {}
      if(started) {
        if(routeVersion===version) watchdog=setTimeout(change,1200);
      } else {
        const r=save.getBoundingClientRect();
        showToday({plan:true,full:true,x:r.left+r.width/2,y:r.top+r.height/2});
      }
    },'primary');
    save.id='savePlan';
    const backup=el('a','outline','备份与恢复');
    backup.dataset.glassHost='';
    backup.href='#backup';
    backup.id='backupBtn';
    const service=button('制卡 API 设置',()=>window.FanggeService.configure({el,button,modal,toast,row,fieldFor,panel,dismiss:close}));
    service.id='apiSettings';
    for (const host of [save,backup,service]) {
      host.addEventListener('pointerdown',e=>{
        if(e.isPrimary && e.button===0 && !e.ctrlKey && !e.metaKey) planTap(host,e);
      });
      host.addEventListener('pointercancel',()=>host.querySelector('.plan-light')?.remove());
    }
    const section=el('div','paper page-body plan-section');
    section.append(plan.board,save);
    const links=el('div','settings-links');
    for(const [host,icon] of [[service,'i-connector'],[backup,'i-archive']]) {
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
      svg.setAttribute('class','icon');svg.setAttribute('aria-hidden','true');
      const use=document.createElementNS(svg.namespaceURI,'use');
      use.setAttribute('href','#'+icon);svg.append(use);
      host.prepend(svg);links.append(host);
    }
    fillPage(section,links);
  };
  actions.extra = async()=>{
    await updateActive(d=>{
      const today=F.day(), p=F.build(cat,d,today);
      if (!p.queue.length && p.left) {
        const s=d.days[today] ||= F.emptyDay();
        s.extra=Math.max(0,p.stats.fresh-d.settings.limit)+Math.min(10,p.left);
      }
    });
    renderHome(); actions.start();
  };

  // Learning sessions store a snapshot of the cards. Debounced callbacks belong to
  // one session and are cancelled whenever that session changes.
  let session = null, busy = false, flipped = false, timer, lastAction, gesture;
  const current = () => session?.queue[session.pos];
  function stopSound() { if (canSpeak()) window.speechSynthesis.cancel(); }
  function invalidate() {
    clearTimeout(timer);timer=null;gesture=null;stopSound();
  }
  function leave() {
    if (busy && !timer) return;
    invalidate();session=null;busy=false;lastAction=null;
    close();refresh();route=sessionOrigin;showRoute(true);
  }
  actions.home = leave;
  function begin(queue,title,practice=false,chapter='',mode=deckMode()) {
    if (busy || !queue.length) return;
    invalidate();close();
    const s=data();
    sessionOrigin=route;
    const backLabel=features[route] || (route==='library'?'卡组':'今日');
    $('studyReturnLabel').textContent='‹ '+backLabel;
    $('returnLabel').textContent='返回'+backLabel;
    session = { queue:queue.slice(), title, practice, chapter, mode,
      deck:activeId,epoch:db.data.epoch, day:F.day(), pos:0, round:1, ratings:[], first:[], missed:[], skipped:0,
      retried:0, corrected:0, seen:new Map(queue.map(c=>[idOf(c),state(c)])) };
    for(const b of document.querySelectorAll('#ratings [data-rate]')) {
      b.querySelector('.grade-name').textContent=gradeLabel(b.dataset.rate);
    }
    $('toast').hidden=true;
    lastAction=null;view('study');draw();
  }
  actions.start = () => {
    refresh();
    const today=F.day(),p=F.build(cat,data(),today);
    if (!p.queue.length && data().settings.inPlan) {
      const next=nextGroup(todayGroups(today,p));
      if (next) return startGroup(next.id);
    }
    if(isCustom() && !cat.all.length) return actions.newCard();
    if (!p.queue.length) return renderHome();
    begin(p.queue,'今日任务');
  };
  function startGroup(id) {
    selectDeck(id);
    renderHome();
    begin(F.build(cat,data(),F.day()).queue,'今日任务');
  }
  actions.nextDeck=()=>{
    refresh();
    const next=nextGroup(todayGroups());
    if(!next) return leave();
    startGroup(next.id);
  };
  actions.drill=()=>{
    refresh();
    const skip=new Set(skips());
    const cards=cat.all.filter(c=>!skip.has(idOf(c)));
    const tasks=new Map();
    for(const c of cards)for(const k of F.prompts(c)){
      if(!tasks.has(k))tasks.set(k,[]);
      tasks.get(k).push(c);
    }
    const list=el('div','deck-list');
    const option=(k,label,items)=>{
      const b=button('',()=>{
        if(k==='listen' && !canSpeak())return toast('当前设备没有可用的语音');
        begin(shuffle(items),label,true,'',k);
      },'deck-option');
      b.append(el('b','',label),el('small','',items.length+' 张　›'));
      list.append(b);
    };
    if(cards.length)option('mixed','智能混合',cards);
    for(const [k,items] of tasks) {
      const label=items.every(c=>c.kind==='vocabulary')?vocabNames[k]:names[k];
      option(k,label,items);
    }
    if(!isCustom()){
      const pair=el('a','deck-option');pair.href='#pairs';pair.id='pairsLink';
      pair.append(el('b','','易混词'),el('small','',pairs.length+' 组　›'));list.append(pair);
    }
    modal('自由练习',list);
  };
  function fromDeck(id) {
    refresh();
    const d=cat.groups.get(id);
    if(!d)return books();
    const p=F.build(cat,data(),F.day(),id),skipped=new Set(skips());
    if (p.queue.length) begin(p.queue,d.name);
    else begin(d.cards.filter(c=>!skipped.has(idOf(c))),d.name,true);
  }
  function progress(root,queue,ratings,pos=-1) {
    const small = innerWidth < 380;
    const step = small ? 10 : innerWidth<550?12:17;
    const size = 2*step;
    const start = pos<0 || queue.length<=size ? 0 : Math.max(0,Math.floor(pos/step)*step - (pos>=step ? step : 0));
    const stop = pos<0 ? queue.length : Math.min(queue.length,start+size);
    root.replaceChildren();
    const more = (a,b) => {
      const m=button('+'+(b-a),()=>reviewList(queue.slice(a,b),ratings.slice(a,b)), 'sq more');
      m.setAttribute('aria-label','回看之前 '+(b-a)+' 格');
      return m;
    };
    if (start) root.append(more(0,start));
    for (let i=start;i<stop;i++) {
      const k = ratings[i], c=queue[i];
      const b = button('',()=>entry(c, null, true), 'sq '+(k || (i===pos?'current':'')));
      b.disabled = !k;
      b.setAttribute('aria-label', k ? (frontText(c)||'配图')+' · '+gradeLabel(k) : '第 '+(i+1)+' 张');
      if (i===pos) b.setAttribute('aria-current','step');
      root.append(b);
    }
    if (stop<queue.length) root.append(el('span','sq more','+'+(queue.length-stop)));
  }
  function reviewList(words,ratings) {
    const list=el('div');
    const back=()=>reviewList(words,ratings);
    wordList(list,words.filter((_,i)=>ratings[i]),c=>entry(c,back,true));
    modal('本轮回看',list);
  }
  function canSpeak() { return !!(window.speechSynthesis && window.SpeechSynthesisUtterance); }
  function speak(c) {
    if (!c.w)return;
    if (!canSpeak()) return toast('当前设备没有可用的语音，请换用其他模式');
    stopSound();
    const u=new SpeechSynthesisUtterance(c.w);
    u.lang='en-US'; u.rate=.87;
    const voices=window.speechSynthesis.getVoices();
    const voice=voices.find(v=>v.localService && v.lang.toLowerCase()==='en-us') || voices.find(v=>/^en[-_]/i.test(v.lang));
    if (voice) u.voice=voice;
    u.onerror=e=>{ if (!['canceled','interrupted'].includes(e.error)) toast('未能朗读，请点发音重试或切换模式'); };
    window.speechSynthesis.speak(u);
  }
  actions.speak = () => { if(current())speak(current()); };
  function meaningPrompt(c) {
    const meaning=c.id?c.back:c.back.replace(/（[^）]*[a-zA-Z][^）]*）/g,'');
    return F.maskWord(meaning,c.front);
  }
  function answerContent(box,c,value='') {
    box.replaceChildren();
    const mode=box===$('answer')?studyMode():null;
    const gap=mode==='gap' && F.gapFor(c);
    const normal=v=>v.normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ');
    if(value) {
      const target=mode==='judge'?c.verdict:gap?gap.answer:c.front;
      const ok=normal(value)===normal(target);
      const label=mode==='spell'?'拼写':mode==='judge'?'判断':'填空';
      const feedback=ok?label+'正确':mode==='judge'?'你的判断有误':'你的'+label+' · '+value;
      box.append(el('div','feedback'+(ok?' good':''),feedback));
    }
    if(c.id){
      if(gap && c.kind!=='cloze' && normal(gap.answer)!==normal(c.front))box.append(content.side({back:gap.answer},'back'),el('hr'));
      if(!mode || mode==='listen' || mode==='spell' || mode==='gap' || mode==='judge') {
        box.append(content.side(c,'front'),el('hr'));
      }
      if(c.verdict)box.append(el('b',c.verdict==='正确'?'good':'red',c.verdict));
      if(mode!=='condition')box.append(content.side(c,mode==='reverse'?'front':'back'));
      if(c.detail) {
        if(c.kind==='formula')box.append(el('small','detail-name','适用条件'));
        box.append(content.side(c,'detail'));
      }
      if(!mode && c.gap)box.append(content.side(c,'gap'));
      if(c.source)box.append(el('small','citation',c.source));
      return;
    }
    const word=el('div','word',c.front);word.lang='en';
    box.append(word,el('div','ipa','/'+c.r+'/'),el('div','meaning',c.back));
    if (c.ex) box.append(el('div','example',c.ex));
    if (c.phrase) box.append(el('div',c.ex?'pair':'example',c.phrase));
    if (c.pair) box.append(el('div','pair','辨析 · '+c.compare));
  }
  const controls = disable => {
    for(const b of document.querySelectorAll('[data-rate]')) b.disabled=disable;
  };
  function draw() {
    const s=session, c=current();
    if (!s || !c) return;
    stopSound();gesture=null;
    const card=$('card'),face=$('front'), back=$('answer');
    // Never render the next gloss behind a rotating face. Populate it only
    // when this exact card is deliberately revealed.
    card.className='reset';back.replaceChildren();back.setAttribute('aria-hidden','true');
    face.scrollTop=back.scrollTop=0;
    face.replaceChildren();face.setAttribute('aria-hidden','false');
    card.setAttribute('aria-pressed','false');
    $('stamp').replaceChildren();
    flipped=false;busy=false;controls(true);
    $('deckTitle').textContent=s.chapter || (isCustom()?deckTitle():s.title);
    const record=state(c);
    const retryTask=s.round===2 && s.first.find(item=>idOf(item.c)===idOf(c))?.task;
    let mode=s.override||retryTask||F.pickPrompt(c,s.mode,record);
    if(s.practice && s.mode==='mixed' && !s.override && !record && !retryTask) {
      const options=F.prompts(c).filter(k=>k!=='listen');
      mode=options[s.pos%options.length];
    }
    s.presented=mode;
    s.verdict='';
    $('holder').classList.toggle('general',!!c.id);
    $('study').querySelector('[data-action=speak]').hidden=!c.w;
    $('skipText').textContent=c.id?'跳过卡片':'跳过熟词';
    const pending = state(c)?.pending && state(c)?.last===F.day() && !s.practice;
    $('round').textContent=s.round===2 || pending ? (isCustom()?'错题二刷':'错词二刷') : s.practice ? '自由练习' : '首轮';
    $('remaining').textContent='剩余 '+(s.queue.length-s.pos)+' / '+s.queue.length;
    $('undo').disabled=!lastAction;
    $('modeBtnLabel').textContent=taskName(c,mode);
    $('modeBtn').hidden=F.prompts(c).length===1;
    $('taskKind').textContent=F.KINDS[c.kind];
    $('modeBtn').setAttribute('aria-label','切换学习方式，当前'+$('modeBtnLabel').textContent);
    $('modeBtn').setAttribute('aria-haspopup','dialog');
    $('skipBtn').hidden=s.practice;
    $('spellingInput').value='';
    $('judgment').hidden=mode!=='judge';
    for(const b of $('judgment').children)b.disabled=false;
    $('spelling').hidden=!typed(mode);
    $('spellingInput').placeholder=mode==='gap'?'填写答案':'输入英文拼写';
    $('spellingInput').setAttribute('aria-label',mode==='gap'?'填空答案':'你的拼写');
    $('spellingInput').disabled=false;
    $('spelling').querySelector('button').disabled=false;
    if (mode==='gap') {
      // Keep a Chinese blank on a single line, including on narrow phones.
      const prompt=F.gapFor(c).prompt.replaceAll('＿＿＿','＿\u2060＿\u2060＿');
      face.append(content.side({front:prompt},'front'));
    } else if (mode==='condition') {
      face.append(content.side(c,'back'),el('div','question-cue','这个公式在什么条件下成立？'));
    } else if (mode==='judge') {
      face.append(content.side(c,'front'));
    } else if (mode==='listen') {
      const icon=el('div','listen');
      icon.innerHTML='<svg class="icon"><use href="#i-sound"/></svg>';
      face.append(icon,el('div','meaning','听音回想单词'));
      if(canSpeak()) speak(c);
      else toast('语音不可用，点击下方切换练习方式');
    } else if (mode==='read' && c.kind==='vocabulary' && !c.frontImage) {
      const word=el('div','word'+(c.front.length>12?' long':''),c.front);word.lang='en';face.append(word);
    } else if (c.kind==='vocabulary' && mode!=='read') {
      face.append(content.side({...c,back:meaningPrompt(c)},'back'));
    } else {
      face.append(content.side(c,mode==='reverse'?'back':'front'));
    }
    const hint=typed(mode)||mode==='judge'?'查看答案':'轻点翻面';
    face.append(el('div','flip-tip',hint));
    card.setAttribute('aria-label',face.textContent||'配图，轻点翻面');
    void card.offsetWidth;
    card.classList.remove('reset');
    reveal(face,10);
    progress($('squares'),s.queue,s.ratings,s.pos);
    if (document.activeElement!==$('spellingInput')) card.focus({preventScroll:true});
  }
  function turn(show) {
    const c=current();
    if (!c) return;
    const card=$('card'), back=$('answer'), front=$('front');
    flipped=show;
    const mode=studyMode();
    if (show) answerContent(back,c,typed(mode)?$('spellingInput').value.trim():session.verdict);
    for(const b of $('judgment').children)b.disabled=show;
    front.setAttribute('aria-hidden',String(show));back.setAttribute('aria-hidden',String(!show));
    card.setAttribute('aria-pressed',String(show));
    card.setAttribute('aria-label',(show?back:front).textContent||'配图');
    card.classList.toggle('flipped',show);
    controls(!show || busy);
    if (typed(mode)) {
      $('spellingInput').disabled=show;
      $('spelling').querySelector('button').disabled=show;
      if(show) card.focus({preventScroll:true});
    }
  }
  function flip() { if (!busy && current() && !panel.open) turn(!flipped); }
  $('card').addEventListener('click', flip);
  $('judgment').addEventListener('click',e=>{
    const target=e.target.closest('[data-verdict]');
    if(!target || !current() || busy || flipped || studyMode()!=='judge')return;
    session.verdict=target.dataset.verdict;
    turn(true);
    $('card').focus({preventScroll:true});
  });
  $('spelling').addEventListener('submit',e=>{e.preventDefault();if (!flipped) flip();});
  function snapshot(s) {
    return { ...s, first:s.first.slice(), missed:s.missed.slice(), ratings:s.ratings.slice(), seen:new Map(s.seen) };
  }
  const marks = {
    wrong:'<path pathLength="100" d="M14 14L42 42"/><path pathLength="100" d="M42 14L14 42"/>',
    fuzzy:'<path pathLength="100" d="M28 11L48 44H8Z"/>',
    know:'<circle pathLength="100" cx="28" cy="28" r="20"/>'
  };
  function guard(d,s,c) {
    if(c.id) F.checkCard(selected(),c);
    if (db.data.epoch!==s.epoch || activeId!==s.deck || !F.same(F.get(d,c),s.seen.get(idOf(c))) || F.cardProgress(d,c).skipped.includes(idOf(c)))
      throw new Error('这张卡已在其他页面更新，进度已同步');
  }
  async function rate(k, swipe = false) {
    if (busy || !current() || panel.open || (!flipped && !swipe)) return;
    const s=session, c=current(), today=F.day();
    if (!s.practice && s.day!==today) { leave();toast('已跨天，今日任务已更新');return; }
    busy=true;controls(true);$('undo').disabled=true;
    const record={ c, k, today, before:s.seen.get(idOf(c)), session:snapshot(s) };
    const wasFront=!flipped;
    if(wasFront)turn(true);
    try {
      if (!s.practice) {
        await updateActive(d=>{
          guard(d,s,c);
          if (!record.before && s.title==='今日任务' && !F.build(cat,d,today).fresh.some(item=>idOf(item)===idOf(c)))
            throw new Error('今日计划已更新');
          const r=F.grade(d,c,k,today,s.presented);
          record.after=r.st;record.retry=r.retry;
        });
        s.seen.set(idOf(c),record.after);
      }
    } catch(err) { busy=false;leave();toast(err.message);return; }
    if (session!==s) return;
    lastAction=record;
    s.ratings[s.pos]=k;
    if(s.round===1) {
      // An interrupted retry has already contributed a wrong first answer today.
      s.first.push({c,task:s.presented,k:record.retry?'wrong':k});
      if(k==='wrong' && !record.retry) s.missed.push(c);
    }
    if(s.round===2 || record.retry) {
      s.retried++;
      if (k==='know') s.corrected++;
    }
    const play=()=>{
      if (session!==s) return;
      $('stamp').innerHTML='<svg viewBox="0 0 56 56">'+marks[k]+'</svg>';
      timer=setTimeout(()=>{ if(session===s){timer=null;advance();} },reduce()?110:555);
    };
    if(wasFront && !reduce()) timer=setTimeout(play,415);else play();
  }
  function advance() {
    const s=session;
    s.pos++; s.override=null;busy=false;
    if (s.pos===s.queue.length) {
      if (s.round===1 && s.missed.length) {
        s.queue=s.missed.slice();s.pos=0;s.round=2;s.ratings=[];
      } else return finish();
    }
    draw();
  }
  actions.undo=async()=>{
    if (!lastAction || busy) return;
    busy=true;const rec=lastAction;
    try {
      if (!rec.session.practice) {
        await updateActive(d=>{
          if (db.data.epoch!==rec.session.epoch || rec.session.deck!==activeId) throw new Error('存档已更新，无法撤销');
          if(rec.c.id) F.checkCard(selected(),rec.c);
          if (rec.skip) {
            d=F.cardProgress(d,rec.c);
            if (!d.skipped.includes(idOf(rec.c)) || !F.same(F.get(d,rec.c),rec.session.seen.get(idOf(rec.c))))
              throw new Error('这张卡已在别处更新，不能撤销');
            d.skipped=d.skipped.filter(w=>w!==idOf(rec.c));
          }
          else F.undoGrade(d,rec.c,rec);
        });
      }
      invalidate();close();
      session=rec.session;lastAction=null;
      view('study');draw();toast('已撤销，原进度已恢复');
    } finally { busy=false; }
  };
  actions.skip=async()=>{
    if (!current() || busy || session.practice) return;
    const s=session,c=current();
    busy=true;
    try {
      await updateActive(d=>{guard(d,s,c);F.cardProgress(d,c).skipped.push(idOf(c));});
      lastAction={skip:true,c,session:snapshot(s)};
      s.ratings[s.pos]='skipped';s.skipped++;
      toast('已跳过');advance();
    } finally { busy=false; }
  };
  function finish() {
    const s=session;
    invalidate();view('finish');
    const n=s.first.length, weak=s.first.filter(x=>x.k!=='know');
    $('finishTitle').textContent=(s.chapter || (isCustom()?deckTitle():s.title))+' · '+n+units();
    $('finishSub').textContent=[s.practice?'自由练习':'',
      s.retried?'二刷记住 '+s.corrected+' / '+s.retried:'',s.skipped?'跳过 '+s.skipped+units():''].filter(Boolean).join(' · ');
    $('finishSub').hidden=!$('finishSub').textContent;
    $('results').replaceChildren(...F.GRADES.map(k=>{
      const a=el('div');a.append(el('b',k==='wrong'?'red':'',s.first.filter(x=>x.k===k).length),el('small','',gradeLabel(k)));return a;
    }));
    progress($('reviewGrid'),s.first.map(x=>x.c),s.first.map(x=>x.k));
    const p=F.build(cat,data(),F.day());
    const following=!s.practice && s.title==='今日任务' && nextGroup(todayGroups(F.day(),p));
    $('nextDeck').hidden=!following;
    if(following) $('nextDeck').querySelector('span').textContent='下一组 · '+following.name;
    const manual=!data().settings.inPlan && db.data.settings.inPlan!==undefined;
    const status=p.queue.length ? '今日仍有 '+(p.dueCount+p.fresh.length)+units() :
      following || manual ? '本组已完成' : '今日计划已完成';
    $('dueLine').textContent=!n ? '可在「已跳过」中恢复' : s.practice ? '' :
      status+' · 明日待复习 '+forecast()[0]+units();
    $('dueLine').hidden=!$('dueLine').textContent;
    $('retry').hidden=!weak.length || weak.length===n;
    $('retryLabel').textContent='只练红灰格 · '+weak.length+units();
    document.querySelector('[data-action="again"]').hidden=!n;
    $('endUndo').hidden=!lastAction;
    $('return').focus({preventScroll:true});
  }
  function replay(weak) {
    if (!session) return;
    const cards=session.first.filter(x=>!weak || x.k!=='know').map(x=>x.c);
    begin(cards,weak?'红灰格复习':'再练本轮',true,session.chapter,session.mode);
  }
  actions.retry=()=>replay(true);
  actions.again=()=>replay(false);

  // Word details stay contextual so the current card, search or filter survives.
  function entry(c,back,reviewOnly=false) {
    if (busy) return;
    const st=state(c), skipped=skips().includes(idOf(c));
    const box=el('div','entry');
    answerContent(box,c);
    const stats=st ? note('共评 '+st.seen+' 次 · 答错 '+st.misses+' 次'+
      (st.lastMiss?' · 最近错于 '+dateText(st.lastMiss):'')+
      (skipped?' · 已跳过':st.due<=F.day()?' · 待复习':' · '+dateText(st.due)+' 复习')) : note(skipped?'已跳过':'未学习');
    const chapter=selected()?.chapters?.find(ch=>ch.id===c.chapterId);
    stats.textContent=[F.KINDS[c.kind],chapter?.name,stats.textContent].filter(Boolean).join(' · ');
    const history=el('div','task-history');
    for(const [k,r] of Object.entries(st?.tasks||{})){
      history.append(row(el('span','',taskName(c,k)),el('small','',r.seen+' 次 · 错 '+r.misses+' 次')));
    }
    const audio=c.id ? (reviewOnly?null:button('编辑卡片',()=>workshop.edit(c))) : button('听发音',()=>speak(c));
    const other=reviewOnly ? null : button(skipped?'恢复学习':c.id?'跳过卡片':'跳过熟词',async()=>{
      await updateActive(d=>{
        if(c.id) F.checkCard(selected(),c);
        d=F.cardProgress(d,c);
        d.skipped=d.skipped.filter(w=>w!==idOf(c));
        if (!skipped) d.skipped.push(idOf(c));
      });
      renderHome();if (back) back(); else {close(); if(route==='library')books();}
    });
    modal(c.id?'卡片详情':'词卡回看',box,stats,history.childElementCount&&history,other?row(audio,other):audio,
      !reviewOnly && !skipped && button(c.id?'单卡加练':'单词加练',()=>begin([c],c.id?'单卡加练':'单词加练',true),'primary'),
      reviewOnly && back && button('返回列表',back,'link'));
  }
  function notebook(type='active',query='',tabs=el('div','choices')) {
    const skip=new Set(skips());
    const errors=cat.all.filter(c=>state(c)?.misses && !skip.has(idOf(c))).sort((a,b)=>state(b).lastMiss-state(a).lastMiss || state(b).misses-state(a).misses);
    const active=errors.filter(c=>state(c).lapse);
    const words=type==='skip'?skips().map(byName):type==='active'?active:errors;
    const list=el('div'),search=el('input'),go=button('',()=>begin(matches,isCustom()?'错题加练':'错词加练',true),'primary');
    search.type='search';search.placeholder=isCustom()?'搜索卡片':'搜索单词或释义';search.setAttribute('aria-label',search.placeholder);search.value=query;
    let matches;
    const drawList=()=>{
      matches=filtered(words,search.value);
      wordList(list,matches,c=>entry(c,()=>{close();notebook(type,search.value);}),search.value?'没有匹配项':type==='skip'?'暂无跳过记录':type==='active'?'暂无待巩固内容':'暂无错误记录');
      go.hidden=!matches.length;
      go.querySelector('span').textContent='加练 '+matches.length+units();
    };
    search.addEventListener('input',drawList);
    drawList();
    const keepFocus = tabs.contains(document.activeElement);
    fillPage(
      type!=='skip' && choices([['active','待巩固 '+active.length],['all',(isCustom()?'全部错题 ':'全部错词 ')+errors.length]],type,k=>notebook(k,search.value,tabs),tabs,isCustom()?'错题筛选':'错词筛选'),
      (words.length || query) && fieldFor(search),type!=='skip' && go,list);
    if (keepFocus) tabs.querySelector('[aria-checked=true]').focus({preventScroll:true});
  }
  renderFeature.errors=()=>{
    const skip=new Set(skips());
    const active=cat.all.some(c=>state(c)?.lapse && !skip.has(idOf(c)));
    notebook(active?'active':'all');
  };
  renderFeature.skipped=()=>notebook('skip');
  function shuffle(items) {
    const out=items.slice();
    for (let i=out.length-1;i>0;i--) {
      const j=Math.floor(Math.random()*(i+1));
      [out[i],out[j]]=[out[j],out[i]];
    }
    return out;
  }
  // One question per pair. This optional drill does not grade a scheduled card.
  const pairs=english.all.filter(c=>c.pair && c.w<c.pair);
  function startPairs(){
    drill(shuffle(pairs.map(c=>Math.random()<.5?c:english.byWord.get(c.pair))));
  }
  renderFeature.pairs=startPairs;
  function drill(words) {
    let index=0;
    const mistakes=[];
    function next() {
      if (index===words.length) {
        fillPage(el('h3','', '答对 '+(words.length-mistakes.length)+' / '+words.length+' 题'),
          ...mistakes.map(c=>note(c.phrase+' · '+c.compare)),
          mistakes.length && button('重练错题',()=>drill(shuffle(mistakes)),'primary'),
          button('再来一组',startPairs,mistakes.length?'outline':'primary'));
        return;
      }
      const c=words[index++];
      const prompt=el('div','cloze',c.cloze);prompt.lang='en';
      const options=el('div','alternatives');
      const feedback=el('div','explanation');
      feedback.setAttribute('aria-live','polite');
      const proceed=button(index===words.length?'查看结果':'下一题',next,'primary');
      proceed.hidden=true;
      const pick=word=>{
        if(!proceed.hidden)return;
        const ok=word===c.w;
        if(!ok)mistakes.push(c);
        for(const b of options.children){
          b.disabled=true;
          b.classList.add(b.textContent===c.w?'right':ok?'unchosen':'mistake');
        }
        prompt.textContent=c.cloze.replace('____',c.w);
        feedback.append(el('b',ok?'good':'red',ok?'答对了':'应选 '+c.w),note(c.phrase),note(c.compare));
        proceed.hidden=false;reveal(feedback);
        proceed.focus({preventScroll:true});
        proceed.scrollIntoView?.({block:'nearest'});
      };
      for (const w of shuffle([c.w,c.pair])) options.append(button(w,()=>pick(w)));
      fillPage(note('第 '+index+' / '+words.length+' 题'),prompt,options,feedback,proceed);
      if (index>1) { window.scrollTo(0,0); reveal(prompt,10); }
      options.firstElementChild.focus({preventScroll:true});
    }
    next();
  }
  function forecast() {
    const days=Array(7).fill(0), skip=new Set(skips()), today=F.day();
    for (const c of cat.all) {
      const st=state(c);
      if (!st || skip.has(idOf(c))) continue;
      const diff=st.due-today;
      if (diff>=1 && diff<=7) days[diff-1]++;
    }
    return days;
  }
  function calendar(selected=F.day(), focus) {
    const date=F.dateOf(selected),y=date.getUTCFullYear(),m=date.getUTCMonth();
    const first=new Date(Date.UTC(y,m,1));
    const offset=(first.getUTCDay()+6)%7;
    const length=new Date(Date.UTC(y,m+1,0)).getUTCDate();
    const shift=delta=>calendar(Date.UTC(y,m+delta,1)/86400000,delta<0?'prev':'next');
    const head=row(button('上月',()=>shift(-1),'link'), button(y+' 年 '+(m+1)+' 月',()=>calendar(F.day(),'reset'),'quiet'),button('下月',()=>shift(1),'link'));
    head.children[1].setAttribute('aria-label',y+' 年 '+(m+1)+' 月，返回今天');
    const grid=el('div','calendar');
    for (const name of '一二三四五六日') grid.append(el('small','',name));
    for (let i=0;i<offset;i++) grid.append(el('span'));
    for (let j=1;j<=length;j++) {
      const day=Date.UTC(y,m,j)/86400000;
      const n=F.total(F.dayStats(data(),day));
      const b=button(j,()=>calendar(day,'day'),(n?'has ':'')+(day===F.day()?'today':''));
      b.append(el('b','',n||''));
      b.setAttribute('aria-pressed',String(day===selected));
      b.setAttribute('aria-label',dateText(day)+' 已学 '+n+units());
      grid.append(b);
    }
    const d=F.dayStats(data(),selected), done=F.total(d);
    const summary=done ? (isCustom()?'新卡 ':'新词 ')+d.fresh+'，复习 '+(done-d.fresh)+
      (isCustom()?'，首次记得 ':'，首次认识 ')+Math.round(d.know*100/done)+'%' : '暂无正式学习记录';
    const detail=note(dateText(selected)+' · '+summary);
    detail.setAttribute('role','status');
    const graph=el('div','forecast');
    const days=forecast(),max=Math.max(1,...days);
    days.forEach((n,i)=>{
      const bar=el('span'),shape=el('i');
      shape.style.height=Math.max(2,n/max*55)+'px';
      const at=F.dateOf(F.day()+i+1);
      bar.append(String(n),shape,el('small','',i===0?'明日':(at.getUTCMonth()+1)+'/'+at.getUTCDate()));graph.append(bar);
    });
    head.classList.add('month');
    fillPage(head,grid,detail,el('h3','','未来七天待复习'),graph);
    if (focus==='prev' || focus==='next') reveal(grid,focus==='prev'?-12:12);
    (focus==='day' ? grid.querySelector('[aria-pressed=true]') : head.children[{prev:0,reset:1,next:2}[focus]])?.focus({preventScroll:true});
  }
  renderFeature.calendar=()=>calendar();
  function hasProgress() {
    return db.invalid || F.hasData(db.data);
  }
  function download() {
    if (!hasProgress()) return toast('暂无学习进度可导出');
    const a=el('a');
    const url=URL.createObjectURL(new Blob([db.raw],{type:'application/json'}));
    a.href=url;
    a.download='fangge-cards-'+(db.invalid?'raw-':'')+new Date().toISOString().replace(/[:.]/g,'-')+'.json';
    document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),12000);
  }
  function describe(doc) {
    const decks=doc.collections.filter(d=>d.id!==F.SUPPLEMENT);
    const cards=decks.reduce((n,d)=>n+d.cards.length,0);
    const added=F.supplement(doc)?.cards.length;
    return '六级已学 '+F.count(doc)+' 词'+(added?'，补充卡片 '+added+' 张':'')+'，自建 '+decks.length+' 组共 '+cards+' 张';
  }
  function preview(dbNext,verb,rev) {
    const reset=verb==='清空';
    const confirm=button('确认'+verb,async()=>{
      confirm.disabled=true;
      try {
        await db.replace(dbNext,rev);
        warning('');close();selectDeck(activeId);setSearch(false);renderHome();if (route==='backup' && !session) renderFeature.backup();
        toast('已'+verb+'，可在备份中查看历史记录');
      } finally { confirm.disabled=false; }
    },'outline danger');
    modal(verb+'进度',note('本机 · '+describe(db.data)),
      reset ? note('将重置所有卡组的进度、已跳过记录和每日计划，保留卡片与图片。') : note('恢复后 · '+describe(dbNext)),
      note('将替换本机存档。仅保留一份替换前快照，建议先导出。'),
      hasProgress() && button('先导出本机备份',download),row(button('取消',close),confirm));
  }
  function readBackup(raw,legacy=false) {
    const parsed=F.parse(raw,english,{legacy});
    if (legacy || JSON.parse(raw).version<3) parsed.collections=db.data.collections;
    return parsed;
  }
  function clearProgress() {
    const next=F.blank();
    next.collections=db.data.collections.map(deck=>({...deck,progress:F.emptyProgress()}));
    preview(next,'清空',db.data.revision);
  }
  let importRev, importRoute;
  $('file').addEventListener('change',safe(async e=>{
    const f=e.target.files[0];e.target.value='';
    if(!f)return;
    if(f.size>16*1024*1024)return toast('文件超过 16 MB，请检查是否为进度文件');
    const text=await f.text();
    if (route==='backup' && importRoute===routeVersion && !session) preview(readBackup(text),'恢复',importRev);
  }));
  renderFeature.backup=()=>{
    const home=!session;
    const items=[note('卡片、配图和进度只保存在当前浏览器，换设备前请导出。'),
      hasProgress() ? button(db.invalid?'导出原始记录':'导出完整备份',download,'primary') : note('暂无学习进度可导出')];
    if (home && !db.temporary) {
      items.push(button('导入备份',()=>{ importRev=db.data.revision;importRoute=routeVersion;$('file').click(); }));
      const backups=[];
      for(const [key,name] of [[F.DAILY,'上个学习日'],[F.SAFETY,'上次替换前'],[F.V3,'卡片系统 2.0 升级前'],[F.PREVIOUS,'升级前六级进度'],[F.LEGACY,'旧版原始进度']]) {
        try {
          const raw=db.backup(key);
          if(!raw)continue;
          const prev=readBackup(raw,key===F.LEGACY),rev=db.data.revision;
          const b=button('',()=>preview(prev,'恢复',rev),'backup');
          const info=el('span','',name);
          info.append(el('small','',describe(prev)+(prev.updated?' · '+new Date(prev.updated).toLocaleDateString('zh-CN'):'')));
          b.append(info,el('span','red','预览'));backups.push(b);
        } catch { /* A damaged snapshot must not block exporting valid progress. */ }
      }
      if (backups.length) items.push(el('h3','','本机快照'),...backups);
      items.push(backups.length && note('清除浏览器数据也会删除快照。'),
        hasProgress() && button('清空所有学习进度',clearProgress,'link'));
    }
    if(home)fillPage(...items);else modal('备份与恢复',...items);
  };
  actions.backup=()=>session ? renderFeature.backup() : navigate('backup');
  document.addEventListener('click',safe(async e=>{
    const b=e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.rate) return rate(b.dataset.rate);
    const fn=actions[b.dataset.action];
    if (!fn || (busy && fn!==leave && fn!==close)) return;
    await fn();
  }));
  document.addEventListener('keydown',safe(async e=>{
    if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.repeat || panel.open || !session) return;
    if (e.key==='Escape'){e.preventDefault();leave();return;}
    if (e.target.matches?.('input,textarea,select,[contenteditable]')) return;
    if (e.key.toLowerCase()==='z'){e.preventDefault();return actions.undo();}
    if (!$('finish').hidden) {
      if (e.key.toLowerCase()==='r') replay(false);
      return;
    }
    if (['Enter',' '].includes(e.key) && !e.target.closest('button')){e.preventDefault();flip();}
    if (['1','2','3'].includes(e.key)) {e.preventDefault();await rate(F.GRADES[Number(e.key)-1]);}
  }));
  document.addEventListener('touchstart',e=>{
    gesture=null;
    if (!session || panel.open || e.touches.length!==1) return;
    const t=e.touches[0], edge=t.clientX<=24;
    const scroll=e.target.closest('.rich .katex-display') || e.target.closest('.rich p,.rich table,.rich pre');
    if(!edge && scroll && scroll.scrollWidth>scroll.clientWidth+1)return;
    const face=e.target.closest('.general .face');
    if (edge || (!busy && e.target.closest('#card'))) gesture={x:t.clientX,y:t.clientY,edge,scroll:face && face.scrollHeight>face.clientHeight+1};
  },{passive:true});
  document.addEventListener('touchmove',e=>{
    if (!gesture || e.touches.length!==1) {gesture=null;return;}
    const dx=e.touches[0].clientX-gesture.x,dy=e.touches[0].clientY-gesture.y;
    if (!gesture.edge && (Math.abs(dx)>Math.abs(dy) || (!gesture.scroll && dy>0)) && e.cancelable) e.preventDefault();
  },{passive:false});
  document.addEventListener('touchcancel',()=>{gesture=null;},{passive:true});
  document.addEventListener('touchend',safe(async e=>{
    const g=gesture;gesture=null;
    if (!g || panel.open || !session || !e.changedTouches.length) return;
    const t=e.changedTouches[0],dx=t.clientX-g.x,dy=t.clientY-g.y;
    if (g.edge) {
      if (dx>=52 && dx>Math.abs(dy)*1.2)leave();
      return;
    }
    if (busy || !current() || (!flipped && (typed(studyMode()) || studyMode()==='judge')))return;
    const verdict=Math.abs(dx)>Math.abs(dy)*1.15 && Math.abs(dx)>=44 ? (dx<0?'wrong':'know') :
      !g.scroll && dy>=62 && dy>Math.abs(dx)*1.15?'fuzzy':null;
    if (verdict) {
      if(e.cancelable)e.preventDefault();
      await rate(verdict,true);
    }
  }),{passive:false});
  function sync() {
    const oldId=activeId,changed=refresh(), today=F.day();
    if(changed && !session && oldId!==activeId) {
      close();navigate('library');return;
    }
    const sessionChanged=session && (session.deck!==activeId || session.epoch!==db.data.epoch);
    if (session && !busy && (sessionChanged || (!session.practice && current() && session.day!==today))) {
      leave();toast('日期或存档已更新，请继续学习');
    } else if (!session && (changed || renderedDay!==today)) {
      renderHome();
      if (route==='library') books();
      else if (changed && ['backup','skipped','errors','calendar'].includes(route)) renderFeature[route]();
    }
  }
  window.addEventListener('storage',e=>{ if(e.key===F.KEY || e.key===null)sync(); });
  window.addEventListener('pageshow',sync);
  window.addEventListener('focus',sync);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync();else stopSound();});
  setInterval(()=>{if(!document.hidden && F.day()!==renderedDay)sync();},30000);
  window.addEventListener('beforeunload',e=>{
    if (db.temporary && db.data.revision) {e.preventDefault();e.returnValue='';}
  });
  const workshop=window.createWorkshop({
    db,selected,el,row,button,fieldFor,modal,toast,safe,panel,choices,activate:id=>{
      if(!id && !isCustom() && F.supplement(db.data))expanded.add(F.SUPPLEMENT);
      activateDeck(id);
    }
  });
  Object.assign(actions,{
    newDeck:()=>workshop.create(search.value.trim().slice(0,48)),newCard:()=>workshop.edit(),
    manageDeck:workshop.manage,importCards:workshop.importCards,aiCards:workshop.aiCards,
    newChapter:()=>workshop.assign(true),organize:workshop.organize
  });
  if (route !== 'home' && route !== 'library') renderHome();
  showRoute();
  // Pin v1 remaining days on first use, even if this visit ends before grading.
  if (db.needsMigration) db.update(()=>{}).catch(err=>warning(err.message));
  if ('serviceWorker' in navigator && location.protocol!=='file:') {
    navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'})
      .catch(()=>toast('离线缓存未启用，进度仍保存在本机'));
  }
})();
