import test from 'node:test'
import assert from 'node:assert/strict'
import { createGame, resolveShot, placeCue, canPlaceCue, targets, targetLabel, rulesText } from '../app/shared/rules.mjs'
import { validPlacement, snookerSpots } from '../app/shared/physics.mjs'

const ball = (g, id) => g.balls.find(b => b.id === id)
const play = (g, firstHit, potted = [], railAfterHit = true) => {
  for (const id of potted) {
    assert.equal(ball(g, id).pocketed, false, 'Cannot pot a missing ball ' + id)
    ball(g, id).pocketed = true
  }
  return resolveShot(g, { firstHit, potted, railAfterHit, rails: +railAfterHit })
}
const spots = (g, id) => {
  const b = ball(g, id)
  assert.equal(b.pocketed, false)
  assert.ok(validPlacement(g.balls, b.x, b.y, g.mode, id), 'No overlap after spotting ' + id)
}

test('all modes have serializable state and a visible objective', () => {
  for (const mode of ['practice', 'eight', 'nine', 'snooker']) {
    const g = createGame(mode)
    assert.ok(rulesText(mode).length)
    assert.ok(targetLabel(g).length)
    assert.ok(targets(g).length)
    assert.equal(g.winner, null)
    assert.deepEqual(JSON.parse(JSON.stringify(g)), g)
  }
})

test('eight ball keeps open break, uses first eligible pot to assign groups, scores both sides', () => {
  const g = createGame('eight')
  assert.equal(targets(g).length, 14)
  play(g, 1, [8, 9])
  spots(g, 8)
  assert.deepEqual(g.groups, [null, null])
  assert.deepEqual(g.scores, [0, 0])
  assert.equal(g.turn, 0)
  play(g, 4, [10, 3])
  assert.deepEqual(g.groups, ['stripe', 'solid'])
  assert.deepEqual(g.scores, [2, 1])
  assert.deepEqual(targets(g), [11, 12, 13, 14, 15])
  play(g, 11, [5])
  assert.deepEqual(g.scores, [2, 2])
  assert.equal(g.turn, 1)
  assert.equal(g.foul, '')
  play(g, 12, [1])
  assert.equal(g.turn, 0)
  assert.deepEqual(g.scores, [2, 3])
  assert.equal(g.ballInHand, true)
  play(g, 11, [11, 12, 13, 14, 15])
  assert.deepEqual(targets(g), [8])
  play(g, 8, [8])
  assert.deepEqual(g.scores, [8, 3])
  assert.equal(g.winner, 0)
  assert.deepEqual(targets(g), [])
  const final = structuredClone(g)
  resolveShot(g, { firstHit: null, potted: [] })
  assert.deepEqual(g, final)
})

test('eight ball is lost if the black is pocketed together with the last group ball or the cue', () => {
  for (const scratch of [true, false]) {
    const g = createGame('eight')
    play(g, 1)
    play(g, 1, [1, 2, 3, 4, 5, 6])
    if (scratch) {
      play(g, 7, [7])
      play(g, 8, [8, 0])
    } else play(g, 7, [7, 8])
    assert.equal(g.winner, 0)
    assert.ok(g.foul)
  }
})

test('fouls grant a movable cue until the next shot and validate the table', () => {
  const g = createGame('eight')
  assert.equal(placeCue(g, 200, 200), false)
  play(g, 1, [], false)
  assert.ok(g.foul)
  assert.equal(g.turn, 1)
  for (const [x, y] of [[NaN, 100], [Infinity, 100], [100, 600], [0, 0], [ball(g, 2).x, ball(g, 2).y]]) {
    assert.equal(placeCue(g, x, y), false)
  }
  assert.equal(placeCue(g, 100, 100), true)
  assert.equal(placeCue(g, 300, 300), true)
  play(g, 1, [1])
  assert.equal(g.ballInHand, false)
  play(g, 2, [0])
  spots(g, 0)
  assert.equal(g.turn, 0)
  assert.equal(g.ballInHand, true)
})

