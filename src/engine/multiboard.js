// Plateaux du Jour J réunis (« Jour J », règles p. 9-13) : deux, trois ou six cartes côte à côte.
//   scenario.boards : [{ id, name, x, y, handSize, drawPerTurn, rules }], de gauche à droite ; x = 26 × rang, y = décalage vers le bas (pair).
//   Chaque carte garde ses propres règles (villages, plages, renforts…) dans `rules`, coordonnées du grand plateau comprises.
//   L'hexagone coupé entre deux cartes (x = 25, 51…) devient entier : il compte pour les deux.
//
// Deux façons de jouer :
//   - rules.overlord (deux cartes, « OverThrough ») : règles Overlord (overlord.js), plus un jet de renforts par général ;
//   - rules.multiHand (trois ou six cartes) : chaque carte a son paquet, ses deux mains et ses renforts. Un camp joue une carte sur chaque
//     plateau, puis déplace partout, puis combat partout. L'état du plateau en cours est dans les champs habituels (this.hands, this.deck…) ;
//     celui des autres attend dans this.mb.ctx. `mbSwitch(i)` change de plateau.
// Sans `boards`, rien ne change.

import { sectionsFor, distance, BOARD_WIDTH } from './hex.js';

const other = (s) => (s === 'allies' ? 'axis' : 'allies');
const GENERALS = ['left', 'center', 'right'];
const FIELDS = ['deck', 'discard', 'hands', 'lastPlayed', 'ambushDraw', 'reinfDenied', 'playedCard', 'orders', 'rule', 'reinf'];
/** Jet de renforts en OverThrough (p. 9) : dés de chaque général aux tours 1, 2, puis 3 et suivants. */
const OVER_DICE = { axis: [3, 4, 5], allies: [6, 6, 6] };

