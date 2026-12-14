const {test}=require('node:test');
const assert=require('node:assert/strict');
const D=require('../drafts');
const {gateway}=require('../_api/server.cjs');
const draft={kind:'qa',front:'秩？',back:'极大无关组的向量个数',chapter:'向量组',source:'第 2 页'};
const env={FANGGE_ORIGIN:'https://example.test',FANGGE_ACCESS_TOKEN:'test-access'.repeat(3),
  OPENAI_API_KEY:'test-provider',FANGGE_MODEL:'test-model'};
const notes={notes:'课堂笔记',images:[]};
const response=value=>new Response(JSON.stringify({status:'completed',
  output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(value)}]}]}));
async function setup(t,request,config={}) {
  const server=gateway({...env,...config},request);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const url='http://127.0.0.1:'+server.address().port+'/v1/cards';
  return (data=notes,headers={},method='POST')=>fetch(url,{
    method,headers:{'Content-Type':'application/json',Origin:env.FANGGE_ORIGIN,
      Authorization:'Bearer '+env.FANGGE_ACCESS_TOKEN,...headers},
    body:method==='POST'?JSON.stringify(data):undefined
  });
}

test('ChatGPT paste parses JSON or a fenced answer, rejects bad rows and allowlists fields',()=>{
  assert.ok(D.prompt('第一节').endsWith('第一节'));
  const body={cards:[{...draft,id:'fake',grade:'know',chapterId:'h-12345',frontImage:'https://example.test/test'}]};
  assert.deepEqual(D.read('回答\n```json\n'+JSON.stringify(body)+'\n```'),[draft]);
  assert.equal(D.read(JSON.stringify([{...draft,chapter:'未分章'}]))[0].chapter,'');
  const code='\n```js\nconst n=1\n```';
  assert.equal(D.read(JSON.stringify([{...draft,back:code}]))[0].back,code.trim());
  for (const malformed of ['','fake','{}','[]','[null]',JSON.stringify([draft,{front:'没有答案'}]),
    JSON.stringify([{...draft,chapter:5}]),JSON.stringify(Array(41).fill(draft)),'a'.repeat(D.maxResponse+1)])
    assert.throws(()=>D.read(malformed));
});

test('deduplication never replaces a graded card and keeps image cards distinct',()=>{
  const changed={...draft,back:'另一解法'};
  const deck={cards:[{...draft,id:'old'},{...changed,backImage:'image'}]};
  const rows=[draft,changed,{...changed,source:'第 3 页'}].map(card=>({checked:true,card}));
  const {result,duplicates}=D.unique(deck,rows);
  assert.deepEqual(result,[changed]);assert.deepEqual([...duplicates],[0,2]);
  rows[1].checked=false;
  assert.deepEqual(D.unique(deck,rows).result,[]);
  assert.equal(deck.cards[0].id,'old');
});

test('endpoint requires a private gateway URL with no embedded credentials',()=>{
  for(const url of ['http://localhost:8787/v1/cards','https://example.test/v1/cards'])assert.equal(D.endpoint(url),url);
  for(const url of ['http://example.test','javascript:alert(1)','https://abc:def@example.test','https://example.test/?k=x',
    'https://api.openai.com/v1/responses','/v1/cards'])assert.throws(()=>D.endpoint(url));
  assert.throws(()=>gateway({...env,FANGGE_ACCESS_TOKEN:'short'}));
  assert.throws(()=>gateway({...env,OPENAI_API_KEY:env.FANGGE_ACCESS_TOKEN}));
});

test('gateway validates origin, token and media before using an upstream quota',async t=>{
  let calls=0;
  const post=await setup(t,async()=>{calls++;return response({cards:[draft]});});
  const preflight=await post(null,{Authorization:''},'OPTIONS');
  assert.equal(preflight.status,204);
  assert.equal(preflight.headers.get('access-control-allow-origin'),env.FANGGE_ORIGIN);
  const bad=await post(notes,{Origin:'https://other.test'});
  assert.equal(bad.status,403);assert.equal(bad.headers.has('access-control-allow-origin'),false);
  assert.equal((await post(notes,{Authorization:''})).status,401);
  assert.equal((await post(notes,{'Content-Type':'text/plain'})).status,415);
  for(const data of [{},{notes:' ',images:[]},{...notes,notes:'x'.repeat(24001)},
    {...notes,images:['https://example.test/img']},{...notes,images:Array(5).fill('data:image/jpeg;base64,/9j/AAA=')}])
    assert.equal((await post(data)).status,400);
  assert.equal(calls,0);
});

test('gateway sends only supplied materials, strips extra fields and limits requests',async t=>{
  const images=['data:image/jpeg;base64,/9j/AAA='];
  let sent;
  const post=await setup(t,async(url,init)=>{
    sent={url,headers:init.headers,body:JSON.parse(init.body)};
    return response({cards:[{...draft,chapterId:'bad',id:'bad',progress:{}}]});
  },{FANGGE_RPM:1});
  const r=await post({...notes,images,history:'private-history',model:'other-model'});
  assert.equal(r.status,200);
  assert.equal(r.headers.get('cache-control'),'no-store');
  assert.deepEqual(await r.json(),{cards:[draft]});
  assert.equal(sent.url,'https://api.openai.com/v1/responses');
  assert.equal(sent.headers.Authorization,'Bearer '+env.OPENAI_API_KEY);
  assert.equal(sent.body.model,env.FANGGE_MODEL);
  assert.equal(sent.body.store,false);
  assert.equal(sent.body.text.format.strict,true);
  assert.deepEqual(sent.body.input[0].content,[{type:'input_text',text:notes.notes},{type:'input_image',image_url:images[0]}]);
  assert.ok(!JSON.stringify(sent).includes('private-history'));
  assert.ok(!JSON.stringify(sent).includes(env.FANGGE_ACCESS_TOKEN));
  assert.equal((await post()).status,429);
});

test('upstream refusals and failures return no partial cards or secrets',async t=>{
  const responses=[
    ()=>response({cards:[draft,{}]}),()=>new Response(JSON.stringify({status:'incomplete'})),
    ()=>new Response('internal details',{status:401}),()=>{throw Error('secret model error');}
  ];
  const post=await setup(t,async()=>responses.shift()());
  for(const status of [422,422,502,502]){
    const r=await post();
    assert.equal(r.status,status);
    assert.deepEqual(await r.json(),{error:'cards_unavailable'});
  }
});

test('automatic classification and vocabulary-only instructions share the same gateway schema',async t=>{
  const requests=[];
  const post=await setup(t,async (url,req)=>{
    requests.push(JSON.parse(req.body));
    return response({cards:requests.length===1?[{...draft,kind:'vocabulary',front:'rank'}]:[draft]});
  });
  assert.match(D.prompt('notes','vocabulary'),/英文原词或短语/);
  assert.match(D.prompt('notes'),/同章允许多种类型/);
  assert.equal((await post({...notes,format:'vocabulary'})).status,200);
  assert.equal((await post()).status,200);
  assert.equal(requests[0].instructions,D.instructionsFor('vocabulary'));
  assert.equal(requests[1].instructions,D.instructionsFor());
  assert.deepEqual(requests[0].input,requests[1].input);
  assert.deepEqual(requests[0].text.format.schema.properties.cards.items.properties.kind.enum,['vocabulary']);
  assert.deepEqual(requests[1].text.format.schema.properties.cards.items.properties.kind.enum,D.formats);
  assert.equal((await post({...notes,format:'invalid'})).status,400);
  assert.equal((await post({...notes,format:'formula'})).status,422);
});
