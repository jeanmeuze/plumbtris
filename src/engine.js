// Pure spellogica: geen DOM, geen three.js. Rij 0 is bovenaan.
export const COLS = 8;
export const ROWS = 18;
export const HIDDEN = 2; // onzichtbare startrijen, zonder kranen aan de wand

// Openingen als bitmasker
export const N = 1, E = 2, S = 4, W = 8;
export const DIRS = [
  { bit: N, opp: S, dx: 0, dy: -1 },
  { bit: E, opp: W, dx: 1, dy: 0 },
  { bit: S, opp: N, dx: 0, dy: 1 },
  { bit: W, opp: E, dx: -1, dy: 0 },
];
export const PALETTE_SIZE = 8;
export const FLUSH_COST = 45;
/** Voorlopig verborgen spelonderdelen: zet op true om knop, toets en uitleg terug te halen. */
export const FEATURES = { mirror: false, flush: false };
const LOCK_DELAY = 480;
const MAX_LOCK_RESETS = 14;
export const COMBO_WINDOW = 6; // zoveel blokken heb je om je reeks te verlengen

const rotMask = (m) => ((m << 1) & 15) | (m >> 3);
const mirMask = (m) => (m & (N | S)) | (m & E ? W : 0) | (m & W ? E : 0);

export function rotate(piece, times = 1) {
  let { cells, w, h } = piece;
  for (let i = 0; i < ((times % 4) + 4) % 4; i++) {
    const hh = h;
    cells = cells.map((c) => ({ ...c, x: hh - 1 - c.y, y: c.x, mask: rotMask(c.mask) }));
    [w, h] = [h, w];
  }
  return { ...piece, cells, w, h };
}
export function mirror(piece) {
  return { ...piece, cells: piece.cells.map((c) => ({ ...c, x: piece.w - 1 - c.x, mask: mirMask(c.mask) })) };
}

let nextId = 1;

function weighted(rng, table) {
  let r = rng() * table.reduce((s, [, w]) => s + w, 0);
  for (const [v, w] of table) if ((r -= w) <= 0) return v;
  return table[0][0];
}

/** Bouwt een volledig willekeurig blok: willekeurige vorm én willekeurige openingen. */
export function generatePiece(rng, level = 1) {
  const size = weighted(rng, [[1, 6], [2, 26], [3, 38], [4, 24 + Math.min(level, 10)], [5, Math.min(level - 1, 8)]]);
  const cells = [{ x: 0, y: 0, mask: 0 }];
  const at = (x, y) => cells.find((c) => c.x === x && c.y === y);
  while (cells.length < size) {
    const from = cells[Math.floor(rng() * cells.length)];
    const d = DIRS[Math.floor(rng() * 4)];
    const x = from.x + d.dx, y = from.y + d.dy;
    if (at(x, y)) continue;
    const xs = [...cells.map((c) => c.x), x], ys = [...cells.map((c) => c.y), y];
    if (Math.max(...xs) - Math.min(...xs) > 3 || Math.max(...ys) - Math.min(...ys) > 3) continue;
    from.mask |= d.bit;
    cells.push({ x, y, mask: d.opp });
  }
  // Soms een extra lus binnen het blok
  for (const c of cells) for (const d of DIRS) {
    const o = at(c.x + d.dx, c.y + d.dy);
    if (o && !(c.mask & d.bit) && rng() < 0.3) { c.mask |= d.bit; o.mask |= d.opp; }
  }
  const outside = (c) => DIRS.filter((d) => !at(c.x + d.dx, c.y + d.dy) && !(c.mask & d.bit));
  const openness = Math.max(0.2, 0.42 - level * 0.015); // hogere levels: minder openingen
  const bits = (m) => DIRS.filter((d) => m & d.bit).length;
  for (const c of cells) {
    // Nooit doodlopend: elke cel heeft minstens twee openingen
    while (bits(c.mask) < 2) {
      const free = outside(c);
      const straight = free.find((d) => c.mask & d.opp);
      c.mask |= (straight && rng() < 0.55 ? straight : free[Math.floor(rng() * free.length)]).bit;
    }
    for (const d of outside(c)) if (rng() < openness) c.mask |= d.bit;
  }
  return finish(cells, 'pipe', Math.floor(rng() * PALETTE_SIZE));
}

