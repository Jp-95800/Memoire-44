// Règles du Front de l'Est utilisées par Suomussalmi : troupes à skis, rivière gelée,
// Attaque aérienne jouée en Tir d'artillerie, commissaire politique.
import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { Game } from '../src/engine/game.js';
import { makeRng } from '../src/engine/rng.js';
import { makeTestDeck, makeDeck } from '../src/engine/cards.js';
import { inf, art } from './helpers.js';

function mk(sc, turn = 'allies') {
  const g = new Game({ handSize: { allies: 0, axis: 0 }, medalsToWin: 6, firstPlayer: turn, ...sc }, { rng: makeRng(1), deck: makeTestDeck() });
  g.hands[turn].push({ id: 'c', orders: { any: 20 } });
  g.playCard(turn, 'c');
  g.activate(g.units.filter((u) => u.side === turn).map((u) => u.id));
  return g;
}

test('troupes à skis : 3 figurines, 3 hexagones et combat, 3 dés / 2 dés, portée 2', () => {
  const g = mk({ units: [{ ...inf('s', 'allies', 2, 8), badge: 'ski' }, inf('e', 'axis', 2, 0), inf('f', 'axis', 12, 8)] });
  const s = g.unit('s');
  assert.equal(s.figs, 3);
  const far = g.legalMoves('s').filter((m) => m.steps === 3);
  assert.ok(far.length > 0);
  g.move('s', far[0].x, far[0].y);
  assert.equal(s.cannotFight, false);
  assert.equal(g.baseDice('infantry', 1, 'ski'), 3);
  assert.equal(g.baseDice('infantry', 2, 'ski'), 2);
  assert.equal(g.baseDice('infantry', 3, 'ski'), 0);
  assert.equal(g.range(s), 2);
});

test('troupes à skis : combattent en entrant en forêt, retraite jusqu\'à 3 hexagones par drapeau', () => {
  const g = mk({ units: [{ ...inf('s', 'allies', 4, 6), badge: 'ski' }, inf('e', 'axis', 8, 2)], hexes: [{ x: 5, y: 5, terrain: 'forest' }] });
  g.move('s', 5, 5);
  assert.equal(g.unit('s').cannotFight, false);
  const opt = g._retreatOptions(g.unit('s'), 1);
  assert.equal(opt.longest, 3);
});

test('rivière gelée : franchissable, 2 dés à l\'entrée, une perte par étoile', () => {
  const g = mk({ units: [inf('a', 'allies', 4, 6), inf('e', 'axis', 20, 0)], hexes: [{ x: 5, y: 5, terrain: 'frozenRiver' }] });
  g.rollDice = () => ['star', 'star'];
  g.move('a', 5, 5);
  assert.equal(g.unit('a').figs, 2);
  assert.equal(g.medals.axis, 0);
  g.rollDice = () => ['flag', 'infantry'];
  const g2 = mk({ units: [inf('a', 'allies', 4, 6), inf('e', 'axis', 20, 0)], hexes: [{ x: 5, y: 5, terrain: 'frozenRiver' }] });
  g2.rollDice = () => ['flag', 'infantry'];
  g2.move('a', 5, 5);
  assert.equal(g2.unit('a').figs, 4);
});

test('Attaque aérienne jouée comme Tir d\'artillerie (règle de scénario)', () => {
  const g = new Game({ handSize: { allies: 6, axis: 6 }, rules: { airstrikeAsArtillery: true }, units: [] }, { rng: makeRng(3), deck: makeDeck() });
  const all = [...g.deck, ...g.hands.allies, ...g.hands.axis];
  assert.equal(all.filter((c) => c.effect === 'airstrike').length, 0);
  assert.equal(all.filter((c) => c.name.startsWith('Attaque aérienne')).length, 1);
  assert.equal(all.find((c) => c.name.startsWith('Attaque aérienne')).effect, 'artillery');
});

