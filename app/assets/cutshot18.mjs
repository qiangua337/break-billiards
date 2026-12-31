import {pockets, radius, aimContact, previewShot, strike, step} from '../shared/physics.mjs'
import {targets, resolveShot} from '../shared/rules.mjs'

// An option is a suggestion for a stationary table, not an instruction to
// strike. Only consider the selected legal ball, never a whole-rack search.
function selectable(g,id){
  if(!g || g.winner!==null || ![0,1].includes(g.turn) ||
     !['eight','nine','snooker','practice'].includes(g.mode) ||
     !Number.isInteger(id) || id<=0 || !Array.isArray(g.balls) ||
     g.balls.length>16 || g.balls[0]?.id!==0 || g.balls[0].pocketed ||
     !Number.isSafeInteger(g.shots) || g.shots<0 ||
     ![g.scores,g.groups,g.bestBreak].every(a=>Array.isArray(a)&&a.length===2))return false
  let removed=false
  for(let i=0;i<g.balls.length;i++){
    const b=g.balls[i]
    if(!b || b.id!==i || !Number.isFinite(b.x) || !Number.isFinite(b.y) ||
       b.x<0 || b.x>1000 || b.y<0 || b.y>500 || b.vx!==0 || b.vy!==0)return false
    if(b.pocketed)removed=true
  }
  return (g.shots>0||removed) && targets(g).includes(id)
}

function lineToPocket(g,ball,pocket,r){
  const cue=g.balls[0]
  const dx=pocket.x-ball.x,dy=pocket.y-ball.y
  const distance=Math.hypot(dx,dy)
  if(distance<r)return
  // Place a ghost cue ball exactly one diameter behind the object.
  const ax=ball.x-cue.x-2*r*dx/distance,ay=ball.y-cue.y-2*r*dy/distance
  if(ax*dx+ay*dy<=0)return
  const angle=Math.atan2(ay,ax)
  if(aimContact(g.balls,g.mode,angle,g.geometry).obj?.id!==ball.id)return
  // The engine's preview includes blockers, cushion noses and rolling
  // resistance. A full-power miss rules out this entire direct path.
  const reaches=percent=>{
    const ray=previewShot(g.balls,g.mode,{angle,power:percent/100},g.geometry)
    return ray.obj?.id===ball.id && ray.exits.some(e=>e.id===ball.id && e.pocket===pocket)
  }
  if(!reaches(100))return
  let low=5, high=100
  while(low<high){
    const mid=(low+high)>>1
    if(reaches(mid))high=mid
    else low=mid+1
  }
  // Allow a small margin for a real pull. Try a gentler option only when
  // extra speed causes trouble elsewhere on the table.
  const suggested=Math.min(100,low+5)
  for(const percent of [suggested,low]){
    const power=percent/100
    if(verified(g,ball.id,pocket,angle,power))return {angle,power}
    if(suggested===low)break
  }
}

function verified(g,id,pocket,angle,power){
  // Only the simulation copy may move, score or respot. A colour can be
  // respotted by the snooker rules, so check its actual drop before scoring.
  const next={...g,balls:g.balls.map(b=>({...b})),scores:[...g.scores],
    groups:[...g.groups],bestBreak:[...g.bestBreak],stats:null}
  const shot=strike(next.balls,{angle,power,spinX:0,spinY:0},g.mode,g.geometry)
  while(!shot.done){
    step(next.balls,shot)
    if(shot.firstHit!==null && shot.firstHit!==id)return false
    if(shot.potted.includes(0)||shot.railIds.includes(id))return false
    for(const e of shot.events){
      if(e.type==='hit' && e.id && e.other && (e.id===id||e.other===id))return false
    }
  }
  const target=next.balls[id]
  if(shot.firstHit!==id || !shot.potted.includes(id) ||
      target.x!==pocket.x || target.y!==pocket.y)return false
  resolveShot(next,shot)
  return !next.foul && (next.winner===null||next.winner===g.turn)
}

export function pocketOptions(g,id){
  if(!selectable(g,id))return []
  const choices=[],ball=g.balls[id],r=radius(g.mode,g.geometry)
  for(let index=0;index<pockets.length;index++){
    const option=lineToPocket(g,ball,pockets[index],r)
    if(option)choices.push({index,...option})
  }
  return choices
}
