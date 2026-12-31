// Règles Overlord (rules.overlord), sur le plateau de 26 × 9 hexagones : un commandant en chef et trois généraux par camp.
// Sources : « Opération Overlord », p. 3-7, et « Mémoire 44 Overlord, supplément de règles », p. 2-6.
// Un joueur (ou l'IA) tient tous les rôles de son camp (Opération Overlord p. 3).
//
// Tour : 1 à 3 cartes données par le commandant en chef (`giveOrders`) ; la carte du commandant d'abord, puis celles des généraux ;
// un général sans carte peut lancer un dé (`initiative`) ; tous les déplacements, puis tous les combats ; 2 cartes piochées.
// État : this.ov { queue, plays, last, used, gung }. Méthodes ajoutées à Game.prototype. Sans la règle, rien ne change.

import { sectionsFor, halfSections } from './hex.js';

const other = (s) => (s === 'allies' ? 'axis' : 'allies');
export const GENERALS = ['left', 'center', 'right'];
const FLIP = { left: 'right', right: 'left', center: 'center', chief: 'chief' };
/** Cartes Tactiques jouées par le commandant en chef lui-même (supplément p. 6). */
const CHIEF = new Set(['airstrike', 'barrage', 'heroic']);
const dirs = (card) => GENERALS.filter((s) => (card.orders?.[s] ?? 0) > 0);

