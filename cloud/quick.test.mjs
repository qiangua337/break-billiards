import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {quick} from './quick.mjs'
const a='a'.repeat(32),b='b'.repeat(32),c='c'.repeat(32)
const fresh=(mode='snooker')=>({type:'create',name:'甲',mode,bestOf:3})
const join=({code,invite})=>({type:'join',code,invite,name:'乙'})
const shoot=(code,seq,power=.1)=>({type:'shot',code,angle:Math.PI/2,power,seq})
function setup(t){
 const sql=new DatabaseSync(':memory:')
 sql.exec(readFileSync(new URL('./migrations/0000_rooms.sql',import.meta.url),'utf8'))
 t.after(()=>sql.close())
 const db={prepare(q){
   const statement=sql.prepare(q)
   return {bind(...args){return {
     async first(){return statement.get(...args)??null},
     async run(){return {meta:{changes:statement.run(...args).changes}}}
   }}}
 }}
 const post=async(seatKey,params)=>{
  const raw=JSON.stringify({...params,seatKey})
  const req=new Request('https://example.test/api/quick',{method:'POST',headers:{'Content-Type':'application/json'},body:raw})
  const response=await quick(req,db)
  assert.equal(response.status,200)
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  const out=await response.text()
  for(const k of [a,b,c])assert.ok(!out.includes(k))
  const j=JSON.parse(out)
  assert.equal(typeof j.serverNow,'number')
  return j
 }
 return {sql,db,post}
}
test('invites and seats, compact unchanged version, privacy, bounded input',async t=>{
 const {post,sql}=setup(t)
 const room=await post(a,fresh())
 const {code,invite}=room
 assert.equal(room.seat,0)
 assert.equal(room.version,1)
 assert.match(invite,/^[a-f0-9]{32}$/)
 for(const bad of [{...join(room),invite:undefined},{...join(room),invite:'x'},{...join(room),type:'resume'}])assert.ok((await post(c,bad)).error)
 assert.ok((await post('1234',fresh())).error)
 assert.ok((await post(a,{...fresh(),name:'x'.repeat(4200)})).error)
 const guest=await post(b,join(room))
 assert.equal(guest.seat,1)
 assert.ok(!JSON.stringify(guest).includes(invite))
 assert.equal((await post(a,{type:'resume',code})).invite,invite)
 assert.ok(!JSON.stringify(sql.prepare('SELECT * FROM break_pair17').all()).includes(a))
 for(const type of ['join','resume','reaction','look','shot','place','leave','rematch'])assert.ok((await post(c,{...join(room),type})).error)
 const same=await post(b,{code,type:'resume',version:2})
 assert.deepEqual(Object.keys(same).sort(),['serverNow','version'])
 assert.equal((await post(b,{type:'leave',code})).closed,true)
 assert.ok((await post(a,{code,type:'resume'})).error)
})
test('two simultaneous guests only claim one seat, duplicate shot committed once, match restored',async t=>{
 let now=Date.now()
 t.mock.method(Date,'now',()=>now)
 const {post}=setup(t)
 const room=await post(a,fresh()),{code}=room
 const contenders=await Promise.all([b,c].map(id=>post(id,join(room))))
 assert.equal(contenders.filter(r=>r.seat===1).length,1)
 const guest=contenders[0].seat===1?b:c
 assert.ok((await post(guest,shoot(code,0))).error)
 const pair=await Promise.all([post(a,shoot(code,0)),post(a,shoot(code,0))])
 assert.equal(pair.filter(r=>r.error).length,1)
 const first=pair.find(r=>r.state)
 assert.deepEqual(first.state.game.scores,[0,4])
 assert.equal(first.state.game.turn,1)
 assert.equal(first.state.seq,1)
 assert.ok((await post(guest,shoot(code,1))).error)
 assert.deepEqual((await post(guest,{type:'resume',code})).state,first.state)
 now=first.state.blockUntil+1
 assert.ok((await post(guest,shoot(code,0))).error)
 const second=await post(guest,shoot(code,1))
 assert.deepEqual(second.state.game.scores,[4,4])
 now=second.state.blockUntil+1
 const rematch={type:'rematch',code,seq:2,accept:true}
 await Promise.all([post(a,rematch),post(guest,rematch)])
 const reset=await post(guest,{type:'resume',code})
 assert.equal(reset.state.game.turn,1)
 assert.equal(reset.state.round,2)
 assert.notEqual(first.state.rackId,reset.state.rackId)
 assert.equal(reset.state.seq,3)
})
test('reaction delivered to peer exactly once on version progression',async t=>{
 const {post}=setup(t)
 const room=await post(a,fresh()),{code}=room
 await post(b,join(room))
 const msg={type:'reaction',id:'nice',code}
 const sent=await post(b,msg)
 assert.equal(sent.version,3)
 assert.ok((await post(b,msg)).error)
 const receipt=await post(a,{type:'resume',code,version:2})
 assert.deepEqual(receipt.reaction,{seat:1,id:'nice'})
 assert.equal((await post(a,{type:'resume',code,version:3})).reaction,undefined)
 assert.equal((await post(b,{type:'resume',code,version:2})).reaction,undefined)
})
test('concurrent open-room cap and 24 hour expiry',async t=>{
 let now=Date.now()
 t.mock.method(Date,'now',()=>now)
 const {post,sql}=setup(t)
 const rooms=await Promise.all(Array.from({length:10},()=>post(a,fresh())))
 assert.equal(rooms.filter(r=>r.state).length,8)
 now+=86400000
 assert.ok((await post(a,{type:'resume',code:rooms.find(r=>r.state).code})).error)
 assert.ok((await post(a,fresh())).state)
 assert.equal(sql.prepare('SELECT count(*) n FROM break_pair17').get().n,1)
})
for(const mode of ['eight','nine','snooker'])test(mode+' complete shot and both seats agree',async t=>{
 const {post}=setup(t)
 const room=await post(a,fresh(mode)),{code}=room
 await post(b,join(room))
 const first=await post(a,{...shoot(code,0,.98),angle:0})
 assert.equal(first.state.game.shots,1)
 assert.deepEqual((await post(b,{type:'resume',code,version:2})).state,first.state)
})
test('complete best-of-three nine-ball: ball in hand, double post, score, restart and leave',async t=>{
 let now=Date.now()
 t.mock.method(Date,'now',()=>now)
 const {post}=setup(t)
 const room=await post(a,fresh('nine')),{code}=room
 let s=(await post(b,join(room))).state
 for(let i=0;i<3;i++){
   const first=i%2,other=1-first,act=(seat,data)=>post([a,b][seat],{...data,code})
   assert.equal(s.game.turn,first)
   const foul=(await act(first,{type:'shot',seq:s.seq,angle:0,power:.08})).state
   assert.ok(foul.game.ballInHand)
   now=foul.blockUntil+1
   const move={type:'place',seq:foul.seq,x:700,y:244.75}
   const free=(await act(other,move)).state
   assert.ok((await act(other,move)).error)
   const stroke={type:'shot',seq:free.seq,angle:.412,power:1}
   const packets=await Promise.all([act(other,stroke),act(other,stroke)])
   assert.equal(packets.filter(r=>r.error).length,1)
   const end=packets.find(p=>p.state).state
   assert.equal(end.game.winner,other)
   assert.deepEqual(end.game.scores,other?[0,2]:[2,0])
   assert.deepEqual(end.wins,[[0,1],[1,1],[1,2]][i])
   assert.equal(end.matchWinner,i===2?1:null)
   assert.deepEqual((await act(first,{type:'resume'})).state,end)
   now=end.blockUntil+1
   await Promise.all([0,1].map(v=>act(v,{type:'rematch',seq:end.seq,accept:true})))
   s=(await act(other,{type:'resume'})).state
   assert.equal(s.game.turn,other)
   assert.notEqual(s.rackId,end.rackId)
 }
 assert.deepEqual(s.wins,[0,0])
 assert.equal(s.matchNo,2)
 assert.ok((await post(b,{type:'leave',code})).closed)
})

