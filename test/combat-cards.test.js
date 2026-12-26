import test from 'node:test';
import { Ai } from '../src/ai/ai.js';
import assert from 'node:assert/strict';
import { Game } from '../src/engine/game.js';
import { makeRng } from '../src/engine/rng.js';
import { COMBAT_CARDS, makeCombatDeck } from '../src/engine/data/combat-decks.js';
import { recordActions, replay } from '../src/remote.js';
import { deckFor } from '../src/engine/cards.js';
import { inf, arm, art } from './helpers.js';

/** Partie minimale avec des mains de cartes Combat choisies (codes). `card` : carte de Commandement jouée ; `activate` : unités activées. */
function mk(kind, { units, hexes = [], rules, allies = [], axis = [], card = { orders: { any: 20 } }, activate, turn = 'allies' }) {
  const g = new Game({ units, hexes, rules, firstPlayer: turn, handSize: { allies: 0, axis: 0 }, medalsToWin: 6 }, { rng: makeRng(1), combatCards: kind });
  let n = 0;
  const get = (code) => ({ ...COMBAT_CARDS[kind].find((c) => c.code === code), id: `${code}#${++n}` });
  g.combat.hands = { allies: allies.map(get), axis: axis.map(get) };
  g.hands[turn].push({ id: 'c', kind: 'section', ...card });
  g.playCard(turn, 'c');
  if (activate !== false && g.phase === 'activate') g.activate(activate ?? units.filter((u) => u.side === turn).map((u) => u.id));
  return g;
}
const id = (g, side, code) => g.combat.hands[side].find((c) => c.code === code).id;
const own = (g, code, opts) => g.playCombat(id(g, g.turn, code), opts);
const can = (g, code, special = false) => g.combatOption(g.combat.hands[g.turn].find((c) => c.code === code), special);

test('trois paquets de 20 cartes, 2 cartes par joueur, rien sans l\'option', () => {
  for (const k of ['winter', 'desert', 'jungle']) {
    const d = makeCombatDeck(k);
    assert.equal(d.length, 20, k);
    assert.equal(new Set(d.map((c) => c.id)).size, 20);
    const g = new Game({ units: [] }, { rng: makeRng(1), combatCards: k });
    assert.equal(g.combat.hands.allies.length, 2); assert.equal(g.combat.hands.axis.length, 2); assert.equal(g.combat.deck.length, 16);
  }
  const g = new Game({ units: [] }, { rng: makeRng(1) });
  assert.equal(g.combat, null); assert.deepEqual(g.combatPlays(), []);
  assert.throws(() => new Game({ units: [] }, { combatCards: 'lune' }));
});

test('pioche : 1 carte Combat après une Reconnaissance, pas après une autre carte ; Action héroïque : chacun pioche', () => {
  const units = [inf('a', 'allies', 0, 8), inf('e', 'axis', 20, 0)];
  let g = mk('winter', { units, card: { orders: { any: 1 }, drawTwo: true } });
  g.endMovePhase(); g.endTurn();
  assert.equal(g.combat.hands.allies.length, 1);
  g = mk('winter', { units, card: { orders: { any: 1 } } });
  g.endMovePhase(); g.endTurn();
  assert.equal(g.combat.hands.allies.length, 0);
  g = mk('winter', { units, card: { effect: 'heroic', kind: 'tactic', orders: {} }, activate: false });
  assert.equal(g.combat.hands.allies.length, 1); assert.equal(g.combat.hands.axis.length, 1);
});

test('WC03 Sol gelé : 3 unités au plus, +1 hexagone', () => {
  const g = mk('winter', { units: [inf('a', 'allies', 0, 8), arm('b', 'allies', 8, 8), inf('c', 'allies', 12, 8), inf('d', 'allies', 16, 8), inf('e', 'axis', 20, 0)], allies: ['WC03'] });
  assert.throws(() => own(g, 'WC03', { units: ['a', 'b', 'c', 'd'] }));
  own(g, 'WC03', { units: ['a', 'b'] });
  assert.equal(g.movementAllowance(g.unit('a')), 3); assert.equal(g.movementAllowance(g.unit('b')), 4); assert.equal(g.movementAllowance(g.unit('c')), 2);
  assert.equal(g.combat.discard.length, 1);
});

