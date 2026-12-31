// Règles du Campaign Book vol. 1 ajoutées en v0.33.0 (jeu/src/engine/campaign-rules.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Game } from '../src/engine/game.js';
import { makeRng } from '../src/engine/rng.js';
import { ACTIONS } from '../src/remote.js';
import { Ai } from '../src/ai/ai.js';
import { hexSheet, unitRules } from '../src/ui/rules-text.js';
import { inf, arm, art } from './helpers.js';

function mk(sc, { phase = 'move', turn = 'allies', card, activate, seed = 1 } = {}) {
  const g = new Game({ hexes: [], ...sc, firstPlayer: turn, handSize: { allies: 0, axis: 0 }, medalsToWin: sc.medalsToWin ?? 9 }, { rng: makeRng(seed) });
  g.hands[turn].push({ id: 'c', kind: 'section', name: 'Test', orders: { any: 20 }, ...card });
  if (phase === 'play') return g;
  g.playCard(turn, 'c');
  if (phase === 'activate') return g;
  if (g.phase === 'activate') g.activate(activate ?? g.units.filter((u) => u.side === turn).map((u) => u.id));
  if (phase === 'combat' && g.phase === 'move') g.endMovePhase();
  return g;
}
const at = (o, extra) => ({ ...o, ...extra });
const foe = inf('x', 'axis', 12, 0);
const load = (id) => JSON.parse(readFileSync(new URL(`../scenarios/${id}.json`, import.meta.url), 'utf8'));

test('percée de blindés : un ordre de la section, sur la ligne adverse, pendant un seul tour', () => {
  assert.ok(ACTIONS.has?.('armorBreak') ?? ACTIONS.includes('armorBreak'));
  const g = mk({ units: [inf('a', 'allies', 4, 8), foe], rules: { armorBreak: { allies: { count: 2 } } } }, { phase: 'activate', card: { orders: { left: 2 } } });
  const hx = g.armorBreakHexes();
  assert.ok(hx.length && hx.every((h) => h.y === 0 && h.x <= 8), JSON.stringify(hx)); // section gauche des Alliés
  assert.throws(() => g.armorBreak(12, 0));
  const u = g.armorBreak(2, 0);
  assert.equal(u.type, 'armor'); assert.equal(u.figs, 3); assert.equal(g.orders.left, 1);
  g.armorBreak(4, 0);
  assert.equal(g.armorBreakHexes().length, 0); // deux au plus
  assert.throws(() => g.armorBreak(6, 0));
});
test('percée : l\'unité arrivée combat ce tour-ci, ne bouge plus, et rien ne reste pour un autre tour', () => {
  const g = mk({ units: [inf('a', 'allies', 4, 8), inf('x', 'axis', 3, 1)], rules: { armorBreak: { allies: { count: 2 } } } }, { phase: 'activate' });
  const u = g.armorBreak(2, 0);
  g.activate(['a']); assert.equal(g.legalMoves(u.id).length, 0);
  g.endMovePhase();
  assert.ok(g.legalTargets(u.id).length);
  g.turnCount += 2; g.phase = 'activate'; g.orders = { left: 0, center: 0, right: 0, any: 3 };
  assert.equal(g.armorBreakHexes().length, 0);
});
test('percée : seulement après n unités ennemies éliminées, aux hexagones prévus', () => {
  const g = mk({ units: [inf('x', 'axis', 12, 0), inf('a', 'allies', 4, 8)], rules: { armorBreak: { axis: { count: 1, after: 3, hexes: [[24, 4]] } } } }, { phase: 'activate', turn: 'axis' });
  assert.equal(g.armorBreakHexes().length, 0);
  g.special.kills.axis = 3;
  assert.deepEqual(g.armorBreakHexes(), [{ x: 24, y: 4 }]);
});

test('la nuit tombe : de 6 hexagones à 1, et le jour ne revient pas', () => {
  const g = mk({ units: [inf('a', 'allies', 4, 8), foe], rules: { night: { side: 'allies', fall: true } } });
  g.special.visibility = null; g.special.nightDir = -1;
  g.rollDice = () => ['star', 'star', 'flag', 'flag'];
  g._nightRoll(); assert.equal(g.special.visibility, 4);
  g._nightRoll(); g._nightRoll(); assert.equal(g.special.visibility, 1);
  g._nightRoll(); assert.equal(g.special.visibility, 1);
});

test('écran de fumée posé avant le premier tour : 3 hexagones voisins', () => {
  const g = new Game(load('devant-falaise'), { rng: makeRng(3) });
  assert.equal(g.phase, 'setupPlace');
  g.placeSetup(12, 6);
  assert.ok(g.setupHexes().every((h) => Math.abs(h.x - 12) <= 2 && Math.abs(h.y - 6) <= 1));
  g.placeSetup(10, 6); g.placeSetup(8, 6);
  assert.equal(g.special.smoke.length, 3); assert.equal(g.phase, 'play');
  const ia = new Game(load('devant-falaise'), { rng: makeRng(3) });
  for (let i = 0; i < 3; i++) new Ai(ia, 'allies', makeRng(1)).step();
  assert.equal(ia.phase, 'play');
});

