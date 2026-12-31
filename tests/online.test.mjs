import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as flush} from 'node:timers/promises';
import {cloudSocket} from '../app/assets/online.mjs';
import {createGame,resolveShot} from '../app/shared/rules.mjs';
import {strike,step} from '../app/shared/physics.mjs';

const code='123456';
function packet() {
  return {
    version:1,code,seat:1,
    state:{
      code,game:createGame('nine'),wins:[0,0],rematch:[false,false],round:1,seq:0,
      matchNo:1,matchRound:1,matchWinner:null,bestOf:3,targetWins:2,blockUntil:0,
      rackId:'sample',user_id:'omitted',lastShot:null,
      players:['A','B'].map((name,i)=>({name,online:true,look:{cue:i},user_id:'omitted'}))
    }
  };
}
function shoot(p) {
  const q=structuredClone(p);
  const state=q.state;
  const before=structuredClone(state.game);
  const input={type:'shot',angle:0,power:.08,spinX:0,spinY:0,seat:before.turn,seq:++state.seq,steps:0};
  const shot=strike(state.game.balls,input,'nine');
  while(!step(state.game.balls,shot,'nine')){}
  resolveShot(state.game,shot);
  input.steps=shot.tick;
  state.lastShot={before,input,after:state.game};
  state.blockUntil=Date.now()+Math.ceil(input.steps*1000/120);
  q.version++;
  return q;
}
function setup(t,stream='ready') {
  t.mock.timers.enable({apis:['setTimeout','Date'],now:10000});
  const handlers=new Map(), sent=[], received=[];
  const env={next:packet(),closed:0,disconnected:0};
  const channel={on(name,handler){
    handlers.set(name,handler);
    return ()=>handlers.delete(name);
  }};
  const sdk={events:{connect({authUrl}){
    env.grant=authUrl;
    if(stream==='rejected')channel.ready=Promise.reject(new Error('events unavailable'));
    if(stream==='pending')channel.ready=new Promise(()=>{});
    return {
      channel(name){env.channel=name;return channel;},
      close(){env.disconnected++;}
    };
  }}};
  const ws=cloudSocket({sdk:stream==='missing'?undefined:sdk,post:async (body,signal)=>{
    sent.push(body);
    if(env.post)return env.post(body,signal);
    return env.next;
  }});
  ws.onmessage=e=>received.push(JSON.parse(e.data));
  ws.onclose=()=>env.closed++;
  t.after(()=>ws.close());
  return {ws,sent,received,handlers,env,
    fire:(data)=>handlers.get('change')?.({data}),
    send:(type,body={})=>ws.send(JSON.stringify({type,...body})),
    open:async (type='join')=>{
      assert.equal(ws.readyState,0);
      ws.onopen=()=>ws.send(JSON.stringify({type,code,token:'omitted',user_id:'omitted'}));
      t.mock.timers.tick(0);
      await flush();
    }
  };
}

test('Cloud subscription catches up once, filters identity fields, ignores aim and estimates ping locally',async t=>{
  const x=setup(t);
  await x.open();
  assert.equal(x.ws.readyState,1);
  assert.equal(x.env.grant,'/api/events-token?code='+code);
  assert.equal(x.env.channel,'room:'+code);
  assert.deepEqual(x.sent,[{type:'join',code},{type:'resume',code}]);
  assert.deepEqual(x.received.map(m=>m.type),['joined','state']);
  assert.equal(x.received[0].token,'cloud');
  assert.equal(x.received[1].rackId,'sample');
  assert.ok(!JSON.stringify(x.received).includes('omitted'));
  x.send('ping',{t:Date.now()});
  x.send('aim',{power:.7,angle:1});
  assert.equal(x.received.at(-1).type,'pong');
  assert.equal(x.sent.length,2);
  x.env.next=packet();x.env.next.version=3;
  x.handlers.get('$reset')();
  await flush();
  assert.equal(x.sent.length,3);
  assert.equal(x.received.at(-1).type,'state');
  x.fire({version:2,state:packet().state});
  assert.equal(x.received.length,4);
  x.fire({reaction:{seat:0,id:'nice'}});
  x.fire({reaction:{seat:0,id:'nice'}});
  assert.deepEqual(x.received.slice(4),[{type:'reaction',seat:0,id:'nice'}]);
  x.env.next={closed:true};
  x.send('leave');
  await flush();
  assert.deepEqual(x.sent.at(-1),{type:'leave',code});
  assert.equal(x.received.at(-1).type,'closed');
  assert.equal(x.env.closed,1);
  assert.equal(x.env.disconnected,1);
  assert.equal(x.handlers.size,0);
});

