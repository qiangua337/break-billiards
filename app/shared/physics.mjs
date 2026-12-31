// Position and speed are in table units and table units/second. Both peers
// replay the same input in complete fixed ticks, independent of render rate.
export const WIDTH = 1000, HEIGHT = 500, HZ = 120;
const DT = 1 / HZ;
const HALF = WIDTH / 2;
const EPS = 1e-8;
const BALL_RESTITUTION = 0.982;
const RAIL_RESTITUTION = 0.807;
const clamp = (n, min, max) => Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : 0;
const point = (x, y) => Object.freeze({x, y});

export const pockets = Object.freeze([
  point(0, 0), point(HALF, 0), point(WIDTH, 0),
  point(0, HEIGHT), point(HALF, HEIGHT), point(WIDTH, HEIGHT)
]);
export const snookerSpots = Object.freeze({
  7: point(200, 332), 8: point(200, 168), 9: point(200, 250),
  10: point(500, 250), 11: point(725, 250), 12: point(910, 250)
});
export const GEOMETRY = 2;
// Unversioned 1.4 saves and recorded shots are tagged as geometry 1 when
// loaded. Keep them on the original layout so replay stays deterministic.
const smallSpots = Object.freeze({...snookerSpots, 11: point(732, 250)});
export const spotsFor = geometry => geometry === 1 ? smallSpots : snookerSpots;
export const cueStart = (mode, geometry = GEOMETRY) =>
  mode === 'snooker' ? point(160, geometry === 1 ? 274 : 281) : point(250, 250);
export const radius = (mode, geometry = GEOMETRY) =>
  mode === 'snooker' ? (geometry === 1 ? 8.5 : 12) : (geometry === 1 ? 10.5 : 14.5);
export const pocketRadius = (mode, geometry = GEOMETRY) => radius(mode, geometry) * 2.08;

const racks = {
  eight: [[1], [10, 7], [3, 8, 14], [12, 5, 11, 2], [6, 13, 4, 15, 9]],
  nine: [[1], [2, 4], [8, 9, 3], [5, 7], [6]],
  snooker: [[1], [2, 3], [4, 5, 6]]
};

export function createRack(mode = 'eight', geometry = GEOMETRY) {
  const balls = [];
  const add = (id, x, y) => {
    balls[id] = {id, x, y, vx: 0, vy: 0, pocketed: false};
  };
  const start = cueStart(mode, geometry);
  add(0, start.x, start.y);
  if (mode === 'snooker') {
    const spots = spotsFor(geometry);
    for (let i = 7; i <= 12; i++) add(i, spots[i].x, spots[i].y);
  }
  const pitch = radius(mode, geometry) * 2 + 0.035;
  const rows = mode === 'nine' || mode === 'snooker' ? racks[mode] : racks.eight;
  rows.forEach((row, i) => row.forEach((id, j) =>
    add(id, 750 + i * pitch * Math.sqrt(0.75),
      250 + (j - (row.length - 1) / 2) * pitch + (i === 1 ? 0.03 : 0))
  ));
  return balls;
}

export function validPlacement(balls, x, y, mode, ignoreId = 0, geometry = GEOMETRY) {
  const r = radius(mode, geometry);
  if (!Number.isFinite(x) || !Number.isFinite(y) ||
      x < r || x > WIDTH - r || y < r || y > HEIGHT - r) return false;
  const throat2 = pocketRadius(mode, geometry) ** 2;
  for (const p of pockets) if ((x - p.x) ** 2 + (y - p.y) ** 2 <= throat2) return false;
  for (const b of balls) {
    if (!b.pocketed && b.id !== ignoreId && (x - b.x) ** 2 + (y - b.y) ** 2 < 4 * r * r - EPS)
      return false;
  }
  return true;
}

export function strike(balls, {angle = 0, power = 0, spinX = 0, spinY = 0}, mode, geometry = GEOMETRY) {
  const cue = balls.find(b => b.id === 0);
  const p = clamp(power, 0, 1);
  const speed = p * (700 + p * 1400);
  angle = Number.isFinite(angle) ? angle : 0;
  if (cue && !cue.pocketed) {
    // Quantise the only transcendental operations before the replay begins.
    cue.vx = Math.round(Math.cos(angle) * speed * 1e8) / 1e8;
    cue.vy = Math.round(Math.sin(angle) * speed * 1e8) / 1e8;
  }
  return {
    mode, geometry, tick: 0, done: false, firstHit: null, potted: [], rails: 0,
    railIds: [], railAfterHit: false, events: [],
    spinX: clamp(spinX, -1, 1), spinY: clamp(spinY, -1, 1)
  };
}

