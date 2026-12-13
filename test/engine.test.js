import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  allHexes, neighbors, distance, isValid, sectionsOf, fromRowCol, toRowCol,
} from '../src/engine/hex.js';
import { Game } from '../src/engine/game.js';
import { makeTestDeck } from '../src/engine/cards.js';
import { makeRng } from '../src/engine/rng.js';
import { readFileSync } from 'node:fs';
import { setup, inf, arm, art, toCombat, reach } from './helpers.js';

// Rappel : une coordonnée (x,y) n'existe que si x+y est pair.
// Diagonale « haut-gauche » : (x-d, y-d) est à distance d de (x,y), sans hexagone « sur le bord ».
const dice = (g, a, t) => g.legalTargets(a).find((x) => x.targetId === t)?.dice;
const scenario = () => JSON.parse(readFileSync(new URL('../scenarios/essai-01.json', import.meta.url)));

// ------------------------------------------------------------------ plateau
test('plateau : 5 rangées de 13 + 4 rangées de 12 = 113 hexagones', () => {
  assert.equal(allHexes().length, 5 * 13 + 4 * 12);
});

test('voisinage et distance', () => {
  assert.equal(neighbors(12, 4).length, 6);
  assert.equal(neighbors(0, 0).length, 2); // coin
  assert.equal(neighbors(0, 2).length, 3); // bord gauche
  assert.equal(distance({ x: 12, y: 4 }, { x: 12, y: 2 }), 2);
  assert.equal(distance({ x: 0, y: 0 }, { x: 24, y: 0 }), 12);
  assert.ok(!isValid(1, 0));
  assert.deepEqual(toRowCol(...Object.values(fromRowCol(3, 5))), { row: 3, col: 5 });
});

test('sections : l\'hexagone sur le pointillé appartient aux deux sections', () => {
  assert.deepEqual(sectionsOf(7, 3), ['left', 'center']);
  assert.deepEqual(sectionsOf(17, 5), ['center', 'right']);
  assert.deepEqual(sectionsOf(6, 4), ['left']);
  assert.deepEqual(sectionsOf(12, 4), ['center']);
});

// ------------------------------------------------------------------ dés et portées
test('infanterie : 3, 2, 1 dés à 1, 2, 3 hexagones, rien au-delà', () => {
  for (const [d, expected] of [[1, 3], [2, 2], [3, 1]]) {
    const g = setup({ units: [inf('a', 'allies', 12, 6), inf('t', 'axis', 12 - d, 6 - d)] });
    toCombat(g);
    assert.equal(dice(g, 'a', 't'), expected, `distance ${d}`);
  }
  const far = setup({ units: [inf('a', 'allies', 12, 6), inf('t', 'axis', 8, 2)] });
  toCombat(far);
  assert.equal(dice(far, 'a', 't'), undefined);
});

test('blindés : toujours 3 dés jusqu\'à 3 hexagones', () => {
  for (const d of [1, 2, 3]) {
    const g = setup({ units: [arm('a', 'allies', 12, 6), inf('t', 'axis', 12 - d, 6 - d)] });
    toCombat(g);
    assert.equal(dice(g, 'a', 't'), 3);
  }
});

test('artillerie : 3,3,2,2,1,1 jusqu\'à 6 hexagones, sans ligne de mire', () => {
  const expected = [3, 3, 2, 2, 1, 1];
  for (let d = 1; d <= 6; d++) {
    const g = setup({ units: [art('a', 'allies', 12, 8), inf('t', 'axis', 12 - d, 8 - d)] });
    toCombat(g);
    assert.equal(dice(g, 'a', 't'), expected[d - 1], `distance ${d}`);
  }
  // un obstacle sur la ligne ne gêne pas l'artillerie
  const g = setup({
    units: [art('a', 'allies', 12, 8), inf('t', 'axis', 8, 4)],
    hexes: [{ x: 10, y: 6, terrain: 'forest' }],
  });
  toCombat(g);
  assert.equal(dice(g, 'a', 't'), 2);
  // au-delà de 6 hexagones : hors de portée
  const far = setup({ units: [art('a', 'allies', 12, 8), inf('t', 'axis', 0, 0)] });
  toCombat(far);
  assert.equal(dice(far, 'a', 't'), undefined);
});

