// Règles du Campaign Book vol. 1 (« Actions », « Troupes » et règles de scénario, p. 10-12 et pages des scénarios).
// Installées sur Game, comme special-rules.js ; l'état de la partie est dans this.special (kills, exited, breakthrough).
//
//   armorBreak  {side: {count, badge?, figs?, hexes?, after?, noExit?}}  Actions 22 : blindés qui surgissent sur la ligne adverse, pendant un seul tour
//   night       {side, fall: true}          la nuit tombe : 6 hexagones de vue, un de moins par étoile
//   hillWalls   [{hills, from}]             collines infranchissables depuis (ou vers) les hexagones `from`
//   cliffFrom   [[x,y]]                     hexagones d'où les collines « cliff » s'escaladent (en plus de la plage et de la mer)
//   orderNation 'allies' | 'axis'           ce camp n'active qu'une nation par tour
//   stukaSiren  'allies' | 'axis'           Attaque aérienne de ce camp : chaque perte compte aussi comme un drapeau
//   mustExit    {side}                      ce camp ne gagne que si une de ses unités est sortie du plateau
//   artilleryLOS true                       l'artillerie doit voir sa cible
//   exit.types / exit.plain / exit.per      sortie réservée à un type d'unité, sans écusson, 1 médaille pour `per` unités
// Attributs d'unité : ignoreFlag, noBattle, bunkerFalls, waitKills (n), group + groupMedal, onlySection, noExit.
// Écussons : craft (embarcation d'évacuation, Dunkerque), brandenburg (commandos déguisés).
import { TERRAINS, OBSTACLES } from './data/terrains.js';
import { BADGES, DEFAULT_FIGURES } from './data/badges.js';
import { distance, neighbors, sectionsFor } from './hex.js';

const other = (s) => (s === 'allies' ? 'axis' : 'allies');
export const BOOK_ATTRS = ['ignoreFlag', 'noBattle', 'bunkerFalls', 'waitKills', 'group', 'groupMedal', 'onlySection', 'noExit'];
const at = (list, h) => !!list?.some(([x, y]) => x === h.x && y === h.y);
const isCraft = (u) => !!BADGES[u?.badge]?.craft;

