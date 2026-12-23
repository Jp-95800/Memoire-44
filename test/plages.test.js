// Plages du Jour J : barges, destroyer, Funnies, matériel des commandos, sorties à usage unique (livret p. 6-7 et 14-18 ; Equipment Pack p. 15).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Game } from '../src/engine/game.js';
import { makeRng } from '../src/engine/rng.js';
import { deckFor } from '../src/engine/cards.js';
import { BADGES } from '../src/engine/data/badges.js';
import { Ai } from '../src/ai/ai.js';

const u = (id, side, type, x, y, badge, extra = {}) => ({ id, side, type, x, y, badge, ...extra });
const row = (y, terrain) => Array.from({ length: y & 1 ? 12 : 13 }, (_, i) => ({ x: 2 * i + (y & 1), y, terrain }));
const foe = u('e', 'axis', 'infantry', 20, 0);
/** Mer sur les rangées 6 à 8, plage en 5 ; alliés en phase de déplacement (ou de combat). */
const SEA = [...row(5, 'beach'), ...row(6, 'sea'), ...row(7, 'sea'), ...row(8, 'sea')];
function mk(sc, { phase = 'move' } = {}) {
  const g = new Game({ handSize: { allies: 0, axis: 0 }, medalsToWin: 9, firstPlayer: 'allies', ...sc }, { rng: makeRng(5) });
  g.hands.allies.push({ id: 'k', kind: 'tactic', orders: { any: 99 } });
  g.playCard('allies', 'k');
  g.activate(g.units.filter((q) => q.side === 'allies').map((q) => q.id));
  g.phase = phase;
  return g;
}
const has = (g, id, x, y) => g.legalMoves(id).some((m) => m.x === x && m.y === y);
const barges = (...hexes) => ({ barges: { side: 'allies', hexes } });
const load = (n) => JSON.parse(readFileSync(new URL(`../scenarios/${n}.json`, import.meta.url), 'utf8'));

test('barge : 2 hexagones en mer avec son passager ; sans barge, 1 seul', () => {
  const g = mk({ rules: barges([8, 8]), hexes: SEA, units: [u('a', 'allies', 'armor', 8, 8), u('b', 'allies', 'infantry', 14, 8), foe] });
  assert.ok(has(g, 'a', 8, 6) && !has(g, 'b', 14, 6) && has(g, 'b', 15, 7));
  g.move('a', 8, 6);
  assert.deepEqual([g.barges[0].x, g.barges[0].y, g.isAboard(g.unit('a'))], [8, 6, true]);
  g.endMovePhase();
  assert.deepEqual(g.legalTargets('a'), [], 'on ne combat pas en mer');
});

test('barge : l\'unité débarque à la côte, ne combat pas, et la barge revient sur une icône libre', () => {
  const g = mk({ rules: barges([9, 7], [3, 7]), hexes: SEA, units: [u('a', 'allies', 'infantry', 9, 7), u('c', 'allies', 'infantry', 3, 7), u('e', 'axis', 'infantry', 9, 3)] });
  assert.ok(has(g, 'a', 9, 5) && !g.legalMoves('a').some((m) => m.y < 5), 'arrêt sur la plage');
  g.move('a', 9, 5);
  assert.deepEqual([g.unit('a').cannotFight, g.isAboard(g.unit('a'))], [true, false]);
  assert.deepEqual([g.barges[0].x, g.barges[0].y], [9, 7]);
  assert.ok(!has(g, 'c', 9, 7), 'une barge vide occupe son hexagone');
});

test('barge : les unités terrestres n\'y embarquent pas ; elle bloque la vue', () => {
  const g = mk({ rules: barges([9, 7]), hexes: SEA, units: [u('a', 'allies', 'infantry', 9, 7), u('b', 'allies', 'infantry', 7, 7), foe] });
  g.move('a', 9, 5);
  assert.ok(!has(g, 'b', 9, 7));
  assert.equal(g.lineOfSight({ x: 7, y: 7 }, { x: 11, y: 7 }), false);
});

test('barge : recule en mer avec son passager, coule avec lui', () => {
  const g = mk({ rules: barges([9, 7]), hexes: SEA, units: [u('a', 'axis', 'infantry', 9, 5), u('b', 'allies', 'infantry', 9, 7), u('z', 'axis', 'infantry', 0, 0)] });
  const o = g._retreatOptions?.(g.unit('b'), 1);
  if (o) assert.ok(o.dests.length && o.dests.every((d) => d.y === 8));
  g._lose(g.unit('b'), 4, 'axis');
  assert.deepEqual([g.barges.length, g.medals.axis], [0, 1]);
  assert.ok(g.drainEvents().some((e) => e.type === 'bargeLost'));
});

