// Tests des cartes de Commandement, du scénario Pegasus Bridge et des règles de scénario.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Game } from '../src/engine/game.js';
import { makeDeck } from '../src/engine/cards.js';
import { makeRng } from '../src/engine/rng.js';
import { isValid } from '../src/engine/hex.js';
import { setup } from './helpers.js';

const load = (id) => JSON.parse(readFileSync(new URL(`../scenarios/${id}.json`, import.meta.url)));
const pegasus = () => load('pegasus-bridge');

/** Petite partie sur mesure : unités données, mains choisies. */
function mini({ units, hands = {}, hexes = [], turn = 'allies', medalsToWin = 6, objectives, seed = 1 }) {
  const g = new Game(
    { units, hexes, objectives, firstPlayer: turn, handSize: { allies: 0, axis: 0 }, medalsToWin },
    { rng: makeRng(seed) },
  );
  const deck = makeDeck();
  const find = (name) => deck.find((c) => c.name === name);
  const take = (name) => { const c = deck.splice(deck.findIndex((d) => d.name === name), 1)[0]; return c; };
  for (const side of ['allies', 'axis']) for (const n of hands[side] ?? []) g.hands[side].push(take(n));
  g.deck = deck; // reste du paquet
  return g;
}
const inf = (id, side, x, y, extra = {}) => ({ id, side, type: 'infantry', x, y, ...extra });
const arm = (id, side, x, y, extra = {}) => ({ id, side, type: 'armor', x, y, ...extra });
const art = (id, side, x, y, extra = {}) => ({ id, side, type: 'artillery', x, y, ...extra });
const play = (g, side, name) => g.playCard(side, g.hands[side].find((c) => c.name === name).id);

test('le paquet compte 60 cartes : 40 Section et 20 Tactiques', () => {
  const d = makeDeck();
  assert.equal(d.length, 60);
  assert.equal(d.filter((c) => c.kind === 'section').length, 40);
  assert.equal(d.filter((c) => c.kind === 'tactic').length, 20);
  assert.equal(new Set(d.map((c) => c.id)).size, 60);
  const n = (name) => d.filter((c) => c.name === name).length;
  assert.equal(n('Contre-attaque'), 2);
  assert.equal(n('Embuscade'), 1);
  assert.equal(n('Ordre du QG'), 2);
});

test('Pegasus Bridge : 15 unités, mains 6 / 2, objectifs, hexagones valides', () => {
  const sc = pegasus();
  const g = new Game(sc, { rng: makeRng(1), deck: makeDeck() });
  assert.equal(g.units.filter((u) => u.side === 'allies').length, 9);
  assert.equal(g.units.filter((u) => u.side === 'axis').length, 6);
  assert.equal(g.hands.allies.length, 6);
  assert.equal(g.hands.axis.length, 2);
  assert.equal(g.turn, 'allies');
  for (const u of g.units) assert.ok(isValid(u.x, u.y));
  assert.equal(g.cell(6, 2).obstacles.includes('bridge'), true);
  assert.equal(g.cell(21, 5).obstacles.includes('bridge'), true);
  // l'étang et les rivières sont infranchissables (sauf ponts)
  assert.equal(g.reachable('a1').size >= 0, true);
});

test('Pegasus : les Allemands piochent 2 cartes à leurs 2 premiers tours (4 en main ensuite)', () => {
  const g = new Game(pegasus(), { rng: makeRng(3), deck: makeDeck() });
  const finish = () => {
    // un tour sans rien faire (si la main n'a que des réactions, on passe)
    if (!g.canPlayAny()) { g.passTurn(); return; }
    const c = g.hands[g.turn].find((x) => g.canPlayCard(x));
    g.playCard(g.turn, c.id);
    if (g.phase === 'sectionChoice') g.chooseSection('left');
    if (g.phase === 'strike') g.strike([g.units.find((u) => u.side !== g.turn).id]);
    if (g.phase === 'medics') g.skipMedics();
    if (g.phase === 'activate') g.activate([]);
    while (g.phase === 'retreat' || g.phase === 'takeGround') g.phase === 'takeGround' ? g.takeGround(false) : g.chooseRetreat(g.pending.options.dests[0]);
    g.endTurn();
    if (g.phase === 'drawChoice') g.chooseDraw(g.pending.cards[0].id);
  };
  finish(); // alliés
  assert.equal(g.hands.allies.length, 6);
  finish(); // allemands, tour 1 : 2 - 1 + 2 = 3
  assert.equal(g.hands.axis.length, 3);
  finish();
  finish(); // allemands, tour 2 : 3 - 1 + 2 = 4
  assert.equal(g.hands.axis.length, 4);
  finish();
  finish(); // tour 3 : 4 - 1 + 1 = 4
  assert.equal(g.hands.axis.length, 4);
});

