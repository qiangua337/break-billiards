// All cache entries are explicitly listed, anonymous game assets. No room,
// invitation, record, download or login route is intercepted or stored here.
const prefix='break-game-1.9-'
const version=prefix+'@VERSION@'
const publicBytes=/* @PUBLIC_BYTES@ */{}
const phone='/assets/phone.mjs'
const shell=[
  '/index.html','/manifest.webmanifest',phone,
  ...['game.js','game.css','bot.js','archivo.woff2','barlow.woff2','icon192.png',
    'icon512.png','mark.svg','crew.webp','hud.webp','lounge.webp','modes.webp',
    'northern.webp','players.webp','resort.webp','skyline.webp'].map(x=>'/assets/'+x)
]
const mime={
  html:/^text\/html/i, css:/^text\/css/i, js:/^(?:application|text)\/(?:java|ecma)script/i,
  webmanifest:/^application\/(?:manifest\+json|json)/i, svg:/^image\/svg\+xml/i,
  webp:/^image\/webp/i,png:/^image\/png/i,woff2:/^(?:font\/woff2|application\/(?:font-woff2|octet-stream))/i
}
const clean=path=>new Request(self.location.origin+path,{
  credentials:'omit',redirect:'manual',mode:'same-origin',cache:'no-cache',referrerPolicy:'no-referrer'
})
async function load(cache,path){
  const req=clean(path)
  const response=await fetch(req)
  const format=path.split('.').pop().replace('mjs','js')
  if(response.status!==200||response.type!=='basic'||response.url!==req.url||response.redirected||
    !mime[format]?.test(response.headers.get('Content-Type')||'')||
    /no-store|private/i.test(response.headers.get('Cache-Control')||'')||
    /\*|cookie|authorization/i.test(response.headers.get('Vary')||''))throw Error('Not a public BREAK asset: '+path)
  // Even with a misconfigured CDN or a browser that omits credentials
  // inconsistently, never persist bytes other than our public build.
  const bytes=await response.arrayBuffer()
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
  const hex=Array.from(hash,n=>n.toString(16).padStart(2,'0')).join('')
  if(hex!==publicBytes[path])throw Error('Unexpected game asset: '+path)
  // Store a clean response. Do not copy tracking or session-related headers.
  const headers=new Headers({'Content-Type':response.headers.get('Content-Type'),'X-Content-Type-Options':'nosniff'})
  for(const name of ['Content-Security-Policy','Cross-Origin-Opener-Policy','Cross-Origin-Embedder-Policy','Referrer-Policy']){
    if(response.headers.has(name))headers.set(name,response.headers.get(name))
  }
  await cache.put(req,new Response(bytes,{headers}))
}
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(version)
  try{
    await load(cache,shell[0])
    const queue=shell.slice(1)
    async function fill(){while(queue.length)await load(cache,queue.shift())}
    await Promise.all([fill(),fill(),fill()])
    await self.skipWaiting()
  }catch(err){await caches.delete(version);throw err}
})()))
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if((key.startsWith(prefix)||key.startsWith('break-game-1.7-')||key.startsWith('break-game-1.8-'))&&key!==version)await caches.delete(key)
  await self.clients.claim()
})()))
self.addEventListener('fetch',event=>{
  const req=event.request
  if(req.method!=='GET'||req.headers.has('Authorization')||req.headers.has('Range')||
     req.cache==='no-store'||req.mode==='websocket')return
  const u=new URL(req.url)
  if(u.origin!==self.location.origin||u.search||u.hash||u.username||u.password)return
  const path=u.pathname==='/'?'/index.html':u.pathname
  if(!shell.includes(path))return
  // Serve from an atomically installed version. New service worker versions
  // are content-addressed by build.mjs; a failed update leaves the old one.
  event.respondWith((async()=>{
    const cache=await caches.open(version)
    const cached=await cache.match(clean(path))
    if(!cached)return fetch(req)
    if(path==='/index.html'&&req.mode==='navigate'&&self.navigator.onLine!==false){
      try{
        const res=await fetch(req)
        if(res.status<500)return res
      }catch{}
    }
    return cached
  })())
})