test('pause is seat-bound, idempotent and visible until a deliberate return, even in old rooms',async t=>{
 const {post,sql}=setup(t)
 const room=await post(a,fresh()),{code,invite}=room
 assert.deepEqual(room.state.away,[false,false])
 const guest=await post(b,join(room))
 // Simulate a table created by 1.8.
 const legacy=JSON.parse(sql.prepare('SELECT state FROM break_pair17 WHERE code=?').get(code).state)
 delete legacy.away
 sql.prepare('UPDATE break_pair17 SET state=? WHERE code=?').run(JSON.stringify(legacy),code)
 const read=(key,version)=>post(key,{type:'resume',code,version})
 const pause=(key,seat)=>post(key,{type:'pause',code,seat,invite})
 assert.deepEqual((await read(a)).state,guest.state)
 assert.ok((await pause(c,0)).error)
 assert.ok((await pause('',1)).error)
 assert.deepEqual(Object.keys(await read(a,2)).sort(),['serverNow','version'])
 const paused=await pause(a,1)
 assert.equal(paused.version,3)
 assert.deepEqual(paused.state,{...guest.state,away:[true,false]})
 assert.equal((await pause(a)).version,3)
 assert.deepEqual((await read(b,2)).state,paused.state)
 assert.deepEqual((await read(a,2)).state,paused.state)
 assert.deepEqual(Object.keys(await read(a,3)).sort(),['serverNow','version'])
 assert.ok((await post(b,shoot(code,0))).error)
 const both=await pause(b)
 assert.deepEqual(both.state.away,[true,true])
 const host=await read(a)
 assert.equal(host.version,5)
 assert.equal(host.invite,invite)
 assert.deepEqual(host.state.away,[false,true])
 assert.equal((await read(a)).version,5)
 const rejoined=await post(b,join(room))
 assert.equal(rejoined.version,6)
 assert.equal(rejoined.invite,undefined)
 assert.deepEqual(rejoined.state,guest.state)
 assert.deepEqual((await read(a,5)).state,rejoined.state)
})