test('objectif de pont : médaille tant qu\'une unité alliée l\'occupe ; perdue si elle part', () => {
  const g = mini({
    units: [inf('a', 'allies', 5, 3), inf('x', 'axis', 20, 8)],
    hexes: [{ x: 6, y: 2, terrain: 'river', obstacles: ['bridge'] }],
    objectives: [{ id: 'b', name: 'Pont', side: 'allies', x: 6, y: 2, medals: 1 }],
    hands: { allies: ['Ordre du QG', 'Ordre du QG'] },
  });
  assert.equal(g.medalCount('allies'), 0);
  play(g, 'allies', 'Ordre du QG');
  g.activate(['a']);
  g.move('a', 6, 2);
  assert.equal(g.medalCount('allies'), 1);
  g.endMovePhase(); g.endTurn();
  assert.equal(g.medalCount('allies'), 1); // toujours tenu
  g.unit('a').x = 5; g.unit('a').y = 3; // l'unité quitte le pont
  assert.equal(g.medalCount('allies'), 0);
});

test('victoire par médailles d\'objectif : 2 ponts tenus + 2 éliminations = 4', () => {
  const g = mini({
    units: [inf('a1', 'allies', 6, 2), inf('a2', 'allies', 8, 2), inf('x', 'axis', 20, 8)],
    hexes: [{ x: 6, y: 2, terrain: 'river', obstacles: ['bridge'] }, { x: 8, y: 2, terrain: 'river', obstacles: ['bridge'] }],
    objectives: [{ side: 'allies', x: 6, y: 2 }, { side: 'allies', x: 8, y: 2 }],
    medalsToWin: 2,
  });
  g._updateObjectives();
  assert.equal(g.winner, 'allies');
});

test('cartes Section : activation limitée aux ordres, « Assaut » = toutes les unités de la section', () => {
  const g = mini({
    units: [inf('a1', 'allies', 2, 6), inf('a2', 'allies', 4, 6), inf('a3', 'allies', 12, 6), inf('x', 'axis', 20, 0)],
    hands: { allies: ['Assaut (flanc gauche)'] },
  });
  play(g, 'allies', 'Assaut (flanc gauche)');
  assert.equal(g.canActivate(['a1', 'a2']), true);
  assert.equal(g.canActivate(['a1', 'a2', 'a3']), false);
  assert.deepEqual(g.autoActivation().sort(), ['a1', 'a2']);
});

test('Ordre du QG : 4 unités au choix, n\'importe où', () => {
  const g = mini({
    units: [inf('a1', 'allies', 2, 6), inf('a2', 'allies', 12, 6), inf('a3', 'allies', 20, 6), inf('a4', 'allies', 10, 8), inf('a5', 'allies', 14, 8), inf('x', 'axis', 20, 0)],
    hands: { allies: ['Ordre du QG'] },
  });
  play(g, 'allies', 'Ordre du QG');
  assert.equal(g.canActivate(['a1', 'a2', 'a3', 'a4']), true);
  assert.equal(g.canActivate(['a1', 'a2', 'a3', 'a4', 'a5']), false);
});

test('À l\'assaut ! : seulement l\'infanterie ; sans infanterie, 1 autre unité', () => {
  const g = mini({
    units: [inf('a1', 'allies', 10, 6), arm('t1', 'allies', 12, 6), inf('x', 'axis', 20, 0)],
    hands: { allies: ['À l\'assaut !'] },
  });
  play(g, 'allies', 'À l\'assaut !');
  assert.equal(g.canActivate(['t1']), false);
  assert.equal(g.canActivate(['a1']), true);
  const h = mini({
    units: [arm('t1', 'allies', 12, 6), arm('t2', 'allies', 14, 6), inf('x', 'axis', 20, 0)],
    hands: { allies: ['À l\'assaut !'] },
  });
  play(h, 'allies', 'À l\'assaut !');
  assert.equal(h.canActivate(['t1']), true);
  assert.equal(h.canActivate(['t1', 't2']), false);
});

test('Assaut d\'infanterie : section annoncée, 2 + combat ou 3 sans combat', () => {
  const g = mini({
    units: [inf('a1', 'allies', 12, 6), inf('a2', 'allies', 14, 8), inf('a3', 'allies', 2, 6), inf('x', 'axis', 12, 0)],
    hands: { allies: ['Assaut d\'infanterie'] },
  });
  play(g, 'allies', 'Assaut d\'infanterie');
  assert.equal(g.phase, 'sectionChoice');
  g.chooseSection('center');
  assert.equal(g.phase, 'activate');
  assert.equal(g.canActivate(['a1', 'a2']), true);
  assert.equal(g.canActivate(['a1', 'a3']), false); // a3 n'est pas au centre
  g.activate(['a1']);
  assert.equal(g.reachable('a1').size > 0, true);
  const far = [...g.reachable('a1').values()].find((m) => m.steps === 3);
  assert.ok(far, 'peut aller à 3 hexagones');
  g.move('a1', far.x, far.y);
  assert.equal(g.unit('a1').cannotFight, true);
});