function finish(cells, kind, color) {
  const mx = Math.min(...cells.map((c) => c.x)), my = Math.min(...cells.map((c) => c.y));
  const out = cells.map((c) => ({ id: nextId++, x: c.x - mx, y: c.y - my, mask: c.mask, color, kind }));
  return { id: nextId++, kind, color, cells: out, w: Math.max(...out.map((c) => c.x)) + 1, h: Math.max(...out.map((c) => c.y)) + 1 };
}
export const wildPiece = () => finish([{ x: 0, y: 0, mask: 15 }], 'wild', 0);
export const bombPiece = () => finish([{ x: 0, y: 0, mask: 0 }], 'bomb', 0);

export const emptyBoard = () => Array.from({ length: ROWS }, () => Array(COLS).fill(null));

export function collides(board, piece, px, py) {
  for (const c of piece.cells) {
    const x = px + c.x, y = py + c.y;
    if (x < 0 || x >= COLS || y >= ROWS) return true;
    if (y >= 0 && board[y][x]) return true;
  }
  return false;
}
export function dropY(board, piece, px, py) {
  while (!collides(board, piece, px, py + 1)) py++;
  return py;
}

/** Groepen van aan elkaar gekoppelde buizen, met of ze de linker-/rechterwand raken. */
export function networks(board) {
  const seen = new Uint8Array(ROWS * COLS);
  const nets = [];
  for (let y0 = 0; y0 < ROWS; y0++) for (let x0 = 0; x0 < COLS; x0++) {
    if (!board[y0][x0] || seen[y0 * COLS + x0]) continue;
    const net = { cells: [], left: false, right: false };
    const q = [[x0, y0]];
    seen[y0 * COLS + x0] = 1;
    for (let i = 0; i < q.length; i++) {
      const [x, y] = q[i];
      const cell = board[y][x];
      net.cells.push({ x, y, cell });
      if (y >= HIDDEN) {
        if (x === 0 && cell.mask & W) net.left = true;
        if (x === COLS - 1 && cell.mask & E) net.right = true;
      }
      for (const d of DIRS) {
        if (!(cell.mask & d.bit)) continue;
        const nx = x + d.dx, ny = y + d.dy;
        if (nx < 0 || nx >= COLS || ny < 0 || ny >= ROWS || seen[ny * COLS + nx]) continue;
        const o = board[ny][nx];
        if (o && o.mask & d.opp) { seen[ny * COLS + nx] = 1; q.push([nx, ny]); }
      }
    }
    nets.push(net);
  }
  return nets;
}

/** Zet een blok op een kopie van het bord; de joker maakt openingen in al zijn buren. */
export function place(board, piece, px, py) {
  const b = board.map((r) => r.slice());
  for (const c of piece.cells) {
    if (py + c.y < 0) continue;
    b[py + c.y][px + c.x] = { id: c.id, mask: c.mask, color: c.color, kind: c.kind };
  }
  if (piece.kind === 'wild') {
    for (const d of DIRS) {
      const o = b[py + d.dy]?.[px + d.dx];
      if (o) b[py + d.dy][px + d.dx] = { ...o, mask: o.mask | d.opp };
    }
  }
  return b;
}

