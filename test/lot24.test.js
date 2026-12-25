// Règles ajoutées avec les 22 scénarios de la v0.24.0 (outils/scenarios/lot_v024.py).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Game } from '../src/engine/game.js';
import { makeRng } from '../src/engine/rng.js';
import { makeTestDeck } from '../src/engine/cards.js';
import { hexSheet } from '../src/ui/rules-text.js';
import { inf, arm, art } from './helpers.js';

function mk(sc, turn = 'allies') {
  const g = new Game({ handSize: { allies: 0, axis: 0 }, medalsToWin: 6, firstPlayer: turn, ...sc }, { rng: makeRng(1), deck: makeTestDeck() });
  g.hands[turn].push({ id: 'c', orders: { any: 20 } });
  g.playCard(turn, 'c');
  g.activate(g.units.filter((u) => u.side === turn).map((u) => u.id));
  return g;
}
const goes = (g, id, x, y) => g.legalMoves(id).some((m) => m.x === x && m.y === y);
const load = (id) => JSON.parse(readFileSync(new URL(`../scenarios/${id}.json`, import.meta.url)));

test('fossé antichar et lac de sel : blindés arrêtés, infanterie et artillerie comme en plaine', () => {
  for (const terrain of ['ditch', 'saltLake']) {
    const g = mk({ units: [arm('t', 'allies', 4, 4), inf('i', 'allies', 4, 6), art('c', 'allies', 8, 4), inf('e', 'axis', 24, 0)], hexes: [{ x: 6, y: 4, terrain }, { x: 5, y: 5, terrain }] });
    assert.equal(goes(g, 't', 6, 4), false);
    assert.equal(goes(g, 't', 5, 5), false);
    assert.equal(goes(g, 'i', 5, 5), true);
    assert.equal(goes(g, 'i', 6, 4), true); // aucun arrêt : 2 hexagones de suite
    assert.equal(goes(g, 'c', 6, 4), true);
    assert.equal(g._canTakeGround(g.unit('t'), { x: 6, y: 4 }), false);
    assert.equal(g._canTakeGround(g.unit('i'), { x: 5, y: 5 }), true);
  }
});

test('ruines urbaines : infanterie seulement, arrêt, pas de combat en entrant, un drapeau ignoré', () => {
  const g = mk({ units: [arm('t', 'allies', 4, 4), inf('i', 'allies', 4, 6), art('c', 'allies', 6, 6), inf('e', 'axis', 7, 5)], hexes: [{ x: 5, y: 5, terrain: 'ruins' }] });
  assert.equal(goes(g, 't', 5, 5), false);
  assert.equal(goes(g, 'c', 5, 5), false);
  g.move('i', 5, 5);
  assert.equal(g.unit('i').cannotFight, true);
  assert.equal(g._ignoredFlags(g.unit('i')), 1);
});

test('cimetière : seul effet, un drapeau ignoré', () => {
  const g = mk({ units: [inf('i', 'allies', 4, 6), inf('e', 'axis', 24, 0)], hexes: [{ x: 5, y: 5, terrain: 'cemetery' }] });
  assert.equal(goes(g, 'i', 6, 4), true);
  g.move('i', 5, 5);
  assert.equal(g.unit('i').cannotFight, false);
  assert.equal(g._ignoredFlags(g.unit('i')), 1);
});

test('gué réservé (la Roer) : infanterie alliée seulement, blindés et Axe bloqués', () => {
  const sc = { units: [arm('t', 'allies', 4, 6), inf('i', 'allies', 6, 6), inf('e', 'axis', 6, 4)], hexes: [3, 5, 7].map((x) => ({ x, y: 5, terrain: 'river', ford: true, fordFor: 'allies' })) };
  const g = mk(sc);
  assert.equal(goes(g, 't', 5, 5), false);
  assert.equal(goes(g, 'i', 5, 5), true);
  assert.equal(goes(mk(sc, 'axis'), 'e', 5, 5), false);
});

test('sortie : 2 médailles à plein effectif, 1 sinon (Petite Saturne)', () => {
  const g = mk({ units: [inf('i', 'allies', 0, 0), { ...inf('j', 'allies', 24, 0) }, inf('e', 'axis', 12, 8)], rules: { exit: { side: 'allies', hexes: [[0, 0], [24, 0]], medals: 1, fullStrengthMedals: 2 } } });
  g.unit('j').figs = 2;
  g.exitBoard('i'); assert.equal(g.medals.allies, 2);
  g.exitBoard('j'); assert.equal(g.medals.allies, 3);
});

