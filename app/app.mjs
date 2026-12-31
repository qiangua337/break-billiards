import {createGame,resolveShot,placeCue,targetLabel,targets,rulesText} from './shared/rules.mjs'
import {strike,step,radius,pockets} from './shared/physics.mjs'
import {pocketOptions} from './assets/cutshot18.mjs'
import {steady,pullPower,wheelTurn,fineTurn,degrees,tapAngle,dragAngle,minimumContact,placementAt,touchedObject} from './assets/handling.mjs'
import {updateScoreboard} from './assets/score18.mjs'
import {practiceLayouts,createPractice,showPractice} from './assets/lab19.mjs'
import {createRoomHistory} from './assets/resume19.mjs'
import {compactInvite,parseInvite} from './assets/invite19.mjs'
import {surfaces,cueSkins,newRenderer,W,H,M} from './render.mjs'
import {trace,drawCue,sprite} from './assets/pieces.mjs'
import {burst,effects} from './assets/effects.mjs'
import {showWardrobe} from './assets/wardrobe.mjs'
import {showReplay,buildReplay} from './assets/replay.mjs'
import {arenas,faces,paintFace,showArenas,applyVenue,setupLens,honours,showHonours} from './assets/club.mjs'
import {puzzles,makePuzzle,showPuzzles} from './assets/puzzles.mjs'
import * as sound from './assets/sfx.mjs'
import {toDataURL} from './assets/qr.mjs'

import {createLedger,showLedger,makeRecord} from './assets/ledger.mjs'
import {cloudSocket} from './assets/online.mjs'
const hosted=document.documentElement.hasAttribute('data-cloud')
const offlineApp=location.hostname==='appassets.androidplatform.net'
const onPhone=()=>offlineApp||document.documentElement.hasAttribute('data-handheld')
const rotated=()=>document.documentElement.dataset.rotated==='cw'
const downPosition=e=>rotated()?-e.clientX:e.clientY
const sideways=e=>rotated()?e.clientY:e.clientX
const ownerKey=k=>k
const recentRooms=hosted?createRoomHistory({keyFor:ownerKey}):null
const book=createLedger('guest')
let syncLabel='本机保存'
let savedWrites=Promise.resolve(),cloudMode=false
const recordKey=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)
let sessionKey=recordKey()


const $=s=>document.querySelector(s)
const live=$('#live'), dialog=$('#dialog'), body=$('#content'), ramp=$('#strength')
const shoot=$('#shoot'),wheel=$('#wheel')
let pull=null,rolling=null,manual=false,rodSkin=-1,forecast=0,quickStroke=false,rollY=0
const renderer=newRenderer($('#table'),live)
const lens=setupLens($('#loupe'),$('#table'))
const icon=k=>'<svg class="i" aria-hidden="true"><use href="#'+k+'"/></svg>'
const modes={eight:'中式八球',nine:'美式九球',snooker:'六红斯诺克',practice:'自由练习'}
const clamp=(n,min,max)=>Math.min(max,Math.max(min,n))
const prefs={table:0,cue:0,silent:false,guide:true,name:'',mode:'eight',difficulty:'normal',portrait:0,effect:1,hand:'left',sensitivity:1,chat:true,aiBest:1,roomBest:1,quick:85,venue:1,trails:true,lens:true,follow:true}
try{Object.assign(prefs,JSON.parse(localStorage.getItem(ownerKey('break-settings-1'))||'{}'))}catch{}
if(!Object.hasOwn(modes,prefs.mode)||prefs.mode==='practice')prefs.mode='eight'
if(!effects[prefs.effect])prefs.effect=1
if(!surfaces[prefs.table])prefs.table=0
if(!cueSkins[prefs.cue])prefs.cue=0
if(!faces[prefs.portrait])prefs.portrait=0
if(!arenas[prefs.venue])prefs.venue=1
function save(){
  try{localStorage.setItem(ownerKey('break-settings-1'),JSON.stringify(prefs))}catch{}
  syncLook()
}
let g=createGame(prefs.mode),aim,shot=null,kicking=0,pending=false,drag=null,placement=null
let frame=0,origin=0,aimAt=0,aimTimer=0,remoteTarget=null,prevFrame=0
let socket=null,room=null,auth=null,connection='idle',latency=0,peerLatency=0,timer,retry=0,waitingShare=false
let savedGame=null,modal='',noticeTime,toastTime,seenResult='',localRound=1,localWins=[0,0]
const tiers={easy:'简单',normal:'普通',hard:'困难'}
const choices=['eight','nine','snooker']
const homeScreen=()=>document.body.classList.contains('atHome')
let botEnabled=false,thinking=0,planTimer=0,cpu=null
let lastShot=null,lastMine=null,inFlight=null,tipPlan=null,localBest=1,coached=false,pocketMenu=null
let reactionTimer=0,lastReaction=-2000
const slotKey=ownerKey('break-saved-v12')
const puzzleKey=ownerKey('break-puzzle-saved'),starsKey=ownerKey('break-puzzle-stars')
let puzzle=null,questDifficulty='normal',grade=0,comboTime,lookTimer,handZoom
let drill=null,drillBalls=[],practiceHistory=[]
const progress={}
try{
  const prev=JSON.parse(localStorage.getItem(starsKey)||'{}')
  for(const p of puzzles)progress[p.id]=clamp(Math.round(prev[p.id])||0,0,3)
}catch{}
const starCount=()=>Object.values(progress).reduce((n,s)=>n+s,0)
const aiLevel=()=>puzzle?questDifficulty:prefs.difficulty
const attempts=()=>puzzle?g.stats.reduce((sum,v)=>sum+v.attempts,0):g.shots
const localLook=()=>({table:prefs.table,cue:prefs.cue,effect:prefs.effect,portrait:prefs.portrait,venue:prefs.venue})
function lookAt(i){
  if(room&&i!==auth?.seat)return room.players[i]?.look
  if(botEnabled&&i===1)return null
  return prefs
}
function viewOptions(){
  if(!room)return prefs
  const host=room.players[0]?.look,shooter=lookAt(g.turn)
  return {...prefs,table:prefs.follow&&surfaces[host?.table]?host.table:prefs.table,
    cue:cueSkins[shooter?.cue]?shooter.cue:prefs.cue,
    effect:prefs.effect&&effects[shooter?.effect]?shooter.effect:prefs.effect}
}
function syncLook(){
  if(!room||!auth||connection!=='ready')return
  const item=room.players[auth.seat],look=localLook()
  if(!item||Object.keys(look).every(k=>look[k]===item.look?.[k]))return
  item.look=look;clearTimeout(lookTimer)
  lookTimer=setTimeout(()=>{if(room&&auth)send({type:'look',look:localLook()})},190)
}
function syncVenue(){
  const host=room?.players[0]?.look
  const scene=room&&prefs.follow&&auth?.seat===1&&arenas[host?.venue]?host.venue:prefs.venue
  applyVenue(scene)
  $('#venue span').textContent=arenas[prefs.venue][0]
}
function changeVenue(){
  showArenas({prefs,save,modalBox,closeModal,apply:syncVenue})
}
const cloneData=o=>structuredClone(o)
const seriesNames={1:'一局定胜',3:'三局两胜',5:'五局三胜'}
const seriesName=n=>seriesNames[n]||'自由赛'
const seriesLength=()=>room?room.bestOf:localBest
const seriesWins=()=>room?room.wins:localWins
const seriesOver=()=>room?room.matchWinner!=null:Math.max(...localWins)>Math.floor(localBest/2)
const gameNo=()=>room?room.matchRound||room.round:localRound
const barSide=()=>!onPhone()&&prefs.hand==='right'?'右':'左'
const matches={won:0,total:0,list:[]}

