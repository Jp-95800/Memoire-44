// Avions (extension New Flight Plan, « 28-memoire-44-new-flight-plan-regle.pdf » p. 2-9) : méthodes ajoutées à la classe Game.
//
// Option de la partie (opts.air). Un avion n'est pas une unité de this.units : il ne prend ni terrain ni objectif.
// this.air = null, ou {
//   deck, discard, hands          cartes Combat aérien
//   planes {allies, axis}         null ou { type, x, y, mg, bomb, landed }
//   lost {allies:[], axis:[]}     types abattus : plus jamais déployés
//   played, draws                 par camp : carte jouée pendant ce tour, cartes à piocher en fin de tour
//   withdrawn                     avion replié ce tour-ci : pas de déploiement
//   act                           avion activé ce tour-ci : { card, off, bonus, entering, moveOnly, moved, attacked, duel, dueled, undo }
//   tokens, bombing, queue        jetons posés pendant le vol, bombardement stratégique, suite de l'attaque en cours
//   spotted                       unités repérées ce tour-ci
//   bombed, bombedHexes           objectifs tenus par bombardement ; hexagones déjà bombardés avec succès }

import { key, neighbors, distance, sectionsFor } from './hex.js';
import { TERRAINS } from './data/terrains.js';
import { BADGES } from './data/badges.js';
import { PLANES, PLANE_TYPES, AIR_MOVE, makeAirDeck, airSuperiority } from './data/air-deck.js';

const other = (side) => (side === 'allies' ? 'axis' : 'allies');
const SECS = ['left', 'center', 'right'];
const SYMBOL = { infantry: ['infantry'], armor: ['armor'], artillery: [] };
/** Cartes Tactiques qui ne peuvent pas activer un avion. */
const NOT_FOR_PLANES = new Set(['infantryAssault', 'armorAssault', 'artillery', 'firefight', 'closeCombat', 'consolidate', 'infiltration', 'medics', 'airstrike', 'barrage']);

