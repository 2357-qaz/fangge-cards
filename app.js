(() => {
  'use strict';
  const F = window.Fangge, cat = F.catalog(FANGGE_BANK);
  const $ = id => document.getElementById(id);
  const actions = {};
  const names = {read:'英译中', reverse:'中译英', listen:'听音', spell:'拼写'};
  const filters = {all:'全部词库 · 进阶优先', advanced:'只学进阶词', core:'只学真题核心词', original:'只学原六级词库'};
  const labels = {skipped:'已跳过', wrong:'不认识', fuzzy:'眼熟', know:'认识'};
  const modes = Object.entries(names);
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
  const db = F.repository(cat, disk, navigator.locks, warning);
  const data = () => db.data;
  const state = c => F.get(data(),c);
  const byName = name => cat.byWord.get(name);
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
    (panel.open ? panel : document.body).append(t);
    t.textContent = text;
    t.hidden = false;
    reveal(t);
    toastHandle = setTimeout(() => { t.hidden = true; }, 3000);
  }
  function modal(title,...items) {
    $('panelTitle').textContent = title;
    body.replaceChildren(...items.filter(Boolean));
    if (!panel.open) panel.showModal();
    else reveal(body);
    panel.scrollTop = 0;
  }
  function close() { if (panel.open) panel.close(); }
  actions.close = close;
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
    const previous=box.querySelector('[aria-checked=true]');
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
  function formLabel(title, input) {
    const label=el('label','',title);
    label.append(fieldFor(input));
    return label;
  }
  const features = {
    errors:'错词本', skipped:'已跳过的熟词', calendar:'学习日历',
    pairs:'易混词填空', plan:'每日计划', backup:'备份与恢复'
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
    if (!from || from.key===to.key || reduce() || !to.node.animate) return;
    const bounds=from.node.getBoundingClientRect();
    let old=from.node;
    if (old===$('feature')) {
      // All feature routes share the same outlet. Move its contents once
      // so the next render can fill it immediately, even on fast taps.
      old=$('outgoing');
      old.querySelector('h1').textContent=$('featureTitle').textContent;
      old.querySelector('.page-body').replaceChildren(...pageBody.childNodes);
    }
    old.inert=true;
    old.dataset.leaving='';
    old.dataset.glassSkip='';
    for (const prop of ['top','left','width']) old.style.setProperty('--old-'+prop,bounds[prop]+'px');

    const across=!from.playing && !to.playing && from.tab!==to.tab;
    const back=(from.playing && !to.playing) || parentTab[from.key]===to.key || from.key==='finish';
    const sign=across ? Math.sign(tabIndex(to.tab)-tabIndex(from.tab)) : 0;
    const travel=Math.min(Math.max(0,bounds.left-2),46)*sign;
    const enter=across ? 'translateX('+travel+'px)' :
      back ? 'translateY(-8px) scale(.98)' : 'translateY(18px) scale(.98)';
    const exit=across ? 'translateX('+(-travel*.76)+'px)' :
      back ? 'translateY(18px) scale(.98)' : 'translateY(-8px) scale(.98)';

    // A child remembers the tap that opened it. Back closes toward the same
    // point, unless a resize, scrolling or a direct link made it irrelevant.
    const mask=window.CSS?.supports('mask-clip','no-clip') && !matchMedia('(forced-colors: active)').matches;
    if (tap && parentTab[to.key]===from.key) to.origin={...tap,width:innerWidth};
    const origin=back && parentTab[from.key]===to.key ? from.origin : to.origin;
    const radial=mask && origin?.width===innerWidth && origin.y<innerHeight &&
      CSS.supports('mask-composite','exclude') && (!back || !window.scrollY);
    const wipe=mask && across;

    // Only a narrow feathered strip blends text. Keep the edges aligned
    // to the viewport instead of stretching one page to fit the other.
    function frames(incoming,start,end) {
      if (radial) {
        const x=origin.x-bounds.left;
        const y=origin.y-bounds.top-(incoming ? window.scrollY : 0);
        const reach=Math.hypot(Math.max(x,bounds.width-x),Math.max(origin.y,innerHeight-origin.y))*1.25;
        const inside=incoming!==back;
        const edge=(r,transform)=>({
          transform, maskRepeat:'no-repeat', maskClip:'no-clip',
          maskImage:'radial-gradient(closest-side,black 82%,transparent)'+(inside?'':',linear-gradient(black,black)'),
          maskComposite:inside?'add':'exclude',
          maskPosition:(x-r)+'px '+(y-r)+'px,50% 50%',
          maskSize:2*r+'px '+2*r+'px,calc(100% + 100px) calc(100% + 100px)'
        });
        return [edge(back?reach:1,start),edge(back?1:reach,end)];
      }
      if (wipe) {
        const edge=(right,transform)=>({
          transform, maskRepeat:'no-repeat', maskClip:'no-clip',
          maskImage:'linear-gradient('+(sign>0?'to right':'to left')+','+
            (incoming?'transparent 43%,black 54%':'black 46%,transparent 57%')+')',
          maskSize:'280% calc(100% + 100px)', maskPosition:right?'100% 50%':'0% 50%'
        });
        return [edge(sign<0,start),edge(sign>0,end)];
      }
      return [{opacity:incoming?0:1,transform:start},{opacity:incoming?1:0,transform:end}];
    }
    const shared=radial ? {duration:slideMs(back?285:350),easing:back?'cubic-bezier(.5,0,.35,1)':'cubic-bezier(.25,.45,.3,1)'} :
      wipe ? {duration:slideMs(300),easing:'cubic-bezier(.32,.12,.23,1)'} : null;
    const out=old.animate(frames(false,'none',exit),{
      ...(shared || {duration:slideMs(135),easing:'cubic-bezier(.28,.1,.48,1)'}),fill:'forwards'});
    const incoming=to.node.animate(frames(true,enter,'none'),
      shared || {duration:slideMs(270),delay:slideMs(64),easing:'cubic-bezier(.22,.8,.24,1)',fill:'backwards'});
    let wave;
    if (radial && !back) {
      wave=el('div','tap-wave');
      wave.setAttribute('aria-hidden','true');
      wave.dataset.glassSkip='';
      wave.style.left=origin.x+'px';
      wave.style.top=origin.y+'px';
      document.body.append(wave);
      wave.animate([{transform:'scale(.08)',opacity:.9},{transform:'scale(.56)',opacity:.68,offset:.55},{transform:'scale(1)',opacity:0}],
        {duration:slideMs(330),easing:'cubic-bezier(.2,.55,.33,1)',fill:'forwards'});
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
      wave?.remove();
    }
    stopMotion=stop;
    incoming.onfinish=stop;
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
    const sub = features[route];
    const target = sub ? 'feature' : route;
    view(target,tap);
    const tab = parentTab[route] || route;
    const prev = $('tabs').dataset.selection;
    $('featureTitle').textContent = sub || '';
    $('feature').setAttribute('aria-labelledby','tab-'+tab);
    for (const parent of ['home','library']) {
      $('tab-'+parent).setAttribute('aria-controls',sub && tab===parent ? 'feature' : parent);
    }
    document.title = route === 'home' ? '方格记忆卡' : (sub || '词库') + ' · 方格记忆卡';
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
    if (a.hash.slice(1)!==route) navigate(a.hash.slice(1),false,e.detail ? {x:e.clientX,y:e.clientY} : null);
  });
  const renderFeature = {};
  function refresh() {
    try { return db.refresh(); }
    catch (err) { warning(err.message || '无法刷新本机进度'); return false; }
  }
  function wordList(container, words, onPick, empty = '暂无单词') {
    container.replaceChildren();
    if (!words.length) { container.append(el('p','empty',empty)); return; }
    let offset = 0;
    function appendBatch() {
      for (const c of words.slice(offset, offset+40)) {
        const st = state(c);
        const b = button('', () => onPick(c), 'wordline');
        const info = el('span');
        info.append(el('b','',c.w),el('small','',c.m));
        b.append(info);
        if (data().skipped.includes(c.w)) b.append(el('span','badge','已跳过'));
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
    const matches = words.filter(c => c.w.toLowerCase().includes(q) || c.m.toLowerCase().includes(q));
    const order = c => c.w.toLowerCase() === q ? 0 : c.w.toLowerCase().startsWith(q) ? 1 : 2;
    return matches.sort((a,b)=>order(a)-order(b));
  }
  const expanded = new Set(['advanced']);
  function books() {
    const list = $('books'), q = $('search').value.trim();
    if (q) return wordList(list,filtered(cat.all,q), c => entry(c), '没有找到匹配的单词');
    list.replaceChildren();
    const today = F.day(), dbNow = data(), skip = new Set(dbNow.skipped);
    for (const [series,name] of [['advanced','真题进阶'],['core','真题核心 · 新增'],['original','六级词库']]) {
      const section = el('details','paper'), title = el('summary','',name);
      section.open = expanded.has(series);
      section.addEventListener('toggle',()=>{
        if (!section.isConnected) return;
        if (section.open) expanded.add(series); else expanded.delete(series);
      });
      let n = 0,seen = 0;
      section.append(title);
      for (const deck of cat.groups.values()) {
        if (deck.cards[0].series !== series) continue;
        const plan = F.build(cat, dbNow, today, deck.id);
        const studied = deck.cards.filter(c=>state(c)).length;
        const active = deck.cards.filter(c=>!skip.has(c.w));
        n += deck.cards.length;
        seen += studied;
        const line = button('', () => fromDeck(deck.id), 'deck');
        const info = el('span');
        info.append(el('b','',deck.name.split(' · ').pop().replace('新增 ', '')+' 词'),
          el('small','', '已学 '+studied+' / '+deck.cards.length+' · 新词 '+plan.left));
        const text = !active.length ? '均已跳过' : plan.dueCount ? '待复习 '+plan.dueCount :
          plan.queue.length ? '学习' : '自由练习';
        line.disabled = !active.length;
        line.append(info,el('span','badge'+(plan.dueCount?' hot':''),text));
        section.append(line);
      }
      title.append(el('small','',seen+' / '+n));
      list.append(section);
    }
  }
  $('search').addEventListener('input',books);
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
    $('scope').textContent = {all:'进阶优先',advanced:'真题进阶',core:'真题核心',original:'六级词库'}[s.settings.filter];
    $('pairCount').textContent = pairs.length+' 组';
    $('subtitle').textContent = '已学 '+F.count(s)+' / '+cat.all.length;
    $('skippedBtnLabel').textContent = '已跳过 '+s.skipped.length;
    $('missCount').textContent = cat.all.filter(c=>state(c)?.misses && !s.skipped.includes(c.w)).length;
    const meta = (label,a,b) => {
      const span = el('span','metric');
      span.append(el('span','',label),el('b','',a));
      if (b !== undefined) span.append(el('span','goal','/ '+b));
      return span;
    };
    const total=Math.max(target,stats.fresh);
    $('summary').replaceChildren(meta('新词',stats.fresh,total),meta('待复习',p.dueCount));
    // Each square is one word. After a very long session keep the count exact
    // and cap the drawing at five rows, including on narrow screens.
    const grid=$('dailyGrid'), num=Math.min(total,100);
    const filled=Math.floor(num*stats.fresh/Math.max(1,total));
    grid.replaceChildren(...Array.from({length:num},(_,i)=>el('i',i<filled?'filled':'')));
    grid.hidden = !num;
    const detail=[];
    if (p.wrongCount>10) detail.push('待复习错词 '+p.wrongCount+'，本轮 10');
    if (p.retry.length) detail.push('待二刷 '+p.retry.length);
    if (!p.queue.length && !p.left && stats.fresh < target) detail.push('当前范围已无新词');
    $('detail').textContent=detail.join(' · ');
    $('detail').hidden=!detail.length;
    choices(modes,s.settings.mode,changeMode,$('modes'));
    $('startLabel').textContent = p.queue.length ? (done?'继续学习':'开始学习') : '暂无任务';
    $('start').disabled = !p.queue.length;
    $('extra').hidden = p.queue.length>0 || !p.left;
    if (!$('extra').hidden) $('extraLabel').textContent = '追加 '+Math.min(10,p.left)+' 词';
    $('start').hidden = !$('extra').hidden;
    $('homeTitle').textContent = !p.queue.length && done ? '今日已完成' : '今日任务';
    $('scope').hidden = !p.queue.length && done>0;
  }
  async function changeMode(k) {
    if (busy) return;
    if (k===data().settings.mode && (!session || k===session.mode)) return close();
    if (k==='listen' && !canSpeak()) { toast('此浏览器不支持朗读，请选择其他模式');return; }
    await db.update(d=>{d.settings.mode=k;});
    close();
    if (session && !$('study').hidden) {
      session.mode = k;
      draw();
    } else renderHome();
  }
  actions.mode = () => modal('学习方式', choices(modes,session.mode,changeMode));
  renderFeature.plan = () => {
    const version=routeVersion;
    const s = data().settings;
    const limit = el('input');
    Object.assign(limit,{type:'number',min:0,max:100,step:1,inputMode:'numeric',value:s.limit});
    const filter = el('select');
    for (const [key,name] of Object.entries(filters)) filter.add(new Option(name,key,false,s.filter===key));
    const save = button('保存计划', async()=>{
      if (!limit.value || !limit.checkValidity()) return toast('请输入 0 到 100 的整数');
      await db.update(d=>{
        d.settings.limit=Number(limit.value);
        d.settings.filter=filter.value;
        if (d.days[F.day()]) d.days[F.day()].extra=0;
      });
      renderHome();
      if (routeVersion===version) navigate('home');
      toast('每日计划已保存');
    },'primary');
    const backup=el('a','outline','备份与恢复');
    backup.dataset.glassHost='';
    backup.href='#backup';
    backup.id='backupBtn';
    const reset=data().days[F.day()]?.extra;
    fillPage(formLabel('每日新词',limit),formLabel('新词范围',filter),
      note('填 0 只复习。所有词库的到期词都会保留。'),
      reset && note('保存将取消今天剩余的追加名额。'),save,backup);
  };
  actions.extra = async()=>{
    await db.update(d=>{
      const today=F.day(), p=F.build(cat,d,today);
      if (!p.queue.length && p.left) {
        const s=d.days[today] ||= F.emptyDay();
        s.extra=Math.max(0,s.fresh-d.settings.limit)+Math.min(10,p.left);
      }
    });
    renderHome(); actions.start();
  };

  // Learning sessions store word references. Debounced callbacks belong to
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
  function begin(queue,title,practice=false) {
    if (busy || !queue.length) return;
    invalidate();close();
    const s=data();
    sessionOrigin=route;
    const backLabel=features[route] || (route==='library'?'词库':'今日');
    $('studyReturnLabel').textContent='‹ '+backLabel;
    $('returnLabel').textContent='返回'+backLabel;
    session = { queue:queue.slice(), title, practice, mode:s.settings.mode,
      epoch:s.epoch, day:F.day(), pos:0, round:1, ratings:[], first:[], missed:[], skipped:0,
      retried:0, corrected:0, seen:new Map(queue.map(c=>[c.w,state(c)])) };
    lastAction=null;view('study');draw();
  }
  actions.start = () => {
    refresh();
    const p = F.build(cat,data(),F.day());
    if (!p.queue.length) return renderHome();
    begin(p.queue,'今日任务');
  };
  function fromDeck(id) {
    refresh();
    const d=cat.groups.get(id), p=F.build(cat,data(),F.day(),id);
    if (p.queue.length) begin(p.queue,d.name);
    else begin(d.cards.filter(c=>!data().skipped.includes(c.w)),d.name,true);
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
      b.setAttribute('aria-label', k ? c.w+' · '+labels[k] : '第 '+(i+1)+' 张');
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
    return c.m.replace(/（[^）]*[a-zA-Z][^）]*）/g,'').replace(/[a-zA-Z]{3,}/g, w=>w.toLowerCase()===c.w.toLowerCase()?'…':w);
  }
  function answerContent(box,c,spelling) {
    box.replaceChildren();
    if (spelling) {
      const ok=spelling.toLowerCase()===c.w.toLowerCase();
      box.append(el('div','feedback'+(ok?' good':''),ok?'拼写正确':'你的拼写 · '+spelling));
    }
    const word=el('div','word',c.w);word.lang='en';
    box.append(word,el('div','ipa','/'+c.r+'/'),el('div','meaning',c.m));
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
    face.replaceChildren();face.setAttribute('aria-hidden','false');
    card.setAttribute('aria-pressed','false');
    $('stamp').replaceChildren();
    flipped=false;busy=false;controls(true);
    $('deckTitle').textContent=s.title;
    const pending = state(c)?.pending && state(c)?.last===F.day() && !s.practice;
    $('round').textContent=s.round===2 || pending ? '错词二刷' : s.practice ? '自由练习' : '首轮';
    $('remaining').textContent='剩余 '+(s.queue.length-s.pos)+' / '+s.queue.length;
    $('undo').disabled=!lastAction;
    $('modeBtnLabel').textContent=names[s.mode];
    $('modeBtn').setAttribute('aria-label','切换学习方式，当前'+names[s.mode]);
    $('modeBtn').setAttribute('aria-haspopup','dialog');
    $('skipBtn').hidden=s.practice;
    $('spellingInput').value='';
    $('spelling').hidden=s.mode!=='spell';
    $('spellingInput').disabled=false;
    $('spelling').querySelector('button').disabled=false;
    if (s.mode==='read') {
      const word=el('div','word'+(c.w.length>12?' long':''),c.w);word.lang='en';face.append(word);
    } else if (s.mode==='listen') {
      const icon=el('div','listen');
      icon.innerHTML='<svg class="icon"><use href="#i-sound"/></svg>';
      face.append(icon,el('div','meaning','听音回想单词'));
      if(canSpeak()) speak(c);
      else toast('语音不可用，点击下方切换练习方式');
    } else face.append(el('div','meaning',meaningPrompt(c)));
    const hint=s.mode==='spell'?'查看答案':'轻点翻面';
    face.append(el('div','flip-tip',hint));
    card.setAttribute('aria-label',face.textContent);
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
    if (show) answerContent(back,c,session.mode==='spell'?$('spellingInput').value.trim():'');
    front.setAttribute('aria-hidden',String(show));back.setAttribute('aria-hidden',String(!show));
    card.setAttribute('aria-pressed',String(show));
    card.setAttribute('aria-label',(show?back:front).textContent);
    card.classList.toggle('flipped',show);
    controls(!show || busy);
    if (session.mode==='spell') {
      $('spellingInput').disabled=show;
      $('spelling').querySelector('button').disabled=show;
      if(show) card.focus({preventScroll:true});
    }
  }
  function flip() { if (!busy && current() && !panel.open) turn(!flipped); }
  $('card').addEventListener('click', flip);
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
    if (d.epoch!==s.epoch || !F.same(F.get(d,c),s.seen.get(c.w)) || d.skipped.includes(c.w))
      throw new Error('这张卡已在其他页面更新，进度已同步');
  }
  async function rate(k, swipe = false) {
    if (busy || !current() || panel.open || (!flipped && !swipe)) return;
    const s=session, c=current(), today=F.day();
    if (!s.practice && s.day!==today) { leave();toast('已跨天，今日任务已更新');return; }
    busy=true;controls(true);$('undo').disabled=true;
    const record={ c, k, today, before:s.seen.get(c.w), session:snapshot(s) };
    const wasFront=!flipped;
    if(wasFront)turn(true);
    try {
      if (!s.practice) {
        await db.update(d=>{
          guard(d,s,c);
          if (!record.before && s.title==='今日任务' && !F.build(cat,d,today).fresh.includes(c))
            throw new Error('今日新词计划已更新');
          const r=F.grade(d,c,k,today);
          record.after=r.st;record.retry=r.retry;
        });
        s.seen.set(c.w,record.after);
      }
    } catch(err) { busy=false;leave();toast(err.message);return; }
    if (session!==s) return;
    lastAction=record;
    s.ratings[s.pos]=k;
    if(s.round===1) {
      // An interrupted retry has already contributed a wrong first answer today.
      s.first.push({c,k:record.retry?'wrong':k});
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
    s.pos++; busy=false;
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
        await db.update(d=>{
          if (d.epoch!==rec.session.epoch) throw new Error('存档已更新，无法撤销');
          if (rec.skip) {
            if (!d.skipped.includes(rec.c.w) || !F.same(F.get(d,rec.c),rec.session.seen.get(rec.c.w)))
              throw new Error('这张卡已在别处更新，不能撤销');
            d.skipped=d.skipped.filter(w=>w!==rec.c.w);
          }
          else F.undoGrade(d,rec.c,rec);
        });
      }
      invalidate();close();
      session=rec.session;session.mode=data().settings.mode;lastAction=null;
      view('study');draw();toast('已撤销，原进度已恢复');
    } finally { busy=false; }
  };
  actions.skip=async()=>{
    if (!current() || busy || session.practice) return;
    const s=session,c=current();
    busy=true;
    try {
      await db.update(d=>{guard(d,s,c);d.skipped.push(c.w);});
      lastAction={skip:true,c,session:snapshot(s)};
      s.ratings[s.pos]='skipped';s.skipped++;
      toast('已跳过');advance();
    } finally { busy=false; }
  };
  function finish() {
    const s=session;
    invalidate();view('finish');
    const n=s.first.length, weak=s.first.filter(x=>x.k!=='know');
    $('finishTitle').textContent=s.title+' · '+n+' 词';
    $('finishSub').textContent=[s.practice?'自由练习':'',
      s.retried?'二刷记住 '+s.corrected+' / '+s.retried:'',s.skipped?'跳过 '+s.skipped+' 词':''].filter(Boolean).join(' · ');
    $('finishSub').hidden=!$('finishSub').textContent;
    $('results').replaceChildren(...F.GRADES.map(k=>{
      const a=el('div');a.append(el('b',k==='wrong'?'red':'',s.first.filter(x=>x.k===k).length),el('small','',labels[k]));return a;
    }));
    progress($('reviewGrid'),s.first.map(x=>x.c),s.first.map(x=>x.k));
    const p=F.build(cat,data(),F.day());
    const next=forecast()[0];
    $('dueLine').textContent=n ? (s.practice?'':(p.queue.length?'今日仍有 '+(p.dueCount+p.fresh.length)+' 词':'今日计划已完成')+' · 明日待复习 '+next+' 词') : '可在「已跳过的熟词」中恢复';
    $('dueLine').hidden=!$('dueLine').textContent;
    $('retry').hidden=!weak.length || weak.length===n;
    $('retryLabel').textContent='只练红灰格 · '+weak.length+' 词';
    document.querySelector('[data-action="again"]').hidden=!n;
    $('endUndo').hidden=!lastAction;
    $('return').focus({preventScroll:true});
  }
  function replay(weak) {
    if (!session) return;
    const cards=session.first.filter(x=>!weak || x.k!=='know').map(x=>x.c);
    begin(cards,weak?'红灰格复习':'再练本轮',true);
  }
  actions.retry=()=>replay(true);
  actions.again=()=>replay(false);

  // Word details stay contextual so the current card, search or filter survives.
  function entry(c,back,reviewOnly=false) {
    if (busy) return;
    const st=state(c), skipped=data().skipped.includes(c.w);
    const box=el('div','entry');
    answerContent(box,c);
    const stats=st ? note('共评 '+st.seen+' 次 · 答错 '+st.misses+' 次'+
      (st.lastMiss?' · 最近错于 '+dateText(st.lastMiss):'')+
      (skipped?' · 已跳过':st.due<=F.day()?' · 待复习':' · '+dateText(st.due)+' 复习')) : note(skipped?'已跳过':'未学习');
    const audio=button('听发音',()=>speak(c));
    const other=reviewOnly ? null : button(skipped?'恢复学习':'跳过熟词',async()=>{
      await db.update(d=>{
        d.skipped=d.skipped.filter(w=>w!==c.w);
        if (!skipped) d.skipped.push(c.w);
      });
      renderHome();if (back) back(); else {close(); if(route==='library')books();}
    });
    modal('词卡回看',box,stats,other?row(audio,other):audio,
      !reviewOnly && !skipped && button('单词加练',()=>begin([c],'单词加练',true),'primary'),
      reviewOnly && back && button('返回列表',back,'link'));
  }
  function notebook(type='active',query='',tabs=el('div','choices')) {
    const skip=new Set(data().skipped);
    const errors=cat.all.filter(c=>state(c)?.misses && !skip.has(c.w)).sort((a,b)=>state(b).lastMiss-state(a).lastMiss || state(b).misses-state(a).misses);
    const active=errors.filter(c=>state(c).lapse);
    const words=type==='skip'?data().skipped.map(byName):type==='active'?active:errors;
    const list=el('div'),search=el('input'),go=button('',()=>begin(matches,'错词加练',true),'primary');
    search.type='search';search.placeholder='搜索单词或释义';search.setAttribute('aria-label',search.placeholder);search.value=query;
    let matches;
    const drawList=()=>{
      matches=filtered(words,search.value);
      wordList(list,matches,c=>entry(c,()=>{close();notebook(type,search.value);}),search.value?'没有匹配的词':type==='skip'?'还没有跳过的熟词':type==='active'?'当前没有未掌握的错词':'暂时没有错词记录');
      go.hidden=!matches.length;
      go.querySelector('span').textContent='加练 '+matches.length+' 词';
    };
    search.addEventListener('input',drawList);
    drawList();
    const keepFocus = tabs.contains(document.activeElement);
    fillPage(
      type!=='skip' && choices([['active','待巩固 '+active.length],['all','全部错词 '+errors.length]],type,k=>notebook(k,search.value,tabs),tabs,'错词筛选'),
      (words.length || query) && fieldFor(search),type!=='skip' && go,list);
    if (keepFocus) tabs.querySelector('[aria-checked=true]').focus({preventScroll:true});
  }
  renderFeature.errors=()=>{
    const active=cat.all.some(c=>state(c)?.lapse && !data().skipped.includes(c.w));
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
  const pairs=cat.all.filter(c=>c.pair && c.w<c.pair);
  function startPairs(){
    drill(shuffle(pairs.map(c=>Math.random()<.5?c:byName(c.pair))));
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
    const days=Array(7).fill(0), skip=new Set(data().skipped), today=F.day();
    for (const c of cat.all) {
      const st=state(c);
      if (!st || skip.has(c.w)) continue;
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
      const n=F.total(data().days[day]||F.emptyDay());
      const b=button(j,()=>calendar(day,'day'),(n?'has ':'')+(day===F.day()?'today':''));
      b.append(el('b','',n||''));
      b.setAttribute('aria-pressed',String(day===selected));
      b.setAttribute('aria-label',dateText(day)+' 已学 '+n+' 词');
      grid.append(b);
    }
    const d=data().days[selected]||F.emptyDay(), done=F.total(d);
    const detail=note(dateText(selected)+' · '+(done?'新词 '+d.fresh+'，复习 '+(done-d.fresh)+'，首次认识 '+Math.round(d.know*100/done)+'%':'暂无正式学习记录'));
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
    return db.invalid || !!F.count(data()) || !!data().skipped.length;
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
  function preview(dbNext,verb,rev) {
    const reset=verb==='清空';
    const confirm=button('确认'+verb,async()=>{
      confirm.disabled=true;
      try {
        await db.replace(dbNext,rev);
        warning('');close();renderHome();if (route==='backup' && !session) renderFeature.backup();
        toast('已'+verb+'，可在备份中查看历史记录');
      } finally { confirm.disabled=false; }
    },'outline danger');
    modal(verb+'进度',note('本机已学 '+F.count(data())+' 词 · '+(reset?'将清空学习记录、熟词和计划':'将恢复 '+F.count(dbNext)+' 词，已跳过 '+dbNext.skipped.length+' 词')),
      note('此操作会替换本机进度。保留一份操作前快照，下次替换时可能更新。建议先导出。'),
      hasProgress() && button('先导出本机进度',download),row(button('取消',close),confirm));
  }
  function prepareImport(raw,rev) {
    const parsed=F.parse(raw,cat);
    preview(parsed,'恢复',rev);
  }
  let importRev, importRoute;
  $('file').addEventListener('change',safe(async e=>{
    const f=e.target.files[0];e.target.value='';
    if(!f)return;
    if(f.size>5*1024*1024)return toast('文件超过 5 MB，请检查是否为进度文件');
    const text=await f.text();
    if (route==='backup' && importRoute===routeVersion && !session) prepareImport(text,importRev);
  }));
  renderFeature.backup=()=>{
    const home=!session;
    const items=[note('进度只保存在当前浏览器，换设备前请导出。'),
      hasProgress() ? button(db.invalid?'导出原始记录':'导出进度',download,'primary') : note('暂无学习进度可导出')];
    if (home && !db.temporary) {
      items.push(button('导入进度',()=>{ importRev=data().revision;importRoute=routeVersion;$('file').click(); }));
      const backups=[];
      for(const [key,name] of [[F.DAILY,'上个学习日'],[F.SAFETY,'上次替换前'],[F.LEGACY,'旧版原始进度']]) {
        try {
          const raw=db.backup(key);
          if(!raw)continue;
          const prev=F.parse(raw,cat,{legacy:key===F.LEGACY});
          const b=button('',()=>preview(prev,'恢复',data().revision),'backup');
          const info=el('span','',name);
          info.append(el('small','',F.count(prev)+' 词'+(prev.updated?' · '+new Date(prev.updated).toLocaleDateString('zh-CN'):'')));
          b.append(info,el('span','red','预览'));backups.push(b);
        } catch { /* A damaged snapshot must not block exporting valid progress. */ }
      }
      if (backups.length) items.push(el('h3','','本机快照'),...backups);
      items.push(backups.length && note('清除浏览器数据也会删除快照。'),
        hasProgress() && button('清空当前进度',()=>preview(F.blank(),'清空',data().revision),'link'));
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
    if (edge || (!busy && e.target.closest('#card'))) gesture={x:t.clientX,y:t.clientY,edge};
  },{passive:true});
  document.addEventListener('touchmove',e=>{
    if (!gesture || e.touches.length!==1) {gesture=null;return;}
    const dx=e.touches[0].clientX-gesture.x,dy=e.touches[0].clientY-gesture.y;
    if (!gesture.edge && (Math.abs(dx)>Math.abs(dy) || dy>0) && e.cancelable) e.preventDefault();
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
    if (busy || !current() || (!flipped && session.mode==='spell'))return;
    const verdict=Math.abs(dx)>Math.abs(dy)*1.15 && Math.abs(dx)>=44 ? (dx<0?'wrong':'know') :
      dy>=62 && dy>Math.abs(dx)*1.15?'fuzzy':null;
    if (verdict) {
      if(e.cancelable)e.preventDefault();
      await rate(verdict,true);
    }
  }),{passive:false});
  function sync() {
    const changed=refresh(), today=F.day();
    if (session && !session.practice && !busy && current() && (session.day!==today || session.epoch!==data().epoch)) {
      leave();toast('日期或存档已更新，请继续学习');
    } else if (!session && (changed || renderedDay!==today)) {
      renderHome();
      if (route==='library') books();
    }
  }
  window.addEventListener('storage',e=>{ if(e.key===F.KEY || e.key===null)sync(); });
  window.addEventListener('pageshow',sync);
  window.addEventListener('focus',sync);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync();else stopSound();});
  setInterval(()=>{if(!document.hidden && F.day()!==renderedDay)sync();},30000);
  window.addEventListener('beforeunload',e=>{
    if (db.temporary && data().revision) {e.preventDefault();e.returnValue='';}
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
