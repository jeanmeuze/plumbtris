import { Game, COLS, FLUSH_COST, COMBO_WINDOW, CELLS_PER_LEVEL, DIRS, ROWS, FEATURES } from './engine.js';
import { View, COLORS } from './render.js';
import { bestMove } from './bot.js';
import * as audio from './audio.js';

const $ = (id) => document.getElementById(id);
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(`plumbtris.${k}`)) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(`plumbtris.${k}`, JSON.stringify(v)); } catch { /* privémodus */ } },
};
const TITLES = ['Leerjongen', 'Gezel', 'Loodgieter', 'Vakman', 'Lekkenjager', 'Meester', 'Drukmeester', 'Waterbaas', 'Buizenfluisteraar', 'Poseidon'];
const title = (lvl) => TITLES[Math.min(TITLES.length - 1, Math.floor((lvl - 1) / 2))];
const fmt = (n) => n.toLocaleString('nl-BE');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const view = new View($('stage'));
let demo = true, demoPlan = null, demoWait = 0, session = null, best = store.get('best', 0);

const game = new Game({ onEvent });
function onEvent(e) {
  view.handle(e, game);
  if (demo) return;
  audio.play(e);
  if (e.type === 'flow') {
    const word = e.flows > 1 ? 'Dubbele stroom!' : e.chain > 1 ? 'Kettingreactie!' : e.size >= 24 ? 'Stortvloed!' : e.size >= 16 ? 'Wat een stroom!' : e.combo > 1 ? `Reeks ×${e.combo}` : 'Het stroomt!';
    popup(e, `+${fmt(e.gained)}`, word, e.combo > 1 ? 'var(--gold)' : 'var(--cold)');
    navigator.vibrate?.(e.size > 15 ? [20, 30, 50] : 25);
  } else if (e.type === 'flush') popup(e, `+${fmt(e.gained)}`, 'Doorgespoeld!', 'var(--cold)');
  else if (e.type === 'bomb' && e.gained) popup(e, `+${fmt(e.gained)}`, 'Boem!', 'var(--hot)');
  else if (e.type === 'level') popup(null, `Level ${e.level}`, title(e.level), 'var(--gold)');
  else if (e.type === 'over') setTimeout(gameOver, 650);
  drawPieces();
}

function popup(e, big, small, color) {
  let pos = view.toScreen((COLS - 1) / 2, 5);
  if (e?.cells?.length) {
    const avg = (k) => e.cells.reduce((s, c) => s + c[k], 0) / e.cells.length;
    pos = view.toScreen((COLS - 1) / 2, avg('y'));
  }
  const el = document.createElement('div');
  el.className = 'pop';
  el.style.cssText = `left:${pos.x}px;top:${pos.y}px;--c:${color}`;
  el.innerHTML = `${big}<small>${small}</small>`;
  $('popups').append(el);
  setTimeout(() => el.remove(), 1300);
}

