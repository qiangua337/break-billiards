// Chrome on Android, Safari on iPhone/iPad and touch-based embedded views.
// Desktop windows and their local game servers keep the original behaviour.
function prepareHandheld() {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
  const touch = matchMedia('(hover: none) and (pointer: coarse)').matches;
  if (!ios && !/Android/i.test(ua) && (!touch || /Windows/i.test(ua))) return;

  const root = document.documentElement;
  root.dataset.handheld = '';
  // Installed apps can request a landscape orientation. Safari can keep its
  // portrait coordinate space even when a player turns a locked phone, so the
  // whole match pane has a clockwise fallback with matching gesture axes.
  let locked=false,ownFullscreen=false
  function fit(){
    const inGame=!document.body.classList.contains('atHome')
    const turn=inGame&&innerHeight>innerWidth
    if(turn)root.dataset.rotated='cw'
    else delete root.dataset.rotated
    const long=Math.max(innerWidth,innerHeight)
    const short=Math.min(innerWidth,innerHeight)
    root.toggleAttribute('data-short',short<335)
    root.toggleAttribute('data-compact',long<740)
    // The hall stays upright. A locked portrait match uses the same short
    // axis as a landscape phone, including for dialogs outside #matchFrame.
    root.toggleAttribute('data-wide-dialog',long>=536&&short<=480&&(inGame||innerWidth>innerHeight))
  }
  function landscape(){
    fit()
    if(!navigator.userActivation?.isActive||window.top!==window)return
    if(navigator.standalone||matchMedia('(display-mode: standalone)').matches||document.fullscreenElement){
      lockTable()
    }else if(document.fullscreenEnabled&&document.documentElement.requestFullscreen&&!/; wv\)|iPhone|iPad|MicroMessenger/i.test(ua)){
      document.documentElement.requestFullscreen({navigationUI:'hide'}).then(()=>{
        if(document.body.classList.contains('atHome'))return document.exitFullscreen()
        ownFullscreen=true
        lockTable()
      }).catch(()=>{})
    }
  }
  function lockTable(){
    screen.orientation?.lock?.('landscape')?.then(()=>{
      // The player may already have left while the OS was rotating.
      if(document.body.classList.contains('atHome'))screen.orientation.unlock?.()
      else locked=true
    }).catch(()=>{})
  }
  function hall(){
    if(locked)try{screen.orientation?.unlock?.()}catch{}
    if(ownFullscreen&&document.fullscreenElement)document.exitFullscreen().catch(()=>{})
    ownFullscreen=locked=false;fit()
  }
  document.addEventListener('break:table',landscape)
  document.addEventListener('break:hall',hall)
  window.addEventListener('resize',fit)
  document.addEventListener('fullscreenchange',()=>{
    if(!document.fullscreenElement)ownFullscreen=false
    fit()
  })
  fit()
  const fullscreen = matchMedia('(display-mode: fullscreen)');
  function controls() {
    const native = fullscreen.matches || navigator.standalone === true;
    root.toggleAttribute('data-native-screen', native || !document.fullscreenEnabled);
  }
  controls();
  fullscreen.addEventListener?.('change', controls);

  // Keep the on-screen keyboard clear of the nickname and room forms. Do
  // not resize the table on every keyboard animation or intercept text input.
  let frame = 0;
  function fitDialog() {
    frame = 0;
    const v = window.visualViewport;
    const typing = document.activeElement?.matches('dialog input, dialog textarea');
    const shown = typing && v && v.scale === 1 && v.height < innerHeight - 90;
    const top = shown ? Math.round(v.offsetTop) : 0;
    root.style.setProperty('--keyboard-top', top + 'px');
    root.style.setProperty('--keyboard-bottom', (shown ? Math.max(0,Math.round(innerHeight-v.height-top)) : 0) + 'px');
  }
  function resize() {
    if (!frame) frame = requestAnimationFrame(fitDialog);
  }
  document.addEventListener('focusin',resize);
  document.addEventListener('focusout',resize);
  window.visualViewport?.addEventListener('resize',resize);
  window.visualViewport?.addEventListener('scroll',resize);
  window.addEventListener('pageshow',resize);

  // A thumb may hold power while the opposite thumb adjusts the wheel.
  // Only allow this pair; a second touch on the felt must never change aim.
  document.addEventListener('pointerdown', e => {
    if (e.pointerType === 'touch' && !e.isPrimary && e.target.closest?.('#board, #spin-pad')) {
      const mate=e.target.closest('#shoot')?document.querySelector('#wheel.adjusting,.fine.held'):
        e.target.closest('#wheel,.fine')?document.querySelector('#shoot.pulling'):null
      if(mate)return
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, {capture:true, passive:false});
  document.addEventListener('contextmenu',e=>{
    if (e.target.closest?.('#board, #spin-pad')) e.preventDefault();
  });

  // Only a permanent, same-origin installation can provide offline play.
  // Skip embedded wrappers, temporary invitations and local file packages.
  const loopback = ['localhost','127.0.0.1','[::1]'].includes(location.hostname);
  const wrapped = window.top !== window || window.Capacitor || window.cordova ||
    window.ReactNativeWebView || /; wv\)|MicroMessenger|FBAN\//i.test(ua);
  if (wrapped || !isSecureContext || !('serviceWorker' in navigator) ||
      !(location.protocol === 'https:' || (loopback && location.protocol === 'http:')) ||
      /(?:^|\.)(?:trycloudflare\.com|lhr\.life)$/.test(location.hostname) ||
      !['/','/index.html'].includes(location.pathname) || location.search || location.hash) return;
  const install = () => navigator.serviceWorker.register('/sw.js',{
    scope:'/',updateViaCache:'none'
  }).catch(()=>{}); // Private browsing and restrictive web views may prohibit it.
  if (document.readyState === 'complete') install();
  else window.addEventListener('load',install,{once:true});
}
prepareHandheld();