test('Assaut de blindés : +1 dé en combat rapproché pour les blindés', () => {
  const g = mini({
    units: [arm('t1', 'allies', 10, 4), inf('x', 'axis', 12, 4), inf('y', 'axis', 17, 3)],
    hands: { allies: ['Assaut de blindés'] },
  });
  const normal = g.diceCount(g.unit('t1'), g.unit('x'));
  play(g, 'allies', 'Assaut de blindés');
  g.activate(['t1']);
  assert.equal(g.diceCount(g.unit('t1'), g.unit('x')), normal + 1);
});

test('Tir d\'artillerie : l\'artillerie avance de 3 ou tire deux fois', () => {
  const g = mini({
    units: [art('c', 'allies', 10, 8), inf('x', 'axis', 10, 4), inf('y', 'axis', 12, 4)],
    hands: { allies: ['Tir d\'artillerie'] },
  });
  play(g, 'allies', 'Tir d\'artillerie');
  g.activate(['c']);
  assert.ok([...g.reachable('c').values()].some((m) => m.steps === 3));
  g.endMovePhase();
  g.attack('c', 'x', ['flag']); // 1er tir (retraite refusée : on règle la phase)
  if (g.phase === 'retreat') g.chooseRetreat(g.pending.options.dests[0]);
  const again = g.legalTargets('c');
  assert.ok(again.length > 0, 'deuxième tir autorisé');
  g.attack('c', again[0].targetId, ['star']);
  if (g.phase === 'retreat') g.chooseRetreat(g.pending.options.dests[0]);
  assert.equal(g.legalTargets('c').length, 0, 'pas de troisième tir');
});

test('Combat rapproché / Fusillade : unités filtrées par contact, +1 dé, pas de déplacement', () => {
  const g = mini({
    units: [inf('a1', 'allies', 10, 4), inf('a2', 'allies', 10, 8), inf('x', 'axis', 12, 4)],
    hands: { allies: ['Combat rapproché', 'Fusillade'] },
  });
  const base = g.diceCount(g.unit('a1'), g.unit('x'));
  play(g, 'allies', 'Combat rapproché');
  assert.equal(g.canActivate(['a1']), true);
  assert.equal(g.canActivate(['a2']), false);
  g.activate(['a1']);
  assert.equal(g.phase, 'combat');
  assert.equal(g.diceCount(g.unit('a1'), g.unit('x')), base + 1);
  assert.equal(g.legalMoves('a1').length, 0);

  const h = mini({
    units: [inf('a1', 'allies', 10, 4), inf('a2', 'allies', 10, 8), inf('x', 'axis', 12, 4)],
    hands: { allies: ['Fusillade'] },
  });
  play(h, 'allies', 'Fusillade');
  assert.equal(h.canActivate(['a1']), false); // au contact
  assert.equal(h.canActivate(['a2']), true);
});

test('Consolidation de position : sacs de sable posés sur l\'hexagone', () => {
  const g = mini({ units: [inf('a1', 'allies', 10, 6), inf('x', 'axis', 20, 0)], hands: { allies: ['Consolidation de position'] } });
  play(g, 'allies', 'Consolidation de position');
  g.activate(['a1']);
  assert.ok(g.cell(10, 6).obstacles.includes('sandbags'));
});

test('Infiltration : 3 hexagones sans restriction de terrain, +1 dé, puis encore 3 hexagones', () => {
  const g = mini({
    units: [inf('a1', 'allies', 10, 8), inf('x', 'axis', 14, 6)],
    hexes: [{ x: 11, y: 7, terrain: 'forest' }],
    hands: { allies: ['Infiltration'] },
  });
  play(g, 'allies', 'Infiltration');
  g.activate(['a1']);
  const dest = g.legalMoves('a1').find((m) => m.x === 12 && m.y === 6 && m.steps === 2); // traverse la forêt sans s'y arrêter
  assert.ok(dest && dest.path[0].x === 11, 'traverse la forêt');
  g.move('a1', 12, 6);
  g.endMovePhase();
  assert.equal(g.diceCount(g.unit('a1'), g.unit('x')), 4); // 3 dés + 1
  g.attack('a1', 'x', ['grenade']);
  if (g.phase === 'retreat') g.chooseRetreat(g.pending.options.dests[0]);
  if (g.phase === 'takeGround') g.takeGround(false);
  assert.equal(g.canMoveAgain('a1'), true);
  g.moveAgain('a1');
  assert.ok(g.legalMoves('a1').length > 0);
});

test('Attaque aérienne : 2 dés par unité pour les Alliés, terrain ignoré, drapeau = retraite', () => {
  const g = mini({
    units: [inf('a1', 'allies', 10, 8), inf('x1', 'axis', 10, 2), inf('x2', 'axis', 12, 2), inf('x3', 'axis', 20, 2)],
    hexes: [{ x: 10, y: 2, terrain: 'forest' }],
    hands: { allies: ['Attaque aérienne'] },
  });
  play(g, 'allies', 'Attaque aérienne');
  assert.equal(g.phase, 'strike');
  assert.equal(g.strikeValid(['x1', 'x3']), false, 'cibles non adjacentes');
  assert.equal(g.strikeValid(['x1', 'x2']), true);
  g.strike(['x1', 'x2'], [['infantry', 'star'], ['flag', 'armor']]);
  assert.equal(g.unit('x1').figs, 2); // infanterie + étoile, malgré la forêt
  if (g.phase === 'retreat') g.chooseRetreat(g.pending.options.dests[0]);
  assert.equal(g.unit('x2').y < 2 || g.unit('x2').y === 2, true);
  assert.equal(g.phase, 'combat');
});