// ── HUD ──────────────────────────────────────────────────────────────
function pieceSvg(p, u) {
  if (!p) return '';
  const w = p.w * u, h = p.h * u;
  const parts = p.cells.map((c) => {
    const x = c.x * u, y = c.y * u, m = u / 2;
    const col = c.kind === 'wild' ? '#ffce4a' : c.kind === 'bomb' ? '#ff4b3e' : COLORS[c.color];
    const lines = DIRS.filter((d) => c.mask & d.bit).map((d) => `M${x + m} ${y + m}l${d.dx * m} ${d.dy * m}`).join('');
    return `${c.kind === 'bomb' ? `<circle cx="${x + m}" cy="${y + m}" r="${u * 0.32}" fill="${col}"/>` : `<path d="${lines}" stroke="${col}" stroke-width="${u * 0.42}" fill="none"/><circle cx="${x + m}" cy="${y + m}" r="${u * 0.27}" fill="${col}"/>`}`;
  });
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">${parts.join('')}</svg>`;
}
const compact = () => matchMedia('(max-width:820px), (max-aspect-ratio:1/1), (pointer:coarse)').matches; // zelfde voorwaarde als in style.css
function drawPieces() {
  const small = compact(), fit = (p, max, u) => Math.min(u, max / p.h, (small ? 46 : 130) / p.w);
  $('next').innerHTML = game.queue.map((p, i) => pieceSvg(p, small ? fit(p, 44, 15) : fit(p, 100, i ? 19 : 27))).join('');
  $('hold').innerHTML = game.hold ? pieceSvg(game.hold, small ? fit(game.hold, 44, 15) : fit(game.hold, 90, 24)) : '';
}
let shown = 0;
const cache = {};
function set(id, prop, val) {
  if (cache[id + prop] === val) return;
  cache[id + prop] = val;
  if (prop === 'text') $(id).textContent = val; else if (prop === 'x') $(id).style.transform = `scaleX(${val})`; else $(id).classList.toggle(prop, val);
}
function hud(dt) {
  shown += (game.score - shown) * Math.min(1, dt * 12);
  if (game.score - shown < 1) shown = game.score;
  set('score', 'text', fmt(Math.round(shown)));
  set('best', 'text', game.score > best && best ? 'Nieuw record!' : `Record ${fmt(best)}`);
  set('level', 'text', String(game.level));
  set('rank', 'text', title(game.level));
  set('levelbar', 'x', (game.cleared % CELLS_PER_LEVEL) / CELLS_PER_LEVEL);
  set('holdbox', 'used', game.holdUsed);
  const f = game.flush / FLUSH_COST, ready = f >= 1;
  set('flushbar', 'x', f);
  set('flushtxt', 'text', ready ? 'Klaar! Wist 4 rijen' : `Nog ${FLUSH_COST - game.flush} buizen`);
  set('flushbox', 'ready', ready); set('flushtouch', 'ready', ready);
  $('flushtouch').style.setProperty('--f', `${f * 100}%`);
  set('combobox', 'off', game.combo < 1);
  set('combo', 'text', `×${1 + Math.max(0, game.combo) * 0.5}`.replace('.', ','));
  const pips = Array.from({ length: COMBO_WINDOW }, (_, i) => `<i class="${i < game.comboLeft ? 'on' : ''}"></i>`).join('');
  if (cache.pips !== pips) $('combopips').innerHTML = cache.pips = pips;
}

// ── Highscores ───────────────────────────────────────────────────────
async function api(path, body) {
  const r = await fetch(`/api/${path}`, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), signal: AbortSignal.timeout(9000) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'Scorebord niet bereikbaar');
  return data;
}
let top = null;
function boardHtml() {
  if (top === null) return '<h3>Topscores</h3><p>Laden…</p>';
  if (top === false) return '<h3>Topscores</h3><p>Het scorebord is nu niet bereikbaar. Je eigen record blijft op dit toestel bewaard.</p>';
  if (!top.length) return '<h3>Topscores</h3><p>Nog geen scores. De eerste plaats is vrij!</p>';
  return `<h3>Topscores</h3><div class="rows"><table>${top.slice(0, 20).map((s, i) => `<tr class="${s.me ? 'me' : ''}"><td>${i + 1}</td><td>${esc(s.name)} <span class="lv">level ${s.level}</span></td><td>${fmt(s.score)}</td></tr>`).join('')}</table></div>`;
}
const paintBoard = () => { const el = $('scores'); if (el) el.innerHTML = boardHtml(); };
const loadBoard = () => api('scores').then((d) => { top = d.scores; }, () => { top = false; }).then(paintBoard);

// ── Schermen ─────────────────────────────────────────────────────────
let shownAt = 0;
function show(html, one) {
  shownAt = performance.now();
  $('card').className = one ? 'one' : '';
  $('card').innerHTML = html;
  $('overlay').classList.add('show');
}
const hide = () => { $('overlay').classList.remove('show'); document.activeElement?.blur(); };

const player = () => store.get('name', '');
const cleanName = (v) => v.replace(/[^\p{L}\p{N} ._\-!?]/gu, '').trim().slice(0, 14);

/** Eerste bezoek, of naam wijzigen. */
function askName() {
  show(`<div><h1><span class="c">Plumb</span><span class="h">Tris</span></h1>
    <p class="lead">${player() ? 'Onder welke naam wil je spelen?' : 'Welkom! Hoe heet je?'}</p>
    <form id="f"><input id="name" maxlength="14" placeholder="Naam of bijnaam" autocomplete="off" aria-label="Naam of bijnaam" value="${esc(player())}"></form>
    <p class="note" id="note">Je naam en scores komen op het openbare scorebord. Een bijnaam mag.</p>
    <button class="cta" id="go">Verder</button></div>`, true);
  $('name').focus();
  $('f').onsubmit = (ev) => { ev.preventDefault(); $('go').click(); };
  $('go').onclick = () => {
    const name = cleanName($('name').value);
    if (!name) { $('note').textContent = 'Vul een naam in met minstens één letter of cijfer.'; $('name').focus(); return; }
    store.set('name', name);
    menu();
  };
}

