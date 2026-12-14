// Run from the repository root. Each scenario gets a fresh, non-persistent
// browser context. All sample progress is created by operating the UI.
const assert = require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const {chromium,webkit}=require('playwright');
const types={'.zip':'application/zip','.wasm':'application/wasm','.js':'text/javascript','.css':'text/css','.html':'text/html','.png':'image/png','.webmanifest':'application/manifest+json'};
let unavailable = false;
const server=http.createServer((req,res)=>{
  if (unavailable) { res.writeHead(503); return res.end(); }
  const file=new URL(req.url,'http://localhost').pathname.match(/^\/fangge-cards\/([\w.-]*)$/)?.[1] ?? 'invalid';
  const name=file||'index.html', mime=types[path.extname(name)];
  if(!mime || !fs.existsSync(name)){res.writeHead(404);return res.end()}
  res.writeHead(200,{'Content-Type':mime+(mime==='application/wasm'?'':';charset=utf-8'),'Cache-Control':'no-cache'});
  res.end(fs.readFileSync(name));
});

async function exercise(browser, url, width, height, colorScheme, variant) {
  const mobile = width < 600;
  const glass = variant === 'glass';
  const context = await browser.newContext({
    viewport:{width,height}, isMobile:mobile, hasTouch:mobile, colorScheme,
    reducedMotion:variant==='reduce'?'reduce':'no-preference', locale:'zh-CN'
  });
  const errors = [];
  try {
    if (variant === 'no-webgl') await context.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function(type, ...args) {
        return type === 'webgl2' ? null : original.call(this, type, ...args);
      };
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      if (/^https?:/.test(request.url()) && !request.url().startsWith(url)) errors.push(request.url());
    });
    const el = selector => page.locator(selector);
    const press = selector => mobile ? el(selector).tap() : el(selector).click();
    const settled = () => page.waitForFunction(()=>!document.querySelector('[data-leaving]'));
    const noOverflow = async () => {
      await settled();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
        [...document.querySelectorAll('button, input, select, a[href^="#"]')].every(b => {
          const r = b.getBoundingClientRect();
          return !r.width || (r.left >= -1 && r.right <= innerWidth + 1);
        })), 'controls stay within the viewport');
    };
    const unrevealed = async () => {
      assert.equal(await el('#answer').textContent(), '');
      assert.equal(await el('#answer').getAttribute('aria-hidden'), 'true');
      assert.equal(await el('#ratings :disabled').count(), 3);
      assert.equal(await el('#holder canvas').count(), 0);
    };
    assert.ok((await page.goto(url)).ok());
    await el('#modes [role=radio]').first().waitFor();
    if (glass) {
      await el('#start[data-glass-ready]').waitFor();
      await el('.tools [data-glass-ready]').first().waitFor();
      assert.equal(await el('.shortcut').first().getAttribute('data-glass-tone'),colorScheme);
      assert.equal(await el('#tabs > canvas[aria-hidden=true]').count(), 1);
      assert.equal(await el('#modes > canvas[aria-hidden=true]').count(), 1);
      await page.evaluate(() => {
        // Mode canvases are re-mounted when returning to the home screen.
        const context=CanvasRenderingContext2D.prototype;
        const gradient=context.createConicGradient;
        window.rimFrames=gradient ? {modes:0,tabs:0} : {};
        if (gradient) context.createConicGradient=function(...args) {
          const id=this.canvas.parentElement?.id;
          if (Object.hasOwn(window.rimFrames,id)) window.rimFrames[id]++;
          return gradient.apply(this,args);
        };
        for (const name of ['modes','tabs']) {
          new MutationObserver(() => { window[name+'Moved'] = true; })
            .observe(document.getElementById(name),{attributeFilter:['data-glass-moving']});
        }
      });
    } else {
      assert.equal(await el('canvas').count(), 0);
    }
    await noOverflow();
    const aligned = async selector => {
      const sizes=await el(selector).evaluateAll(items=>items.map(b=>[b.offsetWidth,b.offsetHeight]));
      assert.ok(sizes.length>=2 && sizes.every(([w,h])=>Math.abs(w-sizes[0][0])<=1 && h===sizes[0][1]),selector);
    };
    await aligned('.shortcut:not([hidden])');
    await aligned('#tabs a');
    await aligned('#modes button');
    // Interrupt transitions before a frame can finish. Neither the moving
    // controls nor leftover cancels may redirect input to a previous page.
    const sample=await page.evaluate(()=>{
      const tap=selector=>{
        const hit=document.querySelector(selector), r=hit.getBoundingClientRect();
        hit.dispatchEvent(new MouseEvent('click',{detail:1,bubbles:true,cancelable:true,
          clientX:r.left+r.width/2,clientY:r.top+r.height/2}));
      };
      const frame=()=>{
        const old=document.querySelector('[data-leaving]');
        const live=document.querySelector('#app > section:not([hidden])');
        const edge=(node,index)=>node?.getAnimations().at(-1)?.effect.getKeyframes().at(index);
        const start=edge(live,0),end=edge(old,-1);
        return {
          live:live.id, old:old?.id, inert:old?.inert, wave:!!document.querySelector('.tap-wave'),
          active:document.querySelectorAll('#app > section:not([hidden])').length,
          off:document.querySelectorAll('[data-leaving]').length,
          animated:live.getAnimations().length>0,
          enter:start?.transform, exit:end?.transform, masked:!!start?.maskImage,
          width:live.offsetWidth,
          spectrum:!!document.querySelector('.plan-wave'),
          outline:!!document.querySelector('#outgoing #backupBtn .plan-rim'),
          duration:live.getAnimations().at(-1)?.effect.getTiming().duration,
          waveDuration:document.querySelector('.tap-wave')?.getAnimations()[0]?.effect.getTiming().duration
        };
      };
      const supportsWave=CSS.supports('mask-clip','no-clip') && CSS.supports('mask-composite','exclude');
      const samples=[];
      for(const selector of ['#tab-library','#tab-calendar','#tab-plan','#backupBtn','#tab-plan','#tab-home']) {
        tap(selector);
        samples.push(frame());
      }
      return {supportsWave,samples};
    });
    assert.deepEqual(sample.samples.map(s=>s.live),['library','feature','feature','feature','feature','home']);
    assert.ok(sample.samples.every(s=>s.active===1));
    if (variant==='reduce') {
      assert.ok(sample.samples.every(s=>!s.wave && !s.animated && !s.outline && s.off===0));
    } else {
      assert.ok(sample.samples.every(s=>s.off===1 && s.inert && s.animated));
      assert.equal(sample.samples[2].old,'outgoing');
      // Previous and next pages slide in tandem in tab order. Child
      // transitions retain the tap-origin effect checked below.
      for (const i of [0,1,2,5]) {
        const {enter,exit,masked,width}=sample.samples[i];
        const [dx,out]=await page.evaluate(v=>v.map(t=>new DOMMatrix(t).m41),[enter,exit]);
        assert.ok(!masked && dx*(i===5?-1:1)>=width-1 && dx===-out,'full-width slide');
      }
      if (sample.supportsWave) {
        assert.deepEqual(sample.samples.map(s=>s.wave),[false,false,false,true,false,false]);
        assert.deepEqual(sample.samples.map(s=>s.duration),[375,375,375,600,356.25,375]);
        assert.equal(sample.samples[3].waveDuration,475);
        assert.ok(sample.samples[3].spectrum && sample.samples[3].outline);
      }
    }
    await page.waitForFunction(()=>!document.querySelector('[data-leaving],.tap-wave,#outgoing .page-body > *,#app > section[inert]'));
    if (glass) await el('#start[data-glass-ready]').waitFor();
    if (glass && mobile) {
      const center=async tab=>{
        const r=await el('#tab-'+tab).boundingBox();
        return [r.x+r.width/2,r.y+r.height/2];
      };
      for (const [from,to] of [['home','library'],['library','home']]) {
        await page.mouse.move(...await center(from));
        await page.mouse.down();
        await page.mouse.move(...await center(to),{steps:6});
        await page.mouse.up();
        await el('#tab-'+to+'[aria-selected=true]').waitFor();
        await settled();
      }
    }
    await press('#deckDrill');
    await press('#pairsLink');
    await el('#panel').waitFor({state:'hidden'});
    await el('.cloze').waitFor();
    await aligned('.alternatives button');
    if (glass) await el('.alternatives button[data-glass-ready]').first().waitFor();
    await press('.alternatives button:first-child');
    await el('#pageBody > .primary').waitFor();
    await noOverflow();
    await press('#pageBody > .primary');
    await el('.alternatives button:enabled').first().waitFor();
    for (const [hash, title] of [['plan','设置'],['library','我的卡组'],['calendar','学习日历']]) {
      await press('.main-nav a[href="#'+hash+'"]');
      await page.getByRole('heading',{name:title,exact:true}).waitFor();
      assert.equal(await el('dialog[open]').count(),0);
      if (glass) {
        await el('#'+(hash==='library'?'library':'feature')+' [data-glass-ready]').first().waitFor();
        await page.waitForFunction(() => window.tabsMoved);
      }
      if (hash==='plan') {
        await settled();
        await aligned('#apiSettings,#backupBtn');
        assert.equal(await el('.plan-section #savePlan').count(),1);
        assert.equal(await el('.plan-section :is(#apiSettings,#backupBtn)').count(),0);
        assert.ok(await el('.settings-links').evaluate(links=>{
          const plan=links.previousElementSibling.getBoundingClientRect();
          const api=links.firstElementChild.getBoundingClientRect();
          return api.top>plan.bottom+8 && Math.abs(plan.width-api.width)<2;
        }));
        assert.equal(await el('.plan-row canvas,.plan-row .t-reel').count(),0);
        await press('.plan-row summary');
        await page.waitForFunction(()=>document.querySelector('.plan-row details[open]:not([data-folding]) .t-reel'));
        await aligned('.plan-row .field');
        const field=el('.plan-drum input');
        const start=Number(await field.inputValue());
        await press('.stepper .step:last-child');
        assert.equal(Number(await field.inputValue()),start+1);
        await el('.plan-digits[data-reel="'+(start+1)+'"] .t-reel').waitFor();
        const r=await field.boundingBox();
        await page.mouse.move(r.x+r.width/2,r.y+r.height/2);
        await page.mouse.down();
        await page.mouse.move(r.x+r.width/2,r.y+r.height/2+36,{steps:4});
        await page.mouse.up();
        assert.equal(Number(await field.inputValue()),start-2);
        await field.fill(String(start));
        await field.press('Enter');
        await press('.plan-row summary');
        await page.waitForFunction(()=>!document.querySelector('.plan-row details[open],.plan-row canvas,.plan-row .t-reel'));
      }
      if (hash==='calendar') {
        await press('.month button:last-child');
        await press('.month button:nth-child(2)');
      }
      await noOverflow();
    }
    await page.goBack();
    await page.getByRole('heading',{name:'我的卡组',exact:true}).waitFor();
    await settled();
    assert.equal(await el('#books details[open]').count(),0);
    assert.equal(await el('#deckBar select').count(),1);
    assert.ok(await el('#libraryPicker').evaluate(s=>{
      const rect=s.getBoundingClientRect();
      return document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)===s;
    }), 'native menu hit target');
    assert.ok(await page.evaluate(()=>{
      const [picker,search,add]=['libraryPicker','searchToggle','newDeck'].map(id=>document.getElementById(id).getBoundingClientRect());
      return picker.right<=search.left+1 && Math.abs(search.right-add.left)<=1 && search.width>=44 && add.width>=44;
    }),'the picker leaves two adjacent actions on the right');
    assert.equal(await el('#books .paper,#books [data-glass-host]').count(),0);
    // The shared card has its own tint, independent of the deck picker.
    // Verify the painted surface too, including a live system theme switch.
    const seriesTone = async scheme => {
      const card = el(`#seriesMaterial [data-glass-ready][data-glass-tone="${scheme}"] canvas`);
      await card.waitFor();
      const brightness = await card.evaluate(c => {
        const [r,g,b] = c.getContext('2d').getImageData(c.width/2,c.height/2,1,1).data;
        return (r+g+b)/3;
      });
      assert.ok(scheme==='dark' ? brightness<90 : brightness>190, 'card surface follows '+scheme);
    };
    if(glass) {
      await el('#deckBar[data-glass-ready]').waitFor();
      await seriesTone(colorScheme);
      assert.equal(await el('#bookFrame canvas').count(),1);
    }
    await page.evaluate(()=>{
      window.paneEvents=[];
      const pane=document.getElementById('panel');
      pane.addEventListener('animationstart',e=>{
        if(e.animationName==='pane-rise') paneEvents.push('rise');
      });
      new MutationObserver(()=>{if(pane.dataset.closing!==undefined)paneEvents.push('sink');})
        .observe(pane,{attributeFilter:['data-closing']});
    });
    await press('#newDeck');
    await el('#panel[open]').waitFor();
    assert.equal(await el('#panel .close:focus').count(),0);
    if (glass) {
      await el('#panelBody .primary[data-glass-ready]').waitFor();
      await el('#panelMaterial [data-glass-ready] canvas').waitFor();
      assert.equal(await el('#panelMaterial canvas').count(),1);
      assert.equal(await el('.panel-glass').getAttribute('data-glass-tone'),colorScheme);
      // A cross-layer glass bridge used to cut off half the submit
      // button. Check both ends of its vertical span, not just the DOM.
      assert.ok(await el('#panelBody .primary').evaluate(b=>{
        const c=b.querySelector('canvas'),box=c.getBoundingClientRect(),r=b.getBoundingClientRect();
        const ctx=c.getContext('2d');
        return [.15,.5,.85].every(y=>{
          const xPixel=(r.x-box.x+r.width*.25)*c.width/box.width;
          const yPixel=(r.y-box.y+r.height*y)*c.height/box.height;
          return ctx.getImageData(xPixel,yPixel,1,1).data[3]>220;
        });
      }),'the dialog action is painted at full height');
    }
    await press('#panel .close');
    await el('#panel').waitFor({state:'hidden'});
    assert.deepEqual(await page.evaluate(()=>window.paneEvents),variant==='reduce'?[]:['rise','sink']);
    assert.equal(await el('#panel[data-closing], #panel[inert]').count(),0);
    await press('#searchToggle');
    assert.ok(await el('#search').evaluate(node=>node===document.activeElement));
    await el('#seriesMaterial').waitFor({state:'hidden'});
    if(glass) await page.waitForFunction(()=>[...document.querySelectorAll('[data-glass-drop]')].every(b=>
      Number(b.style.getPropertyValue('--glass-drop-out'))>.96));
    await aligned('#deckBar [data-glass-drop]');
    await press('[data-scope=cards]');
    await el('#search').fill('intervention');
    assert.match(await el('#books .wordline').first().innerText(),/intervention/);
    assert.equal(await el('#deckBar').getAttribute('data-droplet'),'merged');
    assert.ok(await el('#searchToggle').evaluate(toggle=>{
      toggle.click();
      const name=document.getElementById('libraryDeck');
      return name.clientWidth>0 && name.scrollWidth<=name.clientWidth+1;
    }),'the deck title fits on the first frame after search');
    await el('#books summary').first().waitFor();
    // Reverse in mid-flight and navigate away without leaving a clipped list.
    const motion=await el('#books details').first().evaluate(async details=>{
      const title=details.querySelector('summary'),body=details.querySelector('.series-body');
      title.click();
      const n=body.getAnimations().length;
      await new Promise(requestAnimationFrame);
      title.click();title.click();
      return n;
    });
    assert.equal(motion,variant==='reduce'?0:1);
    await page.waitForFunction(()=>document.querySelector('#books details').open &&
      !document.querySelector('.series-body').getAnimations().length);
    assert.equal(await el('#books details:first-child .deck:visible').count(),5);
    if(glass) {
      await seriesTone(colorScheme);
      const second = '#books details:nth-child(2) summary';
      await press(second);
      await page.waitForFunction(()=>document.querySelectorAll('#books details[open]:not([data-folding])').length===2);
      for (const scheme of [colorScheme==='dark'?'light':'dark',colorScheme]) {
        await page.emulateMedia({colorScheme:scheme});
        await seriesTone(scheme);
      }
      await press(second);
      await page.waitForFunction(()=>!document.querySelector('#books details:nth-child(2)[open]'));
    }
    await press('#books details:first-child summary');
    await page.waitForFunction(()=>!document.querySelector('#books details').open);
    await el('#books details:last-child summary').press('Enter');
    await page.waitForFunction(()=>document.querySelector('#books details:last-child').open &&
      !document.querySelector('details:last-child .series-body').getAnimations().length);
    assert.equal(await el('#books details:last-child .deck:visible').count(),24);
    await el('#bookFrame canvas').waitFor({state:'detached'});
    assert.ok(await el('#seriesMaterial').isVisible());
    await el('#books details:last-child summary').press('Space');
    await page.waitForFunction(()=>!document.querySelector('#books details:last-child').open);
    if (glass) {
      await seriesTone(colorScheme);
      // Exercise a delayed layout change without another details toggle.
      await el('#books').evaluate(n=>n.style.minHeight='1200px');
      await el('#bookFrame canvas').waitFor({state:'detached'});
      await el('#books').evaluate(n=>n.style.removeProperty('min-height'));
      await seriesTone(colorScheme);
    }
    await noOverflow();
    await press('.main-nav a[href="#home"]');
    await press('#modes button:nth-of-type(3)');
    await el('#modes[data-selection=reverse]').waitFor();
    if (glass) {
      await page.waitForFunction(() => window.modesMoved);
      await page.waitForFunction(() => Object.values(window.rimFrames).every(n=>n>0));
    }
    await el('#modes [aria-checked=true]').focus();
    await page.keyboard.press('ArrowLeft');
    await el('#modes[data-selection=read]').waitFor();
    assert.ok(await el('#modes button[aria-checked=true]').evaluate(b => b.matches(':focus-visible') &&
      getComputedStyle(b).outlineStyle !== 'none'));
    await press('#start');
    await el('#front .word').waitFor();
    assert.equal(await el('#front .word').innerText(),'intervention');
    await unrevealed();
    await aligned('#ratings button,.extras button');
    await noOverflow();
    if (mobile) await press('#card');
    else await page.keyboard.press('Space');
    await el('#card.flipped').waitFor();
    await el('#answer').waitFor({state:'visible'});
    assert.match(await el('#answer').innerText(), /干预/);
    if (glass) await el('[data-rate=wrong][data-glass-ready]').waitFor();
    await press('[data-rate=wrong]');
    await el('#squares .wrong').waitFor();
    assert.equal(await el('#front .word').innerText(),'irrational');
    await unrevealed();
    if (mobile) await press('#undo');
    else await page.keyboard.press('z');
    await el('#undo:disabled').waitFor();
    assert.equal(await el('#front .word').innerText(),'intervention');
    await unrevealed();
    await press('#card');
    if (mobile) await press('[data-rate=wrong]');
    else await page.keyboard.press('1');
    await el('#squares .wrong').waitFor();
    await press('#study .back');
    await el('#home').waitFor();
    assert.equal(await el('#missCount').innerText(),'1');

    await page.waitForFunction(() => !!navigator.serviceWorker?.controller);
    assert.ok(await page.evaluate(async () => !!(await caches.match(new URL('glass.js',location.href)))));
    // Playwright WebKit's offline switch rejects navigation before the worker
    // sees it. Return 503 for every local request instead.
    if (browser.browserType() === chromium) await context.setOffline(true);
    else if (server.listening) unavailable = true;
    const response = await page.reload();
    assert.ok(response.fromServiceWorker(), 'navigation uses the installed app shell');
    if (glass) await el('#start[data-glass-ready]').waitFor();
    assert.equal(await el('#missCount').innerText(),'1');
    await press('#tab-library');
    assert.equal(await el('#subtitle').innerText(),width<390?'1 / 2889':'已学 1 / 2889');
    assert.equal(await el('#libraryDeck').innerText(),'大学英语六级');
    assert.ok(await el('#libraryDeck').evaluate(x=>x.scrollWidth<=x.clientWidth+1));
    await press('#tab-home');
    await press('a[href="#errors"]');
    await el('#pageBody .wordline').waitFor();
    assert.match(await el('#pageBody .wordline').first().innerText(), /intervention/);
    await noOverflow();
    if (glass) {
      await el('#pageBody .choices > canvas').waitFor({state:'attached'});
      await page.evaluate(()=>{
        const tabs=document.querySelector('#pageBody .choices');
        new MutationObserver(()=>{window.filterMoved=true;}).observe(tabs,{attributeFilter:['data-glass-moving']});
      });
    }
    await press('#pageBody .choices button:last-of-type');
    await el('#pageBody [data-selection=all]').waitFor();
    if (glass) await page.waitForFunction(()=>window.filterMoved);
    await press('#pageBody .primary');
    await el('#study').waitFor();
    assert.match(await el('#round').innerText(), /自由练习/);
    await unrevealed();
    await press('#modeBtn');
    await press('#panel .choices button:last-of-type');
    await el('#spellingInput').fill('Intervention');
    await unrevealed();
    await press('#spelling button');
    await el('#answer .good').waitFor();
    await page.keyboard.press('Escape');
    await el('#feature').waitFor();
    assert.equal(await el('#featureTitle').innerText(),'错词本');
    await page.reload();
    await el('#pageBody .wordline').first().waitFor();
    if (!glass) assert.equal(await el('canvas').count(),0);
    // Save has a dedicated, viewport-sized Sweep. It never starts the
    // smaller backup ripple or the normal tab animation alongside it.
    await press('#tab-plan');
    await settled();
    const native = glass && await page.evaluate(()=>typeof document.startViewTransition==='function');
    await page.evaluate(()=>{
      window.savedMotion={};
      const listener=new MutationObserver(()=>{
        const band=document.querySelector('canvas[data-sweep-band],.save-wave');
        if(!band) return;
        const r=band.getBoundingClientRect();
        window.savedMotion={
          kind:band.matches('canvas')?'sweep':'fallback',
          full:r.x===0 && r.y===0 && r.width===innerWidth && r.height===innerHeight,
          kept:!!document.querySelector('#savePlan[data-sweep-kept]'),
          overlap:!!document.querySelector('.tap-wave') || (band.matches('canvas') && !!document.querySelector('[data-leaving]')),
          start:performance.now()
        };
        listener.disconnect();
      });
      listener.observe(document.body,{childList:true,subtree:true});
    });
    await el('#savePlan').press('Enter');
    await el('#tab-home[aria-selected=true]').waitFor();
    await page.waitForFunction(()=>!document.querySelector('[data-sweep],[data-sweep-band],.save-wave,[data-leaving]'));
    const saved=await page.evaluate(()=>({...window.savedMotion,elapsed:performance.now()-window.savedMotion.start}));
    if (variant==='reduce') assert.equal(saved.kind,undefined);
    else {
      assert.equal(saved.kind,native?'sweep':'fallback');
      assert.ok(saved.full && !saved.overlap && saved.elapsed>=3800, JSON.stringify(saved));
      if (native) assert.ok(saved.kept);
    }
    assert.equal(await el('.plan-wave,.plan-light,[data-leaving],[data-sweep-kept]').count(),0);
    assert.deepEqual(errors, []);
    console.log('PASS', browser.browserType().name(), width, height, colorScheme, variant);
  } finally { unavailable = false; await context.close(); }
}

(async () => {
  const engine = process.env.BROWSER==='webkit' ? webkit : chromium;
  const browser = await engine.launch({executablePath:process.env.BROWSER_PATH || undefined});
  try {
    let url = process.argv[2];
    if (!url) {
      await new Promise(done => server.listen(0, '127.0.0.1', done));
      url = 'http://127.0.0.1:' + server.address().port + '/fangge-cards/';
    }
    await require('./study.cjs')(browser,url,flag=>{unavailable=flag;});
    for (const options of [[390,844,'light','glass'], [1280,900,'dark','glass'],
                            [320,568,'dark','no-webgl'], [375,667,'light','reduce']]) {
      await exercise(browser, url, ...options);
    }
  } finally {
    server.close();
    await browser.close();
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
