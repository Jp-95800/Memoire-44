import { makeDeck } from '../src/engine/cards.js';
// Règles de scénario ajoutées avec les scénarios 5–16 (falaise, colline haute, pont, Rhin, pioche, victoire immédiate…).
import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { Game } from '../src/engine/game.js';
import { makeRng } from '../src/engine/rng.js';
import { makeTestDeck } from '../src/engine/cards.js';
import { inf, arm, art } from './helpers.js';

function mk(sc, turn = 'allies') {
  const g = new Game({ handSize: { allies: 0, axis: 0 }, medalsToWin: 6, firstPlayer: turn, ...sc }, { rng: makeRng(1), deck: makeTestDeck() });
  g.hands[turn].push({ id: 'c', orders: { any: 20 } });
  g.playCard(turn, 'c');
  g.activate(g.units.filter((u) => u.side === turn).map((u) => u.id));
  return g;
}
const reach = (g, id) => new Map(g.legalMoves(id).map((m) => [`${m.x},${m.y}`, m.steps]));

test('falaise : les blindés ne montent pas depuis la plage, l\'infanterie paie 2', () => {
  const g = mk({
    units: [arm('t', 'allies', 2, 6), inf('i', 'allies', 4, 6), inf('e', 'axis', 0, 0)],
    hexes: [{ x: 2, y: 6, terrain: 'beach' }, { x: 4, y: 6, terrain: 'beach' }, { x: 3, y: 5, terrain: 'hill', cliff: true }, { x: 5, y: 5, terrain: 'hill', cliff: true }],
  });
  g._movingType = 'armor';
  assert.equal(g._stepCost({ x: 2, y: 6 }, { x: 3, y: 5 }), Infinity);
  assert.equal(reach(g, 'i').get('5,5'), 2);
});

test('colline haute : 2 points pour monter, 1 de colline à colline', () => {
  const g = mk({
    rules: { highHills: true },
    units: [inf('i', 'allies', 2, 2), inf('e', 'axis', 0, 8)],
    hexes: [{ x: 3, y: 3, terrain: 'hill' }, { x: 4, y: 4, terrain: 'hill' }],
  });
  const r = reach(g, 'i');
  assert.equal(r.get('3,3'), 2);
  assert.equal(r.has('4,4'), false);
  const g2 = mk({
    rules: { highHills: true },
    units: [inf('i', 'allies', 3, 3), inf('e', 'axis', 0, 8)],
    hexes: [{ x: 3, y: 3, terrain: 'hill' }, { x: 4, y: 4, terrain: 'hill' }],
  });
  assert.equal(reach(g2, 'i').get('4,4'), 1);
});

test('colline infranchissable', () => {
  const g = mk({ units: [inf('i', 'allies', 2, 2), inf('e', 'axis', 0, 8)], hexes: [{ x: 3, y: 3, terrain: 'hill', impassable: true }] });
  assert.equal(reach(g, 'i').has('3,3'), false);
});

test('pont d\'Arnhem : accès limité aux hexagones d\'entrée', () => {
  const sc = {
    rules: { bridgeEntries: [[2, 0]] },
    units: [inf('a', 'allies', 2, 0), inf('b', 'allies', 0, 2), inf('e', 'axis', 20, 8)],
    hexes: [{ x: 3, y: 1, obstacles: ['bridge'] }, { x: 1, y: 1, obstacles: ['bridge'] }],
  };
  const g = mk(sc);
  assert.equal(reach(g, 'a').has('3,1'), true);   // (2,0) est une entrée
  assert.equal(reach(g, 'b').has('1,1'), false);  // (0,2) n'en est pas une
});

test('Rhin : pas de tir d\'infanterie à travers la rivière', () => {
  const g = mk({
    rules: { noInfantryFireAcrossRiver: true },
    units: [inf('a', 'allies', 0, 0), inf('e', 'axis', 4, 0)],
    hexes: [{ x: 2, y: 0, terrain: 'river' }],
  });
  g.endMovePhase();
  assert.equal(g.legalTargets('a').length, 0);
});

