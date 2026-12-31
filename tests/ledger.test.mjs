import test from 'node:test'
import assert from 'node:assert/strict'
import { createLedger, makeRecord, normalizeRecord } from '../app/assets/ledger.mjs'
import { createGame, resolveShot } from '../app/shared/rules.mjs'
import { buildReplay } from '../app/assets/replay.mjs'
import { strike, step } from '../app/shared/physics.mjs'

const one=(i=0,extras={})=>({key:'key-'+String(i).padStart(5,'0'),kind:'ai',mode:'eight',at:1700000000000+i,
  won:i%2===0,opponent:'玩家 '+i,scores:[8,4],...extras})

test('completed, unfinished, puzzle and friend rows retain the correct player perspective',async()=>{
  const game=createGame('eight')
  const store=createLedger('owner1')
  await store.record(makeRecord({key:'roomA',game,seat:1,kind:'friend',opponent:'朋友'}))
  let s=await store.summary()
  assert.equal(s.aborted,1)
  assert.equal(s.total,0)
  game.scores=[7,8]
  game.winner=1
  const row=makeRecord({key:'roomA',game,seat:1,kind:'friend',opponent:'朋友'})
  assert.deepEqual(row.scores,[8,7])
  assert.equal(row.won,true)
  assert.equal(await store.record(row),1)
  assert.equal(await store.record(row),0)
  await store.record(makeRecord({key:'puzzleA',game,seat:1,kind:'puzzle',puzzleId:'eight-1',puzzleTitle:'一锤定音',stars:3}))
  s=await store.summary()
  assert.equal(s.total,1)
  assert.equal(s.aborted,0)
  assert.equal(s.stars['eight-1'],3)
  assert.equal(s.won,1)
  assert.equal(s.puzzleCount,1)
  assert.equal(s.list.length,1)
  assert.equal((await store.rows()).length,2)
  assert.equal((await createLedger('owner2').summary()).total,0)
})

test('many pages, interrupted sync and ack of a previous version preserve all unsent entries',async()=>{
  const a=createLedger('many'), b=createLedger('other')
  const batch=Array.from({length:357},(_,i)=>one(i))
  assert.equal(await a.merge([...batch,...batch]),357)
  let cursor='',calls=0
  for (;;) {
    const page=await a.page({cursor,limit:31})
    assert.ok(page.rows.length<=31)
    calls++
    cursor=page.cursor
    await b.merge(page.rows,{remote:true})
    if (!page.hasMore) break
  }
  assert.equal(calls,12)
  assert.deepEqual(await b.summary(),await a.summary())
  assert.deepEqual(await b.pending(),[])
  let n=0
  while (true) {
    const pending=await a.pending(37)
    if (!pending.length) break
    n+=pending.length
    await a.ack(pending)
  }
  assert.equal(n,357)
  await a.setCursor(235)
  assert.equal(await createLedger('many').getCursor(),235)
  assert.equal(await b.getCursor(),0)
  await a.record(one(999,{status:'aborted',won:null}))
  const pending=await a.pending()
  await a.record(one(999))
  await a.ack(pending)
  assert.equal((await a.pending())[0].status,'completed')
  assert.equal(await a.merge(pending,{remote:true}),0)
})

test('legacy 30-row file retains missing historical totals without inventing games',async()=>{
  const old={total:87,won:56,bests:{'首场胜利':56,'一气呵成':6},list:Array.from({length:30},(_,i)=>({
    key:'cpu'+(1700000000000+i),mode:'中式八球',opponent:'AI · 普通',score:'8 - 6',won:i%2===0,date:'12月18日'
  }))}
  const source=createLedger('legacy')
  assert.equal(await source.importJSON(JSON.stringify(old)),31)
  assert.equal(await source.importJSON(old),0)
  const stats=await source.summary()
  assert.equal(stats.total,87)
  assert.equal(stats.missing,57)
  assert.equal(stats.won,56)
  assert.equal(stats.list.length,30)
  assert.equal(stats.bests['一气呵成'],6)
  const target=createLedger('backup')
  assert.equal(await target.importJSON(await source.exportJSON()),31)
  assert.deepEqual(await target.summary(),stats)
})

test('a saved replay round-trips, excluding private and unknown data',async()=>{
  const before=createGame('nine'),after=structuredClone(before)
  const input={angle:0,power:.88}
  const shot=strike(after.balls,input,after.mode)
  while(!step(after.balls,shot)){}
  resolveShot(after,shot)
  before.token='secret'
  const row=makeRecord({game:after,opponent:'朋友',shot:{before,input,after,shooter:'玩家',connection:'secret'}})
  const book=createLedger('replay')
  assert.equal(await book.record(row),1)
  const json=await book.exportJSON()
  assert.ok(!json.includes('secret'))
  const target=createLedger('replay2')
  await target.importJSON(json)
  const replay=await target.clip(row.key)
  assert.deepEqual(buildReplay(replay.before,replay.input).settled.balls,after.balls)
  assert.ok((await target.rows())[0].hasShot)
  assert.ok(!(await target.rows())[0].shot)
})

test('rejects malformed scores, ids, timestamps, replay inputs and corrupt batches',async()=>{
  const book=createLedger('bad-data')
  for (const bad of [{key:'__proto__'},{key:'bad /key'},{mode:'bogus'},{at:Infinity},
    {scores:[1,-10]},{scores:['1',4]},{won:'false'},{kind:'unexpected'},{stats:{attempts:-3}},
    {shot:{before:createGame('eight'),input:{angle:NaN,power:1}}}]) {
    assert.equal(normalizeRecord(one(9,bad)),null)
    await assert.rejects(book.merge([one(2),one(3,bad)]))
  }
  await assert.rejects(book.importJSON('not-json'))
  assert.deepEqual(await book.rows(),[])
})

