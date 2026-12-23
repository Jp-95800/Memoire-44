// Grand plateau (13 × 23), paquet Breakthrough, marécages, routes et scénario American Airborne.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Game } from '../src/engine/game.js';
import { makeRng } from '../src/engine/rng.js';
import { makeDeck, makeBreakthroughDeck, deckFor } from '../src/engine/cards.js';
import { allHexes, isValid } from '../src/engine/hex.js';
import { recordActions, replay } from '../src/remote.js';
import { Ai } from '../src/ai/ai.js';

const AA = JSON.parse(readFileSync(new URL('../scenarios/american-airborne.json', import.meta.url)));
const u = (id, side, type, x, y, badge) => ({ id, side, type, x, y, badge });
const card = (name) => makeBreakthroughDeck().find((c) => c.name === name);
/** Partie où les Alliés viennent de jouer la carte. */
function play(c, sc, seed = 5) {
  const g = new Game({ handSize: { allies: 0, axis: 0 }, medalsToWin: 9, firstPlayer: 'allies', ...sc }, { rng: makeRng(seed) });
  g.hands.allies.push(c);
  g.playCard('allies', c.id);
  return g;
}

// ---------------------------------------------------------------- grand plateau
test('grand plateau : 288 hexagones, bords et retraites sur 23 rangées', () => {
  assert.equal(allHexes().length, 113);
  assert.equal(allHexes(23).length, 288);
  assert.equal(isValid(4, 22), false); assert.equal(isValid(4, 22, 23), true); assert.equal(isValid(4, 23, 23), false);
  const g = new Game({ rows: 23, units: [u('a', 'allies', 'infantry', 6, 21 - 1), u('x', 'axis', 'infantry', 6, 1 + 1)] }, { rng: makeRng(1) });
  const best = (id) => Math.max(...g._retreatOptions(g.unit(id), 2).dests.map((d) => Math.abs(d.y - g.unit(id).y)));
  assert.deepEqual([best('a'), best('x')], [2, 2]);
  assert.equal(g._retreatOptions(g.unit('a'), 3).penalty, 1); // bord du bas atteint
  assert.equal(new Game({}).hexes.length, 113); // le plateau habituel ne change pas
});
test('grand plateau : ligne de mire et déplacement au-delà de la 9e rangée', () => {
  const g = play({ id: 'k', kind: 'tactic', orders: { any: 9 } }, { rows: 23, hexes: [{ x: 12, y: 16, terrain: 'forest' }], units: [u('a', 'allies', 'armor', 10, 16), u('b', 'allies', 'infantry', 14, 18), u('e', 'axis', 'infantry', 14, 16)] });
  g.activate(['a', 'b']);
  assert.ok(g.reachable('a').has('10,18'));
  assert.equal(g.lineOfSight(g.unit('a'), g.unit('e')), false);
  assert.equal(g.lineOfSight(g.unit('b'), g.unit('e')), true);
});

