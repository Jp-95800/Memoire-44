// Moteur de règles de Mémoire 44 (jeu de base).
// Aucune dépendance au rendu : tout est piloté par des appels de méthodes,
// et chaque changement produit des « événements » (this.events) que l'interface 3D
// ou l'IA pourront lire (animations, journal, etc.).

import {
  key, fromRowCol, isValid, neighbors, distance, allHexes, sectionsFor, retreatNeighbors, ROWS, boardDims,
} from './hex.js';
import { TERRAINS, OBSTACLES } from './data/terrains.js';
import { BADGES, DEFAULT_FIGURES } from './data/badges.js';
import { REINFORCEMENTS, ANY_COST, ANY_NEAR_COST } from './data/reinforcements.js';
import { hasLineOfSight } from './los.js';
import { makeRng } from './rng.js';
import { installCombatCards } from './combat-cards.js';
import { installSpecialRules } from './special-rules.js';
import { installExtraRules } from './extra-rules.js';
import { installAir } from './air.js';
import { installOverlord } from './overlord.js';
import { installMultiBoard } from './multiboard.js';
import { installCampaignRules, BOOK_ATTRS } from './campaign-rules.js';

export const FACES = ['infantry', 'infantry', 'armor', 'grenade', 'flag', 'star'];
const INFANTRY_DICE = [0, 3, 2, 1];
const ARMOR_DICE = [0, 3, 3, 3];
const ARTILLERY_DICE = [0, 3, 3, 2, 2, 1, 1];
const RANGE = { infantry: 3, armor: 3, artillery: 6 };
const other = (side) => (side === 'allies' ? 'axis' : 'allies');
const AIRSTRIKE_AS_ARTILLERY = {
  name: 'Attaque aérienne (jouée en Tir d\'artillerie)', effect: 'artillery', filter: 'artillery', fallback: true, orders: { any: 99 },
  text: 'Règle du scénario : cette carte se joue comme un Tir d\'artillerie. Activez toutes vos unités d\'artillerie : avancer jusqu\'à 3 hexagones, ou tirer deux fois de suite. Sans artillerie : 1 autre unité.',
};

const AIRSTRIKE_AS_BARRAGE = {
  name: 'Attaque aérienne (jouée en Tir de barrage)', effect: 'barrage', orders: {},
  text: 'Règle du scénario : cette carte se joue comme un Tir de barrage. Ciblez 1 unité ennemie. 4 dés, sans tenir compte du terrain. Une perte par symbole de l\'unité visée et par grenade (l\'étoile ne touche pas) ; un drapeau = retraite d\'1 hexagone (jamais ignoré).',
};

// Jetons de champ de mines (valeur = nombre de dés ; 0 = leurre). 48 jetons, comptés par l'utilisateur dans sa boîte (26/12/2026).
export const MINE_TOKENS = [16, 11, 12, 4, 5].flatMap((n, v) => Array(n).fill(v));

export class Game {
  /**
   * @param scenario objet JSON de scénario (voir scenarios/*.json)
   * @param opts { rng, deck } : deck = liste de cartes de Commandement (voir cards.js)
   */
  constructor(scenario, opts = {}) {
    this.scenario = scenario;
    this.rng = opts.rng ?? makeRng();
    this.events = [];
    this.homeEdge = scenario.homeEdge ?? { allies: 'bottom', axis: 'top' };
    this.medalsToWin = scenario.medalsToWin ?? 6;
    this.medals = { allies: 0, axis: 0 };   // médailles gagnées en éliminant des unités
    this.winner = null;
    this.modules = opts.modules ?? [];      // extensions optionnelles choisies (réservé)
    this.humanSide = opts.humanSide ?? null;

    // --- plateau --- (`rows` : 9 rangées, ou 23 pour le grand plateau)
    // `cols` : 13 hexagones de large, ou 26 pour le plateau Overlord
    this.rows = scenario.rows ?? ROWS;
    this.dims = boardDims(scenario);
    this.hexes = allHexes(this.dims);
    this.board = new Map();
    for (const h of this.hexes) this.board.set(key(h.x, h.y), { x: h.x, y: h.y, terrain: 'plain', obstacles: [] });
    for (const h of scenario.hexes ?? []) {
      const { x, y } = h.row !== undefined ? fromRowCol(h.row, h.col) : h;
      const cell = this.board.get(key(x, y));
      if (!cell) throw new Error(`Hexagone hors plateau : ${JSON.stringify(h)}`);
      if (h.terrain) {
        if (!TERRAINS[h.terrain]) throw new Error(`Terrain inconnu : ${h.terrain}`);
        cell.terrain = h.terrain;
      }
      if (h.impassable) cell.impassable = true; // colline infranchissable (St-Vith, Saverne, Montélimar)
      if (h.cliff) cell.cliff = true; // falaise : colline qu'on escalade en 2 points depuis la plage
      for (const o of h.obstacles ?? []) {
        if (!OBSTACLES[o]) throw new Error(`Obstacle inconnu : ${o}`);
        cell.obstacles.push(o);
      }
      if (h.fordFor) cell.fordFor = h.fordFor; // gué réservé à l'infanterie d'un camp (la Roer, Terrain Pack p. 23)
      if (h.ford) cell.ford = cell.fordPenalty = true; // gué (Terrain Pack p. 11) : arrêt, -1 dé pour l'unité qui y combat
      if (h.openings) cell.openings = h.openings; // oued : hexagones voisins par lesquels on y entre et on en sort
      if (h.footOnly) cell.footOnly = true; // écluse, passerelle : infanterie seulement
      if (h.railBridge) cell.railBridge = true; // pont ferroviaire (Terrain Pack) : blindés et artillerie s'y arrêtent
      if (h.rail) cell.rail = true; // gare : la voie ferrée la traverse (dessin seulement)
      if (h.runways) cell.runways = h.runways; // aérodrome : angles des pistes (dessin seulement)
      if (h.road) cell.road = true; // pont emprunté par une route : compte comme un hexagone de route (Jour J p. 3)
    }
    // Champs de mines (Terrain Pack p. 10) : un jeton tiré au hasard, face cachée, par hexagone miné
    this.mines = {};
    const minesHexes = [...this.board.values()].filter((c) => c.obstacles.includes('mines'));
    if (minesHexes.length) {
      const pool = this.rng.shuffle([...MINE_TOKENS]);
      minesHexes.forEach((c, i) => { this.mines[key(c.x, c.y)] = { v: pool[i % pool.length], shown: false }; });
    }
    this._initBarges(scenario.rules ?? {});
    // Rivières franchissables (Pacifique p. 6) : on y entre mais on s'y arrête ; prise de terrain permise
    if (scenario.rules?.fordableRivers) for (const c of this.board.values()) if (TERRAINS[c.terrain].fordable) c.ford = true;

    if (scenario.rules?.boardSplit !== undefined) for (const c of this.board.values()) if (c.x === scenario.rules.boardSplit) c.impassable = true;
    // --- unités ---
    this.units = [];
    let n = 1;
    for (const u of scenario.units ?? []) {
      const { x, y } = u.row !== undefined ? fromRowCol(u.row, u.col) : u;
      const figs = u.figs ?? BADGES[u.badge]?.figures ?? DEFAULT_FIGURES[u.type];
      this.units.push({
        id: u.id ?? `u${n++}`, side: u.side, type: u.type, badge: u.badge ?? null,
        nation: u.nation ?? null, medalValue: u.medalValue ?? (BADGES[u.badge]?.noMedal ? 0 : 1),
        x, y, figs, maxFigs: figs, ...this._freshFlags(), ...(u.camo ? { camo: true } : {}), ...(u.boat ? { boat: true } : {}), ...(u.fixed ? { fixed: true } : {}), ...(u.garrison ? { garrison: true } : {}), ...(u.medalPerHit ? { medalPerHit: u.medalPerHit } : {}),
        ...Object.fromEntries(BOOK_ATTRS.filter((k) => u[k] !== undefined).map((k) => [k, u[k]])), ...(BADGES[u.badge]?.disguise ? { disguised: true } : {}),
      });
    }
    for (const u of this.units) {
      if (this.units.some((v) => v !== u && v.x === u.x && v.y === u.y)) throw new Error(`Deux unités sur ${u.x},${u.y}`);
    }

    // --- cartes ---
    this.deck = opts.deck ? this.rng.shuffle(opts.deck) : [];
    // Règle de scénario (Front de l'Est) : l'Attaque aérienne se joue comme un Tir d'artillerie
    // Règle de scénario : cartes retirées du paquet (Vercors : Attaque aérienne et Tir de barrage)
    if (scenario.rules?.removeCards) this.deck = this.deck.filter((c) => !scenario.rules.removeCards.includes(c.effect));
    if (opts.air && !scenario.rules?.overlord) this.deck = this.deck.filter((c) => c.effect !== 'airstrike'); // règles aériennes : plus d'Attaque aérienne (New Flight Plan p. 3)
    if (scenario.rules?.airstrikeAsBarrage) this.deck = this.deck.map((c) => (c.effect === 'airstrike' ? { ...c, ...AIRSTRIKE_AS_BARRAGE } : c));
    if (scenario.rules?.airstrikeAsArtillery) this.deck = this.deck.map((c) => (c.effect === 'airstrike' ? { ...c, ...AIRSTRIKE_AS_ARTILLERY } : c));
    this.discard = [];
    this.hands = { allies: [], axis: [] };
    const handSize = scenario.handSize ?? { allies: 5, axis: 5 };
    for (const side of ['allies', 'axis']) for (let i = 0; i < handSize[side]; i++) this._draw(side);
    // --- parachutage supplémentaire (règle spéciale de scénario) : figurines lâchées au hasard ---
    if (scenario.paradrop && !scenario.paradrop.turn && !scenario.paradrop.redirect) this._paradrop(scenario.paradrop); // `turn` : à la fin de ce tour du camp (campagne)
    // cartes à piocher en fin de tour (1 par défaut) ; ex. { axis: [2, 2] } = 2 cartes aux 2 premiers tours
    this.drawPerTurn = scenario.drawPerTurn ?? {};
    this.turnsPlayed = { allies: 0, axis: 0 };

    // --- objectifs de scénario (médailles pour occupation d'un hexagone) ---
    this.objectives = (scenario.objectives ?? []).map((o, i) => {
      const { x, y } = o.row !== undefined ? fromRowCol(o.row, o.col) : o;
      return { id: o.id ?? `o${i + 1}`, name: o.name ?? 'Objectif', side: o.side, x, y, medals: o.medals ?? 1, permanent: !!o.permanent, last: !!o.last, claimed: !!o.last && this.unitAt(x, y)?.side === o.side };
    });

    // last = médaille persistante : au dernier camp qui a occupé l'hexagone (Winter Wars, scénario 10) ; un objectif par camp
    // médaille « zone » : par défaut, n'importe quel hexagone de la liste ;
    // count = nombre d'hexagones à tenir (Héraklion : 3 villes), majority = majorité absolue des hexagones (Crète),
    // most = plus d'hexagones que l'adversaire (Ponyri),
    // vacant = plus aucune unité ennemie de cette nation sur la zone (Rethymno, colline A),
    // clear = une unité du camp sur la zone et aucune ennemie (Hauteurs de Seelow),
    // hold = au camp tant qu'aucune unité ennemie n'est sur la zone, même vide (mont Pinçon),
    // turnStart = médaille gagnée seulement si la condition est remplie au début du tour du camp, perdue dès qu'elle ne l'est plus
    for (const z of scenario.zoneObjectives ?? []) {
      this.objectives.push({ id: z.id, name: z.name ?? 'Zone', side: z.side, x: z.hexes[0].x, y: z.hexes[0].y, hexes: z.hexes, medals: z.medals ?? 1,
        permanent: !!z.permanent, claimed: false, count: z.count ?? null, majority: !!z.majority, most: !!z.most, clear: !!z.clear, vacant: z.vacant ?? null, hold: !!z.hold, turnStart: !!z.turnStart, armed: !!z.armedAtStart });
    }

    this._initControl(scenario.rules ?? {});
    this._initBoardControl(); // plateaux du Jour J réunis : villages et plages de chaque carte (voir multiboard.js)
    this.marks = {};              // jetons « cible » : id de l'artillerie lourde → { x, y, unitId }
    this.reinf = null;            // jet de renforts du tour : { side, pool, flags, n }
    this.reinfDenied = null;      // camp privé de son prochain jet de renforts (supériorité aérienne)
    this.vehicleKills = { allies: 0, axis: 0 }; // camions et half-tracks détruits : 1 médaille par série de 3

    this.turn = scenario.firstPlayer ?? 'allies';
    this.phase = 'play'; // play → activate → move → combat → (retreat | takeGround) → play
    this.playedCard = null;
    this.orders = null;
    this.pending = null;
    this.rule = null;
    this.lastPlayed = { allies: null, axis: null }; // dernier ordre donné par chaque camp (pour la Contre-attaque)
    this.ambushDraw = [];   // camps qui ont joué une Embuscade : ils piocheront en premier à la fin du tour
    this.turnCount = 1;
    // Règles de commandement russe (Front de l'Est p. 3-4) : une carte préparée sous le jeton de commissaire politique.
    // Avant la partie, le camp concerné choisit cette première carte.
    this.commissar = scenario.rules?.commissar ? { side: scenario.rules.commissar, card: null } : null;
    if (this.commissar) { this.phase = 'commissar'; this.pending = { type: 'commissar', side: this.commissar.side }; }
    // Matériel au choix du joueur (American Airborne) : `equip` {side, from, badges:[…]}, une unité `from` par écusson de la liste
    // ou {side, from, choose:[…]} : un accessoire au choix pour chaque unité `from` (Funnies). Plusieurs groupes : une liste.
    this.equipQueue = [scenario.rules?.equip ?? []].flat().map((e) => ({ ...e }));
    this._nextEquip();
    this._initOverlord(); // commandant en chef et généraux (voir overlord.js)
    this._initBoards(opts.deck); // une main et un paquet par plateau (voir multiboard.js)
    this._initSpecial(); this._initTrain(); // attaque de nuit, quartier général, sabotage, cavernes… (voir special-rules.js)
    this._initCombat(this.ov || this.boards ? null : opts.combatCards ?? null); // cartes Combat (option de la partie) : 'winter', 'desert', 'jungle'
    this._initSandbagRoll(); this._initDrop();
    this._initSetup(); // campagne : renforts et obstacles à placer avant la bataille (voir special-rules.js)
    this._initAir(!!opts.air && !this.ov && !this.boards); // avions et cartes Combat aérien (option de la partie, voir air.js)
  }

  /** Prochain groupe de matériel à attribuer avant la partie, ou début de la partie. */
  _nextEquip() {
    const e = this.equipQueue.shift();
    if (!e) { if (this.phase === 'equip') { this.pending = null; this.phase = 'play'; } return; }
    const n = this.units.filter((u) => u.side === e.side && u.badge === e.from).length;
    this.phase = 'equip';
    this.pending = { type: 'equip', side: e.side, from: e.from, left: e.choose ? Array(n).fill(null) : [...e.badges], choose: e.choose ?? null };
    if (!this.pending.left.length) this._nextEquip();
  }

  // ---------------------------------------------------------------- barges de débarquement et destroyers (Jour J)
  /**
   * Règle `barges` {side, hexes:[[x,y]]} : hexagones marqués d'une icône ; au départ, une barge sur chacun, sous l'unité qui s'y trouve.
   * Une barge n'est pas une unité : elle porte jusqu'à 2 hexagones en mer, s'arrête à la côte où l'unité débarque, puis revient sur une icône.
   */
  _initBarges(r) {
    this.bargeIcons = (r.barges?.hexes ?? []).map(([x, y]) => ({ x, y }));
    this.barges = this.bargeIcons.map((h, i) => ({ id: `b${i + 1}`, ...h })); // x = null : barge vide qui attend une icône libre
    this.exitsUsed = [];     // sorties à usage unique déjà empruntées
    this.decoyFound = false;  // leurre révélé (rules.decoyMedal)
    this.bridgeBuilt = false; // médaille du premier pont construit (rules.bridgeMedal)
  }
  bargeAt(x, y) { return this.barges.find((b) => b.x === x && b.y === y); }
  isAboard(u) { return !!u && !!this.bargeAt(u.x, u.y); }
  isNaval(u) { return !!BADGES[u?.badge]?.naval; }
  /** Barges déchargées : chacune revient sur l'icône libre la plus proche de l'endroit où elle a débarqué son unité. */
  _returnBarges() {
    for (const b of this.barges) {
      if (b.x !== null) continue;
      const free = this.bargeIcons.filter((h) => !this.unitAt(h.x, h.y) && !this.bargeAt(h.x, h.y));
      if (!free.length) continue;
      const h = free.reduce((m, q) => (distance(q, b.from) < distance(m, b.from) ? q : m));
      b.x = h.x; b.y = h.y; delete b.from;
      this._emit({ type: 'bargeReturn', id: b.id, x: b.x, y: b.y });
    }
  }
  /** Déplacement d'une barge : 1 ou 2 hexagones d'océan ; elle s'arrête en touchant la côte, jamais sur un obstacle antichar. */
  _bargeStepOk(cell) {
    const T = TERRAINS[cell.terrain];
    if (this.bargeAt(cell.x, cell.y) || this._blocked(cell)) return false;
    return !!T.isSea || ((!!T.isBeach || !!T.noBridgeAccess) && !cell.obstacles.some((o) => OBSTACLES[o].infantryOnly));
  }
  /** Destroyer : océan seulement, jamais à côté de la côte. */
  _navalStepOk(cell, u = null) {
    const only = this.scenario.rules?.navalHexes; // navire enfermé dans un port
    if (this.isCraft(u)) return !!TERRAINS[cell.terrain].isSea; // embarcation : elle approche jusqu'à la plage
    if (only) return only.some(([x, y]) => x === cell.x && y === cell.y);
    return !!TERRAINS[cell.terrain].isSea && !this.bargeAt(cell.x, cell.y)
      && neighbors(cell.x, cell.y, this.dims).every((n) => { const c = this.cell(n.x, n.y); return !c || !!TERRAINS[c.terrain].isSea; });
  }

  /**
   * Parachutage : chaque figurine tombe sur un hexagone tiré au hasard (ou hors du plateau).
   * Hexagone libre → l'unité est créée (complétée à `figures` figurines) ; sinon la figurine est perdue.
   */
  _paradrop({ side, count, figures = 4, missChance = 0.1, badge = null, section = null }) {
    const hexes = section ? this.hexes.filter((h) => sectionsFor(h.x, h.y, 'bottom', this.dims).includes(section)) : this.hexes; // `section` : lâchés au-dessus de cette section
    let created = 0, lost = 0;
    for (let i = 0; i < count; i++) {
      const h = this.rng.next() < missChance ? null : hexes[this.rng.int(hexes.length)];
      if (!h || this.unitAt(h.x, h.y) || this._seaOrImpassable(h.x, h.y)) { lost++; continue; }
      created++;
      this.units.push({
        id: `${side[0]}p${created}`, side, type: 'infantry', badge, x: h.x, y: h.y,
        figs: figures, maxFigs: figures, ...this._freshFlags(),
      });
    }
    this._emit({ type: 'paradrop', side, created, lost });
  }