// Round off the ends of the cushions. The centres of the rounded tips lie
// behind the rail, so a grazing shot can rattle off either face of a pocket.
function buildTable(r) {
  const corner = 2.95 * r, side = 2.8 * r, tip = 0.54 * r;
  const openings = pockets.map(({x, y}) => {
    const outerY = y === 0 ? -tip : y + tip;
    const outerX = x === 0 ? -tip : x + tip;
    const jaws = x === HALF
      ? [point(x - side, outerY), point(x + side, outerY)]
      : [point(x === 0 ? corner : x - corner, outerY),
         point(outerX, y === 0 ? corner : y - corner)];
    return {x, y, jaws};
  });
  return {r, corner, side, openings, tip2: (tip + r) ** 2, pocket2: (2.08 * r) ** 2};
}
const pool = buildTable(radius('eight'));
const snooker = buildTable(radius('snooker'));
const smallPool = buildTable(radius('eight', 1));
const smallSnooker = buildTable(radius('snooker', 1));
function tableFor(mode, geometry) {
  if (geometry === 1) return mode === 'snooker' ? smallSnooker : smallPool;
  return mode === 'snooker' ? snooker : pool;
}

// Earliest contact of two circles expressed in relative coordinates.
// This form of the quadratic avoids cancellation for a pair already touching.
function contact(dx, dy, vx, vy, distance2, limit) {
  const toward = -dx * vx - dy * vy;
  if (toward <= EPS) return Infinity;
  const gap = dx * dx + dy * dy - distance2;
  if (gap <= 0) return 0;
  if (gap > 2 * limit * toward) return Infinity;
  const det = toward * toward - (vx * vx + vy * vy) * gap;
  if (det <= EPS) return Infinity;
  return gap / (toward + Math.sqrt(det));
}

// Both the aiming ray and one simulation tick sweep against these same cushion
// segments, rounded jaws and pocket entry circles. A full-length ray must
// test all six openings; a short physics tick can only reach the closest one.
function boundary(x, y, vx, vy, table, limit, ray = false) {
  const {r, corner, side, tip2, pocket2, openings} = table;
  let time = limit, nx = 0, ny = 0, kind = '', pocket = null;
  if (Math.abs(vx) > EPS) {
    const t = ((vx < 0 ? r : WIDTH - r) - x) / vx;
    if (t >= -EPS && t <= time) {
      const py = y + vy * t;
      if (py >= corner && py <= HEIGHT - corner) {
        time = Math.max(0, t);
        kind = 'rail'; nx = vx < 0 ? 1 : -1;
      }
    }
  }
  if (Math.abs(vy) > EPS) {
    const t = ((vy < 0 ? r : HEIGHT - r) - y) / vy;
    if (t >= -EPS && t <= time) {
      const px = x + vx * t;
      if (px >= corner && px <= WIDTH - corner && Math.abs(px - HALF) >= side) {
        time = Math.max(0, t);
        kind = 'rail'; nx = 0; ny = vy < 0 ? 1 : -1;
      }
    }
  }
  if (ray || Math.min(y, HEIGHT - y) <= r * 4.6 + Math.abs(vy) * time) {
    const start = ray ? 0 : (y < HEIGHT / 2 ? 0 : 3) + Math.round(x / HALF);
    const end = ray ? openings.length : start + 1;
    for (let i = start; i < end; i++) {
      const p = openings[i];
      if (!p || Math.abs(x - p.x) > r * 4.6 + Math.abs(vx) * time) continue;
      const t = contact(x - p.x, y - p.y, vx, vy, pocket2, time);
      if (t <= time) {
        time = t; kind = 'pocket'; pocket = pockets[i]; nx = ny = 0;
      }
      for (const jaw of p.jaws) {
        const dx = x - jaw.x, dy = y - jaw.y;
        const j = contact(dx, dy, vx, vy, tip2, time);
        if (j <= time) {
          time = j; kind = 'rail'; pocket = null;
          const px = dx + j * vx, py = dy + j * vy;
          const length = Math.sqrt(px * px + py * py);
          nx = px / length; ny = py / length;
        }
      }
    }
  }
  return kind ? {kind, time, nx, ny, pocket} : null;
}

