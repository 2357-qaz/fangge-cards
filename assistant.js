// A draft is held in this dialog only. Opening or switching a route cannot
// issue a request. Both routes have the same preview and single durable write.
window.openCardAssistant=({selected,transaction,el,button,action,modal,toast,row,fieldFor,label,input,safe,panel,choices,picture,composer,describeCard})=>{
  const D=window.FanggeDrafts,F=window.Fangge,C=window.FanggeContent;
  let deck=selected(),save=transaction();
  const format=el('select');
  format.setAttribute('aria-label','整理类型');
  format.add(new Option('自动分类',''));
  for(const [kind,name] of Object.entries(F.KINDS))format.add(new Option('只做'+name,kind));
  if(deck.id===F.SUPPLEMENT)format.value='vocabulary';
  const notes=el('textarea'),result=el('textarea'),files=el('input');
  const tabs=el('div','choices'),chat=el('div','ai-route'),api=el('div','ai-route');
  const options=row(tabs,fieldFor(format));options.classList.add('ai-options');
  const strip=el('div','photo-strip'),pictures=[];
  const service=window.FanggeService,materials=window.FanggeMaterials;
  const docs=el('input'),routeKey='fangge-ai-mode';
  Object.assign(docs,{type:'file',accept:materials.accept,hidden:true});
  docs.setAttribute('aria-label','选择文档');
  files.setAttribute('aria-label','选择照片');
  const choose=button('选择文档',()=>docs.click(),'outline');
  let reading,configured;
  notes.rows=4;notes.maxLength=D.maxNotes;
  notes.setAttribute('aria-label','笔记');
  notes.placeholder='粘贴笔记，或选择 PDF、PPT、Word 和照片';
  result.rows=3;result.maxLength=D.maxResponse;
  result.setAttribute('aria-label','ChatGPT 整理结果');
  result.placeholder='粘贴 ChatGPT 返回的 JSON';
  result.spellcheck=false;
  Object.assign(files,{type:'file',accept:'image/*',multiple:true,hidden:true});
  const upload=button('选择照片',()=>files.click(),'outline');
  const help=el('p');
  const share=button('分享照片与文字',sharePhotos,'outline');
  let loading=false,controller,mode='chat',drafts=[],previousText,scroll=0;
  try{if(localStorage.getItem(routeKey)==='api')mode='api';}catch{}
  const stop=()=>{controller?.abort();reading?.abort();};
  panel.addEventListener('paneldismiss',stop,{once:true});
  panel.addEventListener('close',()=>{
    panel.removeEventListener('paneldismiss',stop);
    stop();notes.value=result.value='';
    pictures.length=drafts.length=0;
    if(!panel.open)panel.querySelector('#panelBody').replaceChildren();
  },{once:true});
  function tabsTo(value){
    if(controller)return;
    if(mode!==value)try{localStorage.setItem(routeKey,value);}catch{}
    mode=value;
    if(mode==='api')refreshService();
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
      const view=button('',()=>{
        const preview=el('img','material-image');preview.src=src;preview.alt=img.alt;
        const download=el('a','outline','保存图片');
        download.dataset.glassHost='';download.href=src;download.download='note-'+(i+1)+'.jpg';
        modal('图片 '+(i+1)+' / '+pictures.length,preview,row(button('返回',start),download));
      },'view-photo');
      view.append(img);
      const thumb=el('div');thumb.append(view,del);strip.append(thumb);
    });
    strip.hidden=!pictures.length;
    upload.querySelector('span').textContent=loading?'处理中…':pictures.length?'照片 '+pictures.length+' / '+D.maxPhotos:'选择照片';
    choose.disabled=loading;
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
    const payload={files:batch,text:D.prompt(notes.value,format.value)};
    if (!navigator.canShare(payload))return toast('请复制文字，并在 ChatGPT 中另附照片');
    try{await navigator.share(payload);}catch(e){if(e.name!=='AbortError')throw Error('分享失败，请手动附图');}
  }
  const copy=button('复制整理要求',async()=>{
    if(loading)return toast('照片处理中');
    const text=D.prompt(notes.value,format.value);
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
  format.onchange=()=>{previousText=undefined;};
  const preview=button('预览卡片',()=>result.value===previousText?review():load(result.value),'primary');
  chat.append(row(copy,link),share,help,result,preview);
  const send=action('发送并预览',async()=>{
    if(!notes.value.trim()&&!pictures.length)throw Error('请先填写笔记或选择照片');
    if(loading)throw Error('照片处理中');
    if(!configured?.version)return configure();
    const url=configured.url;
    const job=new AbortController();
    controller=job;
    const timer=setTimeout(()=>job.abort(),90000);
    const payload=JSON.stringify({notes:notes.value.trim(),images:pictures,format:format.value||undefined});
    send.querySelector('span').textContent='正在整理…';
    cancel.hidden=false;
    for(const node of [notes,options,photoRow,strip,status])node.inert=true;
    try {
      const token=await service.authorize(configured);
      if(job.signal.aborted || !send.isConnected || !panel.open)return;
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
    } catch(e) {
      if (!send.isConnected || !panel.open || panel.inert)return;
      if(job.signal.aborted) return toast(job.signal.reason==='cancel'?'已取消':'请求超时，请稍后重试');
      if(/设置已变化/.test(e.message))refreshService();
      if(e instanceof TypeError)throw Error('连接失败，请检查网络、服务地址和跨域设置');
      throw e;
    } finally {
      clearTimeout(timer);controller=null;cancel.hidden=true;
      send.querySelector('span').textContent='发送并预览';
      for(const node of [notes,options,photoRow,strip,status])node.inert=false;
    }
  });
  const cancel=button('取消请求',()=>controller?.abort('cancel'),'outline');cancel.hidden=true;
  function configure(){
    service.configure({el,button,modal,toast,row,fieldFor,panel},start);
  }
  const detail=el('small'),settings=button('设置',configure,'text-action'),status=row(detail,settings);
  status.classList.add('service-status');
  let revision=0;
  async function refreshService(){
    const current=++revision;
    configured=null;detail.textContent='读取配置中…';send.hidden=true;
    try{
      const saved=await service.describe();
      if(current!==revision)return;
      configured=saved;
      detail.textContent=saved.version?new URL(saved.url).host:'尚未配置制卡服务';
      detail.title=saved.url;
      settings.textContent=saved.version?'设置':'去设置';
      send.hidden=!saved.version;
    }catch(e){if(current===revision)detail.textContent=e.message;}
  }
  api.append(status,send,cancel);
  const photoRow=row(choose,upload);photoRow.classList.add('photo-row');
  function start(){
    tabsTo(mode);photos();
    modal('AI 制卡',options,notes,files,docs,photoRow,strip,chat,api);
  }

  docs.onchange=safe(async()=>{
    const file=docs.files[0];docs.value='';
    if(!file || loading || reading || controller)return;
    const job=new AbortController(),signal=job.signal;
    reading=job;
    const fileName=el('b','file-title',file.name);
    const progress=el('p','material-status','正在读取文档…');
    progress.setAttribute('role','status');
    const cancel=button('返回',()=>{job.abort();reading=null;start();});
    modal('选取资料',fileName,progress,cancel);
    let reader;
    try{
      reader=await materials.open(file,signal);
    }catch(e){
      if(!signal.aborted){
        job.abort();reading=null;
        progress.textContent=/[一-龥]/.test(e.message)?e.message:'无法读取，请检查文档格式或另存为 PDF';
      }
      return;
    }
    if(signal.aborted || !panel.open)return;
    const count=reader.count+' '+reader.unit;
    const range=input('提取范围','','全部，可填 1-3, 5');
    range.maxLength=160;
    const type=el('select');
    type.setAttribute('aria-label','读取方式');
    if(reader.media)type.add(new Option(reader.pdf?'自动识别扫描页':'文字和配图','auto'));
    type.add(new Option('仅文字','text'));
    if(reader.pdf)type.add(new Option('整页转图','image'));
    const hint=()=>{progress.textContent=type.value==='image'?'适合公式和图表，每批最多 4 页。':
      reader.media?'每批最多 24,000 字和 4 张图。':'旧版 Office 文档仅读取正文。';};
    range.oninput=type.onchange=hint;hint();
    const submit=action('提取到笔记',async()=>{
      range.disabled=type.disabled=true;
      try{
        const {text,images,skipped}=await materials.extract(reader,range.value,type.value,{
          picture,signal,notes:notes.value.trim(),used:pictures.length,
          progress:(n,total)=>{progress.textContent='正在提取　'+n+' / '+total;},
        });
        if(signal.aborted || !panel.open || !submit.isConnected)return;
        notes.value=text;
        pictures.push(...images);
        job.abort();reading=null;start();
        if(skipped)toast('已跳过 '+skipped+' 个无文字内容的片段');
      }catch(e){
        if(!signal.aborted)progress.textContent=/[一-龥]/.test(e.message)?e.message:'提取失败，请缩小范围或换一种读取方式';
      }finally{range.disabled=type.disabled=false;}
    });
    modal('选取资料',fileName,label('提取范围 · 共 '+count,range),reader.media&&label('读取方式',type),progress,row(cancel,submit));
  });
  function load(raw) {
    drafts=D.read(raw,format.value).map(card=>({card,checked:true}));
    previousText=mode==='chat'?raw:undefined;
    scroll=0;
    review();
  }
  function edit(item) {
    const editor=composer(item.card),source=input('来源',item.card.source);
    const chapter=input('章节名',item.card.chapter,'未分章');
    chapter.maxLength=48;source.maxLength=500;
    const names=new Set([...(deck.chapters||[]).map(ch=>ch.name),...drafts.map(d=>d.card.chapter).filter(Boolean)]);
    const list=el('datalist');list.id='suggestedChapters';chapter.setAttribute('list',list.id);
    for(const name of names)list.append(new Option(name,name));
    modal('编辑草稿',...editor.nodes,label('章节名',chapter),list,label('来源',source),
      row(button('取消',review),button('完成',()=>{
        const card=editor.read(source.value);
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
      open.append(top,describeCard(c));
      if(c.source)open.append(el('small','',c.source));
      entry.append(check,open);list.append(entry);
    }
    sync();
    modal('加入「'+deck.name+'」',row(meta,selectAll),list,row(button('返回',start),submit));
    list.scrollTop=scroll;
  }
  start();
};