test('Saverne : l\'artillerie ne tire pas par-dessus une colline', () => {
  const g = mk({
    rules: { artilleryNoFireOverHills: true },
    units: [art('a', 'allies', 0, 0), inf('e', 'axis', 4, 0)],
    hexes: [{ x: 2, y: 0, terrain: 'hill' }],
  });
  g.endMovePhase();
  assert.equal(g.legalTargets('a').length, 0);
});

test('médaille double (char d\'élite) et zone d\'objectif', () => {
  const g = mk({
    zoneObjectives: [{ id: 'z', side: 'allies', hexes: [{ x: 4, y: 0 }, { x: 6, y: 0 }], medals: 1 }],
    units: [inf('a', 'allies', 6, 0), arm('t', 'axis', 10, 0, { medalValue: 2, figs: 1 })],
  });
  assert.equal(g.medalCount('allies'), 1);
  g._lose(g.unit('t'), 1, 'allies');
  assert.equal(g.medals.allies, 2);
});

test('victoire immédiate : 2 hexagones tenus en fin de tour', () => {
  const g = mk({
    rules: { instantWin: { side: 'allies', count: 2, hexes: [[2, 0], [4, 0], [6, 0]] } },
    units: [inf('a', 'allies', 2, 0), inf('b', 'allies', 4, 0), inf('e', 'axis', 20, 8)],
  });
  g.endMovePhase();
  g.endTurn();
  assert.equal(g.winner, 'allies');
});

test('Vassieux : pioche épuisée = victoire allemande, pas de remélange', () => {
  const g = mk({ rules: { noReshuffle: true, deckEmptyWinner: 'axis' }, units: [inf('a', 'allies', 2, 0), inf('e', 'axis', 20, 8)] });
  g.discard.push({ id: 'x' });
  g.deck = [];
  g.endMovePhase();
  g.endTurn();
  assert.equal(g.winner, 'axis');
});

test('Lüttich : Reconnaissance jouée en Attaque aérienne si la colline est tenue', () => {
  const g = new Game({ handSize: { allies: 0, axis: 0 }, medalsToWin: 6, firstPlayer: 'allies',
    rules: { reconAirstrike: { side: 'allies', x: 2, y: 0 } },
    units: [inf('a', 'allies', 2, 0), inf('e', 'axis', 4, 0)] }, { rng: makeRng(1), deck: makeTestDeck() });
  const recon = { id: 'r', kind: 'section', name: 'Reconnaissance', orders: { left: 1 }, drawTwo: true };
  g.hands.allies.push(recon);
  assert.equal(g.canReconAirstrike('allies', recon), true);
  g.playCard('allies', 'r', { asAirstrike: true });
  assert.equal(g.phase, 'strike');
});

test('montagnes (Terrain Pack p. 5) : infanterie seulement, par une colline adjacente', () => {
  // (4,0) colline, (6,0) et (8,0) montagnes ; (2,0) plaine
  const hexes = [{ x: 4, y: 0, terrain: 'hill' }, { x: 6, y: 0, terrain: 'mountain' }, { x: 8, y: 0, terrain: 'mountain' }, { x: 7, y: 1, terrain: 'mountain' }];
  const g = mk({ hexes, units: [inf('a', 'allies', 4, 0), inf('p', 'allies', 5, 1), arm('t', 'allies', 3, 1), inf('e', 'axis', 20, 8)] });
  const ra = reach(g, 'a');
  assert.ok(ra.has('6,0'), 'depuis la colline, l\'infanterie monte sur la montagne');
  const rp = reach(g, 'p');
  assert.ok(!rp.has('6,0') && !rp.has('7,1'), 'depuis la plaine, pas d\'accès direct à la montagne');
  const rt = reach(g, 't');
  assert.ok(!rt.has('6,0'), 'blindés : montagne infranchissable');
});

