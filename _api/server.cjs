// Optional private pilot gateway. The static app never receives the provider key.
'use strict';
const http=require('node:http');
const {timingSafeEqual}=require('node:crypto');
const D=require('../drafts.js');
const schema={
  type:'object',additionalProperties:false,required:['cards'],
  properties:{cards:{type:'array',items:{
    type:'object',additionalProperties:false,
    properties:{chapter:{type:'string'},front:{type:'string'},back:{type:'string'},source:{type:'string'}},
    required:['chapter','front','back','source']
  }}}
};
const fail=status=>{throw Object.assign(new Error('request rejected'),{status});};
const maxBody=6000000;
async function material(req){
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))fail(415);
  if(Number(req.headers['content-length'])>maxBody)fail(413);
  const chunks=[];let size=0;
  for await (const chunk of req) {
    size+=chunk.length;
    if(size>maxBody)fail(413);
    chunks.push(chunk);
  }
  let data;
  try { data=JSON.parse(Buffer.concat(chunks).toString()); } catch { fail(400); }
  const {notes,images}=data||{};
  if(typeof notes!=='string' || notes.length>D.maxNotes || !Array.isArray(images) ||
    images.length>D.maxPhotos || (!notes.trim() && !images.length))fail(400);
  for(const image of images) {
    if(typeof image!=='string'||image.length>1400000||!/^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+={0,2}$/.test(image))fail(400);
  }
  return {notes,images,vocabulary:data.format==='vocabulary'};
}
function gateway(env,request=fetch) {
  const {FANGGE_ORIGIN:origin,FANGGE_ACCESS_TOKEN:token,OPENAI_API_KEY:key,FANGGE_MODEL:model}=env;
  if (!origin || new URL(origin).origin!==origin || !token || token.length<24 || !key || !model || key===token)
    throw Error('Set FANGGE_ORIGIN, FANGGE_ACCESS_TOKEN (24+ characters), OPENAI_API_KEY and FANGGE_MODEL.');
  const auth=Buffer.from('Bearer '+token);
  const rpm=Number(env.FANGGE_RPM || 6);
  if(!Number.isSafeInteger(rpm)||rpm<1)throw Error('Invalid FANGGE_RPM');
  let windowStart=Date.now(),used=0,running=0;
  return http.createServer({requestTimeout:30000},async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Vary','Origin');
    res.setHeader('Content-Type','application/json; charset=utf-8');
    const send=(code,payload)=>{res.writeHead(code);res.end(JSON.stringify(payload));};
    try {
      if (req.url!=='/v1/cards')fail(404);
      if (req.headers.origin!==origin)fail(403);
      res.setHeader('Access-Control-Allow-Origin',origin);
      res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type');
      if(req.method==='OPTIONS'){res.writeHead(204);return res.end();}
      if(req.method!=='POST')fail(405);
      const given=Buffer.from(req.headers.authorization||'');
      if(given.length!==auth.length || !timingSafeEqual(given,auth))fail(401);
      const {notes,images,vocabulary}=await material(req);
      if(Date.now()-windowStart>=60000){windowStart=Date.now();used=0;}
      if(used>=rpm || running>=2)fail(429);
      used++;running++;
      const stop=new AbortController();
      const timeout=setTimeout(()=>stop.abort(),75000);
      res.on('close',()=>stop.abort());
      try{
        const input=[{type:'input_text',text:notes.trim()||'请整理随附图片。'},
          ...images.map(image_url=>({type:'input_image',image_url}))];
        const response=await request('https://api.openai.com/v1/responses',{
          method:'POST',redirect:'error',signal:stop.signal,
          headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
          body:JSON.stringify({model,store:false,max_output_tokens:8000,instructions:D.instructionsFor(vocabulary),
            input:[{role:'user',content:input}],text:{format:{type:'json_schema',name:'study_cards',strict:true,schema}}})
        });
        if(!response.ok)fail(response.status===429?429:502);
        const body=await response.json();
        if(body.status!=='completed')fail(422);
        const text=body.output?.flatMap(x=>x.content||[]).filter(x=>x.type==='output_text').map(x=>x.text).join('');
        let cards;
        try {cards=D.read(text);}catch{fail(422);}
        send(200,{cards});
      } finally {running--;clearTimeout(timeout);}
    }catch(e){
      const code=Number.isInteger(e?.status)&&e.status>=400&&e.status<600?e.status:502;
      if(!res.destroyed&&!res.headersSent)send(code,{error:'cards_unavailable'});
    }
  });
}
module.exports={gateway};
if(require.main===module)gateway(process.env).listen(Number(process.env.PORT||8787),process.env.HOST||'127.0.0.1');
