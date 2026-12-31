import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, resolveShot } from '../app/shared/rules.mjs';
import { buildReplay } from '../app/assets/replay.mjs';
import {
  createRack, strike, step, validPlacement, pockets, radius, snookerSpots,
  HEIGHT, WIDTH, HZ
} from '../app/shared/physics.mjs';

const ball = (id, x, y) => ({id, x, y, vx: 0, vy: 0, pocketed: false});
const modes = ['eight', 'nine', 'snooker', 'practice'];
function play(balls, input, mode = 'eight') {
  const shot = strike(balls, input, mode);
  const events = [];
  do {
    step(balls, shot, mode);
    events.push(...shot.events);
    assert.ok(shot.tick < 10 * HZ);
  } while (!shot.done);
  return {shot, balls, events};
}

test('opening layouts use unique, separated balls and legal spots', () => {
  for (const [i, mode] of modes.entries()) {
    const rack = createRack(mode);
    assert.equal(rack.length, [16, 10, 13, 16][i]);
    rack.forEach((b, id) => {
      assert.equal(b.id, id);
      assert.ok(validPlacement(rack, b.x, b.y, mode, b.id));
      assert.equal(b.pocketed, false);
    });
    if (mode === 'snooker') {
      for (let j = 7; j <= 12; j++)
        assert.deepEqual({x: rack[j].x, y: rack[j].y}, snookerSpots[j]);
    } else {
      assert.equal(rack[mode === 'nine' ? 9 : 8].y, 250);
      assert.equal(rack[1].x, 750);
    }
  }
});

test('cue placement rejects rail, pocket, overlap and invalid coordinates', () => {
  const rack = createRack();
  const r = radius('eight');
  for (const [x, y] of [[0, 80], [401, 0], [500, r], [r, r], [750, 250],
                         [NaN, 300], [100, Infinity], [WIDTH, HEIGHT]])
    assert.equal(validPlacement(rack, x, y, 'eight'), false);
  assert.equal(validPlacement(rack, 750 - 2 * r, 250, 'eight'), true);
  assert.equal(validPlacement(rack, 250, 250, 'eight'), true);
  rack[1].pocketed = true;
  assert.equal(validPlacement(rack, 749, 250, 'eight'), true);
});

test('new rack, cushion and cue spacing produce a legal default break at 60–100 percent', () => {
  for (const mode of ['eight','nine','snooker']) {
    assert.equal(radius(mode), mode === 'snooker' ? 12 : 14.5);
    for (let power=60; power<=100; ++power) {
      const g=createGame(mode);
      assert.equal(g.geometry,2);
      const {shot}=play(g.balls,{power:power/100,angle:mode==='snooker'?-.008:0},mode);
      resolveShot(g,shot);
      assert.equal(g.foul,'',mode+' '+power);
    }
  }
});

test('unversioned saved breaks keep their original sizes, timings and final cue positions',()=>{
  for (const [mode,ticks,x,y] of [
    ['eight',422,590.078380158634,249.8643092219006],
    ['snooker',429,601.0623969313256,160.5924184716794]
  ]){
    const before=createGame(mode);
    delete before.geometry;
    before.balls=createRack(mode,1);
    const clip=buildReplay(before,{power:.85,angle:mode==='snooker'?-.008:0});
    assert.equal(clip.steps,ticks);
    assert.equal(clip.sample(0).geometry,1);
    assert.equal(clip.settled.geometry,1);
    assert.equal(before.geometry,undefined);
    assert.ok(Math.hypot(clip.settled.balls[0].x-x,clip.settled.balls[0].y-y)<1e-7);
  }
});

test('all six pockets capture clean shots and report one event each', () => {
  for (const mode of ['eight', 'snooker']) for (const p of pockets) {
    const input = {power: 0.65, angle: Math.atan2(p.y - 250, p.x - 500)};
    const {balls, shot, events} = play([ball(0, 500, 250)], input, mode);
    assert.deepEqual(shot.potted, [0]);
    assert.equal(shot.firstHit, null);
    assert.equal(events.length, 1);
    assert.equal(events[0].type, 'pocket');
    assert.deepEqual([balls[0].x, balls[0].y], [p.x, p.y]);
    assert.equal(balls[0].pocketed, true);
  }
});

