// Règles de l'extension Jour J (livret p. 2 à 8 ; Equipment Pack ; Compendium).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/engine/game.js';
import { makeRng } from '../src/engine/rng.js';
import { makeDeck } from '../src/engine/cards.js';
import { REINFORCEMENTS } from '../src/engine/data/reinforcements.js';
import { BADGES } from '../src/engine/data/badges.js';

const u = (id, side, type, x, y, badge, extra = {}) => ({ id, side, type, x, y, badge, ...extra });
/** Partie en phase de déplacement (alliés), toutes leurs unités activées. */
function mk(sc, { phase = 'move' } = {}) {
  const g = new Game({ handSize: { allies: 0, axis: 0 }, medalsToWin: 9, firstPlayer: 'allies', ...sc }, { rng: makeRng(5) });
  g.hands.allies.push({ id: 'k', kind: 'tactic', orders: { any: 99 } });
  g.playCard('allies', 'k');
  g.activate(g.units.filter((q) => q.side === 'allies').map((q) => q.id));
  g.phase = 'move';
  if (phase === 'combat') g.phase = 'combat';
  return g;
}
const dice = (g, a, t) => g.diceCount(g.unit(a), g.unit(t));
const foe = u('e', 'axis', 'infantry', 20, 0);

test('infanterie soutenue : 5 figurines, 3-3-2 dés, redevient ordinaire à la 3e perte', () => {
  const g = mk({ units: [u('a', 'allies', 'infantry', 8, 4, 'supInf'), u('e', 'axis', 'infantry', 12, 4)] }, { phase: 'combat' });
  const a = g.unit('a');
  assert.deepEqual([a.figs, dice(g, 'a', 'e'), g.range(a), g.movementAllowance(a)], [5, 3, 3, 2]);
  assert.deepEqual([1, 2, 3].map((d) => g.baseDice('infantry', d, 'supInf')), [3, 3, 2]);
  g._lose(a, 2, 'axis'); assert.equal(a.badge, 'supInf');
  g._lose(a, 1, 'axis');
  assert.deepEqual([a.badge, a.figs, a.maxFigs], [null, 2, 4]);
});

test('infanterie soutenue : second combat après une prise de terrain, au contact seulement', () => {
  const g = mk({ units: [u('a', 'allies', 'infantry', 8, 4, 'supInf'), u('e', 'axis', 'infantry', 10, 4, null, { figs: 1 }), u('f', 'axis', 'infantry', 14, 4)] }, { phase: 'combat' });
  g.attack('a', 'e', ['infantry']);
  g.takeGround(true);
  assert.equal(g.pending.type, 'breakthrough');
  assert.deepEqual(g.legalTargets('a'), [], 'ennemi à 2 hexagones : hors de portée du second combat');
  g.unit('f').x = 12;
  assert.equal(g.legalTargets('a').length, 1);
});

test('blindés soutenus : malus de l\'infanterie au contact, pas à distance', () => {
  const g = mk({ hexes: [{ x: 10, y: 4, terrain: 'forest' }], units: [u('a', 'allies', 'armor', 8, 4, 'supArm'), u('b', 'allies', 'armor', 9, 5), u('c', 'allies', 'armor', 6, 4, 'supArm'), u('e', 'axis', 'infantry', 10, 4)] });
  assert.equal(g.unit('a').figs, 4);
  assert.deepEqual([dice(g, 'a', 'e'), dice(g, 'b', 'e'), dice(g, 'c', 'e')], [2, 1, 1]);
  g._lose(g.unit('a'), 3, 'axis');
  assert.deepEqual([g.unit('a').badge, g.unit('a').figs, g.unit('a').maxFigs], [null, 1, 3]);
});

