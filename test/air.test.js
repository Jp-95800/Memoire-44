import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/engine/game.js';
import { makeRng } from '../src/engine/rng.js';
import { makeDeck } from '../src/engine/cards.js';
import { AIR_CARDS, makeAirDeck, airSuperiority } from '../src/engine/data/air-deck.js';
import { recordActions, replay } from '../src/remote.js';
import { inf, arm, art } from './helpers.js';

const LEFT = { kind: 'section', name: 'Attaque', orders: { left: 3 } };
const ANY = { kind: 'tactic', name: 'Ordre du QG', orders: { any: 4 } };
/** Partie en phase d'activation ; `planes` : {allies:{type,x,y…}} ; `air`/`foeAir` : codes des mains. */
function mk({ units, card = ANY, planes = {}, allies = [], axis = [], hexes = [], ...sc }) {
  const g = new Game({ units, hexes, firstPlayer: 'allies', handSize: { allies: 0, axis: 0 }, medalsToWin: 6, ...sc }, { rng: makeRng(3), air: true });
  let n = 0;
  const get = (code) => ({ ...AIR_CARDS.find((c) => c.code === code), id: `${code}#${++n}` });
  g.air.hands = { allies: allies.map(get), axis: axis.map(get) };
  const full = { fighter: { mg: 9, bomb: 0 }, fb: { mg: 3, bomb: 3 }, bomber: { mg: 0, bomb: 6 } };
  for (const [s, p] of Object.entries(planes)) g.air.planes[s] = { ...full[p.type], landed: false, ...p };
  if (card) { g.hands.allies.push({ id: 'c', ...card }); g.playCard('allies', 'c'); }
  return g;
}
const cid = (g, side, code) => g.air.hands[side].find((c) => c.code === code).id;
const P = (s) => s.split(' ').map((q) => q.split(',').map(Number));

test('paquet : 30 cartes, Attaque aérienne retirée, supériorité et débarquement', () => {
  assert.equal(makeAirDeck().length, 30);
  assert.equal(new Set(makeAirDeck().map((c) => c.id)).size, 30);
  assert.equal(airSuperiority({ front: 'ouest', year: 1944 }), 'allies');
  assert.equal(airSuperiority({ front: 'est', year: 1941 }), 'axis');
  assert.equal(airSuperiority({ front: 'est', year: 1944 }), null);
  assert.equal(airSuperiority({ front: 'mediterranee', year: 1942 }), null);
  const g = new Game({ units: [], front: 'ouest', year: 1944, landing: true }, { rng: makeRng(1), deck: makeDeck(), air: true });
  assert.equal(g.air.hands.allies.length, 2); assert.equal(g.air.hands.axis.length, 1);
  assert.ok(![...g.deck, ...g.hands.allies, ...g.hands.axis].some((c) => c.effect === 'airstrike'));
  const h = new Game({ units: [] }, { rng: makeRng(1), deck: makeDeck() });
  assert.equal(h.air, null); assert.equal(h.planeAt(0, 0), null);
});

