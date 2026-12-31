import {radius,aimContact,previewShot,pocketRadius} from '../shared/physics.mjs'
import {targets} from '../shared/rules.mjs'
const TAU=Math.PI*2
const pool=['#fffefa','#ffbf00','#1955e4','#f3212e','#8031de','#ff7512','#0fae54','#a91839','#111321']
const snooker=['#fffefa',...Array(6).fill('#e8192c'),'#ffd014','#0eaf47','#ae5021','#1958ff','#ff8ab8','#11131b']
const sprites=new Map()
const decals=new Map(),poses=new WeakMap()
let gloss,shadow
function circle(c,x,y,r,f,stroke,w=1){c.beginPath();c.arc(x,y,r,0,TAU);if(f){c.fillStyle=f;c.fill()}if(stroke){c.lineWidth=w;c.strokeStyle=stroke;c.stroke()}}
function line(c,x,y,X,Y,color,w=1){c.beginPath();c.moveTo(x,y);c.lineTo(X,Y);c.strokeStyle=color;c.lineWidth=w;c.stroke()}
function shade(g,...stops){stops.forEach(([p,col])=>g.addColorStop(p,col));return g}
function layer(paint){
  // These tiny canvases are painted once, then sampled repeatedly. Keep
  // the source tiles in a read-friendly backing store. The full-size game
  // canvas retains the browser's normal acceleration and high-quality scaling.
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=96
  const c=canvas.getContext('2d',{willReadFrequently:true})
  c.translate(48,48);c.scale(2,2);paint(c)
  return canvas
}
function number(c,id){
  circle(c,0,0,11.6,'#fffef6')
  c.fillStyle='#060710';c.textAlign='center';c.textBaseline='middle'
  c.font='bold '+(id>9?17:19.5)+'px Arial, sans-serif'
  c.fillText(String(id),0,id===6||id===9?0:1,id>9?17.6:14.5)
  if(id===6||id===9)line(c,-4.2,8.1,4.2,8.1,'#19191d',1.35)
}
function light(c){
  circle(c,0,0,20,shade(c.createRadialGradient(-6,-8,0,0,0,20),[0,'#ffffff4b'],[.38,'#ffffff00'],[.64,'#00000d0c'],[.86,'#0d081e5d'],[1,'#050519be']))
  c.beginPath();c.ellipse(-6,-12,7.2,3.3,-.41,0,TAU);c.fillStyle='#ffffffe8';c.fill()
  circle(c,3,-14,1.75,'#ffffffce')
  c.beginPath();c.arc(0,0,16,.04,.93);c.strokeStyle='#ffffff75';c.lineWidth=1.55;c.stroke()
  circle(c,0,0,19.7,null,'#00000038',.7)
}
export function sprite(id,isSno){
  const key=id+32*Number(isSno)
  if(sprites.has(key))return sprites.get(key)
  let canvas=document.createElement('canvas');canvas.width=canvas.height=96
  const c=canvas.getContext('2d',{willReadFrequently:true})
  c.translate(48,48);c.scale(2,2)
  const color=isSno?snooker[id]:pool[id>8?id-8:id]
  circle(c,0,0,20,color);c.save();c.clip()
  if(id>8&&!isSno){
    c.save();c.rotate((id%5-2)*.43);c.fillStyle='#fff9e9';c.fillRect(-20,-21,40,10);c.fillRect(-20,11,40,10);c.restore()
  }
  if(id&&!isSno)number(c,id)
  light(c)
  c.restore()
  sprites.set(key,canvas);return canvas
}