test('lance-flammes (malus de 1 au plus) et Génie (aucun malus) au contact', () => {
  const g = mk({ hexes: [{ x: 10, y: 4, terrain: 'village' }], units: [u('a', 'allies', 'armor', 8, 4, 'flame'), u('b', 'allies', 'infantry', 9, 5, 'engineer'), u('c', 'allies', 'infantry', 6, 4, 'engineer'), u('e', 'axis', 'infantry', 10, 4)] });
  assert.deepEqual([dice(g, 'a', 'e'), dice(g, 'b', 'e'), dice(g, 'c', 'e')], [2, 3, 1]);
});

test('Génie : retire les mines sans les faire exploser, mais ne combat pas', () => {
  const g = mk({ rules: { mines: 'axis' }, hexes: [{ x: 10, y: 4, obstacles: ['mines'] }], units: [u('a', 'allies', 'infantry', 8, 4, 'engineer'), foe] });
  g.move('a', 10, 4);
  assert.deepEqual([g.cell(10, 4).obstacles.length, g.unit('a').figs, g.unit('a').cannotFight], [0, 4, true]);
});

test('artillerie lourde : portée 8, jeton cible = +1 dé, retiré si la cible bouge', () => {
  const g = mk({ units: [u('a', 'allies', 'artillery', 0, 4, 'heavyArt'), u('b', 'allies', 'artillery', 2, 4, 'heavyArt'), u('e', 'axis', 'infantry', 16, 4), u('n', 'allies', 'artillery', 4, 4)] }, { phase: 'combat' });
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8].map((d) => g.baseDice('artillery', d, 'heavyArt')), [3, 3, 2, 2, 1, 1, 1, 1]);
  assert.equal(dice(g, 'a', 'e'), 1);
  g.attack('a', 'e', ['grenade']);
  assert.deepEqual([dice(g, 'a', 'e'), dice(g, 'b', 'e'), dice(g, 'n', 'e')], [2, 2, 1], 'toutes les artilleries lourdes en profitent, pas l\'artillerie ordinaire');
  const h = g.clone(); assert.equal(h.diceCount(h.unit('a'), h.unit('e')), 2, 'le jeton est sauvegardé');
  g.attack('b', 'e', ['flag']);
  if (g.pending) g.chooseRetreat(g.pending.options.dests[0]);
  assert.deepEqual(g.marks, {});
});

test('matériel après 1942 : effet seulement si l\'unité ne s\'est pas déplacée', () => {
  const g = mk({ hexes: [{ x: 12, y: 4, terrain: 'forest' }], units: [u('m', 'allies', 'infantry', 4, 4, 'mortar1942'), u('g', 'allies', 'infantry', 8, 4, 'mg1942'), u('t', 'allies', 'infantry', 8, 6, 'at1942'), u('e', 'axis', 'infantry', 12, 4), u('c', 'axis', 'armor', 12, 6)] });
  const m = g.unit('m');
  assert.deepEqual([g.range(m), dice(g, 'm', 'e'), g._needsLOS(m)], [4, 1, false]);
  assert.equal(g._resolveDice(g.unit('g'), g.unit('e'), ['star']).hits, 1);
  assert.equal(g._resolveDice(g.unit('t'), g.unit('c'), ['star']).hits, 1);
  g.move('m', 6, 4); g.unit('g').moved = 1; g.unit('t').moved = 1;
  assert.deepEqual([g.range(m), dice(g, 'm', 'e'), g._needsLOS(m), m.cannotFight], [3, 0, true, false], 'la forêt protège de nouveau');
  assert.equal(g._resolveDice(g.unit('g'), g.unit('e'), ['star']).hits, 0);
  assert.equal(g._resolveDice(g.unit('t'), g.unit('c'), ['star']).hits, 0);
});

test('Tigre : les dés qui touchent sont relancés, il faut une grenade ; les drapeaux ne comptent pas', () => {
  const g = mk({ units: [u('a', 'allies', 'infantry', 8, 4), u('t', 'axis', 'armor', 10, 4, 'tiger')] }, { phase: 'combat' });
  const t = g.unit('t');
  g.rollDice = (n) => Array(n).fill('armor');
  assert.deepEqual(g._resolveDice(g.unit('a'), t, ['armor', 'grenade', 'flag']), { hits: 0, flags: 0, reroll: ['armor', 'armor'] });
  g.rollDice = (n) => Array(n).fill('grenade');
  g.attack('a', 't', ['armor', 'flag']);
  assert.equal(g.medals.allies, 1);
});