test('destroyer : océan loin de la côte, 2 hexagones et tir, grenade seule, premier drapeau ignoré', () => {
  const g = mk({ hexes: SEA, units: [u('d', 'allies', 'artillery', 12, 8, 'destroyer'), u('a', 'allies', 'infantry', 2, 2), foe] });
  assert.ok(g.legalMoves('d').length && g.legalMoves('d').every((m) => m.y >= 7), 'jamais à côté de la plage');
  g.move('d', 14, 8);
  g.endMovePhase();
  const d = g.unit('d');
  assert.deepEqual([d.figs, g._ignoredFlags(d)], [3, 1]);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8].map((n) => g.baseDice('artillery', n, 'destroyer')), [3, 3, 2, 2, 1, 1, 1, 1]);
  assert.deepEqual((({ hits, flags }) => [hits, flags])(g._resolveDice(g.unit('e'), d, ['infantry', 'armor', 'star', 'grenade', 'flag'])), [1, 1]);
  assert.ok(!g._passes(d, 'artillery'), 'pas activé par Tir d\'artillerie');
});

const RIV = [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24].map((x) => ({ x, y: 4, terrain: 'river' }));
test('Funnies avec pont : une pose par partie, sans combattre, et 2 médailles définitives pour le premier', () => {
  const g = mk({ rules: { bridgeMedal: { side: 'allies', medals: 2, hexes: [[8, 4]] } }, hexes: RIV, units: [u('a', 'allies', 'armor', 9, 7, 'funBridge'), u('b', 'allies', 'armor', 13, 5, 'funBridge'), foe] });
  assert.deepEqual(g.bridgeSites('a'), []);
  g.move('a', 9, 5);
  assert.deepEqual(g.bridgeSites('a').map((h) => h.x).sort((p, q) => p - q), [8, 10]);
  g.layBridge('a', 8, 4);
  assert.deepEqual([g.medalCount('allies'), g.unit('a').cannotFight, g.bridgeSites('a').length], [2, true, 0]);
  assert.deepEqual(g.legalMoves('a').map((m) => [m.x, m.y]), [[8, 4]], 'un pas de plus, sur le pont');
  g.move('a', 8, 4);
  assert.deepEqual(g.legalMoves('a'), []);
  g.layBridge('b', 12, 4);
  assert.equal(g.medalCount('allies'), 2, 'une seule médaille de pont');
});

test('Funnies avec bobine : plage, marais et barbelés comme une plaine', () => {
  const hexes = [...row(5, 'beach'), { x: 8, y: 4, terrain: 'marsh' }, { x: 13, y: 5, terrain: 'beach', obstacles: ['barbed'] }];
  const g = mk({ hexes, units: [u('a', 'allies', 'armor', 9, 5, 'funBobbin'), u('b', 'allies', 'armor', 3, 5), foe] });
  assert.ok(has(g, 'a', 8, 2) && !has(g, 'b', 2, 2));
  g.move('a', 15, 5);
  assert.deepEqual([g.cell(13, 5).obstacles.length, g.unit('a').cannotFight], [0, false]);
});

test('Funnies avec fascines : gué et embouchure comme une plaine, sans malus', () => {
  const hexes = [{ x: 8, y: 4, terrain: 'river', ford: true }, { x: 14, y: 4, terrain: 'river', ford: true }];
  const g = mk({ hexes, units: [u('a', 'allies', 'armor', 8, 4, 'funFascine'), u('b', 'allies', 'armor', 14, 4), u('e', 'axis', 'infantry', 10, 4), u('f', 'axis', 'infantry', 16, 4)] });
  assert.deepEqual([g.diceCount(g.unit('a'), g.unit('e')), g.diceCount(g.unit('b'), g.unit('f'))], [3, 2]);
});

test('Funnies avec soc : retire les mines et peut combattre', () => {
  const g = mk({ rules: { mines: 'axis' }, hexes: [{ x: 10, y: 4, obstacles: ['mines'] }], units: [u('a', 'allies', 'armor', 8, 4, 'funPlough'), foe] });
  g.move('a', 10, 4);
  assert.deepEqual([g.cell(10, 4).obstacles.length, g.unit('a').figs, g.unit('a').cannotFight], [0, 3, false]);
});