/** Volledige verbindingen + de buren die door lekken worden weggespoten. */
export function findFlows(board) {
  const flows = networks(board).filter((n) => n.left && n.right);
  if (!flows.length) return null;
  const inNet = new Set();
  for (const f of flows) for (const c of f.cells) inNet.add(c.y * COLS + c.x);
  const blasted = new Map();
  for (const f of flows) {
    // Afstand vanaf de linkerwand, voor de watergolf
    const dist = new Map();
    const q = f.cells.filter((c) => c.x === 0 && c.cell.mask & W && c.y >= HIDDEN);
    q.forEach((c) => dist.set(c.y * COLS + c.x, 0));
    for (let i = 0; i < q.length; i++) {
      const { x, y } = q[i], cell = board[y][x], dd = dist.get(y * COLS + x);
      for (const d of DIRS) {
        const nx = x + d.dx, ny = y + d.dy;
        if (!(cell.mask & d.bit) || nx < 0 || nx >= COLS || ny < 0 || ny >= ROWS) continue;
        const o = board[ny][nx], k = ny * COLS + nx;
        if (!o) continue;
        if (o.mask & d.opp) {
          if (!dist.has(k)) { dist.set(k, dd + 1); q.push({ x: nx, y: ny }); }
        } else if (!inNet.has(k) && !blasted.has(k)) blasted.set(k, { x: nx, y: ny, cell: o, dist: dd + 1 });
      }
    }
    for (const c of f.cells) c.dist = dist.get(c.y * COLS + c.x) ?? 0;
  }
  return { flows, cells: flows.flatMap((f) => f.cells), blasted: [...blasted.values()] };
}

/** Gekoppelde buizen vallen als één geheel; in elkaar hakende groepen vallen samen. */
export function applyGravity(board) {
  let b = board.map((r) => r.slice());
  for (;;) {
    const nets = networks(b);
    const owner = new Map();
    nets.forEach((n, i) => n.cells.forEach((c) => owner.set(c.y * COLS + c.x, i)));
    const held = new Set();
    let changed = true;
    while (changed) {
      changed = false;
      nets.forEach((n, i) => {
        if (held.has(i)) return;
        if (n.cells.some((c) => c.y === ROWS - 1 || (b[c.y + 1][c.x] && held.has(owner.get((c.y + 1) * COLS + c.x))))) {
          held.add(i); changed = true;
        }
      });
    }
    if (held.size === nets.length) return b;
    const nb = emptyBoard();
    nets.forEach((n, i) => n.cells.forEach((c) => { nb[c.y + (held.has(i) ? 0 : 1)][c.x] = c.cell; }));
    b = nb;
  }
}

export function orientations(piece) {
  if (piece.kind !== 'pipe') return [piece];
  const out = [], seen = new Set();
  for (const p of FEATURES.mirror ? [piece, mirror(piece)] : [piece]) for (let r = 0; r < 4; r++) {
    const o = rotate(p, r);
    const key = o.cells.map((c) => `${c.x},${c.y},${c.mask}`).sort().join('|');
    if (!seen.has(key)) { seen.add(key); out.push(o); }
  }
  return out;
}

function canFinish(board, piece) {
  for (const o of orientations(piece)) for (let x = 0; x <= COLS - o.w; x++) {
    if (collides(board, o, x, 0)) continue;
    const b = place(board, o, x, dropY(board, o, x, 0));
    if (networks(b).some((n) => n.left && n.right)) return true;
  }
  return false;
}
export function stackHeight(board) {
  const top = board.findIndex((r) => r.some(Boolean));
  return top < 0 ? 0 : ROWS - top;
}

export const CELLS_PER_LEVEL = 40;
export const levelFor = (cells) => 1 + Math.floor(cells / CELLS_PER_LEVEL);
export const fallInterval = (level) => Math.max(75, 850 * Math.pow(0.88, level - 1));

export class Game {
  constructor({ rng = Math.random, onEvent = () => {} } = {}) {
    this.rng = rng;
    this.emit = (type, data = {}) => onEvent({ type, ...data });
    this.reset();
  }

  reset() {
    Object.assign(this, {
      board: emptyBoard(), queue: [], hold: null, holdUsed: false, piece: null, px: 0, py: 0,
      phase: 'idle', paused: false, timer: 0, fallAcc: 0, lockAcc: 0, lockResets: 0, soft: false,
      score: 0, level: 1, cleared: 0, pieces: 0, flowsMade: 0, combo: 0, comboLeft: 0, bestCombo: 0, biggest: 0,
      flush: 0, chain: 0, returning: null, pending: null, sinceSpecial: 0, drought: 0, time: 0,
    });
  }