test('Mont Pinçon : à l\'Axe même vide, aux Alliés dès qu\'une unité y est', () => {
  const g = new Game(load('mont-pincon'), { rng: makeRng(1) });
  const v = () => [g.medalCount('axis'), g.medalCount('allies')];
  assert.deepEqual(v(), [1, 0]);
  const pin = new Set(['10,0', '12,0', '14,0', '11,1', '13,1', '12,2']);
  g.units = g.units.filter((u) => !pin.has(`${u.x},${u.y}`));
  assert.deepEqual(v(), [1, 0]);
  const a = g.units.find((u) => u.side === 'allies'); a.x = 12; a.y = 2;
  assert.deepEqual(v(), [0, 1]);
  assert.ok(g._steep({ x: 12, y: 2 }) && !g._steep({ x: 21, y: 7 })); // les autres collines sont ordinaires
});

test('escarpement : infranchissable depuis la route, ordinaire ailleurs', () => {
  const g = new Game(load('stonne'), { rng: makeRng(1) });
  assert.ok(!g._bridgeEntryOk({ x: 13, y: 1 }, { x: 14, y: 2 }));
  assert.ok(!g._bridgeEntryOk({ x: 14, y: 2 }, { x: 13, y: 1 }));
  assert.ok(g._bridgeEntryOk({ x: 13, y: 3 }, { x: 14, y: 2 }));
  assert.ok(g._bridgeEntryOk({ x: 14, y: 2 }, { x: 16, y: 2 }));
});
test('Eben-Emael : murs fermés du dehors, plats du dedans ; tourelle sabotée = médaille, bunker retiré', () => {
  const g = new Game(load('eben-emael'), { rng: makeRng(1) });
  assert.ok(!g._bridgeEntryOk({ x: 7, y: 7 }, { x: 8, y: 6 }));
  assert.ok(g._bridgeEntryOk({ x: 9, y: 5 }, { x: 8, y: 6 }));
  assert.ok(g._high({ x: 10, y: 6 }) && !g._high({ x: 7, y: 7 }));
  const u = g.units.find((q) => q.side === 'axis'); u.x = 13; u.y = 7; u.activated = true;
  g.turn = 'axis'; g.phase = 'combat';
  assert.ok(g.demolishTarget(u.id));
  g.demolish(u.id, ['star', 'flag', 'flag']);
  assert.ok(!g.cell(13, 7).obstacles.includes('bunker')); assert.equal(g.medals.axis, 1);
  assert.equal(g.demolishTarget(u.id), null); // une seule fois
});

test('Bouvignes : falaises depuis la rive (infanterie, 2 hexagones), écluses pour l\'infanterie, pont flottant après Dinant', () => {
  const g = new Game(load('bouvignes'), { rng: makeRng(1) });
  assert.equal(g._stepCost({ x: 12, y: 4 }, { x: 13, y: 5 }), 2);
  assert.equal(g._stepCost({ x: 12, y: 6 }, { x: 13, y: 5 }), 1);
  assert.ok(g._blocked(g.cell(6, 2), g.units.find((u) => u.type === 'armor')));
  assert.ok(!g._blocked(g.cell(6, 2), g.units.find((u) => u.type === 'infantry')));
  const tank = g.units.find((u) => u.type === 'armor'), foot = g.units.find((u) => u.type === 'infantry');
  g.units = g.units.filter((u) => u === tank || u === foot || (u.x === 20 && u.y === 4));
  assert.ok(!g._stepLegal(tank, [{ x: 14, y: 4 }], { x: 15, y: 5 }) && g._stepLegal(foot, [{ x: 14, y: 4 }], { x: 15, y: 5 }));
  assert.ok(g._stepLegal(tank, [{ x: 14, y: 6 }], { x: 15, y: 5 }));
  const c = { id: 'z', kind: 'section', name: 'Attaque (flanc droit)', orders: { left: 3, center: 3, right: 3 } };
  g.hands.axis.push(c);
  assert.equal(g.bridgeCardHexes(c, 'axis').float.length, 0);
  Object.assign(g.unitAt(20, 4), { side: 'axis' });
  assert.ok(g.bridgeCardHexes(c, 'axis').float.length);
});

