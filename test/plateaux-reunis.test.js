// Plateaux du Jour J réunis (livret Jour J, p. 9-13) : géométrie, doubles (OverThrough), triples et Neptune (une main par plateau).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Game } from '../src/engine/game.js';
import { makeRng } from '../src/engine/rng.js';
import { deckFor } from '../src/engine/cards.js';
import { isValid, neighbors, boardDims } from '../src/engine/hex.js';
import { recordActions, replay } from '../src/remote.js';
import { Ai } from '../src/ai/ai.js';

const load = (id) => JSON.parse(readFileSync(new URL(`../scenarios/${id}.json`, import.meta.url)));
const start = (id, seed = 1) => {
  const sc = load(id), g = new Game(sc, { rng: makeRng(seed), deck: deckFor(sc) });
  while (g.phase === 'equip') g.equipUnit(g.units.find((u) => g.canEquip(u)).id, g.pending.choose?.[0]);
  return g;
};
const put = (g, u, x, y) => { u.x = x; u.y = y; };
const alone = (g, keep) => { g.units = g.units.filter((u) => keep.includes(u)); };
const DOUBLES = { 'jourj-double-sword-juno': [29, 12, 9], 'jourj-double-juno-gold': [25, 12, 9], 'jourj-double-gold-omaha': [28, 12, 10], 'jourj-double-omaha-utah': [28, 12, 9], 'jourj-double-utah-airborne': [21, 12, 9] };

test('Jour J réuni : les huit plateaux sont au menu, au format Overlord', () => {
  const idx = JSON.parse(readFileSync(new URL('../scenarios/index.json', import.meta.url))).scenarios;
  for (const [id, medals] of [...Object.entries(DOUBLES).map(([k, v]) => [k, v[0]]), ['jourj-triple-britannique', 41], ['jourj-triple-americain', 37], ['jourj-neptune', 78]]) {
    const e = idx.find((s) => s.id === id), sc = load(id);
    assert.equal(e.format, 'overlord'); assert.equal(e.collection, 'jour-j'); assert.equal(sc.medalsToWin, medals);
  }
  for (const [id, [, a, x]] of Object.entries(DOUBLES)) { const g = start(id); assert.deepEqual([g.hands.allies.length, g.hands.axis.length], [a, x]); }
});

test('Jour J réuni : cartes décalées, hexagones coupés devenus entiers', () => {
  const D = boardDims(load('jourj-neptune'));
  assert.ok(isValid(0, 0, D) && !isValid(26, 0, D) && isValid(26, 2, D) && !isValid(0, 24, D)); // Juno commence 2 rangées plus bas que Sword
  assert.ok(!isValid(25, 1, D) && isValid(25, 3, D)); // il faut les deux moitiés
  assert.ok(!isValid(78, 6, D) && isValid(78, 8, D) && !isValid(155, 11, D) && isValid(153, 11, D));
  assert.equal(neighbors(25, 11, D).length, 6);
  const g = start('jourj-neptune');
  assert.deepEqual(g.boardsOf({ x: 25, y: 5 }), [0, 1]); assert.deepEqual(g.boardsOf({ x: 26, y: 4 }), [1]);
  assert.equal(g.cell(25, 5).terrain, 'village');
  assert.ok(g.objectives.find((o) => /Hoc/.test(o.name)).hexes.length === 5); // la colline de plus de la Pointe du Hoc
});

test('Jour J réuni : villages et plages comptés carte par carte', () => {
  const g = start('jourj-double-sword-juno');
  const v = (b) => g.objectives.find((o) => o.id === `${b}:village-3-allies`);
  const own = v('juno').hexes.filter((h) => h.x > 25).slice(0, 3);
  for (const h of own) g.villages[`${h.x},${h.y}`] = 'allies';
  assert.ok(g._controlHeld(v('juno')) && !g._controlHeld(v('sword')));
  assert.equal(g.objectives.filter((o) => o.control === 'beach').length, 12);
});

test('Double plateau : chaque général lance ses renforts, même sans carte', () => {
  const g = start('jourj-double-gold-omaha', 5), rolls = [];
  g._emit = (e) => { if (e.type === 'reinforceDice') rolls.push([e.to, e.faces.length]); g.events.push(e); };
  g.ov.queue = []; g._ovNext();
  assert.deepEqual(rolls, [['left', 6], ['center', 6], ['right', 6]]);
  g.ov.reinfs = null; g.turn = 'axis'; rolls.length = 0;
  for (const n of [3, 4, 5, 5]) { g.ov.reinfs = null; g._ovReinforce(); assert.equal(rolls.at(-1)[1], n); g.turnsPlayed.axis++; }
  g.ov.airCut = 'axis'; g._ovReinforce(); assert.equal(rolls.at(-1)[1], 3); // Attaque aérienne alliée au tour précédent
  g._ovReinforce(); assert.equal(rolls.at(-1)[1], 5);
});

test('Double plateau : le renfort arrive chez le général qui a lancé les dés', () => {
  const g = start('jourj-double-omaha-utah', 2);
  g.phase = 'move'; g.units = g.units.filter((u) => !g.isAboard(u)); // barges vides
  g.ov.reinfs = ['left', 'center', 'right'].map((to) => ({ side: 'allies', to, tag: to[0], pool: { infantry: 2, armor: 0, grenade: 0, star: 1 }, flags: 0, n: 0 }));
  for (const i of g.ovReinfChoices()) {
    g.selectReinf(i);
    for (const o of g.reinforcementOptions()) for (const h of o.hexes) assert.ok(g.ovCommands(g.reinf.to, { ...h, side: 'allies' }));
  }
  const i = g.ovReinfChoices()[0]; g.selectReinf(i);
  const o = g.reinforcementOptions()[0]; g.callReinforcement(o.id, o.hexes[0].x, o.hexes[0].y);
  assert.equal(g.ov.reinfs[i].pool.star, 0);
  const c = g.clone(); assert.equal(c.reinf.to, g.reinf.to); assert.equal(c.reinf, c.ov.reinfs[i]);
});