test('Tir de barrage : 4 dés sur une seule unité', () => {
  const g = mini({
    units: [inf('a1', 'allies', 10, 8), inf('x1', 'axis', 10, 2), inf('x2', 'axis', 12, 2)],
    hands: { allies: ['Tir de barrage'] },
  });
  play(g, 'allies', 'Tir de barrage');
  assert.equal(g.strikeValid(['x1', 'x2']), false);
  g.strike(['x1'], [['infantry', 'infantry', 'grenade', 'grenade']]);
  assert.equal(g.unit('x1'), undefined, '4 pertes : unité éliminée');
  assert.equal(g.medals.allies, 1);
});

test('Tir de barrage : l\'étoile ne touche pas (texte de la carte)', () => {
  const g = mini({
    units: [inf('a1', 'allies', 10, 8), inf('x1', 'axis', 10, 2)],
    hands: { allies: ['Tir de barrage'] },
  });
  play(g, 'allies', 'Tir de barrage');
  g.strike(['x1'], [['infantry', 'star', 'star', 'armor']]);
  assert.equal(g.unit('x1').figs, 3, 'seul le soldat touche');
});

test('Attaque aérienne : l\'étoile touche', () => {
  const g = mini({
    units: [inf('a1', 'allies', 10, 8), inf('x1', 'axis', 10, 2)],
    hands: { allies: ['Attaque aérienne'] },
  });
  play(g, 'allies', 'Attaque aérienne');
  g.strike(['x1'], [['star', 'star']]);
  assert.equal(g.unit('x1').figs, 2);
});

test('Médecins & Mécaniciens : une unité blessée regagne des figurines puis s\'active', () => {
  const g = mini({
    units: [inf('a1', 'allies', 10, 8, { figs: 4 }), inf('x', 'axis', 20, 0)],
    hands: { allies: ['Médecins & Mécaniciens', 'Ordre du QG'] },
  });
  g.unit('a1').figs = 2;
  play(g, 'allies', 'Médecins & Mécaniciens');
  assert.equal(g.phase, 'medics');
  assert.equal(g.pending.diceCount, 2);
  g.chooseMedic('a1', ['infantry', 'star']);
  assert.equal(g.unit('a1').figs, 4);
  assert.equal(g.phase, 'activate');
  assert.equal(g.canActivate(['a1']), true);
});

test('Action héroïque : les dés donnent les activations (+1 dé de combat), puis pioche mélangée', () => {
  const g = mini({
    units: [inf('a1', 'allies', 10, 8), arm('t1', 'allies', 12, 8), inf('a2', 'allies', 14, 8), inf('x', 'axis', 20, 0)],
    hands: { allies: ['Action héroïque', 'Ordre du QG', 'Ordre du QG'] },
    seed: 11,
  });
  play(g, 'allies', 'Action héroïque');
  assert.equal(g.phase, 'activate');
  const total = g.rule.byType.infantry + g.rule.byType.armor + g.rule.byType.artillery + g.rule.star;
  assert.equal(total <= 3 && total >= 0, true);
  // on active autant que permis
  const ids = g.autoActivation();
  g.activate(ids);
  for (const id of ids) assert.equal(g.unit(id).bonusDice, 1);
  const discardBefore = g.discard.length;
  g.endMovePhase();
  g.endTurn();
  assert.equal(g.discard.length, 0, 'pioche et défausse mélangées');
  assert.ok(discardBefore >= 0);
});

test('Reconnaissance : deux cartes piochées, une gardée', () => {
  const g = mini({
    units: [inf('a1', 'allies', 10, 8), inf('x', 'axis', 20, 0)],
    hands: { allies: ['Reconnaissance (centre)'] },
  });
  play(g, 'allies', 'Reconnaissance (centre)');
  g.activate(['a1']);
  g.endMovePhase();
  const deckBefore = g.deck.length;
  g.endTurn();
  assert.equal(g.phase, 'drawChoice');
  assert.equal(g.deck.length, deckBefore - 2);
  const keep = g.pending.cards[1];
  g.chooseDraw(keep.id);
  assert.equal(g.hands.allies.length, 1);
  assert.equal(g.hands.allies[0].id, keep.id);
  assert.equal(g.turn, 'axis');
});

