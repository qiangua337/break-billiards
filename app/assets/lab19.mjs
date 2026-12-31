import { createGame } from '../shared/rules.mjs'
import { pockets, radius } from '../shared/physics.mjs'
import { W, H, M, newRenderer } from '../render.mjs'
import { sprite } from './pieces.mjs'

// Spots are ball centres in bed coordinates, shared by the full game and
// preview. The preview's first line is a suggestion, never a forced aim.
const drills = [
  {
    id:'straight', title:'直线', name:'直线入袋', power:50, first:1, pocket:2,
    tip:'正对 1 号球球心，中杆送进右上角袋。',
    spots:{0:[310,345],1:[720,140]}
  },
  {
    id:'cut', title:'薄切', name:'薄切角袋', power:57, first:5, pocket:2,
    tip:'瞄准 5 号球左下侧，把它切进右上角袋。',
    spots:{0:[308,92],5:[655,196]}
  },
  {
    id:'position', title:'走位', name:'中袋留位', power:40, first:3, pocket:1,
    tip:'先切 3 号入上中袋，留白球在右侧接打 2 号。',
    spots:{0:[278,387],3:[500,139],2:[835,345]}
  },
  {
    id:'combo', title:'借球', name:'借四撞九', power:55, first:4, pocket:5,
    tip:'正撞 4 号，借它把 9 号送进右下角袋。',
    spots:{0:[202,234],4:[502,334],9:[871,457]}
  },
  {
    id:'break', title:'整架', name:'整架开球', power:95, first:1,
    tip:'正面打散球堆，试试用更少的杆数清台。'
  }
]

export const practiceLayouts = drills.map(({id,title,name,tip,power})=>({id,title,name,tip,power}))

export function createPractice(id='straight') {
  const drill=drills.find(row=>row.id===id)
  if(!drill)throw new RangeError('未知练习球位')
  const g=createGame('practice')
  if(drill.spots)for(const b of g.balls){
    const pos=drill.spots[b.id]
    b.pocketed=!pos
    if(pos)[b.x,b.y]=pos
  }
  g.message=drill.tip
  return g
}

let cloth
function preview(canvas, drill) {
  const game=createPractice(drill.id)
  const pen=canvas.getContext('2d')
  if(!cloth){
    const base=document.createElement('canvas')
    const render=newRenderer(base,document.createElement('canvas'))
    render.draw(game,{table:0,cue:0,guide:false},{angle:0,power:0},true)
    cloth=document.createElement('canvas')
    cloth.width=W;cloth.height=H
    cloth.getContext('2d').drawImage(base,0,0,W,H)
  }
  pen.drawImage(cloth,0,0)
  pen.save()
  pen.translate(M,M)
  const cue=game.balls[0],obj=game.balls[drill.first],hole=pockets[drill.pocket]
  const r=radius(game.mode,game.geometry)
  const circle=(p,size,ink)=>{
    pen.beginPath();pen.arc(p.x,p.y,size,0,Math.PI*2)
    pen.lineWidth=5;pen.strokeStyle=ink;pen.stroke()
  }
  const ray=(p,q,ink)=>{
    pen.beginPath();pen.moveTo(p.x,p.y);pen.lineTo(q.x,q.y)
    pen.lineWidth=5;pen.strokeStyle=ink;pen.lineCap='round'
    pen.setLineDash([10,15]);pen.stroke();pen.setLineDash([])
  }
  if(hole){
    const a=Math.atan2(hole.y-obj.y,hole.x-obj.x)
    const ghost={x:obj.x-2*r*Math.cos(a),y:obj.y-2*r*Math.sin(a)}
    ray(cue,ghost,'#ecffffed')
    ray(obj,hole,'#ffde61')
    circle(hole,33,'#ffdd67')
    circle(ghost,r,'#e6fffce3')
  }else ray(cue,obj,'#ecffffed')
  const half=r*1.21*(drill.spots?1.47:1)
  for(const b of game.balls){
    if(b.pocketed)continue
    pen.shadowColor='#021b2966';pen.shadowBlur=6;pen.shadowOffsetY=4
    pen.drawImage(sprite(b.id,false),b.x-half,b.y-half,2*half,2*half)
  }
  pen.restore()
}

export function showPractice({selectedId,modalBox,closeModal,onStart,onBack}) {
  let selected=drills.find(item=>item.id===selectedId)||drills[0]
  modalBox('practice','自由练球',
    '<div class="lab-nav" role="group" aria-label="选择练球项目">'+
    drills.map((item,n)=>'<button type="button" data-lab="'+item.id+'"><i>0'+(n+1)+'</i>'+item.title+'</button>').join('')+
    '</div><div class="lab-grid"><canvas width="'+W+'" height="'+H+'" aria-label="练习球位预览"></canvas>'+
    '<div class="lab-side"><div class="lab-info" aria-live="polite">'+
    '<div class="lab-title"><strong></strong><span></span></div><p></p></div>'+
    '<div class="lab-drag"><svg class="i" aria-hidden="true"><use href="#target"/></svg>每杆都能拖动白球重新摆位</div>'+
    '<div class="lab-actions"><button type="button" id="lab-back">返回</button>'+
    '<button type="button" id="lab-start">开始练球</button></div></div></div>')
  const root=document.querySelector('#dialog[data-screen=practice] #content')
  const buttons=[...root.querySelectorAll('[data-lab]')]
  const update=()=>{
    for(const b of buttons)b.setAttribute('aria-pressed',String(b.dataset.lab===selected.id))
    root.querySelector('.lab-title strong').textContent=selected.name
    root.querySelector('.lab-title span').textContent='参考力度 '+selected.power+'%'
    root.querySelector('.lab-info p').textContent=selected.tip
    preview(root.querySelector('canvas'),selected)
  }
  buttons.forEach((btn,i)=>{
    btn.onclick=()=>{selected=drills[i];update()}
    btn.onkeydown=e=>{
      if(!['ArrowLeft','ArrowRight'].includes(e.key))return
      e.preventDefault()
      const next=buttons[(i+buttons.length+(e.key==='ArrowRight'?1:-1))%buttons.length]
      next.focus();next.click()
    }
  })
  root.querySelector('#lab-start').onclick=()=>onStart(selected.id)
  root.querySelector('#lab-back').onclick=()=>onBack?onBack():closeModal()
  update()
}
