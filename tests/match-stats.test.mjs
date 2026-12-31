import test from 'node:test'
import assert from 'node:assert/strict'
import {createGame, resolveShot} from '../app/shared/rules.mjs'
import {planBotShot} from '../app/assets/planner.mjs'

function award(g,firstHit,...potted){
  for(const id of potted)g.balls[id].pocketed=true
  resolveShot(g,{firstHit,potted,railAfterHit:true,rails:2})
}
test('a two-ball pot counts as one successful stroke, foul ends run without credit',()=>{
  const g=createGame('eight')
  award(g,1,1,9)
  assert.equal(g.stats[0].successful,1)
  assert.deepEqual(g.groups,[null,null])
  award(g,3,3)
  assert.equal(g.stats[0].longest,2)
  assert.deepEqual(g.scores,[2,1])
  award(g,10,10)
  assert.equal(g.stats[0].fouls,1)
  assert.equal(g.stats[0].run,0)
  assert.equal(g.stats[0].attempts,3)
  assert.equal(g.stats[1].attempts,0)
  assert.equal(g.stats[0].successful,2)
})
test('snooker penalty benefits opponent, not an attempted or successful stroke for opponent',()=>{
  const g=createGame('snooker')
  award(g,null)
  assert.deepEqual(g.scores,[0,4])
  assert.deepEqual(g.stats.map(x=>[x.attempts,x.successful,x.fouls]),[[1,0,1],[0,0,0]])
  award(g,1,1);award(g,12,12)
  assert.equal(g.bestBreak[1],8)
  assert.equal(g.stats[1].longest,2)
})
test('coaching and planning are side-effect free even after group assignment',()=>{
  const g=createGame('eight')
  award(g,1,1)
  award(g,2,2)
  const prior=structuredClone(g)
  for (const d of ['easy','normal','hard'])planBotShot(g,d)
  assert.deepEqual(g,prior)
})
