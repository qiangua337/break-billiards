import {W,H,M,tableSight} from '../render.mjs'
import {drawBalls,guide,guidePath} from './pieces.mjs'
import {radius} from '../shared/physics.mjs'
import {targets} from '../shared/rules.mjs'

export const arenas=[
  ['海湾日落','夕阳海风 · 海滨露台'],
  ['夜樱天台','繁华夜景 · 云端球房'],
  ['极光雪境','雪岭木屋 · 壁炉微光']
]
export const faces=['银风','夜影','流光','澄海','赤焰','星爵','阿酷','金虎']
export function paintFace(el,id){
  if(!el)return
  if(!Number.isInteger(id)||!faces[id]){delete el.dataset.face;return}
  el.dataset.face=String(id)
}
export function applyVenue(id){
  const index=arenas[id]?id:0
  if(document.body.dataset.venue!==String(index))document.body.dataset.venue=String(index)
}
export function showArenas({prefs,save,modalBox,closeModal,apply}){
  const labels=arenas.map(([label,desc],id)=>'<button class="venueOption" data-venue-id="'+id+'"><i></i><strong>'+label+'</strong><small>'+desc+'</small></button>').join('')
  modalBox('venue','选择场馆','<div class="venueList">'+labels+'</div><p class="venueNote">更换大厅与对战场景，保留你选的球桌和球杆。</p><button class="action primary" id="ok">完成</button>')
  const buttons=document.querySelectorAll('[data-venue-id]')
  const paint=()=>buttons.forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.venueId===prefs.venue)))
  for(const b of buttons)b.onclick=()=>{prefs.venue=+b.dataset.venueId;apply();save();paint()}
  paint()
  document.querySelector('#ok').onclick=closeModal
}
export function setupLens(element,base){
  const canvas=element.querySelector('canvas'),label=element.querySelector('span')
  const ctx=canvas.getContext('2d')
  let timeout=0,active=false,slot=-1,layout='',rim=''
  const corners=[],nearby=[]
  const marks=new Path2D(),u=canvas.width
  for(let i=0;i<32;i++){
    const a=i*Math.PI/16,dx=Math.sin(a),dy=-Math.cos(a)
    const outer=u*.5-4,inner=u*.5-(i%4===0?17:8)
    marks.moveTo(dx*outer,dy*outer);marks.lineTo(dx*inner,dy*inner)
  }
  function chooseSlot(game,path,view,vertical,r){
    // Compute candidate centres in table units, once per layout. Rotation
    // of the whole phone UI needs no additional local transformation.
    const width=view?.width||base.clientWidth,height=view?.height||base.clientHeight
    const key=width+'-'+height+'-'+vertical
    if(key!==layout){
      layout=key
      const size=element.offsetWidth*.5*W/width
      const x=(vertical?.13:.08)*W+size-M,y=(vertical?.08:.13)*H+size-M
      corners.length=0
      for(let i=0;i<4;i++){
        const right=vertical?!(i&2):i&1,low=vertical?i&1:i&2
        corners.push({x:right?1000-x:x,y:low?500-y:y,size})
      }
    }
    const cue=game.balls[0]
    let best=Infinity,choice=slot
    for(let i=0;i<4;i++){
      const {x,y,size}=corners[i],safe=size+r+13
      // Switching corners on a near tie is distracting on a fine adjustment.
      const margin=safe+(i===slot?0:14)
      let score=i===slot?-6:0
      for(const b of game.balls){
        if(!b.pocketed&&(x-b.x)**2+(y-b.y)**2<margin**2)
          score+=!b.id||b===path.obj?1000:10
      }
      if((x-path.X)**2+(y-path.Y)**2<margin**2)score+=1000
      const t=Math.max(0,Math.min(path.dist,(x-cue.x)*path.dx+(y-cue.y)*path.dy))
      if((x-cue.x-path.dx*t)**2+(y-cue.y-path.dy*t)**2<margin**2)score+=150
      for(const p of path.exits||[]){
        const s=Math.max(0,Math.min(p.dist,(x-p.x)*p.dx+(y-p.y)*p.dy))
        if((x-p.x-p.dx*s)**2+(y-p.y-p.dy*s)**2<margin**2)score+=90
      }
      if(score<best){best=score;choice=i}
    }
    if(choice===slot)return
    slot=choice
    element.classList.toggle('rightward',!!(slot&1))
    element.classList.toggle('low',!!(slot&2))
  }
  function clear(){
    clearTimeout(timeout)
    element.hidden=true;active=false;slot=-1
  }
  function show(){
    active=true
    clearTimeout(timeout);timeout=0
  }
  function draw(game,aim,opts,able,power,held=false){
    if(!active)return
    if(!able||!opts.lens){clear();return}
    const view=tableSight(base)
    const a=view?.path||guidePath(game,aim.angle,opts.guide,aim,power)
    const {obj,X,Y,pocket}=a
    const r=radius(game.mode,game.geometry),ok=obj?targets(game).includes(obj.id):!pocket
    const vertical=view?.portrait??false
    const color=ok?'#8effdb':'#ff9785'
    if(rim!==color){rim=color;element.style.setProperty('--rim',color)}
    if(element.hidden)element.hidden=false
    chooseSlot(game,a,view,vertical,r)
    if(held){clearTimeout(timeout);timeout=0}
    else if(!timeout)timeout=setTimeout(clear,1550)
    const name=game.mode==='snooker'?(['','红','红','红','红','红','红','黄','绿','棕','蓝','粉','黑'][obj?.id]||'')+'球':obj?.id+' 号球'
    const desc=obj?(ok?'首碰 '+name:'错球 · '+name):pocket?'当心白球落袋':'碰库点'
    if(label.textContent!==desc)label.textContent=desc
    const mx=obj?(obj.x+X)*.5:X,my=obj?(obj.y+Y)*.5:Y
    const scale=u/(9.2*r)
    ctx.setTransform(1,0,0,1,0,0)
    ctx.fillStyle='#05162b';ctx.fillRect(0,0,u,u)
    ctx.save();ctx.translate(u/2,u/2)
    if(vertical)ctx.rotate(-Math.PI/2)
    ctx.scale(scale,scale);ctx.translate(-mx,-my)
    ctx.drawImage(base,-M,-M,W,H)
    guide(ctx,game,aim.angle,opts.guide,aim,power,1,a)
    // Leave enough margin for the shadow outside each visible sphere.
    nearby.length=0
    for(const b of game.balls)
      if(!b.pocketed&&Math.abs(b.x-mx)<=6.6*r&&Math.abs(b.y-my)<=6.6*r)nearby.push(b)
    drawBalls(ctx,game,false,vertical,false,nearby)
    if(obj){
      ctx.beginPath();ctx.arc(mx,my,1.25,0,Math.PI*2)
      ctx.fillStyle='#fff';ctx.fill()
      ctx.strokeStyle='#061721';ctx.lineWidth=.43;ctx.stroke()
    }
    ctx.restore()
    ctx.translate(u/2,u/2)
    ctx.strokeStyle='#ffffffad';ctx.lineWidth=2.6
    ctx.stroke(marks)
  }
  return {show,draw,clear}
}