const linkCode=new URLSearchParams(location.search).get('room')
let invited=/^\d{6}$/.test(linkCode||'')
const pairKey=value=>typeof value==='string'&&/^[a-f0-9]{32}$/.test(value)
const inKey=hosted&&invited?new URLSearchParams(location.hash.slice(1)).get('pair'):null
const enterFriends=hosted&&new URLSearchParams(location.search).get('friends')==='1'
let pairMode=false,pairInvite='',pairFeed=''
const cloudURL=typeof __MOBILE_ROOT__==='string'?__MOBILE_ROOT__:location.origin
function inviteParts(value){
  return parseInvite(value,[cloudURL,...(hosted?[location.origin]:[])])
}
function androidCloudGo(dest){
  location.assign('https://appassets.androidplatform.net/open-cloud'+dest)
}
function lastRoom(){
  const recent=recentRooms?.list()[0]
  if(recent)return recentRooms.resume(recent.code)
  try{
    const prev=JSON.parse(localStorage.getItem(ownerKey('break-last-seat')))
    if(prev?.token&&/^\d{6}$/.test(prev.code)&&Date.now()-prev.seen<86400000&&(!hosted||prev.pair))return prev
  }catch{}
  return null
}
function forgetLink(){
  if(invited||enterFriends){history.replaceState(null,'',location.pathname);invited=false}
}
const portable=location.protocol==='file:'
const isQuick=portable||location.hostname.endsWith('.trycloudflare.com')||location.hostname.endsWith('.lhr.life')
const isHost=!hosted&&['localhost','127.0.0.1','[::1]'].includes(location.hostname)
const remoteInvite=/^(https:\/\/[a-z0-9-]{3,63}\.(?:trycloudflare\.com|(?:app\.)?lhr\.life))\/?\?room=(\d{6})$/i
let remoteHost=''
let lan=[]
if(isHost)fetch('/api/lan').then(r=>r.json()).then(data=>{lan=data.urls||[];if(modal==='room')lobby()}).catch(()=>{})
const player=i=>room?(room.players[i]?.name||'等待加入'):i?'AI · '+tiers[aiLevel()]:prefs.name||'我'
const isReady=()=>!room||(connection==='ready'&&room.players.every(p=>p?.online))
const moving=()=>!!(shot||room?.busy||pending||kicking)
const myTurn=()=>room?auth?.seat===g.turn:!botEnabled||g.turn===0
const canAct=()=>!homeScreen()&&g.winner===null&&myTurn()&&isReady()&&!moving()&&!(auth&&!room)
function initialAim(){
  pocketMenu=null
  lens.clear();clearTimeout(comboTime);$('#runToast').hidden=true
  aim={angle:g.mode==='snooker'?-.008:0,power:prefs.quick/100,spinX:0,spinY:0}
  remoteTarget=pull=rolling=null;manual=false;forecast=0
  lastShot=lastMine=inFlight=tipPlan=null;coached=false
  $('#cueAdvice').hidden=$('#coachMap').hidden=$('#reaction').hidden=true
  $('#coach').setAttribute('aria-pressed','false')
}
function stashLocal(){
  if(drill||!botEnabled||room||shot||kicking||!aim||homeScreen())return
  try{
    const slot=puzzle?puzzleKey:slotKey
    if(g.winner!==null&&seriesOver()){localStorage.removeItem(slot);return}
    const safeAim=pull?{...aim,power:pull.previous}:aim
    localStorage.setItem(slot,JSON.stringify({sessionKey,g,aim:safeAim,localRound,localWins,localBest,lastShot,lastMine,coached,manual,difficulty:aiLevel(),puzzleId:puzzle?.id}))
  }catch{}
}
function defaultAngle(){
  const cue=g.balls[0],valid=targets(g)
  const choices=g.balls.filter(b=>!b.pocketed&&valid.includes(b.id))
  choices.sort((a,b)=>Math.hypot(a.x-cue.x,a.y-cue.y)-Math.hypot(b.x-cue.x,b.y-cue.y))
  const angles=choices.map(b=>Math.atan2(b.y-cue.y,b.x-cue.x))
  const legal=a=>valid.includes(trace(g,a).obj?.id)
  const centre=angles.find(legal)
  if(centre!=null)return centre
  // A blocked centre can still leave an edge playable. Only choose this on
  // handover, never during a player's aim.
  const width=2*radius(g.mode,g.geometry)
  for(const f of [.35,.65,.82,.96])for(let i=0;i<choices.length;i++){
    const b=choices[i],d=Math.hypot(b.x-cue.x,b.y-cue.y)
    const offset=Math.asin(Math.min(.999,f*width/d))
    for(const a of [angles[i]-offset,angles[i]+offset])if(legal(a))return a
  }
  return angles[0]??0
}
function spinName(){
  let y=aim.spinY>.18?'高杆':aim.spinY<-.18?'低杆':''
  let x=aim.spinX>.18?'右塞':aim.spinX<-.18?'左塞':''
  return (y+x)||'中杆'
}
function positionPower(){
  if(kicking||shot||pull||manual||!myTurn())return aim.power
  return 0
}
function drawPower(){
  const p=Math.round(positionPower()*100)
  const soft=!!pull&&p>=5&&p<pull.minimum
  const value=$('#value')
  if(value.textContent!==p+'%')value.textContent=p+'%'
  shoot.style.setProperty('--amount',p+'%')
  shoot.style.setProperty('--force',p>=92?'#ff794d':p>=68?'#ffd76e':'#50efc4')
  shoot.classList.toggle('pulling',!!pull)
  shoot.classList.toggle('tooSoft',soft)
  shoot.classList.toggle('guided',!!tipPlan&&!shot&&!kicking)
  shoot.classList.toggle('onTarget',!!tipPlan&&!!pull&&Math.abs(p-100*tipPlan.power)<=1)
  if(tipPlan)shoot.style.setProperty('--goal',Math.round(100*tipPlan.power)+'%')
  const label=g.winner!==null?'查看结算':moving()?'出杆中':!isReady()?'等待中':!myTurn()?'对方回合':pull?(soft?'力度不足':p>=5?'松手击球':'松手取消'):'下拉击球'
  if($('#pullText').textContent!==label)$('#pullText').textContent=label
  shoot.classList.toggle('cancelPull',!!pull?.cancelled)
  const rod=viewOptions().cue
  if(rodSkin!==rod){
    rodSkin=rod
    const stick=$('#stick')
    stick.width=72;stick.height=1248
    const pen=stick.getContext('2d')
    pen.translate(36,12);pen.scale(3,3);pen.rotate(-Math.PI/2)
    drawCue(pen,cueSkins[rodSkin])
  }
  for(const i of document.querySelectorAll('.whiteball i')){
    i.style.left=50+aim.spinX*39+'%';i.style.top=50-aim.spinY*39+'%'
  }
  $('#spin').title='击球点 · '+spinName()
}
function ballIcon(id){
  const ball=document.createElement('canvas')
  ball.width=ball.height=64
  ball.getContext('2d').drawImage(sprite(id,g.mode==='snooker'),-6,-6,76,76)
  return ball
}
function sinks(){
  const ids=g.balls.filter(b=>b.pocketed&&b.id&&(!drill||drillBalls.includes(b.id))).map(b=>b.id)
  const channel=$('#returns')
  const live=new Set(ids.map(String))
  for(const item of [...channel.children])if(!live.has(item.dataset.ball))item.remove()
  for(const id of ids){
    if(channel.querySelector('[data-ball="'+id+'"]'))continue
    const item=ballIcon(id);item.dataset.ball=id;channel.append(item)
  }
  const eight=g.mode==='eight'
  for(let i=0;i<2;i++){
    const rack=$('#p'+i+' .slots')
    rack.hidden=!eight
    if(!eight)continue
    const group=g.groups[i]
    const groupIds=group?ids.filter(id=>group==='solid'?id<8:id>8):[]
    const key=groupIds.join(',')+'|'+group
    if(rack.dataset.balls===key)continue
    rack.dataset.balls=key;rack.replaceChildren()
    for(let n=0;n<7;n++)rack.append(groupIds[n]?ballIcon(groupIds[n]):document.createElement('i'))
  }
}
function notice(msg,warning=false,ms=2200){
  clearTimeout(noticeTime)
  const n=$('#notice');n.textContent=msg;n.hidden=!msg;n.classList.toggle('warn',warning)
  if(ms)noticeTime=setTimeout(()=>{n.hidden=true},ms)
}
function toast(msg){
  clearTimeout(toastTime)
  const box=$('#toast');box.textContent=msg;box.hidden=false
  toastTime=setTimeout(()=>{box.hidden=true},2600)
}
function status(i){
  if(drill&&g.winner===0)return '已清台'
  if(room?.away?.[i]&&i!==auth?.seat)return '暂离球桌'
  if(room&&i===auth?.seat&&connection==='retrying')return '正在重连'
  if(room&&!room.players[i])return '等待好友'
  if(room&&!room.players[i]?.online)return '已离线'
  if(g.winner!==null)return g.winner===i?'本局获胜':'本局结束'
  if(i===g.turn){
    if(!isReady())return '等待开局'
    if(moving())return '击球中'
    if(botEnabled&&i===1)return '正在瞄准'
    if(g.mode==='practice')return '自由摆球'
    if(g.ballInHand)return g.mode==='snooker'?'D 区手中球':'自由球'
    if(!g.shots)return '准备开球'
    if(g.mode==='snooker'||g.mode==='nine')return targetLabel(g)
    return g.groups[i]?targetLabel(g)+' · 击球':'请击球'
  }
  if(g.mode==='eight'&&g.groups[i])return g.groups[i]==='solid'?'全色球':'花色球'
  if(g.mode==='snooker')return '单杆最高 '+g.bestBreak[i]
  return '等待击球'
}
function updateTip(){
  let text=''
  if(auth&&connection!=='ready')text='连接已中断，正在重连…'
  else if(room?.rematch.some(Boolean))text=room.rematch[auth.seat]?'已申请重新开局，等待对方确认':'对方希望重新开局，点击「同意重开」确认'
  else if(room&&!room.players[1])text='点击「房间」分享邀请链接，好友加入后自动开局'
  else if(!isReady()){
    const other=room?.players.find(p=>p&&!p.online)
    const left=Math.max(0,Math.ceil((other?.resumeUntil-Date.now())/1000))
    text='好友已离线，等待重新连接'+(left?' · 保留座位 '+Math.floor(left/60)+'分'+left%60+'秒':'')
  }
  else if(g.winner!==null)text=g.message
  else if(moving())text=pending?'等待球桌同步…':'球在滚动，停稳后自动计分'
  else if(!myTurn())text='轮到 '+player(g.turn)+' 击球'+(g.mode==='eight'?'':'  ·  '+targetLabel(g))
  else if(pull)text=pull.cancelled?'松手取消  ·  滑回球杆继续蓄力':'松开出杆  ·  拉回起点取消'
  else if(tipPlan)text='参考力度 '+Math.round(100*tipPlan.power)+'%  ·  自己拉杆或按空格试打'
  else if(g.ballInHand)text=(g.mode==='snooker'?'拖动白球到 D 区内':'可拖动白球重新摆放')+'  ·  拖动桌面瞄准  ·  '+targetLabel(g)
  else if(puzzle)text=puzzle.title+'  ·  目标 '+targetLabel(g)+'  ·  '+(coached?'已使用辅助':'争取三星')
  else if(g.mode==='snooker')text='目标 '+targetLabel(g)+'  ·  当前单杆 '+g.breakScore+' 分  ·  拖动桌面瞄准'
  else if(g.mode==='nine')text=targetLabel(g)+'  ·  先合法打进 9 号球获胜'
  if(text)$('#tip').textContent=text
  else $('#tip').innerHTML=matchMedia('(pointer: coarse),(max-aspect-ratio: 9/10)').matches
    ?'拖动瞄准<i></i>滚轮微调<i></i>'+barSide()+'侧下拉，松手击球'
    :icon('mouse')+'拖动球桌瞄准<i></i>'+icon('target')+'滚轮微调<i></i>'+icon('down')+barSide()+'侧下拉，松手击球'
}
function refresh(){
  syncVenue()
  document.body.classList.toggle('practicing',!!drill)
  document.body.classList.toggle('reversed',barSide()==='右')
  $('#modeName').textContent=drill?drill.name:modes[g.mode]
  $('#audio use').setAttribute('href',prefs.silent?'#mute':'#sound')
  $('#audio').title=prefs.silent?'开启音效':'关闭音效'
  const online=!!room
  const multi=$('#multi span')
  multi.textContent=online?'房间 '+room.code:'好友联机'
  const session=$('#session')
  session.classList.toggle('online',online)
  session.innerHTML=online?icon('signal')+'<span></span>':icon('play')+'<span>'+(puzzle?'残局 '+(puzzles.indexOf(puzzle)+1)+'/9':'单机 AI')+'</span>'
  session.title=online?'房间详情':'选择玩法'
  updateNetwork()
  const p=g.mode==='practice'
  if(drill){session.title='选择练球项目';session.querySelector('span').textContent='换球位'}
  $('#p1 .portrait').classList.toggle('bot',botEnabled)
  $('#quest').hidden=!puzzle||attempts()>0||moving()||!!tipPlan||g.winner!=null
  if(puzzle)$('#quest').textContent=puzzle.goal+(prefs.guide&&puzzle.id==='eight-1'?'长按黑八可选袋练习。':'')
  for(let i=0;i<2;i++){
    const tile=$('#p'+i)
    paintFace(tile.querySelector('.portrait'),lookAt(i)?.portrait)
    tile.classList.toggle('active',!p||!i?g.winner!==null?g.winner===i:g.turn===i:false)
    const nick=tile.querySelector('strong')
    nick.textContent=p?(i?'出杆次数':'进球数'):player(i)+(online&&i===auth?.seat?' (我)':'')
    nick.title=nick.textContent
    tile.querySelector('.score').textContent=p&&i?g.shots:g.scores[i]
    tile.querySelector('.details').textContent=p&&i?'共 '+drillBalls.length+' 颗球':status(i)
    tile.classList.toggle('away19',!!online&&room.away?.[i]===true&&i!==auth?.seat)
  }
  $('.versus span').textContent=p?'/':'VS'
  $('#p1 .portrait').hidden=p
  const able=canAct()
  $('#lastShot').disabled=!(lastShot||lastMine)||moving()
  $('#coach').hidden=online
  $('#coach').disabled=!able
  $('#talk').hidden=!online
  $('#talk').disabled=!isReady()
  $('#seriesStatus').textContent=seriesLength()>1?seriesWins().join(' ∶ '):''
  $('#matchLine').textContent=(seriesLength()>1?seriesName(seriesLength())+' · 第 '+gameNo()+' 局　':'')+'第 '+(attempts()+(g.winner===null?1:0))+' 杆'
  $('#scoreboard').classList.toggle('multiple',seriesLength()>1)
  if(!able){pull=rolling=null}
  $('#fineLeft').disabled=$('#fineRight').disabled=!able
  $('#spin').disabled=!able
  wheel.classList.toggle('locked',!able)
  $('#reset').disabled=online&&(moving()||!isReady())
  $('#reset span').textContent=online&&room.rematch[1-auth.seat]?'同意重开':online&&room.rematch[auth.seat]?'取消申请':'重新开局'
  $('#shoot').disabled=!able&&g.winner===null
  live.style.cursor=able?'crosshair':'default'
  updateTip();drawPower();sinks()
  updateScoreboard(g,{seat:auth?.seat??0,ready:isReady(),moving:moving(),online:!!room})
  if(room?.away?.[1-auth.seat]){
    const side=$('#p'+(1-auth.seat))
    side.querySelector('.details').textContent='暂离球桌'
    side.querySelector('.s18-turn').hidden=true
  }
  if(drill){
    $('#reset').disabled=moving()
    $('#reset span').textContent=lastShot?'重打':'重置'
    $('#reset').title=lastShot?'重打上一杆':'恢复初始球位'
    $('#coach').title='查看练球提示'
  }else{
    $('#coach').title='AI 走位提示'
    $('#reset').title='重新开局'
  }
  queue();scheduleAI()
}
function startLocal(mode,again=false,restart=false){
  if(!choices.includes(mode))return
  drill=null;practiceHistory=[]
  if(!again)archiveIncomplete(slotKey)
  sessionKey=recordKey()
  puzzle=null
  stopAI();botEnabled=true;revealTable()
  const same=mode===g.mode
  g=createGame(mode)
  if(restart)g.turn=(localRound-1)%2
  else if(!same||!again||seriesOver()){localWins=[0,0];localRound=1;localBest=prefs.aiBest}
  else if(mode!=='practice')g.turn=localRound++%2
  prefs.mode=mode;save()
  seenResult='';initialAim();shot=null;kicking=0;pending=false;drag=placement=null
  closeModal();notice('');refresh();stashLocal()
  if(onPhone()&&myTurn()&&!prefs.seenTouch18){
    notice('左手拉杆时，右手仍可微调角度',false,3200)
    prefs.seenTouch18=true;save()
  }
}
function finished(){
  if(inFlight&&g.shots===inFlight.before.shots+1){
    lastShot={...inFlight,after:cloneData(g)}
    if(botEnabled&&lastShot.before.turn===0)lastMine=lastShot
  }
  inFlight=null
  pending=false;shot=null;kicking=0;placement=drag=remoteTarget=null
  manual=false;forecast=0;aim.power=myTurn() ? prefs.quick/100 : 0
  aim.spinX=aim.spinY=0;aim.angle=defaultAngle()
  if(drill){
    if(lastShot){practiceHistory.push(lastShot);if(practiceHistory.length>24)practiceHistory.shift()}
    refresh()
    if(g.winner!==null){sound.play('win');practiceResult()}
    else notice(g.message+' · 还剩 '+(drillBalls.length-g.scores[0])+' 颗',false,1450)
    return
  }
  if(g.winner!==null){
    if(!room)localWins[g.winner]++
    const id=(room?.round||localRound)+'/'+g.shots
    if(id!==seenResult){
      seenResult=id
      if(puzzle)completePuzzle();recordMatch()
      if(g.winner===(room?auth.seat:0))sound.play('win')
      result()
    }
  }else{
    let line=g.message
    if(room&&g.foul)line=line.replace('对手',player(g.turn)+' ')
    notice(line,g.foul!=='')
    if(!g.foul&&g.stats?.[g.turn]?.run>=2){
      const run=$('#runToast')
      run.textContent=g.mode==='snooker'?'单杆 '+g.breakScore+' 分':g.stats[g.turn].run+' 杆连进'
      run.hidden=false;clearTimeout(comboTime);comboTime=setTimeout(()=>run.hidden=true,1750)
    }
    if(canAct())sendAim()
  }
  refresh();stashLocal()
}
function beginShot(input,elapsed=0){
  clearAdvice()
  lens.clear();$('#runToast').hidden=true
  inFlight={before:cloneData(g),input:{angle:input.angle,power:input.power,spinX:input.spinX||0,spinY:input.spinY||0},shooter:player(g.turn)}
  pending=false;kicking=0;drag=placement=remoteTarget=null
  aim={angle:input.angle,power:input.power,spinX:input.spinX,spinY:input.spinY}
  shot=strike(g.balls,aim,g.mode,g.geometry)
  shot.playbackRate=room?clamp(input.playbackRate||1,1,1.5):botEnabled&&g.turn===1&&prefs.fastAI!==false?1.42:1
  if(!elapsed)sound.play('cue',aim.power*1900)
  origin=performance.now()-elapsed/shot.playbackRate
  notice('');refresh()
}
function hit(fromPull=false){
  if(g.winner!==null)return result()
  if(!canAct()||dialog.open)return
  if(placement||pull||rolling||aim.power<.05)return
  quickStroke=fromPull
  notice('');drag=null;kicking=performance.now()||1;refresh()
}
function queue(){if(!frame&&!homeScreen())frame=requestAnimationFrame(paint)}
function paint(now){
  frame=0
  if(homeScreen())return
  let kick=0
  if(remoteTarget){
    const diff=Math.atan2(Math.sin(remoteTarget.angle-aim.angle),Math.cos(remoteTarget.angle-aim.angle))
    const factor=1-Math.exp(-Math.min(100,now-prevFrame)/35)
    aim.angle+=diff*factor
    if(Math.abs(diff)<.001){aim.angle=remoteTarget.angle;remoteTarget=null}
  }
  prevFrame=now
  if(kicking){
    kick=clamp((now-kicking)/(quickStroke?57:142),0,1)
    if(kick>=1){
      kicking=kick=0
      if(room){
        if(canAct()&&send({type:'shot',...aim,seq:room.seq})){
          forecast=room.seq+1
          beginShot(aim)
        }else refresh()
      }else beginShot(aim)
    }
  }
  if(shot&&!shot.done){
    const target=Math.floor((now-origin)*.12*(shot.playbackRate||1))
    while(shot&&shot.tick<target){
      const ended=step(g.balls,shot,g.mode)
      if(shot.events.length&&target-shot.tick<=8)renderer.events(shot.events,g,prefs)
      for(const ev of shot.events)if(ev.type==='pocket'){
        sinks()
        const fx=viewOptions().effect
        if(ev.id&&fx&&target-shot.tick<16)burst($('.stage'),(M+ev.pocketX)/W*100,(M+ev.pocketY)/H*100,fx,90,ev.speed)
      }
      if(target-shot.tick<=8)for(const event of shot.events)sound.play(event.type,event.speed,event.x,!g.shots&&event.type==='hit'&&event.other===shot.firstHit&&!event.id)
      if(ended){
        if(!room){resolveShot(g,shot);finished()}
        break
      }
    }
  }
  const options=viewOptions()
  if(pull&&pull.angle!==aim.angle){
    pull.angle=aim.angle
    const minimum=prefs.guide?minimumContact(g,aim.angle):0
    if(minimum!==pull.minimum){
      pull.minimum=minimum
      shoot.style.setProperty('--contact',minimum+'%')
      drawPower()
    }
  }
  if(onPhone()){
    const label=degrees(aim.angle)
    if($('#degrees').textContent!==label)$('#degrees').textContent=label
  }
  const bad=renderer.draw(g,options,aim,!!(shot||pending||room?.busy),kick,placement,positionPower(),quickStroke,!!pocketMenu)
  lens.draw(g,aim,options,canAct()&&(!pull||rolling||finePress)&&!placement&&!dialog.open,positionPower(),!!(drag?.zoom||rolling||finePress))
  $('#foul').hidden=!bad||!canAct()
  if(kicking||shot&&!shot.done||remoteTarget)queue()
}
function sendAim(){
  if(!room||cloudMode||!canAct())return
  clearTimeout(aimTimer)
  const elapsed=performance.now()-aimAt
  if(elapsed<46){aimTimer=setTimeout(sendAim,48-elapsed);return}
  aimAt=performance.now();send({type:'aim',...aim,power:positionPower()})
}
function setPower(value){clearAdvice();manual=true;aim.power=clamp(Math.round(value),5,100)/100;drawPower();queue();sendAim()}
let finePress=null
function stopAdjustment(){
  finePress?.stop()
  rolling=null
  wheel.classList.remove('adjusting')
}
function cancelGesture(){
  clearPocketMenu()
  clearTimeout(handZoom);lens.clear()
  placement=drag=null
  stopAdjustment()
  if(!pull)return
  aim.power=pull.previous;manual=pull.manual;pull=null
  drawPower();updateTip();queue();sendAim()
}
function pullTo(e){
  if(!pull||pull.id!==e.pointerId)return
  if(!canAct()||dialog.open)return cancelGesture()
  const prior=pull.cancelled
  const n=pullPower(pull,downPosition(e)-pull.y,sideways(e)-pull.x,e.type==='pointerup')
  if(prior!==pull.cancelled)updateTip()
  else if(aim.power===n/100)return
  aim.power=n/100;drawPower();queue();sendAim()
}
shoot.onpointerdown=e=>{
  if(!canAct()||drag||pull||e.button!==0||dialog.open)return
  if((rolling||finePress)&&e.pointerType!=='touch')return
  clearPocketMenu()
  e.preventDefault()
  const rect=ramp.getBoundingClientRect()
  const travel=rotated()?rect.width:rect.height
  const touch=onPhone()||e.pointerType==='touch'
  // A full stroke should fit below the thumb even from mid-rail. It must
  // never depend on which part of the cue was touched.
  const span=touch?clamp(travel*.61,81,202):travel
  const minimum=prefs.guide?minimumContact(g,aim.angle):0
  shoot.style.setProperty('--contact',minimum+'%')
  pull={id:e.pointerId,y:downPosition(e),x:sideways(e),span,previous:aim.power,manual,touch,
    minimum,angle:aim.angle,cancelled:false,margin:touch?clamp(travel*.37,62,106):Infinity}
  shoot.setPointerCapture(e.pointerId)
  manual=false;aim.power=0;notice('');drawPower();updateTip();queue();sendAim()
}
shoot.onpointermove=pullTo
shoot.onpointerup=e=>{
  if(!pull||e.pointerId!==pull.id)return
  pullTo(e)
  if(!pull)return
  if(aim.power<.05){
    if(Math.abs(downPosition(e)-pull.y)<4)notice('按住'+barSide()+'侧球杆下拉，松手出杆',false,1400)
    return cancelGesture()
  }
  stopAdjustment();pull=null;hit(true)
}
shoot.onlostpointercapture=shoot.onpointercancel=e=>{if(pull?.id===e.pointerId)cancelGesture()}
shoot.oncontextmenu=wheel.oncontextmenu=e=>e.preventDefault()
function turnWheel(d,angle){
  clearAdvice()
  $('#quest').hidden=true
  if(prefs.lens)lens.show()
  rollY=(rollY+d)%40
  wheel.style.setProperty('--roll',rollY+'px')
  aim.angle=angle;queue();sendAim()
}
wheel.onpointerdown=e=>{
  if(!canAct()||drag||finePress||rolling||dialog.open||e.button!==0)return
  if(pull&&(!pull.touch||e.pointerType!=='touch'||pull.id===e.pointerId))return
  e.preventDefault()
  rolling={id:e.pointerId,y:downPosition(e),base:aim.angle,value:0}
  wheel.classList.add('adjusting')
  wheel.setPointerCapture(e.pointerId)
  if(prefs.lens){lens.show();queue()}
}
wheel.onpointermove=e=>{
  if(rolling?.id!==e.pointerId||!canAct())return
  const old=rolling.value
  const dy=downPosition(e)-rolling.y
  if(onPhone()&&rolling.at&&dy&&performance.now()-rolling.at>55&&Math.abs(dy-old)<=3.5)return
  const adjusted=steady(rolling,dy,onPhone()?3.5:0)
  if(adjusted!==old){
    rolling.at=performance.now()
    turnWheel(adjusted-old,rolling.base+wheelTurn(adjusted,prefs.sensitivity))
  }
}
wheel.onpointercancel=wheel.onlostpointercapture=wheel.onpointerup=e=>{
  if(rolling?.id!==e.pointerId)return
  wheel.classList.remove('adjusting');rolling=null
  queue()
}
wheel.onwheel=e=>{
  if(canAct()&&!pull&&!drag&&!rolling){
    e.preventDefault()
    const dir=Math.sign(e.deltaY)
    turnWheel(dir*5,aim.angle+dir*fineTurn(0,prefs.sensitivity))
  }
}
window.addEventListener('blur',cancelGesture)
window.addEventListener('resize',cancelGesture)
document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelGesture()})
for(const [dir,btn] of [[-1,$('#fineLeft')],[1,$('#fineRight')]]){
  let later=0,pointerId=null
  const stop=()=>{clearTimeout(later);pointerId=null;btn.classList.remove('held');if(finePress?.stop===stop){finePress=null;queue()}}
  const tick=count=>{
    if(!canAct()||drag||rolling||dialog.open||document.hidden)return false
    clearAdvice()
    if(prefs.lens)lens.show()
    aim.angle+=dir*fineTurn(count,prefs.sensitivity)
    queue();sendAim();return true
  }
  btn.onpointerdown=e=>{
    if(pull&&(!pull.touch||e.pointerType!=='touch'||pull.id===e.pointerId))return
    if(e.button!==0||finePress||pointerId!=null||!tick(0))return
    e.preventDefault()
    btn.setPointerCapture(e.pointerId)
    pointerId=e.pointerId
    finePress={stop}
    btn.classList.add('held')
    let count=1
    later=setTimeout(function repeat(){
      if(pointerId==null||!tick(count++))return stop()
      later=setTimeout(repeat,47)
    },300)
  }
  btn.onpointercancel=btn.onlostpointercapture=btn.onpointerup=e=>{if(pointerId===e.pointerId)stop()}
  window.addEventListener('blur',stop)
  btn.onclick=e=>{if(!e.detail&&!e.pointerType)tick(0)}
}
function pointer(e){
  if(!drag||drag.id!==e.pointerId||!canAct())return
  const {x,y}=renderer.point(e)
  const dx=(x-drag.x)*drag.px,dy=(y-drag.y)*drag.px
  const dist=Math.hypot(dx,dy)
  const b=g.balls[0]
  if(!drag.touch&&dist>=6)drag.moved=true
  if(drag.touch&&!drag.moved){
    if(dist<8){
      if(e.type==='pointerup'&&!drag.place&&!drag.zoom){
        aim.angle=tapAngle(g,drag.base,drag.x,drag.y,drag.px)
        sendAim();queue()
      }
      return
    }
    drag.moved=true
  }
  if(drag.place){
    // Keep the white ball at its original offset from the finger.
    const u=drag.touch?b.x+x-drag.x:x,v=drag.touch?b.y+y-drag.y:y
    placement=placementAt(g,u,v,drag.px,drag.touch)
  }else if(drag.touch){
    // A short tap points directly. A swipe always turns from the old aim,
    // even when the next finger starts on a different part of the table.
    // Once the finger rests, preserve the aim through the tiny shifts made
    // by lifting the finger. Track the accumulated travel for the next move.
    if(drag.at && (e.type==='pointerup'||performance.now()-drag.at>35) &&
       Math.hypot(dx-drag.cx,dy-drag.cy)<3.1)return
    aim.angle=dragAngle(drag,dx,dy)
    drag.cx=dx;drag.cy=dy;drag.at=performance.now()
    if(drag.zoom&&prefs.lens)lens.show()
    sendAim()
  }else if(Math.hypot(x-b.x,y-b.y)>5){
    aim.angle=Math.atan2(y-b.y,x-b.x);sendAim()
    if(drag.zoom&&prefs.lens)lens.show()
  }
  queue()
}
live.addEventListener('pointerdown',e=>{
  if(!canAct()||drag||pull||rolling||finePress||e.button!==0||dialog.open)return
  const {x,y}=renderer.point(e),b=g.balls[0],touch=onPhone()||e.pointerType==='touch'
  const px=Math.max(1,live.clientWidth)/W
  if(pocketMenu){
    const pick=pocketMenu.options.find(({index})=>Math.hypot(pockets[index].x-x,pockets[index].y-y)*px<=Math.max(23,35*px))
    if(pick){
      e.preventDefault()
      selectPocket(pick)
      return
    }
  }
  clearAdvice()
  $('#quest').hidden=true
  e.preventDefault();live.setPointerCapture(e.pointerId)
  const dist=Math.hypot(x-b.x,y-b.y)
  const bearing=dist*px<19?aim.angle:Math.atan2(y-b.y,x-b.x)
  const nearObject=touch&&touchedObject(g,x,y,px,true)
  drag={id:e.pointerId,touch,place:g.ballInHand&&!nearObject&&dist<(touch?Math.max(22,17/px):20),
    x,y,px,base:aim.angle,tx:-Math.sin(bearing),ty:Math.cos(bearing),
    scale:clamp(600/(px*W),.72,1.18),moved:false,cx:0,cy:0}
  clearTimeout(handZoom)
  const practiceTarget=botEnabled&&!room&&prefs.guide&&(drill||g.shots>0)&&touchedObject(g,x,y,px)
  if((prefs.lens||practiceTarget)&&!drag.place)handZoom=setTimeout(()=>{
    if(drag?.id!==e.pointerId||!canAct())return
    if(practiceTarget&&!drag.moved){
      const paths=pocketOptions(g,practiceTarget.id)
      if(paths.length){
        drag=null
        showPocketMenu(practiceTarget,paths)
        return
      }
      notice(targets(g).includes(practiceTarget.id)?'没有稳妥的直线袋口，试试借库或防守':'请先选择本回合的目标球',false,1800)
    }
    if(prefs.lens){drag.zoom=true;lens.show();queue()}
  },practiceTarget?420:340)
  if(!touch)pointer(e)
})
live.addEventListener('pointermove',pointer)
live.addEventListener('pointerup',e=>{
  if(!drag||drag.id!==e.pointerId)return
  clearTimeout(handZoom)
  pointer(e)
  if(placement&&canAct()){
    if(!placement.ok)notice(g.mode==='snooker'?'请在半圆形 D 区内摆球':'此处无法放置白球',true)
    else if(room){pending=send({type:'place',seq:room.seq,x:placement.x,y:placement.y});refresh()}
    else {placeCue(g,placement.x,placement.y);aim.angle=defaultAngle();refresh();stashLocal()}
  }
  drag=placement=null;queue()
})
live.onlostpointercapture=live.onpointercancel=e=>{
  if(drag?.id!==e.pointerId)return
  clearTimeout(handZoom);drag=placement=null;queue()
}
live.onwheel=e=>{if(canAct()&&!pull){e.preventDefault();setPower(aim.power*100-Math.sign(e.deltaY)*3)}}
document.addEventListener('keydown',e=>{
  sound.unlock()
  if(pull){if(e.key==='Escape')cancelGesture();return}
  if(dialog.open||e.ctrlKey||e.metaKey||e.altKey||homeScreen())return
  if(e.code==='KeyR'&&!e.repeat&&!moving()){review();return}
  if(!canAct())return
  if(e.code==='KeyH'&&!e.repeat&&!room){advise();return}
  if(e.code==='Space'){e.preventDefault();if(!e.repeat)hit();return}
  if(!e.key.startsWith('Arrow'))return
  e.preventDefault()
  if(['ArrowRight','ArrowLeft'].includes(e.key)){
    clearAdvice();aim.angle+=(e.key==='ArrowRight'?1:-1)*(e.shiftKey?.0007:.0032)*prefs.sensitivity
    if(prefs.lens)lens.show()
    queue();sendAim()
  }else setPower(aim.power*100+(e.key==='ArrowUp'?2:-2))
})
document.addEventListener('pointerdown',e=>{sound.unlock();if(e.target.closest('button:not(#shoot):enabled'))sound.play('click')},{capture:true})
window.addEventListener('resize',()=>{renderer.rebuild();queue();updateTip()})
let observedSize=''
new ResizeObserver(([entry])=>{
  const size=entry.contentRect.width+'-'+entry.contentRect.height
  if(size!==observedSize&&!homeScreen()){renderer.rebuild();queue()}
  observedSize=size
}).observe(live)
document.fonts.ready.then(()=>{renderer.rebuild();queue()})
shoot.onclick=e=>{if(g.winner!==null)result();else if(e.detail===0&&e.isTrusted)hit()}
$('#audio').onclick=()=>{prefs.silent=!prefs.silent;sound.mute(prefs.silent);save();refresh();homeInfo();if(!prefs.silent){sound.unlock();sound.play('click')}}
$('#fullscreen').onclick=async()=>{
  try{
    if(document.fullscreenElement)await document.exitFullscreen()
    else if(document.documentElement.requestFullscreen)await document.documentElement.requestFullscreen()
    else toast('可在浏览器菜单中添加到主屏幕，全屏游玩')
  }catch{toast('当前浏览器未允许全屏')}
}
document.addEventListener('fullscreenchange',()=>{
  $('#fullscreen use').setAttribute('href',document.fullscreenElement?'#shrink':'#full')
  $('#fullscreen').title=document.fullscreenElement?'退出全屏':'全屏'
})
// DIALOGS
function modalBox(id,title,html){
  cancelGesture()
  modal=id
  dialog.dataset.screen=id
  $('#title').textContent=title;body.innerHTML=html
  if(!dialog.open)dialog.showModal()
  dialog.scrollTop=0
}
function closeModal(){
  if(room&&modal==='departure'&&$('#pauseRoom')?.disabled)return
  document.body.classList.remove('invite')
  if(modal==='online'&&!auth&&connection==='connecting'){disconnect();refresh()}
  if(dialog.open)dialog.close()
  modal='';scheduleAI()
}
dialog.oncancel=e=>{e.preventDefault();closeModal()}
dialog.onclick=e=>{
  if(e.target!==dialog)return
  const b=dialog.getBoundingClientRect()
  if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)closeModal()
}
$('#dismiss').onclick=closeModal
const action=(name,id='ok',className='primary')=>'<button class="action '+className+'" id="'+id+'">'+name+'</button>'
// A review owns copies. No part of this code is allowed to seek the live table.
function review(item=lastShot,back=null,archived=false){
  if(!item||(!archived&&moving()))return
  const retriable=!archived&&!room&&botEnabled&&g.winner===null&&item.before.turn===0
  const retry=before=>{
    if(!botEnabled||room||g.winner!==null)return
    if(drill)return undoPractice()
    stopAI();clearAdvice();g=before;shot=inFlight=placement=drag=remoteTarget=null
    lastShot=null;lastMine=null;coached=true;forecast=kicking=0;pending=false
    const {angle,power,spinX=0,spinY=0}=item.input
    aim={angle,power,spinX,spinY};manual=true
    notice('已还原击球前的球位，试试另一种打法')
    refresh();stashLocal()
  }
  showReplay({...item,prefs,modalBox,closeModal,onRetry:retriable?retry:null,onClose:()=>{
    if(!dialog.open&&back&&(archived||g.winner!==null))back()
  }})
  if(archived){$('#title').textContent='末杆回放';$('.rp-done').textContent='返回记录'}
  else if(back){$('.rp-done').textContent='返回结算'}
  if(!room&&botEnabled&&g.winner===null&&lastMine&&lastShot&&lastShot.before.turn===1){
    const other=document.createElement('button')
    other.className='inline replaySwap';other.textContent=item===lastShot?'回看我的上一杆':'回看 AI 的上一杆'
    other.onclick=()=>review(item===lastShot?lastMine:lastShot)
    $('#title').textContent=item===lastShot?'AI 上一杆':'我的上一杆'
    $('.rp-summary').append(other)
  }
}
function clearPocketMenu(){
  if(!pocketMenu)return
  pocketMenu=null
  $('#cueAdvice').hidden=$('#coachMap').hidden=true
}
function showPocketMenu(ball,options){
  if(room||!botEnabled||!canAct())return
  lens.clear()
  notice('')
  pocketMenu={id:ball.id,options}
  const map=$('#coachMap'),ctx=map.getContext('2d')
  map.hidden=false
  ctx.clearRect(0,0,W,H)
  ctx.save();ctx.translate(M,M)
  ctx.lineCap='round'
  for(const {index} of options){
    const p=pockets[index]
    ctx.beginPath();ctx.moveTo(ball.x,ball.y);ctx.lineTo(p.x,p.y)
    ctx.setLineDash([4,9]);ctx.lineWidth=2.6;ctx.strokeStyle='#ffec91c0';ctx.stroke()
    ctx.setLineDash([])
    ctx.beginPath();ctx.arc(p.x,p.y,30,0,Math.PI*2)
    ctx.fillStyle='#183c37d9';ctx.fill();ctx.strokeStyle='#ffda71';ctx.lineWidth=4;ctx.stroke()
    ctx.beginPath();ctx.arc(p.x,p.y,12,0,Math.PI*2);ctx.strokeStyle='#fff8ce';ctx.lineWidth=3;ctx.stroke()
    ctx.beginPath();ctx.arc(p.x,p.y,4,0,Math.PI*2);ctx.fillStyle='#ffe188';ctx.fill()
  }
  ctx.beginPath();ctx.arc(ball.x,ball.y,radius(g.mode,g.geometry)+5,0,Math.PI*2)
  ctx.strokeStyle='#ffe488';ctx.lineWidth=3;ctx.stroke()
  ctx.restore()
  $('#cueAdvice').textContent=puzzle?'点亮圈选袋 · 本杆计作辅助':'点亮圈选袋 · 点击空白处取消'
  $('#cueAdvice').hidden=false
  queue()
}
function selectPocket({angle,power}){
  if(!pocketMenu||room||!canAct())return
  const index=pocketMenu.id
  clearPocketMenu()
  tipPlan={power,original:{...aim},wasManual:manual}
  coached=true;manual=true
  aim={angle,power,spinX:0,spinY:0}
  coachMap(buildReplay(g,aim))
  $('#coach').setAttribute('aria-pressed','true')
  const label=g.mode==='snooker'?'中杆':index+' 号 · 中杆'
  $('#cueAdvice').textContent=label+' · 参考力度 '+Math.round(power*100)+'%'
  $('#cueAdvice').hidden=false
  refresh();stashLocal()
}
function clearAdvice(){
  clearPocketMenu()
  if(!tipPlan)return
  tipPlan=null;$('#cueAdvice').hidden=$('#coachMap').hidden=true;$('#coach').setAttribute('aria-pressed','false');updateTip()
  shoot.classList.remove('guided','onTarget')
  $('#quest').hidden=!puzzle||attempts()>0||moving()
}
function coachMap(timeline){
  const map=$('#coachMap'),ctx=map.getContext('2d')
  map.hidden=false
  ctx.clearRect(0,0,W,H)
  ctx.save();ctx.translate(M,M);ctx.lineCap='round'
  function line(id,ink,first){
    const points=timeline.path(id,timeline.duration)
    if(points.length<2)return
    ctx.beginPath()
    for(const p of points)ctx.lineTo(p.x,p.y)
    ctx.setLineDash(first?[7,6]:[2,6]);ctx.lineWidth=first?2.7:2.1
    ctx.strokeStyle=ink;ctx.stroke();ctx.setLineDash([])
    if(!id&&!timeline.pots.some(p=>p.id===0)){
      const p=points.at(-1)
      ctx.beginPath();ctx.arc(p.x,p.y,10,0,Math.PI*2)
      ctx.strokeStyle='#cefffa';ctx.lineWidth=1.7;ctx.fillStyle='#befffe56';ctx.fill();ctx.stroke()
    }
  }
  line(0,'#c0fbfdba',false)
  const scored=timeline.pots.find(p=>p.id)
  const target=scored?.id??timeline.first?.id
  if(target)line(target,'#ffdd86ef',true)
  if(scored){
    const b=timeline.settled.balls[scored.id]
    const p=timeline.path(scored.id,timeline.duration).at(-1)??b
    const px=Math.round(p.x/500)*500,py=Math.round(p.y/500)*500
    ctx.beginPath();ctx.arc(px,py,23,0,Math.PI*2);ctx.lineWidth=3;ctx.strokeStyle='#ffe69c';ctx.stroke()
  }
  ctx.restore()
}
async function advise(){
  if(!botEnabled||!canAct()||room||pull||drag||rolling||dialog.open)return
  if(drill){
    if(tipPlan){aim=tipPlan.original;manual=tipPlan.wasManual;clearAdvice();refresh();return}
    if(pocketMenu){clearPocketMenu();queue();return}
    if(!g.shots&&['combo','break'].includes(drill.id))return notice(drill.tip+' 建议 '+drill.power+'%',false,3400)
    for(const id of drillBalls){
      const paths=pocketOptions(g,id)
      if(paths.length){showPocketMenu(g.balls[id],paths);return}
    }
    return notice('试试拖动白球，换一个出杆位置。',false,2600)
  }
  clearPocketMenu()
  if(tipPlan){aim=tipPlan.original;manual=tipPlan.wasManual;clearAdvice();refresh();return}
  const turn=g,n=g.shots
  lens.clear()
  const planner=await import('./assets/planner.mjs')
  if(g!==turn||g.shots!==n||!canAct()||room||!botEnabled||pull||dialog.open)return
  const layout=cloneData(g)
  layout.ballInHand=false
  const plan=planner.planBotShot(layout,'hard')
  if(!plan)return
  const {angle,spinX=0,spinY=0}=plan
  const power=Math.round(plan.power*100)/100
  const replay=buildReplay(layout,{angle,power,spinX,spinY})
  const pot=replay.pots.find(p=>p.id)
  if(!replay.first||replay.settled.foul||replay.settled.winner===1)return notice('当前球位较难，可尝试薄切或借库解球')
  const sno=['','红','红','红','红','红','红','黄','绿','棕','蓝','粉','黑']
  const name=id=>g.mode==='snooker'?sno[id]+'球':id+' 号'
  const firstText='先碰 '+name(replay.first.id)
  const route=pot?(pot.id!==replay.first.id&&g.shots?firstText+' → ':'')+'预计进 '+name(pot.id):firstText+' · 防守'
  tipPlan={power,original:{...aim},wasManual:manual};coached=true;manual=true
  aim={angle,power,spinX,spinY}
  coachMap(replay);$('#coach').setAttribute('aria-pressed','true')
  $('#cueAdvice').textContent=route+'　'+spinName()+'　'+Math.round(power*100)+'%'
  $('#cueAdvice').hidden=false;notice('');refresh();stashLocal()
}
const phrases={hello:'你好呀',nice:'好球！',wow:'太精彩了',gg:'打得漂亮',thanks:'谢谢',oops:'我的失误',cheer:'加油！',clap:'👏',smile:'😄',think:'🤔'}
function reactPanel(){
  if(!room||!isReady())return
  if(!prefs.chat)return ask('开启好友互动？','开启后可以互发表情和快捷短语。','开启',()=>{prefs.chat=true;save();reactPanel()})
  modalBox('talk','快捷互动','<div class="reactionChoices">'+Object.entries(phrases).map(([key,text])=>'<button data-reaction="'+key+'">'+text+'</button>').join('')+'</div><p class="center"><small>可在比赛设置中关闭好友互动</small></p>')
  for(const b of body.querySelectorAll('[data-reaction]'))b.onclick=()=>{
    if(performance.now()-lastReaction<2000){body.querySelector('small').textContent='稍等一下再发吧';return}
    if(room&&isReady()&&send({type:'reaction',id:b.dataset.reaction}))lastReaction=performance.now()
    closeModal()
  }
}
function showReaction(m){
  if(!room||!prefs.chat||!Object.hasOwn(phrases,m.id)||![0,1].includes(m.seat))return
  const el=$('#reaction')
  el.className='from'+m.seat;el.textContent=player(m.seat)+'　'+phrases[m.id]
  el.hidden=false;clearTimeout(reactionTimer);reactionTimer=setTimeout(()=>el.hidden=true,2600)
}
$('#lastShot').onclick=()=>review(lastShot||lastMine)
$('#coach').onclick=advise
$('#talk').onclick=reactPanel
function ask(title,desc,label,yes,no=closeModal){
  modalBox('confirm',title,'<p></p><div class="pair"><button id="cancel">取消</button><button id="ok" class="primary"></button></div>')
  $('#content p').textContent=desc;$('#ok').textContent=label;$('#ok').onclick=yes;$('#cancel').onclick=no
}
// Hall, match history and offline opponent
function homeInfo(){
  if(portable||offlineApp){
    $('#friends .modeRibbon small').textContent=offlineApp?'云端开房 · 邀请好友':'粘贴链接 · 加入房间'
    $('#multi span').textContent='加入好友'
  }
  if(hosted)$('#friends .modeRibbon small').textContent=lastRoom()?'上局可恢复 · 继续对战':'分享链接 · 跨端同桌'
  $('#myname').textContent=prefs.name||'台球玩家'
  paintFace($('#profile .headpic'),prefs.portrait)
  syncVenue()
  $('#medals').title='已获得 '+honours(matches,progress).filter(m=>m[3]>=m[4]).length+' / 6 枚勋章'
  $('#hallStats b').textContent=matches.won
  $('#hSound use').setAttribute('href',prefs.silent?'#mute':'#sound')
  $('#hSound').title=prefs.silent?'开启音效':'关闭音效'
  $('#quick small').textContent='单机 AI · '+modes[prefs.mode]
  const saved=readSaved()||readSaved(puzzleKey)
  $('#resumeLocal').hidden=!saved
  if(saved)$('#resumeLocal').title='继续'+modes[saved.g.mode]+' · 第 '+saved.localRound+' 局'
}
function readSaved(slot=slotKey){
  try{
    const item=JSON.parse(localStorage.getItem(slot))
    if(slot===puzzleKey&&!puzzles.some(p=>p.id===item?.puzzleId))return null
    if(item&&choices.includes(item.g.mode)&&item.g.balls.length===createGame(item.g.mode).balls.length&&
      item.localWins?.length===2&&[1,3,5].includes(item.localBest)&&item.difficulty in tiers&&item.aim&&
      (item.g.shots||item.localRound>1||item.g.turn===1))return item
  }catch{}
  return null
}
function continueAI(slot=slotKey){
  const saved=readSaved(typeof slot==='string'?slot:slotKey)
  if(!saved)return homeInfo()
  sessionKey=saved.sessionKey||recordKey()
  stopAI();botEnabled=true;revealTable()
  g=saved.g;g.geometry??=1;localRound=saved.localRound;localBest=saved.localBest;localWins=saved.localWins
  puzzle=puzzles.find(p=>p.id===saved.puzzleId)||null
  if(puzzle)questDifficulty=saved.difficulty
  else{prefs.mode=g.mode;prefs.difficulty=saved.difficulty;prefs.aiBest=localBest;save()}
  initialAim();aim=saved.aim
  if(g.turn===0&&!aim.power)aim.power=prefs.quick/100
  manual=!!saved.manual
  lastShot=saved.lastShot;lastMine=saved.lastMine;coached=saved.coached
  shot=drag=placement=null;pending=false;kicking=0;seenResult=''
  closeModal();refresh()
  if(g.winner!==null)result()
  else notice((puzzle?'已恢复 · '+puzzle.title:'已恢复第 '+localRound+' 局')+' · '+player(g.turn)+' 击球')
}
$('#resumeLocal').onclick=()=>{
  const standard=readSaved(),challenge=readSaved(puzzleKey)
  if(!standard||!challenge)return continueAI(challenge?puzzleKey:slotKey)
  const title=puzzles.find(x=>x.id===challenge.puzzleId).title
  modalBox('resume','继续对局','<div class="resumeRows">'+[standard,challenge].map((s,i)=>
    '<button data-slot="'+i+'"><i class="art '+(i?'comet':'rackArt')+'"></i><div><b>'+(i?'残局 · '+title:'标准对局 · '+modes[s.g.mode])+'</b><small>'+tiers[s.difficulty]+' AI　'+s.g.scores.join(' ∶ ')+'</small></div>'+icon('right')+'</button>').join('')+'</div>')
  for(const b of body.querySelectorAll('[data-slot]'))b.onclick=()=>continueAI(+b.dataset.slot?puzzleKey:slotKey)
}
function startOrResume(mode,difficulty,bestOf){
  const start=()=>{prefs.difficulty=difficulty;prefs.aiBest=bestOf;startLocal(mode)}
  const existing=homeScreen()&&readSaved()
  if(!existing)return start()
  ask('已有单机对局',modes[existing.g.mode]+' · 第 '+existing.localRound+' 局，比分 '+existing.g.scores.join(' ∶ ')+'。开始新对局会替换存档。','开始新局',start,continueAI)
  $('#cancel').textContent='继续存档'
}
function revealTable(){
  document.body.classList.remove('atHome','invite')
  document.dispatchEvent(new Event('break:table'))
  $('#title').textContent=dialog.open?$('#title').textContent:''
  renderer.rebuild()
}
function showHome(){
  stashLocal()
  drill=null;practiceHistory=[];document.body.classList.remove('practicing')
  stopAI();botEnabled=false;puzzle=null;lens.clear()
  document.body.classList.remove('invite')
  clearTimeout(aimTimer)
  placement=drag=pull=rolling=shot=remoteTarget=null;pending=manual=false;forecast=kicking=0
  document.body.classList.add('atHome')
  document.dispatchEvent(new Event('break:hall'))
  notice('');closeModal();homeInfo()
  forgetLink()
}
function setSyncState(value){
  syncLabel=value
  const label='本机记录'
  $('#account span').textContent=label
  $('#account').title='本机战绩与备份'
  if($('#syncNowLabel'))$('#syncNowLabel').textContent=value
}
async function applyHistory(){
  const s=await book.summary()
  Object.assign(matches,s)
  for(const [k,n] of Object.entries(s.stars||{}))if(k in progress)progress[k]=Math.max(n,progress[k])
  updateMedals()
  homeInfo()
}
function enqueueRecord(row){
  savedWrites=savedWrites.catch(()=>{}).then(async()=>{
    await book.record(row)
    await applyHistory()
    if(book.storage==='memory')setSyncState('仅当前页面')
  }).catch(()=>{setSyncState('保存失败');toast('战绩未能保存，请检查本机可用空间')})
  return savedWrites
}
function archiveIncomplete(slot){
  const snap=readSaved(slot)
  if(!snap||snap.g.winner!==null||!snap.g.stats?.some(s=>s.attempts>0))return
  const pu=puzzles.find(x=>x.id===snap.puzzleId)
  enqueueRecord(makeRecord({key:snap.sessionKey||recordKey(),game:snap.g,seat:0,opponent:'AI · '+tiers[snap.difficulty],kind:pu?'puzzle':'ai',puzzleId:pu?.id,puzzleTitle:pu?.title,shot:snap.lastShot,series:seriesName(snap.localBest),number:snap.localRound,practice:!!snap.coached}))
}
function recordMatch(){
  const seat=room?auth.seat:0
  const key=room?room.rackId||('room'+room.code+'-'+room.round+'-'+sessionKey):sessionKey
  const row=makeRecord({key,game:g,seat,opponent:player(1-seat),kind:room?'friend':puzzle?'puzzle':'ai',puzzleId:puzzle?.id,puzzleTitle:puzzle?.title,stars:grade,shot:lastShot,series:seriesName(seriesLength()),number:gameNo(),practice:!!(botEnabled&&coached)})
  enqueueRecord(row)
}
function updateMedals(){
  matches.bests??={}
  for(const [title,,,value] of honours(matches,progress))matches.bests[title]=value
}
function historyPanel(){
  showLedger({book,modalBox,closeModal,review,accountName:'本机游客',onChange:async()=>{
    await applyHistory()
  },onSync:null,syncStatus:()=>syncLabel})
}
function accountPanel(){
  modalBox('account','我的战绩','<div class="syncHero"><b>本机保存</b><div id="syncNowLabel">支持导出和导入</div></div><p>关闭页面后，在原设备、同一浏览器中重新打开即可继续。换设备或清理浏览器前请先备份战绩。</p>'+action('查看记录与备份','myRecords')+'<p id="accountNote" role="status"></p>')
  $('#myRecords').onclick=historyPanel
  if(offlineApp)cloudEntry($('#myRecords'))
  else if(hosted){$('#myRecords').after(Object.assign(document.createElement('button'),{className:'action',innerText:'安装到手机',onclick:()=>location.assign('/download.html')}))}
}
function initializeAccount(){
  setSyncState(syncLabel)
  $('#account').onclick=accountPanel
  applyHistory().catch(()=>setSyncState('本机存储不可用'))
}


