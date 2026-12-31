// This worker is scoped to the public, anonymous game shell. No game state,
// invite URL, API call, personalised response or credential is persisted.
const prefix = 'break-phone-shell-';
const current = prefix + '1.9.0';
const publicAssets = [
  'archivo.woff2','barlow.woff2','mark.svg','icon192.png','icon512.png',
  'crew.webp','hud.webp','lounge.webp','modes.webp','northern.webp',
  'players.webp','resort.webp','skyline.webp'
];
const modules = [
  'lab19.css','lab19.mjs','rooms19.css','resume19.mjs','invite19.mjs',
  'score18.mjs','score18.css','training.css','cutshot18.mjs','result18.css',
  'arena.css','club.css','hall.css','ledger.css','match.css','phone.css','landscape.css','invite.css','sync.css','puzzles.css',
  'replay.css','responsive.css','wardrobe.css',
  'club.mjs','effects.mjs','handling.mjs','ledger.mjs','online.mjs','opponent.mjs','phone.mjs','pieces.mjs','planner.mjs',
  'puzzles.mjs','qr.mjs','replay.mjs','sfx.mjs','wardrobe.mjs'
];
const common=['/manifest.webmanifest',...publicAssets.map(x=>'/assets/'+x)];
const source=[
  '/app.mjs','/render.mjs','/ui.css',
  '/shared/physics.mjs','/shared/rules.mjs',
  ...modules.map(x=>'/assets/'+x)
];
const bundle=['/assets/game.js','/assets/game.css','/assets/bot.js'];
const shell=new Set(['/index.html',...common,...source,...bundle]);
const mime = {
  html:/^text\/html/i, css:/^text\/css/i, js:/^(?:text|application)\/(?:java|ecma)script/i,
  webmanifest:/^application\/(?:manifest\+json|json)/i,
  png:/^image\/png/i, webp:/^image\/webp/i, svg:/^image\/svg\+xml/i,
  woff2:/^(?:font\/woff2|application\/(?:font-woff2|octet-stream))/i
};
function valid(response,path) {
  const allowed = mime[path.split('.').pop().replace('mjs','js')];
  return response.status === 200 && response.type === 'basic' && !response.redirected &&
    response.url === self.location.origin+path &&
    allowed?.test(response.headers.get('Content-Type')||'') &&
    !/no-store|private/i.test(response.headers.get('Cache-Control')||'') &&
    !/\*|cookie|authorization/i.test(response.headers.get('Vary')||'');
}
function anonymous(path) {
  // Deliberately construct a fresh request, rather than retaining GET headers,
  // the referring invitation link, credentials or query string in CacheStorage.
  return new Request(self.location.origin+path,{
    credentials:'omit', mode:'same-origin', redirect:'manual', cache:'no-cache',
    referrerPolicy:'no-referrer'
  });
}
self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const home = anonymous('/index.html');
    const page = await fetch(home);
    if (!valid(page,'/index.html')) throw new Error('No public game shell');
    const html = await page.clone().text();
    const bundled = html.includes('assets/game.js');
    if (!bundled && !html.includes('app.mjs')) throw new Error('Unexpected application');
    const work = [...common,...(bundled ? bundle : source)];
    for (const name of ['phone.mjs','phone.css']) {
      const path='/assets/'+name;
      if (bundled && html.includes(path)) work.push(path);
    }
    const cache=await caches.open(current);
    await cache.put(home,page);
    // Limit concurrent requests to avoid starving the actual game on mobile.
    async function fill() {
      while (work.length) {
        const path=work.shift(), req=anonymous(path);
        const response=await fetch(req);
        if (!valid(response,path)) throw new Error('Invalid game asset');
        await cache.put(req,response);
      }
    }
    await Promise.all([fill(),fill(),fill()]);
  })());
});
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    const names=await caches.keys();
    await Promise.all(names.filter(k=>k.startsWith(prefix)&&k!==current).map(k=>caches.delete(k)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch',event=>{
  const req=event.request;
  if(req.method!=='GET' || req.mode==='websocket' || req.headers.has('Authorization') ||
      req.headers.has('Range') || req.cache==='no-store') return;
  const url=new URL(req.url);
  if(url.origin!==self.location.origin || url.search || url.hash || url.username || url.password) return;
  const path=url.pathname==='/' ? '/index.html' : url.pathname;
  if(!shell.has(path)) return;
  const safe=anonymous(path);
  // Fetch current UI and code first. Only transient failures fall back to
  // the public offline copy. Never turn a 401 or 403 into a cached page.
  const task=(async()=>{
    const cache=await caches.open(current).catch(()=>null);
    let response;
    try { response=await fetch(safe); } catch { /* disconnected */ }
    if(response && (response.type==='opaqueredirect' || response.status===401 || response.status===403)){
      return {response:await fetch(req)};
    }
    if(response && valid(response,path)){
      const write=cache?.put(safe,response.clone()).catch(()=>{});
      return {response,write};
    }
    if((!response || response.status>=500) && cache){
      const saved=await cache.match(safe).catch(()=>null);
      if(saved) return {response:saved};
    }
    return {response:response || Response.error()};
  })();
  event.respondWith(task.then(result=>result.response));
  event.waitUntil(task.then(result=>result.write));
});