const methods = {
  /** Le scénario a-t-il besoin de l'état partagé (this.special) ? */
  _bookNeeds() {
    const r = this.scenario.rules ?? {};
    return !!(r.armorBreak || r.mustExit || r.exit?.per || this.scenario.setup?.some((q) => q.kind === 'smoke') || this.units.some((u) => u.waitKills || u.group || isCraft(u)));
  },
  _initBook() {
    if (!this.special) return;
    Object.assign(this.special, { kills: { allies: 0, axis: 0 }, exited: { allies: 0, axis: 0 }, breakthrough: {} });
    if (this.scenario.setup?.some((q) => q.kind === 'smoke')) this.special.smoke ??= [];
    for (const u of this.units) if (isCraft(u)) u.home = { x: u.x, y: u.y };
  },
  /** Unités ennemies éliminées par ce camp. */
  _kills(side) { return this.special?.kills?.[side] ?? 0; },
  _bookKilled(u, byWhom) {
    if (this.special?.kills) this.special.kills[byWhom]++;
    if (u.bunkerFalls) this._razeBunker(this.cell(u.x, u.y));
    if (u.group && !this.units.some((v) => v.group === u.group)) this.medals[byWhom] += u.groupMedal ?? 1; // la dernière du groupe
  },

  // ---------------------------------------------------------------- percée de blindés (Actions 22)
  /** Ordre qui paierait l'arrivée d'un blindé sur cet hexagone : [table, clé], ou null. */
  _armorOrder(h) {
    const r = this.rule ?? {};
    if (r.byType) return r.byType.armor > 0 ? [r.byType, 'armor'] : r.star > 0 ? [r, 'star'] : null;
    const secs = sectionsFor(h.x, h.y, this.homeEdge[this.turn], this.dims);
    const k = [...secs, ...(r.bonusSecs?.some((s) => secs.includes(s)) ? ['bonus'] : []), 'any'].find((s) => this.orders?.[s] > 0);
    return k ? [this.orders, k] : null;
  },
  /** Hexagones de la ligne adverse où un blindé peut surgir avec les ordres de la carte jouée. */
  armorBreakHexes() {
    const side = this.turn, b = this.scenario.rules?.armorBreak?.[side], s = this.special?.breakthrough?.[side], r = this.rule ?? {};
    if (!b || this.phase !== 'activate' || this.winner || this._kills(side) < (b.after ?? 0)) return [];
    if (s && (s.turn !== this.turnCount || s.n >= b.count)) return []; // pendant un seul tour de la partie
    if ((r.filter && r.filter !== 'armor') || r.only || r.general || r.sameSection || ['infiltration', 'consolidate', 'firefight', 'closeCombat'].includes(this.playedCard?.effect)) return [];
    const row = this.homeEdge[side] === 'bottom' ? 0 : this.rows - 1, ghost = { type: 'armor', badge: b.badge ?? null, side };
    return this.hexes.filter((h) => {
      const c = this.cell(h.x, h.y);
      return (b.hexes ? at(b.hexes, h) : h.y === row) && !this.unitAt(h.x, h.y) && !this.planeAt(h.x, h.y) && !this._seaOrImpassable(h.x, h.y) && !this._blocked(c, ghost)
        && !TERRAINS[c.terrain].mountain && !c.obstacles.some((o) => OBSTACLES[o].infantryOnly) && !!this._armorOrder(h);
    }).map(({ x, y }) => ({ x, y }));
  },
  armorBreak(x, y) {
    this._assert(this.armorBreakHexes().some((h) => h.x === x && h.y === y), 'Percée impossible ici');
    const side = this.turn, b = this.scenario.rules.armorBreak[side], s = (this.special.breakthrough[side] ??= { turn: this.turnCount, n: 0 });
    const [t, k] = this._armorOrder({ x, y });
    t[k]--; s.n++;
    const figs = b.figs ?? BADGES[b.badge]?.figures ?? DEFAULT_FIGURES.armor;
    // l'unité combat et prend le terrain ce tour-ci, mais ne perce pas une seconde fois
    const u = { id: `${side[0]}b${s.n}`, side, type: 'armor', badge: b.badge ?? null, nation: b.nation ?? null, medalValue: 1, x, y, figs, maxFigs: figs,
      ...this._freshFlags(), activated: true, carded: true, moved: 1, deployed: true, breakthroughDone: true, ...(b.noExit ? { noExit: true } : {}) };
    this.units.push(u);
    this._enterHex(u);
    this._emit({ type: 'reinforcement', unitId: u.id, side, unitType: 'armor', x, y, name: 'percée de blindés' });
    this._mineCheck(u);
    this._updateObjectives();
    return u;
  },

  // ---------------------------------------------------------------- reliefs infranchissables d'un seul côté
  _walled(a, b) {
    return !!this.scenario.rules?.hillWalls?.some((w) => (at(w.hills, a) && at(w.from, b)) || (at(w.hills, b) && at(w.from, a)));
  },
  /** Falaise escaladée depuis cet hexagone (plage, mer, ou rive désignée par le scénario) ? */
  _cliffSide(h) { const T = TERRAINS[this.cell(h.x, h.y).terrain]; return !!(T.isBeach || T.isSea) || at(this.scenario.rules?.cliffFrom, h); },
  /** Colline haute : toutes (`highHills: true`) ou celles de la liste. */
  _steep(h) { const s = this.scenario.rules?.highHills; return !!s && !!TERRAINS[this.cell(h.x, h.y).terrain].hillAdvantage && (s === true || at(s, h)); },

  // ---------------------------------------------------------------- sorties
  _exitAllowed(u) {
    const e = this.scenario.rules?.exit;
    return !!e && !u.noExit && (!e.types || e.types.includes(u.type)) && (!e.plain || !u.badge);
  },

  // ---------------------------------------------------------------- embarcations d'évacuation (Dunkerque, Campaign Book p. 77)
  isCraft(u) { return isCraft(u); },
  /** Embarcations vides, voisines de l'unité et de la plage, où elle peut monter (2 soldats au plus). */
  _boardHexes(u) {
    if (u.type !== 'infantry' || u.figs > 2 || u.moved) return [];
    return this.units.filter((c) => isCraft(c) && c.side === u.side && !c.cargo && distance(c, u) === 1 && neighbors(c.x, c.y, this.dims).some((n) => TERRAINS[this.cell(n.x, n.y)?.terrain]?.isBeach));
  },
  _board(u, craft) {
    this._leaveHex(u);
    this.units.splice(this.units.indexOf(u), 1);
    craft.cargo = { figs: u.figs, nation: u.nation, turn: this.turnsPlayed[u.side] };
    this._emit({ type: 'boarded', unitId: u.id, craftId: craft.id, side: u.side, x: craft.x, y: craft.y });
    this._updateObjectives();
  },
  _canEvacuate(c) { return isCraft(c) && !!c.cargo && c.cargo.turn < this.turnsPlayed[c.side] && c.moved === 0; },
  /** L'embarcation quitte le plateau avec ses passagers (1 médaille définitive), puis revient à sa place de départ. */
  _evacuate(c) {
    c.cargo = null; c.moved = 1;
    this.medals[c.side] += 1;
    const free = this.hexes.filter((h) => TERRAINS[this.cell(h.x, h.y).terrain].isSea && (!this.unitAt(h.x, h.y) || this.unitAt(h.x, h.y) === c));
    const h = free.reduce((m, q) => (distance(q, c.home) < distance(m, c.home) ? q : m));
    this._emit({ type: 'evacuated', unitId: c.id, side: c.side, from: { x: c.x, y: c.y }, x: h.x, y: h.y });
    c.x = h.x; c.y = h.y;
    this._updateObjectives();
  },

  // ---------------------------------------------------------------- Brandebourgeois (Troupes 21, p. 11)
  /** Le soldat ennemi qui leur sert de couverture est retiré : ils se battent désormais à 3. */
  _unmask(u) {
    if (!u.disguised) return;
    delete u.disguised;
    u.figs -= 1; u.maxFigs -= 1;
    this._emit({ type: 'unmasked', unitId: u.id, x: u.x, y: u.y });
  },
  /** Touchés sous leur déguisement : l'ennemi relance un dé ; sans symbole d'infanterie, aucune perte. */
  _disguiseSaves(t, hits) {
    if (!hits || !t.disguised) return null;
    const [face] = this.rollDice(1);
    if (face === 'infantry') { this._unmask(t); return { hits, reroll: [face] }; }
    return { hits: 0, reroll: [face] };
  },
};

export const installCampaignRules = (Game) => { for (const [k, f] of Object.entries(methods)) Object.defineProperty(Game.prototype, k, { value: f, writable: true, configurable: true }); };
