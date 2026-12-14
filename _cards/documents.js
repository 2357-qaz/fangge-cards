import {unzipSync} from 'fflate';

const mb=1024*1024;
function check(value,message){if(!value)throw Error(message);}
const entries=(node,name)=>Array.from(node.getElementsByTagNameNS('*',name));
const attr=(node,name)=>Array.from(node.attributes).find(a=>a.localName===name && a.prefix)?.value;
const decode=new TextDecoder();
const isImage=/\.(jpe?g|png|webp)$/i;

function officeArchive(bytes,word){
  let size=0,count=0;
  const files=unzipSync(bytes,{filter:e=>{
    const path=e.name;
    const match=word?/^word\/(?:document\.xml|_rels\/document\.xml\.rels|media\/[^/]+)$/i:
      /^ppt\/(?:presentation\.xml|_rels\/presentation\.xml\.rels|slides\/(?:_rels\/)?slide\d+\.xml(?:\.rels)?|media\/[^/]+)$/i;
    if(!match.test(path) || (path.includes('/media/')&&!isImage.test(path)))return false;
    size+=e.originalSize;
    check(size<=48*mb && ++count<=5000 && e.originalSize<=16*mb,'解压后的文档过大，请分拆后再试');
    return true;
  }});
  function xml(path){
    check(files[path],'文档结构不完整，请重新另存为 Office 文档');
    const raw=decode.decode(files[path]);
    check(!/<!DOCTYPE|<!ENTITY/i.test(raw),'文档包含不支持的 XML 声明');
    const doc=new DOMParser().parseFromString(raw,'application/xml');
    check(!doc.getElementsByTagName('parsererror').length,'文档结构有误');
    return doc;
  }
  function related(path){
    const rels=path.replace(/([^/]+)$/,'_rels/$1.rels'),map=new Map();
    if(!files[rels])return map;
    for(const rel of entries(xml(rels),'Relationship')){
      const to=rel.getAttribute('Target');
      if(!to || rel.getAttribute('TargetMode')==='External' || /^(?:[a-z]+:|\/\/)/i.test(to))continue;
      const location=new URL(to,'https://local.invalid/'+path).pathname.slice(1);
      if(files[location])map.set(rel.getAttribute('Id'),location);
    }
    return map;
  }
  function paragraph(p,refs){
    // Read the visible text nodes in order. Leave links and raw XML inert.
    const images=[];
    function render(node,depth=0){
      if(depth>80)return '';
      const tag=node.localName;
      if(['del','delText','instrText','moveFrom','fallback','Fallback','extLst'].includes(tag))return '';
      if(tag==='t')return node.textContent;
      if(tag==='tab')return '\t';
      if(tag==='br'||tag==='cr')return '\n';
      if(tag==='blip'){
        const path=refs.get(attr(node,'embed'));
        if(path&&isImage.test(path))images.push(path);
        return '';
      }
      const kids=Array.from(node.children);
      const part=x=>render(x,depth+1);
      if(tag==='f' && kids.some(x=>x.localName==='num')){
        const value=n=>kids.filter(x=>x.localName===n).map(part).join('');
        return '('+value('num')+')/('+value('den')+')';
      }
      if(tag==='sup'||tag==='sub')return (tag==='sup'?'^':'_')+'('+kids.map(part).join('')+')';
      if(tag==='rad')return '√('+kids.filter(x=>x.localName==='e').map(part).join('')+')';
      return kids.map(part).join('');
    }
    return {text:render(p).trim(),images};
  }
  const content=path=>{
    const root=xml(path),refs=related(path);
    const rows=[];
    let previousRow,previousCell;
    for(const p of entries(root,'p')){
      let tr,tc,skip=false;
      for(let parent=p.parentElement;parent;parent=parent.parentElement){
        const name=parent.localName;
        if(name==='p'||name==='del'||name==='moveFrom'||name==='Fallback'){skip=true;break;}
        if(name==='tc')tc=parent;
        if(name==='tr')tr=parent;
      }
      if(skip)continue;
      const row=paragraph(p,refs);
      if(!row.text && !row.images.length)continue;
      // Preserve cells in a single row so headings and values stay aligned.
      if(tr && tr===previousRow){
        const last=rows.at(-1);
        last.text+=(tc===previousCell?' ':' | ')+row.text;
        last.images.push(...row.images);
      }else rows.push(row);
      previousRow=tr;previousCell=tc;
    }
    if(!word) {
      const images=entries(root,'blip').map(img=>refs.get(attr(img,'embed'))).filter(path=>path&&isImage.test(path));
      return [{text:rows.map(r=>r.text).join('\n'),images}];
    }
    return rows;
  };
  const parts=[];
  if(word)for(const item of content('word/document.xml'))parts.push(item);
  else {
    const path='ppt/presentation.xml',refs=related(path);
    for(const id of entries(xml(path),'sldId')){
      const slide=refs.get(attr(id,'id'));
      check(slide && /^ppt\/slides\/slide\d+\.xml$/i.test(slide),'无法确定幻灯片顺序');
      parts.push(slide);
    }
  }
  const get=i=>word?parts[i]:content(parts[i])[0];
  return {
    unit:word?'段':'页',count:parts.length,media:true,
    async read(i,mode,add){
      const {text,images}=get(i);
      if(mode!=='text')for(const path of new Set(images)){
        const type=/\.png$/i.test(path)?'image/png':/\.webp$/i.test(path)?'image/webp':'image/jpeg';
        await add(new Blob([files[path]],{type}),path);
      }
      return text;
    }
  };
}
function binaryOffice(bytes,ext,signal){
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('legacy-office.js',document.baseURI));
    const finish=()=>{
      clearTimeout(timer);worker.terminate();
      signal.removeEventListener('abort',stop);
    };
    const stop=()=>{finish();reject(Error('旧格式文档无法读取，请取消密码保护或另存为新版 Office 格式'));};
    const timer=setTimeout(stop,12000);
    signal.addEventListener('abort',stop,{once:true});
    worker.onerror=stop;
    worker.onmessage=({data})=>{
      if(data.error)return stop();
      finish();
      const {parts}=data;
      resolve({unit:ext==='doc'?'段':'页',count:parts.length,read:i=>parts[i]});
    };
    worker.postMessage({bytes,ext},[bytes.buffer]);
  });
}