test('commissaire politique : carte préparée avant la partie, puis jouée au tour suivant', () => {
  const g = new Game({ handSize: { allies: 4, axis: 6 }, firstPlayer: 'axis', rules: { commissar: 'allies' },
    units: [inf('a', 'allies', 4, 6), inf('e', 'axis', 4, 0)] }, { rng: makeRng(5), deck: makeTestDeck() });
  assert.equal(g.phase, 'commissar');
  assert.equal(g.actor(), 'allies');
  const first = g.hands.allies[0];
  g.placeCommissar(first.id);
  assert.equal(g.hands.allies.length, 3);
  assert.equal(g.phase, 'play');
  assert.equal(g.turn, 'axis');
  // tour allemand
  g.playCard('axis', g.hands.axis[0].id);
  g.activate([]); g.endMovePhase(); g.endTurn();
  // tour russe : une carte ordinaire de la main ne peut pas être jouée directement
  const other = g.hands.allies[0];
  assert.equal(g.canPlayCard(other, 'allies'), false);
  assert.throws(() => g.playCard('allies', other.id));
  // on place « other » sous le jeton : c'est la carte préparée qui est jouée
  const played = g.playCard('allies', other.id, { commissar: true });
  assert.equal(played.id, first.id);
  assert.equal(g.commissarCard('allies').id, other.id);
  assert.equal(g.hands.allies.some((c) => c.id === other.id), false);
});

test('commissaire politique : Reconnaissance jouée de la main, la carte préparée reste', () => {
  const g = new Game({ handSize: { allies: 0, axis: 0 }, firstPlayer: 'allies', rules: { commissar: 'allies' },
    units: [inf('a', 'allies', 4, 6), inf('e', 'axis', 4, 0)] }, { rng: makeRng(5), deck: makeTestDeck() });
  g.hands.allies.push({ id: 'p', kind: 'section', name: 'Prépa', orders: { any: 1 } }, { id: 'r', kind: 'section', name: 'Reconnaissance', orders: { any: 1 }, drawTwo: true });
  g.placeCommissar('p');
  assert.equal(g.canPlayCard(g.hands.allies[0], 'allies'), true);
  g.playCard('allies', 'r');
  assert.equal(g.commissarCard('allies').id, 'p');
  assert.throws(() => new Game({ handSize: { allies: 0, axis: 0 }, rules: { commissar: 'allies' }, units: [] }, { deck: [] }).placeCommissar('zz'));
});

test('commissaire : l\'Embuscade ne peut pas être placée sous le jeton', () => {
  const g = new Game({ handSize: { allies: 0, axis: 0 }, firstPlayer: 'allies', rules: { commissar: 'allies' }, units: [] }, { rng: makeRng(5), deck: [] });
  g.hands.allies.push({ id: 'amb', kind: 'tactic', name: 'Embuscade', reaction: 'ambush', effect: 'ambush' });
  assert.throws(() => g.placeCommissar('amb'));
});

test('sauvegarde : la carte du commissaire est conservée', () => {
  const sc = { handSize: { allies: 3, axis: 3 }, firstPlayer: 'axis', rules: { commissar: 'allies' }, units: [inf('a', 'allies', 4, 6), art('b', 'axis', 4, 0)] };
  const g = new Game(sc, { rng: makeRng(9), deck: makeTestDeck() });
  g.placeCommissar(g.hands.allies[1].id);
  const g2 = new Game(sc, { rng: makeRng(9), deck: makeTestDeck() });
  g2.restore(g.serialize());
  assert.equal(g2.phase, 'play');
  assert.equal(g2.commissarCard('allies').id, g.commissarCard('allies').id);
});

