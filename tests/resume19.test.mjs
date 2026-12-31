import test from 'node:test'
import assert from 'node:assert/strict'
import {createRoomHistory} from '../app/assets/resume19.mjs'

const key = 'break-pair-history-19', legacy = 'break-last-seat'
const day = 86400000
const mock = () => {
  const data = new Map()
  return {
    getItem: k=>data.get(k) ?? null, removeItem: k=>data.delete(k),
    setItem: (k,v)=>data.set(k,v)
  }
}
const seat = (code='131313', n=0) => ({
  type:'resume',code,seat:n,pair:true,remoteHost:'',token:'cloud'
})
const room = (code='131313', n=0) => ({
  code,cloud:true,players:[{name:'球手甲'},{name:'球手乙'}],wins:[1,0],
  bestOf:3,matchRound:2,round:6,game:{mode:'snooker',scores:[n,4],turn:1,winner:null}
})
test('Room bookmarks preserve scores, deduplicate by room and evict only the least recent',()=>{
  const storage=mock()
  let t=0
  const first=createRoomHistory({storage,now:()=>t})
  const second=createRoomHistory({storage,now:()=>t})
  for (const c of ['111111','222222','333333']) first.remember(seat(c),room(c))
  t+=1
  second.remember(seat('111111',1),room('111111',8))
  first.remember(seat('444444'),room('444444'))
  assert.deepEqual(second.list().map(r=>r.code),['444444','111111','333333'])
  assert.deepEqual(second.list()[1],{
    code:'111111',seat:1,seen:1,opponent:'球手甲',mode:'snooker',scores:[8,4],
    wins:[1,0],turn:1,winner:null,round:2,bestOf:3
  })
  assert.deepEqual(second.resume('111111'),seat('111111',1))
  assert.equal(second.resume('222222'),null)
  first.forget('111111')
  assert.deepEqual(second.list().map(r=>r.code),['444444','333333'])
  t=day
  assert.deepEqual(first.list().map(r=>r.code),['444444'])
  t++
  assert.equal(second.resume('444444'),null)
  assert.deepEqual(JSON.parse(storage.getItem(key)),[])
})
test('Migration imports a 1.8 cloud seat, rejects local and account credentials, and respects owner scope',()=>{
  const storage=mock(),now=()=>day
  const lan=JSON.stringify({...seat(),pair:false,token:'LAN_SECRET',seen:day})
  storage.setItem(legacy,lan)
  const local=createRoomHistory({storage,now})
  assert.deepEqual(local.list(),[])
  assert.equal(local.remember({...seat(),pair:false},room()),false)
  assert.equal(local.remember(seat(),{...room(),cloud:false}),false)
  local.forget('131313')
  assert.equal(storage.getItem(legacy),lan)
  const keyFor=k=>k+':one'
  storage.setItem(keyFor(legacy),JSON.stringify({...seat(),seen:day-42}))
  const history=createRoomHistory({storage,keyFor,now})
  assert.deepEqual(history.resume('131313'),seat())
  assert.equal(history.list()[0].scores,null)
  assert.equal(history.list()[0].mode,null)
  assert.deepEqual(local.list(),[])
  history.forget('131313')
  assert.equal(storage.getItem(keyFor(legacy)),null)
  assert.deepEqual(createRoomHistory({storage,keyFor,now}).list(),[])
})
test('Bookmark whitelist omits seat secrets, invitations, private rack information and unrelated fields',()=>{
  const storage=mock(),now=()=>day
  const s=room()
  Object.assign(s,{invite:'ROOM_SECRET',rackId:'ROOM_SECRET',feed:'ROOM_SECRET'})
  s.players[0].look={name:'ROOM_SECRET'}
  s.players[1].name='好友<甲>\n\u202e'
  s.game.balls=[{id:'ROOM_SECRET'}]
  const h=createRoomHistory({storage,now})
  assert.ok(h.remember({...seat(),seatKey:'ROOM_SECRET',invite:'ROOM_SECRET'},s))
  s.game.scores[0]=42
  const raw=storage.getItem(key)
  assert.doesNotMatch(raw,/SECRET|token|seatKey|pair|invite|rackId|balls|feed|remoteHost/i)
  assert.equal(h.list()[0].opponent,'好友甲')
  assert.equal(h.list()[0].scores[0],0)
  assert.deepEqual(h.resume('131313'),seat())
})
test('Invalid inputs and damaged or stale data cannot create a usable bookmark',()=>{
  const storage=mock()
  storage.setItem(key,'invalid')
  const h=createRoomHistory({storage,now:()=>day})
  assert.deepEqual(h.list(),[])
  for(const p of [{code:123456},{seat:-1},{code:'123456'},{pair:false},{remoteHost:'test'}])
    assert.equal(h.remember({...seat(),...p},room()),false)
  storage.setItem(key,JSON.stringify([
    null,{...seat(),seen:day+30},{...seat(),seen:0},{...seat('aaaaaa'),seen:day},
    {...seat('111111'),seen:day,scores:[12,'x'],extra:'secret'}
  ]))
  assert.equal(h.list().length,1)
  assert.equal(h.list()[0].scores,null)
  assert.doesNotMatch(storage.getItem(key),/secret/)
})
test('Private browsing and failed writes use independent page-local state until storage recovers',()=>{
  for(const storage of [null,mock()]){
    const persist=storage?.setItem
    if(storage)storage.setItem=()=>{throw Error('quota')}
    const h=createRoomHistory({storage})
    h.remember(seat(),room())
    h.list()[0].scores[0]=99
    assert.deepEqual(h.list()[0].scores,[0,4])
    h.forget('131313')
    assert.deepEqual(h.list(),[])
    if(storage){
      storage.setItem=persist
      h.list()
      assert.deepEqual(JSON.parse(storage.getItem(key)),[])
    }
  }
})
