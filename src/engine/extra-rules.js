// Règles particulières des livrets ajoutées en v0.32.0, activées par le scénario (rules.*). Méthodes ajoutées à Game.prototype.
// Sans ces règles, rien ne change et aucun dé n'est lancé.
//
//   smoke          'allies' | 'axis'                Actions 21 : une artillerie pose 3 jetons de fumée voisins au lieu de tirer
//   radarAlert     {side, x, y}                     Actions 11 : l'ennemi annonce son Attaque aérienne un tour à l'avance
//   train          {side, line, station, cargo, gun} Troupes 5-7 : `line` = voie ferrée, de l'avant vers l'arrière
//   cardsAs        {side: {airstrike|barrage: 'recon'|'order'}}  carte jouée comme une Reconnaissance, ou pour 1 unité au choix
//   dropOnCall     {side, count, badge}             parachutages à la demande, avant de jouer sa carte (Dorogobouj)
//   closeBonus     {side, nation}                   +1 dé au corps à corps, riposte comprise (Gurkhas)
//   firmArtillery  camp                             drapeaux de son artillerie impossibles à ignorer (Galatos)
//   bridgeMajority {hexes, medals, start}           majorité de ponts contrôlés sans contestation (Yasnaya Polyana)
//   relief         [{side, id, name, hexes}]        relève des garnisons (unités `garrison`), médaille définitive (Hatten)
//   sectionClear   {side, of}                       une médaille par section vide d'ennemis (Okinawa)
//   startSandbags  {side, hexes}                    1 dé par village occupé : étoile ou soldat = sacs de sable (Hitdorf)
//   sandbagLoss    {side, x, y, hex}                sacs de sable perdus quand `side` prend l'hexagone (Platanias)
//   breakReinforce {allies: {...}, axis: {...}}     renfort au lieu des déplacements d'une carte Breakthrough (Torbung)
// scenario.paradrop : options `redirect`, `groups`, `badge` ; scenario.setup : `sandbags`, `hero`.
// Attributs d'unité : fixed (artillerie qui ne bouge jamais), garrison, medalPerHit.

import { distance, neighbors, sectionsFor } from './hex.js';
import { TERRAINS } from './data/terrains.js';
import { BADGES, DEFAULT_FIGURES } from './data/badges.js';

const other = (s) => (s === 'allies' ? 'axis' : 'allies');
const same = (a, b) => a.x === b.x && a.y === b.y;

