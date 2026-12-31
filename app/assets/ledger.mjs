const modes={eight:'中式八球',nine:'美式九球',snooker:'六红斯诺克',practice:'自由练习'}
const types={ai:'单机 AI',friend:'好友对战',puzzle:'残局挑战'}
const medallions=['首场胜利','一气呵成','无瑕一局','彩球高手','破局先锋','摘星大师']
const oldKey='break-results-v1'
const format='break-ledger'
const object=v=>v!==null && typeof v==='object' && !Array.isArray(v)
const count=(n,max=1e7)=>Number.isSafeInteger(n)&&n>=0&&n<=max
const text=(v,n=60)=>typeof v==='string'?Array.from(v.replace(/[\p{Cc}\p{Cf}]/gu,'').trim()).slice(0,n).join(''):''
const validKey=k=>typeof k==='string' && /^[A-Za-z0-9:_.-]{1,150}$/.test(k) && !['constructor','prototype','__proto__'].includes(k)
const validAt=n=>count(n,8640000000000000)
const pair=(v,p)=>Array.isArray(v)&&v.length===2&&v.every(p)
const validSeat=v=>v===0||v===1
const validScores=v=>pair(v,n=>count(n,1e6))
const marks=v=>Object.fromEntries(medallions.filter(k=>count(v?.[k])).map(k=>[k,v[k]]))
const newKey=()=>globalThis.crypto?.randomUUID?.()||Date.now()+'-'+Math.random().toString(36).slice(2)
const modeCode=v=>typeof v!=='string'?undefined:Object.hasOwn(modes,v)?v:Object.keys(modes).find(k=>modes[k]===v)
function cleanStats(v) {
  if (!object(v)) return null
  const s={}
  for (const key of ['attempts','successful','fouls','run','longest']) {
    if (!count(v[key]??0)) return null
    s[key]=v[key]??0
  }
  if (s.successful>s.attempts || s.fouls>s.attempts || s.longest>s.attempts) return null
  return s
}

// Project the input onto a fixed schema. Room tokens, credentials, connection
// details and arbitrary object properties never become part of a replay.
function cleanGame(g,mode) {
  if (!object(g) || g.mode!==mode || !validSeat(g.turn) || !validScores(g.scores) ||
      !(g.winner===null||validSeat(g.winner)) || !count(g.shots) ||
      !Array.isArray(g.balls) || g.balls.length!==({eight:16,nine:10,snooker:13,practice:16})[mode]) return null
  const balls=[]
  for (const b of g.balls) {
    if (!object(b) || b.id!==balls.length || typeof b.pocketed!=='boolean' ||
        !Number.isFinite(b.x) || !Number.isFinite(b.y) || b.x< -60 || b.x>1060 || b.y< -60 || b.y>560) return null
    balls.push({id:b.id,x:b.x,y:b.y,vx:0,vy:0,pocketed:b.pocketed})
  }
  return {mode,geometry:g.geometry===2?2:1,balls,turn:g.turn,scores:[...g.scores],winner:g.winner,shots:g.shots,
    groups:pair(g.groups,x=>[null,'solid','stripe'].includes(x))?[...g.groups]:[null,null],
    phase:['red','color','clearance','black'].includes(g.phase)?g.phase:null,
    breakScore:count(g.breakScore)?g.breakScore:0,bestBreak:validScores(g.bestBreak)?[...g.bestBreak]:[0,0],
    ballInHand:!!g.ballInHand,foul:text(g.foul),message:text(g.message,130)}
}
function cleanShot(shot,mode) {
  if (!object(shot)||!object(shot.input)) return null
  const {angle,power,spinX=0,spinY=0}=shot.input
  if (![angle,power,spinX,spinY].every(Number.isFinite) || Math.abs(angle)>1e6 ||
      power<=0 || power>1 || Math.abs(spinX)>1 || Math.abs(spinY)>1) return null
  const before=cleanGame(shot.before,mode)
  const after=shot.after?cleanGame(shot.after,mode):null
  if (!before || before.winner!==null || before.balls[0].pocketed || (shot.after&&!after)) return null
  return {before,input:{angle,power,spinX,spinY},after,shooter:text(shot.shooter,40)}
}