// Roll two unit vectors with the actual displacement, without writing visual
// state into the deterministic game. The number and the band share an axis
// of rotation while reflections remain fixed under the overhead lamps.
function movePose(b,r,portrait,speed){
  let p=poses.get(b)
  if(!p){
    const a=(b.id%5-2)*.43
    p={x:b.x,y:b.y,face:{x:0,y:0,z:1},band:{x:-Math.sin(a),y:Math.cos(a),z:0}}
    poses.set(b,p)
  }
  const dx=portrait?b.y-p.y:b.x-p.x,dy=portrait?p.x-b.x:b.y-p.y
  const d=Math.sqrt(dx*dx+dy*dy)
  if(d>1e-6&&speed>=100){
    const u=dx/d,v=dy/d,co=Math.cos(d/r),si=Math.sin(d/r)
    const turn=n=>{
      const h=n.x*u+n.y*v,delta=h*(co-1)+n.z*si
      n.x+=u*delta;n.y+=v*delta;n.z=n.z*co-h*si
    }
    turn(p.face)
    if(b.id>8)turn(p.band)
  }
  p.x=b.x;p.y=b.y
  return p
}

// The two opposite faces of a numbered ball carry the same mark. Ease the
// nearer one towards the camera as it stops, without cross-fading two labels.
function settle(n,x,y,z,t){
  const f=n.x*x+n.y*y+n.z*z<0?-t:t
  x=x*(1-t)+n.x*f;y=y*(1-t)+n.y*f;z=z*(1-t)+n.z*f
  const norm=Math.sqrt(x*x+y*y+z*z)
  return {x:x/norm,y:y/norm,z:z/norm}
}

// Project the visible arcs of the two ivory spherical caps. Near a pole
// the whole cap becomes an ellipse; across the equator it meets the rim.
function stripe(c,n){
  const f=Math.sqrt(n.x*n.x+n.y*n.y),k=.55,a=Math.sqrt(1-k*k)
  c.save();c.rotate(Math.atan2(-n.x,n.y));c.fillStyle='#fff9e9'
  for(const sign of [1,-1]){
    const z=sign*n.z
    if(f<=k&&z<0)continue
    c.save();c.scale(1,sign);c.beginPath()
    if(f<=k)c.ellipse(0,k*f,a,a*z,0,0,TAU)
    else{
      const t=Math.asin(Math.max(-1,Math.min(1,k*z/(a*f)))),rim=Math.asin(k/f)
      c.save();c.translate(0,k*f);c.scale(1,z<0?-1:1)
      c.ellipse(0,0,a,a*Math.abs(z),0,Math.PI-t,TAU+t)
      c.restore();c.arc(0,0,1,rim,Math.PI-rim)
    }
    c.fill();c.restore()
  }
  c.restore()
}

function rollingBall(c,b,r,portrait,speed,p=movePose(b,r,portrait,speed)){
  let n=p.face,band=p.band
  if(speed<100){
    const a=(b.id%5-2)*.43,t=(speed-7)/93
    n=settle(n,0,0,1,t)
    if(b.id>8)band=settle(band,-Math.sin(a),Math.cos(a),0,t)
  }
  if(!decals.has(b.id))decals.set(b.id,layer(ctx=>number(ctx,b.id)))
  if(!gloss)gloss=layer(light)
  c.scale(r,r)
  circle(c,0,0,1,pool[b.id>8?b.id-8:b.id]);c.clip()
  if(b.id>8)stripe(c,band)
  const facing=Math.abs(n.z)
  if(facing>.045){
    const sign=n.z>=0?1:-1,angle=Math.atan2(n.y,n.x)
    c.save();c.translate(n.x*sign*.84,n.y*sign*.84)
    c.rotate(angle);c.scale(facing,1);c.rotate(-angle)
    c.globalAlpha*=Math.min(1,4*facing,1100/speed)
    c.drawImage(decals.get(b.id),-1.2,-1.2,2.4,2.4);c.restore()
  }
  c.drawImage(gloss,-1.2,-1.2,2.4,2.4)
}

// Keep the same projected number on the ball as it crosses the pocket lip.
// This small transfer canvas can finish its drop after the last physics tick.
export function pocketImage(ball,mode,portrait,speed){
  const pose=poses.get(ball)
  return layer(c=>{
    if(portrait)c.rotate(Math.PI/2)
    if(ball.id&&mode!=='snooker'&&pose)rollingBall(c,ball,20,portrait,Math.max(8,speed),pose)
    else c.drawImage(sprite(ball.id,mode==='snooker'),-24,-24,48,48)
  })
}

