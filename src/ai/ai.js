// IA solo : décisions par priorités et estimations simples (pas de recherche en profondeur).
//
//   Choix de la carte  → on essaie chaque carte sur une COPIE de la partie et on note les activations obtenues.
//   Activation         → les unités qui ont le plus à faire (attaque possible, objectif, contact).
//   Déplacement        → pour chaque hexagone atteignable : valeur de l'attaque possible, protection du terrain,
//                        danger (ennemis à portée), progression vers l'objectif ; on prend le meilleur.
//   Combat             → cible la plus rentable (pertes attendues, élimination = médaille, objectifs).
//   Retraite / prise de terrain / réactions → règles de priorité simples.
//
// L'IA ne triche pas : les copies utilisent d'autres dés, et elle ne regarde jamais la main de l'adversaire.

import { distance, sectionsFor } from '../engine/hex.js';
import { TERRAINS, OBSTACLES } from '../engine/data/terrains.js';

const TYPE_VALUE = { infantry: 1, armor: 1.3, artillery: 1.1 };
const other = (s) => (s === 'allies' ? 'axis' : 'allies');

/** Probabilité qu'un dé touche une unité de ce type. */
const hitProb = (type) => ({ infantry: 3 / 6, armor: 2 / 6, artillery: 1 / 6 }[type]);

/** P(Binomiale(n, p) >= k). */
function probAtLeast(n, p, k) {
  if (k <= 0) return 1;
  if (k > n) return 0;
  let total = 0;
  let c = 1;
  for (let i = 0; i <= n; i++) {
    if (i > 0) c = (c * (n - i + 1)) / i;
    if (i >= k) total += c * p ** i * (1 - p) ** (n - i);
  }
  return total;
}

export class Ai {
  constructor(game, side, rng = Math) {
    this.g = game;
    this.side = side;
    this.rand = typeof rng.next === 'function' ? () => rng.next() : () => Math.random();
  }

  /** L'IA doit-elle décider maintenant ? */
  isMyMove() {
    return !this.g.winner && this.g.phase !== 'over' && this.g.actor() === this.side;
  }

  /** Effectue UNE action du moteur. Retourne false si ce n'est pas à l'IA de jouer. */
  step() {
    const g = this.g;
    if (!this.isMyMove()) return false;
    switch (g.phase) {
      case 'play': return this.playCard();
      case 'commissar': g.placeCommissar(this.bestForCommissar().id); return true;
      case 'drawChoice': return this.chooseDraw();
      case 'sectionChoice': return this.chooseSection();
      case 'ambushOffer': g.respondAmbush(this.wantsAmbush()); return true;
      case 'strike': return this.doStrike();
      case 'medics': return this.doMedics();
      case 'activate': return this.doActivate();
      case 'move': return this.doMove();
      case 'combat': return this.doCombat();
      case 'retreat': g.chooseRetreat(this.bestRetreat(g.pending)); return true;
      case 'takeGround': {
        const f = this.bestFuria();
        if (f) { g.furiaAttack(f); return true; }
        g.takeGround(this.wantsTakeGround()); return true;
      }
      case 'reinforce': { const h = this.bestReinforceHex(); g.placeReinforcement(h.x, h.y); return true; }
      default: return false;
    }
  }

  // ------------------------------------------------------------------ estimation
  /** Valeur d'une cible qui reçoit `dice` dés de `attacker`. */
  attackValue(g, attacker, target, dice) {
    if (dice <= 0) return 0;
    const p = hitProb(target.type);
    let expected = 0;
    for (let k = 1; k <= Math.min(dice, target.figs); k++) expected += probAtLeast(dice, p, k);
    const kill = probAtLeast(dice, p, target.figs);
    const flag = 1 - (5 / 6) ** dice;
    let v = expected * TYPE_VALUE[target.type] + kill * 3 + flag * 0.5;
    // un ennemi qui tient un objectif à ma place vaut plus cher
    for (const o of g.objectives) if (o.x === target.x && o.y === target.y && o.side !== target.side) v += (kill + flag * 0.5) * 3 * o.medals;
    return v * (attacker.side === this.side ? 1 : 0);
  }

  /** Meilleure attaque possible de `u` depuis sa position actuelle (hors phase de combat : on calcule à la main). */
  bestAttackNow(g, u) {
    let best = 0;
    for (const e of g.units) {
      if (e.side === u.side) continue;
      const d = distance(u, e);
      if (d > g.range(u)) continue;
      if (u.type !== 'artillery' && d > 1 && !g.lineOfSight(u, e)) continue;
      best = Math.max(best, this.attackValue(g, u, e, g.diceCount(u, e)));
    }
    return best;
  }

