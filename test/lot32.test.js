// Règles ajoutées en v0.32.0 (jeu/src/engine/extra-rules.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/engine/game.js';
import { makeRng } from '../src/engine/rng.js';
import { makeDeck } from '../src/engine/cards.js';
import { ACTIONS } from '../src/remote.js';
import { Ai } from '../src/ai/ai.js';
import { inf, arm, art } from './helpers.js';

function mk(sc, { phase = 'move', turn = 'allies', card, hand = 0, activate, seed = 1 } = {}) {
  const g = new Game({ hexes: [], ...sc, firstPlayer: turn, handSize: { allies: hand, axis: hand }, medalsToWin: sc.medalsToWin ?? 9 }, { rng: makeRng(seed), deck: hand ? makeDeck() : undefined });
  g.hands[turn].push({ id: 'c', kind: 'section', name: 'Test', orders: { any: 20 }, ...card });
  if (phase === 'play') return g;
  g.playCard(turn, 'c');
  if (g.phase === 'activate') g.activate(activate ?? g.units.filter((u) => u.side === turn).map((u) => u.id));
  if (phase === 'combat' && g.phase === 'move') g.endMovePhase();
  return g;
}
const foe = inf('x', 'axis', 12, 0);

test('toute nouvelle action est transmise dans une partie à distance', () => {
  for (const a of ['fireSmoke', 'announceAir', 'callDrop', 'callBreakReinforcement', 'chooseReinforcement']) assert.ok(ACTIONS.has?.(a) ?? ACTIONS.includes(a), a);
});

test('écran de fumée : bloque la vue, disparaît à la fin du 2e tour du tireur', () => {
  const g = mk({ units: [art('g', 'allies', 8, 6), inf('a', 'allies', 12, 6), inf('x', 'axis', 12, 2)], rules: { smoke: 'allies' } }, { phase: 'combat' });
  assert.ok(g.lineOfSight(g.unit('a'), g.unit('x')));
  g.fireSmoke('g', [{ x: 12, y: 4 }, { x: 11, y: 5 }, { x: 11, y: 3 }]);
  assert.equal(g.legalTargets('g').length, 0);
  assert.ok(!g.lineOfSight({ x: 12, y: 6 }, { x: 12, y: 2 }));
  assert.throws(() => g.fireSmoke('g', []));
  g._smokeEnd('axis'); g._smokeEnd('allies'); assert.equal(g.special.smoke.length, 3);
  g._smokeEnd('allies'); assert.equal(g.special.smoke.length, 0);
});

test('fumée : les 3 hexagones doivent se toucher', () => {
  const g = mk({ units: [art('g', 'allies', 8, 6), foe], rules: { smoke: 'allies' } }, { phase: 'combat' });
  assert.throws(() => g.fireSmoke('g', [{ x: 12, y: 4 }, { x: 11, y: 5 }, { x: 4, y: 4 }]));
});

test('alerte radar : Attaque aérienne annoncée un tour avant, puis obligatoire', () => {
  const g = mk({ units: [inf('a', 'allies', 8, 6), inf('x', 'axis', 12, 2)], rules: { radarAlert: { side: 'axis', x: 12, y: 2 } } }, { phase: 'combat' });
  const air = { id: 'air', kind: 'tactic', effect: 'airstrike', name: 'Attaque aérienne', orders: {} }, sec = { id: 's', kind: 'section', name: 'S', orders: { any: 1 } };
  g.hands.allies = [air, sec];
  assert.ok(!g.canPlayCard(air, 'allies'));
  g.announceAir();
  assert.ok(g.canPlayCard(air, 'allies')); assert.ok(!g.canPlayCard(sec, 'allies'));
  g.units.splice(1, 1); g.special.announced = null;
  assert.ok(g.canPlayCard(air, 'allies'), 'sans garnison au radar, plus d\'alerte');
});