function profilePanel(){
  modalBox('profile','个人资料','<div class="headSelect">'+faces.map((name,i)=>'<button aria-label="'+name+'" title="'+name+'"><i class="headpic" data-face="'+i+'"></i></button>').join('')+'</div><form id="changeName"><label class="field">玩家昵称<input id="localName" placeholder="台球玩家" maxlength="12"></label><p><small>好友对局中，双方都可以看到昵称和头像。</small></p>'+action('保存资料')+'</form>')
  const heads=[...body.querySelectorAll('.headSelect button')]
  let choice=prefs.portrait
  heads.forEach((btn,i)=>{btn.classList.toggle('selected',choice===i);btn.onclick=()=>{choice=i;heads.forEach((b,j)=>b.classList.toggle('selected',choice===j))}})
  $('#localName').value=prefs.name
  $('#changeName').onsubmit=e=>{
    e.preventDefault();prefs.name=$('#localName').value.replace(/[<>\p{Cf}\p{Cc}]/gu,'').trim();prefs.portrait=choice;save();homeInfo();closeModal()
  }
}
function settingsPanel(){
  modalBox('settings','游戏设置','<div class="setup"><span>出杆位置</span><div class="pair"><button id="handL">左侧拉杆</button><button id="handR">右侧拉杆</button></div></div>'+
    '<label class="slideLabel">微调灵敏度 <b id="speedPct"></b><input id="precision" type="range" min="25" max="200" step="5"></label>'+
    '<label class="slideLabel">空格键默认力度 <b id="quickPct"></b><input id="quickPower" type="range" min="5" max="100"></label>'+
    '<div class="flags"><label class="toggle"><input type="checkbox" id="soundOn">比赛音效</label><label class="toggle"><input type="checkbox" id="helpOn">碰撞辅助线</label><label class="toggle"><input type="checkbox" id="fxOn">进球特效</label><label class="toggle"><input type="checkbox" id="chatOn">好友互动</label></div>'+
    '<div class="pair"><button id="playBook">'+icon('book')+'玩法规则</button><button id="fullToggle">'+icon('full')+(document.fullscreenElement?'退出全屏':'全屏显示')+'</button></div>'+action('完成'))
  const hand=v=>{
    prefs.hand=v;$('#handL').classList.toggle('selected',v==='left');$('#handR').classList.toggle('selected',v==='right')
    document.body.classList.toggle('reversed',v==='right');save();updateTip()
  }
  if(onPhone())$('.setup').hidden=true
  else hand(prefs.hand)
  $('.flags').insertAdjacentHTML('beforeend','<label class="toggle"><input type="checkbox" id="lensOn">瞄准放大镜</label><label class="toggle"><input type="checkbox" id="trailsOn">高速拖尾</label><label class="toggle"><input type="checkbox" id="followOn">跟随房主场馆和球桌</label>')
  $('.flags').insertAdjacentHTML('beforeend','<label class="toggle"><input type="checkbox" id="fastAI">加快电脑回合</label>')
  $('#fastAI').checked=prefs.fastAI!==false
  $('#fastAI').onchange=e=>{prefs.fastAI=e.target.checked;save()}
  for(const [key,selector] of [['lens','#lensOn'],['trails','#trailsOn'],['follow','#followOn']]){
    const input=$(selector)
    input.checked=prefs[key]
    input.onchange=()=>{prefs[key]=input.checked;save();syncVenue();queue()}
  }
  $('#handL').onclick=()=>hand('left');$('#handR').onclick=()=>hand('right')
  if(!homeScreen()){
    $('#fullToggle').parentElement.insertAdjacentHTML('afterend','<button id="dressing" class="inline">'+icon('shirt')+'球房装扮</button>')
    $('#dressing').onclick=dress
  }
  $('#precision').value=Math.round(prefs.sensitivity*100)
  $('#precision').oninput=e=>{prefs.sensitivity=e.target.value/100;$('#speedPct').textContent=e.target.value+'%';save()}
  $('#speedPct').textContent=$('#precision').value+'%'
  $('#quickPower').value=prefs.quick
  $('#quickPower').oninput=e=>{prefs.quick=+e.target.value;$('#quickPct').textContent=prefs.quick+'%';if(canAct()&&!manual)aim.power=prefs.quick/100;save();queue()}
  $('#quickPct').textContent=prefs.quick+'%'
  $('#playBook').onclick=()=>rules(homeScreen()?prefs.mode:g.mode)
  $('#chatOn').checked=prefs.chat
  $('#chatOn').onchange=e=>{prefs.chat=e.target.checked;save();if(!prefs.chat)$('#reaction').hidden=true}
  $('#soundOn').checked=!prefs.silent
  $('#soundOn').onchange=()=>$('#audio').click()
  $('#helpOn').checked=prefs.guide;$('#helpOn').onchange=e=>{prefs.guide=e.target.checked;save();queue()}
  $('#fxOn').checked=!!prefs.effect;$('#fxOn').onchange=e=>{if(prefs.effect)prefs.lastEffect=prefs.effect;prefs.effect=e.target.checked?(prefs.lastEffect||1):0;save()}
  $('#fullToggle').onclick=()=>{closeModal();$('#fullscreen').click()}
  $('#ok').onclick=closeModal
}
function stopAI(){
  thinking=0;clearTimeout(planTimer);planTimer=0
  if(cpu)cpu.terminate()
  cpu=null
}
let generation=0
function readyAI(){
  return botEnabled&&!room&&!homeScreen()&&g.turn===1&&g.winner===null&&!moving()&&!dialog.open&&!document.hidden
}
function scheduleAI(){
  if(thinking||!readyAI())return
  const id=thinking=++generation
  const fast=prefs.fastAI!==false,running=fast&&g.stats?.[1]?.run>0
  const discard=()=>{if(id===thinking)thinking=0}
  const active=()=>{if(id===thinking&&readyAI())return true;discard();return false}
  function startPlan(input){
    if(!active())return
    if(!input)input={angle:defaultAngle(),power:.65,spinX:0,spinY:0}
    if(input.place)placeCue(g,input.place.x,input.place.y)
    const {angle,power,spinX=0,spinY=0}=input
    aim={angle:angle-.24,power:0,spinX,spinY}
    remoteTarget={angle};drawPower();queue()
    const start=performance.now()
    function wind(t){
      if(!active())return
        const f=clamp((t-start-(!fast?270:running?70:105))/(!fast?460:running?195:270),0,1)
      aim.power=power*f
      drawPower();queue()
      if(f<1)return requestAnimationFrame(wind)
      thinking=0;remoteTarget=null;aim={angle,power,spinX,spinY}
      quickStroke=true;kicking=performance.now()||1;refresh()
    }
    requestAnimationFrame(wind)
  }
  planTimer=setTimeout(()=>{
    if(!active())return
    let used=false
    const once=plan=>{if(used)return;used=true;clearTimeout(planTimer);startPlan(plan)}
    const fallback=async()=>{
      try{const {planBotShot}=await import('./assets/planner.mjs');if(active())once(planBotShot(g,aiLevel()))}
      catch{once(null)}
    }
    try{
      if(portable||offlineApp)return fallback()
      if(!cpu)cpu=new Worker(hosted?'/assets/bot.js':'./assets/opponent.mjs',{type:'module'})
      cpu.onmessage=e=>{if(e.data.number===id)once(e.data.input)}
      cpu.onerror=()=>{cpu?.terminate();cpu=null;fallback()}
      cpu.postMessage({number:id,game:g,difficulty:aiLevel()})
      planTimer=setTimeout(fallback,850)
    }catch{fallback()}
  },!fast?470:running?120:185)
}
function puzzleMenu(selectedId=puzzle?.id,difficulty=aiLevel()){
  const fromGame=!!puzzle&&!homeScreen()
  showPuzzles({modalBox,closeModal,progress,mode:puzzle?.mode||prefs.mode,selectedId,difficulty,
    onStart:(id,rank)=>{
      const prior=readSaved(puzzleKey)
      const open=()=>startChallenge(id,rank)
      if(prior&&prior.g.stats.some(s=>s.attempts>0)&&!fromGame){
        const priorName=puzzles.find(x=>x.id===prior.puzzleId).title
        ask('已有残局进度','「'+priorName+'」还没有结束，新挑战会替换这份残局存档。标准单机存档不受影响。','开始挑战',open,()=>continueAI(puzzleKey))
        $('#cancel').textContent='继续残局'
      }else open()
    },
    onBack:()=>fromGame?(g.winner!==null?result():closeModal()):chooseAI()
  })
}
function startChallenge(id,difficulty){
  const next=puzzles.find(x=>x.id===id)
  if(!next||room)return
  if(botEnabled&&!puzzle)stashLocal()
  drill=null;practiceHistory=[]
  archiveIncomplete(puzzleKey);sessionKey=recordKey()
  stopAI();botEnabled=true;puzzle=next;questDifficulty=difficulty;grade=0
  revealTable();g=makePuzzle(id)
  localWins=[0,0];localBest=localRound=1
  seenResult='';initialAim();shot=drag=placement=null;kicking=0;pending=false
  aim.angle=defaultAngle()+.067;aim.power=.5
  closeModal();notice('');refresh();stashLocal()
}
function completePuzzle(){
  grade=g.winner===0?1+Number(!g.stats[0].fouls)+Number(!coached):0
  progress[puzzle.id]=Math.max(grade,progress[puzzle.id]||0)
  updateMedals()
  try{localStorage.setItem(starsKey,JSON.stringify(progress));localStorage.setItem('break-results-v1',JSON.stringify(matches))}catch{}
}
function practiceMenu(){
  if(room||moving()&&!homeScreen())return
  showPractice({
    selectedId:drill?.id||prefs.lastDrill,
    modalBox,closeModal,onStart:startPractice,
    onBack:()=>drill?(g.winner!==null?practiceResult():closeModal()):chooseAI()
  })
}
function startPractice(id){
  const item=practiceLayouts.find(d=>d.id===id)
  if(!item||room)return
  if(!drill)stashLocal()
  stopAI();cancelGesture();drill=item;practiceHistory=[];puzzle=null
  prefs.lastDrill=item.id;save()
  botEnabled=true;localRound=localBest=1;localWins=[0,0]
  shot=inFlight=drag=placement=null;kicking=0;pending=false
  g=createPractice(id)
  drillBalls=g.balls.filter(b=>b.id&&!b.pocketed).map(b=>b.id)
  initialAim();aim.angle=defaultAngle();aim.power=drill.power/100
  revealTable();closeModal();refresh()
  notice(drill.name+' · 参考力度 '+drill.power+'% · 每杆都能摆白球',false,2850)
}
function undoPractice(){
  if(!drill||moving())return
  const prior=practiceHistory.pop()
  if(!prior)return startPractice(drill.id)
  cancelGesture();clearAdvice();initialAim()
  g=cloneData(prior.before)
  aim={angle:prior.input.angle,power:prior.input.power,spinX:prior.input.spinX||0,spinY:prior.input.spinY||0}
  lastMine=lastShot=practiceHistory.at(-1)||null
  manual=true
  closeModal();refresh();notice('已还原杆前球位和角度',false,1350)
}
function practiceResult(){
  if(!drill)return
  const prior=prefs.practiceBests?.[drill.id]
  const best=Number.isSafeInteger(prior)&&prior>0?Math.min(prior,g.shots):g.shots
  prefs.practiceBests={...prefs.practiceBests,[drill.id]:best};save()
  const next=practiceLayouts[(practiceLayouts.indexOf(drill)+1)%practiceLayouts.length]
  const cards=[['进球',g.scores[0]],['用杆',g.shots],['最少杆数',best]]
  modalBox('labResult','自由练球 · '+drill.name,
    '<div class="lab-finish"><div class="lab-win">'+icon('target')+' 清台完成</div>'+
    '<div class="lab-stats">'+cards.map(([label,n])=>'<span><b>'+n+'</b>'+label+'</span>').join('')+'</div>'+
    '<div class="pair"><button id="labAgain">再练一次</button><button class="primary" id="labNext">下一项 · '+next.title+'</button></div>'+
    '<div class="lab-links"><button id="labReplay">看回放</button><button id="labSelect">换球位</button><button id="labHome">回大厅</button></div></div>')
  $('#labAgain').onclick=()=>startPractice(drill.id)
  $('#labNext').onclick=()=>startPractice(next.id)
  $('#labSelect').onclick=practiceMenu
  $('#labHome').onclick=showHome
  $('#labReplay').onclick=()=>review(lastShot,practiceResult)
}
function chooseAI(){
  let mode=prefs.mode,difficulty=prefs.difficulty
  modalBox('ai','单机 AI','<div class="aiHero"><b>人机对战</b><small>离线也能玩</small></div><h3>选择玩法</h3><div class="aiChoices">'+choices.map(key=>'<button data-mode="'+key+'"><span class="badge '+key+'">'+(key==='snooker'?'':'<b>'+(key==='nine'?9:8)+'</b>')+'</span>'+modes[key]+'</button>').join('')+'</div><h3>对手难度</h3><div class="aiChoices level">'+Object.entries(tiers).map(([k,v],i)=>'<button data-level="'+k+'">'+v+'<span>'+'★'.repeat(i+1)+'</span></button>').join('')+'</div>'+action('开始对战'))
  const pick=()=>{
    for(const b of body.querySelectorAll('[data-mode]')){b.classList.toggle('selected',b.dataset.mode===mode);b.onclick=()=>{mode=b.dataset.mode;pick()}}
    for(const b of body.querySelectorAll('[data-level]')){b.classList.toggle('selected',b.dataset.level===difficulty);b.onclick=()=>{difficulty=b.dataset.level;pick()}}
  }
  $('#ok').insertAdjacentHTML('beforebegin',formatOptions(prefs.aiBest));wireFormats()
  body.insertAdjacentHTML('afterbegin','<div class="aiTabs"><button class="selected" aria-pressed="true">标准对局</button><button id="practiceTab">自由练球</button><button id="endgame">残局挑战 <small>★ '+starCount()+'/27</small></button></div>')
  $('#practiceTab').onclick=practiceMenu
  $('#endgame').onclick=()=>puzzleMenu(undefined,difficulty)
  pick()
  $('#ok').onclick=()=>{
    const bestOf=pickLength()
    const start=()=>startOrResume(mode,difficulty,bestOf)
    if(!homeScreen()&&g.winner===null&&(moving()||g.shots))ask('开始新对局？','本局的进度将结束。','重新开始',start,chooseAI)
    else start()
  }
}
function formatOptions(initial){
  return '<div class="formatBlock"><h3>比赛局数</h3><div class="formats">'+[1,3,5].map(n=>'<button type="button" data-length="'+n+'" class="'+(n===initial?'selected':'')+'" aria-pressed="'+(n===initial)+'">'+seriesName(n)+'</button>').join('')+'</div></div>'
}
function wireFormats(){
  const buttons=[...body.querySelectorAll('[data-length]')]
  for(const btn of buttons)btn.onclick=()=>{for(const b of buttons){b.classList.toggle('selected',b===btn);b.setAttribute('aria-pressed',String(b===btn))}}
}
function pickLength(){return Number(body.querySelector('[data-length].selected')?.dataset.length||1)}
function selectMode(){if(room)lobby();else if(drill)practiceMenu();else if(puzzle)puzzleMenu();else chooseAI()}
$('#medals').onclick=()=>showHonours(matches,progress,modalBox,closeModal)
$('#venue').onclick=changeVenue
$('#friends').onclick=()=>onlineMenu(isQuick||invited)
$('#machine').onclick=chooseAI
$('#quick').onclick=()=>startOrResume(prefs.mode,prefs.difficulty,prefs.aiBest)
$('#equipment').onclick=dress
$('#handbook').onclick=()=>rules(prefs.mode)
$('#hGear').onclick=settingsPanel
$('#control').onclick=settingsPanel
$('#hSound').onclick=()=>$('#audio').click()
$('#results').onclick=$('#hallStats').onclick=historyPanel
$('#profile').onclick=profilePanel
$('#home').onclick=()=>{
  if(drill)return showHome()
  if(room&&pairMode)return departure()
  if(room)return ask('退出房间？','回到大厅将结束双方对局并关闭邀请。','返回大厅',()=>{send({type:'leave'});exitRoom('已返回大厅')})
  if((attempts()||moving())&&g.winner===null)ask('返回大厅？','单机进度会保留在最近一杆停稳的位置。','保存并返回',showHome)
  else showHome()
}
function dress(){
  showWardrobe({prefs,save,modalBox,closeModal,queue,drawPower})
  if(room&&auth.seat===1&&prefs.follow){
    const marker=$('.wd-caption span')
    if(marker)marker.textContent='跟随房主 · 选桌切换'
    $('#wd-list').addEventListener('click',e=>{
      if(e.target.closest('[data-table]')&&prefs.follow){
        prefs.follow=false;save();syncVenue()
        if(marker)marker.textContent='使用我的球桌'
        queue()
      }
    },{capture:true})
  }
}