export function honours(matches,progress){
  const rows=matches.list||[]
  const count=Object.values(progress).filter(n=>n>0).length
  const best=key=>Math.max(0,...rows.map(r=>r.stats?.[key]||0))
  const rank=[
    ['首场胜利','赢下一局标准对战','trophy',matches.won,1],
    ['一气呵成','连续 3 杆合法进球','comet',best('longest'),3],
    ['无瑕一局','零犯规赢下一局','logArt',Number(rows.some(r=>r.won&&r.stats?.fouls===0)),1],
    ['彩球高手','斯诺克单杆 20 分','rackArt',Math.max(0,...rows.map(r=>r.snooker||0)),20],
    ['破局先锋','赢下 3 个不同残局','tableArt',count,3],
    ['摘星大师','所有残局获得三星','trophy',Object.values(progress).reduce((n,s)=>n+s,0),27]
  ]
  for(const m of rank)m[3]=Math.max(m[3],matches.bests?.[m[0]]||0)
  return rank
}

export function showHonours(matches,progress,modalBox,closeModal){
  const all=honours(matches,progress),total=all.filter(m=>m[3]>=m[4]).length
  const html=all.map(([title,desc,art,now,goal])=>'<article class="medal '+(now>=goal?'earned':'')+'"><div class="stamp"><i class="art '+art+'"></i></div><b>'+title+'</b><small>'+desc+'</small><strong>'+(now>=goal?'已获得':Math.min(now,goal)+' / '+goal)+'</strong></article>').join('')
  modalBox('honours','荣誉室　'+total+' / '+all.length,'<div class="medalGrid">'+html+'</div><div class="medalProgress"><i style="width:'+total/all.length*100+'%"></i></div><button class="action primary" id="ok">返回大厅</button>')
  document.querySelector('#ok').onclick=closeModal
}
