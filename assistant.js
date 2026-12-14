// A draft is held in this dialog only. Opening or switching a route cannot
// issue a request. Both routes have the same preview and single durable write.
window.openCardAssistant=({selected,transaction,el,button,action,modal,toast,row,label,input,safe,panel,choices,picture})=>{
  const D=window.FanggeDrafts,F=window.Fangge,C=window.FanggeContent;
  let deck=selected(),save=transaction();
  const notes=el('textarea'),result=el('textarea'),files=el('input');
  const tabs=el('div','choices'),chat=el('div','ai-route'),api=el('div','ai-route');
  const strip=el('div','photo-strip'),pictures=[];
  const access=input('服务访问码'),address=input('制卡服务地址','','https://…/v1/cards');
  const key='fangge-extraction-url';
  try {address.value=localStorage.getItem(key)||'';}catch{}
  address.type='url';address.autocapitalize='off';address.spellcheck=false;
  access.type='password';access.autocomplete='off';
  notes.rows=4;notes.maxLength=D.maxNotes;
  notes.setAttribute('aria-label','笔记');
  notes.placeholder='粘贴课堂笔记，或选择照片';
  result.rows=3;result.maxLength=D.maxResponse;
  result.setAttribute('aria-label','ChatGPT 整理结果');
  result.placeholder='粘贴 ChatGPT 返回的 JSON';
  result.spellcheck=false;
  Object.assign(files,{type:'file',accept:'image/*',multiple:true,hidden:true});
  const upload=button('选择照片',()=>files.click(),'outline');
  const caption=el('span','ai-count');
  const help=el('p');
  const share=button('分享照片与文字',sharePhotos,'outline');
  let loading=false,controller,mode='chat',drafts=[],previousText,scroll=0;
  panel.addEventListener('close',()=>{
    controller?.abort();
    access.value=notes.value=result.value='';
    pictures.length=drafts.length=0;
    if(!panel.open)panel.querySelector('#panelBody').replaceChildren();
  },{once:true});
  function tabsTo(value){
    if(controller)return;
    mode=value;
    choices([['chat','ChatGPT'],['api','API']],value,tabsTo,tabs,'整理方式');
    chat.hidden=value!=='chat';api.hidden=!chat.hidden;
    if(chat.hidden)link.tabIndex=-1;else link.tabIndex=0;
  }
  function photos(){
    strip.replaceChildren();
    pictures.forEach((src,i)=>{
      const img=el('img');img.src=src;img.alt='笔记照片 '+(i+1);
      const del=button('×',()=>{pictures.splice(i,1);photos();},'remove-photo');
      del.setAttribute('aria-label','移除照片 '+(i+1));
      const thumb=el('div');thumb.append(img,del);strip.append(thumb);
    });
    strip.hidden=!pictures.length;
    caption.textContent=loading?'处理照片中':pictures.length+' / '+D.maxPhotos;
    upload.disabled=loading || pictures.length>=D.maxPhotos;
    share.hidden=!pictures.length || !navigator.share || !navigator.canShare;
    help.textContent=pictures.length?'复制只含文字，请在 ChatGPT 里附上照片。':'把整理要求发给 ChatGPT，再贴回结果。';
  }
  files.onchange=safe(async()=>{
    const chosen=[...files.files]; files.value='';
    if (chosen.length+pictures.length>D.maxPhotos)throw Error('每批最多 '+D.maxPhotos+' 张照片');
    loading=true;photos();
    const batch=[];
    try {
      for(const file of chosen) batch.push(await picture(file,true));
      pictures.push(...batch);
    } finally {loading=false;photos();}
  });
  async function sharePhotos() {
    if(loading)return toast('照片处理中');
    const batch=pictures.map((url,i)=>{
      const bytes=Uint8Array.from(atob(url.split(',')[1]),c=>c.charCodeAt(0));
      return new File([bytes],'note-'+(i+1)+'.jpg',{type:'image/jpeg'});
    });
    const payload={files:batch,text:D.prompt(notes.value)};
    if (!navigator.canShare(payload))return toast('请复制文字，并在 ChatGPT 中另附照片');
    try{await navigator.share(payload);}catch(e){if(e.name!=='AbortError')throw Error('分享失败，请手动附图');}
  }
  const copy=button('复制整理要求',async()=>{
    const text=D.prompt(notes.value);
    try {
      await navigator.clipboard.writeText(text);
      toast(pictures.length?'已复制文字，请在 ChatGPT 中附上照片':'已复制整理要求和笔记');
    } catch {
      const prompt=el('textarea');prompt.readOnly=true;prompt.rows=10;prompt.value=text;
      modal('复制整理要求',prompt,button('返回',start));prompt.select();
    }
  });
  const link=el('a','outline','打开 ChatGPT');
  link.dataset.glassHost='';link.href='https://chatgpt.com/';link.target='_blank';link.rel='noopener noreferrer';
  const preview=button('预览卡片',()=>result.value===previousText?review():load(result.value),'primary');
  chat.append(row(copy,link),share,help,result,preview);
  const send=action('发送并预览',async()=>{
    if(!notes.value.trim()&&!pictures.length)throw Error('请先填写笔记或选择照片');
    if(loading)throw Error('照片处理中');
    const url=D.endpoint(address.value.trim());
    const token=access.value.trim();
    if(!token||/^sk-/i.test(token))throw Error('请填写制卡服务访问码，不要使用模型密钥');
    const job=new AbortController();
    controller=job;
    const timer=setTimeout(()=>job.abort(),90000);
    const payload=JSON.stringify({notes:notes.value.trim(),images:pictures});
    send.querySelector('span').textContent='正在整理…';
    cancel.hidden=false;
    for(const node of [notes,tabs,photoRow,strip,endpointField,accessField])node.inert=true;
    try {
      const response=await fetch(url,{
        method:'POST',signal:job.signal,redirect:'error',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:payload
      });
      if(!response.ok)throw Error(({400:'笔记或照片格式有误',401:'服务访问码无效',403:'服务不允许此站点访问',
        413:'资料过大，请分批发送',422:'没有得到可用卡片，请检查资料后重试',429:'请求过多，请稍后再试'})[response.status]||'制卡服务暂时不可用');
      if(Number(response.headers.get('content-length'))>D.maxResponse*4)throw Error('整理结果过长，请分批处理');
      const text=await response.text();
      if(job.signal.aborted || !send.isConnected || !panel.open)return;
      load(text);
      try {localStorage.setItem(key,url);}catch{}
    } catch(e) {
      if (!send.isConnected || !panel.open)return;
      if(job.signal.aborted) return toast(job.signal.reason==='cancel'?'已取消':'请求超时，请稍后重试');
      if(e instanceof TypeError)throw Error('连接失败，请检查网络、服务地址和跨域设置');
      throw e;
    } finally {
      clearTimeout(timer);controller=null;cancel.hidden=true;
      send.querySelector('span').textContent='发送并预览';
      for(const node of [notes,tabs,photoRow,strip,endpointField,accessField])node.inert=false;
    }
  });
  const cancel=button('取消请求',()=>controller?.abort('cancel'),'outline');cancel.hidden=true;
  const endpointField=label('制卡服务地址',address),accessField=label('服务访问码',access);
  address.oninput=()=>{access.value='';};
  api.append(endpointField,accessField,el('p','','仅向该服务发送本次笔记和照片。访问码不会保存。'),send,cancel);
  const photoRow=row(upload,caption);photoRow.classList.add('photo-row');
  function start(){
    tabsTo(mode);photos();
    modal('AI 制卡',tabs,notes,files,photoRow,strip,chat,api);
  }
  function load(raw) {
    drafts=D.read(raw).map(card=>({card,checked:true}));
    previousText=mode==='chat'?raw:undefined;
    scroll=0;
    review();
  }
  function edit(item) {
    const front=el('textarea'),back=el('textarea'),source=input('来源',item.card.source);
    const chapter=input('章节名',item.card.chapter,'未分章');
    chapter.maxLength=48;source.maxLength=500;
    for(const [field,name,text] of [[front,'正面',item.card.front],[back,'背面',item.card.back]]){
      field.setAttribute('aria-label',name);field.rows=3;field.maxLength=12000;
      field.value=text;field.placeholder=name;
    }
    const names=new Set([...(deck.chapters||[]).map(ch=>ch.name),...drafts.map(d=>d.card.chapter).filter(Boolean)]);
    const list=el('datalist');list.id='suggestedChapters';chapter.setAttribute('list',list.id);
    for(const name of names)list.append(new Option(name,name));
    modal('编辑草稿',el('b','','正面'),front,el('b','','背面'),back,label('章节名',chapter),list,label('来源',source),
      row(button('取消',review),button('完成',()=>{
        const card=F.cardFields({front:front.value,back:back.value,source:source.value});
        card.chapter=chapter.value.trim()?F.chapterName(chapter.value):'';
        item.card=card;item.checked=true;review();
      },'primary')));
  }
  function review(){
    const list=el('div','draft-list'),meta=el('small'),selectAll=button('',toggle,'text-action');
    const submit=action('',async()=>{
      const {result}=D.unique(deck,drafts);
      if(!result.length)return;
      try {await save((doc,d)=>F.addRows(d,result),'已加入 '+result.length+' 张卡片');}
      catch(e) {
        // Another window may have added these same cards while the user
        // was in ChatGPT. Keep edits, recompute duplicates and ask again.
        const current=selected();
        if(!submit.isConnected || !panel.open || current===deck || current?.id!==deck.id)throw e;
        deck=current;save=transaction();
        review();toast('卡组已更新，请重新确认');
      }
    });
    function toggle(){
      const {result,duplicates}=D.unique(deck,drafts);
      const checked=result.length+duplicates.size<drafts.length;
      for (const item of drafts)item.checked=checked;
      sync();
    }
    function sync(){
      const {result,duplicates}=D.unique(deck,drafts);
      const count=result.length;
      submit.disabled=!count;
      submit.querySelector('span').textContent='加入 '+count+' 张';
      selectAll.disabled=duplicates.size===drafts.length;
      selectAll.textContent=count+duplicates.size===drafts.length?'取消全选':'全选';
      meta.textContent='已选 '+count+' / '+drafts.length+(duplicates.size?' · 重复 '+duplicates.size:'');
      for(const [i,card] of [...list.children].entries()){
        const dup=duplicates.has(i),check=card.querySelector('input');
        if(dup)drafts[i].checked=false;
        check.checked=drafts[i].checked;check.disabled=dup;
        card.querySelector('.draft-state').textContent=dup?'已重复':'编辑';
      }
    }
    for(const [i,item] of drafts.entries()){
      const c=item.card,entry=el('div','draft-item'),check=el('input','draft-check');
      check.type='checkbox';check.setAttribute('aria-label','选择第 '+(i+1)+' 张');
      check.onchange=()=>{item.checked=check.checked;sync();};
      const open=button('',()=>{scroll=list.scrollTop;edit(item);},'draft-open');
      const top=row(el('b','',c.chapter||'未分章'),el('span','draft-state','编辑'));
      open.append(top,C.side(c,'front'),C.side(c,'back'));
      if(c.source)open.append(el('small','',c.source));
      entry.append(check,open);list.append(entry);
    }
    sync();
    modal('加入「'+deck.name+'」',row(meta,selectAll),list,row(button('返回',start),submit));
    list.scrollTop=scroll;
  }
  start();
};
