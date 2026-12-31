// Plateaux du Jour J réunis à l'écran : nom du plateau en cours, changement de plateau, renforts de chaque général, caméra.
// Méthodes ajoutées à la classe Controller (le moteur est dans engine/multiboard.js).

import { BOARD_WIDTH } from '../engine/hex.js';

const WHO = { left: 'général de gauche', center: 'général du centre', right: 'général de droite' };
const HEX = Math.sqrt(3) / 2;

const methods = {
  _boardName(i = this.game.mb.i) { return this.game.boards[i].name; },

  /** Complète la description de l'écran : plateau en cours, bouton pour en changer, renforts des autres généraux. */
  _boardNotes(d) {
    const g = this.game;
    if (!g.boards || this.covered || g.winner || this.inspecting) return;
    if (g.mb && !['equip'].includes(g.phase)) {
      if (this.aiBusy()) return;
      if (['play', 'activate', 'move', 'combat'].includes(g.phase) && !this.selected && !this.cardSel) d.message = `📍 ${this._boardName()} (${g.mb.i + 1}/${g.boards.length}) — ${d.message}`;
      const last = !g.mbChoices().some((i) => !g.mb.done[i]);
      for (const b of d.buttons) {
        if (b.id === 'endMove') b.label = `Déplacements finis sur ${this._boardName()}`;
        if (b.id === 'endTurn') b.label = last ? 'Combats finis ici → fin du tour' : `Combats finis sur ${this._boardName()}`;
        if (b.id === 'passTurn') b.label = 'Ne pas jouer de carte sur ce plateau';
      }
      if (['play', 'move', 'combat'].includes(g.phase) && !this.calling && !this.selected && g.mbChoices().length) d.buttons.push({ id: 'mbList', label: 'Changer de plateau' });
    }
    if (g.ov?.reinfs && g.phase === 'move' && !this.aiBusy() && !this.calling) {
      const own = d.buttons.find((b) => b.id === 'reinforcements');
      if (own) own.label = `${own.label} : ${WHO[g.reinf.to]}`;
      for (const i of g.ovReinfChoices()) if (i !== g.ov.ri) d.buttons.splice(own ? 1 : 0, 0, { id: `mbReinf:${i}`, label: `Renforts du ${WHO[g.ov.reinfs[i].to]}` });
      const flags = g.ov.reinfs.filter((r) => r.flags > 0);
      if (flags.length && !this.selected) d.message = `Déplacement : touchez une unité activée (cerclée de blanc), puis sa destination. Drapeaux des renforts, unités à déplacer sans combattre : ${flags.map((r) => `${WHO[r.to]} ${r.flags}`).join(', ')}.`;
    }
  },

  _actBoards(name) {
    const g = this.game;
    if (name.startsWith('mbReinf:')) { g.selectReinf(Number(name.slice(8))); this.selected = null; return true; }
    if (name !== 'mbList') return false;
    const what = { play: ['carte à jouer', 'carte déjà jouée'], move: ['déplacements à faire', 'déplacements finis'], combat: ['combats à faire', 'combats finis'] }[g.mb.stage];
    this.ui.openList({
      title: 'Changer de plateau',
      intro: 'Chaque étape se finit sur tous les plateaux avant de passer à la suivante.',
      items: g.mbChoices().map((i) => ({ id: i, label: this._boardName(i), note: what[g.mb.done[i] ? 1 : 0] })),
      onPick: (i) => this._goBoard(i),
    });
    return true;
  },
  _goBoard(i) {
    this.selected = null; this.cardSel = null; this.calling = null; this.chosen = new Set();
    this.game.mbSwitch(i);
    this.after();
  },
  /** Toucher une de ses unités activées sur un autre plateau : on y passe directement. */
  _tapOtherBoard(u) {
    const g = this.game;
    if (!g.mb || !u || u.side !== g.turn || g.mbMine(u) || !['move', 'combat'].includes(g.phase) || this.calling) return false;
    const i = u.by ?? g.boardsOf(u)[0];
    if (!g.mbChoices().includes(i)) return false;
    this._goBoard(i);
    if (u.activated) { this.selected = u.id; this.render(); }
    return true;
  },

  /** La caméra suit le plateau en cours (ou le général qui reçoit l'ordre, ou l'endroit où l'ordinateur agit). */
  _followBoard() {
    const g = this.game;
    if (!g.boards) return;
    let area = null;
    const board = (i) => { const b = g.boards[i], x = i * BOARD_WIDTH + 12; return { id: `b${i}`, x: x * HEX, z0: b.y * 1.5, z1: (b.y + b.rows - 1) * 1.5 }; };
    const whole = { z0: 0, z1: (g.rows - 1) * 1.5 };
    const kit = g.phase === 'equip' && (g.units.find((u) => u.id === this.selected) ?? g.units.find((u) => g.canEquip(u))); // matériel d'avant la bataille : là où sont les unités
    if (kit) area = board(g.boardsOf(kit)[0]);
    else if (g.mb) area = board(g.mb.i);
    else {
      const to = g.pending?.to ?? (g.phase === 'activate' ? g.rule?.general : null);
      const f = this.aiBusy() ? this.focus?.map((q) => (q.id ? g.unit(q.id) : q)).find((q) => q && Number.isFinite(q.x)) : null;
      if (f) area = board(Math.min(g.boardsOf(f)[0] ?? 0, g.boards.length - 1));
      else if (to && WHO[to]) { const k = g.ovHalves(to)[0] / 2; area = { id: to, x: [8.5, 25, 41.5][k] * HEX, ...whole }; }
      else if (!this.view.controls.area) area = { id: 'tout', x: 25 * HEX, ...whole };
    }
    if (area) this.view.controls.setArea(area);
  },
};

export const installMultiBoardUi = (Controller) => { for (const [k, f] of Object.entries(methods)) Object.defineProperty(Controller.prototype, k, { value: f, writable: true, configurable: true }); };