test('déployer : carte Section, un ordre de la section, premier hexagone compté dans les 4', () => {
  const g = mk({ units: [inf('a', 'allies', 0, 8), inf('e', 'axis', 2, 4), arm('f', 'axis', 4, 4)], card: LEFT, allies: ['AC05'] });
  assert.deepEqual(g.airDeployTypes(), ['fighter', 'fb', 'bomber']);
  assert.throws(() => g.airDeploy('fighter', cid(g, 'allies', 'AC05'), 12, 4), /section/);
  g.airDeploy('fighter', cid(g, 'allies', 'AC05'), 2, 4); // hexagone occupé : permis
  assert.equal(g.orders.left, 2); assert.equal(g.airEffect(), null, 'carte de bombardier sans effet pour un chasseur');
  g.airCancel();
  assert.equal(g.orders.left, 3); assert.equal(g.air.hands.allies.length, 1); assert.equal(g.air.planes.allies, null);
  g.airDeploy('fighter', cid(g, 'allies', 'AC05'), 2, 4);
  g.activate(['a']);
  assert.throws(() => g.endMovePhase(), /avion/);
  assert.ok(g.airCheck([[2, 4]].map(([x, y]) => ({ x, y }))), 'pas d\'arrêt sur une unité');
  assert.match(g.airCheck(P('2,4 4,4 6,4 8,4 10,4').map(([x, y]) => ({ x, y }))), /Trajet/);
  g.airMove(P('2,4 4,4 6,4'), { tokens: [{ i: 0, kind: 'mg', n: 1 }, { i: 1, kind: 'mg', n: 1 }] });
  assert.equal(g.air.planes.allies.mg, 7);
  g.endMovePhase();
  assert.throws(() => g.endTurn(), /avion/);
  g.airAttack([['infantry'], ['grenade']]);
  assert.equal(g.unit('e').figs, 3); assert.equal(g.unit('f').figs, 3, 'la grenade ne touche pas à la mitrailleuse');
  g.endTurn();
  assert.deepEqual(g.air.planes.allies, { type: 'fighter', x: 6, y: 4, mg: 7, bomb: 0, landed: false });
});

test('pas de déploiement avec une carte Tactique, de nuit, ou avec un avion déjà en vol', () => {
  const units = [inf('a', 'allies', 0, 8), inf('e', 'axis', 24, 0)];
  assert.equal(mk({ units, allies: ['AC05'] }).airDeployTypes().length, 0);
  assert.equal(mk({ units, card: LEFT, allies: ['AC05'], planes: { allies: { type: 'fb', x: 4, y: 4 } } }).airDeployTypes().length, 0);
  assert.equal(mk({ units, card: LEFT, allies: [] }).airDeployTypes().length, 0);
  const g = mk({ units, card: LEFT, allies: ['AC05'], rules: { night: { side: 'axis', start: 1 } } });
  assert.equal(g.airDeployTypes().length, 0);
});

test('vol : 3 cibles qui se suivent, pas deux fois le même hexagone, jamais à travers un avion ennemi', () => {
  const g = mk({ units: [inf('a', 'allies', 0, 8), inf('e', 'axis', 4, 4), inf('f', 'axis', 8, 4)], planes: { allies: { type: 'fighter', x: 2, y: 4 }, axis: { type: 'bomber', x: 3, y: 3 } } });
  g.airActivate(); g.activate(['a']);
  const o = (s) => P(s).map(([x, y]) => ({ x, y }));
  assert.match(g.airCheck(o('3,3 5,3')), /Trajet/);
  assert.match(g.airCheck(o('4,4 2,4')), /Trajet/);
  assert.match(g.airCheck(o('4,4 6,4 8,4 10,4'), { tokens: [{ i: 0, kind: 'mg', n: 1 }, { i: 2, kind: 'mg', n: 1 }] }), /se suivre/);
  assert.match(g.airCheck(o('4,4 6,4'), { tokens: [{ i: 0, kind: 'bomb', n: 1 }] }), /munitions/);
  assert.match(g.airCheck(o('4,4 6,4'), { tokens: [{ i: 0, kind: 'mg', n: 3 }] }), /seul jeton/);
  assert.equal(g.airCheck(o('4,4 6,4 8,4 10,4'), { tokens: [{ i: 0, kind: 'mg', n: 1 }] }), null);
  assert.deepEqual(g.airDefaultTokens(o('4,4 6,4')), [{ i: 0, kind: 'mg', n: 1 }]);
});

