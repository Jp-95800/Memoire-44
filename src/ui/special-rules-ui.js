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
    for (const h of this.bridgeSel?.hexes ?? []) hl.push({ ...h, kind: this.bridgeSel.kind === 'float' ? 'ground' : 'target' });
  },
  /** Boutons de l'unité touchée : soins, destruction d'un objectif ou d'une caverne. */
  _specialButtons(d) {
    const g = this.game, id = this.selected;
    if (!id) return;
    if (g.canHeal(id)) d.buttons.push({ id: 'heal', label: `Se soigner ici (${g.healDice(id)} dés ; ni déplacement ni combat)`, primary: true });
    const t = g.demolishTarget(id);
    if (t) d.buttons.push({ id: 'demolish', label: t.kind === 'cave' ? 'Combler la caverne (au lieu de combattre ; une étoile suffit)' : `Détruire : ${t.name} (au lieu de combattre ; une étoile suffit)`, primary: true });
  },
  _actSpecial(name) {
    const g = this.game, id = this.selected;
    if (name === 'heal') { this.moveUndo = []; g.heal(id); this.selected = null; return true; }
    if (name === 'demolish') { g.demolish(id); this.selected = null; return true; }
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
      default: break;
    }
  },
};

export const installSpecialUi = (Controller) => { for (const [k, f] of Object.entries(methods)) Object.defineProperty(Controller.prototype, k, { value: f, writable: true, configurable: true }); };
