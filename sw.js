const CACHE='moneytrace-release-v75';
// Every same-origin script/style the app can load must be precached, eager
// (index.html) and lazy (js/runtime/feature-loader.js groups + pdfjs-config),
// or a first-ever offline open of that view fails. tests/sw-precache.test.cjs
// enforces this against both sources; add new modules here when adding them.
const ASSETS=[
 './','./index.html','./manifest.webmanifest',
 './styles.css','./app-polish.css','./money-trail.css','./import-review.css','./auth-social.css','./everest.css',
 './language.js','./pwa-install.js','./supabase-config.js','./passkey-auth.js',
 './csv-safety.js','./date-validation.js','./personal-transaction-sync.js',
 './legacy-personal-transaction-recovery.js','./backup-restore.js',
 './transaction-import-review.js','./statement-import.js','./device-data-wipe.js',
 './app.js','./features.js','./money-trail.js','./everest-fx.js','./js/runtime/feature-loader.js','./profile-settings.js',
 './share-app.js','./moneytrace-4.0-security.js','./moneytrace-security-center.js',
 './mobile-nav.js','./app-shell.js','./contextual-section-menu.js','./password-visibility.js',
 // Lazy groups (feature-loader): insights / subscriptions / business / assistant / admin / pdf
 './moneytrace-six-features.js','./moneytrace-intelligence-core.js','./moneytrace-intelligence.js',
 './smart-subscriptions.js',
 './business-accounting-core.js','./business-cloud-sync-guards.js','./business-payments-core.js',
 './business-accounting-cloud.js','./business-accounting-ledger.js','./business-accounting-legacy-import.js',
 './business-shared-workspaces.js','./business-shared-workspace-session.js',
 './business-ui-helpers.js','./business-forms.js','./business-render-sections.js','./business-mode.js',
 './coach-2.2.js','./usage-analytics.js','./pdfjs-config.js',
 './assets/icon-180.png','./assets/icon-192.png','./assets/icon-512.png',
 './assets/icon-192.svg','./assets/icon-512.svg'
];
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