test('WC05 Plus de carburant : le véhicule reste sur place et ne combat pas ; l\'infanterie n\'est pas concernée', () => {
  const g = mk('winter', { units: [arm('t', 'allies', 4, 4), inf('a', 'allies', 12, 8), inf('e', 'axis', 8, 4)], axis: ['WC05'] });
  g.move('a', 14, 8); assert.equal(g.phase, 'move');
  g.move('t', 6, 4);
  assert.equal(g.phase, 'combatOffer'); assert.equal(g.actor(), 'axis');
  g.respondCombat(id(g, 'axis', 'WC05'));
  assert.equal(g.phase, 'move'); assert.equal(g.unit('t').x, 4); assert.deepEqual(g.legalMoves('t'), []);
  g.endMovePhase(); assert.deepEqual(g.legalTargets('t'), []);
});

test('réaction refusée : l\'action continue ; « ne plus demander » vaut pour le tour', () => {
  const g = mk('desert', { units: [arm('t', 'allies', 4, 4), arm('b', 'allies', 12, 8), inf('e', 'axis', 20, 0)], axis: ['DC03'] });
  g.move('t', 6, 4); g.respondCombat(null, { mute: true });
  assert.equal(g.unit('t').x, 6);
  g.move('b', 14, 8); assert.equal(g.phase, 'move'); assert.equal(g.unit('b').x, 14);
});

test('DC05 Moteur ensablé : reste sur place mais combat', () => {
  const g = mk('desert', { units: [arm('t', 'allies', 4, 4), inf('e', 'axis', 8, 4)], axis: ['DC05'] });
  g.move('t', 6, 4); g.respondCombat(id(g, 'axis', 'DC05')); g.endMovePhase();
  assert.equal(g.legalTargets('t').length, 1);
});

test('interdit contre une unité qui profite d\'une carte Combat, ou contre un joueur qui en a joué une avec sa carte de Commandement', () => {
  const units = [arm('t', 'allies', 4, 4), art('g', 'allies', 12, 8), inf('e', 'axis', 20, 0)];
  let g = mk('desert', { units, allies: ['DC12'], axis: ['DC03'] });
  own(g, 'DC12'); g.move('t', 6, 4);
  assert.equal(g.phase, 'move');
  g = mk('desert', { units, allies: ['DC09'], axis: ['DC03'] });
  own(g, 'DC09', { units: ['t'] }); g.move('t', 6, 4);
  assert.equal(g.phase, 'move'); assert.equal(g.unit('t').x, 6);
});

test('À l\'affût : le défenseur lance ses dés en premier, puis l\'attaque a lieu', () => {
  const g = mk('winter', { units: [inf('a', 'allies', 4, 4), inf('e', 'axis', 6, 4)], axis: ['WC06'] });
  g.endMovePhase(); g.attack('a', 'e', ['infantry', 'star', 'star']);
  assert.equal(g.phase, 'combatOffer');
  g.respondCombat(id(g, 'axis', 'WC06'), { dice: ['infantry', 'grenade', 'star'] });
  assert.equal(g.unit('a').figs, 2); assert.equal(g.unit('e').figs, 3);
});
test('À l\'affût : un drapeau fait perdre l\'attaque, sauf avec Ténacité', () => {
  const units = [inf('a', 'allies', 4, 4), inf('e', 'axis', 6, 4)];
  let g = mk('winter', { units, axis: ['WC06'] });
  g.endMovePhase(); g.attack('a', 'e', ['infantry', 'star', 'star']);
  g.respondCombat(id(g, 'axis', 'WC06'), { dice: ['flag'] });
  assert.equal(g.phase, 'retreat'); g.chooseRetreat(g.pending.options.dests[0]);
  assert.equal(g.unit('e').figs, 4); assert.deepEqual(g.legalTargets('a'), []);
  g = mk('winter', { units, axis: ['WC06'], allies: ['WC09'] });
  g.endMovePhase(); g.attack('a', 'e', ['infantry', 'star', 'star']);
  g.respondCombat(id(g, 'axis', 'WC06'), { dice: ['flag'] });
  assert.equal(g.phase, 'combatOffer'); assert.equal(g.actor(), 'allies');
  g.respondCombat(id(g, 'allies', 'WC09'));
  assert.equal(g.unit('a').x, 4); assert.equal(g.unit('e').figs, 3, 'l\'attaque a eu lieu');
});
test('JC05 : +1 dé pour l\'infanterie japonaise', () => {
  const g = mk('jungle', { rules: { japanese: 'axis' }, units: [inf('a', 'allies', 4, 4), { ...inf('e', 'axis', 6, 4), figs: 4 }], axis: ['JC05'] });
  let n = 0; const roll = g.rollDice.bind(g); g.rollDice = (k) => { n ||= k; return roll(k).map(() => 'star'); };
  g.endMovePhase(); g.attack('a', 'e'); g.respondCombat(id(g, 'axis', 'JC05'));
  assert.equal(n, 5, '3 dés + unité complète + carte');
});