  /** Objectifs que mon camp doit prendre / tenir. */
  myObjectives(g) { return g.objectives.filter((o) => o.side === this.side); }

  /** Objectifs de l'adversaire (que je dois empêcher de tenir). */
  foeObjectives(g) { return g.objectives.filter((o) => o.side !== this.side); }

  /** Ce que l'unité gagne à être activée (estimation grossière, avant déplacement). */
  potential(g, u) {
    const now = this.bestAttackNow(g, u);
    let pot = now;
    const near = Math.min(...g.units.filter((e) => e.side !== u.side).map((e) => distance(u, e)), 99);
    if (near <= g.movementAllowance(u) + g.range(u)) pot = Math.max(pot, 0.8 + (g.range(u) - near) * 0.05);
    const free = this.myObjectives(g).filter((o) => g.unitAt(o.x, o.y)?.side !== this.side);
    if (free.length) {
      const d = Math.min(...free.map((o) => distance(u, o)));
      pot = Math.max(pot, d <= 6 ? 0.9 : 0.35);
    }
    const ex = g.scenario.rules?.exit; // sortie par le bord : avancer rapporte des médailles
    if (ex?.side === this.side && u.type !== 'artillery' && (!ex.fullStrengthOnly || u.figs >= u.maxFigs)) pot = Math.max(pot, 0.4);
    if (near <= 1) pot += 0.5; // au contact : il faut agir
    return pot + this.rand() * 0.05;
  }

  /** Unités à activer avec la carte jouée (glouton par potentiel, validé par le moteur). */
  planActivation(g) {
    const mine = g.units.filter((u) => u.side === this.side)
      .map((u) => ({ u, pot: this.potential(g, u) })).sort((a, b) => b.pot - a.pot);
    const chosen = [];
    let total = 0;
    for (const { u, pot } of mine) {
      if (g.canActivate([...chosen.map((c) => c.id), u.id])) { chosen.push(u); total += pot; }
    }
    return { ids: chosen.map((u) => u.id), total };
  }

  // ------------------------------------------------------------------ choix de la carte
  scoreCard(card, opts = {}) {
    const g = this.g;
    const sim = g.clone();
    const side = this.side;
    try {
      if (opts.ignoreCommissar) sim.commissar = null; // valeur de la carte « dans l'absolu »
      if (opts.commissar) sim.playCard(side, card?.id ?? null, { commissar: true });
      else sim.playCard(side, card.id, opts.asAir ? { asAirstrike: true } : {});
      return this._scoreSim(sim) + this.rand() * 0.1;
    } catch { return -1; }
  }

  _scoreSim(sim) {
    switch (sim.phase) {
      case 'strike': return this.bestStrike(sim).value;
      case 'medics': return this.bestMedic(sim).value;
      case 'sectionChoice': {
        let best = 0;
        for (const s of ['left', 'center', 'right']) {
          const c = sim.clone(); c.chooseSection(s);
          best = Math.max(best, this._scoreSim(c));
        }
        return best;
      }
      case 'activate': {
        const { total, ids } = this.planActivation(sim);
        return total + ids.length * 0.1 + (sim.rule?.byType ? 0.5 : 0);
      }
      default: return 0;
    }
  }

  /** Carte à placer sous le commissaire politique : la meilleure de la main (hors Embuscade). */
  bestForCommissar() {
    const g = this.g;
    const cands = g.hands[this.side].filter((c) => !c.reaction);
    if (!cands.length) return null;
    const val = (c) => (g.phase === 'play' ? this.scoreCard(c, { ignoreCommissar: true }) : (c.kind === 'tactic' ? 3 : 2) + this.rand());
    let best = null;
    for (const c of cands) { const s = val(c); if (!best || s > best.s) best = { c, s }; }
    return best.c;
  }

  playCard() {
    const g = this.g;
    if (!g.canPlayAny()) { g.passTurn(); return true; }
    const playable = g.hands[this.side].filter((c) => g.canPlayCard(c, this.side));
    if (g.canPlayCommissar(this.side)) { // carte préparée, sauf si une Reconnaissance / Contre-attaque fait mieux
      const next = this.bestForCommissar();
      const sPrep = this.scoreCard(next, { commissar: true });
      let alt = null;
      for (const c of playable) { const s = this.scoreCard(c); if (!alt || s > alt.s) alt = { c, s }; }
      if (!alt || sPrep >= alt.s) { g.playCard(this.side, next?.id ?? null, { commissar: true }); return true; }
      g.playCard(this.side, alt.c.id);
      return true;
    }
    let best = null;
    for (const c of playable) {
      let s = this.scoreCard(c);
      if (c.kind === 'tactic' && ['Ordre du QG'].includes(c.name)) s += 0.2; // carte souple : léger bonus
      if (!best || s > best.s) best = { c, s };
      if (g.canReconAirstrike(this.side, c)) { // Reconnaissance jouée en Attaque aérienne (Blitz, colline tenue)
        const sa = this.scoreCard(c, { asAir: true });
        if (sa > best.s) best = { c, s: sa, asAir: true };
      }
    }
    g.playCard(this.side, best.c.id, best.asAir ? { asAirstrike: true } : {});
    return true;
  }