// ------------------------------------------------------------------ protections de terrain
test('forêt : -1 dé contre l\'infanterie, -2 contre les blindés, rien contre l\'artillerie', () => {
  const hexes = [{ x: 12, y: 2, terrain: 'forest' }];
  let g = setup({ units: [inf('a', 'allies', 12, 4), inf('t', 'axis', 12, 2)], hexes });
  toCombat(g); assert.equal(dice(g, 'a', 't'), 1); // à 2 hexagones : 2 dés - 1
  g = setup({ units: [inf('a', 'allies', 11, 3), inf('t', 'axis', 12, 2)], hexes });
  toCombat(g); assert.equal(dice(g, 'a', 't'), 2); // contact : 3 - 1
  g = setup({ units: [arm('a', 'allies', 11, 3), inf('t', 'axis', 12, 2)], hexes });
  toCombat(g); assert.equal(dice(g, 'a', 't'), 1); // 3 - 2
  g = setup({ units: [art('a', 'allies', 11, 3), inf('t', 'axis', 12, 2)], hexes });
  toCombat(g); assert.equal(dice(g, 'a', 't'), 3);
});

test('colline : -1 dé depuis la plaine, aucun malus entre collines', () => {
  const hexes = [{ x: 12, y: 2, terrain: 'hill' }];
  let g = setup({ units: [inf('a', 'allies', 11, 3), inf('t', 'axis', 12, 2)], hexes });
  toCombat(g); assert.equal(dice(g, 'a', 't'), 2);
  g = setup({ units: [inf('a', 'allies', 11, 3), inf('t', 'axis', 12, 2)], hexes: [...hexes, { x: 11, y: 3, terrain: 'hill' }] });
  toCombat(g); assert.equal(dice(g, 'a', 't'), 3);
});

test('village : un blindé qui attaque depuis un village a -2 dés', () => {
  const g = setup({ units: [arm('a', 'allies', 12, 4), inf('t', 'axis', 12, 2)], hexes: [{ x: 12, y: 4, terrain: 'village' }] });
  toCombat(g);
  assert.equal(dice(g, 'a', 't'), 1);
});

test('obstacles fixes : les protections ne se cumulent pas (bunker sur colline = -2 pour les blindés)', () => {
  const hexes = [{ x: 12, y: 2, terrain: 'hill', obstacles: ['bunker'] }];
  let g = setup({ units: [inf('a', 'allies', 11, 3), inf('t', 'axis', 12, 2)], hexes });
  toCombat(g); assert.equal(dice(g, 'a', 't'), 2);
  g = setup({ units: [arm('a', 'allies', 11, 3), inf('t', 'axis', 12, 2)], hexes });
  toCombat(g); assert.equal(dice(g, 'a', 't'), 1);
});

test('barbelés : l\'infanterie empêtrée combat avec 1 dé de moins ; les blindés les enlèvent', () => {
  const hexes = [{ x: 11, y: 5, obstacles: ['barbed'] }];
  let g = setup({ units: [inf('a', 'allies', 12, 6), inf('t', 'axis', 11, 3)], hexes });
  g.move('a', 11, 5); // 1 hexagone : l'unité peut encore combattre
  assert.equal(g.unit('a').inBarbed, true);
  toCombat(g);
  assert.equal(dice(g, 'a', 't'), 1); // 2 dés à distance 2, moins 1
  g = setup({ units: [arm('a', 'allies', 12, 6), inf('t', 'axis', 11, 3)], hexes });
  g.move('a', 11, 5);
  assert.equal(g.hasObstacle(11, 5, 'barbed'), false);
  toCombat(g);
  assert.equal(dice(g, 'a', 't'), 3);
});

test('barbelés : l\'infanterie peut les enlever au lieu de combattre', () => {
  const g = setup({ units: [inf('a', 'allies', 12, 6), inf('t', 'axis', 11, 3)], hexes: [{ x: 11, y: 5, obstacles: ['barbed'] }] });
  g.move('a', 11, 5);
  toCombat(g);
  g.removeBarbed('a');
  assert.equal(g.hasObstacle(11, 5, 'barbed'), false);
  assert.deepEqual(g.legalTargets('a'), []);
});