test('Repli : jusqu\'à 3 hexagones à travers ses unités, l\'ennemi perd son attaque', () => {
  const g = mk('winter', { units: [inf('a', 'allies', 4, 6), inf('e', 'axis', 5, 5), inf('f', 'axis', 4, 4), inf('h', 'axis', 6, 4)], hexes: [{ x: 5, y: 3, terrain: 'forest' }], axis: ['WC07'] });
  g.endMovePhase(); g.attack('a', 'e'); g.respondCombat(id(g, 'axis', 'WC07'));
  assert.equal(g.phase, 'combatPlace'); assert.equal(g.actor(), 'axis');
  assert.ok(!g.pending.hexes.some((h) => h.y === 4 && [4, 6].includes(h.x)));
  g.placeCombat(...['x', 'y'].map((k) => g.pending.hexes.find((h) => h.y === 2)[k]));
  assert.equal(g.unit('e').y, 2); assert.equal(g.unit('e').figs, 4);
  assert.equal(g.phase, 'combat'); assert.deepEqual(g.legalTargets('a'), []);
});
test('Repli d\'hiver : seulement au contact ; Repli du désert : aussi à distance', () => {
  const units = [inf('a', 'allies', 4, 6), inf('e', 'axis', 8, 6)];
  let g = mk('winter', { units, axis: ['WC07'] }); g.endMovePhase(); g.attack('a', 'e', ['star', 'star']);
  assert.equal(g.phase, 'combat');
  g = mk('desert', { units, axis: ['DC07'] }); g.endMovePhase(); g.attack('a', 'e', ['star', 'star']);
  assert.equal(g.phase, 'combatOffer');
});

test('Plus de munitions : ligne de départ de la section (hiver) ; 4 hexagones en arrière (désert, à distance)', () => {
  const units = [inf('a', 'allies', 4, 4), inf('e', 'axis', 8, 4)];
  let g = mk('winter', { units, axis: ['WC08'] }); g.endMovePhase(); g.attack('a', 'e'); g.respondCombat(id(g, 'axis', 'WC08'));
  assert.ok(g.pending.hexes.length && g.pending.hexes.every((h) => h.y === 8 && h.x <= 8));
  const h = g.pending.hexes[0]; g.placeCombat(h.x, h.y);
  assert.equal(g.unit('a').y, 8); assert.equal(g.unit('e').figs, 4); assert.deepEqual(g.legalTargets('a'), []);
  g = mk('desert', { units: [inf('a', 'allies', 4, 2), inf('e', 'axis', 8, 2)], axis: ['DC08'] }); g.endMovePhase(); g.attack('a', 'e'); g.respondCombat(id(g, 'axis', 'DC08'));
  assert.ok(g.pending.hexes.some((q) => q.y === 6) && g.pending.hexes.every((q) => [6, 8].includes(q.y)));
});

