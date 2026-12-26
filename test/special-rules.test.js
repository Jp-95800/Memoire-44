import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Game } from '../src/engine/game.js';
import { makeRng } from '../src/engine/rng.js';
import { makeDeck } from '../src/engine/cards.js';
import { recordActions, replay } from '../src/remote.js';
import { Ai } from '../src/ai/ai.js';
import { hexSheet } from '../src/ui/rules-text.js';
import { inf, arm, art } from './helpers.js';

/** Partie minimale : toutes les unités du camp `turn` sont activées. `phase` : 'move', 'combat' ou 'play' (carte encore en main). */
function mk({ units, hexes = [], rules }, { phase = 'move', turn = 'allies', card, hand = 0, activate } = {}) {
  const g = new Game({ units, hexes, rules, firstPlayer: turn, handSize: { allies: hand, axis: hand }, medalsToWin: 9 }, { rng: makeRng(1), deck: hand ? makeDeck() : undefined });
  g.hands[turn].push({ id: 'c', kind: 'section', name: 'Test', orders: { any: 20 }, ...card });
  if (phase === 'play') return g;
  g.playCard(turn, 'c');
  if (g.phase === 'activate') g.activate(activate ?? units.filter((u) => u.side === turn).map((u) => u.id));
  if (phase === 'combat' && g.phase === 'move') g.endMovePhase();
  return g;
}
const T = (x, y, terrain, more = {}) => ({ x, y, terrain, ...more });
const canGo = (g, id, x, y) => g.legalMoves(id).some((m) => m.x === x && m.y === y);
const dice = (g, a, t) => g.diceCount(g.unit(a), g.unit(t));
const S = (n, o = 'flag') => [...Array(n).fill('star'), ...Array(4 - n).fill(o)];

test('bâtiments : mêmes effets que la ville ; station radar, forteresse, tranchées, balka', () => {
  const at = (terrain, tgt = inf('x', 'axis', 8, 4), hexes = []) => mk({ units: [inf('a', 'allies', 6, 4), arm('b', 'allies', 7, 3), art('c', 'allies', 4, 4), tgt], hexes: [T(8, 4, terrain), ...hexes] }, { phase: 'combat' });
  for (const t of ['barracks', 'industrial', 'lighthouse', 'station', 'laborCamp', 'powerPlant', 'chateau', 'prisonCamp', 'palmGrove', 'fortress']) {
    const g = at(t);
    assert.deepEqual([dice(g, 'a', 'x'), dice(g, 'b', 'x'), dice(g, 'c', 'x')], [2, 1, 3], t);
  }
  for (const t of ['radar', 'trench']) assert.deepEqual([dice(at(t), 'a', 'x'), dice(at(t), 'b', 'x')], [2, 2], t);
  assert.deepEqual([dice(at('balka'), 'a', 'x'), dice(at('balka'), 'c', 'x')], [2, 2]); // même l'artillerie
  assert.equal(at('fortress')._ignoredFlags(at('fortress').unit('x')), 99);
  assert.equal(at('prisonCamp')._ignoredFlags(at('prisonCamp').unit('x')), 1);
  const tr = at('trench'), ta = at('trench', arm('x', 'axis', 8, 4));
  assert.equal(tr._ignoredFlags(tr.unit('x')), 1);
  assert.equal(ta._ignoredFlags(ta.unit('x')), 0); // l'infanterie seule ignore un drapeau
  const g = mk({ units: [arm('a', 'allies', 6, 4), inf('x', 'axis', 8, 4)], hexes: [T(6, 4, 'trench')] }, { phase: 'combat' });
  assert.deepEqual(g.legalTargets('a'), []); // les blindés ne combattent pas dans les tranchées
});