test('Concurrent HTTP and SDK confirmations produce a single shot and a delayed, current final state',async t=>{
  const x=setup(t);
  x.env.next.seat=0;
  await x.open('create');
  const result=x.env.next=shoot(x.env.next);
  x.send('shot',{seq:0,angle:0,power:.08});
  x.fire(result);
  await flush();
  const updated=structuredClone(result);
  updated.version++;
  updated.state.players[1].look.cue=6;
  x.fire(updated);
  x.fire(result);
  assert.deepEqual(x.received.map(m=>m.type),['joined','state','shot']);
  assert.deepEqual(x.received[2],result.state.lastShot.input);
  t.mock.timers.tick(result.state.blockUntil-Date.now()-1);
  assert.equal(x.received.length,3);
  t.mock.timers.tick(1);
  const final=x.received.at(-1);
  assert.equal(final.type,'state');
  assert.deepEqual(final.game,result.state.game);
  assert.equal(final.players[1].look.cue,6);
  assert.deepEqual(final.lastShot,result.state.lastShot);
  assert.equal(final.game.shots,1);
  assert.equal(x.sent.length,3);
});

test('Cloud resume mid-shot preserves the animation; closing cancels delayed delivery',async t=>{
  const x=setup(t);
  x.env.next=shoot(x.env.next);
  x.env.next.state.blockUntil-=150;
  await x.open('resume');
  const busy=x.received.at(-1);
  assert.equal(busy.busy,true);
  assert.equal(busy.active.elapsed,150);
  assert.equal(busy.game.shots,0);
  t.mock.timers.tick(900);
  assert.equal(x.received.at(-1).game.shots,1);
  x.fire(shoot(x.env.next));
  assert.equal(x.received.at(-1).type,'shot');
  x.ws.close();
  x.ws.close();
  t.mock.timers.tick(10000);
  assert.equal(x.received.at(-1).type,'shot');
  assert.equal(x.env.closed,1);
  assert.equal(x.env.disconnected,1);
});

test('Cloud adapter rejects invalid entry without subscribing',async t=>{
  const x=setup(t);
  x.env.next={error:'找不到房间'};
  await x.open('join');
  assert.deepEqual(x.received,[{type:'error',reason:'join',message:'找不到房间'}]);
  assert.equal(x.handlers.size,0);
});

for(const stream of ['missing','rejected','pending']){
  test('HTTP catches missed joins and scores when events are '+stream,async t=>{
    const x=setup(t,stream);
    const p=packet();
    x.env.next={...p,seat:0,state:{...p.state,players:[p.state.players[0],null]}};
    await x.open('create');
    assert.equal(x.ws.readyState,1);
    const joined=x.env.next={...p,seat:0,version:2};
    t.mock.timers.tick(1300);await flush();
    assert.deepEqual(x.sent.at(-1),{type:'resume',code,version:1});
    assert.equal(x.received.at(-1).players[1].name,'B');
    const result=x.env.next=shoot(joined);
    t.mock.timers.tick(1300);await flush();
    assert.equal(x.received.at(-1).busy,false);
    assert.deepEqual(x.received.at(-1).game,result.state.game);
    assert.deepEqual(x.received.at(-1).lastShot,result.state.lastShot);
    assert.equal(x.received.filter(m=>m.type==='shot').length,0);
    x.env.next={version:3};
    t.mock.timers.tick(1300);await flush();
    assert.equal(x.received.length,4);
    const n=x.sent.length;
    x.ws.close();
    t.mock.timers.tick(20000);await flush();
    assert.equal(x.sent.length,n);
  });
}