const methods = {
  // ---------------------------------------------------------------- cartes jouées autrement
  /** Carte telle que ce camp peut la jouer (`base` = la vraie carte, qui retourne à la défausse). */
  _asFor(side, c) {
    const how = this.scenario.rules?.cardsAs?.[side]?.[c.effect];
    if (!how) return c;
    const recon = how === 'recon';
    return { ...c, base: c, effect: null, kind: 'tactic', orders: { any: 1 }, drawTwo: recon, name: `${c.name} (${recon ? 'Reconnaissance' : '1 unité'})`,
      text: recon ? 'Dans cette bataille, vous jouez cette carte comme une Reconnaissance dans la section de votre choix : activez 1 unité, puis piochez 2 cartes et gardez-en une.' : 'Dans cette bataille, vous jouez cette carte pour activer 1 unité de votre choix.' };
  },

  // ---------------------------------------------------------------- écran de fumée
  _smoky(x, y) { return !!this.special?.smoke?.some((h) => h.x === x && h.y === y); },
  canSmoke(unitId) {
    const u = this.unit(unitId);
    return !!u && this.phase === 'combat' && !this.pending && this.scenario.rules?.smoke === u.side && u.side === this.turn && u.type === 'artillery' && !this.isNaval(u) && !this._train(u) && this._mayFight(u) && !u.extraAttack && !this._adjacentEnemy(u);
  },
  /** Hexagones où poser le prochain jeton : à portée, et voisins de ceux déjà choisis. */
  smokeHexes(unitId, chosen = []) {
    if (!this.canSmoke(unitId) || chosen.length >= 3) return [];
    const u = this.unit(unitId), r = this.range(u);
    return this.hexes.filter((h) => { const d = distance(u, h); return d >= 1 && d <= r && !chosen.some((c) => same(c, h)) && !this._smoky(h.x, h.y) && (!chosen.length || chosen.some((c) => distance(c, h) === 1)); });
  },
  fireSmoke(unitId, hexes) {
    this._assert(this.canSmoke(unitId) && hexes?.length === 3, 'Choisissez 3 hexagones voisins');
    hexes.forEach((h, i) => this._assert(this.smokeHexes(unitId, hexes.slice(0, i)).some((q) => same(q, h)), 'Choisissez 3 hexagones voisins, à portée de tir'));
    const u = this.unit(unitId);
    this._uncamo(u);
    u.fought = true;
    this.special.smoke.push(...hexes.map(({ x, y }) => ({ x, y, side: u.side, turns: 0 })));
    this._emit({ type: 'smoke', unitId, hexes });
  },
  _smokeEnd(side) { // après le tour du tireur : jeton retourné ; après son deuxième tour : retiré
    if (!this.special?.smoke) return;
    for (const h of this.special.smoke) if (h.side === side) h.turns++;
    this.special.smoke = this.special.smoke.filter((h) => h.turns < 2);
  },

  // ---------------------------------------------------------------- alerte radar
  _radarOn(side) { const r = this.scenario.rules?.radarAlert; return !!r && r.side !== side && this.unitAt(r.x, r.y)?.side === r.side; },
  _announced(side) { const a = this.special?.announced; return a?.side === side && this.hands[side].some((c) => c.id === a.id) ? a.id : null; },
  /** Carte Attaque aérienne à annoncer à la fin de ce tour. */
  announceCard() {
    if (!['move', 'combat'].includes(this.phase) || this.pending || !this._radarOn(this.turn) || this._announced(this.turn)) return null;
    return this.hands[this.turn].find((c) => c.effect === 'airstrike') ?? null;
  },
  announceAir() {
    const c = this.announceCard();
    this._assert(c, 'Aucune Attaque aérienne à annoncer');
    this.special.announced = { side: this.turn, id: c.id };
    this._emit({ type: 'announceAir', side: this.turn });
  },

  // ---------------------------------------------------------------- trains
  _train(u) { return u?.badge === 'train'; },
  /** Partie du train la plus proche de `h` (la locomotive ou son wagon) ; l'unité elle-même pour les autres. */
  _near(u, h) { return u.tail && distance(u.tail, h) < distance(u, h) ? u.tail : u; },
  _initTrain() {
    const t = this.scenario.rules?.train;
    if (!t) return;
    const u = this.units.find((q) => this._train(q));
    if (!u) return;
    if (t.gun) u.gun = true;
    u.tail = this._tailOf(u);
    this.special.cargo = (t.cargo ?? []).map((c) => ({ ...c }));
  },
  _lineAt(u) { return this.scenario.rules.train.line.findIndex(([x, y]) => x === u.x && y === u.y); },
  _tailOf(u) { const h = this.scenario.rules.train.line[this._lineAt(u) + 1]; return h ? { x: h[0], y: h[1] } : null; },
  _trainFree([x, y], u) { const v = this.unitAt(x, y); const c = this.cell(x, y); return (!v || v === u) && !this._planeBars(x, y, u.side) && !c.obstacles.some((o) => o !== 'bridge' && o !== 'sandbags') && !(TERRAINS[c.terrain].impassableUnless && !c.obstacles.includes('bridge')); },
  /** Positions possibles de la locomotive : `max` hexagones dans un sens (dir = -1 : en avant). */
  _trainRun(u, dir, max) {
    const line = this.scenario.rules.train.line, i = this._lineAt(u), len = u.tail ? 1 : 0, out = [];
    for (let k = 1; k <= max; k++) {
      const j = i + dir * k, lead = line[dir < 0 ? j : j + len];
      if (!line[j] || !lead || !this._trainFree(lead, u)) break;
      out.push({ x: line[j][0], y: line[j][1], steps: k, path: Array.from({ length: k }, (_, n) => ({ x: line[i + dir * (n + 1)][0], y: line[i + dir * (n + 1)][1] })) });
      if (this.special.cargo.length && this._atStation(line[j], line[j + 1])) break; // il s'arrête en gare pour débarquer
    }
    return out;
  },
  /** La locomotive est en gare, ou le wagon dans la sienne (`tailStation`, Tikhvine). */
  _atStation(loco, tail) { const t = this.scenario.rules.train, same = (a, b) => !!a && !!b && a[0] === b[0] && a[1] === b[1]; return same(loco, t.station) || same(tail, t.tailStation); },
  _trainMoves(u) { const out = new Map(); for (const d of [-1, 1]) for (const h of this._trainRun(u, d, 3)) out.set(`${h.x},${h.y}`, h); return out; },
  /** Le wagon suit la locomotive ; en gare, les troupes transportées descendent à côté du train (hexagones au choix). */
  _trainMoved(u) {
    if (u.tail) u.tail = this._tailOf(u);
    const cargo = this.special.cargo;
    if (!cargo?.length || !this._atStation([u.x, u.y], u.tail && [u.tail.x, u.tail.y]) || this.phase !== 'move') return;
    const hexes = [u, u.tail].filter(Boolean).flatMap((h) => neighbors(h.x, h.y, this.dims));
    const list = cargo.splice(0).map((c) => ({ kind: 'cargo', side: u.side, unit: c, n: 1, hexes }));
    this.pending = { type: 'setupPlace', side: u.side, i: 0, left: 1, list, resume: { phase: 'move', pending: null } };
    this.phase = 'setupPlace';
    if (!this.setupHexes().length) this._nextSetup();
  },
  _trainHit(u) { // troisième perte : le wagon est détruit, avec son canon ou ses passagers
    if (!u.tail || u.figs > 1) return;
    delete u.tail; delete u.gun;
    this.special.cargo?.splice(1);
    this._emit({ type: 'wagonLost', unitId: u.id });
  },
  /** Unités à dessiner : le wagon est montré comme une unité à part. */
  drawnUnits() {
    const out = this.units.filter((u) => u.tail).map((u) => ({ id: `${u.id}-wagon`, of: u.id, side: u.side, type: u.type, badge: 'wagon', gun: u.gun, nation: u.nation, x: u.tail.x, y: u.tail.y, figs: 1, maxFigs: 1 }));
    return out.length ? [...this.units, ...out] : this.units;
  },

  // ---------------------------------------------------------------- parachutages
  /** Une unité tombe près de `near` ({x,y}, ou n'importe où) ; déviée sur un hexagone voisin libre si la place est prise. */
  _dropOne({ side, badge = null, figures = 4, missChance = 0.1, nation = null }, near = null) {
    let h = null;
    if (near) { // les figurines s'éparpillent autour de l'étoile : 0 à 3 hexagones, parfois hors du plateau
      const x = near.x + this.rng.int(4) - this.rng.int(4), dy = this.rng.int(3) - this.rng.int(3);
      h = this.hexes.find((q) => q.y === near.y + dy && (q.x === x || q.x === x + 1));
    } else if (this.rng.next() >= missChance) h = this.hexes[this.rng.int(this.hexes.length)];
    if (!h) return { lost: 'out' };
    const there = this.unitAt(h.x, h.y);
    if (!there && this._seaOrImpassable(h.x, h.y)) return { lost: 'water' };
    let at = h;
    if (there) {
      const free = neighbors(h.x, h.y, this.dims).filter((n) => !this.unitAt(n.x, n.y) && !this._seaOrImpassable(n.x, n.y));
      if (!free.length) return { lost: 'full' };
      at = free[this.rng.int(free.length)];
    }
    this.special.dropN = (this.special.dropN ?? 0) + 1;
    const u = { id: `${side[0]}d${this.special.dropN}`, side, type: 'infantry', badge, nation, medalValue: 1, x: at.x, y: at.y, figs: figures, maxFigs: figures, ...this._freshFlags() };
    this.units.push(u);
    if (there && there.side !== side) this._freeAttack(there, u);
    return { unit: this.units.includes(u) ? u : null, x: at.x, y: at.y };
  },
  /** Attaque gratuite de l'unité sur laquelle le parachutiste est tombé : ni prise de terrain, ni percée ; la retraite est automatique. */
  _freeAttack(e, t) {
    if (BADGES[e.badge]?.noFight) return;
    const faces = this.rollDice(this.diceCount(e, t));
    const { hits, flags } = this._resolveDice(e, t, faces);
    this._emit({ type: 'attack', attackerId: e.id, targetId: t.id, distance: 1, faces, hits, flags, from: { x: e.x, y: e.y }, to: { x: t.x, y: t.y }, attackerType: e.type });
    this._lose(t, Math.min(hits, t.figs), e.side);
    if (!flags || !this.units.includes(t)) return;
    const o = this._retreatOptions(t, flags), d = o.dests[0];
    if (d) { this._emit({ type: 'retreat', unitId: t.id, path: d.path }); t.x = d.x; t.y = d.y; }
    if (o.penalty > 0) this._lose(t, Math.min(o.penalty, t.figs), e.side);
  },
  /** Parachutage avec déviation, avant le premier tour (Easy Company, Grigorevka) : `groups` = une étoile par groupe. */
  _initDrop() {
    const p = this.scenario.paradrop;
    if (!p?.redirect || p.turn) return;
    let created = 0, lost = 0;
    const each = p.groups ? p.groups.flatMap(([x, y, n]) => Array(n).fill({ x, y })) : Array(p.count).fill(null);
    for (const g of each) { if (this._dropOne(p, g).unit) created++; else lost++; }
    this._emit({ type: 'paradrop', side: p.side, created, lost });
    this._updateObjectives();
  },
  dropsLeft(side = this.turn) { const d = this.scenario.rules?.dropOnCall; return d?.side === side && this.phase === 'play' && !this.winner ? this.special.drops ?? 0 : 0; },
  callDrop() {
    this._assert(this.dropsLeft() > 0, 'Plus de parachutage disponible');
    this.special.drops--;
    const r = this._dropOne(this.scenario.rules.dropOnCall);
    this._emit({ type: 'paradrop', side: this.turn, created: r.unit ? 1 : 0, lost: r.unit ? 0 : 1, x: r.x, y: r.y });
    this._updateObjectives();
  },

  // ---------------------------------------------------------------- objectifs
  _initExtraControl(r, add) {
    const at = ([x, y]) => ({ x, y });
    if (r.bridgeMajority) for (const side of ['allies', 'axis']) add({ id: `ponts-${side}`, name: 'Majorité des ponts', control: 'bridges', side, hexes: r.bridgeMajority.hexes.map(at), medals: r.bridgeMajority.medals ?? 1, turnStart: true, armed: r.bridgeMajority.start === side });
    for (const q of r.relief ?? []) add({ id: q.id, name: q.name, control: 'relief', side: q.side, hexes: q.hexes.map(at), turnStart: true, permanent: true });
    if (r.sectionClear) for (const s of ['left', 'center', 'right']) add({ id: `section-${s}`, name: `Section ${{ left: 'gauche', center: 'du centre', right: 'droite' }[s]} nettoyée`, control: 'clear', section: s, side: r.sectionClear.side, of: r.sectionClear.of });
  },
  _extraControlHeld(o) {
    const near = (h, side) => this.units.some((u) => u.side === side && distance(u, h) <= 1);
    if (o.control === 'bridges') return o.hexes.filter((h) => near(h, o.side) && !near(h, other(o.side))).length > o.hexes.length / 2;
    if (o.control === 'clear') return !this.units.some((u) => u.side === o.of && sectionsFor(u.x, u.y, 'bottom', this.dims).includes(o.section));
    if (o.control === 'relief') return o.hexes.some((h) => this.unitAt(h.x, h.y)?.garrison && this.units.some((u) => u.side === o.side && !u.garrison && distance(u, h) === 1));
    return false;
  },
  /** Hexagones à prendre pour ces objectifs (IA). */
  _extraGoals(side) {
    const out = [];
    for (const o of this.objectives) {
      if (o.side !== side || o.claimed) continue;
      if (o.control === 'bridges') for (const h of o.hexes) if (!this.units.some((u) => u.side === side && distance(u, h) <= 1)) out.push({ ...h, side, medals: 0.5 });
      if (o.control === 'relief') for (const h of o.hexes) if (this.unitAt(h.x, h.y)?.garrison) for (const n of neighbors(h.x, h.y, this.dims)) if (!this.unitAt(n.x, n.y) && !this._blocked(this.cell(n.x, n.y))) out.push({ ...n, side, medals: 1 });
    }
    return out;
  },
  _trackSandbagLoss() {
    const r = this.scenario.rules?.sandbagLoss;
    if (!r || this.unitAt(r.x, r.y)?.side !== r.side) return;
    const c = this.cell(...r.hex), i = c.obstacles.indexOf('sandbags');
    if (i >= 0) { c.obstacles.splice(i, 1); this._emit({ type: 'obstacleRemoved', obstacle: 'sandbags', x: c.x, y: c.y, reason: 'outflanked' }); }
  },
  _initSandbagRoll() {
    const r = this.scenario.rules?.startSandbags;
    if (!r) return;
    const held = r.hexes.filter(([x, y]) => this.unitAt(x, y)?.side === r.side), faces = this.rollDice(held.length);
    held.forEach(([x, y], i) => { if (['star', 'infantry'].includes(faces[i])) this.cell(x, y).obstacles.push('sandbags'); });
    this._emit({ type: 'sandbagRoll', side: r.side, faces });
  },

  // ---------------------------------------------------------------- renforts de Torbung
  /** Hexagones où un renfort peut arriver à la place des déplacements de la carte Breakthrough jouée. */
  breakReinforceHexes() {
    const r = this.scenario.rules?.breakReinforce?.[this.turn];
    if (!r || this.phase !== 'move' || this.pending || !(this.rule?.moves > 0) || this.rule.flagged) return [];
    const free = (h) => !this.unitAt(h.x, h.y) && !this._seaOrImpassable(h.x, h.y);
    const edges = r.anyEdge ? [0, this.rows - 1] : [this.homeEdge[this.turn] === 'bottom' ? this.rows - 1 : 0];
    const out = this.hexes.filter((h) => edges.includes(h.y) && free(h));
    if (r.airfield && !r.airfield.some(([x, y]) => this.unitAt(x, y)?.side === other(this.turn))) for (const [x, y] of r.airfield) if (free({ x, y })) out.push({ x, y });
    return out;
  },
  callBreakReinforcement(x, y, forcedDice) {
    this._assert(this.breakReinforceHexes().some((h) => h.x === x && h.y === y), 'Aucun renfort possible ici');
    const side = this.turn, faces = forcedDice ?? this.rollDice(this.rule.moves);
    this.rule.moves = 0;
    const types = [['armor', 'armor'], ['star', 'artillery'], ['infantry', 'infantry']].filter(([f]) => faces.includes(f)).map(([, t]) => t);
    this._emit({ type: 'breakReinforce', side, faces, x, y, unitTypes: types });
    if (!types.length) return;
    this.pending = { type: 'reinforceType', side, x, y, types };
    if (types.length === 1) this.chooseReinforcement(types[0]);
  },
  chooseReinforcement(type) {
    const p = this.pending;
    this._assert(p?.type === 'reinforceType' && p.types.includes(type), 'Renfort impossible');
    this.pending = null;
    const figs = DEFAULT_FIGURES[type];
    const u = { id: `${p.side[0]}t${this.turnCount}`, side: p.side, type, badge: null, nation: this.scenario.rules.breakReinforce[p.side].nation ?? null, medalValue: 1, x: p.x, y: p.y, figs, maxFigs: figs, ...this._freshFlags(), noMove: true, cannotFight: true };
    this.units.push(u);
    this._emit({ type: 'reinforcement', unitId: u.id, side: u.side, unitType: type, x: p.x, y: p.y });
    this._updateObjectives();
  },
};

export const installExtraRules = (Game) => { for (const [k, f] of Object.entries(methods)) Object.defineProperty(Game.prototype, k, { value: f, writable: true, configurable: true }); };
