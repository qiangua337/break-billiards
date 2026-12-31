import assert from 'node:assert/strict'
import { test } from 'node:test'
import {createPractice,practiceLayouts} from '../app/assets/lab19.mjs'
import {step,strike,validPlacement} from '../app/shared/physics.mjs'
import {resolveShot,targets,placeCue} from '../app/shared/rules.mjs'
import {pocketOptions} from '../app/assets/cutshot18.mjs'

function play(g,angle,power){
  const shot=strike(g.balls,{angle,power},g.mode,g.geometry)
  while(!step(g.balls,shot))assert.ok(shot.tick<=5400)
  resolveShot(g,shot)
  assert.equal(g.turn,0)
  assert.equal(g.scores[1],0)
  assert.equal(g.ballInHand,g.winner===null)
  return shot
}

test('Every free practice table starts with independent legal spots and zero score',()=>{
  assert.deepEqual(practiceLayouts.map(d=>d.id),['straight','cut','position','combo','break'])
  assert.deepEqual(createPractice(),createPractice('straight'))
  assert.throws(()=>createPractice('missing'),RangeError)
  for(const {id,tip,power} of practiceLayouts){
    const g=createPractice(id)
    assert.equal(g.mode,'practice')
    assert.equal(g.message,tip)
    assert.equal(g.winner,null)
    assert.deepEqual(g.scores,[0,0])
    assert.equal(g.balls.length,16)
    assert.equal(g.shots,0)
    assert.ok(power>0&&power<=100)
    for(const b of g.balls){
      if(!b.pocketed)assert.ok(validPlacement(g.balls,b.x,b.y,g.mode,b.id,g.geometry))
    }
    assert.ok(placeCue(g,20,250))
    assert.notEqual(g.balls[0].x,createPractice(id).balls[0].x)
  }
})

test('All five previewed lines work at the suggested centre-ball power',()=>{
  const lines={
    straight:[1,-.463647609],cut:[5,.352368106],position:[3,-.778595547],
    combo:[9,.321750554],break:[10,0]
  }
  for(const {id,power} of practiceLayouts){
    const g=createPractice(id),[goal,angle]=lines[id]
    const shot=play(g,angle,power/100)
    assert.ok(!shot.potted.includes(0))
    assert.ok(shot.potted.includes(goal),id)
    assert.equal(g.scores[0],shot.potted.length)
    if(id==='combo')assert.equal(shot.firstHit,4)
    if(id==='straight'||id==='cut')assert.equal(g.winner,0)
    if(id==='position'){
      const next=pocketOptions(g,2).find(o=>o.index===5)
      assert.ok(next)
      play(g,next.angle,next.power)
      assert.equal(g.winner,0)
      assert.deepEqual(g.scores,[2,0])
    }
  }
})

test('A soft miss leaves the white free and the same objects available',()=>{
  const g=createPractice('break')
  const live=targets(g)
  assert.equal(live.length,15)
  play(g,0,.09)
  assert.deepEqual(targets(g),live)
  assert.deepEqual(g.scores,[0,0])
  assert.equal(g.shots,1)
  assert.ok(placeCue(g,320,200))
})
