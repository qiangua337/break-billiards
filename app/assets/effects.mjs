export const effects = [
  {name:'关闭',color:'#8c9aa8'},
  {name:'星辉爆发',color:'#ffcf51'},
  {name:'蓝霆闪电',color:'#53dfff'},
  {name:'冲天火焰',color:'#ff6d2e'},
  {name:'樱花飞散',color:'#ff9dc8'},
  {name:'星云漩涡',color:'#bc93ff'}
]

const tau = 2*Math.PI
const {sin, cos, min, max, abs} = Math
const clamp = n => min(1,max(0,n))
const rise = n => 1-(1-clamp(n))**3
const active = new WeakMap()

function dot(c,x,y,r,col){
  c.beginPath();c.arc(x,y,r,0,tau);c.fillStyle=col;c.fill()
}
function halo(c,x,y,r,core,tint){
  const g=c.createRadialGradient(x,y,0,x,y,r)
  g.addColorStop(0,core);g.addColorStop(.27,tint+'aa');g.addColorStop(1,tint+'00')
  c.fillStyle=g;c.fillRect(x-r,y-r,2*r,2*r)
}
function stroke(c,color,width){
  c.lineWidth=width;c.strokeStyle=color;c.stroke()
}
function ring(c,r,color,w,phase=0,span=tau){
  c.beginPath();c.arc(0,0,r,phase,phase+span);stroke(c,color,w)
}
function glint(c,x,y,s,a,tint){
  c.save();c.translate(x,y);c.rotate(a);c.scale(s,s)
  c.beginPath();c.moveTo(0,-1)
  c.quadraticCurveTo(.09,-.13,.73,0);c.quadraticCurveTo(.09,.13,0,1)
  c.quadraticCurveTo(-.09,.13,-.73,0);c.quadraticCurveTo(-.09,-.13,0,-1)
  c.fillStyle=tint;c.fill();c.restore()
}
function stars(c,t){
  c.globalCompositeOperation='lighter'
  const u=rise(1.4*t)
  halo(c,0,0,52*(1-t)+16,'#fffde6','#ff9e17')
  c.save();c.globalAlpha*=1-clamp(t*1.55)
  ring(c,9+62*u,'#ffe18d',2.5*(1-t))
  for(let k=0;k<6;k++)ring(c,10+53*u,'#fff6cd',1.5,k*tau/6+t,.78)
  c.restore()
  for(let i=0;i<28;i++){
    const a=i*2.4+.18*t, r=(52+34*sin(i*6.8))*rise(t*(1.2+.5*cos(i)))
    const len=(1-t)**3*(16+i%4*7)
    c.beginPath();c.moveTo(cos(a)*max(0,r-len),sin(a)*max(0,r-len))
    c.lineTo(cos(a)*r,sin(a)*r);stroke(c,i%3?'#ffb329b0':'#fff3b4',i%3?.9:2)
    const s=(2+i%5*1.3)*(.76+.24*sin(t*24+i))
    glint(c,r*cos(a),r*sin(a),s,a+t*2,i%3?'#ffdc57':'#fffdea')
  }
  glint(c,0,0,37*(1-t),t-.55,'#fffbe6')
}
function thunder(c,t){
  const u=rise(3*t)
  c.globalCompositeOperation='lighter'
  halo(c,0,0,53,'#ffffff','#1778ff')
  for(let j=0;j<3;j++)ring(c,20+25*u,'#37bfff',1.8,j*tau/3+t*4,1.37)
  for(let i=0;i<7;i++){
    c.save();c.rotate(i*tau/7+.2*sin(i)+.19*t)
    const len=(68+16*sin(i*5))*u*(1-.36*t),f=t*20+9*i
    c.beginPath();c.moveTo(0,0)
    for(let j=1;j<=9;j++){
      const x=len*j/9,y=sin(9.13*j+i*2)*7+sin(j*3.4+f)*3
      c.lineTo(x,y)
      if(j===5 || j===7){
        const n=j===5?1:-1
        c.lineTo(x+4,y+10*n);c.lineTo(x+10,y+9*n);c.lineTo(x+18,y+20*n)
        c.moveTo(x,y)
      }
    }
    stroke(c,'#1152ee60',9);stroke(c,'#1689ffc8',4);stroke(c,'#d3faff',1.3)
    glint(c,len,0,5,0,'#94eeff');c.restore()
  }
}
function flame(c,t,heading){
  c.rotate(heading)
  const power=rise(t*4)*(1-t**3)
  halo(c,0,-10,46,'#fff8a7','#ff5108')
  for(let i=0;i<21;i++){
    const u=(i/21+t*1.6)%1
    const x=sin(i*1.8)*(18+20*u),y=10-103*u
    c.beginPath();c.moveTo(x,y);c.lineTo(x+2*cos(i),y+4+5*(i%2))
    stroke(c,i%3?'#ffbe2f':'#ff6120',.7+1.5*(1-u))
  }
  for(let k=0;k<3;k++){
    const n=[5,3,1][k]
    for(let j=-n;j<=n;j+=2){
      const f=t*17+j*2.3+k
      const height=(94-abs(j)*9-k*14)*power*(.91+.09*cos(f))
      const x=j*4,y=9+3*cos(j)
      const w=15-2*k,tip=x*1.58+10*sin(f)
      const g=c.createLinearGradient(0,y,0,y-height-1)
      g.addColorStop(0,['#ff3500','#ffa600','#fffccc'][k])
      g.addColorStop(1,['#f32602ad','#fff145','#fffde0'][k])
      c.beginPath();c.moveTo(x-w,y)
      c.bezierCurveTo(x-w-15*sin(f),-height*.4,x+10*cos(f),-height*.38,tip,-height)
      c.bezierCurveTo(x+10,-height*.55,x+w+13*cos(f),-height*.21,x+w,y)
      c.quadraticCurveTo(x,22,x-w,y);c.fillStyle=g;c.fill()
    }
  }
  c.globalCompositeOperation='lighter';halo(c,0,0,30,'#fffde2','#ffbc0c')
}
function petal(c,x,y,s,a,flip){
  c.save();c.translate(x,y);c.rotate(a);c.scale(s*flip,s)
  c.beginPath();c.moveTo(0,.62)
  c.bezierCurveTo(-.39,.35,-.7,-.35,-.15,-.61)
  c.lineTo(0,-.44);c.lineTo(.16,-.62)
  c.bezierCurveTo(.64,-.38,.52,.26,0,.62)
  c.fillStyle='#ffa7cd';c.fill();stroke(c,'#fff0fa',.056)
  c.beginPath();c.moveTo(0,.59);c.quadraticCurveTo(.26,.12,.14,-.54)
  c.quadraticCurveTo(.78,-.07,0,.59);c.fillStyle='#ffe9f4';c.fill();c.restore()
}
function sakura(c,t,heading){
  c.rotate(heading)
  halo(c,0,0,57,'#ffe4fa','#f86aa4')
  for(let i=0;i<24;i++){
    const a=i*2.4+t*(.94+.3*sin(i)),r=(49+28*sin(1.6*i))*rise(t*.98)
    const x=r*cos(a)+sin(i+t*8)*4,y=r*sin(a)+20*t*t-7
    if(i%4===0)glint(c,x,y,5+.8*sin(t*12+i),i+t,'#fff4ad')
    else petal(c,x,y,7+i%5*1.75,a+t*4,.25+.75*abs(sin(i+t*7)))
  }
  c.save();c.rotate(t*1.22);const bloom=(.45+rise(4*t)*.62)*(1-t*t)
  c.scale(bloom,bloom)
  for(let i=0;i<5;i++){c.rotate(tau/5);petal(c,0,-10,19,0,1)}
  dot(c,0,0,4,'#fff9ba')
  for(let i=0;i<8;i++)dot(c,6*sin(i*tau/8),6*cos(i*tau/8),1.1,'#fffdb3')
  c.restore()
}
function vortex(c,t){
  const scale=(.36+.64*rise(4*t))*(1-.6*t**4)
  c.scale(scale,scale);c.rotate(-.4)
  halo(c,0,0,82,'#ffb7ff','#7745fc')
  c.globalCompositeOperation='lighter'
  c.save();c.scale(1,.71)
  for(let j=0;j<5;j++){
    const angle=j*tau/5-t*5.4
    c.beginPath()
    for(let i=0;i<=32;i++){
      const r=17+i*1.9,a=angle+2.8*(1-i/32)**2
      if(!i)c.moveTo(r*cos(a),r*sin(a))
      else c.lineTo(r*cos(a),r*sin(a))
    }
    const g=c.createRadialGradient(0,0,17,0,0,78)
    g.addColorStop(0,'#ffe5ff');g.addColorStop(.42,j%2?'#42beffb8':'#b544ffbf')
    g.addColorStop(1,'#6e5bff00')
    c.save();c.globalAlpha*=.24;stroke(c,g,12);c.restore();stroke(c,g,3)
  }
  for(let i=0;i<29;i++){
    const r=(i*17+t*-57+100)%72+18,a=i*2.4-t*(1.4+70/r)
    glint(c,r*cos(a),r*sin(a),1.5+i%5,a,i%2?'#e8acff':'#7eeeff')
  }
  ring(c,25,'#ff9dff',2.4)
  c.restore();c.globalCompositeOperation='source-over'
  dot(c,0,0,16,'#11052d');ring(c,16.4,'#ffb8ff',2)
  ring(c,18.8,'#ffdfff',2.5,-t*5,2.5)
  c.scale(1,.28);ring(c,37,'#f2e3ff',5,0,Math.PI)
}