// ---------------------------------------------------------------- Théâtre méditerranéen (Sidi Rezegh)
test('route : +1 hexagone si tout le déplacement se fait sur la route, et l\'infanterie peut encore combattre après 2', () => {
  const road = [[4, 8], [5, 7], [6, 6], [7, 5]].map(([x, y]) => ({ x, y, terrain: 'road' }));
  const g = mk({ units: [inf('i', 'allies', 4, 8), inf('e', 'axis', 20, 0)], hexes: road });
  const r = new Map(g.legalMoves('i').map((m) => [`${m.x},${m.y}`, m]));
  assert.equal(r.get('7,5')?.steps, 3);
  g.move('i', 6, 6);
  assert.equal(g.unit('i').cannotFight, false);
});

test('escarpement : infranchissable et bloque la ligne de mire', () => {
  const g = mk({ units: [inf('i', 'allies', 4, 6), inf('e', 'axis', 8, 6)], hexes: [{ x: 6, y: 6, terrain: 'escarpment' }] });
  assert.equal(g.legalMoves('i').some((m) => m.x === 6 && m.y === 6), false);
  assert.equal(g.lineOfSight(g.unit('i'), g.unit('e')), false);
});

test('blindés limités à 2 hexagones (règle de scénario armorMove)', () => {
  const g = mk({ rules: { armorMove: { allies: 2 } }, units: [{ id: 't', side: 'allies', type: 'armor', x: 10, y: 8 }, inf('e', 'axis', 20, 0)] });
  assert.equal(Math.max(...g.legalMoves('t').map((m) => m.steps)), 2);
});

test('flegme britannique : unité réduite à 1 figurine au contact, sans retraite → riposte 1 dé', () => {
  const g = mk({ rules: { bcf: 'axis' }, units: [inf('a', 'allies', 4, 6), { ...inf('b', 'axis', 6, 6), figs: 2 }] });
  g.endMovePhase();
  let n = 0;
  g.rollDice = (k) => (n++ === 0 ? ['infantry', 'star', 'star'].slice(0, k) : ['grenade']);
  g.attack('a', 'b');
  assert.equal(g.unit('b').figs, 1);
  assert.equal(g.unit('a').figs, 3);
});

test('désert : après la prise de terrain, le blindé peut avancer d\'un hexagone puis attaquer', () => {
  const g = mk({ rules: { desert: true }, units: [{ id: 't', side: 'allies', type: 'armor', x: 4, y: 6 }, { ...inf('b', 'axis', 6, 6), figs: 1 }, inf('c', 'axis', 10, 6)] });
  g.endMovePhase();
  g.rollDice = () => ['infantry', 'star', 'star'];
  g.attack('t', 'b');
  g.takeGround(true);
  assert.equal(g.pending.type, 'breakthrough');
  assert.ok(g.overrunMoves().some((h) => h.x === 8 && h.y === 6));
  g.overrunMove(8, 6);
  assert.ok(g.legalTargets('t').some((t) => t.targetId === 'c'));
  assert.equal(g.overrunMoves().length, 0);
});

// ---------------------------------------------------------------- Pacifique (île de Wake)
test('Gung-Ho : carte Section +1 unité dans une section de la carte ; tactique 4 → 5', () => {
  const us = [0, 2, 4, 6, 8, 10].map((x, i) => inf(`m${i}`, 'allies', x, 8));
  const g = mk({ rules: { gungHo: 'allies' }, units: [...us, inf('e', 'axis', 20, 0)] });
  g._setupCard({ kind: 'section', orders: { left: 2 } }, 'allies');
  const left = g.units.filter((u) => u.side === 'allies' && g.canActivate([u.id]));
  assert.ok(g.canActivate(left.slice(0, 3).map((u) => u.id)));
  assert.equal(g.canActivate(left.slice(0, 4).map((u) => u.id)), false);
  g._setupCard({ kind: 'tactic', effect: 'any', orders: { any: 4 } }, 'allies');
  assert.equal(g.orders.any, 5);
  g._setupCard({ kind: 'tactic', effect: 'any', orders: { any: 4 } }, 'axis');
  assert.equal(g.orders.any, 4);
});