const methods = {
  // ---------------------------------------------------------------- géométrie
  get boards() { return this.scenario.boards ?? null; },
  /** Plateaux auxquels appartient un hexagone (deux pour un hexagone de jonction). */
  boardsOf(h) {
    const B = this.scenario.boards;
    if (!B) return [];
    const i = Math.floor(h.x / BOARD_WIDTH);
    return (h.x % BOARD_WIDTH === BOARD_WIDTH - 1 ? [i, i + 1] : [i]).filter((k) => B[k]);
  },
  onBoard(h, i) { return this.boardsOf(h).includes(i); },
  /** Sections d'un plateau (gauche, centre, droite vues par `side`, ou depuis le bas) ; aucune si l'hexagone n'y est pas. */
  boardSections(h, i, edge = 'bottom') { return this.onBoard(h, i) ? sectionsFor(h.x - i * BOARD_WIDTH, h.y, edge) : []; },
  /** Sections vues par un camp : sur le plateau en cours quand chaque plateau a sa main. */
  secsOf(h, side) { return this.mb ? this.boardSections(h, this.mb.i, this.homeEdge[side]) : sectionsFor(h.x, h.y, this.homeEdge[side], this.dims); },
  /** Règle portée par chaque plateau : celle du plateau en cours, ou d'un des plateaux en OverThrough. */
  _boardRule(name) {
    if (!this.boards) return this.scenario.rules?.[name];
    return this.mb ? this.boards[this.mb.i].rules[name] : this.boards.map((b) => b.rules[name]).find((v) => v !== undefined);
  },
  _initBoardControl() { (this.boards ?? []).forEach((b, i) => this._initControl(b.rules, i)); },

  // ---------------------------------------------------------------- une main par plateau
  _initBoards(deck) {
    this.mb = null;
    if (!this.boards || !this.scenario.rules?.multiHand) return;
    const fresh = { discard: [], lastPlayed: { allies: null, axis: null }, ambushDraw: [], reinfDenied: null, playedCard: null, orders: null, rule: null, reinf: null };
    this.mb = { i: 0, stage: 'play', done: this.boards.map(() => false), ending: null, ctx: [] };
    this.boards.forEach((b, i) => {
      const ids = (deck ?? []).map((c) => ({ ...c, id: `${i}${c.id}` }));
      Object.assign(this, JSON.parse(JSON.stringify(fresh)), { deck: this.rng.shuffle(ids), hands: { allies: [], axis: [] } });
      this.mb.i = i;
      for (const side of ['allies', 'axis']) for (let n = 0; n < b.handSize[side]; n++) this._draw(side);
      this._mbSave();
    });
    this._mbLoad(0);
  },
  _mbSave() { const c = {}; for (const f of FIELDS) c[f] = this[f] ?? null; this.mb.ctx[this.mb.i] = c; },
  _mbLoad(i) {
    this.mb.i = i;
    for (const f of FIELDS) this[f] = this.mb.ctx[i][f];
  },
  _mbGo(i) { if (i !== this.mb.i) { this._mbSave(); this._mbLoad(i); } },
  /** L'unité dépend-elle du plateau en cours ? Une fois activée, elle reste à celui qui l'a activée jusqu'à la fin du tour (p. 9). */
  mbMine(u) { return !this.mb || (u.by !== undefined ? u.by === this.mb.i : this.onBoard(u, this.mb.i)); },
  /** Main dont dépend l'unité attaquée (Embuscade) : [mains, défausse, pioches de fin de tour]. */
  _ambushCtx(t) {
    if (!this.mb) return this;
    for (const i of this.boardsOf(t)) {
      const c = i === this.mb.i ? this : this.mb.ctx[i];
      if (c.hands[t.side].some((q) => q.reaction === 'ambush')) return c;
    }
    return this;
  },

  /** Reste-t-il quelque chose à faire sur le plateau en cours, dans cette étape ? */
  _mbBusy() {
    const mine = this.units.filter((u) => u.side === this.turn && u.activated && u.by === this.mb.i);
    if (this.mb.stage === 'move') return mine.some((u) => !u.noMove && !u.moved && !u.fought) || this.reinforcementsLeft();
    return mine.some((u) => this.legalTargets(u.id).length || this.emptyBunkers(u.id).length || this.resupplyTargets(u.id).length);
  },
  /** Plateaux où l'on peut encore aller pendant cette étape. */
  mbChoices() { return this.mb && !this.pending && ['play', 'move', 'combat'].includes(this.phase) ? this.boards.map((b, i) => i).filter((i) => i !== this.mb.i && (this.mb.stage !== 'play' || !this.mb.done[i])) : []; },
  mbSwitch(i) {
    this._assert(this.mbChoices().includes(i), 'Ce plateau ne peut pas être joué maintenant');
    this._mbGo(i);
    this.mb.done[i] = false;
  },
  /** Étape finie sur le plateau en cours : plateau suivant, ou étape suivante partout. */
  _mbNext() {
    if (this.winner) return;
    const mb = this.mb, n = this.boards.length;
    this.pending = null;
    mb.done[mb.i] = true;
    for (;;) {
      this.phase = mb.stage;
      for (let k = 0; k < n; k++) {
        const i = (mb.i + k) % n;
        if (mb.done[i]) continue;
        const here = mb.i;
        this._mbGo(i);
        if (mb.stage === 'play' || this._mbBusy()) return;
        this._mbGo(here);
      }
      if (mb.stage === 'combat') { this._mbEndTurn(); return; }
      mb.stage = mb.stage === 'play' ? 'move' : 'combat';
      mb.done = mb.done.map(() => false);
      this._mbGo(0);
    }
  },
  /** Fin du tour : défausse et pioche sur chaque plateau. */
  _mbEndTurn() {
    if (this.mb.ending === null) { this.mb.ending = 0; this.turnsPlayed[this.turn]++; }
    const side = this.turn, n = this.boards.length;
    while (this.mb.ending < n) {
      const i = this.mb.ending;
      this._mbGo(i);
      const card = this.playedCard;
      if (card) {
        this.discard.push(card.counterCard ?? card.base ?? card);
        this.lastPlayed[side] = { card, chosenSection: this.rule?.chosenSection ?? null };
        if (card.effect === 'heroic') { this.deck = this.rng.shuffle([...this.deck, ...this.discard]); this.discard = []; }
        this.playedCard = null;
        for (const s of this.ambushDraw.splice(0)) this._draw(s);
        const extra = (this.boards[i].drawPerTurn?.[side]?.[this.turnsPlayed[side] - 1] ?? 1) - 1;
        for (let k = 0; k < extra; k++) this._draw(side);
        if (card.drawTwo) {
          const cards = [this._take(side), this._take(side)].filter(Boolean);
          this.mb.ending++;
          if (cards.length === 2) { this.pending = { type: 'drawChoice', side, cards }; this.phase = 'drawChoice'; return; }
          this.hands[side].push(...cards);
          continue;
        }
        this._draw(side);
      } else for (const s of this.ambushDraw.splice(0)) this._draw(s); // tour passé : la carte a déjà été piochée
      this.mb.ending++;
    }
    for (let i = 0; i < n; i++) { this._mbGo(i); this.orders = this.rule = this.reinf = null; }
    for (const u of this.units) delete u.by;
    Object.assign(this.mb, { stage: 'play', ending: null, done: this.boards.map(() => false) });
    this._mbGo(0);
    this._finishTurn(side);
  },
  /** Aucune carte jouable sur ce plateau : on pioche et on passe au suivant. */
  _mbPass() {
    this.lastPlayed[this.turn] = null;
    this._draw(this.turn);
    this._mbNext();
  },

  // ---------------------------------------------------------------- renforts
  /** Zones où le jet `r` peut faire arriver des unités : [{ conf, i }] (i : plateau, null sur un plateau simple). */
  _reinfZones(side, r = this.reinf) {
    if (!this.boards) { const conf = this.scenario.rules?.reinforcements?.[side]; return conf ? [{ conf, i: null }] : []; }
    const all = this.boards.map((b, i) => ({ conf: b.rules.reinforcements?.[side], i })).filter((z) => z.conf);
    return this.mb ? all.filter((z) => z.i === this.mb.i) : r?.to ? all.filter((z) => this.hexes.some((h) => this.onBoard(h, z.i) && this.ovCommands(r.to, { ...h, side }))) : all;
  },
  _hasReinforcements() { return !!this.scenario.rules?.reinforcements || !!this.boards; },
  /** OverThrough : après les ordres et l'initiative, chaque général lance ses dés de renfort (p. 9). */
  _ovReinforce() {
    const side = this.turn, ov = this.ov, base = OVER_DICE[side][Math.min(this.turnsPlayed[side], 2)];
    const cut = ov.airCut === side ? 2 : 0; // Attaque aérienne alliée au tour précédent
    if (cut) ov.airCut = null;
    ov.reinfs = GENERALS.map((to) => {
      const recon = ov.plays.some((p) => p.to === to && (p.card.base ?? p.card).drawTwo) ? 2 : 0;
      const faces = this.rollDice(Math.max(0, base + recon - cut)), n = (f) => faces.filter((x) => x === f).length;
      const r = { side, to, pool: { infantry: n('infantry'), armor: n('armor'), grenade: n('grenade'), star: n('star') }, flags: n('flag'), n: 0, tag: to[0] };
      this._emit({ type: 'reinforceDice', side, faces, flags: r.flags, to });
      return r;
    });
    this.selectReinf(this.ovReinfChoices()[0] ?? 0);
  },
  /** Généraux qui peuvent encore appeler un renfort (rangs dans ov.reinfs). */
  ovReinfChoices() { return (this.ov?.reinfs ?? []).map((r, i) => i).filter((i) => this.reinforcementOptions(this.ov.reinfs[i]).length); },
  selectReinf(i) { this.ov.ri = i; this.reinf = this.ov.reinfs[i]; },
  /** Ordre de déplacement (drapeau) utilisable par cette unité en OverThrough : seulement ceux de son général. */
  _ovFlagRoll(u) { return this.ov?.reinfs?.find((r) => r.flags > 0 && this.ovCommands(r.to, u)) ?? null; },

  // ---------------------------------------------------------------- passage d'une plage à l'autre
  /** `crossMedals` : la première unité qui passe sur la carte voisine par chacun de ces hexagones rapporte une médaille définitive. */
  _crossMedals(u, from, path) {
    const steps = [from, ...path];
    for (const c of this.scenario.rules?.crossMedals ?? []) {
      if (c.side !== u.side) continue;
      for (let i = 1; i < steps.length; i++) {
        const a = steps[i - 1], b = steps[i], k = `${a.x},${a.y}`;
        if (b.x <= a.x || this.exitsUsed.includes(k) || !c.hexes.some(([x, y]) => x === a.x && y === a.y)) continue;
        this.exitsUsed.push(k);
        this.medals[u.side] += c.medals ?? 1;
        this._emit({ type: 'crossMedal', side: u.side, unitId: u.id, medals: c.medals ?? 1, name: c.name });
      }
    }
  },
  isCrossHex(x, y, side) { return !!this.scenario.rules?.crossMedals?.some((c) => c.side === side && c.hexes.some(([a, b]) => a === x && b === y)) && !this.exitsUsed.includes(`${x},${y}`); },
  _beachNear(o, h) { return o.hexes.some((q) => distance(q, h) <= 1); },
};

export const installMultiBoard = (Game) => {
  for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(methods))) Object.defineProperty(Game.prototype, k, { ...d, enumerable: false, configurable: true });
};
export { other };