export function normalizeRecord(row) {
  if (!object(row)||!validKey(row.key)) return null
  const {key}=row
  const at=row.at??(Number(/^cpu(\d{13})$/.exec(key)?.[1])||0)
  if (!validAt(at)) return null
  if (row.kind==='legacy') {
    if (!count(row.total)||!count(row.wonCount,row.total)) return null
    return {key,at,kind:'legacy',total:row.total,wonCount:row.wonCount,bests:marks(row.bests)}
  }
  const kind=row.kind??(row.puzzleId?'puzzle':key.startsWith('room')?'friend':'ai')
  const mode=modeCode(row.mode)
  if (typeof kind!=='string'||!Object.hasOwn(types,kind)||typeof mode!=='string'||!mode) return null
  const aborted=row.status==='aborted'||row.aborted===true
  if (row.status!=null&&!['aborted','completed'].includes(row.status)) return null
  if (!aborted && typeof row.won!=='boolean') return null
  let scores=row.scores
  if (scores==null && typeof row.score==='string') {
    const m=/^\s*(\d{1,7})\s*[-:：∶]\s*(\d{1,7})\s*$/.exec(row.score)
    if (m) scores=[Number(m[1]),Number(m[2])]
  }
  if (!validScores(scores)) return null
  const stats=cleanStats(row.stats)
  if (row.stats!=null&&!stats) return null
  const shot=row.shot?cleanShot(row.shot,mode):null
  if (row.shot!=null&&!shot) return null
  const puzzleId=kind==='puzzle'?text(row.puzzleId,60):''
  if (kind==='puzzle' && !validKey(puzzleId)) return null
  return {key,at,kind,mode,status:aborted?'aborted':'completed',won:aborted?null:row.won,
    date:text(row.date,32),opponent:text(row.opponent,48)||(kind==='friend'?'好友':'AI'),
    scores:[...scores],score:scores.join(' - '),seat:validSeat(row.seat)?row.seat:0,
    series:text(row.series,24),number:count(row.number)&&row.number?row.number:1,
    stats,shot,practice:row.practice===true,snooker:count(row.snooker)?row.snooker:null,
    puzzleId,puzzleTitle:kind==='puzzle'?text(row.puzzleTitle,42):'',
    stars:kind==='puzzle'&&row.won&&!aborted&&count(row.stars,3)?row.stars:0}
}

export function makeRecord({key,game,seat=0,opponent,kind='ai',puzzleId,puzzleTitle,stars,
  shot,series,number,practice,at=Date.now()}) {
  const complete=validSeat(game.winner)
  const row=normalizeRecord({key:key||newKey(),kind,at,opponent,seat,mode:game.mode,
    status:complete?'completed':'aborted',won:complete?game.winner===seat:null,
    scores:[game.scores[seat],game.scores[1-seat]],stats:game.stats?.[seat],
    shot:cleanShot(shot,game.mode),series,number,practice,puzzleId,puzzleTitle,stars,
    snooker:game.mode==='snooker'?game.bestBreak?.[seat]:null})
  if (!row) throw new TypeError('本局数据不完整')
  return row
}

function priorRecords(old) {
  if (!object(old)||!Array.isArray(old.list)) throw new Error('无法识别旧版对战记录')
  const list=[]
  for (const [i,source] of old.list.entries()) {
    if (!object(source)) throw new Error('旧版记录格式不正确')
    const row=normalizeRecord(source)||normalizeRecord({...source,shot:null,stats:null})
    if (!row) throw new Error('旧版记录格式不正确')
    if (!row.at) row.at=Math.max(1,(old.list.length-i))
    list.push(row)
  }
  // Older clients kept 30 details but retained lifetime totals and medals.
  // Keep only the missing balance, never manufacture individual matches.
  const total=count(old.total)?Math.max(0,old.total-list.length):0
  const wonCount=count(old.won)?Math.min(total,Math.max(0,old.won-list.filter(r=>r.won).length)):0
  const bests=marks(old.bests)
  if (total||Object.keys(bests).length) {
    const identity=[...list.map(r=>r.key),total,wonCount].join('|')
    let hash=2166136261
    for (let i=0;i<identity.length;i++) hash=Math.imul(hash^identity.charCodeAt(i),16777619)
    list.push({key:'legacy-'+(hash>>>0).toString(36),at:0,kind:'legacy',total,wonCount,bests})
  }
  return list
}

// A 1.3 launcher may be opened again after the initial upgrade. Import only
// its newly played prefix; previously migrated games falling off the oldest
// end of the 30-row list must not inflate the historical balance.
async function upgradeLocal(store,storage) {
  const raw=storage.getItem(oldKey)
  if (!raw) return
  const old=JSON.parse(raw), prior=await store.get('old-v1')
  if (!Array.isArray(old?.list)) throw new Error('旧版记录格式不正确')
  const next={total:old.total,won:old.won,latest:old.list[0]?.key||''}
  if (prior && prior.latest===next.latest && prior.total===next.total) return
  let batch=old
  if (prior===true) {
    // Accept the early, boolean migration marker without recounting totals.
    batch={list:old.list}
  } else if (prior && count(prior.total) && count(old.total) && old.total>=prior.total) {
    const total=old.total-prior.total
    batch={list:old.list.slice(0,total),total,won:Math.max(0,old.won-prior.won),bests:old.bests}
  }
  await store.merge(unique(priorRecords(batch)),false)
  await store.set('old-v1',next)
}