test('Le Chaudron : seul le premier leurre révélé rapporte une médaille, conservée par la sauvegarde', () => {
  const g = mk({ units: [inf('i', 'axis', 4, 4), inf('j', 'axis', 10, 4), inf('e', 'allies', 24, 8)], hexes: [{ x: 5, y: 5, obstacles: ['mines'] }, { x: 11, y: 5, obstacles: ['mines'] }], rules: { mines: 'allies', decoyMedal: { side: 'axis', medals: 1 } } }, 'axis');
  g.mines['5,5'].v = 0; g.mines['11,5'].v = 0;
  assert.ok(JSON.stringify(hexSheet(g, 5, 5)).includes('Voie de ravitaillement'));
  g.move('i', 5, 5); assert.equal(g.medalCount('axis'), 1);
  const c = g.clone();
  c.move('j', 11, 5); assert.equal(c.medalCount('axis'), 1);
});

test('médaille obligatoire : pas de victoire sans la Grande Cabane', () => {
  const g = mk({ medalsToWin: 2, units: [inf('i', 'axis', 4, 6), inf('e', 'allies', 24, 0)], objectives: [{ id: 'cabane', name: 'Cabane', side: 'axis', x: 5, y: 7, permanent: true }], rules: { mustHold: { side: 'axis', id: 'cabane' } } }, 'axis');
  g.medals.axis = 3; g._checkVictory();
  assert.equal(g.winner ?? null, null);
  g.move('i', 5, 7);
  assert.equal(g.winner, 'axis');
});

test('Furia Francese pour les deux camps (Libreville), pas pour les unités à écusson', () => {
  const g = new Game(load('libreville'), { rng: makeRng(1), deck: makeTestDeck() });
  assert.ok(g.units.filter((u) => u.type === 'infantry' && !u.badge).every((u) => g._isFrenchInf(u)));
  assert.ok(g.units.filter((u) => u.badge).every((u) => !g._isFrenchInf(u)));
});

test('Rethymno : la colline A se gagne au début du tour allemand quand aucun Britannique n\'y est', () => {
  const g = new Game(load('airdrop-rethymno'), { rng: makeRng(1), deck: makeTestDeck() });
  const held = (id) => ['axis', 'allies'].some((s) => g.objectivesHeld(s).some((o) => o.id === id));
  assert.equal(held('colline-a'), false);
  assert.equal(held('colline-b-allies'), true); // 2 hexagones sur 3 au départ
  g.units = g.units.filter((u) => !((u.x === 3 || u.x === 5) && u.y === 3));
  g._updateObjectives(); assert.equal(held('colline-a'), false);
  g._finishTurn('axis'); assert.equal(held('colline-a'), false);
  g._finishTurn('allies'); assert.equal(held('colline-a'), true);
  const p = g.units.find((u) => u.badge === 'resistance'); p.x = 4; p.y = 4; // partisan grec : ne compte pas
  g._updateObjectives(); assert.equal(held('colline-a'), true);
  p.nation = 'gb'; g._updateObjectives(); assert.equal(held('colline-a'), false);
});

test('Prison Valley : la station de radio reste acquise, les villes non', () => {
  const g = new Game(load('prison-valley'), { rng: makeRng(1), deck: makeTestDeck() });
  const [a, b] = g.units.filter((u) => u.side === 'axis');
  Object.assign(a, { x: 0, y: 6 }); Object.assign(b, { x: 14, y: 6 });
  const ids = () => g.objectivesHeld('axis').map((o) => o.id).filter((i) => i === 'radio' || i === 'galatos').sort();
  g._updateObjectives(); assert.deepEqual(ids(), []);
  g._finishTurn('axis'); g._finishTurn('allies'); assert.deepEqual(ids(), ['galatos', 'radio']);
  a.x = 2; a.y = 6; b.x = 12; b.y = 6; g._updateObjectives(); assert.deepEqual(ids(), ['radio']);
});

test('oueds des nouvelles cartes : chaque ouverture mène à un voisin, et deux oueds joints communiquent', () => {
  for (const id of ['djebel-djaffa-2', 'point-175']) {
    const w = load(id).hexes.filter((h) => h.terrain === 'wadi');
    for (const h of w) {
      assert.equal(h.openings.length, 2);
      for (const [x, y] of h.openings) {
        assert.ok([[2, 0], [-2, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]].some(([dx, dy]) => h.x + dx === x && h.y + dy === y));
        const n = w.find((o) => o.x === x && o.y === y);
        if (n) assert.ok(n.openings.some(([a, b]) => a === h.x && b === h.y), `${id} ${h.x},${h.y}`);
      }
    }
  }
});
