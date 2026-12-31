// Règles Overlord (rules.overlord) : cartes données aux généraux, prise d'initiative, fin de tour. Voir src/engine/overlord.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/engine/game.js';
import { makeRng } from '../src/engine/rng.js';
import { makeOverlordDeck } from '../src/engine/cards.js';
import { halfSections, boardDims } from '../src/engine/hex.js';
import { readFileSync } from 'node:fs';
import { deckFor } from '../src/engine/cards.js';
import { objectiveText } from '../src/ui/rules-text.js';
import { recordActions, replay } from '../src/remote.js';
import { Ai } from '../src/ai/ai.js';

const D = boardDims({ cols: 26 });
const DECK = makeOverlordDeck();
const inf = (id, side, x, y, o = {}) => ({ id, side, type: 'infantry', x, y, ...o });
/** Partie d'essai : Alliés en bas ; `names` = cartes de la main (d'après leur nom). */
function setup(names, units, rules = {}, hand = 8) {
  const g = new Game({ cols: 26, firstPlayer: 'allies', handSize: { allies: hand, axis: hand }, rules: { overlord: true, ...rules },
    units: units ?? [inf('a1', 'allies', 2, 8), inf('a2', 'allies', 12, 8), inf('b1', 'allies', 20, 8), inf('b2', 'allies', 30, 8), inf('c1', 'allies', 38, 8), inf('c2', 'allies', 46, 8),
      inf('x1', 'axis', 2, 0), inf('y1', 'axis', 24, 0), inf('z1', 'axis', 46, 0)] }, { rng: makeRng(3), deck: makeOverlordDeck() });
  g.hands.allies = names.map((n, i) => ({ ...DECK.filter((c) => c.name.startsWith(n))[0], id: `h${i}` }));
  return g;
}
const give = (g, ...l) => g.giveOrders(l.map(([i, to, o]) => ({ id: `h${i}`, to, ...o })));

