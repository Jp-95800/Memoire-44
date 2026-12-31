// Règles facultatives des livrets à l'écran : nuit, soins, sabotage, cavernes, ponts, commandant héroïque.
// Méthodes ajoutées à la classe Controller (le moteur est dans engine/special-rules.js).

const need = (n) => `${n} étoile${n > 1 ? 's' : ''}`;

const methods = {
  /** Rappels affichés au moment de choisir sa carte. */
  _specialStatus() {
    const g = this.game, s = g.special, out = [];
    if (!s) return '';
    if (s.visibility) out.push(`🌙 Nuit : on ne voit qu'à ${s.visibility} hexagone${s.visibility > 1 ? 's' : ''}.`);
    if (s.hqLost[g.turn]) out.push('Votre quartier général est pris : vous jouez avec une carte de moins.');
    if (g.scenario.rules?.night?.fall && !s.visibility) out.push('☀ Il fait encore jour ; la nuit va tomber.');
    if (g.scenario.rules?.mustExit?.side === g.turn && !s.exited[g.turn]) out.push('Pour gagner, une de vos unités doit d\'abord sortir par l\'hexagone de sortie.');
    if (g.scenario.rules?.night?.full && !s.visibility) out.push(s.nightDir < 0 ? '☀ Il fait encore jour ; la nuit va tomber.' : '☀ Le jour est revenu.');
    const ra = g.scenario.rules?.radarAlert;
    if (ra && g._radarOn(g.turn)) out.push(g._announced(g.turn) ? 'Alerte radar : vous devez jouer l\'Attaque aérienne annoncée.' : 'Alerte radar : annoncez votre Attaque aérienne un tour à l\'avance (bouton pendant le combat).');
    const d = g.scenario.rules?.damSabotage;
    if (d && s.dam) out.push(`Sabotage des barrages : ${s.dam} étoile${s.dam > 1 ? 's' : ''} sur ${d.stars ?? 4}.`);
    return out.length ? `\n${out.join(' ')}` : '';
  },
  /** Carte Section choisie : boutons pour faire sauter un pont ou poser un pont flottant. */
  _bridgeButtons(d, c) {
    const h = this.game.bridgeCardHexes(c);
    if (this.bridgeSel?.id !== c.id) this.bridgeSel = null;
    if (this.bridgeSel) {
      d.message = this.bridgeSel.kind === 'float' ? 'Pont flottant : touchez l\'hexagone de rivière (vert) où le poser. Cette carte ne donnera pas d\'ordre.' : 'Faire sauter un pont : touchez le pont (en rouge). Cette carte ne donnera pas d\'ordre.';
      d.buttons.length = 0;
      d.buttons.push({ id: 'bridgeCancel', label: 'Annuler', primary: true });
      return;
    }
    if (h.blow.length) d.buttons.push({ id: 'bridge:blow', label: (this.game.scenario.rules.blowBridges.option ?? 2) === 1 ? 'Faire sauter un pont (toute la carte, sans repiocher)' : 'Faire sauter un pont (2 dés, une étoile suffit)' });
    if (h.float.length) d.buttons.push({ id: 'bridge:float', label: 'Poser un pont flottant avec cette carte' });
  },
  /** Parachutages à la demande : avant de jouer sa carte. */
  _dropButton(d) { const n = this.game.dropsLeft(); if (n && !this.bridgeSel) d.buttons.push({ id: 'callDrop', label: `🪂 Parachuter une unité (reste ${n})` }); },
  _tapSmoke(hit) {
    const s = this.smokeSel, g = this.game;
    const i = s.hexes.findIndex((h) => h.x === hit.x && h.y === hit.y);
    if (i >= 0) s.hexes.splice(i); // on reprend à partir de ce jeton
    else if (g.smokeHexes(s.id, s.hexes).some((h) => h.x === hit.x && h.y === hit.y)) s.hexes.push({ x: hit.x, y: hit.y });
    else { this.ui.toast('Touchez un hexagone bleu'); return; }
    if (s.hexes.length === 3) { this.smokeSel = null; this.selected = null; g.fireSmoke(s.id, s.hexes); this.after(); return; }
    this.render();
  },
  _tapDropZone(hit) {
    const g = this.game;
    if (!g.breakReinforceHexes().some((h) => h.x === hit.x && h.y === hit.y)) { this.ui.toast('Touchez un hexagone bleu pour l\'arrivée du renfort'); return; }
    this.breakCall = false; g.callBreakReinforcement(hit.x, hit.y); this.after();
  },
  /** Messages prioritaires de ces règles pendant le tour (vrai : l'écran est décrit). */
  _describeSpecial(d) {
    const g = this.game;
    if (g.phase !== 'combat' || (this.smokeSel && !g.canSmoke(this.smokeSel.id))) this.smokeSel = null;
    if (g.phase !== 'move' || !g.breakReinforceHexes().length) this.breakCall = false;
    if (g.pending?.type === 'reinforceType') {
      d.message = 'Renfort : choisissez l\'unité qui arrive.';
      for (const t of g.pending.types) d.buttons.push({ id: `reinfType:${t}`, label: { infantry: '🪖 Infanterie', armor: '🛡️ Blindés', artillery: '⭐ Artillerie' }[t], primary: true });
      return true;
    }
    if (this.smokeSel) { d.message = `Écran de fumée : touchez 3 hexagones voisins (${this.smokeSel.hexes.length} sur 3).`; d.buttons.push({ id: 'smokeCancel', label: 'Annuler', primary: true }); return true; }
    if (this.breakCall) { d.message = `Renfort : touchez l'hexagone d'arrivée (bleu). Vous lancerez ${g.rule.moves} dé(s) ; les déplacements de la carte sont perdus.`; d.buttons.push({ id: 'breakCancel', label: 'Annuler', primary: true }); return true; }
    return false;
  },
  /** Percée de blindés : bouton pendant l'activation, puis choix de l'hexagone d'arrivée. */
  _describeArmorBreak(d) {
    const g = this.game, hexes = g.armorBreakHexes();
    if (!hexes.length) { this.armorSel = false; return false; }
    if (!this.armorSel) { d.buttons.push({ id: 'armorBreak', label: '🛡️ Percée : faire surgir des blindés' }); return false; }
    d.message = "Percée de blindés : touchez l'hexagone (bleu) de la ligne adverse où l'unité arrive. Elle coûte un ordre de votre carte et peut combattre tout de suite. Toutes vos percées se font pendant ce même tour.";
    d.buttons.push({ id: 'armorCancel', label: 'Terminer la percée', primary: true });
    return true;
  },
  _tapArmorBreak(hit) {
    const g = this.game;
    if (!g.armorBreakHexes().some((h) => h.x === hit.x && h.y === hit.y)) { this.ui.toast('Touchez un hexagone bleu'); return; }
    this.chosen = new Set();
    g.armorBreak(hit.x, hit.y);
    if (!g.armorBreakHexes().length) this.armorSel = false;
    this.after();
  },
  _tapBridge(hit) {
    const s = this.bridgeSel, g = this.game;
    if (!s) return;
    if (!s.hexes.some((h) => h.x === hit.x && h.y === hit.y)) { this.ui.toast('Touchez un des hexagones colorés'); return; }
    this.bridgeSel = null; this.cardSel = null;
    g.playBridgeCard(g.turn, s.id, s.kind, hit.x, hit.y);
    this.after();
  },
  _specialHighlights(hl) {
    if (this.game.phase !== 'play' || this.bridgeSel?.id !== this.cardSel) this.bridgeSel = null;
    if (this.game.phase !== 'activate') this.armorSel = false;
    if (this.armorSel) { hl.length = 0; for (const h of this.game.armorBreakHexes()) hl.push({ ...h, kind: 'move' }); }
    if (this.smokeSel) { hl.length = 0; for (const h of this.game.smokeHexes(this.smokeSel.id, this.smokeSel.hexes)) hl.push({ ...h, kind: 'move' }); for (const h of this.smokeSel.hexes) hl.push({ ...h, kind: 'selected' }); }
    if (this.breakCall) { hl.length = 0; for (const h of this.game.breakReinforceHexes()) hl.push({ x: h.x, y: h.y, kind: 'move' }); }
    for (const h of this.bridgeSel?.hexes ?? []) hl.push({ ...h, kind: this.bridgeSel.kind === 'float' ? 'ground' : 'target' });
  },
  /** Boutons de l'unité touchée : soins, destruction d'un objectif ou d'une caverne. */
  _specialButtons(d) {
    const g = this.game, id = this.selected;
    if (g.announceCard()) d.buttons.push({ id: 'announceAir', label: '📡 Annoncer mon Attaque aérienne pour le prochain tour' });
    if (g.breakReinforceHexes().length) d.buttons.push({ id: 'breakCall', label: `Appeler un renfort (${g.rule.moves} dé${g.rule.moves > 1 ? 's' : ''}) au lieu des déplacements` });
    if (!id) return;
    if (g.canSmoke(id)) d.buttons.push({ id: 'smoke', label: 'Tirer un écran de fumée (au lieu de combattre)' });
    if (g.canHeal(id)) d.buttons.push({ id: 'heal', label: `Se soigner ici (${g.healDice(id)} dés ; ni déplacement ni combat)`, primary: true });
    const t = g.demolishTarget(id);
    if (t) d.buttons.push({ id: 'demolish', label: t.kind === 'cave' ? 'Combler la caverne (au lieu de combattre ; une étoile suffit)' : `Détruire : ${t.name} (au lieu de combattre ; une étoile suffit)`, primary: true });
  },
  _actSpecial(name) {
    const g = this.game, id = this.selected;
    if (name === 'heal') { this.moveUndo = []; g.heal(id); this.selected = null; return true; }
    if (name === 'demolish') { g.demolish(id); this.selected = null; return true; }
    if (name === 'callDrop') { g.callDrop(); return true; }
    if (name === 'armorBreak') { this.armorSel = true; this.chosen = new Set(); return true; }
    if (name === 'armorCancel') { this.armorSel = false; return true; }
    if (name === 'announceAir') { g.announceAir(); return true; }
    if (name === 'smoke') { this.smokeSel = { id, hexes: [] }; return true; }
    if (name === 'smokeCancel') { this.smokeSel = null; return true; }
    if (name === 'breakCall') { this.breakCall = true; this.selected = null; return true; }
    if (name === 'breakCancel') { this.breakCall = false; return true; }
    if (name.startsWith('reinfType:')) { g.chooseReinforcement(name.slice(10)); return true; }
    if (name === 'bridgeCancel') { this.bridgeSel = null; return true; }
    if (name.startsWith('bridge:')) {
      const kind = name.slice(7), c = g.hands[g.turn].find((q) => q.id === this.cardSel);
      if (c) this.bridgeSel = { id: c.id, kind, hexes: g.bridgeCardHexes(c)[kind] };
      return true;
    }
    return false;
  },
  /** Journal, dés et message d'un événement de ces règles. */
  _specialEvent(e, L, FACE, FACE_FR) {
    const dice = (hits, title) => { if (e.faces?.length) this.ui.showDice(e.faces, hits, 0, FACE, FACE_FR, this.view.rollDice?.(e.faces), title); };
    const faces = e.faces?.map((f) => FACE[f]).join(' ') ?? '';
    const say = (t) => { L(t); this.ui.toast(t, 3500); };
    switch (e.type) {
      case 'night': { const n = e.faces.filter((f) => f === 'star').length; dice(n, 'Attaque de nuit'); say(e.visibility ? `🌙 Nuit : ${faces} — on voit à ${e.visibility} hexagone${e.visibility > 1 ? 's' : ''}` : `☀ Le jour se lève (${faces}) : combats normaux`); break; }
      case 'hq': say(e.lost ? `Le quartier général des ${this.camp[e.side]} est pris : une carte de moins` : `Les ${this.camp[e.side]} reprennent leur quartier général : une carte piochée`); break;
      case 'demolish': dice(e.done ? 1 : 0, e.name); say(e.done ? `💥 ${e.name} : détruit` : `${e.name} : ${faces} — pas d'étoile, rien n'est détruit`); break;
      case 'dam': dice(e.stars, 'Sabotage'); say(e.reset ? 'Sabotage des barrages : l\'ennemi y est revenu, tout est à refaire' : e.done ? '💥 Les barrages sautent !' : `Sabotage des barrages : ${need(e.stars)} sur ${e.need}`); break;
      case 'hero': dice(e.dead ? 1 : 0, 'Commandant héroïque'); say(e.dead ? `★ Le commandant héroïque des ${this.camp[e.side]} est tué : 1 médaille de plus` : `Le commandant héroïque des ${this.camp[e.side]} rejoint ${this.label(e.unitId)}`); break;
      case 'boarded': say(`⛵ ${this.label(e.unitId)} monte à bord : évacuation possible au prochain tour`); break;
      case 'evacuated': this.moveUndo = []; say(`⛵ Soldats évacués : 1 médaille pour les ${this.camp[e.side]}`); break;
      case 'unmasked': say(`${this.label(e.unitId)} se découvrent : le soldat ennemi qui les couvrait est retiré`); break;
      case 'smoke': say(`💨 ${this.label(e.unitId)} tire un écran de fumée`); break;
      case 'announceAir': say(`📡 Les ${this.camp[e.side]} annoncent une Attaque aérienne pour leur prochain tour`); break;
      case 'wagonLost': say('💥 Le wagon du train est détruit'); break;
      case 'sandbagRoll': L(`Avant la bataille : ${faces} — ${e.faces.filter((f) => ['star', 'infantry'].includes(f)).length} village(s) fortifié(s)`); break;
      case 'breakReinforce': this.moveUndo = []; dice(e.unitTypes.length, 'Renforts'); say(`Renfort des ${this.camp[e.side]} : ${faces}${e.unitTypes.length ? '' : ' — personne n\'arrive'}`); break;
      default: break;
    }
  },
};

export const installSpecialUi = (Controller) => { for (const [k, f] of Object.entries(methods)) Object.defineProperty(Controller.prototype, k, { value: f, writable: true, configurable: true }); };
