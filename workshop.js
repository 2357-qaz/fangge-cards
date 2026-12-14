// Deck management, local editor and review-before-import dialog.
window.createWorkshop=({db,selected,activate,el,row,button,fieldFor,modal,toast,safe,panel,choices})=>{
  const F=window.Fangge,C=window.FanggeContent;
  const demos=[
    ['线性代数',[
      ['非齐次方程组 $Ax=b$ 何时有解？','**充要条件**\n$$\\operatorname{rank} A=\\operatorname{rank}[A\\mid b]$$\n右端向量 $b$ 必须在 $A$ 的列空间内。'],
      ['设 $A$ 有 $n$ 列。方程 $Ax=b$ 有无穷多解的条件是什么？','$$r(A)=r([A\\mid b])<n$$\n自由变量的个数为 $n-r(A)$。'],
      ['若 $\\det A=0$，$Ax=b$ 一定有无穷多解吗？','**不一定。** 取 $A=0$。当 $b\\ne 0$ 时无解，$b=0$ 时有无穷多解。'],
      ['矩阵 $A$ 可逆时，如何用伴随矩阵写出逆矩阵？','$$A^{-1}=\\frac{A^*}{\\det A}$$\n这里 $A^*$ 表示伴随矩阵。'],
      ['四个三维向量能否线性无关？','**不能。** 向量组的秩至多为 3，小于向量个数 4。'],
      ['若 $A$ 有 $n$ 列，齐次方程组基础解系中有几个向量？','$$\\dim\\ker A=n-r(A)$$\n秩等于 $n$ 时只有零解。']
    ]],
    ['数学物理方法',[
      ['采用负指数且正变换不带系数时，傅里叶变换如何定义？','$$F(\\omega)=\\int_{-\\infty}^{\\infty} f(x)e^{-i\\omega x}\\,dx$$'],
      ['正变换核为 $e^{-i\\omega x}$。若 $f$ 光滑且快速衰减，$f^{\\prime}(x)$ 的傅里叶变换是什么？','$$\\mathcal F[f^{\\prime}](\\omega)=i\\omega F(\\omega)$$\n分部积分后，边界项消失。'],
      ['正变换核为 $e^{-i\\omega x}$，平移 $f(x-a)$ 后频谱怎样变化？','$$\\mathcal F[f(x-a)]=e^{-i\\omega a}F(\\omega)$$\n幅度不变，相位随频率线性变化。'],
      ['在 $[-L,L]$ 上展开偶函数的傅里叶级数，哪些系数为零？','全部正弦系数 $b_n=0$。偶函数乘以奇函数，所得奇函数在对称区间上积分为零。'],
      ['一维热方程 $u_t=\\alpha u_{xx}$ 中代入 $u=X(x)T(t)$，如何分离变量？','$$\\frac{T^{\\prime}}{\\alpha T}=\\frac{X^{\\prime\\prime}}{X}=-\\lambda$$\n得到 $X^{\\prime\\prime}+\\lambda X=0$ 和 $T^{\\prime}+\\alpha\\lambda T=0$。'],
      ['$f(z)$ 在 $z_0$ 有一阶极点，如何求留数？','$$\\operatorname{Res}_{z=z_0} f(z)=\\lim_{z\\to z_0}(z-z_0)f(z)$$']
    ]]
  ];
  const demoChapters=[
    ['线性方程组','线性方程组','线性方程组','矩阵与向量','矩阵与向量','线性方程组'],
    ['傅里叶变换','傅里叶变换','傅里叶变换','傅里叶级数','分离变量法','复变函数']
  ];
  const label=(name,input)=>{
    const l=el('label','editor-field',name);
    l.append(fieldFor(input));return l;
  };
  const input=(name,value='',placeholder='')=>{
    const node=el('input');
    Object.assign(node,{type:'text',value,placeholder,autocomplete:'off'});
    node.setAttribute('aria-label',name);
    return node;
  };
  function action(text,run,cls='primary') {
    const b=button(text,async()=>{
      if(b.disabled)return;
      b.disabled=true;
      try {await run();} finally {b.disabled=false;}
    },cls);
    return b;
  }
  function transaction(creatingDeck=false) {
    const expected=db.data.revision,epoch=db.data.epoch,id=creatingDeck?'':selected().id;
    return async (change,notice)=>{
      let next=id===F.SUPPLEMENT?'':id;
      await db.update(doc=>{
        const deck=id===F.SUPPLEMENT?F.personalDeck(doc,true):F.collection(doc,id);
        const result=change(doc,deck);
        if(typeof result==='string')next=result;
      },{durable:true,expected,epoch});
      activate(next);
      toast(notice);
    };
  }
  function create(initial='') {
    const save=transaction(true), name=input('卡组名',initial,'例如　近代物理');
    name.maxLength=48;
    const submit=action('创建卡组',()=>save(doc=>F.createDeck(doc,name.value).id,'已创建卡组'));
    name.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)submit.click();};
    const list=el('div','deck-list');
    for (const [index,[title,rows]] of demos.entries()) {
      const b=action('',()=>save(doc=>{
        const deck=F.createDeck(doc,title);
        F.addRows(deck,rows.map(([front,back],i)=>({front,back,chapter:demoChapters[index][i]})));
        return deck.id;
      },'已加入示例卡组'),'deck-option');
      b.append(el('b','',title),el('span','badge',rows.length+' 张'));
      b.disabled=db.data.collections.some(d=>d.name===title);
      list.append(b);
    }
    modal('新建卡组',label('卡组名',name),submit,el('h3','','从示例开始'),list);
    if(!matchMedia('(pointer: coarse)').matches) name.focus();
  }
  function manage() {
    const d=selected(),save=transaction(),name=input('卡组名',d.name);
    if(d.id===F.SUPPLEMENT){
      modal('我的补充',button('新建章节',()=>assign(true)),
        d.chapters?.length && button('整理章节',organize),
        d.cards.length && button('导出补充卡片 CSV',()=>csv(d)));
      return;
    }
    name.maxLength=48;
    modal('管理卡组',label('卡组名',name),
      action('保存名称',()=>save((doc,deck)=>{deck.name=F.deckName(doc,name.value,d.id);},'卡组已更名')),
      button('导出本组 CSV',()=>csv(d)),
      button('删除卡组',()=>modal('删除卡组',el('p','','将删除「'+d.name+'」的 '+d.cards.length+' 张卡片及本组进度。'),
        row(button('取消',manage),action('确认删除',()=>save(doc=>{
          doc.collections=doc.collections.filter(v=>v.id!==d.id);return '';
        },'已删除卡组'),'outline danger'))),'outline danger'));
  }
  function csv(deck) {
    const quote=t=>'"'+String(t||'').replace(/^[=+\-@\t\r]/,"'$&").replaceAll('"','""')+'"';
    const names=new Map(deck.chapters?.map(ch=>[ch.id,ch.name]));
    const rows=[['正面','背面','来源','章节'],...deck.cards.map(c=>[c.front,c.back,c.source,names.get(c.chapterId)])];
    const file=new Blob(['\uFEFF'+rows.map(r=>r.map(quote).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});
    const a=el('a');a.href=URL.createObjectURL(file);a.download=deck.name+'.csv';a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),10000);
    if(deck.cards.some(c=>c.frontImage||c.backImage))toast('CSV 仅含文字，完整图片请到「设置 → 备份与恢复」导出');
  }
  // Use the platform picker on mobile, including in the import preview.
  function destination(deck,value='',mixed=false) {
    const select=el('select');
    select.setAttribute('aria-label','所属章节');
    if(mixed) select.add(new Option('沿用表格章节','*'));
    select.add(new Option('未分章',''));
    for(const ch of deck.chapters||[]) select.add(new Option(ch.name,ch.id));
    select.add(new Option('＋ 新建章节','+'));
    const name=input('新章节名','','章节名');
    name.maxLength=48;
    const field=fieldFor(name),box=label('所属章节',select);
    box.append(field);
    select.value=mixed?'*':value;
    const update=()=>{field.hidden=select.value!=='+';};
    select.onchange=update;
    update();
    function read() {
      if (select.value==='*') return null;
      if (select.value==='+') return F.chapterName(name.value);
      return deck.chapters?.find(ch=>ch.id===select.value)?.name || '';
    }
    return {box,read};
  }
  function organize() {
    const d=selected(), list=el('div','deck-list');
    for (const ch of F.chapterGroups(d)) {
      if(!ch.id) continue;
      const edit=button('',()=>rename(ch),'deck-option');
      edit.append(el('b','',ch.name),el('small','',ch.cards.length+' 张　›'));
      list.append(edit);
    }
    const move=button('移动卡片',()=>assign(false),'primary');
    move.disabled=!d.cards.length;
    modal('整理章节',move,list);
  }
  function rename(ch) {
    const save=transaction(),name=input('章节名',ch.name);
    name.maxLength=48;
    const remove=()=>modal('移除章节',el('p','',ch.cards.length?
      '「'+ch.name+'」中的 '+ch.cards.length+' 张卡将移到未分章，学习记录保留。':'移除空章节「'+ch.name+'」？'),
      row(button('取消',()=>rename(ch)),action('移除章节',()=>save((doc,d)=>F.removeChapter(d,ch.id),'已移除章节'),'outline danger')));
    modal('编辑章节',label('章节名',name),
      action('保存名称',()=>save((doc,d)=>{F.setChapter(d,name.value,ch.id);},'章节已更名')),
      button('移除章节',remove,'outline danger'));
  }
  function assign(creating) {
    const d=selected(),save=transaction(),name=input('章节名','','例如　线性方程组');
    name.maxLength=48;
    const target=destination(d);
    const selectedIds=new Set();
    const submit=action('',()=>{
      const value=creating?F.chapterName(name.value):target.read();
      return save((doc,deck)=>{
        const existing=deck.chapters?.find(ch=>ch.name===value);
        const id=creating ? F.setChapter(deck,value) : value ? (existing?.id || F.setChapter(deck,value)) : '';
        if(selectedIds.size) F.moveCards(deck,selectedIds,id);
      },creating?'已创建章节':'已移动 '+selectedIds.size+' 张');
    });
    const find=input('筛选待移动卡片','','搜索题面、答案或章节');
    find.type='search';
    const list=el('div','assign-list'),all=button('',toggleAll,'text-action'),status=el('small');
    const chapters=new Map(d.chapters?.map(ch=>[ch.id,ch.name]));
    const group=c=>chapters.get(c.chapterId)||'未分章';
    let matches=[],offset=0;
    function sync() {
      const n=selectedIds.size;
      submit.disabled=!creating && !n;
      submit.querySelector('span').textContent=creating?'创建章节':n?'移动 '+n+' 张':'移动卡片';
      status.textContent='已选 '+n+' 张';
      all.disabled=!matches.length;
      all.textContent=matches.length && matches.every(c=>selectedIds.has(c.id))?'取消全选':'全选 '+matches.length+' 张';
    }
    function toggleAll() {
      const remove=matches.every(c=>selectedIds.has(c.id));
      for(const c of matches) if(remove)selectedIds.delete(c.id);else selectedIds.add(c.id);
      for(const node of list.querySelectorAll('input')) node.checked=selectedIds.has(node.value);
      sync();
    }
    function more() {
      for(const c of matches.slice(offset,offset+40)){
        const item=el('label','assign-item'),input=el('input'),title=el('span');
        input.type='checkbox';input.value=c.id;input.checked=selectedIds.has(c.id);
        input.onchange=()=>{if(input.checked)selectedIds.add(c.id);else selectedIds.delete(c.id);sync();};
        const text=el('span','assign-question',c.front || c.back || '图片卡');
        if(c.frontImage && !c.front){
          const img=el('img');img.src=c.frontImage;img.alt='图片卡';text.replaceChildren(img);
        }
        title.append(text,el('small','',group(c)));
        item.append(input,title);list.append(item);
      }
      offset+=40;
      if(offset<matches.length) {
        const next=button('显示更多',()=>{next.remove();more();},'text-action');
        list.append(next);
      }
    }
    function filter() {
      const q=find.value.trim().toLowerCase();
      matches=d.cards.filter(c=>!q||[c.front,c.back,c.source,group(c)].some(s=>s?.toLowerCase().includes(q)));
      list.replaceChildren();list.scrollTop=0;offset=0;
      if(!matches.length)list.append(el('p','empty','没有匹配项'));
      more();sync();
    }
    find.oninput=filter;
    filter();
    modal(creating?'新建章节':'移动卡片',creating?label('章节名',name):target.box,
      ...(d.cards.length?[fieldFor(find),row(status,all),list]:[]),submit);
  }
  async function picture(file,scan=false) {
    if(!file || !file.type.startsWith('image/') || file.type.includes('svg') || file.size>12*1024*1024)
      throw Error('请选择 12 MB 以内的照片或截图');
    const img=new Image(), url=URL.createObjectURL(file);
    try {
      img.src=url;await img.decode();
      const canvas=el('canvas');
      for(const size of scan?[1920,1600,1280,960]:[1280,960,720,540]){
        const ratio=Math.min(1,size/Math.max(img.naturalWidth,img.naturalHeight));
        canvas.width=Math.max(1,Math.round(img.naturalWidth*ratio));canvas.height=Math.max(1,Math.round(img.naturalHeight*ratio));
        const ctx=canvas.getContext('2d');
        ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.drawImage(img,0,0,canvas.width,canvas.height);
        const src=canvas.toDataURL('image/jpeg',scan ? .88 : .8);
        if(src.length<=(scan?1400000:300000)) return src;
      }
      throw Error('图片过大，请先裁剪');
    } finally { URL.revokeObjectURL(url); }
  }
  function edit(card={}) {
    const save=transaction(),draft={...card},editing=!!card.id,deck=selected();
    const hints=deck.id===F.SUPPLEMENT?{front:'英文单词或短语',back:'中文释义或例句'}:
      {front:'问题或提示',back:'答案，支持 Markdown 和 $公式$'};
    const source=input('来源',card.source,'选填，如教材第 32 页');source.maxLength=500;
    const sections=[],preview=el('div','entry preview');
    preview.hidden=true;
    let pending=0;
    for(const [key,title] of [['front','正面'],['back','背面']]) {
      const block=el('div','editor-part'),area=el('textarea'),pic=key+'Image';
      area.setAttribute('aria-label',title);
      Object.assign(area,{rows:3,maxLength:12000,value:draft[key]||'',placeholder:hints[key]});
      area.oninput=()=>{draft[key]=area.value;};
      const upload=el('input');upload.type='file';upload.accept='image/*';upload.hidden=true;
      const thumb=el('img','thumb');
      const set=src=>{
        draft[pic]=src;
        if(src)thumb.src=src;else thumb.removeAttribute('src');
        thumb.hidden=!src;
        imageBtn.textContent=src?'移除图片':'＋ 配图';
      };
      const imageBtn=button('',()=>draft[pic]?set(''):upload.click(),'attach');
      imageBtn.setAttribute('aria-label',title+'配图');
      upload.onchange=safe(async()=>{
        if(!upload.files.length)return;
        pending++;
        try { set(await picture(upload.files[0])); }
        finally { upload.value='';pending--; }
      });
      set(draft[pic]);
      block.append(row(el('b','',title),imageBtn),area,thumb,upload);
      sections.push(block);
    }
    const chapter=destination(deck,card.chapterId);
    const ref=label('来源',source);
    const read=()=>{
      if(pending)throw Error('图片处理中');
      return F.cardFields({...draft,source:source.value});
    };
    const toggle=button('预览',()=>{
      if(preview.hidden) {
        const v=read();
        preview.replaceChildren(C.side(v,'front'),el('hr'),C.side(v,'back'),el('small','citation',v.source));
      }
      preview.hidden=!preview.hidden;
      for(const sec of [...sections,ref,chapter.box])sec.hidden=!preview.hidden;
      toggle.querySelector('span').textContent=preview.hidden?'预览':'继续编辑';
      panel.querySelector('#panelScroll').scrollTop=0;
    });
    const submit=action(editing?'保存更改':'保存卡片',()=>{
      const v=read(),target=chapter.read();
      delete v.chapterId;
      return save((doc,deck)=>{
        if(target) v.chapterId=deck.chapters?.find(ch=>ch.name===target)?.id || F.setChapter(deck,target);
        if(!editing){F.addCards(deck,[v]);return;}
        F.checkCard(deck,card);
        const i=deck.cards.findIndex(c=>c.id===card.id);
        deck.cards[i]={id:card.id,...v};
      },editing?'已保留学习进度':'卡片已保存');
    });
    const remove=editing && button('删除卡片',()=>{
      if(window.confirm('删除这张卡片及其复习记录？'))return save((doc,deck)=>{F.checkCard(deck,card);F.removeCard(deck,card.id);},'卡片已删除');
    },'outline danger');
    modal(editing?'编辑卡片':'添加卡片',...sections,chapter.box,ref,preview,row(toggle,submit),remove);
  }
  function importCards() {
    const d=selected(),save=transaction(),text=el('textarea'),file=el('input');
    file.type='file';file.accept='.csv,.tsv,.txt,.md,.markdown,.xlsx,.apkg';file.hidden=true;
    text.rows=6;text.placeholder='每行一张，用制表符或 :: 分隔\n例如　动能公式 :: $E_k=mv^2/2$';
    text.setAttribute('aria-label','粘贴卡片');
    const choose=button('选择文件',()=>file.click());
    const note=el('p','','CSV、TSV、Excel (.xlsx)、Markdown、Anki (.apkg / .txt)');
    file.onchange=()=>{
      if(!file.files.length)return;
      choose.querySelector('span').textContent=file.files[0].name;
      text.value='';
    };
    text.oninput=()=>{file.value='';choose.querySelector('span').textContent='选择文件';};
    const check=action('预览导入',async()=>{
      const f=file.files[0];
      const value=text.value,rows=await C.readCards(f,value);
      if (!check.isConnected || !panel.open || value!==text.value || f!==file.files[0]) return;
      const {cards,invalid,duplicate}=C.checkRows(rows,d);
      const info=el('p','','将加入「'+d.name+'」'+cards.length+' 张，重复 '+duplicate+' 张，无效 '+invalid.length+' 张。');
      const list=el('div','import-list');
      for(const c of cards.slice(0,5)) {
        const preview=el('div','import-card');
        preview.append(C.side(c,'front'),C.side(c,'back'));
        list.append(preview);
      }
      const target=destination(d,'',cards.some(c=>c.chapter));
      const submit=action('导入 '+cards.length+' 张',()=>{
        const choice=target.read();
        return save((doc,deck)=>F.addRows(deck,choice===null?cards:cards.map(c=>({...c,chapter:choice}))),'已导入 '+cards.length+' 张');
      });
      submit.disabled=cards.length===0;
      const ext=f?.name.split('.').pop().toLowerCase();
      modal('导入预览',info,invalid.length&&el('p','red','无效记录序号　'+invalid.slice(0,10).join('、')),
        ext==='apkg'&&el('p','','仅导入笔记前两个字段的文字，不含媒体、模板和原学习进度。'),
        ext==='xlsx'&&el('p','','仅导入第一张工作表。'),cards.length&&target.box,
        cards.length>5&&el('h3','','前 5 张'),cards.length&&list,row(button('返回',open),submit));
    });
    function open(){
      modal('批量导入',choose,file,note,text,el('p','','表格依次填写正面、背面、来源（选填），第四列可用「章节」表头。Markdown 用二级标题写问题，下方写答案。'),check);
    }
    open();
  }
  const aiCards=()=>window.openCardAssistant({
    selected,transaction,el,button,action,modal,toast,row,fieldFor,label,input,safe,panel,choices,picture
  });
  return {create,manage,edit,importCards,assign,organize,aiCards};
};