const methods = {
  // ---------------------------------------------------------------- mise en place
  _initAir(on) {
    this.air = null;
    if (!on) return;
    this.air = { deck: this.rng.shuffle(makeAirDeck()), discard: [], hands: { allies: [], axis: [] }, planes: { allies: null, axis: null }, lost: { allies: [], axis: [] }, bombed: {}, bombedHexes: [] };
    this._resetAirTurn();
    const sup = airSuperiority(this.scenario);
    const landing = this.scenario.landing ?? this.units.some((u) => !this.isNaval(u) && TERRAINS[this.cell(u.x, u.y)?.terrain]?.isSea); // des troupes partent de la mer
    for (const side of ['allies', 'axis']) { // 2 cartes, 1 de plus avec la supériorité aérienne, 1 de moins pour un débarquement
      const n = this.scenario.rules?.airCards?.[side] ?? 2 + (sup === side ? 1 : 0) - (landing ? 1 : 0); // airCards : nombre fixé par le livret
      for (let i = 0; i < n; i++) this._drawAir(side, true);
    }
  },
  _resetAirTurn() {
    if (this.air) Object.assign(this.air, { played: { allies: false, axis: false }, draws: { allies: 0, axis: 0 }, withdrawn: false, act: null, tokens: [], bombing: null, queue: null, spotted: [] });
  },
  _drawAir(side, silent = false) {
    const a = this.air;
    if (!a.deck.length) { a.deck = this.rng.shuffle(a.discard); a.discard = []; }
    const c = a.deck.pop();
    if (!c) return;
    a.hands[side].push(c);
    if (!silent) this._emit({ type: 'airDraw', side });
  },
  /** Fin du tour : Reconnaissance, Tête brûlée, puis Action héroïque (chacun pioche, paquet mélangé). */
  _airEndTurn(side, card) {
    const a = this.air;
    if (!a) return;
    if (a.act?.entering) this._removePlane(side, 'left'); // déployé mais jamais entré en jeu
    if (card?.drawTwo) a.draws[side]++;
    for (const s of ['allies', 'axis']) for (let i = 0; i < a.draws[s]; i++) this._drawAir(s);
    if (card?.effect === 'heroic') {
      this._drawAir(side); this._drawAir(other(side));
      a.deck = this.rng.shuffle([...a.deck, ...a.discard]); a.discard = [];
    }
  },
  /** Début du tour : ravitaillement au sol, puis repli obligatoire d'un avion sans munitions. */
  _airStartTurn() {
    this._resetAirTurn();
    const p = this.air?.planes[this.turn];
    if (!p) return;
    if (p.landed) { const P = PLANES[p.type]; if (p.mg < P.mg || p.bomb < P.bomb) this._emit({ type: 'airRefuel', side: this.turn, plane: p.type }); p.mg = P.mg; p.bomb = P.bomb; }
    else if (!p.mg && !p.bomb) { this._removePlane(this.turn, 'empty'); this.air.withdrawn = true; }
  },

  // ---------------------------------------------------------------- accès
  planeAt(x, y) {
    for (const side of ['allies', 'axis']) { const p = this.air?.planes[side]; if (p && !(this.air.act?.entering && side === this.turn) && p.x === x && p.y === y) return { side, ...p }; }
    return null;
  },
  /** Avion ennemi voisin de l'unité : le combat rapproché s'impose, même s'il vole. */
  _planeNear(u) { const p = this.air?.planes[other(u.side)]; return !!p && !(this.air.act?.entering && this.turn !== u.side) && distance(u, p) <= 1; },
  /** Une unité de `side` ne peut pas s'arrêter ici (avion en vol, ou avion ennemi). */
  _planeStops(x, y, side) { const p = this.planeAt(x, y); return !!p && (p.side !== side || !p.landed); },
  _planeBars(x, y, side) { const p = this.planeAt(x, y); return !!p && p.side !== side; },
  _airCard(side, id) { return this.air?.hands[side].find((c) => c.id === id); },
  _spendAir(side, card, note = null) {
    const a = this.air;
    a.hands[side].splice(a.hands[side].indexOf(card), 1);
    a.discard.push(card);
    a.played[side] = true;
    this._emit({ type: 'airCard', side, card, note });
  },
  /** Effet de carte en cours pour l'avion activé. */
  airEffect() { const t = this.air?.act; return t?.card && !t.off ? t.card : null; },
  /** Aérodrome ami : aucune unité ennemie sur ses hexagones. */
  friendlyAirfield(h, side) {
    const is = (q) => this.cell(q.x, q.y)?.terrain === 'airfield';
    if (!is(h)) return false;
    const seen = new Set([key(h.x, h.y)]), todo = [h];
    while (todo.length) {
      const q = todo.pop();
      if (this.unitAt(q.x, q.y)?.side === other(side)) return false;
      for (const n of neighbors(q.x, q.y, this.dims)) if (is(n) && !seen.has(key(n.x, n.y))) { seen.add(key(n.x, n.y)); todo.push(n); }
    }
    return true;
  },

  // ---------------------------------------------------------------- repli, déploiement, activation
  canWithdraw() { return this.phase === 'play' && !!this.air?.planes[this.turn]; },
  airWithdraw() {
    this._assert(this.canWithdraw(), 'L\'avion se replie au début du tour, avant de jouer une carte');
    this._removePlane(this.turn, 'withdraw');
    this.air.withdrawn = true;
  },
  _removePlane(side, reason) {
    const a = this.air, p = a.planes[side];
    a.planes[side] = null;
    if (side === this.turn) Object.assign(a, { act: a.act ? { ...a.act, entering: false, moved: true, attacked: true, duel: false, gone: true } : null, tokens: [], bombing: null, queue: null });
    else if (a.act) a.act.duel = false;
    this._emit({ type: 'airGone', side, plane: p.type, reason, x: p.x, y: p.y });
  },
  /** Ordre de la carte jouée utilisable pour un avion sur cet hexagone (null : aucun). */
  _airOrder(h, deploy = false) {
    const r = this.rule ?? {}, o = this.orders ?? {};
    if (this.phase !== 'activate' || r.only || r.filter || r.sameSection || NOT_FOR_PLANES.has(this.playedCard?.effect) && !r.fellBack) return null;
    if (r.byType) return !deploy && r.star > 0 ? 'star' : null;
    const secs = sectionsFor(h.x, h.y, this.homeEdge[this.turn], this.dims);
    const s = secs.filter((k) => o[k] > 0).sort((x, y) => o[y] - o[x])[0];
    if (s) return s;
    if (o.bonus > 0 && r.bonusSecs?.some((k) => secs.includes(k))) return 'bonus';
    return !deploy && o.any > 0 ? 'any' : null;
  },
  _takeOrder(k) { if (k === 'star') this.rule.star--; else this.orders[k]--; },
  /** Types d'avions que le joueur peut déployer maintenant (liste vide : impossible). */
  airDeployTypes() {
    const a = this.air, side = this.turn;
    if (!a || this.phase !== 'activate' || this.pending || a.planes[side] || a.act || a.withdrawn || a.played[side] || !a.hands[side].length || this.special?.visibility) return [];
    if (this.playedCard?.kind !== 'section' || this.playedCard.counterCard) return []; // jamais avec une carte Tactique
    if (!SECS.some((s) => this.orders[s] > 0) && !(this.orders.bonus > 0)) return [];
    return PLANE_TYPES.filter((t) => !a.lost[side].includes(t) && !this.scenario.rules?.airBan?.[side]?.includes(t)); // airBan : avions que ce camp n'a pas
  },
  airDeployHexes() { return this.airDeployTypes().length ? this.hexes.filter((h) => !this._planeBars(h.x, h.y, this.turn) && this._airOrder(h, true)) : []; },
  /** Déploie un avion : une carte Combat aérien défaussée et un ordre de la carte Section. (x, y) = premier hexagone du vol. */
  airDeploy(type, cardId, x, y) {
    const side = this.turn, a = this.air, card = this._airCard(side, cardId);
    this._assert(this.airDeployTypes().includes(type), 'Cet avion ne peut pas être déployé maintenant');
    this._assert(card, 'Carte Combat aérien absente de la main');
    this._assert(this.airDeployHexes().some((h) => h.x === x && h.y === y), 'L\'avion entre par la section de la carte jouée');
    const undo = this._airUndo();
    this._takeOrder(this._airOrder({ x, y }, true));
    a.planes[side] = { type, x, y, mg: PLANES[type].mg, bomb: PLANES[type].bomb, landed: false };
    const match = !!card.types?.includes(type) && ['plane', 'duel'].includes(card.when);
    this._spendAir(side, card, 'deploy');
    a.act = { card: match ? card : null, off: false, bonus: 0, entering: true, undo: { ...undo, card } };
    if (match && card.draw) a.draws[side]++;
    this._emit({ type: 'airDeploy', side, plane: type, x, y });
  },
  _airUndo() { return { orders: { ...this.orders }, star: this.rule?.star ?? null }; },
  canAirActivate() { const a = this.air, p = a?.planes[this.turn]; return !!p && !a.act && !this.pending && !!this._airOrder(p); },
  airActivate() {
    this._assert(this.canAirActivate(), 'Cette carte ne permet pas d\'activer l\'avion');
    const undo = this._airUndo();
    this._takeOrder(this._airOrder(this.air.planes[this.turn]));
    this.air.act = { card: null, off: false, bonus: this.playedCard.effect === 'heroic' ? 1 : 0, undo };
    this._emit({ type: 'airActivated', side: this.turn, plane: this.air.planes[this.turn].type });
  },
  /** Avant de valider les activations : reprendre l'ordre (et la carte) donné à l'avion. */
  canAirCancel() { return this.phase === 'activate' && !this.pending && !!this.air?.act?.undo; },
  airCancel() {
    this._assert(this.canAirCancel(), 'Trop tard pour annuler');
    const a = this.air, side = this.turn, { undo, entering, card } = a.act;
    this.orders = undo.orders;
    if (undo.star !== null) this.rule.star = undo.star;
    const back = undo.card ?? card;
    if (back) {
      a.discard.splice(a.discard.indexOf(back), 1); a.hands[side].push(back); a.played[side] = false;
      if (back.draw && (card === back)) a.draws[side]--;
    }
    if (entering) a.planes[side] = null;
    a.act = null;
    this._emit({ type: 'airCancel', side });
  },
  /** Ordre de déplacement (Breakthrough, drapeau du Jour J) : l'avion déjà déployé bouge sans combattre. */
  canAirMoveOrder() { return this.phase === 'move' && !this.pending && !!this.air?.planes[this.turn] && !this.air.act && this.moveOrdersLeft() > 0; },
  airMoveOrder() {
    this._assert(this.canAirMoveOrder(), 'Aucun ordre de déplacement pour l\'avion');
    if (this.rule?.moves > 0) this.rule.moves--; else this.reinf.flags--;
    this.air.act = { card: null, off: false, bonus: 0, moveOnly: true };
    this._emit({ type: 'airActivated', side: this.turn, plane: this.air.planes[this.turn].type });
  },

  // ---------------------------------------------------------------- cartes jouées pendant son tour
  /** La carte peut-elle être jouée maintenant avec l'avion ? (les cartes de duel, de tir au sol et de réaction se jouent à leur moment) */
  canAirPlay(card) {
    const a = this.air, side = this.turn, p = a?.planes[side];
    if (!p || !card || a.played[side] || this.pending || !['activate', 'move'].includes(this.phase) || card.when !== 'plane' || !card.types.includes(p.type)) return false;
    if (card.free) return !a.act; // Tête brûlée : l'avion ne doit pas être déjà activé
    return !!a.act && !a.act.moved && !a.act.moveOnly && !a.act.entering;
  },
  airPlay(cardId) {
    const side = this.turn, card = this._airCard(side, cardId), a = this.air;
    this._assert(this.canAirPlay(card), 'Cette carte Combat aérien ne peut pas être jouée maintenant');
    const undo = this._airUndo();
    this._spendAir(side, card);
    if (card.draw) a.draws[side]++;
    if (a.act) { a.act.card = card; a.act.off = false; } else a.act = { card, off: false, bonus: 0, undo };
  },
  /** Le joueur préfère l'attaque standard à l'effet de sa carte (ou l'inverse), tant que l'avion n'a pas bougé. */
  airCardEffect(on) {
    const t = this.air?.act;
    this._assert(t?.card && !t.moved && !this.pending, 'Aucun effet à choisir');
    t.off = !on;
  },

  // ---------------------------------------------------------------- vol
  /** L'avion doit-il encore se déplacer ? */
  canAirMove() { const t = this.air?.act; return this.phase === 'move' && !this.pending && !!t && !t.moved; },
  airRange() { return this.airEffect()?.move ?? AIR_MOVE; },
  _airMayFight() { const t = this.air?.act; return !!t && !t.moveOnly && !this.airEffect()?.noFight; },
  /** Hexagones où le vol peut se poursuivre après `path` (liste d'hexagones déjà survolés). */
  airSteps(path) {
    if (!this.canAirMove()) return [];
    const p = this.air.planes[this.turn], t = this.air.act;
    if (path.length >= this.airRange()) return [];
    if (!path.length && t.entering) return [{ x: p.x, y: p.y }];
    const from = path[path.length - 1] ?? p, done = new Set([...path, p].map((h) => key(h.x, h.y)));
    return neighbors(from.x, from.y, this.dims).filter((h) => !done.has(key(h.x, h.y)) && !this._planeBars(h.x, h.y, this.turn));
  },
  /** Peut-on finir le vol sur cet hexagone ? 'fly', 'land' (seulement en atterrissant) ou null. */
  airEnd(h) {
    const u = this.unitAt(h.x, h.y);
    if (this._planeBars(h.x, h.y, this.turn)) return null;
    if (!u) return 'fly';
    return u.side === this.turn && this.friendlyAirfield(h, this.turn) ? 'land' : null;
  },
  /** Objectif que l'avion peut bombarder sur cet hexagone (jamais un objectif majoritaire ou calculé). */
  bombTarget(h) {
    if (!this.air || this.air.bombedHexes.includes(key(h.x, h.y))) return null;
    const held = new Set(this.objectivesHeld(this.turn).map((o) => o.id));
    return this.objectives.find((o) => o.side === this.turn && !o.control && !o.hidden && !o.vacant && !o.majority && !o.most && !o.count && (!o.hexes || o.hexes.length === 1) && o.x === h.x && o.y === h.y && !held.has(o.id)) ?? null;
  },
  /**
   * Vol proposé : `path` [{x,y}…] ; `opts.tokens` [{i, kind:'mg'|'bomb', n}] (i = rang dans path) ; `opts.bombing`, `opts.land`.
   * Retourne null si tout est permis, sinon la raison du refus.
   */
  airCheck(path, opts = {}) {
    if (!this.canAirMove()) return 'Aucun avion à déplacer';
    if (!path.length) return 'Tracez le vol de l\'avion';
    for (let i = 0; i < path.length; i++) if (!this.airSteps(path.slice(0, i)).some((h) => h.x === path[i].x && h.y === path[i].y)) return 'Trajet impossible';
    const p = this.air.planes[this.turn], end = path[path.length - 1], how = this.airEnd(end), c = this.airEffect() ?? {};
    if (!how) return 'L\'avion ne peut pas finir son vol sur cet hexagone';
    if (how === 'land' && !opts.land) return 'Hexagone occupé : l\'avion doit y atterrir';
    if (opts.land && !this.friendlyAirfield(end, this.turn)) return 'Il faut un aérodrome ami pour atterrir';
    const tokens = opts.tokens ?? [];
    if ((tokens.length || opts.bombing) && !this._airMayFight()) return 'L\'avion ne combat pas ce tour-ci';
    const use = { mg: 0, bomb: 0 };
    for (const k of tokens) { if (!(k.n >= 1) || !path[k.i] || !(k.kind in use)) return 'Jeton impossible'; use[k.kind] += k.n; }
    if (new Set(tokens.map((k) => k.i)).size !== tokens.length) return 'Un seul type de jeton par hexagone';
    if (c.carpet) {
      if (tokens.length > 1 || use.mg || use.bomb > 1) return 'Tapis de bombes : une seule bombe';
    } else {
      if (tokens.length > 3) return '3 hexagones attaqués au maximum';
      const is = tokens.map((k) => k.i).sort((x, y) => x - y);
      if (is.some((i, n) => n && i !== is[n - 1] + 1)) return 'Les hexagones attaqués doivent se suivre';
      if (is.some((i) => this.unitAt(path[i].x, path[i].y)?.side !== other(this.turn))) return 'Un jeton se pose sur une unité ennemie';
      const many = tokens.filter((k) => k.n > 1);
      if (many.length && (many.length > 1 || many[0].kind !== c.stack || many[0].n > 3)) return 'Un seul jeton par hexagone';
    }
    if (opts.bombing) {
      if (p.type === 'fighter') return 'Un chasseur ne bombarde pas un objectif';
      if (!this.bombTarget(end)) return 'Aucun objectif à bombarder ici';
      if (opts.land) return 'L\'avion ne peut pas atterrir et bombarder l\'objectif';
      use.bomb++;
    }
    return use.mg > p.mg || use.bomb > p.bomb ? 'Plus assez de munitions' : null;
  },
  /** Jetons posés d'office : 1 par ennemi survolé (la bombe d'abord), sur la meilleure suite de 3 hexagones au plus. */
  airDefaultTokens(path) {
    if (!this._airMayFight()) return [];
    const p = this.air.planes[this.turn], c = this.airEffect() ?? {}, foe = path.map((h) => this.unitAt(h.x, h.y)).map((u) => (u && u.side !== this.turn ? u : null));
    if (c.carpet) {
      const worth = (h) => [h, ...neighbors(h.x, h.y, this.dims)].reduce((n, q, i) => { const u = this.unitAt(q.x, q.y); return n + (u ? (u.side === this.turn ? -1.2 : 1) * (i ? 1 : 2) : 0); }, 0);
      const best = path.map((h, i) => ({ i, v: worth(h) })).sort((x, y) => y.v - x.v)[0];
      return best && best.v > 0 && p.bomb ? [{ i: best.i, kind: 'bomb', n: 1 }] : [];
    }
    let run = [], best = [];
    for (let i = 0; i <= path.length; i++) {
      if (foe[i]) { run.push(i); if (run.length > 3) run.shift(); if (run.length > best.length) best = [...run]; } else run = [];
    }
    let { mg, bomb } = p;
    const out = [];
    for (const i of best) {
      const kind = bomb && !(c.mgDice && mg && foe[i].type !== 'artillery') ? 'bomb' : mg ? 'mg' : null;
      if (!kind) break;
      if (kind === 'bomb') bomb--; else mg--;
      out.push({ i, kind, n: 1 });
    }
    if (c.stack && out.length) { // les jetons en plus sur l'unité la plus facile à toucher
      const left = c.stack === 'bomb' ? bomb : mg, k = out.filter((q) => q.kind === c.stack).sort((x, y) => foe[x.i].figs - foe[y.i].figs)[0];
      if (k) k.n += Math.min(2, left);
    }
    return out;
  },
  airMove(path, opts = {}) {
    path = path.map((h) => (Array.isArray(h) ? { x: h[0], y: h[1] } : { x: h.x, y: h.y }));
    const no = this.airCheck(path, opts);
    this._assert(!no, no);
    const a = this.air, side = this.turn, p = a.planes[side], end = path[path.length - 1];
    const tokens = [...(opts.tokens ?? [])].sort((x, y) => x.i - y.i).map((k) => ({ kind: k.kind, n: k.n, ...path[k.i], unitId: this.unitAt(path[k.i].x, path[k.i].y)?.id ?? null }));
    this._emit({ type: 'airMove', side, plane: p.type, from: { x: p.x, y: p.y }, path, entering: !!a.act.entering });
    a.act.moved = true; a.act.undo = null;
    a.act.flight = { path, land: !!opts.land, bombing: !!opts.bombing, next: 0, todo: tokens };
    p.landed = false;
    this._airFly();
  },
  /** Pose les jetons un par un : l'adversaire peut tirer (Embuscade, DCA camouflée) à chaque jeton posé sur une de ses unités. */
  _airFly() {
    const a = this.air, side = this.turn, p = a.planes[side], f = a.act.flight;
    while (f.next < f.todo.length) {
      const k = f.todo[f.next++];
      p[k.kind] -= k.n;
      a.tokens.push(k);
      this._emit({ type: 'airToken', side, x: k.x, y: k.y, kind: k.kind, n: k.n });
      if (this.unit(k.unitId)?.side === other(side) && this._offerAir('oppToken', other(side), { unitId: k.unitId, x: k.x, y: k.y })) return;
    }
    const end = f.path[f.path.length - 1];
    Object.assign(p, { x: end.x, y: end.y, landed: f.land });
    a.act.entering = false; a.act.flight = null;
    if (f.bombing) { p.bomb--; a.bombing = { x: end.x, y: end.y, id: this.bombTarget(end).id }; this._emit({ type: 'airToken', side, x: end.x, y: end.y, kind: 'bomb', n: 1, objective: true }); }
    if (f.land) this._emit({ type: 'airLanded', side, plane: p.type });
    const foe = a.planes[other(side)];
    a.act.duel = !!foe && !foe.landed && !f.land && this._airMayFight() && distance(p, foe) === 1;
    if (this.airEffect()?.spot) {
      a.spotted = this.units.filter((u) => u.side !== side && distance(u, p) === 1).map((u) => u.id);
      this._emit({ type: 'airSpotted', side, unitIds: a.spotted });
    }
    if (!a.tokens.length && !a.bombing) a.act.attacked = true;
  },

  // ---------------------------------------------------------------- réactions de l'adversaire
  _offerAir(trigger, side, ctx) {
    const a = this.air;
    if (this.quiet || this.winner) return false;
    const cards = a.played[side] ? [] : a.hands[side].filter((c) => c.when === trigger).map((c) => c.id);
    const u = this.unit(ctx.unitId);
    if (trigger === 'oppToken' && BADGES[u?.badge]?.noFight) return false;
    const ambush = trigger === 'oppToken' && this.hands[side].some((c) => c.reaction === 'ambush');
    if (!cards.length && !ambush) return false;
    this.pending = { type: 'airOffer', side, trigger, cards, ambush, ctx, resumePhase: this.phase };
    this.phase = 'airOffer';
    return true;
  },
  /** Réponse : identifiant de carte, 'ambush' ou null. `dice` (tests) : { faces, confirm }. */
  airRespond(choice = null, dice = {}) {
    const p = this.pending, a = this.air;
    this._assert(p?.type === 'airOffer', 'Aucune réaction proposée');
    this._assert(choice === null || (choice === 'ambush' ? p.ambush : p.cards.includes(choice)), 'Cette carte ne peut pas être jouée maintenant');
    this.pending = null; this.phase = p.resumePhase;
    const { side, trigger, ctx } = p, foe = other(side);
    if (choice !== null) {
      let card = null;
      if (choice === 'ambush') {
        const [c] = this.hands[side].splice(this.hands[side].findIndex((q) => q.reaction === 'ambush'), 1);
        this.discard.push(c); this.ambushDraw.push(side);
        this._emit({ type: 'ambush', side, card: c });
      } else { card = this._airCard(side, choice); this._spendAir(side, card); }
      const u = this.unit(ctx.unitId);
      const n = trigger === 'oppDuel' ? PLANES[a.planes[side].type].duel : this._flakDice(u, 1);
      this._shootPlane(foe, n + (card?.flak ?? 0), { star: !!card, by: u ?? null, faces: dice.faces, confirm: dice.confirm, at: { x: ctx.x, y: ctx.y } });
      if (this.winner) return;
    } else this._emit({ type: 'airPass', side });
    if (!a.planes[foe]) { this._updateObjectives(); return; } // l'avion ne termine pas son attaque
    if (trigger === 'oppToken') this._airFly();
    else this._duelNow(ctx);
  },

  // ---------------------------------------------------------------- tirs contre un avion
  /** Dés d'une unité au sol contre un avion en vol (1 : au contact ou survolée). */
  _flakDice(u, dist) {
    return this.baseDice(u.type, u.type === 'artillery' ? Math.max(1, dist) : 1, u.badge) + (u.type === 'artillery' ? 1 : 0)
      + (u.side === this.turn ? (u.bonusDice ?? 0) + (dist <= 1 ? u.bonusClose ?? 0 : 0) : 0);
  },
  /** L'avion ennemi que cette unité peut attaquer maintenant : { distance, dice, landed } ou null. */
  planeTarget(unitId) {
    const u = this.unit(unitId), p = u && this.air?.planes[other(u.side)];
    if (!p || u.side !== this.turn || this.phase !== 'combat' || (this.pending && !(this.pending.type === 'breakthrough' && this.pending.unitId === u.id)) || !this._mayFight(u) || u.banzai) return null;
    const d = distance(u, p);
    if (d < 1) return null;
    if (p.landed) { // au sol : à portée, comme une unité au sol
      if (d > 1 && (d > this.range(u) || this._adjacentEnemy(u) || (this._needsLOS(u) && !this.lineOfSight(u, p)))) return null;
      const n = this.baseDice(u.type, d, u.badge);
      return n > 0 ? { distance: d, dice: n + (u.bonusDice ?? 0) + (d === 1 ? u.bonusClose ?? 0 : 0), landed: true } : null;
    }
    if (d > (u.type === 'artillery' ? 2 : 1)) return null;
    if (d > 1 && this._adjacentEnemy(u)) return null; // combat rapproché obligatoire
    return { distance: d, dice: this._flakDice(u, d), landed: false };
  },
  /** Attaque sol-air. `opts` : { card (Batteries anti-aériennes), faces, confirm (tests) }. */
  attackPlane(unitId, opts = {}) {
    const t = this.planeTarget(unitId), side = this.turn;
    this._assert(t, 'Cette unité ne peut pas attaquer l\'avion');
    const u = this.unit(unitId), card = opts.card ? this._airCard(side, opts.card) : null;
    if (opts.card) { this._assert(card?.when === 'ground' && !this.air.played[side], 'Cette carte ne peut pas être jouée maintenant'); this._spendAir(side, card); }
    this._uncamo(u);
    const extra = u.extraAttack;
    u.fought = true; u.extraAttack = false;
    if (extra) u.breakthroughDone = true;
    if (u.type === 'artillery' && u.artyCard && !u.shotTwice) { u.shotTwice = true; u.extraAttack = true; }
    this.pending = null;
    const { x, y } = this.air.planes[other(side)];
    const gone = this._shootPlane(other(side), t.dice + (card?.flak ?? 0), { star: !!card, by: u, faces: opts.faces, confirm: opts.confirm });
    if (gone && !this.winner) this._afterRetreat(u, { x, y }, t.distance); // prise de terrain, percée
    return gone;
  },
  /** Tir contre l'avion de `side` : un coup au but se confirme en relançant ses dés. Retourne true si l'avion quitte le plateau. */
  _shootPlane(side, n, { star = false, by = null, faces, confirm, at = null, duel = false }) {
    const a = this.air, p = a.planes[side], foe = other(side), pos = at ?? { x: p.x, y: p.y };
    faces ??= this.rollDice(n);
    const hits = faces.filter((f) => f === 'grenade' || (star && f === 'star') || (p.landed && f === 'flag')).length;
    let result = 'miss', again = null;
    if (hits && p.landed) result = 'down'; // au sol : détruit sans confirmation
    else if (hits) {
      again = confirm ?? this.rollDice(hits);
      result = again.includes('grenade') ? 'down' : again.includes('flag') ? 'left' : 'miss';
    }
    this._emit({ type: 'airShot', side, plane: p.type, by: by?.id ?? null, from: by ? { x: by.x, y: by.y } : a.planes[foe] && duel ? { x: a.planes[foe].x, y: a.planes[foe].y } : null, to: pos, faces, hits, confirm: again, result, duel });
    if (result === 'miss') return false;
    Object.assign(p, pos);
    this._removePlane(side, result);
    if (result === 'down') {
      a.lost[side].push(p.type);
      this.medals[foe] += 1;
      this._drawAir(foe);
      this._checkVictory();
    }
    return true;
  },

  // ---------------------------------------------------------------- duel
  canAirDuel() { const a = this.air; return this.phase === 'combat' && !this.pending && !!a?.act?.duel && !a.act.dueled && !!a.planes[other(this.turn)]; },
  /** `opts` : { card (As des as), faces, confirm (tests) }. */
  airDuel(opts = {}) {
    this._assert(this.canAirDuel(), 'Aucun duel possible');
    const a = this.air, side = this.turn;
    let ace = this.airEffect()?.ace ? this.airEffect() : null;
    if (opts.card) {
      const card = this._airCard(side, opts.card);
      this._assert(card?.when === 'duel' && card.types.includes(a.planes[side].type) && !a.played[side], 'Cette carte ne peut pas être jouée maintenant');
      this._spendAir(side, card); ace = card;
    }
    a.act.dueled = true;
    const ctx = { ace: ace?.ace ?? 0, faces: opts.faces, confirm: opts.confirm, x: a.planes[side].x, y: a.planes[side].y };
    if (!this._offerAir('oppDuel', other(side), ctx)) this._duelNow(ctx);
  },
  _duelNow({ ace, faces, confirm }) {
    this._shootPlane(other(this.turn), PLANES[this.air.planes[this.turn].type].duel + ace, { star: ace > 0, faces, confirm, duel: true });
  },

  // ---------------------------------------------------------------- attaque air-sol
  canAirAttack() { const a = this.air; return this.phase === 'combat' && !this.pending && !!a?.act?.moved && !a.act.attacked && (a.tokens.length > 0 || !!a.bombing); },
  /** Résout tous les jetons, dans l'ordre du vol. `dice` (tests) : liste de listes de faces. */
  airAttack(dice = null) {
    this._assert(this.canAirAttack(), 'Aucune attaque aérienne à résoudre');
    const a = this.air, c = this.airEffect() ?? {}, q = [];
    for (const k of a.tokens) {
      if (c.carpet) {
        for (const h of [k, ...neighbors(k.x, k.y, this.dims)]) { const u = this.unitAt(h.x, h.y); if (u) q.push({ unitId: u.id, x: h.x, y: h.y, kind: 'bomb', dice: (h === k ? 2 : 1) + (h === k ? a.act.bonus : 0) }); }
      } else {
        const u = this.unit(k.unitId);
        if (!u || u.x !== k.x || u.y !== k.y) continue; // cible partie : jeton retiré
        const hard = c.antitank && (u.type === 'armor' || !!this._bunkerIn(this.cell(k.x, k.y)));
        const per = k.kind === 'mg' ? c.mgDice ?? 1 : hard ? c.antitank : c.bombDice ?? 1;
        q.push({ unitId: u.id, x: k.x, y: k.y, kind: k.kind, dice: k.n * (per + a.act.bonus) });
      }
    }
    a.queue = q.map((k, i) => ({ ...k, forced: dice?.[i] ?? null, star: !!c.star, firm: !!c.firm }));
    a.queue.push({ objective: true, forced: dice?.[q.length] ?? null });
    a.tokens = [];
    a.act.attacked = true;
    this._airNext();
  },
  _airNext() {
    const a = this.air;
    this.pending = null; this.phase = 'combat';
    while (a.queue?.length && !this.winner) {
      const k = a.queue.shift();
      if (k.objective) { this._airBombObjective(k.forced); continue; }
      const u = this.unit(k.unitId);
      if (!u || u.x !== k.x || u.y !== k.y) continue;
      const faces = k.forced ?? this.rollDice(k.dice);
      const { hits, flags: raw, reroll } = this._airHits(u, faces, k);
      const flags = Math.max(0, raw - (k.firm && !u.ignoreFlags ? 0 : this._ignoredFlags(u)));
      this._emit({ reroll, type: 'attack', attackerId: null, targetId: u.id, distance: 0, faces, hits, flags, air: k.kind, side: this.turn, to: { x: u.x, y: u.y } });
      this._lose(u, Math.min(hits, u.figs), other(u.side));
      if (this.winner) return;
      if (flags > 0 && this.units.includes(u)) { this._checkFlags({ kind: 'air', attackerId: null, targetId: u.id, flags, origin: { x: u.x, y: u.y }, dist: 0 }); return; }
    }
    a.queue = null;
    this._updateObjectives();
  },
  /** Mitrailleuse : symbole de l'unité ; bombe : symbole ou grenade ; étoile avec certaines cartes. */
  _airHits(u, faces, { kind, star }) {
    const B = BADGES[u.badge] ?? {};
    let on = [...SYMBOL[u.type]];
    if (B.naval || B.sniper) on = [];
    if (kind === 'bomb') on.push('grenade');
    if ((star || B.starVulnerable) && !B.naval) on.push('star');
    const hits = faces.filter((f) => on.includes(f)).length, flags = faces.filter((f) => f === 'flag').length;
    if (!B.tough) return { hits, flags };
    const reroll = hits ? this.rollDice(hits) : undefined; // Tigre : à confirmer par une grenade
    return { hits: reroll?.includes('grenade') ? 1 : 0, flags: 0, reroll };
  },
  _airBombObjective(forced) {
    const a = this.air, b = a.bombing;
    if (!b) return;
    a.bombing = null;
    const faces = forced ?? this.rollDice(1), hit = faces.includes('grenade'), o = this.objectives.find((q) => q.id === b.id);
    this._emit({ type: 'airBombing', side: this.turn, x: b.x, y: b.y, faces, hit, name: o.name });
    if (!hit) return;
    a.bombedHexes.push(key(b.x, b.y));
    if (o.permanent) o.claimed = true; else a.bombed[o.id] = true;
    this._checkVictory();
  },
  /** Une unité au sol ennemie reprend l'objectif bombardé. */
  _airObjectives() {
    for (const o of this.objectives) if (this.air?.bombed[o.id] && this.unitAt(o.x, o.y)?.side === other(o.side)) { delete this.air.bombed[o.id]; this._emit({ type: 'airRetaken', name: o.name }); }
  },
  /** Repérage : +1 dé pour les unités au sol contre une unité repérée. */
  _spotBonus(u, t) { return this.air?.spotted.includes(t.id) && u.side === this.turn ? 1 : 0; },
};

export const installAir = (Game) => { for (const [k, f] of Object.entries(methods)) Object.defineProperty(Game.prototype, k, { value: f, writable: true, configurable: true }); };