test('time of impact catches a full-speed graze but excludes a near miss', () => {
  const grazing = y => play([ball(0, 100, 250), ball(1, 500, y)], {power: 1});
  const tangent = 250 + 2*radius('eight');
  assert.equal(grazing(tangent-.0001).shot.firstHit, 1);
  assert.equal(grazing(tangent+.0001).shot.firstHit, null);
});

test('draw and follow move the cue in opposite directions after contact', () => {
  const result = [-1, 0, 1].map(spinY =>
    play([ball(0, 200, 250), ball(1, 400, 250)], {power: 0.56, spinY}));
  const [draw, stop, follow] = result.map(g => g.balls[0].x);
  assert.ok(draw + 100 < stop && follow > stop + 100);
  assert.ok(Math.abs(stop - (400 - 2*radius('eight'))) < 1);
  for (const {shot, events} of result) {
    assert.equal(shot.firstHit, 1);
    assert.equal(shot.railAfterHit, true);
    assert.deepEqual(shot.railIds, [1]);
    assert.deepEqual(events.map(e => e.type), ['hit', 'rail']);
  }
});

test('side spin changes the bank without reporting a post-contact cushion', () => {
  for (const spinX of [-1, 1]) {
    const {shot, balls} = play([ball(0, 850, 250)], {spinX, power: 0.44});
    assert.equal(shot.rails, 1);
    assert.equal(shot.railAfterHit, false);
    assert.ok((balls[0].y - 250) * spinX > 50);
  }
});

test('a straight hard break disperses the pack without a default nine-ball win', () => {
  for (const mode of ['eight', 'nine', 'practice']) {
    const {shot, balls} = play(createRack(mode), {power: 1}, mode);
    assert.equal(shot.firstHit, 1);
    assert.ok(shot.railAfterHit);
    assert.ok(!shot.potted.includes(0));
    if (mode === 'nine') assert.ok(!shot.potted.includes(9));
    const loose = balls.filter(b => b.id && Math.hypot(b.x - 790, b.y - 250) > 100);
    assert.ok(loose.length >= (mode === 'nine' ? 5 : 8));
  }
});

test('mid-shot JSON state resumes with exactly the same final positions and scores input', () => {
  for (const mode of modes) {
    const input = {power: 0.96, angle: 0.0032, spinX: 0.34, spinY: -0.59};
    const reference = play(createRack(mode), input, mode);
    let balls = createRack(mode);
    let shot = strike(balls, input, mode);
    const events = [];
    while (!shot.done) {
      step(balls, shot);
      events.push(...shot.events);
      if (shot.tick % 11 === 0) [balls, shot] = JSON.parse(JSON.stringify([balls, shot]));
    }
    assert.deepEqual({balls, shot, events}, reference);
  }
});

test('seeded rack and open-table stress shots stop in bounds without overlaps', () => {
  let seed = 3921;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 640; i++) {
    const mode = modes[i % modes.length];
    const balls = createRack(mode);
    const scatter = i % 8 < 4;
    if (scatter) for (const b of balls) {
      let x, y;
      do {
        x = random() * WIDTH; y = random() * HEIGHT;
      } while (!validPlacement(balls, x, y, mode, b.id));
      Object.assign(b, {x, y});
    }
    const {shot} = play(balls, {
      angle: (random() - 0.5) * (scatter ? 6.28 : 0.16),
      power: 0.25 + random() * 0.75,
      spinX: random() * 2 - 1, spinY: random() * 2 - 1
    }, mode);
    assert.equal(new Set(shot.potted).size, shot.potted.length);
    for (const a of balls) {
      assert.equal(a.vx, 0); assert.equal(a.vy, 0);
      assert.equal(a.pocketed, shot.potted.includes(a.id));
      if (a.pocketed) continue;
      assert.ok(a.x >= 0 && a.x <= WIDTH && a.y >= 0 && a.y <= HEIGHT);
      for (const b of balls) if (b.id > a.id && !b.pocketed) {
        const separation = Math.hypot(a.x - b.x, a.y - b.y);
        assert.ok(separation > 2 * radius(mode) - 1e-5);
      }
    }
  }
});
