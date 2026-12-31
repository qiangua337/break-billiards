import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createGame,canPlaceCue} from '../app/shared/rules.mjs'
import {placementAt,touchedObject} from '../app/assets/handling.mjs'

test('Near-cushion touch lands legally, but a deep drop or a pocket still cancels',()=>{
 const g=createGame('nine');g.ballInHand=true
 const original=structuredClone(g)
 const edge=placementAt(g,12,100,.52,true)
 assert.ok(edge.snapped&&canPlaceCue(g,edge.x,edge.y))
 assert.equal(placementAt(g,0,100,.52,true).ok,false)
 assert.equal(placementAt(g,1,1,.52,true).ok,false)
 assert.equal(placementAt(g,12,100,.52,false).ok,false)
 assert.deepEqual(g,original)
})
test('Small overlaps adjust away from a neighbour, with no jump across it',()=>{
 const g=createGame('eight');g.ballInHand=true
 const b=g.balls[1]
 const p=placementAt(g,b.x-27,b.y,.52,true)
 assert.ok(p.snapped&&canPlaceCue(g,p.x,p.y))
 assert.ok(p.x<b.x-27&&p.x>b.x-30)
 assert.equal(placementAt(g,b.x-3,b.y,.52,true).ok,false)
 assert.equal(touchedObject(g,b.x,b.y,.52,true),b)
})
test('Adjustments never ignore hand-in-D or old geometry',()=>{
 const g=createGame('snooker');g.ballInHand=true
 const p=placementAt(g,117,250,.52,true)
 assert.ok(p.ok&&p.snapped&&canPlaceCue(g,p.x,p.y))
 assert.equal(placementAt(g,98,250,.52,true).ok,false)
 g.geometry=1
 assert.equal(placementAt(g,128,250,.52,true).x,128)
 g.ballInHand=false
 assert.equal(placementAt(g,128,250,.52,true).ok,false)
})