// ---------------------------------------------------------------- paquet Breakthrough
test('paquet Breakthrough : 80 cartes, 52 Section et 28 Tactiques, identifiants uniques', () => {
  const d = makeBreakthroughDeck(), n = (name) => d.filter((c) => c.name.startsWith(name)).length;
  assert.equal(d.length, 80);
  assert.equal(new Set(d.map((c) => c.id)).size, 80);
  assert.equal(d.filter((c) => c.kind === 'section').length, 52);
  assert.deepEqual(['Accrochage', 'Attaque (', 'Assaut (', 'Reconnaissance (', 'Reconnaissance en force', 'Attaque frontale', 'Encerclement'].map(n), [16, 13, 9, 6, 4, 2, 2]);
  assert.deepEqual(['Ordre du QG', 'Contre-attaque', 'Embuscade', 'Tir de barrage', 'Assaut de blindés'].map(n), [3, 3, 2, 1, 3]);
  assert.deepEqual([card('Reconnaissance (centre)').moves, card('Accrochage (centre)').moves, card('Attaque (centre)').moves, card('Assaut (centre)').moves], [2, 2, 1, undefined]);
  assert.match(card('Attaque (centre)').text, /déplacez 1 autre unité/);
  assert.equal(deckFor(AA).length, 80); assert.equal(deckFor({}).length, 60);
  assert.ok(makeDeck().every((c) => !c.moves)); // le paquet de base reste le même
});
test('ordres de déplacement : unités non activées, partout, sans combat ni autre action', () => {
  const g = play(card('Attaque (centre)'), { units: [u('a', 'allies', 'infantry', 12, 4), u('b', 'allies', 'infantry', 2, 6), u('c', 'allies', 'armor', 22, 6), u('e', 'axis', 'infantry', 4, 4)] });
  g.activate(['a']);
  assert.equal(g.moveOrdersLeft(), 1);
  assert.throws(() => g.move('b', 4, 6)); // pas activée : il faut l'ordre de déplacement
  g.flagMove('b', 3, 5);
  assert.equal(g.moveOrdersLeft(), 0);
  assert.equal(g.canFlagMove(g.unit('c')), false);
  g.endMovePhase();
  assert.deepEqual(g.legalTargets('b'), []);
  g.endTurn();
  assert.equal(g.unit('b').moveOnly, false);
});
test('ordres de déplacement : ils passent avec la Contre-attaque et s\'ajoutent aux drapeaux', () => {
  const g = play(card('Accrochage (flanc gauche)'), { units: [u('a', 'allies', 'infantry', 2, 6), u('x', 'axis', 'infantry', 2, 0), u('y', 'axis', 'infantry', 12, 0)] });
  g.activate(['a']); g.endMovePhase(); g.endTurn();
  g.hands.axis.push(card('Contre-attaque')); g.playCard('axis', card('Contre-attaque').id);
  assert.deepEqual([g.orders.left, g.orders.right, g.rule.moves], [0, 2, 2]);
  g.reinf = { side: 'axis', pool: { infantry: 0, armor: 0, grenade: 0, star: 0 }, flags: 1, n: 0 };
  assert.equal(g.moveOrdersLeft(), 3);
  g.activate(['x']);
  g.flagMove('y', 14, 0);
  assert.deepEqual([g.rule.moves, g.reinf.flags], [1, 1]); // ceux de la carte d'abord
});
test('Médecins & Mécaniciens (Breakthrough) : 4 dés répartis, toutes les unités soignées activables', () => {
  const units = [{ ...u('a', 'allies', 'infantry', 2, 6) }, u('b', 'allies', 'armor', 12, 6), u('c', 'allies', 'artillery', 20, 6), u('x', 'axis', 'infantry', 2, 0)];
  const g = new Game({ handSize: { allies: 0, axis: 0 }, units }, { rng: makeRng(1) });
  g.unit('a').figs = 2; g.unit('b').figs = 2; g.unit('c').figs = 1;
  g.hands.allies.push(card('Médecins & Mécaniciens'));
  g.rollDice = (n) => { assert.equal(n, 4); return ['infantry', 'armor', 'star', 'grenade']; };
  g.playCard('allies', card('Médecins & Mécaniciens').id);
  g.chooseMedic('a'); assert.equal(g.unit('a').figs, 3);
  g.chooseMedic('c'); assert.equal(g.unit('c').figs, 2); // l'étoile seule soigne l'artillerie
  assert.deepEqual(g.woundedUnits().map((q) => q.id), ['b']);
  g.chooseMedic('b');
  assert.equal(g.phase, 'activate');
  assert.deepEqual(g.autoActivation().sort(), ['a', 'b', 'c']);
  assert.throws(() => g.chooseMedic('a'));
});
test('Médecins (Breakthrough) : on peut s\'arrêter ; sans blessé soignable, la carte est perdue', () => {
  const g = play(card('Médecins & Mécaniciens'), { units: [u('a', 'allies', 'infantry', 2, 6), u('x', 'axis', 'infantry', 2, 0)] });
  assert.deepEqual(g.woundedUnits(), []);
  g.skipMedics();
  assert.equal(g.phase, 'combat');
});
test('Tir de barrage : l\'étoile touche ; Attaque aérienne : 2 dés pour les deux camps, sauf supériorité aérienne', () => {
  const units = [u('a', 'allies', 'infantry', 2, 6), u('x', 'axis', 'infantry', 2, 0)];
  const g = play(card('Tir de barrage'), { units });
  g.strike(['x'], [['star', 'star', 'infantry', 'armor']]);
  assert.equal(g.unit('x').figs, 1);
  const air = (rules) => { const p = new Game({ firstPlayer: 'axis', handSize: { allies: 0, axis: 0 }, units, rules }, { rng: makeRng(1) }); p.hands.axis.push(card('Attaque aérienne')); p.playCard('axis', card('Attaque aérienne').id); return p.strikeDice(); };
  assert.deepEqual([air({}), air({ airSuperiority: 'allies' })], [2, 1]);
});
test('Consolidation (Breakthrough) : infanterie et artillerie', () => {
  const g = play(card('Consolidation de position'), { units: [u('a', 'allies', 'infantry', 2, 6), u('b', 'allies', 'artillery', 6, 6), u('c', 'allies', 'armor', 10, 6), u('x', 'axis', 'infantry', 2, 0)] });
  assert.equal(g.canActivate(['c']), false);
  g.activate(['a', 'b']);
  assert.ok(g.hasObstacle(6, 6, 'sandbags') && g.hasObstacle(2, 6, 'sandbags'));
});

