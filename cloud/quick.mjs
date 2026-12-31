import {createTable, updateTable, snapshot} from '../mobile/room.js'

const DAY=86400000, LIMIT=4096, MAX_ACTIVE=8
const methods=new Set(['create','join','resume','pause','shot','place','rematch','reaction','leave','look'])
const reactions=new Set(['hello','nice','wow','gg','thanks','oops','cheer','clap','smile','think'])
const validKey=v=>typeof v==='string' && /^[0-9a-f]{32}$/.test(v)
const randomKey=()=>crypto.randomUUID().replaceAll('-','')
const code6=()=>String(100000+crypto.getRandomValues(new Uint32Array(1))[0]%900000)
const reply=(body,status=200)=>Response.json({...body,serverNow:Date.now()},{status,headers:{'cache-control':'private, no-store'}})
const fail=error=>reply({error})
const awayFlags=s=>[s.away?.[0]===true,s.away?.[1]===true]

async function identity(key){
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('BREAK17/seat/'+key))
  return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')
}
async function parse(request){
  if(!request.body||Number(request.headers.get('content-length'))>LIMIT)return null
  const reader=request.body.getReader(),bytes=new Uint8Array(LIMIT)
  let n=0
  while(true){
    const {value,done}=await reader.read()
    if(done)break
    if(n+value.byteLength>LIMIT){await reader.cancel();return null}
    bytes.set(value,n);n+=value.byteLength
  }
  return JSON.parse(new TextDecoder().decode(bytes.subarray(0,n)))
}
function pack(s,seat,version,enter=false,from=undefined){
  // Explicit public snapshot, never serialize the room's private fields.
  const body={code:s.code,seat,version,state:{...snapshot(s),rackId:s.rackId,cloud:true,away:awayFlags(s)}}
  if(enter && seat===0)body.invite=s.invite
  const ev=s.signals?.[1-seat]
  if(ev&&Number.isSafeInteger(from)&&ev.version>from&&Date.now()-ev.at<5500){
    body.reaction={seat:1-seat,id:ev.id}
  }
  return reply(body)
}

async function start(db,m,me,now){
  let s
  try{s=createTable({mode:m.mode,bestOf:m.bestOf,name:m.name,look:m.look,code:code6()})}
  catch(err){return fail(err.message)}
  s.rackId='pair-'+randomKey()
  s.invite=randomKey()
  s.signals=[null,null]
  s.away=[false,false]
  const since=now-DAY
  await db.prepare('DELETE FROM break_pair17 WHERE code IN (SELECT code FROM break_pair17 WHERE changed<=? ORDER BY changed LIMIT 20)').bind(since).run()
  for(let i=0;i<4;i++){
    if(i)s.code=code6()
    // The cap and insert share one atomic statement, even on rapid double taps.
    const result=await db.prepare(
      'INSERT OR IGNORE INTO break_pair17(code,room_id,host,changed,state) SELECT ?,?,?,?,? WHERE (SELECT count(*) FROM break_pair17 WHERE host=? AND changed>?)<?'
    ).bind(s.code,randomKey(),me,now,JSON.stringify(s),me,since,MAX_ACTIVE).run()
    if(result.meta.changes===1)return pack(s,0,1,true)
    const count=await db.prepare('SELECT count(*) AS n FROM break_pair17 WHERE host=? AND changed>?').bind(me,since).first()
    if(count.n>=MAX_ACTIVE)return fail('请先结束已有对局，再创建新房间。')
  }
  return fail('暂时无法开房，请稍后再试。')
}

async function play(db,m,me){
  if(m.type==='create')return start(db,m,me,Date.now())
  const code=String(m.code??'')
  if(!/^[0-9]{6}$/.test(code))return fail('房间号无效')
  if(['shot','place','rematch'].includes(m.type)&&!Number.isSafeInteger(m.seq))return fail('球局已更新，请重新瞄准')
  for(let attempt=0;attempt<4;attempt++){
    const now=Date.now(),since=now-DAY
    // Skip reading and parsing the large physics snapshot on idle polls.
    const poll=m.type==='resume'&&Number.isSafeInteger(m.version)
    const row=await db.prepare('SELECT room_id,host,guest,version,CASE WHEN version=? THEN NULL ELSE state END AS payload FROM break_pair17 WHERE code=? AND changed>?').bind(poll?m.version:-1,code,since).first()
    if(!row)return fail('房间已关闭或过期，请重新邀请。')
    let seat=row.host===me?0:row.guest===me?1:-1
    if(seat<0&&m.type!=='join')return fail('请用原设备和浏览器恢复对局。')
    if(poll&&m.version===row.version)return reply({version:row.version})
    const s=JSON.parse(row.payload)
    const returning=m.type==='resume'||(m.type==='join'&&seat!==-1)
    const pausing=m.type==='pause'
    // A delayed version check must not bring a player back from the lobby.
    // Legacy room snapshots have no flags and start with both seats present.
    if(returning&&(poll||s.away?.[seat]!==true))return pack(s,seat,row.version,true,poll?m.version:undefined)
    if(pausing&&s.away?.[seat]===true)return pack(s,seat,row.version)
    let guest=row.guest
    if(m.type==='join'&&!returning){
      if(!validKey(m.invite)||m.invite!==s.invite)return fail('请粘贴房主分享的完整好友邀请链接。')
      if(guest)return fail('房间已满。')
      guest=me;seat=1
    }
    if(m.type==='leave'){
      const result=await db.prepare('DELETE FROM break_pair17 WHERE code=? AND room_id=? AND version=?').bind(code,row.room_id,row.version).run()
      if(result.meta.changes)return reply({closed:true})
      continue
    }
    const version=row.version+1
    if(pausing||returning){
      // Presence is independent of scoring, turn order and the shot lock.
      s.away=awayFlags(s)
      s.away[seat]=pausing
    }else if(m.type==='reaction'){
      if(!guest||!reactions.has(m.id))return fail('暂时不能发送互动')
      if(s.signals[seat]&&now-s.signals[seat].at<1600)return fail('请稍后再发送')
      s.signals[seat]={id:m.id,version,at:now}
    }else{
      const before=s.round
      try{updateTable(s,seat,m,now)}catch(err){return fail(err.message)}
      if(s.round!==before){s.rackId='pair-'+randomKey();s.signals=[null,null]}
    }
    // Never acknowledge an update calculated from a stale table. A competing
    // write re-reads the seat, sequence and turn before retrying the action.
    const result=await db.prepare('UPDATE break_pair17 SET guest=?,version=version+1,state=?,changed=? WHERE code=? AND room_id=? AND version=?')
      .bind(guest,JSON.stringify(s),now,code,row.room_id,row.version).run()
    if(result.meta.changes===1)return pack(s,seat,version,returning)
  }
  return fail('球局已更新，请稍后重试。')
}

export async function quick(request,db){
  if(request.method!=='POST')return reply({error:'只接受 POST'},405)
  const m=await parse(request).catch(()=>null)
  if(!m||!methods.has(m.type)||!validKey(m.seatKey))return fail('无效的操作或座位信息。')
  try{return await play(db,m,await identity(m.seatKey))}
  catch{return reply({error:'暂时无法连接球房，请稍后再试。'},503)}
}