test('Yamato Damashi : l\'infanterie japonaise ignore 1 drapeau (2 dans une casemate)', () => {
  const g = mk({ rules: { japanese: 'axis' }, units: [inf('a', 'allies', 4, 6), inf('j', 'axis', 6, 6), inf('k', 'axis', 2, 6)], hexes: [{ x: 2, y: 6, obstacles: ['casemate'] }] });
  g.endMovePhase();
  g.rollDice = (n) => ['flag', 'flag', 'flag'].slice(0, n);
  g.attack('a', 'j');
  assert.equal(g.pending?.flags, 2);
  assert.equal(g._ignoredFlags(g.unit('k')), 2);
});

test('Seishin Kyoiku : +1 dé au contact si intacte ; Banzaï : 2 hexagones puis combat au contact seulement', () => {
  const g = mk({ rules: { japanese: 'axis' }, units: [inf('j', 'axis', 10, 2), inf('a', 'allies', 11, 5), inf('b', 'allies', 16, 4)] });
  g.turn = 'axis';
  g.orders = { left: 0, center: 0, right: 0, any: 1 }; g.rule = {}; g.phase = 'activate';
  g.activate(['j']);
  g.move('j', 10, 4);
  assert.equal(g.unit('j').cannotFight, false);
  g.endMovePhase();
  const ts = g.legalTargets('j');
  assert.deepEqual(ts.map((t) => t.targetId), ['a']);
  assert.equal(ts[0].dice, 4);
});

// ---------------------------------------------------------------- Equipment Pack / Blitz (Saint-Roche)
test('voie ferrée : l\'infanterie la traverse, les blindés s\'y arrêtent', () => {
  const rail = { x: 6, y: 6, terrain: 'rail' };
  const g = mk({ units: [inf('i', 'allies', 4, 6), { id: 't', side: 'allies', type: 'armor', x: 4, y: 8 }, inf('e', 'axis', 20, 0)], hexes: [rail] });
  assert.ok(g.legalMoves('i').some((m) => m.x === 8 && m.y === 6));
  assert.equal(g.legalMoves('t').some((m) => m.x === 7 && m.y === 5 && m.path.some((p) => p.x === 6 && p.y === 6)), false);
});

test('mortier : se déplace ou combat, portée 3 sans ligne de mire, ignore le terrain, pas de prise de terrain', () => {
  const g = mk({ units: [{ ...inf('m', 'allies', 4, 6), badge: 'mortar' }, inf('e', 'axis', 10, 6), inf('f', 'axis', 7, 5)], hexes: [{ x: 10, y: 6, terrain: 'forest' }, { x: 7, y: 5, terrain: 'forest' }] });
  g.endMovePhase();
  const t = g.legalTargets('m').find((x) => x.targetId === 'e');
  assert.equal(t?.dice, 1);
  const g2 = mk({ units: [{ ...inf('m', 'allies', 4, 6), badge: 'mortar' }, inf('e', 'axis', 10, 6)] });
  g2.move('m', 6, 6);
  assert.equal(g2.unit('m').cannotFight, true);
});

test('mitrailleuse : l\'étoile touche l\'infanterie ; arme antichar : l\'étoile touche les blindés', () => {
  const g = mk({ units: [{ ...inf('g', 'allies', 4, 6), badge: 'mg' }, inf('e', 'axis', 8, 6)] });
  g.endMovePhase();
  g.rollDice = () => ['star', 'star'];
  g.attack('g', 'e');
  assert.equal(g.unit('e').figs, 2);
  const h = mk({ units: [{ ...inf('a', 'allies', 4, 6), badge: 'at' }, { id: 't', side: 'axis', type: 'armor', x: 6, y: 6 }] });
  h.endMovePhase();
  h.rollDice = () => ['star', 'star', 'star'];
  h.attack('a', 't');
  assert.equal(h.unit('t'), undefined); // 3 étoiles = 3 pertes : blindé éliminé
});

