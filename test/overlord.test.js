// Plateau Overlord (26 × 9) : largeur réglable par le champ `cols` du scénario.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Game } from '../src/engine/game.js';
import { makeRng } from '../src/engine/rng.js';
import { deckFor } from '../src/engine/cards.js';
import { allHexes, isValid, neighbors, retreatNeighbors, sectionsOf, sectionsFor, sectionLines, boardDims } from '../src/engine/hex.js';
import { recordActions, replay } from '../src/remote.js';
import { Ai } from '../src/ai/ai.js';

const SC = JSON.parse(readFileSync(new URL('../scenarios/essai-04.json', import.meta.url)));
const D = boardDims({ cols: 26 });

test('Overlord : 5 rangées de 26 et 4 de 25, bords', () => {
  assert.equal(allHexes(D).length, 5 * 26 + 4 * 25);
  assert.ok(isValid(50, 0, D) && isValid(49, 1, D) && !isValid(51, 1, D) && !isValid(52, 0, D) && !isValid(50, 0));
  assert.equal(neighbors(25, 3, D).length, 6); // la couture entre les deux plateaux
  assert.equal(neighbors(50, 0, D).length, 2);
  assert.equal(retreatNeighbors(50, 4, 'bottom', D).length, 1);
  assert.equal(new Game({}).hexes.length, 113); // le plateau habituel ne change pas
});
test('Overlord : sections symétriques, vues de chaque camp', () => {
  assert.deepEqual(sectionLines(), [7, 17]); assert.deepEqual(sectionLines(D), [17, 33]);
  const count = (s) => allHexes(D).filter((h) => sectionsOf(h.x, h.y, D).includes(s)).length;
  assert.equal(count('left'), count('right'));
  assert.deepEqual(sectionsOf(17, 1, D), ['left', 'center']); assert.deepEqual(sectionsOf(33, 1, D), ['center', 'right']);
  assert.deepEqual(sectionsFor(48, 0, 'top', D), ['left']); assert.deepEqual(sectionsFor(48, 8, 'bottom', D), ['right']);
});
test('Overlord : déplacement, tir et retraite passent la couture', () => {
  const g = new Game({ cols: 26, firstPlayer: 'allies', units: [
    { id: 'a', side: 'allies', type: 'armor', x: 22, y: 4 }, { id: 'e', side: 'axis', type: 'infantry', x: 30, y: 4 }, { id: 'r', side: 'axis', type: 'infantry', x: 50, y: 4 }] }, { rng: makeRng(1) });
  g.hands.allies.push({ id: 'k', kind: 'tactic', orders: { any: 9 } }); g.playCard('allies', 'k');
  g.activate(['a']);
  assert.ok(g.reachable('a').has('28,4')); // 3 hexagones, de l'autre côté de la couture
  assert.equal(g.lineOfSight(g.unit('a'), g.unit('e')), true);
  assert.ok(g._retreatOptions(g.unit('r'), 2).dests.every((d) => d.y === 2 && d.x >= 46 && d.x <= 50));
});
test("essai-04 : l'IA joue une partie, rejouée à l'identique", () => {
  const start = () => new Game(SC, { rng: makeRng(4), deck: deckFor(SC) });
  const a = start(), log = []; assert.equal(a.units.length, SC.units.length);
  recordActions(a, log);
  const ais = { allies: new Ai(a, 'allies', makeRng(1)), axis: new Ai(a, 'axis', makeRng(2)) };
  for (let i = 0; i < 150 && !a.winner; i++) ais[a.actor()].step();
  const b = start(); replay(b, JSON.parse(JSON.stringify(log)));
  assert.deepEqual(b.serialize(), a.serialize());
});
