// Cartes Combat (Battle Map série 2 n° 2, docs/REGLES_CARTES_COMBAT.md) : méthodes ajoutées à la classe Game.
//
// this.combat = null (option non choisie) ou { kind, deck, discard, hands, shield, storm, artyDie, demine, shelter, camoAll, mute }.
//   shield : camp qui a joué une carte Combat avec sa carte de Commandement ce tour-ci (l'adversaire ne peut plus en jouer contre lui)
//   storm  : camp gêné par la Tempête de sable ; mute : réactions que le camp ne veut plus se voir proposer ce tour-ci
// À son tour : combatPlays() liste ce qui est jouable, playCombat() joue la carte.
// En réaction : _offerCombat() met la partie en phase 'combatOffer', respondCombat() y répond.
// Hexagone à choisir (renfort, repli…) : phase 'combatPlace', placeCombat() ou skipCombatPlace().

import { key, isValid, neighbors, distance, sectionsFor, retreatNeighbors } from './hex.js';
import { TERRAINS, OBSTACLES } from './data/terrains.js';
import { BADGES, DEFAULT_FIGURES } from './data/badges.js';
import { COMBAT_SPECIALS, makeCombatDeck } from './data/combat-decks.js';

const other = (side) => (side === 'allies' ? 'axis' : 'allies');
// Figurines d'une boîte de base par camp : un renfort doit arriver complet (« figurines disponibles »)
const STOCK = { infantry: 42, armor: 24, artillery: 6 };
const NO_BUILDING = new Set(['cemetery']); // les autres terrains « construits » sont repérés par leur attribut
const BUILDINGS = new Set(['village', 'church', 'ruins']);