test('troupes au sol : on passe sous un avion ami, pas sous un avion ennemi ; il bloque la ligne de mire', () => {
  const g = mk({ units: [inf('a', 'allies', 0, 4), inf('e', 'axis', 6, 4)], hexes: [], planes: { allies: { type: 'fighter', x: 2, y: 4 }, axis: { type: 'fighter', x: 1, y: 3 } } });
  g.activate(['a']);
  const to = new Set(g.legalMoves('a').map((m) => `${m.x},${m.y}`));
  assert.ok(!to.has('2,4')); assert.ok(to.has('4,4')); assert.ok(!to.has('1,3'));
  g.endMovePhase();
  assert.ok(!g.lineOfSight({ x: 0, y: 4 }, { x: 6, y: 4 }));
  assert.deepEqual(g.legalTargets('a'), [], 'au contact d\'un avion : pas de tir ailleurs');
  assert.equal(g.planeTarget('a').dice, 3);
});

test('cartes d\'attaque : Feu à volonté, Doublez le feu, Roquettes, Tapis de bombes', () => {
  const units = [inf('a', 'allies', 0, 8), inf('e', 'axis', 4, 4), arm('t', 'axis', 6, 4), inf('b', 'allies', 7, 5)];
  const fly = (type, code, path, tokens) => {
    const g = mk({ units: units.map((u) => ({ ...u })), planes: { allies: { type, x: 2, y: 4 } }, allies: [code] });
    g.airActivate(); g.airPlay(cid(g, 'allies', code)); g.activate(['a']); g.airMove(P(path), { tokens }); g.endMovePhase();
    return g;
  };
  let g = fly('fighter', 'AC12', '4,4 6,4 8,4', [{ i: 0, kind: 'mg', n: 3 }, { i: 1, kind: 'mg', n: 1 }]);
  g.airAttack(); let at = g.drainEvents().filter((e) => e.type === 'attack');
  assert.equal(at[0].faces.length, 3);
  g = fly('fighter', 'AC11', '4,4 6,4 8,4', [{ i: 0, kind: 'mg', n: 1 }]);
  g.airAttack([['star', 'infantry']]); assert.equal(g.unit('e').figs, 2);
  g = fly('fb', 'AC01', '4,4 6,4 8,4', [{ i: 0, kind: 'bomb', n: 1 }, { i: 1, kind: 'bomb', n: 1 }]);
  g.airAttack(); at = g.drainEvents().filter((e) => e.type === 'attack');
  assert.equal(at[0].faces.length, 1);
  g = fly('bomber', 'AC04', '4,4 5,3', [{ i: 0, kind: 'bomb', n: 1 }]);
  g.airAttack([['infantry', 'grenade'], ['armor']]);
  assert.equal(g.unit('e').figs, 2); assert.equal(g.unit('t').figs, 2);
  g = fly('bomber', 'AC04', '4,4 6,4 8,4', [{ i: 1, kind: 'bomb', n: 1 }]); // une unité amie voisine est touchée
  g.airAttack([['star', 'star'], ['star'], ['star']]);
  assert.equal(g.unit('b').figs, 3); assert.equal(g.unit('e').figs, 3); assert.equal(g.unit('t').figs, 1);
});

test('une seule carte Combat aérien par tour ; Pleins gaz et Repérage ne combattent pas', () => {
  const units = [inf('a', 'allies', 8, 6), inf('e', 'axis', 10, 4)];
  let g = mk({ units, planes: { allies: { type: 'fighter', x: 2, y: 4 } }, allies: ['AC13', 'AC11'] });
  g.airActivate(); g.airPlay(cid(g, 'allies', 'AC13'));
  assert.ok(!g.canAirPlay(g.air.hands.allies[0]));
  g.activate(['a']); assert.equal(g.airRange(), 8);
  assert.match(g.airCheck(P('4,4 6,4 8,4 10,4 12,4').map(([x, y]) => ({ x, y })), { tokens: [{ i: 3, kind: 'mg', n: 1 }] }), /ne combat pas/);
  g = mk({ units, planes: { allies: { type: 'fighter', x: 6, y: 4 } }, allies: ['AC15'] });
  g.airActivate(); g.airPlay(cid(g, 'allies', 'AC15')); g.activate(['a']);
  g.airMove(P('8,4')); g.endMovePhase();
  assert.equal(g.legalTargets('a')[0].dice, 3, 'à 2 hexagones : 2 dés + 1');
});

