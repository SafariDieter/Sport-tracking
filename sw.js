// Offline-Modus: App-Dateien liegen im Cache. Seite: erst Netz (max. 3 s, damit Updates ankommen), sonst Cache.
// Texterkennung (ocr/): direkt aus dem Cache, weil die Dateien groß sind und sich kaum ändern.
const C='sport-v11',OCR='sport-ocr-v1';
const FILES=['./','index.html','manifest.webmanifest','icon-192.png','icon-512.png','apple-touch-icon.png','ocr/display-ocr.js'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(FILES)));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C&&k!==OCR).map(k=>caches.delete(k)))));self.clients.claim()});
const timeout=(p,ms)=>new Promise((res,rej)=>{const t=setTimeout(()=>rej(new Error('timeout')),ms);p.then(v=>{clearTimeout(t);res(v)},e=>{clearTimeout(t);rej(e)})});
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin)return;
  if(/\/ocr\/(?!display-ocr\.js)/.test(u.pathname)){e.respondWith(caches.open(OCR).then(async c=>{const hit=await c.match(e.request);if(hit)return hit;const r=await fetch(e.request);if(r.ok)c.put(e.request,r.clone());return r}));return}
  const net=fetch(e.request).then(r=>{if(r.ok){const cp=r.clone();caches.open(C).then(c=>c.put(e.request,cp))}return r});
  e.respondWith(timeout(net,3000).catch(()=>caches.match(e.request,{ignoreSearch:true}).then(r=>r||net)).catch(()=>caches.match('index.html')))});
