import test from 'node:test'
import assert from 'node:assert/strict'
import { planBotShot } from '../app/shared/bot.mjs'
import { createGame, placeCue, resolveShot, targets } from '../app/shared/rules.mjs'
import { strike, step } from '../app/shared/physics.mjs'

function position(mode, points) {
  const g=createGame(mode)
  g.shots=3
  for (const b of g.balls) {
    if (points[b.id]) [b.x,b.y]=points[b.id]
    else b.pocketed=true
  }
  return g
}

function run(g, difficulty) {
  const snapshot=structuredClone(g)
  const input=planBotShot(g,difficulty)
  assert.deepEqual(g,snapshot)
  assert.ok(Number.isFinite(input.angle))
  assert.ok(input.power>0 && input.power<=1)
  assert.ok(Math.abs(input.spinX)<=1 && Math.abs(input.spinY)<=1)
  if (input.place) assert.ok(placeCue(g,input.place.x,input.place.y))
  const shot=strike(g.balls,input,g.mode,g.geometry)
  while (!step(g.balls,shot)) {}
  resolveShot(g,shot)
  return {input,shot}
}

test('worker retry is reproducible, defaults to normal, and accepts an immutable game', () => {
  const g=createGame('eight')
  for (const b of g.balls) Object.freeze(b)
  for (const value of Object.values(g)) if (Array.isArray(value)) Object.freeze(value)
  Object.freeze(g)
  assert.deepEqual(planBotShot(g), planBotShot(g,'normal'))
})

test('kick out of a blocked nine-ball position without hitting the screen first', () => {
  const g=position('nine',{0:[150,250],1:[700,250],2:[438,250],9:[850,134]})
  const {shot}=run(g,'hard')
  assert.equal(shot.firstHit,1)
  assert.ok(shot.rails>=1)
  assert.equal(g.foul,'')
})

test('free cue placement in nine-ball sets up a direct shot at the lowest number', () => {
  const g=position('nine',{0:[100,250],1:[478,300],9:[780,160]})
  g.ballInHand=true
  const {input,shot}=run(g,'hard')
  assert.ok(input.place)
  assert.equal(shot.firstHit,1)
  assert.ok(shot.potted.includes(1))
  assert.equal(g.foul,'')
})

test('with a winning cut available, the AI hits the required 1 first and pockets 9 instead', () => {
  const g=position('nine',{0:[100,250],1:[478,300],9:[780,125]})
  g.ballInHand=true
  const {input,shot}=run(g,'hard')
  assert.ok(input.place)
  assert.equal(shot.firstHit,1)
  assert.deepEqual(shot.potted,[9])
  assert.equal(g.foul,'')
  assert.equal(g.winner,0)
})

test('snooker respects the D and chooses the more valuable open colour', () => {
  const g=position('snooker',{0:[160,250],1:[800,250],7:[340,365],12:[860,424]})
  g.ballInHand=true
  g.phase='color'
  const {input,shot}=run(g,'hard')
  const {x,y}=input.place
  assert.ok(x<=200 && Math.hypot(x-200,y-250)<=82)
  assert.equal(shot.firstHit,12)
  assert.equal(g.scores[0],7)
  assert.deepEqual(targets(g),[1])
})

test('pot success increases with skill on the same long, thin-margin black', () => {
  const successes=[]
  for (const level of ['easy','normal','hard']) {
    let won=0
    for (let trial=1;trial<=48;trial++) {
      const g=position('eight',{0:[385,211],8:[725,365],11:[637,220]})
      g.groups=['solid','stripe']
      g.shots=trial
      const {shot}=run(g,level)
      assert.equal(shot.firstHit,8)
      if (g.winner===0) won++
    }
    successes.push(won)
  }
  const [easy,normal,hard]=successes
  assert.ok(easy+5<normal && normal+5<hard && hard>=42, successes.join(', '))
})

test('common nine-ball breaks leave playable replies without scripted misses', () => {
  const rallies={easy:[],normal:[],hard:[]}
  for (const power of [.55,.65,.75,.85,1]) {
    const start=createGame('nine')
    const opening=strike(start.balls,{angle:0,power},start.mode)
    while (!step(start.balls,opening)) {}
    resolveShot(start,opening)
    assert.equal(start.turn,1)
    for (const level of Object.keys(rallies)) {
      const g=structuredClone(start)
      while (g.turn===1 && g.winner===null) {
        const target=targets(g)[0], before=structuredClone(g)
        const {input,shot}=run(g,level)
        assert.deepEqual(input,planBotShot(before,level))
        assert.equal(shot.firstHit,target)
        assert.equal(g.foul,'')
        assert.ok(g.shots<=10)
      }
      rallies[level].push(g.shots-1)
    }
  }
  // Check aggregate difficulty, not a fixed cap on any individual streak.
  for (const level of ['easy','normal']) {
    const runs=rallies[level]
    assert.ok(runs.some(shots=>shots>1),level)
    assert.ok(runs.reduce((sum,n)=>sum+n,0)<runs.length*3,level+' '+runs)
  }
  assert.ok(rallies.hard.some(shots=>shots>=7))
})

test('all competitive modes and levels finish complete games without stalling', () => {
  for (const level of ['easy','normal','hard']) for (const mode of ['eight','nine','snooker']) {
    const g=createGame(mode)
    let blanks=0
    while (g.winner===null && g.shots<120) {
      const {shot}=run(g,level)
      blanks=shot.firstHit===null ? blanks+1 : 0
      assert.ok(blanks<4)
    }
    assert.notEqual(g.winner,null,level+' '+mode)
  }
})
