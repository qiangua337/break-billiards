import {targets, targetLabel} from '../shared/rules.mjs'

const colors=['#e22e43','#f6d13e','#34c678','#aa623c','#2d8fff','#ff87bf','#21202b']
const pool=['','#fcce35','#3d7aff','#f73545','#995ceb','#fa7826','#30bc78','#a64141','#161826','#ffda4c']
const node=(name,text='')=>{
  const n=document.createElement('span')
  n.className=name;n.textContent=text
  return n
}

// Keep contiguous ranges together. Even a nearly full group can generally
// list its remaining numbers in one short, unambiguous line.
function numbers(ids){
  const groups=[]
  for(let i=0;i<ids.length;){
    const first=ids[i++]
    while(i<ids.length && ids[i]===ids[i-1]+1)i++
    groups.push(first===ids[i-1]?first:first+'–'+ids[i-1])
  }
  return groups.join(' ')
}
function target(g,i){
  const active=i===g.turn
  if(g.mode==='eight'){
    const group=g.groups[i]
    if(!group)return {label:!g.shots?(active?'开球':'待分组'):'未分组',extra:active&&g.shots?'避开黑八':''}
    const stripe=group==='stripe'
    const ids=g.balls.filter(b=>b.id&&b.id!==8&&!b.pocketed&&(b.id>8)===stripe).map(b=>b.id).sort((a,b)=>a-b)
    if(!ids.length)return {label:'打黑八',ink:pool[8]}
    return {label:stripe?'花色':'全色',extra:numbers(ids),left:ids.length,ink:pool[1],stripe}
  }
  if(!active)return g.mode==='snooker'?{label:'最高 '+g.bestBreak[i],hint:'单杆最高 '+g.bestBreak[i]+' 分'}:null
  const id=targets(g)[0]
  if(!id)return null
  if(g.mode==='nine')return {label:'先碰 '+id+' 号',ink:pool[id],stripe:id===9}
  if(g.mode!=='snooker')return null
  if(g.phase==='color')return {label:'任选彩球',rainbow:true}
  if(g.phase==='black')return {label:'黑球决胜',ink:colors[6]}
  return {label:targetLabel(g).replace(' · ',' '),ink:colors[Math.max(0,id-6)]}
}
function showTarget(row,info){
  const {label,extra,left,stripe,ink,rainbow}=info
  row.classList.add('s18-aim')
  row.replaceChildren()
  if(ink||rainbow){
    const ball=node('s18-ball'+(stripe?' stripe':rainbow?' colors':''))
    if(ink)ball.style.setProperty('--ball',ink)
    ball.setAttribute('aria-hidden','true')
    row.append(ball)
  }
  row.append(node('s18-label',label))
  if(extra){
    const list=node('s18-list',extra)
    if(left){
      list.dataset.length=extra.length>8?'long':extra.length>5?'medium':'short'
      row.append(list,node('s18-left','余'+left))
    }else row.append(node('s18-note',extra))
  }
  row.title=info.hint||(left?label+'球还剩 '+left+' 颗，'+extra+' 号':label+(extra?' · '+extra:''))
  row.setAttribute('aria-label',row.title)
}
// Called after the standard turn text and the score have settled. Leave the
// game's connection, practice and end-of-rack messages intact.
export function updateScoreboard(g,{seat=0,ready=true,moving=false,online=false}={}){
  const board=document.getElementById('scoreboard')
  if(!board)return
  const playing=ready&&g.mode!=='practice'&&g.winner==null
  for(let i=0;i<2;i++){
    const tile=document.getElementById('p'+i),data=tile.querySelector('.pdata')
    tile.classList.toggle('s18-high',g.scores[i]>=100||tile.querySelector('.score').textContent.length>2)
    let badge=data.querySelector('.s18-turn')
    if(!badge){
      const head=node('s18-head')
      badge=node('s18-turn')
      data.prepend(head)
      head.append(data.querySelector('strong'),badge)
      data.classList.add('s18-data')
    }
    const row=data.querySelector('.details')
    row.classList.remove('s18-aim')
    row.removeAttribute('aria-label')
    row.removeAttribute('title')
    badge.hidden=!playing || g.turn!==i
    if(!badge.hidden){
      const own=i===seat
      badge.textContent=own?'你打':'在打'
      badge.title=own?'你的回合':online?'对方回合':'电脑回合'
      badge.setAttribute('aria-label',badge.title)
    }
    if(!playing)continue
    if(moving){
      if(g.mode==='snooker'&&i!==g.turn)showTarget(row,target(g,i))
      continue
    }
    let info=target(g,i)
    if(g.ballInHand&&i===g.turn){
      const free=g.mode==='snooker'?'D 区':'自由球'
      const what=(info?.label||'').replace('先碰 ','').replace(' 号','号').split(' ')[0]
      info={label:free+(what?' '+what:'')}
    }
    if(info)showTarget(row,info)
  }
}