test('De Gold à Omaha : une médaille par passage, une seule fois, et l\'unité reste en jeu', () => {
  const g = start('jourj-double-gold-omaha');
  const [a, b] = g.units.filter((u) => u.side === 'allies' && u.type === 'armor' && !g.isNaval(u));
  alone(g, [a, b, g.units.find((u) => u.side === 'axis')]); put(g, g.units[2], 0, 0);
  g.phase = 'move'; g.playedCard = { effect: null };
  const go = (u) => { put(g, u, 24, 10); Object.assign(u, g._freshFlags(), { activated: true }); g.move(u.id, 26, 10); };
  go(a); assert.equal(g.medals.allies, 1); assert.ok(g.units.includes(a));
  put(g, a, 30, 12); go(b); assert.equal(g.medals.allies, 1);
  assert.ok(!g.isCrossHex(24, 10, 'allies') && g.isCrossHex(24, 12, 'allies'));
  assert.equal(load('jourj-double-juno-gold').rules.exit.hexes.length, 4); // sans Omaha, la sortie reste une sortie
});

test('Triple plateau : une carte par plateau, puis les déplacements, puis les combats', () => {
  const g = start('jourj-triple-britannique', 3);
  assert.deepEqual(g.mb.ctx.map((c) => [c.hands.allies.length, c.hands.axis.length]), [[6, 3], [6, 3], [6, 3]]);
  g.mbSwitch(2); assert.equal(g.mb.i, 2);
  const play = () => {
    const c = g.hands.allies.find((q) => q.kind === 'section' && g.units.some((u) => u.side === 'allies' && g.onBoard(u, g.mb.i) && g.boardSections(u, g.mb.i).some((s) => q.orders[s] > 0)));
    if (!c) { const n = g.mb.i; g.hands.allies = g.hands.allies.filter((q) => q.reaction); g.passTurn(); return n; }
    const i = g.mb.i; g.playCard('allies', c.id);
    const far = g.units.find((u) => u.side === 'allies' && !g.onBoard(u, i));
    assert.ok(!g.canActivate([far.id])); // les unités des autres plateaux n'obéissent pas
    const u = g.units.find((q) => g.canActivate([q.id])); g.activate([u.id]); assert.equal(u.by, i);
    return i;
  };
  const order = []; while (g.mb.stage === 'play') order.push(play());
  assert.deepEqual(order, [2, 0, 1]); assert.equal(g.phase, 'move');
  assert.throws(() => g.playCard('allies', g.hands.allies[0].id));
  const u = g.units.find((q) => q.by !== undefined && q.by !== g.mb.i);
  if (u) assert.equal(g.legalMoves(u.id).length, 0); // elle attend que l'on passe sur son plateau
  while (g.phase === 'move') g.endMovePhase();
  while (g.phase === 'combat') g.endTurn();
  while (g.phase === 'drawChoice') g.chooseDraw(g.pending.cards[0].id);
  assert.equal(g.turn, 'axis'); assert.equal(g.mb.i, 0); assert.ok(g.units.every((q) => q.by === undefined));
  assert.deepEqual(g.turnsPlayed, { allies: 1, axis: 0 });
});

test('Triple plateau : Embuscade jouée avec la main du plateau attaqué', () => {
  const g = start('jourj-triple-americain', 3), amb = { id: 'amb', kind: 'tactic', reaction: 'ambush', name: 'Embuscade' };
  const a = g.units.find((u) => u.side === 'allies' && u.type === 'infantry' && !u.badge), t = g.units.find((u) => u.side === 'axis' && u.type === 'infantry' && !u.badge);
  alone(g, [a, t]); put(g, a, 24, 12); put(g, t, 26, 12);
  for (const c of [g, ...g.mb.ctx]) c.hands = { allies: [], axis: [] };
  g.mb.ctx[1].hands.axis = [amb];
  g.mb.stage = g.phase = 'combat'; Object.assign(a, { activated: true, by: 0 });
  g.attack(a.id, t.id); assert.equal(g.phase, 'ambushOffer');
  g.respondAmbush(true);
  assert.equal(g.mb.ctx[1].hands.axis.length, 0); assert.ok(g.mb.ctx[1].discard.some((c) => c.id === 'amb')); assert.deepEqual(g.mb.ctx[1].ambushDraw.length + g.ambushDraw.length, 1);
});

for (const [id, turns] of [['jourj-neptune', 3], ['jourj-double-utah-airborne', 4]]) test(`${id} : l'ordinateur joue, la partie se sauvegarde et se rejoue à l'identique`, () => {
  const sc = load(id), g = new Game(sc, { rng: makeRng(7), deck: deckFor(sc) }), log = recordActions(g, []);
  const ais = { allies: new Ai(g, 'allies', makeRng(1)), axis: new Ai(g, 'axis', makeRng(2)) };
  let n = 0;
  while (g.turnCount < turns && !g.winner && n++ < 1500) assert.ok(ais[g.actor()].step());
  assert.equal(g.turnCount, turns);
  const h = new Game(sc, { rng: makeRng(7), deck: deckFor(sc) }); replay(h, log);
  assert.deepEqual(h.serialize(), g.serialize());
  const r = new Game(sc, {}); r.restore(g.serialize()); assert.deepEqual(r.serialize(), g.serialize());
  assert.equal(new Set(g.units.map((u) => u.id)).size, g.units.length);
});
