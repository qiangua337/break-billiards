import { createRack, radius, validPlacement, spotsFor, cueStart, GEOMETRY } from './physics.mjs'

const colors = [7, 8, 9, 10, 11, 12]
const colorNames = ['黄球', '绿球', '棕球', '蓝球', '粉球', '黑球']
const groupNames = { solid: '全色球', stripe: '花色球' }
const group = id => id < 8 ? 'solid' : 'stripe'
const value = id => id ? Math.max(1, id - 5) : 0
const snookerName = id => id < 7 ? '红球' : colorNames[id - 7]
const getBall = (game, id) => game.balls.find(ball => ball.id === id)

const rules = {
  eight: [
    '开球进球可连杆，黑八入袋会复位。开球后首次合法进球按入袋顺序分组，全色 1–7 号，花色 9–15 号。',
    '先碰本组球，打进本组球可连杆。双方按本组已入袋的球数计分，包括开球和对手打进的球。',
    '空杆、先碰错球、白球落袋，或撞球后既没球入袋也没球碰库，都判犯规。对手可在全桌摆放白球。',
    '清完本组后，下一杆合法打进黑八得 1 分并获胜。提前进黑八或进黑八时犯规直接判负。无需指定袋口。'
  ],
  nine: [
    '每杆先碰台面上号码最小的球，之后可借球打进任何球，包括 9 号。',
    '合法进球可连杆，每球 1 分。合法打进 9 号即获胜，与累计分数无关。',
    '空杆、先碰错球、白球落袋，或撞球后既没球入袋也没球碰库，都判犯规。对手可在全桌摆放白球。',
    '犯规进球不计分，只有 9 号会复位。本局不设跳杆、推杆或连续犯规判负。'
  ],
  snooker: [
    '先打红球，每颗 1 分，可同时进多颗。进红后打任意一颗彩球，以白球先碰到的彩球为准。进球得分并连杆，彩球复位。',
    '最后一颗红球打进后仍可再打一次彩球。接着按黄 2、绿 3、棕 4、蓝 5、粉 6、黑 7 的顺序清彩，合法进球不再复位。',
    '空杆、先碰错球、误进其他球或白球落袋，对手得 4–7 分，按涉及球中最高分计算。犯规时彩球复位，红球不复位。白球落袋后在 D 区放置。',
    '清彩只剩黑球时，进球或犯规后总分高者胜。平分则重置黑球，由另一方从 D 区开球决胜。此为六红简化规则。'
  ],
  practice: [
    '任意顺序打球，每进一球得 1 分，清空球台即完成练习。',
    '可自由摆放白球。白球落袋会自动复位，不扣分、不换手。'
  ]
}

export function rulesText(mode) {
  return [...rules[mode]]
}

export function createGame(mode = 'eight') {
  if (!Object.hasOwn(rules, mode)) throw new RangeError('未知玩法')
  const game = {
    mode, geometry: GEOMETRY, balls: createRack(mode), turn: 0, scores: [0, 0], groups: [null, null],
    winner: null, ballInHand: mode === 'practice', shots: 0, foul: '',
    phase: mode === 'snooker' ? 'red' : null, breakScore: 0, bestBreak: [0, 0],
    message: '', stats:[0,1].map(()=>({attempts:0,successful:0,fouls:0,run:0,longest:0}))
  }
  game.message = mode === 'practice' ? '自由练习，清空球台' : '准备开球 · ' + targetLabel(game)
  return game
}

// The physics step has already taken newly potted balls off the table. Add
// them back to this read-only set when judging what was legal at cue impact.
function eligible(game, justPotted = []) {
  const live = game.balls
    .filter(b => b.id && (!b.pocketed || justPotted.includes(b.id)))
    .map(b => b.id).sort((a, b) => a - b)
  if (game.mode === 'practice') return live
  if (game.mode === 'nine') return live.slice(0, 1)
  if (game.mode === 'snooker') {
    if (game.phase === 'red') return live.filter(id => id <= 6)
    if (game.phase === 'color') return live.filter(id => id > 6)
    return live.slice(0, 1)
  }
  const own = game.groups[game.turn]
  const groupBalls = live.filter(id => id !== 8 && (!own || group(id) === own))
  return groupBalls.length ? groupBalls : live.filter(id => id === 8)
}

export function targets(game) {
  return game.winner === null ? eligible(game) : []
}

export function targetLabel(game) {
  if (game.winner !== null) return game.mode === 'practice' ? '练习完成' : '本局结束'
  if (game.mode === 'practice') return '任意球'
  const id = targets(game)[0]
  if (id == null) return '等待结算'
  if (game.mode === 'nine') return '先碰 ' + id + ' 号球'
  if (game.mode === 'snooker') {
    if (game.phase === 'color') return '任选彩球'
    if (game.phase === 'black') return '黑球决胜'
    return snookerName(id) + ' · ' + value(id) + ' 分'
  }
  if (id === 8) return '黑八'
  return groupNames[game.groups[game.turn]] || '未分组'
}