test('simultaneous pause and shot both commit; no shot or scoreboard reset on resume',async t=>{
 let now=Date.now()
 t.mock.method(Date,'now',()=>now)
 const {post}=setup(t)
 const room=await post(a,fresh()),{code}=room
 await post(b,join(room))
 const [paused,shot]=await Promise.all([post(b,{type:'pause',code}),post(a,shoot(code,0))])
 assert.ok(paused.state&&shot.state)
 const peer=await post(a,{type:'resume',code,version:2})
 assert.equal(peer.version,4)
 assert.deepEqual(peer.state.away,[false,true])
 assert.deepEqual(peer.state.game.scores,[0,4])
 assert.equal(peer.state.seq,1)
 assert.equal(peer.state.game.turn,1)
 assert.ok(peer.state.blockUntil>now)
 const restored=await post(b,{type:'resume',code})
 assert.deepEqual(restored.state,{...peer.state,away:[false,false]})
 assert.ok((await post(b,shoot(code,1))).error)
 now=restored.state.blockUntil+1
 await post(a,{type:'pause',code})
 assert.ok((await post(a,shoot(code,1))).error)
 const second=await post(b,shoot(code,1))
 assert.deepEqual(second.state.game.scores,[4,4])
 assert.deepEqual(second.state.away,[true,false])
 assert.equal(second.state.game.turn,0)
 const host=await post(a,join(room))
 assert.equal(host.invite,room.invite)
 assert.equal(host.seat,0)
 assert.deepEqual(host.state,{...second.state,away:[false,false]})
 assert.equal((await post(a,{type:'leave',code})).closed,true)
})