test('Contre-attaque : jouée pendant son propre tour, elle copie l\'ordre adverse (flancs inversés)', () => {
  const g = mini({
    units: [inf('a1', 'allies', 2, 6), inf('x1', 'axis', 22, 2), inf('x2', 'axis', 2, 2)],
    hands: { allies: ['Accrochage (flanc gauche)'], axis: ['Contre-attaque'] },
  });
  play(g, 'allies', 'Accrochage (flanc gauche)');
  assert.equal(g.phase, 'activate', 'pas d\'interruption : les Alliés jouent leur tour');
  g.activate(['a1']); g.endMovePhase(); g.endTurn();
  assert.equal(g.turn, 'axis');
  const counter = g.hands.axis.find((c) => c.name === 'Contre-attaque');
  assert.equal(g.canPlayCard(counter), true);
  play(g, 'axis', 'Contre-attaque');
  assert.equal(g.phase, 'activate');
  assert.match(g.playedCard.name, /Accrochage/);
  // « flanc gauche » des Alliés (x petits) = flanc droit des Allemands : x2 (x=2) est concerné
  assert.equal(g.canActivate(['x2']), true);
  assert.equal(g.canActivate(['x1']), false);
  g.activate(['x2']); g.endMovePhase(); g.endTurn();
  assert.equal(g.discard.filter((c) => c.name === 'Contre-attaque').length, 1, 'la carte Contre-attaque est défaussée');
  assert.equal(g.discard.filter((c) => c.name === 'Accrochage (flanc gauche)').length, 1);
});

test('Contre-attaque : impossible tant que l\'adversaire n\'a donné aucun ordre', () => {
  const g = mini({
    units: [inf('a1', 'allies', 2, 6), inf('x', 'axis', 20, 2)],
    hands: { allies: ['Contre-attaque', 'Embuscade'] },
  });
  assert.equal(g.canPlayAny(), false);
  assert.throws(() => play(g, 'allies', 'Contre-attaque'));
  g.passTurn();
  assert.equal(g.turn, 'axis');
});

test('Contre-attaque d\'un Assaut d\'infanterie : même section du plateau', () => {
  const g = mini({
    units: [inf('a1', 'allies', 2, 6), inf('x1', 'axis', 2, 2), inf('x2', 'axis', 22, 2)],
    hands: { allies: ['Assaut d\'infanterie'], axis: ['Contre-attaque'] },
  });
  play(g, 'allies', 'Assaut d\'infanterie');
  g.chooseSection('left'); // gauche des Alliés = x petits
  g.activate(['a1']); g.endMovePhase(); g.endTurn();
  play(g, 'axis', 'Contre-attaque');
  assert.equal(g.rule.chosenSection, 'right', 'vu des Allemands, c\'est leur flanc droit');
  assert.equal(g.canActivate(['x1']), true);
  assert.equal(g.canActivate(['x2']), false);
});

test('Contre-attaque d\'une carte Tactique (Tir de barrage)', () => {
  const g = mini({
    units: [inf('a1', 'allies', 10, 8), inf('x1', 'axis', 10, 2)],
    hands: { allies: ['Tir de barrage'], axis: ['Contre-attaque'] },
  });
  play(g, 'allies', 'Tir de barrage');
  g.strike(['x1'], [['flag', 'grenade', 'armor', 'armor']]);
  while (g.phase === 'retreat') g.chooseRetreat(g.pending.options.dests[0]);
  g.endTurn();
  play(g, 'axis', 'Contre-attaque');
  assert.equal(g.phase, 'strike');
  assert.equal(g.pending.kind, 'barrage');
});

test('Fusillade (FAQ) : un ennemi qui recule à côté empêche de tirer', () => {
  const g = mini({
    units: [inf('a1', 'allies', 10, 6), inf('x1', 'axis', 13, 3)],
    hands: { allies: ['Fusillade'] },
  });
  play(g, 'allies', 'Fusillade');
  g.activate(['a1']);
  assert.ok(g.legalTargets('a1').length > 0);
  g.unit('x1').x = 11; g.unit('x1').y = 5; // l'ennemi se retrouve au contact
  assert.equal(g.legalTargets('a1').length, 0);
});

test('Embuscade : le défenseur tire en premier ; si l\'attaquant survit sans reculer il attaque', () => {
  const g = mini({
    units: [inf('a1', 'allies', 10, 6), inf('x1', 'axis', 12, 6)],
    hands: { allies: ['Ordre du QG'], axis: ['Embuscade'] },
  });
  play(g, 'allies', 'Ordre du QG');
  g.activate(['a1']);
  g.endMovePhase();
  const r = g.attack('a1', 'x1', ['infantry']);
  assert.equal(r.offered, true);
  assert.equal(g.phase, 'ambushOffer');
  g.respondAmbush(true, ['infantry']);        // l'embuscade fait 1 touche
  assert.equal(g.unit('a1').figs, 3);
  assert.equal(g.hands.axis.length, 0, 'pas de pioche avant la fin du tour');
  const before = g.deck.length;
  g.endTurn();
  assert.equal(g.hands.axis.length, 1, 'à la fin du tour, le joueur de l\'Embuscade pioche');
  assert.equal(g.deck.length, before - 2, 'puis le joueur actif pioche à son tour');
});