function rules(mode=g.mode){
  modalBox('rules',modes[mode]+' · 玩法规则',(homeScreen()?'<div class="ruleTabs">'+choices.map(k=>'<button data-book="'+k+'" class="'+(mode===k?'selected':'')+'">'+modes[k]+'</button>').join('')+'</div>':'')+'<ol>'+rulesText(mode).map(s=>'<li>'+s+'</li>').join('')+'</ol><h3>操作方法</h3><p>手机点球瞄准球心，点空地朝该处瞄准。沿白球周围滑动可从当前方向转杆。右轮小幅滑动精调，大幅滑动快速转向。点箭头微调，按住连续转动。虚线指示白球路线，空心圆是预计碰撞位置。红色提示表示首碰球不符合规则。</p><p>按住'+barSide()+'侧球杆向下拉，松手出杆。手机从球杆上半段起手可打满杆。金色短线表示母球直达目标所需的最低力度。拉回起点或向侧面滑出可取消，电脑也可按 Esc。点击白球图标调整旋转，遇到自由球可以直接拖动白球。</p><p>方向键左右微调，按住 Shift 可精调。上下键或鼠标滚轮预设力度，空格出杆。R 回放上一杆，单机时按 H 获取提示。</p><p>多局赛中，头像旁是单局得分，中间是胜局数。战绩的进球杆率按合法打进目标球的杆数占总出杆数计算，包含开球。</p>'+action('知道了'))
  for(const btn of body.querySelectorAll('[data-book]'))btn.onclick=()=>rules(btn.dataset.book)
  body.querySelector('ol').insertAdjacentHTML('afterend','<div class="guideKey"><span><i></i>白球路线</span><span><i></i>力度不足停点</span><span><i>×</i>落袋风险</span></div>')
  $('#ok').before(Object.assign(document.createElement('p'),{textContent:'手机可以左手蓄力、右手微调，松开左手才出杆。单机开球后，长按目标球可查看直线进袋路线，点亮圈选袋，按参考力度击球。选袋会使用中杆，并计作辅助。'}))
  $('#ok').onclick=closeModal
}
function spinPanel(){
  if(!canAct())return
  clearAdvice()
  modalBox('spin','调整击球点','<div class="center"><small>上方打高杆，下方打低杆，左右调整侧旋</small><div class="whiteball" id="spin-pad"><i></i></div><span id="spin-label"></span></div><div class="pair"><button id="center">回到中杆</button><button class="primary" id="ok">完成</button></div>')
  const pad=$('#spin-pad')
  function change(){
    $('#spin-label').textContent=spinName();drawPower();sendAim()
  }
  const adjust=e=>{
    if(!canAct())return closeModal()
    const b=pad.getBoundingClientRect()
    let x=(e.clientX-b.left-b.width/2)/(.39*b.width),y=(b.top+b.height/2-e.clientY)/(.39*b.height)
    if(rotated())[x,y]=[-y,x]
    const len=Math.max(1,Math.hypot(x,y))
    aim.spinX=x/len;aim.spinY=y/len
    change()
  }
  pad.onpointerdown=e=>{pad.setPointerCapture(e.pointerId);adjust(e)}
  pad.onpointermove=e=>{if(pad.hasPointerCapture(e.pointerId))adjust(e)}
  $('#center').onclick=()=>{aim.spinX=aim.spinY=0;change()}
  $('#ok').onclick=closeModal;change()
}
function result(){
  if(g.winner===null)return
  if(drill)return practiceResult()
  const p=g.mode==='practice',wins=room?.wins||localWins
  const complete=seriesOver(), multi=seriesLength()>1
  const label=multi?(complete?'再来一场':'继续下一局'):'再来一局'
  const stat=g.stats?'<div class="scoreGrid">'+[
    ['出杆数',s=>s.attempts],['进球杆率',s=>s.attempts?Math.round(s.successful*100/s.attempts)+'%':'—'],
    [g.mode==='snooker'?'最高单杆':'最长连进',(s,i)=>g.mode==='snooker'?g.bestBreak[i]:s.longest],['犯规',s=>s.fouls]
  ].map(([name,metric])=>'<div><b>'+metric(g.stats[0],0)+'</b><small>'+name+'</small><b>'+metric(g.stats[1],1)+'</b></div>').join('')+'</div>':''
  const line=puzzle?puzzle.title+' · '+attempts()+' 杆 · 最佳 '+progress[puzzle.id]+' 星':multi?seriesName(seriesLength())+' · 第 '+gameNo()+' 局 · 大比分 '+wins.join(' − '):modes[g.mode]+' · '+g.shots+' 杆'
  modalBox('result',player(g.winner)+(multi&&complete?' 赢得整场':' 赢下本局'),'<div class="center"><div class="result">'+g.scores.join(' : ')+'</div><p id="why"></p><small>'+line+'</small></div>'+stat+
    (lastShot?'<button class="inline recap" id="recap">'+icon('review')+'回看最后一杆</button>':'')+
    action(room&&room.rematch[auth.seat]?'已申请，点击取消':room&&room.rematch[1-auth.seat]?'同意'+label:label)+action(room?'房间详情':'返回大厅','more',''))
  if($('#recap'))$('#recap').onclick=()=>review(lastShot,result)
  $('#why').textContent=g.message
  if(multi){
    const high=$('#content .result')
    high.classList.add('seriesFinal')
    high.textContent=wins.join(' : ')
    high.dataset.label='大比分'
    $('#why + small').textContent=seriesName(seriesLength())+' · 第 '+gameNo()+' 局得分 '+g.scores.join(' − ')
  }
  const plaque=document.createElement('div')
  plaque.className='podium side'+g.winner
  if(botEnabled&&g.winner===1)plaque.classList.add('wonByAI')
  plaque.innerHTML='<div class="champion"><svg viewBox="0 0 80 40" aria-hidden="true"><defs><linearGradient id="prize" x2="0" y2="1"><stop stop-color="#fffbd3"/><stop offset=".54" stop-color="#ffcd63"/><stop offset="1" stop-color="#cd7026"/></linearGradient></defs><path fill="url(#prize)" stroke="#ffe093" stroke-width="1.3" d="M10 9 27 22 40 4 53 22 70 9 62 31H18ZM20 34H60V37H20Z"/><g fill="#fff0be"><circle cx="10" cy="9" r="3"/><circle cx="40" cy="4" r="3"/><circle cx="70" cy="9" r="3"/></g><path fill="#b7652c" d="m40 14 4 7-4 6-4-6Z"/></svg></div>'
  body.prepend(plaque,$('#title').cloneNode(true))
  if(!botEnabled||g.winner!==1)paintFace(plaque.querySelector('.champion'),lookAt(g.winner)?.portrait)
  body.querySelector('h2').removeAttribute('id')
  if(!p){
    const names=document.createElement('div')
    names.className='resultNames'
    for(let i=0;i<2;i++){
      const name=document.createElement('b')
      name.textContent=player(i);names.append(name)
    }
    body.querySelector('.result').after(names)
  }
  $('#ok').onclick=()=>room?requestReset():startLocal(g.mode,true)
  $('#more').onclick=room?()=>lobby():showHome
  if(puzzle){
    const next=puzzles[puzzles.indexOf(puzzle)+1]
    const won=g.winner===0
    $('#content h2').textContent=won?'挑战成功':'再试一次'
    const starLine=document.createElement('div')
    starLine.className='prizeStars'
    starLine.innerHTML=[1,2,3].map(v=>'<b class="'+(v<=grade?'lit':'')+'">★</b>').join('')
    body.querySelector('h2').after(starLine)
    $('#why').textContent=won?(grade===3?'三星通关！':(g.stats[0].fouls?'减少犯规，':'')+(coached?'不用辅助再试一局':'争取三星通关')):g.message
    $('#ok').textContent=won&&next?'下一关 · '+next.title:'重试本关'
    $('#ok').onclick=()=>startChallenge(won&&next?next.id:puzzle.id,questDifficulty)
    $('#more').textContent='返回选关';$('#more').onclick=()=>puzzleMenu()
    body.insertAdjacentHTML('beforeend','<div class="questEnd"><button id="questRetry" class="inline">重练本关</button><button id="questHome" class="inline">返回大厅</button></div>')
    $('#questRetry').hidden=!won||!next
    $('#questRetry').onclick=()=>startChallenge(puzzle.id,questDifficulty)
    $('#questHome').onclick=showHome
  }
}
function requestReset(){
  if(!room)return
  send({type:'rematch',seq:room.seq,accept:!room.rematch[auth.seat]});closeModal()
}
$('#mode').onclick=$('#session').onclick=selectMode
$('#dress').onclick=dress
$('#help').onclick=()=>rules()
$('#spin').onclick=spinPanel
$('#reset').onclick=()=>{
  if(drill)return lastShot?undoPractice():startPractice(drill.id)
  if(puzzle){
    const restart=()=>startChallenge(puzzle.id,questDifficulty)
    if(attempts()&&g.winner===null)return ask('重试本关？','将重置本关球位，已获得的星星会保留。','重试',restart)
    return restart()
  }
  if(room){
    if(room.rematch.some(Boolean)||g.winner!==null)return requestReset()
    ask('申请重新开局？','好友同意后将重新摆球，下一局由另一方开球。','发送申请',requestReset)
  }else if(g.winner!==null)startLocal(g.mode,true)
  else if(g.shots||moving())ask('重新开局？','保留本场胜局，当前这局重新摆球。','重新开局',()=>startLocal(g.mode,false,true))
  else {startLocal(g.mode,false,true);notice('已重新摆球',false,1100)}
}
$('#multi').onclick=()=>room?lobby():onlineMenu()
// ROOMS
function cloudEntry(before){
  const friends=before.id==='connect'
  before.insertAdjacentHTML('beforebegin',action(friends?'创建好友房':'进入在线球房','androidCloud',friends?'primary':''))
  $('#androidCloud').onclick=()=>androidCloudGo(friends?'?friends=1':'')
}
function onlineMenu(join=invited||isQuick){
  if(isQuick||offlineApp)join=true
  if(room)return lobby()
  if(connection==='connecting')disconnect()
  const options=Object.entries(modes).filter(([m])=>m!=='practice').map(([m,label])=>'<option value="'+m+'" '+(g.mode===m?'selected':'')+'>'+label+'</option>')
  modalBox('online','好友联机',(isQuick||offlineApp?'':'<div class="tabs"><button class="'+(join?'':'selected')+'" id="createTab">创建房间</button><button class="'+(join?'selected':'')+'" id="joinTab">加入房间</button></div>')+
    '<form id="connect"><label class="field">你的昵称<input id="nickname" autocomplete="nickname" maxlength="12" placeholder="'+(join?'玩家 2':'玩家 1')+'"></label>'+
    (join?'<label class="field">'+(isHost?'邀请链接或房间号':'房间号')+'<input id="code" autocomplete="off" spellcheck="false" autocapitalize="off" placeholder="'+(isHost?'粘贴好友发来的完整异地链接':'输入 6 位房间号')+'" maxlength="512" required></label>':'<label class="field">对局玩法<select id="onlineMode">'+options+'</select></label>')+
    (join?'':formatOptions(prefs.roomBest))+'<p class="note">'+(join?(isHost?'异地联机请粘贴完整链接。6 位房间号仅限同一台房主电脑。':'已收到好友邀请，填写昵称即可加入。'):'创建后，把邀请链接或二维码发给好友。'+(isHost?'不在同一网络时，可在房间内开启异地邀请。':''))+'</p><p class="error" id="error" hidden></p>'+action(join?'加入房间':'创建房间')+'</form>')
  if(!join){
    wireFormats()
    if(isHost)$('#connect .note').textContent='异地对战请在建房后开启异地邀请，把完整链接发给好友。'
  }
  const input=$('#nickname');input.value=prefs.name
  if(hosted){
    const note=$('#connect .note')
    if(join){
      $('#code').parentElement.firstChild.nodeValue='好友邀请链接'
      $('#code').placeholder='粘贴完整的邀请链接'
      note.textContent=invited&&pairKey(inKey)?'已收到好友邀请，取个昵称就能加入。':'请输入好友发来的完整链接。'
    }else{
      const options=document.createElement('div')
      options.className='roomMethods'
      options.innerHTML='<button type="button" id="pairRoom" class="selected" disabled>免登录 · 分享完整链接</button>'
      $('#connect').before(options)
      note.textContent='将完整的邀请链接发给好友，点开即可加入。战绩保存在本机。'
    }
    const prev=lastRoom()
    if(prev&&!invited){
      const rows=recentRooms.list(),last=rows[0]
      const title=rows.length>1?'最近对局 · '+rows.length+' 间球房':
        '回到球房  '+prev.code+(last?.opponent?' · '+last.opponent.slice(0,9):'')
      $('#connect').before(Object.assign(document.createElement('button'),{className:'backToRoom',type:'button',id:'restoreRoom',textContent:title}))
      $('#restoreRoom').onclick=()=>rows.length>1?roomList(join):returnToRoom(prev)
    }
  }
  if(portable||offlineApp){
    $('#title').textContent='加入好友房间'
    $('#code').parentElement.firstChild.nodeValue='异地邀请链接'
    $('#code').placeholder='粘贴完整的 https 邀请链接'
    $('#connect .note').textContent=offlineApp?'可直接粘贴聊天中的完整链接或 BREAK 口令。':'粘贴电脑房主分享的完整异地邀请链接。'
    if(offlineApp){
      $('#title').textContent='好友联机'
      $('#code').parentElement.firstChild.nodeValue='好友邀请链接'
      $('#code').placeholder='粘贴完整的邀请链接'
    }
    if(offlineApp)cloudEntry($('#connect'))
  }
  if(join&&invited)$('#code').value=linkCode
  if(join&&(hosted||offlineApp)){
    $('#code').parentElement.firstChild.nodeValue='邀请链接或口令'
    $('#code').placeholder='粘贴链接或 BREAK 口令'
    if(!invited)$('#connect .note').textContent='复制好友发来的整条链接或口令。单独的房号无法入座。'
  }
  if(!isQuick&&!offlineApp){
    $('#createTab').onclick=()=>{prefs.name=input.value;onlineMenu(false)}
    $('#joinTab').onclick=()=>{prefs.name=input.value;onlineMenu(true)}
  }
  $('#connect').onsubmit=e=>{
    e.preventDefault()
    if(connection==='connecting')return
    if(!join)prefs.roomBest=pickLength()
    prefs.name=input.value.trim();save()
    $('#error').hidden=true
    $('#ok').disabled=true;$('#ok').textContent='连接中…'
    let entry=join?$('#code').value.trim():''
    const parsed=join&&(hosted||offlineApp)?inviteParts(entry):null
    if(offlineApp&&parsed){if(!parsed.key)return loginError('请输入房主发来的完整邀请链接');return androidCloudGo('?room='+parsed.code+'#pair='+parsed.key)}
    if(hosted){
      if(join&&!parsed)return loginError('请粘贴房主发来的完整邀请链接')
      if(parsed)entry=parsed.code
      pairInvite=parsed?.key||(join&&invited&&entry===linkCode&&pairKey(inKey)?inKey:'')
      pairMode=join?!!pairInvite:$('#pairRoom').classList.contains('selected')
      if(!pairMode)return loginError('请粘贴完整邀请链接，注意保留链接末尾的 #pair 部分。')
    }
    const remote=(isHost||portable||offlineApp)&&entry.match(remoteInvite)
    if((portable||offlineApp)&&!remote)return loginError('请粘贴游戏生成的完整异地邀请链接，不能只填房间号。')
    if(join&&!remote&&!/^\d{6}$/.test(entry))return loginError('请检查邀请链接或房间号')
    remoteHost=remote?remote[1].toLowerCase():''
    connect(join?{type:'join',code:remote?remote[2]:entry,name:prefs.name,look:localLook()}:{type:'create',mode:$('#onlineMode').value,name:prefs.name,bestOf:prefs.roomBest,look:localLook()})
  }
}
let selectedAddress='',shareProbe=0,renew=false,provider='alternate'
function updateNetwork(){
  const session=$('#session')
  if(!room){session.removeAttribute('data-quality');return}
  const joined=room.players.every(p=>p?.online)
  const total=cloudMode?latency:joined&&peerLatency&&latency?latency+peerLatency:0
  session.dataset.quality=connection!=='ready'||total>=650?'weak':total>=250?'fair':'good'
  $('#session span').textContent=connection!=='ready'?'重连中':total?'约 '+total+' ms':!joined?'等待中':'测延迟'
  session.title=total?'估计的双方往返延迟，点击查看详情':'房间详情'
  if($('#networkInfo'))$('#networkInfo').textContent=cloudMode?'服务器回包约 '+latency+' ms':'我到球房 '+(latency?latency+' ms':'测量中')+'　·　好友到球房 '+(peerLatency&&joined?peerLatency+' ms':joined?'测量中':'离线')
}
function checkInvite(origin){
  const ticket=++shareProbe
  const status=$('#publicCheck')
  if(!status)return
  const liveCheck=()=>ticket===shareProbe&&status.isConnected&&room?.shareUrl===origin&&modal==='room'
  const tryLoad=n=>{
    if(!liveCheck())return
    const image=new Image()
    const timer=setTimeout(()=>finish(false),4800)
    let done=false
    function finish(ok){
      if(done)return
      done=true;clearTimeout(timer);image.onload=image.onerror=null
      if(!liveCheck())return
      if(ok){status.textContent='已从本机通过公网加载游戏资源';status.className='reachable';return}
      if(n<3){setTimeout(()=>tryLoad(n+1),1600*(n+1));return}
      status.textContent='本机暂时打不开这个链接。若好友也打不开，请重新生成。'
      status.className='unreachable'
      if(!room.players[1]){
        const again=document.createElement('button')
        again.className='inline';again.textContent=room.alternate?'换线路重试':'重新生成链接'
        again.onclick=()=>{if(liveCheck()&&!room.players[1]){
          if(room.alternate)provider=origin.endsWith('.lhr.life')?'default':'alternate'
          renew=true;toggleShare(false)
        }}
        status.append(' ',again)
      }
    }
    image.referrerPolicy='no-referrer';image.onload=()=>finish(image.naturalWidth===192)
    image.onerror=()=>finish(false);image.src=origin+'/assets/icon192.png?check='+Date.now()
  }
  tryLoad(0)
}
function updateInviteTime(){
  if(!room?.shareUntil||!$('#countdown'))return
  const left=Math.max(0,Math.ceil((room.shareUntil-Date.now())/1000))
  $('#countdown').textContent='链接剩余 '+String(Math.floor(left/60)).padStart(2,'0')+'∶'+String(left%60).padStart(2,'0')
  $('#countdown').classList.toggle('urgent',left<300)
}
function lobby(feedback=''){
  if(!room)return
  let joined=room.players.every(Boolean)
  const remote=room.shareUrl||remoteHost
  const address=remote||(isHost?(lan.includes(selectedAddress)?selectedAddress:lan[0]):location.origin)
  const allowShare=!pairMode||auth.seat===0&&pairKey(pairInvite)
  const url=address&&allowShare?address+'/?room='+room.code+(pairMode?'#pair='+pairInvite:''):''
  const note=pairMode?(joined?'中断后请回到原浏览器，找回最近对局。':'把链接或口令发给好友，也可以扫码加入。'):cloudMode?'请使用完整的好友链接加入。':remote?'异地邀请已开启，链接最长有效 60 分钟。':waitingShare?'正在生成异地链接，请稍候…':isHost&&!address?'未检测到局域网地址，请连接 Wi-Fi 或开启异地邀请。':isQuick||location.protocol==='https:'?'请从邀请链接访问这个房间。':'同一网络可直接扫码。异地好友请先开启异地邀请。'
  const share=room.canShare
  const html='<div class="center"><small>'+modes[room.game.mode]+' · '+seriesName(room.bestOf)+' · 房间号</small><div class="room-code">'+room.code+'</div>'+
    (joined?'<p id="match"></p><small>第 '+gameNo()+' 局 · 本场胜局 '+room.wins.join(' − ')+'</small><div id="networkInfo"></div>':'<img class="qr" alt="房间邀请二维码" hidden>')+
    '<p>'+note+'</p>'+(url&&!waitingShare?'<span class="shareLink"></span>':'')+'</div>'+
    (isHost&&!remote&&!waitingShare&&lan.length>1?'<label class="field">局域网地址<select id="address"></select></label>':'')+
    (remote&&!joined?'<small id="publicCheck">正在检查公网链接…</small>':'')+
    (url&&!waitingShare?action(icon('copy')+(remote?'复制异地链接':isHost?'复制局域网链接':'复制邀请链接'),'copyLink'):'')+
    (share?action(icon('globe')+(waitingShare?'正在连接，点击取消':remote?'关闭异地邀请':'开启异地邀请'),'remote',''):'')+
    '<p class="error center" id="shareInfo" hidden></p><div class="pair"><button id="leave" class="danger">退出房间</button><button id="back">'+(joined?'返回球桌':'先看球桌')+'</button></div>'
  modalBox('room',joined?'房间详情':'等待好友加入',html)
  const card=document.createElement('div')
  card.className='roomPair'
  for(let i=0;i<2;i++){
    const p=room.players[i],look=lookAt(i)
    const el=document.createElement('div')
    el.className='roomRole'
    el.innerHTML='<i class="headpic"></i><span><strong></strong><small></small></span>'
    if(p){
      paintFace(el.querySelector('i'),look?.portrait??i)
      el.querySelector('strong').textContent=player(i)
      el.querySelector('small').textContent=room.away?.[i]?'暂离球桌':p.online?(cueSkins[look?.cue]?.name||'已就位'):'离线 · 保留座位'
    }else{
      el.querySelector('i').className='waiting';el.querySelector('i').textContent='+'
      el.querySelector('strong').textContent='等待加入';el.querySelector('small').textContent='好友座位'
    }
    card.append(el)
  }
  body.prepend(card)
  if(remote&&room.shareUntil){
    $('#shareInfo').insertAdjacentHTML('beforebegin','<div id="countdown"></div>')
    updateInviteTime()
  }
  if(remote&&!joined)checkInvite(remote)
  if(share&&remote&&!joined)$('#copyLink')?.insertAdjacentHTML('afterend','<p class="directHelp">好友打开游戏，进入「好友对战」→「加入房间」，粘贴整条链接。手机也可以扫码加入。</p>')
  if(joined){$('#match').hidden=true;updateNetwork()}
  if(joined&&room.releaseId&&auth.seat===0&&!room.players[1].online){
    const ticket=room.releaseId
    $('#shareInfo').insertAdjacentHTML('beforebegin',action('允许好友换设备接续','releaseGuest',''))
    $('#releaseGuest').onclick=()=>ask('释放离线座位？','旧设备将不能自动重连。下一位拿到当前邀请链接的人会接手好友的球位、比分和胜局。请只把链接给原来的好友。','确认释放',()=>{
      if(room?.releaseId===ticket&&isReady()===false&&auth?.seat===0){
        if(send({type:'release',code:room.code,token:auth.token,releaseId:ticket}))lobby('正在保留球局并释放座位…')
        else lobby('正在重连，请稍后再试')
      }else lobby('好友状态已变化，座位未释放')
    },()=>lobby())
  }
  if(feedback){$('#shareInfo').hidden=false;$('#shareInfo').textContent=feedback}
  if($('#address')){
    for(const a of lan)$('#address').add(new Option(a,a,false,a===address))
    $('#address').onchange=e=>{selectedAddress=e.target.value;lobby()}
  }
  if(url&&!waitingShare){
    $('.shareLink').textContent=url
    const nativeShare=pairMode&&/BreakAndroid\/1\.(?:8|9)\b/.test(navigator.userAgent)
    if((navigator.share||nativeShare)&&onPhone()&&auth.seat===0){
      $('#copyLink').insertAdjacentHTML('beforebegin',action(icon('people')+'分享给好友','inviteFriend',''))
      $('#inviteFriend').onclick=async()=>{
        if(nativeShare){
          if(!room||!pairKey(pairInvite))return
          location.assign('/share-break-invite?room='+room.code+'#pair='+pairInvite)
          return
        }
        try{await navigator.share({title:'BREAK 台球',text:'来打一局'+modes[room.game.mode]+(pairMode?'，点击链接加入':'吧，房间号 '+room.code),url})}
        catch(e){if(e.name!=='AbortError')$('#inviteFriend').textContent='请用下方按钮复制链接'}
      }
    }
    const img=$('.qr')
    if(img)toDataURL(url,{width:340,margin:2,color:{dark:'#07151b',light:'#ffffff'}}).then(src=>{img.src=src;img.hidden=false}).catch(()=>{})
    const copy=$('#copyLink')
    const copyText=async(btn,value,label)=>{
      try{
        if(!navigator.clipboard?.writeText)throw 0
        await navigator.clipboard.writeText(value)
        btn.innerHTML=icon('check')+'已复制'+label
      }catch{
        const field=document.createElement('textarea')
        field.style.cssText='position:fixed;left:0;bottom:0;opacity:0';field.value=value;body.append(field)
        field.focus();field.select()
        let ok=false
        try{ok=document.execCommand('copy')}catch{}
        field.remove()
        btn.textContent=ok?'已复制'+label:'长按复制'
        if(!ok&&label==='口令')$('#roomPhrase').hidden=false
      }
    }
    copy.onclick=()=>copyText(copy,url,'链接')
    if(pairMode&&auth.seat===0&&pairKey(pairInvite)){
      const phrase=compactInvite(room.code,pairInvite)
      const actions=document.createElement('div')
      actions.className='inviteActions'
      copy.before(actions)
      if($('#inviteFriend'))actions.append($('#inviteFriend'))
      actions.append(copy)
      copy.innerHTML=icon('copy')+'复制链接'
      const btn=Object.assign(document.createElement('button'),{type:'button',id:'copyCode',textContent:'复制口令',title:'聊天软件打不开链接时，把口令发给好友'})
      const label=Object.assign(document.createElement('span'),{id:'roomPhrase',textContent:phrase,hidden:true})
      actions.append(btn,label)
      btn.onclick=()=>copyText(btn,phrase,'口令')
    }
  }
  if(share)$('#remote').onclick=()=>{
    if(room.shareUrl||waitingShare){
      if(room.shareUrl&&joined)ask('关闭异地邀请？','使用异地链接的好友将断开连接。','关闭链接',()=>toggleShare(false),()=>lobby())
      else toggleShare(false)
    }else{
      ask('开启异地邀请？','将通过所选服务创建一个临时公网游戏链接，请只发给可信好友。链接最长有效 60 分钟，退出房间或关闭邀请后失效。','开启邀请',()=>toggleShare(true),()=>lobby())
      const option=document.createElement('label')
      option.className='field'
      option.innerHTML='连接线路<select id="provider"><option value="default">线路一 · Cloudflare</option>'+(room.alternate?'<option value="alternate">线路二 · localhost.run</option>':'')+'</select><small>链接打不开时可切换线路。临时服务可能提前断开。</small>'
      body.querySelector('.pair').before(option)
      if(!room.alternate)provider='default'
      $('#provider').value=provider
      $('#provider').onchange=e=>{provider=e.target.value}
    }
  }
  $('#back').onclick=closeModal
  $('#leave').onclick=()=>pairMode?departure(true):ask('退出房间？','本局会结束，邀请链接也将失效。','退出房间',()=>{send({type:'leave'});exitRoom('已返回大厅')},()=>lobby())
}
function toggleShare(enabled){
  waitingShare=enabled
  if(send({type:'share',code:room.code,token:auth.token,enabled,provider}))lobby()
  else {waitingShare=false;lobby('连接已中断，正在重连')}
}
function send(msg){
  if(!socket||socket.readyState!==1)return false
  socket.send(JSON.stringify(msg));return true
}
function disconnect(){
  const old=socket
  socket=null;clearTimeout(timer)
  if(old)old.close()
  connection='idle'
}
function returnToRoom(previous){
  if(!previous||auth||connection==='connecting'||connection==='retrying')return
  closeModal()
  auth=previous
  toast('正在恢复球房 '+previous.code)
  connect(auth)
}
function roomList(join){
  modalBox('roomList','最近对局','<div class="roomHistory"></div><p class="historyTip">显示上次离开时的比分。进入后自动更新，超过 24 小时无操作的房间会失效。</p>'+action('返回','roomListBack',''))
  $('#roomListBack').onclick=()=>onlineMenu(join)
  for(const row of recentRooms.list()){
    const btn=document.createElement('button')
    btn.dataset.rejoin=row.code
    const caption=document.createElement('span')
    const title=document.createElement('strong')
    title.textContent=row.opponent||'等待好友加入'
    const meta=document.createElement('small')
    meta.textContent=(modes[row.mode]||'好友对局')+' · '+row.code+(row.round?' · 第 '+row.round+' 局':'')
    caption.append(title,meta)
    const score=document.createElement('b')
    score.textContent=row.scores?row.scores[row.seat]+' ∶ '+row.scores[1-row.seat]:'返回'
    btn.append(caption,score,document.createElement('i'))
    btn.lastElementChild.textContent=row.winner!=null?'已结算':!row.opponent?'待加入':row.turn===row.seat?'你出杆':'对方出杆'
    btn.onclick=()=>returnToRoom(recentRooms.resume(row.code))
    $('.roomHistory').append(btn)
  }
}
function departure(fromDetails=false){
  if(!room||!pairMode)return
  modalBox('departure','离开球桌','<p>暂离会保留座位。回到「好友对战」可以接着打，房间连续 24 小时无操作后过期。</p>'+
    action('暂离，回大厅','pauseRoom')+'<div class="pair"><button id="cancel">继续打球</button><button class="danger" id="ok">结束双方对局</button></div>')
  $('#cancel').onclick=()=>fromDetails?lobby():closeModal()
  $('#ok').onclick=()=>{send({type:'leave'});exitRoom('已结束双方对局')}
  const hold=$('#pauseRoom')
  hold.onclick=async()=>{
    if(!room||!auth||hold.disabled)return
    if(kicking||pending||forecast){toast('请等这一杆同步后再暂离');return}
    const current=auth
    recentRooms.remember(current,room)
    hold.textContent='正在保留球位…'
    hold.disabled=$('#cancel').disabled=$('#ok').disabled=true
    const ctrl=new AbortController()
    const timeout=setTimeout(()=>ctrl.abort(),3800)
    let reply
    try{reply=await postTable({type:'pause',code:current.code},ctrl.signal)}catch{}finally{clearTimeout(timeout)}
    if(auth!==current||!room)return
    if(reply?.error)return exitRoom(reply.error)
    exitRoom(reply?.state?'已暂离，可从好友对战回来':'已保留本机入口，恢复网络后请重新进入',true)
  }
}
function exitRoom(msg,park=false){
  if(!park&&room&&(!cloudMode||pairMode)&&room.players[1]&&g.winner===null&&g.shots)recordMatch()
  if(!park&&auth?.pair)recentRooms?.forget(auth.code)
  cancelGesture();forecast=0;manual=false;disconnect();clearTimeout(aimTimer);clearTimeout(lookTimer)
  try{
    sessionStorage.removeItem(ownerKey('break-seat'))
    if(!park&&auth&&JSON.parse(localStorage.getItem(ownerKey('break-last-seat')))?.code===auth.code&&!msg?.includes('另一窗口'))localStorage.removeItem(ownerKey('break-last-seat'))
  }catch{}
  auth=null;room=null;remoteHost='';cloudMode=pairMode=false;pairInvite=pairFeed='';waitingShare=renew=false;pending=false;latency=peerLatency=0
  closeModal()
  if(savedGame){
    g=savedGame.g;aim=savedGame.aim;shot=savedGame.shot
    savedGame=null;drag=placement=remoteTarget=null;kicking=0;seenResult=''
    if(shot)origin=performance.now()-shot.tick*1000/120/(shot.playbackRate||1)
  }
  forgetLink()
  notice('');refresh()
  showHome()
  if(msg)toast(msg)
}
function loginError(msg){
  if(auth)return exitRoom(msg)
  disconnect()
  if(modal!=='online')return toast(msg)
  $('#error').textContent=msg;$('#error').hidden=false
  $('#ok').disabled=false;$('#ok').textContent=$('#code')?'加入房间':'创建房间'
}
function acceptState(data){
  // Unversioned tables and clips were created with the pre-1.5 ball sizes.
  if(data.game)data.game.geometry??=1
  if(data.lastShot?.before)data.lastShot.before.geometry??=1
  if(data.lastShot?.after)data.lastShot.after.geometry??=1
  const was=room, initial=!was, next=!!was&&was.round!==data.round
  const arrived=!was?.players[1]&&data.players[1]
  const resolved=was&&data.game.shots>was.game.shots
  const placed=was&&!resolved&&!data.busy&&data.seq!==was.seq&&!next
  const alreadyRolling=!!(shot&&data.active&&(was?.active?.seq===data.active.seq||forecast===data.active.seq))
  room=data
  if(hosted&&auth&&(initial||next||resolved||arrived)){
    if(pairMode)recentRooms.remember(auth,data)
    try{localStorage.setItem(ownerKey('break-last-seat'),JSON.stringify({...auth,seen:Date.now()}))}catch{}
  }
  if(initial||next)sessionKey=recordKey()
  if(pairMode&&next&&was.game.winner===null&&was.game.shots&&was.players[1]){
    enqueueRecord(makeRecord({key:was.rackId,game:was.game,seat:auth.seat,opponent:player(1-auth.seat),kind:'friend',shot:lastShot,series:seriesName(was.bestOf),number:was.matchRound}))
  }
  if(initial||!was?.players[auth.seat]?.online)syncLook()
  if(initial||next){
    g=structuredClone(data.game);initialAim();if(!myTurn())aim.power=0;shot=drag=placement=null;kicking=0;pending=false
    seenResult='';notice('')
    if(modal==='online'||modal==='result'||next)closeModal()
  }
  if(data.lastShot){
    const {before,input,after}=data.lastShot
    lastShot={before,input,after:after??data.game,shooter:player(before.turn)}
  }
  if(!isReady()){cancelGesture();peerLatency=0}
  if(data.busy){
    forecast=0
    if(!alreadyRolling){
      g=structuredClone(data.game);beginShot(data.active,data.active.elapsed)
    }
  }else if(!forecast||data.seq>=forecast||!isReady()){
    if(forecast&&data.seq<forecast){forecast=0;shot=null}
    g=structuredClone(data.game)
    if(resolved||shot||initial&&g.winner!==null)finished()
    else if(placed){pending=false;aim.angle=defaultAngle();sendAim()}
    else if(initial&&g.shots)aim.angle=defaultAngle()
  }
  if(arrived){
    if(modal==='room')closeModal()
    if(!data.busy&&!g.shots)notice('好友已就位 · '+player(g.turn)+' 开球')
  }
  if(pairMode&&was&&!!was.away?.[1-auth.seat]!==!!data.away?.[1-auth.seat])
    notice(data.away?.[1-auth.seat]?'好友暂离球桌 · 座位已保留':'好友已回到球桌',false,2400)
  if(was?.players[1]&&!data.players[1]&&auth.seat===0)lobby('座位已释放。请让好友用新设备重新加入。')
  if(!data.players[1]&&initial)lobby()
  else if(modal==='room'&&!(was?.players[1]&&!data.players[1]))lobby()
  else if(modal==='result'&&g.winner!==null&&!resolved)result()
  if(data.rematch[1-auth.seat]&&!was?.rematch[1-auth.seat]&&!dialog.open)
    notice('对方申请重新开局，可点击「同意重开」',false,4300)
  if(next){notice('第 '+gameNo()+' 局 · '+player(g.turn)+' 开球');sendAim()}
  else if(initial&&data.game.shots&&data.game.winner===null&&!data.busy)
    notice('对局已恢复 · '+(myTurn()?'轮到你击球':'等待好友击球'),false,2100)
  if((initial||arrived)&&canAct())sendAim()
  refresh()
}
function receive(m){
  switch(m.type){
    case 'joined':
      if(!savedGame){stashLocal();savedGame={g,shot,aim}}
      stopAI();botEnabled=false;puzzle=null;drill=null;practiceHistory=[];revealTable()
      auth={type:'resume',code:m.code,seat:m.seat,token:m.token,remoteHost,pair:cloudMode&&pairMode}
      if(hosted)forgetLink()
      try{
        sessionStorage.setItem(ownerKey('break-seat'),JSON.stringify(auth))
        localStorage.setItem(ownerKey('break-last-seat'),JSON.stringify({...auth,seen:Date.now()}))
      }catch{}
      clearTimeout(timer);connection='ready';retry=0;pending=false
      latency=peerLatency=0;pingGame();break
    case 'state':acceptState(m);break
    case 'look':
      if(room&&[0,1].includes(m.seat)&&room.players[m.seat]&&m.look){
        room.players[m.seat].look=m.look
        syncVenue();refresh()
        if(modal==='room')lobby()
      }
      break
    case 'reaction':showReaction(m);break
    case 'shot':
      room.busy=true;room.seq=m.seq;room.active=m;room.rematch=[false,false]
      if(forecast===m.seq&&m.seat===auth.seat&&shot){forecast=0;refresh()}
      else{forecast=0;g=structuredClone(room.game);beginShot(m)}
      break
    case 'aim':
      if(!myTurn()&&!moving()){
        remoteTarget=m;aim.power=m.power;aim.spinX=m.spinX;aim.spinY=m.spinY
        drawPower();queue()
      }
      break
    case 'pong':
      latency=clamp(Date.now()-m.t,1,30000);peerLatency=m.peerMs||0
      if(room&&connection==='ready')updateNetwork()
      break
    case 'share':
      waitingShare=false;room.shareUrl=m.url;room.shareUntil=m.shareUntil||0
      if(renew){renew=false;if(!m.url&&!room.players[1]&&modal==='room'){toggleShare(true);break}}
      if(modal==='room')lobby(m.message)
      else toast(m.message||'异地链接已生成，请点击房间复制链接')
      break
    case 'closed':exitRoom(m.message);break
    case 'error':
      if(m.reason==='release'&&room){lobby(m.message);break}
      if(!auth||connection!=='ready')loginError(m.message)
      else{
        if(forecast){forecast=0;shot=inFlight=null;g=structuredClone(room.game)}
        pending=false;notice(m.message,true);refresh()
      }
      break
  }
}
let deviceSeat=''
function currentSeat(){
 if(deviceSeat)return deviceSeat
 try{deviceSeat=localStorage.getItem('break-private-room-seat')||''}catch{}
 if(!pairKey(deviceSeat)){
 deviceSeat=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('')
 try{localStorage.setItem('break-private-room-seat',deviceSeat)}catch{}
 }
 return deviceSeat
}
async function postTable(msg,signal){
  const quick=pairMode
  const payload={...msg,seatKey:currentSeat(),...(msg.type==='join'?{invite:pairInvite}:{})}
  const r=await fetch('/api/quick',{method:'POST',credentials:'same-origin',cache:'no-store',signal,headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),keepalive:msg.type==='leave'})
  if(r.status===401||r.redirected)return {error:'请检查在线球房地址'}
  if(!r.ok)throw Error('连接失败')
  const data=await r.json()
  if(quick&&!signal?.aborted&&['create','join','resume'].includes(msg.type)){
    if(pairKey(data.feed))pairFeed=data.feed
    if(pairKey(data.invite))pairInvite=data.invite
  }
  return data
}
function connect(message){
  disconnect()
  connection=auth?'retrying':'connecting'
  const socketHost=remoteHost?remoteHost.replace('https://','wss://'):(location.protocol==='https:'?'wss://':'ws://')+location.host
  if((portable||offlineApp)&&(!remoteHost||!remoteInvite.test(remoteHost+'/?room='+message.code)))return loginError('请重新粘贴好友分享的完整链接。')
  cloudMode=hosted&&!remoteHost
  if(!cloudMode)pairMode=false
  else if(message.type==='resume')pairMode=!!message.pair
  if(cloudMode&&!pairMode)return loginError('请使用房主分享的完整邀请链接。')
  const ws=socket=cloudMode?cloudSocket({sdk:null,post:postTable}):(portable||offlineApp)?new WebSocket(socketHost+'/ws','break.guest.'+message.code):new WebSocket(socketHost+'/ws')
  timer=setTimeout(()=>{if(ws===socket&&connection!=='ready')ws.close()},remoteHost||isQuick||offlineApp||cloudMode?22000:9000)
  ws.onopen=()=>{if(ws===socket)send(message)}
  ws.onmessage=e=>{if(ws===socket)receive(JSON.parse(e.data))}
  ws.onclose=()=>{
    if(ws!==socket)return
    clearTimeout(timer);socket=null
    if(!auth)return loginError('无法连接球房，请检查网络后重试')
    connection='retrying';waitingShare=renew=false;pending=false;kicking=0
    if(!room&&retry>=2){
      disconnect()
      auth=null;pairMode=cloudMode=false;pairInvite=pairFeed=''
      closeModal();showHome()
      toast('暂时无法重连，稍后可从好友对战返回原房间')
      return
    }
    cancelGesture()
    if(forecast){forecast=0;shot=inFlight=null;g=structuredClone(room.game)}
    refresh()
    timer=setTimeout(()=>{if(auth)connect(auth)},Math.min(6000,800*1.6**retry++))
  }
}
function pingGame(){if(auth&&connection==='ready')send({type:'ping',t:Date.now(),rtt:latency})}
setInterval(pingGame,4000)
setInterval(()=>{if(room&&!document.hidden){if(!isReady())updateTip();if(modal==='room')updateInviteTime()}},1000)
window.addEventListener('pagehide',()=>{cancelGesture();stashLocal()})
window.addEventListener('pageshow',e=>{
  if(!auth||!e.persisted)return
  cancelGesture()
  if(room){connection='retrying';refresh()}
  connect(auth)
})
window.addEventListener('online',()=>{if(auth&&connection==='retrying')connect(auth)})
document.addEventListener('visibilitychange',()=>{if(!document.hidden){queue();scheduleAI();if(auth)send({type:'ping',t:Date.now()})}})
sound.mute(prefs.silent)
initializeAccount()
homeInfo()
initialAim()
try{
  let previous=JSON.parse(sessionStorage.getItem(ownerKey('break-seat')))
  if(!previous&&(invited||new URLSearchParams(location.search).has('resume'))){
    const last=JSON.parse(localStorage.getItem(ownerKey('break-last-seat')))
    if(last&&((invited&&last.code===linkCode&&last.seat===1)||(!invited&&last.seat===0))&&Date.now()-last.seen<86400000)previous=last
  }
  if(previous?.token&&(!invited||(previous.code===linkCode&&(!hosted||!!previous.pair===pairKey(inKey))))&&(!hosted||previous.pair)){
    if(previous.remoteHost&&(isHost||portable||offlineApp)&&remoteInvite.test(previous.remoteHost+'/?room='+previous.code))remoteHost=previous.remoteHost
    if(!previous.remoteHost||remoteHost)auth=previous
  }
}catch{}
refresh()
if(auth&&(!hosted||auth.pair))connect(auth)
else if(invited)onlineMenu(true)
else if(enterFriends)onlineMenu(false)
else document.body.classList.remove('invite')