test('sorties réservées : 2 infanteries ordinaires pour 1 médaille, blindés seulement', () => {
  const g = mk({ units: [inf('a', 'axis', 8, 0), inf('b', 'axis', 10, 0), at(inf('e', 'axis', 12, 0), { badge: 'elite' }), arm('t', 'axis', 14, 0), inf('y', 'allies', 0, 8)], rules: { exit: { side: 'axis', hexes: [[8, 0], [10, 0], [12, 0], [14, 0]], medals: 1, types: ['infantry'], plain: true, per: 2 } } }, { turn: 'axis' });
  assert.ok(!g.canExit(g.unit('e')) && !g.canExit(g.unit('t')));
  g.exitBoard('a'); assert.equal(g.medalCount('axis'), 0);
  g.exitBoard('b'); assert.equal(g.medalCount('axis'), 1);
});
test('Sedan : pas de victoire sans une unité sortie', () => {
  const g = mk({ medalsToWin: 2, units: [inf('a', 'axis', 18, 8), foe, inf('y', 'allies', 0, 8)], rules: { mustExit: { side: 'axis' }, exit: { side: 'axis', hexes: [[18, 8]], medals: 1 } } }, { turn: 'axis' });
  g.medals.axis = 5; g._checkVictory(); assert.ok(!g.winner);
  g.exitBoard('a'); g._checkVictory(); assert.equal(g.winner, 'axis');
});

test('garnison incomplète : pas de médaille, le bunker tombe avec elle ; groupe T13 : 1 médaille pour les trois', () => {
  const g = mk({ hexes: [{ x: 6, y: 4, terrain: 'plain', obstacles: ['bunker'] }], units: [at(inf('b', 'allies', 6, 4), { figs: 2, medalValue: 0, fixed: true, bunkerFalls: true }), at(arm('p', 'allies', 8, 6), { figs: 1, medalValue: 0, group: 't', groupMedal: 1 }), at(arm('q', 'allies', 10, 6), { figs: 1, medalValue: 0, group: 't', groupMedal: 1 }), inf('y', 'allies', 0, 8), foe] }, { turn: 'axis' });
  g._lose(g.unit('b'), 2, 'axis');
  assert.equal(g.medals.axis, 0); assert.ok(!g.cell(6, 4).obstacles.includes('bunker'));
  g._lose(g.unit('p'), 1, 'axis'); assert.equal(g.medals.axis, 0);
  g._lose(g.unit('q'), 1, 'axis'); assert.equal(g.medals.axis, 1);
});

test('réserve, une seule nation par tour, soldats qui attendent, embrasure, premier drapeau ignoré', () => {
  const g = mk({ units: [at(arm('r', 'allies', 0, 8), { waitKills: 2 }), at(inf('f', 'allies', 4, 8), { nation: 'fr' }), at(inf('b', 'allies', 6, 8), { nation: 'gb' }), at(inf('w', 'allies', 8, 4), { noBattle: true }), inf('x', 'axis', 9, 3), at(arm('v', 'allies', 20, 4), { ignoreFlag: true })], rules: { orderNation: 'allies' } }, { phase: 'activate' });
  const ok = (...ids) => g.canActivate(ids);
  assert.ok(!ok('r')); assert.ok(ok('f') && ok('b') && !ok('f', 'b') && ok('f', 'v'));
  g.special.kills.allies = 2; assert.ok(ok('r'));
  g.activate(['w']); g.endMovePhase(); assert.equal(g.legalTargets('w').length, 0);
  assert.equal(g._ignoredFlags(g.unit('v')) - g._ignoredFlags({ ...g.unit('v'), ignoreFlag: false }), 1);
  const h = mk({ units: [at(art('c', 'allies', 10, 8), { onlySection: 'left' }), inf('x', 'axis', 6, 6), inf('z', 'axis', 14, 6)] }, { phase: 'combat' });
  assert.deepEqual(h.legalTargets('c').map((t) => t.targetId), ['x']);
});

test('artillerie : doit voir sa cible quand le scénario le demande', () => {
  const sc = { hexes: [{ x: 12, y: 4, terrain: 'forest' }], units: [art('g', 'allies', 12, 6), inf('x', 'axis', 12, 2)] };
  assert.equal(mk(sc, { phase: 'combat' }).legalTargets('g').length, 1);
  assert.equal(mk({ ...sc, hexes: [{ x: 12, y: 4, terrain: 'forest' }, { x: 11, y: 5, terrain: 'forest' }, { x: 13, y: 5, terrain: 'forest' }, { x: 11, y: 3, terrain: 'forest' }, { x: 13, y: 3, terrain: 'forest' }], rules: { artilleryLOS: true } }, { phase: 'combat' }).legalTargets('g').length, 0);
});

