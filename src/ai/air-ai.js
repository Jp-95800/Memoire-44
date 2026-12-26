// L'IA et les avions (New Flight Plan) : déployer, tracer un vol, tirer, réagir. Méthodes ajoutées à la classe Ai.
// L'IA ne regarde que sa propre main de cartes Combat aérien.

import { distance } from '../engine/hex.js';
import { PLANES } from '../engine/data/air-deck.js';

const other = (s) => (s === 'allies' ? 'axis' : 'allies');
const VALUE = { infantry: 1, armor: 1.3, artillery: 1.4 };
const SYMBOL = { infantry: 2, armor: 1, artillery: 0 };

const methods = {
  /** Une action de l'avion si elle vaut le coup ; true si une action a été faite. */
  tryAir() {
    const g = this.g, a = g.air, p = a.planes[this.side], hand = a.hands[this.side];
    if (g.turn !== this.side || g.pending) return false;
    if (g.phase === 'activate') {
      const key = `${g.turnCount}:${g.playedCard?.id}`;
      if (this._airDone === key) return false; // une seule réflexion par tour
      this._airDone = key;
      if (p) return this._airOrderPlane(p, hand);
      return this._airDeployBest(hand);
    }
    if (g.phase === 'move' && g.canAirMove()) {
      const f = this._bestFlight(g);
      if (f && (f.value > 0 || a.act.entering)) { g.airMove(f.path, f.opts); return true; }
      return false;
    }
    if (g.phase === 'combat') {
      if (g.canAirDuel()) {
        const ace = !a.played[this.side] && p.type === 'fighter' && hand.find((c) => c.when === 'duel');
        g.airDuel(ace ? { card: ace.id } : {}); return true;
      }
      if (g.canAirAttack()) { g.airAttack(); return true; }
      return this._shootPlanes(hand);
    }
    return false;
  },

  _airOrderPlane(p, hand) {
    const g = this.g, side = this.side;
    const val = (card, free) => {
      const sim = g.clone(); sim.pending = null;
      try { if (free) sim.airPlay(card.id); else { sim.airActivate(); if (card) sim.airPlay(card.id); } } catch { return null; }
      sim.phase = 'move';
      return this._bestFlight(sim)?.value ?? null;
    };
    const cards = g.air.played[side] ? [] : hand.filter((c) => c.when === 'plane' && c.types.includes(p.type));
    const free = cards.find((c) => c.free);
    if (g.canAirActivate()) {
      const base = val(null) ?? -1;
      let best = { v: base, card: null };
      for (const c of cards) if (!c.free) { const v = val(c); if (v !== null && v > best.v + 0.35) best = { v, card: c }; }
      if (best.v > 0.7) { g.airActivate(); if (best.card) g.airPlay(best.card.id); return true; }
    }
    if (free && (val(free, true) ?? 0) > 0.5) { g.airPlay(free.id); return true; }
    return false;
  },

  _airDeployBest(hand) {
    const g = this.g, types = g.airDeployTypes();
    if (!types.length) return false;
    const foes = g.units.filter((u) => u.side !== this.side);
    const starts = g.airDeployHexes().filter((h) => foes.some((e) => distance(h, e) <= 1));
    if (!starts.length) return false;
    let best = null;
    for (const type of types) {
      const fits = (c) => c.types?.includes(type) && c.when === 'plane';
      const cards = [...new Map(hand.filter(fits).map((c) => [c.code, c])).values()];
      const spare = hand.filter((c) => !fits(c)).sort((x, y) => (x.free ? 1 : 0) - (y.free ? 1 : 0))[0];
      if (spare) cards.push(spare);
      for (const c of cards) {
        const sim = g.clone();
        try { sim.airDeploy(type, c.id, starts[0].x, starts[0].y); } catch { continue; }
        sim.phase = 'move';
        for (const h of starts) {
          Object.assign(sim.air.planes[this.side], { x: h.x, y: h.y });
          const f = this._bestFlight(sim);
          const v = f ? f.value + (fits(c) ? 0 : 0.1) : -1;
          if (!best || v > best.v) best = { v, type, c, h };
        }
      }
    }
    if (!best || best.v < 1) return false;
    g.airDeploy(best.type, best.c.id, best.h.x, best.h.y);
    return true;
  },

  /** Meilleur vol pour l'avion activé : pertes espérées, objectif, duel, moins le danger à l'arrivée. */
  _bestFlight(g) {
    const side = this.side, a = g.air, p = a.planes[side], c = g.airEffect() ?? {}, foe = a.planes[other(side)];
    if (!g.canAirMove()) return null;
    const foes = g.units.filter((u) => u.side !== side), low = p.mg + p.bomb <= 2;
    const deep = Math.min(g.airRange(), 4), ends = new Map();
    const endValue = (h) => {
      const k = `${h.x},${h.y}`;
      if (ends.has(k)) return ends.get(k);
      const how = g.airEnd(h);
      let r = null;
      if (how) {
        const near = foes.filter((u) => distance(u, h) === 1).length, guns = foes.filter((u) => u.type === 'artillery' && distance(u, h) === 2).length;
        const field = g.friendlyAirfield(h, side), land = how === 'land' || (low && field);
        let v = -0.22 * near - 0.25 * guns - 0.02 * Math.min(...foes.map((u) => distance(u, h)), 12);
        if (land) v += low ? 1.2 : -0.6;
        if (c.spot) v += foes.filter((u) => distance(u, h) === 1).length * 0.4;
        if (foe && !foe.landed && !land && g._airMayFight() && distance(foe, h) === 1) v += PLANES[p.type].duel * 0.12;
        const bombing = !land && p.type !== 'fighter' && p.bomb > 0 && g._airMayFight() && !!g.bombTarget(h);
        if (bombing) v += 0.55;
        r = { v, land, bombing };
      }
      ends.set(k, r);
      return r;
    };
    let best = null;
    const walk = (path) => {
      if (path.length) {
        const e = endValue(path[path.length - 1]);
        if (e) {
          const over = path.some((h) => g.unitAt(h.x, h.y)?.side === other(side)) || c.carpet, tokens = over ? g.airDefaultTokens(path) : [];
          const v = e.v + tokens.reduce((n, k) => n + this._tokenValue(g, path[k.i], k, c), 0);
          if (!best || v > best.value) {
            const spent = tokens.reduce((n, k) => n + (k.kind === 'bomb' ? k.n : 0), 0), opts = { tokens, land: e.land, bombing: e.bombing && p.bomb > spent };
            if (!g.airCheck(path, opts)) best = { path: [...path], opts, value: v };
          }
        }
      }
      if (path.length < deep) for (const h of g.airSteps(path)) { path.push(h); walk(path); path.pop(); }
    };
    walk([]);
    return best;
  },
  _tokenValue(g, h, k, c) {
    const one = (u, dice) => {
      const p = (SYMBOL[u.type] + (k.kind === 'bomb' ? 1 : 0) + (c.star ? 1 : 0)) / 6, exp = Math.min(u.figs, dice * p);
      const v = exp * VALUE[u.type] + p ** u.figs * (dice >= u.figs ? 3 : 0) + dice * 0.08;
      return u.side === this.side ? -v * 1.2 : v;
    };
    if (c.carpet) { let v = 0; for (const u of g.units) { const d = distance(u, h); if (d <= 1) v += one(u, d ? 1 : 2); } return v; }
    const u = g.unitAt(h.x, h.y);
    if (!u) return 0;
    return one(u, k.n * (k.kind === 'mg' ? c.mgDice ?? 1 : c.antitank && u.type === 'armor' ? c.antitank : c.bombDice ?? 1) + k.n * (g.air.act.bonus ?? 0));
  },

  /** Unités sans meilleure cible : elles tirent sur l'avion ennemi. */
  _shootPlanes(hand) {
    const g = this.g;
    for (const u of g.units) {
      const t = u.side === this.side && u.activated && g.planeTarget(u.id);
      if (!t || (g.legalTargets(u.id).length && !t.landed)) continue;
      const card = !g.air.played[this.side] && !t.landed && hand.find((c) => c.when === 'ground');
      g.attackPlane(u.id, card ? { card: card.id } : {});
      return true;
    }
    return false;
  },
  doAirOffer() {
    const g = this.g, p = g.pending, u = g.unit(p.ctx.unitId);
    g.airRespond(p.cards[0] ?? (p.ambush && u.figs <= 2 ? 'ambush' : null));
    return true;
  },
};
export const installAirAi = (Ai) => { for (const [k, f] of Object.entries(methods)) Object.defineProperty(Ai.prototype, k, { value: f, writable: true, configurable: true }); };