test('Overlord : 120 cartes, six sections', () => {
  assert.equal(DECK.length, 120); assert.equal(new Set(DECK.map((c) => c.id)).size, 120);
  assert.deepEqual(halfSections(7, 1, D), [0, 1]); assert.deepEqual(halfSections(17, 1, D), [1, 2]); assert.deepEqual(halfSections(25, 1, D), [2, 3]);
  assert.deepEqual(halfSections(43, 1, D), [4, 5]); assert.deepEqual(halfSections(50, 0, D), [5]); assert.deepEqual(halfSections(0, 0, D), [0]);
});
test('Overlord : répartition des cartes', () => {
  const g = setup(['Attaque (flanc gauche)', 'Accrochage (flanc gauche)', 'Reconnaissance en force', 'Ordre du QG', 'Tir de barrage', 'Encerclement', 'Embuscade', 'Action héroïque']);
  const ok = (...l) => g.ovError(l.map(([i, to]) => ({ id: `h${i}`, to }))) === null;
  assert.ok(ok([0, 'left'], [1, 'left'], [3, 'center']));
  assert.ok(!ok([0, 'center'])); // mauvaise section
  assert.ok(ok([2, 'center']) && ok([2, 'right']));
  assert.ok(!ok([0, 'left'], [2, 'left'])); // plusieurs flèches : pas de seconde carte
  assert.ok(!ok([0, 'left'], [3, 'left'])); // carte Tactique : pas de seconde carte
  assert.ok(!ok([5, 'center']) && ok([5, 'left']) && ok([5, 'right']));
  assert.ok(!ok([4, 'left']) && ok([4, 'chief'], [0, 'left'], [3, 'right']));
  assert.ok(!ok([6, 'left']) && !ok([7, 'chief'], [0, 'left']) && ok([7, 'chief']));
  assert.ok(!ok([0, 'left'], [1, 'left'], [3, 'center'], [2, 'right'])); // 3 au plus
  g.hands.allies.length = 3;
  assert.ok(!ok([0, 'left'], [1, 'left'], [2, 'right']) && ok([0, 'left'], [2, 'right'])); // toujours une carte en main
  assert.throws(() => g.playCard('allies', 'h0'));
});
test('Overlord : une carte Section vaut pour une seule des deux sections du général, la seconde carte pour l\'autre', () => {
  const g = setup(['Attaque (flanc gauche)', 'Accrochage (flanc gauche)', 'Ordre du QG', 'Embuscade']);
  give(g, [0, 'left'], [1, 'left']);
  assert.ok(g.canActivate(['a1']) && g.canActivate(['a2']) && !g.canActivate(['a1', 'a2']) && !g.canActivate(['b1']));
  g.activate(['a1']);
  assert.equal(g.phase, 'activate'); // seconde carte
  assert.ok(g.canActivate(['a2']) && !g.canActivate(['a1']));
  g.activate(['a2']);
  assert.equal(g.pending.type, 'initiative'); assert.equal(g.pending.to, 'center');
  g.initiative(false); assert.equal(g.pending.to, 'right'); g.initiative(false);
  assert.equal(g.phase, 'move');
  g.move('a1', 2, 6); g.move('a2', 12, 6); g.endMovePhase(); // tous les déplacements, puis les combats
  const n = g.hands.allies.length;
  g.endTurn();
  assert.equal(g.hands.allies.length, n + 2); assert.equal(g.turn, 'axis'); assert.equal(g.discard.length, 2);
});
test('Overlord : Reconnaissance en force et Attaque frontale, dans les deux sections', () => {
  const g = setup(['Reconnaissance en force', 'Embuscade', 'Embuscade'], [inf('a1', 'allies', 2, 8), inf('a2', 'allies', 4, 8), inf('a3', 'allies', 12, 8), inf('m', 'allies', 7, 7), inf('x', 'axis', 2, 0)]);
  give(g, [0, 'left']);
  assert.ok(g.canActivate(['a1', 'a3']) && !g.canActivate(['a1', 'a2']) && g.canActivate(['a1', 'm']) && !g.canActivate(['a1', 'a3', 'm']));
});
test('Overlord : pioche de 3 cartes après une Reconnaissance, sans dépasser la main de départ', () => {
  const turn = (hand) => {
    const g = setup(['Reconnaissance (centre)', 'Embuscade', 'Embuscade'], undefined, { reconMedal: 'allies' }, hand);
    give(g, [0, 'center']); g.activate(['b1']);
    while (g.phase === 'initiative') g.initiative(false);
    g.endMovePhase(); g.endTurn();
    return g;
  };
  assert.equal(turn(8).hands.allies.length, 5); assert.equal(turn(4).hands.allies.length, 4);
  assert.equal(turn(8).medals.allies, 1); // Hauteurs de Seelow
});
test('Overlord : contre-attaque par le général d\'en face, dans la même section', () => {
  const g = setup(['Accrochage (flanc gauche)', 'Embuscade']);
  give(g, [0, 'left']); g.activate(['a1']);
  while (g.phase === 'initiative') g.initiative(false);
  g.endTurn();
  g.hands.axis = [{ ...DECK.find((c) => c.effect === 'counter'), id: 'k' }, { ...DECK[0], id: 'k2' }];
  assert.deepEqual(g.ovWays(g.hands.axis[0]).map((w) => w.to), ['right']); // le flanc droit de l'Axe fait face au flanc gauche allié
  g.giveOrders([{ id: 'k', to: 'right', src: 0 }]);
  assert.ok(g.canActivate(['x1']) && !g.canActivate(['z1']) && !g.canActivate(['y1']));
  g.unit('x1').x = 12; assert.ok(!g.canActivate(['x1'])); // l'autre section du général
});
test('Overlord : Action héroïque, 4 dés par général', () => {
  const g = setup(['Action héroïque', 'Embuscade', 'Embuscade']);
  g.rng = { ...g.rng }; g.rollDice = (n) => { assert.equal(n, 4); return ['infantry', 'flag', 'flag', 'flag']; };
  give(g, [0, 'chief']);
  for (const [bad, id] of [['b1', 'a1'], ['a2', 'b1'], ['a1', 'c1']]) { assert.ok(!g.canActivate([bad])); g.activate([id]); }
  assert.equal(g.phase, 'move'); assert.equal(g.unit('c1').bonusDice, 1);
});
test('Overlord : prise d\'initiative', () => {
  const start = () => { const g = setup(['Attaque (centre)', 'Embuscade', 'Embuscade']); give(g, [0, 'center']); g.activate(['b1']); return g; };
  let g = start();
  assert.equal(g.pending.to, 'left');
  g.initiative(true, 'infantry'); assert.ok(g.canActivate(['a1']) && !g.canActivate(['a1', 'a2']) && !g.canActivate(['c1']));
  g.activate(['a1']); assert.equal(g.pending.to, 'right');
  g.initiative(true, 'armor'); assert.equal(g.phase, 'move'); // aucun blindé : sans effet
  g = start(); g.initiative(true, 'grenade');
  assert.deepEqual(g.initiativeUnits().map((u) => u.id), ['a1', 'a2']);
  g.initiativeUnit('a2'); assert.equal(g.unit('a2').figs, 3); assert.ok(g.unit('a2').cannotFight);
  g = start(); g.unit('a2').y = 6; g.initiative(true, 'flag');
  assert.deepEqual(g.initiativeUnits().map((u) => u.id), ['a2']); // a1 est sur le bord : elle ne peut pas reculer
  g.initiativeUnit('a2'); assert.equal(g.phase, 'retreat'); assert.equal(g.actor(), 'allies');
  const c = new Game(g.scenario, { rng: makeRng(1) }); c.restore(g.serialize()); assert.deepEqual(c.serialize(), g.serialize());
  g.chooseRetreat(g.pending.options.dests[0]); assert.equal(g.pending.to, 'right');
  g = start(); g.initiative(true, 'flag'); g.initiativeUnit('a1'); assert.equal(g.unit('a1').figs, 3); assert.equal(g.pending.to, 'right'); // recul impossible : une perte
});
test('Overlord : l\'IA joue plusieurs tours', () => {
  const g = setup([], undefined, {}, 8);
  for (const s of ['allies', 'axis']) while (g.hands[s].length < 8) g._draw(s);
  const ais = { allies: new Ai(g, 'allies', makeRng(1)), axis: new Ai(g, 'axis', makeRng(2)) };
  for (let i = 0; i < 400 && !g.winner && g.turnCount < 8; i++) ais[g.actor()].step();
  assert.ok(g.winner || g.turnCount >= 8, `bloqué en phase ${g.phase}`);
});

