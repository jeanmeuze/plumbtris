// Alle geluid wordt live gesynthetiseerd: geen audiobestanden nodig.
let ctx, master, music, noiseBuf, timer, step = 0, nextT = 0;
let level = 1, playing = false;
export let muted = localStorage.getItem('plumbtris.muted') === '1';
const hz = (n) => 440 * 2 ** ((n - 69) / 12);
const SCALE = [0, 3, 5, 7, 10];

export function unlock() {
  if (ctx) { ctx.resume(); return; }
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  master = ctx.createGain(); master.gain.value = muted ? 0 : 0.5;
  const comp = ctx.createDynamicsCompressor();
  master.connect(comp).connect(ctx.destination);
  music = ctx.createGain(); music.gain.value = 0.3; music.connect(master);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
export function toggleMute() {
  muted = !muted;
  localStorage.setItem('plumbtris.muted', muted ? '1' : '0');
  if (ctx) master.gain.setTargetAtTime(muted ? 0 : 0.5, ctx.currentTime, 0.02);
  return muted;
}
function tone(f, { t = 0, dur = 0.12, type = 'sine', vol = 0.3, to, out = master } = {}) {
  if (!ctx) return;
  const at = Math.max(ctx.currentTime, t || 0), o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f, at);
  if (to) o.frequency.exponentialRampToValueAtTime(to, at + dur);
  g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(vol, at + 0.005); g.gain.exponentialRampToValueAtTime(0.0005, at + dur);
  o.connect(g).connect(out); o.start(at); o.stop(at + dur + 0.02);
}
function noise({ dur = 0.3, from = 800, to = 2000, vol = 0.3, q = 1, t = 0 } = {}) {
  if (!ctx) return;
  const at = ctx.currentTime + t, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf; s.loop = true; f.type = 'bandpass'; f.Q.value = q;
  f.frequency.setValueAtTime(from, at); f.frequency.exponentialRampToValueAtTime(to, at + dur);
  g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.001, at + dur);
  s.connect(f).connect(g).connect(master); s.start(at); s.stop(at + dur);
}
export function play(e) {
  if (!ctx) return;
  const now = ctx.currentTime;
  switch (e.type) {
    case 'move': tone(420, { dur: 0.04, type: 'triangle', vol: 0.1 }); break;
    case 'rotate': tone(520, { dur: 0.07, type: 'triangle', vol: 0.16, to: 760 }); break;
    case 'mirror': tone(760, { dur: 0.09, type: 'triangle', vol: 0.16, to: 480 }); break;
    case 'hold': tone(330, { dur: 0.12, vol: 0.2, to: 660 }); break;
    case 'lock': tone(150, { dur: 0.12, vol: 0.5, to: 55 }); tone(1700, { dur: 0.05, type: 'triangle', vol: 0.08 }); break;
    case 'gravity': break;
    case 'thud': tone(95, { dur: 0.14, vol: 0.45, to: 40 }); break;
    case 'flow': {
      noise({ dur: 0.75, from: 500, to: 3200, vol: 0.32, q: 0.8 });
      const root = 60 + Math.min(e.combo - 1, 9) * 2;
      [0, 4, 7, 12, 16].forEach((n, i) => tone(hz(root + n), { t: now + i * 0.065, dur: 0.38, type: 'triangle', vol: 0.24 }));
      break;
    }
    case 'flush': noise({ dur: 1.3, from: 2600, to: 160, vol: 0.6, q: 1.6 }); tone(300, { dur: 1.2, vol: 0.25, to: 45 }); break;
    case 'bomb': noise({ dur: 0.5, from: 900, to: 60, vol: 0.9, q: 0.5 }); tone(120, { dur: 0.45, vol: 0.7, to: 30 }); break;
    case 'level': [72, 76, 79, 84].forEach((n, i) => tone(hz(n), { t: now + 0.15 + i * 0.09, dur: 0.3, type: 'square', vol: 0.09 })); break;
    case 'flushReady': [79, 84].forEach((n, i) => tone(hz(n), { t: now + 0.3 + i * 0.1, dur: 0.3, vol: 0.2 })); break;
    case 'over': [60, 56, 53, 48].forEach((n, i) => tone(hz(n), { t: now + i * 0.17, dur: 0.5, type: 'sawtooth', vol: 0.13 })); break;
  }
}
export function setMusic(on, lvl = level) {
  level = lvl;
  if (on === playing) return;
  playing = on;
  clearInterval(timer);
  if (!on || !ctx) { playing = false; return; }
  nextT = ctx.currentTime + 0.1; step = 0;
  timer = setInterval(() => {
    const sixteenth = 60 / (96 + Math.min(level, 20) * 3) / 4;
    while (nextT < ctx.currentTime + 0.15) {
      const bar = Math.floor(step / 16) % 8, s = step % 16, root = [45, 45, 41, 43, 45, 48, 41, 40][bar];
      if (s % 4 === 0 || s === 6 || s === 14) tone(hz(root - (s % 8 === 6 ? -12 : 0)), { t: nextT, dur: 0.2, type: 'triangle', vol: 0.55, out: music });
      if (s % 2 === 0) {
        const k = (s / 2 * 3 + bar * 2) % 10;
        tone(hz(69 + SCALE[k % 5] + (k > 4 ? 12 : 0)), { t: nextT, dur: 0.16, vol: s % 8 ? 0.13 : 0.22, out: music }); // druppelmelodie
      }
      if (s % 8 === 4) tone(1900, { t: nextT, dur: 0.03, type: 'square', vol: 0.05, out: music });
      nextT += sixteenth; step++;
    }
  }, 40);
}
