import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { createRequire } from 'node:module';
import childProcess from 'node:child_process';
import { existsSync } from 'node:fs';
import { startServer } from '../app/server.mjs';
import { strike, step } from '../app/shared/physics.mjs';
import { resolveShot } from '../app/shared/rules.mjs';

const require = createRequire(new URL('../app/server.mjs', import.meta.url));
const WebSocket = require('ws');

async function setup(t) {
  const server = await startServer({ port:0, host:'127.0.0.1' });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const clients = new Set();
  t.after(async () => {
    // Let all close handshakes finish in the same timer context as the test.
    // No outstanding ws close timers should leak into the next virtual clock.
    const stopped = Array.from(clients, ws => new Promise(resolve => {
      ws.once('close',resolve);
      ws.terminate();
    }));
    if (server.listening) stopped.push(new Promise(resolve=>server.close(resolve)));
    await Promise.all(stopped);
  });
  async function connect(address = origin, options = {}) {
    const ws = new WebSocket(address.replace('http:', 'ws:') + '/ws', { origin, ...options });
    clients.add(ws);
    ws.once('close',()=>clients.delete(ws));
    const queue = [];
    const events = new EventEmitter();
    ws.on('message', raw => {
      queue.push(JSON.parse(raw));
      events.emit('data');
    });
    await once(ws, 'open');
    return {
      ws,
      send(type, data = {}) { ws.send(JSON.stringify({ ...data, type })); },
      async next(type, ms = 8000) {
        if (!queue.length) {
          const timeout = new Error('No '+type+' frame within '+ms+'ms');
          try { await once(events, 'data', { signal:AbortSignal.timeout(ms) }); }
          catch(error) { throw error.name==='AbortError' ? timeout : error; }
        }
        const result = queue.shift();
        assert.equal(result?.type, type, JSON.stringify(result));
        return result;
      }
    };
  }
  return { origin, server, connect };
}

async function pair(t, mode, bestOf, looks = []) {
  const site = await setup(t);
  const a = await site.connect();
  const b = await site.connect();
  a.send('create', { mode, bestOf, name:'阿南', look:looks[0] });
  const host = await a.next('joined');
  assert.match(host.code, /^\d{6}$/);
  assert.equal(host.seat, 0);
  assert.equal((await a.next('state')).players[1], null);
  a.send('shot', { power:1, angle:0 });
  assert.equal((await a.next('error')).reason, 'offline');
  b.send('join', { code:host.code, name:'小北', look:looks[1] });
  const guest = await b.next('joined');
  assert.equal(guest.seat, 1);
  const state = await a.next('state');
  const visitorState = await b.next('state');
  assert.equal(visitorState.canShare, false);
  assert.equal(visitorState.shareUrl, '');
  assert.equal(visitorState.releaseId, '');
  assert.equal(state.releaseId, '');
  assert.deepEqual(state.players,visitorState.players);
  assert.equal(JSON.stringify(visitorState).includes(host.token), false);
  assert.equal(state.bestOf, bestOf ?? 0);
  assert.equal(state.bestOf, visitorState.bestOf);
  assert.equal(state.matchNo, 1);
  assert.equal(state.matchRound, 1);
  assert.equal(state.matchWinner, null);
  assert.equal(state.targetWins, Math.ceil((bestOf ?? 0)/2));
  assert.ok(!('lastShot' in state) && !('lastShot' in visitorState));
  assert.deepEqual(state.game, visitorState.game);
  assert.ok(state.players.every(p => p.online));
  assert.equal(state.players[1].name, '小北');
  return { ...site, a, b, host, guest, state };
}

