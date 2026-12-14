// Read only the current main story / slide list in a disposable worker.
// Ignore embedded objects, macros, old revisions, master slides and comments.
import CFB from 'cfb';
const utf=new TextDecoder('utf-16le'),byte=new TextDecoder('windows-1252');
const clean=t=>t.replace(/[\r\u000b\f\u0007]/g,'\n').replace(/[\x00-\x08\x0e-\x1f]/g,'').replace(/\n+/g,'\n').trim();
function check(ok){if(!ok)throw Error('format');}
function view(buf){return new DataView(buf.buffer,buf.byteOffset,buf.length);}
function word(get){
  // MS-DOC, 2.4.1. The piece table maps character positions to offsets.
  const data=get('WordDocument'),fib=view(data),flags=fib.getUint16(10,true);
  check(fib.getUint16(0,true)===0xa5ec && !(flags & 0x8100));
  const table=get(flags&0x200?'1Table':'0Table'),stream=view(table);
  const count=fib.getUint32(76,true);
  const start=fib.getUint32(418,true),end=start+fib.getUint32(422,true);
  check(count && count<=3000000 && end<=table.length);
  let p=start;
  while(p<end && table[p]===1)p+=3+stream.getUint16(p+1,true);
  check(p<end && table[p]===2);
  const size=stream.getUint32(p+1,true),n=(size-4)/12;
  p+=5;check(Number.isInteger(n)&&n>0&&n<=100000&&p+size<=end);
  let text='',cp=0;
  for(let i=0;i<n && cp<count;i++){
    const next=Math.min(stream.getUint32(p+4*(i+1),true),count);
    const encoded=stream.getUint32(p+4*(n+1)+8*i+2,true);
    const single=encoded & 0x40000000;
    const pos=(encoded & 0x3fffffff)/(single?2:1),to=pos+(next-cp)*(single?1:2);
    check(next>=cp && to<=data.length);
    text+=(single?byte:utf).decode(data.subarray(pos,to));cp=next;
  }
  check(cp===count);
  return clean(text.replace(/\x13[^\x13-\x15]*(?:\x14|\x15)/g,'')).split('\n');
}
function slides(get){
  // MS-PPT, 2.1.2. Start at the last UserEditAtom and keep the most
  // recent mapping for each persist ID, in presentation order.
  const data=get('PowerPoint Document'),v=view(data);
  const u32=p=>v.getUint32(p,true),u16=p=>v.getUint16(p,true);
  let budget=250000;
  function record(pos,end=data.length){
    const p=pos+8,next=p+u32(pos+4);
    check(--budget>0&&next<=end);
    return {p,next,flags:u16(pos),type:u16(pos+2)};
  }
  function* children(parent){
    for(let i=parent.p;i<parent.next;){
      const child=record(i,parent.next);yield child;i=child.next;
    }
  }
  let offset=view(get('Current User')).getUint32(16,true),root;
  const ids=new Map(),history=new Set();
  while(offset){
    check(!history.has(offset)&&history.size<1024);
    history.add(offset);
    const edit=record(offset);
    check(edit.type===4085 && edit.next-edit.p===28);
    root??=u32(edit.p+16);
    const dir=record(u32(edit.p+12));
    check(dir.type===6002 || dir.type===6001);
    for(let i=dir.p;i<dir.next;){
      const entry=u32(i),count=entry>>>20,first=entry&0xfffff;i+=4;
      check(i+4*count<=dir.next && ids.size<100000);
      for(let j=0;j<count;j++,i+=4)if(!ids.has(first+j))ids.set(first+j,u32(i));
    }
    offset=u32(edit.p+8);
  }
  check(ids.has(root));
  const doc=record(ids.get(root));check(doc.type===1000);
  const list=Array.from(children(doc)).find(r=>r.type===4080 && (r.flags>>>4)===0);
  check(list);
  const pages=[];
  let length=0;
  function text(r,page,depth=0){
    check(depth<30);
    if(r.type===4000 || r.type===4008){
      const value=clean((r.type===4000?utf:byte).decode(data.subarray(r.p,r.next)));
      length+=value.length;check(length<=3000000);
      if(value)page.add(value);
    }else if((r.flags&15)===15 || r.type===0xf00d){
      for(const child of children(r))text(child,page,depth+1);
    }
  }
  for(const r of children(list)){
    if(r.type===1011){
      const ref=u32(r.p);check(ids.has(ref) && pages.length<3000);
      const slide=record(ids.get(ref));check(slide.type===1006);
      const page=new Set();pages.push(page);text(slide,page);
    }else if(pages.length)text(r,pages.at(-1));
  }
  return pages.map(page=>[...page].join('\n'));
}
self.onmessage=({data:{bytes,ext}})=>{
  try{
    const file=CFB.read(bytes,{type:'array'});
    function get(name){
      const part=CFB.find(file,'/'+name);
      check(part?.content?.length);
      return new Uint8Array(part.content);
    }
    self.postMessage({parts:ext==='doc'?word(get):slides(get)});
  }catch{self.postMessage({error:true});}
};
