// Eenvoudige bot: speelt de demo achter het menu en meet de speelbaarheid (scripts/simulate.mjs).
import { COLS, ROWS, orientations, collides, dropY, place, networks, findFlows, applyGravity } from './engine.js';

function evaluate(b, skill) {
  let v = 0;
  const f = findFlows(b);
  if (f) { v += 60 + f.cells.length * 3 + f.blasted.length * 4; for (const c of [...f.cells, ...f.blasted]) b[c.y][c.x] = null; b = applyGravity(b); }
  for (let x = 0; x < COLS; x++) {
    let top = ROWS;
    for (let y = 0; y < ROWS; y++) if (b[y][x]) { top = y; break; }
    v -= ((ROWS - top) ** 2) * 0.35;
    for (let y = top; y < ROWS; y++) if (!b[y][x]) v -= 3;
  }
  if (skill > 0) for (const n of networks(b)) {
    const xs = n.cells.map((c) => c.x);
    if (n.left) v += (Math.max(...xs) + 1) * 2.2 * skill;
    if (n.right) v += (COLS - Math.min(...xs)) * 2.2 * skill;
  }
  return v;
}

export function bestMove(board, piece, skill = 1, noise = () => 0) {
  let best = null;
  for (const o of orientations(piece)) for (let x = 0; x <= COLS - o.w; x++) {
    if (collides(board, o, x, 0)) continue;
    const v = evaluate(place(board, o, x, dropY(board, o, x, 0)), skill) + noise();
    if (!best || v > best.v) best = { v, o, x };
  }
  return best;
}
