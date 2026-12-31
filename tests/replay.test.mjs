import test from 'node:test'
import assert from 'node:assert/strict'
import { createGame, resolveShot } from '../app/shared/rules.mjs'
import { strike, step, createRack } from '../app/shared/physics.mjs'
import { buildReplay } from '../app/assets/replay.mjs'

test('replays seek forward and backward to the exact physics step without touching either saved game', () => {
  for (const mode of ['eight','nine','snooker']) {
    const before=createGame(mode)
    const original=structuredClone(before)
    const input={angle:mode==='snooker'?-.08:.002,power:.924,spinX:-.2,spinY:.1}
    const game=structuredClone(before)
    const shot=strike(game.balls,input,mode,game.geometry)
    const states=[]
    while (!shot.done) {
      step(game.balls,shot)
      states.push(structuredClone(game.balls))
    }
    resolveShot(game,shot)
    const after=structuredClone(game)
    const clip=buildReplay(before,input,after)
    assert.equal(clip.steps,shot.tick)
    assert.equal(clip.first?.id??null,shot.firstHit)
    assert.deepEqual(clip.pots.map(item=>item.id),shot.potted)
    assert.deepEqual(clip.sample(0),original)
    assert.deepEqual(clip.sample(clip.duration),game)
    for (const tick of [clip.steps,1,10,Math.floor(clip.steps/2),3,clip.steps-1]) {
      assert.deepEqual(clip.sample(clip.cueTicks+tick).balls,states[tick-1])
    }
    assert.ok(clip.path(0,clip.duration).length>1)
    assert.deepEqual(clip.path(0,0),[])
    assert.deepEqual(before,original)
    assert.deepEqual(after,game)
  }
})

test('nine-ball replay reads unversioned archives at their original diameter and new games at 29 units',()=>{
  for(const [version,angle,steps,pots,white] of [
    [1,.18461665763251972,404,[7,9],[376.3661671596249,306.78127000612824]],
    [2,.412,400,[3,9],[428.24120123083486,133.89550085905276]]
  ]) {
    const before=createGame('nine')
    before.shots=1
    before.turn=1
    before.ballInHand=true
    before.balls=createRack('nine',version)
    Object.assign(before.balls[0],{x:700,y:244.75})
    if(version===1)delete before.geometry
    const original=structuredClone(before)
    const clip=buildReplay(before,{angle,power:1})
    assert.equal(clip.steps,steps)
    assert.equal(clip.first.id,1)
    assert.deepEqual(clip.pots.map(p=>p.id),pots)
    assert.deepEqual(clip.settled.scores,[0,2])
    assert.equal(clip.settled.winner,1)
    const cue=clip.settled.balls[0]
    assert.ok(Math.hypot(cue.x-white[0],cue.y-white[1])<1e-6)
    assert.deepEqual(before,original)
  }
})

test('shows scratch as a pocket event before the white ball is restored for the opponent', () => {
  const before=createGame('eight')
  const clip=buildReplay(before,{angle:-Math.PI*.75,power:.65})
  assert.equal(clip.first,null)
  assert.equal(clip.pots[0].id,0)
  const when=clip.pots[0].tick
  assert.equal(clip.sample(when-1).balls[0].pocketed,false)
  assert.equal(clip.sample(when).balls[0].pocketed,true)
  assert.equal(clip.settled.foul,'白球落袋')
  assert.equal(clip.sample(clip.duration).balls[0].pocketed,false)
  assert.equal(clip.settled.ballInHand,true)
})

test('pot and first contact have distinct markers and the final score follows the saved result', () => {
  const before=createGame('nine')
  for (const ball of before.balls) if (ball.id>0 && ball.id!==9) ball.pocketed=true
  Object.assign(before.balls[9],{x:750,y:375})
  Object.assign(before.balls[0],{x:500,y:250})
  const input={angle:Math.atan2(125,250),power:.58}
  const clip=buildReplay(before,input)
  assert.equal(clip.first.id,9)
  assert.equal(clip.pots[0].id,9)
  assert.ok(clip.pots[0].tick>clip.first.tick)
  assert.deepEqual(clip.settled.scores,[1,0])
  assert.equal(clip.settled.winner,0)
  const after=structuredClone(clip.settled)
  after.message='回放结算'
  assert.equal(buildReplay(before,input,after).settled.message,after.message)
})