test('entrées et arrêts : ravin, quai, champ inondé, ruisseau, trou d\'eau, obstacles', () => {
  const g = mk({ units: [inf('a', 'allies', 6, 4), arm('b', 'allies', 7, 5), art('c', 'allies', 7, 3), inf('x', 'axis', 20, 0)],
    hexes: [T(8, 4, 'ravine'), T(5, 5, 'quay'), T(3, 5, 'sea'), T(5, 3, 'stream'), T(9, 5, 'flooded')] });
  assert.ok(canGo(g, 'a', 8, 4)); assert.ok(!canGo(g, 'b', 8, 4)); assert.ok(!canGo(g, 'c', 8, 4));
  assert.ok(canGo(g, 'b', 9, 5)); assert.ok(canGo(g, 'a', 5, 5));
  g.move('b', 9, 5); g.endMovePhase();
  assert.deepEqual(g.legalTargets('b'), []);
  const sea = mk({ units: [inf('a', 'allies', 3, 5), inf('x', 'axis', 20, 0)], hexes: [T(5, 5, 'quay'), T(3, 5, 'sea')] });
  assert.ok(!canGo(sea, 'a', 5, 5));
  for (const o of ['roadblock', 'dragonTeeth', 'abatis']) {
    const q = mk({ units: [inf('a', 'allies', 6, 4), arm('b', 'allies', 7, 5), inf('x', 'axis', 20, 0)], hexes: [{ x: 8, y: 4, obstacles: [o] }] });
    assert.ok(canGo(q, 'a', 8, 4) && !canGo(q, 'b', 8, 4), o);
  }
  const w = mk({ units: [inf('a', 'allies', 6, 4), inf('x', 'axis', 10, 4)], hexes: [T(8, 4, 'waterHole')] });
  w.move('a', 8, 4); w.endMovePhase();
  assert.deepEqual(w.legalTargets('a'), []);
  const st = mk({ units: [inf('a', 'allies', 6, 4), inf('x', 'axis', 10, 4)], hexes: [T(8, 4, 'stream')] });
  st.move('a', 8, 4); st.endMovePhase();
  assert.equal(st.legalTargets('a')[0].dice, 3);
});

test('abattis : −1 dé dedans, puis retirés au lieu de combattre', () => {
  const g = mk({ units: [inf('a', 'allies', 6, 4), inf('x', 'axis', 10, 4)], hexes: [{ x: 8, y: 4, obstacles: ['abatis'] }] });
  g.move('a', 8, 4); g.endMovePhase();
  assert.equal(g.legalTargets('a')[0].dice, 2);
  g.removeBarbed('a');
  assert.ok(!g.hasObstacle(8, 4, 'abatis')); assert.deepEqual(g.legalTargets('a'), []);
});

test('cavernes : refuge et réseau souterrain des Japonais, comblées par une étoile', () => {
  const rules = { japanese: 'axis', japaneseNation: 'jp' };
  const jp = (id, x, y) => ({ ...inf(id, 'axis', x, y), nation: 'jp' });
  const hexes = [T(8, 4, 'hillCave'), T(20, 2, 'hillCave'), T(12, 0, 'mountainCave')];
  const g = mk({ units: [inf('a', 'allies', 6, 4), art('c', 'allies', 4, 4), jp('x', 8, 4)], hexes, rules }, { phase: 'combat' });
  assert.deepEqual([dice(g, 'a', 'x'), dice(g, 'c', 'x')], [1, 3]);
  assert.equal(g._ignoredFlags(g.unit('x')), 99);
  const d = mk({ units: [inf('a', 'allies', 6, 4), inf('x', 'axis', 8, 4)], hexes, rules }, { phase: 'combat' });
  assert.equal(dice(d, 'a', 'x'), 2); // Allemands : simple colline
  const t = mk({ units: [inf('a', 'allies', 21, 3), jp('x', 8, 4)], hexes, rules }, { turn: 'axis' });
  assert.ok(canGo(t, 'x', 20, 2) && canGo(t, 'x', 12, 0));
  t.move('x', 20, 2); t.endMovePhase();
  assert.equal(t.legalTargets('x')[0].targetId, 'a'); // peut combattre à la sortie du tunnel
  const f = mk({ units: [inf('a', 'allies', 8, 4), jp('x', 20, 2)], hexes, rules }, { phase: 'combat' });
  assert.equal(f.demolishTarget('a').kind, 'cave');
  assert.equal(f.demolish('a', ['flag', 'infantry', 'grenade']).done, false);
  f.unit('a').fought = false;
  f.demolish('a', ['star', 'infantry', 'grenade']);
  assert.equal(f.cell(8, 4).terrain, 'hill');
  const c = f.clone();
  assert.equal(c.cell(8, 4).terrain, 'hill');
  assert.equal(new Game(f.scenario, { rng: makeRng(1) }).cell(8, 4).terrain, 'hillCave');
});

