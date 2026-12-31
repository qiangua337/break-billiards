import test from 'node:test'
import assert from 'node:assert/strict'
import { puzzles, makePuzzle } from '../app/assets/puzzles.mjs'
import { targets, resolveShot } from '../app/shared/rules.mjs'
import { validPlacement, strike, step } from '../app/shared/physics.mjs'
import { planBotShot } from '../app/assets/planner.mjs'

// Independent, reproducible lines from the normal aiming controls. No game
// state is changed between strokes except by the actual engine and rules.
const winningLines={
  'eight-1':[[-.49588,44]],
  'eight-2':[[-1.76788,34],[-.29313,39]],
  'eight-3':[[-.96249,58],[2.55769,40]],
  'nine-1':[[.32211,52]],
  'nine-2':[[-1.04889,41],[-2.60117,45],[.87932,44],[-.49068,45]],
  'nine-3':[[-.98429,67]],
  'snooker-1':[[-1.73012,32]],
  'snooker-2':[[2.68128,53],[-.88674,39]],
  'snooker-3':[[-.66489,47],[2.29553,43],[-2.66869,50],[2.067,37]]
}
function play(game,input) {
  const shot=strike(game.balls,input,game.mode,game.geometry)
  while (!step(game.balls,shot)) {}
  resolveShot(game,shot)
  return shot
}

test('three distinct tiers per discipline, all slots isolated and legal',()=>{
  assert.equal(new Set(puzzles.map(p=>p.id)).size,puzzles.length)
  for (const mode of ['eight','nine','snooker']) {
    assert.deepEqual(puzzles.filter(p=>p.mode===mode).map(p=>p.level),[1,2,3])
  }
  for (const puzzle of puzzles) {
    const g=makePuzzle(puzzle.id)
    assert.equal(g.mode,puzzle.mode)
    assert.ok(g.shots>=1 && puzzle.title && puzzle.goal && puzzle.hint)
    assert.equal(g.turn,0)
    assert.equal(g.winner,null)
    assert.ok(targets(g).length)
    assert.ok(!g.balls[0].pocketed)
    assert.ok(g.stats.every(s=>s.attempts===0 && s.fouls===0))
    for (const b of g.balls) if (!b.pocketed) assert.ok(validPlacement(g.balls,b.x,b.y,g.mode,b.id),puzzle.id)
    if (g.mode==='eight') {
      assert.deepEqual(g.scores,g.groups.map(group=>g.balls.filter(b=>b.id && b.id!==8 && b.pocketed && (b.id<8)===(group==='solid')).length))
    }
    if (g.mode==='nine') assert.equal(g.scores[0]+g.scores[1],g.balls.filter(b=>b.pocketed).length)
    g.scores[0]=900
    g.balls[0].x=-1
    assert.ok(makePuzzle(puzzle.id).scores[0]<900 && makePuzzle(puzzle.id).balls[0].x>0)
  }
  assert.throws(()=>makePuzzle('bad-id'),RangeError)
})

for (const puzzle of puzzles) {
  test(puzzle.id+' can be won with a clean run under the regular rules',()=>{
    const game=makePuzzle(puzzle.id)
    for (const [angle,percent] of winningLines[puzzle.id]) {
      assert.equal(game.turn,0)
      assert.equal(game.winner,null)
      const legal=targets(game)
      const shot=play(game,{angle,power:percent/100})
      assert.ok(legal.includes(shot.firstHit))
      assert.equal(game.foul,'')
      assert.ok(shot.potted.length)
      if (puzzle.id==='nine-1') {
        assert.equal(shot.firstHit,6)
        assert.deepEqual(shot.potted,[9])
      }
      if (puzzle.id==='eight-2' && shot.firstHit===13) {
        assert.deepEqual([game.balls[13].x,game.balls[13].y],[500,0])
        assert.ok(game.balls[0].y<250)
      }
      if (puzzle.id==='nine-3') {
        assert.ok(shot.railIds.includes(0))
        assert.equal(shot.firstHit,7)
        assert.ok(shot.potted.includes(9))
      }
      if (puzzle.id==='eight-3' && shot.firstHit===4) assert.ok(shot.railIds.includes(4))
    }
    assert.equal(game.winner,0)
    assert.equal(game.stats[0].fouls,0)
    assert.equal(game.stats[0].successful,winningLines[puzzle.id].length)
    if (game.mode==='snooker') assert.ok(game.scores[0]>game.scores[1])
  })
}

test('ordinary AI can take the other seat in every puzzle',()=>{
  for (const p of puzzles) {
    const g=makePuzzle(p.id)
    g.turn=1
    const legal=targets(g)
    const shot=play(g,planBotShot(g))
    assert.ok(legal.includes(shot.firstHit),p.id)
    assert.equal(g.stats[1].attempts,1)
  }
})
