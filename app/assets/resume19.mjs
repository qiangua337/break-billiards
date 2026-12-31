// Bookmarks only help the UI locate a table. The server still checks the
// browser's seat credential on every resume and supplies the actual score.
const maxAge = 24 * 60 * 60 * 1000
const codeOK = code => typeof code === 'string' && /^\d{6}$/.test(code)
const seatOK = seat => seat === 0 || seat === 1
const count = n => Number.isSafeInteger(n) && n >= 0 && n < 1e7
const score = a => Array.isArray(a) && a.length === 2 && a.every(count) ? [...a] : null
const modes = ['eight', 'nine', 'snooker']
const cleanName = s => typeof s === 'string'
  ? Array.from(s.replace(/[\p{Cc}\p{Cf}<>]/gu, '').trim()).slice(0, 16).join('') : ''

// Whitelist fields on both write and read. Never copy an entire seat,
// invitation, game snapshot or message into long-lived storage.
function bookmark(row, at) {
  if (!codeOK(row?.code) || !seatOK(row.seat) || !Number.isSafeInteger(row.seen) ||
      row.seen < 0 || row.seen > at || at - row.seen >= maxAge) return null
  return {
    code: row.code, seat: row.seat, seen: row.seen,
    opponent: cleanName(row.opponent),
    mode: modes.includes(row.mode) ? row.mode : null,
    scores: score(row.scores), wins: score(row.wins),
    turn: seatOK(row.turn) ? row.turn : null,
    winner: seatOK(row.winner) ? row.winner : null,
    round: count(row.round) && row.round > 0 ? row.round : null,
    bestOf: [1, 3, 5].includes(row.bestOf) ? row.bestOf : null
  }
}

function recent(rows, at) {
  const sorted = rows.map(r => bookmark(r, at)).filter(Boolean).sort((a,b) => b.seen - a.seen)
  const result = []
  for (const row of sorted) {
    if (!result.some(r => r.code === row.code)) result.push(row)
    if (result.length === 3) break
  }
  return result
}

export function createRoomHistory({keyFor = k => k, storage, now = Date.now} = {}) {
  const key = keyFor('break-pair-history-19')
  const oldKey = keyFor('break-last-seat')
  if (storage === undefined) {
    try { storage = globalThis.localStorage } catch { storage = null }
  }
  let pending = null
  function read(name) {
    try { return JSON.parse(storage?.getItem(name) ?? 'null') } catch { return null }
  }
  function save(rows) {
    if (!storage) { pending = rows; return }
    try {
      storage.setItem(key, JSON.stringify(rows))
      pending = null
    } catch {
      // Keep an independent copy if the caller mutates the displayed list.
      pending = JSON.parse(JSON.stringify(rows))
    }
  }
  function list() {
    const stored = pending ?? read(key)
    const rows = recent(Array.isArray(stored) ? stored : [], now())
    if (storage && (pending || (stored != null && JSON.stringify(stored) !== JSON.stringify(rows)))) save(rows)
    return rows
  }
  function remember(auth, room) {
    if (auth?.pair !== true || auth.remoteHost || room?.cloud !== true ||
        !codeOK(auth.code) || auth.code !== room.code || !seatOK(auth.seat) ||
        !room.players?.[auth.seat] || !modes.includes(room.game?.mode)) return false
    const at = now()
    const row = {
      code: auth.code, seat: auth.seat, seen: at, opponent: room.players[1-auth.seat]?.name,
      mode: room.game.mode, scores: room.game.scores, turn: room.game.turn,
      winner: room.game.winner, round: room.matchRound ?? room.round, bestOf: room.bestOf, wins: room.wins
    }
    save(recent([row, ...list()], at))
    return true
  }
  function forget(code) {
    if (!codeOK(code)) return
    save(list().filter(r => r.code !== code))
    const old = read(oldKey)
    if (old?.code === code && old.pair === true && old.token === 'cloud' && !old.remoteHost) {
      try { storage.removeItem(oldKey) } catch {}
    }
  }
  function resume(code) {
    const row = list().find(r => r.code === code)
    if (!row) return null
    return {type:'resume', code, seat:row.seat, token:'cloud', remoteHost:'', pair:true}
  }
  // The 1.8 bookmark has no score. Import it once before the next join can
  // overwrite it, without reviving dismissed or evicted rooms on later loads.
  const old = read(oldKey)
  if (read(key) === null && old?.pair === true && old.token === 'cloud' && !old.remoteHost) {
    save(recent([old], now()))
  }
  return {list, remember, forget, resume}
}