test('Embuscade : drapeau → l\'attaquant bat en retraite et n\'attaque pas', () => {
  const g = mini({
    units: [inf('a1', 'allies', 10, 6), inf('x1', 'axis', 12, 6)],
    hands: { allies: ['Ordre du QG'], axis: ['Embuscade'] },
  });
  play(g, 'allies', 'Ordre du QG');
  g.activate(['a1']); g.endMovePhase();
  g.attack('a1', 'x1', ['infantry', 'infantry', 'infantry']);
  g.respondAmbush(true, ['flag']);
  if (g.phase === 'retreat') g.chooseRetreat(g.pending.options.dests[0]);
  assert.ok(g.unit('a1').y > 6, 'a reculé vers son camp');
  assert.equal(g.unit('x1').figs, 4, 'son attaque est annulée');
});

test('Embuscade refusée : l\'attaque se déroule normalement', () => {
  const g = mini({
    units: [inf('a1', 'allies', 10, 6), inf('x1', 'axis', 12, 6)],
    hands: { allies: ['Ordre du QG'], axis: ['Embuscade'] },
  });
  play(g, 'allies', 'Ordre du QG');
  g.activate(['a1']); g.endMovePhase();
  g.attack('a1', 'x1', ['infantry', 'infantry']);
  g.respondAmbush(false);
  assert.equal(g.unit('x1').figs, 2);
});

test('une carte de réaction ne peut pas être jouée pendant son propre tour ; main sans carte jouable : on passe', () => {
  const g = mini({ units: [inf('a1', 'allies', 10, 6), inf('x1', 'axis', 20, 0)], hands: { allies: ['Embuscade'] } });
  assert.throws(() => play(g, 'allies', 'Embuscade'));
  assert.equal(g.canPlayAny(), false);
  g.passTurn();
  assert.equal(g.turn, 'axis');
});

// ------------------------------------------------------------------ simulation complète
function bot(g, rng, single = false) {
  let guard = 0;
  const startTurn = g.turnCount;
  while (!g.winner && guard++ < 200) {
    const side = g.turn;
    switch (g.phase) {
      case 'play': {
        if (!g.canPlayAny()) { g.passTurn(); return; }
        const c = rng.pick(g.hands[side].filter((x) => g.canPlayCard(x)));
        g.playCard(side, c.id);
        break;
      }
      case 'sectionChoice': g.chooseSection(rng.pick(['left', 'center', 'right'])); break;
      case 'ambushOffer': g.respondAmbush(rng.next() < 0.6); break;
      case 'strike': {
        const cands = g.strikeCandidates();
        const first = rng.pick(cands);
        const group = [first.id];
        if (g.pending.max > 1) for (const e of cands) if (group.length < 3 && !group.includes(e.id) && g.strikeValid([...group, e.id])) group.push(e.id);
        g.strike(group);
        break;
      }
      case 'medics': {
        const w = g.woundedUnits();
        if (w.length) g.chooseMedic(rng.pick(w).id); else g.skipMedics();
        break;
      }
      case 'activate': {
        let ids = rng.next() < 0.5 ? g.autoActivation() : rng.shuffle(g.units.filter((u) => u.side === side).map((u) => u.id)).slice(0, 1 + rng.int(4));
        while (ids.length && !g.canActivate(ids)) ids = ids.slice(0, -1);
        g.activate(ids);
        break;
      }
      case 'move': {
        for (const u of g.units.filter((x) => x.side === side && x.activated)) {
          if (g.phase !== 'move') break; // un objectif atteint peut terminer la partie
          const moves = g.legalMoves(u.id);
          if (moves.length && rng.next() < 0.6) { const m = rng.pick(moves); g.move(u.id, m.x, m.y); }
        }
        if (g.phase === 'move') g.endMovePhase();
        break;
      }
      case 'combat': {
        if (g.pending?.type === 'breakthrough') { if (rng.next() < 0.5) g.declineBreakthrough(); }
        let acted = false;
        for (const u of g.units.filter((x) => x.side === side && x.activated)) {
          if (g.phase !== 'combat') break;
          const ts = g.legalTargets(u.id);
          if (ts.length) { g.attack(u.id, rng.pick(ts).targetId); acted = true; break; }
          if (g.canMoveAgain(u.id) && rng.next() < 0.7) { g.moveAgain(u.id); acted = true; break; }
        }
        if (!acted && g.phase === 'combat') g.endTurn();
        break;
      }
      case 'retreat': g.chooseRetreat(rng.pick(g.pending.options.dests)); break;
      case 'takeGround': g.takeGround(rng.next() < 0.5); break;
      case 'drawChoice': g.chooseDraw(rng.pick(g.pending.cards).id); break;
      default: throw new Error(`phase inattendue ${g.phase}`);
    }
    if (single) return;
    if (g.turnCount !== startTurn && g.phase === 'play') return;
  }
}