test('Foreground refresh merges repeated resets; an older unchanged poll cannot undo a live score',async t=>{
  const x=setup(t);
  const doc=new EventTarget(),win=new EventTarget();
  globalThis.document=doc;
  globalThis.window=win;
  t.after(()=>{delete globalThis.document;delete globalThis.window;});
  await x.open();
  doc.hidden=true;
  doc.dispatchEvent(new Event('visibilitychange'));
  t.mock.timers.tick(30000);await flush();
  assert.equal(x.sent.length,2);
  const {promise,resolve}=Promise.withResolvers();
  x.env.next=promise;
  doc.hidden=false;
  doc.dispatchEvent(new Event('visibilitychange'));
  win.dispatchEvent(new Event('online'));
  x.handlers.get('$reset')();
  x.handlers.get('$reset')();
  assert.equal(x.sent.length,3);
  const result=shoot(packet());
  x.fire(result);
  x.env.next={version:2};
  resolve({version:1});
  await flush();
  assert.deepEqual(x.sent.slice(-2),[{type:'resume',code,version:1},{type:'resume',code,version:2}]);
  t.mock.timers.tick(1000);
  assert.deepEqual(x.received.at(-1).game,result.state.game);
  assert.equal(x.received.filter(m=>m.type==='shot').length,1);
  x.ws.close();
  win.dispatchEvent(new Event('online'));
  assert.equal(x.sent.length,4);
});

test('Resume uses server time, plays only the remaining frames, then accepts an immediate placement',async t=>{
  const x=setup(t);
  await x.open();
  const q=shoot(packet());
  q.serverNow=Date.now()+270000;
  q.state.blockUntil+=270000-100;
  x.env.next=q;
  x.handlers.get('$reset')();await flush();
  const busy=x.received.at(-1);
  assert.equal(busy.busy,true);
  assert.equal(busy.active.elapsed,100);
  assert.equal(busy.game.shots,0);
  const placed=structuredClone(q);
  placed.version++;
  placed.state.seq++;
  placed.state.game.balls[0].x+=30;
  x.fire(placed);
  assert.deepEqual(x.received.at(-2).game,q.state.game);
  assert.deepEqual(x.received.at(-1).game,placed.state.game);
  const count=x.received.length;
  t.mock.timers.tick(1000);
  assert.equal(x.received.length,count);
});

test('A temporary network error backs off, and three successive failures hand off to rejoin',async t=>{
  const x=setup(t);
  await x.open();
  const fail=()=>{throw new Error('network down');};
  x.env.post=fail;
  t.mock.timers.tick(4000);await flush();
  assert.equal(x.ws.readyState,1);
  x.env.post=null;
  x.env.next=packet();x.env.next.version++;
  t.mock.timers.tick(1000);await flush();
  assert.equal(x.received.length,3);
  x.env.post=fail;
  for(const delta of [4000,1000,2000]){
    t.mock.timers.tick(delta);
    await flush();
  }
  assert.equal(x.env.closed,1);
  assert.equal(x.ws.readyState,3);
  assert.ok(!x.received.some(m=>m.type==='closed'));
});

test('A confirmed shot survives HTTP failure without a duplicate, and leaving survives socket cleanup',async t=>{
  const x=setup(t);
  x.env.next.seat=0;
  await x.open('create');
  const {promise,reject}=Promise.withResolvers();
  x.env.next=promise;
  x.send('shot',{seq:0,angle:0,power:.08});
  const result=shoot(packet());
  x.fire(result);
  reject(new Error('late error'));
  await flush();
  t.mock.timers.tick(1000);
  assert.equal(x.ws.readyState,1);
  assert.deepEqual(x.received.at(-1).game,result.state.game);
  assert.equal(x.sent.filter(m=>m.type==='shot').length,1);
  let leave;
  x.env.post=(_,signal)=>{leave=signal;return {closed:true};};
  x.send('leave');
  x.ws.close();
  assert.equal(leave.aborted,false);
});