// ------------------------------------------------------------------ déplacements
test('infanterie : 1 hexagone + combat OU 2 hexagones sans combat', () => {
  let g = setup({ units: [inf('a', 'allies', 12, 6), inf('t', 'axis', 12, 2)] });
  g.move('a', 12, 4); // 2 hexagones
  toCombat(g);
  assert.equal(g.legalTargets('a').length, 0);
  g = setup({ units: [inf('a', 'allies', 12, 6), inf('t', 'axis', 12, 2)] });
  g.move('a', 11, 5); // 1 hexagone
  toCombat(g);
  assert.equal(g.legalTargets('a').length, 1);
});

test('forces spéciales : 2 hexagones ET combat', () => {
  const g = setup({ units: [inf('a', 'allies', 12, 6, { badge: 'ranger' }), inf('t', 'axis', 12, 2)] });
  g.move('a', 12, 4);
  toCombat(g);
  assert.equal(g.legalTargets('a').length, 1);
});

test('blindés : 3 hexagones puis combat ; artillerie : 1 hexagone OU combat', () => {
  let g = setup({ units: [arm('a', 'allies', 12, 8), inf('t', 'axis', 12, 2)] });
  assert.ok(reach(g, 'a').has('9,5')); // 3 pas en diagonale
  assert.ok(!reach(g, 'a').has('8,4')); // 4 pas
  g.move('a', 9, 5);
  toCombat(g);
  assert.equal(g.legalTargets('a').length, 1);
  g = setup({ units: [art('a', 'allies', 12, 8), inf('t', 'axis', 12, 4)] });
  assert.ok(!reach(g, 'a').has('12,6')); // 2 pas : trop loin
  assert.ok(reach(g, 'a').has('11,7'));
  g.move('a', 11, 7);
  toCombat(g);
  assert.equal(g.legalTargets('a').length, 0);
});

test('on ne peut ni traverser ni occuper un hexagone occupé', () => {
  const g = setup({ units: [arm('a', 'allies', 12, 6), inf('b', 'allies', 11, 5), inf('t', 'axis', 13, 5)] });
  const r = reach(g, 'a');
  assert.ok(!r.has('11,5') && !r.has('13,5'));
  assert.ok(r.has('14,4')); // contournement en 3 pas : (14,6) → (15,5) → (14,4)
  assert.ok(!r.has('12,4')); // inaccessible en 3 pas sans traverser
});

test('forêt : arrêt obligatoire et pas de combat ce tour-ci ; la Résistance combat quand même', () => {
  const hexes = [{ x: 11, y: 5, terrain: 'forest' }];
  let g = setup({ units: [inf('a', 'allies', 12, 6), inf('t', 'axis', 10, 4)], hexes });
  assert.ok(!reach(g, 'a').has('10,4')); // pas de traversée
  g.move('a', 11, 5);
  toCombat(g);
  assert.equal(g.legalTargets('a').length, 0);
  g = setup({ units: [inf('a', 'allies', 12, 6, { badge: 'resistance' }), inf('t', 'axis', 11, 3)], hexes });
  assert.equal(g.unit('a').figs, 3);
  g.move('a', 11, 5);
  toCombat(g);
  assert.equal(g.legalTargets('a').length, 1);
});

test('bocage : entrée seulement depuis un hexagone adjacent, sortie sur 1 hexagone', () => {
  const hexes = [{ x: 11, y: 5, terrain: 'bocage' }];
  let g = setup({ units: [arm('a', 'allies', 13, 7)], hexes });
  assert.ok(!reach(g, 'a').has('11,5')); // à 2 hexagones de départ : interdit
  g = setup({ units: [arm('a', 'allies', 12, 6)], hexes });
  assert.ok(reach(g, 'a').has('11,5')); // adjacent au départ : autorisé
  g = setup({ units: [arm('a', 'allies', 11, 5)], hexes });
  const r = reach(g, 'a');
  assert.ok(r.has('10,4') && r.has('12,4'));
  assert.ok(![...r].some((k) => distance({ x: 11, y: 5 }, { x: +k.split(',')[0], y: +k.split(',')[1] }) > 1));
});