test('montagnes : -2 dés depuis le bas, aucun malus sur la même chaîne, ligne de mire, artillerie à 7', () => {
  const hexes = [{ x: 6, y: 0, terrain: 'mountain' }, { x: 8, y: 0, terrain: 'mountain' }, { x: 10, y: 0, terrain: 'mountain' }, { x: 2, y: 2, terrain: 'mountain' }];
  const g = mk({ hexes, units: [inf('a', 'allies', 6, 0), inf('b', 'allies', 5, 1), art('c', 'allies', 2, 2), inf('e', 'axis', 10, 0)] });
  g.endMovePhase();
  const t = (id) => g.legalTargets(id).find((x) => x.targetId === 'e');
  assert.equal(t('a').dice, 2, 'même chaîne : 2 dés à distance 2, sans malus, et la montagne (8,0) ne bloque pas la vue');
  const e = g.unit('e');
  assert.equal(g.diceCount(g.unit('b'), e), 0, 'depuis la plaine : 1 dé (distance 3) - 2');
  assert.equal(g.range(g.unit('c')), 7, 'artillerie en montagne : portée 7');
  assert.equal(g.diceCount(g.unit('c'), e), 1, 'artillerie en montagne à 5 hexagones : 3-3-2-2-1 → 1 dé');
});

test('removeCards : cartes retirées du paquet', () => {
  const g = new Game({ handSize: { allies: 0, axis: 0 }, medalsToWin: 6, firstPlayer: 'allies', rules: { removeCards: ['airstrike', 'barrage'] }, units: [inf('a', 'allies', 2, 0), inf('e', 'axis', 20, 8)] },
    { rng: makeRng(1), deck: makeTestDeck() });
  assert.ok(!g.deck.some((c) => c.effect === 'airstrike' || c.effect === 'barrage'));
});

test('zone en début de tour : 2 villes sur 3 tenues au début du tour, perdue dès qu\'une est quittée', () => {
  const g = mk({
    zoneObjectives: [{ id: 'z', side: 'allies', hexes: [{ x: 2, y: 0 }, { x: 4, y: 0 }, { x: 6, y: 0 }], count: 2, turnStart: true }],
    units: [inf('a', 'allies', 2, 0), inf('b', 'allies', 4, 0), inf('e', 'axis', 20, 8)],
  });
  assert.equal(g.medalCount('allies'), 0, 'pas encore le début d\'un tour allié');
  g.endMovePhase(); g.endTurn(); // tour de l'Axe
  assert.equal(g.medalCount('allies'), 0);
  g.hands.axis.push({ id: 'k', orders: { any: 1 } }); g.playCard('axis', 'k'); g.activate([]); g.endMovePhase(); g.endTurn();
  assert.equal(g.medalCount('allies'), 1, 'condition remplie au début du tour allié');
  g._lose(g.unit('b'), 4, 'axis');
  assert.equal(g.medals.axis, 1);
  assert.equal(g.medalCount('allies'), 0, 'une ville quittée : médaille perdue');
});

test('zone à la majorité absolue', () => {
  const hexes = [{ x: 2, y: 0 }, { x: 4, y: 0 }, { x: 6, y: 0 }, { x: 8, y: 0 }, { x: 10, y: 0 }];
  const g = mk({ zoneObjectives: [{ id: 'z', side: 'allies', hexes, majority: true }], units: [inf('a', 'allies', 2, 0), inf('b', 'allies', 4, 0), inf('e', 'axis', 20, 8)] });
  assert.equal(g.medalCount('allies'), 0, '2 sur 5 : pas la majorité');
  g.move('b', 6, 0); // reste 2 hexagones
  g.units.push({ ...g.unit('a'), id: 'c', x: 8, y: 0 });
  assert.equal(g.medalCount('allies'), 1, '3 sur 5');
});

test('verger : mêmes règles que la forêt', async () => {
  const { TERRAINS } = await import('../src/engine/data/terrains.js');
  const { name: _a, ...o } = TERRAINS.orchard, { name: _b, ...f } = TERRAINS.forest;
  assert.deepEqual(o, f);
});

test('zone « most » : plus d\'hexagones que l\'adversaire (Ponyri), personne à égalité', () => {
  const hexes = [{ x: 2, y: 0 }, { x: 4, y: 0 }, { x: 6, y: 0 }, { x: 8, y: 0 }, { x: 10, y: 0 }];
  const z = (side) => ({ id: side, side, hexes, most: true, medals: 2 });
  const g = mk({ zoneObjectives: [z('allies'), z('axis')], units: [inf('a', 'allies', 2, 0), inf('b', 'allies', 1, 1), inf('e', 'axis', 20, 8)] });
  assert.deepEqual([g.medalCount('allies'), g.medalCount('axis')], [2, 0], '1 contre 0');
  g.units.push({ ...g.unit('e'), id: 'f', x: 10, y: 0 });
  assert.deepEqual([g.medalCount('allies'), g.medalCount('axis')], [0, 0], '1 partout');
  g.units.push({ ...g.unit('e'), id: 'h', x: 8, y: 0 });
  assert.deepEqual([g.medalCount('allies'), g.medalCount('axis')], [0, 2], '1 contre 2');
});

