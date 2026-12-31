// Transport adapter for low-frequency room events. The renderer continues
// to run every 120 Hz simulation locally, independent of event delivery.
const fields=(obj,keys)=>Object.fromEntries(keys.split(' ').filter(k=>obj?.[k]!==undefined).map(k=>[k,obj[k]]));
const shotInput=s=>({type:'shot',...fields(s,'seat seq steps angle power spinX spinY')});
const looks=p=>fields(p,'portrait table cue effect venue');
function game(g){
  const copy=fields(g,'mode geometry turn scores groups winner ballInHand shots foul phase breakScore bestBreak message');
  copy.geometry=g.geometry===2?2:1;
  copy.balls=g.balls.map(b=>fields(b,'id x y vx vy pocketed'));
  if(g.stats)copy.stats=g.stats.map(x=>fields(x,'attempts successful fouls run longest'));
  return copy;
}
function publicState(s,code){
  const last=s.lastShot;
  return {
    type:'state',code,cloud:true,canShare:false,shareUrl:'',alternate:false,releaseId:'',
    ...fields(s,'seq round rackId bestOf matchNo targetWins matchWinner matchRound wins rematch blockUntil'),
    away:[s.away?.[0]===true,s.away?.[1]===true],
    players:s.players.map(p=>p&&{name:p.name,online:p.online!==false,look:looks(p.look)}),
    active:null,busy:false,game:game(s.game),
    lastShot:last?{before:game(last.before),input:shotInput(last.input),after:last.after&&game(last.after)}:null
  };
}