test('chasseurs de chars, FLAK 88, Nebelwerfer, artillerie mobile', () => {
  const g = mk({ hexes: [{ x: 12, y: 4, terrain: 'village' }, { x: 10, y: 4, terrain: 'forest' }], units: [
    u('h', 'allies', 'armor', 6, 4, 'hunter'), u('k', 'allies', 'artillery', 6, 6, 'flak'), u('n', 'allies', 'artillery', 12, 4, 'nebel'), u('m', 'allies', 'artillery', 2, 8, 'mobile'),
    u('i', 'axis', 'infantry', 14, 4), u('c', 'axis', 'armor', 14, 6)] });
  const h = g.unit('h');
  assert.deepEqual([h.figs, g.movementAllowance(h), g.range(h), g.baseDice('armor', 4, 'hunter')], [4, 2, 4, 2]);
  assert.equal(g._resolveDice(g.unit('c'), h, ['star']).hits, 1, 'une étoile les touche…');
  assert.equal(g._resolveDice(g.unit('i'), h, ['star']).hits, 0, '… sauf si elle vient de l\'infanterie');
  const k = g.unit('k');
  assert.deepEqual([g.range(k), g._needsLOS(k), g._resolveDice(k, g.unit('c'), ['star']).hits], [4, true, 1]);
  assert.equal(dice(g, 'i', 'n'), 3, 'le village ne protège pas un Nebelwerfer');
  const m = g.unit('m');
  assert.deepEqual([g.movementAllowance(m), g.canFightAfterMove(m, 1), g.canFightAfterMove(m, 2)], [2, true, false]);
});

test('camion : rend une figurine sans médaille ; 3 véhicules détruits = 1 médaille', () => {
  const units = [u('t', 'allies', 'infantry', 8, 4, 'truck'), u('a', 'allies', 'infantry', 10, 4), foe, ...[0, 2, 4].map((x) => u('v' + x, 'allies', 'infantry', x, 8, 'truck'))];
  const g = mk({ units }, { phase: 'combat' });
  assert.deepEqual(g.resupplyTargets('t'), []);
  g.unit('a').figs = 2;
  g.resupply('t', 'a');
  assert.deepEqual([g.unit('a').figs, g.unit('a').cannotFight, !!g.unit('t'), g.medals.axis], [3, true, false, 0]);
  g._lose(g.unit('v0'), 1, 'axis'); g._lose(g.unit('v2'), 1, 'axis'); assert.equal(g.medals.axis, 0);
  g._lose(g.unit('v4'), 1, 'axis'); assert.equal(g.medals.axis, 1);
});

test('camion : ne combat pas, +2 hexagones sur route', () => {
  const g = mk({ hexes: [0, 2, 4, 6, 8, 10].map((x) => ({ x, y: 4, terrain: 'road' })), units: [u('t', 'allies', 'infantry', 0, 4, 'truck'), foe] });
  assert.ok(g.reachable('t').has('8,4')); assert.ok(!g.reachable('t').has('10,4'));
  g.phase = 'combat'; g.unit('e').x = 2; g.unit('e').y = 4;
  assert.deepEqual(g.legalTargets('t'), []);
});

test('voiture de commandement : 1 unité de plus dans sa section, cartes Section seulement', () => {
  const g = new Game({ handSize: { allies: 0, axis: 0 }, units: [u('c', 'allies', 'infantry', 0, 8, 'car'), u('a', 'allies', 'infantry', 2, 8), u('b', 'allies', 'infantry', 4, 8), foe] }, { rng: makeRng(1) });
  g.hands.allies.push({ id: 's', kind: 'section', orders: { left: 1 } });
  g.playCard('allies', 's');
  assert.ok(g.canActivate(['a', 'b'])); assert.ok(!g.canActivate(['a', 'b', 'c']));
});