  _seaOrImpassable(x, y) {
    const c = this.cell(x, y);
    const T = TERRAINS[c.terrain];
    return !!T.isSea || this._blocked(c);
  }

  // ---------------------------------------------------------------- sauvegarde
  /** État complet de la partie en cours, sous forme d'objet JSON (à stocker, puis à rendre à restore()). */
  serialize() {
    if (this.mb) this._mbSave();
    const obstacles = {};
    for (const [k, c] of this.board) if (c.obstacles.length) obstacles[k] = [...c.obstacles];
    return JSON.parse(JSON.stringify({
      v: 1, obstacles, units: this.units, deck: this.deck, discard: this.discard, hands: this.hands,
      medals: this.medals, winner: this.winner, turn: this.turn, turnCount: this.turnCount,
      turnsPlayed: this.turnsPlayed, phase: this.phase, pending: this.pending, orders: this.orders,
      rule: this.rule, playedCard: this.playedCard, lastPlayed: this.lastPlayed, ambushDraw: this.ambushDraw,
      strikeQueue: this.strikeQueue ?? [], commissar: this.commissar, mines: this.mines,
      villages: this.villages, barges: this.barges, exitsUsed: this.exitsUsed, bridgeBuilt: this.bridgeBuilt, decoyFound: this.decoyFound, equipQueue: this.equipQueue, marks: this.marks, reinf: this.reinf, reinfDenied: this.reinfDenied, vehicleKills: this.vehicleKills, combat: this.combat, special: this.special, air: this.air, ov: this.ov, mb: this.mb,
      claimed: this.objectives.map((o) => o.claimed), armed: this.objectives.map((o) => !!o.armed), rng: this.rng.state,
    }));
  }

  /** Recharge un état produit par serialize() sur une partie fraîchement créée avec le même scénario. */
  restore(st) {
    if (st?.v !== 1) throw new Error('Sauvegarde incompatible');
    st = JSON.parse(JSON.stringify(st)); // copie : l'état fourni reste intact
    for (const c of this.board.values()) c.obstacles = st.obstacles[key(c.x, c.y)] ? [...st.obstacles[key(c.x, c.y)]] : [];
    for (const f of ['units', 'deck', 'discard', 'hands', 'medals', 'winner', 'turn', 'turnCount', 'turnsPlayed',
      'phase', 'pending', 'orders', 'rule', 'playedCard', 'strikeQueue']) this[f] = st[f] ?? null;
    this.lastPlayed = st.lastPlayed ?? { allies: null, axis: null };
    this.ambushDraw = st.ambushDraw ?? [];
    if (st.commissar !== undefined) this.commissar = st.commissar;
    if (st.mines) this.mines = st.mines;
    if (st.villages) this.villages = st.villages;
    if (st.barges) this.barges = st.barges;
    this.exitsUsed = st.exitsUsed ?? []; this.bridgeBuilt = !!st.bridgeBuilt; this.decoyFound = !!st.decoyFound; this.equipQueue = st.equipQueue ?? [];
    this.marks = st.marks ?? {}; this.reinf = st.reinf ?? null; this.reinfDenied = st.reinfDenied ?? null;
    this.vehicleKills = st.vehicleKills ?? { allies: 0, axis: 0 };
    this.combat = st.combat ?? null;
    this.air = st.air ?? null;
    if (st.ov) { this.ov = st.ov; if (this.ov.reinfs) this.reinf = this.ov.reinfs[this.ov.ri]; }
    if (st.mb) { this.mb = st.mb; this._mbLoad(this.mb.i); }
    this._restoreSpecial(st);
    // sauvegardes d'avant la v0.10 : l'ancienne Contre-attaque « en réaction » n'existe plus
    if (this.phase === 'counterOffer') { this.phase = 'activate'; this.pending = null; }
    for (const c of [...(this.hands?.allies ?? []), ...(this.hands?.axis ?? []), ...(this.deck ?? []), ...(this.discard ?? [])]) {
      if (c.reaction === 'counter') delete c.reaction;
    }
    this.objectives.forEach((o, i) => { o.claimed = !!st.claimed?.[i]; if (st.armed) o.armed = st.armed[i]; });
    this.rng.state = st.rng;
    this.events = [];
  }

  /** Copie indépendante de la partie (dés différents) : sert à l'IA pour essayer des coups sans rien changer. */
  clone() {
    const g = new Game(this.scenario, { rng: makeRng((Math.random() * 4294967296) >>> 0), modules: this.modules });
    const rng = g.rng.state;
    g.restore(this.serialize());
    g.rng.state = rng;
    g.quiet = true; // l'IA n'essaie pas les réactions : elle n'a pas à connaître les cartes Combat adverses
    return g;
  }

  /** Camp qui doit prendre la décision en cours (retraite : le propriétaire de l'unité qui recule). */
  actor() {
    const p = this.pending;
    if (['ambushOffer', 'airOffer', 'combatOffer', 'combatPlace', 'drawChoice', 'commissar', 'reinforce', 'equip', 'setupPlace'].includes(this.phase)) return p.side;
    if (this.phase === 'retreat') return this.unit(p.targetId)?.side ?? this.turn;
    return this.turn;
  }

  // ---------------------------------------------------------------- médailles
  /** Objectifs actuellement valides pour un camp. */
  objectivesHeld(side) {
    return this.objectives.filter((o) => o.side === side && (o.claimed || this.air?.bombed[o.id] || ((!o.turnStart || o.armed) && this._objOccupied(o, side))));
  }
  /** Total de médailles d'un camp : éliminations + objectifs tenus. */
  medalCount(side) {
    return this.medals[side] + this.objectivesHeld(side).reduce((n, o) => n + o.medals, 0);
  }
  _objOccupied(o, side) {
    if (o.control) return this._controlHeld(o);
    const hexes = o.hexes ?? [o];
    if (o.vacant) return !hexes.some((h) => { const u = this.unitAt(h.x, h.y); return !!u && u.side !== side && u.nation === o.vacant; });
    if (o.hold) return !hexes.some((h) => { const u = this.unitAt(h.x, h.y); return !!u && u.side !== side; });
    const need = o.majority ? Math.floor(hexes.length / 2) + 1 : (o.count ?? 1);
    const held = (s) => hexes.filter((h) => this.unitAt(h.x, h.y)?.side === s).length;
    if (o.clear && held(side === 'allies' ? 'axis' : 'allies')) return false;
    return o.most ? held(side) > held(side === 'allies' ? 'axis' : 'allies') : held(side) >= need;
  }
  _updateObjectives() {
    this._trackSandbagLoss();
    if (this.air) this._airObjectives();
    for (const o of this.objectives) {
      if (o.last) { const u = this.unitAt(o.x, o.y); if (u) o.claimed = u.side === o.side; }
      if (o.turnStart && !this._objOccupied(o, o.side)) o.armed = false; // condition perdue : la médaille l'est aussi
      if (o.permanent && !o.claimed && (!o.turnStart || o.armed) && this._objOccupied(o, o.side)) o.claimed = true;
    }
    this._checkVictory();
  }

  _freshFlags() {
    return {
      activated: false, moved: 0, cannotFight: false, fought: false,
      extraAttack: false, inBarbed: false, barbedRemoved: false,
      bonusDice: 0, bonusClose: 0, noMove: false, assault: false, firefight: false, artyCard: false, shotTwice: false,
      infiltrator: false, stage: 0, banzai: false, furiaUsed: false, deployed: false, moveOnly: false, bridgeStep: null,
      // cartes Combat (voir combat-cards.js)
      carded: false, extraMove: 0, raid: 0, allow: 0, noGround: false, heart: false, bonusRanged: 0, ignoreFlags: false, plainIn: null, fightIn: null,
    };
  }

  // ---------------------------------------------------------------- accès
  cell(x, y) { return this.board.get(key(x, y)); }
  unitAt(x, y) { return this.units.find((u) => (u.x === x && u.y === y) || (u.tail && u.tail.x === x && u.tail.y === y)); } // tail : wagon d'un train
  unit(id) { return this.units.find((u) => u.id === id); }
  terrainOf(x, y) { return TERRAINS[this.cell(x, y).terrain]; }
  hasObstacle(x, y, name) { return this.cell(x, y).obstacles.includes(name); }
  /** Règle de scénario « seul le joueur X peut occuper les bunkers » : cet hexagone est-il interdit à l'unité ? */
  /** Bunker ou casemate (Pacifique p. 9 : mêmes effets qu'un bunker, utilisable par les deux camps). */
  _inBunker(u) { return this.hasObstacle(u.x, u.y, 'bunker') || this.hasObstacle(u.x, u.y, 'casemate'); }

  /** Infanterie japonaise (règle de scénario « japanese » : camp concerné ; `japaneseNation` la limite à une nation), Pacifique p. 7. */
  _isJapInf(u) { const r = this.scenario.rules; return u.type === 'infantry' && !BADGES[u.badge]?.sniper && r?.japanese === u.side && (!r.japaneseNation || u.nation === r.japaneseNation); }

  /** Drapeaux ignorés par l'unité attaquée : obstacle protecteur (1) + Yamato Damashi de l'infanterie japonaise (+1). */
  _ignoredFlags(u, noCover = false) {
    if (u.ignoreFlags) return 99; // Baroud d'honneur
    const c = this.cell(u.x, u.y);
    if (!noCover && (TERRAINS[c.terrain].ignoreAllFlags || (TERRAINS[c.terrain].cave && this._isJapInf(u)))) return 99; // forteresse ; Japonais dans une caverne
    let n = !noCover && !BADGES[u.badge]?.noCover && (TERRAINS[c.terrain].ignoreFirstFlag || (TERRAINS[c.terrain].ignoreFlagInf && u.type === 'infantry') || c.obstacles.some((o) => OBSTACLES[o].ignoreFirstFlag)) ? 1 : 0;
    if (this._isJapInf(u)) n += 1;
    if (this._train(u)) n += 1;
    if (u.hero) n += 1; // commandant héroïque
    if (this.isNaval(u)) n += 1; // destroyer : premier drapeau ignoré
    if (u.ignoreFlag) n += 1; // équipage hors pair (Wittmann)
    if (u.type === 'artillery' && this._isItalian(u)) n += 1; // Bravoure des artilleurs (Méditerranée p. 7)
    return n;
  }

  /** Armée royale italienne (Méditerranée p. 7) : unités marquées « nation: it » du camp désigné. */
  _isItalian(u) { return !!u && this.scenario.rules?.italianArmy === u.side && u.nation === 'it'; }

  /** Champ de mines : l'ennemi du poseur révèle le jeton et lance autant de dés (symbole de l'unité ou grenade = perte). */
  _mineCheck(u) {
    if (!this.units.includes(u) || this.winner) return;
    const cell = this.cell(u.x, u.y);
    const m = this.mines[key(u.x, u.y)];
    if (!cell.obstacles.includes('mines') || !m || u.side === this.scenario.rules?.mines) return;
    const hidden = !m.shown;
    m.shown = true;
    if (this.combat?.demine && u.type === 'infantry' && u.side === this.turn && u.activated && !u.fought && !u.cannotFight && this.canFightAfterMove(u, u.moved)) {
      this._removeMines(u); u.cannotFight = true; // carte Combat « Déminage » : au lieu de combattre
      return;
    }
    if (BADGES[u.badge]?.clearsMines) { // Génie : déminer au lieu de combattre (leurre compris)
      cell.obstacles.splice(cell.obstacles.indexOf('mines'), 1);
      delete this.mines[key(u.x, u.y)];
      if (BADGES[u.badge].clearsMines !== 'free') u.cannotFight = true; // soc démineur : l'unité peut encore combattre
      this._emit({ type: 'obstacleRemoved', obstacle: 'mines', x: u.x, y: u.y, reason: 'engineer' });
      return;
    }
    if (this.quiet && hidden) { m.shown = false; return; } // essai de l'IA : elle ne connaît pas la valeur d'un jeton caché
    if (m.v === 0) { // leurre : retiré
      cell.obstacles.splice(cell.obstacles.indexOf('mines'), 1);
      delete this.mines[key(u.x, u.y)];
      this._emit({ type: 'mine', unitId: u.id, x: u.x, y: u.y, value: 0, faces: [], hits: 0 });
      this._emit({ type: 'obstacleRemoved', obstacle: 'mines', x: u.x, y: u.y, reason: 'decoy' });
      // Le Chaudron (Méditerranée p. 25) : le premier leurre révélé ouvre une voie de ravitaillement, médaille définitive
      const d = this.scenario.rules?.decoyMedal;
      if (d && d.side === u.side && !this.decoyFound) {
        this.decoyFound = true;
        this.medals[u.side] += d.medals ?? 1;
        this._emit({ type: 'bridgeMedal', decoy: true, side: u.side, medals: d.medals ?? 1, x: u.x, y: u.y });
        this._checkVictory();
      }
      return;
    }
    const faces = this.rollDice(m.v);
    const { hits } = this._resolveDice(null, u, faces, 'mine');
    this._emit({ type: 'mine', unitId: u.id, x: u.x, y: u.y, value: m.v, faces, hits });
    this._lose(u, Math.min(hits, u.figs), other(u.side));
  }

  _bunkerForbidden(cell, u) {
    const only = this.scenario.rules?.bunkerSide;
    return !!only && u.side !== only && cell.obstacles.includes('bunker');
  }
  _emit(e) { this.events.push(e); }
  drainEvents() { const e = this.events; this.events = []; return e; }

  // ---------------------------------------------------------------- cartes
  /** Règle « pas de remélange » (Vassieux) : pioche vide = fin de partie. */
  _deckOut() {
    if (this.winner) return;
    this.winner = this.scenario.rules?.deckEmptyWinner ?? 'axis';
    this.phase = 'over';
    this._emit({ type: 'victory', side: this.winner, reason: 'deckEmpty' });
  }
  _draw(side) {
    const c = this._take(side);
    if (c) this.hands[side].push(c);
    return c;
  }

  /**
   * Étape 1 du tour : jouer une carte de Commandement (voir cards.js).
   * Selon la carte, on passe à l'activation des unités ('activate') ou à une phase spéciale
   * ('strike' : Attaque aérienne / Tir de barrage, 'medics', 'sectionChoice').
   * La Contre-attaque se joue comme les autres cartes, pendant son tour : elle copie le dernier ordre adverse.
   */
  /** Règle de scénario (Lüttich) : tant qu'une unité du camp tient l'hexagone, Reconnaissance = Attaque aérienne. */
  canReconAirstrike(side, card) {
    if (this.special?.visibility || this.air) return false; // la nuit, ou avec les règles aériennes, pas d'attaque aérienne
    if (card?.base) return false; // Attaque aérienne jouée en Reconnaissance (rules.cardsAs)
    if (this.scenario.rules?.blitz && side === 'axis' && card?.drawTwo) return true; // règles de Blitz (Actions 15)
    if (this.scenario.rules?.airRaids === side && card?.drawTwo) return true; // raids aériens (Actions 3)
    const r = this.scenario.rules?.reconAirstrike;
    return !!r && r.side === side && !!card?.drawTwo && this.unitAt(r.x, r.y)?.side === side;
  }
  /** Soutien d'artillerie hors-carte (Actions 35) : une Reconnaissance 1 se joue comme un Tir de barrage, où l'étoile touche. */
  canReconBarrage(side, card) { return (!this.special?.visibility && this._boardRule('offMapArtillery') === side && !!card?.drawTwo) || (!!card?.drawTwo && [side, 'both'].includes(this.scenario.rules?.reconBarrage)); }
  playCard(side, cardId, opts = {}) {
    this._assert(this.phase === 'play' && side === this.turn, 'Ce n\'est pas le moment de jouer une carte');
    this._assert(!this.ov, 'Overlord : donnez vos cartes aux généraux');
    if (opts.commissar) return this._playCommissar(side, cardId);
    const i = this.hands[side].findIndex((c) => c.id === cardId);
    this._assert(i >= 0, 'Carte absente de la main');
    this._assert(!this.hands[side][i].reaction, 'Cette carte se joue en réaction à l\'adversaire, pas pendant votre tour');
    this._assert(this.hands[side][i].effect !== 'counter' || this.lastPlayed[other(side)],
      'Contre-attaque : votre adversaire n\'a encore donné aucun ordre à copier');
    this._assert(this.canPlayCard(this.hands[side][i], side),
      'Commissaire politique : jouez la carte préparée (seules Reconnaissance et Contre-attaque peuvent la remplacer)');
    let [card] = this.hands[side].splice(i, 1);
    return this._play(side, card, opts);
  }

  // ---------------------------------------------------------------- commissaire politique
  /** Carte préparée sous le jeton de commissaire politique (null si la règle ne concerne pas ce camp). */
  commissarCard(side = this.turn) {
    return this.commissar?.side === side ? this.commissar.card : null;
  }
  /** La carte préparée peut-elle être jouée maintenant ? (Contre-attaque : il faut un ordre à copier) */
  canPlayCommissar(side = this.turn) {
    const c = this.commissarCard(side);
    return !!c && (c.effect !== 'counter' || !!this.lastPlayed[other(side)]);
  }
  /** Avant la partie : première carte placée sous le jeton. */
  placeCommissar(cardId) {
    const p = this.pending;
    this._assert(p?.type === 'commissar', 'Pas de carte à placer sous le commissaire');
    this.commissar.card = this._takeForCommissar(p.side, cardId);
    this.pending = null;
    this.phase = 'play';
    this._emit({ type: 'commissar', side: p.side, initial: true });
  }
  /** Avant la partie : le joueur donne le premier matériel de la liste à une de ses unités. */
  canEquip(u) { const p = this.pending; return p?.type === 'equip' && !!u && u.side === p.side && u.badge === p.from; }
  equipUnit(unitId, badge = null) {
    const u = this.unit(unitId), p = this.pending;
    this._assert(this.canEquip(u), 'Cette unité ne peut pas recevoir ce matériel');
    this._assert(!p.choose || p.choose.includes(badge), 'Choisissez un accessoire de la liste');
    const next = p.left.shift();
    u.badge = p.choose ? badge : next;
    this._emit({ type: 'equipped', side: u.side, unitId: u.id, badge: u.badge });
    if (!p.left.length) this._nextEquip();
  }
  _takeForCommissar(side, cardId) {
    const i = this.hands[side].findIndex((c) => c.id === cardId);
    this._assert(i >= 0, 'Carte absente de la main');
    this._assert(!this.hands[side][i].reaction, 'L\'Embuscade reste dans votre main (elle se joue en réaction)');
    return this.hands[side].splice(i, 1)[0];
  }
  /**
   * Tour du camp « commissaire » : la carte `cardId` de la main part sous le jeton,
   * et la carte préparée au tour précédent est jouée.
   */
  _playCommissar(side, cardId) {
    this._assert(this.commissarCard(side), 'Aucune carte sous le commissaire politique');
    this._assert(this.canPlayCommissar(side), 'Contre-attaque préparée : votre adversaire n\'a encore donné aucun ordre à copier');
    const card = this.commissar.card;
    if (cardId) this.commissar.card = this._takeForCommissar(side, cardId);
    else {
      this._assert(!this.hands[side].some((c) => !c.reaction), 'Choisissez la carte à placer sous le commissaire');
      this.commissar.card = null;
    }
    this._emit({ type: 'commissar', side });
    return this._play(side, card, {});
  }