test('Tête brûlée : activation gratuite et une carte piochée en fin de tour', () => {
  const g = mk({ units: [inf('a', 'allies', 0, 8), inf('e', 'axis', 24, 0)], card: LEFT, planes: { allies: { type: 'bomber', x: 20, y: 4 } }, allies: ['AC10'] });
  assert.ok(!g.canAirActivate());
  g.airPlay(cid(g, 'allies', 'AC10')); assert.equal(g.orders.left, 3);
  g.activate(['a']); g.airMove(P('18,4')); g.endMovePhase(); g.endTurn();
  assert.equal(g.air.hands.allies.length, 1);
});

test('duel : confirmation, avion abattu = médaille, carte et type perdu ; drapeau = départ', () => {
  const units = [inf('a', 'allies', 0, 8), inf('e', 'axis', 24, 0)];
  const start = (axis = [], allies = []) => {
    const g = mk({ units, planes: { allies: { type: 'fighter', x: 2, y: 4 }, axis: { type: 'fb', x: 8, y: 4 } }, axis, allies });
    g.airActivate(); g.activate(['a']); g.airMove(P('4,4 6,4')); g.endMovePhase(); return g;
  };
  let g = start();
  g.airDuel({ faces: ['grenade', 'grenade', 'star'], confirm: ['grenade', 'infantry'] });
  assert.equal(g.air.planes.axis, null); assert.equal(g.medals.allies, 1); assert.deepEqual(g.air.lost.axis, ['fb']); assert.equal(g.air.hands.allies.length, 1);
  assert.ok(!g.canAirDuel());
  g = start(); g.airDuel({ faces: ['grenade', 'flag', 'star'], confirm: ['flag'] });
  assert.equal(g.air.planes.axis, null); assert.equal(g.medals.allies, 0); assert.deepEqual(g.air.lost.axis, []);
  g = start([], ['AC14']); g.airDuel({ card: cid(g, 'allies', 'AC14'), faces: ['star', 'flag'], confirm: ['infantry'] });
  assert.ok(g.air.planes.axis, 'coup non confirmé');
  g = start(['AC09']); g.airDuel({ faces: ['grenade'], confirm: ['grenade'] });
  assert.equal(g.phase, 'airOffer'); assert.equal(g.actor(), 'axis');
  g.airRespond(g.pending.cards[0], { faces: ['star'], confirm: ['grenade'] });
  assert.equal(g.air.planes.allies, null); assert.ok(g.air.planes.axis); assert.equal(g.medals.axis, 1); assert.equal(g.phase, 'combat');
  g.endTurn();
});

test('DCA camouflée et Embuscade : l\'avion abattu ne termine pas son attaque', () => {
  const units = [inf('a', 'allies', 0, 8), inf('e', 'axis', 4, 4), inf('f', 'axis', 6, 4)];
  let g = mk({ units, planes: { allies: { type: 'fighter', x: 2, y: 4 } }, axis: ['AC08'] });
  const tokens = [{ i: 0, kind: 'mg', n: 1 }, { i: 1, kind: 'mg', n: 1 }];
  g.airActivate(); g.activate(['a']); g.airMove(P('4,4 6,4 8,4'), { tokens });
  assert.equal(g.phase, 'airOffer');
  g.airRespond(null); assert.equal(g.phase, 'airOffer', 'second jeton : la carte est proposée de nouveau');
  g.airRespond(g.pending.cards[0], { faces: ['star'], confirm: ['infantry'] });
  assert.equal(g.phase, 'move'); assert.equal(g.air.planes.allies.x, 8); assert.equal(g.air.tokens.length, 2);
  g = mk({ units, planes: { allies: { type: 'fighter', x: 2, y: 4 } } });
  g.hands.axis.push({ id: 'amb', name: 'Embuscade', reaction: 'ambush' });
  g.airActivate(); g.activate(['a']); g.airMove(P('4,4 6,4 8,4'), { tokens });
  g.airRespond('ambush', { faces: ['grenade'], confirm: ['grenade'] });
  assert.equal(g.air.planes.allies, null); assert.equal(g.air.tokens.length, 0); assert.equal(g.medals.axis, 1);
  g.endMovePhase(); assert.ok(!g.canAirAttack()); g.endTurn();
});

