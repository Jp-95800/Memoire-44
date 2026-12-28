import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Game } from '../src/engine/game.js';
import { makeRng } from '../src/engine/rng.js';
import { makeDeck, deckFor } from '../src/engine/cards.js';
import { Ai } from '../src/ai/ai.js';
import { hexSheet } from '../src/ui/rules-text.js';
import { inf, arm } from './helpers.js';

const load = (id) => JSON.parse(readFileSync(new URL(`../scenarios/${id}.json`, import.meta.url), 'utf8'));
const LOT = ['longvilly', 'clervaux', 'schnee-eifel', 'wardin', 'baraque-de-fraiture', 'au-secours-de-peiper', 'peiper-a-stoumont', 'fuite-de-salmchateau', 'resistance-a-marvie', 'contre-attaque-finale'];

/** Partie minimale : toutes les unités du camp `turn` activées, en phase de déplacement. */
function mk({ units, hexes = [], phase = 'move', turn = 'allies', card, ...sc }) {
  const g = new Game({ units, hexes, firstPlayer: turn, handSize: { allies: 0, axis: 0 }, medalsToWin: 9, ...sc }, { rng: makeRng(1) });
  g.hands[turn].push({ id: 'c', kind: 'section', name: 'Test', orders: { any: 20 }, ...card });
  if (phase === 'play') return g;
  g.playCard(turn, 'c');
  if (g.phase === 'activate') g.activate(units.filter((u) => u.side === turn).map((u) => u.id));
  if (phase === 'combat' && g.phase === 'move') g.endMovePhase();
  return g;
}

test('Winter Wars : les 10 scénarios se chargent avec neige, supériorité aérienne et bon plateau', () => {
  const index = JSON.parse(readFileSync(new URL('../scenarios/index.json', import.meta.url), 'utf8'));
  for (const id of LOT) {
    const sc = load(id), e = index.scenarios.find((s) => s.id === id);
    new Game(sc, { rng: makeRng(1), deck: deckFor(sc), combatCards: 'winter' });
    assert.ok(sc.rules.snowfall && sc.front === 'ouest' && sc.year === 1944, id);
    assert.equal(e.combat, 'winter'); assert.equal(e.collection, 'winter-wars'); assert.equal(e.format, sc.rows ? 'breakthrough' : 'classique');
  }
});

test('mort subite : une seule sortie gagne la partie (Schnee Eifel)', () => {
  const g = mk({ turn: 'axis', units: [inf('x', 'axis', 13, 7, { badge: 'elite' }), inf('a', 'allies', 0, 0)], rules: { exit: { side: 'axis', hexes: [[12, 8]], win: true } } });
  assert.match(hexSheet(g, 12, 8, { allies: 'Américains', axis: 'Allemands' }).lines?.join(' ') ?? JSON.stringify(hexSheet(g, 12, 8, { allies: 'Américains', axis: 'Allemands' })), /Mort subite/);
  g.move('x', 12, 8);
  assert.equal(g.winner, 'axis'); assert.equal(g.phase, 'over');
});

test('mort subite : trois hexagones tenus font gagner sans attendre la fin du tour (Baraque de Fraiture)', () => {
  const units = [inf('x', 'axis', 12, 4), inf('y', 'axis', 9, 5), inf('z', 'axis', 13, 7), inf('a', 'allies', 0, 0)];
  const w = { side: 'axis', count: 3, hexes: [[12, 4], [9, 5], [12, 6]] };
  const g = mk({ turn: 'axis', units, rules: { instantWin: { ...w, now: true } } }); g.move('z', 12, 6); assert.equal(g.winner, 'axis');
  const h = mk({ turn: 'axis', units, rules: { instantWin: w } }); h.move('z', 12, 6); assert.equal(h.winner, null);
});

test('médaille persistante : au dernier camp qui a occupé le village', () => {
  const at = { x: 8, y: 4, medals: 1, last: true };
  const g = mk({ units: [inf('a', 'allies', 8, 4), inf('x', 'axis', 20, 0)], objectives: [{ id: 'va', side: 'allies', ...at }, { id: 'vx', side: 'axis', ...at }] });
  assert.deepEqual([g.medalCount('allies'), g.medalCount('axis')], [1, 0]);
  g.move('a', 6, 4); assert.equal(g.medalCount('allies'), 1); // parti, mais toujours à lui
  const c = new Game(g.scenario, {}); c.restore(g.serialize()); assert.equal(c.medalCount('allies'), 1); // sauvegarde
  g.unit('x').x = 8; g.unit('x').y = 4; g._updateObjectives();
  assert.deepEqual([g.medalCount('allies'), g.medalCount('axis')], [0, 1]);
});

