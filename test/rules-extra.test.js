// Règles de scénario ajoutées avec les scénarios 5–16 (falaise, colline haute, pont, Rhin, pioche, victoire immédiate…).
import test from 'node:test';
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