const methods = {
  // ---------------------------------------------------------------- pioche
  _initCombat(kind) {
    this.combat = null;
    if (!kind) return;
    const deck = makeCombatDeck(kind);
    this._assert(deck.length, `Paquet de cartes Combat inconnu : ${kind}`);
    this.combat = { kind, deck: this.rng.shuffle(deck), discard: [], hands: { allies: [], axis: [] } };
    this._resetCombatTurn();
    for (const side of ['allies', 'axis']) for (let i = 0; i < 2; i++) this._drawCombat(side, true);
  },
  _resetCombatTurn() {
    if (this.combat) Object.assign(this.combat, { shield: null, storm: null, artyDie: 0, artyNaval: 0, demine: false, shelter: false, camoAll: false, mute: { allies: [], axis: [] } });
  },
  _drawCombat(side, silent = false) {
    const c = this.combat;
    if (!c) return;
    if (!c.deck.length) { c.deck = this.rng.shuffle(c.discard); c.discard = []; }
    const card = c.deck.pop();
    if (!card) return;
    c.hands[side].push(card);
    if (!silent) this._emit({ type: 'combatDraw', side });
  },
  /** Action héroïque : pioche et défausse Combat mélangées, puis chaque joueur pioche une carte. */
  _heroicCombat() {
    const c = this.combat;
    if (!c) return;
    c.deck = this.rng.shuffle([...c.deck, ...c.discard]); c.discard = [];
    this._drawCombat(this.turn); this._drawCombat(other(this.turn));
  },
  combatSpecial() { return this.combat ? COMBAT_SPECIALS[this.combat.kind] : null; },
  _combatCard(side, id) { return this.combat?.hands[side].find((c) => c.id === id); },
  _spendCombat(side, card, special) {
    const c = this.combat;
    c.hands[side].splice(c.hands[side].indexOf(card), 1);
    c.discard.push(card);
    this._emit({ type: 'combatCard', side, card, special: special ? this.combatSpecial().name : null });
  },

  // ---------------------------------------------------------------- à son tour
  _acted(u) { return (u.moved > 0 && !u.deployed) || u.fought; },
  /** Aucune unité n'a encore bougé ni combattu (« en même temps que votre carte de Commandement »). */
  _combatFresh() { return this.phase === 'activate' || !this.units.some((u) => u.side === this.turn && this._acted(u)); },
  _isVehicle(u) { return u.type === 'armor' || !!BADGES[u.badge]?.onWheels; },
  _isBuilding(h) {
    const c = this.cell(h.x, h.y);
    return !!c && !NO_BUILDING.has(c.terrain) && (BUILDINGS.has(c.terrain) || !!TERRAINS[c.terrain].building || !!c.rail);
  },
  _typeOk(u, types) { return !types || types.some((t) => (t === 'vehicle' ? !!BADGES[u.badge]?.onWheels : u.type === t)); },
  _sandbagOk(u) {
    const c = this.cell(u.x, u.y), T = TERRAINS[c.terrain];
    return !T.isSea && !c.ford && !T.noBridgeAccess && !c.obstacles.some((o) => ['sandbags', 'bunker', 'casemate', 'antitank'].includes(o));
  },
  _sandbag(u) {
    if (!this._sandbagOk(u)) return;
    this.cell(u.x, u.y).obstacles.push('sandbags');
    this._emit({ type: 'obstacleAdded', obstacle: 'sandbags', x: u.x, y: u.y });
  },
  _camouflage(u) { if (!u.camo) { u.camo = true; this._emit({ type: 'camouflage', unitId: u.id, on: true }); } },
  _uncamo(u) { if (u.camo) { u.camo = false; this._emit({ type: 'camouflage', unitId: u.id, on: false }); } },

  /**
   * Peut-on jouer cette carte maintenant ? Retourne null (non) ou { units, max } :
   * `units` = unités parmi lesquelles choisir (null : aucun choix à faire), `max` = nombre d'unités à choisir.
   */
  combatOption(card, special = false) {
    const side = this.turn, ph = this.phase, c = this.combat;
    if (!c || !card || this.winner || !c.hands[side].includes(card)) return null;
    const mine = this.units.filter((u) => u.side === side && u.activated && !u.moveOnly);
    const pick = (list, max = 1) => (list.length ? { units: list.map((u) => u.id), max } : null);
    const free = !this.pending;
    if (special) {
      if (!card.sym || ph !== 'combat' || !free) return null;
      const sp = this.combatSpecial().id;
      if (sp === 'ardor') return pick(mine.filter((u) => u.type !== 'artillery' && this.legalTargets(u.id).some((t) => t.distance > 1)));
      if (sp === 'fury') return pick(mine.filter((u) => u.type === 'infantry' && TERRAINS[this.cell(u.x, u.y).terrain].jungle && this.legalTargets(u.id).some((t) => t.distance === 1)));
      return null; // Ténacité : seulement en réaction, quand des drapeaux sont obtenus
    }
    if (card.side && card.side !== side) return null;
    if (card.when === 'ground') return this.pending?.type === 'takeGround' && this.pending.ground !== false && this.unit(this.pending.unitId)?.type === 'infantry' ? { units: null } : null;
    if (!free || !['activate', 'move', 'combat'].includes(ph)) return null;
    if (card.when === 'command' && !this._combatFresh()) return null;
    const ready = (u) => !u.moved && !u.fought && !u.noMove && !u.rooted && this._typeOk(u, card.types);
    switch (card.effect) {
      case 'reinforce':
        if (card.when === 'before' ? ph !== 'activate' : ph !== 'combat') return null;
        return { units: null };
      case 'extraOrder': return ph === 'activate' && this.playedCard?.kind === 'section' ? { units: null } : null;
      case 'artyDie': return ph === 'activate' ? { units: null } : (mine.some((u) => this._artyCounts(u, card) && !u.fought) ? { units: null } : null);
      case 'recruits': return ph !== 'activate' && mine.some((u) => u.type === 'infantry' && u.figs < u.maxFigs) ? { units: null } : null;
      case 'shelter': case 'camoAll': case 'demine': return ph === 'activate' || mine.some((u) => u.type === 'infantry') ? { units: null } : null;
      case 'extraMove': case 'raid': case 'fightIn': case 'plainIn':
        return ph === 'move' ? pick(mine.filter(ready), card.max ?? 1) : null;
      case 'street':
        return ph === 'combat' ? pick(mine.filter((u) => u.type !== 'artillery' && this.legalTargets(u.id).some((t) => t.distance === 1)
          && [u, ...neighbors(u.x, u.y, this.dims)].some((h) => this._isBuilding(h)))) : null;
      case 'camouflage': return ph === 'combat' ? pick(mine.filter((u) => this._acted(u) && !u.camo && !this.isNaval(u))) : null;
      case 'sandbag': return ph === 'combat' ? pick(mine.filter((u) => (card.both ? u.moved > 0 && !u.deployed && u.fought : this._acted(u)) && this._typeOk(u, card.types) && !this.isNaval(u) && this._sandbagOk(u))) : null;
      case 'reposition': {
        if (ph !== 'combat') return null;
        const l = mine.filter((u) => u.type === 'artillery' && !this.isNaval(u) && u.fought && !u.extraAttack && this._reachWith(u, card.move, card.free).length);
        return card.all ? (l.length ? { units: null } : null) : pick(l);
      }
      default: return null;
    }
  },
  /** Cartes de la main du joueur dont c'est le tour, avec ce qu'il peut en faire : [{ card, effect, special }]. */
  combatPlays() {
    return (this.combat?.hands[this.turn] ?? []).map((card) => ({ card, effect: this.combatOption(card), special: this.combatOption(card, true) }));
  },
  /** Joue une carte Combat pendant son tour. `opts` : { special, units: [ids], dice (tests) }. */
  playCombat(cardId, opts = {}) {
    const side = this.turn, card = this._combatCard(side, cardId), o = this.combatOption(card, !!opts.special);
    this._assert(o, 'Cette carte Combat ne peut pas être jouée maintenant');
    const ids = [...new Set(opts.units ?? [])];
    if (o.units) this._assert(ids.length >= 1 && ids.length <= o.max && ids.every((id) => o.units.includes(id)), 'Choix d\'unité impossible pour cette carte');
    const us = o.units ? ids.map((id) => this.unit(id)) : [];
    const c = this.combat;
    this._spendCombat(side, card, !!opts.special);
    for (const u of us) u.carded = true;
    if (opts.special) {
      if (this.combatSpecial().id === 'ardor') us[0].bonusRanged += 1; else us[0].bonusClose += 1;
      return;
    }
    if (card.when === 'command' || card.shield) c.shield = side;
    switch (card.effect) {
      case 'reinforce': this._combatReinforce(side, card, opts.dice); break;
      case 'extraOrder': {
        const secs = ['left', 'center', 'right'].filter((s) => this.orders[s] > 0);
        this.orders.bonus = (this.orders.bonus ?? 0) + 1;
        this.rule.bonusSecs = [...new Set([...(this.rule.bonusSecs ?? []), ...secs])];
        break;
      }
      case 'artyDie': c.artyDie += 1; if (card.naval) c.artyNaval += 1; break;
      case 'recruits': this._recruits(side, opts.dice); break;
      case 'shelter': c.shelter = true; break;
      case 'camoAll': c.camoAll = true; break;
      case 'demine': c.demine = true; break;
      case 'extraMove': for (const u of us) u.extraMove += 1; break;
      case 'raid': Object.assign(us[0], { infiltrator: true, stage: 0, raid: card.move, noGround: !!card.noGround }); us[0].bonusDice += card.die; break;
      case 'fightIn': us[0].fightIn = card.terrain === 'forest' ? ['forest', 'forestHill'] : [card.terrain]; break;
      case 'plainIn': us[0].plainIn = [card.terrain]; us[0].extraMove += card.extra ?? 0; break;
      case 'street': us[0].bonusClose += 1; break;
      case 'camouflage': this._camouflage(us[0]); break;
      case 'sandbag': this._sandbag(us[0]); break;
      case 'reposition': {
        const l = card.all ? this.units.filter((u) => u.side === side && u.activated && u.type === 'artillery' && !this.isNaval(u) && u.fought && !u.extraAttack) : us;
        for (const u of l) u.carded = true;
        this._nextReposition(l.map((u) => u.id), card.move, !!card.free);
        break;
      }
      case 'heart': { const u = this.unit(this.pending.unitId); u.carded = true; u.heart = true; this.takeGround(true); break; }
      default: throw new Error(`Effet de carte Combat inconnu : ${card.effect}`);
    }
  },

  _artyCounts(u, card) { return u.type === 'artillery' && (!this.isNaval(u) || !!card.naval); },
  /** Dés en plus des Observateurs pour cette unité. */
  _artyBonus(u) {
    const c = this.combat;
    if (!c?.artyDie || u.type !== 'artillery' || u.side !== this.turn || !u.activated) return 0;
    return this.isNaval(u) ? c.artyNaval : c.artyDie;
  },
  _storm(u) { return !!this.combat?.storm && this.combat.storm === u.side && this.turn === u.side; },

  _recruits(side, dice) {
    let i = 0;
    for (const u of this.units.filter((q) => q.side === side && q.activated && q.type === 'infantry' && q.figs < q.maxFigs)) {
      const faces = dice?.[i++] ?? this.rollDice(2);
      const gain = Math.min(u.maxFigs - u.figs, faces.filter((f) => f === 'infantry' || f === 'star').length);
      u.figs += gain; u.carded = true;
      this._emit({ type: 'heal', unitId: u.id, faces, gain, figs: u.figs });
    }
  },
  /** Fin du tour : effets « sur toutes vos unités d'infanterie qui se sont déplacées et/ou ont combattu ». */
  _combatEndTurn(side, drew) {
    const c = this.combat;
    if (!c) return;
    if (c.shelter || c.camoAll) for (const u of this.units) {
      if (u.side !== side || !u.activated || u.moveOnly || u.type !== 'infantry' || this._onWheels(u) || !this._acted(u)) continue;
      if (c.shelter) this._sandbag(u);
      if (c.camoAll) this._camouflage(u);
    }
    if (drew) this._drawCombat(side); // après une Reconnaissance (jamais Reconnaissance en force)
  },

  // ---------------------------------------------------------------- déminage (DC14)
  canDemine(unitId) {
    const u = this.unit(unitId);
    return !!u && !!this.combat?.demine && this.phase === 'combat' && !this.pending && u.side === this.turn && u.type === 'infantry' && this._mayFight(u) && this.hasObstacle(u.x, u.y, 'mines');
  },
  demine(unitId) {
    this._assert(this.canDemine(unitId), 'Déminage impossible');
    const u = this.unit(unitId);
    u.fought = true;
    this._removeMines(u);
  },
  _removeMines(h) {
    const cell = this.cell(h.x, h.y);
    cell.obstacles.splice(cell.obstacles.indexOf('mines'), 1);
    delete this.mines[key(h.x, h.y)];
    this._emit({ type: 'obstacleRemoved', obstacle: 'mines', x: h.x, y: h.y, reason: 'engineer' });
  },

  // ---------------------------------------------------------------- hexagone à choisir
  _askPlace(p) {
    this.pending = { type: 'combatPlace', resumePhase: this.phase, ...p };
    this.phase = 'combatPlace';
  },
  _placed(p) { this.pending = null; this.phase = p.resumePhase; },
  placeCombat(x, y, choice = 0) {
    const p = this.pending;
    this._assert(p?.type === 'combatPlace', 'Aucun hexagone à choisir');
    const h = p.hexes.find((q) => q.x === x && q.y === y && (q.choices?.includes(choice) ?? true));
    this._assert(h, 'Hexagone impossible');
    switch (p.kind) {
      case 'reinforce': {
        const t = p.types[choice];
        const u = this._combatUnit(p.side, t.type, t.badge ?? null, x, y);
        if (p.fights) Object.assign(u, { activated: true, noMove: true, carded: true });
        this._placed(p);
        this._emit({ type: 'reinforcement', unitId: u.id, side: u.side, unitType: u.type, x, y, name: BADGES[u.badge]?.name ?? { infantry: 'infanterie', armor: 'blindés', artillery: 'artillerie' }[u.type] });
        this._updateObjectives();
        break;
      }
      case 'reposition': {
        const u = this.unit(p.unitId);
        this._shift(u, h.path, 'move');
        this._placed(p);
        this._iceCheck(u, h.path); this._mineCheck(u);
        this._updateObjectives();
        if (!this.winner) this._nextReposition(p.queue, p.move, p.free);
        break;
      }
      case 'fallBack': case 'noAmmo': {
        const u = this.unit(p.unitId), a = this.unit(p.attackerId);
        this._shift(u, h.path, 'retreat');
        a.fought = true; a.cannotFight = true; a.extraAttack = false;
        this._placed(p); this.phase = 'combat';
        if (p.kind === 'fallBack') this._iceCheck(u, h.path);
        this._updateObjectives();
        break;
      }
      case 'hidden': {
        const nation = this.units.find((q) => q.side === p.side && q.type === 'infantry')?.nation ?? null;
        const u = this._combatUnit(p.side, 'infantry', null, x, y);
        Object.assign(u, { figs: 1, maxFigs: 1, medalValue: 0, rooted: true, nation });
        this._placed(p);
        this._emit({ type: 'reinforcement', unitId: u.id, side: u.side, unitType: 'infantry', x, y, name: 'position dissimulée' });
        // plusieurs unités ennemies à côté : le joueur choisit celle qu'il attaque
        const near = h.targetIds.map((id) => this.unit(id));
        if (near.length > 1) this._askPlace({ side: p.side, kind: 'hiddenTarget', unitId: u.id, hexes: near.map((t) => ({ x: t.x, y: t.y, targetId: t.id })), dice: p.dice });
        else this._strikeBack(u, near[0], { kind: 'hidden' }, p.dice);
        break;
      }
      case 'hiddenTarget':
        this._placed(p);
        this._strikeBack(this.unit(p.unitId), this.unit(h.targetId), { kind: 'hidden' }, p.dice);
        break;
      default: break;
    }
  },
  skipCombatPlace() {
    const p = this.pending;
    this._assert(p?.type === 'combatPlace' && p.optional, 'Il faut choisir un hexagone');
    this._placed(p);
    if (p.kind === 'reposition') this._nextReposition(p.queue, p.move, p.free);
  },
  _shift(u, path, type) {
    const to = path[path.length - 1];
    this._leaveHex(u);
    this._emit({ type, unitId: u.id, from: { x: u.x, y: u.y }, path });
    u.x = to.x; u.y = to.y;
    if (type === 'move') { u.moved = Math.max(1, u.moved); this._enterHex(u); } else this._enterHexNoStop(u);
  },
  _combatUnit(side, type, badge, x, y) {
    const figs = BADGES[badge]?.figures ?? DEFAULT_FIGURES[type];
    let n = 1;
    while (this.unit(`${side[0]}k${n}`)) n++;
    const u = { id: `${side[0]}k${n}`, side, type, badge, nation: null, medalValue: 1, x, y, figs, maxFigs: figs, ...this._freshFlags() };
    this.units.push(u);
    return u;
  },

  // ---------------------------------------------------------------- renforts
  _combatReinforce(side, card, dice) {
    const face = dice?.[0] ?? this.rollDice(1)[0];
    const all = card.table[face] ?? [];
    const near = (h) => this.units.some((u) => u.side === side && distance(u, h) === 1);
    const home = this.homeEdge[side] === 'top' ? 0 : this.rows - 1;
    const hexes = new Map();
    all.forEach((t, i) => {
      const figs = BADGES[t.badge]?.figures ?? DEFAULT_FIGURES[t.type];
      const used = this.units.filter((u) => u.side === side && u.type === t.type).reduce((n, u) => n + u.figs, 0);
      if (used + figs > STOCK[t.type]) return; // pas assez de figurines : pas d'unité complète
      for (const h of this.hexes) {
        if (card.where === 'home' ? h.y !== home : !near(h)) continue;
        if (!this._canStand({ side, type: t.type, badge: t.badge ?? null }, h)) continue;
        const k = key(h.x, h.y);
        if (!hexes.has(k)) hexes.set(k, { x: h.x, y: h.y, choices: [] });
        hexes.get(k).choices.push(i);
      }
    });
    this._emit({ type: 'combatRoll', side, face, none: !hexes.size });
    if (hexes.size) this._askPlace({ side, kind: 'reinforce', types: all, hexes: [...hexes.values()], fights: !!card.fights });
  },
  /** L'unité peut-elle être posée sur cet hexagone libre ? */
  _canStand(ghost, h) {
    const c = this.cell(h.x, h.y);
    if (!c || this.unitAt(h.x, h.y) || this.planeAt(h.x, h.y) || this._seaOrImpassable(h.x, h.y) || this._blocked(c, ghost) || this._bunkerForbidden(c, ghost)) return false;
    if (ghost.type === 'artillery' && TERRAINS[c.terrain].noArtillery) return false;
    return this._onFoot(ghost) || !(TERRAINS[c.terrain].mountain || c.obstacles.some((o) => OBSTACLES[o].infantryOnly));
  },

  // ---------------------------------------------------------------- repositionnement de l'artillerie
  _reachWith(u, n, free) {
    const keep = { allow: u.allow, infiltrator: u.infiltrator, noMove: u.noMove };
    Object.assign(u, { allow: n, infiltrator: !!free, noMove: false });
    const out = [...this.reachable(u.id).values()];
    Object.assign(u, keep);
    return out;
  },
  _nextReposition(ids, move, free) {
    const [id, ...queue] = ids;
    if (!id) return;
    const u = this.unit(id), hexes = u ? this._reachWith(u, move, free) : [];
    if (!hexes.length) { this._nextReposition(queue, move, free); return; }
    this._askPlace({ side: this.turn, kind: 'reposition', unitId: id, hexes, queue, move, free, optional: true });
  },

  // ---------------------------------------------------------------- réactions
  _reactOk(card, trigger, side, ctx) {
    const c = this.combat, foe = other(side);
    if (trigger === 'oppDice' && this.combatSpecial().id === 'tenacity' && card.sym && ctx.flags > 0) return true; // seulement pour sa propre unité
    if (card.when !== trigger || (card.side && card.side !== side) || c.shield === foe) return false;
    const u = this.unit(ctx.unitId), t = this.unit(ctx.targetId);
    if (u?.carded) return false; // l'unité profite déjà d'une carte Combat ce tour-ci
    switch (card.effect) {
      case 'storm': return this.phase === 'activate' || this.phase === 'sectionChoice';
      case 'stall': return !card.vehicles || this._isVehicle(u);
      case 'firstStrike': return ctx.dist === 1 && !BADGES[t.badge]?.noFight;
      case 'fallBack': return (!card.close || ctx.dist === 1) && this._fallBackHexes(t, 3).length > 0;
      case 'noAmmo': return (!card.ranged || ctx.dist > 1) && this._ammoHexes(u, card).length > 0;
      case 'lastStand': return ['attack', 'strike'].includes(ctx.kind) && !this.unit(ctx.attackerId)?.carded
        && (ctx.flags > 0 || (ctx.dist === 1 && !BADGES[t.badge]?.noFight));
      case 'hidden': return this._hiddenHexes(side).length > 0;
      default: return false;
    }
  },
  /** Propose à `side` les cartes Combat jouables en réaction. Retourne true si la partie attend sa réponse. */
  _offerCombat(trigger, side, ctx = {}) {
    if (!this.combat || this.quiet || this.winner || this.combat.mute[side].includes(trigger)) return false;
    const cards = this.combat.hands[side].filter((c) => this._reactOk(c, trigger, side, ctx)).map((c) => c.id);
    if (!cards.length) return false;
    this.pending = { type: 'combatOffer', side, trigger, cards, ctx, resume: this.pending, resumePhase: this.phase };
    this.phase = 'combatOffer';
    return true;
  },
  /** En réaction, la carte se joue-t-elle en Ténacité ou pour son effet ? (Ténacité et Baroud se jouent sur les dés adverses) */
  _asSpecial(card, p) { return p.trigger === 'oppDice' && card.effect !== 'lastStand'; },
  /** Réponse : `cardId` ou null pour ne rien jouer. `opts` : { mute: ne plus proposer ce tour-ci, dice (tests) }. */
  respondCombat(cardId = null, opts = {}) {
    const p = this.pending;
    this._assert(p?.type === 'combatOffer', 'Aucune carte Combat proposée');
    this._assert(cardId === null || p.cards.includes(cardId), 'Cette carte ne peut pas être jouée maintenant');
    const { side, ctx, trigger } = p;
    this.pending = p.resume ?? null; this.phase = p.resumePhase;
    if (cardId === null) {
      if (opts.mute) this.combat.mute[side].push(trigger);
      this._emit({ type: 'combatPass', side });
      return this._combatGoOn(trigger, ctx);
    }
    const card = this._combatCard(side, cardId), special = this._asSpecial(card, p);
    this._spendCombat(side, card, special);
    const u = this.unit(ctx.unitId), t = this.unit(ctx.targetId);
    if (special) { ctx.flags -= 1; return this._checkFlags(ctx); }
    switch (card.effect) {
      case 'storm': this.combat.storm = this.turn; return undefined;
      case 'stall':
        u.noMove = true; u.bridgeStep = null;
        if (!card.canFight || u.moveOnly) u.cannotFight = true;
        this._emit({ type: 'stalled', unitId: u.id });
        return undefined;
      case 'firstStrike': return this._firstStrike(u, t, ctx.forcedDice, opts.dice, card.japDie && this._isJapInf(t) ? 1 : 0);
      case 'fallBack': return this._askPlace({ side, kind: 'fallBack', unitId: t.id, attackerId: u.id, hexes: this._fallBackHexes(t, 3) });
      case 'noAmmo': return this._askPlace({ side: u.side, kind: 'noAmmo', unitId: u.id, attackerId: u.id, hexes: this._ammoHexes(u, card) });
      case 'hidden': return this._askPlace({ side, kind: 'hidden', hexes: this._hiddenHexes(side), dice: opts.dice });
      case 'lastStand': return this._lastStand(ctx, opts.dice);
      default: throw new Error(`Réaction inconnue : ${card.effect}`);
    }
  },
  /** Personne ne réagit (plus) : l'action de l'adversaire continue. */
  _combatGoOn(trigger, ctx) {
    if (trigger === 'oppMove') return this._doMove(ctx.unitId, ctx.x, ctx.y);
    if (trigger === 'oppAttack') return this._attackNow(this.unit(ctx.unitId), this.unit(ctx.targetId), ctx.forcedDice);
    if (trigger === 'oppDice') return this._flagsDone(ctx);
    return undefined;
  },

  /** Repli : jusqu'à `n` hexagones vers sa ligne de départ, à travers les unités, sans s'arrêter ; jamais sur un hexagone infranchissable. */
  _fallBackHexes(t, n) {
    if (this.isNaval(t) || this.isAboard(t) || t.rooted || (t.type === 'artillery' && this._inBunker(t))) return [];
    const found = new Map(), edge = this.homeEdge[t.side], foot = this._onFoot(t) ? 'infantry' : 'armor';
    const pass = (from, h) => {
      const c = this.cell(h.x, h.y);
      return !!c && isValid(h.x, h.y, this.dims) && !this._seaOrImpassable(h.x, h.y) && !this._blocked(c, t) && !this._bunkerForbidden(c, t)
        && !(TERRAINS[c.terrain].noArtillery && t.type === 'artillery') && this._bankStepOk(from, h) && this._bridgeEntryOk(from, h) && this._mountainStepOk(from, h, foot)
        && !c.obstacles.some((o) => OBSTACLES[o].infantryOnly && !this._onFoot(t));
    };
    const dfs = (pos, path) => {
      if (path.length >= n) return;
      for (const nb of retreatNeighbors(pos.x, pos.y, edge, this.dims)) {
        if (!pass(pos, nb)) continue;
        const np = [...path, { x: nb.x, y: nb.y }], k = key(nb.x, nb.y);
        if (!this.unitAt(nb.x, nb.y) && !this.planeAt(nb.x, nb.y) && !(found.get(k)?.path.length <= np.length)) found.set(k, { x: nb.x, y: nb.y, path: np });
        dfs(nb, np);
      }
    };
    dfs({ x: t.x, y: t.y }, []);
    return [...found.values()];
  },
  /** Plus de munitions : ligne de départ de sa section ('home'), ou 4 hexagones en arrière dans sa section / toute sa ligne de départ ('four'). */
  _ammoHexes(u, card) {
    if (this.isNaval(u) || this.isAboard(u) || u.rooted || (u.type === 'artillery' && this._inBunker(u))) return [];
    const edge = this.homeEdge[u.side], home = edge === 'top' ? 0 : this.rows - 1, back = u.y + (edge === 'top' ? -4 : 4);
    const secs = sectionsFor(u.x, u.y, edge, this.dims), same = (h) => sectionsFor(h.x, h.y, edge, this.dims).some((s) => secs.includes(s));
    return this.hexes.filter((h) => (card.where === 'home' ? h.y === home && same(h) : h.y === home || (h.y === back && distance(h, u) === 4 && same(h))) && this._canStand(u, h))
      .map((h) => ({ x: h.x, y: h.y, path: [{ x: h.x, y: h.y }] }));
  },
  /** Position dissimulée : jungles libres à côté d'une unité ennemie activée qui vient de se déplacer. */
  _hiddenHexes(side) {
    if (this.units.some((u) => u.side !== side && u.fought)) return []; // « juste après la phase de mouvement »
    const moved = this.units.filter((u) => u.side !== side && u.activated && u.moved > 0 && !u.deployed && !u.carded);
    return this.hexes.filter((h) => TERRAINS[this.cell(h.x, h.y).terrain].jungle && !this.unitAt(h.x, h.y) && !this.planeAt(h.x, h.y))
      .map((h) => ({ x: h.x, y: h.y, targetIds: moved.filter((u) => distance(u, h) === 1).map((u) => u.id) })).filter((h) => h.targetIds.length);
  },

  /** `t` lance ses dés contre `u` hors de son tour ; `after` = suite à donner (voir _flagsDone). */
  _strikeBack(t, u, after, dice, bonus = 0) {
    this._uncamo(t);
    const n = this.diceCount(t, u);
    const faces = dice ?? this.rollDice(n + (n > 0 ? bonus : 0));
    const { hits, flags: raw, reroll } = this._resolveDice(t, u, faces);
    const flags = Math.max(0, raw - this._ignoredFlags(u));
    this._emit({ reroll, type: 'attack', attackerId: t.id, targetId: u.id, distance: 1, faces, hits, flags, ambush: after.kind === 'ambush', riposte: after.kind === 'riposte' ? 'combat' : undefined, from: { x: t.x, y: t.y }, to: { x: u.x, y: u.y }, attackerType: t.type });
    this._lose(u, Math.min(hits, u.figs), t.side);
    if (this.winner) return { ambush: true };
    if (!this.units.includes(u)) { this.pending = null; this.phase = 'combat'; return { ambush: true, attackerKilled: true }; }
    const r = this._checkFlags({ ...after, attackerId: t.id, targetId: u.id, flags, origin: { x: u.x, y: u.y }, dist: 1 });
    return flags > 0 ? { ambush: true, retreat: true } : r ?? { ambush: true };
  },
  _lastStand(ctx, dice) {
    const t = this.unit(ctx.targetId), u = this.unit(ctx.attackerId);
    t.ignoreFlags = true; ctx.flags = 0;
    if (ctx.kind !== 'attack' || ctx.dist !== 1 || !u || BADGES[t.badge]?.noFight) return this._flagsDone(ctx);
    return this._strikeBack(t, u, { kind: 'riposte' }, dice);
  },
};

export const installCombatCards = (Game) => { for (const [k, f] of Object.entries(methods)) Object.defineProperty(Game.prototype, k, { value: f, writable: true, configurable: true }); };