function menu() {
  demo = true; demoPlan = null;
  document.body.classList.add('menu');
  audio.setMusic(false);
  game.start();
  if (!player()) { askName(); return; }
  show(`<div><h1><span class="c">Plumb</span><span class="h">Tris</span></h1>
    <p class="lead">Leg buizen van de koude naar de warme wand. Zodra ze verbonden zijn, spoelt het water alles weg.</p>
    <button class="cta" id="go">Spelen</button>
    <p class="who">Je speelt als <b>${esc(player())}</b> <button id="rename">Wijzig</button></p>
    <ul class="tips">
      <li><b>Elk blok is uniek.</b> ${FEATURES.mirror ? 'Draai het, spiegel het' : 'Draai het'} of bewaar het voor later.</li>
      <li><b>Lekken helpen.</b> Een open buis tegen een ander blok spuit dat blok mee weg.</li>
      <li><b>Goud</b> past overal op. <b>Rood</b> ontploft.</li>
    </ul>
    <p class="keys"><kbd>←</kbd> <kbd>→</kbd> schuiven &nbsp; <kbd>↑</kbd> <kbd>Z</kbd> draaien &nbsp; ${FEATURES.mirror ? '<kbd>M</kbd> spiegelen &nbsp; ' : ''}<kbd>↓</kbd> sneller<br><kbd>Spatie</kbd> laten vallen &nbsp; <kbd>C</kbd> bewaren &nbsp; ${FEATURES.flush ? '<kbd>F</kbd> doorspoelen &nbsp; ' : ''}<kbd>P</kbd> pauze</p>
    <p class="keys thumbs">Speel met je twee duimen op de knoppen onderaan. Houd links of rechts ingedrukt om door te schuiven. Tik op Bewaard om een blok te bewaren. Vegen over het speelveld kan ook.</p></div>
    <div class="board" id="scores">${boardHtml()}</div>`);
  $('go').onclick = play;
  $('rename').onclick = askName;
  loadBoard();
}

function play() {
  audio.unlock();
  demo = false; shown = 0; session = null;
  document.body.classList.remove('menu');
  $('popups').innerHTML = '';
  hide();
  game.start();
  drawPieces();
  audio.setMusic(false); audio.setMusic(true, 1);
  session = api('game', {}).then((d) => d.id, () => null);
}

function pause(on = !game.paused) {
  if (demo || ['idle', 'over'].includes(game.phase) || on === game.paused) return;
  game.paused = on; game.soft = false; held.clear();
  audio.setMusic(!on);
  if (!on) { hide(); return; }
  show(`<div><h2>Even pauze</h2><p class="facts">${fmt(game.score)} punten, level ${game.level}</p>
    <button class="cta" id="go">Verder spelen</button><button class="ghostbtn" id="quit">Stoppen en naar het menu</button></div>
    <div class="board" id="scores">${boardHtml()}</div>`);
  loadBoard();
  $('go').onclick = () => pause(false);
  $('quit').onclick = menu;
}