  _play(side, card, opts) {
    if (this.special?.announced?.id === card.id) this.special.announced = null;
    const recon = !!card.drawTwo;
    card = this._nightCard(card);
    const base = card.base ?? card;
    if (opts.asBarrage) {
      this._assert(this.canReconBarrage(side, card), 'Cette carte ne peut pas être jouée en Tir de barrage');
      card = { ...card, base, effect: 'barrage', kind: 'tactic', orders: {}, moves: 0, drawTwo: false, starHits: !this.scenario.rules.reconBarrage, name: this.scenario.rules.reconBarrage ? 'Reconnaissance (Tir de barrage)' : 'Reconnaissance (soutien d\'artillerie hors-carte)' };
    }
    if (opts.asAirstrike) {
      this._assert(this.canReconAirstrike(side, card), 'Cette carte ne peut pas être jouée en Attaque aérienne');
      // Blitz : la cible doit toucher la section de la carte, 1 dé par hexagone (attaque aérienne de l'Axe)
      const raid = this.scenario.rules?.airRaids === side; // raid aérien d'un camp : dés ordinaires de sa carte Attaque aérienne
      const blitz = this.scenario.rules?.blitz || raid ? { airSection: Object.keys(card.orders ?? {}).find((k) => card.orders[k] > 0), ...(raid ? {} : { airDice: 1 }) } : {};
      card = { ...card, base, ...blitz, effect: 'airstrike', kind: 'tactic', orders: {}, moves: 0, drawTwo: false, name: 'Reconnaissance (Attaque aérienne)' };
    }
    let preset = {};
    if (card.effect === 'counter') ({ card, preset } = this._counterCopy(card, side));
    this.playedCard = card;
    this._emit({ type: 'cardPlayed', side, card });
    this._setupCard(card, side, preset);
    // Supériorité aérienne au Jour J : après une Attaque aérienne, l'adversaire n'a pas de jet de renforts à son tour suivant
    if (card.effect === 'airstrike' && this.scenario.rules?.airSuperiority === side && this._hasReinforcements()) this.reinfDenied = other(side);
    this._damRoll(); // sabotage d'un barrage : après avoir montré la carte, avant d'activer
    if (this.winner) return card;
    this._rollReinforcements(side, recon);
    if (card.effect === 'heroic') this._heroicCombat();
    this._offerCombat('oppCommand', other(side));
    return card;
  }

  /**
   * Contre-attaque : copie l'ordre que l'adversaire vient de donner.
   * Carte Section : flancs gauche et droit inversés (ce sont les mêmes zones du plateau, vues de l'autre camp).
   * Assaut d'infanterie : même section du plateau que celle de l'adversaire.
   */
  _counterCopy(counterCard, side) {
    const src = this.lastPlayed[other(side)];
    const o = src.card.orders ?? {};
    const copy = { ...src.card, id: counterCard.id, counterCard, name: `Contre-attaque : ${src.card.name}` };
    if (src.card.effect !== 'infantryAssault') copy.orders = { ...o, left: o.right ?? 0, right: o.left ?? 0 };
    const flip = { left: 'right', right: 'left', center: 'center' };
    return { card: copy, preset: src.chosenSection ? { chosenSection: flip[src.chosenSection] } : {} };
  }

  /** La carte peut-elle être jouée maintenant ? (réaction : jamais ; Contre-attaque : s'il y a un ordre à copier) */
  canPlayCard(card, side = this.turn) {
    if (card.reaction) return false;
    const said = this._announced(side); // alerte radar : la carte annoncée doit être jouée, et elle seule
    if (said) return card.id === said;
    if (card.effect === 'airstrike' && this._radarOn(side)) return false;
    // commissaire politique : seules Reconnaissance et Contre-attaque remplacent la carte préparée
    if (this.commissarCard(side) && !card.drawTwo && card.effect !== 'counter') return false;
    if (card.effect === 'counter') return !!this.lastPlayed[other(side)];
    return true;
  }

  /** Main sans aucune carte jouable (seulement des cartes de réaction) : on passe son tour en piochant une carte. */
  canPlayAny(side = this.turn) {
    if (this.ov) return this.ovCanGive(side);
    if (this.canPlayCommissar(side)) return true;
    return this.hands[side].some((c) => this.canPlayCard(c, side));
  }
  passTurn() {
    if (this.ov) { this.giveOrders([]); return; }
    this._assert(this.phase === 'play' && !this.canPlayAny(), 'Vous avez une carte jouable');
    if (this.mb) { this._mbPass(); return; }
    const side = this.turn;
    this.turnsPlayed[side]++;
    this.lastPlayed[side] = null; // aucun ordre donné : rien à contre-attaquer
    this._draw(side);
    this._finishTurn(side);
  }

  /** Prépare les ordres / la phase suivante pour la carte jouée. Retourne false si une phase spéciale a démarré. */
  _setupCard(card, side, preset = {}) {
    // `moves` : ordres de déplacement des cartes Breakthrough (unités non activées, sans combattre ; voir flagMove)
    this.rule = { filter: card.filter ?? null, sameSection: !!card.sameSection, moves: card.moves ?? 0 };
    this.orders = { left: 0, center: 0, right: 0, any: 0, ...(card.orders ?? {}) };
    this.phase = 'activate';
    // Gung-Ho ! (US Marines, Pacifique p. 7) : carte Section → 1 unité de plus dans une des sections de la carte ;
    // carte Tactique qui active 4 unités → 5.
    if (this.scenario.rules?.gungHo === side) {
      if (card.kind === 'section') {
        const secs = ['left', 'center', 'right'].filter((s) => this.orders[s] > 0);
        if (secs.length) { this.orders.bonus = 1; this.rule.bonusSecs = secs; }
      } else if (this.orders.any === 4) this.orders.any = 5;
    }
    // Voiture de commandement : +1 unité dans la section de la carte où elle se trouve
    if (card.kind === 'section') {
      const secs = ['left', 'center', 'right'].filter((s) => this.orders[s] > 0 && this.units.some((u) => u.side === side && BADGES[u.badge]?.command && this.secsOf(u, side).includes(s)));
      if (secs.length) { this.orders.bonus = (this.orders.bonus ?? 0) + 1; this.rule.bonusSecs = [...new Set([...(this.rule.bonusSecs ?? []), ...secs])]; }
    }
    switch (card.effect) {
      case 'airstrike':
      case 'barrage':
        if (!this.strikeCandidates().length) { this._toCombat(); return false; } // toutes les unités ennemies sont camouflées
        this.phase = 'strike';
        this.pending = { type: 'strike', kind: card.effect, max: card.effect === 'airstrike' ? 4 : 1, section: card.airSection ?? null, perHex: card.airDice ?? null, both: !!card.bothSides, star: !!card.starHits };
        return false;
      case 'medics':
        if (card.multi) { // Breakthrough : 4 dés lancés d'abord, puis répartis entre les unités blessées
          const faces = this.rollDice(card.multi);
          const n = (f) => faces.filter((x) => x === f).length;
          this.phase = 'medics';
          this.pending = { type: 'medics', multi: true, faces, pool: { infantry: n('infantry'), armor: n('armor'), star: n('star') }, healed: [] };
          this._emit({ type: 'medicsRoll', side, faces });
          return false;
        }
        this.phase = 'medics';
        this.pending = { type: 'medics', diceCount: this.hands[side].length + 1 };
        return false;
      case 'heroic': {
        const n = this.hands[side].length + 1;
        const faces = this.rollDice(n);
        const byType = { infantry: 0, armor: 0, artillery: 0 };
        let star = 0;
        for (const f of faces) {
          if (f === 'infantry') byType.infantry++;
          else if (f === 'armor') byType.armor++;
          else if (f === 'grenade') byType.artillery++;
          else if (f === 'star') star++;
        }
        this.rule.byType = byType; this.rule.star = star;
        this.orders = { left: 0, center: 0, right: 0, any: 0 };
        this._emit({ type: 'heroicRoll', faces, byType, star });
        break;
      }
      default:
        break;
    }
    if (this.rule.filter) {
      const mine = this.units.filter((u) => u.side === side);
      if (!mine.some((u) => this._passes(u, this.rule.filter))) {
        if (card.fallback) { this.rule.filter = null; this.rule.sameSection = false; this.orders = { left: 0, center: 0, right: 0, any: 1 }; this.rule.fellBack = true; }
      }
    }
    if (card.effect === 'infantryAssault' && this.rule.sameSection) {
      if (preset.chosenSection) this.rule.chosenSection = preset.chosenSection;
      else { // le joueur annonce la section avant la contre-attaque éventuelle
        this.phase = 'sectionChoice';
        this.pending = { type: 'sectionChoice' };
        return false;
      }
    }
    return true;
  }

  _adjacentEnemy(u) {
    return this.units.some((e) => e.side !== u.side && (distance(u, e) === 1 || distance(this._near(u, e), this._near(e, u)) === 1)) || this._planeNear(u);
  }

  _passes(u, filter) {
    switch (filter) {
      case null: case undefined: return true;
      case 'contact': return !BADGES[u.badge]?.noFight && (u.type === 'infantry' || u.type === 'armor') && this._adjacentEnemy(u);
      case 'free': return !BADGES[u.badge]?.noFight && !this._adjacentEnemy(u);
      case 'infArt': return !this.isNaval(u) && !this._train(u) && (u.type === 'infantry' || u.type === 'artillery');
      default: return u.type === filter && !this.isNaval(u) && !this._train(u); // un destroyer n'est pas activé par « Tir d'artillerie »
    }
  }

  /** Assaut d'infanterie : annonce de la section concernée (gauche, centre ou droite de votre camp). */
  chooseSection(section) {
    this._assert(this.pending?.type === 'sectionChoice' && ['left', 'center', 'right'].includes(section), 'Choix de section impossible');
    this.pending = null;
    this.rule.chosenSection = section;
    this.phase = 'activate';
  }

  /** Vérifie qu'un ensemble d'unités peut être activé avec les ordres de la carte. */
  canActivate(unitIds) {
    const ids = [...new Set(unitIds)];
    const units = ids.map((id) => this.unit(id));
    if (units.some((u) => !u || u.side !== this.turn || (this.phase === 'activate' && u.activated && u.carded))) return false; // déjà active : renfort d'une carte Combat
    if (this.mb && this.phase === 'activate' && units.some((u) => u.activated || !this.mbMine(u))) return false; // plateaux réunis : chacun commande les unités de sa carte
    if (units.some((u) => u.waitKills > this._kills(u.side))) return false; // en réserve : n ennemis à éliminer d'abord
    if (this.scenario.rules?.orderNation === this.turn && new Set(units.map((u) => u.nation).filter(Boolean)).size > 1) return false; // une seule nation par tour
    const rule = this.rule ?? {};
    if (rule.filter && !units.every((u) => this._passes(u, rule.filter))) return false;
    if (['consolidate', 'infiltration'].includes(this.playedCard?.effect) && units.some((u) => this._onWheels(u) || this.isNaval(u))) return false;
    if (rule.only && !units.every((u) => rule.only.includes(u.id))) return false;
    if (rule.general && !units.every((u) => this.ovCommands(rule.general, u) && !u.activated && !(u.cannotFight && this.phase === 'activate'))) return false;
    if (rule.sameHalf || rule.perHalf) return !!this._ovFit(units);
    if (rule.sameSection && units.length) {
      let common = null;
      for (const u of units) {
        const secs = this.secsOf(u, this.turn);
        common = common ? common.filter((x) => secs.includes(x)) : [...secs];
      }
      if (rule.chosenSection) common = (common ?? []).filter((x) => x === rule.chosenSection);
      if (!common || !common.length) return false;
    }
    if (rule.byType) { // Action héroïque : 1 unité par symbole, les étoiles couvrent le reste
      const need = {};
      for (const u of units) { const t = this.isNaval(u) ? 'naval' : u.type; need[t] = (need[t] ?? 0) + 1; } // destroyer : par une étoile
      let missing = 0;
      for (const [t, n] of Object.entries(need)) missing += Math.max(0, n - (rule.byType[t] ?? 0));
      return missing <= (rule.star ?? 0);
    }
    // Affectation unité → section (une unité à cheval peut compter pour l'une ou l'autre)
    const quota = { ...this.orders };
    const assign = (i) => {
      if (i === units.length) return true;
      // sections vues depuis le camp du joueur qui joue (gauche/droite inversées pour l'adversaire)
      const secs = this.secsOf(units[i], this.turn);
      if (units[i].tail) secs.push(...sectionsFor(units[i].tail.x, units[i].tail.y, this.homeEdge[this.turn], this.dims).filter((s) => !secs.includes(s))); // train à cheval sur deux sections
      const bonus = rule.bonusSecs?.some((s) => secs.includes(s)) ? ['bonus'] : [];
      for (const s of [...secs, 'any', ...bonus]) {
        if (quota[s] > 0) {
          quota[s]--;
          if (assign(i + 1)) return true;
          quota[s]++;
        }
      }
      return false;
    };
    return assign(0);
  }

  /** Sélection automatique (boutons « Tout activer ») : ajoute les unités tant que c'est permis. */
  autoActivation() {
    const chosen = [];
    const mine = this.units.filter((u) => u.side === this.turn);
    for (const u of mine) if (this.canActivate([...chosen.map((c) => c.id), u.id])) chosen.push(u);
    return chosen.map((u) => u.id);
  }

  /** Étape 2 : annoncer les unités activées. Les ordres en trop sont perdus. */
  activate(unitIds) {
    this._assert(this.phase === 'activate', 'Phase d\'activation terminée');
    this._assert(this.canActivate(unitIds), 'Activation incompatible avec la carte jouée');
    const eff = this.playedCard?.effect;
    const ids = [...new Set(unitIds)];
    if (this.ov) this._ovActivated(ids.map((id) => this.unit(id)));
    for (const id of ids) {
      const u = this.unit(id);
      u.activated = true;
      if (this.mb) u.by = this.mb.i;
      if (eff === 'heroic' || eff === 'firefight' || eff === 'closeCombat' || eff === 'infiltration') u.bonusDice = 1;
      if (eff === 'armorAssault' && u.type === 'armor') u.bonusClose = 1;
      if (eff === 'firefight' || eff === 'closeCombat') u.noMove = true;
      if (eff === 'infantryAssault') u.assault = true;
      if (eff === 'firefight') u.firefight = true;
      if (eff === 'artillery' && u.type === 'artillery') u.artyCard = true;
      if (eff === 'infiltration') { u.infiltrator = true; u.stage = 0; }
    }
    this._emit({ type: 'activated', side: this.turn, unitIds: ids });
    if (eff === 'consolidate') {
      for (const id of ids) {
        const u = this.unit(id);
        u.fought = true; u.moved = 1; // ne fait rien d'autre
        this._sandbag(u);
      }
      this._toCombat();
      return;
    }
    if (eff === 'firefight' || eff === 'closeCombat') { this._toCombat(); return; }
    if (this.ov) this._ovNext(); else if (this.mb) this._mbNext(); else this.phase = 'move';
  }

  // ---------------------------------------------------------------- déplacement
  movementAllowance(u) {
    if (u.noMove || u.rooted || u.fixed) return 0;
    if (u.allow) return u.allow;
    const n = this._allowance(u) + (u.extraMove ?? 0) - (u.type === 'armor' ? this.special?.slow[u.side] ?? 0 : 0); // dépôt détruit : blindés ralentis
    return this._storm(u) ? Math.min(1, n) : n; // Tempête de sable : 1 hexagone
  }
  _allowance(u) { // chute de neige (Compendium, Actions 26) : blindés et véhicules, 2 hexagones au plus (la route en ajoute 1)
    const n = this._baseAllowance(u);
    return this.scenario.rules?.snowfall && (u.type === 'armor' || this._onWheels(u)) ? Math.min(2, n) : n;
  }
  _baseAllowance(u) {
    if (this.isNaval(u) || this.isAboard(u)) return 2; // destroyer, barge et son passager
    if (u.infiltrator) return u.raid || 3;
    if (u.type === 'armor' && BADGES[u.badge]?.move) return BADGES[u.badge].move;
    if (u.type === 'armor') return this.scenario.rules?.armorMove?.[u.side] ?? (this.scenario.rules?.blitz && u.side === 'allies' ? 2 : 3);
    if (u.type === 'artillery') return u.artyCard ? 3 : BADGES[u.badge]?.move ?? 1;
    if (BADGES[u.badge]?.move) return BADGES[u.badge].move; // troupes à skis : 3 hexagones
    if (u.assault) return 3;
    return 2;
  }

  /** Une unité qui s'est déplacée de `steps` hexagones a-t-elle encore le droit de combattre ? */
  canFightAfterMove(u, steps) {
    if (this.isNaval(u) || this._train(u)) return true;
    if (u.infiltrator) return true; // l'infiltrateur combat après son premier déplacement
    if (u.type === 'armor') return true;
    if (u.type === 'artillery') return steps === 0 || (steps === 1 && !!BADGES[u.badge]?.mobile && !u.artyCard);
    if (u.assault && !(BADGES[u.badge]?.moveAndFight && BADGES[u.badge].move)) return steps <= 2; // (skis, cavalerie, jeeps : combattent après tout leur déplacement)
    if (BADGES[u.badge]?.moveOrFight) return steps === 0; // matériel (mortier, mitrailleuse) : se déplace OU combat
    if (BADGES[u.badge]?.moveAndFight) return true;
    if (steps === 2 && this._isJapInf(u)) return true; // Banzaï : combat rapproché seulement (voir legalTargets)
    return steps <= 1;
  }

  _stepLegal(u, path, to) {
    const startCell = this.cell(u.x, u.y);
    const startT = TERRAINS[startCell.terrain];
    const idx = path.length; // index du pas en cours (0 = premier pas)
    const cell = this.cell(to.x, to.y);
    if (!cell || this.unitAt(to.x, to.y) || this._planeBars(to.x, to.y, u.side)) return false;
    const T = TERRAINS[cell.terrain];
    if (this.isNaval(u)) return this._navalStepOk(cell, u);
    if (this.isAboard(u)) return this._bargeStepOk(cell);
    if (this.bargeAt(to.x, to.y)) return false;
    if (this._blocked(cell, u) || (T.noArtillery && u.type === 'artillery')) return false;
    for (const o of cell.obstacles) if (OBSTACLES[o].infantryOnly && !this._onFoot(u)) return false;
    if (this._bunkerForbidden(cell, u)) return false;
    if (cell.cliff && this.scenario.rules?.cliffFrom && !this._onFoot(u) && this._cliffSide(path.at(-1) ?? u)) return false; // falaise désignée par le scénario : infanterie seulement
    if (T.noSeaAccess && TERRAINS[this.cell(...(path.length ? [path.at(-1).x, path.at(-1).y] : [u.x, u.y])).terrain].isSea) return false; // quai : jamais depuis la mer
    if (!this._bridgeStepOk(path.length ? path[path.length - 1] : { x: u.x, y: u.y }, to)) return false;
    if (!this._bankStepOk(path.length ? path[path.length - 1] : { x: u.x, y: u.y }, to)) return false;
    if (!this._mountainStepOk(path.length ? path[path.length - 1] : { x: u.x, y: u.y }, to, this._onFoot(u) ? 'infantry' : 'armor')) return false;
    if (!this._bluffStepOk(path.length ? path[path.length - 1] : { x: u.x, y: u.y }, to, u)) return false;
    if (u.infiltrator) return true; // Infiltration : aucune restriction de mouvement due au terrain
    if (T.enterOnlyFromStart && idx !== 0) return false;
    if (idx > 0 && startT.leaveStops && !this._asPlain(u, startCell.terrain)) return false;
    const total = idx + 1;
    const cells = [startCell, ...path.map((p) => this.cell(p.x, p.y)), cell];
    if (cells.some((c) => TERRAINS[c.terrain].isSea) && total > 1) return false;
    if (cells.some((c) => TERRAINS[c.terrain].isBeach) && total > 2 && !this._asPlain(u, 'beach')) return false;
    return true;
  }

