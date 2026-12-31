import { createGame, targets } from '../shared/rules.mjs'
import { radius } from '../shared/physics.mjs'
import { W, H, M, newRenderer } from '../render.mjs'
import { sprite } from './pieces.mjs'

const modes={eight:'中式八球',nine:'美式九球',snooker:'六红斯诺克'}
const levels=['入门','进阶','高手']
const tiers={easy:'简单',normal:'普通',hard:'困难'}

// Positions are in the engine's 1000 x 500 bed coordinates. A missing ball
// has already been pocketed. Only regular rules decide who wins from here.
const layouts=[
  {
    id:'eight-1', title:'一锤定音', goal:'全色球已清，收下最后的黑八。',
    hint:'白球、黑八和右上角袋接近一线，中杆稳送即可。',
    spots:{0:[420,314],8:[856,78],10:[356,121],13:[715,389]},
    scores:[7,5], group:'solid', shots:16
  },
  {
    id:'eight-2', title:'中袋留位', goal:'先打进花色 13 号，再收黑八。',
    hint:'约三成半力度，轻切 13 号进上中袋，白球留在上半台接打黑八。',
    spots:{0:[545,368],13:[500,115],8:[800,54],2:[337,245],6:[739,344]},
    scores:[6,5], group:'stripe', shots:14
  },
  {
    id:'eight-3', title:'翻袋突围', goal:'清掉全色 4 号，再拿下黑八。',
    hint:'约六成力度，让 4 号从上中袋右侧的长库反弹，绕过 12 号进右下角袋。',
    spots:{0:[352.5,340.34],4:[464,180],8:[120,420],12:[675,306],11:[480,100],9:[744,86]},
    scores:[6,4], group:'solid', shots:13
  },
  {
    id:'nine-1', title:'借六撞九', goal:'先碰 6 号，借球打进 9 号。',
    hint:'正面撞击 6 号，用稍高于五成的力度把 9 号送进右下角袋。',
    spots:{0:[277,259],6:[550,350],7:[725,94],8:[275,157],9:[871,457]},
    scores:[2,3], shots:8
  },
  {
    id:'nine-2', title:'折线清台', goal:'从 6 号起手，抢先进 9 号。',
    hint:'6 号进上中袋，7 号进左上角袋。尽量让白球停在碰撞点附近。',
    spots:{0:[276,388],6:[387,195],7:[135,78],8:[386,365],9:[758,134]},
    scores:[3,2], shots:10
  },
  {
    id:'nine-3', title:'绕障连击', goal:'越过 8 号的封锁，先碰 7 号。',
    hint:'白球先碰上库，瞄上中袋右边第一颗星稍左处，约七成力度借 7 号撞进 9 号。',
    spots:{0:[396.04,334.5],7:[784,230],8:[578,285],9:[920,400]},
    scores:[2,4], shots:9
  },
  {
    id:'snooker-1', title:'决胜黑球', goal:'落后 5 分，进黑球反超。',
    hint:'黑球靠近上中袋。三成力度正面轻推，避免高杆把白球也送进袋。',
    spots:{0:[550,302],12:[518,105]},
    scores:[27,32], shots:26
  },
  {
    id:'snooker-2', title:'一分险胜', goal:'落后 12 分，依次收粉球和黑球。',
    hint:'粉球进左下角袋后，让白球停在左半台，黑球就有上中袋的角度。',
    spots:{0:[578,210],11:[178,409],12:[423,118]},
    scores:[20,32], shots:21
  },
  {
    id:'snooker-3', title:'四彩翻盘', goal:'落后 21 分，按棕、蓝、粉、黑清彩。',
    hint:'先把棕球送进右上角袋，再沿对角线打蓝球进下中袋，给粉球留角度。',
    spots:{0:[640,283],9:[876,98],10:[630,367],11:[185,112],12:[71,370]},
    scores:[14,35], shots:19
  }
]

