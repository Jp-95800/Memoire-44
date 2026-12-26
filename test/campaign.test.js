import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Game } from '../src/engine/game.js';
import { deckFor } from '../src/engine/cards.js';
import { makeRng } from '../src/engine/rng.js';
import { Ai } from '../src/ai/ai.js';
import { CAMPAIGNS, prepareScenario, scoreOf, verdictOf, resultOf } from '../src/campaign.js';
import { inf, reach } from './helpers.js';

const V = CAMPAIGNS[0];
const load = (id) => JSON.parse(readFileSync(new URL(`../scenarios/${id}.json`, import.meta.url)));
const R = (winner, allies = 3, axis = 3, obj = 0) => ({ winner, medals: { allies, axis }, objectives: { allies: 0, axis: obj } });
const start = (n, results, seed = 1) => { const sc = prepareScenario(load(V.steps[n].scenario), V, results); return new Game(sc, { rng: makeRng(seed), deck: deckFor(sc) }); };

test('Vercors : 5 scénarios, tous présents, sans règles aériennes', () => {
  assert.equal(V.steps.length, 5);
  for (const s of V.steps) assert.equal(load(s.scenario).noAir, true, s.scenario);
});

test('avantage allié 1 : 3 mines et 4 barbelés placés avant la bataille ; le fichier d\'origine reste intact', () => {
  const orig = load('saint-nizier'), copy = JSON.stringify(orig);
  prepareScenario(orig, V, [R('allies')]); assert.equal(JSON.stringify(orig), copy);
  const g = start(1, [R('allies')]);
  assert.equal(g.phase, 'setupPlace'); assert.equal(g.actor(), 'allies');
  const k = new Game(g.scenario); k.restore(g.serialize()); assert.deepEqual(k.serialize(), g.serialize());
  assert.throws(() => g.placeSetup(5, 3), /libre/);
  for (let i = 0; i < 7; i++) { const h = g.setupHexes()[i * 3]; g.placeSetup(h.x, h.y); }
  assert.equal(g.phase, 'play'); assert.equal(Object.keys(g.mines).length, 3);
  assert.equal([...g.board.values()].filter((c) => c.obstacles.includes('barbed')).length, 4);
});

test('avantages : blindés, sacs de sable, parachutage au 2e tour, chapelle, Génie', () => {
  let g = start(1, [R('axis')]);
  assert.ok(g.setupHexes().every((h) => h.y === 0)); g.placeSetup(6, 0);
  assert.equal(g.unitAt(6, 0).type, 'armor'); assert.equal(g.unitAt(6, 0).figs, 3); assert.equal(g.phase, 'play');
  g = start(2, [R('axis'), R('allies')]);
  assert.equal([...g.board.values()].filter((c) => c.terrain === 'village' && c.obstacles.includes('sandbags')).length, 5);
  g = start(2, [R('axis'), R('axis')]);
  const drops = [], ai = { allies: new Ai(g, 'allies', makeRng(2)), axis: new Ai(g, 'axis', makeRng(3)) };
  while (g.turnCount < 5 && !g.winner) { ai[g.actor()].step(); for (const e of g.drainEvents()) if (e.type === 'paradrop') drops.push(g.turnCount); }
  assert.deepEqual(drops, [4], 'une seule fois, à la fin du 2e tour de l\'Axe');
  g = start(3, [R('axis'), R('axis'), R('allies')]);
  assert.equal(g.unitAt(7, 7).badge, 'resistance'); assert.equal(g.unitAt(7, 7).figs, 3);
  g = start(4, [R('axis'), R('axis'), R('allies'), R('axis')]);
  const h = g.setupHexes()[0]; g.placeSetup(h.x, h.y); assert.equal(g.unitAt(h.x, h.y).badge, 'engineer');
});

test('points : médailles + médailles-objectifs + bonus (2 pour les Alliés aux batailles 2 et 4)', () => {
  const s = scoreOf(V, [R('allies', 5, 2), R('allies', 6, 4), R('axis', 2, 5), R('allies', 6, 5, 1), R('axis', 3, 5, 1)]);
  assert.deepEqual(s.allies, { medals: 22, objectives: 0, bonus: 5, total: 27 });
  assert.deepEqual(s.axis, { medals: 21, objectives: 2, bonus: 2, total: 25 });
  assert.equal(verdictOf(s).degree, 'Victoire mineure');
  const v = (a, x) => verdictOf({ allies: { total: a }, axis: { total: x } });
  assert.equal(v(20, 15).degree, 'Victoire majeure'); assert.equal(v(10, 20).degree, 'Victoire décisive'); assert.equal(v(9, 9).winner, null);
});

test('Saint-Nizier : collines escarpées depuis l\'extérieur seulement, plateau en hauteur, montagnes infranchissables', () => {
  const sc = load('saint-nizier'), units = [inf('a', 'allies', 14, 4, { badge: 'ranger' }), inf('e', 'axis', 14, 2, { badge: 'elite' }), inf('m', 'allies', 19, 5)];
  const go = (turn) => { const g = new Game({ ...sc, units, firstPlayer: turn, handSize: { allies: 0, axis: 0 } }, { rng: makeRng(1) }); g.hands[turn].push({ id: 'c', orders: { any: 9 } }); g.playCard(turn, 'c'); g.activate(units.filter((u) => u.side === turn).map((u) => u.id)); return g; };
  assert.equal(go('axis')._stepCost({ x: 14, y: 2 }, { x: 13, y: 3 }), 2);
  const g = go('allies');
  assert.equal(g._stepCost({ x: 14, y: 4 }, { x: 13, y: 3 }), 1);
  assert.ok(!reach(g, 'm').has('21,5'));
  g.endMovePhase(); assert.ok(g.lineOfSight({ x: 14, y: 4 }, { x: 14, y: 2 }), 'du plateau, on voit par-dessus les collines');
});

test('cartes interdites aux Alliés : défaussées et remplacées, main de départ comprise', () => {
  for (let seed = 1; seed < 25; seed++) {
    const g = start(1, [], seed);
    for (let i = 0; i < 40; i++) g._draw('allies');
    assert.ok(!g.hands.allies.some((c) => ['airstrike', 'barrage'].includes(c.effect)));
  }
});

test('Valchevrière : 7 médailles pour l\'Axe, avec Herbouilly ; 6 pour les Alliés', () => {
  const g = start(3, []);
  g.medals.axis = 7; g._checkVictory(); assert.equal(g.winner, null, 'sans la ferme');
  g.medals.allies = 6; g._checkVictory(); assert.equal(g.winner, 'allies');
  assert.equal(resultOf(g).medals.allies, 6);
});