test('nine ball uses the pre-shot lowest ball and allows a winning combination', () => {
  const g = createGame('nine')
  play(g, 1, [1, 3, 4])
  assert.deepEqual(targets(g), [2])
  assert.deepEqual(g.scores, [3, 0])
  play(g, 9, [9])
  spots(g, 9)
  assert.equal(g.turn, 1)
  assert.equal(g.winner, null)
  play(g, 2, [9], false)
  assert.deepEqual(g.scores, [3, 1])
  assert.equal(g.winner, 1)
  const b = play(createGame('nine'), 1, [9])
  assert.equal(b.winner, 0)
})

test('nine ball restores both balls on an illegal win with a blocked cue spot', () => {
  const g = createGame('nine')
  Object.assign(ball(g, 3), { x: 250, y: 250 })
  play(g, 1, [9, 0])
  spots(g, 0)
  spots(g, 9)
  assert.equal(g.winner, null)
  assert.equal(g.turn, 1)
  assert.equal(g.ballInHand, true)
  assert.deepEqual(g.scores, [0, 0])
})

test('snooker six-red maximum break, color respots and ordered clearance', () => {
  const g = createGame('snooker')
  for (let red = 1; red <= 6; red++) {
    assert.ok(targets(g).includes(red))
    play(g, red, [red], false)
    assert.deepEqual(targets(g), [7, 8, 9, 10, 11, 12])
    play(g, 12, [12], false)
    spots(g, 12)
  }
  assert.equal(g.phase, 'clearance')
  assert.deepEqual(g.scores, [48, 0])
  for (let id = 7; id <= 12; id++) {
    assert.deepEqual(targets(g), [id])
    play(g, id, [id], false)
    assert.equal(ball(g, id).pocketed, true)
  }
  assert.equal(g.winner, 0)
  assert.deepEqual(g.scores, [75, 0])
  assert.equal(g.breakScore, 75)
  assert.deepEqual(g.bestBreak, [75, 0])
})

test('snooker fouls, D placement and blocked spots for multiple colors', () => {
  const g = createGame('snooker')
  play(g, 1, [1, 2], false)
  assert.deepEqual(g.scores, [2, 0])
  play(g, 8, [], false)
  assert.equal(g.turn, 1)
  assert.equal(g.foul, '')
  assert.equal(g.breakScore, 0)
  assert.equal(g.phase, 'red')
  Object.assign(ball(g, 4), snookerSpots[12])
  Object.assign(ball(g, 5), { x: 160, y: 274 })
  play(g, 11, [3, 0, 12, 11], false)
  assert.equal(g.turn, 0)
  assert.deepEqual(g.scores, [9, 0])
  assert.equal(g.ballInHand, true)
  assert.equal(ball(g, 3).pocketed, true)
  for (const id of [0, 11, 12]) spots(g, id)
  assert.equal(canPlaceCue(g, 201, 250), false)
  assert.equal(canPlaceCue(g, 100, 250), false)
  assert.equal(placeCue(g, 152, 220), true)
  play(g, null)
  assert.deepEqual(g.scores, [9, 4])
  assert.equal(g.ballInHand, false)
})

test('snooker rejects a wrong color, restores colors on fouls and handles the last red', () => {
  const g = createGame('snooker')
  play(g, 2, [1, 2, 3, 4, 5, 6])
  play(g, 8, [10])
  assert.deepEqual(g.scores, [6, 5])
  assert.equal(g.phase, 'clearance')
  spots(g, 10)
  play(g, 7, [7, 8])
  assert.deepEqual(g.scores, [10, 5])
  assert.deepEqual(targets(g), [7])
  spots(g, 7)
  spots(g, 8)
  const b = play(createGame('snooker'), 12, [1, 2, 3, 4, 5, 6])
  assert.equal(b.phase, 'clearance')
  assert.deepEqual(b.scores, [0, 7])
})