  /** Accessoire des Funnies : ce terrain ou cet obstacle compte comme une plaine pour l'unité (bobine, fascines). */
  _asPlain(u, what) { return !!u && (!!BADGES[u.badge]?.asPlain?.includes(what) || !!u.plainIn?.includes(what)); }

  /** Hexagone en hauteur : colline, ou plateau entouré de collines (`rules.plateau`, Saint-Nizier). */
  _high(h) { return !!TERRAINS[this.cell(h.x, h.y)?.terrain]?.hillAdvantage || !!this.scenario.rules?.plateau?.some(([x, y]) => x === h.x && y === h.y); }

  /** Points de déplacement d'un pas : escalader une falaise depuis la plage ou la mer en coûte 2. */
  _stepCost(from, to) {
    const c = this.cell(to.x, to.y);
    // colline haute (Lüttich) : 2 points pour y monter, 1 point de colline à colline
    if (this._steep(to)) {
      return this._high(from) ? 1 : 2;
    }
    if (this._bluff(from, to)) return 2;
    if (!c.cliff) return 1;
    if (!this._cliffSide(from)) return 1;
    // les blindés ne peuvent pas escalader l'escarpement depuis la plage
    if (this._movingType === 'armor') return Infinity;
    return 2;
  }

  /** Pont à accès limité (Arnhem) : on n'entre sur le pont / n'en sort que par les hexagones d'accès. */
  _bridgeStepOk(from, to) {
    // Embouchure (Jour J p. 3) : on ne passe jamais d'une embouchure à un pont
    const T = (h) => TERRAINS[this.cell(h.x, h.y).terrain], br = (h) => this.cell(h.x, h.y).obstacles.includes('bridge');
    if ((T(from).noBridgeAccess && br(to)) || (br(from) && T(to).noBridgeAccess)) return false;
    return this._bridgeEntryOk(from, to);
  }
  /** Aussi pour les retraites et la prise de terrain. */
  _bridgeEntryOk(from, to) {
    if (this._walled(from, to)) return false;
    const entries = this.scenario.rules?.bridgeEntries;
    if (!entries) return true;
    const isB = (h) => this.cell(h.x, h.y).obstacles.includes('bridge');
    if (isB(from) === isB(to)) return true;
    const outside = isB(from) ? to : from;
    return entries.some((e) => e[0] === outside.x && e[1] === outside.y);
  }

  /**
   * Montagnes (Terrain Pack p. 5) : seule l'infanterie y monte ou en descend, et seulement depuis / vers une colline
   * adjacente ; elle peut aussi passer d'une montagne à une montagne voisine. Infranchissables pour blindés et artillerie.
   */
  _mountainStepOk(from, to, type) {
    const fm = !!TERRAINS[this.cell(from.x, from.y)?.terrain]?.mountain;
    const tm = !!TERRAINS[this.cell(to.x, to.y)?.terrain]?.mountain;
    if (!fm && !tm) return true;
    if (type !== 'infantry') return false;
    const other = TERRAINS[this.cell(fm ? to.x : from.x, fm ? to.y : from.y).terrain];
    return !!(other.mountain || other.hillAdvantage);
  }

  /** Oued : on ne franchit pas ses berges, seulement ses extrémités (`openings`), dans un sens comme dans l'autre. */
  _bankStepOk(from, to) {
    const sp = this.scenario.rules?.boardSplit; // deux plateaux côte à côte, sans passage au sol (Wake)
    if (sp !== undefined && Math.sign(from.x - sp) !== Math.sign(to.x - sp)) return false;
    const open = (a, b) => { const c = this.cell(a.x, a.y); return !TERRAINS[c.terrain].banks || !!c.openings?.some(([x, y]) => x === b.x && y === b.y); };
    return open(from, to) && open(to, from);
  }

  /** Véhicules à roues ou chenilles légères : jamais d'infiltration ni de sacs de sable. */
  _onWheels(u) { return !!BADGES[u.badge]?.onWheels; }
  /** Infanterie à pied (camions et voitures sont de l'infanterie, mais ne passent pas partout). */
  _onFoot(u) { return u.type === 'infantry' && !this._onWheels(u); }

  /**
   * Falaises et escarpements du Jour J (`rules.bluffs`, livret p. 2-3) : passage entre une colline et un hexagone
   * de littoral ('coast' : falaise), d'océan ('sea' : falaise) ou de plage ('beach' : escarpement) ; null sinon.
   */
  _bluff(from, to) {
    if (!this.scenario.rules?.bluffs) return null;
    const t = [from, to].map((h) => TERRAINS[this.cell(h.x, h.y)?.terrain] ?? {});
    const low = t[0].hillAdvantage ? t[1] : t[1].hillAdvantage ? t[0] : null;
    if (!low || low.hillAdvantage) return null;
    return low.isSea ? 'sea' : low.coast ? 'coast' : low.isBeach ? 'beach' : null;
  }
  _bluffStepOk(from, to, u) { const b = this._bluff(from, to); return !b || (b !== 'sea' && this._onFoot(u)); }

  /** Deux hexagones de montagne (ou de colline : attr 'hillAdvantage') reliés par des hexagones voisins du même relief. */
  _sameMassif(a, b, attr = 'mountain') {
    const isM = (h) => !!TERRAINS[this.cell(h.x, h.y)?.terrain]?.[attr];
    if (!isM(a) || !isM(b)) return false;
    const seen = new Set([key(a.x, a.y)]);
    const todo = [a];
    while (todo.length) {
      const h = todo.pop();
      if (h.x === b.x && h.y === b.y) return true;
      for (const n of neighbors(h.x, h.y, this.dims)) {
        const k = key(n.x, n.y);
        if (seen.has(k) || !isValid(n.x, n.y, this.dims) || !isM(n)) continue;
        seen.add(k); todo.push(n);
      }
    }
    return false;
  }

  /** Hexagone infranchissable (rivière sans pont ni gué, colline marquée infranchissable…). */
  _blocked(cell, u = null) {
    const T = TERRAINS[cell.terrain];
    if (u && ((T.noArmor && u.type === 'armor') || (T.infantryOnly && !this._onFoot(u)))) return true;
    if (u && cell.footOnly && !this._onFoot(u)) return true;
    if (u && cell.fordFor && !cell.obstacles.includes('bridge') && (u.side !== cell.fordFor || !this._onFoot(u))) return true;
    if (this._boatRiver(u, cell)) return false; // canot : la rivière se franchit
    return !!cell.impassable || (!!T.impassableUnless && !cell.obstacles.includes(T.impassableUnless) && !cell.ford);
  }

  _stopsHere(cell, u) {
    const T = TERRAINS[cell.terrain];
    if (u && this.isAboard(u)) return !T.isSea; // la barge s'arrête à la côte
    if (cell.ford && !cell.obstacles.includes('bridge') && !this._asPlain(u, 'ford')) return true;
    if (this._boatRiver(u, cell)) return true;
    if (u?.infiltrator) return false;
    if (cell.railBridge && (u?.type ?? this._movingType) !== 'infantry') return true; // pont ferroviaire
    if (T.stopTypes?.includes(u?.type ?? this._movingType)) return true; // voie ferrée : blindés et artillerie s'arrêtent
    if (T.noBridgeAccess && this._asPlain(u, 'ford')) return false; // embouchure = rivière guéable
    return (!!T.stopOnEnter && !this._asPlain(u, cell.terrain)) || cell.obstacles.some((o) => OBSTACLES[o].stopOnEnter && !this._asPlain(u, o));
  }

  /**
   * Hexagones atteignables par une unité (sans tenir compte de la phase).
   * @returns Map clé → { x, y, steps, path }
   */
  reachable(unitId) {
    const u = this.unit(unitId);
    const out = new Map();
    // L'artillerie posée dans un bunker ne peut jamais en sortir
    if (u.type === 'artillery' && this._inBunker(u)) return out;
    if (this._train(u)) return u.noMove ? out : this._trainMoves(u);
    const max = this.movementAllowance(u);
    this._movingType = u.type;
    const dfs = (pos, path, spent) => {
      if (spent >= max) return;
      for (const nb of neighbors(pos.x, pos.y, this.dims)) {
        if (!this._stepLegal(u, path, nb)) continue;
        const cost = spent + this._stepCost(pos, nb);
        if (cost > max) continue;
        const np = [...path, nb];
        const k = key(nb.x, nb.y);
        const prev = out.get(k);
        if (!prev || prev.steps > cost) out.set(k, { x: nb.x, y: nb.y, steps: cost, path: np });
        if (!this._stopsHere(this.cell(nb.x, nb.y), u)) dfs(nb, np, cost);
      }
    };
    dfs({ x: u.x, y: u.y }, [], 0);
    for (const c of this._boardHexes(u)) out.set(key(c.x, c.y), { x: c.x, y: c.y, steps: 1, path: [{ x: c.x, y: c.y }], board: true }); // Dunkerque : monter dans une embarcation
    for (const c of this._caveHexes(u)) if (!out.has(key(c.x, c.y))) out.set(key(c.x, c.y), { x: c.x, y: c.y, steps: 1, path: [{ x: c.x, y: c.y }], tunnel: true }); // réseau des cavernes
    // Route (Théâtre méditerranéen p. 6) : une unité qui part d'une route et reste dessus gagne 1 hexagone.
    // Ce hexagone en plus ne compte pas pour le droit de combattre (dest.road).
    if (!u.infiltrator && this._isRoad(u)) {
      const bonus = this._storm(u) || u.allow ? 0 : BADGES[u.badge]?.roadBonus ?? 1; // camions : +2 hexagones
      const rdfs = (pos, path, spent) => {
        if (spent >= max + bonus) return;
        for (const nb of neighbors(pos.x, pos.y, this.dims)) {
          if (!isValid(nb.x, nb.y, this.dims) || !this._roadLinked(pos, nb) || !this._stepLegal(u, path, nb)) continue;
          const cost = spent + 1;
          const np = [...path, nb];
          const k = key(nb.x, nb.y);
          const prev = out.get(k);
          if (!prev || (prev.road ? prev.steps : prev.steps + 1) > cost) out.set(k, { x: nb.x, y: nb.y, steps: cost, path: np, road: true });
          if (!this._stopsHere(this.cell(nb.x, nb.y), u)) rdfs(nb, np, cost);
        }
      };
      rdfs({ x: u.x, y: u.y }, [], 0);
    }
    if (this.air) for (const [k, h] of out) if (this._planeStops(h.x, h.y, u.side)) out.delete(k); // on passe sous un avion ami, sans s'y arrêter
    return out;
  }

  _isRoad(h) { const c = this.cell(h.x, h.y); return !!c && (!!TERRAINS[c.terrain].road || !!c.road); }
  /** Deux hexagones de route voisins, sur la même route (`rules.roadBreaks` : paires voisines que la route ne relie pas ; FAQ sup. p. 4). */
  _roadLinked(a, b) {
    if (!this._isRoad(a) || !this._isRoad(b)) return false;
    const is = (h, x, y) => h.x === x && h.y === y;
    return !this.scenario.rules?.roadBreaks?.some(([x1, y1, x2, y2]) => (is(a, x1, y1) && is(b, x2, y2)) || (is(b, x1, y1) && is(a, x2, y2)));
  }

  legalMoves(unitId) {
    const u = this.unit(unitId);
    if (!this.mbMine(u)) return []; // plateaux réunis : l'unité dépend d'une autre carte
    if (this.phase === 'move' && u.activated && u.bridgeStep && !this.unitAt(u.bridgeStep.x, u.bridgeStep.y)) return [{ ...u.bridgeStep, steps: 1, path: [{ x: u.bridgeStep.x, y: u.bridgeStep.y }] }];
    if (this.phase !== 'move' || !u.activated || u.moved > 0 || u.noMove) return [];
    if (u.fought && !(u.infiltrator && u.stage === 1)) return [];
    return [...this.reachable(unitId).values()];
  }

  /** Déplace une unité activée (une seule fois par tour). */
  move(unitId, x, y) {
    this._assert(this.phase === 'move', 'Pas en phase de déplacement');
    const u = this.unit(unitId);
    this._assert(u && u.activated && u.side === this.turn, 'Unité non activée');
    this._assert(this.mbMine(u), 'Cette unité dépend d\'un autre plateau');
    const bridged = u.bridgeStep; // pont posé après un premier déplacement : un pas de plus, sur le pont
    this._assert(u.moved === 0 || (bridged && bridged.x === x && bridged.y === y), 'Cette unité s\'est déjà déplacée');
    this._assert(!u.noMove, 'Cette unité ne peut pas se déplacer avec cette carte');
    const dest = bridged ? this.legalMoves(unitId)[0] : this.reachable(unitId).get(key(x, y));
    this._assert(dest && dest.x === x && dest.y === y, 'Déplacement illégal');
    if (!bridged && !u.stage && this._offerCombat('oppMove', other(u.side), { unitId, x, y })) return { offered: true };
    return this._doMove(unitId, x, y);
  }
  _doMove(unitId, x, y) {
    const u = this.unit(unitId), bridged = u.bridgeStep;
    const dest = bridged ? this.legalMoves(unitId)[0] : this.reachable(unitId).get(key(x, y));
    if (dest.board) { this._board(u, this.unitAt(x, y)); return dest; }
    const river = this._boatRiver(u, this.cell(u.x, u.y));
    this._leaveHex(u);
    const barge = this.isNaval(u) ? null : this.bargeAt(u.x, u.y);
    const start = { x: u.x, y: u.y };
    this._emit({ type: 'move', unitId: u.id, from: start, path: dest.path, barge: barge?.id });
    if (this._asPlain(u, 'barbed')) for (const h of dest.path.slice(0, -1)) this._clearBarbed(h); // bobine : barbelés traversés
    u.x = x; u.y = y; u.moved = (bridged ? u.moved : 0) + dest.steps; u.bridgeStep = null;
    if (barge && TERRAINS[this.cell(x, y).terrain].isSea) { barge.x = x; barge.y = y; }
    if (this._train(u)) { this._trainMoved(u); this._updateObjectives(); return dest; }
    if (river && !this._boatRiver(u, this.cell(x, y))) delete u.boat; // rivière franchie : canots abandonnés
    if (this.boards) this._crossMedals(u, start, dest.path);
    this._enterHex(u);
    if (barge && !TERRAINS[this.cell(x, y).terrain].isSea) { // l'unité débarque : elle ne combat pas ce tour-ci, la barge repart
      u.cannotFight = true;
      barge.from = { x, y }; barge.x = barge.y = null;
      this._returnBarges();
    }
    this._iceCheck(u, dest.path);
    this._mineCheck(u);
    if (!this.units.includes(u)) { this._updateObjectives(); return dest; }
    if (u.infiltrator) u.stage = Math.min(2, u.stage + 1);
    const fightSteps = dest.road ? dest.steps - 1 : dest.steps;
    // Jungle (Pacifique p. 5) : on ne combat que si l'on y est entré depuis un hexagone adjacent
    if (TERRAINS[this.cell(x, y).terrain].jungle && dest.steps > 1 && !BADGES[u.badge]?.ignoreEnterNoCombat && !this._asPlain(u, 'jungle')) u.cannotFight = true;
    if (!this.canFightAfterMove(u, fightSteps)) u.cannotFight = true;
    else if (fightSteps === 2 && this._isJapInf(u) && !u.assault && !BADGES[u.badge]?.moveAndFight) u.banzai = true;
    this._updateObjectives();
    // arrivée sur un hexagone de sortie avec du mouvement en réserve : l'unité quitte le plateau
    if (!this.winner && this.canExit(u) && this.exitScores(u)) this.exitBoard(u.id);
    return dest;
  }

  // ---------------------------------------------------------------- pont des Funnies (Equipment Pack p. 15)
  /** Rivières voisines où l'unité peut poser son pont (une seule fois par partie, au lieu de combattre). */
  bridgeSites(unitId) {
    const u = this.unit(unitId);
    if (this.phase !== 'move' || !u?.activated || !this.mbMine(u) || u.moveOnly || u.fought || u.bridgeLaid || !BADGES[u.badge]?.layBridge) return [];
    return neighbors(u.x, u.y, this.dims).filter((h) => { const c = this.cell(h.x, h.y); return c?.terrain === 'river' && !c.obstacles.includes('bridge'); }).map((h) => ({ x: h.x, y: h.y }));
  }
  layBridge(unitId, x, y) {
    this._assert(this.bridgeSites(unitId).some((h) => h.x === x && h.y === y), 'Pose du pont impossible ici');
    const u = this.unit(unitId), cell = this.cell(x, y);
    const room = u.moved > 0 && u.moved < this.movementAllowance(u) && !this._stopsHere(this.cell(u.x, u.y), u);
    cell.obstacles.push('bridge');
    u.bridgeLaid = true; u.cannotFight = true;
    this._emit({ type: 'obstacleAdded', obstacle: 'bridge', x, y });
    if (room && !this.unitAt(x, y) && this._bridgeStepOk(u, { x, y })) u.bridgeStep = { x, y };
    // médaille du premier pont construit sur la rivière désignée (Juno, Gold : la Seulles)
    const m = this.bridgeMedals(u.side).find((q) => q.hexes.some(([a, b]) => a === x && b === y));
    if (m) {
      this.bridgeBuilt = true;
      if (this.boards) this.exitsUsed.push(`pont:${m.id}`);
      this.medals[u.side] += m.medals ?? 1;
      this._emit({ type: 'bridgeMedal', side: u.side, medals: m.medals ?? 1, x, y });
    }
    this._updateObjectives();
  }

  /** Rivières où un premier pont rapporte encore une médaille à ce camp (une par plage quand les plateaux du Jour J sont réunis). */
  bridgeMedals(side) {
    return [this.scenario.rules?.bridgeMedal ?? []].flat().filter((m) => m.side === side && (this.boards ? !this.exitsUsed.includes(`pont:${m.id}`) : !this.bridgeBuilt));
  }

