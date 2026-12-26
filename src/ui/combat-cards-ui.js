// Cartes Combat à l'écran : liste des cartes, choix des unités, réactions, hexagones à choisir.
// Méthodes ajoutées à la classe Controller.

const TYPE = { infantry: 'infanterie', armor: 'blindés', artillery: 'artillerie' };
const WITH = { engineer: 'Génie', flame: 'Lance-flammes', mobile: 'Artillerie mobile', at1941: 'Infanterie antichar', at1942: 'Infanterie antichar', mortar1942: 'Infanterie avec mortier' };
const typeName = (t) => WITH[t.badge] ?? TYPE[t.type][0].toUpperCase() + TYPE[t.type].slice(1);

const methods = {
  /** Bouton « Cartes Combat » : toujours là pendant son tour (pour les relire), avec le nombre de cartes jouables maintenant. */
  _combatButton(d) {
    const g = this.game;
    if (!g.combat?.hands[g.turn].length) return;
    const n = g.combatPlays().filter((p) => p.effect || p.special).length;
    d.buttons.push({ id: 'combatCards', label: `⚡ Cartes Combat (${n ? `${n} jouable${n > 1 ? 's' : ''}` : g.combat.hands[g.turn].length})` });
  },

  /** Liste des cartes Combat en main : l'effet, et l'Action spéciale quand la carte la permet. */
  openCombatCards() {
    const g = this.game, sp = g.combatSpecial();
    const items = [];
    for (const { card, effect, special } of g.combatPlays()) {
      if (effect || !special) items.push({ id: card.id, label: card.name, note: card.text + (effect ? '' : ' — Pas jouable maintenant.'), disabled: !effect });
      if (special) items.push({ id: `${card.id}|sp`, label: `${sp.name} (avec la carte « ${card.name} »)`, note: sp.text });
    }
    this.ui.openList({ title: 'Cartes Combat', intro: 'Elles se jouent en plus de votre carte de Commandement. Touchez une carte pour la jouer.', items, onPick: (k) => this._pickCombat(k) });
  },
  _pickCombat(k) {
    const g = this.game, [id, sp] = k.split('|');
    const card = g._combatCard(g.turn, id), o = g.combatOption(card, !!sp);
    if (!o) return;
    if (o.units) { this.combatSel = { id, special: !!sp, name: sp ? g.combatSpecial().name : card.name, options: o.units, max: o.max, chosen: new Set(o.units.length === 1 ? o.units : []) }; this.selected = null; this.render(); return; }
    this._doCombat(() => g.playCombat(id));
  },
  _doCombat(f) {
    this.combatSel = null; this.selected = null;
    try { f(); } catch (err) { this.ui.toast(err.message); }
    this.after();
  },
  _tapCombatSel(u) {
    const s = this.combatSel;
    if (!u || !s.options.includes(u.id)) { this.ui.toast('Touchez une unité cerclée'); return; }
    if (s.chosen.has(u.id)) s.chosen.delete(u.id);
    else { if (s.max === 1) s.chosen.clear(); if (s.chosen.size < s.max) s.chosen.add(u.id); else this.ui.toast(`${s.max} unités au maximum`); }
    this.render();
  },
  /** Boutons des cartes Combat. Retourne true si le bouton a été traité. */
  _actCombat(name) {
    const g = this.game;
    if (name === 'combatCards') { this.openCombatCards(); return true; }
    if (name === 'combatCancel') { this.combatSel = null; this.render(); return true; }
    if (name === 'combatGo') { const s = this.combatSel; this._doCombat(() => g.playCombat(s.id, { units: [...s.chosen], ...(s.special ? { special: true } : {}) })); return true; }
    if (name.startsWith('combatPlay:')) { this._doCombat(() => g.respondCombat(name.slice(11))); return true; }
    if (name === 'combatNo') { this._doCombat(() => g.respondCombat(null)); return true; }
    if (name === 'combatMute') { this._doCombat(() => g.respondCombat(null, { mute: true })); return true; }
    if (name === 'combatSkip') { this._doCombat(() => g.skipCombatPlace()); return true; }
    if (name === 'demine') { const id = this.selected; this._doCombat(() => g.demine(id)); return true; }
    if (name.startsWith('combatType:')) { this.combatType = Number(name.slice(11)); this.render(); return true; }
    return false;
  },
  _tapCombatPlace(hit) {
    const g = this.game, at = hit.unitId ? g.unit(hit.unitId) : hit, h = this._combatHexes().find((q) => q.x === at?.x && q.y === at.y);
    const target = g.pending.kind === 'hiddenTarget';
    if (!h || (hit.unitId && !target)) { this.ui.toast(target ? 'Touchez une unité cerclée de rouge' : 'Choisissez un hexagone bleu'); return; }
    this._doCombat(() => g.placeCombat(h.x, h.y, this._combatType()));
  },
  _combatType() { const p = this.game.pending; return p.types?.[this.combatType] ? this.combatType : 0; },
  _combatHexes() { const p = this.game.pending, k = this._combatType(); return p.hexes.filter((h) => h.choices?.includes(k) ?? true); },

  _combatHighlights(hl) {
    const g = this.game, p = g.pending;
    if (this.combatSel) {
      hl.length = 0;
      for (const id of this.combatSel.options) { const u = g.unit(id); if (u) hl.push({ x: u.x, y: u.y, kind: this.combatSel.chosen.has(id) ? 'selected' : 'activated' }); }
    }
    if (this.aiBusy() || this.covered) return;
    if (g.phase === 'combatPlace') {
      if (p.unitId) { const u = g.unit(p.unitId); hl.push({ x: u.x, y: u.y, kind: 'selected' }); }
      for (const h of this._combatHexes()) hl.push({ x: h.x, y: h.y, kind: p.kind === 'hiddenTarget' ? 'target' : 'move' });
    }
    if (g.phase === 'combatOffer') {
      const c = p.ctx, u = g.unit(c.unitId ?? c.attackerId), t = g.unit(c.targetId);
      if (u) hl.push({ x: u.x, y: u.y, kind: 'target' });
      if (t) hl.push({ x: t.x, y: t.y, kind: 'selected' });
      if (p.trigger === 'oppMove') hl.push({ x: c.x, y: c.y, kind: 'retreat' });
    }
  },

  /** Consignes et boutons des phases propres aux cartes Combat. Retourne true si la description est complète. */
  _describeCombat(d) {
    const g = this.game, p = g.pending, s = this.combatSel;
    if (s) {
      d.message = `« ${s.name} » : touchez ${s.max > 1 ? `jusqu'à ${s.max} unités cerclées` : 'une unité cerclée'} (${s.chosen.size} choisie${s.chosen.size > 1 ? 's' : ''}).`;
      d.buttons.push({ id: 'combatGo', label: 'Jouer la carte', primary: true, disabled: !s.chosen.size }, { id: 'combatCancel', label: 'Annuler' });
      return true;
    }
    if (g.phase === 'combatOffer') {
      const c = p.ctx, L = (id) => this.label(id), sp = g.combatSpecial();
      const cards = p.cards.map((id) => g._combatCard(p.side, id));
      const what = {
        oppCommand: () => `L'adversaire joue « ${g.playedCard?.name} ».`,
        oppMove: () => `${L(c.unitId)} va se déplacer (vers l'hexagone orange).`,
        oppMoveEnd: () => 'L\'adversaire a fini ses déplacements.',
        oppAttack: () => `${L(c.unitId)} attaque ${L(c.targetId)}${c.dist === 1 ? ' au contact' : ` à ${c.dist} hexagones`}.`,
        oppDice: () => `${L(c.targetId)} vient d'être attaquée${c.flags ? ` : ${c.flags} drapeau${c.flags > 1 ? 'x' : ''}` : ''}.`,
      }[p.trigger]();
      const special = (card) => g._asSpecial(card, p);
      const texts = [...new Map(cards.map((k) => (special(k) ? [sp.name, sp.text] : [k.name, k.text])))];
      d.message = `${what} Jouer une carte Combat ?\n${texts.map(([n, t]) => `« ${n} » — ${t}`).join('\n')}`;
      d.tall = true;
      const seen = new Set();
      for (const k of cards) {
        const name = special(k) ? `${sp.name} (carte « ${k.name} »)` : k.name;
        if (seen.has(name)) continue;
        seen.add(name);
        d.buttons.push({ id: `combatPlay:${k.id}`, label: `Jouer ${name}`, primary: seen.size === 1 });
      }
      d.buttons.push({ id: 'combatNo', label: 'Ne rien jouer' }, { id: 'combatMute', label: 'Ne plus demander ce tour-ci' });
      return true;
    }
    if (g.phase === 'combatPlace') {
      d.message = {
        reinforce: () => `Renfort obtenu : ${typeName(p.types[this._combatType()]).toLowerCase()}. Touchez un hexagone bleu pour placer l'unité.`,
        reposition: () => `Repositionnement (${this.label(p.unitId)}) : touchez un hexagone bleu.`,
        fallBack: () => `Repli (${this.label(p.unitId)}) : touchez un hexagone bleu.`,
        noAmmo: () => `Plus de munitions : votre unité (${this.label(p.unitId)}) ne peut pas attaquer. Touchez l'hexagone bleu où elle se replie.`,
        hidden: () => 'Position dissimulée : touchez un hexagone de jungle bleu ; la figurine attaquera aussitôt.',
        hiddenTarget: () => 'Position dissimulée : touchez l\'unité ennemie à attaquer (en rouge).',
      }[p.kind]();
      if (p.types?.length > 1) p.types.forEach((t, i) => { if (p.hexes.some((h) => h.choices.includes(i))) d.buttons.push({ id: `combatType:${i}`, label: typeName(t), primary: i === this._combatType() }); });
      if (p.optional) d.buttons.push({ id: 'combatSkip', label: 'Laisser l\'unité sur place' });
      return true;
    }
    return false;
  },

  /** Journal des événements des cartes Combat. */
  _combatEvent(e, L, FACE, FACE_FR) {
    const camp = this.camp;
    switch (e.type) {
      case 'combatCard': this.moveUndo = []; L(`⚡ Les ${camp[e.side]} jouent « ${e.special ?? e.card.name} »${e.special ? ` (carte Combat « ${e.card.name} »)` : ' (carte Combat)'}`); break;
      case 'combatPass': this.moveUndo = []; break; // l'adversaire a répondu : on ne revient plus en arrière
      case 'combatDraw': L(`Les ${camp[e.side]} piochent une carte Combat`); break;
      case 'combatRoll': L(`Renforts : ${FACE[e.face]}${e.none ? ' — aucune unité n\'arrive' : ''}`); this.ui.showDice([e.face], 0, 0, FACE, FACE_FR, this.view.rollDice?.([e.face]), 'Renforts'); break;
      case 'stalled': L(`   ${this.label(e.unitId)} reste sur place`); break;
      case 'camouflage': L(`   ${this.label(e.unitId)} ${e.on ? 'est camouflée' : 'n\'est plus camouflée'}`); break;
      default: break;
    }
  },
};

export const installCombatUi = (Controller) => { for (const [k, f] of Object.entries(methods)) Object.defineProperty(Controller.prototype, k, { value: f, writable: true, configurable: true }); };