test('Ténacité : une carte ignore un drapeau, plusieurs cartes en ignorent plusieurs, barrage compris', () => {
  let g = mk('winter', { units: [inf('a', 'allies', 4, 6), inf('e', 'axis', 8, 6)], axis: ['WC02', 'WC13', 'WC06'] });
  g.endMovePhase(); g.attack('a', 'e', ['flag', 'flag']);
  assert.equal(g.pending.cards.length, 2, 'À l\'affût n\'a pas le symbole');
  g.respondCombat(g.pending.cards[0]); assert.equal(g.phase, 'combatOffer');
  g.respondCombat(g.pending.cards[0]); assert.equal(g.phase, 'combat'); assert.equal(g.unit('e').x, 8);
  g = mk('winter', { units: [inf('a', 'allies', 4, 6), inf('e', 'axis', 8, 6)], axis: ['WC02'], card: { effect: 'barrage', kind: 'tactic', orders: {} } });
  g.strike(['e'], [['flag', 'star', 'star', 'star']]);
  assert.equal(g.phase, 'combatOffer'); g.respondCombat(g.pending.cards[0]);
  assert.equal(g.unit('e').y, 6); assert.equal(g.phase, 'combat');
});

test('Baroud d\'honneur : drapeaux ignorés et riposte au contact', () => {
  const g = mk('desert', { units: [inf('a', 'allies', 4, 6), inf('e', 'axis', 6, 6)], axis: ['DC16'] });
  g.endMovePhase(); g.attack('a', 'e', ['flag', 'flag', 'infantry']);
  g.respondCombat(id(g, 'axis', 'DC16'), { dice: ['infantry', 'star', 'star'] });
  assert.equal(g.unit('e').x, 6); assert.equal(g.unit('e').figs, 3); assert.equal(g.unit('a').figs, 3); assert.equal(g.phase, 'combat');
});

test('Tempête de sable : 1 hexagone et combat au contact seulement', () => {
  const g = mk('desert', { units: [arm('t', 'allies', 4, 4), inf('e', 'axis', 8, 4)], axis: ['DC01'], activate: false });
  assert.equal(g.phase, 'combatOffer'); g.respondCombat(id(g, 'axis', 'DC01'));
  assert.equal(g.phase, 'activate'); g.activate(['t']);
  assert.ok(g.legalMoves('t').every((m) => m.steps === 1));
  g.endMovePhase(); assert.deepEqual(g.legalTargets('t'), []);
  g.endTurn(); assert.equal(g.combat.storm, null);
});

test('Au cœur du combat : prise de terrain dans une forêt puis nouveau combat', () => {
  const g = mk('winter', { units: [inf('a', 'allies', 4, 6), { ...inf('e', 'axis', 6, 6), figs: 1 }, inf('f', 'axis', 8, 6)], hexes: [{ x: 6, y: 6, terrain: 'forest' }], allies: ['WC04'] });
  g.endMovePhase(); g.attack('a', 'e', ['infantry']);
  assert.equal(g.phase, 'takeGround'); own(g, 'WC04');
  assert.equal(g.unit('a').x, 6); assert.deepEqual(g.legalTargets('a').map((t) => t.targetId), ['f']);
  g.attack('a', 'f', ['infantry']); assert.equal(g.unit('f').figs, 3); assert.deepEqual(g.legalTargets('a'), []);
});

test('Commandos et Giretsu : 3 hexagones, +1 dé, puis de nouveau 3 hexagones ; Raid : 4, ni prise de terrain ni percée', () => {
  let g = mk('winter', { units: [inf('a', 'allies', 2, 6), inf('e', 'axis', 10, 6)], hexes: [{ x: 4, y: 6, terrain: 'forest' }], allies: ['WC09'] });
  own(g, 'WC09', { units: ['a'] }); g.move('a', 8, 6); g.endMovePhase();
  assert.equal(g.legalTargets('a')[0].dice, 4);
  g.attack('a', 'e', ['star']); g.moveAgain('a'); g.move('a', 2, 6); assert.equal(g.unit('a').x, 2);
  g = mk('desert', { units: [arm('t', 'allies', 2, 6), { ...inf('e', 'axis', 12, 6), figs: 1 }], allies: ['DC09'] });
  own(g, 'DC09', { units: ['t'] }); g.move('t', 10, 6); g.endMovePhase(); g.attack('t', 'e', ['infantry']);
  assert.equal(g.phase, 'combat'); g.moveAgain('t'); assert.equal(g.movementAllowance(g.unit('t')), 4);
  g = mk('desert', { turn: 'axis', units: [arm('t', 'axis', 2, 6), inf('e', 'allies', 12, 6)], axis: ['DC09'] });
  assert.equal(can(g, 'DC09'), null, 'réservée aux Alliés');
});

