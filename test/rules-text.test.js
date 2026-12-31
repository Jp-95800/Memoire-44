import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Game } from '../src/engine/game.js';
import { makeDeck } from '../src/engine/cards.js';
import { makeRng } from '../src/engine/rng.js';
import { BADGES } from '../src/engine/data/badges.js';
import { TERRAINS, OBSTACLES } from '../src/engine/data/terrains.js';
import { hexSheet, badgeSheet } from '../src/ui/rules-text.js';
import { setup, inf, arm, art } from './helpers.js';

const load = (f) => JSON.parse(readFileSync(new URL(`../scenarios/${f}.json`, import.meta.url), 'utf8').replace(/^\uFEFF/, ''));
const all = (sheet) => sheet.sections.flatMap((x) => x.lines).join('\n');

test('fiche : tous les hexagones et toutes les unités de tous les scénarios ont une fiche complète', () => {
  for (const { id } of load('index').scenarios) {
    const g = new Game(load(id), { rng: makeRng(3), deck: makeDeck() });
    for (const c of g.board.values()) {
      const sh = hexSheet(g, c.x, c.y);
      assert.ok(sh.sections.length >= 1);
      for (const sec of sh.sections) {
        assert.ok(sec.title && sec.lines.length, `${id} ${c.x},${c.y} ${sec.title}`);
        assert.doesNotMatch(sec.title + sec.lines.join(' '), /undefined|null|NaN/, `${id} ${c.x},${c.y}`);
      }
    }
    for (const u of g.units) if (u.badge) assert.ok(badgeSheet(g, u).title.startsWith(BADGES[u.badge].name));
  }
});

test('fiche : terrain, pont, bunker et unité apparaissent ensemble', () => {
  const g = setup({
    units: [inf('a', 'allies', 4, 4), art('x', 'axis', 8, 4)],
    hexes: [{ x: 4, y: 4, terrain: 'river', obstacles: ['bridge'] }, { x: 8, y: 4, terrain: 'hill', obstacles: ['bunker'] }, { x: 12, y: 4, terrain: 'river' }],
  });
  const a = hexSheet(g, 4, 4);
  assert.equal(a.title, 'Rivière + Pont');
  assert.deepEqual(a.sections.map((x) => x.kind), ['terrain', 'obstacle', 'unit']);
  assert.doesNotMatch(all(a), /Infranchissable/);
  assert.match(all(hexSheet(g, 12, 4)), /Infranchissable, sauf par un pont/);
  assert.match(all(hexSheet(g, 8, 4)), /ne peut pas se déplacer/);
  assert.match(all(hexSheet(g, 8, 4)), /ne s'additionnent pas/);
});

test('fiche : les règles de l\'écusson suivent les données du moteur', () => {
  const g = setup({ units: [inf('s', 'allies', 4, 4, { badge: 'ski' }), inf('m', 'allies', 8, 4, { badge: 'mortar' }), inf('r', 'allies', 12, 4, { badge: 'ranger' }), arm('t', 'axis', 16, 2)] });
  const txt = (id) => all(badgeSheet(g, g.unit(id)));
  assert.match(txt('s'), /3 hexagones au maximum et peut combattre/);
  assert.match(txt('s'), /3 au contact, 2 à 2\./);
  assert.match(txt('m'), /2 hexagones au maximum OU combat/);
  assert.match(txt('m'), /sans ligne de mire/);
  assert.match(txt('r'), /2 hexagones au maximum et peut combattre/);
  assert.deepEqual(badgeSheet(g, g.unit('r')).sections[0].lines, ['Se déplace de 2 hexagones au maximum et peut combattre.']);
});

test('fiche : la valeur d\'un jeton de mine caché n\'est pas révélée', () => {
  const g = new Game(load('passe-d-halfaya'), { rng: makeRng(3), deck: makeDeck() });
  const [k, m] = Object.entries(g.mines)[0];
  const [x, y] = k.split(',').map(Number);
  assert.match(all(hexSheet(g, x, y)), /encore caché/);
  assert.doesNotMatch(all(hexSheet(g, x, y)), /Jeton révélé/);
  m.shown = true; m.v = 3;
  assert.match(all(hexSheet(g, x, y)), /Jeton révélé : 3 dés/);
});

test('scénario d\'essai : contient chaque terrain, chaque obstacle et chaque écusson du moteur', () => {
  const g = new Game(load('essai-01'), { rng: makeRng(3), deck: makeDeck() });
  const j = new Game(load('essai-02'), { rng: makeRng(3), deck: makeDeck() }); // unités et terrains du Jour J
  const l = new Game(load('essai-03'), { rng: makeRng(3), deck: makeDeck() }); // Terrain Pack, Front de l'Est, Pacifique
  const c = new Game(load('essai-05'), { rng: makeRng(3), deck: makeDeck() }); // Campaign Book
  const cells = [g, j, l, c].flatMap((p) => [...p.board.values()]);
  // une nouveauté du moteur doit aussi être ajoutée à outils/essai/generer.py (ou generer_jourj.py)
  assert.deepEqual(Object.keys(TERRAINS).filter((t) => !cells.some((c) => c.terrain === t)), []);
  assert.deepEqual(Object.keys(OBSTACLES).filter((o) => !cells.some((c) => c.obstacles.includes(o))), []);
  assert.deepEqual(Object.keys(BADGES).filter((b) => ![...g.units, ...j.units, ...l.units, ...c.units].some((u) => u.badge === b)), []);
  assert.deepEqual([...new Set(g.units.map((u) => u.nation))].filter(Boolean).sort(), ['fi', 'fr', 'gb', 'gr', 'it', 'jp', 'ru']);
  for (const p of [g, j, l, c]) for (const u of p.units) { // personne ne démarre sur un hexagone interdit
    const q = p.cell(u.x, u.y);
    assert.ok(p.isCraft(u) || !p._blocked(q), u.id);
    if (u.type !== 'infantry') assert.ok(!q.obstacles.includes('antitank'), u.id);
  }
});

test('infanterie japonaise limitée à une nation (japaneseNation)', () => {
  const g = new Game(load('essai-01'), { rng: makeRng(3), deck: makeDeck() });
  assert.deepEqual(g.units.filter((u) => g._isJapInf(u)).map((u) => u.nation), ['jp', 'jp']);
});

test('écussons : chaque modèle du manifeste existe, et chaque armée a son arme antichar', () => {
  const names = JSON.parse(readFileSync(new URL('../assets/manifest.json', import.meta.url), 'utf8'));
  for (const [b, B] of Object.entries(BADGES)) if (B.model !== 'at' && b !== 'at' && !B.noBadge) assert.ok(names.includes(`badge_${B.model ?? b}`), b);
  for (const n of ['us', 'de', 'gb', 'fr', 'ru', 'it', 'jp', 'fi', 'gr']) assert.ok(names.includes(`badge_at_${n}`), n);
  for (const n of names) for (const q of ['hi', 'lo']) assert.ok(readFileSync(new URL(`../assets/glb/${n}_${q}.glb`, import.meta.url)).length > 100, n);
});