test('contrôle des villages : 2 médailles à l\'Axe au départ, prises à 3 puis 5 villages, gardées après le départ de l\'unité', () => {
  const vs = [0, 4, 8, 12, 16];
  const g = mk({ rules: { villageControl: { allied: [[0, 4]] } }, hexes: vs.map((x, i) => ({ x, y: 4, terrain: i ? 'village' : 'church' })), units: [u('a', 'allies', 'infantry', 2, 4), u('b', 'allies', 'infantry', 6, 4), foe] });
  const m = () => [g.medalCount('allies'), g.medalCount('axis')];
  assert.deepEqual([g.villageCount('allies'), ...m()], [1, 0, 2]);
  g.move('a', 4, 4); g.move('b', 8, 4);
  assert.deepEqual([g.villageCount('allies'), ...m()], [3, 1, 1]);
  Object.assign(g.unit('a'), { moved: 0, x: 2, y: 4 }); g._updateObjectives();
  assert.deepEqual(m(), [1, 1], 'le village reste allié');
  Object.assign(g.unit('e'), { x: 8, y: 4 }); Object.assign(g.unit('b'), { x: 6, y: 4 }); g._updateObjectives();
  assert.deepEqual(m(), [0, 2], 'repris par l\'Axe');
  assert.equal(g.clone().villageCount('allies'), 2);
});

test('contrôle des plages : 1 à l\'Axe tant qu\'il est sur la plage ou à côté, sinon 2 aux Alliés ; le littoral ne compte pas', () => {
  const hexes = []; for (let x = 0; x <= 24; x += 2) { hexes.push({ x, y: 6, terrain: 'beach' }, { x, y: 8, terrain: 'coast' }); }
  const g = mk({ rules: { beachControl: {} }, hexes, units: [u('a', 'allies', 'infantry', 0, 8), u('e', 'axis', 'infantry', 2, 4), u('f', 'axis', 'infantry', 13, 5), u('h', 'axis', 'infantry', 22, 8)] });
  assert.deepEqual([g.medalCount('axis'), g.medalCount('allies')], [1, 4], 'centre tenu ; gauche et droite libres');
  g.unit('e').x = 1; g.unit('e').y = 5;
  assert.deepEqual([g.medalCount('axis'), g.medalCount('allies')], [2, 2]);
});

test('contrôle d\'un pont : unité dessus ou à côté, sans ennemi dessus ni à côté', () => {
  const g = mk({ rules: { bridgeControl: { hexes: [[10, 4]] } }, hexes: [{ x: 10, y: 4, terrain: 'river', obstacles: ['bridge'] }], units: [u('a', 'allies', 'infantry', 6, 4), foe] });
  assert.equal(g.medalCount('allies'), 0);
  g.move('a', 8, 4); assert.equal(g.medalCount('allies'), 1);
  Object.assign(g.unit('e'), { x: 12, y: 4 }); assert.equal(g.medalCount('allies'), 0);
});

test('présence dans les trois sections : l\'hexagone à cheval compte pour deux', () => {
  const g = mk({ rules: { sectionPresence: { side: 'axis', of: 'allies' } }, units: [u('a', 'allies', 'infantry', 7, 5), foe] });
  assert.equal(g.medalCount('axis'), 1);
  g.units.push({ ...g.unit('a'), id: 'b', x: 20, y: 6 });
  assert.equal(g.medalCount('axis'), 0);
});