test('Combat en forêt, Vétérans, Tout-terrain', () => {
  let g = mk('winter', { units: [inf('a', 'allies', 2, 6), inf('e', 'axis', 6, 6)], hexes: [{ x: 4, y: 6, terrain: 'forest' }], allies: ['WC14'] });
  own(g, 'WC14', { units: ['a'] }); g.move('a', 4, 6); g.endMovePhase(); assert.equal(g.legalTargets('a').length, 1);
  const jungle = [4, 6].map((x) => ({ x, y: 6, terrain: 'jungle' }));
  g = mk('jungle', { units: [inf('a', 'allies', 2, 6), inf('e', 'axis', 10, 6)], hexes: jungle, allies: ['JC11'] });
  assert.ok(!g.legalMoves('a').some((m) => m.x === 6 && m.y === 6 && m.path[0].x === 4 && m.path[0].y === 6));
  own(g, 'JC11', { units: ['a'] }); assert.ok(g.legalMoves('a').some((m) => m.x === 6 && m.y === 6));
  g = mk('jungle', { units: [arm('t', 'allies', 2, 6), inf('e', 'axis', 12, 6)], hexes: jungle, allies: ['JC12'] });
  own(g, 'JC12', { units: ['t'] }); assert.equal(g.movementAllowance(g.unit('t')), 4);
  g.move('t', 6, 6); g.endMovePhase(); assert.equal(g.legalTargets('t').length, 1);
});

test('Observateurs : +1 dé pour l\'artillerie ; Repositionnement après le combat', () => {
  const g = mk('winter', { units: [art('g', 'allies', 4, 8), inf('e', 'axis', 8, 4)], allies: ['WC13', 'WC11'] });
  own(g, 'WC13'); g.endMovePhase();
  assert.equal(g.legalTargets('g')[0].dice, 3); assert.equal(can(g, 'WC11'), null, 'pas encore combattu');
  g.attack('g', 'e', ['star']); own(g, 'WC11');
  assert.equal(g.phase, 'combatPlace'); assert.ok(g.pending.optional);
  g.placeCombat(8, 8); assert.equal(g.unit('g').x, 8); assert.equal(g.phase, 'combat');
});

test('Nouvelles recrues : 2 dés par infanterie activée qui a des pertes, avant tout mouvement', () => {
  const g = mk('desert', { units: [inf('a', 'allies', 0, 8), inf('b', 'allies', 4, 8), inf('e', 'axis', 20, 0)], allies: ['DC13'] });
  assert.equal(can(g, 'DC13'), null, 'aucune perte');
  g.unit('a').figs = 1; own(g, 'DC13', { dice: [['infantry', 'star']] });
  assert.equal(g.unit('a').figs, 3); assert.equal(g.unit('b').figs, 4);
});

test('Abris : sacs de sable en fin de tour sous l\'infanterie qui a bougé ; Retranchements ; Blindés enterrés', () => {
  let g = mk('desert', { units: [inf('a', 'allies', 0, 8), inf('b', 'allies', 8, 8), inf('e', 'axis', 20, 0)], allies: ['DC11'] });
  own(g, 'DC11'); g.move('a', 2, 8); g.endMovePhase(); g.endTurn();
  assert.ok(g.hasObstacle(2, 8, 'sandbags')); assert.ok(!g.hasObstacle(8, 8, 'sandbags'));
  g = mk('winter', { units: [inf('a', 'allies', 2, 6), inf('b', 'allies', 2, 8), inf('e', 'axis', 8, 6)], allies: ['WC12'] });
  g.move('a', 4, 6); g.endMovePhase(); assert.equal(can(g, 'WC12'), null);
  g.attack('a', 'e', ['star']); own(g, 'WC12', { units: ['a'] }); assert.ok(g.hasObstacle(4, 6, 'sandbags'));
  g = mk('desert', { units: [arm('t', 'allies', 2, 6), inf('e', 'axis', 20, 0)], allies: ['DC17'] });
  g.move('t', 4, 6); g.endMovePhase(); own(g, 'DC17', { units: ['t'] }); assert.ok(g.hasObstacle(4, 6, 'sandbags'));
});