test('Static game files only, local diagnostics, origin check', async t => {
  const { origin, connect } = await setup(t);
  const get = (path, options) => fetch(origin + path, options);
  assert.equal(await (await get('/healthz')).text(), 'ok');
  const info = await (await get('/api/lan')).json();
  assert.deepEqual(info.urls, []);
  assert.equal(info.activeRooms, 0);
  assert.equal(info.localClients, 0);
  const proxyInfo = await (await get('/api/lan', { headers:{ 'x-forwarded-for':'192.0.2.1' } })).json();
  assert.deepEqual(proxyInfo, { urls:[] });
  for (const path of ['/shared/rules.mjs', '/shared/physics.mjs']) {
    const result = await get(path, { method:'HEAD' });
    assert.equal(result.status, 200);
    assert.match(result.headers.get('content-type'), /javascript/);
    const etag = result.headers.get('etag');
    assert.ok(etag);
    const cached = await get(path,{headers:{'if-none-match':etag}});
    assert.equal(cached.status,304);
    assert.equal((await cached.arrayBuffer()).byteLength,0);
    const fresh = await get(path,{headers:{'if-none-match':'"different"'}});
    assert.equal(fresh.status,200);
    assert.equal((await fresh.arrayBuffer()).byteLength,Number(result.headers.get('content-length')));
  }
  for (const path of ['/server.mjs','/package.json','/node_modules/ws/index.js',
    '/assets/..%2fserver.mjs','/assets/%2e%2e%5capp.js','/assets/nul.txt']) {
    assert.equal((await get(path)).status, 404);
  }
  await assert.rejects(connect(origin, { origin:'https://invalid.example' }), /403/);
});

test('Nine-ball: two independent replays, a legal combination win, points, rematch and leave', async t => {
  const { a, b, state, host, connect } = await pair(t, 'nine');
  const c = await connect();
  c.send('join', { code:host.code });
  assert.equal((await c.next('error')).reason, 'full');
  b.send('shot', { angle:0, power:1 });
  assert.equal((await b.next('error')).reason, 'turn');
  a.send('shot', { angle:0, power:1.001 });
  assert.equal((await a.next('error')).reason, 'invalid');
  a.send('aim', { angle:-0.17, power:0.76, spinX:0.18 });
  assert.deepEqual(await b.next('aim'), {
    type:'aim', seat:0, angle:-0.17, power:0.76, spinX:0.18, spinY:0
  });
  a.send('shot', { angle:0, power:0.08, seq:state.seq });
  a.send('shot', { angle:0, power:1, seq:state.seq });
  assert.deepEqual(await a.next('shot'), await b.next('shot'));
  assert.equal((await a.next('error')).reason, 'busy');
  const foul = await a.next('state');
  assert.equal(foul.game.turn, 1);
  assert.equal(foul.game.ballInHand, true);
  assert.equal(foul.game.shots, 1);
  assert.deepEqual(foul.game, (await b.next('state')).game);
  b.send('place', { x:750, y:250 });
  assert.equal((await b.next('error')).reason, 'invalid');
  b.send('place', { x:700, y:244.75 });
  const start = await a.next('state');
  assert.deepEqual(start.game, (await b.next('state')).game);
  b.send('shot', { angle:0.412, power:1, seq:start.seq });
  const input = await a.next('shot');
  assert.deepEqual(input, await b.next('shot'));
  const game = start.game;
  const shot = strike(game.balls, input, game.mode);
  for (let i = 1; i <= input.steps; i++) assert.equal(step(game.balls, shot, game.mode), i === input.steps);
  assert.equal(shot.firstHit,1);
  assert.deepEqual(shot.potted,[3,9]);
  resolveShot(game, shot);
  const win = await a.next('state');
  assert.deepEqual(win.game, JSON.parse(JSON.stringify(game)));
  assert.deepEqual(win.game, (await b.next('state')).game);
  assert.deepEqual(win.game.scores, [0, 2]);
  assert.deepEqual(win.wins, [0, 1]);
  assert.equal(win.matchWinner, null);
  assert.equal(win.game.winner, 1);
  b.send('rematch');
  assert.deepEqual((await b.next('state')).rematch, [false, true]);
  await a.next('state');
  a.send('rematch');
  const next = await a.next('state');
  assert.deepEqual(next.game, (await b.next('state')).game);
  assert.equal(next.round, 2);
  assert.equal(next.game.turn, 1);
  assert.deepEqual(next.game.scores, [0, 0]);
  assert.deepEqual(next.wins, [0, 1]);
  assert.equal(next.matchNo, 1);
  assert.equal(next.matchRound, 2);
  b.send('shot', { angle:0, power:0.9, seq:start.seq });
  assert.equal((await b.next('error')).reason, 'stale');
  await a.next('state');
  await b.next('state');
  b.send('leave');
  assert.equal((await a.next('closed')).reason, 'left');
  c.send('join', { code:host.code });
  assert.equal((await c.next('error')).reason, 'missing');
});

