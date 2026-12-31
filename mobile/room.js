// The transport owns authentication, transaction ordering and storage.
// This module owns the deterministic game state and exposes only public fields.
import { strike, step, HZ } from '../app/shared/physics.mjs';
import { createGame, placeCue, resolveShot } from '../app/shared/rules.mjs';

const clone = value => structuredClone(value);
// A room or replay created before the larger balls was stored unversioned.
// Preserve that geometry until the next rack is explicitly requested.
const withGeometry = game => game && game.geometry == null ? {...game,geometry:1} : game;
const limits = {portrait:7, table:7, cue:7, effect:5, venue:2};
const defaults = seat=>({portrait:seat,table:0,cue:0,effect:1,venue:0});
function lookOf(input, fallback) {
  const look={};
  for (const [key,max] of Object.entries(limits)) {
    const n=input?.[key];
    look[key]=Number.isInteger(n)&&n>=0&&n<=max ? n : fallback[key];
  }
  return look;
}
function player(name,look,seat) {
  const clean=typeof name==='string' ? name.replace(/[\p{Cc}\p{Cf}<>]/gu,'').trim() : '';
  return {
    name:Array.from(clean).slice(0,16).join('') || '玩家 '+(seat+1),
    look:lookOf(look,defaults(seat)), online:true
  };
}
function winner(s) {
  const seat=s.game.winner;
  return seat!=null && s.wins[seat]>=Math.ceil(s.bestOf/2) ? seat : null;
}
export function createTable({code,name,mode,bestOf=1,look}={}) {
  if(!['eight','nine','snooker'].includes(mode)) throw new Error('请选择双人对战玩法');
  if(![1,3,5].includes(bestOf)) throw new Error('请选择一局定胜、三局两胜或五局三胜');
  if(!/^\d{6}$/.test(String(code))) throw new Error('房间号应为六位数字');
  return {
    code:String(code),players:[player(name,look,0),null],game:createGame(mode),
    round:1,seq:0,bestOf,matchNo:1,wins:[0,0],rematch:[false,false],
    lastShot:null,blockUntil:0
  };
}

export function updateTable(s,seat,msg,now=Date.now()) {
  if(seat!==0 && seat!==1) throw new Error('座位无效');
  if(!msg || typeof msg.type!=='string' || !Number.isFinite(now)) throw new Error('无效操作');
  const type=msg.type;
  if(type==='join'){
    if(seat!==1 || s.players[1]) throw new Error('房间已满');
    s.players[1]=player(msg.name,msg.look,1);
    return s;
  }
  if(!s.players[seat]) throw new Error('请先加入房间');
  if(type==='look'){
    const me=s.players[seat];
    me.look=lookOf(msg.look,me.look);
    return s;
  }
  if(!s.players.every(p=>p && p.online!==false)) throw new Error('请等待对手上线');
  if(now<s.blockUntil) throw new Error('请等球停稳');
  if(msg.seq!=null && msg.seq!==s.seq) throw new Error('球局已更新，请重新瞄准');
  if(type==='rematch'){
    s.rematch[seat]=msg.accept!==false;
    if(s.rematch.every(Boolean)){
      if(winner(s)!=null){
        s.wins=[0,0];
        s.matchNo++;
      }
      s.game=createGame(s.game.mode);
      s.game.turn=s.round++%2;
      s.rematch=[false,false];
      s.lastShot=null;
      s.blockUntil=0;
      s.seq++;
    }
    return s;
  }
  if(s.game.winner!=null) throw new Error('本局已结束，请双方确认下一局');
  if(s.game.turn!==seat) throw new Error('请等待自己的回合');
  if(type==='place'){
    const next=clone(withGeometry(s.game));
    if(!next.ballInHand || !Number.isFinite(msg.x) || !Number.isFinite(msg.y) ||
        !placeCue(next,msg.x,msg.y)) throw new Error('此处无法放置白球');
    s.game=next;
    s.seq++;
    return s;
  }
  if(type!=='shot') throw new Error('无效操作');
  const {angle,power,spinX=0,spinY=0}=msg;
  if(![angle,power,spinX,spinY].every(Number.isFinite) || Math.abs(angle)>1e6 ||
      power<=0 || power>1 || Math.abs(spinX)>1 || Math.abs(spinY)>1){
    throw new Error('无效的击球参数');
  }
  // Commit only after the full simulation succeeds. Later cue placement
  // replaces the game object, preserving the actual post-shot replay frame.
  const before=withGeometry(s.game), after=clone(before);
  const input={type:'shot',seat,angle,power,spinX,spinY,seq:s.seq+1,steps:0};
  const shot=strike(after.balls,input,after.mode,after.geometry??1);
  do {
    if(++input.steps>45*HZ) throw new Error('击球时间过长，请重新瞄准');
  } while(!step(after.balls,shot,after.mode));
  resolveShot(after,shot);
  s.lastShot={before,input,after};
  s.game=after;
  s.seq=input.seq;
  s.blockUntil=now+Math.ceil(input.steps*1000/HZ);
  s.rematch=[false,false];
  if(after.winner!=null)s.wins[after.winner]++;
  return s;
}

export function snapshot(s) {
  // Return a settled snapshot. The receiving client uses lastShot.input and
  // blockUntil for playback; the next turn is locked by the server above.
  return clone({
    type:'state',code:s.code,seq:s.seq,round:s.round,bestOf:s.bestOf,matchNo:s.matchNo,
    targetWins:Math.ceil(s.bestOf/2),matchWinner:winner(s),
    matchRound:s.wins[0]+s.wins[1]+Number(s.game.winner==null),
    players:s.players.map((p,i)=>p&&{name:p.name,online:p.online!==false,look:lookOf(p.look,defaults(i))}),
    game:withGeometry(s.game),wins:s.wins,rematch:s.rematch,
    lastShot:s.lastShot?{...s.lastShot,before:withGeometry(s.lastShot.before),after:withGeometry(s.lastShot.after)}:null,
    blockUntil:s.blockUntil,
    busy:false,active:null,canShare:false,alternate:false,shareUrl:'',releaseId:''
  });
}