  // ---------------------------------------------------------------- mortier « pétard » (Equipment Pack p. 15)
  _bunkerIn(cell) { return cell?.obstacles.find((o) => o === 'bunker' || o === 'casemate'); }
  /** Bunkers vides au contact, que l'unité peut attaquer (sans ennemi au contact : il faudrait le combattre d'abord). */
  emptyBunkers(unitId) {
    const u = this.unit(unitId);
    if (this.phase !== 'combat' || this.pending || !u || u.side !== this.turn || !BADGES[u.badge]?.petard || !this._mayFight(u) || this._adjacentEnemy(u)) return [];
    return neighbors(u.x, u.y, this.dims).filter((h) => this._bunkerIn(this.cell(h.x, h.y)) && !this.unitAt(h.x, h.y)).map((h) => ({ x: h.x, y: h.y }));
  }
  /** Mêmes dés que contre un occupant (3 au contact, -2 pour le bunker, +1 pour le mortier) ; seule l'étoile compte. */
  attackBunker(unitId, x, y, forcedDice) {
    this._assert(this.emptyBunkers(unitId).some((h) => h.x === x && h.y === y), 'Ce bunker ne peut pas être attaqué');
    const u = this.unit(unitId);
    const n = Math.max(1, ARMOR_DICE[1] - 1 - (TERRAINS[this.cell(u.x, u.y).terrain].armorAttackPenalty ?? 0)) + (u.bonusDice ?? 0) + (u.bonusClose ?? 0);
    const faces = forcedDice ?? this.rollDice(n);
    u.fought = true;
    this._emit({ type: 'bunkerAttack', unitId: u.id, x, y, faces, hit: faces.includes('star') });
    if (faces.includes('star')) this._razeBunker(this.cell(x, y));
    return faces;
  }
  _razeBunker(cell) {
    const o = this._bunkerIn(cell);
    if (!o) return;
    cell.obstacles.splice(cell.obstacles.indexOf(o), 1);
    this._emit({ type: 'obstacleRemoved', obstacle: o, x: cell.x, y: cell.y, reason: 'petard' });
  }

  // ---------------------------------------------------------------- sortie par le bord (pions « Exit »)
  /** Règle de scénario `exit` : {side, hexes[[x,y]], fullStrengthOnly?, medals?}. */
  isExitHex(x, y, side) {
    const e = this.scenario.rules?.exit;
    return !!e && e.side === side && e.hexes.some(([ex, ey]) => ex === x && ey === y);
  }
  /** Sortie à usage unique (`exit.once`) déjà empruntée : on peut encore sortir, mais sans médaille. */
  exitUsed(x, y) { return this.exitsUsed.includes(key(x, y)); }
  exitScores(u) { const e = this.scenario.rules.exit; return this.isCraft(u) ? true : (!e.fullStrengthOnly || u.figs >= u.maxFigs) && !(e.once && this.exitUsed(u.x, u.y)); }
  /** L'unité peut-elle quitter le plateau maintenant ? (sortir coûte 1 hexagone de déplacement) */
  canExit(u) {
    if (!u || this.phase !== 'move' || u.side !== this.turn || !u.activated || u.noMove || !this.mbMine(u)) return false;
    if (this.isCraft(u)) return this._canEvacuate(u);
    if (!this._exitAllowed(u)) return false;
    if (!this.isExitHex(u.x, u.y, u.side)) return false;
    if (this.scenario.rules.exit.enter) return true; // entrer sur l'hexagone suffit (Sfakiá, Lutsk)
    if (this.scenario.rules.exit.startOnly) return u.moved === 0; // Remembrance (Karatin) : il faut commencer son tour sur l'hexagone de sortie
    return u.moved === 0 || (u.moved < this.movementAllowance(u) && !this._stopsHere(this.cell(u.x, u.y), u));
  }
  exitBoard(unitId) {
    const u = this.unit(unitId);
    this._assert(this.canExit(u), 'Cette unité ne peut pas quitter le plateau maintenant');
    if (this.isCraft(u)) { this._evacuate(u); return; }
    const e = this.scenario.rules.exit;
    if (this.special?.exited) this.special.exited[u.side]++;
    const scores = this.exitScores(u) && !(e.per && this.special.exited[u.side] % e.per);
    if (scores && e.once) this.exitsUsed.push(key(u.x, u.y));
    this._leaveHex(u);
    this.units.splice(this.units.indexOf(u), 1);
    // fullStrengthMedals : médailles d'une unité sortie à plein effectif (Petite Saturne)
    if (scores) this.medals[u.side] += (e.fullStrengthMedals && u.figs >= u.maxFigs ? e.fullStrengthMedals : e.byType?.[u.type] ?? e.medals) ?? 1; // byType : l'infanterie peut valoir plus (Lisyanka)
    this._emit({ type: 'unitExited', unitId: u.id, side: u.side, x: u.x, y: u.y, medal: scores });
    if (e.win && !this.winner) { this.winner = u.side; this.phase = 'over'; this._emit({ type: 'victory', side: u.side, reason: 'exit' }); return; } // mort subite (Winter Wars, scénario 3)
    this._updateObjectives();
  }

  _leaveHex(u) {
    this._dropMarks(u);
    this._uncamo(u);
    const cell = this.cell(u.x, u.y);
    const i = cell.obstacles.findIndex((o) => OBSTACLES[o].removeOnLeave);
    if (i >= 0) {
      const [o] = cell.obstacles.splice(i, 1);
      this._emit({ type: 'obstacleRemoved', obstacle: o, x: u.x, y: u.y, reason: 'unitLeft' });
    }
    u.inBarbed = false;
    if (u.type === 'armor' && TERRAINS[cell.terrain].armorNoCombat && !this._asPlain(u, cell.terrain)) u.cannotFight = true; // sortie d'un marécage
  }

  _clearBarbed(h) {
    const cell = this.cell(h.x, h.y);
    if (!cell.obstacles.includes('barbed')) return;
    cell.obstacles.splice(cell.obstacles.indexOf('barbed'), 1);
    this._emit({ type: 'obstacleRemoved', obstacle: 'barbed', x: h.x, y: h.y, reason: 'armor' });
  }

  /** Effets de l'entrée sur un hexagone (déplacement ou prise de terrain). */
  _enterHex(u) {
    const cell = this.cell(u.x, u.y);
    const T = TERRAINS[cell.terrain];
    if (T.noCombatOnEnter && !BADGES[u.badge]?.ignoreEnterNoCombat && !u.fightIn?.includes(cell.terrain) && !this._asPlain(u, cell.terrain)) u.cannotFight = true;
    if (T.armorNoCombat && u.type === 'armor' && !this._asPlain(u, cell.terrain)) u.cannotFight = true;
    if (cell.obstacles.includes('abatis')) u.inBarbed = true;
    if (cell.obstacles.includes('barbed')) {
      if (u.type === 'armor') this._clearBarbed(u);
      else {
        u.inBarbed = true;
      }
    }
  }

  /** Rivière gelée (Front de l'Est p. 3) : 2 dés par hexagone gelé traversé ou atteint, une perte par étoile. */
  _iceCheck(u, path) {
    for (const h of path) {
      const n = TERRAINS[this.cell(h.x, h.y).terrain].iceDice;
      if (!n || this.hasObstacle(h.x, h.y, 'bridge') || !this.units.includes(u) || this.winner) continue;
      const faces = this.rollDice(n);
      const hits = faces.filter((f) => f === 'star').length;
      this._emit({ type: 'ice', unitId: u.id, x: h.x, y: h.y, faces, hits });
      this._lose(u, Math.min(hits, u.figs), other(u.side));
    }
  }

  /** L'infanterie empêtrée dans des barbelés peut les enlever au lieu de combattre. */
  removeBarbed(unitId) {
    const u = this.unit(unitId);
    this._assert(this.phase === 'combat' && u.activated && this.mbMine(u) && u.inBarbed && !u.fought && !u.cannotFight && this._onFoot(u), 'Action impossible');
    const cell = this.cell(u.x, u.y);
    const what = cell.obstacles.includes('barbed') ? 'barbed' : 'abatis';
    cell.obstacles.splice(cell.obstacles.indexOf(what), 1);
    u.inBarbed = false; u.fought = true;
    this._emit({ type: 'obstacleRemoved', obstacle: what, x: u.x, y: u.y, reason: 'infantry' });
  }

  endMovePhase() {
    this._assert(this.pending?.type !== 'reinforceType', 'Choisissez d\'abord le renfort');
    this._assert(this.phase === 'move', 'Pas en phase de déplacement');
    this._assert(!this.air?.act?.entering, 'Déplacez d\'abord l\'avion que vous venez de déployer');
    if (this.mb) { this._mbNext(); return; }
    this.phase = 'combat';
    this._offerCombat('oppMoveEnd', other(this.turn));
  }

  /** Infiltration : après son combat, l'unité peut se déplacer de nouveau jusqu'à 3 hexagones. */
  canMoveAgain(unitId) {
    const u = this.unit(unitId);
    return !!u && this.phase === 'combat' && u.infiltrator && u.stage < 2 && !this.pending;
  }
  moveAgain(unitId) {
    this._assert(this.canMoveAgain(unitId), 'Pas de second déplacement possible');
    const u = this.unit(unitId);
    u.moved = 0; u.stage = 1;
    this.phase = 'move';
  }

  // ---------------------------------------------------------------- ligne de mire
  /** Règles de scénario qui interdisent un tir (Rhin pour l'infanterie, collines pour l'artillerie). */
  ruleBlocksFire(u, e) {
    const r = this.scenario.rules ?? {};
    const crosses = (pred) => !hasLineOfSight(u, e, (x, y) => pred(this.cell(x, y)), this.hexes);
    if (r.noInfantryFireAcrossRiver && u.type === 'infantry' && distance(u, e) > 1 && crosses((c) => c.terrain === 'river')) return true;
    if (r.artilleryNoFireOverHills && u.type === 'artillery' && crosses((c) => c.terrain === 'hill')) return true;
    return false;
  }
  lineOfSight(from, to) {
    const viewerOnHill = this._high(from);
    const isBlocker = (x, y) => {
      if (this.unitAt(x, y) || this.bargeAt(x, y) || this.planeAt(x, y) || this._smoky(x, y)) return true;
      const cell = this.cell(x, y);
      const T = TERRAINS[cell.terrain];
      if (T.blocksLOS === true) return true;
      if (T.blocksLOS === 'unlessViewerOnHill' && (!viewerOnHill || (this.scenario.rules?.bluffs && !this._sameMassif(from, { x, y }, 'hillAdvantage')))) return true;
      if (T.blocksLOS === 'unlessSameMassif' && !(this._sameMassif(from, { x, y }) && this._sameMassif(from, to))) return true;
      return cell.obstacles.some((o) => OBSTACLES[o].blocksLOS);
    };
    return hasLineOfSight(from, to, isBlocker, this.hexes);
  }

  // ---------------------------------------------------------------- combat
  /** Portée maximale de tir (troupes à skis : 2 hexagones). */
  range(u) { return Math.min(this.visibility(), this._range(u)); } // attaque de nuit : pas plus loin que la visibilité
  _range(u) {
    const B = BADGES[this._fireBadge(u)];
    if (B?.still?.dice && this._still(u)) return B.still.dice.length - 1;
    if (B?.range) return B.range;
    if (this._mountainArtillery(u)) return 7;
    return B?.dice ? B.dice.length - 1 : RANGE[u.type];
  }
  baseDice(type, dist, badge = null) {
    const bd = BADGES[badge]?.dice;
    if (bd) return bd[dist] ?? 0;
    if (type === 'infantry') return INFANTRY_DICE[dist] ?? 0;
    if (type === 'armor') return ARMOR_DICE[dist] ?? 0;
    return ARTILLERY_DICE[dist] ?? 0;
  }
  /** Artillerie en montagne (Terrain Pack p. 5) : portée augmentée d'un hexagone, 3-3-2-2-1-1-1. */
  _mountainArtillery(u) { return u.type === 'artillery' && !u.badge && !!TERRAINS[this.cell(u.x, u.y)?.terrain]?.mountain; }

  /** L'unité ne s'est pas déplacée ce tour-ci (matériel après 1942, chasseurs de chars). */
  _still(u) { return !u.moved && !u.deployed; }
  /** L'unité ignore-t-elle les protections du terrain de sa cible ? */
  _ignoresTerrain(u) { const B = BADGES[u.badge]; return u.type === 'artillery' || !!B?.ignoreTerrain || (!!B?.still?.ignoreTerrain && this._still(u)); }
  /** L'unité doit-elle voir sa cible ? */
  _needsLOS(u) { const B = BADGES[u.badge]; return (u.type === 'artillery' && !!this.scenario.rules?.artilleryLOS) || (u.type !== 'artillery' || !!B?.needsLOS) && (!B?.noLOS && !(B?.still?.noLOS && this._still(u))); }

  /** Dés réellement lancés par `attacker` contre `target` (terrains et obstacles inclus). */
  diceCount(attacker, target) {
    const dist = distance(attacker, target);
    const badge = this._fireBadge(attacker), AB = BADGES[badge] ?? {};
    const bonus = (attacker.bonusDice ?? 0) + (dist === 1 ? (attacker.bonusClose ?? 0) : (attacker.bonusRanged ?? 0)) + this._artyBonus(attacker) + (attacker.hero ? 1 : 0) + this._spotBonus(attacker, target);
    let dice = this._mountainArtillery(attacker) ? ([0, 3, 3, 2, 2, 1, 1, 1][dist] ?? 0) : (AB.still?.dice && this._still(attacker) ? AB.still.dice[dist] ?? 0 : this.baseDice(attacker.type, dist, badge));
    // jeton « cible » : +1 dé pour toute artillerie lourde qui vise cet hexagone
    if (AB.targetMarker && dice > 0 && Object.values(this.marks).some((m) => m.x === target.x && m.y === target.y)) dice += 1;
    const own = this.cell(attacker.x, attacker.y);
    if (!this._asPlain(attacker, 'ford')) dice -= Math.max(TERRAINS[own.terrain].fightPenalty ?? 0, (own.fordPenalty && !own.obstacles.includes('bridge')) || this._boatRiver(attacker, own) ? 1 : 0);
    if (dist === 1 && this._gurkha(attacker)) dice += 1;
    if (dist === 1 && AB.petard && this._bunkerIn(this.cell(target.x, target.y))) dice += 1; // mortier « pétard »
    if (dist === 1 && this._isJapInf(attacker) && !attacker.rooted && attacker.figs >= attacker.maxFigs) dice += 1; // Seishin Kyoiku
    dice -= TERRAINS[this.cell(target.x, target.y).terrain].defenseAll ?? 0; // oued : même l'artillerie
    if (this._ignoresTerrain(attacker)) { // l'artillerie (et le mortier) ignore les protections du terrain
      if (attacker.inBarbed) dice -= OBSTACLES.barbed.infantryAttackPenalty; // FAQ : −1 dé dans les barbelés
      return Math.max(0, dice) + (dice > 0 || bonus ? bonus : 0);
    }
    const t = this.cell(target.x, target.y);
    const a = this.cell(attacker.x, attacker.y);
    const T = TERRAINS[t.terrain];
    // blindés soutenus au contact : malus de l'infanterie au lieu de celui des blindés
    const as = dist === 1 && AB.closeAsInfantry ? 'infantry' : attacker.type;
    let terrainDef = T.defense?.[as] ?? 0;
    if (T.mountain && this._sameMassif(a, t)) terrainDef = 0; // attaquant sur la même chaîne de montagnes : pas de malus
    if (this._high(t) && !(this._high(a) && (!this.scenario.rules?.bluffs || this._sameMassif(a, t, 'hillAdvantage')))) terrainDef = Math.max(terrainDef, 1);
    if (T.cave && this._isJapInf(target)) terrainDef = 2; // caverne : position défensive des seuls Japonais
    let obstacleDef = 0;
    for (const o of t.obstacles) obstacleDef = Math.max(obstacleDef, OBSTACLES[o].defense?.[as] ?? 0);
    // Les protections du terrain et de l'obstacle ne se cumulent pas : on garde la meilleure
    let cover = BADGES[target.badge]?.noCover ? 0 : Math.max(terrainDef, obstacleDef);
    if (dist === 1 && AB.closeDefense !== undefined) cover = Math.min(cover, AB.closeDefense); // Génie : 0, lance-flammes : 1 au plus
    dice -= cover;
    // Pénalités propres à l'attaquant
    if (attacker.type === 'armor') dice -= TERRAINS[a.terrain].armorAttackPenalty ?? 0;
    if (attacker.type === 'infantry' && attacker.inBarbed) dice -= OBSTACLES.barbed.infantryAttackPenalty;
    return Math.max(0, dice) + bonus;
  }

  /** Cibles légales d'une unité : contact obligatoire en priorité, sinon portée + ligne de mire. */
  legalTargets(unitId) {
    const u = this.unit(unitId);
    if (!u || (this.phase !== 'combat' && !(this.phase === 'takeGround' || this.pending?.type === 'breakthrough'))) return [];
    if (!this._mayFight(u)) return [];
    const enemies = this.units.filter((e) => e.side !== u.side);
    const gunAt = u.tail && u.gun ? { ...u, ...u.tail } : u; // train blindé : le canon tire depuis le wagon
    const adjacent = enemies.filter((e) => distance(gunAt, this._near(e, gunAt)) === 1);
    const pool = adjacent.length || this._planeNear(u) ? adjacent : enemies;
    const out = [];
    for (const e of pool) {
      const part = this._near(e, gunAt), d = distance(gunAt, part);
      if (d > this.range(u)) continue;
      if (u.onlySection && !sectionsFor(e.x, e.y, 'bottom', this.dims).includes(u.onlySection)) continue; // embrasure tournée d'un seul côté
      if (e.type === 'armor' && BADGES[u.badge]?.sniper) continue; // tireur d'élite : jamais contre les blindés
      if (u.extraAttack && BADGES[u.badge]?.overrun === true && d > 1) continue; // infanterie soutenue : second combat au contact seulement
      if (d > 1 && u.type !== 'artillery' && [u, e].some((h) => TERRAINS[this.cell(h.x, h.y).terrain].closeOnly)) continue; // oued : au contact seulement
      if (d > 1 && (e.camo || this._storm(u))) continue; // unité camouflée, Tempête de sable : au contact seulement
      if (u.banzai && d > 1) continue; // Banzaï : seulement au contact
      if (this._needsLOS(u) && d > 1 && !this.lineOfSight(u, part)) continue;
      if (this.ruleBlocksFire(u, e)) continue;
      out.push({ targetId: e.id, distance: d, dice: this.diceCount(gunAt, part === e ? e : { ...e, x: part.x, y: part.y }) });
    }
    return out;
  }

  _mayFight(u) {
    if (!u.activated || !this.mbMine(u) || u.cannotFight || u.noBattle || BADGES[u.badge]?.noFight || (this._train(u) && !u.gun)) return false;
    if (u.fought && !u.extraAttack) return false;
    if (TERRAINS[this.cell(u.x, u.y).terrain].isSea && !this.isNaval(u)) return false;
    if (u.type === 'armor' && TERRAINS[this.cell(u.x, u.y).terrain].armorNoFight) return false; // tranchées
    // FAQ : une unité activée par Fusillade ne peut plus tirer si un ennemi a reculé à côté d'elle
    if ((this.playedCard?.effect === 'firefight' || u.firefight) && this._adjacentEnemy(u)) return false;
    return true;
  }

  rollDice(n) {
    const out = [];
    for (let i = 0; i < n; i++) out.push(this.rng.pick(FACES));
    return out;
  }

