import { strike, step, HZ } from '../shared/physics.mjs'
import { resolveShot } from '../shared/rules.mjs'
import { newRenderer, W, H, M } from '../render.mjs'
import { sprite } from './pieces.mjs'

const cueTicks=Math.round(HZ*.48), tailTicks=Math.round(HZ*.28)
const svg=body=>'<svg class="i" aria-hidden="true" viewBox="0 0 24 24">'+body+'</svg>'
const glyphs={
  play:svg('<path fill="currentColor" d="m7 4 13 8-13 8z"/>'),
  pause:svg('<path stroke-width="4" d="M8 5v14M16 5v14"/>'),
  rewind:svg('<path d="M3 5v6h6M4 10a8 8 0 1 1 .8 6"/>'),
  trace:svg('<circle cx="5" cy="16" r="2.5"/><path d="m8 14 7-9 5 11m-4-2 4 3 1-5"/>'),
  retry:svg('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 1v4m0 14v4M1 12h4m14 0h4"/>')
}
const time=ticks=>(ticks/HZ).toFixed(1)
const labels={eight:'中式八球',nine:'九球',snooker:'六红斯诺克',practice:'自由练习'}
const colorNames=['黄球','绿球','棕球','蓝球','粉球','黑球']
const ballName=(mode,id)=>id===0 ? '白球' : mode!=='snooker' ? id+' 号球' : id<7 ? '红球' : colorNames[id-7]

// Build a short, seekable track at the exact simulation frequency. Only
// kinematics are sampled. No game state or event handlers are shared with play.
export function buildReplay(before,input,after) {
  const live=structuredClone(before)
  // Rebuild historical trajectories on their original ball/rail geometry.
  live.geometry??=1
  const balls=live.balls
  const frames=[], pots=[]
  let first=null
  const shot=strike(balls,input,before.mode,live.geometry)
  const snapshot=()=>{
    const row=new Float64Array(balls.length*5)
    let j=0
    for (const b of balls) {
      row[j++]=b.x;row[j++]=b.y;row[j++]=b.vx;row[j++]=b.vy;row[j++]=Number(b.pocketed)
    }
    frames.push(row)
  }
  snapshot()
  while (!shot.done) {
    step(balls,shot)
    const tick=cueTicks+shot.tick
    if (!first && shot.firstHit!=null) first={id:shot.firstHit,tick}
    while (pots.length<shot.potted.length) pots.push({id:shot.potted[pots.length],tick})
    snapshot()
  }
  const settled=after ? structuredClone(after) : resolveShot(live,shot)
  settled.geometry??=live.geometry
  const duration=cueTicks+shot.tick+tailTicks
  const stage=structuredClone(before)
  stage.geometry??=live.geometry
  function sample(at) {
    const tick=Math.max(0,Math.min(duration,Math.round(at)))
    if (tick>=duration) return settled
    const row=frames[Math.max(0,Math.min(shot.tick,tick-cueTicks))]
    let j=0
    for (const b of stage.balls) {
      b.x=row[j++];b.y=row[j++];b.vx=row[j++];b.vy=row[j++];b.pocketed=!!row[j++]
    }
    if (tick<cueTicks) {
      const white=stage.balls.find(b=>!b.id)
      white.vx=white.vy=0
    }
    return stage
  }
  function path(id,at) {
    const index=balls.findIndex(b=>b.id===id)*5
    if (index<0) return []
    const result=[]
    let x=-1e4, y=-1e4
    const last=Math.min(shot.tick,Math.floor(at)-cueTicks)
    for (let i=0;i<=last;i++) {
      const row=frames[i]
      if (row[index+4]) break
      if (i!==last && (row[index]-x)**2+(row[index+1]-y)**2<2) continue
      x=row[index];y=row[index+1]
      result.push({x,y})
    }
    return result
  }
  return {duration,first,pots,settled,sample,path,cueTicks,steps:shot.tick}
}

