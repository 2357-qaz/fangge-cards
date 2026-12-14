/* Static app shell. Keep each release atomic for offline clients. */
const PREFIX = 'fangge-cards-';
const CACHE = PREFIX + 'v22';
const ROOT = self.registration.scope;
const ASSETS = ['./','./index.html','./style.css','./bank.js','./core.js','./math.css','./content.js','./drafts.js','./service.js','./materials.js','./legacy-office.js','./pdf-reader.js','./pdf-worker.js','./pdf-data.zip',
  './assistant.js','./workshop.js','./plan.js','./cards-sql.wasm','./app.js','./glass.js',
  './manifest.webmanifest','./icon-192.png','./icon-512.png','./maskable-512.png','./apple-touch-icon.png'];
const urls = new Set(ASSETS.map(path=>new URL(path,ROOT).href));
self.addEventListener('install', event=>{
  event.waitUntil(caches.open(CACHE)
    .then(cache=>cache.addAll([...urls].map(u=>new Request(u,{cache:'reload'}))))
    .then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys()
    .then(keys=>Promise.all(keys.filter(k=>k.startsWith(PREFIX) && k!==CACHE).map(k=>caches.delete(k))))
    .then(()=>self.clients.claim()));
});
self.addEventListener('fetch',event=>{
  const request=event.request;
  if (request.method!=='GET') return;
  const url=new URL(request.url);
  url.search='';
  url.hash='';
  if (!urls.has(url.href)) return;
  event.respondWith(caches.open(CACHE).then(async cache=>{
    const hit=await cache.match(url.href);
    if(hit)return hit;
    try {return await fetch(request);}
    catch(error){
      if(request.mode==='navigate')return (await cache.match(ROOT)) || Response.error();
      throw error;
    }
  }));
});