// A centre-line sweep of a moving ball of nonzero radius. Ray directions are
// unit vectors; the return distance is measured to the centre at contact.
function raycast(balls, table, x, y, dx, dy, skip = -1, limit = 1200) {
  const d2 = 4 * table.r * table.r;
  let obj = null, dist = limit;
  for (const b of balls) {
    if (b.pocketed || b.id === 0 || b.id === skip) continue;
    const t = contact(x - b.x, y - b.y, dx, dy, d2, dist);
    if (t <= dist) { obj = b; dist = t; }
  }
  const edge = boundary(x, y, dx, dy, table, dist, true);
  if (edge) { obj = null; dist = edge.time; }
  return {
    obj, dist, X: x + dx * dist, Y: y + dy * dist, dx, dy,
    kind: edge?.kind ?? (obj ? 'hit' : 'end'), pocket: edge?.pocket ?? null,
    nx: edge?.nx ?? 0, ny: edge?.ny ?? 0
  };
}

export function aimContact(balls, mode, angle, geometry = GEOMETRY) {
  return raycast(balls, tableFor(mode, geometry), balls[0].x, balls[0].y, Math.cos(angle), Math.sin(angle));
}

// On the break, several balls compress at once. Pairwise rigid impacts alone
// would channel nearly all the energy down just one edge of the triangle.
// Resolve the first 4 ms using elastic contacts in the tightly packed rack.
const PACK_TIME = 0.004;
function breakPack(balls, mode, geometry) {
  const home = createRack(mode, geometry);
  if (balls.length !== home.length || !balls.every(b => b.id === 0 ||
    (!b.pocketed && b.x === home[b.id]?.x && b.y === home[b.id]?.y && !b.vx && !b.vy)))
    return false;
  const d = 2 * radius(mode, geometry);
  const pairs = [];
  for (let i = 0; i < balls.length; i++) for (let j = i + 1; j < balls.length; j++) {
    const a = balls[i], b = balls[j];
    if ((a.x - b.x) ** 2 + (a.y - b.y) ** 2 < (d + 18) ** 2) pairs.push(a, b);
  }
  const h = PACK_TIME / 192;
  for (let k = 0; k < 192; k++) {
    for (let i = 0; i < pairs.length; i += 2) {
      const a = pairs[i], b = pairs[i+1];
      const dx = a.x - b.x, dy = a.y - b.y, distance2 = dx * dx + dy * dy;
      if (distance2 >= d * d) continue;
      const length = Math.sqrt(distance2);
      const impulse = h * 20_000_000 * (d - length) / length;
      a.vx += impulse * dx; a.vy += impulse * dy;
      b.vx -= impulse * dx; b.vy -= impulse * dy;
    }
    for (const b of balls) {
      b.x += h * b.vx;
      b.y += h * b.vy;
    }
  }
  // A very thin cut can leave a few contacts slightly compressed at the
  // hand-off. Restore their separation before resuming rigid impacts.
  for (let k = 0; k < 24; k++) {
    let compressed = false;
    for (let i = 0; i < pairs.length; i += 2) {
      const a = pairs[i], b = pairs[i+1];
      const dx = a.x - b.x, dy = a.y - b.y, distance2 = dx * dx + dy * dy;
      if (distance2 >= d * d - EPS) continue;
      const delta = (d / Math.sqrt(distance2) - 1) * 0.5;
      a.x += delta * dx; a.y += delta * dy;
      b.x -= delta * dx; b.y -= delta * dy;
      compressed = true;
    }
    if (!compressed) break;
  }
  for (const b of balls) {
    b.vx *= 0.98; b.vy *= 0.98;
  }
  return true;
}

function hit(a, b, shot, balls) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d <= EPS) return 0;
  const nx = dx / d, ny = dy / d;
  const speed = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
  const packed = shot.firstHit === null && speed > 300 && a.x > 680 && b.x > 680 &&
    (a.id === 0 || b.id === 0) && breakPack(balls, shot.mode, shot.geometry);
  if (!packed) {
    const impulse = speed * (1 + BALL_RESTITUTION) * 0.5;
    a.vx -= impulse * nx;
    a.vy -= impulse * ny;
    b.vx += impulse * nx;
    b.vy += impulse * ny;
  }
  if (shot.firstHit === null && (a.id === 0 || b.id === 0)) {
    const sign = a.id === 0 ? 1 : -1;
    const cue = a.id === 0 ? a : b;
    shot.firstHit = a.id === 0 ? b.id : a.id;
    const follow = shot.spinY * speed * (shot.spinY > 0 ? 0.36 : 0.43);
    const cut = shot.spinX * speed * 0.033;
    cue.vx += sign * (nx * follow - ny * cut);
    cue.vy += sign * (ny * follow + nx * cut);
    shot.spinY = 0;
    shot.spinX *= 0.72;
  }
  if (speed > 14) shot.events.push({
    type: 'hit', id: a.id, other: b.id, speed,
    x: (a.x + b.x) / 2, y: (a.y + b.y) / 2
  });
  return packed ? PACK_TIME : 0;
}