test('rivière : infranchissable sauf sur un pont', () => {
  const hexes = [{ x: 12, y: 4, terrain: 'river' }, { x: 10, y: 4, terrain: 'river', obstacles: ['bridge'] }];
  const g = setup({ units: [arm('a', 'allies', 12, 6)], hexes });
  assert.ok(!reach(g, 'a').has('12,4'));
  const g2 = setup({ units: [arm('a', 'allies', 10, 6)], hexes });
  assert.ok(reach(g2, 'a').has('10,4'));
});

test('plage : 2 hexagones maximum, même pour les blindés ; mer : 1 hexagone', () => {
  const g = setup({ units: [arm('a', 'allies', 12, 8)], hexes: [{ x: 12, y: 6, terrain: 'beach' }] });
  for (const m of g.legalMoves('a')) {
    if (m.path.some((p) => p.x === 12 && p.y === 6)) assert.ok(m.steps <= 2);
  }
  assert.ok(reach(g, 'a').has('12,6'));
  const g2 = setup({ units: [arm('a', 'allies', 12, 8)], hexes: [{ x: 12, y: 8, terrain: 'sea' }] });
  for (const m of g2.legalMoves('a')) assert.equal(m.steps, 1);
});

test('antichars et bunkers : réservés à l\'infanterie', () => {
  const hexes = [{ x: 12, y: 6, obstacles: ['antitank'] }, { x: 14, y: 6, obstacles: ['bunker'] }];
  const g = setup({ units: [arm('a', 'allies', 12, 8), inf('b', 'allies', 14, 8)], hexes });
  assert.ok(!reach(g, 'a').has('12,6'));
  assert.ok(reach(g, 'b').has('14,6'));
});

test('sacs de sable : perdus définitivement quand l\'unité quitte l\'hexagone', () => {
  const g = setup({ units: [inf('a', 'allies', 12, 6)], hexes: [{ x: 12, y: 6, obstacles: ['sandbags'] }] });
  g.move('a', 12, 4);
  assert.equal(g.hasObstacle(12, 6, 'sandbags'), false);
});

// ------------------------------------------------------------------ ligne de mire
test('ligne de mire : forêt et unité bloquent, rivière non, cible exemptée', () => {
  // (11,5) est exactement sur la ligne (12,6) → (10,4)
  const base = [inf('a', 'allies', 12, 6), inf('t', 'axis', 10, 4)];
  let g = setup({ units: base, hexes: [{ x: 11, y: 5, terrain: 'forest' }] });
  toCombat(g); assert.equal(dice(g, 'a', 't'), undefined);
  g = setup({ units: base, hexes: [{ x: 11, y: 5, terrain: 'river' }] });
  toCombat(g); assert.equal(dice(g, 'a', 't'), 2);
  g = setup({ units: [...base, inf('m', 'axis', 11, 5)] });
  toCombat(g); assert.equal(dice(g, 'a', 't'), undefined);
  g = setup({ units: base, hexes: [{ x: 10, y: 4, terrain: 'forest' }] });
  toCombat(g); assert.ok(dice(g, 'a', 't') > 0); // le terrain de la cible ne bloque jamais
});

test('ligne de mire : un bord longé n\'est bloqué que si les obstructions sont des deux côtés', () => {
  // a=(12,4), t=(12,2) : la ligne verticale x=12 longe l'arête entre (11,3) et (13,3)
  const a = inf('a', 'allies', 12, 4), t = inf('t', 'axis', 12, 2);
  let g = setup({ units: [a, t], hexes: [{ x: 11, y: 3, terrain: 'forest' }] });
  toCombat(g); assert.equal(dice(g, 'a', 't'), 2, 'un seul côté : dégagée');
  g = setup({ units: [a, t], hexes: [{ x: 11, y: 3, terrain: 'forest' }, { x: 13, y: 3, terrain: 'forest' }] });
  toCombat(g); assert.equal(dice(g, 'a', 't'), undefined, 'deux côtés : bloquée');
  g = setup({ units: [a, t], hexes: [{ x: 11, y: 3, terrain: 'forest' }], });
  g.units.push({ id: 'm', side: 'axis', type: 'infantry', x: 13, y: 3, figs: 4, maxFigs: 4, ...g._freshFlags() });
  toCombat(g);
  // m est adjacent à l'attaquant : contact obligatoire, t n'est plus une cible légale
  assert.deepEqual(g.legalTargets('a').map((x) => x.targetId), ['m']);
});