  chooseDraw() {
    const g = this.g;
    const value = (c) => (c.reaction ? 2.2 : c.kind === 'tactic' ? 3 : (c.orders?.left ?? 0) + (c.orders?.center ?? 0) + (c.orders?.right ?? 0) >= 3 ? 2.8 : 2) + this.rand() * 0.2;
    const pick = [...g.pending.cards].sort((a, b) => value(b) - value(a))[0];
    g.chooseDraw(pick.id);
    return true;
  }

  chooseSection() {
    const g = this.g;
    let best = null;
    for (const s of ['left', 'center', 'right']) {
      const v = g.units.filter((u) => u.side === this.side && u.type === 'infantry'
        && sectionsFor(u.x, u.y, g.homeEdge[this.side]).includes(s)).reduce((n, u) => n + this.potential(g, u), 0);
      if (!best || v > best.v) best = { s, v };
    }
    g.chooseSection(best.s);
    return true;
  }

  // ------------------------------------------------------------------ réactions
  wantsAmbush() {
    const { attackerId, targetId } = this.g.pending;
    const a = this.g.unit(attackerId), t = this.g.unit(targetId);
    return this.g.diceCount(t, a) >= 1;
  }

  // ------------------------------------------------------------------ tactiques
  strikeCandidateGroups(g) {
    const foes = g.strikeCandidates();
    const max = g.pending.max;
    const per = g.strikeDice();
    const star = g.pending.kind === 'airstrike' ? 1 / 6 : 0; // l'étoile ne touche qu'avec l'Attaque aérienne
    const val = (t) => {
      const p = { infantry: 3 / 6, armor: 2 / 6, artillery: 1 / 6 }[t.type] + star;
      let v = 0;
      for (let k = 1; k <= Math.min(per, t.figs); k++) v += probAtLeast(per, p, k) * TYPE_VALUE[t.type];
      const kill = probAtLeast(per, p, t.figs);
      v += kill * 3 + (1 - (5 / 6) ** per) * 0.5;
      for (const o of g.objectives) if (o.x === t.x && o.y === t.y && o.side !== t.side) v += kill * 3;
      return v;
    };
    const groups = [];
    for (const seed of foes) {
      const grp = [seed];
      while (grp.length < max) {
        const next = foes.filter((e) => !grp.includes(e) && g.strikeValid([...grp, e].map((x) => x.id)))
          .sort((a, b) => val(b) - val(a))[0];
        if (!next || val(next) <= 0.25) break;
        grp.push(next);
      }
      groups.push({ ids: grp.map((x) => x.id), value: grp.reduce((n, x) => n + val(x), 0) });
    }
    return groups.filter((gr) => g.strikeValid(gr.ids)).sort((a, b) => b.value - a.value);
  }

  bestStrike(g) {
    const groups = this.strikeCandidateGroups(g);
    return groups[0] ?? { ids: [], value: 0 };
  }

  doStrike() {
    const best = this.bestStrike(this.g);
    this.g.strike(best.ids.length ? best.ids : [this.g.strikeCandidates()[0].id]);
    return true;
  }

  bestMedic(g) {
    const w = g.woundedUnits();
    if (!w.length) return { id: null, value: 0 };
    const best = w.map((u) => ({ id: u.id, value: (u.maxFigs - u.figs) * TYPE_VALUE[u.type] * 0.6 + this.potential(g, u) * 0.3 }))
      .sort((a, b) => b.value - a.value)[0];
    return best;
  }

  doMedics() {
    const best = this.bestMedic(this.g);
    if (best.id) this.g.chooseMedic(best.id); else this.g.skipMedics();
    return true;
  }

  // ------------------------------------------------------------------ activation, déplacement, combat
  doActivate() {
    const { ids } = this.planActivation(this.g);
    this.g.activate(ids);
    return true;
  }