test('tireur d\'élite : 1 dé à 5 hexagones, grenade seule, jamais les blindés, sans médaille', () => {
  const g = mk({ units: [inf('a', 'allies', 4, 4, { badge: 'sniper' }), inf('x', 'axis', 14, 4), arm('y', 'axis', 10, 4)], hexes: [T(14, 4, 'village')] }, { phase: 'combat' });
  assert.equal(g.unit('a').figs, 1);
  assert.deepEqual(g.legalTargets('a').map((t) => [t.targetId, t.dice]), []); // les blindés masquent la vue
  g.unit('y').y = 0;
  assert.deepEqual(g.legalTargets('a').map((t) => [t.targetId, t.dice]), [['x', 1]]);
  g.attack('a', 'x', ['star']);
  assert.equal(g.unit('x').figs, 3);
  const h = mk({ units: [inf('a', 'allies', 6, 4), inf('x', 'axis', 8, 4, { badge: 'sniper' })] }, { phase: 'combat' });
  h.attack('a', 'x', ['infantry', 'infantry', 'star']);
  assert.ok(h.unit('x'));
  h.unit('a').fought = false;
  h.attack('a', 'x', ['grenade', 'infantry', 'star']);
  assert.ok(!h.unit('x')); assert.equal(h.medalCount('allies'), 0);
});

test('cavalerie : 3 hexagones et combat, 2 dés puis 1, percée à toute portée', () => {
  const g = mk({ units: [inf('a', 'allies', 2, 4, { badge: 'cavalry' }), inf('x', 'axis', 10, 4, { figs: 1 }), inf('y', 'axis', 14, 4)] });
  g.move('a', 8, 4); g.endMovePhase();
  assert.deepEqual(g.legalTargets('a').map((t) => t.dice), [2]);
  g.attack('a', 'x', ['infantry', 'flag']);
  g.takeGround(true);
  assert.equal(g.pending?.type, 'breakthrough');
  assert.deepEqual(g.legalTargets('a').map((t) => [t.targetId, t.dice]), [['y', 1]]);
});

test('jeep : 4 hexagones et combat ; touchée seulement si la relance donne une grenade', () => {
  const g = mk({ units: [inf('a', 'allies', 2, 4, { badge: 'jeep' }), inf('x', 'axis', 12, 4)], hexes: [T(3, 3, 'mountain')] });
  assert.ok(canGo(g, 'a', 10, 4)); assert.ok(!canGo(g, 'a', 3, 3));
  g.move('a', 10, 4); g.endMovePhase();
  assert.equal(g.legalTargets('a')[0].dice, 3);
});

test('attaque de nuit : visibilité, dés du camp désigné, cartes aériennes réduites à une unité', () => {
  const rules = { night: { side: 'allies', start: 1 } };
  const units = [inf('a', 'allies', 4, 4), art('c', 'allies', 2, 6), inf('x', 'axis', 8, 4)];
  const g = mk({ units, rules }, { phase: 'play' });
  const s = g.special.visibility;
  assert.ok(s === null || (s >= 1 && s <= 5)); // premiers dés lancés au début de la partie
  g.special.visibility = 1; assert.equal(g.range(g.unit('c')), 1);
  g.special.visibility = 2; assert.equal(g.range(g.unit('a')), 2); assert.equal(g.range(g.unit('c')), 2);
  g.rollDice = () => S(4); g._nightRoll();
  assert.equal(g.special.visibility, null); assert.equal(g.range(g.unit('c')), 6);
  for (const effect of ['airstrike', 'barrage']) {
    const q = mk({ units, rules }, { phase: 'play', card: { kind: 'tactic', effect, name: effect, orders: {} } });
    q.special.visibility = 2;
    q.playCard('allies', 'c');
    assert.equal(q.phase, 'activate', effect);
    assert.ok(q.canActivate(['a'])); assert.ok(!q.canActivate(['a', 'c']));
  }
  const p = mk({ units, rules }, { phase: 'play' }); p.special.visibility = 3;
  const c = p.clone(); assert.equal(c.special.visibility, 3);
});