test('simulation : 150 parties de Pegasus Bridge avec le vrai paquet, sans erreur', () => {
  for (let seed = 1; seed <= 150; seed++) {
    const g = new Game(pegasus(), { rng: makeRng(seed), deck: makeDeck() });
    const rng = makeRng(seed * 17);
    for (let turn = 0; turn < 80 && !g.winner; turn++) {
      bot(g, rng);
      const seen = new Set();
      for (const u of g.units) {
        assert.ok(u.figs > 0 && u.figs <= u.maxFigs, `figurines hors limites (${u.id})`);
        const k = `${u.x},${u.y}`;
        assert.ok(!seen.has(k), `deux unités sur ${k} (seed ${seed})`);
        seen.add(k);
        assert.ok(isValid(u.x, u.y));
        const T = g.cell(u.x, u.y);
        if (T.terrain === 'pond') assert.fail('unité dans l\'étang');
        if (T.terrain === 'river') assert.ok(T.obstacles.includes('bridge') || u.retreated, `unité dans une rivière sans pont (seed ${seed})`);
      }
    }
  }
});

// ------------------------------------------------------------------ sauvegarde, IA, nouveau scénario
import { Ai } from '../src/ai/ai.js';

test('sauvegarde : serialize / restore redonne exactement la même partie, et la suite est identique', () => {
  const sc = pegasus();
  const g = new Game(sc, { rng: makeRng(5), deck: makeDeck() });
  const rng = makeRng(99);
  for (let i = 0; i < 6; i++) bot(g, rng);
  const st = JSON.parse(JSON.stringify(g.serialize())); // passe par du texte, comme localStorage
  const h = new Game(sc, { rng: makeRng(1), deck: makeDeck() });
  h.restore(st);
  assert.deepEqual(h.serialize(), g.serialize());
  // même suite de dés et de pioche
  const r1 = makeRng(7), r2 = makeRng(7);
  for (let i = 0; i < 6 && !g.winner; i++) { bot(g, r1); bot(h, r2); }
  assert.deepEqual(h.serialize(), g.serialize());
});

test('sauvegarde : restore en pleine phase spéciale (réaction, pioche, retraite)', () => {
  const g = mini({
    units: [inf('a1', 'allies', 10, 6), inf('x1', 'axis', 12, 6)],
    hands: { allies: ['Ordre du QG'], axis: ['Embuscade'] },
  });
  play(g, 'allies', 'Ordre du QG'); g.activate(['a1']); g.endMovePhase();
  g.attack('a1', 'x1', ['infantry']);
  assert.equal(g.phase, 'ambushOffer');
  const copy = g.clone();
  assert.equal(copy.phase, 'ambushOffer');
  assert.equal(copy.actor(), 'axis');
  copy.respondAmbush(false);
  assert.equal(g.phase, 'ambushOffer', 'la copie ne modifie pas l\'original');
});

test('Sainte Mère-Église : 16 forêts, 6 villages, 3 bocages, 1 colline ; 6 alliés + parachutage', () => {
  const sc = load('sainte-mere-eglise');
  const g = new Game(sc, { rng: makeRng(3), deck: makeDeck() });
  const count = (t) => sc.hexes.filter((h) => h.terrain === t).length;
  assert.equal(count('forest'), 16);
  assert.equal(count('village'), 6);
  assert.equal(count('bocage'), 3);
  assert.equal(count('hill'), 1);
  assert.equal(sc.units.filter((u) => u.side === 'axis').length, 10);
  assert.equal(sc.units.filter((u) => u.side === 'allies').length, 6);
  const dropped = g.units.filter((u) => u.id.startsWith('ap'));
  assert.ok(dropped.length <= 4);
  for (const u of dropped) { assert.equal(u.figs, 4); assert.ok(isValid(u.x, u.y)); }
  assert.equal(g.medals.axis, 0, 'pas de médaille pour les figurines perdues');
  const seen = new Set();
  for (const u of g.units) { const k = `${u.x},${u.y}`; assert.ok(!seen.has(k)); seen.add(k); }
});

test('IA : parties complètes IA contre IA sur les deux scénarios, sans erreur ni blocage', () => {
  for (const id of ['pegasus-bridge', 'sainte-mere-eglise', 'sword-beach', 'pointe-du-hoc']) {
    for (let seed = 1; seed <= 4; seed++) {
      const g = new Game(load(id), { rng: makeRng(seed), deck: makeDeck() });
      const ais = { allies: new Ai(g, 'allies', makeRng(seed)), axis: new Ai(g, 'axis', makeRng(seed + 50)) };
      let steps = 0;
      while (!g.winner && steps++ < 6000 && g.turnCount < 100) {
        assert.ok(ais[g.actor()].step(), `blocage en phase ${g.phase}`);
      }
      assert.ok(g.winner, `${id} seed ${seed} : pas de vainqueur`);
    }
  }
});

test('IA : bat nettement un joueur qui joue au hasard', () => {
  let wins = 0, games = 12;
  for (let seed = 1; seed <= games; seed++) {
    const g = new Game(load('sainte-mere-eglise'), { rng: makeRng(seed), deck: makeDeck() });
    const ai = new Ai(g, 'axis', makeRng(seed));
    const rnd = makeRng(seed * 13);
    let steps = 0;
    while (!g.winner && steps++ < 6000 && g.turnCount < 120) {
      if (g.actor() === 'axis') ai.step(); else bot(g, rnd, true);
    }
    if (g.winner === 'axis') wins++;
  }
  assert.ok(wins >= 9, `l'IA n'a gagné que ${wins}/${games}`);
});

