// Shared deck picker, local editor and review-before-import dialog.
window.createWorkshop=({db,selected,activate,el,row,button,fieldFor,modal,toast,safe,panel})=>{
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
  function transaction() {
    const expected=db.data.revision,epoch=db.data.epoch,id=selected()?.id;
    return async (change,notice)=>{
      let next=id;
      await db.update(doc=>{
        const deck=F.collection(doc,id);
        const result=change(doc,deck);
        if(typeof result==='string')next=result;
      },{durable:true,expected,epoch});
      activate(next);
      toast(notice);
    };
  }
  function picker() {
    const list=el('div','deck-list');
    for (const d of [{id:'',name:'大学英语六级',progress:db.data},...db.data.collections]) {
      const b=button('',()=>activate(d.id),'deck-option');
      const info=el('span');
      info.append(el('b','',d.name),el('small','',F.count(d.progress)+' / '+(d.cards?.length??FANGGE_BANK.decks.reduce((n,g)=>n+g.cards.length,0))));
      b.append(info);
      if((selected()?.id||'')===d.id){
        b.setAttribute('aria-current','true');
        b.append(el('span','red','✓'));
      }
      list.append(b);
    }
    modal('切换卡组',list);
  }
  function create() {
    const save=transaction(), name=input('卡组名','','例如　近代物理');
    name.maxLength=48;
    const submit=action('创建卡组',()=>save(doc=>F.createDeck(doc,name.value).id,'已创建卡组'));
    name.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)submit.click();};
    const list=el('div','deck-list');
    for (const [title,rows] of demos) {
      const b=action('',()=>save(doc=>F.createDeck(doc,title,rows.map(([front,back])=>({front,back}))).id,'已加入示例卡组'),'deck-option');
      b.append(el('b','',title),el('span','badge',rows.length+' 张'));
      b.disabled=db.data.collections.some(d=>d.name===title);
      list.append(b);
    }
    modal('新建卡组',label('卡组名',name),submit,el('h3','','从示例开始'),list);
    if(!matchMedia('(pointer: coarse)').matches) name.focus();
  }
  function manage() {
    const d=selected(),save=transaction(),name=input('卡组名',d.name);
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
    const rows=[['正面','背面','来源'],...deck.cards.map(c=>[c.front,c.back,c.source])];
    const file=new Blob(['\uFEFF'+rows.map(r=>r.map(quote).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});
    const a=el('a');a.href=URL.createObjectURL(file);a.download=deck.name+'.csv';a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),10000);
    if(deck.cards.some(c=>c.frontImage||c.backImage))toast('CSV 仅含文字，完整图片请用每日计划中的备份导出');
  }
  async function picture(file) {
    if(!file || !file.type.startsWith('image/') || file.type.includes('svg') || file.size>12*1024*1024)
      throw Error('请选择 12 MB 以内的照片或截图');
    const img=new Image(), url=URL.createObjectURL(file);
    try {
      img.src=url;await img.decode();
      const canvas=el('canvas');
      for(const size of [1280,960,720,540]){
        const ratio=Math.min(1,size/Math.max(img.naturalWidth,img.naturalHeight));
        canvas.width=Math.max(1,Math.round(img.naturalWidth*ratio));canvas.height=Math.max(1,Math.round(img.naturalHeight*ratio));
        const ctx=canvas.getContext('2d');
        ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.drawImage(img,0,0,canvas.width,canvas.height);
        const src=canvas.toDataURL('image/jpeg',.8);
        if(src.length<=300000) return src;
      }
      throw Error('图片过大，请先裁剪');
    } finally { URL.revokeObjectURL(url); }
  }
  function edit(card={}) {
    const save=transaction(),draft={...card},editing=!!card.id;
    const source=input('来源',card.source,'选填，如教材第 32 页');source.maxLength=500;
    const sections=[],preview=el('div','entry preview');
    preview.hidden=true;
    let pending=0;
    for(const [key,title] of [['front','正面'],['back','背面']]) {
      const block=el('div','editor-part'),area=el('textarea'),pic=key+'Image';
      area.setAttribute('aria-label',title);
      Object.assign(area,{rows:3,maxLength:12000,value:draft[key]||'',placeholder:key==='front'?'问题或提示':'答案，支持 Markdown 和 $公式$'});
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
      for(const sec of [...sections,ref])sec.hidden=!preview.hidden;
      toggle.querySelector('span').textContent=preview.hidden?'预览':'继续编辑';
      panel.scrollTop=0;
    });
    const submit=action(editing?'保存更改':'保存卡片',()=>{
      const v=read();
      return save((doc,deck)=>{
        if(!editing){F.addCards(deck,[v]);return;}
        F.checkCard(deck,card);
        const i=deck.cards.findIndex(c=>c.id===card.id);
        deck.cards[i]={id:card.id,...v};
      },editing?'已保留学习进度':'卡片已保存');
    });
    const remove=editing && button('删除卡片',()=>{
      if(window.confirm('删除这张卡片及其复习记录？'))return save((doc,deck)=>{F.checkCard(deck,card);F.removeCard(deck,card.id);},'卡片已删除');
    },'outline danger');
    modal(editing?'编辑卡片':'添加卡片',...sections,ref,preview,row(toggle,submit),remove);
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
      const submit=action('导入 '+cards.length+' 张',()=>save((doc,deck)=>{F.addCards(deck,cards);},'已导入 '+cards.length+' 张'));
      submit.disabled=cards.length===0;
      const ext=f?.name.split('.').pop().toLowerCase();
      modal('导入预览',info,invalid.length&&el('p','red','无效记录序号　'+invalid.slice(0,10).join('、')),
        ext==='apkg'&&el('p','','仅导入笔记前两个字段的文字，不含媒体、模板和原学习进度。'),
        ext==='xlsx'&&el('p','','仅导入第一张工作表的前三列。'),
        cards.length>5&&el('h3','','前 5 张'),cards.length&&list,row(button('返回',open),submit));
    });
    function open(){
      modal('批量导入',choose,file,note,text,el('p','','表格依次填写正面、背面、来源（选填）。Markdown 用二级标题写问题，下方写答案。'),check);
    }
    open();
  }
  return {picker,create,manage,edit,importCards};
};
