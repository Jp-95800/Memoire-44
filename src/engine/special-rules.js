// Règles facultatives des livrets, activées par le scénario (rules.*) : attaque de nuit, soins à l'hôpital ou dans une oasis,
// quartier général de campagne, poste d'observation, sabotage, cavernes, commandant héroïque, canots, ponts à faire sauter ou à poser.
// Méthodes ajoutées à Game.prototype. Sans ces règles, rien ne change et aucun dé n'est lancé.
//
//   night        {side, start}               Pacifique p. 8 : visibilité de 1 à 5 hexagones ; 4 dés au début de chaque tour de `side`
//   healing      ['hospital','oasis']        Pacifique p. 5, Terrain Pack p. 3
//   hq           {allies:[x,y], axis:[x,y]}  Pacifique p. 5 : quartier général de chaque camp
//   spotting     {side, x, y}                Terrain Pack p. 8 : l'artillerie du camp qui tient l'hexagone devient lourde
//   sabotage     [{side, x, y, name, medals, slowArmor}]          Terrain Pack p. 7 : dés d'un combat au contact, une étoile détruit
//   damSabotage  {side, hexes:[[x,y]…], stars, medals}            Terrain Pack p. 9 : 2 dés par tour, avant d'activer
//   heroes       {allies: idUnité, axis: idUnité}                 Terrain Pack p. 9
//   blowBridges  {side, hexes:[[x,y]…], option: 1|2, max}         Terrain Pack p. 8 ; max = nombre de ponts
//   floatBridge  {side}                                           Terrain Pack p. 12
// Attributs d'unité : boat (canot, Terrain Pack p. 8), hero.

import { distance, sectionsFor } from './hex.js';
import { TERRAINS } from './data/terrains.js';
import { BADGES, DEFAULT_FIGURES } from './data/badges.js';
import { MINE_TOKENS } from './game.js';

const other = (s) => (s === 'allies' ? 'axis' : 'allies');
const key = (x, y) => `${x},${y}`;