test('Blitz : blindés alliés 2 hexagones ; Reconnaissance de l\'Axe en Attaque aérienne dans sa section, 1 dé par hexagone', () => {
  const g = mk({ rules: { blitz: true, airPowerDice: { axis: 2, allies: 1 } }, units: [{ id: 't', side: 'allies', type: 'armor', x: 10, y: 8 }, inf('a', 'allies', 2, 6), inf('b', 'allies', 20, 6), inf('e', 'axis', 12, 0)] });
  assert.equal(Math.max(...g.legalMoves('t').map((m) => m.steps)), 2);
  g.endTurn?.();
  const ga = new Game({ handSize: { allies: 0, axis: 0 }, medalsToWin: 6, firstPlayer: 'axis', rules: { blitz: true }, units: [inf('a', 'allies', 2, 6), inf('b', 'allies', 20, 6), inf('e', 'axis', 12, 0)] }, { rng: makeRng(1), deck: makeTestDeck() });
  // vu de l'Axe (en haut), le flanc gauche est du côté des x grands
  ga.hands.axis.push({ id: 'r', kind: 'section', orders: { left: 1 }, drawTwo: true });
  assert.ok(ga.canReconAirstrike('axis', ga.hands.axis[0]));
  ga.playCard('axis', 'r', { asAirstrike: true });
  assert.equal(ga.strikeValid(['a']), false);
  assert.equal(ga.strikeValid(['b']), true);
  let n = 0;
  ga.rollDice = (k) => { n = k; return Array(k).fill('flag'); };
  ga.strike(['b']);
  assert.equal(n, 1);
});

// ---------------------------------------------------------------- Matanikau : jungle, rivière franchissable, sortie
test('jungle : arrêt ; combat seulement si l\'on vient d\'un hexagone adjacent', () => {
  const g = mk({ units: [inf('a', 'allies', 4, 8), inf('b', 'allies', 10, 8), inf('e', 'axis', 20, 0)], hexes: [{ x: 5, y: 7, terrain: 'jungle' }, { x: 12, y: 6, terrain: 'jungle' }] });
  assert.equal(g.legalMoves('a').some((m) => m.path.length > 1 && m.path[0].x === 5 && m.path[0].y === 7), false);
  g.move('a', 5, 7);
  assert.equal(g.unit('a').cannotFight, false);
  g.move('b', 12, 6);
  assert.equal(g.unit('b').cannotFight, true);
});

test('rivière franchissable : on y entre et on s\'y arrête ; sinon infranchissable', () => {
  const hexes = [{ x: 6, y: 6, terrain: 'river' }];
  const g = mk({ units: [inf('a', 'allies', 4, 6), inf('e', 'axis', 20, 0)], hexes });
  assert.equal(g.legalMoves('a').some((m) => m.x === 6 && m.y === 6), false);
  const f = mk({ rules: { fordableRivers: true }, units: [inf('a', 'allies', 4, 6), inf('e', 'axis', 20, 0)], hexes });
  assert.ok(f.legalMoves('a').some((m) => m.x === 6 && m.y === 6));
  assert.equal(f.legalMoves('a').some((m) => m.path.some((p) => p.x === 6 && p.y === 6) && !(m.x === 6 && m.y === 6)), false);
});