export const puzzles=layouts.map(({id,title,goal,hint})=>{
  const [mode,n]=id.split('-')
  return {id,mode,level:Number(n),title,goal,hint}
})

export function makePuzzle(id) {
  const layout=layouts.find(p=>p.id===id)
  if (!layout) throw new RangeError('未知残局')
  const game=createGame(id.split('-')[0])
  game.shots=layout.shots
  game.scores=[...layout.scores]
  game.message=layout.goal
  if (layout.group) game.groups=[layout.group,layout.group==='solid'?'stripe':'solid']
  if (game.mode==='snooker') game.phase='clearance'
  for (const b of game.balls) {
    const point=layout.spots[b.id]
    b.pocketed=!point
    if (point) [b.x,b.y]=point
  }
  return game
}

// Bake each full-size cloth only once. Keep the much smaller thumbnail and
// draw slightly larger balls at the actual coordinates for phone readability.
const clothCache=new Map()
function thumbnail(canvas,game) {
  const mode=game.mode
  const table={eight:0,nine:1,snooker:2}[mode]
  canvas.width=W/2;canvas.height=H/2
  const ctx=canvas.getContext('2d')
  ctx.imageSmoothingQuality='high'
  if (!clothCache.has(mode)) {
    const felt=document.createElement('canvas')
    const live=document.createElement('canvas')
    const render=newRenderer(felt,live)
    render.draw(game,{table,cue:0,guide:false},{angle:0,power:0},true)
    const mini=document.createElement('canvas')
    mini.width=canvas.width;mini.height=canvas.height
    const c=mini.getContext('2d')
    c.imageSmoothingQuality='high'
    c.drawImage(felt,0,0,mini.width,mini.height)
    clothCache.set(mode,mini)
  }
  ctx.drawImage(clothCache.get(mode),0,0)
  ctx.scale(.5,.5);ctx.translate(M,M)
  const legal=targets(game)
  // Enlarge the sprites on small level cards without changing their centres.
  const half=radius(mode,game.geometry)*1.21+13
  for (const b of game.balls) {
    if (b.pocketed) continue
    if (legal.includes(b.id)) {
      ctx.beginPath();ctx.arc(b.x,b.y,half+4,0,Math.PI*2)
      ctx.strokeStyle='#ffed8d';ctx.lineWidth=5;ctx.stroke()
    }
    ctx.shadowColor='#080824b8';ctx.shadowBlur=3;ctx.shadowOffsetY=2
    ctx.drawImage(sprite(b.id,mode==='snooker'),b.x-half,b.y-half,2*half,2*half)
    ctx.shadowBlur=ctx.shadowOffsetY=0
  }
}

const star='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 1.6 3.2 6.6 7.3 1.1-5.3 5.2 1.3 7.2-6.5-3.4-6.5 3.4 1.3-7.2-5.3-5.2 7.3-1.1Z" stroke-linejoin="round"/></svg>'
const icon=k=>'<svg class="i" aria-hidden="true"><use href="#'+k+'"/></svg>'
const stars=n=>'<span class="pz-stars" aria-label="'+n+' 星">'+[1,2,3].map(i=>
  '<i class="'+(i<=n?'pz-earned':'')+'">'+star+'</i>').join('')+'</span>'