test('a final-black tie is decided by a respotted black, including a foul', () => {
  for (const foul of [true, false]) {
    const g = createGame('snooker')
    g.phase = 'clearance'
    for (let id = 1; id < 12; id++) ball(g, id).pocketed = true
    g.scores = foul ? [17, 10] : [10, 17]
    play(g, 12, foul ? [0, 12] : [12])
    assert.deepEqual(g.scores, [17, 17])
    assert.equal(g.turn, 1)
    assert.equal(g.phase, 'black')
    assert.equal(g.winner, null)
    assert.equal(g.ballInHand, true)
    spots(g, 0)
    spots(g, 12)
    play(g, 12, [], false)
    assert.equal(g.winner, null)
    play(g, null)
    assert.equal(g.winner, 1)
    assert.deepEqual(g.scores, [17, 24])
  }
})

test('practice always grants cue placement without switching turn or deducting points', () => {
  const g = createGame('practice')
  assert.ok(placeCue(g, 350, 150))
  play(g, 8, [8, 0])
  assert.deepEqual(g.scores, [1, 0])
  assert.equal(g.ballInHand, true)
  spots(g, 0)
  play(g, 2, targets(g))
  assert.equal(g.winner, 0)
  assert.deepEqual(g.scores, [15, 0])
})

test('eight-ball notices distinguish open table, assignment, opponent points and a cleared group', () => {
  const g = createGame('eight')
  play(g,8,[8])
  assert.match(g.message,/未分组.*黑八复位.*自由球/)
  assert.equal(g.foul,'先碰错球')
  play(g,1,[1])
  assert.match(g.message,/分组完成.*全色球/)
  play(g,2,[10,11])
  assert.equal(g.message,'花色球 +2，换手')
  assert.deepEqual(g.scores,[2,1])
  play(g,9,[9,12,13,14,15])
  assert.match(g.message,/花色球已清.*黑八/)
  play(g,2)
  assert.match(g.message,/先碰2号.*应碰黑八.*自由球/)
})

test('nine-ball tells both seats the next lowest ball and explains an illegal nine', () => {
  const g = createGame('nine')
  play(g,1,[1,3])
  assert.match(g.message,/进球 \+2.*先碰 2 号球/)
  play(g,9,[9])
  assert.match(g.message,/先碰9号.*应碰2号.*9 号复位.*自由球/)
  assert.equal(g.foul,'先碰错球')
  assert.deepEqual(g.scores,[2,0])
  assert.equal(g.turn,1)
  spots(g,9)
})

test('snooker notices separate the last free color from clearance and name the mistaken color', () => {
  const g = createGame('snooker')
  play(g,1,[1,2,3,4,5,6])
  assert.match(g.message,/红球 \+6.*任选彩球/)
  play(g,12,[12])
  assert.match(g.message,/黑球 \+7.*清彩.*黄球/)
  play(g,7,[7])
  assert.match(g.message,/黄球 \+2.*绿球/)
  play(g,8,[8,11])
  assert.match(g.message,/误进粉球.*\+6 分/)
  assert.equal(g.foul,'误进非目标球')
  play(g,12)
  assert.match(g.message,/先碰黑球.*应碰绿球.*\+7 分/)
  assert.deepEqual(g.scores,[22,6])
})

test('snooker explains a missed free color and the highest accidental pot on clearance', () => {
  const g = createGame('snooker')
  play(g,1,[1,2,3,4,5,6])
  play(g,10)
  assert.equal(g.turn,1)
  assert.match(g.message,/换手.*清彩.*黄球/)
  play(g,7,[7,8,12,11])
  assert.match(g.message,/误进黑球.*\+7 分/)
  assert.deepEqual(g.scores,[13,0])
  assert.deepEqual(targets(g),[7])
  for(const id of [7,8,11,12]) spots(g,id)
})