  start() {
    this.reset();
    while (this.queue.length < 3) this.queue.push(this.draw());
    this.emit('start');
    this.spawn();
  }

  /** Spelleider: stuurt bij als het bord hoog staat of als het lang droog blijft. */
  draw() {
    const height = stackHeight(this.board);
    const danger = height / (ROWS - HIDDEN);
    this.sinceSpecial++;
    if (this.pieces > 4 && this.sinceSpecial > 6 && this.rng() < 0.07 + danger * 0.1) {
      this.sinceSpecial = 0;
      return danger > 0.5 && this.rng() < 0.5 ? bombPiece() : wildPiece();
    }
    let p = generatePiece(this.rng, this.level);
    const help = Math.min(0.9, 0.2 + danger * 0.5 + this.drought * 0.04);
    if (this.rng() < help) {
      for (let i = 0; i < 4 && !canFinish(this.board, p); i++) p = generatePiece(this.rng, this.level);
    }
    return p;
  }

  spawn(piece) {
    if (!piece && this.returning) {
      piece = this.returning;
      this.returning = null;
    } else if (!piece) {
      piece = this.queue.shift();
      this.queue.push(this.draw());
      this.holdUsed = false;
    }
    this.piece = piece;
    this.px = Math.floor((COLS - piece.w) / 2);
    this.py = Math.max(0, HIDDEN - piece.h);
    this.fallAcc = this.lockAcc = this.lockResets = 0;
    if (collides(this.board, piece, this.px, this.py)) {
      this.py = 0;
      if (collides(this.board, piece, this.px, 0)) {
        this.piece = null;
        this.phase = 'over';
        this.emit('over');
        return;
      }
    }
    this.phase = 'play';
    this.emit('spawn');
  }

  get active() { return this.phase === 'play' && !this.paused && !!this.piece; }

  touched() {
    if (this.lockAcc > 0 && this.lockResets < MAX_LOCK_RESETS) { this.lockAcc = 0; this.lockResets++; }
  }
  move(dx) {
    if (!this.active || collides(this.board, this.piece, this.px + dx, this.py)) return false;
    this.px += dx;
    this.touched();
    this.emit('move', { dx });
    return true;
  }
  transform(next, type, data) {
    const cx = this.px + this.piece.w / 2, cy = this.py + this.piece.h / 2;
    const bx = Math.round(cx - next.w / 2 - 0.01), by = Math.round(cy - next.h / 2 - 0.01);
    for (const [kx, ky] of [[0, 0], [-1, 0], [1, 0], [0, -1], [-1, -1], [1, -1], [-2, 0], [2, 0], [0, 1], [0, -2]]) {
      const x = bx + kx, y = by + ky;
      if (y < 0 || collides(this.board, next, x, y)) continue;
      this.piece = next; this.px = x; this.py = y;
      this.touched();
      this.emit(type, data);
      return true;
    }
    return false;
  }
  rotate(dir = 1) {
    return this.active && this.piece.kind === 'pipe' && this.transform(rotate(this.piece, dir), 'rotate', { dir });
  }
  mirror() {
    return this.active && this.piece.kind === 'pipe' && this.transform(mirror(this.piece), 'mirror');
  }
  holdPiece() {
    if (!this.active || this.holdUsed) return false;
    const old = this.hold;
    this.hold = this.piece;
    this.emit('hold');
    this.spawn(old || undefined);
    this.holdUsed = true;
    return true;
  }
  hardDrop() {
    if (!this.active) return;
    const from = this.py;
    this.py = dropY(this.board, this.piece, this.px, this.py);
    this.score += (this.py - from) * 2;
    this.emit('drop', { from, dist: this.py - from });
    this.lock();
  }
  useFlush() {
    if (!this.active || this.flush < FLUSH_COST) return false;
    const cells = [];
    for (let y = ROWS - 4; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      if (this.board[y][x]) cells.push({ x, y, cell: this.board[y][x], dist: x });
    }
    if (!cells.length) return false;
    this.returning = this.piece; // het lopende blok komt daarna gewoon terug
    this.piece = null;
    this.flush = 0;
    this.chain = 0;
    const gained = cells.length * 10 * this.level;
    this.score += gained;
    this.begin('flush', cells, 500 + COLS * 25, { gained });
    return true;
  }