export function showPuzzles({modalBox,closeModal,onStart,progress={},difficulty='normal',onBack,selectedId,mode}) {
  const earned=id=>Math.max(0,Math.min(3,Math.floor(Number(progress instanceof Map?progress.get(id):progress?.[id])||0)))
  const total=puzzles.reduce((n,p)=>n+earned(p.id),0)
  const available=m=>puzzles.filter(p=>p.mode===m)
  const nextIn=list=>list.find(p=>!earned(p.id)) || list.find(p=>earned(p.id)<3) || list[0]
  let current=puzzles.find(p=>p.id===selectedId) || nextIn(Object.hasOwn(modes,mode)?available(mode):puzzles)
  let opponent=Object.hasOwn(tiers,difficulty)?difficulty:'normal'
  const tabs=Object.entries(modes).map(([key,title])=>{
    const won=available(key).filter(p=>earned(p.id)>0).length
    return '<button type="button" id="pz-'+key+'" role="tab" data-pz-mode="'+key+'" aria-controls="pz-cards">'+title+
      '<span>'+won+' / 3</span></button>'
  }).join('')
  const choices=Object.entries(tiers).map(([key,title])=>
    '<button type="button" data-pz-level="'+key+'">'+title+'</button>').join('')
  modalBox('puzzles','残局挑战',
    '<div class="pz-shell">'+
      '<div class="pz-total" aria-label="累计 '+total+' 星，共 27 星">'+star+'<strong>'+total+'</strong> / 27</div>'+
      '<div class="pz-tabs" role="tablist" aria-label="挑战玩法">'+tabs+'</div>'+
      '<div id="pz-cards" role="tabpanel"></div>'+
      '<div class="pz-tip">'+icon('target')+'<span aria-live="polite"></span></div>'+
      '<div class="pz-legend">'+star+'赢球得 1 星<i></i>无犯规 +1<i></i>不用辅助或重练 +1</div>'+
      '<div class="pz-actions">'+
        '<button type="button" class="pz-back">'+icon('right')+'返回</button>'+
        '<div class="pz-ai" role="group" aria-label="AI 难度"><span>AI 难度</span>'+choices+'</div>'+
        '<button type="button" class="pz-start" id="pz-start">开始挑战'+icon('right')+'</button>'+
      '</div>'+
    '</div>')
  const root=document.querySelector('#content .pz-shell')
  const panel=root.querySelector('#pz-cards')
  const tabButtons=[...root.querySelectorAll('[data-pz-mode]')]
  const levelButtons=[...root.querySelectorAll('[data-pz-level]')]
  const byId=id=>puzzles.find(p=>p.id===id)
  function updateSelection() {
    for (const b of panel.children) b.setAttribute('aria-pressed',String(b.dataset.puzzle===current.id))
    root.querySelector('.pz-tip span').textContent=current.hint
    for (const b of levelButtons) b.setAttribute('aria-pressed',String(opponent===b.dataset.pzLevel))
  }
  function draw() {
    for (const b of tabButtons) {
      const active=current.mode===b.dataset.pzMode
      b.tabIndex=active?0:-1
      b.setAttribute('aria-selected',String(active))
    }
    panel.setAttribute('aria-labelledby','pz-'+current.mode)
    panel.innerHTML=available(current.mode).map(p=>
      '<button type="button" class="pz-card" data-puzzle="'+p.id+'">'+
        '<span class="pz-top"><b>0'+p.level+'</b><strong>'+p.title+'</strong><em>'+levels[p.level-1]+'</em></span>'+
        '<canvas aria-hidden="true"></canvas>'+
        '<span class="pz-goal">'+p.goal+'</span>'+stars(earned(p.id))+
      '</button>').join('')
    for (const b of panel.children) {
      const id=b.dataset.puzzle
      thumbnail(b.querySelector('canvas'),makePuzzle(id))
      b.onclick=()=>{current=byId(id);updateSelection()}
    }
    updateSelection()
  }
  for (const b of levelButtons) b.onclick=()=>{opponent=b.dataset.pzLevel;updateSelection()}
  tabButtons.forEach((b,i)=>{
    b.onclick=()=>{
      if (current.mode===b.dataset.pzMode) return
      current=nextIn(available(b.dataset.pzMode))
      draw()
    }
    b.onkeydown=e=>{
      const n={ArrowLeft:(i+2)%3,ArrowRight:(i+1)%3,Home:0,End:2}[e.key]
      if (n===undefined) return
      e.preventDefault()
      tabButtons[n].focus()
      tabButtons[n].click()
    }
  })
  root.querySelector('.pz-start').onclick=()=>onStart(current.id,opponent)
  root.querySelector('.pz-back').onclick=()=>onBack?onBack():closeModal()
  draw()
}
