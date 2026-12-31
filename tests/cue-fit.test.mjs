import test from 'node:test'
import assert from 'node:assert/strict'
import {cueFit,M,W,H,tablePoint} from '../app/render.mjs'
import {radius} from '../app/shared/physics.mjs'

test('a full stroke stays inside all four rails, including steep angles and corners',()=>{
  for(const mode of ['eight','snooker']){
    const r=radius(mode)
    const spots=[[r,250],[1000-r,250],[250,r],[250,500-r],[25,25],[975,475],[250,250],[500,250]]
    for(const [x,y] of spots)for(let i=0;i<360;i++){
      const a=i*Math.PI/180,dx=Math.cos(a),dy=Math.sin(a)
      const grip=cueFit({x,y},a,r,0)
      for(const [kick,quick] of [[0,false],[.64,false],[.88,true],[1,true]]){
        const {gap,sx,sy}=cueFit({x,y},a,r,1,kick,quick)
        assert.equal(grip.sx,sx)
        assert.ok(gap>=r&&396*sx>29&&sy>.55)
        for(const l of [gap,gap+396*sx])for(const w of [-9*sy,9*sy]){
          const px=M+x-dx*l-dy*w,py=M+y-dy*l+dx*w
          assert.ok(px>0&&px<W&&py>0&&py<H)
        }
      }
    }
  }
})

test('a centre-table stroke has a full draw and makes contact without passing through the cue ball',()=>{
  const cue={x:535,y:250},r=radius('eight')
  const low=cueFit(cue,0,r,0)
  const high=cueFit(cue,0,r,1)
  assert.equal(high.gap-low.gap,78)
  assert.equal(high.sx,1)
  assert.equal(high.sy,1)
  for(const quick of [false,true])assert.equal(cueFit(cue,0,r,1,1,quick).gap,r)
})

test('screen input maps accurately for landscape and both orientations of a rotated table',()=>{
  for(const [x,y] of [[0,0],[1000,0],[250,250],[500,250],[915,400],[42,441]]){
    const u=(x+M)/W,v=(y+M)/H
    for(const p of [tablePoint(u,v),tablePoint(1-v,u,1),tablePoint(v,1-u,-1)]){
      assert.ok(Math.abs(p.x-x)<1e-7&&Math.abs(p.y-y)<1e-7)
    }
  }
})