test('Delayed shot acknowledgement after local playback releases the next turn immediately',async t=>{
  const x=setup(t,'missing');
  x.env.next.seat=0;
  await x.open('create');
  const result=shoot(x.env.next);
  const {promise,resolve}=Promise.withResolvers();
  x.env.next=promise;
  x.send('shot',{seq:0,angle:0,power:.08});
  const elapsed=result.state.blockUntil-Date.now()+20;
  t.mock.timers.tick(elapsed);
  resolve({...result,serverNow:Date.now()});
  await flush();
  assert.deepEqual(x.received.map(m=>m.type),['joined','state','state']);
  assert.deepEqual(x.received.at(-1).game,result.state.game);
  assert.equal(x.received.at(-1).busy,false);
});

test('A stalled version check aborts, then the next poll recovers all missed turns',async t=>{
  const x=setup(t);
  await x.open();
  let stalled;
  x.env.post=(_,signal)=>new Promise((resolve,reject)=>{
    stalled=signal;
    signal.addEventListener('abort',()=>reject(signal.reason));
  });
  x.handlers.get('$reset')();
  t.mock.timers.tick(8500);await flush();
  assert.equal(stalled.aborted,true);
  assert.equal(x.env.closed,0);
  x.env.post=null;
  const result=x.env.next=shoot(shoot(packet()));
  t.mock.timers.tick(1000);await flush();
  assert.equal(x.received.at(-1).seq,2);
  assert.equal(x.received.at(-1).busy,false);
  assert.deepEqual(x.received.at(-1).game,result.state.game);
  x.fire(shoot(packet()));
  assert.equal(x.received.at(-1).seq,2);
});

test('Joining while the event channel starts still catches the opening shot promptly',async t=>{
  const x=setup(t);
  await x.open('join');
  const q=shoot(packet());
  x.env.next=q;
  t.mock.timers.tick(650);await flush();
  assert.deepEqual(x.sent.at(-1),{type:'resume',code,version:1});
  x.fire(q);
  t.mock.timers.tick(1200);await flush();
  assert.deepEqual(x.received.at(-1).game,q.state.game);
  assert.equal(x.received.filter(m=>m.game?.shots===1).length,1);
});

test('Timed entry uses a lightweight subscription check and promptly notices a missed join',async t=>{
  const x=setup(t);
  x.env.next.seat=0;
  x.env.next.serverNow=Date.now();
  x.env.next.state.players[1]=null;
  await x.open('create');
  assert.deepEqual(x.sent[1],{type:'resume',code,version:1});
  x.env.next={...packet(),version:2,serverNow:Date.now()+650};
  t.mock.timers.tick(650);await flush();
  assert.equal(x.received.at(-1).players[1].name,'B');
  assert.equal(x.sent.length,3);
});

test('An opponent push lagging by 100 ms catches up without skipping impact or adding a second turn lock',async t=>{
  const x=setup(t);
  x.env.next.serverNow=Date.now();
  await x.open();
  const q=shoot(x.env.next);
  const duration=q.state.blockUntil-Date.now();
  t.mock.timers.tick(100);
  x.fire(q);
  const moving=x.received.at(-1);
  assert.equal(moving.busy,true);
  assert.ok(moving.active.elapsed<1);
  assert.ok(moving.active.playbackRate>1 && moving.active.playbackRate<=1.5);
  assert.ok(Math.abs(moving.active.playbackRate*(duration-100)-duration)<.001);
  assert.equal(moving.game.shots,0);
  t.mock.timers.tick(duration-101);
  assert.equal(x.received.at(-1),moving);
  t.mock.timers.tick(1);
  assert.deepEqual(x.received.at(-1).game,q.state.game);
  assert.equal(x.received.at(-1).lastShot.input.playbackRate,undefined);
});

test('A live short stroke missed by the stream is still briefly visible once, without a full replay',async t=>{
  const x=setup(t,'missing');
  x.env.next.serverNow=Date.now();
  await x.open();
  const q=x.env.next=shoot(x.env.next);
  q.serverNow=Date.now()+1300;
  t.mock.timers.tick(1300);await flush();
  const moving=x.received.at(-1);
  assert.equal(moving.busy,true);
  assert.equal(moving.game.shots,0);
  assert.equal(moving.active.playbackRate,1.5);
  assert.ok(moving.active.elapsed>0);
  t.mock.timers.tick(229);
  assert.equal(x.received.at(-1),moving);
  t.mock.timers.tick(1);
  assert.deepEqual(x.received.at(-1).game,q.state.game);
  t.mock.timers.tick(1300);await flush();
  assert.equal(x.received.filter(m=>m.busy).length,1);
});

