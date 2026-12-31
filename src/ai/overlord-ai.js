// IA du commandant en chef et des généraux (règles Overlord, voir engine/overlord.js).

const methods = {
  /** Façons de jouer la main, chacune notée sur une copie de la partie : [{ way, card, v }]. */
  _ovOptions() {
    const g = this.g, side = this.side, seen = new Map(), out = [];
    for (const c of g.hands[side]) for (const way of g.ovWays(c, side)) {
      const { id, ...how } = way, k = `${c.name}|${JSON.stringify(how)}`;
      if (!seen.has(k)) { // deux cartes identiques : une seule estimation
        let v = -1;
        try {
          const sim = g.clone();
          sim.giveOrders([way]);
          if (sim.ov.plays.length) v = this._scoreSim(sim) * (sim.rule?.byType ? 2.4 : 1); // Action héroïque : seul le premier général est noté
        } catch { v = -1; }
        seen.set(k, v);
      }
      out.push({ way, card: c, v: seen.get(k) + this.rand() * 0.1 });
    }
    return out.sort((a, b) => b.v - a.v);
  },

  giveOrders() {
    const g = this.g;
    if (!g.canPlayAny()) { g.passTurn(); return true; }
    const opts = this._ovOptions().slice(0, 14);
    const full = g.scenario.handSize?.[this.side] ?? 5, rich = g.hands[this.side].length >= full - 1;
    let best = null;
    const value = (l) => l.reduce((n, o, i) => { // une seconde carte pour le même général touche son autre section, souvent moins utile
      const twice = l.slice(0, i).some((p) => p.way.to === o.way.to);
      return n + o.v * (twice ? 0.6 : 1) - (i === 2 && !rich ? 1.2 : 0.5) + (o.card.drawTwo ? 0.4 : 0);
    }, 0);
    const search = (l, from) => {
      if (l.length) {
        if (g.ovError(l.map((o) => o.way), this.side)) return;
        const v = value(l);
        if (!best || v > best.v) best = { l: [...l], v };
      }
      if (l.length < g.ovMax(this.side)) for (let i = from; i < opts.length; i++) search([...l, opts[i]], i + 1);
    };
    search([], 0);
    g.giveOrders(best.l.map((o) => o.way));
    return true;
  },

  doInitiative() {
    const g = this.g, mine = g.ovUnits(g.pending.to, this.side).filter((u) => !u.activated).map((u) => ({ u, p: this.potential(g, u) }));
    const top = (f) => Math.max(0, ...mine.filter(f).map((q) => q.p));
    const gain = top((q) => q.u.type === 'infantry') / 3 + (top((q) => q.u.type === 'armor') + top(() => true)) / 6;
    g.initiative(gain > 0.35); // deux faces sur six font perdre une figurine ou reculer une unité
    return true;
  },
  /** Grenade ou drapeau : l'unité à qui cela coûte le moins. */
  doInitiativeUnit() {
    const g = this.g, held = this.myObjectives(g);
    const cost = (u) => this.potential(g, u) + (g.pending.face === 'grenade' ? 4 / u.figs : 0) + (held.some((o) => o.x === u.x && o.y === u.y) ? 3 : 0);
    g.initiativeUnit(g.initiativeUnits().map((u) => ({ u, c: cost(u) })).sort((a, b) => a.c - b.c)[0].u.id);
    return true;
  },
};

export const installOverlordAi = (Ai) => { for (const [k, f] of Object.entries(methods)) Object.defineProperty(Ai.prototype, k, { value: f, writable: true, configurable: true }); };