function summarize(all) {
  let won=0,total=0,aborted=0,missing=0,puzzleCount=0
  const bests={},stars={},list=[]
  for (const r of all) {
    if (r.kind==='legacy') {
      missing+=r.total;total+=r.total;won+=r.wonCount
      for (const [k,n] of Object.entries(r.bests)) bests[k]=Math.max(bests[k]||0,n)
    } else if (r.status==='aborted') aborted++
    else if (r.kind==='puzzle') {
      puzzleCount++
      stars[r.puzzleId]=Math.max(stars[r.puzzleId]||0,r.stars)
    } else if (r.mode!=='practice') {
      list.push(r)
      total++
      if (r.won) won++
    }
  }
  return {won,total,aborted,missing,bests,stars,puzzleCount,list}
}
const newer=(a,b)=>b.at-a.at||b.key.localeCompare(a.key)
// The same online rack id appears on both devices. A backup from the other
// seat must never turn this player's win into a loss when adding a replay.
const supersedes=(row,old)=>!old || (row.kind===old.kind && row.kind!=='legacy' &&
  row.mode===old.mode && row.seat===old.seat && (
    old.status==='aborted'&&row.status==='completed' ||
    old.status===row.status && row.won===old.won && row.score===old.score &&
      !!row.shot && !(old.hasShot||old.shot)))
const compact=({shot,...row})=>({...row,hasShot:!!shot})
const request=req=>new Promise((resolve,reject)=>{
  req.onsuccess=()=>resolve(req.result)
  req.onerror=()=>reject(req.error)
})
const finished=tx=>new Promise((resolve,reject)=>{
  tx.oncomplete=()=>resolve()
  tx.onabort=()=>reject(tx.error||new Error('未能保存对战记录'))
})
let database
function openDatabase() {
  if (database) return database
  const req=globalThis.indexedDB.open('break-ledger',1)
  req.onupgradeneeded=()=>{
    const db=req.result
    const entries=db.createObjectStore('entries',{keyPath:['account','key']})
    entries.createIndex('pending',['account','dirty','key'])
    db.createObjectStore('clips')
    db.createObjectStore('metadata')
  }
  database=request(req).then(db=>{
    db.onversionchange=()=>{db.close();database=null}
    return db
  },err=>{database=null;throw err})
  return database
}

// Entries and expensive replay data live in separate stores so browsing the
// entire history never has to deserialize old ball snapshots.
function indexedStore(db,account) {
  const key=k=>[account,k]
  const bounds=(cursor,dirty)=>IDBKeyRange.bound(dirty?[account,1,cursor]:key(cursor),dirty?[account,1,[]]:key([]),true)
  const pub=entry=>{const {account:_,dirty,...row}=entry;return row}
  return {
    type:'indexeddb',
    async rows(){
      const store=db.transaction('entries').objectStore('entries')
      return (await request(store.getAll(bounds('')))).map(pub)
    },
    async page(cursor,limit,dirty){
      const tx=db.transaction(['entries','clips'])
      const store=tx.objectStore('entries')
      const rows=await request((dirty?store.index('pending'):store).getAll(bounds(cursor,dirty),limit))
      return Promise.all(rows.map(async entry=>{
        const {hasShot,...row}=pub(entry)
        if (row.kind!=='legacy') row.shot=hasShot?await request(tx.objectStore('clips').get(key(row.key))):null
        return row
      }))
    },
    async clip(id){return request(db.transaction('clips').objectStore('clips').get(key(id)))},
    async merge(rows,remote){
      const tx=db.transaction(['entries','clips'],'readwrite')
      const store=tx.objectStore('entries')
      let changed=0
      for (const row of rows) {
        const id=key(row.key)
        const req=store.get(id)
        req.onsuccess=()=>{
          if (!supersedes(row,req.result)) return
          store.put({...compact(row),account,dirty:remote?0:1})
          if (row.shot) tx.objectStore('clips').put(row.shot,id)
          else if (req.result?.hasShot) tx.objectStore('clips').delete(id)
          changed++
        }
      }
      await finished(tx)
      return changed
    },
    async ack(items){
      const tx=db.transaction('entries','readwrite'), store=tx.objectStore('entries')
      for (const item of items) {
        const req=store.get(key(typeof item==='string'?item:item.key))
        req.onsuccess=()=>{
          const old=req.result
          if (old?.dirty && matchesAck(item,old)) store.put({...old,dirty:0})
        }
      }
      await finished(tx)
    },
    async get(k){return request(db.transaction('metadata').objectStore('metadata').get(key(k)))},
    async set(k,v){
      const tx=db.transaction('metadata','readwrite')
      tx.objectStore('metadata').put(v,key(k))
      await finished(tx)
    }
  }
}