  /**
   * Résout un combat. Si la cible doit battre en retraite et qu'un choix existe,
   * la partie passe en phase 'retreat' : appeler chooseRetreat().
   * `forcedDice` (tests) : tableau de faces à utiliser au lieu de lancer les dés.
   */
  attack(unitId, targetId, forcedDice) {
    const u = this.unit(unitId);
    const t = this.unit(targetId);
    this._assert(this.phase === 'combat' || this.pending?.type === 'breakthrough', 'Pas en phase de combat');
    const legal = this.legalTargets(unitId).find((x) => x.targetId === targetId);
    this._assert(legal, 'Cible illégale');
    // Cartes Combat jouées en réaction (À l'affût, Repli, Plus de munitions), avant les dés
    if (this._offerCombat('oppAttack', t.side, { unitId, targetId, forcedDice, dist: legal.distance })) return { offered: true };
    return this._attackNow(u, t, forcedDice);
  }

  _attackNow(u, t, forcedDice) {
    const unitId = u.id, targetId = t.id;
    const legal = this.legalTargets(unitId).find((x) => x.targetId === targetId);
    // Embuscade : l'adversaire peut réagir à une attaque en combat rapproché, avant les dés
    if (legal.distance === 1 && this._ambushCtx(t).hands[t.side].some((c) => c.reaction === 'ambush')) {
      this.pending = { type: 'ambushOffer', side: t.side, attackerId: unitId, targetId, forcedDice, resume: this.pending, resumePhase: this.phase };
      this.phase = 'ambushOffer';
      return { offered: true };
    }
    return this._executeAttack(u, t, legal, forcedDice);
  }

  _executeAttack(u, t, legal, forcedDice) {
    this._uncamo(u); this._unmask(u);
    const wasExtra = u.extraAttack;
    u.fought = true; u.extraAttack = false;
    if (wasExtra) u.breakthroughDone = true;
    this.pending = null;
    // Tir d'artillerie : l'unité peut tirer deux fois de suite
    if (u.type === 'artillery' && u.artyCard && !u.shotTwice) { u.shotTwice = true; u.extraAttack = true; }

    const dist = legal.distance;
    const faces = forcedDice ?? this.rollDice(legal.dice);
    const { hits, flags: rawFlags, reroll } = this._resolveDice(u, t, faces);
    // Nebelwerfer (obus incendiaires) : aucun drapeau ne peut être ignoré
    const flags = Math.max(0, rawFlags - (BADGES[u.badge]?.flagsNotIgnored || (u.type === 'artillery' && this.scenario.rules?.firmArtillery === u.side) ? 0 : this._ignoredFlags(t, legal.noCover)));

    this._emit({ reroll, type: 'attack', attackerId: u.id, targetId: t.id, distance: dist, faces, hits, flags, from: { x: u.x, y: u.y }, to: { x: t.x, y: t.y }, attackerType: u.type });
    if (dist === 1 && BADGES[u.badge]?.petard && faces.includes('star')) this._razeBunker(this.cell(t.x, t.y));
    const origin = { x: t.x, y: t.y };
    const loss = Math.min(hits, t.figs);
    this._lose(t, loss, u.side);

    const result = { faces, hits, flags, losses: loss, targetKilled: t.figs === 0, origin, dist };
    if (this.winner) return result;
    if (t.figs > 0) this._checkFlags({ kind: 'attack', attackerId: u.id, targetId: t.id, flags, hits, origin, dist });
    else this._afterRetreat(u, origin, dist);
    return result;
  }

  /**
   * Drapeaux obtenus contre une unité encore en vie : son camp peut d'abord jouer une carte Combat (Ténacité, Baroud d'honneur).
   * `c.kind` : 'attack' (attaque normale), 'ambush' (dés lancés avant l'attaquant), 'riposte', 'hidden' (position dissimulée), 'strike' (frappe).
   */
  _checkFlags(c) {
    if (this._offerCombat('oppDice', this.unit(c.targetId).side, c)) return undefined;
    return this._flagsDone(c);
  }
  _flagsDone(c) {
    const t = this.unit(c.targetId), u = this.unit(c.attackerId) ?? null;
    if (c.flags > 0) {
      const options = this._retreatOptions(t, c.flags);
      this.pending = { type: 'retreat', attackerId: u?.id ?? null, targetId: t.id, flags: c.flags, options, origin: c.origin, dist: c.dist, penalty: options.penalty,
        ...(['ambush', 'riposte'].includes(c.kind) ? { ambush: true } : c.kind === 'hidden' ? { keep: true } : c.kind === 'strike' ? { strike: true } : c.kind === 'air' ? { air: true } : {}) };
      this.phase = 'retreat';
      if (options.dests.length <= 1) this.chooseRetreat(options.dests[0] ?? null); // aucun choix à faire : on l'applique tout de suite
      return undefined;
    }
    switch (c.kind) {
      case 'strike': return this._continueStrike();
      case 'air': return this._airNext();
      case 'ambush': { // ni éliminée ni en retraite : l'unité attaque normalement
        const legal = this.legalTargets(t.id).find((x) => x.targetId === u.id);
        return legal ? this._executeAttack(t, u, legal, c.forcedDice) : undefined;
      }
      case 'riposte': case 'hidden': this.pending = null; this.phase = 'combat'; return undefined;
      default:
        if (c.hits > 0 && BADGES[this._fireBadge(u)]?.targetMarker) { // cible repérée par l'artillerie lourde
          this.marks[u.id] = { x: t.x, y: t.y, unitId: t.id };
          this._emit({ type: 'marked', unitId: t.id, x: t.x, y: t.y });
        }
        // Flegme britannique : réduite à 1 figurine au contact, sans retraite, l'unité riposte avec 1 dé
        if (c.dist === 1 && t.figs === 1 && this._isBcf(t) && this._riposte(t, u)) return undefined;
        return this._afterRetreat(u, c.origin, c.dist);
    }
  }

  /** Forces britanniques du Commonwealth (règle de scénario « bcf » : camp concerné). */
  _gurkha(u) { const r = this.scenario.rules?.closeBonus; return !!r && r.side === u.side && u.type === 'infantry' && (!r.nation || u.nation === r.nation); }
  _isBcf(u) { const r = this.scenario.rules; return r?.bcf === u.side && (!r.bcfNation || u.nation === r.bcfNation); }

  /** Armée française (Nations 7) : infanterie standard française. */
  _isFrenchInf(u) { const camp = this.scenario.rules?.frenchArmy; return !!u && (camp === u.side || camp === 'both') && ['fr', 'vichy'].includes(u.nation) && u.type === 'infantry' && !u.badge; }

  /**
   * Riposte du « Flegme britannique » (Théâtre méditerranéen p. 7) : 1 dé, protections du terrain ignorées.
   * Retourne true si une retraite de l'attaquant est en attente (ou si la partie est finie).
   */
  _riposte(t, u) {
    const faces = this.rollDice(this._gurkha(t) ? 2 : 1);
    const { hits, flags: rawFlags, reroll } = this._resolveDice(t, u, faces);
    const flags = Math.max(0, rawFlags - this._ignoredFlags(u));
    this._emit({ reroll, type: 'attack', attackerId: t.id, targetId: u.id, distance: 1, faces, hits, flags, riposte: true, from: { x: t.x, y: t.y }, to: { x: u.x, y: u.y }, attackerType: t.type });
    this._lose(u, Math.min(hits, u.figs), t.side);
    if (this.winner) return true;
    if (!this.units.includes(u) || !flags) return false;
    this._checkFlags({ kind: 'riposte', attackerId: t.id, targetId: u.id, flags, origin: { x: u.x, y: u.y }, dist: 1 });
    return true;
  }

  /**
   * Réponse à la proposition d'Embuscade (le défenseur joue ou non sa carte).
   * `dice` (tests) : faces forcées pour les dés de l'embuscade.
   */
  respondAmbush(play, dice) {
    const p = this.pending;
    this._assert(p?.type === 'ambushOffer', 'Pas d\'embuscade proposée');
    const u = this.unit(p.attackerId), t = this.unit(p.targetId);
    this.pending = p.resume ?? null;
    this.phase = p.resumePhase;
    const legal = this.legalTargets(u.id).find((x) => x.targetId === t.id);
    if (!play) return this._executeAttack(u, t, legal, p.forcedDice);
    const own = this._ambushCtx(t); // main du plateau de l'unité attaquée
    const i = own.hands[t.side].findIndex((c) => c.reaction === 'ambush');
    const [card] = own.hands[t.side].splice(i, 1);
    own.discard.push(card);
    if (this.ov) this._draw(t.side); // Overlord : carte remplacée dès que l'embuscade est résolue
    else own.ambushDraw.push(t.side); // carte : « À la fin du tour, piochez une carte en premier »
    this._emit({ type: 'ambush', side: t.side, card });
    return this._firstStrike(u, t, p.forcedDice, dice);
  }

  /** Le défenseur lance ses dés en premier, contre l'attaquant (terrain de l'attaquant compris) ; puis l'attaque continue s'il y a lieu. */
  _firstStrike(u, t, forcedDice, dice, bonus = 0) { return this._strikeBack(t, u, { kind: 'ambush', forcedDice }, dice, bonus); }

  /**
   * Pertes et drapeaux donnés par des dés lancés contre `t` par `u` (null : frappe ou mine).
   * `kind` : 'star' = l'étoile touche (Attaque aérienne, soutien hors-carte), 'barrage', 'mine'.
   * Tigre et voiture de commandement : les dés qui touchent sont relancés, il faut une grenade ; rien d'autre ne compte.
   */
  _resolveDice(u, t, faces, kind = null) {
    const on = { infantry: ['infantry', 'grenade'], armor: ['armor', 'grenade'], artillery: ['grenade'] }[t.type];
    // visibilité réduite (Compendium, Actions 27) : le symbole de l'unité ne touche qu'au contact (Tir de barrage et mines exceptés)
    if (this.scenario.rules?.lowVisibility && on.length > 1 && (u ? distance(u, t) > 1 : kind === 'star')) on.shift();
    const B = BADGES[u?.badge] ?? {}, TB = BADGES[t.badge] ?? {};
    if (TB.sniper && on.length > 1) on.shift(); // tireur d'élite : la grenade seule (et l'étoile quand elle touche l'infanterie)
    if (TB.naval) return { hits: faces.filter((f) => f === 'grenade' || (TB.craft && kind === 'star' && f === 'star')).length, flags: faces.filter((f) => f === 'flag').length, reroll: undefined }; // destroyer : la grenade seule
    if (B.starHits && (!B.starStill || this._still(u)) && (B.starHits.includes(t.type) || (TB.vehicle && B.starHits.includes('armor')))) on.push('star'); // mitrailleuse, armes antichars
    if (kind === 'star') on.push('star');
    if (TB.starVulnerable && kind !== 'mine' && u?.type !== 'infantry') on.push('star'); // chasseurs de chars
    const hits = faces.filter((f) => on.includes(f)).length;
    if (TB.tough) {
      const reroll = hits ? this.rollDice(hits) : undefined;
      return { hits: reroll?.includes('grenade') ? 1 : 0, flags: 0, reroll };
    }
    const mask = this._disguiseSaves(t, hits);
    return { hits: mask?.hits ?? hits, flags: faces.filter((f) => f === 'flag').length, reroll: mask?.reroll };
  }

  /** Retire les jetons « cible » posés sur l'unité ou par elle (elle bouge ou disparaît). */
  _dropMarks(u) {
    for (const [id, m] of Object.entries(this.marks)) if (id === u.id || m.unitId === u.id) delete this.marks[id];
  }

  _lose(unit, n, byWhom) {
    if (n <= 0) return;
    unit.figs -= n;
    if (unit.medalPerHit) this.medals[byWhom] += n * unit.medalPerHit; // navires de Longues-sur-Mer
    if (unit.figs > 0) this._trainHit(unit);
    this._emit({ type: 'casualty', unitId: unit.id, figs: n, remaining: unit.figs, unitType: unit.type });
    if (unit.figs <= 0) {
      this.units.splice(this.units.indexOf(unit), 1);
      this._bookKilled(unit, byWhom);
      this._dropMarks(unit);
      this._heroFalls(unit, byWhom);
      const barge = this.bargeAt(unit.x, unit.y); // l'unité coule avec sa barge (Compendium, Troupes 15)
      if (barge) { this.barges.splice(this.barges.indexOf(barge), 1); this._emit({ type: 'bargeLost', id: barge.id, x: unit.x, y: unit.y }); }
      let medal = unit.medalValue ?? 1;
      if (BADGES[unit.badge]?.vehicle) medal = ++this.vehicleKills[byWhom] % 3 === 0 ? 1 : 0; // camions, half-tracks : 1 médaille pour 3 détruits
      this.medals[byWhom] += medal;
      this._emit({ type: 'unitDestroyed', unitId: unit.id, x: unit.x, y: unit.y, medalFor: byWhom, medals: medal, unitType: unit.type });
      this._checkVictory();
    } else if (BADGES[unit.badge]?.support && unit.figs <= unit.maxFigs - BADGES[unit.badge].support) {
      // troisième perte d'une unité soutenue : la figurine de soutien et l'étoile sont retirées
      unit.badge = null; unit.maxFigs = DEFAULT_FIGURES[unit.type];
      this._emit({ type: 'supportLost', unitId: unit.id });
    }
  }

  _retreatOptions(t, flags) {
    const italian = this._isItalian(t); // Divisions motorisées : 1, 2 ou 3 hexagones par drapeau
    const perFlag = italian ? 3 : (BADGES[t.badge]?.retreatPerFlag ?? 1);
    const maxSteps = flags * perFlag;
    const edge = this.homeEdge[t.side];
    const aboard = !this.isNaval(t) && this.isAboard(t);
    const canEnter = (x, y, from) => {
      if (!isValid(x, y, this.dims) || this.unitAt(x, y) || this._planeBars(x, y, t.side)) return false;
      const cell = this.cell(x, y);
      const T = TERRAINS[cell.terrain];
      if (this.isNaval(t)) return this._navalStepOk(cell, t);
      if (aboard) return !!T.isSea && !this.bargeAt(x, y); // la barge recule en mer avec son passager
      if (T.isSea) return false;
      if (this._blocked(cell, t) || (T.noArtillery && t.type === 'artillery')) return false;
      if (this._bunkerForbidden(cell, t)) return false;
      if (!this._bankStepOk(from ?? t, { x, y }) || !this._bridgeEntryOk(from ?? t, { x, y })) return false;
      if (!this._mountainStepOk(from ?? t, { x, y }, this._onFoot(t) ? 'infantry' : 'armor')) return false;
      return !cell.obstacles.some((o) => OBSTACLES[o].infantryOnly && !this._onFoot(t));
    };
    if (this._train(t)) { // le long de la voie, en marche arrière
      const run = this._trainRun(t, 1, flags), last = run.at(-1);
      return { dests: last ? [last] : [], penalty: flags - run.length, longest: run.length };
    }
    const blockedInPlace = !!t.rooted || !!t.fixed || this._boatRiver(t, this.cell(t.x, t.y)) || (t.type === 'artillery' && this._inBunker(t)); // position dissimulée : ne bouge jamais
    const found = new Map(); // dest key → { x, y, steps, path }
    const r = this.scenario.rules ?? {};
    // Jour J : parachutistes et commandos reculent dans toutes les directions ; `retreatAnyEdge` : vers l'une ou l'autre ligne de départ
    const free = r.retreatAnyDir?.some((d) => d.side === t.side && (!d.badge || d.badge === t.badge));
    const dirs = !free && (r.retreatAnyEdge === t.side || this.boards?.some((b, i) => b.rules.retreatAnyEdge === t.side && this.onBoard(t, i))) ? ['top', 'bottom'] : [edge];
    const dfs = (pos, path, dir) => {
      if (path.length >= maxSteps) return;
      for (const nb of free ? neighbors(pos.x, pos.y, this.dims) : retreatNeighbors(pos.x, pos.y, dir, this.dims)) {
        if (!canEnter(nb.x, nb.y, pos)) continue;
        if (free && path.some((h) => h.x === nb.x && h.y === nb.y)) continue;
        const np = [...path, nb];
        const k = key(nb.x, nb.y);
        const prev = found.get(k);
        if ((!prev || prev.steps < np.length) && !this._planeStops(nb.x, nb.y, t.side)) found.set(k, { x: nb.x, y: nb.y, steps: np.length, path: np });
        dfs(nb, np, dir);
      }
    };
    if (!blockedInPlace) for (const d of dirs) dfs({ x: t.x, y: t.y }, [], d);
    let longest = 0;
    for (const f of found.values()) longest = Math.max(longest, f.steps);
    let dests;
    let penalty;
    if (italian) {
      dests = [...found.values()].filter((f) => f.steps >= Math.min(flags, longest));
      penalty = Math.max(0, flags - longest);
    } else if (perFlag > 1) {
      // Résistance : jusqu'à 3 hexagones par drapeau, au choix du défenseur
      dests = [...found.values()];
      penalty = longest === 0 ? flags : 0;
    } else {
      // On doit reculer le plus loin possible ; chaque hexagone manquant coûte 1 figurine
      dests = [...found.values()].filter((f) => f.steps === longest);
      penalty = flags - longest;
    }
    return { dests, penalty, longest };
  }

  /** Le propriétaire de l'unité attaquée choisit sa case de retraite (dest = {x,y} ou null). */
  chooseRetreat(dest) {
    const p = this.pending;
    this._assert(p?.type === 'retreat', 'Aucune retraite en attente');
    const t = this.unit(p.targetId);
    const a = this.unit(p.attackerId) ?? null;
    if (dest) {
      const choice = p.options.dests.find((d) => d.x === dest.x && d.y === dest.y);
      this._assert(choice, 'Retraite illégale');
      this._leaveHex(t);
      const barge = this.isNaval(t) ? null : this.bargeAt(t.x, t.y);
      this._emit({ type: 'retreat', unitId: t.id, path: choice.path, barge: barge?.id });
      if (barge) { barge.x = choice.x; barge.y = choice.y; }
      t.x = choice.x; t.y = choice.y;
      if (this._train(t)) this._trainMoved(t);
      this._enterHexNoStop(t);
      this._iceCheck(t, choice.path);
    }
    if (p.penalty > 0) {
      // Pas de retraite possible (ou incomplète) : une perte par hexagone non effectué
      this._lose(t, Math.min(p.penalty, t.figs), a?.side ?? other(t.side));
    }
    this.pending = null;
    this.phase = 'combat';
    if (this.winner) return;
    if (p.ambush) { t.fought = true; this.phase = 'combat'; this._updateObjectives(); return; } // l'attaquant a reculé : plus d'attaque
    if (p.keep) { this._updateObjectives(); return; } // position dissimulée : l'unité garde son combat
    if (p.strike) { this._continueStrike(); return; }
    if (p.air) { this._airNext(); return; }
    if (p.initiative) { this._updateObjectives(); this._ovNext(); return; }
    this._afterRetreat(a, p.origin, p.dist);
  }

  // Une unité qui bat en retraite n'est soumise à aucun effet de terrain, sauf les barbelés
  // qui restent posés (elle n'est pas « empêtrée » : seul l'hexagone d'arrivée compte pour l'unité).
  _enterHexNoStop(u) { u.inBarbed = false; }