test('falaises et escarpements : 2 hexagones, infanterie seulement, jamais depuis l\'océan', () => {
  const g = mk({ rules: { bluffs: true }, hexes: [{ x: 8, y: 4, terrain: 'hill' }, { x: 6, y: 4, terrain: 'coast' }, { x: 10, y: 4, terrain: 'beach' }, { x: 7, y: 5, terrain: 'sea' }],
    units: [u('a', 'allies', 'infantry', 6, 4), u('b', 'allies', 'infantry', 10, 4), u('c', 'allies', 'armor', 9, 5), u('s', 'allies', 'infantry', 7, 5), foe] });
  assert.equal(g.reachable('a').get('8,4').steps, 2); assert.equal(g.reachable('b').get('8,4').steps, 2);
  assert.ok(g.reachable('c').has('8,4'), 'depuis l\'intérieur : colline ordinaire');
  assert.ok(!g.reachable('s').has('8,4'));
  assert.equal(g._canTakeGround(g.unit('a'), { x: 8, y: 4 }), false, 'falaise'); assert.equal(g._canTakeGround(g.unit('b'), { x: 8, y: 4 }), true, 'escarpement');
  Object.assign(g.unit('c'), { x: 12, y: 4 }); g.units.splice(g.units.indexOf(g.unit('b')), 1);
  assert.equal(g.reachable('c').get('8,4')?.path.length, 3, 'les blindés font le tour');
});

test('embouchure : arrêt, -1 dé, pas de passage vers un pont', () => {
  const g = mk({ hexes: [{ x: 8, y: 4, terrain: 'estuary' }, { x: 10, y: 4, terrain: 'river', obstacles: ['bridge'] }], units: [u('a', 'allies', 'infantry', 6, 4), u('b', 'allies', 'infantry', 8, 6), u('e', 'axis', 'infantry', 9, 3)] });
  assert.ok(g.reachable('a').has('8,4'));
  Object.assign(g.unit('a'), { x: 8, y: 4 });
  assert.equal(g._bridgeStepOk({ x: 8, y: 4 }, { x: 10, y: 4 }), false); assert.equal(g.reachable('a').get('10,4').path.length, 2, 'en faisant le tour'); assert.equal(dice(g, 'a', 'e'), 2);
});

test('retraite : parachutistes dans toutes les directions, Axe vers l\'une ou l\'autre ligne', () => {
  const g = mk({ rules: { retreatAnyDir: [{ side: 'allies', badge: 'airborne' }], retreatAnyEdge: 'axis' }, units: [u('a', 'allies', 'infantry', 8, 4, 'airborne'), u('b', 'allies', 'infantry', 14, 4), u('e', 'axis', 'infantry', 20, 4)] });
  const n = (id) => g._retreatOptions(g.unit(id), 1).dests.length;
  assert.deepEqual([n('a'), n('b'), n('e')], [6, 2, 4]);
});

test('supériorité aérienne : 2 dés contre 1, et pas de jet de renforts pour l\'Axe au tour suivant', () => {
  const g = new Game({ handSize: { allies: 0, axis: 0 }, rules: { airSuperiority: 'axis', reinforcements: { allies: { near: true }, axis: { near: true } } }, units: [u('a', 'allies', 'infantry', 2, 8), foe] }, { rng: makeRng(1) });
  g.hands.allies.push({ id: 's', effect: 'airstrike', orders: {} }); g.playCard('allies', 's');
  assert.equal(g.strikeDice(), 1); assert.equal(g.reinfDenied, null, 'les Alliés n\'ont pas la supériorité ici');
  const h = new Game({ ...g.scenario, rules: { ...g.scenario.rules, airSuperiority: 'allies' } }, { rng: makeRng(1) });
  h.hands.allies.push({ id: 's', effect: 'airstrike', orders: {} }); h.hands.axis.push({ id: 'x', orders: { any: 1 } }, { id: 'y', orders: { any: 1 } });
  h.playCard('allies', 's'); assert.equal(h.strikeDice(), 2);
  h.strike(['e'], [['star', 'infantry']]);
  assert.equal(h.unit('e').figs, 2);
  h.endTurn(); h.drainEvents(); h.playCard('axis', 'x');
  assert.equal(h.reinf, null); assert.ok(h.drainEvents().some((e) => e.type === 'reinforceDenied'));
  assert.equal(h.reinfDenied, null, 'un seul tour');
});

