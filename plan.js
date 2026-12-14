// Daily plan controls. The real number field also works without the glass bundle.
window.FanggePlan = (() => {
  'use strict';
  const F=window.Fangge;
  const clamp=n=>Math.max(0,Math.min(100,n));

  function quantity({el,button,fieldFor},name,initial,change) {
    const field=el('input'),drum=el('span','plan-drum'),digits=el('span','plan-digits');
    Object.assign(field,{type:'number',min:0,max:100,step:1,inputMode:'numeric',value:initial});
    field.setAttribute('aria-label',name+'每日新增');
    digits.setAttribute('aria-hidden','true');
    digits.dataset.reel=initial;
    drum.append(field,digits);
    const box=fieldFor(drum);
    box.classList.add('stepper');
    const less=button('−',()=>step(-1),'step'),more=button('+',()=>step(1),'step');
    less.setAttribute('aria-label','减少'+name+'每日新增');
    more.setAttribute('aria-label','增加'+name+'每日新增');
    box.prepend(less);
    box.append(more);

    function sync() {
      const n=field.valueAsNumber;
      const valid=field.value!=='' && field.validity.valid;
      if (valid) digits.dataset.reel=n;
      less.disabled=valid && n===0;
      more.disabled=valid && n===100;
      change();
    }
    function set(n) {
      field.value=clamp(Math.round(n));
      sync();
    }
    function step(by) {
      field.blur();
      set((field.valueAsNumber || 0)+by);
    }
    field.required=true;
    field.setAttribute('aria-keyshortcuts','ArrowUp ArrowDown PageUp PageDown');
    less.disabled=initial===0;more.disabled=initial===100;
    field.addEventListener('input',sync);
    field.addEventListener('focus',()=>field.select());
    field.addEventListener('keydown',e=>{
      const by={ArrowUp:1,ArrowDown:-1,PageUp:10,PageDown:-10}[e.key];
      if (by) {
        e.preventDefault();
        set((field.valueAsNumber || 0)+by);
        field.select();
      }
      if(e.key==='Enter'){ e.preventDefault();field.blur(); }
    });
    // Only the number itself captures vertical drags. Either side of the
    // control is still available to scroll a long list of decks.
    let drag,acc=0,last=0;
    drum.addEventListener('pointerdown',e=>{
      if(!e.isPrimary || e.button!==0 || document.activeElement===field) return;
      e.preventDefault();
      drum.setPointerCapture(e.pointerId);
      drag={id:e.pointerId,y:e.clientY,base:field.valueAsNumber || 0,moved:false};
    });
    drum.addEventListener('pointermove',e=>{
      if(drag?.id!==e.pointerId) return;
      const dy=drag.y-e.clientY;
      if(!drag.moved && Math.abs(dy)<6) return;
      drag.moved=true;
      const n=clamp(drag.base+Math.round(dy/12));
      if(n!==field.valueAsNumber) set(n);
    });
    drum.addEventListener('pointerup',e=>{
      if(drag?.id!==e.pointerId) return;
      if(!drag.moved) field.focus({preventScroll:true});
      drag=null;
    });
    drum.addEventListener('lostpointercapture',()=>{drag=null;});
    drum.addEventListener('wheel',e=>{
      if(e.ctrlKey || !e.deltaY || Math.abs(e.deltaX)>Math.abs(e.deltaY)) return;
      e.preventDefault();
      if(e.timeStamp-last>160 || Math.sign(acc)!==Math.sign(e.deltaY)) acc=0;
      last=e.timeStamp;
      acc+=e.deltaMode ? Math.sign(e.deltaY)*40 : e.deltaY;
      if(Math.abs(acc)>=36){step(-Math.sign(acc));acc=0;}
    },{passive:false});
    return {box,field};
  }

  function build(ui,choices,current,filters) {
    const {el,button,fieldFor,disclosure}=ui;
    const board=el('div','plan-board'),heading=el('div','row plan-heading'),total=el('span');
    // Exclude moving row labels from the glass backdrop during a fold.
    board.dataset.glassSkip='';
    heading.append(el('h2','','每日卡组'),total);
    board.append(heading);
    const firstPlan=choices.every(([, ,state])=>state.settings.inPlan===undefined);
    const rows=[];
    function update() {
      let count=0,sum=0;
      for(const r of rows) {
        const included=r.check.getAttribute('aria-checked')==='true';
        const n=r.field.valueAsNumber;
        const valid=r.field.validity.valid;
        r.summary.textContent=!valid?'请检查':!included?'未加入':n?n+(r.id?' 张':' 词'):'只复习';
        if(included) {count++;if(valid) sum+=n;}
      }
      total.textContent=count?count+' 组 · '+(sum?'新增上限 '+sum+' 张':'只复习'):'未选卡组';
    }
    for(const [id,name,progress] of choices) {
      const before=progress.settings;
      const item=el('div','plan-row'),section=el('details','series'),title=el('summary');
      const body=el('div','series-body'),summary=el('span','plan-count');
      section.dataset.deck=id || 'english';
      const check=button('',()=>{
        check.setAttribute('aria-checked',String(check.getAttribute('aria-checked')!=='true'));
        update();
      },'plan-check');
      check.setAttribute('role','checkbox');
      check.setAttribute('aria-label',name+'加入每日计划');
      check.setAttribute('aria-checked',String(firstPlan ? id===current : !!before.inPlan));
      title.append(el('span','series-name',name),summary);
      const line=el('div','row quantity');
      const changed=()=>{
        if(check.getAttribute('aria-checked')!=='true') check.setAttribute('aria-checked','true');
        update();
      };
      const {field,box}=quantity(ui,name,before.limit,changed);
      line.append(el('span','','每日新增'),box);
      body.append(line);
      let filter;
      if(!id) {
        filter=el('select');
        filter.setAttribute('aria-label','新词范围');
        filter.addEventListener('change',changed);
        for(const [key,text] of Object.entries(filters)) filter.add(new Option(text,key,false,before.filter===key));
        const range=el('label','row plan-range');
        range.append(el('span','','新词范围'),fieldFor(filter));
        body.append(range);
      }
      if(progress.days[F.day()]?.extra) body.append(el('small','','调整数量或范围会取消本组今天的追加名额'));
      section.append(title,body);
      disclosure(section,'plan:'+id,title,body);
      item.append(check,section);
      board.append(item);
      rows.push({id,name,before,check,section,summary,field,filter});
    }
    update();

    // Read a single draft before taking the database lock. Preserve later
    // grades and mode changes from another window, never a stale deck edit.
    function read() {
      const patch=[];
      for(const r of rows) {
        if(!r.field.checkValidity()) {
          r.section.open=true;
          r.field.focus();
          throw new Error(r.name+'的新增量应为 0 到 100 的整数');
        }
        const limit=r.field.valueAsNumber, filter=r.filter?.value || 'all';
        const inPlan=r.check.getAttribute('aria-checked')==='true';
        if(limit!==r.before.limit || filter!==r.before.filter || inPlan!==r.before.inPlan)
          patch.push({id:r.id,limit,filter,inPlan,before:r.before});
      }
      return doc=>{
        const today=F.day();
        for(const {id,limit,filter,inPlan,before} of patch) {
          const {settings,days}=F.active(doc,id);
          if(['limit','filter','inPlan'].some(k=>settings[k]!==before[k]))
            throw new Error('计划已在另一窗口修改，请重新打开设置');
          if(days[today] && (limit!==before.limit || filter!==before.filter)) days[today].extra=0;
          Object.assign(settings,{limit,filter,inPlan});
        }
      };
    }
    return {board,read};
  }
  return {build};
})();