test('Snooker: disconnect during motion, authenticated resume, single penalty and synchronization', async t => {
  const { a, b, guest, connect } = await pair(t, 'snooker');
  a.send('shot', { angle:Math.PI / 2, power:0.21 });
  const motion = await a.next('shot');
  await b.next('shot');
  b.ws.terminate();
  const offline = await a.next('state');
  assert.equal(offline.busy, true);
  assert.equal(offline.players[1].online, false);
  const reconnected = await connect();
  reconnected.send('resume', { code:guest.code, token:'wrong' });
  assert.equal((await reconnected.next('error')).reason, 'token');
  reconnected.send('resume', { code:guest.code, token:guest.token });
  assert.deepEqual(await reconnected.next('joined'), guest);
  const snapshot = await reconnected.next('state');
  assert.equal(snapshot.busy, true);
  assert.equal(snapshot.active.seq, motion.seq);
  assert.equal(snapshot.active.steps, motion.steps);
  assert.equal(snapshot.lastShot, null);
  assert.equal((await a.next('state')).players[1].online, true);
  const settled = await reconnected.next('state');
  assert.deepEqual(settled.game, (await a.next('state')).game);
  assert.deepEqual(settled.game.scores, [0, 4]);
  assert.equal(settled.game.shots, 1);
  assert.equal(settled.game.turn, 1);
});

// Run real WS and original physics. Advance only the server playback delay,
// so every rack in a long series is covered without adding 20s to the suite.
async function shootAndSettle(t, shooter, opponent, input) {
  shooter.send('shot', input);
  const motion = await shooter.next('shot');
  assert.deepEqual(await opponent.next('shot'), motion);
  t.mock.timers.tick(Math.ceil(motion.steps * 1000 / 120));
  const state = await matchingState(shooter, opponent);
  return { motion, state };
}
async function matchingState(a, b) {
  const first = await a.next('state');
  const second = await b.next('state');
  for (const key of ['game','seq','round','rematch','bestOf','targetWins','wins','matchNo','matchRound','matchWinner']) {
    assert.deepEqual(first[key], second[key]);
  }
  assert.ok(!('lastShot' in first) && !('lastShot' in second));
  return first;
}
async function rematchBoth(a, b, current) {
  a.send('rematch', {seq:current.seq});
  const pending = await matchingState(a, b);
  assert.equal(pending.round, current.round);
  assert.deepEqual(pending.rematch, [true, false]);
  assert.deepEqual(pending.wins, current.wins);
  assert.equal(pending.matchWinner, current.matchWinner);
  b.send('rematch', {seq:current.seq});
  const next = await matchingState(a, b);
  assert.equal(next.round, current.round + 1);
  assert.equal(next.seq, current.seq + 1);
  assert.equal(next.game.turn, current.round % 2);
  assert.equal(next.game.shots, 0);
  assert.equal(next.matchWinner, null);
  return next;
}

for (const bestOf of [1,3,5]) {
  test('Best of '+bestOf+': points, match winner, reconnect and bilateral restart', async t => {
    t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.now()});
    const { a, b, guest, state, connect } = await pair(t,'nine',bestOf);
    const clients = [a,b], wins = [0,0];
    let current = state;
    // A restart before any result changes the breaker, not the match score.
    if (bestOf === 5) {
      current = await rematchBoth(a,b,current);
      assert.equal(current.matchRound, 1);
      assert.deepEqual(current.wins, [0,0]);
    }
    for (let n=1; n<=bestOf; n++) {
      const breaker = current.game.turn, winner = 1-breaker;
      const opener = clients[breaker], other = clients[winner];
      assert.equal(current.matchRound, n);
      const { state:foul } = await shootAndSettle(t, opener, other, { angle:0, power:.08 });
      assert.ok(foul.game.ballInHand);
      other.send('place', { x:700, y:244.75 });
      await matchingState(a,b);
      const {state:result} = await shootAndSettle(t, other, opener, { angle:.412, power:1 });
      wins[winner]++;
      assert.deepEqual(result.wins, wins);
      assert.equal(result.game.winner, winner);
      assert.equal(result.matchWinner, n === bestOf ? winner : null);
      assert.equal(result.matchRound, n);
      assert.equal(result.matchNo, 1);
      assert.equal(result.bestOf, bestOf);
      assert.equal(result.targetWins, Math.ceil(bestOf/2));
      current = result;
      if (n < bestOf) current = await rematchBoth(a,b,current);
    }
    b.ws.terminate();
    assert.equal((await a.next('state')).players[1].online, false);
    const again = await connect();
    again.send('resume', {code:guest.code,token:guest.token});
    await again.next('joined');
    const recovered = await again.next('state');
    assert.equal(recovered.matchWinner, current.matchWinner);
    assert.deepEqual(recovered.wins, wins);
    assert.equal(recovered.matchRound, bestOf);
    assert.equal(recovered.lastShot.input.seq, current.seq);
    assert.equal(recovered.lastShot.before.shots, 1);
    assert.equal('after' in recovered.lastShot, false);
    assert.equal('lastShot' in await a.next('state'), false);
    const reset = await rematchBoth(a,again,current);
    assert.deepEqual(reset.wins,[0,0]);
    assert.equal(reset.matchNo,2);
    assert.equal(reset.matchRound,1);
    assert.equal(reset.matchWinner,null);
  });
}

