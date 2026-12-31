// Short, locally synthesised impacts. Each mode is [frequency, level, decay ms].
const ball = [[810,.34,5], [1760,.7,3.7], [2785,.57,2.3], [3920,.2,1.5]];
const wood = [[224,.54,14], [527,.51,9], [1050,.32,6], [2370,.41,2.6]];
const rubber = [[126,.74,19], [278,.48,10], [598,.25,5], [1200,.17,2.2]];
const cup = [[114,.8,24], [246,.53,14], [485,.32,6], [1035,.17,4]];
// Duration, minimum interval, maximum gain
const sounds = {
  cue: [.095,.055,.64], hit: [.047,.018,.51], rail: [.116,.033,.41],
  pocket: [.34,.035,.62], click: [.034,.055,.15], win: [.79,.45,.51]
};
const cache = new Map(), last = new Map(), voices = new Set();
let ctx, master, disabled = false, watching = false, warming = null;
const hidden = () => !!globalThis.document?.hidden;

function synth(type) {
  const rate = Math.min(ctx.sampleRate, 32000);
  const seconds = type === 'break' ? .108 : type === 'feather' ? .095 : sounds[type][0];
  const buf = ctx.createBuffer(1, Math.ceil(rate * seconds), rate);
  const out = buf.getChannelData(0);
  const impact = (modes, start, level, pitch, noise) => {
    const offset = Math.floor(rate * start);
    const length = Math.min(out.length - offset, Math.ceil(rate * modes[0][2] * .006));
    let low = 0;
    for (let i = 0; i < length; i++) {
      const t = i / rate;
      low += .42 * (Math.random() * 2 - 1 - low);
      let v = low * noise * Math.exp(-t * 440);
      for (const [hz, gain, decay] of modes)
        v += gain * Math.sin(2 * Math.PI * hz * pitch * t) * Math.exp(-1000 * t / decay);
      out[offset + i] += level * v * Math.min(1, t * 8000, (length - i) * 800 / rate);
    }
  };
  if (type === 'break') {
    // The pack solver emits just one hit. Render its closely spaced secondary
    // contacts into that same buffer, rather than scheduling extra voices.
    impact(ball, 0, 1, 1.02, .95);
    for (const [time, level, pitch] of [
      [.0034,.48,.96], [.0063,.42,1.08], [.011,.37,.91], [.0185,.31,1.04],
      [.023,.23,.98], [.035,.16,1.08], [.048,.09,.94], [.065,.055,1.03]
    ]) impact(ball, time, level, pitch, .55);
  } else if (type === 'hit') {
    impact(ball, 0, 1, 1, 1.05);
    impact(ball, .008, .09, .93, .5);
  } else if (type === 'feather') {
    impact(wood, 0, 1, .96, .52);
    impact(ball, .0015, .12, .92, .3);
  } else if (type === 'cue') {
    impact(wood, 0, 1, 1, .86);
    impact(ball, .0007, .43, .96, .55);
  } else if (type === 'rail') impact(rubber, 0, 1, 1, .57);
  else if (type === 'click') impact(ball, 0, 1, .68, .45);
  else if (type === 'pocket') {
    // Leather lip first. The body lands near the end of the visual descent,
    // followed by two much quieter contacts in the return cup.
    impact(rubber, 0, .36, 1.14, .43);
    impact(wood, .033, .17, .8, .49);
    impact(cup, .127, 1, .99, .62);
    impact(ball, .13, .19, .83, .22);
    impact(cup, .188, .34, .92, .48);
    impact(cup, .228, .145, .88, .29);
  } else {
    // A brief burst of applause made of overlapping, irregular noise grains.
    for (let i = 0; i < 88; i++) {
      const t = Math.random() * .68;
      let envelope = (.7 - t) * (.45 + Math.random());
      const decay = Math.exp(-(160 + 100 * Math.random()) / rate);
      const start = Math.round(t * rate);
      let low = 0, body = 0;
      for (let j = 0; j < .033 * rate; j++) {
        low += .39 * (Math.random() * 2 - 1 - low);
        body += .08 * (low - body);
        out[start + j] += (low - body) * envelope * Math.min(1, j * 6500 / rate);
        envelope *= decay;
      }
    }
  }
  let peak = .01;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  for (let i = 0; i < out.length; i++) out[i] /= peak;
  return buf;
}