test('soutien d\'artillerie hors-carte : Reconnaissance 1 en Tir de barrage, l\'étoile touche', () => {
  const g = new Game({ handSize: { allies: 0, axis: 0 }, rules: { offMapArtillery: 'allies' }, units: [u('a', 'allies', 'infantry', 2, 8), foe] }, { rng: makeRng(1) });
  const card = makeDeck().find((c) => c.drawTwo);
  g.hands.allies.push(card); g.playCard('allies', card.id, { asBarrage: true });
  assert.deepEqual([g.phase, g.pending.kind, g.strikeDice()], ['strike', 'barrage', 4]);
  g.strike(['e'], [['star', 'star', 'armor', 'armor']]);
  assert.equal(g.unit('e').figs, 2);
  assert.equal(g.canReconBarrage('axis', card), false);
});

/** Partie dont le jet de renforts donne exactement `faces`. */
function reinf(faces, rules, extra = {}) {
  const g = new Game({ handSize: { allies: 0, axis: 0 }, medalsToWin: 9, rules: { reinforcements: rules, ...extra.rules }, hexes: extra.hexes, units: extra.units ?? [u('a', 'allies', 'infantry', 8, 4), foe] }, { rng: makeRng(2) });
  g.rolled = [];
  g.rollDice = (n) => { g.rolled.push(n); return faces; };
  const card = { id: 'k', kind: 'section', orders: { left: 1, center: 1 }, ...extra.card };
  g.hands.allies.push(card, { id: 'z', orders: {} }); g.playCard('allies', 'k');
  if (g.phase === 'activate') g.activate([]);
  return g;
}

test('renforts : dés = cartes en main (+2 pour une Reconnaissance 1), chaque dé ne sert qu\'une fois', () => {
  const g = reinf(['star', 'infantry', 'infantry', 'infantry'], { allies: { near: true } });
  assert.deepEqual(g.rolled, [2]);
  assert.deepEqual(g.reinforcementOptions().map((o) => o.id), ['infantry', 'at', 'mortar', 'mg']);
  const n = g.callReinforcement('infantry', 10, 4);
  assert.deepEqual([n.figs, n.activated, n.cannotFight, g.legalMoves(n.id).length], [4, true, false, 0], 'peut combattre, ne bouge plus');
  assert.deepEqual(g.reinforcementOptions(), []);
  assert.deepEqual(reinf([], { allies: { near: true } }, { card: { drawTwo: true } }).rolled, [4]);
});

test('renforts : pas de combat à côté d\'un ennemi, dans un village, ni pour l\'artillerie', () => {
  const g = reinf(['star', 'star', 'star', 'star', 'star', 'star', 'star', 'star', 'star', 'star', 'star', 'star'], { allies: { near: true } },
    { hexes: [{ x: 10, y: 4, terrain: 'village' }], units: [u('a', 'allies', 'infantry', 8, 4), u('e', 'axis', 'infantry', 5, 3)] });
  assert.equal(g.callReinforcement('elite', 7, 3).cannotFight, true);
  assert.equal(g.callReinforcement('armor', 10, 4).cannotFight, true);
  assert.equal(g.callReinforcement('artillery', 9, 5).cannotFight, true);
});

test('renforts : pions Entry, forêt pour les Résistants, village contrôlé pour le camion, liste limitée', () => {
  const all = ['star', 'infantry', 'infantry', 'infantry', 'infantry', 'armor', 'grenade'];
  const at = (g, id) => g.reinforcementOptions().find((o) => o.id === id)?.hexes.map((h) => `${h.x},${h.y}`);
  const g = reinf(all, { allies: { entry: [[0, 8], [2, 8]] } }, { rules: { villageControl: { allied: [[16, 4]] } }, hexes: [{ x: 10, y: 4, terrain: 'forest' }, { x: 20, y: 4, terrain: 'forest' }, { x: 16, y: 4, terrain: 'village' }, { x: 18, y: 6, terrain: 'village' }] });
  assert.deepEqual(at(g, 'infantry'), ['0,8', '2,8']);
  assert.deepEqual(at(g, 'resistance'), ['10,4']); assert.equal(at(g, 'airborne').length, 6); assert.deepEqual(at(g, 'truck'), ['16,4']);
  assert.equal(at(g, 'tiger'), undefined);
  const h = reinf(all, { allies: { near: true, only: ['airborne'] } });
  assert.deepEqual(h.reinforcementOptions().map((o) => o.id), ['airborne']);
});