// ---------------------------------------------------------------- marécages et routes
test('marécage : arrêt en entrant et en sortant, pas d\'artillerie, blindés sans combat ni percée', () => {
  const M = (x, y) => ({ x, y, terrain: 'marsh' });
  const g = play({ id: 'k', kind: 'tactic', orders: { any: 9 } }, { hexes: [M(6, 4), M(12, 4), M(18, 4)],
    units: [u('i', 'allies', 'infantry', 4, 4), u('t', 'allies', 'armor', 12, 4), u('g', 'allies', 'artillery', 16, 4), u('e', 'axis', 'infantry', 20, 4)] });
  g.activate(['i', 't', 'g']);
  assert.ok(g.reachable('i').has('6,4')); assert.ok(!g.reachable('i').has('8,4'));
  assert.deepEqual([...g.reachable('t').values()].map((r) => r.steps), [1, 1, 1, 1, 1, 1]); // 1 seul hexagone
  assert.ok(!g.reachable('g').has('18,4'));
  g.move('i', 6, 4); assert.equal(g.unit('i').cannotFight, false);
  g.move('t', 11, 3); assert.equal(g.unit('t').cannotFight, true);
});
test('marécage : prise de terrain possible pour les blindés, mais pas de percée', () => {
  const g = play({ id: 'k', kind: 'tactic', orders: { any: 9 } }, { hexes: [{ x: 6, y: 4, terrain: 'marsh' }],
    units: [u('t', 'allies', 'armor', 4, 4), { ...u('e', 'axis', 'infantry', 6, 4), figs: 1 }, u('f', 'axis', 'infantry', 8, 4)] });
  g.activate(['t']); g.endMovePhase();
  g.attack('t', 'e', ['infantry', 'infantry', 'infantry']);
  g.takeGround(true);
  assert.deepEqual([g.unit('t').x, g.pending], [6, null]);
});
test('route : le pont d\'une route prolonge le bonus ; pas de bonus entre deux routes non reliées', () => {
  const R = (x, y) => ({ x, y, terrain: 'road' });
  const sc = (rules, bridge = {}) => ({ rules, hexes: [R(4, 4), R(6, 4), { x: 8, y: 4, terrain: 'river', obstacles: ['bridge'], ...bridge }, R(10, 4)], units: [u('i', 'allies', 'infantry', 4, 4)] });
  const go = (s) => { const g = play({ id: 'k', kind: 'tactic', orders: { any: 9 } }, s); g.activate(['i']); return g.reachable('i').has('10,4'); };
  assert.equal(go(sc({}, { road: true })), true);
  assert.equal(go(sc({})), false);
  assert.equal(go(sc({ roadBreaks: [[8, 4, 10, 4]] }, { road: true })), false);
});

