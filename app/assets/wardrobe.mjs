import { surfaces, cueSkins, cueSample, newRenderer } from '../render.mjs'
import { createGame } from '../shared/rules.mjs'
import { effects, burst } from './effects.mjs'

const collections = {
  table: { title:'球桌', items:surfaces, icon:'<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M6 8h12v8H6zM11 5h2m-2 14h2"/>' },
  cue: { title:'球杆', items:cueSkins, icon:'<path d="M3 18 20 3l1 1L6 21zM7 15l2 2m1-5 2 2"/><circle cx="18" cy="17" r="3.5"/>' },
  effect: { title:'进球特效', items:effects, icon:'<path d="m10 4 2.6 6.4L19 13l-6.4 2.6L10 22l-2.6-6.4L1 13l6.4-2.6zM19 2v6m-3-3h6"/>' }
}
const symbol = name => '<svg class="i" aria-hidden="true"><use href="#'+name+'"/></svg>'
const icon = body => '<svg class="i" viewBox="0 0 24 24" aria-hidden="true">'+body+'</svg>'
const badges = [
  '<circle cx="12" cy="12" r="8.5"/><path d="m6 6 12 12"/>',
  '<path fill="currentColor" stroke="none" d="m10 2 2.1 7.6L19 12l-6.9 2.3L10 22l-2.1-7.7L1 12l6.9-2.4z"/><path d="M19 2v6m-3-3h6m-3 12v4m-2-2h4"/>',
  '<path d="M14 1 4 14h7l-1 9L21 9h-8z" fill="currentColor" stroke="none"/><path d="m5 5 2-2m10 17 3-4"/>',
  '<path d="M12 1c0 6-8 8-8 14a8 8 0 0 0 16 0c0-3-1-5-3-7 0 3-1 4-2 5 1-4 0-9-3-12Z" fill="currentColor" stroke="none"/><path d="M12 12c-1 4-4 5-3 8 1 3 6 3 6-1 0-2-2-3-3-7Z" fill="#fff4be" stroke="none"/>',
  Array.from({length:5},(_,i)=>'<path d="M12 12C4 7 9 0 11 2l1 1 1-1c2-2 7 5-1 10Z" fill="currentColor" stroke="#fff9" stroke-width=".5" transform="rotate('+i*72+' 12 12)"/>').join('')+'<circle cx="12" cy="12" r="2" fill="#fff3c7" stroke="none"/>',
  '<path d="M5 20C-6 4 20-2 16 13c-1 5-10 2-6-2m9-7C30 20 4 26 8 11"/><circle cx="12" cy="12" r="2" fill="currentColor"/>'
]

function tile(key, item, i) {
  const tint = item.lip || item.metal || item.color
  let picture
  if (key==='table') {
    picture='<span class="wd-mini" data-material="'+(item.material||'wood')+'" style="--felt:'+item.center+';--rim:'+item.edge+';--shade:'+item.dark+';--wood:'+item.wood[1]+';--shine:'+item.wood[2]+'"></span>'
  } else if (key==='cue') picture='<canvas aria-hidden="true"></canvas>'
  else picture='<span class="wd-fx-icon">'+icon(badges[i]||badges[1])+'</span>'
  return '<button type="button" class="wd-item" style="--tint:'+tint+'" data-'+key+'="'+i+'" data-pick="'+i+'">'+
    picture+'<span class="wd-name">'+item.name+'</span><span class="wd-mark">'+symbol('check')+'</span></button>'
}