  begin(type, cells, duration, data) {
    this.pending = cells;
    this.phase = 'clear';
    this.timer = duration;
    this.emit(type, { cells, duration, ...data });
  }

  lock() {
    const { piece, px, py } = this;
    this.piece = null;
    this.pieces++;
    this.drought++;
    this.chain = 0;
    if (this.comboLeft > 0) this.comboLeft--;
    if (piece.kind === 'bomb') {
      const cells = [];
      for (let y = py - 1; y <= py + 1; y++) for (let x = px - 1; x <= px + 1; x++) {
        if (this.board[y]?.[x]) cells.push({ x, y, cell: this.board[y][x], dist: 0 });
      }
      const gained = cells.length * 15 * this.level;
      this.score += gained;
      this.begin('bomb', cells, 330, { x: px, y: py, gained });
      return;
    }
    this.board = place(this.board, piece, px, py);
    this.emit('lock', { piece, px, py });
    this.resolve();
  }

  resolve() {
    const f = findFlows(this.board);
    if (!f) {
      if (this.comboLeft === 0 && this.combo > 0) { this.combo = 0; this.emit('comboEnd'); }
      this.spawn();
      return;
    }
    this.chain++;
    this.combo++;
    this.comboLeft = COMBO_WINDOW;
    this.bestCombo = Math.max(this.bestCombo, this.combo);
    const n = f.cells.length, extra = Math.max(0, n - COLS);
    const size = Math.max(...f.flows.map((q) => q.cells.length));
    this.biggest = Math.max(this.biggest, size);
    const base = n * 10 + extra * extra * 5 + f.blasted.length * 15;
    const gained = Math.round(base * this.level * (1 + (this.combo - 1) * 0.5) * f.flows.length * this.chain);
    this.score += gained;
    this.flowsMade += f.flows.length;
    this.drought = 0;
    const all = [...f.cells, ...f.blasted];
    const maxDist = Math.max(...all.map((c) => c.dist));
    this.begin('flow', all, 260 + Math.min(maxDist, 24) * 26, {
      gained, size, chain: this.chain, combo: this.combo, flows: f.flows.length, blasted: f.blasted.length,
      ids: new Set(f.cells.map((c) => c.cell.id)),
    });
    this.addCleared(all.length);
  }

  addCleared(n) {
    this.cleared += n;
    const before = this.flush;
    this.flush = Math.min(FLUSH_COST, this.flush + n);
    if (FEATURES.flush && before < FLUSH_COST && this.flush === FLUSH_COST) this.emit('flushReady');
    const lvl = levelFor(this.cleared);
    if (lvl > this.level) { this.level = lvl; this.emit('level', { level: lvl }); }
  }

  update(dt) {
    if (this.paused || this.phase === 'idle' || this.phase === 'over') return;
    this.time += dt;
    if (this.phase === 'clear') {
      if ((this.timer -= dt) > 0) return;
      for (const { x, y } of this.pending) this.board[y][x] = null;
      this.pending = null;
      this.board = applyGravity(this.board);
      this.phase = 'fall';
      this.timer = 230;
      this.emit('gravity');
      return;
    }
    if (this.phase === 'fall') {
      if ((this.timer -= dt) <= 0) this.resolve();
      return;
    }
    const step = this.soft ? Math.min(45, fallInterval(this.level)) : fallInterval(this.level);
    if (collides(this.board, this.piece, this.px, this.py + 1)) {
      this.fallAcc = 0;
      this.lockAcc += dt;
      if (this.lockAcc >= LOCK_DELAY) this.lock();
      return;
    }
    this.fallAcc += dt;
    while (this.fallAcc >= step && this.phase === 'play') {
      this.fallAcc -= step;
      if (collides(this.board, this.piece, this.px, this.py + 1)) break;
      this.py++;
      this.lockAcc = 0;
      if (this.soft) this.score += 1;
    }
  }
}