test('Harlange est à l\'Axe dès le départ, les trois villages aux Alliés', () => {
  const g = new Game(load('contre-attaque-finale'), { rng: makeRng(1), deck: makeDeck() });
  assert.deepEqual([g.medalCount('allies'), g.medalCount('axis')], [3, 1]);
});

test('ponts : deux au plus, et le pont d\'une rivière gelée est sûr', () => {
  const hexes = [2, 6, 10].map((x) => ({ x, y: 4, terrain: 'river', obstacles: ['bridge'] })), units = [inf('a', 'allies', 2, 8), inf('x', 'axis', 20, 0)];
  const g = mk({ phase: 'play', units, hexes, rules: { blowBridges: { side: 'allies', option: 1, max: 2, hexes: [[2, 4], [6, 4], [10, 4]] } }, card: { orders: { left: 3, center: 3, right: 3 } } });
  g.playBridgeCard('allies', 'c', 'blow', 2, 4);
  assert.equal(g.special.blown, 1);
  const card = { id: 'd', kind: 'section', name: 'Test', orders: { left: 3, center: 3, right: 3 } };
  g.endTurn(); g.turn = 'allies'; g.phase = 'play'; g.hands.allies.push(card);
  assert.equal(g.bridgeCardHexes(card).blow.length, 2);
  g.playBridgeCard('allies', 'd', 'blow', 6, 4);
  g.endTurn(); g.turn = 'allies'; g.phase = 'play'; g.hands.allies.push(card);
  assert.equal(g.bridgeCardHexes(card).blow.length, 0);
  const ice = (obstacles) => { const q = mk({ units, hexes: [{ x: 3, y: 7, terrain: 'frozenRiver', obstacles }] }); let n = 0; q.rollDice = () => { n++; return ['flag', 'flag']; }; q.move('a', 3, 7); return n; };
  assert.equal(ice([]), 1); assert.equal(ice(['bridge']), 0);
});

test('half-tracks sans renforcement ; Génie d\'élite ; forêt sur colline', () => {
  const units = [arm('h', 'allies', 6, 4, { badge: 'halftrack', figs: 3 }), inf('a', 'allies', 8, 4, { figs: 4 }), inf('x', 'axis', 20, 0)];
  const g = (rules) => { const q = mk({ units, rules, phase: 'combat' }); q.unit('a').figs = 2; return q.resupplyTargets('h').length; };
  assert.equal(g({}), 1); assert.equal(g({ noResupply: true }), 0);
  const q = mk({ units: [inf('e', 'allies', 4, 4, { badge: 'eliteEngineer' }), inf('x', 'axis', 10, 4)], hexes: [{ x: 10, y: 4, terrain: 'forestHill' }] });
  q.move('e', 8, 4); q.endMovePhase();
  assert.equal(q.legalTargets('e')[0].dice, 3); // 2 hexagones et combat ; la forêt sur colline ne protège pas contre le Génie
  const f = mk({ units: [arm('b', 'allies', 8, 4), inf('x', 'axis', 10, 4)], hexes: [{ x: 10, y: 4, terrain: 'forestHill' }], phase: 'combat' });
  assert.equal(f.legalTargets('b')[0].dice, 1); // −2 dés contre les blindés
  // carte « Combat en forêt » : valable aussi sur la forêt sur colline
  const w = mk({ units: [inf('a', 'allies', 6, 4), inf('x', 'axis', 12, 4)], hexes: [{ x: 8, y: 4, terrain: 'forestHill' }] });
  w.unit('a').fightIn = ['forest', 'forestHill']; w.move('a', 8, 4); assert.ok(!w.unit('a').cannotFight);
});

test('l\'IA pose un pont flottant quand ses blindés sont coincés (Clervaux)', () => {
  const sc = load('clervaux'), g = new Game(sc, { rng: makeRng(1), deck: makeDeck() });
  g.hands.axis = [{ id: 'c', kind: 'section', name: 'Attaque (centre)', orders: { center: 3 } }];
  assert.ok(new Ai(g, 'axis', makeRng(2)).tryFloatBridge());
  assert.ok([...g.board.values()].some((c) => c.terrain === 'river' && c.obstacles.includes('bridge')));
  assert.equal(new Ai(g, 'axis', makeRng(2)).tryFloatBridge(), false);
});
