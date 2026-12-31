import { WIDTH, HEIGHT, pockets, radius, strike, step } from '../shared/physics.mjs'
import { targets, canPlaceCue, resolveShot } from '../shared/rules.mjs'

const levels = {
  easy:   { trials: 5,  error: .036,  contact: .46, pace: .14,  position: 0,  choice: 34 },
  normal: { trials: 7,  error: .014,  contact: .37, pace: .075, position: 16, choice: 11 },
  hard:   { trials: 18, error: .0017, contact: .29, pace: .018, position: 39, choice: 2 }
}
const clamp = (x, lo, hi) => Math.max(lo, Math.min(x, hi))
const dist = (a,b) => Math.hypot(b.x-a.x, b.y-a.y)
const angle = (a,b) => Math.atan2(b.y-a.y, b.x-a.x)
const rails = [['x',0], ['y',0], ['x',WIDTH], ['y',HEIGHT]]

// A short replay of the actual engine catches scratches, kisses, illegal
// combinations and wrong-colour pots that pure line geometry misses.
function replay(g, input) {
  const next = { ...g, scores:[...g.scores], groups:[...g.groups],
    bestBreak:[...g.bestBreak], balls:g.balls.map(b => ({ ...b })) }
  if (input.place) Object.assign(next.balls.find(b => !b.id), input.place)
  const shot = strike(next.balls, input, g.mode, g.geometry)
  while (!step(next.balls, shot)) {}
  resolveShot(next, shot)
  return { next, shot }
}

function clear(balls, a, b, ignore, diameter) {
  const dx=b.x-a.x, dy=b.y-a.y, length2=dx*dx+dy*dy
  for (const p of balls) {
    if (!p.id || p.id===ignore || p.pocketed) continue
    const along=clamp(((p.x-a.x)*dx+(p.y-a.y)*dy)/(length2||1),0,1)
    if ((p.x-a.x-along*dx)**2 + (p.y-a.y-along*dy)**2 < diameter**2-.001) return false
  }
  return true
}

// Mirror the destination behind a cushion. Tangential velocity is preserved
// better than normal velocity, so the apparent depth is slightly increased.
function kick(a, b, rail, r) {
  const [axis, edge] = rail, other = axis==='x' ? 'y' : 'x'
  const line = edge ? edge-r : r
  const near=Math.abs(a[axis]-line), far=Math.abs(b[axis]-line)
  if (Math.min(near,far)<3) return null
  const t=near/(near+far*.985/.807)
  const u=a[other]+(b[other]-a[other])*t
  const length=axis==='x' ? HEIGHT : WIDTH
  if (u<r*3.25 || u>length-r*3.25 || (axis==='y' && Math.abs(u-WIDTH/2)<r*3.1)) return null
  return { [axis]:line, [other]:u }
}

// Offset tight rail cuts into the pocket mouth to clear its near jaw.
function pocketAim(ball, p, r) {
  let {x,y}=p
  const dx=ball.x-x, dy=ball.y-y
  if (x!==WIDTH/2) {
    if (Math.abs(dx)>3*Math.abs(dy)) y+=Math.sign(dy)*r
    if (Math.abs(dy)>3*Math.abs(dx)) x+=Math.sign(dx)*r
  } else if (Math.abs(dx)>Math.abs(dy)) x-=Math.sign(dx)*r*.7
  return {x,y}
}

// Approximate the rolling resistance term in physics.mjs, then invert the
// cue's nonlinear power curve. Leave a little speed to carry past the jaws.
function potPower(approach, travel, cosine) {
  const objectSpeed=Math.sqrt(274*travel)+.17*travel+66
  const start=Math.sqrt((objectSpeed/cosine)**2+274*approach)+.207*approach
  return clamp((Math.sqrt(490000+5600*start)-700)/2800,.23,.91)
}

function layout(g) {
  const ids=targets(g)
  return g.balls.filter(b => ids.includes(b.id))
}

function opportunity(g, r) {
  const cue=g.balls.find(b => !b.id)
  let best=0
  for (const b of layout(g)) {
    for (const p of pockets) {
      const d=dist(b,p), ux=(p.x-b.x)/d, uy=(p.y-b.y)/d
      const ghost={x:b.x-2*r*ux, y:b.y-2*r*uy}
      const walk=dist(cue,ghost)
      const cos=((ghost.x-cue.x)*ux+(ghost.y-cue.y)*uy)/(walk||1)
      const quality=cos-.00052*walk-.00067*d
      if (quality<=best || ghost.x<r || ghost.x>WIDTH-r || ghost.y<r || ghost.y>HEIGHT-r) continue
      if (clear(g.balls,cue,ghost,b.id,2*r) && clear(g.balls,b,p,b.id,2*r)) best=quality
    }
  }
  return best
}

