// Cache only the public application code. Exports live separately in IndexedDB.
const VERSION='skleyka-shell-__BUILD__';
const files=['/','/style.css','/app.js','/favicon.svg','/favicon.ico','/manifest.webmanifest?v=3'];
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(VERSION);
  await Promise.all(files.map(async path=>{
    const res=await fetch(path,{redirect:'error',cache:'no-store'});
    if(!res.ok || (path==='/' ? !(await res.clone().text()).includes('id="library"')
      : res.headers.get('content-type')?.includes('text/html')))throw Error('Unavailable');
    await cache.put(path,res);
  }));
  await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith('skleyka-shell-')&&key!==VERSION)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const req=event.request,url=new URL(req.url);
  if(req.method!=='GET'||url.origin!==location.origin)return;
  const key=url.pathname+url.search;
  if(!files.includes(key))return;
  event.respondWith((async()=>{
    const cache=await caches.open(VERSION);
    return await cache.match(key)||fetch(req);
  })());
});
