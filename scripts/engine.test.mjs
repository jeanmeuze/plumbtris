import test from 'node:test';
import assert from 'node:assert/strict';
import * as g from '../src/engine.js';

let id = 1;
const cell = (mask) => ({ id: `t${id++}`, mask, color: 0, kind: 'pipe' });
const bits = (m) => g.DIRS.filter((d) => m & d.bit).length;

test('willekeurige blokken zijn samenhangend, lopen nergens dood en variëren', () => {
  const kinds = new Set();
  for (let i = 0; i < 3000; i++) {
    const p = g.generatePiece(Math.random, 1 + (i % 20));
    assert.ok(p.cells.length >= 1 && p.cells.length <= 5 && p.w <= 4 && p.h <= 4);
    assert.ok(p.cells.every((c) => bits(c.mask) >= 2));
    const nets = g.networks(g.place(g.emptyBoard(), p, 2, 5));
    assert.equal(nets.length, 1);
    kinds.add(p.cells.map((c) => `${c.x}${c.y}${c.mask}`).sort().join());
  }
  assert.ok(kinds.size > 1000, `slechts ${kinds.size} varianten`);
});
test('4x draaien en 2x spiegelen geven het origineel terug', () => {
  const p = g.generatePiece(Math.random, 5);
  assert.deepEqual(g.rotate(p, 4), p);
  assert.deepEqual(g.mirror(g.mirror(p)), p);
});
test('verbinding van wand tot wand stroomt en lekken spuiten buren weg', () => {
  const b = g.emptyBoard(), y = g.ROWS - 1;
  for (let x = 0; x < g.COLS; x++) b[y][x] = cell(g.E | g.W | (x === 3 ? g.N : 0));
  b[y - 1][3] = cell(g.E | g.W);
  b[y - 1][5] = cell(g.E | g.W);
  const f = g.findFlows(b);
  assert.equal(f.cells.length, g.COLS);
  assert.deepEqual(f.blasted.map((c) => [c.x, c.y]), [[3, y - 1]]);
  b[y][4] = null;
  assert.equal(g.findFlows(b), null);
});
test('losse groepen vallen, gekoppelde groepen vallen samen', () => {
  const b = g.emptyBoard();
  b[5][0] = cell(g.E | g.W); b[5][1] = cell(g.E | g.W);
  b[g.ROWS - 1][1] = cell(g.N | g.S);
  const r = g.applyGravity(b);
  assert.ok(r[g.ROWS - 2][0] && r[g.ROWS - 2][1] && !r[g.ROWS - 1][0]);
});
test('joker verbindt met elke buur', () => {
  const b = g.emptyBoard(), y = g.ROWS - 1;
  for (let x = 0; x < g.COLS; x++) if (x !== 4) b[y][x] = cell(x === 3 ? g.W | g.N : x === 5 ? g.E | g.N : g.E | g.W);
  assert.ok(g.findFlows(g.place(b, g.wildPiece(), 4, y)));
});
test('volledig spel: wachtrij blijft 3, doorspoelen geeft het blok terug', () => {
  const game = new g.Game();
  game.start();
  for (let i = 0; i < 6; i++) { game.hardDrop(); while (game.phase !== 'play' && game.phase !== 'over') game.update(50); }
  assert.equal(game.queue.length, 3);
  if (game.phase === 'over') return;
  game.flush = g.FLUSH_COST;
  const { piece } = game;
  assert.ok(game.useFlush());
  while (game.phase !== 'play') game.update(50);
  assert.equal(game.piece, piece);
  assert.equal(game.queue.length, 3);
  assert.ok(game.holdPiece());
  assert.equal(game.holdPiece(), false);
});