test('tir sol-air : artillerie à 2 hexagones avec 4 dés, prise de terrain, Batteries anti-aériennes', () => {
  let g = mk({ units: [art('g', 'allies', 4, 4), inf('a', 'allies', 7, 3), inf('e', 'axis', 24, 0)], planes: { axis: { type: 'bomber', x: 8, y: 4 } }, allies: ['AC07'] });
  g.activate(['g', 'a']); g.endMovePhase();
  assert.deepEqual(g.planeTarget('g'), { distance: 2, dice: 4, landed: false });
  g.attackPlane('g', { faces: ['star', 'flag'] }); assert.ok(g.air.planes.axis);
  g.attackPlane('a', { card: cid(g, 'allies', 'AC07'), faces: ['star'], confirm: ['grenade'] });
  assert.equal(g.phase, 'takeGround'); g.takeGround(true);
  assert.equal(g.unit('a').x, 8); assert.equal(g.medals.allies, 1);
});

test('munitions : repli obligatoire sans jeton, repli libre, pas de redéploiement dans le tour', () => {
  let g = mk({ units: [inf('a', 'allies', 0, 8), inf('e', 'axis', 24, 0)], card: null, planes: { allies: { type: 'fighter', x: 2, y: 4 } }, allies: ['AC05'] });
  g.airWithdraw(); g.hands.allies.push({ id: 'c', ...LEFT }); g.playCard('allies', 'c');
  assert.equal(g.airDeployTypes().length, 0); assert.deepEqual(g.air.lost.allies, []);
  g = mk({ units: [inf('a', 'allies', 0, 8), inf('e', 'axis', 24, 0)], planes: { axis: { type: 'fighter', x: 2, y: 4, mg: 0 } } });
  g.activate(['a']); g.endMovePhase(); g.endTurn();
  assert.equal(g.air.planes.axis, null); assert.ok(g.drainEvents().some((e) => e.type === 'airGone' && e.reason === 'empty'));
});

test('bombardement stratégique : une grenade prend l\'objectif, l\'infanterie ennemie le reprend, pas deux fois', () => {
  const g = mk({ units: [inf('a', 'allies', 0, 8), inf('e', 'axis', 8, 3 - 1)], planes: { allies: { type: 'bomber', x: 2, y: 4 } }, hexes: [{ x: 6, y: 4, terrain: 'village' }], objectives: [{ id: 'v', side: 'allies', x: 6, y: 4 }] });
  g.airActivate(); g.activate(['a']); g.airMove(P('4,4 6,4'), { bombing: true });
  assert.equal(g.air.planes.allies.bomb, 5); assert.equal(g.medalCount('allies'), 0, 'un avion ne prend pas d\'objectif');
  g.endMovePhase(); g.airAttack([['grenade']]);
  assert.equal(g.medalCount('allies'), 1);
  const e = g.unit('e'); g.air.planes.allies.x = 20; e.x = 6; e.y = 4; g._updateObjectives();
  assert.equal(g.medalCount('allies'), 0); e.x = 8; g._updateObjectives(); assert.equal(g.medalCount('allies'), 0);
  assert.equal(g.bombTarget({ x: 6, y: 4 }), null);
});