test('Funnies avec pétard : +1 dé contre un bunker, l\'étoile le détruit, même vide', () => {
  const hexes = [{ x: 10, y: 4, obstacles: ['bunker'] }, { x: 16, y: 4, obstacles: ['bunker'] }];
  const g = mk({ hexes, units: [u('a', 'allies', 'armor', 8, 4, 'funPetard'), u('c', 'allies', 'armor', 11, 5), u('b', 'allies', 'armor', 14, 4, 'funPetard'), u('e', 'axis', 'infantry', 10, 4)] }, { phase: 'combat' });
  assert.equal(g.diceCount(g.unit('a'), g.unit('e')) - g.diceCount(g.unit('c'), g.unit('e')), 1);
  assert.deepEqual(g.emptyBunkers('b'), [{ x: 16, y: 4 }]);
  assert.deepEqual(g.emptyBunkers('a'), [], 'ennemi au contact');
  g.attackBunker('b', 16, 4, ['grenade', 'star']);
  assert.deepEqual([g.cell(16, 4).obstacles, g.unit('b').fought], [[], true]);
  g.attack('a', 'e', ['star']);
  assert.deepEqual([g.cell(10, 4).obstacles, g.unit('e').figs], [[], 4]);
});

test('matériel : les trois armes des commandos, puis l\'accessoire des Funnies, au choix', () => {
  const g = new Game(load('jourj-sword'), { rng: makeRng(2), deck: deckFor(load('jourj-sword')) });
  assert.equal(g.phase, 'equip');
  for (const b of ['commandoAt', 'commandoMortar', 'commandoMg']) { const c = g.units.find((q) => q.badge === 'commando'); g.equipUnit(c.id); assert.equal(c.badge, b); }
  const f = g.units.find((q) => q.badge === 'funnies');
  assert.throws(() => g.equipUnit(f.id), /accessoire/);
  g.equipUnit(f.id, 'funPetard');
  assert.deepEqual([f.badge, g.phase], ['funPetard', 'play']);
});

test('sortie à usage unique : une seule médaille par hexagone', () => {
  const rules = { exit: { side: 'allies', hexes: [[24, 4], [23, 5]], once: true } };
  const g = mk({ rules, units: [u('a', 'allies', 'armor', 22, 4), u('b', 'allies', 'armor', 20, 4), u('e', 'axis', 'infantry', 0, 0)] });
  g.move('a', 24, 4);
  assert.deepEqual([g.medalCount('allies'), g.unit('a')], [1, undefined]);
  g.move('b', 24, 4);
  assert.ok(g.unit('b'), 'elle reste sur le plateau : cette sortie ne rapporte plus rien');
  assert.equal(g.medalCount('allies'), 1);
});

test('sauvegarde : l\'état des barges et des sorties est conservé', () => {
  const sc = { rules: { ...barges([9, 7]), exit: { side: 'allies', hexes: [[24, 4]], once: true } }, hexes: SEA, units: [u('a', 'allies', 'infantry', 9, 7), u('b', 'allies', 'armor', 22, 4), foe] };
  const g = mk(sc);
  g.move('b', 24, 4); g.move('a', 8, 6);
  const h = g.clone();
  assert.deepEqual([h.barges, h.exitsUsed, h.isAboard(h.unit('a'))], [g.barges, ['24,4'], true]);
  assert.deepEqual(h.barges[0].y, 6);
});

test('les cinq plages : effectifs du livret, barges occupées, médailles de départ', () => {
  const start = { sword: [1, 5, 16], juno: [0, 5, 13], gold: [0, 5, 12], omaha: [0, 5, 16], utah: [0, 4, 12] };
  for (const [n, [al, ax, win]] of Object.entries(start)) {
    const sc = load(`jourj-${n}`), g = new Game(sc, { rng: makeRng(3), deck: deckFor(sc) });
    assert.deepEqual([g.medalCount('allies'), g.medalCount('axis'), g.medalsToWin], [al, ax, win], n);
    assert.ok(g.barges.every((b) => g.unitAt(b.x, b.y)?.side === 'allies'), n);
    for (const q of g.units) {
      const T = g.terrainOf(q.x, q.y);
      assert.ok(!g._blocked(g.cell(q.x, q.y)), `${n} ${q.id}`);
      if (T.isSea) assert.equal(q.side, 'allies');
    }
  }
});

test('IA : joue les barges, équipe ses Funnies et ne bloque pas', () => {
  const sc = load('jourj-juno'), g = new Game(sc, { rng: makeRng(4), deck: deckFor(sc) });
  const A = new Ai(g, 'allies', makeRng(1)), B = new Ai(g, 'axis', makeRng(2));
  let landed = 0, n = 0; const emit = g._emit.bind(g);
  g._emit = (e) => { if (e.type === 'bargeReturn') landed++; return emit(e); };
  while (g.turnCount < 9 && !g.winner && n++ < 900) if (!A.step() && !B.step()) break;
  assert.ok(g.turnCount >= 9 || g.winner, `bloquée au tour ${g.turnCount}, phase ${g.phase}`);
  assert.ok(landed > 0, 'au moins un débarquement');
  assert.ok(!g.units.some((q) => q.badge === 'funnies' && BADGES[q.badge]));
});
