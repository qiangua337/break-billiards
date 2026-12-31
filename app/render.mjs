import { radius, pockets, pocketRadius, spotsFor } from './shared/physics.mjs'
import { drawBalls, drawCue, guide, guidePath, pocketImage } from './assets/pieces.mjs'

export const surfaces=[
  {name:'翡翠绿',center:'#159f82',edge:'#09785f',dark:'#003d32',lip:'#48c39b',wood:['#301915','#844329','#9e5732','#512617']},
  {name:'锦标蓝',center:'#198ccc',edge:'#125e9b',dark:'#0a2946',lip:'#52b5e2',wood:['#151c26','#3c485a','#596373','#212c36'],material:'carbon'},
  {name:'勃艮第红',center:'#bc425f',edge:'#8b2440',dark:'#510e20',lip:'#ed7791',wood:['#291412','#703021','#904d37','#4f2015'],material:'leather'},
  {name:'皇家紫',center:'#7c5acd',edge:'#533693',dark:'#241458',lip:'#ae86fa',wood:['#12101d','#343045','#534662','#211e2d'],material:'damask'},
  {name:'松柏青',center:'#198495',edge:'#0e5d6e',dark:'#032f43',lip:'#4cb8ce',wood:['#251b18','#664b33','#997953','#3f2c20'],material:'wave'},
  {name:'经典绿',center:'#29994b',edge:'#12703a',dark:'#063e1f',lip:'#58bc6e',wood:['#31180e','#81532e','#a67845','#4d281a'],material:'wool'},
  {name:'极光冰晶',center:'#239fb2',edge:'#145a98',dark:'#062957',lip:'#83f5ff',wood:['#082451','#0d6485','#8eeaff','#192f60'],material:'aurora'},
  {name:'曜金星海',center:'#414383',edge:'#1b2450',dark:'#080d23',lip:'#716ddf',wood:['#100e1b','#25203c','#695478','#211737'],material:'galaxy'}
]
export const cueSkins=[
  {name:'金丝黑檀',tip:'#ffe9ae',shaft:'#d39a55',butt:'#201515',metal:'#f6c667',trim:'#ac4623'},
  {name:'冰川之心',tip:'#ecffff',shaft:'#93b5cb',butt:'#071b35',metal:'#98edff',trim:'#1686cf'},
  {name:'绯红烈焰',tip:'#ffeab8',shaft:'#b37442',butt:'#510e16',metal:'#ffd274',trim:'#ff4831'},
  {name:'极夜星辰',tip:'#dedbee',shaft:'#79788b',butt:'#1a102c',metal:'#d1a0ff',trim:'#8341df'},
  {name:'金龙鳞',tip:'#fff1bd',shaft:'#c38642',butt:'#05392e',metal:'#ffd466',trim:'#39eeb1',motif:'dragon'},
  {name:'极光棱镜',tip:'#e8fdff',shaft:'#76eee1',butt:'#162477',metal:'#b5faff',trim:'#75fff7',motif:'prism'},
  {name:'星轨陨铁',tip:'#fff3e2',shaft:'#afa0c7',butt:'#120d38',metal:'#ffb376',trim:'#bc85ff',motif:'orbit'},
  {name:'朱雀火羽',tip:'#fff1bd',shaft:'#ffa451',butt:'#600926',metal:'#ffcd49',trim:'#ff5431',motif:'feather'}
]
const tau=Math.PI*2
export const colors=['#fffefa','#ffbf00','#1a64eb','#f32b37','#8542da','#ff7412','#1aae58','#a0152b','#10131b']
const lw=(c,x,y,a,b)=>c.createLinearGradient(x,y,a,b)
const grad=(g,...stops)=>{stops.forEach((s,i)=>Array.isArray(s)?g.addColorStop(...s):g.addColorStop(i/(stops.length-1),s));return g}
const fill=(c,f)=>{c.fillStyle=f;c.fill()}
const stroke=(c,s,w)=>{c.strokeStyle=s;c.lineWidth=w;c.stroke()}
function disc(c,x,y,r,f,s,w=1){c.beginPath();c.arc(x,y,r,0,tau);if(f)fill(c,f);if(s)stroke(c,s,w)}
function rect(c,x,y,w,h,r,f,s,t=1){c.beginPath();c.roundRect(x,y,w,h,r);if(f)fill(c,f);if(s)stroke(c,s,t)}
function poly(c,points,f,s,w=1){c.beginPath();points.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));if(f){c.closePath();fill(c,f)}if(s)stroke(c,s,w)}
function surface(w,h) {const el=document.createElement('canvas');el.width=w;el.height=h;return el.getContext('2d')}
let grain
function texture(c,x,y,w,h,opacity){
  if(!grain){
    const g=surface(512,512), data=g.createImageData(512,512)
    let n=42
    for(let i=0;i<data.data.length;i+=4){
      n=Math.imul(1664525,n)+1013904223|0
      let v=n>>>24
      data.data[i]=data.data[i+1]=data.data[i+2]=v
      data.data[i+3]=255
    }
    g.putImageData(data,0,0);grain=g.canvas
  }
  c.save();c.globalAlpha=opacity;c.globalCompositeOperation='soft-light'
  c.translate(x,y);c.scale(.55,.55);c.fillStyle=c.createPattern(grain,'repeat');c.fillRect(0,0,w/.55,h/.55);c.restore()
}
export const W=1116,H=616,M=58
function bench(c,t,mode,geometry){
  // The playing area and rail mouths are expressed in the engine's coordinates.
  const r=radius(mode,geometry), hole=pocketRadius(mode,geometry)
  const mat=t.material,chrome=mat==='carbon'||mat==='aurora'
  const accent=chrome?'#b6faff':mat==='damask'?'#ffd2ec':'#ffd783'
  // All of the material passes below are baked into the stationary canvas.
  function wash(x,y,rx,ry,...stops){
    c.save();c.translate(x,y);c.scale(rx,ry)
    c.fillStyle=grad(c.createRadialGradient(0,0,0,0,0,1),...stops)
    c.fillRect(-1,-1,2,2);c.restore()
  }
  c.save();c.translate(M,M)
  rect(c,-56,-55,1112,612,54,'#080809','#020304',2)
  rect(c,-55,-55,1110,609,53,grad(lw(c,0,-55,0,554),'#e6b778',[.025,'#684226'],[.09,'#231715'],[.92,'#130f0e'],[.987,'#88603a'],'#140f0c'))
  rect(c,-53,-53,1106,604,51,t.wood[0],'#100a05',1.4)
  rect(c,-21,-21,1042,542,21,t.dark)
  // Milled rosewood, fine grain and sights. Draw in a local frame along each rail.
  const wood=(x,y,rotation,len)=>{
    c.save();c.translate(x,y);c.rotate(rotation)
    const [low,mid,light,dark]=t.wood
    const a=grad(lw(c,0,-53,0,-15),low,[.045,light],[.105,mid],[.195,dark],[.54,mid],[.77,light],[.84,mid],[.94,low],'#0b0808')
    rect(c,-4,-53,len+8,38,1,a)
    c.save();c.clip()
    let seed=8542+Math.round(x+y)
    function rnd(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
    const natural=!mat||mat==='wool'||mat==='wave'
    for(let k=0;k<len*(natural?.42:.055);k++){
      let u=rnd()*(len+175)-175,v=-53+rnd()*38, n=30+rnd()*390, skew=5*rnd()-2.5
      c.beginPath();c.moveTo(u,v)
      c.bezierCurveTo(u+n*.45,v+skew*2,u+n*.58,v-skew,u+n,v+skew*2)
      c.globalAlpha=.035+.31*rnd()
      stroke(c,rnd()<.72?'#0c0504':'#ffce94',.24+rnd()**4*1.9)
    }
    c.globalAlpha=1
    if(mat==='carbon'){
      const tile=surface(12,12)
      tile.fillStyle='#0b162455';tile.fillRect(0,0,6,6);tile.fillRect(6,6,6,6)
      tile.fillStyle='#e1f4ff26';tile.fillRect(0,6,6,2);tile.fillRect(6,0,6,2)
      c.save();c.rotate(.64);c.scale(.56,.56);c.fillStyle=c.createPattern(tile.canvas,'repeat')
      c.fillRect(-90,-1450,2*len+130,1500);c.restore()
    }else if(mat==='leather'){
      texture(c,-4,-53,len+8,38,.54)
      for(let i=-30;i<len+42;i+=21){
        poly(c,[[i-12,-47],[i+12,-23]],null,'#18050494',1.3)
        poly(c,[[i+12,-47],[i-12,-23]],null,'#31111099',1.25)
        poly(c,[[i-11,-47],[i+13,-23]],null,'#f9b57670',.55)
      }
      c.setLineDash([4,3])
      for(const y of [-45,-25])poly(c,[[0,y],[len,y]],null,'#ffd29fbf',1.1)
      c.setLineDash([])
    }else if(mat==='aurora'){
      for(let i=0;i<len;i+=32){
        poly(c,[[i-20,-46],[i+12,-46],[i,-23]],rnd()>.5?'#68faff58':'#7d68ffc2')
        poly(c,[[i+12,-46],[i+32,-23],[i,-23]],rnd()>.5?'#2346d47a':'#2dceec94')
        poly(c,[[i-20,-46],[i,-23],[i+12,-46]],null,'#96fffca3',.9)
      }
    }else if(mat==='galaxy'||mat==='damask'){
      for(let p=0;p<len;p+=125){
        for(let k=0;k<2;k++){
          c.beginPath();c.moveTo(p+10,-34)
          for(let n=0;n<=48;n++){
            const a=n/48
            c.lineTo(p+10+105*a,-34+(k?-1:1)*sinusoid(a))
          }
          stroke(c,accent+'a8',.88)
        }
        for(const v of [32,62.5,93]){
          const tall=v===62.5?7.2:4
          poly(c,[[p+v-7,-34],[p+v,-34-tall],[p+v+7,-34],[p+v,-34+tall]],'#16122d',accent,.85)
          disc(c,p+v,-34,tall*.46,mat==='damask'?'#f4bcff':'#ffd67a')
        }
      }
      function sinusoid(a){return 8.5*Math.sin(a*Math.PI*(mat==='damask'?4:2))}
    }else if(mat==='wave'){
      for(let p=0;p<len;p+=25)for(let n=0;n<3;n++){
        c.beginPath();c.arc(p+12.5,-30,12.5-n*3.3,Math.PI,Math.PI*2);stroke(c,'#ffe49f77',1)
      }
    }
    // Gloss catches strips of the overhead lamps in the outer rolled edge.
    rect(c,0,-53,len,38,0,grad(lw(c,0,0,len,0),'#080407b5',[.16,'#2b0f0820'],[.52,'#13060540'],[.81,'#230c050e'],'#080407b5'))
    const lamps=len===500?[.5]:[.24,.76]
    for(const p of lamps){
      wash(len*p,-41,176,24,'#fff4d627',[.63,'#fff1d20e'],'#ffecd900')
      wash(len*p,-50.45,142,1.6,'#fffceec4',[.71,'#fff0c455'],'#fff0c400')
      wash(len*p,-23.8,155,1.85,'#ffe9ba6a','#ffecbe00')
    }
    for(const x of len===500?[0,len]:[0,500,len]){
      wash(x,-32,91,80,'#0b0606c9',[.54,'#11070573'],'#0c050300')
    }
    texture(c,0,-53,len,38,.1)
    c.restore()
    for(const [z,col,s] of [[-49,'#fff3c54c',.75],[-47,'#12070599',1.3],[-46,'#ffc8796b',.7],[-25,'#2b0e0a88',1],[-23,'#ffd6929e',.8],[-20,'#140807ad',1.4],[-17,'#000c',1.7]]){
      poly(c,[[0,z],[len,z]],null,col,s)
    }
    if(mat==='aurora'||mat==='galaxy'){
      for(const z of [-46,-23])poly(c,[[0,z],[len,z]],null,accent,1.3)
      for(let m=0;m<len;m+=125)wash(m+62.5,-22,56,4,accent+'d0',accent+'00')
    }
    for(let i=125;i<len;i+=125){
      if(i===500)continue
      c.save();c.translate(i,-34)
      poly(c,[[-5,0],[0,-6.75],[5,0],[0,6.75]],'#231912','#d6aa6e',.75)
      poly(c,[[-3.65,0],[0,-5.05],[3.65,0],[0,5.05]],grad(lw(c,-3,-4,3,4),'#f8f2d9','#fffcf6','#9f8661'))
      poly(c,[[-3.45,0],[0,0],[0,4.9]],'#baa576b5')
      poly(c,[[0,-4.9],[0,0],[3.45,0]],'#fffef9b5')
      c.restore()
    }
    c.restore()
  }
  wood(0,0,0,1000);wood(1000,500,Math.PI,1000);wood(1000,0,Math.PI/2,500);wood(0,500,-Math.PI/2,500)
  // Brushed gold pocket fittings and countersunk screws.
  const brass=(x,y,dx,dy,side=false)=>{
    c.save();c.translate(x,y);c.scale(dx,dy)
    const sheen=chrome?grad(lw(c,-49,-26,side?46:12,side?-21:-52),
      '#18314c',[.12,'#5887a3'],[.21,'#eeffff'],[.4,'#405675'],[.56,'#a4cce1'],
      [.64,'#f7ffff'],[.73,'#7796af'],[.8,'#365578'],'#b2cce2')
      :grad(lw(c,-49,side?-42:8,side?46:12,side?-22:-50),
      '#754223',[.08,'#c18448'],[.16,'#ffe1a2'],[.28,'#986034'],[.39,'#714024'],
      [.45,'#b97541'],[.59,'#ffda93'],[.64,'#fff3c7'],[.69,'#efc581'],[.84,'#945c2f'],'#e9ac6c')
    if(side)rect(c,-43,-55,86,39,5,sheen,'#28150b',1.5)
    else{
      c.beginPath();c.moveTo(43,-55);c.lineTo(0,-55);c.arcTo(-55,-55,-55,0,54)
      c.lineTo(-55,43);c.lineTo(-17,43);c.lineTo(43,-17);c.closePath();fill(c,sheen);stroke(c,'#261b13',1.5)
    }
    c.save();c.clip()
    if(!side){
      disc(c,0,0,55,grad(c.createRadialGradient(0,0,28,0,0,55),'#311508c9',[.42,'#71391024'],[.61,'#fff4cd14'],[.87,'#ffedaf4a'],'#60341166'))
      disc(c,0,0,52.5,null,'#fff2c2c9',1.5)
      disc(c,0,0,50.5,null,'#603315b8',1.1)
      disc(c,0,0,49.3,null,'#ffecb27d',.65)
      poly(c,[[-55,41],[-17,41]],null,'#ffdaa480',1.05)
      poly(c,[[41,-55],[41,-17]],null,'#ffdaa480',1.05)
    }else{
      rect(c,-42,-55,84,39,4,grad(lw(c,0,-55,0,-16),'#713c20ab',[.065,'#fff6d795'],[.17,'#fff3c612'],[.53,'#88410f36'],'#321a0fc0'))
      rect(c,-40,-52,80,33,4,null,'#fff2c8b5',1.1)
      rect(c,-38.5,-50.5,77,30,3,null,'#4e2a1885',.8)
    }
    texture(c,-56,-56,112,112,.205)
    wash(0,-1,side?54:48,48,'#140703ce',[.74,'#36160980'],'#4f240b00')
    c.restore()
    const screw=(x,y)=>{
      disc(c,x,y,3.4,'#512610','#ffe79b',.65)
      disc(c,x,y,2.6,grad(lw(c,x-2,y-2,x+2,y+2),'#fff1be','#c68d52','#673e20','#eec884'))
      poly(c,[[x-1.6,y+1.28],[x+1.6,y-1.28]],null,'#361e0e',.92)
    }
    if(side){screw(-34,-44);screw(34,-44)}
    else{screw(30,-44);screw(-44,30)}
    c.restore()
  }
  for(const {x,y} of pockets)brass(x,y,x===1000?-1:1,y?-1:1,x===500)
  // The pool of light is broader along the length of the cloth. Use the
  // selected cloth's own dye for highlights, including the red and blue felt.
  c.save()
  rect(c,-17,-17,1034,534,22,t.edge);c.clip()
  wash(500,240,583,335,t.center,[.34,t.center+'f9'],[.65,t.center+'b0'],[.91,t.center+'2c'],t.center+'00')
  wash(500,234,600,326,t.lip+'52',[.48,t.lip+'34'],t.lip+'00')
  for(const x of [258,742]){
    wash(x,221,316,266,t.center+'91',[.61,t.center+'40'],t.center+'00')
    wash(x,210,223,197,t.lip+'28',[.42,t.lip+'1e'],t.lip+'00')
  }
  for(const x of [0,1000])for(const y of [0,500]){
    wash(x,y,285,210,t.dark+'cf',[.52,t.dark+'4e'],t.dark+'00')
  }
  // Shallow patterns stay beneath the nap and away from the aiming marks.
  if(mat==='aurora'){
    for(let j=0;j<2;j++){
      c.save();if(j){c.translate(1000,500);c.rotate(Math.PI)}
      wash(320,8,382,139,'#46ffc475','#39e8f500')
      wash(805,3,294,196,'#824dff93','#615af800')
      for(let k=0;k<8;k++){
        c.beginPath();c.moveTo(-8,89-7*k)
        c.bezierCurveTo(240,-85+k*18,300,186-k*15,618,42+k*6)
        c.quadraticCurveTo(895,-41+6*k,1015,82-k*7)
        c.lineTo(1015,-15);c.lineTo(-8,-15);c.closePath()
        fill(c,grad(lw(c,0,0,1000,0),'#629dfa0d','#8cffed15','#1abef909','#cab1fe0f'))
        stroke(c,'#b5ffff25',1.25)
      }
      for(let x=0;x<1040;x+=62){
        const h=15+36*Math.abs(Math.cos(x))
        poly(c,[[x-45,0],[x+3,h],[x+64,0]],'#cdffff13')
        poly(c,[[x+3,h],[x+30,0],[x+64,0]],'#0a378633')
      }
      c.restore()
    }
  }else if(mat==='galaxy'){
    wash(204,44,381,174,'#5552fd81','#5246ae00')
    wash(750,464,410,182,'#a955fd6f','#6c5dd500')
    c.save();c.translate(500,250);c.rotate(-.32);c.scale(1,.42)
    for(const [rad,a] of [[401,.06],[436,1.15],[491,3.9]]){
      c.beginPath();c.arc(0,0,rad,a,a+4.3);stroke(c,'#ffe1a128',1.8)
    }
    c.restore()
    let seed=48277
    const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
    for(let n=0;n<225;n++){
      const x=rand()*1000,y=rand()*500
      if(x>150&&x<850&&y>95&&y<405)continue
      disc(c,x,y,.42+rand()*.82,n%2?'#ffda9e7d':'#ade7fe79')
      if(n%9===0){
        poly(c,[[x-4,y],[x-1,y-1],[x,y-6],[x+1,y-1],[x+4,y],[x+1,y+1],[x,y+6],[x-1,y+1]],'#fde4aa87')
        wash(x,y,17,17,'#ddb5ff50','#ba93ff00')
      }
    }
  }else if(mat==='wave'){
    for(let j=0;j<2;j++){
      c.save();if(j){c.translate(1000,500);c.rotate(Math.PI)}
      for(let y=0;y<4;y++)for(let x=0;x<1080;x+=64)for(let k=0;k<4;k++){
        c.beginPath();c.arc(x-(y%2)*32,104-y*24,32-k*6,Math.PI,tau)
        stroke(c,['#befff70c','#b2fff315','#b4fff61d','#befff724'][y],1.4)
      }
      c.restore()
    }
  }else if(mat==='damask'){
    for(let x=0;x<=1000;x+=100)for(let y=0;y<=500;y+=100){
      for(let k=0;k<4;k++){
        c.beginPath();c.ellipse(x,y,43,12,Math.PI*k/4,0,tau);stroke(c,'#f8ccff12',1.2)
      }
      poly(c,[[x,y-50],[x+50,y],[x,y+50],[x-50,y],[x,y-50]],null,'#eed0fa18',1.1)
    }
  }else if(mat==='wool'){
    for(let x=0;x<1000;x+=125)
      rect(c,x,0,62.5,500,0,grad(lw(c,x,0,x+63,0),'#d7ffea08','#e7ffe70f'))
  }else if(mat==='carbon'||mat==='leather'){
    const size=mat==='carbon'?7:14
    const tile=surface(size,size)
    poly(tile,[[0,0],[size,size]],null,'#ffffff18',1)
    if(mat==='leather')poly(tile,[[size,0],[0,size]],null,'#33170726',1.15)
    c.fillStyle=c.createPattern(tile.canvas,'repeat');c.fillRect(-15,-15,1030,530)
  }
  // The very fine wool nap breaks up the grain without a repeating grid.
  texture(c,-16,-16,1032,532,.245)
  c.save()
  c.translate(500,250);c.rotate(-.29);c.scale(2.3,.82)
  texture(c,-270,-520,540,1040,.082);c.restore()
  c.restore()
  c.save()
  rect(c,0,0,1000,500,0);c.clip()
  for(let j=0;j<2;j++){
    const d=j?39:53
    c.fillStyle=grad(lw(c,0,0,0,d),'#02070bc9',[.065,'#00050a7a'],[.15,'#01050944'],[.39,t.dark+'49'],t.dark+'00')
    c.fillRect(0,0,1000,d)
    c.fillStyle=grad(lw(c,0,0,42,0),'#000609bd',[.07,'#00060968'],[.22,'#01060931'],[.45,t.dark+'43'],t.dark+'00')
    c.fillRect(0,0,42,500)
    wash(500,0,94,55,'#00040787',[.5,'#00040729'],'#00040700')
    c.translate(1000,500);c.rotate(Math.PI)
  }
  c.restore()
  const chalk='#f4ffe65e'
  const start=mode==='snooker'?200:250
  poly(c,[[start,1],[start,499]],null,mode==='snooker'?chalk:'#f4ffe633',1.3)
  if(mode==='snooker'){
    c.beginPath();c.arc(200,250,82,Math.PI/2,Math.PI*1.5);stroke(c,chalk,1.4)
    Object.values(spotsFor(geometry)).forEach(p=>disc(c,p.x,p.y,2.3,chalk))
  }else{
    disc(c,750,250,3.2,'#12342a77',chalk,.8);disc(c,250,250,2.8,chalk)
  }
  // Single-ink, winged eight-ball stamp. Keep the centre clear around the
  // snooker blue spot and let the underlying fibres show through the ink.
  c.save();c.translate(500,250);c.globalAlpha=mode==='snooker' ? .102 : .133
  const ink='#05131b'
  c.fillStyle=ink;c.textAlign='center'
  for(const s of [-1,1]){
    c.save();c.scale(s,1)
    for(const [rho,line] of [[55,1.85],[50,.95]]){
      for(const v of [-1,1]){
        c.save();c.scale(1,v);c.beginPath()
        c.arc(0,0,rho,.355,Math.PI/2);stroke(c,ink,line)
        c.restore()
      }
    }
    for(let i=0;i<3;i++){
      const y=-12+i*9
      poly(c,[[72,y],[117-i*12,y],[109-i*12,y+5],[72,y+5]],ink)
    }
    poly(c,[[19,-31],[36,-31],[32,-29],[19,-29]],ink)
    poly(c,[[18,34],[29,34],[26,36],[18,36]],ink)
    c.restore()
  }
  c.save();c.translate(0,-30);c.rotate(.21)
  disc(c,0,0,10.3,null,ink,3.7)
  c.font='14px Archivo, Arial Black, sans-serif';c.fillText('8',0,5)
  c.restore()
  c.save();c.transform(1,0,-.21,1,0,0)
  c.font='35px Archivo, Arial Black, sans-serif';c.fillText('BREAK',0,12,129)
  c.restore()
  c.font='bold 9px Arial';c.fillText('B I L L I A R D S',0,26)
  poly(c,[[0,31],[5,35],[0,39],[-5,35]],ink)
  c.restore()
  for(const {x,y} of pockets){
    const side=x===500,dx=x===0?1:-1,dy=y===0?1:-1
    c.save();c.translate(x,y);c.scale(dx,dy)
    const a=side?0:-4,b=side?-6:-4,rr=hole+2
    const skin=grad(lw(c,-20,-32,20,14),'#131110','#403936','#241e1d','#100e0e','#594537')
    // Let the leather span the whole opening behind the rounded rail noses,
    // staying inside the metal fittings and clear of their screws.
    const sx=Math.max(36,r*2.8-1),sy=Math.max(38,rr+10)
    const edge=Math.max(40,r*2.95),outer=Math.max(34,rr+6)
    if(side)rect(c,-sx,-sy,sx*2,sy-3,13,skin,'#231509',1.3)
    else{c.beginPath();c.moveTo(edge,-17);c.lineTo(29,1-outer);c.lineTo(0,-outer);c.arcTo(-outer,-outer,-outer,0,outer);c.lineTo(1-outer,29);c.lineTo(-17,edge);c.lineTo(15,16);c.closePath();fill(c,skin)}
    disc(c,a,b,rr+5,skin,'#150d0b',.95)
    c.save();c.clip();texture(c,-39,-39,78,78,.32);c.restore()
    disc(c,a,b,rr+4,null,grad(lw(c,-7,-26,6,19),'#ffc48b59','#ffe5c20d','#b08b6261'),.75)
    disc(c,a,b,rr+2.1,grad(lw(c,0,-26,0,20),'#100d0d','#080708','#7b6350'))
    disc(c,a,b,rr,grad(c.createRadialGradient(a+1,b+1,1,a,b,rr),'#000102',[.64,'#030405'],'#151416'),'#060505',1.15)
    c.beginPath();c.arc(a,b,rr-3,.9*Math.PI,1.93*Math.PI);stroke(c,'#a4927f33',1.35)
    c.beginPath();c.arc(a,b,rr-4.9,1.04*Math.PI,1.8*Math.PI);stroke(c,'#fdd3a215',.85)
    c.restore()
  }
  // Raised rubber cushion with a beveled nose.
  function cushion(x,y,rot,sideA=false,sideB=false){
    c.save();c.translate(x,y);c.rotate(rot)
    const a=r*(sideA?2.8:2.95),b=500-r*(sideB?2.8:2.95)
    const tip=.54*r
    c.beginPath();c.moveTo(a-(sideA?tip+2:tip+8),-17);c.lineTo(b+(sideB?tip+2:tip+8),-17)
    c.arc(b,-tip,tip,0,Math.PI/2);c.lineTo(a,0);c.arc(a,-tip,tip,Math.PI/2,Math.PI);c.closePath()
    fill(c,grad(lw(c,0,-17,0,0),t.dark,[.12,t.edge],[.31,t.center],[.56,t.center],[.665,t.lip],[.72,t.center],[.79,t.edge],[.96,t.dark],'#020908'))
    stroke(c,'#03140eab',1.2)
    c.clip()
    wash(250,-10,267,16,'#d2ffeb24','#d2ffeb00')
    poly(c,[[a-14,-14.7],[b+14,-14.7]],null,'#ceffe416',.85)
    poly(c,[[a,-5.8],[b,-5.8]],null,'#cafff33e',.83)
    poly(c,[[a,-2.35],[b,-2.35]],null,'#00090c4a',1.25)
    rect(c,a-15,-17,500,17,0,grad(lw(c,a-6,0,b+6,0),'#000712a8',[.035,'#02060820'],[.2,'#0000'],[.8,'#0000'],[.965,'#02060820'],'#000712a8'))
    for(const [x,dx,side] of [[a,1,sideA],[b,-1,sideB]]){
      c.save();c.translate(x,0);c.scale(dx,1)
      poly(c,[[side?-2:-8,-17],[3,-4.7],[-1,0],[-15,0],[-15,-17]],grad(lw(c,-5,-5,3,-10),'#000a0cc1',t.dark+'82','#ffffff23'))
      poly(c,[[side?-2:-8,-17],[3,-4.7]],null,'#d5ffec2f',.8)
      c.restore()
    }
    texture(c,8,-17,484,17,.225)
    c.restore()
  }
  cushion(0,0,0,false,true);cushion(500,0,0,true,false)
  cushion(1000,500,Math.PI,false,true);cushion(500,500,Math.PI,true,false)
  cushion(0,500,-Math.PI/2);cushion(1000,0,Math.PI/2)
  c.restore()
}
export function cueSample(canvas,skin){
  const ctx=canvas.getContext('2d')
  canvas.width=820;canvas.height=42;ctx.scale(2,2);ctx.translate(402,10.5);drawCue(ctx,skin)
}

// Reserve the full draw-back before aiming. Near a cushion a player has to
// elevate the cue, reducing its projected length and the available stroke.
// Include the flared butt and shadow in the clearance for diagonals.
export function cueFit(cue,angle,r,power,kick=0,quick=false){
  const dx=Math.cos(angle),dy=Math.sin(angle),ax=Math.abs(dx),ay=Math.abs(dy)
  const room=Math.min(
    ax>1e-9?((dx>0?cue.x+M:1000+M-cue.x)-ay*18)/ax:Infinity,
    ay>1e-9?((dy>0?cue.y+M:500+M-cue.y)-ax*18)/ay:Infinity
  )
  const available=Math.max(30,room-r-14)
  const pull=Math.min(78,available*.225)
  const sx=Math.min(1,(available-pull)/396)
  const sy=.43+.57*Math.sqrt(sx)
  const force=pull*Math.max(0,Math.min(1,power))
  const retract=quick?1:Math.min(1,kick/.64)
  const follow=quick?kick*kick:Math.max(0,(kick-.64)/.36)
  const gap=r+(6+force*(kick>0?retract:1))*(1-follow)
  return {gap,sx,sy}
}

// Extreme foreshortening can reduce a full cue to 30 screen units. Keep the
// chalk, ferrule and grip legible instead of minifying hundreds of tiny inlays.
function shortCue(c,skin,len){
  const {tip,shaft,butt,metal,trim}=skin
  const edge=[[-len,-7],[-len*.53,-5.7],[0,-2.9],[0,2.9],[-len*.53,5.7],[-len,7]]
  c.save();c.translate(0,3.6);poly(c,edge,'#08031584');c.restore()
  poly(c,edge,grad(lw(c,-len,0,0,0),butt,[.5,shaft],tip),'#0a0518b0',1)
  c.save();c.clip()
  poly(c,[[-len,-7],[-len*.54,-6],[-len*.31,0],[-len*.54,6],[-len,7]],butt)
  const mid=len*.51
  poly(c,[[-mid-5,0],[-mid,-4],[-mid+7,0],[-mid,4]],metal)
  poly(c,[[-mid-3,0],[-mid,-2],[-mid+3,0],[-mid,2]],trim)
  c.fillStyle=metal
  for(const p of [.66,.9])c.fillRect(-len*p,-7,1.7,14)
  c.fillStyle='#fff8d7';c.fillRect(-5,-4,3,8)
  c.fillStyle='#36bde4';c.fillRect(-2,-4,2,8)
  c.fillStyle=grad(lw(c,0,-7,0,7),'#13080bab',[.3,'#fff9'],[.5,'#fff0'],'#000c')
  c.fillRect(-len,-7,len,14)
  c.restore()
}

// Small, independent overlays stay in the board's local coordinate system.
// They can finish after the main render loop rests, without advancing the
// game clock, redrawing the table or changing the hit-test rectangle.
function motionCanvas(live,canvas,x,y,w,frames,duration){
  if(!live.parentElement||!canvas.animate)return
  canvas.setAttribute('aria-hidden','true')
  canvas.className='ball-motion'
  canvas.style.cssText='position:absolute;inset:auto;pointer-events:none;z-index:4;'+
    'left:'+(x+M)/W*100+'%;top:'+(y+M)/H*100+'%;width:'+w/W*100+'%;height:'+w/H*100+'%'
  live.parentElement.appendChild(canvas)
  const animation=canvas.animate(frames,{duration,fill:'both'})
  animation.onfinish=animation.oncancel=()=>canvas.remove()
}
function sinkBall(live,g,ev,portrait){
  const b=g.balls[ev.id]
  if(!b||!Number.isFinite(ev.pocketX+ev.pocketY))return
  const side=ev.pocketX===500
  // Use the slightly inset centres of the painted leather pockets.
  const x=ev.pocketX+(side?0:ev.pocketX?4:-4)
  const y=ev.pocketY+(side?6:4)*(ev.pocketY?1:-1)
  const w=radius(g.mode,g.geometry)*2.4,dx=(ev.x-x)/w*100,dy=(ev.y-y)/w*100
  const ball=pocketImage(b,g.mode,portrait,ev.speed)
  function at(distance,scale,opacity,offset){
    return {transform:'translate('+(-50+dx*distance)+'%,'+(-50+dy*distance)+'%) scale('+scale+')',
      opacity,offset}
  }
  motionCanvas(live,ball,x,y,w,[
    at(1,1,1,0),at(.46,.96,1,.3),at(.11,.73,.83,.6),at(0,.12,0,1)
  ],180-Math.min(60,ev.speed*.055))
}
function spark(live,ev){
  const c=surface(96,96)
  c.translate(48,48)
  disc(c,0,0,46,grad(c.createRadialGradient(0,0,0,0,0,46),'#fff',[.18,'#e9fffda8'],[.54,'#92ffdf26'],'#82ffdb00'))
  for(let i=0;i<4;i++){
    c.rotate(Math.PI/4)
    const s=i%2?38:24
    poly(c,[[-s,0],[0,-2.6],[s,0],[0,2.6]],i%2?'#fff':'#fff8d696')
  }
  const frame=(s,opacity,offset)=>({transform:'translate(-50%,-50%) rotate(13deg) scale('+s+')',opacity,offset})
  motionCanvas(live,c.canvas,ev.x,ev.y,34+Math.min(22,ev.speed*.015),
    [frame(.36,.88,0),frame(.95,.96,.2),frame(1.2,0,1)],126)
}

// Client coordinates are relative to the post-transform box. A phone may
// rotate the entire UI clockwise instead of rotating just the table CCW.
export function tablePoint(rx,ry,rotation=0){
  if(rotation===1)return {x:ry*W-M,y:(1-rx)*H-M}
  if(rotation===-1)return {x:(1-ry)*W-M,y:rx*H-M}
  return {x:rx*W-M,y:ry*H-M}
}
// Share only the current sight with its table's loupe. Replays and the main
// table may be drawn at the same time and must not share predictions.
const sights=new WeakMap()
export function tableSight(base){return sights.get(base)}
export function newRenderer(base,live){
  const bg=base.getContext('2d'),ctx=live.getContext('2d')
  const reduced=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')
  const trails=options=>options?.trails!==false&&!reduced?.matches
  let lastSpark=-Infinity
  let lastKey='',sc=1,cueLayer=null,lastCue,portrait=false,lineScale=1
  const clockwise=()=>live.ownerDocument?.documentElement?.dataset?.rotated==='cw'
  const legacyPortrait=()=>live.id==='live'&&!live.ownerDocument?.documentElement?.hasAttribute?.('data-handheld')&&
    !clockwise()&&!!globalThis.matchMedia?.('(orientation:portrait) and (max-aspect-ratio:9/10)').matches
  const sight={path:null,portrait:false,width:0,height:0}
  sights.set(base,sight)
  function prepare(g,options){
    const k=g.mode+'-'+options.table+'-'+g.geometry+'-'+clockwise()
    if(lastKey===k)return
    const width=live.clientWidth||base.clientWidth||W
    portrait=legacyPortrait()
    sight.portrait=portrait;sight.width=width;sight.height=live.clientHeight||width*H/W
    lineScale=Math.max(1,Math.min(1.78,915/width))
    const w=Math.round(width*Math.min(2,window.devicePixelRatio||1))
    lastKey=k;sc=Math.max(.6,Math.min(2,w/W))
    for(const c of [bg,ctx]){
      const res=c===bg?Math.max(1.5,sc):sc
      c.canvas.width=Math.round(W*res);c.canvas.height=Math.round(H*res)
      c.setTransform(c.canvas.width/W,0,0,c.canvas.height/H,0,0);c.imageSmoothingQuality='high'
    }
    bench(bg,surfaces[options.table],g.mode,g.geometry)
    ctx.translate(M,M)
  }
  return {
    rebuild(){lastKey=''},
    events(list,g,options){
      if(!list?.length||reduced?.matches||!live.isConnected)return
      for(const ev of list){
        if(ev.type==='pocket')sinkBall(live,g,ev,portrait)
        else if(ev.type==='hit'&&(!ev.id||!ev.other)&&ev.speed>=390&&trails(options)){
          const now=performance.now()
          if(now-lastSpark>=105){lastSpark=now;spark(live,ev)}
        }
      }
    },
    point(e){
      const rect=live.getBoundingClientRect(),rx=(e.clientX-rect.left)/rect.width,ry=(e.clientY-rect.top)/rect.height
      return tablePoint(rx,ry,clockwise()?1:legacyPortrait()?-1:0)
    },
    draw(g,options,aim,shooting,kick=0,placing=null,power=0,quick=false,choosingPocket=false){
      prepare(g,options)
      sight.path=null
      ctx.clearRect(-M-1,-M-1,W+2,H+2)
      let bad=false
      const cue=g.balls[0],r=radius(g.mode,g.geometry)
      if(!shooting&&g.winner===null&&!cue.pocketed&&!placing&&!choosingPocket){
        if(kick===0){
          sight.path=guidePath(g,aim.angle,options.guide,aim,power)
          bad=guide(ctx,g,aim.angle,options.guide,aim,power,lineScale,sight.path)
        }
        if(lastCue!==options.cue){
          lastCue=options.cue
          const pen=surface(840,72);pen.scale(2,2);pen.translate(405,15)
          pen.shadowColor='#000b';pen.shadowOffsetY=6;pen.shadowBlur=7;drawCue(pen,cueSkins[lastCue]);cueLayer=pen.canvas
        }
        ctx.save();ctx.translate(cue.x,cue.y);ctx.rotate(aim.angle)
        const {gap,sx,sy}=cueFit(cue,aim.angle,r,power,kick,quick)
        ctx.translate(-gap,0);ctx.scale(1,sy)
        if(sx>.18){
          ctx.globalAlpha=Math.min(1,(sx-.18)/.06)
          ctx.drawImage(cueLayer,-405*sx,-15,420*sx,36)
        }
        if(sx<.35){
          ctx.globalAlpha=Math.min(1,(.35-sx)/.17)
          shortCue(ctx,cueSkins[lastCue],396*sx)
        }
        ctx.restore()
        if(g.ballInHand)disc(ctx,cue.x,cue.y,r+6,null,'#fffffff0',1.5)
      }
      drawBalls(ctx,g,shooting,portrait,trails(options))
      if(placing){
        // Show the landing point outside the fingertip. The original white
        // stays visible until the player lets go or the host accepts the move.
        const {x,y,ok}=placing
        const tint=ok?'#76ffce':'#ff897c'
        const unit=W/Math.max(sight.width,1)
        const outer=Math.max(r+8,22*unit)
        ctx.save()
        if(g.mode==='snooker'){
          ctx.beginPath()
          ctx.arc(200,250,82,Math.PI/2,Math.PI*1.5)
          ctx.closePath()
          fill(ctx,'#b2ffcc28');stroke(ctx,'#d6ffe6cb',1.5*unit)
        }
        disc(ctx,x,y,outer,ok?'#73ffca16':'#fe675830','#06152a8a',3*unit)
        disc(ctx,x,y,outer,null,tint,1.6*unit)
        disc(ctx,x,y,r,ok?'#ffffffdf':'#ff9e92b0',tint,2*unit)
        ctx.translate(x,y)
        for(let i=0;i<4;i++){
          ctx.beginPath();ctx.moveTo(outer-5*unit,0);ctx.lineTo(outer+5*unit,0)
          stroke(ctx,tint,2*unit);ctx.rotate(Math.PI/2)
        }
        if(portrait)ctx.rotate(Math.PI/2)
        const shift=(portrait?x>850:y<115)?1:-1
        ctx.translate(0,shift*(outer+17*unit))
        ctx.scale(unit,unit)
        const message=ok?(placing.snapped?'已校正':'可摆放'):'不能放'
        rect(ctx,-25,-10,50,20,9,'#061b2aee',tint,1)
        ctx.textBaseline='middle';ctx.textAlign='center';ctx.fillStyle=tint
        ctx.font='bold 12px "Microsoft YaHei",sans-serif'
        ctx.fillText(message,0,0)
        ctx.restore()
      }
      return bad
    }
  }
}