test('église : règles de la ville, et le premier drapeau est ignoré', async () => {
  const { TERRAINS } = await import('../src/engine/data/terrains.js');
  const { name: _a, ignoreFirstFlag, ...c } = TERRAINS.church, { name: _b, ...v } = TERRAINS.village;
  assert.deepEqual(c, v);
  const g = mk({ hexes: [{ x: 2, y: 0, terrain: 'church' }], units: [inf('a', 'allies', 2, 0), inf('e', 'axis', 20, 8)] });
  assert.ok(ignoreFirstFlag);
  assert.equal(g._ignoredFlags(g.unit('a')), 1);
});

test('airstrikeAsBarrage : l\'Attaque aérienne se joue en Tir de barrage (Vetko)', () => {
  const g = new Game({ handSize: { allies: 0, axis: 0 }, medalsToWin: 6, firstPlayer: 'axis', rules: { airstrikeAsBarrage: true }, units: [inf('a', 'allies', 2, 0), inf('e', 'axis', 20, 8)] },
    { rng: makeRng(1), deck: makeDeck() });
  assert.ok(!g.deck.some((c) => c.effect === 'airstrike'));
  const card = g.deck.find((c) => c.name.startsWith('Attaque aérienne'));
  g.hands.axis.push(card); g.playCard('axis', card.id);
  assert.equal(g.pending.kind, 'barrage');
});

test('pont d\'Arnhem : une unité en retraite ne quitte le pont que par ses extrémités', () => {
  const sc = JSON.parse(readFileSync(new URL('../scenarios/arnhem-bridge.json', import.meta.url), 'utf8'));
  const at = (x, y, side) => { const g = new Game({ ...sc, units: [inf('a', side, x, y), inf('e', side === 'axis' ? 'allies' : 'axis', 24, 8)] }, { rng: makeRng(1) }); return (n) => g._retreatOptions(g.unit('a'), n); };
  const keys = (o) => o.dests.map((d) => `${d.x},${d.y}`).sort();
  assert.deepEqual(keys(at(14, 4, 'allies')(1)), ['13,5'], 'milieu : seulement le long du pont');
  assert.deepEqual(keys(at(13, 5, 'allies')(1)), ['12,6'], 'extrémité sud');
  assert.deepEqual(keys(at(15, 3, 'axis')(1)), ['16,2'], 'extrémité nord');
});

test('réponses du 26/12/2026 : Halfaya, haies, barges de Juno, pont de la Seulles, Toulon', () => {
  const load = (id) => JSON.parse(readFileSync(new URL(`../scenarios/${id}.json`, import.meta.url), 'utf8'));
  assert.equal(load('passe-d-halfaya').rules.exit.side, 'axis');
  assert.deepEqual(load('securing-the-flank').hexes.filter((h) => h.terrain === 'bocage').map((h) => [h.x, h.y]), [[21, 1], [22, 2]]);
  assert.ok(load('toulon').units.every((u) => (u.nation === 'us') === (u.side === 'allies')));
  const j = new Game(load('juno-beach'), { rng: makeRng(1) });
  assert.equal(j.barges.length, 4); assert.ok(j.barges.every((b) => j.isAboard(j.unitAt(b.x, b.y))));
  for (const [id, x, y] of [['jourj-juno', 15, 11], ['jourj-gold', 21, 5]]) {
    const s = load(id); assert.deepEqual(s.rules.bridgeMedal.hexes, [[x, y]]);
    const h = s.hexes.find((q) => q.x === x && q.y === y);
    assert.equal(h.terrain, 'river'); assert.ok(h.ford && !h.obstacles?.length); assert.ok(!s.units.some((u) => u.x === x && u.y === y), 'rien sur l\'hexagone');
  }
});