const line = Array.from({ length: 13 }, (_, i) => [i * 2, 4]);
const rails = line.map(([x, y]) => ({ x, y, terrain: x === 6 ? 'station' : 'rail' }));
const train = (x, more = {}) => ({ id: 't', side: 'allies', type: 'artillery', badge: 'train', x, y: 4, ...more });
test('train : 1 à 3 hexagones, wagon occupé, voie bouchée', () => {
  const g = mk({ units: [train(14), inf('x', 'axis', 8, 4)], hexes: rails, rules: { train: { side: 'allies', line } } });
  assert.deepEqual(g.unit('t').tail, { x: 16, y: 4 });
  assert.equal(g.unitAt(16, 4).id, 't');
  assert.deepEqual(g.legalMoves('t').map((m) => m.x).sort((a, b) => a - b), [10, 12, 16, 18, 20]);
  g.move('t', 10, 4);
  assert.deepEqual(g.unit('t').tail, { x: 12, y: 4 });
  g.endMovePhase();
  assert.equal(g.legalTargets('t').length, 0, 'un train de ravitaillement ne combat pas');
});
test('train : débarquement en gare, wagon perdu au 3e coup', () => {
  const g = mk({ units: [train(8), foe], hexes: rails, rules: { train: { side: 'allies', line, station: [6, 4], cargo: [{ type: 'infantry' }, { type: 'infantry' }] } } });
  g.move('t', 6, 4);
  assert.equal(g.phase, 'setupPlace');
  for (let i = 0; i < 2; i++) { const h = g.setupHexes()[0]; g.placeSetup(h.x, h.y); }
  assert.equal(g.phase, 'move');
  assert.equal(g.units.filter((u) => u.side === 'allies').length, 3);
  assert.ok(g.units.filter((u) => u.type === 'infantry' && u.side === 'allies').every((u) => g.legalMoves(u.id).length === 0));
  g._lose(g.unit('t'), 3, 'axis');
  assert.equal(g.unit('t').tail, undefined);
  g._lose(g.unit('t'), 1, 'axis');
  assert.equal(g.medals.axis, 1);
});
test('train blindé : tire depuis le wagon après avoir roulé ; recule le long de la voie', () => {
  const g = mk({ units: [train(14), inf('x', 'axis', 20, 8)], hexes: rails, rules: { train: { side: 'allies', line, gun: true } } });
  g.move('t', 12, 4); g.endMovePhase();
  assert.equal(g.legalTargets('t').length, 1);
  assert.equal(g._ignoredFlags(g.unit('t')), 1);
  const o = g._retreatOptions(g.unit('t'), 2);
  assert.deepEqual([o.dests[0].x, o.penalty], [16, 0]);
});

test('cartes jouées autrement : Attaque aérienne en Reconnaissance, Tir de barrage pour 1 unité', () => {
  const g = mk({ units: [inf('a', 'allies', 8, 6), foe], rules: { cardsAs: { allies: { airstrike: 'recon', barrage: 'order' } } } }, { phase: 'play' });
  const r = g._asFor('allies', { id: 'k', effect: 'airstrike', name: 'Attaque aérienne', kind: 'tactic' });
  assert.ok(r.drawTwo && r.orders.any === 1 && r.base.effect === 'airstrike');
  const b = g._asFor('allies', { id: 'k', effect: 'barrage', name: 'Tir de barrage', kind: 'tactic' });
  assert.ok(!b.drawTwo && b.orders.any === 1);
  assert.equal(g._asFor('axis', r.base), r.base);
});

test('raids aériens : une Reconnaissance se joue en Attaque aérienne, avec les dés de ce camp', () => {
  const g = mk({ units: [inf('a', 'allies', 8, 6), foe], rules: { airRaids: 'allies' } }, { phase: 'play' });
  assert.ok(g.canReconAirstrike('allies', { id: 'r', kind: 'section', drawTwo: true, orders: { left: 1 } }));
  assert.ok(!g.canReconAirstrike('axis', { id: 'r', kind: 'section', drawTwo: true, orders: { left: 1 } }));
});

test('Gurkhas : 1 dé de plus au contact seulement', () => {
  const g = mk({ units: [inf('a', 'allies', 8, 4, { nation: 'gb' }), inf('x', 'axis', 10, 4), inf('y', 'axis', 12, 4)], rules: { closeBonus: { side: 'allies', nation: 'gb' } } }, { phase: 'combat' });
  assert.equal(g.diceCount(g.unit('a'), g.unit('x')), 4);
  assert.equal(g.diceCount(g.unit('a'), g.unit('y')), 2);
});