test('sortie par le bord : médaille en arrivant avec du mouvement en réserve, ou en partant de l\'hexagone', () => {
  const ex = { side: 'allies', hexes: [[4, 0], [6, 0]] };
  const g = mk({ rules: { exit: ex }, units: [inf('a', 'allies', 4, 2), inf('b', 'allies', 6, 0), inf('e', 'axis', 20, 8)] });
  g.move('a', 5, 1);
  assert.ok(g.unit('a'));
  assert.ok(g.canExit(g.unit('b')));
  g.exitBoard('b');
  assert.equal(g.unit('b'), undefined);
  assert.equal(g.medalCount('allies'), 1);
  const h = mk({ rules: { exit: { ...ex, fullStrengthOnly: true } }, units: [inf('a', 'allies', 5, 1), inf('c', 'allies', 7, 1), inf('e', 'axis', 20, 8)] });
  h.unit('c').figs = 2;
  h.move('a', 4, 0);
  assert.equal(h.unit('a'), undefined);
  h.move('c', 6, 0);
  assert.equal(h.medalCount('allies'), 1); // l'unité incomplète sort sans médaille
  // startOnly (Remembrance, Karatin) : il faut commencer son tour sur l'hexagone de sortie
  const k = mk({ rules: { exit: { ...ex, startOnly: true } }, units: [inf('a', 'allies', 5, 1), inf('b', 'allies', 6, 0), inf('e', 'axis', 20, 8)] });
  k.move('a', 4, 0);
  assert.ok(k.unit('a'), 'arrivée sur la sortie : l\'unité reste sur le plateau');
  assert.equal(k.canExit(k.unit('a')), false);
  assert.ok(k.canExit(k.unit('b')));
});

// ---------------------------------------------------------------- Halfaya : champs de mines, armée italienne
test('champ de mines : arrêt ; l\'ennemi du poseur déclenche le jeton, le poseur l\'ignore', () => {
  const sc = { rules: { mines: 'axis' }, units: [inf('a', 'allies', 4, 8), inf('e', 'axis', 20, 0)], hexes: [{ x: 5, y: 7, obstacles: ['mines'] }] };
  const g = mk(sc);
  assert.equal(g.legalMoves('a').some((m) => m.path.length > 1 && m.path[0].x === 5 && m.path[0].y === 7), false);
  g.mines['5,7'].v = 3;
  const ev = []; const emit = g._emit.bind(g); g._emit = (e) => { ev.push(e); emit(e); };
  g.move('a', 5, 7);
  const m = ev.find((e) => e.type === 'mine');
  assert.equal(m.faces.length, 3);
  assert.equal(m.hits, m.faces.filter((f) => f === 'infantry' || f === 'grenade').length);
  assert.ok(g.mines['5,7'].shown);
  const h = mk(sc); h.mines['5,7'].v = 0;
  h.move('a', 5, 7);
  assert.equal(h.cell(5, 7).obstacles.includes('mines'), false); // leurre retiré
  const k = mk({ ...sc, rules: { mines: 'allies' } }); k.mines['5,7'].v = 3;
  k.move('a', 5, 7);
  assert.equal(k.mines['5,7'].shown, false); // ses propres mines : rien
});

test('armée italienne : retraite de 1 à 3 hexagones par drapeau ; artilleurs ignorent le premier drapeau', () => {
  const g = mk({ rules: { italianArmy: 'axis' }, units: [inf('a', 'allies', 10, 8), { ...inf('i', 'axis', 10, 4), nation: 'it' }, { ...inf('k', 'axis', 16, 4), type: 'artillery', nation: 'it' }] });
  const steps = g._retreatOptions(g.unit('i'), 1).dests.map((d) => d.steps).sort();
  assert.deepEqual([...new Set(steps)], [1, 2, 3]);
  assert.equal(g._ignoredFlags(g.unit('k')), 1);
  assert.equal(g._ignoredFlags(g.unit('i')), 0);
  const n = mk({ units: [inf('a', 'allies', 10, 8), { ...inf('i', 'axis', 10, 4), nation: 'it' }] });
  assert.deepEqual([...new Set(n._retreatOptions(n.unit('i'), 1).dests.map((d) => d.steps))], [1]);
});

test('oasis : arrêt, combat permis en entrant, 1 dé de moins, premier drapeau ignoré', () => {
  const g = mk({ units: [inf('a', 'allies', 5, 7), inf('e', 'axis', 20, 0)], hexes: [{ x: 6, y: 6, terrain: 'oasis' }] });
  assert.equal(g.legalMoves('a').some((m) => m.path.length > 1 && m.path[0].x === 6 && m.path[0].y === 6), false);
  g.move('a', 6, 6);
  assert.equal(g.unit('a').cannotFight, false);
  assert.equal(g._ignoredFlags(g.unit('a')), 1);
});