  /** Valeur d'un hexagone pour l'unité `u` (déjà placée dessus dans la copie `sim`). */
  hexValue(sim, u, fromPos) {
    const cell = sim.cell(u.x, u.y);
    const T = TERRAINS[cell.terrain];
    // protection du terrain / des obstacles
    let cover = T.defense?.[u.type] ?? 0;
    if (T.hillAdvantage) cover = Math.max(cover, 1);
    for (const o of cell.obstacles) cover = Math.max(cover, OBSTACLES[o].defense?.[u.type] ?? 0);
    let v = cover * 0.6;
    if (cell.obstacles.includes('barbed') && u.type === 'infantry') v -= 0.8;
    // danger : ce que les ennemis peuvent me faire au prochain tour
    let threat = 0;
    for (const e of sim.units) {
      if (e.side === u.side) continue;
      const d = distance(e, u);
      const reach = sim.movementAllowance({ ...e, noMove: false, infiltrator: false, assault: false, artyCard: false }) + sim.range(e);
      if (d > reach) continue;
      const eff = Math.max(1, Math.min(d, sim.range(e)));
      const dice = Math.max(0, sim.baseDice(e.type, eff, e.badge) - cover);
      threat += dice * hitProb(u.type) * TYPE_VALUE[u.type] * 0.4;
    }
    v -= Math.min(threat, 3) * (0.5 + 0.1 * u.figs);
    // progression vers l'objectif
    const goals = [];
    for (const o of this.myObjectives(sim)) if (sim.unitAt(o.x, o.y)?.side !== this.side || (o.x === u.x && o.y === u.y)) goals.push(o);
    const ex = sim.scenario.rules?.exit; // hexagones de sortie : des objectifs comme les autres
    const exitGoal = ex?.side === this.side && u.type !== 'artillery' && (!ex.fullStrengthOnly || u.figs >= u.maxFigs);
    if (exitGoal) for (const [x, y] of ex.hexes) if (!sim.unitAt(x, y) || (x === u.x && y === u.y)) goals.push({ x, y });
    let pull = 0;
    if (goals.length) {
      const dist = (p) => Math.min(...goals.map((o) => distance(p, o)));
      pull = (dist(fromPos) - dist(u)) * (exitGoal ? 0.5 : 0.45);
      if (goals.some((o) => o.x === u.x && o.y === u.y)) v += 3;
    } else {
      const foes = sim.units.filter((e) => e.side !== u.side);
      const foeObj = this.foeObjectives(sim);
      const targets = foeObj.length ? [...foeObj] : foes;
      if (targets.length) {
        const dist = (p) => Math.min(...targets.map((t) => distance(p, t)));
        pull = (dist(fromPos) - dist(u)) * 0.25;
        if (foeObj.some((o) => o.x === u.x && o.y === u.y)) v += 2; // je bloque leur objectif
      }
    }
    return v + pull;
  }

  evalPosition(base, u, dest) {
    const sim = new base.constructor(base.scenario, {});
    sim.restore(base.state);
    const su = sim.unit(u.id);
    const from = { x: su.x, y: su.y };
    if (dest) sim.move(u.id, dest.x, dest.y);
    if (sim.winner) return sim.winner === this.side ? 100 : -100; // un déplacement qui gagne (ou perd) la partie
    if (!sim.unit(u.id) && sim.medalCount(this.side) > base.medalsBefore) return 9; // sortie par le bord : une médaille
    if (sim.phase === 'move') sim.endMovePhase();
    const att = sim.legalTargets(u.id).reduce((m, t) => Math.max(m, this.attackValue(sim, su, sim.unit(t.targetId), t.dice)), 0);
    return att * 1.2 + this.hexValue(sim, su, from) + this.rand() * 0.05;
  }

  /** Déplace UNE unité par appel (le joueur peut suivre) ; quand il n'y en a plus, passe au combat. */
  doMove() {
    const g = this.g;
    const key = `${g.turnCount}:${g.turn}:${g.playedCard?.id}`;
    if (this._stay?.key !== key) this._stay = { key, ids: new Set() };
    const base = { constructor: g.constructor, scenario: g.scenario, state: g.serialize(), medalsBefore: g.medalCount(this.side) };
    // unité déjà sur un hexagone de sortie : elle quitte le plateau (médaille)
    const out = g.units.find((u) => u.side === this.side && g.canExit(u) && (!g.scenario.rules.exit.fullStrengthOnly || u.figs >= u.maxFigs));
    if (out) { g.exitBoard(out.id); return true; }
    const todo = g.units.filter((u) => u.side === this.side && u.activated && u.moved === 0 && !u.noMove
      && !(u.fought && !u.infiltrator) && !this._stay.ids.has(u.id));
    todo.sort((a, b) => this.potential(g, b) - this.potential(g, a));
    for (const u of todo) {
      const moves = g.legalMoves(u.id);
      if (!moves.length) { this._stay.ids.add(u.id); continue; }
      let best = { dest: null, v: this.evalPosition(base, u, null) };
      for (const m of moves) {
        const v = this.evalPosition(base, u, m);
        if (v > best.v + 0.01) best = { dest: m, v };
      }
      if (best.dest) { g.move(u.id, best.dest.x, best.dest.y); return true; }
      this._stay.ids.add(u.id); // reste sur place : on passe à la suivante sans attendre
    }
    if (g.phase === 'move') g.endMovePhase();
    return true;
  }