test('colline : bloque la vue depuis la plaine, pas depuis une autre colline', () => {
  const hexes = [{ x: 11, y: 5, terrain: 'hill' }];
  const units = [inf('a', 'allies', 12, 6), inf('t', 'axis', 10, 4)];
  let g = setup({ units, hexes });
  toCombat(g); assert.equal(dice(g, 'a', 't'), undefined);
  g = setup({ units, hexes: [...hexes, { x: 12, y: 6, terrain: 'hill' }] });
  toCombat(g); assert.ok(dice(g, 'a', 't') > 0);
});

test('contact obligatoire : une unité au contact doit attaquer en priorité', () => {
  const g = setup({ units: [inf('a', 'allies', 12, 4), inf('near', 'axis', 11, 3), inf('far', 'axis', 12, 2)] });
  toCombat(g);
  assert.deepEqual(g.legalTargets('a').map((x) => x.targetId), ['near']);
});

// ------------------------------------------------------------------ résolution
test('pertes : infanterie ou grenade touche l\'infanterie ; blindé ou grenade touche les blindés', () => {
  let g = setup({ units: [inf('a', 'allies', 12, 4), inf('t', 'axis', 12, 2)] });
  toCombat(g);
  g.attack('a', 't', ['infantry', 'armor', 'grenade']);
  assert.equal(g.unit('t').figs, 2);
  g = setup({ units: [inf('a', 'allies', 12, 4), arm('t', 'axis', 12, 2)] });
  toCombat(g);
  g.attack('a', 't', ['infantry', 'armor', 'star']);
  assert.equal(g.unit('t').figs, 2);
  g = setup({ units: [arm('a', 'allies', 12, 4), art('t', 'axis', 12, 2)] });
  toCombat(g);
  g.attack('a', 't', ['infantry', 'armor', 'grenade']);
  assert.equal(g.unit('t').figs, 1); // seule la grenade touche l'artillerie
});

test('élimination : médaille pour l\'attaquant ; victoire au nombre de médailles requis', () => {
  const g = setup({ units: [inf('a', 'allies', 12, 4), inf('t', 'axis', 12, 2, { figs: 1 })], medalsToWin: 1 });
  toCombat(g);
  g.attack('a', 't', ['infantry']);
  assert.equal(g.medals.allies, 1);
  assert.equal(g.winner, 'allies');
  assert.equal(g.phase, 'over');
});

test('les pertes en trop sont perdues, les pertes ne réduisent pas les dés', () => {
  const g = setup({ units: [inf('a', 'allies', 12, 4, { figs: 1 }), inf('t', 'axis', 11, 3, { figs: 2 })] });
  toCombat(g);
  assert.equal(dice(g, 'a', 't'), 3); // une seule figurine : toujours 3 dés
  g.attack('a', 't', ['infantry', 'infantry', 'grenade']);
  assert.equal(g.medals.allies, 1);
});

test('retraite : chaque drapeau recule d\'un hexagone vers son camp, au choix du défenseur', () => {
  const g = setup({ units: [inf('a', 'allies', 12, 4), inf('t', 'axis', 12, 2)] });
  toCombat(g);
  g.attack('a', 't', ['flag', 'flag']);
  assert.equal(g.phase, 'retreat');
  const ds = g.pending.options.dests.map((d) => `${d.x},${d.y}`).sort();
  assert.deepEqual(ds, ['10,0', '12,0', '14,0'].sort());
  g.chooseRetreat({ x: 12, y: 0 });
  assert.equal(g.unit('t').y, 0);
  assert.equal(g.phase, 'combat');
});

test('retraite : bloquée par une unité, la rivière ou le bord => 1 perte par hexagone manquant', () => {
  // au bord du plateau : 2 drapeaux, 0 hexagone possible => 2 pertes
  let g = setup({ units: [inf('a', 'allies', 12, 2), inf('t', 'axis', 12, 0)] });
  toCombat(g);
  g.attack('a', 't', ['flag', 'flag']);
  assert.equal(g.unit('t').figs, 2);
  // rivière + unité qui bloquent les deux options
  g = setup({
    units: [inf('a', 'allies', 12, 4), inf('t', 'axis', 12, 2), inf('b', 'axis', 11, 1)],
    hexes: [{ x: 13, y: 1, terrain: 'river' }],
  });
  toCombat(g);
  g.attack('a', 't', ['star', 'flag', 'star']);
  assert.equal(g.unit('t').figs, 3);
  assert.equal(g.unit('t').y, 2);
});

