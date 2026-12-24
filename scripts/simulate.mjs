// Laat een bot het spel spelen om de speelbaarheid te meten: node scripts/simulate.mjs [aantal]
import { Game } from '../src/engine.js';
import { bestMove } from '../src/bot.js';

const games = +(process.argv[2] || 40), CAP = 600;
function rngFrom(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

for (const [label, skill, noise] of [['stapelaar (let niet op buizen)', 0, 6], ['beginner', 0.6, 14], ['gemiddeld', 1, 5], ['goed', 1, 0]]) {
  const res = [];
  for (let s = 0; s < games; s++) {
    const g = new Game({ rng: rngFrom(s + 1) }), nr = rngFrom(s + 999);
    let gaps = 0, maxGap = 0, before = 0, gapSum = [], maxDraw = 0;
    g.start();
    while (g.phase !== 'over' && g.pieces < CAP) {
      if (g.phase === 'play') {
        const best = bestMove(g.board, g.piece, skill, () => (nr() - 0.5) * noise * 2);
        if (best) { g.piece = best.o; g.px = best.x; g.py = 0; }
        const t = performance.now(); g.hardDrop(); maxDraw = Math.max(maxDraw, performance.now() - t);
        gaps++;
        if (g.flowsMade > before) { gapSum.push(gaps); gaps = 0; before = g.flowsMade; }
        maxGap = Math.max(maxGap, gaps);
      } else g.update(50);
    }
    res.push({ pieces: g.pieces, flows: g.flowsMade, score: g.score, level: g.level, combo: g.bestCombo, big: g.biggest, maxDraw });
  }
  const med = (k) => res.map((r) => r[k]).sort((a, b) => a - b)[res.length >> 1];
  const sum = (k) => res.reduce((a, r) => a + r[k], 0);
  console.log(label.padEnd(32), `blokken ${med('pieces')}`, `| blokken per doorstroming ${(sum('pieces') / Math.max(1, sum('flows'))).toFixed(1)}`, `| level ${med('level')} | score ${med('score')} | reeks ${med('combo')} | grootste ${med('big')} | traagste zet ${Math.max(...res.map((r) => r.maxDraw)).toFixed(1)}ms`);
}