// ---------------------------------------------------------------- American Airborne
const start = (seed = 3) => new Game(AA, { rng: makeRng(seed), deck: deckFor(AA) });
test('American Airborne : matériel au choix, médailles et mains de départ', () => {
  const g = start();
  assert.equal(g.hexes.length, 288);
  assert.deepEqual([g.units.filter((q) => q.side === 'allies').length, g.units.filter((q) => q.side === 'axis').length], [11, 14]);
  assert.deepEqual([g.hands.allies.length, g.hands.axis.length], [6, 3]);
  assert.deepEqual([g.phase, g.actor()], ['equip', 'allies']);
  assert.throws(() => g.equipUnit('x1'));
  g.equipUnit('a1'); assert.throws(() => g.equipUnit('a1')); g.equipUnit('a2');
  assert.deepEqual([g.unit('a1').badge, g.unit('a2').badge, g.phase], ['airborneMortar', 'airborneMg', 'play']);
  // deux ponts à médaille ont déjà une unité américaine à côté, sans ennemi (13-7 et 20-10)
  assert.deepEqual(g.objectivesHeld('allies').map((o) => o.control), ['bridge', 'bridge']);
  assert.deepEqual([g.medalCount('allies'), g.medalCount('axis')], [2, 2]);
  // sans bouger : mortier à 4 hexagones ; après un déplacement de 2 : combat comme une élite
  const m = g.unit('a1');
  assert.equal(g.range(m), 4); m.moved = 2;
  assert.deepEqual([g.range(m), g.canFightAfterMove(m, 2)], [3, true]);
});
test('American Airborne : villages, ponts, sections et artillerie lourde', () => {
  const g = start();
  const vil = Object.keys(g.villages).filter((k) => g.villages[k] === 'axis').map((k) => k.split(',').map(Number));
  assert.equal(vil.length, 11);
  g.villages[`${vil[0]}`] = 'allies'; g.villages[`${vil[1]}`] = 'allies';
  assert.deepEqual([g.medalCount('allies'), g.medalCount('axis')], [3, 1]); // 3 villages avec l'église, et 2 ponts
  g.villages[`${vil[2]}`] = 'allies'; g.villages[`${vil[3]}`] = 'allies';
  assert.deepEqual([g.medalCount('allies'), g.medalCount('axis')], [4, 0]);
  assert.equal(g.objectives.filter((o) => o.control === 'bridge').length, 4);
  Object.assign(g.unit('a4'), { x: 11, y: 21 }); // à côté du pont 22-7
  assert.equal(g.medalCount('allies'), 5);
  for (const q of g.units) if (q.side === 'allies') Object.assign(q, { x: 12, y: 10 });
  assert.equal(g.objectivesHeld('axis').some((o) => o.control === 'sections'), true);
  assert.equal(g.units.find((q) => q.badge === 'heavyArt').medalValue, 2);
});
test('American Airborne : renforts limités des Alliés, artillerie parachutée à côté d\'une unité, entrées de l\'Axe', () => {
  const g = start(); g.equipUnit('a1'); g.equipUnit('a2');
  g.reinf = { side: 'allies', pool: { infantry: 9, armor: 9, grenade: 9, star: 9 }, flags: 0, n: 0 };
  const opts = g.reinforcementOptions();
  assert.deepEqual(opts.map((o) => o.id).sort(), ['airborne', 'artillery', 'resistance', 'truck']);
  const art = opts.find((o) => o.id === 'artillery');
  assert.equal(art.name, 'Artillerie parachutée');
  assert.ok(art.hexes.every((h) => g.units.some((q) => q.side === 'allies' && Math.abs(q.x - h.x) + Math.abs(q.y - h.y) <= 2)));
  assert.ok(art.hexes.every((h) => g.cell(h.x, h.y).terrain !== 'marsh'));
  g.reinf = { side: 'axis', pool: { infantry: 2, armor: 0, grenade: 0, star: 1 }, flags: 0, n: 0 };
  assert.deepEqual(g.reinforcementOptions().find((o) => o.id === 'infantry').hexes.map((h) => `${h.x},${h.y}`).sort(), ['10,22', '18,0', '18,22', '4,0']);
});
test('American Airborne : sauvegarde et partie à distance rejouée à l\'identique', () => {
  const a = start(11), log = [];
  recordActions(a, log);
  const ais = { allies: new Ai(a, 'allies', makeRng(1)), axis: new Ai(a, 'axis', makeRng(2)) };
  for (let i = 0; i < 40 && !a.winner; i++) ais[a.actor()].step();
  assert.equal(log[0][0], 'equipUnit');
  const b = start(11); replay(b, JSON.parse(JSON.stringify(log)));
  assert.deepEqual(b.serialize(), a.serialize());
  const c = start(1); c.restore(a.serialize());
  assert.deepEqual(c.serialize(), a.serialize());
});