function gameOver() {
  if (demo || game.phase !== 'over') return;
  audio.setMusic(false);
  const { score, level, flowsMade, bestCombo, biggest, cleared } = game;
  const record = score > best;
  if (record) store.set('best', (best = score));
  show(`<div><h2>${record ? 'Nieuw record!' : 'Verstopt!'}</h2>
    <div class="final">${fmt(score)}</div>
    <p class="facts">${title(level)}, level ${level}. ${flowsMade} keer doorstroming, langste reeks ${bestCombo}, grootste netwerk ${biggest} buizen.</p>
    <p class="note" id="note"></p>
    <button class="cta" id="go">Nog een keer</button><button class="ghostbtn" id="quit">Menu</button></div>
    <div class="board" id="scores">${boardHtml()}</div>`);
  $('go').onclick = play;
  $('quit').onclick = menu;
  if (!score) { loadBoard(); return; }
  const mine = session, note = $('note');
  const save = async () => {
    note.textContent = 'Score bewaren…';
    try {
      const id = await mine;
      if (!id) throw new Error('het scorebord was niet bereikbaar toen dit spel begon');
      const d = await api('scores', { id, name: player(), score, level, flows: flowsMade, combo: bestCombo, biggest, cleared });
      top = d.scores;
      note.textContent = `Bewaard als ${player()}. Je staat op plaats ${d.rank}.`;
      if (note.isConnected) paintBoard();
    } catch (err) {
      note.textContent = `Niet bewaard: ${err.message}. `;
      if (await mine) {
        const b = document.createElement('button');
        b.textContent = 'Opnieuw proberen'; b.onclick = save;
        note.append(b);
      }
      if (note.isConnected) loadBoard();
    }
  };
  save();
}

// ── Besturing ────────────────────────────────────────────────────────
const actions = {
  cw: () => game.rotate(1), ccw: () => game.rotate(-1), mirror: () => game.mirror(),
  hold: () => game.holdPiece(), drop: () => game.hardDrop(), flush: () => game.useFlush(),
};
const enabled = (a) => FEATURES[a] !== false;
const act = (a) => { if (!demo && enabled(a)) actions[a](); };
const KEYS = { ArrowUp: 'cw', KeyX: 'cw', KeyW: 'cw', KeyZ: 'ccw', KeyM: 'mirror', KeyC: 'hold', ShiftLeft: 'hold', ShiftRight: 'hold', Space: 'drop', KeyF: 'flush' };
const LETTERS = { z: 'ccw', x: 'cw', w: 'cw', m: 'mirror', c: 'hold', f: 'flush' }; // letter telt, niet de positie (azerty)
const DAS = 0.15, ARR = 0.036;
const held = new Map();

addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.ctrlKey || e.metaKey || e.altKey) return;
  const letter = e.key.length === 1 ? e.key.toLowerCase() : '';
  if ($('overlay').classList.contains('show')) {
    if (e.target.tagName === 'BUTTON' || e.repeat) return;
    // Na game over enkel Enter, en niet meteen: anders herstart je per ongeluk
    const over = !demo && game.phase === 'over';
    if (e.key === 'Enter' ? !over || performance.now() - shownAt > 900 : e.key === ' ' && !over) { e.preventDefault(); $('go')?.click(); }
    else if (game.paused && (letter === 'p' || e.key === 'Escape')) pause(false);
    return;
  }
  if (letter === 'p' || e.key === 'Escape') { pause(); return; }
  const dir = e.code === 'ArrowLeft' ? -1 : e.code === 'ArrowRight' ? 1 : 0;
  if (dir) {
    e.preventDefault();
    if (!e.repeat) { held.delete(dir); held.set(dir, 0); game.move(dir); }
  } else if (e.code === 'ArrowDown') { e.preventDefault(); game.soft = true; }
  else {
    const a = letter.trim() ? LETTERS[letter] : KEYS[e.code];
    if (a) { e.preventDefault(); if (!e.repeat) act(a); }
  }
});
addEventListener('keyup', (e) => {
  if (e.code === 'ArrowLeft') held.delete(-1);
  if (e.code === 'ArrowRight') held.delete(1);
  if (e.code === 'ArrowDown') game.soft = false;
});
function autoRepeat(dt) {
  const last = [...held.keys()].pop();
  if (!last) return;
  let t = held.get(last) + dt;
  while (t > DAS) { t -= ARR; if (!game.move(last)) { t = DAS; break; } }
  held.set(last, t);
}

document.querySelectorAll('[data-act]').forEach((b) => { b.hidden = !enabled(b.dataset.act); });
document.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('pointerdown', (e) => { e.preventDefault(); act(b.dataset.act); }));
// Links en rechts: tik is één vakje, ingedrukt houden schuift door
document.querySelectorAll('[data-dir]').forEach((b) => {
  const dir = +b.dataset.dir, stop = () => held.delete(dir);
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); if (demo) return; held.delete(dir); held.set(dir, 0); game.move(dir); });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(type, stop);
});
$('pause').onclick = (e) => { e.currentTarget.blur(); pause(); };
const paintMute = () => { $('mute').textContent = audio.muted ? '🔇' : '🔊'; };
$('mute').onclick = (e) => { e.currentTarget.blur(); audio.unlock(); audio.toggleMute(); paintMute(); };
paintMute();