  /** Après le combat : prise de terrain possible ? */
  _afterRetreat(attacker, origin, dist) {
    this.phase = 'combat';
    const vacated = !this.unitAt(origin.x, origin.y);
    const stillHere = this.units.includes(attacker);
    const furia = stillHere && vacated && dist === 1 && this._isFrenchInf(attacker) && !attacker.furiaUsed && !this.winner
      && this.units.some((e) => e.side !== attacker.side && distance(e, attacker) === 1);
    if (stillHere && vacated && dist === 1 && attacker.type !== 'artillery' && (furia || this._canTakeGround(attacker, origin))) {
      this.pending = { type: 'takeGround', unitId: attacker.id, to: origin, furia, ground: this._canTakeGround(attacker, origin) };
      this.phase = 'takeGround';
    }
    this._checkVictory();
  }

  _canTakeGround(u, to) {
    if (BADGES[u.badge]?.noTakeGround || u.noGround || u.rooted) return false; // une unité avec du matériel ne fait jamais de prise de terrain
    const cell = this.cell(to.x, to.y);
    const T = TERRAINS[cell.terrain];
    if (this._blocked(cell, u) || this.bargeAt(to.x, to.y)) return false;
    if (cell.cliff && this.scenario.rules?.cliffFrom && this._cliffSide(u) && !this._onFoot(u)) return false;
    if (cell.obstacles.some((o) => OBSTACLES[o].infantryOnly && !this._onFoot(u))) return false;
    if (this._bunkerForbidden(cell, u) || !this._bankStepOk(u, to) || !this._bridgeEntryOk(u, to)) return false;
    const bluff = this._bluff(u, to); // falaise : jamais ; escarpement : infanterie seulement
    return !bluff || (bluff === 'beach' && this._onFoot(u));
  }

  /** Accepte ou refuse la prise de terrain proposée. Les blindés peuvent alors percer. */
  /** Furia Francese : cibles d'une seconde attaque (au contact) à la place de la prise de terrain. */
  furiaTargets() {
    const p = this.pending;
    if (p?.type !== 'takeGround' || !p.furia) return [];
    const u = this.unit(p.unitId);
    return this.units.filter((e) => e.side !== u.side && distance(e, u) === 1);
  }
  /** Furia Francese : 1 dé, protections du terrain ignorées ; prise de terrain possible ensuite, pas de nouveau combat. */
  furiaAttack(targetId) {
    const t = this.unit(targetId);
    this._assert(this.furiaTargets().includes(t), 'Cible impossible pour la Furia Francese');
    const u = this.unit(this.pending.unitId);
    u.furiaUsed = true;
    this.pending = null; this.phase = 'combat';
    this._emit({ type: 'furia', unitId: u.id, targetId });
    return this._executeAttack(u, t, { targetId, distance: 1, dice: 1, noCover: true });
  }

  takeGround(accept) {
    const p = this.pending;
    this._assert(p?.type === 'takeGround', 'Pas de prise de terrain en attente');
    const u = this.unit(p.unitId);
    this.pending = null;
    this.phase = 'combat';
    if (!accept || p.ground === false) return;
    this._leaveHex(u);
    this._emit({ type: 'takeGround', unitId: u.id, from: { x: u.x, y: u.y }, to: p.to });
    u.x = p.to.x; u.y = p.to.y;
    this._enterHex(u);
    this._iceCheck(u, [p.to]);
    this._mineCheck(u);
    this._updateObjectives();
    if (!this.units.includes(u) || this.winner) return;
    if (u.heart) { // Au cœur du combat : un nouveau combat tout de suite, même si l'hexagone l'interdit
      Object.assign(u, { heart: false, cannotFight: false, extraAttack: true, banzai: false });
      this.pending = { type: 'breakthrough', unitId: u.id, heart: true };
      if (!this.legalTargets(u.id).length) this.declineBreakthrough();
      return;
    }
    // Percée de blindés : une seule fois par action de combat, et seulement si l'unité peut encore combattre
    // (infanterie soutenue : second combat, au contact seulement ; half-tracks et chasseurs de chars : jamais)
    const UB = BADGES[u.badge] ?? {};
    if ((u.type === 'armor' ? !UB.noOverrun : UB.overrun) && !u.breakthroughDone && !u.cannotFight) {
      u.extraAttack = true;
      // désert nord-africain : avancer d'un hexagone de plus (facultatif) avant de combattre de nouveau
      this.pending = { type: 'breakthrough', unitId: u.id, extraMove: !!this.scenario.rules?.desert && u.type === 'armor' };
    }
    // Les restrictions de déplacement/combat des terrains continuent à s'appliquer
  }

  /** Désert : hexagones où le blindé peut avancer d'un hexagone de plus pendant la percée. */
  overrunMoves() {
    const p = this.pending;
    if (p?.type !== 'breakthrough' || !p.extraMove) return [];
    const u = this.unit(p.unitId);
    this._movingType = u.type;
    return neighbors(u.x, u.y, this.dims).filter((nb) => isValid(nb.x, nb.y, this.dims) && this._stepLegal(u, [], nb) && !this._planeStops(nb.x, nb.y, u.side));
  }
  overrunMove(x, y) {
    const p = this.pending;
    this._assert(this.overrunMoves().some((h) => h.x === x && h.y === y), 'Avance impossible');
    const u = this.unit(p.unitId);
    this._leaveHex(u);
    this._emit({ type: 'move', unitId: u.id, from: { x: u.x, y: u.y }, path: [{ x, y }] });
    u.x = x; u.y = y;
    this._enterHex(u);
    this._iceCheck(u, [{ x, y }]);
    this._mineCheck(u);
    p.extraMove = false;
    this._updateObjectives();
    if (!this.units.includes(u) || u.cannotFight) { if (this.units.includes(u)) u.extraAttack = false; this.pending = null; }
  }

  /** Renonce à la percée de blindés. */
  declineBreakthrough() {
    if (this.pending?.type === 'breakthrough') {
      this.unit(this.pending.unitId).extraAttack = false;
      this.pending = null;
    }
  }

  // ---------------------------------------------------------------- cartes tactiques : frappes
  /** Cibles possibles de l'Attaque aérienne / du Tir de barrage (toute unité ennemie). */
  strikeCandidates() {
    return this.units.filter((u) => u.side !== this.turn && !u.camo && (!this.mb || this.onBoard(u, this.mb.i))); // une unité camouflée ne s'attaque qu'au contact
  }

  /** Les unités ciblées forment-elles un groupe d'unités adjacentes les unes aux autres ? */
  _connected(units) {
    if (units.length <= 1) return true;
    const seen = new Set([units[0].id]);
    const queue = [units[0]];
    while (queue.length) {
      const c = queue.pop();
      for (const o of units) if (!seen.has(o.id) && distance(c, o) === 1) { seen.add(o.id); queue.push(o); }
    }
    return seen.size === units.length;
  }

  /** Dés par hexagone de la frappe en cours (Tir de barrage 4 ; Attaque aérienne 2 Alliés / 1 Axe, sauf règle de scénario). */
  strikeDice() {
    const p = this.pending;
    const air = this.scenario.rules?.airPowerDice; // ex. Saint-Roche : 2 dés pour l'Axe, 1 pour les Alliés
    return p.kind === 'barrage' ? 4 : this.scenario.rules?.snowfall ? 1 : p.perHex ?? air?.[this.turn] ?? (this.scenario.rules?.airSuperiority ? (this.scenario.rules.airSuperiority === this.turn ? 2 : 1) : null) ?? (p.both || this.turn === 'allies' ? 2 : 1);
  }

  strikeValid(targetIds) {
    const p = this.pending;
    if (p?.type !== 'strike') return false;
    const ids = [...new Set(targetIds)];
    const ts = ids.map((id) => this.unit(id));
    if (!ts.length || ts.length > p.max || ts.some((t) => !t || t.side === this.turn || t.camo || (this.mb && !this.onBoard(t, this.mb.i)))) return false;
    if (p.section && !ts.some((t) => this.secsOf(t, this.turn).includes(p.section))) return false;
    return this._connected(ts);
  }

  /** Attaque aérienne (1 à 4 unités adjacentes) ou Tir de barrage (1 unité). `forcedDice` : liste de listes de faces (tests). */
  strike(targetIds, forcedDice) {
    const p = this.pending;
    this._assert(this.strikeValid(targetIds), p?.kind === 'barrage' ? 'Choisissez 1 unité ennemie' : 'Choisissez 1 à 4 unités ennemies adjacentes entre elles');
    const per = this.strikeDice();
    const queue = [];
    [...new Set(targetIds)].forEach((id, i) => {
      const t = this.unit(id);
      const faces = forcedDice?.[i] ?? this.rollDice(per);
      // une perte par symbole de l'unité et par grenade ; l'étoile ne touche qu'avec l'Attaque aérienne
      // (textes des cartes). Le terrain ne protège pas.
      const { hits, flags: raw, reroll } = this._resolveDice(null, t, faces, p.kind === 'airstrike' || p.star ? 'star' : 'barrage');
      const flags = raw + (p.kind === 'airstrike' && this.scenario.rules?.stukaSiren === this.turn ? hits : 0); // sirène des Stukas : chaque perte fait aussi reculer
      this._emit({ reroll, type: 'attack', attackerId: null, targetId: t.id, distance: 0, faces, hits, flags, strike: p.kind, to: { x: t.x, y: t.y } });
      this._lose(t, Math.min(hits, t.figs), this.turn);
      if (this.units.includes(t) && flags > 0) queue.push({ targetId: t.id, flags });
    });
    this.strikeQueue = queue;
    this.pending = null;
    this.phase = 'combat';
    if (!this.winner) this._continueStrike();
  }

  _continueStrike() {
    while (this.strikeQueue?.length) {
      const { targetId, flags } = this.strikeQueue.shift();
      const t = this.unit(targetId);
      if (!t) continue;
      // un drapeau ne peut pas être ignoré ici, sauf avec une carte Combat (Ténacité, Baroud d'honneur)
      this._checkFlags({ kind: 'strike', attackerId: null, targetId: t.id, flags, origin: { x: t.x, y: t.y }, dist: 0 });
      return; // la suite de la frappe reprend après la retraite
    }
    this._toCombat();
    this._updateObjectives();
  }

  // ---------------------------------------------------------------- Médecins & Mécaniciens
  woundedUnits() {
    const p = this.pending;
    const ok = (u) => !p?.multi || p.pool.star > 0 || p.pool[u.type] > 0; // Breakthrough : seulement celles que les dés restants peuvent soigner
    return this.units.filter((u) => u.side === this.turn && u.figs < u.maxFigs && !this.isNaval(u) && ok(u) && (!this.rule?.general || this.ovCommands(this.rule.general, u)));
  }

  /** Choisit l'unité soignée, lance les dés ; si une figurine revient, l'unité peut être activée. */
  chooseMedic(unitId, forcedDice) {
    const p = this.pending;
    this._assert(p?.type === 'medics', 'Pas de soin en cours');
    const u = this.unit(unitId);
    this._assert(u && u.side === this.turn && u.figs < u.maxFigs && !this.isNaval(u) && (!this.rule?.general || this.ovCommands(this.rule.general, u)), 'Choisissez une de vos unités qui a subi des pertes');
    if (p.multi) { // une figurine par dé : symbole de l'unité d'abord, étoile ensuite
      const f = p.pool[u.type] > 0 ? u.type : 'star';
      this._assert(p.pool[f] > 0, 'Aucun dé ne permet de soigner cette unité');
      p.pool[f]--;
      u.figs++;
      if (!p.healed.includes(u.id)) p.healed.push(u.id);
      this._emit({ type: 'heal', unitId: u.id, gain: 1, figs: u.figs });
      if (!this.woundedUnits().length) this._endMedics();
      return { faces: [f], gain: 1 };
    }
    const faces = forcedDice ?? this.rollDice(p.diceCount);
    const sym = u.type === 'artillery' ? 'grenade' : u.type;
    const gain = Math.min(u.maxFigs - u.figs, faces.filter((f) => f === sym || f === 'star').length);
    u.figs += gain;
    this._emit({ type: 'heal', unitId: u.id, faces, gain, figs: u.figs });
    this.pending = null;
    if (gain > 0) {
      this.rule = { filter: null, only: [u.id] };
      this.orders = { left: 0, center: 0, right: 0, any: 1 };
      this.phase = 'activate';
    } else {
      this._toCombat(); // rien à faire : il ne reste qu'à terminer le tour
    }
    return { faces, gain };
  }

  /** Breakthrough : toutes les unités soignées peuvent être activées. */
  _endMedics() {
    const { healed } = this.pending;
    this.pending = null;
    if (!healed.length) { this._toCombat(); return; }
    this.rule = { filter: null, only: healed };
    this.orders = { left: 0, center: 0, right: 0, any: healed.length };
    this.phase = 'activate';
  }

  /** Médecins & Mécaniciens sans unité blessée : la carte est perdue. (Breakthrough : on peut aussi s'arrêter de soigner.) */
  skipMedics() {
    if (this.pending?.multi) { this._endMedics(); return; }
    this._assert(this.pending?.type === 'medics' && this.woundedUnits().length === 0, 'Action impossible');
    this.pending = null;
    this._toCombat();
  }

  // ---------------------------------------------------------------- fin de tour
  endTurn() {
    this._assert(['combat', 'move', 'activate', 'takeGround'].includes(this.phase), 'Impossible de finir le tour maintenant');
    this._assert(!this.canAirAttack(), 'Résolvez d\'abord l\'attaque de votre avion');
    if (this.pending?.type === 'breakthrough') this.declineBreakthrough();
    if (this.pending?.type === 'takeGround') this.takeGround(false);
    const side = this.turn;
    if (this.ov) { this._ovEndTurn(side); return; }
    if (this.mb) { this._mbNext(); return; } // combats finis sur cette carte : la suivante, puis la fin du tour
    const card = this.playedCard;
    if (card) {
      this.discard.push(card.counterCard ?? card.base ?? card); // Contre-attaque : c'est la carte Contre-attaque qui est défaussée
      this.lastPlayed[side] = { card, chosenSection: this.rule?.chosenSection ?? null };
    }
    if (card?.effect === 'heroic' && !this.scenario.rules?.noReshuffle) { // mélanger pioche et défausse
      this.deck = this.rng.shuffle([...this.deck, ...this.discard].map((c) => (c.base && c.base.id === c.id ? c.base : c)));
      this.discard = [];
    }
    this.pending = null;
    this.turnsPlayed[side]++;
    this._combatEndTurn(side, !!card?.drawTwo);
    this._airEndTurn(side, card);
    this._smokeEnd(side);
    if (this.special?.noDraw) { this.special.noDraw = false; this._finishTurn(side); return; } // pont détruit à coup sûr : aucune carte piochée
    // Embuscade jouée pendant ce tour : son joueur pioche en premier
    for (const s of this.ambushDraw.splice(0)) { this._draw(s); if (this.winner) return; }
    if (card?.drawTwo) { // Reconnaissance : 2 cartes piochées, on en garde une
      const cards = [this._take(side), this._take(side)].filter(Boolean);
      if (cards.length === 2) {
        this.pending = { type: 'drawChoice', side, cards };
        this.phase = 'drawChoice';
        return;
      }
      if (cards.length === 1) this.hands[side].push(cards[0]);
    } else {
      this._draw(side);
    }
    this._finishTurn(side);
  }

  /** Pioche une carte. `rules.redrawCards` {side, effects} : ce camp défausse ces cartes et en tire une autre (Vercors). */
  _take(side = null) {
    const no = this.scenario.rules?.redrawCards;
    for (let i = 0; i < 200; i++) {
      const c = this._takeOne();
      if (!c || no?.side !== side || !no.effects.includes(c.effect)) return c && this._asFor(side, c);
      this.discard.push(c);
    }
    return null;
  }
  _takeOne() {
    if (this.deck.length === 0) {
      if (this.scenario.rules?.noReshuffle) { this._deckOut(); return null; }
      if (this.discard.length === 0) return null;
      this.deck = this.rng.shuffle(this.discard.map((c) => (c.base && c.base.id === c.id ? c.base : c)));
      this.discard = [];
    }
    return this.deck.pop();
  }

  /** Reconnaissance : garder une des deux cartes piochées, défausser l'autre. */
  chooseDraw(cardId) {
    const p = this.pending;
    this._assert(p?.type === 'drawChoice', 'Pas de choix de carte en cours');
    const keep = p.cards.find((c) => c.id === cardId);
    this._assert(keep, 'Carte inconnue');
    for (const c of p.cards) { if (c === keep) this.hands[p.side].push(c); else this.discard.push(c); }
    this.pending = null;
    if (this.mb) { this._mbEndTurn(); return; }
    this._finishTurn(p.side);
  }

  _checkInstantWin(side) {
    const w = this.scenario.rules?.instantWin;
    if (!w || w.side !== side || this.winner) return;
    const n = w.hexes.filter(([x, y]) => this.unitAt(x, y)?.side === side).length;
    if (n >= w.count) {
      this.winner = side; this.phase = 'over';
      this._emit({ type: 'victory', side, reason: 'instantWin' });
    }
  }

  _finishTurn(side) {
    this._checkInstantWin(side);
    if (this.winner) return;
    if (this.scenario.paradrop?.turn === this.turnsPlayed[side] && this.scenario.paradrop.side === side) this._paradrop(this.scenario.paradrop); // l'unité posée ne bouge ni ne combat ce tour-ci
    if (this.scenario.rules?.noReshuffle && this.deck.length === 0) { this._deckOut(); return; }
    // cartes supplémentaires prévues par le scénario (ex. Allemands de Pegasus Bridge)
    const extra = (this.drawPerTurn[side]?.[this.turnsPlayed[side] - 1] ?? 1) - 1;
    for (let i = 0; i < extra; i++) this._draw(side);
    this.playedCard = null; this.orders = null; this.pending = null; this.rule = null; this.reinf = null;
    for (const u of this.units) Object.assign(u, this._freshFlags(), { breakthroughDone: false });
    this._resetCombatTurn();
    this._returnBarges();
    this.turn = other(side);
    this.turnCount++;
    this.phase = 'play';
    this._emit({ type: 'turnEnd', next: this.turn });
    // médailles « en début de tour » : gagnées si la condition est remplie au début du tour du camp
    for (const o of this.objectives) if (o.turnStart && o.side === this.turn && this._objOccupied(o, o.side)) o.armed = true;
    this._airStartTurn();
    this._updateObjectives();
    this._nightRoll();
    this._reinforceRoll();
  }

