const {test}=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const {readFileSync}=require('node:fs');
const {zipSync,strToU8}=require('fflate');
const path=require('node:path');
const find=name=>readFileSync(path.join(__dirname,'..',name),'utf8');
function parser(t){
  const dom=new JSDOM('',{runScripts:'outside-only',url:'https://example.test/cards/'});
  const w=dom.window;
  w.TextDecoder=TextDecoder;w.TextEncoder=TextEncoder;
  w.FanggeDrafts=require('../drafts.js');
  w.eval(find('materials.js'));
  t.after(()=>dom.window.close());
  return w.FanggeMaterials;
}
function file(name,parts){
  const packed=zipSync(Object.fromEntries(Object.entries(parts).map(([p,xml])=>[p,strToU8(xml)])));
  return {name,size:packed.length,arrayBuffer:async()=>packed.buffer};
}
const options=()=>({picture:async blob=>blob.type,signal:new AbortController().signal,
  notes:'已经输入的笔记',used:0,progress:()=>{}});
test('document ranges are ordered, deduplicated and reject invalid groups',t=>{
  const {range}=parser(t);
  assert.deepEqual([...range('3–4， 1、2-3',6)],[0,1,2,3]);
  assert.deepEqual([...range('',2)],[0,1]);
  for(const bad of ['3-2','4-6','1,',',1','0','3x','3.6','1-9999999'])assert.throws(()=>range(bad,5));
});
test('Word reads selected paragraphs and embedded pictures, omits deleted runs and external links',async t=>{
  const m=parser(t);
  const f=file('lesson.DOCX',{
    'word/document.xml':'<w:document xmlns:w="urn:w" xmlns:m="urn:m" xmlns:a="urn:a" xmlns:r="urn:r"><w:body>'+
      '<w:p><w:r><w:t>标题</w:t></w:r></w:p><w:p><w:t>力</w:t><w:t>是矢量</w:t><w:del><w:t>已删除</w:t></w:del></w:p>'+
      '<w:p><m:f><m:num><m:t>1</m:t></m:num><m:den><m:t>T</m:t></m:den></m:f><a:blip r:embed="x"/><a:blip r:embed="y"/></w:p>'+
      '<w:tbl><w:tr><w:tc><w:p><w:t>力</w:t></w:p></w:tc><w:tc><w:p><w:t>牛顿</w:t></w:p></w:tc></w:tr></w:tbl>'+
      '</w:body></w:document>',
    'word/_rels/document.xml.rels':'<Relationships><Relationship Id="x" Target="media/note.png"/><Relationship Id="y" TargetMode="External" Target="https://example.invalid/secret.png"/></Relationships>',
    'word/media/note.png':'placeholder',
    'word/comments.xml':'private'
  });
  const opts=options(),doc=await m.open(f,opts.signal);
  assert.equal(doc.unit,'段');assert.equal(doc.count,4);
  assert.equal(await doc.read(3,'text'),'力 | 牛顿');
  const got=await m.extract(doc,'2-3','auto',opts);
  assert.match(got.text,/已经输入的笔记.*第 2 段.*力是矢量.*\(1\)\/\(T\)/s);
  assert.doesNotMatch(got.text,/标题|已删除|private|secret/);
  assert.deepEqual([...got.images],['image/png']);
  assert.equal((await m.extract(doc,'','text',opts)).images.length,0);
});
test('PPTX follows presentation order and skips orphaned slides, masters and presenter notes',async t=>{
  const m=parser(t);
  const slide=text=>'<p:sld xmlns:p="urn:p" xmlns:a="urn:a"><a:p><a:r><a:t>'+text+'</a:t></a:r></a:p></p:sld>';
  const f=file('deck.pptx',{
    'ppt/presentation.xml':'<p:presentation xmlns:p="urn:p" xmlns:r="urn:r"><p:sldId id="256" r:id="b"/><p:sldId id="257" r:id="a"/></p:presentation>',
    'ppt/_rels/presentation.xml.rels':'<Relationships><Relationship Id="a" Target="slides/slide1.xml"/><Relationship Id="b" Target="/ppt/slides/slide10.xml"/></Relationships>',
    'ppt/slides/slide1.xml':slide('原一'),'ppt/slides/slide10.xml':slide('原十'),'ppt/slides/slide3.xml':slide('已删除'),
    'ppt/notesSlides/notesSlide1.xml':slide('备注'),'ppt/slideMasters/slideMaster1.xml':slide('母版')
  });
  const opts=options(),doc=await m.open(f,opts.signal);
  assert.equal(doc.count,2);
  const full=await m.extract(doc,'','auto',opts);
  assert.match(full.text,/第 1 页】原十.*第 2 页】原一/s);assert.doesNotMatch(full.text,/已删除|备注|母版/);
  assert.doesNotMatch((await m.extract(doc,'2','auto',opts)).text,/原十/);
});
test('oversized, invalid, cancelled and partial extractions cannot overwrite notes',async t=>{
  const m=parser(t),opts=options();
  await assert.rejects(m.open({name:'too big.pdf',size:33*1024*1024},opts.signal),/32 MB/);
  await assert.rejects(m.open({name:'file.exe'},opts.signal),/Word/);
  await assert.rejects(m.open(file('a.docx',{'word/document.xml':'<!DOCTYPE a><a/>'}),opts.signal),/XML/);
  const read=async(i,mode,add)=>{await add({type:'image/jpeg'},'img'+i);return 'text';};
  const src={unit:'页',count:6,read};
  await assert.rejects(m.extract(src,'1-5','auto',opts),/4 张图/);
  await assert.rejects(m.extract(src,'1-2','image',{...opts,used:3}),/4 张图/);
  await assert.rejects(m.extract({...src,read:()=>''},'','text',opts),/没有可提取/);
  await assert.rejects(m.extract({...src,read:()=>'a'.repeat(24000)},'','text',opts),/24,000/);
  const stop=new AbortController();stop.abort();
  await assert.rejects(m.extract(src,'1','text',{...opts,signal:stop.signal}),{name:'AbortError'});
  assert.equal(opts.notes,'已经输入的笔记');
});
