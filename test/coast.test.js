import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { coastField } from '../src/render/coast.js';

const A = Math.sqrt(3) / 2;
const DIRS = [[2, 0], [1, 1], [-1, 1], [-2, 0], [-1, -1], [1, -1]];
const SEA_BOARDS = ['jourj-sword', 'jourj-juno', 'jourj-gold', 'jourj-omaha', 'jourj-utah'];

test('trait de côte : continu d\'un hexagone de littoral à l\'autre, terre et mer du bon côté', () => {
  for (const id of SEA_BOARDS) {
    const sc = JSON.parse(readFileSync(new URL(`../scenarios/${id}.json`, import.meta.url), 'utf8'));
    const T = new Map();
    for (let y = 0; y < sc.rows; y++) for (let x = y & 1; x <= 24 - (y & 1); x += 2) T.set(`${x},${y}`, 'plain');
    for (const h of sc.hexes) if (h.terrain) T.set(`${h.x},${h.y}`, h.terrain);
    const near = (x, y) => DIRS.map(([dx, dy]) => T.get(`${x + dx},${y + dy}`));
    const drawn = (x, y) => T.get(`${x},${y}`) === 'coast' || (T.get(`${x},${y}`) === 'estuary' && near(x, y).includes('sea'));
    const field = (x, y) => {
      const n = near(x, y);
      return coastField(T.get(`${x},${y}`), n, n.map((t, k) => t === 'estuary' && !drawn(x + DIRS[k][0], y + DIRS[k][1])));
    };
    let joints = 0;
    for (const k of T.keys()) {
      const [x, y] = k.split(',').map(Number);
      if (!drawn(x, y)) continue;
      const f = field(x, y), n = near(x, y);
      for (let d = 0; d < 6; d++) {
        const a = (d * Math.PI) / 3, nx = Math.cos(a), nz = Math.sin(a);
        const at = (s, sign = 1) => [sign * nx * A - nz * s, sign * nz * A + nx * s];
        const where = `${id} rangée ${y + 1}, hexagone ${(x >> 1) + 1}, côté ${d}`;
        if (n[d] === 'sea') for (const s of [-0.4, 0, 0.4]) assert.ok(f(...at(s)) < 0, `eau : ${where}`);
        if (n[d] && !['sea', 'coast', 'estuary', 'river'].includes(n[d])) for (const s of [-0.4, 0, 0.4]) assert.ok(f(...at(s)) > 0, `terre : ${where}`);
        if (d < 3 && drawn(x + DIRS[d][0], y + DIRS[d][1])) {
          const g = field(x + DIRS[d][0], y + DIRS[d][1]);
          for (let s = -0.5; s <= 0.5; s += 0.1) assert.ok(Math.abs(f(...at(s)) - g(...at(s, -1))) < 0.05, `raccord : ${where}`);
          joints++;
        }
      }
    }
    assert.ok(joints > 5, id);
  }
});
