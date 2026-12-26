// L'IA et les cartes Combat : quand les jouer à son tour, quand réagir, où placer les unités.
// Méthodes ajoutées à la classe Ai. L'IA ne regarde que sa propre main de cartes Combat.

import { distance } from '../engine/hex.js';
import { BADGES } from '../engine/data/badges.js';

const VALUE = { infantry: 1, armor: 1.3, artillery: 1.1 };

const methods = {
  /** Joue une carte Combat à son tour si l'une d'elles vaut le coup. Retourne true si une carte a été jouée. */
  tryCombatCard() {
    const g = this.g;
    if (!g.combat || g.turn !== this.side) return false;
    for (const { card, effect, special } of g.combatPlays()) {
      if (effect) {
        const units = this._combatChoice(card, effect);
        if (units) { g.playCombat(card.id, units.length ? { units } : {}); return true; }
      }
      if (special) {
        const units = this._specialChoice(special);
        if (units) { g.playCombat(card.id, { special: true, units }); return true; }
      }
    }
    return false;
  },

  _near(g, u) { return Math.min(99, ...g.units.filter((e) => e.side !== u.side).map((e) => distance(u, e))); },

  /** Unités choisies ([] : aucune à choisir), ou null si la carte est gardée. */
  _combatChoice(card, o) {
    const g = this.g, mine = g.units.filter((u) => u.side === this.side && u.activated);
    const us = (o.units ?? []).map((id) => g.unit(id));
    const close = (u) => this._near(g, u) <= 4;
    switch (card.effect) {
      case 'reinforce': return [];
      case 'extraOrder': {
        const sim = g.clone(), before = this.planActivation(g);
        sim.playCombat(card.id);
        const after = this.planActivation(sim);
        return after.ids.length > before.ids.length && after.total > before.total + 0.6 ? [] : null;
      }
      case 'artyDie': return g.phase !== 'activate' && mine.some((u) => g._artyCounts(u, card) && this.bestAttackNow(g, u) > 0) ? [] : null;
      case 'recruits': return mine.filter((u) => u.type === 'infantry').reduce((n, u) => n + u.maxFigs - u.figs, 0) >= 2 ? [] : null;
      case 'shelter': case 'camoAll': return mine.filter((u) => u.type === 'infantry' && close(u)).length >= 2 ? [] : null;
      case 'demine': return mine.some((u) => u.type === 'infantry' && g.mines[`${u.x},${u.y}`] && g.scenario.rules?.mines !== this.side) ? [] : null;
      case 'extraMove': { const l = us.filter((u) => { const d = this._near(g, u); return d > g.movementAllowance(u) && u.type !== 'artillery'; }); return l.length >= 2 ? l.slice(0, o.max).map((u) => u.id) : null; }
      case 'raid': case 'fightIn': case 'plainIn': return this._moveGain(card, us);
      case 'street': return this._attackChoice(us, (t) => t.distance === 1);
      case 'heart': {
        const to = g.pending.to, u = g.unit(g.pending.unitId);
        return u.figs >= 2 && g.units.some((e) => e.side !== this.side && distance(e, to) <= 2) ? [] : null;
      }
      case 'camouflage': case 'sandbag': { // en fin de tour, sur l'unité la plus exposée
        if (this._attacksLeft()) return null;
        const l = us.filter(close).sort((a, b) => this._near(g, a) - this._near(g, b));
        return l.length ? [l[0].id] : null;
      }
      case 'reposition': { // une artillerie menacée recule
        if (this._attacksLeft()) return null;
        const l = (card.all ? mine.filter((u) => u.type === 'artillery' && u.fought) : us).filter((u) => this._near(g, u) <= 2);
        return l.length ? (card.all ? [] : [l[0].id]) : null;
      }
      default: return null;
    }
  },
  _attacksLeft() { const g = this.g; return g.units.some((u) => u.side === this.side && u.activated && g.legalTargets(u.id).length > 0); },

  /** Action spéciale : gardée tant que l'attaque n'en vaut pas la peine. */
  _specialChoice(o) {
    const sp = this.g.combatSpecial().id;
    return this._attackChoice(o.units.map((id) => this.g.unit(id)), (t) => (sp === 'ardor' ? t.distance > 1 : t.distance === 1), 1.6);
  },
  _attackChoice(us, ok, min = 1) {
    const g = this.g;
    let best = null;
    for (const u of us) for (const t of g.legalTargets(u.id)) {
      if (!ok(t)) continue;
      const v = this.attackValue(g, u, g.unit(t.targetId), t.dice + 1);
      if (!best || v > best.v) best = { v, id: u.id };
    }
    return best && best.v >= min ? [best.id] : null;
  },

  /** Carte qui aide un déplacement : gain de la meilleure position, avec et sans la carte (3 unités essayées au plus). */
  _moveGain(card, us) {
    const g = this.g;
    const value = (sim, id) => {
      const u = sim.unit(id), base = { constructor: sim.constructor, scenario: sim.scenario, state: sim.serialize(), medalsBefore: sim.medalCount(this.side) };
      return Math.max(this.evalPosition(base, u, null), ...sim.legalMoves(id).map((m) => this.evalPosition(base, u, m)));
    };
    let best = null;
    for (const u of us.filter((q) => this._near(g, q) <= 6).sort((a, b) => this._near(g, a) - this._near(g, b)).slice(0, 3)) {
      const sim = g.clone();
      const before = value(sim, u.id);
      sim.playCombat(card.id, { units: [u.id] });
      const gain = value(sim, u.id) - before;
      if (gain > (best?.gain ?? 0.7)) best = { gain, id: u.id };
    }
    return best && [best.id];
  },

  // ---------------------------------------------------------------- réactions
  doCombatOffer() {
    const g = this.g, p = g.pending;
    const cards = p.cards.map((id) => g._combatCard(this.side, id));
    const best = cards.map((c) => ({ c, v: this._reactValue(c, p) })).sort((a, b) => b.v - a.v)[0];
    g.respondCombat(best.v > 0 ? best.c.id : null);
    return true;
  },
  /** Intérêt d'une réaction (positif : on joue). */
  _reactValue(card, p) {
    const g = this.g, { ctx } = p, u = g.unit(ctx.unitId), t = g.unit(ctx.targetId);
    if (g._asSpecial(card, p)) { // Ténacité : pour tenir un objectif, un abri, ou éviter une perte
      const o = g._retreatOptions(t, ctx.flags);
      const holds = g.objectives.some((q) => (q.hexes ?? [q]).some((h) => h.x === t.x && h.y === t.y));
      return (holds ? 2 : 0) + (o.penalty ? 2 : 0) + (ctx.kind === 'ambush' ? 1.5 : 0) - 1;
    }
    const kill = () => { const dice = g.diceCount(u, t); return this.attackLoss(u, t, dice); };
    switch (card.effect) {
      case 'storm': return Object.values(g.orders ?? {}).reduce((n, k) => n + Math.min(k, 6), 0) >= 3 ? 1 : 0;
      case 'stall': {
        const near = this._near(g, u), objective = g.objectives.some((o) => o.side !== this.side && distance(o, u) <= 3);
        return (near <= 4 || objective ? VALUE[u.type] : 0) + u.figs / 10 - (card.vehicles ? 0.6 : 1);
      }
      case 'firstStrike': return g.diceCount(t, u) - 1.5;
      case 'fallBack': return kill() * 3 - (t.figs === 1 ? 0.6 : 1);
      case 'noAmmo': return kill() * 2 + g.diceCount(u, t) * 0.4 - 1;
      case 'lastStand': return ctx.flags > 0 ? 1 : g.diceCount(t, g.unit(ctx.attackerId) ?? t) - 2;
      case 'hidden': return 1;
      default: return 0;
    }
  },
  /** Chance que `u` élimine `t` avec `dice` dés. */
  attackLoss(u, t, dice) {
    const p = { infantry: 1 / 2, armor: 1 / 3, artillery: 1 / 6 }[t.type];
    let miss = 0, c = 1;
    for (let k = 0; k < Math.min(t.figs, dice + 1); k++) { if (k) c = (c * (dice - k + 1)) / k; miss += c * p ** k * (1 - p) ** (dice - k); }
    return dice < t.figs ? 0 : 1 - miss;
  },

  doCombatPlace() {
    const g = this.g, p = g.pending;
    const foes = g.units.filter((e) => e.side !== this.side), home = g.homeEdge[this.side];
    if (p.kind === 'hidden' || p.kind === 'hiddenTarget') { // l'unité voisine la plus facile à éliminer
      const worth = (id) => { const t = g.unit(id); return this.attackLoss(null, t, 3) * 3 + VALUE[t.type] / 10 - t.figs / 100; };
      const best = (h) => Math.max(...(h.targetIds ?? [h.targetId]).map(worth));
      const h = p.hexes.reduce((b, q) => (best(q) > best(b) ? q : b));
      g.placeCombat(h.x, h.y); return true;
    }
    const sim = g.clone();
    let su = p.unitId ? sim.unit(p.unitId) : null;
    const start = su ? { x: su.x, y: su.y } : { x: 12, y: home === 'top' ? 0 : g.rows - 1 };
    if (!su) { su = { id: 'ghost', side: this.side, nation: null, ...sim._freshFlags() }; sim.units.push(su); }
    let best = null;
    for (const h of p.hexes) for (const choice of p.kind === 'reinforce' ? h.choices : [0]) {
      if (p.kind === 'reinforce') { const t = p.types[choice]; Object.assign(su, { type: t.type, badge: t.badge ?? null, figs: BADGES[t.badge]?.figures ?? 3, maxFigs: 4 }); }
      su.x = h.x; su.y = h.y;
      const v = this.hexValue(sim, su, start) + (p.kind === 'reinforce' ? VALUE[su.type] - Math.min(...foes.map((e) => distance(e, h))) * 0.05 : 0) + this.rand() * 0.05;
      if (!best || v > best.v) best = { h, choice, v };
    }
    if (p.optional) { su.x = start.x; su.y = start.y; if (this.hexValue(sim, su, start) >= best.v) { g.skipCombatPlace(); return true; } }
    g.placeCombat(best.h.x, best.h.y, best.choice);
    return true;
  },

  /** Infiltration, Commandos, Raid : après son combat, l'unité se met à l'abri si une meilleure place existe. */
  tryMoveAgain() {
    const g = this.g;
    if (this._again?.turn !== g.turnCount) this._again = { turn: g.turnCount, ids: new Set() };
    const u = g.units.find((q) => q.side === this.side && q.fought && !this._again.ids.has(q.id) && g.canMoveAgain(q.id));
    if (!u) return false;
    this._again.ids.add(u.id);
    g.moveAgain(u.id);
    this._stay?.ids.delete(u.id);
    return true;
  },
};

export const installCombatAi = (Ai) => { for (const [k, f] of Object.entries(methods)) Object.defineProperty(Ai.prototype, k, { value: f, writable: true, configurable: true }); };