test('A short series ends on reaching the target, not after all possible racks', async t => {
  t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.now()});
  const {a,b} = await pair(t,'nine',3);
  for (let n=1;n<=2;n++) {
    await shootAndSettle(t,a,b,{angle:0,power:.08});
    b.send('place',{x:700,y:244.75});
    await matchingState(a,b);
    const {state} = await shootAndSettle(t,b,a,{angle:.412,power:1});
    if (n===1) {
      const next = await rematchBoth(a,b,state);
      const restarted = await rematchBoth(a,b,next);
      assert.equal(restarted.matchRound,2);
      assert.equal(restarted.game.turn,0);
      assert.deepEqual(restarted.wins,[0,1]);
    } else {
      assert.equal(state.matchWinner,1);
      assert.equal(state.matchRound,2);
      assert.deepEqual(state.wins,[0,2]);
    }
  }
});

test('Only fixed, independently throttled reactions reach either seat, including mid-shot', async t => {
  t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.now()});
  const { a,b,connect,guest } = await pair(t,'eight',3);
  for (const id of ['custom text','constructor','<b>hello</b>',{},null,['nice'],1]) b.send('reaction',{id});
  b.send('reaction',{id:'nice',seat:0,text:'ignored',url:'ignored'});
  const nice = {type:'reaction',seat:1,id:'nice'};
  assert.deepEqual(await a.next('reaction'), nice);
  assert.deepEqual(await b.next('reaction'), nice);
  b.send('reaction',{id:'gg'});
  a.send('shot',{angle:0,power:.08});
  const shot = await a.next('shot');
  assert.deepEqual(await b.next('shot'),shot);
  a.send('reaction',{id:'wow'});
  const wow = {type:'reaction',seat:0,id:'wow'};
  assert.deepEqual(await a.next('reaction'),wow);
  assert.deepEqual(await b.next('reaction'),wow);
  t.mock.timers.tick(Math.ceil(shot.steps*1000/120));
  const settled = await matchingState(a,b);
  assert.equal(settled.seq,1);
  assert.equal(settled.game.shots,1);
  const resumed = await connect();
  resumed.send('resume',{code:guest.code,token:guest.token});
  await resumed.next('joined');
  await resumed.next('state');
  await a.next('state');
  resumed.send('reaction',{id:'oops'});
  resumed.send('ping',{t:9});
  assert.equal((await resumed.next('pong')).t,9);
  t.mock.timers.tick(2000);
  resumed.send('reaction',{id:'thanks'});
  const thanks = {type:'reaction',seat:1,id:'thanks'};
  assert.deepEqual(await a.next('reaction'),thanks);
  assert.deepEqual(await resumed.next('reaction'),thanks);
});