function inD(x, y) {
  return x <= 200 && (x - 200) ** 2 + (y - 250) ** 2 <= 82 ** 2
}

export function canPlaceCue(game, x, y) {
  return game.winner === null && game.ballInHand &&
    Number.isFinite(x) && Number.isFinite(y) &&
    (game.mode !== 'snooker' || inD(x, y)) &&
    validPlacement(game.balls, x, y, game.mode, 0, game.geometry)
}

function setBall(game, id, x, y) {
  Object.assign(getBall(game, id), { x, y, vx: 0, vy: 0, pocketed: false })
}

export function placeCue(game, x, y) {
  if (!canPlaceCue(game, x, y)) return false
  setBall(game, 0, x, y)
  return true
}

// Both peers resolve blocked spots in the same order, with no randomness.
function respot(game, id) {
  const snooker = game.mode === 'snooker'
  const cue = id === 0
  const snookerSpots = spotsFor(game.geometry)
  const spot = cue ? cueStart(game.mode,game.geometry)
    : snooker ? snookerSpots[id] : { x: 750, y: 250 }
  const trySpot = (x, y) => {
    if (snooker && cue && !inD(x, y)) return false
    if (!validPlacement(game.balls, x, y, game.mode, id, game.geometry)) return false
    setBall(game, id, x, y)
    return true
  }
  if (trySpot(spot.x, spot.y)) return
  if (snooker && !cue) {
    for (let i = 12; i >= 7; i--) {
      if (trySpot(snookerSpots[i].x, snookerSpots[i].y)) return
    }
  }
  if (snooker && cue) {
    for (let x = 199; x >= 118; x -= 2) {
      for (let y = 168; y <= 332; y += 2) if (trySpot(x, y)) return
    }
  }
  const r = radius(game.mode, game.geometry)
  for (let x = spot.x + 1; x < 1000 - r; x++) if (trySpot(x, spot.y)) return
  for (let x = spot.x - 1; x > r; x--) if (trySpot(x, spot.y)) return
  throw new Error('没有可用球位')
}

// Explain the target at cue impact, before switching the seat or phase.
// Keep the short foul code unchanged for saved replays and statistics.
function foulReason(game, shot, legal, objects) {
  if (game.foul === '先碰错球') {
    const snooker = game.mode === 'snooker'
    const actual = snooker ? snookerName(shot.firstHit) : shot.firstHit + '号'
    const expected = snooker
      ? game.phase === 'color' ? '彩球' : snookerName(legal[0])
      : game.mode === 'nine' ? legal[0] + '号'
      : legal[0] === 8 ? '黑八' : groupNames[game.groups[game.turn]]
    return expected ? '先碰' + actual + '，应碰' + expected : '未分组，不能先碰黑八'
  }
  if (game.foul === '误进非目标球') {
    const wrongs = objects.filter(id => game.phase === 'color'
      ? id !== shot.firstHit : !legal.includes(id))
    // Name the highest-value wrong ball when several colors go in.
    if (wrongs.length) return '误进' + snookerName(Math.max(...wrongs))
  }
  return game.foul
}

function settlePool(game, shot, legal, objects, scratch) {
  const shooter = game.turn
  const other = 1 - shooter
  const eight = game.mode === 'eight'
  const opening = game.shots === 1
  if (!game.foul && !objects.length && !shot.railAfterHit) game.foul = '未进球且未碰库'
  let keepTurn = false
  let spotted = ''
  if (eight) {
    const black = objects.includes(8)
    const pocketed = objects.filter(id => id !== 8)
    if (opening && black) {
      respot(game, 8)
      spotted = '黑八复位，'
    }
    const assigned = !opening && !game.foul && !black && !game.groups[shooter] && pocketed.length > 0
    if (assigned) {
      game.groups[shooter] = group(pocketed[0])
      game.groups[other] = group(pocketed[0]) === 'stripe' ? 'solid' : 'stripe'
    }
    if (game.groups[shooter]) {
      game.scores = game.groups.map(g =>
        game.balls.filter(b => b.pocketed && b.id && b.id !== 8 && group(b.id) === g).length)
    }
    if (black && !opening) {
      if (!legal.includes(8) || game.foul) {
        game.foul ||= '提前打进黑八'
        game.winner = other
        game.message = game.foul + '，黑八入袋判负'
      } else {
        game.winner = shooter
        game.scores[shooter]++
        game.message = '黑八入袋，赢下本局'
      }
      return
    }
    keepTurn = opening ? objects.length > 0 : pocketed.some(id => group(id) === game.groups[shooter])
    if (keepTurn) {
      const own = groupNames[game.groups[shooter]]
      if (opening) game.message = (spotted || '开球进球，') + '继续击球'
      else if (game.scores[shooter] === 7) game.message = own + '已清，下一杆打黑八'
      else if (assigned) game.message = '分组完成，' + own + '继续击球'
      else game.message = '打进' + own + '，继续击球'
    }
  } else {
    if (!game.foul) {
      game.scores[shooter] += objects.length
      if (objects.includes(9)) {
        game.winner = shooter
        game.message = '9 号球入袋，赢下本局'
        return
      }
      keepTurn = objects.length > 0
      if (keepTurn) game.message = '进球 +' + objects.length + '，' + targetLabel(game)
    } else if (objects.includes(9)) {
      respot(game, 9)
      spotted = '9 号复位，'
    }
  }
  if (game.foul) {
    const reason = foulReason(game, shot, legal, objects)
    game.turn = other
    game.ballInHand = true
    if (scratch) respot(game, 0)
    game.message = reason + '，' + spotted + '对手自由球'
  } else if (!keepTurn) {
    game.turn = other
    game.message = objects.length
      ? groupNames[game.groups[other]] + ' +' + objects.length + '，换手' : '未进球，换手'
  }
}