// Resolve only the bundled CMaps, fonts and image decoders. Never fetch a
// link supplied by a document. The same assets are cached for offline use.
let resources;
class PdfResources{
  async fetch({filename}){
    if(!resources)resources=fetch(new URL('pdf-data.zip',document.baseURI))
      .then(r=>r.arrayBuffer()).then(b=>unzipSync(new Uint8Array(b)))
      .catch(e=>{resources=null;throw e;});
    const data=(await resources)[filename];
    check(data instanceof Uint8Array,'缺少 PDF 字体数据');return data.slice();
  }
}
async function pdfFile(bytes,signal){
  const pdf=await import('./pdf-reader.js');
  signal.throwIfAborted();
  pdf.GlobalWorkerOptions.workerSrc=new URL('pdf-worker.js',document.baseURI).href;
  const task=pdf.getDocument({data:bytes,useWorkerFetch:false,BinaryDataFactory:PdfResources,
    isEvalSupported:false,enableXfa:false,maxImageSize:32000000,stopAtErrors:true});
  const destroy=()=>{signal.removeEventListener('abort',destroy);task.destroy().catch(()=>{});};
  signal.addEventListener('abort',destroy,{once:true});
  let doc;
  try{doc=await task.promise;}
  catch(e){destroy();throw Error(e.name==='PasswordException'?'请先解除 PDF 密码保护':'PDF 无法打开，请检查文件是否完整');}
  return {
    unit:'页',count:doc.numPages,pdf:true,media:true,destroy,
    async read(index,mode,add){
      const page=await doc.getPage(index+1);
      try{
        let text='';
        if(mode!=='image'){
          try{
            const {items}=await page.getTextContent();
            text=items.filter(x=>x.str!=null).map(x=>x.str+(x.hasEOL?'\n':' ')).join('')
              .replace(/(?<=[\u3400-\u9fff]) +(?=[\u3400-\u9fff])/g,'').replace(/ +\n/g,'\n').trim();
          }catch{if(mode==='text')throw Error('PDF 文字无法提取，请尝试整页转图');}
        }
        if(mode==='image' || (mode==='auto' && !/\p{L}/u.test(text.replace(/^(?:page|第)?\s*[\d/ -]+\s*页?$/i,'')))){
          const base=page.getViewport({scale:1});
          const viewport=page.getViewport({scale:Math.min(3,1880/Math.max(base.width,base.height))});
          const canvas=document.createElement('canvas');
          canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
          try{
            await page.render({canvas,viewport,annotationMode:pdf.AnnotationMode.DISABLE}).promise;
            const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.92));
            check(blob,'此页无法转图');await add(blob,'pdf-'+index);
          }finally{canvas.width=canvas.height=0;}
        }
        return text;
      }finally{page.cleanup();}
    }
  };
}
const accept=['pdf','pptx','ppt','docx','doc'];
async function open(file,signal){
  const ext=file.name.split('.').pop().toLowerCase();
  check(accept.includes(ext),'请选择 PDF、PPT 或 Word 文档');
  check(file.size>0&&file.size<=32*mb,'请选择 32 MB 以内的非空文档');
  const bytes=new Uint8Array(await file.arrayBuffer());
  signal.throwIfAborted();
  let reader;
  if(ext==='pdf')reader=await pdfFile(bytes,signal);
  else if(ext==='ppt'||ext==='doc'){
    check(bytes[0]===0xd0&&bytes[1]===0xcf,'请将旧版文件另存为 PPTX 或 DOCX');
    reader=await binaryOffice(bytes,ext,signal);
  }else{
    check(bytes[0]===80&&bytes[1]===75,'请解除文档加密或检查文件类型');
    reader=officeArchive(bytes,ext==='docx');
  }
  check(reader.count>0,'文档中没有可读取的内容');
  return reader;
}
function range(value,count){
  if(!value.trim())return Array.from({length:count},(_,i)=>i);
  const selected=new Set();
  for(const raw of value.replace(/[，、]/g,',').split(',')){
    const match=raw.trim().match(/^(\d+)(?:\s*[-–—至]\s*(\d+))?$/);
    const first=Number(match?.[1]),last=Number(match?.[2]||first);
    check(first>=1 && first<=last && last<=count,'范围有误，请在 1–'+count+' 内选择');
    for(let n=first;n<=last;n++)selected.add(n-1);
  }
  return [...selected].sort((a,b)=>a-b);
}
// Build the entire selection before changing the user's notes. Never cut a
// paragraph, drop a picture silently, or submit a second request by itself.
async function extract(reader,value,mode,{notes,used,picture,signal,progress}){
  const {maxNotes,maxPhotos}=window.FanggeDrafts;
  const indices=range(value,reader.count);
  const limit=reader.unit==='段'?1500:120;
  check(indices.length<=limit,'每次最多提取 '+limit+' '+reader.unit+'，请缩小范围');
  if(mode==='image')check(indices.length+used<=maxPhotos,'整页转图后每批最多 4 张图，请缩小范围');
  const images=[],seen=new Set();
  let text=notes,skipped=0;
  for(const [k,index] of indices.entries()){
    signal.throwIfAborted();progress(k+1,indices.length);
    if(k%12===0){await new Promise(resolve=>setTimeout(resolve,0));signal.throwIfAborted();}
    const before=images.length,mark='第 '+(index+1)+' '+reader.unit;
    const raw=await reader.read(index,mode,async(file,key)=>{
      signal.throwIfAborted();
      if(seen.has(key))return;
      check(images.length+used<maxPhotos,mark+' 超出 4 张图上限，请缩小范围或仅提取文字');
      images.push(await picture(file,true));seen.add(key);
    });
    const src=raw.trim();
    if(!src && before===images.length){skipped++;continue;}
    const line='【'+mark+(before===images.length?'':' · 附图')+'】'+src;
    text+=(text?'\n':'')+line;
    check(text.length<=maxNotes,mark+' 超出 24,000 字上限，请缩小范围');
  }
  check(text!==notes||images.length,'没有可提取的内容，请换一个范围或使用整页转图');
  return {text,images,skipped};
}
window.FanggeMaterials={open,range,extract,accept:accept.map(x=>'.'+x).join(',')};
