import test from 'node:test';
import assert from 'node:assert/strict';
import {trace} from '../app/assets/pieces.mjs';
import {
  createRack, strike, step, previewShot, pockets, pocketRadius,
  radius, validPlacement
} from '../app/shared/physics.mjs';

const ball = (id, x, y) => ({id, x, y, vx:0, vy:0, pocketed:false});
function near(expected, actual, tolerance = 1e-6) {
  assert.ok(Math.abs(expected - actual) < tolerance, expected + ' vs ' + actual);
}
function first(balls, mode, input) {
  const shot = strike(balls, input, mode);
  while (!step(balls, shot) && !shot.rails && !shot.potted.length && shot.firstHit === null) {}
  return shot;
}
function direction(path, ball) {
  const speed = Math.hypot(ball.vx, ball.vy);
  near(path.dx, ball.vx / speed);
  near(path.dy, ball.vy / speed);
}

test('an intervening pocket masks an otherwise visible target along either long rail', () => {
  for (const mode of ['eight', 'snooker']) for (const y of [radius(mode)+2, 498-radius(mode)]) {
    const balls = [ball(0, 380, y), ball(1, 580, y)];
    const path = trace({balls, mode}, 0);
    assert.equal(path.obj, null);
    assert.equal(path.kind, 'pocket');
    assert.ok(path.X < 500);
    const shot = first(balls, mode, {angle:0, power:.81});
    assert.deepEqual(shot.potted, [0]);
    near(path.X, shot.events[0].x);
    near(path.Y, shot.events[0].y);
  }
});

test('all six pocket entries stop the aiming line at the actual capture circle', () => {
  for (const mode of ['eight', 'snooker']) for (const p of pockets) {
    const balls = [ball(0, 500, 250)];
    const angle = Math.atan2(p.y - 250, p.x - 500);
    const path = previewShot(balls, mode, {angle, power:.85});
    assert.deepEqual(path.pocket, p);
    assert.equal(path.kind, 'pocket');
    near(Math.hypot(path.X - p.x, path.Y - p.y), pocketRadius(mode));
    assert.deepEqual(path.exits, []);
  }
});

test('a rounded jaw deflects the cue, with the same spin response as the live shot', () => {
  for (const mode of ['eight', 'snooker']) for (const spinX of [-.9, 0, .9]) {
    const balls = [ball(0, 500 + 2.38 * radius(mode), 250)];
    const input = {angle:-Math.PI / 2, power:.8, spinX};
    const path = previewShot(balls, mode, input);
    assert.equal(path.kind, 'rail');
    assert.ok(path.Y < radius(mode));
    assert.ok(path.exits[0].dx < -.2);
    const shot = first(balls, mode, input);
    near(path.Y, shot.events[0].y);
    direction(path.exits[0], balls[0]);
  }
});

test('a cushion bank includes tangential drag and stops at the next ball', () => {
  const input = {angle:-Math.PI / 4, power:.66, spinX:.7};
  const balls = [ball(0, 180, 130)];
  const rail = previewShot(balls, 'eight', input);
  const after = rail.exits[0];
  balls.push(ball(1, rail.X + after.dx * 61, rail.Y + after.dy * 61));
  const preview = previewShot(balls, 'eight', input);
  assert.equal(preview.exits[0].obj.id, 1);
  near(preview.exits[0].dist, 61 - 2*radius('eight'));
  const shot = first(balls, 'eight', input);
  assert.equal(shot.rails, 1);
  direction(preview.exits[0], balls[0]);
  while (!step(balls, shot) && !shot.firstHit) {}
  assert.equal(shot.firstHit, 1);
});

test('cut, follow, draw and side spin preview the initial post-impact velocities', () => {
  for (const spinY of [-.72, 0, .72]) for (const spinX of [-.6, .6]) {
    const balls = [ball(0, 175, 210), ball(1, 368, 215)];
    const input = {angle:0, power:.79, spinX, spinY};
    const path = previewShot(balls, 'eight', input);
    assert.equal(path.exits.length, 2);
    first(balls, 'eight', input);
    for (const p of path.exits) direction(p, balls[p.id]);
  }
});

test('outgoing object paths end at a pocket or at the next contacted ball', () => {
  const direct = [ball(0, 500, 230), ball(1, 500, 100)];
  const input = {angle:-Math.PI / 2, power:.8};
  const target = previewShot(direct, 'eight', input).exits[0];
  assert.equal(target.kind, 'pocket');
  near(target.Y, pocketRadius('eight'));
  direct.push(ball(2, 500, 45));
  const blocked = previewShot(direct, 'eight', input).exits[0];
  assert.equal(blocked.kind, 'hit');
  near(blocked.Y, 45 + 2*radius('eight'));
});

