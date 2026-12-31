import {test} from 'node:test'
import assert from 'node:assert/strict'
import {pocketOptions} from '../app/assets/cutshot18.mjs'
import {createGame,resolveShot} from '../app/shared/rules.mjs'
import {pockets,strike,step} from '../app/shared/physics.mjs'
import {makePuzzle} from '../app/assets/puzzles.mjs'

function table(mode='nine',id=1){
  const g=createGame(mode)
  g.shots=2
  for(const b of g.balls)b.pocketed=!!b.id&&b.id!==id
  Object.assign(g.balls[0],{x:400,y:320})
  Object.assign(g.balls[id],{x:650,y:250})
  return g
}

function replay(g,id,plan){
  assert.ok(Number.isInteger(plan.index)&&pockets[plan.index])
  assert.ok(plan.power>=.05&&plan.power<=1)
  assert.equal(Math.round(plan.power*100)/100,plan.power)
  const next=structuredClone(g)
  const shot=strike(next.balls,{...plan,spinX:0,spinY:0},next.mode,next.geometry)
  while(!step(next.balls,shot)){}
  assert.equal(shot.firstHit,id)
  assert.ok(!shot.potted.includes(0)&&shot.potted.includes(id))
  assert.ok(!shot.railIds.includes(id))
  const {x,y}=next.balls[id]
  assert.deepEqual({x,y},pockets[plan.index])
  resolveShot(next,shot)
  assert.equal(next.foul,'')
  assert.ok(next.winner===null||next.winner===g.turn)
  return next
}

test('Cut options: both open corners hit the selected ball and drop directly with real rules',()=>{
  for(const mode of ['eight','nine','snooker','practice'])for(const geometry of [1,2]){
    const g=table(mode)
    g.geometry=geometry
    const original=structuredClone(g)
    const options=pocketOptions(g,1)
    assert.deepEqual(options.map(o=>o.index),[2,5])
    for(const option of options)replay(g,1,option)
    assert.deepEqual(pocketOptions(g,1),options)
    assert.deepEqual(g,original)
  }
})

test('Cut options: shipped puzzles use exact table positions, including the final black',()=>{
  for(const [name,id,index] of [['eight-1',8,2],['eight-2',13,1],['nine-2',6,1],['snooker-1',12,1],['snooker-2',11,3]]){
    const g=makePuzzle(name),original=structuredClone(g)
    const plan=pocketOptions(g,id).find(o=>o.index===index)
    assert.ok(plan,name)
    const next=replay(g,id,plan)
    if(['eight-1','snooker-1'].includes(name))assert.equal(next.winner,g.turn)
    assert.deepEqual(g,original)
  }
  assert.deepEqual(pocketOptions(makePuzzle('nine-3'),7),[])
  assert.deepEqual(pocketOptions(makePuzzle('eight-3'),4),[])
})

test('Cut options: no break, invalid target, unavailable seat or unsettled layout is simulated',()=>{
  for(const mode of ['eight','nine','snooker','practice'])assert.deepEqual(pocketOptions(createGame(mode),1),[])
  for(const g of [null,{}, {...table(),winner:1},{...table(),groups:null},{...table(),turn:4}])
    assert.deepEqual(pocketOptions(g,1),[])
  for(const id of [0,-1,20,2,.5,null,'1'])assert.deepEqual(pocketOptions(table(),id),[])
  for(const change of [{vx:1},{vy:NaN},{x:Infinity},{y:-10},{pocketed:true}]){
    const g=table()
    Object.assign(g.balls[0],change)
    assert.deepEqual(pocketOptions(g,1),[])
  }
  const g=table('eight',2)
  g.groups=['stripe','solid']
  assert.deepEqual(pocketOptions(g,2),[])
  const n=table('nine',2)
  Object.assign(n.balls[1],{x:100,y:80,pocketed:false})
  assert.deepEqual(pocketOptions(n,2),[])
})

test('Cut options: a spot in colour phase scores and respots without modifying the original rack',()=>{
  const g=table('snooker',7),before=g.balls[7].x
  assert.deepEqual(pocketOptions(g,7),[])
  g.phase='color'
  g.turn=1
  const plan=pocketOptions(g,7).find(o=>o.index===2)
  assert.ok(plan)
  const next=replay(g,7,plan)
  assert.equal(next.scores[1],2)
  assert.equal(next.balls[7].pocketed,false)
  assert.equal(g.balls[7].x,before)
})

test('Cut options exclude obstructed approaches and object lines',()=>{
  const g=table()
  Object.assign(g.balls[2],{x:520,y:288,pocketed:false})
  assert.deepEqual(pocketOptions(g,1),[])
  Object.assign(g.balls[2],{x:825,y:125})
  assert.deepEqual(pocketOptions(g,1).map(o=>o.index),[5])
})

test('Cut options reject a clear object path when the cue scratches off the rail',()=>{
  const g=table()
  Object.assign(g.balls[0],{x:100,y:110})
  Object.assign(g.balls[1],{x:200,y:80})
  const balls=structuredClone(g.balls)
  const shot=strike(balls,{angle:-.5293266777626253,power:.78},g.mode,g.geometry)
  while(!step(balls,shot)){}
  assert.deepEqual(shot.potted,[0,1])
  assert.ok(!pocketOptions(g,1).some(o=>o.index===5))
})