test('renforts : 4 étoiles = une unité au choix ; 5 étoiles = aussi à côté d\'une unité amie', () => {
  const s = (n) => Array(n).fill('star');
  const four = reinf(s(4), { allies: { entry: [[0, 8]] } }), five = reinf(s(5), { allies: { entry: [[0, 8]] } });
  const n = (g) => g.reinforcementOptions().find((o) => o.id === 'supArm').hexes.length;
  assert.deepEqual([n(four), n(five)], [1, 7]);
  five.callReinforcement('supArm', 0, 8); assert.equal(five.reinf.pool.star, 1);
});

test('renforts : par la plage quand deux sections voisines sont contrôlées', () => {
  const hexes = []; for (let x = 0; x <= 24; x += 2) hexes.push({ x, y: 8, terrain: 'beach' });
  const r = (units) => reinf(['star', 'infantry', 'infantry'], { allies: { beach: true } }, { rules: { beachControl: {} }, hexes, units });
  assert.equal(r([u('a', 'allies', 'infantry', 8, 4), u('e', 'axis', 'infantry', 12, 8)]).reinforcementOptions().length, 0, 'gauche et droite ne se touchent pas');
  assert.equal(r([u('a', 'allies', 'infantry', 8, 4), u('e', 'axis', 'infantry', 24, 8)]).reinforcementOptions()[0].hexes.length, 9);
});

test('renforts : un drapeau déplace une unité de plus, sans combat', () => {
  const g = reinf(['flag'], { allies: { near: true } });
  assert.equal(g.phase, 'move'); assert.ok(g.flagMoves('a').length);
  g.flagMove('a', 10, 4);
  assert.deepEqual([g.unit('a').cannotFight, g.reinf.flags, g.unit('a').x], [true, 0, 10]);
  assert.throws(() => g.flagMove('a', 12, 4));
});

test('renforts : possibles aussi avec une carte sans déplacement (Tir de barrage, Fusillade)', () => {
  const g = reinf(['flag'], { allies: { near: true } }, { card: { effect: 'barrage', kind: 'tactic', orders: {} } });
  assert.equal(g.phase, 'strike');
  g.strike(['e'], [['star', 'star', 'star', 'star']]);
  assert.equal(g.phase, 'move');
  g.endMovePhase(); g.endTurn(); assert.equal(g.reinf, null);
});

test('tableau des renforts : unités connues du moteur, coûts complets', () => {
  for (const o of REINFORCEMENTS) {
    if (o.badge) assert.ok(BADGES[o.badge], o.id);
    if (!o.only5) assert.equal(o.cost.star, 1, o.id);
  }
});

test('fiches de règles : chaque nouvelle unité dit ce qui la distingue', async () => {
  const { badgeSheet, objectiveText } = await import('../src/ui/rules-text.js');
  const { readFileSync } = await import('node:fs');
  const g = new Game(JSON.parse(readFileSync(new URL('../scenarios/essai-02.json', import.meta.url))), { rng: makeRng(1), deck: makeDeck() });
  for (const q of g.units.filter((v) => v.badge)) {
    const s = badgeSheet(g, q);
    assert.doesNotMatch(s.sections[0].lines.join(' '), /Aucune différence|undefined|NaN/, q.badge);
  }
  for (const o of g.objectives) assert.doesNotMatch(objectiveText(o), /undefined/);
});