test('A delayed event never replays our predicted shot, nor a stale turn after foreground recovery',async t=>{
  const x=setup(t);
  x.env.next.seat=0;
  x.env.next.serverNow=Date.now();
  await x.open('create');
  const q=shoot(x.env.next);
  t.mock.timers.tick(800);
  x.fire(q);
  assert.deepEqual(x.received.map(m=>m.type),['joined','state','state']);
  assert.equal(x.received.at(-1).busy,false);
  const peer=x.env.next=shoot(q);
  t.mock.timers.tick(650);
  peer.serverNow=Date.now();
  x.handlers.get('$reset')();await flush();
  assert.deepEqual(x.received.at(-1).game,peer.state.game);
  assert.equal(x.received.filter(m=>m.busy).length,0);
});

test('While the balls move, the adapter does not request a second HTTP snapshot',async t=>{
  const x=setup(t,'missing');
  const p=x.env.next;
  p.serverNow=Date.now();
  await x.open();
  const next=shoot(p);
  next.state.lastShot.input.steps=360;
  next.state.blockUntil=Date.now()+3000;
  x.env.next=next;
  next.serverNow=Date.now()+1300;
  t.mock.timers.tick(1300);await flush();
  assert.equal(x.received.at(-1).busy,true);
  const count=x.sent.length;
  t.mock.timers.tick(1699);await flush();
  assert.equal(x.sent.length,count);
  t.mock.timers.tick(1);
  assert.equal(x.received.at(-1).busy,false);
  t.mock.timers.tick(1300);await flush();
  assert.equal(x.sent.length,count+1);
});

test('A silent push connection temporarily shortens checks only when waiting for the next opponent stroke',async t=>{
  const x=setup(t);
  x.env.next.serverNow=Date.now();
  await x.open();
  const q=x.env.next=shoot(x.env.next);
  q.state.game.turn=0; // opponent continues at the table
  q.serverNow=Date.now()+650;
  t.mock.timers.tick(650);await flush();
  t.mock.timers.tick(230);await flush();
  const n=x.sent.length;
  x.env.next={version:2};
  t.mock.timers.tick(1299);await flush();
  assert.equal(x.sent.length,n);
  t.mock.timers.tick(1);await flush();
  assert.equal(x.sent.length,n+1);
  x.fire({reaction:{id:'nice',seat:0}});
  t.mock.timers.tick(1300);await flush();
  t.mock.timers.tick(1300);await flush();
  assert.equal(x.sent.length,n+2);
});

test('Public HTTP entry does not query twice and sees an opening stroke in under 650 ms',async t=>{
  const x=setup(t,'missing');
  x.env.next.serverNow=Date.now();
  await x.open();
  assert.equal(x.sent.length,1);
  const q=shoot(x.env.next);
  x.env.next={...q,serverNow:Date.now()+625};
  t.mock.timers.tick(450);await flush();
  assert.equal(x.sent.length,1);
  t.mock.timers.tick(175);await flush();
  assert.equal(x.sent.length,2);
  assert.deepEqual(x.sent[1],{type:'resume',version:1,code});
  assert.equal(x.received.at(-1).busy,true);
  t.mock.timers.tick(230);await flush();
  assert.deepEqual(x.received.at(-1).game,q.state.game);
});

test('Public HTTP coasts during local aim and accelerates when waiting on a rematch',async t=>{
  const x=setup(t,'missing');
  x.env.next.seat=0;
  x.env.next.serverNow=Date.now();
  await x.open('create');
  x.env.post=()=>({version:1,serverNow:Date.now()});
  for(let i=0;i<300;i++){t.mock.timers.tick(100);await flush();}
  const checks=x.sent.filter(m=>m.type==='resume');
  assert.ok(checks.length>=7&&checks.length<=12);
  assert.ok(checks.every(m=>m.version===1));
  x.env.post=null;
  x.env.next.state.rematch=[true,false];
  x.env.next.version=2;
  x.env.next.serverNow=Date.now();
  x.send('rematch',{accept:true,seq:0});await flush();
  const count=x.sent.length;
  t.mock.timers.tick(800);await flush();
  assert.equal(x.sent.length,count+1);
  assert.deepEqual(x.sent.at(-1),{type:'resume',version:2,code});
});