test('retraite : un seul chemin possible => appliqué automatiquement', () => {
  const g = setup({ units: [inf('a', 'allies', 12, 4), inf('t', 'axis', 12, 2), inf('b', 'axis', 11, 1)] });
  toCombat(g);
  g.attack('a', 't', ['flag']);
  assert.equal(g.unit('t').x, 13);
  assert.equal(g.unit('t').y, 1);
});

test('retraite : une unité ne bat jamais en retraite vers l\'ennemi (camp du bas pour les Alliés)', () => {
  const g = setup({ units: [inf('x', 'axis', 12, 2), inf('a', 'allies', 12, 4)], turn: 'axis' });
  toCombat(g);
  g.attack('x', 'a', ['flag']);
  const ys = g.pending.options.dests.map((d) => d.y);
  assert.ok(ys.every((y) => y === 5));
});

test('drapeau ignoré : bunker, obstacle antichar et sacs de sable', () => {
  for (const o of ['bunker', 'antitank', 'sandbags']) {
    const mk = () => setup({ units: [inf('a', 'allies', 12, 4), inf('t', 'axis', 12, 2)], hexes: [{ x: 12, y: 2, obstacles: [o] }] });
    const g = mk();
    toCombat(g);
    g.attack('a', 't', ['flag']);
    assert.equal(g.unit('t').y, 2, `${o} : 1 drapeau ignoré`);
    assert.equal(g.phase, 'combat');
    const g2 = mk();
    toCombat(g2);
    g2.attack('a', 't', ['flag', 'flag']);
    assert.equal(g2.phase, 'retreat', `${o} : le 2e drapeau compte`);
    g2.chooseRetreat(g2.pending.options.dests[0]);
    assert.equal(g2.unit('t').y, 1);
  }
});

test('sacs de sable : la protection est perdue quand l\'unité recule', () => {
  const g = setup({ units: [inf('a', 'allies', 12, 4), inf('t', 'axis', 12, 2)], hexes: [{ x: 12, y: 2, obstacles: ['sandbags'] }] });
  toCombat(g);
  g.attack('a', 't', ['flag', 'flag']);
  g.chooseRetreat(g.pending.options.dests[0]);
  assert.equal(g.hasObstacle(12, 2, 'sandbags'), false);
});

test('retraite (livret p.10) : les terrains n\'arrêtent pas la retraite (forêt, village traversés)', () => {
  const g = setup({
    units: [inf('a', 'allies', 12, 6), inf('t', 'axis', 12, 4)],
    hexes: [{ x: 11, y: 3, terrain: 'forest' }, { x: 13, y: 3, terrain: 'village' }],
  });
  toCombat(g);
  g.attack('a', 't', ['flag', 'flag']);
  assert.equal(Math.max(...g.pending.options.dests.map((d) => d.steps)), 2, 'recule de 2 malgré la forêt / le village');
  assert.equal(g.pending.penalty, 0);
});

test('retraite (livret p.15) : impossible de reculer dans la mer => perte', () => {
  const g = setup({
    units: [inf('x', 'axis', 12, 4), inf('a', 'allies', 12, 6)], turn: 'axis',
    hexes: [{ x: 11, y: 7, terrain: 'sea' }, { x: 13, y: 7, terrain: 'sea' }],
  });
  toCombat(g);
  g.attack('x', 'a', ['flag', 'infantry']);
  assert.equal(g.unit('a').figs, 2, '1 perte du soldat + 1 perte pour la retraite impossible');
  assert.equal(g.unit('a').y, 6);
});

test('retraite : on ne traverse pas une unité (amie ou ennemie)', () => {
  const g = setup({ units: [inf('a', 'allies', 12, 6), inf('t', 'axis', 12, 4), inf('b', 'axis', 11, 3), inf('c', 'allies', 13, 3)] });
  toCombat(g);
  g.attack('a', 't', ['flag', 'flag']);
  assert.equal(g.unit('t').figs, 2, 'aucun chemin : 2 pertes');
});

