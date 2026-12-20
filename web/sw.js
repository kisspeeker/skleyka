const build='__BUILD__';
const VERSION='skleyka-shell-'+build;
const files=['/','/style.css?v='+build,'/app.js?v='+build,'/capcut.js?v='+build,'/export.js?v='+build,'/favicon.svg','/favicon.ico','/manifest.webmanifest?v=3'];
const fresh={redirect:'error',cache:'no-store',credentials:'same-origin'};
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(VERSION);
  await Promise.all(files.map(async path=>{
    const res=await fetch(path,fresh);
    if(!res.ok || (path==='/' ? !(await res.clone().text()).includes('data-build="'+build+'"')
      : res.headers.get('content-type')?.includes('text/html')))throw Error('Unavailable');
    await cache.put(path,res);
  }));
  await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  await self.clients.claim();
  for(const key of await caches.keys())if(key.startsWith('skleyka-shell-')&&key!==VERSION)await caches.delete(key);
})()));

async function launch(){
  const cache=await caches.open(VERSION);
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),3500);
  try{
    const res=await fetch('/',{...fresh,signal:controller.signal});
    if(res.ok && /data-build="[a-f0-9]{20}"/.test(await res.clone().text()))return res;
  }catch{}finally{clearTimeout(timer)}
  return await cache.match('/')||fetch('/');
}
self.addEventListener('fetch',event=>{
  const req=event.request,url=new URL(req.url);
  if(req.cache==='no-store'||req.cache==='reload')return;
  if(req.method!=='GET'||url.origin!==location.origin)return;
  if(req.mode==='navigate'&&url.pathname==='/'&&(!url.search||url.searchParams.has('v'))){
    event.respondWith(launch());
    return;
  }
  const key=url.pathname+url.search;
  if(!files.includes(key)||key==='/')return;
  event.respondWith((async()=>{
    const cache=await caches.open(VERSION);
    return await cache.match(key)||fetch(req);
  })());
});

self.addEventListener('message',event=>{
  if(event.data==='GET_BUILD')event.source?.postMessage({type:'BUILD',build});
});

self.addEventListener('push',event=>{
  event.waitUntil(self.registration.showNotification('Монтаж готов',{
    body:'Открыть Склейку',icon:'/icon-192.png'
  }));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil((async()=>{
    const windows=await self.clients.matchAll({type:'window'});
    const app=windows.find(client=>new URL(client.url).pathname==='/');
    if(app)return app.focus();
    return self.clients.openWindow('/');
  })());
});