export function showReplay({before,input,after,shooter,prefs,modalBox,closeModal,onRetry,onClose}) {
  const timeline=buildReplay(before,input,after)
  const {duration,first,pots,settled}=timeline
  const power=Math.round(input.power*100)
  const gain=settled.scores[before.turn]-before.scores[before.turn]
  const other=settled.scores[1-before.turn]-before.scores[1-before.turn]
  const result=gain>0?'本杆 +'+gain+' 分':other>0?'对手 +'+other+' 分':'本杆 0 分'
  const retry=typeof onRetry==='function'
  const stamps=[...(first?[first]:[]),...pots].map(e=>
    '<i style="left:'+e.tick/duration*100+'%" class="'+(e===first?'rp-first-stamp':'rp-pot-stamp')+'"></i>').join('')
  modalBox('replay','上一杆回放',
    '<div class="rp-box">'+
      '<span class="rp-mode">'+(labels[before.mode]||'台球')+' · 第 '+(before.shots+1)+' 杆</span>'+
      '<section class="rp-movie" aria-label="击球回放">'+
        '<div class="rp-table"><canvas class="rp-felt"></canvas><canvas class="rp-lines"></canvas><canvas class="rp-live"></canvas></div>'+
        '<div class="rp-progress"><div class="rp-track">'+stamps+
          '<input type="range" min="0" max="'+duration+'" value="0" step="1" aria-label="回放进度"></div>'+
          '<span class="rp-time"><b>0.0</b> / '+time(duration)+' 秒</span></div>'+
        '<div class="rp-controls">'+
          '<button type="button" class="rp-play" aria-label="暂停">'+glyphs.pause+'</button>'+
          '<button type="button" class="rp-again" aria-label="重新播放" title="重新播放">'+glyphs.rewind+'</button>'+
          '<button type="button" class="rp-path" aria-pressed="false" title="显示白球和首碰球的轨迹">'+glyphs.trace+'轨迹</button>'+
          '<div class="rp-speeds" role="group" aria-label="播放速度">'+
            [.5,1,2].map(n=>'<button type="button" data-rate="'+n+'" aria-pressed="'+(n===1)+'">'+n+'×</button>').join('')+
          '</div>'+
        '</div>'+
      '</section>'+
      '<aside class="rp-summary" aria-label="本杆分析">'+
        '<div class="rp-person"><span>击球者</span><strong></strong></div>'+
        '<div class="rp-force"><span>力度</span><i><b style="width:'+power+'%"></b></i><strong>'+power+'%</strong><div class="rp-spin"></div></div>'+
        '<div class="rp-score"><span>'+result+'</span><strong>'+settled.scores[0]+' <i>:</i> '+settled.scores[1]+'</strong></div>'+
        '<div class="rp-event rp-first"><span>首碰</span><div></div></div>'+
        '<div class="rp-event rp-pots"><span>入袋</span><div></div></div>'+
        '<div class="rp-verdict" data-foul="'+!!settled.foul+'"><strong></strong><span></span></div>'+
        '<button type="button" class="rp-done">'+(retry?glyphs.retry+'重练上一杆':'回到球局')+'</button>'+
      '</aside>'+
    '</div>')

  const root=document.querySelector('#content .rp-box')
  const dialog=root.closest('dialog')
  const get=s=>root.querySelector(s)
  const track=get('.rp-track input'), clock=get('.rp-time b')
  const player=get('.rp-play'), again=get('.rp-again'), path=get('.rp-path')
  const renderer=newRenderer(get('.rp-felt'),get('.rp-live'))
  const layer=get('.rp-lines')
  layer.width=W;layer.height=H
  const ink=layer.getContext('2d')
  const spin=get('.rp-spin')
  const sx=input.spinX||0, sy=input.spinY||0
  const unit=Math.max(1,Math.hypot(sx,sy))
  spin.style.setProperty('--sx',50+34*sx/unit+'%')
  spin.style.setProperty('--sy',50-34*sy/unit+'%')
  spin.title='击球点'
  get('.rp-person strong').textContent=shooter||'玩家 '+(before.turn+1)
  const verdict=get('.rp-verdict')
  verdict.firstElementChild.textContent=settled.foul?'犯规':settled.winner!=null?'本局结束':settled.turn===before.turn?'连杆':'换手'
  verdict.lastElementChild.textContent=settled.message||settled.foul||'未进球'
  let at=0, rate=1, playing=false, drawingPath=false, last=0, raf=0, disposed=false
  const options={table:prefs?.table??0,cue:prefs?.cue??0,guide:prefs?.guide??true}

  function drawTrail(id,color) {
    const points=timeline.path(id,at)
    if (points.length<2) return
    ink.beginPath()
    for (const {x,y} of points) ink.lineTo(x+M,y+M)
    ink.lineWidth=2.9
    ink.strokeStyle=color
    ink.setLineDash([8,5]);ink.stroke()
  }
  function render() {
    const tick=Math.round(at)
    const rolling=tick>=cueTicks
    const kick=rolling?0:Math.max(0,(tick/cueTicks-.63)/.37)
    renderer.draw(timeline.sample(tick),options,input,rolling,kick,null,input.power,true)
    if (drawingPath) {
      ink.clearRect(0,0,W,H)
      drawTrail(0,'#f9ffffdf')
      if (first) drawTrail(first.id,'#ffda61ed')
    }
    track.value=String(tick)
    track.setAttribute('aria-valuetext',time(tick)+' 秒')
    track.style.setProperty('--progress',tick*100/duration+'%')
    clock.textContent=time(tick)
  }
  function frame(now) {
    if (disposed || !root.isConnected || !dialog.open || !playing) return
    if (last) at=Math.min(duration,at+Math.min(100,now-last)*rate*HZ/1000)
    last=now
    render()
    if (at>=duration) setPlaying(false)
    else raf=requestAnimationFrame(frame)
  }
  function setPlaying(play) {
    cancelAnimationFrame(raf)
    playing=play
    last=0
    if (play && at>=duration) at=0
    const label=play?'暂停':at>=duration?'重新播放':'播放'
    player.setAttribute('aria-label',label)
    player.title=label
    player.innerHTML=play?glyphs.pause:glyphs.play
    if (play) raf=requestAnimationFrame(frame)
  }
  function seek(tick) {
    at=Math.max(0,Math.min(tick,duration))
    setPlaying(false)
    render()
  }
  function eventChip(e,showName) {
    const name=ballName(before.mode,e.id)
    const b=document.createElement('button')
    b.type='button'
    b.className='rp-chip'
    b.title='跳到 '+time(e.tick)+' 秒 · '+name
    b.setAttribute('aria-label',b.title)
    const token=document.createElement('canvas')
    token.width=token.height=64
    token.getContext('2d').drawImage(sprite(e.id,before.mode==='snooker'),0,0,64,64)
    b.append(token)
    if (showName) b.append(name)
    b.onclick=()=>seek(e.tick)
    return b
  }
  const hitList=get('.rp-first div'), potList=get('.rp-pots div')
  hitList.append(first?eventChip(first,true):'未碰球')
  if (!pots.length) potList.textContent='未进球'
  for (const e of pots) potList.append(eventChip(e,pots.length===1))
  player.onclick=()=>setPlaying(!playing)
  again.onclick=()=>{at=0;render();setPlaying(true)}
  track.onpointerdown=()=>setPlaying(false)
  track.oninput=()=>seek(Number(track.value))
  path.onclick=()=>{
    drawingPath=!drawingPath
    path.setAttribute('aria-pressed',String(drawingPath))
    ink.clearRect(0,0,W,H)
    render()
  }
  const speeds=[...root.querySelectorAll('[data-rate]')]
  for (const b of speeds) b.onclick=()=>{
    rate=Number(b.dataset.rate)
    for (const button of speeds) button.setAttribute('aria-pressed',String(button===b))
  }
  function dispose() {
    disposed=true
    cancelAnimationFrame(raf)
    dialog.removeEventListener('close',closed)
    watcher.disconnect()
  }
  function closed() {
    if (disposed || dialog.open) return
    dispose()
    onClose?.()
  }
  // Other game events can replace the dialog contents without closing it.
  const watcher=new MutationObserver(()=>{if (!root.isConnected) dispose()})
  watcher.observe(root.parentElement,{childList:true})
  dialog.addEventListener('close',closed)
  get('.rp-done').onclick=()=>{
    if (!retry) return closeModal()
    dispose()
    closeModal()
    const retryGame=structuredClone(before)
    retryGame.geometry??=1
    onRetry(retryGame)
  }
  render()
  setPlaying(true)
}