// ---------------------------------------------------------------- Arras : Furia Francese, renforts aux dés
test('Furia Francese : après une attaque au contact réussie, seconde attaque à 1 dé au lieu de la prise de terrain', () => {
  const sc = { rules: { frenchArmy: 'allies' }, units: [{ ...inf('f', 'allies', 10, 6), nation: 'fr' }, { ...inf('e1', 'axis', 11, 5) }, inf('e2', 'axis', 12, 6), inf('z', 'axis', 24, 0)] };
  const g = mk(sc);
  g.endMovePhase();
  g.unit('e1').figs = 1;
  g.attack('f', 'e1', ['infantry']);
  assert.equal(g.phase, 'takeGround');
  assert.ok(g.pending.furia);
  assert.deepEqual(g.furiaTargets().map((e) => e.id), ['e2']);
  const ev = []; const emit = g._emit.bind(g); g._emit = (e) => { ev.push(e); emit(e); };
  g.furiaAttack('e2');
  assert.equal(ev.find((e) => e.type === 'attack')?.faces?.length ?? 1, 1);
  assert.ok(g.unit('f').furiaUsed);
  if (g.pending?.type === 'takeGround') assert.equal(g.pending.furia, false); // une seule Furia par tour
  // une unité non française n'a pas la Furia
  const h = mk({ ...sc, units: sc.units.map((u) => (u.id === 'f' ? { ...u, nation: 'gb' } : u)) });
  h.endMovePhase(); h.unit('e1').figs = 1;
  h.attack('f', 'e1', ['infantry']);
  assert.ok(!h.pending?.furia);
});

test('renforts aux dés : à égalité de médailles, un dé « fantassin » place une infanterie sur la ligne de départ', () => {
  const g = mk({ rules: { reinforceRoll: { side: 'allies', nation: 'gb' } }, units: [inf('a', 'allies', 10, 6), inf('e', 'axis', 20, 0)] }, 'axis');
  g.rollDice = () => ['infantry'];
  g.endTurn();
  assert.equal(g.phase, 'reinforce');
  assert.equal(g.reinforceHexes().every((h) => h.y === 8), true);
  g.placeReinforcement(4, 8);
  const r = g.unitAt(4, 8);
  assert.equal(r.type, 'infantry'); assert.equal(r.nation, 'gb'); assert.equal(g.phase, 'play');
  const k = mk({ rules: { reinforceRoll: { side: 'allies' } }, units: [inf('a', 'allies', 10, 6), inf('e', 'axis', 20, 0)] }, 'axis');
  k.medals.allies = 1; k.rollDice = () => ['infantry'];
  k.endTurn();
  assert.equal(k.phase, 'play'); // en avance : pas de renfort
});