function settleSnooker(game, shot, legal, objects, scratch) {
  const shooter = game.turn
  const other = 1 - shooter
  const red = game.phase === 'red'
  const clearing = game.phase === 'clearance' || game.phase === 'black'
  const lastBlack = clearing && legal[0] === 12
  const on = red ? 1 : clearing ? legal[0] : shot.firstHit
  if (objects.some(id => red ? id > 6 : id !== on)) game.foul ||= '误进非目标球'
  if (game.foul || !clearing) {
    for (let id = 12; id >= 7; id--) if (objects.includes(id)) respot(game, id)
  }
  const made = !game.foul && objects.length > 0
  const points = red ? objects.length : value(on)
  if (made) {
    game.scores[shooter] += points
    game.breakScore += points
    game.bestBreak[shooter] = Math.max(game.bestBreak[shooter], game.breakScore)
  } else {
    game.breakScore = 0
    game.turn = other
    game.message = '未进球，换手'
    if (game.foul) {
      const penalty = Math.max(4, value(on), value(shot.firstHit), ...objects.map(value))
      game.scores[other] += penalty
      game.message = foulReason(game, shot, legal, objects) + '，对手 +' + penalty + ' 分'
      if (scratch) {
        game.ballInHand = true
        respot(game, 0)
        game.message += '，D 区摆球'
      }
    }
  }
  if (lastBlack && (made || game.foul)) {
    if (game.scores[0] !== game.scores[1]) {
      game.winner = game.scores[0] > game.scores[1] ? 0 : 1
      game.ballInHand = false
      game.message = game.foul ? game.foul + '，对手 +7 分' : '黑球入袋，清台结束'
      return
    }
    game.turn = other
    game.breakScore = 0
    game.phase = 'black'
    game.ballInHand = true
    respot(game, 12)
    respot(game, 0)
    game.message = '平分，黑球决胜 · D 区摆球'
    return
  }
  if (!clearing) {
    const redsRemain = game.balls.some(b => b.id > 0 && b.id <= 6 && !b.pocketed)
    game.phase = red && made ? 'color' : redsRemain ? 'red' : 'clearance'
    if (!made && game.phase === 'clearance') game.message += '，清彩先打黄球'
  }
  if (made) {
    const next = game.phase === 'color' ? '任选彩球'
      : game.phase === 'red' ? '再打红球'
      : '清彩，打' + snookerName(targets(game)[0])
    game.message = snookerName(on) + ' +' + points + '，' + next
  }
}

export function resolveShot(game, shot) {
  if (game.winner !== null) return game
  const seat=game.turn
  const legal = eligible(game, shot.potted)
  const objects = shot.potted.filter(Boolean)
  const scratch = shot.potted.includes(0)
  game.shots++
  game.foul = ''
  game.ballInHand = false
  if (game.mode === 'practice') {
    game.scores[0] += objects.length
    if (scratch) respot(game, 0)
    if (game.balls.every(b => !b.id || b.pocketed)) {
      game.winner = 0
      game.message = '清台完成，共 ' + game.shots + ' 杆'
    } else {
      game.ballInHand = true
      game.message = scratch ? '白球已复位' : objects.length ? '进球 +' + objects.length : '继续练习'
    }
    return game
  }
  if (scratch) game.foul = '白球落袋'
  else if (!shot.firstHit) game.foul = '空杆'
  else if (!legal.includes(shot.firstHit)) game.foul = '先碰错球'
  if (game.mode === 'snooker') settleSnooker(game, shot, legal, objects, scratch)
  else settlePool(game, shot, legal, objects, scratch)
  // Immutable updates also keep the planner's speculative shots isolated.
  if(game.stats){
    const s={...game.stats[seat]}
    s.attempts++
    if(game.foul)s.fouls++
    const scored=!game.foul && (game.mode==='eight'
      ? objects.some(id=>id===8 ? game.winner===seat : !game.groups[seat]||group(id)===game.groups[seat])
      : objects.length>0)
    if(scored)s.successful++
    s.run=scored?s.run+1:0
    s.longest=Math.max(s.longest,s.run)
    if(game.turn!==seat)s.run=0
    game.stats=game.stats.map((old,i)=>i===seat?s:old)
  }
  return game
}
