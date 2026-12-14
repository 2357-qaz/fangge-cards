// Keep the credential separate from progress, exports, service-worker caches
// and the provider key. Same-origin scripts can use it on this device.
window.FanggeService=(()=>{
  'use strict';
  const D=window.FanggeDrafts,legacy='fangge-extraction-url';
  const failure='无法读写本机设置，请检查浏览器的站点存储权限';
  function store(write,operation){
    return new Promise((resolve,reject)=>{
      const fail=()=>reject(Error(failure));
      if(!window.indexedDB || !window.crypto?.subtle)return fail();
      const req=indexedDB.open('fangge-service',1);
      req.onerror=req.onblocked=fail;
      req.onupgradeneeded=()=>req.result.createObjectStore('settings');
      req.onsuccess=()=>{
        const db=req.result;
        try {
          const tx=db.transaction('settings',write?'readwrite':'readonly');
          const request=operation(tx.objectStore('settings'));
          tx.oncomplete=()=>resolve(request.result);
          tx.onabort=tx.onerror=fail;
        } catch {fail();}
        finally {db.close();}
      };
    });
  }
  const get=()=>store(false,s=>s.get('api'));
  function previous(){
    try{return D.endpoint(localStorage.getItem(legacy));}catch{return '';}
  }
  const forgetOld=()=>{try{localStorage.removeItem(legacy);}catch{}};
  async function describe(){
    const saved=await get();
    return saved?{url:D.endpoint(saved.url),version:saved.version}:{url:previous(),version:''};
  }
  const bytes=text=>new TextEncoder().encode(text);
  async function save(address,value){
    const url=D.endpoint(address.trim()),token=value.trim();
    if(!token || /^sk-/i.test(token) || !/^[\x21-\x7e]{1,512}$/.test(token))
      throw Error('请填写制卡服务访问码，不要使用模型密钥');
    const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const secret=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:bytes(url)},key,bytes(token));
    const version=Array.from(iv).join('-');
    await store(true,s=>s.put({url,key,iv,secret,version},'api'));
    forgetOld();
    return {url,version};
  }
  async function clear(){
    await store(true,s=>s.delete('api'));forgetOld();
  }
  async function authorize(current){
    const saved=await get();
    if(!saved || saved.version!==current?.version || D.endpoint(saved.url)!==current.url)
      throw Error('制卡设置已变化，请重新确认服务地址');
    try{
      const token=await crypto.subtle.decrypt({name:'AES-GCM',iv:saved.iv,additionalData:bytes(saved.url)},saved.key,saved.secret);
      return new TextDecoder().decode(token);
    }catch{throw Error('无法读取访问码，请重新保存 API 设置');}
  }
  function configure({el,button,modal,toast,row,fieldFor,panel,dismiss},back){
    const address=el('input'),access=el('input'),info=el('p','','正在读取本机设置…');
    Object.assign(address,{type:'url',placeholder:'https://…/v1/cards',autocomplete:'off',autocapitalize:'off',spellcheck:false});
    Object.assign(access,{type:'password',autocomplete:'off',maxLength:512,placeholder:'由制卡服务提供'});
    function label(text,input){
      const field=el('label','editor-field',text);
      input.setAttribute('aria-label',text);field.append(fieldFor(input));return field;
    }
    const submit=button('保存设置',()=>commit(false),'primary');
    const reset=button('清除本机配置',()=>commit(true),'outline danger');
    const cancel=button('返回',()=>back());
    let current;
    function lock(busy) {
      address.disabled=access.disabled=submit.disabled=reset.disabled=busy;
    }
    async function commit(remove){
      if(!current || submit.disabled)return;
      if(remove && !window.confirm('清除这台设备上的制卡服务地址和访问码？'))return;
      lock(true);
      try {
        if(remove)await clear();
        else if(access.value || !current.version || address.value.trim()!==current.url)
          await save(address.value,access.value);
        try{localStorage.setItem('fangge-ai-mode',remove?'chat':'api');}catch{}
        access.value='';
        if(!submit.isConnected || !panel.open)return;
        if(back)back();else dismiss();
        toast(remove?'本机配置已清除':'制卡设置已保存');
      }finally{lock(false);}
    }
    address.oninput=()=>{access.value='';access.placeholder='由制卡服务提供';};
    panel.addEventListener('close',()=>{access.value='';},{once:true});
    lock(true);reset.hidden=true;
    modal('制卡 API 设置',label('制卡服务地址',address),label('服务访问码',access),info,
      back?row(cancel,submit):submit,reset);
    describe().then(snapshot=>{
      if(!address.isConnected || !panel.open)return;
      current=snapshot;
      address.value=current.url;
      if(current.version)access.placeholder='已保存，输入可替换';
      reset.hidden=!current.url;
      info.textContent='访问码仅保存在本机，不随卡组备份。请勿填写模型密钥。';
      lock(false);
    }).catch(()=>{info.textContent=failure;});
  }
  return {describe,authorize,configure};
})();