const methods = {
  _initOverlord() {
    this.ov = this.scenario.rules?.overlord ? { queue: [], plays: [], last: { allies: [], axis: [] }, used: {}, gung: false } : null;
  },
  /** Demi-sections (0 à 5, de gauche à droite du plateau) d'un général, vues depuis son camp. */
  ovHalves(general, side = this.turn) {
    const i = GENERALS.indexOf(this.homeEdge[side] === 'top' ? FLIP[general] : general);
    return [2 * i, 2 * i + 1];
  },
  /** L'unité est-elle sous les ordres de ce général ? */
  ovCommands(general, u) { return sectionsFor(u.x, u.y, this.homeEdge[u.side], this.dims).includes(general); },
  ovUnits(general, side = this.turn) { return this.units.filter((u) => u.side === side && this.ovCommands(general, u)); },

  // ---------------------------------------------------------------- cartes données
  /** Ordres adverses du tour précédent que la Contre-attaque peut copier : [{ i, to, card }]. */
  ovCounters(side = this.turn) { return this.ov.last[other(side)].map((p, i) => ({ i, to: FLIP[p.to], card: p.card })); },
  /**
   * Façons de jouer une carte : [{ id, to, asBarrage?, asAirstrike?, src? }].
   * `to` : 'left' | 'center' | 'right' (général) ou 'chief' (commandant en chef).
   */
  ovWays(card, side = this.turn) {
    if (!card || card.reaction) return [];
    if (card.effect === 'counter') return this.ovCounters(side).map((c) => ({ id: card.id, to: c.to, src: c.i }));
    if (CHIEF.has(card.effect)) return [{ id: card.id, to: 'chief' }];
    if (card.kind !== 'section') return GENERALS.map((to) => ({ id: card.id, to }));
    const out = dirs(card).map((to) => ({ id: card.id, to }));
    if (this.canReconBarrage(side, card)) out.push({ id: card.id, to: 'chief', asBarrage: true });
    if (this.canReconAirstrike(side, card)) out.push({ id: card.id, to: 'chief', asAirstrike: true });
    return out;
  },
  /** Nombre de cartes que l'on peut donner ce tour-ci : 3 au plus, en gardant toujours une carte en main. */
  ovMax(side = this.turn) { return Math.max(1, Math.min(3, this.hands[side].length - 1)); },
  /** Pourquoi ces cartes ne peuvent pas être données ensemble (null : c'est permis). */
  ovError(plays, side = this.turn) {
    if (plays.length > this.ovMax(side)) return `${this.ovMax(side)} carte(s) au plus : le commandant en chef en garde toujours une en main`;
    const seen = new Set(), by = {};
    for (const p of plays) {
      const card = this.hands[side].find((c) => c.id === p.id);
      if (!card || seen.has(p.id)) return 'Carte absente de la main';
      seen.add(p.id);
      const same = (w) => w.to === p.to && !!w.asBarrage === !!p.asBarrage && !!w.asAirstrike === !!p.asAirstrike && (w.src ?? null) === (p.src ?? null);
      if (!this.ovWays(card, side).some(same)) return 'Cette carte ne peut pas être donnée à ce général';
      const src = p.src !== undefined ? this.ov.last[other(side)][p.src].card : card;
      if (src.effect === 'heroic' && plays.length > 1) return 'Action héroïque : aucune autre carte pendant ce tour';
      (by[p.to] ??= []).push(card);
    }
    if (by.chief?.length > 1) return 'Le commandant en chef ne joue qu\'une carte lui-même';
    for (const g of GENERALS) {
      const l = by[g] ?? [];
      if (l.length > 2) return 'Un général reçoit 2 cartes au plus';
      if (l.length === 2 && l.some((c) => c.kind !== 'section' || dirs(c).length !== 1)) return 'Un général ne reçoit 2 cartes que si ce sont deux cartes Section d\'une seule section';
    }
    return null;
  },
  ovCanGive(side = this.turn) { return this.hands[side].some((c) => this.ovWays(c, side).length); },

  /** Le commandant en chef donne ses cartes ; elles se jouent aussitôt, l'une après l'autre. */
  giveOrders(plays) {
    this._assert(this.ov && this.phase === 'play', 'Ce n\'est pas le moment de donner des cartes');
    this._assert(plays.length || !this.ovCanGive(), 'Donnez au moins une carte');
    const err = this.ovError(plays);
    this._assert(!err, err);
    const side = this.turn, ov = this.ov;
    const list = plays.map((p) => {
      const [base] = this.hands[side].splice(this.hands[side].findIndex((c) => c.id === p.id), 1);
      let card = { ...base, base }, halves = null;
      if (p.src !== undefined) {
        const src = ov.last[other(side)][p.src];
        card = { ...src.card, id: base.id, base, drawTwo: false, name: `Contre-attaque : ${src.card.name}` };
        halves = src.halves; // la contre-attaque a lieu dans la section d'en face
      } else if (p.asBarrage) card = { ...card, effect: 'barrage', kind: 'tactic', orders: {}, drawTwo: false, starHits: !this.scenario.rules.reconBarrage, name: 'Reconnaissance (Tir de barrage)' };
      else if (p.asAirstrike) card = { ...card, effect: 'airstrike', kind: 'tactic', orders: {}, drawTwo: false, name: 'Reconnaissance (Attaque aérienne)', ...(this.scenario.rules?.blitz ? { airSection: dirs(base)[0], airDice: 1 } : {}) };
      return { to: p.to, card, halves };
    });
    const rank = (p) => ['chief', ...GENERALS].indexOf(p.to);
    list.sort((a, b) => rank(a) - rank(b));
    ov.plays = list;
    ov.used = {};
    ov.gung = this.scenario.rules?.gungHo === side;
    ov.queue = [];
    list.forEach((p, i) => {
      if (p.card.effect !== 'heroic') { ov.queue.push({ i, to: p.to }); return; }
      for (const to of GENERALS) if (this.ovUnits(to).length) ov.queue.push({ i, to });
    });
    if (!list.some((p) => p.card.effect === 'heroic')) for (const to of GENERALS) if (!list.some((p) => p.to === to)) ov.queue.push({ i: null, to });
    this._ovNext();
  },

  /** Ordre suivant ; quand il n'y en a plus, place aux déplacements sur tout le plateau. */
  _ovNext() {
    if (this.winner) return;
    this.pending = null; this.rule = null; this.orders = null; this.playedCard = null;
    const q = this.ov.queue.shift();
    if (!q) {
      if (this.boards && !this.ov.reinfs) this._ovReinforce(); // Jour J, double plateau
      this.phase = this.units.some((u) => u.activated) || (this.ov.reinfs && this.reinforcementsLeft()) ? 'move' : 'combat';
      return;
    }
    if (q.i !== null) { this._ovCard(this.ov.plays[q.i], q.to); return; }
    if (!this.ovUnits(q.to).length) { this._ovNext(); return; }
    this.phase = 'initiative';
    this.pending = { type: 'initiative', to: q.to };
  },

  _ovCard(play, to) {
    const side = this.turn, card = play.card;
    this.playedCard = card;
    if (card.effect !== 'heroic' || !play.told) this._emit({ type: 'cardPlayed', side, card, to: card.effect === 'heroic' ? 'chief' : to });
    play.told = true;
    this.phase = 'activate';
    this.orders = { left: 0, center: 0, right: 0, any: 0 };
    this.rule = { filter: card.filter ?? null, general: to === 'chief' ? null : to };
    switch (card.effect) {
      case 'airstrike': case 'barrage':
        this.rule = null;
        if (!this.strikeCandidates().length) { this._ovNext(); return; }
        this.phase = 'strike';
        this.pending = { type: 'strike', kind: card.effect, max: card.effect === 'airstrike' ? 4 : 1, section: card.airSection ?? null, perHex: card.airDice ?? null, both: !!card.bothSides, star: !!card.starHits };
        return;
      case 'heroic': { // chaque général lance 4 dés
        const faces = this.rollDice(4), n = (f) => faces.filter((x) => x === f).length;
        const byType = { infantry: n('infantry'), armor: n('armor'), artillery: n('grenade') }, star = n('star');
        this.rule.byType = byType; this.rule.star = star;
        this._emit({ type: 'heroicRoll', faces, byType, star, to });
        if (!this.autoActivation().length) this._ovNext();
        return;
      }
      case 'medics':
        this.phase = 'medics';
        this.pending = { type: 'medics', diceCount: 4 };
        return;
      default: break;
    }
    if (this.rule.filter && card.fallback && !this.ovUnits(to).some((u) => this._passes(u, this.rule.filter))) {
      this.rule.filter = null; this.rule.fellBack = true; this.orders.any = 1;
      return;
    }
    if (card.kind === 'section') {
      const d = dirs(card);
      if (d.length === 3) this.rule.perHalf = card.orders[to] || Math.max(...d.map((s) => card.orders[s])); // Reconnaissance en force, Attaque frontale
      else { this.rule.sameHalf = card.orders[to] || card.orders[d[0]]; this.rule.halves = play.halves; }
    } else if (card.sameSection) { this.rule.sameHalf = card.orders.any; this.rule.halves = play.halves; }
    else this.orders.any = card.orders.any + (this.scenario.rules?.gungHo === side && card.orders.any <= 4 ? 1 : 0); // Gung-Ho ! : 2 à 5 unités au lieu de 1 à 4
  },

  /** Cartes Section : les unités choisies tiennent-elles dans les sections du général ? Rend les sections possibles, ou null. */
  _ovFit(units, bonus = this.ov.gung ? 1 : 0) {
    const r = this.rule, mine = this.ovHalves(r.general);
    const inHalf = (u, h) => halfSections(u.x, u.y, this.dims).includes(h);
    if (this.playedCard?.kind !== 'section') bonus = 0;
    if (r.sameHalf) {
      if (units.length > r.sameHalf + bonus) return null;
      const used = this.ov.used[r.general]; // seconde carte du général : dans son autre section
      const ok = (r.halves ?? mine).filter((h) => mine.includes(h) && units.every((u) => inHalf(u, h)) && (!used || used.some((k) => k !== h)));
      return ok.length ? ok : null;
    }
    const [a, b] = mine, only = (h, k) => units.filter((u) => inHalf(u, h) && !inHalf(u, k)).length;
    const na = only(a, b), nb = only(b, a), n = r.perHalf;
    return units.length <= 2 * n + bonus && Math.max(0, na - n) + Math.max(0, nb - n) <= bonus ? mine : null;
  },
  /** Après l'activation : sections utilisées (seconde carte, contre-attaque) et bonus Gung-Ho ! */
  _ovActivated(units) {
    const r = this.rule;
    if (!r?.general) return;
    const play = this.ov.plays.find((p) => p.card === this.playedCard || p.card.id === this.playedCard?.id);
    if (r.sameHalf || r.perHalf) {
      if (this.ov.gung && !this._ovFit(units, 0)) this.ov.gung = false;
      const halves = this._ovFit(units, 1) ?? this.ovHalves(r.general);
      this.ov.used[r.general] = halves;
      if (play) play.halves = halves;
    }
  },

  // ---------------------------------------------------------------- prise d'initiative (p. 5)
  /** Le général sans carte lance un dé (`roll`), ou ne fait rien. `face` : dé forcé (tests). */
  initiative(roll, face = null) {
    const p = this.pending;
    this._assert(p?.type === 'initiative', 'Pas de prise d\'initiative en cours');
    if (!roll) { this._ovNext(); return; }
    face = face ?? this.rollDice(1)[0];
    this._emit({ type: 'initiative', side: this.turn, to: p.to, face });
    if (face === 'flag' || face === 'grenade') {
      this.pending = { type: 'initiativeHit', to: p.to, face };
      this.phase = 'initiativeHit';
      if (!this.initiativeUnits().length) this._ovNext();
      return;
    }
    const filter = face === 'star' ? null : face;
    if (!this.ovUnits(p.to).some((u) => !u.activated && !u.cannotFight && this._passes(u, filter))) { this._ovNext(); return; }
    this.pending = null;
    this.playedCard = { id: 'init', kind: 'initiative', name: 'Prise d\'initiative', orders: {} };
    this.rule = { filter, general: p.to };
    this.orders = { left: 0, center: 0, right: 0, any: 1 };
    this.phase = 'activate';
  },
  /** Unités que le général peut désigner pour la retraite (drapeau) ou la perte (grenade). */
  initiativeUnits() {
    const p = this.pending;
    if (p?.type !== 'initiativeHit') return [];
    const all = this.ovUnits(p.to).filter((u) => !this.isNaval(u));
    const can = p.face === 'flag' ? all.filter((u) => this._retreatOptions(u, 1).dests.length) : [];
    return can.length ? can : all;
  },
  initiativeUnit(unitId) {
    const u = this.unit(unitId), p = this.pending;
    this._assert(u && this.initiativeUnits().includes(u), 'Cette unité ne peut pas être choisie');
    u.cannotFight = true;
    if (p.face === 'grenade') { this._lose(u, 1, other(u.side)); this._ovNext(); return; }
    const options = this._retreatOptions(u, 1);
    this.pending = { type: 'retreat', attackerId: null, targetId: u.id, flags: 1, options, origin: { x: u.x, y: u.y }, dist: 0, penalty: options.penalty, initiative: true };
    this.phase = 'retreat';
    if (options.dests.length <= 1) this.chooseRetreat(options.dests[0] ?? null);
  },

  // ---------------------------------------------------------------- fin de tour (p. 5)
  _ovEndTurn(side) {
    const ov = this.ov, plays = ov.plays;
    if (plays.some((p) => p.card.effect === 'airstrike') && this.scenario.rules?.airSuperiority === side && this.boards) ov.airCut = other(side);
    this.pending = null; ov.queue = []; ov.reinfs = null; ov.ri = 0;
    for (const p of plays) this.discard.push(p.card.base ?? p.card);
    ov.last[side] = plays.map((p) => ({ to: p.to, halves: p.halves ?? null, card: (({ base, ...c }) => c)(p.card) }));
    if (plays.some((p) => p.card.effect === 'heroic') && !this.scenario.rules?.noReshuffle) { this.deck = this.rng.shuffle([...this.deck, ...this.discard]); this.discard = []; }
    // Hauteurs de Seelow : une médaille par Reconnaissance (1 unité) jouée
    const recon = plays.filter((p) => p.card.drawTwo).length;
    ov.plays = [];
    this.turnsPlayed[side]++;
    if (recon && this.scenario.rules?.reconMedal === side) {
      this.medals[side] += recon;
      this._emit({ type: 'reconMedal', side, medals: recon });
      this._checkVictory();
      if (this.winner) return;
    }
    // deux cartes, trois si une Reconnaissance a été jouée, sans dépasser la main de départ
    const max = this.scenario.handSize?.[side] ?? 5;
    for (let i = 0; i < (recon ? 3 : 2) && this.hands[side].length < max; i++) this._draw(side);
    if (!this.winner) this._finishTurn(side);
  },
};

export const installOverlord = (Game) => { for (const [k, f] of Object.entries(methods)) Object.defineProperty(Game.prototype, k, { value: f, writable: true, configurable: true }); };