test('artillerie fixe : ne bouge ni ne recule', () => {
  const g = mk({ units: [art('g', 'allies', 8, 4, { fixed: true }), foe] });
  assert.equal(g.legalMoves('g').length, 0);
  const o = g._retreatOptions(g.unit('g'), 1);
  assert.deepEqual([o.dests.length, o.penalty], [0, 1]);
});

test('majorité de ponts : contrôle sans contestation', () => {
  const hexes = [[4, 4], [8, 4], [12, 4], [16, 4]];
  const g = mk({ units: [inf('a', 'allies', 4, 4), inf('b', 'allies', 9, 5), inf('c', 'allies', 12, 4), inf('x', 'axis', 16, 4)], rules: { bridgeMajority: { hexes, medals: 1, start: 'allies' } } });
  assert.equal(g.medalCount('allies'), 1);
  const o = g.objectives.find((q) => q.id === 'ponts-allies');
  g.unit('b').x = 7; g.unit('b').y = 7; assert.ok(!g._extraControlHeld(o), '2 ponts sur 4 ne suffisent pas');
});

test('relève d\'une garnison : médaille définitive', () => {
  const g = mk({ units: [inf('s', 'allies', 4, 2, { garrison: true }), inf('a', 'allies', 6, 2), foe], rules: { relief: [{ id: 'r', name: 'Relève', side: 'allies', hexes: [[4, 2]] }] } });
  const o = g.objectives.find((q) => q.id === 'r');
  assert.ok(g._extraControlHeld(o));
  g.unit('a').x = 10; assert.ok(!g._extraControlHeld(o));
});

test('section nettoyée : tient compte des unités à cheval', () => {
  const g = mk({ units: [inf('a', 'allies', 4, 8), inf('x', 'axis', 12, 0)], rules: { sectionClear: { side: 'allies', of: 'axis' } } });
  assert.equal(g.medalCount('allies'), 2);
});

test('sacs de sable perdus quand l\'ennemi prend l\'hexagone voisin', () => {
  const g = mk({ units: [inf('a', 'allies', 4, 4), foe], hexes: [{ x: 12, y: 0, terrain: 'plain', obstacles: ['sandbags'] }], rules: { sandbagLoss: { side: 'allies', x: 6, y: 4, hex: [12, 0] } } });
  assert.ok(g.hasObstacle(12, 0, 'sandbags'));
  g.move('a', 6, 4);
  assert.ok(!g.hasObstacle(12, 0, 'sandbags'));
});

test('sortie : entrer suffit ; médailles selon le type', () => {
  const g = mk({ units: [inf('a', 'allies', 4, 6), arm('b', 'allies', 8, 8), foe], rules: { exit: { side: 'allies', hexes: [[4, 8], [8, 8]], enter: true, byType: { infantry: 2, armor: 1 } } } });
  g.move('a', 4, 8); // sort aussitôt entré
  assert.equal(g.unit('a'), undefined); assert.equal(g.medals.allies, 2);
  g.exitBoard('b'); assert.equal(g.medals.allies, 3);
});

test('médaille par coup sur un navire', () => {
  const g = mk({ units: [inf('a', 'allies', 4, 6, { medalPerHit: 1 }), foe] });
  g._lose(g.unit('a'), 2, 'axis'); assert.equal(g.medals.axis, 2);
});