// A delayed upload of an interrupted game must not acknowledge the eventual
// result saved under that key while the upload was in progress.
const matchesAck=(item,old)=>typeof item==='string'||(item.at===old.at&&item.status===old.status&&!!item.shot===!!(old.shot||old.hasShot))
const fallbackMemory=new Map()
function fallbackStore(account,storage){
  const id='break-ledger-fallback:'+encodeURIComponent(account)
  const read=()=>storage?JSON.parse(storage.getItem(id)||'null')||{entries:[],meta:{}}:structuredClone(fallbackMemory.get(id)||{entries:[],meta:{}})
  const commit=data=>storage?storage.setItem(id,JSON.stringify(data)):fallbackMemory.set(id,structuredClone(data))
  return {
    type:storage?'localstorage':'memory',
    async rows(){return read().entries.map(x=>compact(x.row))},
    async page(cursor,limit,dirty){
      return read().entries.filter(x=>x.row.key>cursor&&(!dirty||x.dirty)).map(x=>x.row)
        .sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0).slice(0,limit)
    },
    async clip(k){return read().entries.find(x=>x.row.key===k)?.row.shot},
    async merge(rows,remote){
      const data=read(), all=new Map(data.entries.map(x=>[x.row.key,x]))
      let changed=0
      for (const row of rows) if (supersedes(row,all.get(row.key)?.row)) {
        all.set(row.key,{row,dirty:!remote});changed++
      }
      if (changed) commit({...data,entries:[...all.values()]})
      return changed
    },
    async ack(items){
      const data=read(), map=new Map(items.map(i=>[typeof i==='string'?i:i.key,i]))
      for (const entry of data.entries) {
        const item=map.get(entry.row.key)
        if (item&&matchesAck(item,entry.row)) entry.dirty=false
      }
      commit(data)
    },
    async get(k){return read().meta[k]},
    async set(k,v){const data=read();data.meta[k]=v;commit(data)}
  }
}