const scenario = (id) => JSON.parse(readFileSync(new URL(`../scenarios/${id}.json`, import.meta.url)));
for (const id of ['omaha-overlord', 'prokhorovka', 'peleliu', 'seelow', 'stalingrad-1er-assaut']) test(`${id} : l'IA joue, et la partie se rejoue à l'identique`, () => {
  const sc = scenario(id), start = () => new Game(sc, { rng: makeRng(5), deck: deckFor(sc), combatCards: 'winter', air: true });
  const a = start(), log = [];
  assert.equal(a.deck.length + a.hands.allies.length + a.hands.axis.length, 120);
  assert.ok(!a.combat && !a.air); // ni cartes Combat, ni avions en Overlord
  assert.equal(a.hands.axis.length, sc.handSize.axis);
  recordActions(a, log);
  const ais = { allies: new Ai(a, 'allies', makeRng(1)), axis: new Ai(a, 'axis', makeRng(2)) };
  for (let i = 0; i < 120 && !a.winner; i++) ais[a.actor()].step();
  assert.ok(a.turnCount > 3 || a.winner);
  const b = start(); replay(b, JSON.parse(JSON.stringify(log)));
  assert.deepEqual(b.serialize(), a.serialize());
});
test('Omaha Beach (Overlord) : villes, sortie par le bord, Reconnaissance en Tir de barrage', () => {
  const sc = scenario('omaha-overlord'), g = new Game(sc, { rng: makeRng(5), deck: deckFor(sc) });
  assert.equal(g.objectives.length, 8);
  const c = { ...DECK.find((q) => q.drawTwo), id: 'r' };
  g.hands.axis = [c, { ...c, id: 's' }];
  assert.ok(g.ovWays(c).some((w) => w.asBarrage && w.to === 'chief'));
  g.giveOrders([{ id: 'r', to: 'chief', asBarrage: true }]);
  assert.equal(g.pending.kind, 'barrage'); assert.equal(g.pending.star, false);
  assert.ok(g.strikeCandidates().length > 20);
  g.unit('a1').x = 0; g.unit('a1').y = 0; assert.equal(g.medalCount('allies'), 1);
  assert.ok(g.isExitHex(14, 0, 'allies') && !g.isExitHex(14, 0, 'axis'));
});
test('Hauteurs de Seelow : groupes de collines, villages, médailles', () => {
  const sc = scenario('seelow'), g = new Game(sc, { rng: makeRng(5), deck: deckFor(sc) });
  assert.equal(g.medalCount('axis'), 2); assert.equal(g.medalCount('allies'), 0);
  const o = g.objectives.find((q) => q.id === 'coteaux-gauche');
  assert.match(objectiveText(o), /adversaire n'en a aucune/);
  g.units = g.units.filter((u) => u.side === 'allies' || !o.hexes.some((h) => h.x === u.x && h.y === u.y));
  assert.equal(g._objOccupied(o, 'allies'), false);
  Object.assign(g.unit('a1'), { x: 7, y: 3 }); assert.equal(g._objOccupied(o, 'allies'), true);
  Object.assign(g.units.find((u) => u.side === 'axis'), { x: 5, y: 3 }); assert.equal(g._objOccupied(o, 'allies'), false);
});
test('Peleliu : Gung-Ho ! une fois par tour', () => {
  const sc = scenario('peleliu'), g = new Game(sc, { rng: makeRng(5), deck: deckFor(sc) });
  const pick = (n, id) => ({ ...DECK.find((c) => c.name === n), id });
  g.hands.allies = [pick('Accrochage (centre)', 'k'), pick('Reconnaissance (flanc droit)', 'l'), pick('Infiltration', 'm'), pick('Embuscade', 'n')];
  g.giveOrders([{ id: 'k', to: 'center' }, { id: 'l', to: 'right' }, { id: 'm', to: 'left' }]);
  assert.equal(g.orders.any, 2); g.activate(g.autoActivation()); // Infiltration : 2 unités au lieu d'une
  const three = g.autoActivation(); assert.equal(three.length, 3); g.activate(three);
  assert.equal(g.autoActivation().length, 1); // le bonus est utilisé
});