test('a large export can be streamed back, including split UTF-8 characters, with preflight validation',async()=>{
  const source=createLedger('stream-a'), target=createLedger('stream-b')
  await source.merge(Array.from({length:244},(_,i)=>one(i,{opponent:'玩家 🏆',kind:'friend'})))
  const json=await source.exportJSON()
  // Force the streaming path with an intentionally small archive and tiny chunks.
  function fixture(text){
    const bytes=new TextEncoder().encode(text)
    return {size:30*1024*1024,stream:()=>new ReadableStream({
      start(c){
        for (let i=0;i<bytes.length;i+=173) c.enqueue(bytes.slice(i,i+173))
        c.close()
      }
    })}
  }
  await assert.rejects(target.importFile(fixture(json.slice(0,-1))))
  assert.equal((await target.rows()).length,0)
  assert.equal(await target.importFile(fixture(json)),244)
  assert.deepEqual(await source.summary(),await target.summary())
  assert.equal(await target.importFile(fixture(json)),0)
})

function storageFixture(t,fail) {
  const mem=new Map()
  const storage={
    get length(){return mem.size},
    key(i){return [...mem.keys()][i]??null},
    getItem(k){return mem.get(k)??null},
    setItem(k,v){
      if (fail?.(k,v)) throw new DOMException('full','QuotaExceededError')
      mem.set(k,v)
    },
    removeItem(k){mem.delete(k)}
  }
  const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:storage})
  t.after(()=>{
    if (original) Object.defineProperty(globalThis,'localStorage',original)
    else delete globalThis.localStorage
  })
  return storage
}

test('A suspended write is recovered under its original identity, never under another account',async t=>{
  const storage=storageFixture(t)
  const key='break-ledger-staged:guest:key-00018', row=normalizeRecord(one(18))
  storage.setItem(key,JSON.stringify(row))
  assert.equal((await createLedger('elsewhere').rows()).length,0)
  assert.ok(storage.getItem(key))
  const book=createLedger('guest')
  assert.equal((await book.summary()).total,1)
  assert.equal(storage.getItem(key),null)
  assert.equal(book.stagedCount,0)
  assert.equal((await createLedger('guest').summary()).total,1)
})

test('A failed primary write remains exportable and retry does not duplicate the result',async t=>{
  let full=false
  storageFixture(t,()=>full)
  const book=createLedger('limited')
  await book.merge([one(4),one(6)])
  full=true
  await assert.rejects(book.record(one(5,{seatKey:'do-not-copy',invite:'do-not-copy'})),{name:'QuotaExceededError'})
  assert.equal(book.stagedCount,1)
  assert.equal((await book.summary()).total,3)
  const p=await book.page({limit:2})
  assert.deepEqual(p.rows.map(r=>r.key),[one(4).key,one(5).key])
  assert.ok(p.hasMore)
  assert.deepEqual((await book.page({cursor:p.cursor})).rows.map(r=>r.key),[one(6).key])
  const backup=await book.exportJSON()
  assert.equal(JSON.parse(backup).rows.length,3)
  assert.ok(!backup.includes('do-not-copy'))
  full=false
  assert.equal(await book.retry(),1)
  assert.equal(await book.retry(),0)
  assert.equal(book.stagedCount,0)
  assert.equal(await book.importJSON(backup),0)
  assert.equal((await createLedger('limited').summary()).total,3)
})

test('An opponent’s version of the same rack cannot overwrite the local result or attach the wrong replay',async()=>{
  const book=createLedger('two-seats')
  const shot={before:createGame('eight'),input:{angle:0,power:.76}}
  const owner=one(10,{kind:'friend',seat:0,opponent:'乙'})
  await book.record(owner)
  assert.equal(await book.record({...owner,seat:1,opponent:'甲',won:false,scores:[4,8],shot}),0)
  assert.equal(await book.record({...owner,won:false,scores:[7,8],shot}),0)
  assert.equal(await book.record({...owner,shot}),1)
  assert.equal((await book.rows())[0].opponent,'乙')
  assert.equal((await book.summary()).won,1)
  const interrupted=one(11,{kind:'friend',seat:1,won:null,status:'aborted'})
  await book.record(interrupted)
  assert.equal(await book.record({...interrupted,status:'completed',seat:0,won:true}),0)
  assert.equal((await book.summary()).aborted,1)
  assert.equal(await book.record({...interrupted,status:'completed',won:false}),1)
})

test('Both import paths handle BOM/CRLF, reject corrupt trailers, and resume after partial storage failure',async t=>{
  let writes=0,full=false
  storageFixture(t,()=>full && ++writes===2)
  const source=createLedger('line-source'),target=createLedger('line-target')
  await source.merge(Array.from({length:212},(_,i)=>one(i)))
  const backup='\uFEFF'+(await source.exportJSON()).replaceAll('\n','\r\n')+'\r\n'
  const file=s=>({size:25*1024*1024,stream:()=>new Blob([s]).stream()})
  await assert.rejects(target.importFile(file(backup+'x')))
  await assert.rejects(target.importFile(file(backup.replace('\r\n]}',',\r\n]}'))))
  await assert.rejects(target.importJSON({format:'break-ledger',version:2,list:[]}))
  assert.equal((await target.rows()).length,0)
  full=true
  await assert.rejects(target.importFile(file(backup)),e=>e.partial===true&&e.message.includes('100'))
  full=false
  assert.equal((await target.rows()).length,100)
  assert.equal(await target.importFile(file(backup)),112)
  assert.equal(await target.importJSON(backup),0)
  assert.equal((await target.rows()).length,212)
  const empty=await createLedger('empty-for-export').exportJSON()
  assert.equal(await target.importFile(file(empty)),0)
})