function rebound(b, nx, ny, shot) {
  const speed = -(b.vx * nx + b.vy * ny);
  const tangent = 0.985;
  const english = b.id === 0 ? shot.spinX * Math.min(180, speed * 0.22) : 0;
  b.vx = tangent * b.vx + (tangent + RAIL_RESTITUTION) * speed * nx + english * ny;
  b.vy = tangent * b.vy + (tangent + RAIL_RESTITUTION) * speed * ny - english * nx;
  if (b.id === 0) {
    shot.spinX *= 0.48;
    shot.spinY *= 0.32;
  }
  shot.rails++;
  if (shot.firstHit !== null) shot.railAfterHit = true;
  if (!shot.railIds.includes(b.id)) shot.railIds.push(b.id);
  if (speed > 14) shot.events.push({type: 'rail', id: b.id, speed, x: b.x, y: b.y});
}

function drop(b, pocket, shot) {
  const speed = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
  shot.events.push({type: 'pocket', id: b.id, speed, x: b.x, y: b.y,
    pocketX: pocket.x, pocketY: pocket.y});
  shot.potted.push(b.id);
  b.pocketed = true;
  b.x = pocket.x;
  b.y = pocket.y;
  b.vx = b.vy = 0;
}

// Resolve contacts in time order, including multiple impacts within one tick.
// Fast shots cannot skip a thin cut, and dense racks transfer momentum before
// the cue has moved another frame. The guard bounds work for invalid states.
function advance(balls, shot, table) {
  const diameter = 2 * table.r, diameter2 = diameter * diameter;
  let left = DT - (shot.carry || 0);
  shot.carry = 0;
  for (let count = 0; left > EPS && count < 96; count++) {
    let time = left, kind = '', a, other, nx = 0, ny = 0;
    // No pair entirely inside the resting suffix can collide. Recheck the
    // suffix after each impact, keeping the same pair order for tied hits.
    let last = balls.length - 1;
    while (last >= 0 && (balls[last].pocketed || !(balls[last].vx || balls[last].vy))) last--;
    for (let i = 0; i <= last; i++) {
      const b = balls[i];
      if (b.pocketed) continue;
      const {x, y, vx, vy} = b;
      const moving = !!(vx || vy);
      const stop = moving ? balls.length : last + 1;
      for (let j = i + 1; j < stop; j++) {
        const c = balls[j];
        if (c.pocketed || (!moving && !c.vx && !c.vy)) continue;
        const dx = x - c.x, dvx = vx - c.vx;
        if (Math.abs(dx) > diameter + Math.abs(dvx) * time) continue;
        const dy = y - c.y, dvy = vy - c.vy;
        if (Math.abs(dy) > diameter + Math.abs(dvy) * time) continue;
        const t = contact(dx, dy, dvx, dvy, diameter2, time);
        if (t <= time) {
          time = t;
          kind = 'hit'; a = b; other = c;
        }
      }
      if (!moving) continue;
      const edge = boundary(x, y, vx, vy, table, time);
      if (edge) {
        time = edge.time; kind = edge.kind; a = b;
        nx = edge.nx; ny = edge.ny; other = edge.pocket;
      }
    }
    for (const b of balls) {
      if (b.pocketed) continue;
      b.x += b.vx * time;
      b.y += b.vy * time;
    }
    left -= time;
    if (kind === 'hit') {
      left -= hit(a, other, shot, balls);
      if (left < 0) shot.carry = -left;
    }
    else if (kind === 'rail') rebound(a, nx, ny, shot);
    else if (kind === 'pocket') drop(a, other, shot);
    else break;
  }
}