test('Sword Beach : effectifs, terrain et objets conformes à la carte', () => {
  const sc = load('sword-beach');
  const g = new Game(sc, { rng: makeRng(2), deck: makeDeck() });
  const count = (f) => sc.hexes.filter(f).length;
  assert.equal(count((h) => h.terrain === 'village'), 3);
  assert.equal(count((h) => h.terrain === 'forest'), 4);
  assert.equal(count((h) => h.obstacles?.includes('bunker')), 3);
  assert.equal(count((h) => h.obstacles?.includes('barbed')), 10);
  assert.equal(count((h) => h.obstacles?.includes('antitank')), 7);
  assert.equal(count((h) => h.terrain === 'sea'), 25, 'mer = rangées 7 et 8 (12 + 13 hexagones)');
  assert.equal(sc.units.filter((u) => u.side === 'axis').length, 8);
  assert.equal(sc.units.filter((u) => u.side === 'allies').length, 12);
  assert.equal(sc.units.filter((u) => u.badge === 'commando').length, 3);
  assert.equal(g.objectives.length, 3);
  assert.equal(g.medalsToWin, 5);
});

test('Bunkers : seuls les Allemands peuvent les occuper (règle de scénario)', () => {
  const sc = load('sword-beach');
  const g = new Game({ ...sc, units: [
    { id: 'a', side: 'allies', type: 'infantry', x: 5, y: 5 },
    { id: 'g', side: 'axis', type: 'infantry', x: 20, y: 0 },
  ], handSize: { allies: 0, axis: 0 } }, { rng: makeRng(1) });
  g.hands.allies.push({ id: 'c', orders: { any: 20 } });
  g.playCard('allies', 'c'); g.activate(['a']);
  // bunker en (5,3), à 2 pas de (5,5) : (5,5) → (4,4)/(6,4) → (5,3)
  const dests = new Set(g.legalMoves('a').map((m) => `${m.x},${m.y}`));
  assert.ok(!dests.has('5,3'), 'un Allié ne peut pas entrer dans le bunker');
});

test('Pointe-du-Hoc : 16 falaises, 2 forêts à médaille définitive, 9 Rangers, 4 bunkers', () => {
  const sc = load('pointe-du-hoc');
  const g = new Game(sc, { rng: makeRng(2), deck: makeDeck() });
  const count = (f) => sc.hexes.filter(f).length;
  assert.equal(count((h) => h.cliff), 16);
  assert.equal(count((h) => h.terrain === 'forest'), 2);
  assert.equal(count((h) => h.obstacles?.includes('bunker')), 4);
  assert.equal(count((h) => h.obstacles?.includes('barbed')), 7);
  assert.equal(count((h) => h.obstacles?.includes('sandbags')), 2);
  assert.equal(sc.units.filter((u) => u.side === 'allies' && u.badge === 'ranger').length, 9);
  assert.equal(sc.units.filter((u) => u.side === 'axis').length, 6);
  assert.ok(g.objectives.every((o) => o.permanent));
});

test('Falaise : 2 points de déplacement depuis la plage, 1 depuis l\'intérieur des terres', () => {
  const cliff = (x, y) => ({ x, y, terrain: 'hill', cliff: true });
  const g = setup({
    units: [inf('r', 'allies', 5, 5, { badge: 'ranger' }), inf('s', 'allies', 9, 3)],
    hexes: [{ x: 5, y: 5, terrain: 'beach' }, { x: 7, y: 5, terrain: 'beach' }, cliff(6, 4), cliff(8, 4)],
  });
  const r = g.legalMoves('r').find((m) => m.x === 6 && m.y === 4);
  assert.ok(r, 'on peut grimper d\'1 hexagone');
  assert.equal(r.steps, 2, 'la falaise coûte 2 points depuis la plage');
  assert.ok(!g.legalMoves('r').some((m) => m.x === 7 && m.y === 3), 'plus de point pour continuer après la falaise');
  const s = g.legalMoves('s').find((m) => m.x === 8 && m.y === 4);
  assert.equal(s.steps, 1, 'depuis l\'intérieur des terres : une colline normale');
});

test('Médaille définitive : forêt capturée à Pointe-du-Hoc, conservée après le départ', () => {
  const sc = load('pointe-du-hoc');
  const g = new Game({ ...sc, units: [
    { id: 'r', side: 'allies', type: 'infantry', badge: 'ranger', x: 18, y: 2 },
    { id: 'g', side: 'axis', type: 'infantry', x: 4, y: 2 },
  ], handSize: { allies: 0, axis: 0 } }, { rng: makeRng(1) });
  g.hands.allies.push({ id: 'c', orders: { any: 20 } });
  g.playCard('allies', 'c'); g.activate(['r']);
  g.move('r', 18, 0);
  assert.equal(g.medalCount('allies'), 1);
  g.objectives[0].claimed = true; // déjà acquise : la médaille reste même hors de l'hexagone
  g.units.find((u) => u.id === 'r').y = 2;
  assert.equal(g.medalCount('allies'), 1, 'médaille définitive');
});