test('Dunkerque : monter à bord, évacuer au tour suivant, une médaille, la barque revient', () => {
  const beach = [2, 4, 6, 8].map((x) => ({ x, y: 6, terrain: 'beach' })), sea = [1, 3, 5, 7, 9].map((x) => ({ x, y: 7, terrain: 'sea' })).concat([0, 2, 4, 6, 8, 10].map((x) => ({ x, y: 8, terrain: 'sea' })));
  const g = mk({ hexes: [...beach, ...sea], units: [at(inf('a', 'allies', 4, 6), { figs: 2, noBattle: true }), inf('b', 'allies', 8, 6), at(art('l', 'allies', 4, 8), { badge: 'craft' }), foe] });
  g.move('l', 5, 7);
  assert.equal(g._boardHexes(g.unit('b')).length, 0); // 4 soldats : trop nombreux
  g.move('a', 5, 7);
  assert.ok(!g.unit('a')); assert.equal(g.unit('l').cargo.figs, 2);
  assert.ok(!g.canExit(g.unit('l'))); // pas le même tour
  g.turnsPlayed.allies++; Object.assign(g.unit('l'), { moved: 0, activated: true });
  assert.ok(g.canExit(g.unit('l')));
  g.exitBoard('l');
  assert.equal(g.medals.allies, 1); assert.equal(g.unit('l').cargo, null);
  assert.deepEqual([g.unit('l').x, g.unit('l').y], [4, 8]);
});
test('embarcation : une grenade la touche, pas un soldat ; coulée avec ses passagers = 1 médaille', () => {
  const g = mk({ hexes: [{ x: 4, y: 8, terrain: 'sea' }], units: [at(art('l', 'allies', 4, 8), { badge: 'craft' }), inf('a', 'allies', 20, 8), foe] }, { turn: 'axis' });
  const l = g.unit('l'); l.cargo = { figs: 2, turn: 0 };
  assert.equal(g._resolveDice(null, l, ['infantry', 'armor', 'star']).hits, 0);
  assert.equal(g._resolveDice(null, l, ['grenade']).hits, 1);
  assert.equal(g._resolveDice(null, l, ['star'], 'star').hits, 1);
  g._lose(l, 1, 'axis'); assert.equal(g.medals.axis, 1);
});

test('Brandebourgeois : relance quand ils sont touchés ; le soldat ennemi part quand ils combattent', () => {
  const g = mk({ units: [at(inf('b', 'axis', 8, 4), { badge: 'brandenburg' }), inf('a', 'allies', 9, 5)] }, { turn: 'axis', phase: 'combat' });
  const b = g.unit('b');
  assert.equal(b.figs, 4);
  g.rollDice = () => ['flag'];
  assert.equal(g._resolveDice(g.unit('a'), b, ['infantry', 'grenade']).hits, 0);
  g.rollDice = () => ['infantry'];
  assert.equal(g._resolveDice(g.unit('a'), b, ['infantry']).hits, 1); assert.equal(b.figs, 3); assert.ok(!b.disguised);
  const h = mk({ units: [at(inf('b', 'axis', 8, 4), { badge: 'brandenburg' }), inf('a', 'allies', 9, 5)] }, { turn: 'axis', phase: 'combat' });
  h.attack('b', 'a', ['star', 'star', 'star']);
  assert.equal(h.unit('b').figs, 3); assert.equal(h.medals.allies, 0);
});

test('Tikhvine : le train décharge aussi quand le wagon atteint sa gare', () => {
  const g = new Game(load('tikhvine'), { rng: makeRng(1) });
  assert.ok(g._atStation([22, 4], [21, 5]) && g._atStation([15, 7], [14, 8]) && !g._atStation([19, 7], [17, 7]));
});
test('îles baltes : les commandos tombent dans la section gauche', () => {
  for (let s = 1; s < 9; s++) {
    const g = new Game(load('iles-baltes'), { rng: makeRng(s) });
    const e = g.events.find((q) => q.type === 'paradrop');
    assert.equal(e.created + e.lost, 3);
    assert.ok(g.units.filter((u) => u.side === 'axis' && u.badge === 'elite').every((u) => u.x <= 8));
    assert.equal(g.medals.allies, 0);
  }
});
test('ponts minés de Crécy : l\'Axe a posé les mines', () => {
  const g = new Game(load('crecy-sur-serre'), { rng: makeRng(1) });
  assert.ok(['bridge', 'mines'].every((o) => g.cell(7, 1).obstacles.includes(o)));
});
test('règles affichées : aucun texte vide pour les unités de ces scénarios', () => {
  for (const id of ['dunkerque', 'raseiniai', 'stonne', 'niwi', 'percee-de-sedan', 'wittmann', 'route-de-sedan']) {
    const g = new Game(load(id), { rng: makeRng(1) });
    for (const u of g.units) assert.ok(unitRules(g, u).every((t) => typeof t === 'string' && t && !/undefined|null|NaN/.test(t)), id);
    for (const h of g.hexes) assert.ok(!/undefined|NaN/.test(JSON.stringify(hexSheet(g, h.x, h.y))), id);
  }
});