function silence() {
  // Discard paused sources too. WebKit can otherwise replay the preceding
  // shot's contacts together when the page becomes active again.
  for (const source of voices) {
    try { source.stop(); } catch {}
    source.onended?.();
  }
  last.clear();
}

function watchAudio() {
  if (watching || !globalThis.document) return;
  watching = true;
  const retry = e => {
    if (e.isTrusted && ctx && ctx.state !== 'running') unlock();
  };
  // Some mobile browsers grant playback only on the end of a tap.
  for (const kind of ['touchend','pointerup','click'])
    document.addEventListener(kind, retry, {capture:true, passive:true});
  document.addEventListener('visibilitychange', () => {
    if (hidden()) silence();
  });
  globalThis.addEventListener?.('pagehide', silence);
}

function warmSamples() {
  if (warming === ctx) return;
  const owner = warming = ctx;
  const queue = ['cue','hit','rail','pocket','break','feather','click','win'];
  const schedule = globalThis.requestIdleCallback
    ? fn => globalThis.requestIdleCallback(fn, {timeout:350})
    : fn => setTimeout(fn, 35);
  function next() {
    if (owner !== ctx) return;
    if (disabled || hidden() || owner.state === 'closed') { warming = null; return; }
    const type = queue.shift();
    if (!cache.has(type)) cache.set(type, synth(type));
    if (queue.length) schedule(next);
  }
  schedule(next);
}

export function unlock() {
  if (disabled || hidden()) return;
  try {
    if (!ctx || ctx.state === 'closed') {
      const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!Audio) return;
      try { ctx = new Audio({latencyHint:'interactive'}); }
      catch { ctx = new Audio(); }
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -8;
      limiter.knee.value = 6;
      limiter.ratio.value = 10;
      limiter.attack.value = .002;
      limiter.release.value = .08;
      master = ctx.createGain();
      master.gain.value = disabled ? 0 : .76;
      master.connect(limiter);
      limiter.connect(ctx.destination);
      last.clear();
      voices.clear();
      cache.clear();
      const primer = ctx.createBufferSource();
      primer.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      primer.connect(master);
      primer.start();
      const owner = ctx;
      ctx.onstatechange = () => {
        if (ctx === owner && owner.state !== 'running') silence();
      };
      watchAudio();
    }
    if (ctx.state !== 'running') ctx.resume()?.catch(() => {});
    warmSamples();
  } catch {
    // Keep the game playable when the browser disallows Web Audio.
    ctx = master = null;
  }
}

export function mute(off) {
  disabled = !!off;
  if (!master) return;
  master.gain.setTargetAtTime(disabled ? 0 : .76, ctx.currentTime, .005);
  if (disabled) silence();
}

export function play(type, speed = 1000, x = 500, firstBreak = false) {
  if (disabled || !ctx || ctx.state !== 'running' || hidden() || !Object.hasOwn(sounds,type)) return;
  const now = ctx.currentTime;
  const [, gap, level] = sounds[type];
  const collision = type === 'hit' || type === 'rail';
  if (collision && speed < 26) return;
  if (now - (last.get(type) ?? -1) < gap || voices.size >= (collision ? 4 : 7)) return;
  last.set(type, now);
  const timbre = type === 'hit' && firstBreak && speed > 680 ? 'break'
    : type === 'cue' && speed < 535 ? 'feather' : type;
  if (!cache.has(timbre)) cache.set(timbre, synth(timbre));
  const source = ctx.createBufferSource(), gain = ctx.createGain();
  source.buffer = cache.get(timbre);
  const strength = Math.sqrt(Math.max(0, Math.min(1, (Number(speed) || 0) / 1500)));
  const floor = collision ? .045 : type === 'cue' ? .18 : type === 'pocket' ? .63 : 1;
  gain.gain.value = level * (floor + (1 - floor) * strength);
  const rate = type === 'pocket' ? .86+.25*strength : .93+.11*strength;
  source.playbackRate.value = rate + .036 * (Math.random()-.5);
  source.connect(gain);
  let pan;
  if (Number.isFinite(x) && Math.abs(x-500)>45 && ctx.createStereoPanner) {
    pan = ctx.createStereoPanner();
    pan.pan.value = Math.max(-.43,Math.min(.43,(x-500)*.00086));
    gain.connect(pan);
    pan.connect(master);
  } else gain.connect(master);
  voices.add(source);
  source.onended = () => {
    source.onended = null;
    voices.delete(source);
    source.disconnect();
    gain.disconnect();
    pan?.disconnect();
  };
  source.start();
}
