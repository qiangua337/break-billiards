import fs from 'node:fs'
import {buildSync} from 'esbuild'
import sharp from 'sharp'
import path from 'node:path'
import {gzipSync} from 'node:zlib'
const read=f=>fs.readFileSync('app/'+f,'utf8')
const out=(f,data)=>fs.writeFileSync('mobile/'+f,data)
const input = new URL(process.env.MOBILE_ROOT || 'https://your-site.example')
if(input.protocol!=='https:'||input.href!==input.origin+'/') throw Error('MOBILE_ROOT must be an HTTPS origin without path or credentials')
for(const dir of ['mobile/public/assets','direct18']) fs.mkdirSync(dir,{recursive:true})
const source=read('index.html')
const paths=[...source.matchAll(/<link rel="stylesheet" href="\/([^"]+)"/g)].map(x=>x[1])
const css=paths.map(read).join('\n').replace(/url\(['"]?(?:assets\/)?([\w.-]+\.(?:webp|woff2))['"]?\)/g,'url(/assets/$1)')
const js=(entry,extra={})=>buildSync({entryPoints:[entry],format:'esm',bundle:true,minify:true,write:false,target:'es2022',charset:'utf8',...extra}).outputFiles[0].text
const game=js('app/app.mjs',{define:{__MOBILE_ROOT__:JSON.stringify(input.origin)}})
const phone=js('app/assets/phone.mjs')
const worker=js('app/assets/opponent.mjs')
const markup=source.replace(/<link rel="stylesheet"[^\n]*\n/g,'')
let web=markup.replace('<html lang="zh-CN">','<html lang="zh-CN" data-cloud="on">').replace('</head>','<link rel="stylesheet" href="/assets/game.css"></head>').replace('<script type="module" src="/app.mjs"></script>','<script type="module" src="/assets/game.js"></script>')
out('public/index.html',web);out('public/assets/game.js','(async function(){\n'+game+'\n})().catch(e=>{console.error(e);document.getElementById("toast").hidden=false;document.getElementById("toast").textContent="加载失败，请联网后重新打开游戏"})');out('public/assets/bot.js',worker);out('public/assets/game.css',css)
const plain=markup.replace(/<link [^\n]*\n/g,'').replace(/<script type="module" src="\/assets\/phone.mjs"><\/script>/g,'')
const assets=[...new Set([...css.matchAll(/url\(\/assets\/([\w.-]+\.(?:webp|woff2))\)/g)].map(m=>m[1]))]
async function pack(lite){
 const img={}
 for(const name of assets){
  const font=name.endsWith('woff2'), file=path.join('app','assets',name)
  if(lite&&(font||!['players.webp','lounge.webp','crew.webp'].includes(name)))continue
  const b=font?fs.readFileSync(file):await sharp(file).resize({width:lite?(name==='lounge.webp'?540:256):1320,withoutEnlargement:true}).webp({quality:lite?57:84}).toBuffer()
  img[name]='data:'+(font?'font/woff2':'image/webp')+';base64,'+b.toString('base64')
 }
 let sheet=css.replace(/url\(\/assets\/([\w.-]+\.(?:webp|woff2))\)/g,(_,n)=>'url("'+(img[n]||'/assets/'+n)+'")')
 if(lite)sheet=sheet.replace(/@font-face\{[^}]*\}/g,'')+'.invite #hall{display:none!important}.invite{background:radial-gradient(ellipse,#194672,#0b1e39)}.invite dialog::backdrop{background:none;backdrop-filter:none}'
 const page=plain.replace('</head>',()=>'<link rel="icon" href="data:,"><style>'+sheet+'</style></head>').replace('<script type="module" src="/app.mjs"></script>',()=>'<script type="module">'+phone.replace(/<\/script/gi,'<\\/script')+'\n</script><script type="module">'+game.replace(/<\/script/gi,'<\\/script')+'\n</script>')
 if(lite)fs.writeFileSync('app/public-page.gz',gzipSync(page.replace('<body class="atHome">','<body class="atHome invite">'),{level:9}))
 else out('offline.html',page)
}
await pack(false);await pack(true)
fs.copyFileSync('mobile/offline.html','direct18/offline.html')
console.log('Game',game.length,'CSS',css.length,'offline',fs.statSync('mobile/offline.html').size)