const methods = {
  _initSpecial() {
    const r = this.scenario.rules ?? {};
    this.special = null;
    if (!['night', 'hq', 'sabotage', 'damSabotage', 'heroes', 'blowBridges', 'smoke', 'radarAlert', 'train', 'dropOnCall'].some((k) => r[k]) && !this._bookNeeds() && !this.scenario.paradrop?.redirect && ![...this.board.values()].some((c) => TERRAINS[c.terrain].cave)) return;
    this.special = { visibility: r.night && !r.night.full && !r.night.fall ? r.night.start ?? 1 : null, ...(r.night?.full || r.night?.fall ? { nightDir: -1 } : {}), ...(r.smoke ? { smoke: [] } : {}), ...(r.dropOnCall ? { drops: r.dropOnCall.count } : {}), hqLost: { allies: false, axis: false }, razed: {}, slow: { allies: 0, axis: 0 }, dam: 0, noDraw: false };
    this._initBook();
    for (const s of ['allies', 'axis']) if (r.heroes?.[s]) { const u = this.unit(r.heroes[s]); if (u) u.hero = true; }
    if (r.night?.side === this.turn && !r.night.wait) this._nightRoll(); // wait : premiers tours du camp sans jet
  },
  _restoreSpecial(st) {
    this.special = st.special ?? null;
    for (const c of this.board.values()) if (c.wasTerrain) { c.terrain = c.wasTerrain; delete c.wasTerrain; }
    for (const [k, t] of Object.entries(this.special?.razed ?? {})) { const c = this.board.get(k); c.wasTerrain = c.terrain; c.terrain = t; }
  },
  /** L'hexagone perd son bâtiment ou sa caverne : il devient `terrain`. */
  _raze(cell, terrain) {
    cell.wasTerrain ??= cell.terrain;
    cell.terrain = terrain;
    this.special.razed[key(cell.x, cell.y)] = terrain;
  },

  // ---------------------------------------------------------------- placements avant la bataille (campagne)
  /** `scenario.setup` [{side, kind: 'mines' | 'barbed' | 'unit', n, unit}] : placés un par un par ce camp, avant le premier tour. */
  _initSetup() {
    const list = this.scenario.setup ?? [];
    if (!list.length || !['play', 'commissar'].includes(this.phase)) return;
    const resume = { phase: this.phase, pending: this.pending };
    this.phase = 'setupPlace';
    this.pending = { type: 'setupPlace', side: list[0].side, i: 0, left: list[0].n, resume };
    if (!this.setupHexes().length) this._nextSetup();
  },
  /** Hexagones libres : ni unité, ni obstacle, ni eau ou terrain infranchissable ; ligne de départ pour une unité. */
  setupItem() { const p = this.pending; return p?.type === 'setupPlace' ? (p.list ?? this.scenario.setup)[p.i] : null; },
  setupHexes() {
    const it = this.setupItem();
    if (!it) return [];
    if (it.kind === 'smoke') { const mine = this.special.smoke.filter((s) => s.side === it.side); return this.hexes.filter((h) => !this._smoky(h.x, h.y) && (!mine.length || mine.some((s) => distance(s, h) === 1))).map(({ x, y }) => ({ x, y })); }
    if (it.kind === 'hero') return this.units.filter((u) => u.side === it.side && u.type === 'infantry' && !this._onWheels(u)).map(({ x, y }) => ({ x, y }));
    if (it.kind === 'sandbags') return this.units.filter((u) => u.side === it.side && !this.cell(u.x, u.y).obstacles.length).map(({ x, y }) => ({ x, y }));
    if (it.hexes) return it.hexes.filter((h) => !this.unitAt(h.x, h.y) && !this._planeBars(h.x, h.y, it.side) && !this._seaOrImpassable(h.x, h.y) && !TERRAINS[this.cell(h.x, h.y).terrain].mountain);
    const home = this.homeEdge[it.side] === 'bottom' ? this.rows - 1 : 0;
    return this.hexes.filter((h) => { const c = this.cell(h.x, h.y); return !this.unitAt(h.x, h.y) && !this._seaOrImpassable(h.x, h.y) && !TERRAINS[c.terrain].mountain && (it.kind === 'unit' ? h.y === home && !this._blocked(c, it.unit) : !c.obstacles.length); });
  },
  placeSetup(x, y) {
    this._assert(this.setupHexes().some((h) => h.x === x && h.y === y), 'Choisissez un hexagone libre (bleu)');
    const p = this.pending, it = this.setupItem(), c = this.cell(x, y);
    if (it.kind === 'smoke') this.special.smoke.push({ x, y, side: it.side, turns: 0 });
    else if (it.kind === 'hero') this.unitAt(x, y).hero = true;
    else if (it.unit) {
      const u = { id: `r${p.i}${p.left}${it.side[0]}${p.list ? `t${this.turnCount}` : ''}`, side: it.side, badge: null, nation: null, medalValue: 1, x, y, ...it.unit };
      const f = BADGES[u.badge]?.figures ?? DEFAULT_FIGURES[u.type];
      this.units.push({ ...u, figs: f, maxFigs: f, ...this._freshFlags() });
      this._emit({ type: 'reinforcement', side: it.side, unitId: u.id, unitType: u.type, x, y, name: p.list ? 'descendu du train' : 'avantage de campagne' });
    } else {
      c.obstacles.push(it.kind);
      if (it.kind === 'mines') {
        const pool = [...MINE_TOKENS]; for (const m of Object.values(this.mines)) pool.splice(pool.indexOf(m.v), 1);
        this.mines[key(x, y)] = { v: pool[this.rng.int(pool.length)], shown: false };
      }
      this._emit({ type: 'obstacleAdded', obstacle: it.kind, x, y });
    }
    if (--p.left <= 0 || !this.setupHexes().length) this._nextSetup();
  },
  _nextSetup() {
    const p = this.pending, next = (p.list ?? this.scenario.setup)[p.i + 1];
    if (!next) { this.phase = p.resume?.phase ?? 'play'; this.pending = p.resume?.pending ?? null; this._updateObjectives(); return; }
    this.pending = { ...p, side: next.side, i: p.i + 1, left: next.n };
    if (!this.setupHexes().length) this._nextSetup();
  },

  // ---------------------------------------------------------------- attaque de nuit
  /** Visibilité en hexagones (Infinity : il fait jour). */
  visibility() { return this.special?.visibility ?? Infinity; },
  _nightRoll() {
    const s = this.special;
    if (!(s?.visibility || s?.nightDir) || (this.scenario.rules.night?.fall && !s.nightDir) || this.scenario.rules.night.side !== this.turn || this.winner) return;
    if (this.turnsPlayed[this.turn] < (this.scenario.rules.night.wait ?? 0)) return;
    const faces = this.rollDice(4);
    if (s.nightDir) { // nuit complète : du jour vers la nuit, puis de la nuit vers le jour (Port-en-Bessin)
      const v = (s.visibility ?? 6) + s.nightDir * faces.filter((f) => f === 'star').length;
      if (s.nightDir < 0) { s.visibility = v >= 6 ? null : Math.max(1, v); if (v <= 1) s.nightDir = this.scenario.rules.night.fall ? 0 : 1; }
      else { s.visibility = v >= 6 ? null : v; if (v >= 6) s.nightDir = 0; }
      this._emit({ type: 'night', side: this.turn, faces, visibility: s.visibility });
      return;
    }
    s.visibility += faces.filter((f) => f === 'star').length;
    if (s.visibility >= 6) s.visibility = null; // jour complet
    this._emit({ type: 'night', side: this.turn, faces, visibility: s.visibility });
  },
  /** La nuit, Attaque aérienne et Tir de barrage activent seulement 1 unité au choix. */
  _nightCard(card) {
    if (!this.special?.visibility || !['airstrike', 'barrage'].includes(card.effect)) return card;
    return { ...card, base: card, effect: null, orders: { any: 1 }, name: `${card.name} (de nuit : 1 unité)` };
  },

  // ---------------------------------------------------------------- hôpital, oasis
  canHeal(unitId) {
    const u = this.unit(unitId), t = u && this.cell(u.x, u.y).terrain;
    return !!u && !this.pending && ['move', 'combat'].includes(this.phase) && this.scenario.rules?.healing?.includes(t) && u.side === this.turn && u.type === 'infantry'
      && !this._onWheels(u) && u.activated && !u.moved && !u.fought && !u.carded && !u.infiltrator && u.figs < u.maxFigs && !this._adjacentEnemy(u);
  },
  healDice(unitId) { return this.cell(this.unit(unitId).x, this.unit(unitId).y).terrain === 'hospital' ? 6 : this.hands[this.turn].length + 1; },
  heal(unitId, forcedDice) {
    this._assert(this.canHeal(unitId), 'Cette unité ne peut pas être soignée ici');
    const u = this.unit(unitId);
    const faces = forcedDice ?? this.rollDice(this.healDice(unitId));
    const gain = Math.min(u.maxFigs - u.figs, faces.filter((f) => f === 'infantry' || f === 'star').length);
    u.figs += gain;
    u.moved = 1; u.fought = true; // ni déplacement ni combat ce tour-ci
    this._emit({ type: 'heal', unitId, faces, gain, figs: u.figs });
    return { faces, gain };
  },

  // ---------------------------------------------------------------- quartier général de campagne
  _trackHq() {
    const hq = this.scenario.rules?.hq, s = this.special;
    if (!hq || !s || this.winner) return;
    for (const side of ['allies', 'axis']) {
      const occ = hq[side] && this.unitAt(...hq[side])?.side;
      if (!occ) continue;
      if (occ !== side && !s.hqLost[side]) {
        s.hqLost[side] = true;
        const h = this.hands[side];
        if (h.length) this.discard.push(...h.splice(Math.floor(this.rng.next() * h.length), 1)); // une carte au hasard
        this._emit({ type: 'hq', side, lost: true });
      } else if (occ === side && s.hqLost[side]) {
        s.hqLost[side] = false;
        this._emit({ type: 'hq', side, lost: false });
        this._draw(side);
      }
    }
  },

  // ---------------------------------------------------------------- poste d'observation
  /** Écusson dont l'unité suit les règles de tir : artillerie ordinaire guidée par le poste d'observation = artillerie lourde. */
  _fireBadge(u) {
    const r = this.scenario.rules?.spotting;
    return r && u.side === r.side && u.type === 'artillery' && !u.badge && this.unitAt(r.x, r.y)?.side === r.side ? 'heavyArt' : u.badge;
  },

  // ---------------------------------------------------------------- sabotage, cavernes
  /** Ce que l'unité peut détruire sur son hexagone au lieu de combattre : objectif de sabotage ou caverne. */
  demolishTarget(unitId) {
    const u = this.unit(unitId);
    if (!u || !this.special || this.phase !== 'combat' || this.pending || !this._mayFight(u) || u.extraAttack || u.side !== this.turn) return null;
    const c = this.cell(u.x, u.y), k = key(u.x, u.y);
    if (this.special.razed[k]) return null;
    const s = this.scenario.rules?.sabotage?.find((q) => q.side === u.side && q.x === u.x && q.y === u.y);
    if (s) return { kind: 'sabotage', name: s.name ?? TERRAINS[c.terrain].name };
    if (TERRAINS[c.terrain].cave && this._onFoot(u) && !this._isJapInf(u) && this.scenario.rules?.japanese !== u.side && !this._adjacentEnemy(u)) return { kind: 'cave', name: TERRAINS[c.terrain].name };
    return null;
  },
  demolish(unitId, forcedDice) {
    const what = this.demolishTarget(unitId);
    this._assert(what, 'Rien à détruire ici');
    const u = this.unit(unitId), c = this.cell(u.x, u.y);
    const faces = forcedDice ?? this.rollDice(this.baseDice(u.type, 1, u.badge));
    const done = faces.includes('star');
    u.fought = true;
    this._uncamo(u);
    this._emit({ type: 'demolish', unitId, kind: what.kind, name: what.name, faces, done, x: u.x, y: u.y });
    if (!done) return { faces, done };
    if (what.kind === 'cave') { this._raze(c, TERRAINS[c.terrain].cave); return { faces, done }; }
    const s = this.scenario.rules.sabotage.find((q) => q.x === u.x && q.y === u.y);
    if (s.bunker) { this._razeBunker(c); this.special.razed[key(u.x, u.y)] = c.terrain; } else this._raze(c, 'plain'); // tourelle : seul le bunker disparaît
    if (s.slowArmor) this.special.slow[other(u.side)] = 1; // dépôt détruit : blindés ennemis ralentis d'1 hexagone
    this.medals[u.side] += s.medals ?? 1;
    this._updateObjectives();
    return { faces, done };
  },
  /** Barrages : après avoir montré sa carte et avant d'activer, 2 dés si une unité occupe un barrage ; tout repart de zéro si l'ennemi en occupe un. */
  _damRoll() {
    const d = this.scenario.rules?.damSabotage, s = this.special;
    if (!d || d.side !== this.turn || s.dam >= (d.stars ?? 4) || this.winner) return;
    const mine = d.hexes.filter(([x, y]) => this.unitAt(x, y)?.side === d.side && this._onFoot(this.unitAt(x, y))).length;
    if (!mine) return;
    const faces = this.rollDice(2);
    s.dam += Math.min(faces.filter((f) => f === 'star').length, mine);
    const done = s.dam >= (d.stars ?? 4);
    this._emit({ type: 'dam', side: d.side, faces, stars: s.dam, need: d.stars ?? 4, done });
    if (done) { this.medals[d.side] += d.medals ?? 4; this._checkVictory(); }
  },
  _trackDam() {
    const d = this.scenario.rules?.damSabotage, s = this.special;
    if (!d || !s?.dam || s.dam >= (d.stars ?? 4)) return;
    if (d.hexes.some(([x, y]) => this.unitAt(x, y)?.side === other(d.side))) { s.dam = 0; this._emit({ type: 'dam', side: d.side, faces: [], stars: 0, need: d.stars ?? 4, reset: true }); }
  },
  _caveHexes(u) { // réseau souterrain : d'une caverne à une autre caverne libre
    if (!TERRAINS[this.cell(u.x, u.y).terrain].cave || !this._isJapInf(u)) return [];
    return [...this.board.values()].filter((c) => TERRAINS[c.terrain].cave && !this.unitAt(c.x, c.y));
  },

  // ---------------------------------------------------------------- commandant héroïque
  _heroFalls(u, byWhom) {
    if (!u.hero) return;
    const faces = this.rollDice(2);
    const next = this.units.filter((v) => v.side === u.side && v.type === 'infantry' && !this._onWheels(v)).sort((a, b) => distance(a, u) - distance(b, u))[0];
    const dead = faces.includes('star') || !next; // dernière infanterie du camp : il tombe avec elle (Compendium, Actions 8)
    if (dead) this.medals[byWhom] += 1; else next.hero = true;
    this._emit({ type: 'hero', side: u.side, faces, dead, unitId: dead ? null : next.id });
  },

  // ---------------------------------------------------------------- canots
  _boatRiver(u, cell) { return !!u?.boat && !!TERRAINS[cell.terrain].fordable && !cell.obstacles.includes('bridge') && !cell.ford && !cell.impassable; },

  // ---------------------------------------------------------------- ponts à faire sauter, pont flottant
  /** Hexagones où cette carte Section peut servir à autre chose qu'à donner des ordres : { blow: [...], float: [...] }. */
  bridgeCardHexes(card, side = this.turn) {
    const out = { blow: [], float: [] }, r = this.scenario.rules ?? {};
    if (card.kind !== 'section' || !this.canPlayCard(card, side)) return out;
    const inSec = (x, y) => sectionsFor(x, y, this.homeEdge[side], this.dims).some((s) => (card.orders?.[s] ?? 0) > 0);
    if (r.blowBridges?.side === side && (this.special.blown ?? 0) < (r.blowBridges.max ?? Infinity)) out.blow = r.blowBridges.hexes.filter(([x, y]) => this.hasObstacle(x, y, 'bridge') && inSec(x, y) && (!r.blowBridges.adjacent || this.units.some((u) => u.side === side && distance(u, { x, y }) <= 1))).map(([x, y]) => ({ x, y }));
    const fb = r.floatBridge, fOk = !fb?.when || this.unitAt(...fb.when)?.side === side; // `when` : hexagone à occuper d'abord ; `sections` (vues du bas du plateau)
    if (fb?.side === side && fOk && /^Attaque \(/.test(card.name ?? '')) out.float = [...this.board.values()].filter((c) => TERRAINS[c.terrain].fordable && !c.obstacles.includes('bridge') && !c.impassable && inSec(c.x, c.y) && (!fb.sections || sectionsFor(c.x, c.y, 'bottom', this.dims).some((s) => fb.sections.includes(s)))).map((c) => ({ x: c.x, y: c.y }));
    return out;
  },
  /** Joue une carte Section sur un pont : elle le fait sauter (`blow`) ou pose un pont flottant (`float`). Aucune unité n'est activée. */
  playBridgeCard(side, cardId, kind, x, y, forcedDice) {
    this._assert(this.phase === 'play' && side === this.turn, 'Ce n\'est pas le moment de jouer une carte');
    const i = this.hands[side].findIndex((c) => c.id === cardId);
    this._assert(i >= 0 && this.bridgeCardHexes(this.hands[side][i], side)[kind]?.some((h) => h.x === x && h.y === y), 'Pont impossible avec cette carte');
    const [card] = this.hands[side].splice(i, 1);
    const cell = this.cell(x, y);
    this.playedCard = { ...card, base: card, drawTwo: false, name: kind === 'float' ? `${card.name} : pont flottant` : `${card.name} : faire sauter un pont` };
    this.rule = {}; this.orders = { left: 0, center: 0, right: 0, any: 0 };
    this.phase = 'combat';
    this._emit({ type: 'cardPlayed', side, card: this.playedCard });
    if (kind === 'float') { cell.obstacles.push('bridge'); this._emit({ type: 'obstacleAdded', obstacle: 'bridge', x, y }); return; }
    const sure = (this.scenario.rules.blowBridges.option ?? 2) === 1;
    const faces = sure ? [] : forcedDice ?? this.rollDice(2);
    const done = sure || faces.includes('star');
    if (sure) this.special.noDraw = true; // une carte de Commandement de moins jusqu'à la fin de la partie
    this._emit({ type: 'demolish', kind: 'bridge', name: 'Le pont', faces, done, x, y });
    if (!done) return;
    this.special.blown = (this.special.blown ?? 0) + 1;
    this.medals[side] += this.scenario.rules.blowBridges.medals ?? 0;
    cell.obstacles.splice(cell.obstacles.indexOf('bridge'), 1);
    this._emit({ type: 'obstacleRemoved', obstacle: 'bridge', x, y, reason: 'blown' });
    const u = this.unitAt(x, y);
    if (u && (this._blocked(cell, u) || this.scenario.rules.blowBridges.adjacent)) this._lose(u, u.figs, other(u.side));
    this._updateObjectives();
  },
};

export const installSpecialRules = (Game) => { for (const [k, f] of Object.entries(methods)) Object.defineProperty(Game.prototype, k, { value: f, writable: true, configurable: true }); };
