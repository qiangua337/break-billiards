// Input distances are CSS pixels along the visible table, not device pixels.
// Keep them independent of pointer sampling frequency and refresh rate.
import {radius,previewShot,aimContact,pocketRadius,pockets} from '../shared/physics.mjs'
import {canPlaceCue} from '../shared/rules.mjs'
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n))
const radians=Math.PI/180

// After a direction reversal, absorb the skin rolling back over a touch
// surface. A reversal large enough to be intentional takes effect immediately.
export function steady(track,x,slop){
  const prev=track.value??0
  if(x===prev)return x
  if(!x||prev*x<0){
    track.direction=0
    return track.value=x
  }
  const direction=Math.sign(x-prev)
  if(track.direction&&track.direction!==direction&&Math.abs(x-prev)<=slop)return prev
  track.direction=direction
  return track.value=x
}

export function pullPower(track,delta,offAxis,release=false,now=performance.now()){
  const mobile=track.touch
  const cancel=mobile&&Math.abs(offAxis)>track.margin-(track.cancelled?14:0)
  track.cancelled=cancel
  if(cancel||(mobile&&delta<8)){
    track.value=track.direction=track.lastPower=0
    track.changedAt=null
    return 0
  }
  const distance=clamp(delta,0,track.span)
  const held=track.changedAt!=null&&now-track.changedAt>=65
  if(mobile&&track.value&&(release||held)&&Math.abs(distance-track.value)<=(release?5:4.5)){
    return track.lastPower
  }
  const old=track.value
  const raw=steady(track,distance,mobile?4.5:0)/track.span
  if(old!==track.value)track.changedAt=now
  // More thumb travel at the very bottom end; full strokes stay predictable.
  const force=mobile&&raw<.45?raw*(1-.23*(1-raw/.45)**2):raw
  return track.lastPower=Math.round(force*100)
}

export function wheelTurn(distance,scale=1){
  const pixels=Math.abs(distance)
  // The first 20 px are a precision band. A longer sweep covers wider angles;
  // returning to the starting point always recovers the original direction.
  const wide=Math.max(0,pixels-20)
  return Math.sign(distance)*(.011*pixels+.00083*wide*wide)*radians*scale
}
export const fineTurn=(count,scale=1)=>radians*scale*(count<4?.03:count<12?.075:.17)
export function degrees(angle){
  return (Math.round(((angle/radians%360+360)%360)*100)%36000/100).toFixed(2)+'°'
}

export function touchedObject(g,x,y,scale,coreOnly=false){
  const r=radius(g.mode,g.geometry)
  let choice=null,closest=r+3/scale
  for(const b of g.balls){
    if(!b.id||b.pocketed)continue
    const gap=Math.hypot(x-b.x,y-b.y)
    if(gap<=closest){closest=gap;choice=b}
  }
  const cue=g.balls[0]
  if((coreOnly||Math.hypot(x-cue.x,y-cue.y)*scale<17)&&closest>r*.78)return null
  return choice
}
export function tapAngle(g,base,x,y,scale){
  const cue=g.balls[0],choice=touchedObject(g,x,y,scale)
  if(!choice&&Math.hypot(x-cue.x,y-cue.y)*scale<17)return base
  if(choice){x=choice.x;y=choice.y}
  return Math.atan2(y-cue.y,x-cue.x)
}

// Snap only a small, visually ambiguous overlap. Never cross an object ball,
// pull a deep scratch out of a pocket, or bypass a game placement check.
export function placementAt(g,x,y,scale,touch){
  const ok=canPlaceCue(g,x,y)
  if(ok||!touch||!g.ballInHand||!Number.isFinite(x+y))return {x,y,ok}
  const r=radius(g.mode,g.geometry),limit=Math.min(r*.82,10/scale)
  const edge=pocketRadius(g.mode,g.geometry)
  let u=x,v=y
  function push(cx,cy,min){
    const dx=u-cx,dy=v-cy,d=Math.hypot(dx,dy)
    if(d<min&&d>0){
      u=cx+dx*(min+.04)/d;v=cy+dy*(min+.04)/d
    }
  }
  for(let pass=0;pass<5;pass++){
    u=clamp(u,r,1000-r);v=clamp(v,r,500-r)
    if(g.mode==='snooker'){
      u=Math.min(u,200)
      const len=Math.hypot(u-200,v-250)
      if(len>82){u=200+(u-200)*81.99/len;v=250+(v-250)*81.99/len}
    }
    for(const p of pockets)push(p.x,p.y,edge)
    for(const b of g.balls)if(b.id&&!b.pocketed)push(b.x,b.y,r*2)
    if(Math.hypot(u-x,v-y)>limit)break
    if(canPlaceCue(g,u,v))return {x:u,y:v,ok:true,snapped:true}
  }
  return {x,y,ok:false}
}
export function dragAngle(d,dx,dy){
  // Use the initial tangent rather than atan2 of the moving finger.
  // Linear near the initial touch; accelerate gently for a broad sweep.
  const s=dx*d.tx+dy*d.ty
  const magnitude=Math.abs(s)
  const px=steady(d,magnitude<2?0:s,2.5)
  const tail=Math.max(0,Math.abs(px)-25)
  return d.base+Math.sign(px)*(.107*Math.abs(px)+.0012*tail*tail)*radians*d.scale
}

export function minimumContact(g,angle){
  const hit=aimContact(g.balls,g.mode,angle,g.geometry)
  if(!hit.obj)return 0
  let lo=1,hi=100
  while(lo<hi){
    const mid=(lo+hi)>>1
    const p=previewShot(g.balls,g.mode,{angle,power:mid/100},g.geometry)
    if(p.reachable)hi=mid
    else lo=mid+1
  }
  return lo
}