test('hôpital : 6 dés, soldats et étoiles soignent, ni déplacement ni combat', () => {
  const sc = { units: [inf('a', 'allies', 4, 4), inf('x', 'axis', 10, 4)], hexes: [T(4, 4, 'hospital')], rules: { healing: ['hospital'] } };
  const g = mk(sc); g.unit('a').figs = 1;
  assert.ok(g.canHeal('a')); assert.equal(g.healDice('a'), 6);
  g.heal('a', ['infantry', 'star', 'flag', 'flag', 'grenade', 'armor']);
  assert.equal(g.unit('a').figs, 3); assert.ok(!g.canHeal('a')); assert.deepEqual(g.legalMoves('a'), []);
  g.endMovePhase(); assert.deepEqual(g.legalTargets('a'), []);
  const n = mk({ ...sc, units: [sc.units[0], inf('x', 'axis', 6, 4)] }); n.unit('a').figs = 1;
  assert.ok(!n.canHeal('a')); // ennemi voisin
});

test('quartier général : pris, une carte perdue ; repris, une carte piochée', () => {
  const g = mk({ units: [inf('a', 'allies', 6, 4), inf('x', 'axis', 20, 0)], hexes: [T(8, 4, 'hq')], rules: { hq: { axis: [8, 4] } } }, { hand: 5 });
  const n = g.hands.axis.length;
  g.move('a', 8, 4); g._checkVictory();
  assert.equal(g.hands.axis.length, n - 1); assert.ok(g.special.hqLost.axis);
  g._checkVictory(); assert.equal(g.hands.axis.length, n - 1);
  g.unit('a').x = 6; g.unit('x').x = 8; g.unit('x').y = 4; g._checkVictory();
  assert.equal(g.hands.axis.length, n); assert.ok(!g.special.hqLost.axis);
});

test('poste d\'observation : artillerie ordinaire guidée comme l\'artillerie lourde', () => {
  const sc = { units: [inf('a', 'allies', 4, 4), art('c', 'allies', 2, 6), inf('x', 'axis', 20, 0)], rules: { spotting: { side: 'allies', x: 4, y: 4 } } };
  const g = mk(sc), h = mk({ ...sc, units: [art('c', 'allies', 2, 6, { badge: 'heavyArt' }), inf('x', 'axis', 20, 0)] });
  assert.equal(g.range(g.unit('c')), h.range(h.unit('c')));
  g.unit('a').x = 6; assert.equal(g.range(g.unit('c')), 6);
});

test('sabotage : une étoile détruit l\'objectif, blindés ennemis ralentis', () => {
  const g = mk({ units: [inf('a', 'allies', 8, 4), inf('x', 'axis', 20, 0), arm('y', 'axis', 20, 2)], hexes: [T(8, 4, 'depot')], rules: { sabotage: [{ side: 'allies', x: 8, y: 4, slowArmor: true }] } }, { phase: 'combat' });
  const before = g.movementAllowance(g.unit('y'));
  g.demolish('a', ['star', 'flag', 'flag']);
  assert.equal(g.medalCount('allies'), 1); assert.equal(g.cell(8, 4).terrain, 'plain');
  assert.equal(g.movementAllowance(g.unit('y')), before - 1);
  assert.equal(g.demolishTarget('a'), null);
  assert.match(JSON.stringify(hexSheet(g, 8, 4)), /détruit/);
});