const variants=[null,stars,thunder,flame,sakura,vortex]
const durations=[0,710,650,820,1090,940]
const tableDurations=[0,460,405,490,640,580]
// Percent coordinates and local dimensions keep the anchor correct when the
// entire board rotates. Only the small area around the pocket is repainted.
export function burst(container,x,y,index=1,delayMs=0,speed=0){
  const paint=variants[index]
  if(!Number.isInteger(index)||!paint||!container||!Number.isFinite(x+y)||container.ownerDocument?.hidden)return
  const w=container.clientWidth,h=container.clientHeight
  if(!w||!h)return
  const preview=!!container.classList?.contains('wd-burst')
  const still=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
  const now=performance.now()
  const strength=clamp((Number(speed)||0)/900)
  let group=active.get(container)
  if(!group)active.set(container,group=new Map())
  // Rapidly pocketing two balls in one hole should not double the flash.
  const key=x+':'+y,previous=group.get(key)
  if(previous){
    if(!preview&&previous.attached()&&now-previous.time<160)return previous.stop
    previous.stop()
  }
  if(group.size>=3)group.values().next().value.stop()
  const canvas=container.ownerDocument.createElement('canvas')
  const side=preview?min(244,max(68,min(w,h)*1.14)):
    min(245,max(76,max(w,h)*(.172+.035*strength)))
  canvas.width=canvas.height=min(preview?460:360,Math.ceil(side*min(2,globalThis.devicePixelRatio||1)))
  canvas.setAttribute('aria-hidden','true')
  canvas.style.cssText='position:absolute;inset:auto;left:'+x+'%;top:'+y+'%;transform:translate(-50%,-50%);width:'+side+'px;height:'+side+'px;pointer-events:none;z-index:6'
  const c=canvas.getContext('2d')
  if(!c)return
  const heading=abs(50-x)+abs(50-y)<10?0:Math.atan2((50-y)*h,(50-x)*w)+Math.PI/2
  const duration=preview?durations[index]:tableDurations[index]
  const delay=Number.isFinite(delayMs)?min(300,max(0,delayMs)):0
  // The renderer takes 120–180 ms to drop a ball. Keep the ball visible
  // while it crosses the lip, then light the pocket as the cup sounds.
  const start=now+delay+(delay&&!preview?36*(1-strength):0)
  let frame,timer,ended=false,last=-Infinity
  function stop(){
    if(ended)return
    ended=true
    cancelAnimationFrame(frame);clearTimeout(timer)
    group.delete(key);canvas.remove()
  }
  function tick(time){
    if(ended||!canvas.isConnected||container.ownerDocument.hidden){stop();return}
    const t=clamp((time-start)/duration)
    if(t>=1){stop();return}
    // Only the effect has a frame budget. Table physics and aiming are not
    // coupled to this loop, even on 90/120 Hz displays.
    if(!still && time-last<(group.size>1?31:15)){frame=requestAnimationFrame(tick);return}
    last=time
    const s=canvas.width/200
    c.setTransform(s,0,0,s,s*100,s*100);c.clearRect(-100,-100,200,200)
    c.save();c.lineCap='round';c.lineJoin='round'
    if(still){
      c.globalAlpha=.75
      if(preview)paint(c,.32,heading)
      else ring(c,28,effects[index].color,3)
      c.restore()
      timer=setTimeout(stop,165)
      return
    }
    c.globalAlpha=(preview?1:.8)*(.28+.72*rise(t*9))*(1-clamp((t-.40)/.60)**1.5)
    paint(c,.045+t*.955,heading)
    c.restore()
    frame=requestAnimationFrame(tick)
  }
  group.set(key,{time:now,stop,attached:()=>canvas.isConnected})
  container.appendChild(canvas)
  if(start>now)timer=setTimeout(()=>tick(performance.now()),start-now)
  else tick(now)
  return stop
}