function unique(input) {
  if (!Array.isArray(input)) throw new TypeError('需要对局列表')
  const rows=new Map()
  for (const raw of input) {
    const row=normalizeRecord(raw)
    if (!row) throw new TypeError('记录内容不完整或格式不正确')
    if (supersedes(row,rows.get(row.key))) rows.set(row.key,row)
  }
  return [...rows.values()]
}
const size=n=>Math.max(1,Math.min(500,Math.floor(Number(n)||50)))
export function createLedger(account='guest') {
  const owner=String(account??'guest')||'guest'
  let store,storage
  const staged=new Map()
  const prefix='break-ledger-staged:'+encodeURIComponent(owner)+':'
  // A phone may suspend its WebView between a game ending and the IndexedDB
  // transaction committing. Journal only the projected row, never room data.
  // Bulk imports already have a recovery source and don't need this journal.
  function stage(row){
    const name=prefix+row.key
    if (!supersedes(row,staged.get(row.key))) return
    staged.set(row.key,row)
    if (!storage || store?.type==='localstorage') return
    try {
      const existing=storage.getItem(name)
      if (existing&&!supersedes(row,normalizeRecord(JSON.parse(existing)))) return
      storage.setItem(name,JSON.stringify(row))
    } catch {} // Main storage may still work when localStorage is full.
  }
  async function persist(rows){
    if (!rows.length) return 0
    const n=await store.merge(rows,false)
    for (const row of rows) {
      if (staged.get(row.key)===row) staged.delete(row.key)
      // Only clear the exact temporary copy we just committed. Another tab
      // may already have promoted this rack to its completed result.
      const name=prefix+row.key
      try {if (storage?.getItem(name)===JSON.stringify(row)) storage.removeItem(name)} catch {}
    }
    return n
  }
  function includeStaged(rows,cursor,project) {
    if (!staged.size) return rows
    const all=new Map(rows.map(row=>[row.key,row]))
    for (const row of staged.values()) {
      if (row.key>cursor && supersedes(row,all.get(row.key))) all.set(row.key,project(row))
    }
    return [...all.values()]
  }
  const book={
    account:owner,storage:'loading',warning:'',
    get stagedCount(){return staged.size},
    async retry(){await book.ready;return persist([...staged.values()])},
    async record(raw){
      const [row]=unique([raw])
      stage(row)
      await book.ready
      return persist([row])
    },
    async merge(rows,{remote=false}={}){
      const checked=unique(rows)
      await book.ready
      return store.merge(checked,remote)
    },
    async rows(){await book.ready;return includeStaged(await store.rows(),'',compact).sort(newer)},
    async summary(){return summarize(await book.rows())},
    async clip(key){
      await book.ready
      const row=staged.get(key)
      if (row && supersedes(row,(await store.rows()).find(item=>item.key===key))) return row.shot
      return store.clip(key)
    },
    async page({cursor='',limit=50}={}){
      await book.ready
      const start=cursor||'', amount=size(limit)+1
      const saved=await store.page(start,amount,false)
      const rows=staged.size?includeStaged(saved,start,r=>structuredClone(r))
        .sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0).slice(0,amount):saved
      const hasMore=rows.length>size(limit)
      if (hasMore) rows.pop()
      return {rows,cursor:rows.at(-1)?.key||cursor,hasMore}
    },
    async pending(limit=50){await book.ready;return store.page('',size(limit),true)},
    async ack(items){await book.ready;return store.ack(items)},
    async getCursor(){await book.ready;return (await store.get('cursor'))??0},
    async setCursor(value){await book.ready;return store.set('cursor',value)},
    async migrateGuest(){
      await book.ready
      if (owner==='guest') return 0
      return copyPages(createLedger('guest'),rows=>book.merge(rows))
    },
    async exportBlob(){return backupBlob(book)},
    async exportJSON(){return (await backupBlob(book)).text()},
    async importFile(file){
      if (file.size<=24*1024*1024) return book.importJSON(await file.text())
      // Validate the entire archive before the first write. Reopen the
      // immutable file in a second pass so even large backups fit in memory.
      await streamBackup(file)
      return streamBackup(file,rows=>book.merge(rows))
    },
    async importJSON(data){
      const payload=typeof data==='string'?JSON.parse(data.replace(/^\uFEFF/,'')):data
      if (payload?.format===format && payload.version!==1) throw new Error('不支持此备份版本，请先更新游戏。')
      const rows=payload?.format===format&&payload.version===1?payload.rows:priorRecords(payload)
      return book.merge(rows)
    }
  }
  book.ready=(async()=>{
    try {storage=globalThis.localStorage;storage?.getItem(oldKey)} catch {storage=null}
    const recovery=[]
    try {
      for (let i=0;i<storage?.length;i++) {
        const name=storage.key(i)
        if (!name?.startsWith(prefix)) continue
        try {
          const row=normalizeRecord(JSON.parse(storage.getItem(name)))
          if (row && name===prefix+row.key) {recovery.push(row);staged.set(row.key,row)}
        } catch {book.warning='有一条临时记录暂时无法读取，原副本已保留。'}
      }
    } catch {}
    try {store=indexedStore(await openDatabase(),owner)}
    catch {store=fallbackStore(owner,storage)}
    book.storage=store.type
    if (store.type==='indexeddb') {
      // Reconcile a fallback history when normal storage becomes available.
      try {
        const fallback=fallbackStore(owner,storage)
        if ((await fallback.rows()).length) await copyPages(fallback,rows=>store.merge(unique(rows),false))
      } catch {book.warning='临时存储中的旧备份暂时无法读取'}
    }
    if (owner==='guest'&&storage) {
      try {await upgradeLocal(store,storage)}
      catch {book.warning='旧版记录未能全部读取，原备份已保留'}
    }
    if (recovery.length) {
      try {await persist(recovery)} catch {} // Still accessible for export or retry.
    }
  })()
  return book
}

async function copyPages(source,consume) {
  let cursor='', count=0
  for (;;) {
    const page=source.storage?await source.page({cursor,limit:100}):null
    const rows=page?page.rows:await source.page(cursor,100,false)
    if (rows.length) count+=await consume(rows)
    if (page?!page.hasMore:rows.length<100) return count
    cursor=rows.at(-1).key
  }
}

// This is regular JSON, with each match on its own line for bounded-memory
// imports. Export only the selected ledger. No session data or account id.
async function backupBlob(book) {
  const pieces=['{"format":"break-ledger","version":1,"exportedAt":'+Date.now()+',"rows":[\n']
  await copyPages(book,rows=>{
    pieces.push(new Blob([pieces.length===1?'':',\n',rows.map(r=>JSON.stringify(r)).join(',\n')]))
    return rows.length
  })
  pieces.push('\n]}')
  return new Blob(pieces,{type:'application/json'})
}

