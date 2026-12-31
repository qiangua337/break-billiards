// A loopback-only, ephemeral preview of the public game and its guest rooms.
import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { extname } from 'node:path'
import worker from '../cloud/worker.mjs'

const base = new URL('../direct18/static/', import.meta.url)
const schema = new URL('../cloud/migrations/0000_rooms.sql', import.meta.url)
const db = new DatabaseSync(':memory:')
db.exec(readFileSync(schema,'utf8'))
const DB = {
  prepare(sql) {
    const stmt = db.prepare(sql)
    return {bind(...args) {
      return {
        async first() { return stmt.get(...args) ?? null },
        async run() { return {meta:{changes:stmt.run(...args).changes}} }
      }
    }}
  }
}
const types = {'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css',
  '.webmanifest':'application/manifest+json','.html':'text/html; charset=utf-8',
  '.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2',
  '.txt':'text/plain','.md':'text/plain','.apk':'application/vnd.android.package-archive'}
const ASSETS = {async fetch(req) {
  const path = new URL(req.url).pathname
  const name = path==='/'?'index.html':path.slice(1)
  const mime = types[extname(name)]
  if(mime && /^(assets\/)?[a-zA-Z0-9_.-]+$/.test(name)) {
    try {
      const bytes = readFileSync(new URL(name,base))
      return new Response(bytes, {headers:{'Content-Type':mime,'Cache-Control':'public, max-age=0, must-revalidate'}})
    } catch(err) {if(err.code!=='ENOENT') throw err}
  }
  return new Response('Not found',{status:404})
}}
const port=Number(process.env.PORT||8788)
const origin='http://127.0.0.1:'+port
const server=createServer(async(req,res)=>{
  if(req.headers.host!=='127.0.0.1:'+port||!req.url.startsWith('/')||req.url.startsWith('//'))return res.writeHead(403).end()
  try{
    const request=new Request(origin+req.url,{method:req.method,headers:req.headers,body:req.method==='POST'?req:undefined,duplex:'half'})
    const result=await worker.fetch(request,{DB,ASSETS})
    res.writeHead(result.status,Object.fromEntries(result.headers))
    res.end(Buffer.from(await result.arrayBuffer()))
  }catch{res.writeHead(500).end('Preview failed')}
})
server.listen(port,'127.0.0.1',()=>console.log('BREAK local preview  '+origin+'/'))