test('camouflage : attaque au contact seulement, perdu en bougeant ; ni barrage ni attaque aérienne', () => {
  const g = mk('winter', { units: [inf('a', 'allies', 2, 6), inf('e', 'axis', 8, 6), art('x', 'axis', 8, 4)], allies: ['WC01'] });
  g.move('a', 4, 6); g.endMovePhase(); own(g, 'WC01', { units: ['a'] }); g.endTurn();
  g.hands.axis.push({ id: 'd', orders: { any: 9 } }); g.playCard('axis', 'd'); g.activate(['e', 'x']);
  assert.ok(g.unit('a').camo); assert.deepEqual(g.strikeCandidates(), []);
  g.move('e', 6, 6); g.endMovePhase();
  assert.equal(g.legalTargets('e').length, 1); assert.deepEqual(g.legalTargets('x'), []);
  g.endTurn(); g.hands.allies.push({ id: 'f', orders: { any: 9 } }); g.playCard('allies', 'f'); g.activate(['a']);
  g.move('a', 2, 6); assert.ok(!g.unit('a').camo);
});

test('Renforts : hiver avant d\'activer (ligne de départ), désert en fin de tour (à côté d\'une unité)', () => {
  let g = mk('winter', { units: [inf('a', 'allies', 4, 4), inf('e', 'axis', 20, 0)], allies: ['WC02'], activate: false });
  own(g, 'WC02', { dice: ['grenade'] });
  assert.ok(g.pending.hexes.every((h) => h.y === 8)); assert.equal(g.pending.types.length, 3);
  g.placeCombat(4, 8, 1);
  const u = g.unitAt(4, 8); assert.equal(u.type, 'armor'); assert.equal(u.figs, 3); assert.equal(g.phase, 'activate');
  g.activate(['a']); assert.deepEqual(g.legalMoves(u.id), []); g.endMovePhase(); assert.ok(g._mayFight(u));
  g = mk('winter', { units: [inf('a', 'allies', 4, 4), inf('e', 'axis', 20, 0)], allies: ['WC02'], activate: false });
  own(g, 'WC02', { dice: ['flag'] }); assert.equal(g.phase, 'activate');
  g = mk('desert', { units: [inf('a', 'allies', 4, 4), inf('e', 'axis', 20, 0)], allies: ['DC02'] });
  assert.equal(can(g, 'DC02'), null); g.endMovePhase(); own(g, 'DC02', { dice: ['star'] });
  g.placeCombat(6, 4); assert.equal(g.unitAt(6, 4).badge, 'at1941'); assert.deepEqual(g.legalTargets(g.unitAt(6, 4).id), []);
});

test('Ordres supplémentaires : une unité de plus avec une carte Section', () => {
  const g = mk('desert', { turn: 'axis', units: [inf('a', 'axis', 20, 0), inf('b', 'axis', 22, 0), inf('e', 'allies', 0, 8)], axis: ['DC15'], card: { orders: { left: 1 } }, activate: false });
  assert.ok(!g.canActivate(['a', 'b'])); own(g, 'DC15'); assert.ok(g.canActivate(['a', 'b']));
});

test('Déminage : l\'infanterie retire les mines au lieu de combattre', () => {
  const g = mk('desert', { rules: { mines: 'axis' }, units: [inf('a', 'allies', 2, 6), inf('b', 'allies', 2, 2), inf('e', 'axis', 8, 6)], hexes: [{ x: 4, y: 6, obstacles: ['mines'] }, { x: 2, y: 2, obstacles: ['mines'] }], allies: ['DC14'] });
  own(g, 'DC14'); g.move('a', 4, 6);
  assert.ok(!g.hasObstacle(4, 6, 'mines')); assert.equal(g.unit('a').figs, 4);
  g.endMovePhase(); assert.deepEqual(g.legalTargets('a'), []); g.demine('b'); assert.ok(!g.hasObstacle(2, 2, 'mines'));
});