export function cloudSocket({post,sdk}){
  let code='',seat=null,version=-1,latest=null,latency=1;
  let connection,channel,refreshing,refreshAgain=false,rolling=null,lastReaction=null;
  let poll,subscribed=false,failures=0,clockOffset=0,clockAt=null,openingChecks=0;
  let missedPushUntil=0,phaseAt=Date.now(),lastCheck=0;
  const pending=new Set();
  const remove=[];
  const socket={readyState:0,onopen:null,onmessage:null,onclose:null,send,close};
  const opened=setTimeout(()=>{
    if(socket.readyState!==0)return;
    socket.readyState=1;
    socket.onopen?.({type:'open',target:socket});
  },0);
  const open=()=>socket.readyState===1;
  function emit(data){
    if(open())socket.onmessage?.({type:'message',data:JSON.stringify(data),target:socket});
  }
  function close(){
    if(socket.readyState===3)return;
    socket.readyState=3;
    clearTimeout(opened);
    clearTimeout(poll);
    clearTimeout(rolling?.timer);
    rolling=null;
    for(const ctrl of pending)ctrl.abort();
    pending.clear();
    for(const off of remove.splice(0))try{off();}catch{}
    try{
      if(typeof connection?.close==='function')connection.close();
      else if(typeof connection?.disconnect==='function')connection.disconnect();
      else channel?.unsubscribe?.();
    }catch{}
    socket.onclose?.({type:'close',target:socket});
  }
  function closed(message='玩家已离开，房间已关闭'){
    emit({type:'closed',reason:'left',message});
    close();
  }
  async function request(msg,ctrl=new AbortController()){
    const start=Date.now();
    // The UI closes its socket immediately after handing off a keepalive leave.
    if(msg.type!=='leave')pending.add(ctrl);
    const timer=setTimeout(()=>ctrl.abort(),8500);
    try{
      const result=await post(msg,ctrl.signal);
      // An old read can finish after a foreground refresh, even if the
      // transport ignored abort(). Never use its state or its clock sample.
      if(ctrl.signal.aborted)return;
      const now=Date.now();
      latency=Math.max(1,Math.min(30000,now-start));
      if(Number.isFinite(result?.serverNow)){
        // Every response is a lower bound on server time. A late HTTP
        // acknowledgement must not wind back a more recent clock sample.
        const sample=result.serverNow-now;
        const stale=clockAt===null||now<clockAt||now-clockAt>60000||Math.abs(sample-clockOffset)>10000;
        if(stale||sample>=clockOffset){clockOffset=sample;clockAt=now;}
      }
      return result;
    }finally{
      clearTimeout(timer);
      pending.delete(ctrl);
    }
  }
  function settle(){
    if(!rolling)return;
    const {timer,final}=rolling;
    clearTimeout(timer);
    rolling=null;
    phaseAt=Date.now();
    emit(final);
    if(!refreshing)schedule();
  }
  function startRoll(input,final,ms){
    // The server disallows changes of turn until the end of this shot.
    // Push notifications still work during playback. Defer idle HTTP checks.
    clearTimeout(poll);
    rolling={seq:input.seq,final,timer:setTimeout(settle,ms)};
  }
  function apply(packet,catchUp=false,scheduled=false,checkGap=0){
    if(!open()||!packet)return;
    if(packet.closed)return closed();
    // An event-only reaction has no version. The public endpoint, however,
    // sends it with a snapshot. Ignore a stale snapshot in its entirety.
    const v=Number(packet.version);
    if(packet.state&&(!Number.isSafeInteger(v)||v<=version||packet.state.seq<latest?.seq))return;
    if(packet.reaction){
      const {id,seat:who}=packet.reaction;
      if((who===0||who===1) && typeof id==='string' &&
         !(lastReaction?.id===id && lastReaction.seat===who && Date.now()-lastReaction.at<1000)){
        lastReaction={id,seat:who,at:Date.now()};
        emit({type:'reaction',id,seat:who});
      }
    }
    if(!packet.state)return;
    const next=publicState(packet.state,code),prev=latest;
    const changed=!prev||prev.seq!==next.seq||prev.round!==next.round||
      prev.game.turn!==next.game.turn||!!prev.players[1]!==!!next.players[1]||
      prev.rematch.some((value,i)=>value!==next.rematch[i]);
    if(changed)phaseAt=Date.now();
    latest=next;
    version=v;
    if(prev && prev.round!==next.round)openingChecks=0;
    const input=next.lastShot?.input;
    // An outfit update or a second copy of the same result must not restart
    // an in-progress animation. Keep the newest final state instead.
    if(rolling && rolling.seq===input?.seq && rolling.seq===next.seq && prev?.round===next.round){
      rolling.final=next;
      return;
    }
    settle();
    const active=input && input.seq===next.seq && input.seq!==prev?.lastShot?.input?.seq &&
      Number.isInteger(input.steps) && input.steps>0 && input.steps<=5400;
    const single=prev && prev.round===next.round && next.game.shots===prev.game.shots+1;
    const timed=Number.isFinite(packet.serverNow);
    const serverTime=timed?Math.max(packet.serverNow,clockAt===null?0:Date.now()+clockOffset):Date.now()+clockOffset;
    const duration=active?Math.ceil(input.steps*1000/120):0;
    const remainingMs=next.blockUntil-serverTime;
    // A just-arrived opponent's shot can be shorter than a single poll.
    // Preserve a brief visible stroke, but never replay the user's own
    // prediction or an old shot on rejoin / foreground catch-up.
    // During a long aim the foreground cadence backs off. A genuine short
    // shot can fit entirely between two checks. Preserve the final 230 ms,
    // but never animate a stale stroke after a long suspension or outage.
    const recent=Math.min(3200,Math.max(1650,checkGap+150));
    const livePeer=active&&single&&input.seat!==seat&&timed&&(!catchUp||scheduled)&&
      remainingMs>-recent&&!globalThis.document?.hidden;
    if(active && (!single||catchUp||(timed&&remainingMs<duration)) && (remainingMs>0||livePeer)){
      const minVisible=livePeer?Math.min(230,duration):0;
      const remaining=Math.min(duration,Math.max(minVisible,remainingMs));
      const playbackRate=livePeer?Math.min(1.5,duration/remaining):1;
      const elapsed=Math.max(0,duration-remaining*playbackRate);
      startRoll(input,next,remaining);
      const wins=next.wins.slice();
      if(next.game.winner!=null)wins[next.game.winner]=Math.max(0,wins[next.game.winner]-1);
      return emit({...next,wins,game:next.lastShot.before,lastShot:null,matchWinner:null,busy:true,
        active:{...input,elapsed,...(playbackRate>1?{playbackRate}:{})}});
    }
    if(active && single && !catchUp && (!timed||remainingMs>0)){
      if(input.seq>prev.seq+1){
        // A missed placement immediately before this shot is recoverable.
        emit({...prev,players:next.players,seq:input.seq-1,game:next.lastShot.before});
      }
      startRoll(input,next,duration);
      emit(input);
    }else{
      emit(next);
      if(prev && !refreshing && changed)schedule();
    }
  }
  function fallbackDelay(){
    if(!latest||clockAt===null)return 1300;
    const age=Math.max(0,Date.now()-phaseAt);
    // The no-SDK client already has a complete, authoritative entry packet.
    // Check more often only where another player's action can change the turn.
    // Leave room for interactions, which the public server retains for 5.5 s.
    let interval;
    if(!latest.players[1])interval=age<4500?840:age<16000?1550:2600;
    else if(latest.rematch[seat])interval=age<6000?770:1450;
    else if(latest.game.winner!=null)interval=2600;
    else if(latest.game.turn===seat)interval=age<1200?1250:2900;
    else interval=age<2200?620:age<7000?850:age<14000?1100:age<26000?1400:2050;
    // schedule() runs after the POST resolves. Budget some of the observed
    // round trip while keeping a lower bound between independent requests.
    return Math.max(450,interval-Math.min(220,latency));
  }
  function schedule(){
    clearTimeout(poll);
    if(!open()||rolling||globalThis.document?.hidden)return;
    // Events are the fast path. A version check also catches silently lost
    // publications, including a missed join while the host is waiting.
    const waiting=!latest?.players[1]||latest?.game.turn!==seat;
    // A freshly joined player can miss the break while the event transport
    // is negotiating its first subscription. Check twice during just that
    // window, then return to the normal, low-frequency version checks.
    const opening=waiting && latest && !latest.game.shots && openingChecks<2;
    const delay=failures?1000*failures:!subscribed?fallbackDelay():
      waiting&&Date.now()<missedPushUntil?1300:
      opening?(openingChecks++===0?650:1050):waiting?4000:8000;
    poll=setTimeout(()=>refresh(false,true),delay);
  }
  function refresh(full=false,scheduled=false){
    if(!open()||globalThis.document?.hidden)return;
    clearTimeout(poll);
    if(refreshing){refreshAgain=true;return;}
    const ctrl=refreshing=new AbortController();
    const query={type:'resume',code};
    if(!full)query.version=version;
    request(query,ctrl).then(packet=>{
      if(!open()||refreshing!==ctrl)return;
      const checkGap=lastCheck?Date.now()-lastCheck:0;
      lastCheck=Date.now();
      if(packet?.error)return closed(String(packet.error));
      const unchanged=!full && packet?.version===query.version;
      if(!packet?.state&&!packet?.closed&&!unchanged)throw Error('Missing room state');
      // Some phones report a ready event channel even when data cannot
      // reach it. If a poll discovers a missed opponent stroke, temporarily
      // use the fallback interval only while waiting on the other player.
      const other=packet?.state?.lastShot?.input;
      if(scheduled && !full && packet?.version>version && other && other.seat!==seat &&
         other.seq>latest?.seq)missedPushUntil=Date.now()+25000;
      failures=0;
      apply(packet,true,scheduled,checkGap);
    }).catch(()=>{
      if(refreshing===ctrl&&open()&&!globalThis.document?.hidden&&++failures>=3)close();
    }).finally(()=>{
      if(refreshing!==ctrl)return;
      refreshing=null;
      if(refreshAgain){refreshAgain=false;refresh();}
      else schedule();
    });
  }
  function listen(name,handler){
    const unlisten=channel.on(name,handler);
    if(typeof unlisten==='function')remove.push(unlisten);
    else if(unlisten!==channel && typeof unlisten?.unsubscribe==='function')remove.push(()=>unlisten.unsubscribe());
    else if(typeof channel.off==='function')remove.push(()=>channel.off(name,handler));
  }
  function subscribe(){
    const wake=()=>{
      if(globalThis.document?.hidden){
        clearTimeout(poll);
        // Only a version read can be abandoned. Never cancel a shot, a
        // rematch, or a keepalive leave when a phone is backgrounded.
        refreshing?.abort();
        refreshing=null;refreshAgain=false;lastCheck=0;
        return;
      }
      if(rolling && rolling.final.blockUntil<=Date.now()+clockOffset)settle();
      refresh();
    };
    for(const [source,event] of [[globalThis.window,'online'],[globalThis.document,'visibilitychange']]){
      if(!source?.addEventListener)continue;
      source.addEventListener(event,wake);
      remove.push(()=>source.removeEventListener(event,wake));
    }
    // Unlike an SDK subscription, pure HTTP has no subscription race. Avoid
    // a redundant round trip directly after the initial unversioned read.
    lastCheck=Date.now();
    if(!sdk?.events?.connect){schedule();return;}
    // Start the fallback before waiting for SDK readiness. On a network that
    // blocks the event stream, both players can still play using HTTP alone.
    schedule();
    // The entry packet already contains the full table. A version check
    // closes the subscription race without downloading that snapshot again.
    const ready=()=>{subscribed=true;refresh(clockAt===null,true);};
    const fallback=()=>{subscribed=false;refresh(clockAt===null,true);};
    try{
      connection=sdk.events.connect({authUrl:'/api/events-token?code='+encodeURIComponent(code)});
      channel=connection.channel('room:'+code);
      listen('change',e=>{missedPushUntil=0;apply(e.data);});
      listen('$reset',()=>refresh());
      const connected=channel.ready ?? connection.ready;
      if(connected && typeof connected.then==='function')connected.then(ready,fallback);
      else queueMicrotask(ready);
    }catch{fallback();}
  }
  async function action(msg){
    const {type}=msg;
    const entering=['create','join','resume'].includes(type);
    if(entering && seat!=null)return;
    // The platform session authenticates the player. Never forward a local
    // seat token, unrelated relay host or client-supplied user identity.
    const body=fields(msg,'type name mode bestOf look x y seq angle power spinX spinY accept id');
    if(entering && msg.code!=null)body.code=String(msg.code);
    else if(code)body.code=code;
    // Never resubmit an ambiguous shot. A matching event may have already
    // confirmed it before a delayed HTTP response reports a network error.
    const confirmed=()=>['shot','place'].includes(type)&&Number.isInteger(body.seq)&&latest?.seq>body.seq;
    let result;
    try{result=await request(body);}
    catch(e){if(confirmed())return;throw e;}
    if(!open())return;
    if(result?.error){
      if(confirmed())return;
      emit({type:'error',reason:type,message:String(result.error)});
      if(!entering && ['place','shot','rematch'].includes(type))refresh();
      return;
    }
    if(result?.closed || type==='leave')return closed();
    if(entering){
      if(!result?.state || ![0,1].includes(result.seat) || !/^\d{6}$/.test(result.code)){
        emit({type:'error',reason:'missing',message:'房间连接失败，请重新加入'});
        return;
      }
      code=String(result.code);
      seat=result.seat;
      emit({type:'joined',code,seat,token:'cloud'});
      apply(result);
      if(open())subscribe();
    }else{
      // Local prediction started when the cue was released. The POST may
      // finish long after the balls stopped; do not add a second full turn.
      apply(result,type==='shot'&&Number.isFinite(result?.serverNow));
    }
  }
  function send(serialized){
    if(!open())return;
    let msg;
    try{msg=JSON.parse(serialized);}catch{return;}
    if(!msg||typeof msg.type!=='string'||msg.type==='aim')return;
    if(msg.type==='ping'){
      emit({type:'pong',t:Date.now()-latency,peerMs:null});
      return;
    }
    // Start synchronously, especially on leave where the surrounding app
    // closes its socket immediately after handing over the final message.
    action(msg).catch(close);
  }
  return socket;
}