test('Quiet opponent checks back off without losing a short stroke entirely between them',async t=>{
  const x=setup(t,'missing');
  x.env.next.serverNow=Date.now();
  await x.open();
  x.env.post=()=>({version:1,serverNow:Date.now()});
  for(let i=0;i<310;i++){t.mock.timers.tick(100);await flush();}
  const n=x.sent.length;
  for(let i=0;i<25&&x.sent.length===n;i++){t.mock.timers.tick(100);await flush();}
  assert.equal(x.sent.length,n+1);
  const q=shoot(packet());
  // Simulate a nearly stationary tap at the start of a long poll gap.
  q.state.lastShot.input.steps=18;
  q.state.blockUntil=Date.now()+150;
  x.env.post=()=>({...q,serverNow:Date.now()});
  t.mock.timers.tick(1900);await flush();
  assert.equal(x.sent.length,n+1);
  t.mock.timers.tick(160);await flush();
  assert.equal(x.received.at(-1).busy,true);
  assert.equal(x.received.at(-1).active.elapsed,0);
  t.mock.timers.tick(150);await flush();
  assert.deepEqual(x.received.at(-1).game,q.state.game);
});

test('Background cancels only reads, foreground catches up immediately and ignores a superseded response',async t=>{
  const doc=new EventTarget();
  globalThis.document=doc;
  t.after(()=>{delete globalThis.document;});
  const x=setup(t,'missing');
  x.env.next.serverNow=Date.now();
  await x.open();
  const stale=Promise.withResolvers(),write=Promise.withResolvers();
  let pollSignal,actionSignal;
  x.env.post=(msg,signal)=>{
    if(msg.type==='resume'){pollSignal=signal;return stale.promise;}
    actionSignal=signal;
    return write.promise;
  };
  t.mock.timers.tick(650);await flush();
  x.send('reaction',{id:'nice'});
  doc.hidden=true;doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(pollSignal.aborted,true);
  assert.equal(actionSignal.aborted,false);
  write.resolve({ok:true});await flush();
  const count=x.sent.length;
  t.mock.timers.tick(2500);await flush();
  assert.equal(x.sent.length,count);
  const q=shoot(packet());
  q.state.blockUntil=Date.now()-900;
  q.serverNow=Date.now();
  x.env.post=()=>q;
  doc.hidden=false;doc.dispatchEvent(new Event('visibilitychange'));await flush();
  assert.equal(x.sent.length,count+1);
  assert.equal(x.received.at(-1).busy,false);
  assert.deepEqual(x.received.at(-1).game,q.state.game);
  stale.resolve({error:'stale failure'});await flush();
  assert.equal(x.ws.readyState,1);
  assert.equal(x.env.closed,0);
});

test('Out-of-order state does not replay its reaction or rewind the table',async t=>{
  const x=setup(t);
  await x.open();
  const newer=packet();newer.version=4;
  x.fire(newer);
  const n=x.received.length;
  x.fire({...packet(),version:3,reaction:{seat:0,id:'wow'}});
  assert.equal(x.received.length,n);
  x.fire({...newer,version:5,reaction:{seat:0,id:'wow'}});
  assert.equal(x.received.filter(m=>m.type==='reaction').length,1);
});


test('Pause and return change the seat indicator without changing the active turn or replaying shots',async t=>{
  const x=setup(t)
  await x.open('resume')
  const state=x.received.at(-1)
  assert.deepEqual(state.away,[false,false])
  const paused=packet()
  paused.version=2
  paused.state.away=[true,false]
  x.fire(paused)
  assert.deepEqual(x.received.at(-1),{...state,away:[true,false]})
  const resumed=packet()
  resumed.version=3
  resumed.state.away=[false,'untrusted',true]
  x.fire(resumed)
  x.fire(paused)
  assert.deepEqual(x.received.at(-1),state)
  assert.deepEqual(x.received.map(m=>m.type),['joined','state','state','state'])
})
