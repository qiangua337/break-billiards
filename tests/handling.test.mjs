import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createGame} from '../app/shared/rules.mjs'
import {previewShot} from '../app/shared/physics.mjs'
import {steady,pullPower,wheelTurn,fineTurn,degrees,tapAngle,dragAngle,minimumContact} from '../app/assets/handling.mjs'

test('Power is a function of travel, not finger starting point, and retains small release jitter',()=>{
  for(const y of [5,50,87]){
    const t={touch:true,span:140,margin:80}
    const at=(pos,off=0,release=false)=>pullPower(t,pos-y,off,release)
    assert.equal(at(y+60),43)
    assert.equal(at(y+56),43)
    assert.equal(at(y+56,0,true),43)
    assert.equal(at(y+30)<22,true)
    assert.equal(at(y),0)
    assert.equal(at(y+160),100)
    assert.equal(at(y+160,86),0)
    assert.equal(at(y+160,74),0)
    assert.equal(at(y+160,20),100)
  }
})
test('Power rises monotonically, with no forced minimum shot on taps',()=>{
  const t={touch:true,span:120,margin:85}
  const powers=Array.from({length:161},(_,i)=>pullPower(t,i,0))
  assert.equal(powers[0],0)
  assert.ok(powers[5]<5)
  assert.ok(powers.every((p,i)=>!i||p>=powers[i-1]&&p<=100))
  assert.equal(powers[120],100)
})
test('Angle wheel returns to centre and arrows have a fine first step',()=>{
  const t={}
  for(const v of [12,30,46,43])steady(t,v,3.5)
  assert.equal(t.value,46)
  assert.equal(steady(t,0,3.5),0)
  assert.equal(degrees(wheelTurn(0)),'0.00°')
  assert.equal(degrees(wheelTurn(35)),'0.57°')
  assert.equal(degrees(wheelTurn(35)+wheelTurn(-35)),'0.00°')
  assert.equal(degrees(-fineTurn(0)),'359.97°')
  assert.equal(degrees(-.000001),'0.00°')
  assert.ok(fineTurn(13)>fineTurn(5)&&fineTurn(5)>fineTurn(1))
})
test('Cue taps are inert, ball taps centre, drags do not snap to the nearest ball',()=>{
  const g=createGame('eight'),[cue,one]=g.balls
  assert.equal(tapAngle(g,1,cue.x,cue.y+22,.52),1)
  assert.equal(tapAngle(g,1,one.x,one.y+6,.52),0)
  assert.equal(tapAngle(g,1,cue.x,cue.y-120,.52),-Math.PI/2)
  const d={tx:0,ty:1,base:.8,scale:1}
  assert.equal(dragAngle(d,0,0),.8)
  assert.ok(dragAngle(d,25,10)>.8)
  assert.equal(dragAngle(d,0,0),.8)
})
test('Minimum contact marker matches physics in every mode and keeps the rack intact',()=>{
  for(const mode of ['eight','nine','snooker']){
    const g=createGame(mode),before=structuredClone(g)
    const angle=mode==='snooker'?-.008:0
    const mark=minimumContact(g,angle)
    assert.ok(mark>30&&mark<50)
    for(const power of [mark-1,mark]){
      assert.equal(previewShot(g.balls,g.mode,{angle,power:power/100},g.geometry).reachable,power===mark)
    }
    assert.equal(minimumContact(g,-Math.PI/2),0)
    assert.deepEqual(g,before)
  }
})

test('The centre of an adjacent ball stays selectable even inside the cue guard area',()=>{
  for(const mode of ['snooker','eight']){
    const g=createGame(mode), [cue,one]=g.balls
    one.x=cue.x;one.y=cue.y+(mode==='snooker'?24.5:29.5)
    assert.equal(tapAngle(g,0,one.x,one.y,.54),Math.PI/2)
    assert.equal(tapAngle(g,0,cue.x-16,cue.y,.54),0)
  }
})
