import {test} from 'node:test'
import assert from 'node:assert/strict'
import {strike,step,createRack} from '../app/shared/physics.mjs'
let doc, ctx
class SoundNode{
  connect(b){this.dest=b}
  disconnect(){this.disconnected=true}
}
class Context {
  currentTime=0
  sampleRate=48000
  destination={}
  trace=[]
  panners=[]
  state='running'
  constructor(){ctx=this}
  createDynamicsCompressor(){return Object.assign(new SoundNode(),{threshold:{},knee:{},ratio:{},attack:{},release:{}})}
  createGain(){return Object.assign(new SoundNode(),{gain:{setTargetAtTime(){}}})}
  createStereoPanner(){let p=Object.assign(new SoundNode(),{pan:{}});this.panners.push(p);return p}
  createBuffer(_,n,rate){let samples=new Float32Array(n);return {n,rate,samples,getChannelData(){return samples}}}
  createBufferSource(){let parent=this;return Object.assign(new SoundNode(),{playbackRate:{},start(){parent.trace.push(this)},stop(){this.stopped=true}})}
  resume(){this.state='running';return Promise.resolve()}
}
async function env(name) {
  ctx=null
  globalThis.document=doc={hidden:false,listeners:{},addEventListener(name,f){this.listeners[name]=f}}
  globalThis.AudioContext=Context
  globalThis.requestIdleCallback=fn=>queueMicrotask(fn)
  return import('../app/assets/sfx.mjs?'+name)
}
test('suspension, muted startup, background and trusted gesture retry',async()=>{
  const sfx=await env('mobile')
  sfx.mute(true);sfx.unlock();assert.equal(ctx,null)
  sfx.mute(false);sfx.unlock()
  sfx.play('hit',500,250);assert.equal(ctx.trace.length,2)
  ctx.state='interrupted';ctx.onstatechange();assert.equal(ctx.trace[1].stopped,true)
  sfx.play('cue',950);assert.equal(ctx.trace.length,2)
  doc.listeners.touchend({isTrusted:false});assert.equal(ctx.state,'interrupted')
  doc.listeners.touchend({isTrusted:true});assert.equal(ctx.state,'running')
  sfx.play('cue',950);assert.equal(ctx.trace.length,3)
  doc.hidden=true;doc.listeners.visibilitychange()
  sfx.play('win');assert.equal(ctx.trace.length,3)
  assert.equal(ctx.trace[2].stopped,true)
  doc.hidden=false;sfx.play('rail',700);assert.equal(ctx.trace.length,4)
  sfx.mute(true);assert.equal(ctx.trace[3].stopped,true)
  sfx.play('pocket');assert.equal(ctx.trace.length,4)
  sfx.mute(false);sfx.play('hit',500);assert.equal(ctx.trace.length,5)
})
test('a burst of collisions leaves capacity for a pocket and cue; true mute cleans sources and pan nodes',async()=>{
 const sfx=await env('throttle')
 sfx.unlock();ctx.trace.length=0
 for(let i=0;i<320;i++){
   sfx.play(i%2?'hit':'rail',500,300);ctx.currentTime+=.001
 }
 assert.equal(ctx.trace.length,4)
 sfx.play('cue',500,220);sfx.play('pocket',600,987);sfx.play('win')
 assert.equal(ctx.trace.length,7)
 for(let i=0;i<20;i++){sfx.play('pocket');ctx.currentTime+=.1}
 assert.equal(ctx.trace.length,7)
 sfx.mute(true)
 assert.ok(ctx.trace.every(n=>n.stopped&&n.disconnected&&n.dest.disconnected))
 assert.ok(ctx.panners.every(n=>n.disconnected))
})
test('original procedural impacts, cue power, break tail, stereo, pocket speed and sample bounds',async()=>{
 const sfx=await env('samples');sfx.unlock()
 const play=(...args)=>{ctx.currentTime+=1;sfx.play(...args);const n=ctx.trace.at(-1);n.onended?.();return n}
 const a=play('cue',320),b=play('cue',1600)
 assert.ok(b.dest.gain.value>a.dest.gain.value&&b.playbackRate.value>a.playbackRate.value)
 assert.notEqual(a.buffer,b.buffer)
 assert.equal(b.buffer,play('cue',1000).buffer)
 const hit=play('hit',1300,102,false),br=play('hit',1400,921,true)
 assert.ok(hit.dest.dest.pan.value<0&&br.dest.dest.pan.value>0)
 assert.ok(br.buffer.n>hit.buffer.n)
 assert.equal(hit.buffer,play('hit',333,120,true).buffer)
 const soft=play('pocket',100),firm=play('pocket',1450)
 assert.ok(firm.playbackRate.value>soft.playbackRate.value)
 for(const n of ctx.trace){
   if(n.buffer.n===1)continue
   assert.ok(n.buffer.samples.every(x=>Number.isFinite(x)&&Math.abs(x)<=1)&&n.buffer.samples.some(x=>x>.05))
 }
})
test('full rack simulations, 120Hz physics at 30 or 60 frames per second',async()=>{
 const sfx=await env('racks')
 sfx.unlock();ctx.trace.length=0
 let count=0,voices=0,max=0
 for(const refresh of [30,60])for(const mode of ['eight','nine','snooker'])for(const power of [.45,.85,1]){
   const balls=createRack(mode),shot=strike(balls,{angle:mode==='snooker'?-.008:0,power},mode)
   sfx.play('cue',power*1900)
   while(!shot.done){
     for(let j=0;j<120/refresh&&!shot.done;j++){
       step(balls,shot,mode)
       for(const ev of shot.events){
         count++;sfx.play(ev.type,ev.speed,ev.x,!ev.id&&ev.other===shot.firstHit)
       }
     }
     const live=ctx.trace.filter(n=>!n.disconnected)
     max=Math.max(max,live.length)
     ctx.currentTime+=1/refresh
     for(const n of live){
       n.startTime??=ctx.currentTime
       if(ctx.currentTime-n.startTime>=n.buffer.n/n.buffer.rate/n.playbackRate.value)n.onended()
     }
   }
 }
 voices=ctx.trace.length
 console.log({count,voices,max})
 assert.ok(voices<count&&max<=7)
})