test('retraite de la Résistance : jusqu\'à 3 hexagones par drapeau', () => {
  const g = setup({ units: [inf('a', 'allies', 12, 6), inf('t', 'axis', 12, 4, { badge: 'resistance' })] });
  toCombat(g);
  g.attack('a', 't', ['flag']);
  assert.equal(g.phase, 'retreat');
  assert.equal(Math.max(...g.pending.options.dests.map((d) => d.steps)), 3);
});

// ------------------------------------------------------------------ prise de terrain / percée
test('prise de terrain : seulement en combat rapproché', () => {
  const far = setup({ units: [inf('a', 'allies', 12, 4), inf('t', 'axis', 12, 2, { figs: 1 })] });
  toCombat(far);
  far.attack('a', 't', ['infantry']);
  assert.equal(far.pending, null); // à 2 hexagones : un tir
  const near = setup({ units: [inf('a', 'allies', 11, 3), inf('t', 'axis', 12, 2, { figs: 1 })] });
  toCombat(near);
  near.attack('a', 't', ['infantry']);
  assert.equal(near.pending.type, 'takeGround');
  near.takeGround(true);
  assert.deepEqual([near.unit('a').x, near.unit('a').y], [12, 2]);
});

test('prise de terrain après retraite, et l\'artillerie n\'en fait jamais', () => {
  const g = setup({ units: [inf('a', 'allies', 11, 3), inf('t', 'axis', 12, 2)] });
  toCombat(g);
  g.attack('a', 't', ['star', 'flag']);
  g.chooseRetreat({ x: 11, y: 1 });
  assert.equal(g.pending?.type, 'takeGround');
  const g2 = setup({ units: [art('a', 'allies', 11, 3), inf('t', 'axis', 12, 2, { figs: 1 })] });
  toCombat(g2);
  g2.attack('a', 't', ['grenade']);
  assert.equal(g2.pending, null);
});

test('prise de terrain dans une forêt : l\'unité ne pourra pas percer', () => {
  const g = setup({
    units: [arm('a', 'allies', 11, 3), inf('t', 'axis', 12, 2, { figs: 1 }), inf('far', 'axis', 12, 0)],
    hexes: [{ x: 12, y: 2, terrain: 'forest' }],
  });
  toCombat(g);
  g.attack('a', 't', ['grenade']);
  g.takeGround(true);
  assert.equal(g.pending, null);
  assert.equal(g.unit('a').cannotFight, true);
});

test('percée de blindés : nouvelle attaque après la prise de terrain, une seule fois', () => {
  const g = setup({
    units: [arm('a', 'allies', 11, 5), inf('t', 'axis', 12, 4, { figs: 1 }), inf('t2', 'axis', 13, 3, { figs: 1 }), inf('t3', 'axis', 12, 0)],
  });
  toCombat(g);
  g.attack('a', 't', ['grenade']);
  assert.equal(g.pending.type, 'takeGround');
  g.takeGround(true);
  assert.equal(g.pending.type, 'breakthrough');
  assert.deepEqual(g.legalTargets('a').map((x) => x.targetId), ['t2']); // contact en priorité
  g.attack('a', 't2', ['grenade']);
  assert.equal(g.pending.type, 'takeGround'); // seconde prise de terrain autorisée...
  g.takeGround(true);
  assert.equal(g.pending, null); // ...mais pas de seconde percée
  assert.deepEqual(g.legalTargets('a'), []);
});

test('percée refusée : l\'unité ne peut plus attaquer', () => {
  const g = setup({ units: [arm('a', 'allies', 11, 5), inf('t', 'axis', 12, 4, { figs: 1 }), inf('t2', 'axis', 12, 2)] });
  toCombat(g);
  g.attack('a', 't', ['grenade']);
  g.takeGround(true);
  g.declineBreakthrough();
  assert.deepEqual(g.legalTargets('a'), []);
});

// ------------------------------------------------------------------ cartes et tour
test('activation : une unité à cheval sur le pointillé compte pour l\'une ou l\'autre section', () => {
  const g = new Game({
    units: [inf('a', 'allies', 7, 3), inf('b', 'allies', 3, 3), inf('c', 'allies', 9, 3)],
    handSize: { allies: 0, axis: 0 },
  }, { rng: makeRng(2) });
  g.hands.allies.push({ id: 'k', orders: { left: 2 } });
  g.playCard('allies', 'k');
  assert.equal(g.canActivate(['a', 'b']), true);   // a (à cheval) compte à gauche
  assert.equal(g.canActivate(['a', 'b', 'c']), false);
  assert.equal(g.canActivate(['c']), false);        // c est au centre
});