const streaks=new Map(),segments=new WeakMap()
function streak(color){
  if(streaks.has(color))return streaks.get(color)
  const tile=layer(c=>{
    const fade=shade(c.createLinearGradient(-24,0,24,0),[0,color+'00'],[.55,color+'a5'],[1,'#ffffffed'])
    c.beginPath();c.moveTo(-24,0);c.lineTo(24,-22);c.lineTo(24,22);c.closePath()
    c.fillStyle=fade;c.fill()
    c.globalCompositeOperation='destination-in'
    c.fillStyle=shade(c.createLinearGradient(0,-22,0,22),[0,'#fff0'],[.38,'#fffb'],[.5,'#ffff'],[.62,'#fffb'],[1,'#fff0'])
    c.fillRect(-24,-24,48,48)
  })
  streaks.set(color,tile);return tile
}
function trail(c,b,r,isSno){
  const v2=b.vx*b.vx+b.vy*b.vy
  if(v2<210*210){segments.delete(b);return}
  const speed=Math.sqrt(v2),u=b.vx/speed,v=b.vy/speed
  let p=segments.get(b)
  if(!p){
    p={x:b.x,y:b.y,u,v,len:0}
    segments.set(b,p)
  }
  // Advance in table units, not frame counts. Clear the trace after a bank,
  // a direction-changing impact or a jump in a scrubbed replay.
  const dx=b.x-p.x,dy=b.y-p.y
  if(p.u*u+p.v*v<.96||dx*dx+dy*dy>120*120||Math.abs(dx*v-dy*u)>r)
    p.len=0
  else p.len=Math.max(0,Math.min(p.len+dx*u+dy*v,speed*.048,r*6.1))
  p.x=b.x;p.y=b.y;p.u=u;p.v=v
  if(p.len<r)return
  const color=!b.id?'#b4fff0':isSno?snooker[b.id]:b.id===8?'#94a2d5':pool[b.id>8?b.id-8:b.id]
  c.save();c.transform(u,v,-v,u,b.x,b.y)
  c.globalAlpha=Math.min(1,(speed-210)/620)*(b.id?.43:.56)
  c.drawImage(streak(color),-p.len,-r*.93,p.len,r*1.86)
  c.restore()
}