test('oued : berges infranchissables, passage par les extrémités, combat au contact, -1 dé même pour l\'artillerie', () => {
  const hexes = [{ x: 10, y: 4, terrain: 'wadi', openings: [[9, 3], [11, 5]] }];
  const g = mk({ hexes, units: [inf('i', 'allies', 8, 4), inf('j', 'allies', 11, 5), inf('e', 'axis', 20, 0)] });
  const to = (id) => g.reachable(id).get('10,4')?.steps;
  assert.equal(to('j'), 1, 'par une extrémité');
  assert.notEqual(to('i'), 1, 'pas par la berge');
  const w = mk({ hexes, units: [inf('i', 'allies', 10, 4), inf('far', 'axis', 14, 4), inf('e', 'axis', 20, 0)] });
  assert.deepEqual([...w.reachable('i').values()].filter((m) => m.steps === 1).map((m) => `${m.x},${m.y}`).sort(), ['11,5', '9,3'], 'on ne sort que par les extrémités');
  w.phase = 'combat'; w.unit('i').activated = true;
  assert.deepEqual(w.legalTargets('i').map((t) => t.targetId), [], 'pas de tir à distance depuis l\'oued');
  const a = mk({ hexes, units: [{ id: 'c', side: 'allies', type: 'artillery', x: 14, y: 4 }, inf('far', 'allies', 6, 4), inf('near', 'allies', 12, 4), inf('t', 'axis', 10, 4)] });
  assert.equal(a.diceCount(a.unit('c'), a.unit('t')), 2, 'artillerie à 2 hexagones : 3 - 1');
  assert.equal(a.diceCount(a.unit('near'), a.unit('t')), 2, 'infanterie au contact : 3 - 1');
  a.phase = 'combat'; for (const id of ['c', 'far', 'near']) a.unit(id).activated = true;
  assert.deepEqual(a.legalTargets('far'), [], 'infanterie : au contact seulement');
  assert.equal(a.legalTargets('c').length, 1);
  assert.equal(a._canTakeGround(a.unit('near'), { x: 10, y: 4 }), false, 'pas de prise de terrain par la berge');
  assert.ok(!a._retreatOptions(a.unit('t'), 1).dests.some((d) => d.x === 11 && d.y === 3), 'pas de retraite par la berge');
});

test('dune : comme une colline, mais on s\'arrête en y montant (combat permis)', () => {
  const g = mk({ hexes: [{ x: 10, y: 4, terrain: 'dune' }], units: [{ id: 't', side: 'allies', type: 'armor', x: 14, y: 4 }, inf('e', 'axis', 10, 4), inf('i', 'allies', 12, 4)] });
  assert.equal(g.diceCount(g.unit('i'), g.unit('e')), 2);
  const h = mk({ hexes: [{ x: 10, y: 4, terrain: 'dune' }, { x: 9, y: 3, terrain: 'river' }, { x: 9, y: 5, terrain: 'river' }], units: [{ id: 't', side: 'allies', type: 'armor', x: 12, y: 4 }, inf('e', 'axis', 20, 0)] });
  assert.equal(h.reachable('t').get('10,4').steps, 1);
  assert.notEqual(h.reachable('t').get('8,4')?.steps, 2, 'arrêt sur la dune');
});

test('tuiles relevées sur les légendes : oueds, dunes, collines', () => {
  const load = (id) => JSON.parse(readFileSync(new URL(`../scenarios/${id}.json`, import.meta.url), 'utf8'));
  const count = (id, t) => load(id).hexes.filter((h) => h.terrain === t).length;
  assert.deepEqual(['wadi', 'hill', 'forest'].map((t) => count('knightsbridge', t)), [3, 3, 0]);
  assert.deepEqual(['wadi', 'escarpment', 'hill'].map((t) => count('sidi-rezegh', t)), [3, 10, 0]);
  assert.deepEqual(['dune', 'hill'].map((t) => count('passe-d-halfaya', t)), [15, 0]);
  assert.deepEqual(['hill', 'forest'].map((t) => count('portes-de-moscou', t)), [9, 15]);
  assert.deepEqual(['hill', 'bocage'].map((t) => count('gare-de-saint-roche', t)), [5, 0]);
  // un oued s'ouvre toujours sur ses hexagones voisins, et deux oueds qui se suivent s'ouvrent l'un sur l'autre
  for (const id of ['knightsbridge', 'sidi-rezegh']) {
    const ws = load(id).hexes.filter((h) => h.terrain === 'wadi');
    for (const h of ws) for (const [x, y] of h.openings) {
      assert.ok(Math.abs(x - h.x) + Math.abs(y - h.y) === 2, `${id} ${h.x},${h.y}`);
      const n = ws.find((o) => o.x === x && o.y === y);
      if (n) assert.ok(n.openings.some(([a, b]) => a === h.x && b === h.y));
    }
  }
});