test('Resuming after repeated cue placement includes exact pre- and post-shot replay frames', async t => {
  t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.now()});
  const {a,b,guest,connect,state} = await pair(t,'nine',5);
  const {state:foul,motion} = await shootAndSettle(t,a,b,{angle:0,power:.08});
  for(const x of [620,700]) {
    b.send('place',{x,y:245});
    await matchingState(a,b);
  }
  b.ws.terminate();
  const offline = await a.next('state');
  assert.equal(offline.players[1].resumeUntil,Date.now()+900000);
  const restored = await connect();
  restored.send('join',{code:guest.code,name:'小北'});
  assert.equal((await restored.next('error')).reason,'full');
  restored.send('resume',{code:guest.code,token:guest.token});
  await restored.next('joined');
  const snapshot = await restored.next('state');
  assert.equal(snapshot.game.balls[0].x,700);
  assert.deepEqual(snapshot.lastShot,{before:state.game,input:motion,after:foul.game});
  assert.equal('lastShot' in await a.next('state'),false);
  await rematchBoth(a,restored,snapshot);
  const another = await connect();
  another.send('resume',{code:guest.code,token:guest.token});
  await another.next('joined');
  assert.equal((await another.next('state')).lastShot,null);
});

test('Invalid match formats rejected and expired reserved seats cannot be restored', async t => {
  t.mock.timers.enable({apis:['Date'],now:Date.now()});
  const {a,b,guest,connect} = await pair(t,'eight',1);
  const another = await connect();
  for(const bestOf of [true,'3',null,-1,2,4,7,{},[5]]) {
    another.send('create',{mode:'nine',bestOf});
    assert.equal((await another.next('error')).reason,'format');
  }
  b.ws.terminate();
  await a.next('state');
  t.mock.timers.tick(900001);
  const closeAcknowledged=once(a.ws,'close');
  another.send('resume',{code:guest.code,token:guest.token});
  assert.equal((await another.next('error')).reason,'missing');
  assert.equal((await a.next('closed')).reason,'expired');
  await closeAcknowledged;
});

test('Look data is bounded, per-seat, independent of turns, compact and survives reconnect', async t => {
  t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.now()});
  const initial = {portrait:7,table:6,cue:7,effect:5,venue:2};
  const {a,b,connect,guest,state} = await pair(t,'eight',3,[
    {...initial,ignored:'never forwarded'},
    {portrait:8,table:1.2,cue:'7',effect:-1,venue:3}
  ]);
  assert.deepEqual(state.players[0].look,initial);
  assert.deepEqual(state.players[1].look,{portrait:1,table:0,cue:0,effect:1,venue:0});
  a.send('shot',{angle:0,power:.08});
  const input=await a.next('shot');
  await b.next('shot');
  const updated={portrait:0,table:7,cue:6,effect:0,venue:1};
  b.send('look',{seat:0,look:{...updated,name:'spoof',image:'external'}});
  const event={type:'look',seat:1,look:updated};
  assert.deepEqual(await a.next('look'),event);
  assert.deepEqual(await b.next('look'),event);
  b.send('look',{look:{portrait:-10,table:8,cue:3,effect:6}});
  updated.cue=3;
  assert.deepEqual(await b.next('look'),event);
  assert.deepEqual(await a.next('look'),event);
  b.send('look',{look:['invalid']});
  assert.deepEqual(await b.next('look'),event);
  assert.deepEqual(await a.next('look'),event);
  t.mock.timers.tick(Math.ceil(input.steps*1000/120));
  const settled=await matchingState(a,b);
  assert.equal(settled.seq,1);
  assert.equal(settled.game.shots,1);
  assert.deepEqual(settled.players[0].look,initial);
  assert.deepEqual(settled.players[1].look,updated);
  b.ws.terminate();
  await a.next('state');
  const fresh=await connect();
  fresh.send('resume',{code:guest.code,token:guest.token,look:initial});
  await fresh.next('joined');
  assert.deepEqual((await fresh.next('state')).players[1].look,updated);
  assert.deepEqual((await a.next('state')).players[1].look,updated);
});