export function showWardrobe({prefs,save,modalBox,closeModal,queue,drawPower}) {
  const keys=Object.keys(collections)
  for (const key of keys) {
    if (!Number.isInteger(prefs[key]) || !collections[key].items[prefs[key]]) prefs[key]=key==='effect'?1:0
  }
  const tabs=keys.map(key=>'<button type="button" role="tab" id="wd-'+key+'" aria-controls="wd-list" data-style="'+key+'">'+
    icon(collections[key].icon)+collections[key].title+'</button>').join('')
  modalBox('dress','球房装扮',
    '<div class="wd-shell" data-view="table">'+
      '<div class="wd-tabs" role="tablist" aria-label="装扮类别">'+tabs+'</div>'+
      '<div class="wd-panes">'+
        '<section class="wd-show" aria-label="装备预览">'+
          '<div class="wd-stage" aria-hidden="true">'+
            '<div class="wd-frame"><canvas class="wd-base"></canvas><canvas class="wd-game"></canvas></div>'+
            '<div class="wd-stick"><canvas class="wd-product"></canvas><div class="wd-detail"><canvas width="600" height="72"></canvas></div></div>'+
            '<div class="wd-effects"><div class="wd-black"></div><div class="wd-burst"></div></div>'+
          '</div>'+
          '<div class="wd-caption"><strong aria-live="polite"></strong><span>'+symbol('check')+'已装备</span>'+
            '<button type="button" class="wd-replay">'+symbol('replay')+'再看一次</button></div>'+
        '</section>'+
        '<div id="wd-list" role="tabpanel"></div>'+
      '</div>'+
      '<div class="wd-actions"><label class="wd-toggle"><input type="checkbox" id="guide" role="switch" '+(prefs.guide?'checked':'')+'>'+
        '<i aria-hidden="true"></i>碰撞辅助线</label>'+
        '<button type="button" class="wd-save" id="ok">'+symbol('check')+'保存装扮</button></div>'+
    '</div>')

  const root=document.querySelector('#content .wd-shell')
  const get=selector=>root.querySelector(selector)
  const tabButtons=[...root.querySelectorAll('[role=tab]')]
  const panel=get('#wd-list'), ball=get('.wd-black'), particles=get('.wd-burst')
  const renderer=newRenderer(get('.wd-base'),get('.wd-game'))
  const demo=createGame('nine')
  Object.assign(demo.balls[0],{x:351,y:317})
  const aim={angle:Math.atan2(-68,399),power:.5}
  let current='table', rolling

  function stopEffect() {
    rolling?.cancel()
    rolling=null
    particles.replaceChildren()
  }
  function playEffect() {
    stopEffect()
    const emit=()=>{
      if (current==='effect' && root.isConnected && root.closest('dialog')?.open) {
        burst(particles,50,42,prefs.effect)
      }
    }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches && prefs.effect) return emit()
    rolling=ball.animate([
      {left:'19%',top:'103%',transform:'translate(-50%,-50%) rotate(-280deg)',opacity:1},
      {left:'48%',top:'46%',transform:'translate(-50%,-50%) rotate(-22deg)',opacity:1,offset:.89},
      {left:'50%',top:'42%',transform:'translate(-50%,-50%) scale(.53)',opacity:0}
    ],{duration:440,easing:'cubic-bezier(.12,.24,.45,.84)'})
    rolling.onfinish=emit
  }
  function preview() {
    const index=prefs[current], item=collections[current].items[index]
    for (const b of panel.children) b.setAttribute('aria-pressed',String(Number(b.dataset.pick)===index))
    get('.wd-caption strong').textContent=current==='effect' && !index?'无特效':item.name
    root.style.setProperty('--accent',item.lip||item.metal||item.color)
    renderer.draw(demo,prefs,aim,false)
    if (current==='cue') {
      const stick=get('.wd-product')
      cueSample(stick,item)
      const lens=get('.wd-detail canvas').getContext('2d')
      lens.clearRect(0,0,600,72)
      lens.drawImage(stick,30,4,298,34,0,0,600,72)
    }
    if (current==='effect') playEffect()
  }
  function switchTab(key) {
    stopEffect()
    current=key
    root.dataset.view=key
    for (const button of tabButtons) {
      const selected=button.dataset.style===key
      button.tabIndex=selected?0:-1
      button.setAttribute('aria-selected',String(selected))
    }
    panel.setAttribute('aria-labelledby','wd-'+key)
    panel.innerHTML=collections[key].items.map((s,i)=>tile(key,s,i)).join('')
    if (key==='cue') for (const b of panel.children) cueSample(b.querySelector('canvas'),cueSkins[b.dataset.pick])
    preview()
  }
  tabButtons.forEach((b,i)=>{
    b.onclick=()=>switchTab(b.dataset.style)
    b.onkeydown=e=>{
      const j={ArrowRight:(i+1)%3,ArrowLeft:(i+2)%3,Home:0,End:2}[e.key]
      if (j===undefined) return
      e.preventDefault()
      tabButtons[j].focus()
      switchTab(keys[j])
    }
  })
  panel.onclick=e=>{
    const b=e.target.closest('[data-pick]')
    if (!b) return
    if (current==='effect' && prefs.effect) prefs.lastEffect=prefs.effect
    prefs[current]=Number(b.dataset.pick)
    save()
    if (current==='cue') drawPower()
    queue()
    preview()
  }
  get('#guide').onchange=e=>{
    prefs.guide=e.target.checked
    save();queue()
    renderer.draw(demo,prefs,aim,false)
  }
  get('.wd-replay').onclick=playEffect
  get('#ok').onclick=()=>{ save();stopEffect();closeModal() }
  switchTab('table')
}
