// Офлайн-кэш. Меняйте VERSION после любого изменения файлов.
const VERSION = 'trilha-v10';
const FILES = ['./','index.html','style.css','lessons.js','plan.js','engine.js','app.js','manifest.webmanifest','icon.svg','icon-192.png','icon-512.png',
  'fonts/ibm-plex-sans-400-cyrillic.woff2','fonts/ibm-plex-sans-400-latin.woff2','fonts/ibm-plex-sans-500-cyrillic.woff2','fonts/ibm-plex-sans-500-latin.woff2','fonts/ibm-plex-sans-600-cyrillic.woff2','fonts/ibm-plex-sans-600-latin.woff2','fonts/jetbrains-mono-400-cyrillic.woff2','fonts/jetbrains-mono-400-latin.woff2','fonts/jetbrains-mono-600-cyrillic.woff2','fonts/jetbrains-mono-600-latin.woff2','fonts/unbounded-500-cyrillic.woff2','fonts/unbounded-500-latin.woff2','fonts/unbounded-700-cyrillic.woff2','fonts/unbounded-700-latin.woff2'];
self.addEventListener('install', e=>{ e.waitUntil(caches.open(VERSION).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting())); });
self.addEventListener('activate', e=>{ e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==VERSION).map(k=>caches.delete(k)))).then(()=>self.clients.claim())); });
self.addEventListener('fetch', e=>{
  if(e.request.method!=='GET') return;
  e.respondWith(fetch(e.request).then(r=>{ const cp=r.clone(); caches.open(VERSION).then(c=>c.put(e.request,cp)); return r; }).catch(()=>caches.match(e.request)));
});