test('Only the current owner can release a specific offline seat; new guest inherits the exact match', async t => {
  t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.now()});
  const {a,b,connect,host,guest}=await pair(t,'nine',3);
  const owner={code:host.code,token:host.token};
  const releaseRejected=async (peer, payload)=>{
    peer.send('release',payload);
    assert.equal((await peer.next('error')).reason,'release');
  };
  await releaseRejected(b,{...owner,releaseId:'invented'});
  await releaseRejected(a,{...owner,releaseId:''});
  await shootAndSettle(t,a,b,{angle:0,power:.08});
  b.send('place',{x:700,y:244.75});
  const before=await matchingState(a,b);
  const {motion,state:result}=await shootAndSettle(t,b,a,{angle:.412,power:1});
  assert.deepEqual(result.wins,[0,1]);
  assert.deepEqual(result.game.scores,[0,2]);
  assert.equal(result.game.stats[0].fouls,1);
  assert.equal(result.game.stats[1].successful,1);
  b.send('rematch');
  const pending=await matchingState(a,b);
  assert.deepEqual(pending.rematch,[false,true]);
  b.ws.terminate();
  const firstId=(await a.next('state')).releaseId;
  assert.match(firstId,/^[\w-]{20,}$/);
  await releaseRejected(a,{...owner});
  await releaseRejected(a,{...owner,releaseId:firstId,code:'wrong'});
  await releaseRejected(a,{...owner,releaseId:firstId,token:guest.token});
  const oldGuest=await connect();
  oldGuest.send('resume',{code:guest.code,token:guest.token});
  await oldGuest.next('joined');
  assert.equal((await oldGuest.next('state')).releaseId,'');
  assert.equal((await a.next('state')).releaseId,'');
  await releaseRejected(a,{...owner,releaseId:firstId});
  oldGuest.ws.terminate();
  const secondId=(await a.next('state')).releaseId;
  assert.ok(secondId && secondId!==firstId);
  await releaseRejected(a,{...owner,releaseId:firstId});
  const disconnected=once(a.ws,'close');
  a.ws.terminate();
  await disconnected;
  const resumedOwner=await connect();
  resumedOwner.send('resume',owner);
  await resumedOwner.next('joined');
  assert.equal((await resumedOwner.next('state')).releaseId,secondId);
  resumedOwner.send('release',{...owner,releaseId:secondId});
  const available=await resumedOwner.next('state');
  assert.equal(available.players[1],null);
  assert.equal(available.releaseId,'');
  assert.deepEqual(available.rematch,[false,false]);
  await releaseRejected(resumedOwner,{...owner,releaseId:secondId});
  const replacement=await connect();
  replacement.send('resume',{code:guest.code,token:guest.token});
  assert.equal((await replacement.next('error')).reason,'token');
  replacement.send('join',{code:guest.code,name:'重连好友',look:{cue:6}});
  const ticket=await replacement.next('joined');
  assert.equal(ticket.seat,1);
  assert.notEqual(ticket.token,guest.token);
  const joined=await replacement.next('state');
  const acknowledged=await resumedOwner.next('state');
  assert.equal(joined.players[1].name,'重连好友');
  assert.equal(joined.players[1].look.cue,6);
  assert.equal(joined.releaseId,'');
  assert.deepEqual(joined.lastShot,{before:before.game,input:motion});
  assert.equal('lastShot' in acknowledged,false);
  for(const s of [available,joined,acknowledged]){
    for(const key of ['code','seq','game','wins','round','bestOf','targetWins','matchNo','matchRound','matchWinner']){
      assert.deepEqual(s[key],result[key]);
    }
  }
  const next=await rematchBoth(resumedOwner,replacement,joined);
  assert.deepEqual(next.wins,[0,1]);
  assert.equal(next.matchRound,2);
});

test('Releasing an offline player during a shot still settles the active score exactly once', async t => {
  t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.now()});
  const {a,b,connect,host}=await pair(t,'snooker',5);
  a.send('shot',{angle:Math.PI/2,power:.21});
  const shot=await a.next('shot');
  await b.next('shot');
  b.ws.terminate();
  const disconnected=await a.next('state');
  a.send('release',{code:host.code,token:host.token,releaseId:disconnected.releaseId});
  assert.equal((await a.next('state')).busy,true);
  const c=await connect();
  c.send('join',{code:host.code});
  await c.next('joined');
  const inFlight=await matchingState(a,c);
  assert.equal(inFlight.active.seq,shot.seq);
  t.mock.timers.tick(Math.ceil(shot.steps*1000/120));
  const settled=await matchingState(a,c);
  assert.deepEqual(settled.game.scores,[0,4]);
  assert.equal(settled.game.stats[0].fouls,1);
  assert.equal(settled.game.shots,1);
});