test('barrages : étoiles cumulées, remises à zéro par l\'ennemi, médailles à la quatrième', () => {
  const g = mk({ units: [inf('a', 'allies', 8, 4), inf('b', 'allies', 10, 4), inf('x', 'axis', 20, 0)], hexes: [T(8, 4, 'dam'), T(10, 4, 'dam')], rules: { damSabotage: { side: 'allies', hexes: [[8, 4], [10, 4]], medals: 4 } } }, { phase: 'play' });
  g.rollDice = () => ['star', 'star'];
  g._damRoll(); assert.equal(g.special.dam, 2);
  g.unit('b').x = 12; g.unit('x').x = 10; g.unit('x').y = 4; g._checkVictory(); assert.equal(g.special.dam, 0);
  g._damRoll(); assert.equal(g.special.dam, 1); // une seule unité alliée : une étoile au plus
  g.special.dam = 3; g._damRoll(); assert.equal(g.medalCount('allies'), 4);
});

test('commandant héroïque : +1 dé, ignore un drapeau, rejoint une autre unité ou tombe', () => {
  const sc = { units: [inf('a', 'allies', 6, 4), inf('x', 'axis', 8, 4, { figs: 1 }), inf('y', 'axis', 12, 4)], rules: { heroes: { allies: 'a', axis: 'x' } } };
  const g = mk(sc, { phase: 'combat' });
  assert.equal(dice(g, 'a', 'x'), 4); assert.equal(g._ignoredFlags(g.unit('x')), 1);
  g.rollDice = () => ['flag', 'flag'];
  g.attack('a', 'x', ['infantry', 'flag', 'flag', 'flag']);
  assert.ok(g.unit('y').hero); assert.equal(g.medalCount('allies'), 1);
  const h = mk(sc, { phase: 'combat' }); h.rollDice = () => ['star', 'flag'];
  h.attack('a', 'x', ['infantry', 'flag', 'flag', 'flag']);
  assert.ok(!h.unit('y').hero); assert.equal(h.medalCount('allies'), 2);
});

test('canots : on s\'arrête sur la rivière, 1 dé de moins, puis on les abandonne', () => {
  const units = [inf('a', 'allies', 6, 4, { boat: true }), inf('b', 'allies', 7, 5), inf('x', 'axis', 10, 4)], hexes = [T(8, 4, 'river'), T(9, 5, 'river')];
  const g = mk({ units, hexes });
  assert.ok(canGo(g, 'a', 8, 4)); assert.ok(!canGo(g, 'a', 10, 4)); assert.ok(!canGo(g, 'b', 9, 5));
  g.move('a', 8, 4); g.endMovePhase();
  assert.equal(g.legalTargets('a')[0].dice, 2); assert.ok(g.unit('a').boat);
  const q = mk({ units: [inf('a', 'allies', 8, 4, { boat: true }), inf('x', 'axis', 20, 0)], hexes });
  q.move('a', 10, 4); assert.ok(!q.unit('a').boat);
});

test('ponts : faire sauter (deux options) et pont flottant ; le tour se termine ensuite', () => {
  const units = [inf('a', 'allies', 2, 6), inf('x', 'axis', 8, 4), inf('y', 'axis', 20, 0)], hexes = [T(8, 4, 'river', { obstacles: ['bridge'] }), T(9, 5, 'river')];
  const sc = (r) => ({ units, hexes, rules: r }), card = { orders: { left: 3, center: 3, right: 3 }, name: 'Attaque (centre)' };
  const g = mk(sc({ blowBridges: { side: 'allies', hexes: [[8, 4]] } }), { phase: 'play', card });
  assert.equal(g.bridgeCardHexes(g.hands.allies[0]).blow.length, 1);
  g.playBridgeCard('allies', 'c', 'blow', 8, 4, ['star', 'flag']);
  assert.ok(!g.hasObstacle(8, 4, 'bridge')); assert.ok(!g.unit('x')); assert.equal(g.medalCount('allies'), 1);
  g.endTurn(); assert.equal(g.turn, 'axis');
  const m = mk(sc({ blowBridges: { side: 'allies', hexes: [[8, 4]] } }), { phase: 'play', card });
  m.playBridgeCard('allies', 'c', 'blow', 8, 4, ['flag', 'flag']); assert.ok(m.hasObstacle(8, 4, 'bridge'));
  const o = mk(sc({ blowBridges: { side: 'allies', hexes: [[8, 4]], option: 1 } }), { phase: 'play', card, hand: 4 });
  o.playBridgeCard('allies', 'c', 'blow', 8, 4); const n = o.hands.allies.length;
  assert.ok(!o.hasObstacle(8, 4, 'bridge')); o.endTurn(); assert.equal(o.hands.allies.length, n); assert.equal(o.turn, 'axis');
  const f = mk(sc({ floatBridge: { side: 'allies' } }), { phase: 'play', card });
  f.playBridgeCard('allies', 'c', 'float', 9, 5); assert.ok(f.hasObstacle(9, 5, 'bridge'));
  assert.throws(() => mk(sc({}), { phase: 'play', card }).playBridgeCard('allies', 'c', 'float', 9, 5));
});