export function drawBalls(c,g,rolling,portrait=false,trails=false,balls=g.balls){
  const r=radius(g.mode,g.geometry),isSno=g.mode==='snooker'
  if(!shadow)shadow=layer(ctx=>{
    ctx.fillStyle=shade(ctx.createRadialGradient(0,0,8,0,0,23.68),[0,'#00040ae3'],[.42,'#00040a94'],[1,'#00060400'])
    ctx.fillRect(-24,-24,48,48)
  })
  if(rolling&&trails){
    for(const b of balls)if(!b.pocketed)trail(c,b,r,isSno)
  }
  const ox=(portrait?-.34:.15)*r,oy=(portrait?.15:.34)*r
  for(const b of balls){if(b.pocketed)continue
    c.drawImage(shadow,b.x+ox-r*1.5,b.y+oy-r*1.5,3*r,3*r)
  }
  for(const b of balls){if(b.pocketed)continue
    const v2=rolling&&b.id&&!isSno?b.vx*b.vx+b.vy*b.vy:0
    if(v2<=49&&!portrait){
      // The sprite already contains its number, orientation and highlights.
      // Translations here need no separate canvas state or path.
      c.drawImage(sprite(b.id,isSno),b.x-r*1.21,b.y-r*1.21,r*2.42,r*2.42)
    }else{
      c.save();c.translate(b.x,b.y)
      if(portrait)c.rotate(Math.PI/2)
      if(v2>49)rollingBall(c,b,r,portrait,Math.sqrt(v2))
      else c.drawImage(sprite(b.id,isSno),-r*1.21,-r*1.21,r*2.42,r*2.42)
      c.restore()
    }
    if(v2<=49)poses.delete(b)
    if(!rolling||!trails)segments.delete(b)
  }
}
function triangle(c,x,y,a,col,scale){
  c.save();c.translate(x,y);c.rotate(a);c.scale(scale,scale)
  c.beginPath();c.moveTo(0,0);c.lineTo(-9,-4.5);c.lineTo(-7,0);c.lineTo(-9,4.5);c.closePath();c.fillStyle=col;c.fill();c.restore()
}
export function trace(g,a){
  return aimContact(g.balls,g.mode,a,g.geometry)
}
export function guidePath(g,a,extra,aim={},power=0){
  return extra?previewShot(g.balls,g.mode,{...aim,angle:a,power:power||.85},g.geometry):trace(g,a)
}
export function guide(c,g,a,extra,aim={},power=0,scale=1,path=guidePath(g,a,extra,aim,power)) {
  const r=radius(g.mode,g.geometry),{x,y}=g.balls[0]
  // With the pull bar at rest, keep a full aiming line. Once pulled, show
  // where a soft stroke will run out of travel and dim the remaining path.
  const {obj,dist,X,Y,dx,dy,pocket}=path
  const short=path.reachable===false
  const bad=!!obj&&!short&&!targets(g).includes(obj.id)
  const ink=short?'#ffd787':bad||pocket?'#ff8378':'#f4fffd'
  const end=Math.max(0,(short?path.range:dist)-r)
  c.save()
  c.lineCap='round'
  if(short){
    const sx=x+dx*path.range,sy=y+dy*path.range
    c.setLineDash([4,6]);line(c,sx,sy,X,Y,'#ffffff53',1.4*scale);c.setLineDash([])
    circle(c,sx,sy,r,ink+'24',ink,1.6*scale)
  }
  if(end>r+4){
    const a1=x+dx*(r+4),a2=y+dy*(r+4),b1=x+dx*end,b2=y+dy*end
    if(scale>1.1)line(c,a1,a2,b1,b2,'#05172470',3.7*scale)
    line(c,a1,a2,b1,b2,ink+'68',1.15*scale)
    c.setLineDash([7.1*scale,5.6*scale]);line(c,a1,a2,b1,b2,ink+'dd',1.8*scale);c.setLineDash([])
    if(end>122)triangle(c,x+dx*(end-24),y+dy*(end-24),a,ink,scale)
  }
  if(scale>1.1&&!short)circle(c,X,Y,r,null,'#05172480',3.6*scale)
  circle(c,X,Y,r,short?'#ffffff0d':ink+'28',short?'#ffffff65':ink+'ef',1.8*scale)
  if(bad)circle(c,obj.x,obj.y,r+2,null,ink,1.8*scale)
  if(pocket&&!short)markPocket(pocket,true)
  for(const p of path.exits||[]){
    if(p.pocket)markPocket(p.pocket,!p.id||bad)
    if(p.dist<r+4)continue
    const tint=(bad&&p.id)||(!p.id&&p.pocket)?'#ff8274':p.id?'#ffdc58':'#ffffff'
    const reach=p.guideLength??p.dist
    const ex=p.x+p.dx*reach,ey=p.y+p.dy*reach
    const stop=path.objectStop
    if(!bad&&power&&stop?.id===p.id){
      c.setLineDash([1.6*scale,7*scale])
      line(c,ex,ey,stop.x,stop.y,'#ffd787b8',1.7*scale)
      c.setLineDash([])
      circle(c,stop.x,stop.y,r,'#ffd7871a','#ffd787cc',1.6*scale)
    }
    if(reach<p.dist){
      // A light extension distinguishes a clean pocket line from the
      // short solid vector showing the initial post-impact direction.
      c.setLineDash([1.6*scale,7*scale])
      line(c,ex,ey,p.X,p.Y,tint+'b8',1.7*scale)
      c.setLineDash([])
    }
    line(c,p.x+p.dx*r,p.y+p.dy*r,ex,ey,'#1313184a',3.8*scale)
    line(c,p.x+p.dx*r,p.y+p.dy*r,ex,ey,tint,(p.id?2.55:2.1)*scale)
    if(reach>=r+10*scale)triangle(c,ex,ey,Math.atan2(p.dy,p.dx),tint,scale*1.05)
  }
  function markPocket(p,danger){
    const color=danger?'#ff8378':'#77ffd8'
    circle(c,p.x,p.y,pocketRadius(g.mode,g.geometry)-3,color+'22',color,1.8*scale)
    if(danger){
      line(c,p.x-5,p.y-5,p.x+5,p.y+5,color,2.2)
      line(c,p.x+5,p.y-5,p.x-5,p.y+5,color,2.2)
    }
  }
  c.restore()
  return bad
}
export function drawCue(c,skin){
  // Local cue tip at (0,0). A lacquered forearm with spliced points and brass collars.
  c.save()
  c.scale(-1,1)
  const {tip,shaft,butt,metal,trim,motif}=skin
  const gold=shade(c.createLinearGradient(0,-7,0,7),[0,'#302011'],[.14,metal],[.31,'#fffce2'],[.48,metal],[.73,metal],[1,'#58342e'])
  const warm=motif==='dragon'||motif==='feather'
  const rim=motif==='prism'?'#547dfa':warm?'#be4607':trim
  const width=x=>2.62+x*.011+(motif?Math.min(1,Math.max(0,(x-120)/55))*1.02:0)
  function shape(pts,f){
    c.beginPath();c.moveTo(...pts[0])
    for(let i=1;i<pts.length;i++)c.lineTo(...pts[i])
    c.closePath();c.fillStyle=f;c.fill()
  }
  function taper(x1,x2,w1,w2,f){
    shape([[x1,-w1],[x2,-w2],[x2,w2],[x1,w1]],f)
  }
  function band(x,len,color=gold,extra=0){
    taper(x,x+len,width(x)+extra,width(x+len)+extra,color)
  }
  function gem(x,rx,ry,col){
    shape([[x-rx,0],[x,-ry],[x+rx,0],[x,ry]],col)
    shape([[x-rx,0],[x,-ry],[x+rx*.58,0]],'#ffffff70')
    shape([[x-rx,0],[x,ry],[x+rx*.34,0]],'#17073155')
  }
  const profile=[[0,2.4],[14,2.8],[120,width(120)],[175,width(175)],[390,width(390)],[396,6.6]]
  shape([...profile,...profile.slice().reverse().map(([x,y])=>[x,-y])],'#150f18')
  c.shadowColor='#0000'
  c.save();c.clip()
  band(1,15,'#fff3dd')
  band(0,4,'#297d97')
  band(4,.9,'#322024')
  band(15,189,shade(c.createLinearGradient(15,0,204,0),[0,tip],[.75,shaft],[1,butt]))
  for(let i=0;i<9;i++){
    const y=.48*i-2
    line(c,17,y,164,y*1.6+Math.sin(i)*.6,i%2?'#4a260e19':'#ffffef33',.39)
  }
  band(153,244,butt)
  taper(motif?86:102,162,0,width(162),butt)
  taper(motif?94:118,160,0,width(160)-1.4,gold)
  taper(motif?103:129,164,0,width(164)-2.1,trim)
  if(motif){
    for(const s of [-1,1]){
      shape([[110,s*3.9],[143,s*1.8],[164,s*4.9]],rim)
      line(c,117,s*3.8,159,s*4.7,metal,.7)
    }
    gem(148,10,2.7,butt);gem(148,6,1.45,metal)
  }
  // Inlaid designs are cut into the lacquer, following the cue's taper.
  if(motif==='dragon'){
    for(let x=169;x<257;x+=3.2){
      const y=2.42*Math.sin((x-169)*.196)
      circle(c,x,y,2.8,'#7b3913');circle(c,x,y,2.32,gold)
      circle(c,x+1.3,y-.4,1.54,'#92481c');circle(c,x+1.5,y-.49,1.15,metal)
    }
    for(let s of [-1,1]){
      shape([[155,0],[166,4*s],[177,5*s],[171,s],[185,0]],gold)
      shape([[164,.7*s],[170,2.3*s],[168,.45*s]],'#003732')
      line(c,160,1.1*s,153,4*s,metal,.65)
    }
    circle(c,151,0,1.75,'#f19e20')
  }else if(motif==='prism'){
    for(let i=0;i<5;i++){
      const x=161+i*19
      gem(x,18,5.5,i%2?'#7924ff':'#1283e1')
      shape([[x-15,0],[x+8,-4.5],[x+3,2.7]],i%2?'#bb9dff':trim)
      shape([[x-8,3.7],[x+12,-2.6],[x+2,4.75]],i%2?'#45ddff':'#e9ffff')
    }
  }else if(motif==='orbit'){
    for(let i=0;i<43;i++)circle(c,165+i*2.16,Math.sin(i*7)*4.35,i%5?.48:.97,i%2?metal:trim)
    for(const [x,r] of [[180,2.6],[206,4.72],[237,3.1]]){
      circle(c,x,0,r,shade(c.createLinearGradient(x-r,-r,x+r,r),[0,'#fff1b9'],[.55,trim],[1,'#7640e4']))
      c.beginPath();c.ellipse(x,0,r*2.3,r*.48,-.3,0,TAU);c.strokeStyle=metal;c.lineWidth=1;c.stroke()
    }
  }else if(motif==='feather'){
    for(let i=0;i<8;i++){
      const x=162+i*11
      for(const s of [-1,1]){
        const y=s*(4.95+.12*i)
        c.beginPath();c.moveTo(x-14,y)
        c.bezierCurveTo(x-3,y,x+1,s*1.2,x+17,0)
        c.quadraticCurveTo(x+4,s*.7,x-14,y)
        c.fillStyle=i%2?trim:'#ff9621';c.fill();c.strokeStyle=metal;c.lineWidth=.7;c.stroke()
      }
    }
    line(c,155,0,256,0,'#fff49c',1.25)
    gem(237,12,4.8,gold);gem(237,8,3.2,'#ff4015')
  }else{
    for(const x of [208,236]){
      gem(x,13,4.15,gold);gem(x,9,3,trim);gem(x,3.5,1.85,'#fff2cc')
    }
    for(const [n,w] of [[155,2],[176,2],[182,5],[189,1.7],[251,2.8]])band(n,w)
  }
  // Leather wrap with diagonally laced or braided thread.
  band(264,96,shade(c.createLinearGradient(264,0,360,0),[0,'#0b0a15'],[.48,butt],[1,'#0c0915']))
  for(let i=264;i<363;i+=motif?5:3){
    line(c,i,-8,i+5,8,motif?trim+'92':'#ffffff38',.8)
    if(motif)line(c,i+5,-8,i,8,'#fffccc60',.58)
  }
  if(motif){
    for(const x of [270,350]){band(x,1.45,metal);band(x+3,.9,trim)}
    for(let i=0;i<3;i++){
      const x=366+8*i
      gem(x,9,6.8,gold);gem(x,6.4,5.25,i%2?trim:rim)
    }
  }
  for(const [n,w] of [[14,1.2],[157,1.4],[256,1.2],[260,3.8],[361,2.2],[383,3.9]])band(n,w)
  band(387,3,trim)
  band(390,6,'#0f0d15')
  for(let i=0;i<396;i+=8){
    const z=width(i)
    taper(i,i+8,z,z+.18,shade(c.createLinearGradient(0,-z,0,z),[0,'#100713db'],[.22,'#ffffff59'],[.3,'#ffffff26'],[.45,'#ffffff00'],[.73,'#07011620'],[1,'#000000d1']))
  }
  for(const [x,n] of [[15,126],[167,81],[272,76],[364,21]])
    line(c,x,-width(x)*.55,x+n,-width(x+n)*.55,'#fffef25e',.58)
  c.restore()
  if(motif){
    for(const x of [157,258,358,387]){
      band(x,3,gold,.66);band(x+1.15,.78,trim,.69)
    }
    if(motif==='prism')gem(259.7,6.3,7.8,trim)
    else if(warm)gem(259.7,5.6,5.3,trim)
    else circle(c,259.7,0,4.3,trim,'#ffddc0',.9)
  }
  c.restore()
}