test('Idle sockets without seats expire while connected players remain in the room',async t=>{
  t.mock.timers.enable({apis:['setInterval','Date'],now:Date.now()});
  const {a,b,connect}=await pair(t,'eight');
  const idle=await connect();
  const ended=once(idle.ws,'close');
  for(let n=0;n<3;n++){
    for(const p of [a,b,idle]){
      p.send('ping',{t:n});
      await p.next('pong');
    }
    t.mock.timers.tick(20000);
  }
  await ended;
  a.send('ping',{t:77});
  assert.equal((await a.next('pong')).t,77);
});

test('Sharing is opt-in, owner-only, scoped to one room and cleaned up. No external process or requests.', {
  skip:process.platform !== 'win32' || !existsSync(new URL('../cloudflared.exe', import.meta.url))
}, async t => {
  const children = [];
  const mock = t.mock.method(childProcess, 'spawn', (exe, args, options) => {
    const child = Object.assign(new EventEmitter(), {
      pid:1234, exitCode:null, stdout:new EventEmitter(), stderr:new EventEmitter(),
      kill() { this.exitCode = 0; this.emit('exit', 0); },
      exe, args, options
    });
    children.push(child);
    return child;
  });
  const { origin, connect, server } = await setup(t);
  const local = await connect();
  const forwarded = await connect(origin, { headers:{ 'x-forwarded-for':'198.51.100.1' } });
  const spoof = await connect(origin, {
    origin:'http://localhost:1234', headers:{ host:'localhost:1234' }
  });
  spoof.send('create', { mode:'eight' });
  await spoof.next('joined');
  assert.equal((await spoof.next('state')).canShare, false);
  spoof.send('share', { enabled:true });
  assert.equal((await spoof.next('share')).url, '');
  spoof.send('leave');
  await spoof.next('closed');
  forwarded.send('create', { mode:'eight' });
  const other = await forwarded.next('joined');
  assert.equal((await forwarded.next('state')).canShare, false);
  forwarded.send('share', { enabled:true });
  assert.equal((await forwarded.next('share')).url, '');
  local.send('create', { mode:'snooker' });
  const host = await local.next('joined');
  const state = await local.next('state');
  assert.equal(state.canShare, true);
  assert.equal(state.shareUntil,0);
  assert.equal(state.shareUrl, '');
  const info = await (await fetch(origin + '/api/lan')).json();
  assert.equal(info.activeRooms, 2);
  assert.equal(info.localClients, 1);
  assert.equal(mock.mock.callCount(), 0);
  local.send('share', { enabled:true, code:host.code, token:'wrong' });
  assert.equal((await local.next('share')).url, '');
  assert.equal(mock.mock.callCount(), 0);
  local.send('share', { enabled:true });
  await waitFor(() => children.length === 1);
  const child = children[0];
  assert.match(child.exe, /cloudflared\.exe$/);
  assert.equal(child.options.shell, false);
  assert.equal(child.options.windowsHide, true);
  const destination = child.args.at(-1);
  assert.match(destination, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.notEqual(destination, origin);
  assert.deepEqual(await (await fetch(destination + '/api/lan')).json(), { urls:[] });
  const url = 'https://test-only-no-network.trycloudflare.com';
  child.stderr.emit('data', 'Your new quick tunnel has been created! ' + url + ' |\n');
  const activated=Date.now();
  child.stderr.emit('data', 'Registered tunnel connection, simulated\n');
  const ready=await local.next('share');
  assert.equal(ready.url,url);
  assert.ok(ready.shareUntil >= activated + 3600000 && ready.shareUntil <= Date.now()+3600000);
  if (existsSync(new URL('../app/public-page.gz',import.meta.url))) {
    const bundle=await fetch(destination+'/',{headers:{'accept-encoding':'gzip'}});
    assert.equal(bundle.headers.get('content-encoding'),'gzip');
    assert.equal(bundle.headers.get('vary'),'Accept-Encoding');
    assert.match(await bundle.text(),/<html/i);
    const tag=bundle.headers.get('etag');
    const reload=await fetch(destination+'/',{headers:{'accept-encoding':'gzip','if-none-match':tag}});
    assert.equal(reload.status,304);
    const plain=await fetch(destination+'/',{method:'HEAD',headers:{'accept-encoding':'gzip;q=0','if-none-match':tag}});
    assert.equal(plain.status,200);
    assert.equal(plain.headers.get('content-encoding'),null);
    assert.notEqual(plain.headers.get('etag'),tag);
  }
  const op=destination.replace('http:','ws:')+'/ws';
  const deniedFile = new WebSocket(op,'break.guest.000000',{origin:'null'});
  const [denial]=await once(deniedFile,'error');
  assert.match(denial.message,/403/);
  const scopedFile = new WebSocket(op,'break.guest.'+host.code,{origin:'null'});
  await once(scopedFile,'open');
  scopedFile.send(JSON.stringify({type:'create',mode:'nine'}));
  assert.equal(JSON.parse((await once(scopedFile,'message'))[0]).reason,'missing');
  scopedFile.close();
  await once(scopedFile,'close');
  const stranger = await connect(destination, { origin:url });
  stranger.send('create', { mode:'nine' });
  assert.equal((await stranger.next('error')).reason, 'missing');
  stranger.send('join', { code:other.code });
  assert.equal((await stranger.next('error')).reason, 'missing');
  stranger.send('resume', { code:host.code, token:host.token });
  assert.equal((await stranger.next('error')).reason, 'token');
  stranger.send('join', { code:host.code });
  await stranger.next('joined');
  const guestState = await stranger.next('state');
  assert.equal(guestState.canShare, false);
  assert.equal(guestState.shareUrl, '');
  assert.equal('shareUntil' in guestState,false);
  const ownerState=await local.next('state');
  assert.equal(ownerState.shareUrl,url);
  assert.equal(ownerState.shareUntil,ready.shareUntil);
  stranger.send('share', { enabled:false, token:host.token, code:host.code });
  const denied=await stranger.next('share');
  assert.equal(denied.url,'');
  assert.equal('shareUntil' in denied,false);
  assert.equal(child.exitCode, null);
  local.ws.terminate();
  await stranger.next('state');
  const resumed = await connect();
  resumed.send('resume', { code:host.code, token:host.token });
  await resumed.next('joined');
  const resumedState=await resumed.next('state');
  assert.equal(resumedState.shareUrl,url);
  assert.equal(resumedState.shareUntil,ready.shareUntil);
  resumed.send('share', { enabled:false });
  const stopped=await resumed.next('share');
  assert.equal(stopped.url,'');
  assert.equal(stopped.shareUntil,0);
  assert.equal(child.exitCode, 0);
  const offline=await resumed.next('state');
  assert.ok(offline.releaseId);
  assert.equal(offline.players[1].online,false);
  resumed.send('share', { enabled:true });
  await waitFor(() => children.length === 2);
  // The second temporary origin has no access to the first one's browser
  // storage. Both simulated origins connect only to the loopback test proxy.
  const changed='https://test-second-no-network.trycloudflare.com';
  children[1].stderr.emit('data',changed+' |\nRegistered tunnel connection, simulated\n');
  assert.equal((await resumed.next('share')).url,changed);
  const newcomer=await connect(children[1].args.at(-1),{origin:changed});
  newcomer.send('join',{code:host.code});
  assert.equal((await newcomer.next('error')).reason,'full');
  resumed.send('release',{code:host.code,token:host.token,releaseId:offline.releaseId});
  const vacancy=await resumed.next('state');
  assert.equal(vacancy.players[1],null);
  assert.equal(vacancy.shareUrl,changed);
  newcomer.send('join',{code:host.code,look:{cue:7,venue:2}});
  assert.equal((await newcomer.next('joined')).seat,1);
  const replacement=await newcomer.next('state');
  assert.equal(replacement.players[1].look.venue,2);
  assert.deepEqual(replacement.game,offline.game);
  assert.equal((await resumed.next('state')).players[1].look.cue,7);
  resumed.send('leave');
  await resumed.next('closed');
  assert.equal(children[1].exitCode, 0);
  const finalHost = await connect();
  finalHost.send('create', { mode:'eight' });
  await finalHost.next('joined');
  await finalHost.next('state');
  finalHost.send('share', { enabled:true });
  await waitFor(() => children.length === 3);
  server.close();
  assert.equal(children[2].exitCode, 0);
});

async function waitFor(check) {
  const until = Date.now() + 1500;
  while (!check() && Date.now() < until) await new Promise(accept => setTimeout(accept, 5));
  assert.ok(check());
}