test('parachutage par groupes : unités près des étoiles, le reste perdu sans médaille', () => {
  const g = mk({ units: [inf('a', 'allies', 4, 8), foe], paradrop: { side: 'allies', badge: 'elite', figures: 4, redirect: true, groups: [[10, 4, 5], [18, 4, 5]] } });
  const e = g.events.find((q) => q.type === 'paradrop');
  assert.equal(e.created + e.lost, 10);
  assert.ok(g.units.filter((u) => u.badge === 'elite').every((u) => Math.min(Math.abs(u.x - 10), Math.abs(u.x - 18)) <= 6));
  assert.equal(g.medals.axis, 0);
});
test('parachutage sur un ennemi : dévié à côté, et l\'ennemi l\'attaque aussitôt', () => {
  const g = mk({ units: [inf('a', 'allies', 4, 8), inf('x', 'axis', 12, 4)], rules: { dropOnCall: { side: 'allies', count: 5, badge: 'elite' } } }, { phase: 'play' });
  g.hexes = [g.cell(12, 4)]; g.rng.next = () => 0.5;
  g.callDrop();
  assert.equal(g.dropsLeft(), 4);
  assert.ok(g.events.some((e) => e.type === 'attack' && e.attackerId === 'x'));
});

test('nuit complète : le jour tombe, puis se lève', () => {
  const g = mk({ units: [inf('a', 'allies', 4, 8), foe], rules: { night: { side: 'allies', full: true } } });
  g.special.visibility = null; g.special.nightDir = -1; // le premier jet a déjà eu lieu
  g.rollDice = () => ['star', 'star', 'star', 'flag'];
  g._nightRoll(); assert.equal(g.special.visibility, 3);
  g._nightRoll(); assert.equal(g.special.visibility, 1);
  g._nightRoll(); assert.equal(g.special.visibility, 4);
  g._nightRoll(); assert.equal(g.special.visibility, null);
  g._nightRoll(); assert.equal(g.special.visibility, null);
});

test('renfort d\'une carte Breakthrough : autant de dés que de déplacements, une unité au choix', () => {
  const g = mk({ units: [inf('a', 'allies', 4, 16), inf('x', 'axis', 4, 0)], rows: 17, rules: { breakReinforce: { allies: {}, axis: { anyEdge: true } } } });
  g.rule.moves = 3;
  const h = g.breakReinforceHexes(); assert.ok(h.length && h.every((q) => q.y === 16));
  g.callBreakReinforcement(8, 16, ['armor', 'star', 'flag']);
  assert.throws(() => g.endMovePhase());
  g.chooseReinforcement('armor');
  assert.equal(g.unitAt(8, 16).type, 'armor'); assert.equal(g.breakReinforceHexes().length, 0);
});

test('dés de sacs de sable avant la bataille, commandant à placer', () => {
  const g = new Game({ units: [inf('a', 'allies', 4, 8), foe], hexes: [], firstPlayer: 'allies', handSize: { allies: 0, axis: 0 }, medalsToWin: 5, rules: { heroes: true, startSandbags: { side: 'allies', hexes: [[4, 8], [6, 8]] } }, setup: [{ side: 'allies', kind: 'hero', n: 1 }] }, { rng: makeRng(1) });
  assert.equal(g.events.find((e) => e.type === 'sandbagRoll').faces.length, 1);
  assert.equal(g.phase, 'setupPlace');
  new Ai(g, 'allies').step?.();
  assert.ok(g.unit('a').hero); assert.equal(g.phase, 'play');
});

test('renfort : l\'aérodrome sert de point d\'arrivée tant qu\'aucun ennemi ne l\'occupe', () => {
  const g = mk({ units: [inf('a', 'allies', 4, 16), inf('x', 'axis', 4, 0)], rows: 17, rules: { breakReinforce: { allies: { airfield: [[1, 7], [3, 7]] } } } });
  g.rule.moves = 1;
  assert.ok(g.breakReinforceHexes().some((h) => h.x === 1 && h.y === 7));
  const x = g.units.find((u) => u.id === 'x'); x.x = 3; x.y = 7;
  assert.ok(!g.breakReinforceHexes().some((h) => h.y === 7));
});

test('deux plateaux séparés : on ne passe pas d\'une île à l\'autre', () => {
  const g = mk({ cols: 26, units: [inf('a', 'allies', 24, 4), inf('x', 'axis', 40, 0)], rules: { boardSplit: 25 } });
  assert.equal(g._bankStepOk({ x: 24, y: 4 }, { x: 26, y: 4 }), false);
  assert.ok(g.cell(25, 3).impassable);
  assert.ok(g._bankStepOk({ x: 24, y: 4 }, { x: 22, y: 4 }));
});
