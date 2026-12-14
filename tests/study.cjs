// Browser round-trip including native file inputs, math fonts and offline WASM.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {zipSync,strToU8}=require('fflate');
const {zstdCompressSync}=require('node:zlib');
const file=(name,bytes)=>({name,mimeType:'application/octet-stream',buffer:Buffer.from(bytes)});
function pdf(){
  const body='BT /F1 12 Tf 10 80 Td (Conservation of energy) Tj ET';
  const objects=['<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 120] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    '<< /Length '+body.length+' >>\nstream\n'+body+'\nendstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let text='%PDF-1.4\n',refs='0000000000 65535 f \n';
  for(const [i,obj] of objects.entries()){
    refs+=String(text.length).padStart(10,'0')+' 00000 n \n';
    text+=(i+1)+' 0 obj\n'+obj+'\nendobj\n';
  }
  return file('notes.pdf',text+'xref\n0 6\n'+refs+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+text.length+'\n%%EOF\n');
}
async function fixtures(){
  const SQL=await require('sql.js')();
  const db=new SQL.Database();
  db.run("CREATE TABLE notes(id INTEGER PRIMARY KEY,flds TEXT);");
  db.run("INSERT INTO notes VALUES (1,?)",['<b>声速</b>\x1fv = fλ\x1fanother']);
  const bytes=db.export();db.close();
  const xlsx=zipSync({
    'xl/sharedStrings.xml':strToU8('<sst><si><t>向量组</t></si><si><t>行向量</t></si></sst>'),
    'xl/worksheets/sheet1.xml':strToU8('<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="inlineStr"><is><t>习题</t></is></c></row></sheetData></worksheet>')
  });
  const files=[file('a.xlsx',xlsx),file('a.apkg',zipSync({'collection.anki2':bytes}))];
  if(zstdCompressSync)files.push(file('b.apkg',zipSync({'collection.anki21b':zstdCompressSync(bytes)})));
  return files;
}
module.exports=async function study(browser,url,blockServer) {
  const ctx=await browser.newContext({viewport:{width:375,height:720},isMobile:true,hasTouch:true,reducedMotion:'reduce',locale:'zh-CN'});
  const p=await ctx.newPage(),errors=[];
  p.on('pageerror',err=>errors.push(err.message));
  p.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))errors.push(r.url());});
  p.setDefaultTimeout(8500);
  const tap=sel=>p.locator(sel).first().tap();
  const btn=name=>p.getByRole('button',{name,exact:true}).tap();
  const state=()=>p.evaluate(()=>JSON.parse(localStorage.getItem(window.Fangge.KEY)));
  const panel=()=>p.locator('#panelTitle').innerText();
  const close=()=>tap('#panel .close');
  const waitClosed=()=>p.locator('#panel').waitFor({state:'hidden'});
  const saved=async()=>{await waitClosed();return (await state()).collections[0];};
  try{
    await p.goto(url+'#library');
    await p.waitForFunction(()=>!!navigator.serviceWorker.controller);
    await tap('#searchToggle');await p.locator('#search').fill('物理');await tap('#newDeck');
    assert.equal(await p.locator('[aria-label=卡组名]').inputValue(),'物理');
    await btn('创建卡组');
    assert.equal((await saved()).cards.length,0);
    await tap('[data-action=newCard]');
    await p.locator('[aria-label=正面]').fill('**速度** $v$');
    await p.locator('[aria-label=背面]').fill('$$v=\\frac{dx}{dt}$$');
    await p.locator('[aria-label=来源]').fill('第一章');
    await p.locator('.editor-part input[type=file]').last().setInputFiles({name:'图.png',mimeType:'image/png',buffer:fs.readFileSync('icon-192.png')});
    await p.locator('.thumb:visible').waitFor();
    await btn('预览');
    assert.equal(await p.locator('.preview .katex').count(),2);
    assert.equal(await p.locator('.preview strong').innerText(),'速度');
    assert.ok(await p.locator('.preview img').evaluate(n=>n.src.startsWith('data:image/jpeg;base64,')));
    await btn('保存卡片');
    const orig=await saved();assert.equal(orig.cards.length,1);
    await tap('#tab-home');await tap('#start');assert.equal(await p.locator('#answer').textContent(),'');
    await tap('#card');await p.locator('#answer img').waitFor();
    await tap('[data-rate=wrong]');await p.locator('#round').getByText('错题二刷').waitFor();
    await tap('#card');await tap('[data-rate=know]');await p.locator('#finish:not([hidden])').waitFor();
    await tap('#return');await tap('#tab-library');
    const graded=await saved();assert.equal(graded.progress.decks[orig.id][orig.cards[0].id].seen,2);
    await tap('.card-line');await btn('编辑卡片');await p.locator('[aria-label=正面]').fill('瞬时速度');
    await btn('保存更改');
    const after=await saved();
    assert.equal(after.cards[0].id,orig.cards[0].id);
    assert.deepEqual(after.progress,graded.progress);
    await tap('[data-action=importCards]');
    await p.locator('[aria-label=粘贴卡片]').fill('能量 :: E\n能量 :: E\n无背面 :: ');
    await btn('预览导入');assert.equal(await panel(),'导入预览');
    assert.match(await p.locator('#panelBody').textContent(),/1 张，重复 1 张，无效 1 张/);
    await btn('返回');assert.deepEqual((await state()).collections[0],after);
    await btn('预览导入');await btn('导入 1 张');assert.equal((await saved()).cards.length,2);
    if (browser.browserType().name()==='chromium') await ctx.setOffline(true);
    else blockServer(true);
    assert.ok((await p.reload()).fromServiceWorker());
    for(const f of await fixtures()) {
      await tap('[data-action=importCards]');
      await p.locator('#panelBody input[type=file]').setInputFiles(f);
      await btn('预览导入');
      await p.waitForFunction(()=>document.getElementById('panelTitle').textContent==='导入预览'||document.querySelector('#panel #toast:not([hidden])'));
      assert.equal(await panel(),'导入预览',await p.locator('#toast').textContent());
      if(f.name==='b.apkg'){
        assert.match(await p.locator('#panelBody').innerText(),/重复 1 张/);
        await close();
      }else{
        await btn('导入 1 张');await waitClosed();
      }
    }
    const imported=await saved();
    assert.equal(imported.cards.length,4);
    assert.deepEqual(imported.cards.slice(2).map(c=>[c.front,c.back,c.source]),[['向量组','行向量','习题'],['声速','v = fλ','']]);
    await tap('#newDeck');await tap('.deck-option');await waitClosed();
    await tap('#tab-home');await tap('#modes button:last-of-type');await p.locator('#modes[data-selection=reverse]').waitFor();
    await tap('#start');assert.ok(await p.locator('#front .katex').count());
    assert.equal(await p.locator('#answer').textContent(),'');
    await tap('#card');assert.match(await p.locator('#answer').textContent(),/何时有解/);
    await tap('#study .back');await p.locator('#homeDeck').selectOption({index:0});
    await waitClosed();assert.equal(await p.locator('#scope').textContent(),'大学英语六级');
    assert.equal(await p.locator('#modes button').count(),4);
    assert.deepEqual((await state()).decks,{});
    await tap('#tab-library');
    const before=await state();
    await p.locator('#libraryPicker').selectOption({label:'线性代数　0 / 6'});
    assert.equal(await p.locator('#scope').innerText(),'线性代数');
    await tap('#searchToggle');await tap('[data-scope=decks]');
    await p.locator('#search').fill('物理');
    await tap('.found-deck');
    assert.equal(await p.locator('#libraryDeck').innerText(),'物理');
    await tap('#searchToggle');await tap('[data-scope=cards]');
    await p.locator('#search').fill('第一章');
    assert.equal(await p.locator('.card-line').count(),1);
    await tap('#searchToggle');await p.reload();
    assert.equal(await p.locator('#libraryDeck').innerText(),'物理');
    assert.deepEqual(await state(),before);
    // Service configuration persists separately and never sends material on save.
    await tap('#tab-plan');await tap('#apiSettings');
    await p.locator('[aria-label=制卡服务地址]').fill('https://example.invalid/v1/cards');
    await p.locator('[aria-label=服务访问码]').fill('test-secret');
    await btn('保存设置');await waitClosed();
    await p.reload();await tap('#apiSettings');
    await p.waitForFunction(()=>document.querySelector('[aria-label=制卡服务地址]')?.value);
    assert.equal(await p.locator('[aria-label=服务访问码]').inputValue(),'');
    assert.ok(!await p.evaluate(()=>JSON.stringify(localStorage).includes('test-secret')));
    const code=await p.evaluate(async()=>window.FanggeService.authorize(await window.FanggeService.describe()));
    assert.equal(code,'test-secret');
    await close();await tap('#tab-library');
    // Choosing an image, parsing ChatGPT output and practising work offline.
    await tap('[data-action=aiCards]');
    await p.getByText('example.invalid',{exact:true}).waitFor();
    await tap('#panel [role=radio]:first-of-type');
    await p.locator('#panel input[aria-label=选择文档]').setInputFiles(pdf());
    await btn('提取到笔记');
    await p.locator('[aria-label=笔记]').waitFor();
    assert.match(await p.locator('[aria-label=笔记]').inputValue(),/Conservation of energy/);
    await p.locator('#panel input[aria-label=选择照片]').setInputFiles({name:'notes.png',mimeType:'image/png',buffer:fs.readFileSync('icon-192.png')});
    await p.locator('.photo-strip img').waitFor();
    assert.ok(await p.locator('.photo-strip img').evaluate(n=>n.src.startsWith('data:image/jpeg;base64,')));
    const draft={front:'光子能量 $E$ 与频率的关系？',back:'$E=hν$',chapter:'光子'};
    await p.locator('[aria-label="ChatGPT 整理结果"]').fill(JSON.stringify({cards:[draft,draft]}));
    await btn('预览卡片');
    assert.equal(await p.locator('.draft-check:disabled').count(),1);
    assert.deepEqual(await state(),before);
    await btn('加入 1 张');
    const accepted=await saved();
    assert.equal(accepted.cards.length,5);
    assert.deepEqual(accepted.progress,imported.progress);
    await tap('.chapter-row summary');
    assert.ok(await p.locator('.chapter-row .card-question').first().evaluate(n=>n.clientHeight>=n.querySelector('p').clientHeight-1));
    await tap('.chapter-play');
    await p.locator('#front .katex').first().waitFor();
    assert.equal(await p.locator('#answer').isVisible(),false);
    await tap('#card');
    await p.locator('#answer .katex').first().waitFor();
    assert.equal(await p.locator('#front').isVisible(),false);
    await tap('[data-rate=know]');await p.locator('#finish:not([hidden])').waitFor();
    assert.deepEqual((await state()).collections[0],accepted);
    assert.deepEqual(errors,[]);
    console.log('PASS',browser.browserType().name(),'author, grade, update, offline XLSX/Anki imports, deck isolation, persistent API settings, offline PDF, image drafts and chapter practice');
  } catch(error) {
    console.error('Deck UI',await panel(),await p.locator('#toast').textContent(),errors);
    throw error;
  } finally {blockServer(false);await ctx.close();}
};