  // ---------------------------------------------------------------- renforts aux dés (Défense d'Arras)
  /** Règle `reinforceRoll` {side, nation, unless: 'ahead'} : avant de jouer sa carte, le camp lance 1 dé. */
  _reinforceRoll() {
    const r = this.scenario.rules?.reinforceRoll;
    if (!r || r.side !== this.turn || this.winner) return;
    if (this.medalCount(r.side) > this.medalCount(other(r.side))) return; // strictement plus de médailles : pas de renfort
    const [face] = this.rollDice(1);
    const unitType = { infantry: 'infantry', armor: 'armor', star: 'artillery' }[face] ?? null;
    const hexes = this.reinforceHexes(r.side);
    this._emit({ type: 'reinforceRoll', side: r.side, face, unitType: hexes.length ? unitType : null });
    if (!unitType || !hexes.length) return;
    this.pending = { type: 'reinforce', side: r.side, unitType };
    this.phase = 'reinforce';
  }
  /** Hexagones libres de la ligne de départ du camp. */
  reinforceHexes(side = this.pending?.side) {
    const y = this.homeEdge[side] === 'top' ? 0 : this.rows - 1;
    return this.hexes.filter((h) => h.y === y && !this.unitAt(h.x, h.y) && !this.planeAt(h.x, h.y) && !this._seaOrImpassable(h.x, h.y));
  }
  placeReinforcement(x, y) {
    const p = this.pending;
    this._assert(p?.type === 'reinforce', 'Pas de renfort à placer');
    this._assert(this.reinforceHexes(p.side).some((h) => h.x === x && h.y === y), 'Hexagone impossible pour le renfort');
    const r = this.scenario.rules.reinforceRoll;
    const figs = DEFAULT_FIGURES[p.unitType];
    const u = { id: `${p.side[0]}r${this.turnCount}`, side: p.side, type: p.unitType, badge: null, nation: r.nation ?? null, medalValue: 1,
      x, y, figs, maxFigs: figs, ...this._freshFlags() };
    this.units.push(u);
    this.pending = null; this.phase = 'play';
    this._emit({ type: 'reinforcement', unitId: u.id, side: u.side, unitType: u.type, x, y });
    this._updateObjectives();
  }

  // ---------------------------------------------------------------- Jour J : contrôle des villages, plages, ponts, sections
  /**
   * Objectifs calculés (champ `control`) ajoutés à this.objectives :
   *   rules.villageControl {allied:[[x,y]], steps:[3,5]} : l'Axe tient tous les villages au départ (sauf `allied`) et une médaille
   *     par palier ; chaque palier atteint par les Alliés fait passer la médaille dans leur camp (Actions 29).
   *   rules.beachControl {sections?, medals:{allies:2,axis:1}} : par section, l'Axe tant qu'une de ses unités est sur la plage ou à côté (Actions 30).
   *   rules.bridgeControl {side, hexes:[[x,y]], medals} : unité sur le pont ou à côté, sans ennemi sur le pont ni à côté (Actions 32).
   *   rules.sectionPresence {side, of} : médaille de `side` tant que `of` n'a pas d'unité dans chacune des 3 sections.
   */
  _initControl(r, zone = null) { // `zone` : rang d'une des cartes du Jour J réunies
    const add = (o) => this.objectives.push({ x: -1, y: -1, hexes: [], medals: 1, permanent: false, claimed: false, hidden: true, ...o, ...(zone === null ? {} : { id: `${this.boards[zone].id}:${o.id}`, name: `${this.boards[zone].name} : ${o.name}`, zone }) });
    const at = ([x, y]) => ({ x, y }), here = (c) => zone === null || this.onBoard(c, zone);
    const secs = (c) => (zone === null ? sectionsFor(c.x, c.y, 'bottom', this.dims) : this.boardSections(c, zone));
    if (zone === null) this.villages = null;
    if (r.villageControl) {
      this.villages ??= {};
      for (const c of this.board.values()) if (here(c) && ['village', 'church'].includes(c.terrain)) this.villages[key(c.x, c.y)] = 'axis';
      for (const [x, y] of r.villageControl.allied ?? []) this.villages[key(x, y)] = 'allies';
      const hexes = Object.keys(this.villages).map((k) => at(k.split(',').map(Number))).filter(here);
      for (const n of r.villageControl.steps ?? [3, 5]) for (const side of ['axis', 'allies']) add({ id: `village-${n}-${side}`, name: 'Contrôle des villages', control: 'village', side, count: n, hexes });
      this._trackVillages();
    }
    if (r.beachControl) {
      for (const sec of r.beachControl.sections ?? ['left', 'center', 'right']) {
        const hexes = [...this.board.values()].filter((c) => this._isBeachHex(c) && secs(c).includes(sec)).map((c) => ({ x: c.x, y: c.y }));
        if (!hexes.length) continue;
        const name = `Plage (${{ left: 'gauche', center: 'centre', right: 'droite' }[sec]} du plateau)`;
        for (const side of ['axis', 'allies']) add({ id: `beach-${sec}-${side}`, name, control: 'beach', section: sec, side, hexes, medals: r.beachControl.medals?.[side] ?? { allies: 2, axis: 1 }[side] });
      }
    }
    if (r.bridgeControl) for (const h of r.bridgeControl.hexes) add({ id: `bridge-${h}`, name: 'Contrôle du pont', control: 'bridge', side: r.bridgeControl.side ?? 'allies', hexes: [at(h)], medals: r.bridgeControl.medals ?? 1, hidden: false });
    if (zone === null) this._initExtraControl(r, add);
    if (r.sectionPresence) add({ id: 'sections', name: 'Présence dans les trois sections', control: 'sections', side: r.sectionPresence.side, of: r.sectionPresence.of });
  }
  _isBeachHex(c) { const T = TERRAINS[c.terrain]; return !!T.isBeach && !T.coast; } // le littoral et l'embouchure ne sont pas de la plage

  /** Un village occupé change de camp ; il reste à ce camp quand l'unité s'en va. */
  _trackVillages() {
    if (!this.villages) return;
    for (const u of this.units) { const k = key(u.x, u.y); if (u.figs > 0 && this.villages[k]) this.villages[k] = u.side; }
  }
  villageCount(side, hexes = null) { return hexes ? hexes.filter((h) => this.villages[key(h.x, h.y)] === side).length : Object.values(this.villages ?? {}).filter((s) => s === side).length; }

  _controlHeld(o) {
    const near = (h, side) => this.units.some((u) => u.side === side && distance(u, h) <= 1);
    switch (o.control) {
      case 'village': return (this.villageCount('allies', o.hexes) >= o.count) === (o.side === 'allies');
      case 'beach': return o.hexes.some((h) => near(h, 'axis')) === (o.side === 'axis');
      case 'bridge': return near(o.hexes[0], o.side) && !near(o.hexes[0], other(o.side));
      case 'sections': return !['left', 'center', 'right'].every((s) => this.units.some((u) => u.side === o.of && (o.zone === undefined ? sectionsFor(u.x, u.y, 'bottom', this.dims) : this.boardSections(u, o.zone)).includes(s)));
      default: return this._extraControlHeld(o);
    }
  }
  /** Hexagones à prendre pour ces objectifs (utilisé par l'IA). */
  controlGoals(side) {
    const out = this._extraGoals(side);
    for (const [k, s] of Object.entries(this.villages ?? {})) if (s !== side) { const [x, y] = k.split(',').map(Number); out.push({ x, y, side, medals: 0.5 }); }
    for (const o of this.objectives) if (o.control === 'beach' && o.side === side && side === 'axis' && !this._controlHeld(o)) for (const h of o.hexes) out.push({ ...h, side, medals: o.medals });
    for (const o of this.objectives) if (o.control === 'bridge' && o.side === side && !this._controlHeld(o)) out.push({ ...o.hexes[0], side, medals: o.medals });
    return out;
  }

  // ---------------------------------------------------------------- Jour J : renforts terrestres (Actions 28)
  /**
   * Règle `reinforcements` {allies:{...}, axis:{...}}, par camp : `entry` [[x,y]] = pions Entry, `near` = arrivée à côté d'une unité amie,
   * `barges` = sur une barge vide, `funnies` = Funnies permis, `beach` = arrivée par la plage quand deux sections voisines sont contrôlées, `only` = unités permises, `nation`.
   */
  _rollReinforcements(side, recon) {
    this.reinf = null;
    if (!this._reinfZones(side).length) return;
    if (this.reinfDenied === side) { this.reinfDenied = null; this._emit({ type: 'reinforceDenied', side }); return; }
    const faces = this.rollDice(this.hands[side].length + 1 + (recon ? 2 : 0));
    const n = (f) => faces.filter((x) => x === f).length;
    this.reinf = { side, pool: { infantry: n('infantry'), armor: n('armor'), grenade: n('grenade'), star: n('star') }, flags: n('flag'), n: 0, ...(this.mb ? { tag: this.mb.i } : {}) };
    this._emit({ type: 'reinforceDice', side, faces, flags: this.reinf.flags });
  }
  /** Reste-t-il un renfort à placer ou une unité à déplacer grâce à un drapeau ? */
  reinforcementsLeft() {
    const r = this.reinf;
    return (this.moveOrdersLeft() > 0 && this.units.some((u) => this.canFlagMove(u))) || (this.ov?.reinfs ? this.ovReinfChoices().length > 0 : !!r && this.reinforcementOptions().length > 0);
  }
  /** Fin des ordres d'une carte sans déplacement : on passe quand même par la phase de déplacement s'il y a des renforts. */
  _toCombat() { if (this.ov) this._ovNext(); else if (this.mb) this._mbNext(); else this.phase = this.reinforcementsLeft() ? 'move' : 'combat'; }

  /** Unités qu'on peut appeler maintenant : [{ id, name, type, badge, hexes:[{x,y,cost}] }]. */
  reinforcementOptions(r = this.reinf) {
    if (!r || this.winner) return [];
    const zones = this._reinfZones(r.side, r);
    if (zones.length === 1) return this._zoneOptions(r, zones[0]);
    const all = new Map(); // deux cartes voisines (général du centre) : les hexagones des deux
    for (const z of zones) for (const o of this._zoneOptions(r, z)) {
      const had = all.get(o.id);
      if (!had) all.set(o.id, o); else for (const h of o.hexes) if (!had.hexes.some((q) => q.x === h.x && q.y === h.y)) had.hexes.push(h);
    }
    return [...all.values()];
  }
  _zoneOptions(r, { conf, i: zone }) {
    const pay = (c) => Object.entries(c).every(([f, n]) => r.pool[f] >= n);
    if (!pay({ star: 1 })) return []; // tout renfort coûte au moins une étoile
    const out = [];
    for (const std of REINFORCEMENTS) {
      const o = { ...std, ...(conf.override?.[std.id] ?? {}) }; // ex. artillerie parachutée : à côté d'une unité amie
      if ((o.side && o.side !== r.side) || (conf.only && !conf.only.includes(o.id)) || (o.funnies && !conf.funnies)) continue;
      if (o.max && this.units.filter((u) => u.side === r.side && u.badge === o.badge && (zone === null || this.onBoard(u, zone))).length >= o.max) continue;
      // façons de payer, de la moins chère à la plus chère ; 5 étoiles : l'unité arrive aussi à côté d'une unité amie
      const ways = [[o.cost, false], [o.only5 ? null : ANY_COST, false], [ANY_NEAR_COST, true]].filter(([c]) => c && pay(c));
      const hexes = new Map();
      for (const [cost, near] of ways) for (const h of this._reinforceHexesFor(o, conf, near, r, zone)) if (!hexes.has(key(h.x, h.y))) hexes.set(key(h.x, h.y), { ...h, cost });
      if (hexes.size) out.push({ ...o, hexes: [...hexes.values()] });
    }
    return out;
  }
  _reinforceHexesFor(o, conf, anyNear, r = this.reinf, zone = null) {
    const side = r.side;
    const ghost = { type: o.type, badge: o.badge ?? null, side };
    const friend = (h) => this.units.some((u) => u.side === side && distance(u, h) === 1);
    const entry = (h) => (conf.entry ?? []).some(([x, y]) => x === h.x && y === h.y);
    const beach = conf.beach ? this._landingSections(side, zone) : [];
    const landing = (c) => !!TERRAINS[c.terrain].isBeach && (zone === null ? sectionsFor(c.x, c.y, 'bottom', this.dims) : this.boardSections(c, zone)).some((s) => beach.includes(s));
    return [...this.board.values()].filter((c) => {
      if (zone !== null && (!this.onBoard(c, zone) || (r.to && !this.ovCommands(r.to, { x: c.x, y: c.y, side })))) return false; // plateaux réunis : sur sa carte, chez son général
      if (conf.barges && !o.place && !this.unitAt(c.x, c.y) && this.bargeAt(c.x, c.y)) return true;
      if (this.unitAt(c.x, c.y) || this.planeAt(c.x, c.y) || this._seaOrImpassable(c.x, c.y) || this._bunkerForbidden(c, ghost)) return false;
      if (o.type === 'artillery' && TERRAINS[c.terrain].noArtillery) return false;
      if (this._blocked(c, ghost)) return false;
      if (!this._onFoot(ghost) && (TERRAINS[c.terrain].mountain || c.obstacles.some((x) => OBSTACLES[x].infantryOnly))) return false;
      if (anyNear && friend(c)) return true;
      if (o.place === 'forest') return c.terrain === 'forest' && friend(c);
      if (o.place === 'near') return friend(c);
      if (o.place === 'supply') return this.villages?.[key(c.x, c.y)] === side || (o.id === 'truck' && !!TERRAINS[c.terrain].coast);
      return entry(c) || landing(c) || (!!conf.near && friend(c));
    }).map((c) => ({ x: c.x, y: c.y }));
  }
  /** Sections de plage contrôlées, s'il y en a deux voisines (sinon aucune). */
  _landingSections(side, zone = null) {
    const held = this.objectives.filter((o) => (zone === null || o.zone === zone) && o.control === 'beach' && o.side === side && this._controlHeld(o)).map((o) => o.section);
    return ['left', 'center', 'right'].filter((s, i, all) => held.includes(s) && (held.includes(all[i - 1]) || held.includes(all[i + 1])));
  }

  /** Appelle une unité de renfort pendant la phase de déplacement ; elle ne peut plus bouger ce tour-ci. */
  callReinforcement(id, x, y) {
    this._assert(this.phase === 'move' && !!this.reinf, 'Pas de renfort à placer');
    const o = this.reinforcementOptions().find((q) => q.id === id);
    const h = o?.hexes.find((q) => q.x === x && q.y === y);
    this._assert(h, 'Renfort impossible ici');
    const r = this.reinf;
    for (const [f, n] of Object.entries(h.cost)) r.pool[f] -= n;
    const figs = o.figs ?? BADGES[o.badge]?.figures ?? DEFAULT_FIGURES[o.type];
    const u = { id: `${r.side[0]}d${this.turnCount}n${r.tag ?? ''}${++r.n}`, side: r.side, type: o.type, badge: o.badge ?? null,
      nation: o.nation ?? this._reinfZones(r.side, r).find((z) => z.i === null || this.onBoard({ x, y }, z.i)).conf.nation ?? null, medalValue: 1, ...(this.mb ? { by: this.mb.i } : {}),
      x, y, figs, maxFigs: figs, ...this._freshFlags(), activated: true, moved: 1, deployed: true };
    this.units.push(u);
    this._enterHex(u);
    // pas de combat à côté d'un ennemi, ni pour l'artillerie (sauf mobile)
    if (this._adjacentEnemy(u) || (u.type === 'artillery' && !BADGES[u.badge]?.mobile)) u.cannotFight = true;
    this._emit({ type: 'reinforcement', unitId: u.id, side: u.side, unitType: u.type, x, y, name: o.name });
    this._updateObjectives();
    return u;
  }

  /** Ordres de déplacement restants : ceux de la carte Breakthrough, puis les drapeaux du jet de renforts (Jour J p. 5 : ils s'ajoutent). */
  moveOrdersLeft() { return (this.rule?.moves ?? 0) + (this.ov?.reinfs ? this.ov.reinfs.reduce((n, r) => n + r.flags, 0) : this.reinf?.flags ?? 0); }
  /** Ordre de déplacement : une unité non activée peut se déplacer, sans combattre. */
  canFlagMove(u) { return !!u && u.side === this.turn && !u.activated && this.mbMine(u) && (this.ov?.reinfs ? !!this._ovFlagRoll(u) : this.moveOrdersLeft() > 0); }
  flagMoves(unitId) {
    const u = this.unit(unitId);
    return this.phase === 'move' && this.canFlagMove(u) ? [...this.reachable(unitId).values()] : [];
  }
  flagMove(unitId, x, y) {
    const u = this.unit(unitId);
    this._assert(this.flagMoves(unitId).some((h) => h.x === x && h.y === y), 'Déplacement impossible');
    if (this.rule?.moves > 0) this.rule.moves--;
    else if (this.ov?.reinfs) this._ovFlagRoll(u).flags--;
    else this.reinf.flags--;
    if (this.mb) u.by = this.mb.i;
    u.activated = true; u.moveOnly = true; u.cannotFight = true;
    return this.move(unitId, x, y);
  }

  // ---------------------------------------------------------------- camions et half-tracks : renforcement d'effectif (Actions 24)
  resupplyTargets(unitId) {
    const u = this.unit(unitId);
    if (this.phase !== 'combat' || this.pending || !u?.activated || !this.mbMine(u) || u.fought || u.deployed || u.moveOnly || !BADGES[u.badge]?.resupply || this.scenario.rules?.noResupply) return [];
    return this.units.filter((t) => t.side === u.side && t !== u && distance(t, u) === 1 && t.figs < t.maxFigs && t.maxFigs > 1 && !t.fought);
  }
  /** Le véhicule quitte le plateau (sans médaille) et rend une figurine ; l'unité renforcée ne combat pas ce tour-ci. */
  resupply(unitId, targetId) {
    const t = this.unit(targetId);
    this._assert(this.resupplyTargets(unitId).includes(t), "Renforcement d'effectif impossible");
    const u = this.unit(unitId);
    t.figs += 1; t.cannotFight = true;
    u.figs -= 1; u.fought = true;
    if (u.figs <= 0) { this._leaveHex(u); this.units.splice(this.units.indexOf(u), 1); }
    this._emit({ type: 'resupply', unitId: t.id, byId: u.id, figs: t.figs });
    this._updateObjectives();
  }

  /** Médailles à gagner : les mêmes pour tous, ou par camp (`medalsBySide`, Valchevrière). */
  medalsNeeded(side) { return this.scenario.medalsBySide?.[side] ?? this.medalsToWin; }

  /** Médaille obligatoire (`mustHold` {side, id}, défense des Pas) : sans elle, ce camp ne peut pas gagner. */
  _mustHoldOk(side) {
    if (this.scenario.rules?.mustExit?.side === side && !this.special.exited[side]) return false; // au moins une unité doit être sortie
    const m = this.scenario.rules?.mustHold;
    return !m || m.side !== side || this.objectivesHeld(side).some((o) => o.id === m.id);
  }
  _checkVictory() {
    if (this.scenario.rules?.instantWin?.now) this._checkInstantWin(this.scenario.rules.instantWin.side); // sans attendre la fin du tour
    this._trackVillages();
    this._trackHq();
    this._trackDam();
    for (const o of this.objectives) if (o.turnStart && o.armed && !this._objOccupied(o, o.side)) o.armed = false;
    for (const side of ['allies', 'axis']) {
      if (this.medalCount(side) >= this.medalsNeeded(side) && this._mustHoldOk(side) && !this.winner) {
        this.winner = side;
        this.phase = 'over';
        this._emit({ type: 'victory', side });
      }
    }
  }

  _assert(cond, msg) {
    if (!cond) throw new Error(msg);
  }
}

installCombatCards(Game);
installSpecialRules(Game);
installExtraRules(Game);
installAir(Game);
installOverlord(Game);
installCampaignRules(Game);
installMultiBoard(Game);
