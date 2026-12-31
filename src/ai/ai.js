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

import { distance, neighbors, sectionsFor, maxXOf } from '../engine/hex.js';
import { TERRAINS, OBSTACLES } from '../engine/data/terrains.js';
import { BADGES } from '../engine/data/badges.js';
import { MINE_TOKENS } from '../engine/game.js';
import { installCombatAi } from './combat-cards-ai.js';
import { installAirAi } from './air-ai.js';
import { installOverlordAi } from './overlord-ai.js';

const TYPE_VALUE = { infantry: 1, armor: 1.3, artillery: 1.1 };
const other = (s) => (s === 'allies' ? 'axis' : 'allies');

/** Probabilité qu'un dé touche une unité de ce type. */
const hitProb = (type) => ({ infantry: 3 / 6, armor: 2 / 6, artillery: 1 / 6 }[type]);

/** Probabilité qu'un dé lancé par `u` touche `t`, écussons compris (étoiles, Tigre). */
function hitProbOn(g, u, t) {
  const B = BADGES[u.badge] ?? {}, TB = BADGES[t.badge] ?? {};
  let p = hitProb(t.type);
  if ((B.starHits?.includes(t.type) && (!B.starStill || g._still(u))) || (TB.starVulnerable && u.type !== 'infantry')) p += 1 / 6;
  return TB.tough ? p / 6 : p;
}
/** Une unité qui ne combat pas (camion, voiture de commandement). */
/** Objectif à plusieurs hexagones (majorité, nombre à tenir) : chacun compte comme un but, pour sa part de médaille. */
const goalHexes = (o) => (o.hexes?.length > 1 && (o.majority || o.most || o.clear || o.count > 1) ? o.hexes.map((h) => ({ x: h.x, y: h.y, side: o.side, medals: (o.medals ?? 1) / 2 })) : [o]);
const unarmed = (u) => !!BADGES[u.badge]?.noFight;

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
    if (g.combat && ['activate', 'move', 'combat', 'takeGround'].includes(g.phase) && this.tryCombatCard()) return true;
    if (g.air && this.tryAir()) return true;
    switch (g.phase) {
      case 'play': return g.ov ? this.giveOrders() : this.playCard();
      case 'initiative': return this.doInitiative();
      case 'initiativeHit': return this.doInitiativeUnit();
      case 'equip': { const u = this.bestForEquip(); g.equipUnit(u.id, this.bestAccessory()); return true; }
      case 'setupPlace': { // campagne : obstacles devant ses troupes, renfort près de l'ennemi
        const kind = g.setupItem().kind, foes = g.units.filter((u) => u.side !== this.side), mine = g.units.filter((u) => u.side === this.side);
        const near = (h, list) => Math.min(...list.map((u) => distance(h, u)));
        const val = (h) => (kind === 'hero' || kind === 'sandbags' ? -near(h, foes) : kind === 'unit' || kind === 'cargo' ? -near(h, foes) : -Math.abs(near(h, mine) - 1) * 2 - Math.abs(near(h, foes) - 2)) + this.rand() * 0.5;
        const h = g.setupHexes().map((q) => ({ q, v: val(q) })).sort((a, b) => b.v - a.v)[0].q;
        g.placeSetup(h.x, h.y); return true;
      }
      case 'commissar': g.placeCommissar(this.bestForCommissar().id); return true;
      case 'drawChoice': return this.chooseDraw();
      case 'sectionChoice': return this.chooseSection();
      case 'combatOffer': return this.doCombatOffer();
      case 'airOffer': return this.doAirOffer();
      case 'combatPlace': return this.doCombatPlace();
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
    const p = hitProbOn(g, attacker, target);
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
    if (unarmed(u)) return 0;
    for (const e of g.units) {
      if (e.side === u.side) continue;
      const d = distance(u, e);
      if (d > g.range(u) || (d > 1 && e.camo)) continue;
      if (g._needsLOS(u) && d > 1 && !g.lineOfSight(u, e)) continue;
      best = Math.max(best, this.attackValue(g, u, e, g.diceCount(u, e)));
    }
    return best;
  }

  /** Objectifs que mon camp doit prendre / tenir. */
  myObjectives(g) { return [...g.objectives.filter((o) => o.side === this.side && !o.control && !((o.permanent || o.last) && o.claimed)).flatMap(goalHexes), ...g.controlGoals(this.side), ...this.instantGoals(g, this.side), ...this.specialGoals(g)]; }
  /** Hexagones qui font gagner aussitôt ce camp (`instantWin`). */
  instantGoals(g, side) { const w = g.scenario.rules?.instantWin; return w?.side === side ? w.hexes.map(([x, y]) => ({ x, y, side, medals: 1 })) : []; }

  /** Hexagones utiles des règles facultatives : sabotage, barrages, poste d'observation, quartiers généraux. */
  specialGoals(g) {
    const r = g.scenario.rules ?? {}, me = this.side, out = [];
    if (!g.special && !r.spotting) return out;
    if (r.radarAlert && r.radarAlert.side !== me) out.push({ x: r.radarAlert.x, y: r.radarAlert.y });
    for (const s of r.sabotage ?? []) if (s.side === me && !g.special.razed[`${s.x},${s.y}`]) out.push({ x: s.x, y: s.y });
    if (r.damSabotage?.side === me && g.special.dam < (r.damSabotage.stars ?? 4)) for (const [x, y] of r.damSabotage.hexes) out.push({ x, y });
    if (r.spotting?.side === me) out.push({ x: r.spotting.x, y: r.spotting.y });
    if (r.hq?.[other(me)] && !g.special.hqLost[other(me)]) out.push({ x: r.hq[other(me)][0], y: r.hq[other(me)][1] });
    if (r.hq?.[me] && g.special.hqLost[me]) out.push({ x: r.hq[me][0], y: r.hq[me][1] });
    return out;
  }

  /** Pont à faire sauter : l'ennemi est dessus ou arrive, et aucune de mes unités n'en a besoin. */
  tryBlowBridge() {
    const g = this.g;
    if (g.scenario.rules?.blowBridges?.side !== this.side) return false;
    for (const c of g.hands[this.side]) for (const h of g.bridgeCardHexes(c, this.side).blow) {
      const near = (s, n) => g.units.some((u) => (u.side === this.side) === s && distance(u, h) <= n);
      if (near(false, 2) && !near(true, 1) && this.scoreCard(c) < 2.5) { g.playBridgeCard(this.side, c.id, 'blow', h.x, h.y); return true; }
    }
    return false;
  }

  /** Pont flottant : quand au moins deux unités sont coincées derrière la rivière, sans ennemi de leur côté. */
  tryFloatBridge() {
    const g = this.g;
    if (g.scenario.rules?.floatBridge?.side !== this.side) return false;
    const cards = g.hands[this.side].map((c) => [c, g.bridgeCardHexes(c, this.side).float]).filter(([, f]) => f.length);
    if (!cards.length) return false;
    const mine = g.units.filter((u) => u.side === this.side && u.type !== 'artillery'), zone = new Set();
    const spread = (start) => { // hexagones que l'on atteint sans franchir l'eau
      const seen = new Set([`${start.x},${start.y}`]), todo = [start];
      while (todo.length) {
        const h = todo.pop();
        for (const n of neighbors(h.x, h.y, g.dims)) { const k = `${n.x},${n.y}`, c = g.cell(n.x, n.y); if (c && !seen.has(k) && !g._blocked(c)) { seen.add(k); todo.push(n); } }
      }
      return seen;
    };
    const stuck = mine.filter((u) => {
      if (zone.has(`${u.x},${u.y}`)) return true;
      const s = spread(u);
      if (g.units.some((e) => e.side !== this.side && s.has(`${e.x},${e.y}`))) return false;
      for (const k of s) zone.add(k);
      return true;
    });
    if (stuck.length < 2) return false;
    let best = null;
    for (const [c, hexes] of cards) for (const h of hexes) {
      const near = neighbors(h.x, h.y, g.dims).filter((n) => !g._blocked(g.cell(n.x, n.y)));
      if (!near.some((n) => zone.has(`${n.x},${n.y}`)) || near.every((n) => zone.has(`${n.x},${n.y}`))) continue; // le pont doit relier les deux rives
      const v = -stuck.reduce((n, u) => n + distance(u, h), 0) / stuck.length + near.filter((n) => g._isRoad(n)).length * 0.5 - this.scoreCard(c) * 0.5;
      if (!best || v > best.v) best = { v, c, h };
    }
    if (!best) return false;
    g.playBridgeCard(this.side, best.c.id, 'float', best.h.x, best.h.y);
    return true;
  }

  /** Objectifs de l'adversaire (que je dois empêcher de tenir). */
  foeObjectives(g) { return [...g.objectives.filter((o) => o.side !== this.side && !o.control && !(o.permanent && o.claimed)).flatMap(goalHexes), ...g.controlGoals(other(this.side)), ...this.instantGoals(g, other(this.side))]; }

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
    if (g.isCraft(u)) return (g._canEvacuate({ ...u, moved: 0 }) ? 4 : u.cargo ? 0.1 : 0.7) + this.rand() * 0.05;
    if (g._boardHexes(u).length) return 3.5 + this.rand() * 0.05; // une embarcation l'attend
    if (this.exitGoals(g).length && g._exitAllowed(u) && u.type !== 'artillery' && (!ex.fullStrengthOnly || u.figs >= u.maxFigs)) pot = Math.max(pot, 0.4);
    if (near <= 1) pot += 0.5; // au contact : il faut agir
    if (!g.isNaval(u) && TERRAINS[g.cell(u.x, u.y).terrain].isSea) pot += 0.5; // encore en mer : débarquer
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
      else sim.playCard(side, card.id, opts.asAir ? { asAirstrike: true } : opts.asBarrage ? { asBarrage: true } : {});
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

  /** Matériel d'avant la bataille : l'unité qui a le plus d'ennemis à portée de l'arme, sans contact. */
  bestForEquip() {
    const g = this.g, B = BADGES[g.pending.left[0]] ?? {}, reach = (B.still?.dice?.length ?? 4) - 1;
    const val = (u) => g.units.reduce((n, e) => { const d = distance(u, e); return e.side === u.side ? n : n + (d === 1 ? -0.5 : d <= reach ? 1 : d <= reach + 2 ? 0.2 : 0); }, this.rand() * 0.1);
    return g.units.filter((u) => g.canEquip(u)).map((u) => ({ u, v: val(u) })).sort((a, b) => b.v - a.v)[0].u;
  }

  /** Accessoire des Funnies : le pont s'il y a une médaille à gagner, sinon le mortier contre les bunkers, puis la bobine. */
  bestAccessory() {
    const g = this.g, opts = g.pending.choose;
    if (!opts) return null;
    const has = (b) => g.units.some((u) => u.badge === b);
    const want = [];
    if (g.bridgeMedals(this.side).length > g.units.filter((u) => u.badge === 'funBridge').length) want.push('funBridge');
    if (!has('funPetard') && [...g.board.values()].some((c) => c.obstacles.includes('bunker'))) want.push('funPetard');
    return [...want, 'funBobbin', ...opts].find((b) => opts.includes(b));
  }

  /** Sorties par le bord qui rapportent encore une médaille. */
  exitGoals(g) {
    const ex = g.scenario.rules?.exit;
    return ex?.side === this.side ? ex.hexes.filter(([x, y]) => !(ex.once && g.exitUsed(x, y))) : [];
  }

  playCard() {
    const g = this.g;
    if (g.dropsLeft()) { g.callDrop(); return true; }
    if (!g.canPlayAny()) { g.passTurn(); return true; }
    if (this.tryBlowBridge() || this.tryFloatBridge()) return true;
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
      if (g.canReconBarrage(this.side, c)) { // soutien d'artillerie hors-carte (Jour J)
        const sb = this.scoreCard(c, { asBarrage: true });
        if (sb > best.s) best = { c, s: sb, asBarrage: true };
      }
    }
    g.playCard(this.side, best.c.id, best.asAir ? { asAirstrike: true } : best.asBarrage ? { asBarrage: true } : {});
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
        && g.mbMine(u) && g.secsOf(u, this.side).includes(s)).reduce((n, u) => n + this.potential(g, u), 0);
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
    const star = g.pending.kind === 'airstrike' || g.pending.star ? 1 / 6 : 0; // l'étoile ne touche qu'avec l'Attaque aérienne (et le soutien hors-carte)
    const val = (t) => {
      const p = (hitProb(t.type) + star) / (BADGES[t.badge]?.tough ? 6 : 1);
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
    if (best.id) this.g.chooseMedic(best.id); else this.g.skipMedics(); // Breakthrough : une figurine par appel
    return true;
  }

  // ------------------------------------------------------------------ activation, déplacement, combat
  doActivate() {
    const spots = this.g.armorBreakHexes(); // percée de blindés : dès qu'un ennemi est à portée du point d'arrivée
    if (spots.length) {
      const foes = this.g.units.filter((u) => u.side !== this.side), d = (h) => Math.min(...foes.map((e) => distance(h, e)));
      const h = spots.reduce((b, q) => (d(q) < d(b) ? q : b));
      if (d(h) <= 3) { this.g.armorBreak(h.x, h.y); return true; }
    }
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
    if (T.hillAdvantage || T.defenseAll) cover = Math.max(cover, 1);
    for (const o of cell.obstacles) cover = Math.max(cover, OBSTACLES[o].defense?.[u.type] ?? 0);
    let v = cover * 0.6;
    if (cell.obstacles.includes('barbed') && u.type === 'infantry') v -= 0.8;
    // danger : ce que les ennemis peuvent me faire au prochain tour
    let threat = 0;
    for (const e of sim.units) {
      if (e.side === u.side || unarmed(e)) continue;
      const d = distance(e, u);
      const reach = sim.movementAllowance({ ...e, noMove: false, infiltrator: false, assault: false, artyCard: false }) + sim.range(e);
      if (d > reach) continue;
      const eff = Math.max(1, Math.min(d, sim.range(e)));
      const dice = Math.max(0, sim.baseDice(e.type, eff, e.badge) - cover);
      threat += dice * hitProb(u.type) * TYPE_VALUE[u.type] * 0.4;
    }
    v -= Math.min(threat, 3) * (0.5 + 0.1 * u.figs);
    if (sim.isCraft(u)) { // embarcation : attendre à côté de la plage, près de ceux qu'on peut sauver
      const men = u.cargo ? [] : sim.units.filter((q) => q.side === u.side && q.type === 'infantry' && q.figs <= 2);
      return v + (men.length ? -0.6 * Math.min(...men.map((q) => distance(q, u))) : 0) + (neighbors(u.x, u.y, sim.dims).some((n) => TERRAINS[sim.cell(n.x, n.y).terrain].isBeach) ? 0.8 : 0);
    }
    if (sim.isNaval(u)) return v; // destroyer : il tire de loin, rien à atteindre
    if (T.isSea) v -= 0.6;         // en mer : ne combat pas, ne tient rien
    // progression vers l'objectif
    const goals = [];
    for (const o of this.myObjectives(sim)) if (sim.unitAt(o.x, o.y)?.side !== this.side || (o.x === u.x && o.y === u.y)) goals.push(o);
    const ex = sim.scenario.rules?.exit; // hexagones de sortie : des objectifs comme les autres
    const exits = this.exitGoals(sim);
    if (u.type === 'infantry' && u.figs <= 2) for (const c of sim.units) if (sim.isCraft(c) && c.side === u.side && !c.cargo) goals.push({ x: c.x, y: c.y }); // Dunkerque : rejoindre une embarcation
    const exitGoal = exits.length > 0 && sim._exitAllowed(u) && u.type !== 'artillery' && (!ex.fullStrengthOnly || u.figs >= u.maxFigs);
    const bm = sim.bridgeMedals(this.side); // premier pont posé par les Funnies : approcher de la rivière désignée
    if (bm.length && !u.bridgeLaid && BADGES[u.badge]?.layBridge) { goals.length = 0; for (const [x, y] of bm.flatMap((m) => m.hexes)) goals.push({ x, y }); }
    if (exitGoal) for (const [x, y] of exits) if (!sim.unitAt(x, y) || (x === u.x && y === u.y)) goals.push({ x, y });
    if (u.type !== 'artillery') for (const c of sim.scenario.rules?.crossMedals ?? []) if (c.side === this.side) for (const [x, y] of c.hexes) if (sim.isCrossHex(x, y, this.side) && distance(fromPos, { x, y }) <= 8) goals.push({ x, y });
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
    if (dest?.board) return 8; // monter dans l'embarcation : une médaille au prochain tour
    const sim = new base.constructor(base.scenario, {});
    sim.restore(base.state);
    sim.quiet = true;
    const su = sim.unit(u.id);
    const from = { x: su.x, y: su.y };
    if (dest) sim.move(u.id, dest.x, dest.y);
    if (sim.winner) return sim.winner === this.side ? 100 : -100; // un déplacement qui gagne (ou perd) la partie
    if (!sim.unit(u.id) && sim.medalCount(this.side) > base.medalsBefore) return 9; // sortie par le bord : une médaille
    const crossed = dest && sim.exitsUsed.length > (base.state.exitsUsed?.length ?? 0) ? 6 : 0; // passage sur la carte voisine : une médaille
    if (sim.mb && sim.phase === 'move') sim.phase = 'combat'; // plateaux réunis : on reste sur la carte en cours
    else if (sim.phase === 'move') sim.endMovePhase();
    const att = sim.legalTargets(u.id).reduce((m, t) => Math.max(m, this.attackValue(sim, su, sim.unit(t.targetId), t.dice)), 0);
    return crossed + att * 1.2 + this.hexValue(sim, su, from) - (dest ? this.mineRisk(sim, su) : 0) + this.rand() * 0.05;
  }

  /** Champ de mines encore caché : risque moyen sur les 48 jetons de la boîte (l'IA ne regarde pas la valeur du jeton). */
  mineRisk(sim, u) {
    const m = sim.mines[`${u.x},${u.y}`], r = sim.scenario.rules ?? {};
    if (!m || m.shown || r.mines === u.side || !sim.hasObstacle(u.x, u.y, 'mines')) return 0;
    const p = hitProb(u.type) / (BADGES[u.badge]?.tough ? 6 : 1);
    let risk = 0;
    for (const v of MINE_TOKENS) {
      for (let k = 1; k <= Math.min(v, u.figs); k++) risk += probAtLeast(v, p, k) * TYPE_VALUE[u.type];
      risk += probAtLeast(v, p, u.figs) * 3;
    }
    if (r.decoyMedal?.side === u.side && !sim.decoyFound) risk -= MINE_TOKENS.filter((v) => !v).length * 3; // un leurre vaut une médaille
    return risk / MINE_TOKENS.length;
  }

  /** Renfort du Jour J : l'unité la plus forte que les dés permettent, sur son meilleur hexagone. */
  bestReinforcement() {
    const g = this.g;
    const opts = g.reinforcementOptions();
    if (!opts.length) return null;
    const VALUE = { tiger: 4, supInf: 3.6, supArm: 3.8, eliteArmor: 3.7, hunter: 3.4, flame: 3.3, armor: 3, funBobbin: 3.1, funPetard: 3.05, funBridge: 2.9, funPlough: 2.8, funFascine: 2.8, mobile: 2.9, flak: 2.8, nebel: 2.7, artillery: 2.6, elite: 2.8, airborne: 2.8, engineer: 2.6, mg: 2.4, mortar: 2.4, at: 2.3, resistance: 1.8, infantry: 2.2, halftrack: 1.4, truck: 1, car: 1.2 };
    const sim = g.clone();
    const ghost = { id: 'ghost', side: this.side, ...sim._freshFlags() };
    sim.units.push(ghost);
    const start = { x: 2 * Math.round(maxXOf(g.dims) / 4), y: g.homeEdge[this.side] === 'top' ? 0 : g.rows - 1 };
    let best = null;
    for (const o of opts) {
      Object.assign(ghost, { type: o.type, badge: o.badge ?? null, nation: null, figs: BADGES[o.badge]?.figures ?? 4, maxFigs: 4, deployed: true, moved: 1 });
      for (const h of o.hexes) {
        ghost.x = h.x; ghost.y = h.y;
        const v = (VALUE[o.id] ?? 2) + this.hexValue(sim, ghost, start) * 0.5 - (h.cost.star > 1 ? 0.6 : 0) + this.rand() * 0.05;
        if (!best || v > best.v) best = { id: o.id, x: h.x, y: h.y, v };
      }
    }
    return best;
  }

  /** Ordre de déplacement (carte Breakthrough ou drapeau de renfort) : l'unité non activée qui gagne le plus à bouger (sans combattre). */
  bestFlagMove() {
    const g = this.g;
    if (!(g.moveOrdersLeft() > 0)) return null;
    let best = null;
    const sim = g.clone();
    for (const u of g.units) {
      if (!g.canFlagMove(u)) continue;
      const su = sim.unit(u.id), from = { x: u.x, y: u.y };
      const here = this.hexValue(sim, su, from);
      for (const m of g.flagMoves(u.id)) {
        su.x = m.x; su.y = m.y;
        const v = this.hexValue(sim, su, from) - here;
        if (v > (best?.v ?? 0.3)) best = { id: u.id, x: m.x, y: m.y, v };
      }
      su.x = from.x; su.y = from.y;
    }
    return best;
  }

  /** Déplace UNE unité par appel (le joueur peut suivre) ; quand il n'y en a plus, passe au combat. */
  doMove() {
    const g = this.g;
    const key = `${g.turnCount}:${g.turn}:${g.playedCard?.id}:${g.mb?.i ?? ''}`;
    if (this._stay?.key !== key) this._stay = { key, ids: new Set() };
    const base = { constructor: g.constructor, scenario: g.scenario, state: g.serialize(), medalsBefore: g.medalCount(this.side) };
    // unité déjà sur un hexagone de sortie : elle quitte le plateau (médaille)
    for (const u of g.units) if (g.canHeal(u.id) && u.maxFigs - u.figs >= 2 && !g.legalTargets(u.id).length) { g.heal(u.id); return true; } // hôpital, oasis
    const out = g.units.find((u) => u.side === this.side && g.canExit(u) && g.exitScores(u));
    if (out) { g.exitBoard(out.id); return true; }
    for (const u of g.units) { // pont des Funnies : sur la rivière à médaille, sinon là où l'unité ne peut pas passer autrement
      if (u.side !== this.side || !u.activated) continue;
      const sites = g.bridgeSites(u.id), bm = g.bridgeMedals(this.side).flatMap((m) => m.hexes);
      const h = bm.length ? sites.find((s) => bm.some(([x, y]) => x === s.x && y === s.y)) : sites.length && !g.legalTargets(u.id).length && u.moved > 0 ? sites[0] : null;
      if (h) { g.layBridge(u.id, h.x, h.y); return true; }
      if (u.bridgeStep) { const [m] = g.legalMoves(u.id); if (m) { g.move(u.id, m.x, m.y); return true; } }
    }
    if (g.pending?.type === 'reinforceType') { g.chooseReinforcement(['armor', 'artillery', 'infantry'].find((t) => g.pending.types.includes(t))); return true; }
    const zone = g.breakReinforceHexes();
    if (zone.length && g.units.filter((u) => u.side === this.side).length < 14) { const foes = g.units.filter((u) => u.side !== this.side), d = (h) => Math.min(99, ...foes.map((e) => distance(h, e))); const h = zone.reduce((b, q) => (d(q) < d(b) ? q : b)); g.callBreakReinforcement(h.x, h.y); return true; }
    if (g.ov?.reinfs && g.ovReinfChoices().length && !g.ovReinfChoices().includes(g.ov.ri)) { g.selectReinf(g.ovReinfChoices()[0]); return true; } // renforts du général suivant
    const call = g.reinf && this.bestReinforcement();
    if (call) { g.callReinforcement(call.id, call.x, call.y); return true; }
    const todo = g.units.filter((u) => u.side === this.side && u.activated && g.mbMine(u) && u.moved === 0 && !u.noMove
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
    const f = g.phase === 'move' && this.bestFlagMove();
    if (f) { g.flagMove(f.id, f.x, f.y); return true; }
    if (g.phase === 'move') g.endMovePhase();
    return true;
  }

  doCombat() {
    const g = this.g;
    if (g.pending?.type === 'breakthrough') {
      const u = g.unit(g.pending.unitId);
      if (g.air && !g.legalTargets(u.id).length && g.planeTarget(u.id)) { g.attackPlane(u.id); return true; }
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
    for (const u of g.units) { // camion, half-track : rendre une figurine à une unité qui n'a rien à attaquer, ou très affaiblie
      const t = g.resupplyTargets(u.id).sort((a, b) => a.figs - b.figs).find((q) => q.figs === 1 || !g.legalTargets(q.id).length);
      if (t) { g.resupply(u.id, t.id); return true; }
    }
    let best = null;
    for (const u of g.units) {
      if (u.side !== this.side || !u.activated) continue;
      for (const t of g.legalTargets(u.id)) {
        const v = this.attackValue(g, u, g.unit(t.targetId), t.dice) + (t.distance === 1 ? 0.3 : 0) + this.rand() * 0.05;
        if (!best || v > best.v) best = { u, t, v };
      }
    }
    for (const u of g.units) if (g.demolishTarget(u.id)) { g.demolish(u.id); return true; } // objectif de sabotage, caverne
    if (best) { g.attack(best.u.id, best.t.targetId); return true; }
    for (const u of g.units) if (g.canDemine(u.id) && g.scenario.rules?.mines !== this.side) { g.demine(u.id); return true; }
    if (this.tryMoveAgain()) return true;
    for (const u of g.units) { const [h] = g.emptyBunkers(u.id); if (h) { g.attackBunker(u.id, h.x, h.y); return true; } } // mortier « pétard »
    // barbelés : l'unité qui n'a pas d'attaque les retire
    for (const u of g.units) {
      if (u.side === this.side && u.activated && u.inBarbed && !u.fought && !u.cannotFight && g.legalTargets(u.id).length === 0) {
        try { g.removeBarbed(u.id); return true; } catch { /* pas possible */ }
      }
    }
    if (g.announceCard()) g.announceAir();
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

installCombatAi(Ai);
installAirAi(Ai);
installOverlordAi(Ai);