// Vegen: schuiven, tikken = draaien, omlaag = sneller, snelle veeg omlaag = laten vallen, omhoog = bewaren
let g = null;
$('stage').addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') g = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: performance.now(), moved: false }; });
addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse') { view.pointer = { x: (e.clientX / innerWidth) * 2 - 1, y: (e.clientY / innerHeight) * 2 - 1 }; return; }
  if (!g || e.pointerId !== g.id || demo) return;
  const step = Math.max(20, view.unit * 0.85), dx = e.clientX - g.x;
  if (Math.abs(dx) >= step && Math.abs(e.clientX - g.x0) > Math.abs(e.clientY - g.y0) * 0.8) {
    const n = Math.trunc(dx / step);
    for (let i = 0; i < Math.abs(n); i++) game.move(Math.sign(n));
    g.x += n * step; g.moved = true;
  }
  if (e.clientY - g.y0 > 45 && performance.now() - g.t > 220) { game.soft = true; g.moved = true; }
});
const endTouch = (e) => {
  if (!g || e.pointerId !== g.id) return;
  const dx = e.clientX - g.x0, dy = e.clientY - g.y0, ms = performance.now() - g.t, wasSoft = game.soft;
  game.soft = false;
  if (e.type === 'pointerup' && !demo) {
    if (!wasSoft && ms < 260 && dy > 55 && dy > Math.abs(dx) * 1.4) act('drop');
    else if (ms < 350 && dy < -55 && -dy > Math.abs(dx) * 1.4) act('hold');
    else if (!g.moved && Math.hypot(dx, dy) < 16) act(e.clientX < innerWidth * 0.3 ? 'ccw' : 'cw');
  }
  g = null;
};
addEventListener('pointerup', endTouch);
addEventListener('pointercancel', endTouch);
addEventListener('contextmenu', (e) => { if (e.target.id === 'stage' || e.target.closest?.('.touch')) e.preventDefault(); });
addEventListener('blur', () => { held.clear(); pause(true); });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(true); });

// ── Lus ──────────────────────────────────────────────────────────────
function layout() {
  const small = compact();
  const { half } = view.resize(small ? { top: 90, bottom: innerWidth > innerHeight ? 8 : document.querySelector('.touch').offsetHeight + 6, side: 0 } : { top: 6, bottom: 6, side: 200 });
  document.documentElement.style.setProperty('--half', `${half}px`);
  drawPieces();
}
addEventListener('resize', layout);

function runDemo(dt) {
  if (game.phase === 'over') { game.start(); demoPlan = null; return; }
  if (game.phase !== 'play') return;
  if ((demoWait -= dt) > 0) return;
  demoWait = 0.12;
  if (demoPlan?.id !== game.piece.id) { demoPlan = { ...bestMove(game.board, game.piece), id: game.piece.id }; demoWait = 0.35; return; }
  if (demoPlan.o && game.piece !== demoPlan.o) {
    const x = Math.min(game.px, COLS - demoPlan.o.w);
    if (game.py + demoPlan.o.h < ROWS && !demoPlan.turned) { demoPlan.turned = true; game.transform(demoPlan.o, 'rotate', { dir: 1 }); if (game.piece !== demoPlan.o) game.px = x; return; }
  }
  if (game.piece === demoPlan.o && game.px !== demoPlan.x && game.move(Math.sign(demoPlan.x - game.px))) return;
  game.hardDrop();
}

let last = performance.now();
function frame(now) {
  const raw = (now - last) / 1000, dt = Math.min(raw, 0.05);
  last = now;
  if (demo) runDemo(dt); else if (!game.paused) autoRepeat(dt);
  if (demo) game.level = 1;
  game.update(dt * 1000);
  if (view.render(game, dt) && !demo) audio.play({ type: 'thud' });
  if (!demo) { hud(dt); if (game.phase !== 'over' && !game.paused) audio.setMusic(true, game.level); }
  requestAnimationFrame(frame);
}
layout();
menu();
requestAnimationFrame(frame);
if (import.meta.env.DEV) Object.assign(window, { game, view });
