// No caching of private pages, API responses, or user media.
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.mode !== 'navigate' || url.origin !== self.location.origin || url.pathname !== '/') return;
  event.respondWith(fetch(event.request).catch(() => new Response(
    '<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Склейка</title><main style="font:17px system-ui;margin:15vh 8vw;color:#202134"><h1>Склейка</h1><p>Для монтажа требуется подключение к облаку.</p><a href="/">Повторить</a></main></html>',
    {headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}}
  )));
});