async function streamBackup(file,commit) {
  const reader=file.stream().getReader()
  const decode=new TextDecoder('utf-8',{fatal:true})
  const batch=[]
  let buffer='',header=false,more=true,changed=0,seen=false,closed=false
  const invalid=()=>{throw new Error('备份格式不正确，请使用游戏导出的 JSON 文件。')}
  try {
    for (;;) {
      const {value,done}=await reader.read()
      buffer+=decode.decode(value,{stream:!done})
      const lines=buffer.split('\n')
      buffer=lines.pop()
      if (buffer.length>65536) invalid()
      if (done) lines.push(buffer)
      for (const raw of lines) {
        // Android, iOS and desktop file managers can change line endings
        // when transferring a text file. Validate the same record format.
        const line=raw.trim()
        if (!line) continue
        if (closed) invalid()
        if (!header) {
          if (!/^\{"format":"break-ledger","version":1,"exportedAt":\d+,"rows":\[$/.test(line)) invalid()
          header=true
          continue
        }
        if (line===']}') {
          if (seen&&more) invalid()
          closed=true
          continue
        }
        if (!more || line.length>65536) invalid()
        more=line.endsWith(',')
        const row=normalizeRecord(JSON.parse(more?line.slice(0,-1):line))
        if (!row) invalid()
        seen=true
        if (commit) {
          batch.push(row)
          if (batch.length===100) {changed+=await commit(batch);batch.length=0}
        }
      }
      if (done) break
    }
    if (!header||!closed) invalid()
    if (commit&&batch.length) changed+=await commit(batch)
    return changed
  } catch (e) {
    if (!changed) throw e
    const err=new Error('已合并 '+changed+' 条后中断。请检查可用空间，再导入同一个文件，已保存的记录不会重复。')
    err.partial=true
    throw err
  } finally {await reader.cancel().catch(()=>{})}
}

const icon=k=>'<svg aria-hidden="true" class="i"><use href="#'+k+'"/></svg>'
const optionList=(items,title)=>'<option value="">'+title+'</option>'+Object.entries(items)
  .map(([key,name])=>'<option value="'+key+'">'+name+'</option>').join('')
function dateLabel(row) {
  if (row.date) return row.date
  if (row.at<1e9) return '早期对局'
  const d=new Date(row.at), pad=n=>String(n).padStart(2,'0')
  return d.getFullYear()+'/'+pad(d.getMonth()+1)+'/'+pad(d.getDate())+' '+pad(d.getHours())+':'+pad(d.getMinutes())
}
const resultName=row=>row.status==='aborted'?'中止':row.won?'胜利':'惜败'
const searchKey=row=>[row.opponent,row.puzzleTitle,types[row.kind],modes[row.mode],row.series,resultName(row),
  dateLabel(row),row.score,row.practice?'练习':''].join(' ').toLocaleLowerCase()

export async function showLedger({book,modalBox,closeModal,review,onChange,onSync,accountName,syncStatus}) {
  const guest=book.account==='guest'
  const filter={q:'',kind:'',mode:'',outcome:''}
  const perPage=8
  let page=1
  async function open() {
    modalBox('history','对战记录',
      '<div class="ld-shell">'+
        '<div class="ld-scope"><strong></strong><span class="ld-status" role="status"></span></div>'+
        '<section class="ld-stats" aria-label="对局总计">'+
          ['标准对局','标准胜场','标准胜率','中止'].map(label=>'<div><b>—</b><span>'+label+'</span></div>').join('')+
        '</section>'+
        '<div class="ld-details"></div>'+
        '<div class="ld-filters">'+
          '<input type="search" maxlength="80" inputmode="search" placeholder="搜索对手、关卡、日期" aria-label="搜索记录">'+
          '<select data-filter="kind" aria-label="对局类型">'+optionList(types,'全部类型')+'</select>'+
          '<select data-filter="mode" aria-label="玩法">'+optionList({eight:modes.eight,nine:modes.nine,snooker:modes.snooker},'全部玩法')+'</select>'+
          '<select data-filter="outcome" aria-label="赛果">'+optionList({won:'胜利',lost:'惜败',aborted:'中止'},'全部赛果')+'</select>'+
        '</div>'+
        '<div class="ld-list" aria-label="对局明细"><div class="ld-empty">正在读取记录…</div></div>'+
        '<div class="ld-paging"><span></span><button class="ld-prev" type="button" aria-label="上一页">'+icon('right')+'</button><b></b>'+
          '<button class="ld-next" type="button" aria-label="下一页">'+icon('right')+'</button></div>'+
        '<div class="ld-tools">'+
          '<button type="button" class="ld-retry" hidden>重试保存</button>'+
          '<button type="button" class="ld-share" hidden>分享备份</button>'+
          (onSync?'<button type="button" class="ld-sync">'+icon('replay')+'同步</button>':'')+
          (!guest?'<button type="button" class="ld-migrate" title="将这台设备的游客记录复制到当前账号，重复记录只保留一次">转入本机记录</button>':'')+
          '<button type="button" class="ld-export">导出</button><button type="button" class="ld-import">导入</button>'+
          '<input class="ld-file" type="file" accept="application/json,.json" hidden>'+
        '</div>'+
        '<div class="ld-feedback" role="status" hidden></div>'+
      '</div>')
    const root=document.querySelector('#content .ld-shell')
    const get=s=>root.querySelector(s)
    const list=get('.ld-list'), search=get('.ld-filters input')
    const buttons=[...root.querySelectorAll('.ld-tools button')]
    const isActive=()=>root.isConnected && root.closest('dialog')?.open
    get('.ld-scope strong').textContent=accountName||(guest?'本机游客':'我的账号')
    const feedback=(msg,error=false)=>{
      const note=get('.ld-feedback')
      note.textContent=msg
      note.hidden=!msg
      note.classList.toggle('ld-error',error)
    }
    let rows=[],filtered=[],loading=true
    const status=async()=>{
      let label=typeof syncStatus==='function'?syncStatus():syncStatus
      get('.ld-retry').hidden=!book.stagedCount
      if (book.stagedCount) label=book.stagedCount+' 条未写入，请重试或导出'
      else if (book.storage==='memory') label='当前只能临时保存，请及时导出'
      else if (!label && guest) label='仅保存在此设备'
      else if (!label && !guest) label=(await book.pending(1)).length?'有待同步记录':'本机已保存'
      get('.ld-status').textContent=label||''
    }
    function redraw() {
      const query=filter.q.trim().toLocaleLowerCase()
      filtered=rows.filter(row=>(!filter.kind || row.kind===filter.kind) &&
        (!filter.mode || row.mode===filter.mode) &&
        (!filter.outcome || filter.outcome===(row.status==='aborted'?'aborted':row.won?'won':'lost')) &&
        (!query || searchKey(row).includes(query)))
      const pages=Math.max(1,Math.ceil(filtered.length/perPage))
      page=Math.min(pages,Math.max(1,page))
      list.replaceChildren()
      if (!filtered.length) {
        const empty=document.createElement('div')
        empty.className='ld-empty'
        empty.textContent=rows.length?'没有匹配的对局，试试其他筛选条件。':'还没有对局明细，打完一局后就能在这里回看。'
        list.append(empty)
      }
      const offset=(page-1)*perPage
      for (const row of filtered.slice(offset,offset+perPage)) {
        const el=document.createElement('article')
        el.className='ld-row'
        el.dataset.outcome=row.status==='aborted'?'aborted':row.won?'won':'lost'
        el.innerHTML='<span class="ld-result"></span><div class="ld-match"><b></b><span></span><span></span></div>'+
          '<strong class="ld-score"></strong>'
        el.querySelector('.ld-result').textContent=resultName(row)
        const [title,line,detail]=el.querySelector('.ld-match').children
        title.textContent=row.kind==='puzzle'?(row.puzzleTitle||'残局挑战')+'  ·  '+row.opponent:row.opponent
        title.title=title.textContent
        line.textContent=[dateLabel(row),modes[row.mode],types[row.kind],row.kind==='puzzle'?
          (row.stars?'★'.repeat(row.stars):''):row.series?row.series+' 第 '+row.number+' 局':''].filter(Boolean).join(' · ')
        const s=row.stats
        detail.textContent=[row.practice?'使用过提示或重练':'',s?s.successful+'/'+s.attempts+' 杆进球':'',
          s?s.fouls+' 次犯规':'',row.snooker!=null?'单杆最高 '+row.snooker:''].filter(Boolean).join(' · ')
        detail.hidden=!detail.textContent
        el.querySelector('.ld-score').textContent=row.scores.join(' ∶ ')
        if (row.hasShot && review) {
          const watch=document.createElement('button')
          watch.type='button';watch.className='ld-watch recordPlay'
          watch.innerHTML=icon('review')+'<span>末杆回放</span>'
          watch.setAttribute('aria-label','末杆回放')
          watch.onclick=async()=>{
            watch.disabled=true
            try {
              const shot=await book.clip(row.key)
              if (!isActive()) return
              if (!shot) return feedback('未找到这一杆的回放数据',true)
              const top=list.scrollTop
              review(shot,async()=>{await open();const restored=document.querySelector('.ld-list');if(restored)restored.scrollTop=top},true)
            } catch {feedback('这一杆暂时无法回放',true)}
            finally {watch.disabled=false}
          }
          el.append(watch)
        }
        list.append(el)
      }
      list.scrollTop=0
      get('.ld-paging span').textContent='共 '+filtered.length+' 条 · 我的比分在左'
      get('.ld-paging b').textContent=page+' / '+pages
      get('.ld-prev').disabled=page===1
      get('.ld-next').disabled=page===pages
    }
    async function reload() {
      const all=await book.rows()
      if (!isActive()) return
      rows=all.filter(r=>r.kind!=='legacy')
      const s=summarize(all)
      const values=[s.total,s.won,s.total?Math.round(s.won/s.total*100)+'%':'—',s.aborted]
      root.querySelectorAll('.ld-stats b').forEach((b,i)=>b.textContent=values[i])
      const metric=s.list.reduce((m,r)=>{
        if (r.stats) {
          m.attempts+=r.stats.attempts;m.good+=r.stats.successful;m.fouls+=r.stats.fouls
          m.longest=Math.max(m.longest,r.stats.longest)
        }
        return m
      },{attempts:0,good:0,longest:0,fouls:0})
      const lines=[]
      if (s.puzzleCount) lines.push('残局完成 '+s.puzzleCount+' 局')
      if (metric.attempts) lines.push('进球杆率 '+Math.round(metric.good/metric.attempts*100)+'%　最长连进 '+metric.longest+' 杆　犯规 '+metric.fouls+' 次')
      if (s.missing) lines.push('旧版有 '+s.missing+' 局仅保留胜负统计，未保存明细。')
      if (book.warning) lines.push(book.warning)
      get('.ld-details').textContent=lines.join('　')
      redraw()
      await status()
    }
    async function work(action) {
      if (loading) return
      loading=true
      buttons.forEach(b=>b.disabled=true)
      feedback('')
      try {await action()}
      catch (e) {feedback(e?.name==='QuotaExceededError'?'本机存储空间不足，原记录已保留。':text(e?.message,100)||'操作失败，请稍后重试。',true)}
      finally {loading=false;buttons.forEach(b=>b.disabled=false)}
    }
    search.value=filter.q
    search.oninput=()=>{filter.q=search.value;page=1;redraw()}
    for (const select of root.querySelectorAll('[data-filter]')) {
      select.value=filter[select.dataset.filter]
      select.onchange=()=>{filter[select.dataset.filter]=select.value;page=1;redraw()}
    }
    get('.ld-prev').onclick=()=>{page--;redraw()}
    get('.ld-next').onclick=()=>{page++;redraw()}
    const changed=async(n,verb)=>{
      await onChange?.()
      page=1
      get('.ld-share').hidden=true
      get('.ld-share').onclick=null
      await reload()
      feedback(n?'已'+verb+' '+n+' 条，重复记录自动合并。':'没有新的记录可'+verb+'。')
    }
    if (onSync) get('.ld-sync').onclick=()=>work(async()=>{
      get('.ld-status').textContent='同步中…'
      try {await onSync();await reload()}
      finally {await status()}
    })
    if (!guest) get('.ld-migrate').onclick=()=>work(async()=>changed(await book.migrateGuest(),'转入'))
    get('.ld-retry').onclick=()=>work(async()=>{
      await book.retry()
      await onChange?.()
      await reload()
      if (!book.stagedCount) feedback('已写入本机记录，可继续查看或导出。')
    })
    get('.ld-export').onclick=()=>work(async()=>{
      feedback('正在准备备份…')
      const blob=await book.exportBlob()
      if (!isActive()) return
      const a=document.createElement('a')
      a.href=URL.createObjectURL(blob)
      const d=new Date(),pad=n=>String(n).padStart(2,'0')
      a.download='Break-对战记录-'+[d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-')+'-'+
        [d.getHours(),d.getMinutes(),d.getSeconds()].map(pad).join('')+'.json'
      document.body.append(a);a.click();a.remove()
      setTimeout(()=>URL.revokeObjectURL(a.href),30000)
      // Safari's standalone mode can decline an automatic download. Keep
      // a second, user-initiated route to the native Files/share sheet.
      const share=get('.ld-share')
      share.hidden=true
      share.onclick=null
      if (navigator.share&&navigator.canShare&&typeof File==='function') {
        const files=[new File([blob],a.download,{type:'application/json'})]
        try {
          if (navigator.canShare({files})) {
            share.hidden=false
            share.onclick=()=>work(async()=>{
              try {await navigator.share({files})}
              catch(e) {
                if (e.name!=='AbortError') feedback('未能分享备份，请用浏览器下载文件。',true)
              }
            })
          }
        } catch {}
      }
      feedback('备份含对手昵称、比分及末杆回放。'+(share.hidden?'请确认文件已保存。':'也可点「分享备份」另存文件。'))
    })
    const file=get('.ld-file')
    get('.ld-import').onclick=()=>{file.value='';file.click()}
    file.onchange=()=>work(async()=>{
      const selected=file.files[0]
      if (!selected) return
      if (!/.json$/i.test(selected.name)) throw new Error('请选择 JSON 备份文件。')
      if (!isActive()) return
      try {await changed(await book.importFile(selected),'导入')}
      catch (err) {
        if (err.partial) {await onChange?.();await reload()}
        if (err instanceof SyntaxError) throw new Error('未能读取 JSON 备份，原记录不受影响。')
        throw err
      }
    })
    try {await reload()}
    catch {feedback('读取对战记录失败，请检查浏览器的本机存储权限。',true)}
    finally {loading=false}
  }
  return open()
}