test('a clean long pot extends the short guide only with enough power and no blockers', () => {
  for (const mode of ['eight','snooker','nine']) for (const geometry of [1,2]) {
    const r = radius(mode,geometry);
    for (const power of [.18,.45]) for (const blocked of [false,true]) {
      const balls=[ball(0,500,186+2*r),ball(1,500,185)];
      if (blocked) balls.push(ball(2,500,40));
      const input={angle:-Math.PI/2,power};
      const path=previewShot(balls,mode,input,geometry);
      const arrow=path.exits.find(b=>b.id===1);
      const live=strike(balls,input,mode,geometry);
      while(!step(balls,live)) {}
      const sunk=live.potted.includes(1);
      assert.equal(sunk,power>.18 && !blocked);
      assert.equal(!!arrow.pocket,sunk);
      if(sunk){
        assert.ok(arrow.dist>115 && arrow.guideLength<=115);
        near(arrow.Y,pocketRadius(mode,geometry));
      } else {
        assert.ok(arrow.dist<=115);
        assert.equal(arrow.guideLength,undefined);
      }
    }
  }
});

test('a tap near the lip and a long follow-in scratch both get pocket feedback', () => {
  for (const [y,power,spinY,expected] of [[32,.05,0,[1]],[185,.5,1,[1,0]]]) {
    const balls=[ball(0,500,y+30),ball(1,500,y)];
    const input={angle:-Math.PI/2,power,spinY};
    const path=previewShot(balls,'nine',input);
    const live=strike(balls,input,'nine');
    while(!step(balls,live)) {}
    assert.deepEqual(live.potted,expected);
    assert.deepEqual(path.exits.filter(p=>p.pocket).map(p=>p.id),expected);
  }
});

test('a soft object stop matches the live ball and vanishes on blocked or made shots', () => {
  for(const mode of ['eight','nine','snooker']) for(const geometry of [1,2]){
    const r=radius(mode,geometry)
    for(const power of [.2,.24,.65]) for(const blocked of [true,false]){
      const balls=[ball(0,500,300+2*r),ball(1,500,299)]
      if(blocked) balls.push(ball(2,500,110))
      const input={angle:-Math.PI/2,power}
      const path=previewShot(balls,mode,input,geometry)
      const live=strike(balls,input,mode,geometry)
      while(!step(balls,live)){}
      if(blocked||balls[1].pocketed){
        assert.equal(path.objectStop,undefined)
      }else{
        assert.equal(path.objectStop.id,1)
        near(path.objectStop.x,balls[1].x)
        near(path.objectStop.y,balls[1].y)
      }
    }
  }
});

test('a short pull shows the exact stopping range before the intended collision', () => {
  for (const power of [0, .05, .1, .25, .32]) {
    const balls = [ball(0, 110, 220), ball(1, 620, 220)];
    const input = {angle:0, power};
    const shot = previewShot(balls, 'nine', input);
    assert.equal(shot.reachable, false);
    assert.deepEqual(shot.exits, []);
    const result = first(balls, 'nine', input);
    assert.equal(result.firstHit, null);
    near(shot.range, balls[0].x - 110);
  }
});

test('preview is side-effect free, including the elastic rack and winning combination', () => {
  for (const mode of ['eight', 'snooker', 'nine', 'practice', 'nine-combo']) {
    const rules = mode === 'nine-combo' ? 'nine' : mode;
    const balls = createRack(rules);
    const input = {angle:0, power:1};
    if (mode === 'nine-combo') {
      balls[0].x = 700;
      balls[0].y = 244.75;
      input.angle = .412;
    }
    const before = structuredClone(balls);
    for (const b of balls) Object.freeze(b);
    const preview = previewShot(Object.freeze(balls), rules, input);
    assert.deepEqual(balls, before);
    const shot = first(before, rules, input);
    assert.equal(preview.obj.id, shot.firstHit);
    while (!step(before, shot)) {}
    if (mode === 'nine-combo') assert.ok(shot.potted.includes(9));
    if (mode === 'eight' || mode === 'practice') assert.deepEqual(shot.potted, [9]);
    if (mode === 'nine') assert.deepEqual(shot.potted, []);
  }
});

test('400 seeded shots agree with the predicted first event across game modes', () => {
  let seed = 6321;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 400; i++) {
    const mode = ['snooker','eight','nine','practice'][i%4];
    const balls = [];
    for (let j = 0; j < 8; j++) {
      let x, y;
      do {x = random()*1000; y = random()*500}
      while (!validPlacement(balls, x, y, mode, j));
      balls.push(ball(j, x, y));
    }
    const input = {angle:random()*Math.PI*2, power:random(), spinX:random()-.5, spinY:random()-.5};
    const path = previewShot(balls, mode, input);
    const shot = first(balls, mode, input);
    const kind = shot.firstHit ? 'hit' : shot.rails ? 'rail' : shot.potted.length ? 'pocket' : 'short';
    assert.equal(path.reachable ? path.kind : 'short', kind);
    if (kind === 'hit') assert.equal(shot.firstHit, path.obj.id);
    if (kind === 'pocket') assert.equal(shot.potted[0], 0);
  }
});