test('sections : la gauche et la droite se comptent depuis le camp du joueur', () => {
  // Alliés (camp du bas) : « gauche » = x petits. Allemands (camp du haut) : « gauche » = x grands.
  const mk = (turn) => {
    const g = new Game({
      units: [inf('west', turn, 2, 4), inf('east', turn, 22, 4), inf('mid', turn, 12, 4)],
      firstPlayer: turn, handSize: { allies: 0, axis: 0 },
    }, { rng: makeRng(3) });
    g.hands[turn].push({ id: 'L', orders: { left: 1 } });
    g.playCard(turn, 'L');
    return g;
  };
  const allies = mk('allies');
  assert.equal(allies.canActivate(['west']), true);
  assert.equal(allies.canActivate(['east']), false);
  const axis = mk('axis');
  assert.equal(axis.canActivate(['east']), true);  // x grands = gauche pour les Allemands
  assert.equal(axis.canActivate(['west']), false);
  assert.equal(axis.canActivate(['mid']), false);
});

test('un tour complet : carte, activation, déplacement, combat, fin de tour et pioche', () => {
  const g = new Game(scenario(), { rng: makeRng(7), deck: makeTestDeck() });
  assert.equal(g.hands.allies.length, 5);
  assert.equal(g.hands.axis.length, 4);
  g.playCard('allies', g.hands.allies[0].id);
  assert.equal(g.phase, 'activate');
  g.activate([]);
  g.endMovePhase();
  g.endTurn();
  assert.equal(g.turn, 'axis');
  assert.equal(g.hands.allies.length, 5); // carte jouée remplacée
});

test('le scénario d\'essai se charge et les unités sont bien placées', () => {
  const g = new Game(scenario(), { rng: makeRng(1) });
  assert.equal(g.units.length, 10);
  assert.equal(g.unit('a5').figs, 3); // Résistance
  assert.equal(g.terrainOf(...Object.values(fromRowCol(3, 8))).name, 'Forêt');
});

test('simulation : 200 parties aléatoires sans erreur du moteur', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const g = new Game(scenario(), { rng: makeRng(seed), deck: makeTestDeck() });
    const rng = makeRng(seed * 31);
    for (let turn = 0; turn < 60 && !g.winner; turn++) {
      const side = g.turn;
      const card = rng.pick(g.hands[side]);
      g.playCard(side, card.id);
      const mine = g.units.filter((u) => u.side === side).map((u) => u.id);
      const chosen = rng.shuffle(mine).slice(0, 1 + rng.int(4));
      let ids = chosen;
      while (ids.length && !g.canActivate(ids)) ids = ids.slice(0, -1);
      g.activate(ids);
      for (const id of ids) {
        const moves = g.legalMoves(id);
        if (moves.length && rng.next() < 0.6) { const m = rng.pick(moves); g.move(id, m.x, m.y); }
      }
      g.endMovePhase();
      for (const id of ids) {
        const u = g.unit(id);
        if (!u) continue;
        let guard = 0;
        while (g.unit(id) && g.legalTargets(id).length && !g.winner && guard++ < 4) {
          const t = rng.pick(g.legalTargets(id));
          g.attack(id, t.targetId);
          if (g.phase === 'retreat') g.chooseRetreat(rng.pick(g.pending.options.dests));
          if (g.pending?.type === 'takeGround') g.takeGround(rng.next() < 0.5);
          if (g.pending?.type === 'breakthrough' && rng.next() < 0.3) g.declineBreakthrough();
          if (g.phase === 'over') break;
        }
      }
      if (!g.winner) g.endTurn();
      // invariants
      const seen = new Set();
      for (const u of g.units) {
        assert.ok(u.figs > 0 && u.figs <= u.maxFigs, `figurines hors limites (${u.id})`);
        const k = `${u.x},${u.y}`;
        assert.ok(!seen.has(k), `deux unités sur ${k}`);
        seen.add(k);
        assert.ok(isValid(u.x, u.y));
      }
    }
  }
});
