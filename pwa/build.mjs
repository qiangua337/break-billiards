import {readFileSync as read,writeFileSync as write,mkdirSync} from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {parseArgs} from 'node:util'
import sharp from 'sharp'
const {values:options}=parseArgs({options:{
  out:{type:'string'},game:{type:'string'},'phone-js':{type:'boolean'},'no-licenses':{type:'boolean'},
  'refresh-worker':{type:'boolean'}
}})
const here=path.dirname(fileURLToPath(import.meta.url))
const dir=path.resolve(options.out||path.join(here,'dist'))
const app=path.resolve(here,'../app/assets')
const mobile=path.resolve(here,'../mobile/public')
const phone=options['phone-js']?'phone.js':'phone.mjs'
const files=new Map()
const html=read(path.join(mobile,'index.html'),'utf8')
  .replace('src="/assets/phone.mjs"','src="/assets/'+phone+'"')
if(!html.includes('data-cloud=')||!html.includes('src="/assets/game.js"'))throw Error('Unexpected input index')
files.set('index.html',html)
files.set('manifest.webmanifest',read(path.join(here,'manifest.webmanifest')))
files.set('assets/'+phone,read(path.join(app,'phone.mjs')))
files.set('assets/game.js',read(options.game||path.join(mobile,'assets/game.js')))
for(const f of ['game.css','bot.js'])files.set('assets/'+f,read(path.join(mobile,'assets',f)))
for(const f of ['archivo.woff2','barlow.woff2','icon192.png','icon512.png','mark.svg','crew.webp','hud.webp','lounge.webp','modes.webp','northern.webp','players.webp','resort.webp','skyline.webp']){
  files.set('assets/'+f,read(path.join(app,f)))
}
if(options['refresh-worker']){
  for(const name of files.keys())files.set(name,read(path.join(dir,name)))
  if(!files.get('index.html').toString().includes('src="/assets/'+phone+'"'))throw Error('Check --phone-js and --out')
}
const hashed=createHash('sha256')
for(const [name,bytes] of files)hashed.update(name).update(bytes)
const integrity=Object.fromEntries([...files].map(([name,bytes])=>['/'+name,createHash('sha256').update(bytes).digest('hex')]))
const worker=read(path.join(here,'sw.js'),'utf8').replace('/assets/phone.mjs','/assets/'+phone)
  .replace('/* @PUBLIC_BYTES@ */{}',JSON.stringify(integrity))
const revision=hashed.update(worker).digest('hex').slice(0,14)
files.set('sw.js',worker.replace('@VERSION@',revision))
if(options['refresh-worker']){
  write(path.join(dir,'sw.js'),files.get('sw.js'))
  console.log('Refreshed offline cache allowlist',revision)
  process.exit(0)
}
if(!options['no-licenses']){
 for(const f of ['archivo-LICENSE.txt','barlow-LICENSE.txt'])files.set('assets/'+f,read(path.join(app,f)))
 for(const f of ['qrcode-LICENSE.txt','dijkstrajs-LICENSE.md'])files.set('assets/'+f,read(path.resolve(here,'../licenses',f)))
}
for(const f of ['index.html','assets/game.css']){
  for(const m of files.get(f).toString().matchAll(/\/assets\/[\w.-]+/g)){
    if(!files.has(m[0].slice(1)))throw Error('Missing asset '+m[0])
  }
}
let install=read(path.join(here,'download.html'),'utf8')
if(process.env.MOBILE_APK){
  const apk=read(path.resolve(process.env.MOBILE_APK))
  if(apk.readUInt32LE(0)!==0x04034b50)throw Error('MOBILE_APK must be a built Android package')
  files.set('BREAK-community.apk',apk)
}else{
  install=install.replace(/<div id="panel-android">[\s\S]*?<\/div>/,
    '<div id="panel-android"><a class="cta" href="/">浏览器直接玩</a><ol><li>用手机浏览器进入球房，在浏览器菜单选择安装或添加到主屏幕。</li></ol></div>')
}
files.set('download.html',install)
files.set('assets/table.webp',await sharp(path.resolve(here,'../docs/images/table.png')).resize(844).webp({quality:94}).toBuffer())
mkdirSync(path.join(dir,'assets'),{recursive:true})
for(const [name,bytes] of files)write(path.join(dir,name),bytes)
console.log('BREAK PWA',revision,'wrote',files.size,'files to',dir)