// Apply the exact same friction law in the game and in the short prediction.
const roll = speed => speed - (137 + 0.235 * speed) * DT;
function decaySpin(shot) {
  shot.spinX *= 1 - 0.32 * DT;
  shot.spinY *= 1 - 0.55 * DT;
}

// Predict the first impact and one outgoing segment per ball. Continue a
// clear line to a pocket only if the remaining power can carry it there.
// Empty space needs no pair checks, so an aiming frame does not simulate the
// whole shot. The collision functions run on private copies, including breaks.
export function previewShot(balls, mode, input, geometry = GEOMETRY) {
  const cue = {...balls[0]};
  const table = tableFor(mode, geometry);
  const shot = strike([cue], input, mode, geometry);
  let speed = Math.sqrt(cue.vx ** 2 + cue.vy ** 2);
  const ray = speed ? raycast(balls, table, cue.x, cue.y, cue.vx / speed, cue.vy / speed)
    : aimContact(balls, mode, input.angle || 0, geometry);
  const result = {...ray, reachable: false, range: 0, exits: []};
  if (!speed || cue.pocketed) return result;
  let distance = 0;
  while (distance + speed * DT < ray.dist) {
    distance += speed * DT;
    speed = roll(speed);
    decaySpin(shot);
    if (speed < 3) {
      result.range = distance;
      return result;
    }
  }
  result.reachable = true;
  result.range = ray.dist;
  if (ray.kind === 'pocket' || ray.kind === 'end') return result;
  cue.x = ray.X; cue.y = ray.Y;
  cue.vx = ray.dx * speed; cue.vy = ray.dy * speed;
  let remainder = DT - (ray.dist - distance) / speed;
  let others = balls, packed = false;
  if (ray.obj) {
    const obj = {...ray.obj};
    // The elastic pack solver can change every ball, not just the cue and target.
    if (cue.x > 680 && obj.x > 680) {
      others = balls.map(b => b.id === 0 ? cue : b === ray.obj ? obj : {...b});
    }
    const compression = hit(cue, obj, shot, others);
    packed = compression > 0;
    remainder -= compression;
    outgoing(obj);
  } else rebound(cue, ray.nx, ray.ny, shot);
  outgoing(cue);
  return result;

  function outgoing(b) {
    const v = Math.sqrt(b.vx ** 2 + b.vy ** 2);
    if (!v) return;
    const extent = 19 + 96 * Math.min(1, v / speed);
    const dx = b.vx / v, dy = b.vy / v;
    // A full-rack break has several moving blockers, so keep its short guide.
    const path = raycast(others, table, b.x, b.y, dx, dy, ray.obj?.id,
      packed ? extent : 1200);
    const limit = path.pocket ? path.dist : Math.min(path.dist, extent);
    let length = v * Math.max(0, remainder);
    for (let s = roll(v); length < limit && s >= 3; s = roll(s))
      length += s * DT;
    if (path.pocket && length >= path.dist) {
      // Even a 5% tap can pocket an object hanging right over the lip.
      result.exits.push({...path, id: b.id, x: b.x, y: b.y, guideLength: Math.min(extent, path.dist)});
      return;
    }
    // Predict the object stop only along a clear, underpowered pocket line.
    if (!packed && b.id && path.pocket && length > table.r * 2.5) {
      result.objectStop = {x:b.x + dx*length, y:b.y + dy*length, id:b.id};
    }
    const dist = Math.min(length, extent);
    if (dist < table.r + 4) return;
    if (path.dist > dist) {
      Object.assign(path, {dist, X:b.x + dx*dist, Y:b.y + dy*dist,
        kind:'end', pocket:null, obj:null, nx:0, ny:0});
    }
    result.exits.push({...path, id: b.id, x: b.x, y: b.y});
  }
}

export function step(balls, shot, mode = shot.mode) {
  shot.events = [];
  if (shot.done) return true;
  shot.tick++;
  advance(balls, shot, tableFor(mode, shot.geometry));
  decaySpin(shot);
  let resting = true;
  for (const b of balls) {
    if (b.pocketed || (!b.vx && !b.vy)) continue;
    const speed = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
    // Rolling resistance plus a speed-dependent component for fast breaks.
    const next = roll(speed);
    if (next < 3 || shot.tick >= 14 * HZ) {
      b.vx = b.vy = 0;
    } else {
      const factor = next / speed;
      b.vx *= factor;
      b.vy *= factor;
      resting = false;
    }
  }
  return (shot.done = resting);
}