export function planBotShot(game, difficulty='normal') {
  const skill=Object.hasOwn(levels,difficulty) ? levels[difficulty] : levels.normal
  const {balls,mode,turn}=game, r=radius(mode,game.geometry), d=2*r
  const legal=layout(game), cue=balls.find(b => !b.id)
  const pool=mode!=='snooker'
  if (!legal.length) return {angle:0,power:.35,spinX:0,spinY:0}
  // Reproducible variation makes worker retries return the same decision.
  let seed=1979+game.shots*3341+turn*233
  for (const b of balls) if (!b.pocketed) seed=Math.imul(seed^Math.round(b.x*31+b.y*113),16777619)
  const random=()=>((seed=Math.imul(1664525,seed)+1013904223)>>>0)/4294967296
  const opening=pool && game.shots===0 && !game.ballInHand && legal.some(b=>b.id===1 && b.x===750 && b.y===250)
  const options=[], fallback=[]
  function add(list, from, point, power, quality, spinY=0, travel=dist(from,point), cosine=1) {
    const input={angle:angle(from,point), power, spinX:0, spinY}
    if (from!==cue) input.place={x:from.x,y:from.y}
    list.push({input, quality:quality+random()*skill.choice, travel, cosine})
  }

  const origins=[cue]
  if (game.ballInHand && !pool) {
    for (const x of [127,151,174,197]) for (let y=180;y<=320;y+=20) {
      if (canPlaceCue(game,x,y)) origins.push({x,y})
    }
  }
  if (opening) {
    for (const y of [250,251,249,254,246]) {
      add(options,cue,{x:750,y},.84+random()*.145,80,-.08)
    }
  } else {
    // For each open pocket, find the cue-ball centre at object impact.
    for (const b of legal) for (const p of pockets) {
      const end=pocketAim(b,p,r)
      if (!clear(balls,b,end,b.id,d)) continue
      const travel=dist(b,end), ux=(end.x-b.x)/travel, uy=(end.y-b.y)/travel
      const ghost={x:b.x-ux*d,y:b.y-uy*d}
      if (ghost.x<r || ghost.x>WIDTH-r || ghost.y<r || ghost.y>HEIGHT-r) continue
      const starts=origins.slice()
      if (game.ballInHand && pool) {
        for (const length of [112,57,27]) for (const offset of [0, .43,-.43, .84,-.84]) {
          const x=ghost.x-length*(ux*Math.cos(offset)-uy*Math.sin(offset))
          const y=ghost.y-length*(uy*Math.cos(offset)+ux*Math.sin(offset))
          if (canPlaceCue(game,x,y)) starts.push({x,y})
        }
      }
      let best
      for (const from of starts) {
        const approach=dist(from,ghost)
        const cosine=((ghost.x-from.x)*ux+(ghost.y-from.y)*uy)/(approach||1)
        if (cosine<.31 || !clear(balls,from,ghost,b.id,d)) continue
        const mouth=p.x===WIDTH/2 ? Math.abs(uy) : Math.min(Math.abs(ux),Math.abs(uy))*1.65
        const colour=game.phase==='color' ? (b.id-5)*3 : 0
        const quality=56*cosine+16*mouth+colour-.056*travel-.044*approach-Math.max(0,85-approach)*.13
        if (!best || quality>best.quality) best={from,approach,cosine,quality}
      }
      if (best) {
        const {from,approach,cosine,quality}=best
        add(options,from,ghost,potPower(approach,travel,cosine),quality,0,approach,cosine)
      }
    }
  }
  // When a direct cut is impractical, experienced players can bank the
  // object ball off one cushion. Avoid banking back through the same jaw.
  if (skill.position && !opening && options.length<2) {
    for (const b of legal) for (const p of pockets) for (const rail of rails) {
      if (p[rail[0]]===rail[1]) continue
      const via=kick(b,p,rail,r)
      if (!via || !clear(balls,b,via,b.id,d) || !clear(balls,via,p,b.id,d)) continue
      const out=dist(b,via), ux=(via.x-b.x)/out, uy=(via.y-b.y)/out
      const ghost={x:b.x-ux*d,y:b.y-uy*d}
      const approach=dist(cue,ghost), travel=out+dist(via,p)*1.4
      const cosine=((ghost.x-cue.x)*ux+(ghost.y-cue.y)*uy)/(approach||1)
      if (cosine<.46 || !clear(balls,cue,ghost,b.id,d)) continue
      const quality=35*cosine-.029*travel-.037*approach
      add(options,cue,ghost,potPower(approach,travel,cosine),quality,-.04,approach,cosine)
    }
  }
  // If nothing pots, play a firm legal safety. Thin contacts and kick shots
  // also let the bot escape most snookers, including a hidden final ball.
  if (!opening) for (const b of legal) {
    const starts=origins.slice()
    if (game.ballInHand && pool) for (let i=0;i<12;i++) {
      const a=i*Math.PI/6, x=b.x+98*Math.cos(a), y=b.y+98*Math.sin(a)
      if (canPlaceCue(game,x,y)) starts.push({x,y})
    }
    for (const from of starts) {
      const theta=angle(from,b), length=dist(from,b)
      for (const cut of [0,.46,-.46,.8,-.8]) {
        const a=theta+Math.asin(cut*d/Math.max(length,d))
        const walk=Math.max(.05,length*Math.cos(a-theta)-d*Math.sqrt(1-cut*cut))
        const aim={x:from.x+Math.cos(a)*walk,y:from.y+Math.sin(a)*walk}
        if (!clear(balls,from,aim,b.id,d)) continue
        add(fallback,from,aim,.46+length*.00017+random()*.11,31-length*.023-Math.abs(cut)*7,-.09,length)
      }
      for (const rail of rails) {
        const via=kick(from,b,rail,r)
        if (!via || !clear(balls,from,via,b.id,d) || !clear(balls,via,b,b.id,d)) continue
        const walk=dist(from,via)+dist(via,b)
        add(fallback,from,via,clamp(.54+.00019*walk,.60,.88),13-walk*.015,0,walk)
      }
    }
  }
  const byScore=(a,b)=>b.quality-a.quality
  options.sort(byScore)
  fallback.sort(byScore)
  const tests=options.slice(0,skill.trials)
  // Vary pace and follow/draw to choose where the cue ball will finish.
  if (!opening && skill.position) {
    for (const candidate of options.slice(0,skill.trials/4)) {
      for (const spinY of [-.68,.57]) {
        if (tests.length>=skill.trials) break
        const power=Math.min(.93,candidate.input.power*(spinY<0?1.23:1.1))
        tests.push({...candidate,input:{...candidate.input,power,spinY}})
      }
    }
  }
  tests.push(...fallback.slice(0,Math.max(2,skill.trials-tests.length)))
  // A completely screened cue can require multiple rails. Probe changing
  // directions, never a motionless pass or exactly the previous failed line.
  const target=legal[0]||{x:500,y:250}
  if (!tests.length) {
    const start=angle(cue,target)
    for (let i=0;i<skill.trials;i++) {
      const a=start+(i ? 2.4*i+random()*.2 : 0)
      add(tests,cue,{x:cue.x+Math.cos(a),y:cue.y+Math.sin(a)},.67+random()*.16,-5)
    }
  }
  let winner, high=-Infinity
  for (const test of tests) {
    const {input,quality}=test
    const {next,shot}=replay(game,input)
    const keep=next.turn===turn
    let score=.33*quality
    if (next.winner!==null) score+=next.winner===turn ? 4000 : -4000
    else if (next.foul) score-=500+(shot.firstHit ? 0 : 45)+(shot.potted.includes(0)?65:0)
    else {
      if (keep) score+=160+Math.max(1,next.scores[turn]-game.scores[turn])*(pool?15:10)
      if (skill.position) score+=(keep?1:-.68)*skill.position*opportunity(next,r)
      score-=shot.tick*.012
    }
    if (score>high) { high=score; winner=test }
  }
  if (opening) return winner.input
  const {input,travel,cosine}=winner
  // Keep skill in the shot itself. Even at long range, aim within a
  // fraction of the visible ball and tighten the bound on grazing cuts.
  // Do not consult the score or the length of a player's current run.
  const spread=Math.min(skill.error,skill.contact*d*cosine/Math.max(d,travel))
  const actual={ ...input, angle:input.angle+spread*(random()-random()),
    power:clamp(input.power*(1+skill.pace*(random()-random())),.19,.98) }
  const {next}=replay(game,actual)
  return next.foul || next.winner===1-turn ? input : actual
}