  doCombat() {
    const g = this.g;
    if (g.pending?.type === 'breakthrough') {
      const u = g.unit(g.pending.unitId);
      if (g.pending.extraMove) { // désert : avancer d'un hexagone de plus si une meilleure attaque s'offre
        const bestHere = (sim) => Math.max(0, ...sim.legalTargets(u.id).map((t) => this.attackValue(sim, sim.unit(u.id), sim.unit(t.targetId), t.dice)));
        let pick = null;
        const here = bestHere(g);
        for (const h of g.overrunMoves()) {
          const sim = g.clone();
          sim.overrunMove(h.x, h.y);
          if (sim.pending?.type !== 'breakthrough') continue;
          const v = bestHere(sim);
          if (v > (pick?.v ?? here) + 0.05) pick = { h, v };
        }
        if (pick) { g.overrunMove(pick.h.x, pick.h.y); return true; }
      }
      const opts = g.legalTargets(g.pending.unitId);
      if (!opts.length) { g.declineBreakthrough(); return true; }
      const best = opts.map((t) => ({ t, v: this.attackValue(g, g.unit(g.pending.unitId), g.unit(t.targetId), t.dice) })).sort((a, b) => b.v - a.v)[0];
      g.attack(g.pending.unitId, best.t.targetId);
      return true;
    }
    let best = null;
    for (const u of g.units) {
      if (u.side !== this.side || !u.activated) continue;
      for (const t of g.legalTargets(u.id)) {
        const v = this.attackValue(g, u, g.unit(t.targetId), t.dice) + (t.distance === 1 ? 0.3 : 0) + this.rand() * 0.05;
        if (!best || v > best.v) best = { u, t, v };
      }
    }
    if (best) { g.attack(best.u.id, best.t.targetId); return true; }
    // barbelés : l'unité qui n'a pas d'attaque les retire
    for (const u of g.units) {
      if (u.side === this.side && u.activated && u.inBarbed && !u.fought && !u.cannotFight && g.legalTargets(u.id).length === 0) {
        try { g.removeBarbed(u.id); return true; } catch { /* pas possible */ }
      }
    }
    g.endTurn();
    return true;
  }

  // ------------------------------------------------------------------ retraite, prise de terrain
  bestRetreat(p) {
    const g = this.g;
    const t = g.unit(p.targetId);
    const dests = p.options.dests;
    if (!dests.length) return null;
    let best = null;
    for (const d of dests) {
      const sim = g.clone();
      const su = sim.unit(t.id);
      su.x = d.x; su.y = d.y;
      const v = this.hexValue(sim, su, { x: t.x, y: t.y }) + this.rand() * 0.05;
      if (!best || v > best.v) best = { d, v };
    }
    return best.d;
  }

  /** Furia Francese : une seconde attaque à 1 dé vaut-elle mieux que la prise de terrain ? */
  bestFuria() {
    const g = this.g;
    const u = g.unit(g.pending.unitId);
    let best = null, bv = 0.35;
    for (const e of g.furiaTargets()) { const v = this.attackValue(g, u, e, 1); if (v > bv) { bv = v; best = e.id; } }
    return best;
  }
  /** Renfort : hexagone libre de la ligne de départ le plus proche de l'ennemi. */
  bestReinforceHex() {
    const g = this.g;
    const foes = g.units.filter((e) => e.side !== this.side);
    const d = (h) => Math.min(99, ...foes.map((e) => distance(h, e)));
    return g.reinforceHexes().reduce((b, h) => (d(h) + this.rand() * 0.5 < d(b) ? h : b));
  }

  wantsTakeGround() {
    const g = this.g;
    const p = g.pending;
    const u = g.unit(p.unitId);
    if (!u || p.ground === false) return false;
    const sim = g.clone();
    const su = sim.unit(u.id);
    const here = this.hexValue(sim, su, { x: u.x, y: u.y });
    su.x = p.to.x; su.y = p.to.y;
    const there = this.hexValue(sim, su, { x: u.x, y: u.y });
    return there >= here - 0.3 && u.figs >= 2;
  }
}