test('Combat de rue, Ardeur, Furie tropicale : +1 dé dans leurs conditions', () => {
  let g = mk('winter', { units: [inf('a', 'allies', 4, 6), inf('e', 'axis', 6, 6)], hexes: [{ x: 2, y: 6, terrain: 'village' }], allies: ['WC10'] });
  g.endMovePhase(); own(g, 'WC10', { units: ['a'] }); assert.equal(g.legalTargets('a')[0].dice, 4);
  g = mk('desert', { units: [inf('a', 'allies', 4, 6), inf('e', 'axis', 8, 6)], allies: ['DC15'] });
  g.endMovePhase(); own(g, 'DC15', { special: true, units: ['a'] }); assert.equal(g.legalTargets('a')[0].dice, 3, 'carte de l\'Axe jouée en Ardeur');
  g = mk('jungle', { units: [inf('a', 'allies', 4, 6), inf('e', 'axis', 6, 6)], hexes: [{ x: 4, y: 6, terrain: 'jungle' }], allies: ['JC08'] });
  g.endMovePhase(); own(g, 'JC08', { special: true, units: ['a'] }); assert.equal(g.legalTargets('a')[0].dice, 4);
});

test('Position dissimulée : attaque aussitôt, ne bouge jamais, pas de médaille', () => {
  const g = mk('jungle', { units: [inf('a', 'allies', 2, 6), inf('e', 'axis', 20, 0)], hexes: [{ x: 6, y: 6, terrain: 'jungle' }], axis: ['JC01'] });
  g.move('a', 4, 6); g.endMovePhase(); assert.equal(g.phase, 'combatOffer');
  g.respondCombat(id(g, 'axis', 'JC01'), { dice: ['infantry', 'star', 'star'] }); g.placeCombat(6, 6);
  const u = g.unitAt(6, 6); assert.equal(g.unit('a').figs, 3); assert.equal(g.phase, 'combat');
  assert.equal(g.movementAllowance(u), 0);
  g.attack('a', u.id, ['flag', 'star', 'star']);
  assert.equal(g.unit(u.id), undefined, 'pas de retraite possible'); assert.equal(g.medalCount('allies'), 0);
});

test('sauvegarde, copie et parties à distance gardent les cartes Combat', () => {
  const sc = { units: [inf('a', 'allies', 2, 6), inf('e', 'axis', 20, 0)], handSize: { allies: 5, axis: 5 } };
  const make = () => new Game(sc, { rng: makeRng(7), deck: deckFor(sc), combatCards: 'desert' });
  const g = make(), log = []; recordActions(g, log);
  const c = g.clone(); assert.deepEqual(c.combat, g.combat); assert.ok(c.quiet);
  const card = g.hands.allies.find((q) => g.canPlayCard(q));
  g.playCard('allies', card.id);
  if (g.phase === 'combatOffer') g.respondCombat(null);
  const h = make(); replay(h, log); assert.deepEqual(h.serialize(), g.serialize());
});

test('Position dissimulée : plusieurs ennemis à côté, le joueur choisit celui qu\'il attaque', () => {
  const g = mk('jungle', { units: [inf('a', 'allies', 2, 6), inf('b', 'allies', 10, 6), inf('e', 'axis', 20, 0)], hexes: [{ x: 6, y: 6, terrain: 'jungle' }], axis: ['JC01'] });
  g.move('a', 4, 6); g.move('b', 8, 6); g.endMovePhase();
  g.respondCombat(id(g, 'axis', 'JC01'), { dice: ['infantry', 'star', 'star'] }); g.placeCombat(6, 6);
  assert.equal(g.phase, 'combatPlace'); assert.equal(g.actor(), 'axis');
  assert.deepEqual(g.pending.hexes.map((h) => h.targetId).sort(), ['a', 'b']);
  const copy = g.clone(); assert.deepEqual(copy.pending, g.pending);
  g.placeCombat(8, 6);
  assert.equal(g.unit('a').figs, 4); assert.equal(g.unit('b').figs, 3); assert.equal(g.phase, 'combat'); assert.equal(g.actor(), 'allies');
});

test('Plus de munitions : le propriétaire de l\'unité choisit l\'hexagone, l\'IA aussi', () => {
  const make = () => { const g = mk('winter', { units: [inf('a', 'allies', 4, 4), inf('e', 'axis', 8, 4)], axis: ['WC08'] }); g.endMovePhase(); g.attack('a', 'e'); g.respondCombat(id(g, 'axis', 'WC08')); return g; };
  const g = make(); assert.equal(g.actor(), 'allies');
  new Ai(g, 'allies', makeRng(1)).step();
  assert.equal(g.unit('a').y, 8); assert.equal(g.phase, 'combat');
});