test('aérodrome : munitions refaites au tour suivant ; au sol, une grenade ou un drapeau suffit', () => {
  const mkA = () => {
    const g = mk({ units: [inf('a', 'allies', 0, 8), inf('e', 'axis', 8, 6)], hexes: [{ x: 6, y: 4, terrain: 'airfield' }], planes: { allies: { type: 'fighter', x: 2, y: 4, mg: 1 } } });
    g.airActivate(); g.activate(['a']); g.airMove(P('4,4 6,4'), { land: true }); g.endMovePhase(); g.endTurn();
    g.hands.axis.push({ id: 'd', ...ANY }); g.playCard('axis', 'd'); g.activate(['e']); g.endMovePhase(); return g;
  };
  let g = mkA();
  assert.deepEqual(g.planeTarget('e'), { distance: 2, dice: 2, landed: true });
  g.attackPlane('e', { faces: ['flag', 'infantry'] });
  assert.equal(g.air.planes.allies, null); assert.equal(g.medals.axis, 1);
  g = mkA(); g.endTurn(); assert.equal(g.air.planes.allies.mg, 9);
});

test('Action héroïque : une étoile active l\'avion, +1 dé par jeton ; paquet mélangé et une carte chacun', () => {
  const g = mk({ units: [inf('a', 'allies', 0, 8), inf('e', 'axis', 4, 4)], card: { kind: 'tactic', effect: 'heroic', orders: {} }, planes: { allies: { type: 'fighter', x: 2, y: 4 } } });
  g.rule.star = 1; g.airActivate(); assert.equal(g.rule.star, 0);
  g.activate([]); g.airMove(P('4,4 6,4'), { tokens: [{ i: 0, kind: 'mg', n: 1 }] }); g.endMovePhase();
  g.airAttack(); assert.equal(g.drainEvents().find((e) => e.type === 'attack').faces.length, 2);
  while (g.phase === 'retreat') g.chooseRetreat(g.pending.options.dests[0]);
  g.endTurn(); assert.equal(g.air.hands.allies.length, 1); assert.equal(g.air.hands.axis.length, 1);
});

test('drapeaux de l\'attaque aérienne : retraite, puis suite de l\'attaque ; sauvegarde et rejeu identiques', () => {
  const sc = { units: [inf('a', 'allies', 0, 8), inf('e', 'axis', 4, 4), inf('f', 'axis', 6, 4)], hexes: [], firstPlayer: 'allies', handSize: { allies: 0, axis: 0 } };
  const make = () => { const g = new Game(sc, { rng: makeRng(9), air: true }); g.air.planes.allies = { type: 'fighter', x: 2, y: 4, mg: 9, bomb: 0, landed: false }; g.hands.allies.push({ id: 'c', ...ANY }); return g; };
  const g = make(), log = recordActions(g, []);
  g.playCard('allies', 'c'); g.airActivate(); g.activate(['a']);
  g.airMove(P('4,4 6,4 8,4'), { tokens: [{ i: 0, kind: 'mg', n: 1 }, { i: 1, kind: 'mg', n: 1 }] }); g.endMovePhase();
  g.airAttack([['flag'], ['infantry']]);
  assert.equal(g.phase, 'retreat'); g.chooseRetreat(g.pending.options.dests[0]);
  assert.equal(g.unit('f').figs, 3); assert.equal(g.phase, 'combat');
  g.endTurn();
  const h = make(); replay(h, log); assert.deepEqual(h.serialize(), g.serialize());
  const k = new Game(sc); k.restore(g.serialize()); assert.deepEqual(k.serialize(), g.serialize());
});

test('ordre de déplacement (Breakthrough) : l\'avion bouge sans combattre', () => {
  const g = mk({ units: [inf('a', 'allies', 0, 8), inf('e', 'axis', 4, 4)], card: { ...LEFT, moves: 1 }, planes: { allies: { type: 'fighter', x: 2, y: 4 }, axis: { type: 'bomber', x: 8, y: 4 } } });
  g.activate(['a']); g.airMoveOrder(); assert.equal(g.moveOrdersLeft(), 0);
  assert.deepEqual(g.airDefaultTokens([{ x: 4, y: 4 }, { x: 6, y: 4 }]), []);
  g.airMove(P('4,4 6,4')); g.endMovePhase(); assert.ok(!g.canAirDuel());
});
