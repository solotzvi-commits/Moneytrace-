const CACHE='moneytrace-release-v71';
const ASSETS=['./','./index.html','./styles.css','./language.js','./pwa-install.js','./share-app.js','./password-visibility.js','./contextual-section-menu.js','./app.js','./features.js','./csv-safety.js','./transaction-import-review.js','./statement-import.js','./device-data-wipe.js','./import-review.css','./auth-social.css','./date-validation.js','./personal-transaction-sync.js','./legacy-personal-transaction-recovery.js','./backup-restore.js','./business-accounting-core.js','./business-cloud-sync-guards.js','./business-payments-core.js','./business-ui-helpers.js','./business-forms.js','./business-render-sections.js','./business-mode.js','./moneytrace-six-features.js','./js/runtime/feature-loader.js','./profile-settings.js','./moneytrace-4.0-security.js','./moneytrace-security-center.js','./mobile-nav.js','./app-shell.js','./app-polish.css','./supabase-config.js','./manifest.webmanifest','./assets/icon-180.png','./assets/icon-192.png','./assets/icon-512.png','./assets/icon-192.svg','./assets/icon-512.svg'];
self.addEventListener('install',event=>event.waitUntil((async()=>{const cache=await caches.open(CACHE);await Promise.all(ASSETS.map(async path=>{try{const response=await fetch(path,{cache:'no-store'});if(response.ok)await cache.put(path,response);}catch(error){}}));await self.skipWaiting();})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{const keys=await caches.keys();await Promise.all(keys.filter(key=>key.startsWith('moneytrace-release-')&&key!==CACHE).map(key=>caches.delete(key)));await self.clients.claim();})()));
self.addEventListener('fetch',event=>{
 const req=event.request;if(req.method!=='GET')return;
 const url=new URL(req.url);if(url.origin!==self.location.origin)return;
 event.respondWith((async()=>{
  const cache=await caches.open(CACHE);
  try{
   const response=await fetch(req,{cache:'no-store'});
   if(response.ok){const copy=response.clone();await cache.put(req,copy);}
   return response;
  }catch(error){
   const cached=await cache.match(req);
   if(cached)return cached;
   if(req.mode==='navigate')return (await cache.match('./index.html'))||Response.error();
   return Response.error();
  }
 })());
});