test('mines : les 48 jetons de la boîte', () => {
  const hexes = Array.from({ length: 48 }, (_, i) => ({ x: 2 * (i % 12) + (Math.floor(i / 12) % 2), y: Math.floor(i / 12), obstacles: ['mines'] }));
  const n = [0, 0, 0, 0, 0];
  for (const m of Object.values(mk({ units: [], hexes }).mines)) n[m.v]++;
  assert.deepEqual(n, [16, 11, 12, 4, 5]);
});

test('chute de neige et visibilité réduite', () => {
  const units = [arm('a', 'allies', 2, 4), inf('b', 'allies', 8, 6), inf('x', 'axis', 12, 6), inf('y', 'axis', 7, 5)];
  const g = mk({ units, rules: { snowfall: true } });
  assert.equal(g.movementAllowance(g.unit('a')), 2); assert.equal(g.movementAllowance(g.unit('b')), 2);
  const h = mk({ units, rules: { lowVisibility: true } });
  const hits = (t, kind) => h._resolveDice(kind ? null : h.unit('b'), h.unit(t), ['infantry', 'infantry', 'grenade', 'star'], kind).hits;
  assert.deepEqual([hits('x'), hits('y'), hits('x', 'barrage'), hits('x', 'star')], [1, 3, 3, 2]);
});

test('à distance : une partie du plateau d\'essai jouée par l\'IA se rejoue à l\'identique', () => {
  const sc = JSON.parse(readFileSync(new URL('../scenarios/essai-03.json', import.meta.url), 'utf8'));
  const g = new Game(sc, { rng: makeRng(11), deck: makeDeck() });
  const start = JSON.parse(JSON.stringify(g.serialize()));
  const log = []; recordActions(g, log);
  const ai = { allies: new Ai(g, 'allies'), axis: new Ai(g, 'axis') };
  for (let i = 0; i < 700 && g.phase !== 'over'; i++) ai[g.actor()].step();
  assert.ok(g.turnCount > 3);
  const h = new Game(sc, { rng: makeRng(5), deck: makeDeck() });
  h.restore(start);
  replay(h, log);
  assert.deepEqual(JSON.parse(JSON.stringify(h.serialize())), JSON.parse(JSON.stringify(g.serialize())));
});

test('mines : l\'IA ne connaît pas la valeur d\'un jeton caché', () => {
  const val = (v, shown) => {
    const g = mk({ units: [inf('a', 'allies', 2, 4), inf('e', 'axis', 12, 4)], hexes: [T(4, 4, 'plain', { obstacles: ['mines'] })], rules: { mines: 'axis' } });
    Object.assign(g.mines['4,4'], { v, shown });
    const ai = new Ai(g, 'allies', makeRng(1));
    return ai.evalPosition({ constructor: Game, scenario: g.scenario, state: g.serialize(), medalsBefore: 0 }, g.unit('a'), { x: 4, y: 4 });
  };
  assert.equal(val(0, false), val(4, false));
  const g = mk({ units: [inf('a', 'allies', 2, 4), inf('e', 'axis', 12, 4)], hexes: [T(4, 4, 'plain', { obstacles: ['mines'] })], rules: { mines: 'axis' } });
  const ai = new Ai(g, 'allies', makeRng(1)), c = g.clone(); c.move('a', 4, 4);
  assert.ok(ai.mineRisk(c, c.unit('a')) > 0); assert.equal(c.unit('a').figs, 4); assert.equal(c.mines['4,4'].shown, false);
});
