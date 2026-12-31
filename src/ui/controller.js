// Contrôleur d'interface : traduit les clics/toucher en actions du moteur,
// affiche les consignes en français, le journal, les dés et l'écran de passage de relais.

import { distance } from '../engine/hex.js';
import { Ai } from '../ai/ai.js';
import { sfx } from '../audio/sound.js';
import { hexSheet, badgeSheet } from './rules-text.js';
import { installCombatUi } from './combat-cards-ui.js';
import { installSpecialUi } from './special-rules-ui.js';
import { installAirUi } from './air-ui.js';
import { installOverlordUi } from './overlord-ui.js';
import { installMultiBoardUi } from './multiboard-ui.js';
import { BADGES } from '../engine/data/badges.js';
import { OBSTACLES } from '../engine/data/terrains.js';

const other = (s) => (s === 'allies' ? 'axis' : 'allies');
const TYPE_FR = { infantry: 'Infanterie', armor: 'Blindés', artillery: 'Artillerie' };
const BADGE_FR = {
  elite: "d'élite", ranger: 'Rangers', para: 'parachutistes', commando: 'Commandos',
  kommando: 'Kommandos', resistance: 'Résistance', ski: 'à skis',
  mortar: 'avec mortier', mg: 'avec mitrailleuse', at1941: 'avec arme antichar', at: 'avec arme antichar',
  airborne: 'parachutistes', at1942: 'avec arme antichar', mortar1942: 'avec mortier', mg1942: 'avec mitrailleuse', engineer: 'du Génie', airborneMortar: 'parachutistes avec mortier', airborneMg: 'parachutistes avec mitrailleuse',
  eliteMortar: "d'élite avec mortier", eliteMg: "d'élite avec mitrailleuse", eliteEngineer: "du Génie d'élite",
  commandoAt: 'Commandos avec arme antichar', commandoMortar: 'Commandos avec mortier', commandoMg: 'Commandos avec mitrailleuse',
  craft: "(embarcation d'évacuation)", brandenburg: 'Brandebourgeois', supInf: 'soutenue', supArm: 'soutenus', flame: 'lance-flammes', heavyArt: 'lourde', mobile: 'mobile',
};
const FACE = { infantry: '🪖', armor: '🛡️', grenade: '💣', flag: '🚩', star: '⭐' };
const FACE_FR = { infantry: 'soldat', armor: 'char', grenade: 'grenade', flag: 'drapeau', star: 'étoile' };
const SECTION_FR = { left: 'flanc gauche', center: 'centre', right: 'flanc droit', any: 'n\'importe où' };
const TYPE_PLURAL = {
  infantry: 'unités d\'infanterie', armor: 'unités de blindés', artillery: 'unités d\'artillerie', infArt: 'unités d\'infanterie et/ou d\'artillerie',
  contact: 'unités au contact de l\'ennemi (infanterie / blindés)', free: 'unités non adjacentes à l\'ennemi',
};

/** Vitesse de l'IA réglée dans les Paramètres : lente / normale / rapide (multiplie les pauses). */
export function aiSpeedFactor() {
  let v = 'normal';
  try { v = localStorage.getItem('m44aispeed') ?? 'normal'; } catch { /* stockage indisponible */ }
  return { slow: 1.7, normal: 1, fast: 0.45 }[v] ?? 1;
}

export class Controller {
  constructor(game, view, ui, { hotseat = true, humanSide = null, aiSide = null, onChange = null, remote = null, onSend = null, log = null, endStatus = null, campaignEnd = null } = {}) {
    this.game = game; this.view = view; this.ui = ui;
    this.hotseat = hotseat;
    this.humanSide = humanSide;
    this.aiSide = aiSide;          // camp joué par l'IA (null en mode 2 joueurs)
    this.onChange = onChange;      // appelé après chaque action (sauvegarde automatique)
    this.selected = null;          // unité sélectionnée (déplacement / combat)
    this.chosen = new Set();       // unités choisies pour l'activation
    this.targets = new Set();      // cibles choisies (Attaque aérienne, Tir de barrage)
    this.recent = [];              // dernières lignes du journal (affichées pendant le jeu de l'IA)
    this.focus = [];               // dernière action de l'IA à mettre en évidence
    this.combatSel = null;         // carte Combat en cours : unités à choisir
    this.combatType = 0;           // renfort d'une carte Combat : type d'unité choisi
    this.cardSel = null;           // carte touchée dans la main (en attente de confirmation)
    this.ovPlays = [];             // Overlord : cartes déjà données aux généraux, avant « Donner les ordres »
    this.moveUndo = [];            // états avant chaque déplacement du tour (annulation)
    this.inspecting = false;       // mode « Règles d'un hexagone » (Paramètres)
    this.inspected = null;         // hexagone consulté
    this._acting = game.turn;
    // noms des camps (le scénario peut les changer : Finlandais, Soviétiques…)
    const sn = game.scenario.sides ?? {};
    this.camp = { allies: sn.allies?.name ?? 'Alliés', axis: sn.axis?.name ?? 'Allemands' };
    this.adj = { allies: sn.allies?.adj ?? 'alliée', axis: sn.axis?.adj ?? 'allemande' };
    this.labels = new Map();
    for (const u of game.units) this.labels.set(u.id, this._makeLabel(u));
    this.covered = hotseat && !aiSide; // écran de passage de relais affiché (2 joueurs seulement)
    // partie à distance : l'adversaire est « joué » par les actions reçues dans son lien
    this.remote = remote;          // RemotePlayer (ou null)
    this.onSend = onSend;          // envoi du lien à l'adversaire (WhatsApp)
    this.endStatus = endStatus;    // fin de partie à distance : 'toSend' | 'sent' | null
    this.campaignEnd = campaignEnd; // fin d'une bataille de campagne : texte et bouton de l'écran de fin
    this.log = log;                // journal des actions (pour annuler un déplacement)
    this.ai = remote ?? (aiSide ? new Ai(game, aiSide) : null);
    view.controls.onTap = (x, y) => this.tap(view.pick(x, y));
    view.controls.faceSide(this.cameraEdge(game.turn));
    ui.bind(this);
    this.render();
    this.scheduleAi();
  }

  _makeLabel(u) {
    if (u.badge && !BADGE_FR[u.badge]) return `${BADGES[u.badge].name} (${this.camp[u.side]})`; // Tigre, FLAK 88, camion…
    const badge = u.badge ? ` ${BADGE_FR[u.badge]}` : '';
    return `${TYPE_FR[u.type]}${badge} ${this.adj[u.side]}`;
  }
  label(id) { return this.labels.get(id) ?? id; }

  // ------------------------------------------------------------------ entrées
  tap(hit) {
    if (this.inspecting) return this._tapInspect(hit);
    if (!hit || this.covered || this.game.phase === 'over' || this.aiBusy()) return;
    const g = this.game;
    const unitAtHit = hit.unitId ? g.unit(hit.unitId) : g.unitAt(hit.x, hit.y);
    if (this.combatSel) return this._tapCombatSel(unitAtHit);
    if (this._tapAir(hit) || this._tapOtherBoard(unitAtHit)) return undefined;
    try {
      switch (g.phase) {
        case 'setupPlace':
          if ((!hit.unitId || g.unitAt(hit.x, hit.y)) && g.setupHexes().some((h) => h.x === hit.x && h.y === hit.y)) { g.placeSetup(hit.x, hit.y); return this.after(); }
          this.ui.toast('Choisissez un hexagone libre (bleu)'); return undefined;
        case 'combatPlace': return this._tapCombatPlace(hit);
        case 'play': return this._tapBridge(hit);
        case 'combat': return this.smokeSel ? this._tapSmoke(hit) : this._tapCombat(hit, unitAtHit);
        case 'activate': return this.armorSel ? this._tapArmorBreak(hit) : this._tapActivate(unitAtHit);
        case 'move': return this.breakCall ? this._tapDropZone(hit) : this._tapMove(hit, unitAtHit);
        case 'retreat': return this._tapRetreat(hit);
        case 'reinforce':
          if (g.reinforceHexes().some((h) => h.x === hit.x && h.y === hit.y)) { g.placeReinforcement(hit.x, hit.y); return this.after(); }
          return undefined;
        case 'takeGround':
          if (unitAtHit && g.furiaTargets().includes(unitAtHit)) { g.furiaAttack(unitAtHit.id); return this.after(); }
          return undefined;
        case 'strike': return this._tapStrike(unitAtHit);
        case 'medics': return this._tapMedics(unitAtHit);
        case 'initiativeHit': return this._tapInitiative(unitAtHit);
        case 'equip':
          if (!g.canEquip(unitAtHit)) return undefined;
          if (g.pending.choose) { this.selected = unitAtHit.id; return this.render(); } // l'accessoire se choisit ensuite, avec les boutons
          g.equipUnit(unitAtHit.id); return this.after();
        default: return undefined;
      }
    } catch (err) {
      this.ui.toast(err.message);
      this.render();
    }
  }

  /** Mode « Règles d'un hexagone » : chaque toucher ouvre la fiche de l'hexagone, sans jouer. */
  startInspect() { this.inspecting = true; this.inspected = null; this.render(); }
  stopInspect() { this.inspecting = false; this.inspected = null; this.render(); }
  _tapInspect(hit) {
    if (!hit) return;
    const h = hit.unitId ? this.game.unit(hit.unitId) : hit;
    if (!h) return; // unité en train de disparaître
    this.inspected = { x: h.x, y: h.y };
    this.render();
    this.ui.openSheet(hexSheet(this.game, h.x, h.y, this.camp));
  }

  /** Unités à écusson sélectionnées en ce moment (une par spécialité) : leur écusson s'affiche en haut à gauche. */
  selectedBadges() {
    const g = this.game;
    if (this.covered || this.inspecting || this.aiBusy()) return [];
    const ids = g.phase === 'activate' ? [...this.chosen]
      : [this.selected ?? (g.pending?.type === 'breakthrough' ? g.pending.unitId : null)];
    const out = new Map();
    for (const id of ids) { const u = id && g.unit(id); if (u?.badge && !out.has(u.badge)) out.set(u.badge, u); }
    return [...out.values()];
  }
  openBadge(unitId) {
    const u = this.game.unit(unitId);
    if (u) this.ui.openSheet(badgeSheet(this.game, u));
  }

  /** Aucune unité choisie alors que la carte permet d'en activer au moins une : on ne peut pas continuer. */
  mustChooseUnit() {
    const g = this.game;
    return g.phase === 'activate' && this.chosen.size === 0 && !g.air?.act && g.autoActivation().length > 0;
  }

  _tapActivate(u) {
    if (!u || u.side !== this.game.turn) return;
    const next = new Set(this.chosen);
    if (next.has(u.id)) next.delete(u.id);
    else {
      next.add(u.id);
      if (!this.game.canActivate([...next])) { this.ui.toast('Plus d\'ordre disponible pour cette unité avec cette carte'); return; }
    }
    this.chosen = next;
    sfx.play('click');
    this.render();
  }

  /** Destinations de l'unité choisie : ordre de la carte, ou ordre de déplacement (carte Breakthrough, drapeau de renfort) pour une unité non activée. */
  _moves(id) { const g = this.game; return g.unit(id)?.activated ? g.legalMoves(id) : g.flagMoves(id); }

  _tapMove(hit, u) {
    const g = this.game;
    if (this.calling) { // renfort choisi dans la liste : on touche l'hexagone d'arrivée
      const h = g.reinforcementOptions().find((o) => o.id === this.calling)?.hexes.find((q) => q.x === hit.x && q.y === hit.y);
      if (!h) { this.ui.toast('Touchez un hexagone bleu pour placer le renfort'); return; }
      const snap = g.serialize();
      g.callReinforcement(this.calling, h.x, h.y);
      this.moveUndo.push({ snap, mark: this.log?.length });
      this.calling = null;
      return this.after();
    }
    if (this.bridging && this.selected && !hit.unitId && g.bridgeSites(this.selected).some((h) => h.x === hit.x && h.y === hit.y)) { // pont des Funnies
      const snap = g.serialize();
      g.layBridge(this.selected, hit.x, hit.y);
      this.moveUndo.push({ snap, mark: this.log?.length });
      this.bridging = false;
      if (!g.legalMoves(this.selected).length) this.selected = null;
      return this.after();
    }
    this.bridging = false;
    if (this.selected) {
      const dest = this._moves(this.selected).find((m) => m.x === hit.x && m.y === hit.y && (!hit.unitId || m.board)); // `board` : monter dans une embarcation
      if (dest) {
        const snap = g.serialize(); // pour « Annuler le déplacement » (aucun dé n'est lancé pendant les déplacements)
        if (g.unit(this.selected).activated) g.move(this.selected, dest.x, dest.y);
        else g.flagMove(this.selected, dest.x, dest.y);
        this.moveUndo.push({ snap, mark: this.log?.length });
        this.selected = null;
        return this.after();
      }
    }
    if (u && u.side === g.turn && (u.activated || g.canFlagMove(u))) { this.selected = this.selected === u.id ? null : u.id; sfx.play('click'); }
    else this.selected = null;
    this.render();
  }

  /** Liste des renforts que les dés permettent d'appeler. */
  openReinforcements() {
    const g = this.game, r = g.reinf;
    const pool = ['star', 'infantry', 'armor', 'grenade'].filter((f) => r.pool[f]).map((f) => `${r.pool[f]} ${FACE[f]}`).join('  ');
    this.ui.openList({
      title: 'Renforts',
      intro: `Dés disponibles : ${pool}. Choisissez une unité, puis touchez son hexagone d'arrivée. Ce qui n'est pas utilisé ce tour-ci est perdu.`,
      items: g.reinforcementOptions().map((o) => ({
        id: o.id, label: o.name, unit: { side: r.side, type: o.type, badge: o.badge ?? null, nation: o.nation ?? null },
        note: Object.entries(o.hexes[0].cost).map(([f, n]) => FACE[f].repeat(n)).join(' '),
      })),
      onPick: (id) => { this.calling = id; this.selected = null; this.render(); },
    });
  }

  _tapCombat(hit, u) {
    const g = this.game;
    const fighterId = this.selected ?? (g.pending?.type === 'breakthrough' ? g.pending.unitId : null);
    if (!u && g.overrunMoves().some((h) => h.x === hit.x && h.y === hit.y)) { // désert : avance d'un hexagone de plus
      g.overrunMove(hit.x, hit.y);
      return this.after();
    }
    if (this.selected && !u && g.emptyBunkers(this.selected).some((h) => h.x === hit.x && h.y === hit.y)) { // mortier « pétard » contre un bunker vide
      const id = this.selected;
      this.selected = null;
      g.attackBunker(id, hit.x, hit.y);
      return this.after();
    }
    if (fighterId && u && u.side !== g.turn) {
      const ok = g.legalTargets(fighterId).some((t) => t.targetId === u.id);
      if (ok) {
        const id = fighterId;
        this.selected = null;
        g.attack(id, u.id);
        return this.after();
      }
    }
    if (fighterId && u && g.resupplyTargets(fighterId).includes(u)) { // camion, half-track : renforcement d'effectif
      g.resupply(fighterId, u.id);
      this.selected = null;
      return this.after();
    }
    if (u && u.side === g.turn && u.activated) {
      this.selected = this.selected === u.id ? null : u.id;
      sfx.play('click');
    } else this.selected = null;
    this.render();
  }

  _tapStrike(u) {
    const g = this.game;
    if (!u || u.side === g.turn) return;
    const next = new Set(this.targets);
    if (next.has(u.id)) next.delete(u.id);
    else {
      next.add(u.id);
      if (!g.strikeValid([...next])) {
        if (g.pending.max === 1) { this.targets = new Set([u.id]); this.render(); return; }
        this.ui.toast('Les cibles doivent être adjacentes entre elles (4 unités au maximum)');
        return;
      }
    }
    this.targets = next;
    sfx.play('click');
    this.render();
  }

  _tapMedics(u) {
    if (!u || u.side !== this.game.turn) return;
    this.game.chooseMedic(u.id);
    this.after();
  }

  _tapRetreat(hit) {
    const p = this.game.pending;
    if (hit.unitId) return;
    const dest = p.options.dests.find((d) => d.x === hit.x && d.y === hit.y);
    if (!dest) { this.ui.toast('Choisissez un hexagone orange'); return; }
    this.game.chooseRetreat(dest);
    this.after();
  }

  // ------------------------------------------------------------------ actions des boutons
  act(name) {
    const g = this.game;
    if (name === 'sendRemote') { this.onSend?.(); return; }
    if (name === 'endInspect') { this.stopInspect(); return; }
    if (this.aiBusy() && name !== 'ready') return;
    if (this._actCombat(name) || this._actAir(name)) return;
    if (name.startsWith('equip:')) { // accessoire choisi pour les Funnies
      const id = this._equipping();
      this.selected = null;
      try { g.equipUnit(id, name.slice(6)); } catch (err) { this.ui.toast(err.message); }
      this.after();
      return;
    }
    try {
      if (name === 'mbList') { this._actBoards(name); return; }
      if (!this._actSpecial(name) && !this._actOverlord(name) && !this._actBoards(name)) switch (name) {
        case 'playCard': break;
        case 'layBridge': this.bridging = !this.bridging; break;
        case 'validate':
          if (this.mustChooseUnit()) { this.ui.toast('Choisissez au moins une unité avant de continuer'); return; }
          g.activate([...this.chosen]); this.chosen = new Set(); break;
        case 'selectAll': this.chosen = new Set(g.autoActivation()); break;
        case 'strikeGo': g.strike([...this.targets]); this.targets = new Set(); break;
        case 'ambushYes': g.respondAmbush(true); break;
        case 'ambushNo': g.respondAmbush(false); break;
        case 'moveAgain': g.moveAgain(this.selected); this.selected = null; break;
        case 'skipMedics': g.skipMedics(); break;
        case 'playAir': { const id = this.cardSel; this.cardSel = null; g.playCard(g.turn, id, { asAirstrike: true }); this.chosen = new Set(); break; }
        case 'playBarrage': { const id = this.cardSel; this.cardSel = null; g.playCard(g.turn, id, { asBarrage: true }); this.chosen = new Set(); break; }
        case 'reinforcements': this.openReinforcements(); return;
        case 'cancelCall': this.calling = null; break;
        case 'playCommissar': { const id = this.cardSel; this.cardSel = null; g.playCard(g.turn, id, { commissar: true }); this.chosen = new Set(); break; }
        case 'playCommissarOnly': this.cardSel = null; g.playCard(g.turn, null, { commissar: true }); this.chosen = new Set(); break;
        case 'placeCommissar': { const id = this.cardSel; this.cardSel = null; g.placeCommissar(id); break; }
        case 'playSelected': { const id = this.cardSel; this.cardSel = null; g.playCard(g.turn, id); this.chosen = new Set(); break; }
        case 'keepSelected': { const id = this.cardSel; this.cardSel = null; g.chooseDraw(id); break; }
        case 'passTurn': g.passTurn(); this.cardSel = null; break;
        case 'secLeft': g.chooseSection('left'); break;
        case 'secCenter': g.chooseSection('center'); break;
        case 'secRight': g.chooseSection('right'); break;
        case 'exitBoard': { const id = this.selected; this.selected = null; g.exitBoard(id); break; }
        case 'undoMove': {
          const u = this.moveUndo.pop();
          if (u) { this.flight = null; g.restore(u.snap); if (this.log && u.mark != null) this.log.length = u.mark; this.selected = null; this.view.sync({ instant: true }); this.ui.log('   Déplacement annulé'); }
          break;
        }
        case 'endMove': g.endMovePhase(); this.selected = null; this.calling = null; break;
        case 'endTurn':
          g.endTurn(); this.selected = null; this.cardSel = null;
          break;
        case 'takeYes': g.takeGround(true); break;
        case 'takeNo': g.takeGround(false); break;
        case 'noBreak': g.declineBreakthrough(); break;
        case 'barbed': g.removeBarbed(this.selected); this.selected = null; break;
        case 'ready': this.covered = false; break;
        default: break;
      }
    } catch (err) { this.ui.toast(err.message); }
    this.after();
  }

  /** Unité qui reçoit l'accessoire : celle qu'on a touchée, ou la seule possible. */
  _equipping() {
    const g = this.game, can = g.units.filter((u) => g.canEquip(u));
    return can.find((u) => u.id === this.selected)?.id ?? (can.length === 1 ? can[0].id : null);
  }

  /** Touche sur une carte de la main : 1er toucher = lire la carte, bouton « Jouer » pour la jouer. */
  playCard(cardId) {
    const g = this.game;
    if (this.aiBusy()) return;
    this.cardSel = this.cardSel === cardId ? null : cardId;
    sfx.play('card', { vol: 0.5 });
    this.render();
  }

  // ------------------------------------------------------------------ IA
  aiBusy() {
    return !!this.ai && this.ai.isMyMove();
  }

  /** Fait jouer l'IA, une action à la fois, avec une courte pause pour que le joueur suive. */
  scheduleAi() {
    clearTimeout(this._aiTimer);
    if (!this.ai || !this.ai.isMyMove() || this.ai.idle?.()) { this.focus = []; return; }
    const ph = this.game.phase;
    // pauses de base (ms) : le temps de lire la carte jouée, de voir l'unité bouger, de lire les dés
    const base = ph === 'combat' || ph === 'strike' ? 2200 : ph === 'move' ? 1500 : ph === 'play' ? 1800 : 1200;
    this._aiTimer = setTimeout(() => {
      try { this.ai.step(); } catch (err) { console.error(err); this.ui.toast(`Erreur de l'IA : ${err.message}`); return; }
      this.after();
    }, base * aiSpeedFactor());
  }

  /** Camp vu en bas de l'écran : en 2 joueurs, celui qui joue ; contre l'IA, toujours le joueur humain. */
  /** Caméra placée du côté du bord de départ du camp (« axis » = bord du haut pour les contrôles). */
  cameraEdge(acting) {
    return this.game.homeEdge[this.cameraSide(acting)] === 'top' ? 'axis' : 'allies';
  }

  cameraSide(acting) {
    return this.aiSide ? (this.humanSide ?? other(this.aiSide)) : acting;
  }

  /** Qui doit répondre maintenant ? (réactions : Contre-attaque, Embuscade) */
  actingSide() {
    const g = this.game;
    return g.actor(); // réactions et retraite : c'est le défenseur qui décide
  }

  // ------------------------------------------------------------------ mise à jour
  after() {
    if (!['move', 'combatOffer', 'combatPlace'].includes(this.game.phase) || this.game.winner) this.moveUndo = []; // plus d'annulation après la phase de déplacement
    this.view.sync();
    this._consumeEvents();
    const acting = this.actingSide();
    if (acting !== this._acting) { // la main passe à l'autre joueur : écran de relais, caméra de son côté
      this._acting = acting;
      this.covered = this.hotseat && !this.aiSide;
      this.view.controls.faceSide(this.cameraEdge(acting));
    }
    this.render();
    this.scheduleAi();
    this.onChange?.(this.game);
  }

  _consumeEvents() {
    for (const u of this.game.units) if (!this.labels.has(u.id)) this.labels.set(u.id, this._makeLabel(u)); // renforts
    for (const e of this.game.drainEvents()) {
      const L = (t) => { this.ui.log(t); this.recent.push(t.trim()); if (this.recent.length > 3) this.recent.shift(); };
      this._sound(e);
      this._combatEvent(e, L, FACE, FACE_FR);
      this._specialEvent(e, L, FACE, FACE_FR);
      this._airEvent(e, L, FACE, FACE_FR);
      this._overlordEvent(e, L, FACE, FACE_FR);
      switch (e.type) {
        case 'cardPlayed': L(`${this.camp[e.side]} jouent « ${e.card.name} »${this._overlordTo(e)}`); break;
        case 'activated': L(`${e.unitIds.length} unité(s) activée(s)`); break;
        case 'move': L(`${this.label(e.unitId)} se déplace`); this.focus = [{ id: e.unitId, kind: 'selected' }, { x: e.from.x, y: e.from.y, kind: 'activated' }]; break;
        case 'attack': {
          const faces = e.faces.map((f) => FACE[f]).join(' ') || '—';
          const who = e.air ? `✈ ${e.air === 'bomb' ? 'Bombe' : 'Mitrailleuse'}` : e.strike ? (e.strike === 'airstrike' ? 'Attaque aérienne' : 'Tir de barrage') : this.label(e.attackerId);
          L(`${who} → ${this.label(e.targetId)} : ${faces}${e.reroll ? ` — relance : ${e.reroll.map((f) => FACE[f]).join(' ')}` : ''}${e.ambush ? ' (embuscade)' : ''}${e.riposte ? (e.riposte === 'combat' ? ' (riposte)' : ' (riposte : flegme britannique)') : ''}`);
          this.ui.showDice(e.faces, e.hits, e.flags, FACE, FACE_FR, this.view.rollDice?.(e.faces));
          this.focus = [...(e.attackerId ? [{ id: e.attackerId, kind: 'selected' }] : []), { id: e.targetId, kind: 'target' }]; // Attaque aérienne / barrage : pas d'attaquant
          this.view.fire?.(e);
          break;
        }
        case 'casualty': L(`   ${this.label(e.unitId)} : −${e.figs} figurine(s), il en reste ${e.remaining}`); break;
        case 'unitExited': L(`⇲ ${this.label(e.unitId)} quitte le plateau${e.medal ? ` : médaille pour les ${this.camp[e.side]}` : ' (unité incomplète : pas de médaille)'}`); this.view.exited?.(e); break;
        case 'unitDestroyed': L(e.medals === 0 ? '★ Véhicule détruit (1 médaille pour 3 véhicules)' : `★ Unité éliminée : ${e.medals > 1 ? `${e.medals} médailles` : 'médaille'} pour les ${this.camp[e.medalFor]}`); this.view.destroyed?.(e); break;
        case 'retreat': L(`${this.label(e.unitId)} bat en retraite`); break;
        case 'takeGround': L(`${this.label(e.unitId)} prend le terrain`); break;
        case 'paradrop': L(`Parachutage des ${this.camp[e.side]} : ${e.created} unité(s) posée(s), ${e.lost} figurine(s) perdue(s)`); break;
        case 'heroicRoll': L(`Action héroïque${this._overlordTo(e)} : ${e.byType.infantry} infanterie, ${e.byType.armor} blindés, ${e.byType.artillery} artillerie, ${e.star} étoile(s)`); break;
        case 'equipped': this.labels.set(e.unitId, this._makeLabel(this.game.unit(e.unitId))); L(`${this.label(e.unitId)} : matériel attribué`); break;
        case 'medicsRoll': L(`Médecins & Mécaniciens : ${e.faces.map((f) => FACE[f]).join(' ')}`); this.ui.showDice(e.faces, 0, 0, FACE, FACE_FR, this.view.rollDice?.(e.faces), 'Médecins & Mécaniciens'); break;
        case 'heal': L(`${this.label(e.unitId)} : +${e.gain} figurine(s) (${e.figs})`); if (e.faces) this.ui.showDice(e.faces, e.gain, 0, FACE, FACE_FR, this.view.rollDice?.(e.faces)); break;
        case 'ice': this.moveUndo = []; L(`Rivière gelée : ${this.label(e.unitId)} ${e.faces.map((f) => FACE[f]).join(' ')}${e.hits ? ` — la glace cède (−${e.hits})` : ''}`); this.ui.showDice(e.faces, e.hits, 0, FACE, FACE_FR, this.view.rollDice?.(e.faces)); break;
        case 'commissar': L(e.initial ? `${this.camp[e.side]} : carte préparée sous le commissaire politique` : `${this.camp[e.side]} : nouvelle carte sous le commissaire politique`); break;
        case 'ambush': L(`${this.camp[e.side]} jouent « Embuscade »`); break;
        case 'obstacleAdded': L({ bridge: 'Pont posé sur la rivière', mines: 'Champ de mines posé', barbed: 'Barbelés posés' }[e.obstacle] ?? 'Sacs de sable posés'); break;
        case 'bridgeMedal': L(e.decoy ? `★ Voie de ravitaillement ouverte dans les mines : 1 médaille pour les ${this.camp[e.side]}` : `★ Premier pont construit : ${e.medals} médailles pour les ${this.camp[e.side]}`); break;
        case 'crossMedal': L(`★ ${e.name} : ${this.label(e.unitId)} passe sur la carte voisine, ${e.medals} médaille pour les ${this.camp[e.side]}`); break;
        case 'bargeReturn': L('   Une barge vide repart au large'); break;
        case 'bargeLost': L('   La barge est perdue avec son unité'); break;
        case 'bunkerAttack': L(`${this.label(e.unitId)} → bunker vide : ${e.faces.map((f) => FACE[f]).join(' ')}${e.hit ? '' : ' (il résiste)'}`); this.ui.showDice(e.faces, e.hit ? 1 : 0, 0, FACE, FACE_FR, this.view.rollDice?.(e.faces)); this.focus = [{ id: e.unitId, kind: 'selected' }, { x: e.x, y: e.y, kind: 'target' }]; break;
        case 'mine': this.moveUndo = []; if (!e.value) L(`Champ de mines : ${this.label(e.unitId)} découvre un leurre (jeton retiré)`);
          else { L(`Champ de mines (${e.value} dé${e.value > 1 ? 's' : ''}) : ${this.label(e.unitId)} ${e.faces.map((f) => FACE[f]).join(' ')}${e.hits ? ` — explosion (−${e.hits})` : ''}`); this.ui.showDice(e.faces, e.hits, 0, FACE, FACE_FR, this.view.rollDice?.(e.faces)); }
          break;
        case 'furia': L(`Furia Francese ! ${this.label(e.unitId)} attaque ${this.label(e.targetId)} (1 dé, sans protection du terrain)`); break;
        case 'reinforceRoll': L(`Renforts britanniques : dé ${FACE[e.face] ?? e.face} — ${e.unitType ? { infantry: 'une unité d\'infanterie', armor: 'une unité de blindés', artillery: 'une unité d\'artillerie' }[e.unitType] + ' arrive' : 'pas de renfort'}`); this.ui.showDice([e.face], 0, 0, FACE, FACE_FR, this.view.rollDice?.([e.face])); break;
        case 'reinforcement': L(e.name ? `➕ Renfort des ${this.camp[e.side]} : ${e.name}` : `Renfort placé en ${e.x},${e.y}`); if (e.name) this.focus = [{ x: e.x, y: e.y, kind: 'selected' }]; break;
        case 'reinforceDice': L(`Jet de renforts des ${this.camp[e.side]}${this._overlordTo(e)}${this.game.mb ? ` sur ${this._boardName()}` : ''} : ${e.faces.map((f) => FACE[f]).join(' ')}`);
          this.ui.showDice(e.faces, 0, 0, FACE, FACE_FR, this.view.rollDice?.(e.faces), 'Jet de renforts'); break;
        case 'reinforceDenied': L(`Supériorité aérienne : pas de renforts pour les ${this.camp[e.side]} ce tour-ci`); break;
        case 'resupply': L(`${this.label(e.unitId)} est renforcée : ${e.figs} figurines`); break;
        case 'supportLost': this.labels.set(e.unitId, this._makeLabel(this.game.unit(e.unitId) ?? {})); L(`   ${this.label(e.unitId)} : la figurine de soutien est perdue`); break;
        case 'marked': L(`🎯 ${this.label(e.unitId)} est repérée par l'artillerie lourde (+1 dé)`); break;
        case 'obstacleRemoved': if (e.reason !== 'blown') L(e.reason === 'petard' ? '💥 Le bunker est détruit' : `Obstacle retiré (${(OBSTACLES[e.obstacle]?.name ?? e.obstacle).toLowerCase()})`); break;
        case 'victory': L(`🏆 Victoire des ${this.camp[e.side]} !`); break;
        default: break;
      }
    }
  }

  /** Effet sonore d'un événement. Tirs, explosions et dés sont joués par l'animation (fx.js, dice.js). */
  _sound(e) {
    switch (e.type) {
      case 'cardPlayed': case 'commissar': case 'combatCard': sfx.play('card', { gap: 0.1 }); break;
      case 'move': case 'retreat': case 'takeGround': case 'unitExited': case 'reinforcement': {
        const type = this.game.unit(e.unitId)?.type ?? e.unitType;
        sfx.play({ armor: 'engine', artillery: 'wheels' }[type] ?? 'march', { gap: 0.3 });
        if (e.type === 'unitExited' && e.medal) sfx.play('medal', { delay: 0.5 });
        break;
      }
      case 'mine': if (e.value) sfx.play(e.hits ? 'hit' : 'miss', { delay: this.view.rollDice ? 1 : 0 }); break; // à l'arrêt des dés
      case 'ice': if (e.hits) sfx.play('ice', { delay: 1 }); break;
      case 'resupply': sfx.play('heal'); break;
      case 'heal': if (e.gain) sfx.play('heal', { delay: 1 }); break;
      case 'ambush': sfx.play('whistle'); break;
      case 'obstacleRemoved': if (e.obstacle === 'barbed' || e.obstacle === 'abatis') sfx.play('snip'); break;
      case 'paradrop': sfx.play('plane'); break;
      case 'victory': { // contre l'IA ou à distance : défaite si l'autre camp gagne
        const lost = this.aiSide && e.side === this.aiSide;
        sfx.play(lost ? 'defeat' : 'victory', { delay: 1.6 });
        break;
      }
      default: break;
    }
  }

  render() {
    const g = this.game;
    const hl = [];
    const me = g.turn;

    if (g.phase === 'activate') {
      for (const id of this.chosen) { const u = g.unit(id); hl.push({ x: u.x, y: u.y, kind: 'selected' }); }
    }
    if (g.phase === 'move' || g.phase === 'combat') {
      for (const u of g.units) if (u.side === me && u.activated && g.mbMine(u)) hl.push({ x: u.x, y: u.y, kind: 'activated' });
    }
    if (this.selected && !g.unit(this.selected)) this.selected = null;
    if (this.combatSel && !g.combat?.hands[g.turn].some((c) => c.id === this.combatSel.id)) this.combatSel = null;
    if (g.phase !== 'move' || !this.selected) this.bridging = false;
    if (this.selected) {
      const u = g.unit(this.selected);
      hl.push({ x: u.x, y: u.y, kind: 'selected' });
      if (g.phase === 'combat') for (const t of g.resupplyTargets(u.id)) hl.push({ x: t.x, y: t.y, kind: 'move' });
      if (g.phase === 'combat') for (const h of g.emptyBunkers(u.id)) hl.push({ ...h, kind: 'target' });
      if (g.phase === 'move' && this.bridging) for (const h of g.bridgeSites(u.id)) hl.push({ ...h, kind: 'ground' });
      else if (g.phase === 'move') for (const m of this._moves(u.id)) hl.push({ x: m.x, y: m.y, kind: 'move' });
      if (g.phase === 'combat') for (const t of g.legalTargets(u.id)) { const e = g.unit(t.targetId); hl.push({ x: e.x, y: e.y, kind: 'target' }); }
    }
    if (g.pending?.type === 'breakthrough') {
      const u = g.unit(g.pending.unitId);
      hl.push({ x: u.x, y: u.y, kind: 'selected' });
      for (const t of g.legalTargets(u.id)) { const e = g.unit(t.targetId); hl.push({ x: e.x, y: e.y, kind: 'target' }); }
      for (const h of g.overrunMoves()) hl.push({ x: h.x, y: h.y, kind: 'move' });
    }
    if (g.phase === 'strike') {
      for (const e of g.strikeCandidates()) hl.push({ x: e.x, y: e.y, kind: this.targets.has(e.id) ? 'target' : 'activated' });
    }
    if (g.phase === 'equip') for (const u of g.units) if (g.canEquip(u)) hl.push({ x: u.x, y: u.y, kind: 'selected' });
    if (g.phase === 'medics') for (const u of g.woundedUnits()) hl.push({ x: u.x, y: u.y, kind: 'selected' });
    if (g.pending?.type === 'retreat') for (const d of g.pending.options.dests) hl.push({ x: d.x, y: d.y, kind: 'retreat' });
    if (g.pending?.type === 'takeGround') {
      if (g.pending.ground !== false) hl.push({ x: g.pending.to.x, y: g.pending.to.y, kind: 'ground' });
      for (const e of g.furiaTargets()) hl.push({ x: e.x, y: e.y, kind: 'target' });
    }
    if (g.phase !== 'move') this.calling = null;
    if (this.calling) { hl.length = 0; for (const h of g.reinforcementOptions().find((o) => o.id === this.calling)?.hexes ?? []) hl.push({ x: h.x, y: h.y, kind: 'move' }); }
    if (g.phase === 'reinforce') for (const h of g.reinforceHexes()) hl.push({ x: h.x, y: h.y, kind: 'move' });
    if (g.phase === 'setupPlace') for (const h of g.setupHexes()) hl.push({ x: h.x, y: h.y, kind: 'move' });
    this._combatHighlights(hl);
    this._specialHighlights(hl);
    this._airHighlights(hl);
    this._overlordHighlights(hl);
    if (this.aiBusy()) { // montre où l'IA vient d'agir
      for (const f of this.focus ?? []) {
        const u = f.id ? g.unit(f.id) : f;
        if (u && Number.isFinite(u.x) && Number.isFinite(u.y)) hl.push({ x: u.x, y: u.y, kind: f.kind });
      }
    }
    if (this.inspecting) { // consultation : seul l'hexagone touché est mis en évidence
      hl.length = 0;
      if (this.inspected) hl.push({ ...this.inspected, kind: 'selected' });
    }
    this.view.setHighlights(hl);
    this._followBoard();
    this.ui.update(this.describe());
  }

  /** Texte des ordres de la carte jouée (phase d'activation). */
  orderText() {
    const g = this.game, o = g.orders, r = g.rule ?? {};
    const ov = this._overlordOrder();
    if (ov) return ov;
    if (r.byType) {
      const parts = [];
      if (r.byType.infantry) parts.push(`${r.byType.infantry} infanterie`);
      if (r.byType.armor) parts.push(`${r.byType.armor} blindés`);
      if (r.byType.artillery) parts.push(`${r.byType.artillery} artillerie`);
      if (r.star) parts.push(`${r.star} unité(s) au choix (étoiles)`);
      return parts.length ? parts.join(' + ') : 'aucune unité (les dés ne donnent rien)';
    }
    const qty = (n) => (n >= 99 ? 'toutes les' : String(n));
    const kind = r.filter ? TYPE_PLURAL[r.filter] : 'unités';
    const parts = ['left', 'center', 'right', 'any'].filter((k) => o[k] > 0)
      .map((k) => (k === 'any' ? `${qty(o[k])} ${kind}` : `${qty(o[k])} ${r.filter ? kind : 'unité(s)'} ${SECTION_FR[k] === 'centre' ? 'au centre' : `sur le ${SECTION_FR[k]}`}`));
    let t = parts.join(' + ');
    if (o.bonus > 0 && r.bonusSecs) t += ` + 1 unité de plus ${g.playedCard?.kind === 'section' && g.units.some((u) => u.side === g.turn && u.badge === 'car') ? '(voiture de commandement)' : '(Gung-Ho !)'} ${r.bonusSecs.length > 1 ? 'dans l\'une de ces sections' : 'dans cette section'}`;
    if (r.moves > 0) t += ` ; ensuite, ${r.moves} autre${r.moves > 1 ? 's' : ''} unité${r.moves > 1 ? 's' : ''} n'importe où pourr${r.moves > 1 ? 'ont' : 'a'} se déplacer sans combattre`;
    if (r.chosenSection) t += ` — section : ${SECTION_FR[r.chosenSection]}`;
    if (r.fellBack) t += ' (aucune unité de ce type : 1 autre unité)';
    return t;
  }

  /** Décrit l'état pour l'interface : texte de consigne, boutons, main de cartes. */
  describe() {
    const d = this._describe();
    this._airNotes(d);
    this._boardNotes(d);
    return d;
  }
  _describe() {
    const g = this.game;
    const acting = this.actingSide();
    const d = {
      aiThinking: false,
      turnText: ['commissar', 'equip', 'setupPlace'].includes(g.phase) ? `Avant la bataille — ${this.camp[acting]}` : `Tour ${g.turnCount} — ${this.camp[g.turn]}`, side: acting,
      medals: { allies: g.medalCount('allies'), axis: g.medalCount('axis') }, medalsToWin: g.medalsNeeded('allies') === g.medalsNeeded('axis') ? g.medalsNeeded('axis') : `${g.medalsNeeded('allies')} – ${g.medalsNeeded('axis')}`, camp: this.camp,
      night: g.scenario.rules?.night ? g.special?.visibility ?? 6 : null,
      phase: g.phase, covered: this.covered, hand: [], buttons: [], message: '', winner: g.winner, selectedCard: null,
    };
    d.turnSide = g.turn;
    if (this.covered && g.phase !== 'over') { d.message = ''; return d; }
    if (this.inspecting && g.phase !== 'over') {
      d.message = 'Règles : touchez un hexagone du plateau pour lire son terrain, ses particularités et son unité.';
      d.buttons.push({ id: 'endInspect', label: 'Revenir à la partie', primary: true });
      return d;
    }
    d.badges = this.selectedBadges();
    // main consultable (bouton 🂠) quand on n'a pas de carte à choisir
    const mySide = this.humanSide ?? acting;
    d.peekHand = this.covered ? [] : [...(g.combat?.hands[mySide] ?? []).map((c) => ({ ...c, combat: true })), ...(g.air?.hands[mySide] ?? []).map((c) => ({ ...c, combat: true, air: true })), ...(g.hands[mySide] ?? [])];
    if (this.remote && g.phase !== 'over' && this.aiBusy()) {
      if (!this.remote.idle()) {
        d.message = `Les ${this.camp[this.aiSide]} ont joué : leurs actions se rejouent…` + (this.recent.length ? `\n${this.recent.slice(-2).join('\n')}` : '');
        return d;
      }
      d.message = `À votre adversaire (${this.camp[this.aiSide]}) de jouer`
        + (g.actor() !== g.turn ? ` : il doit décider ${g.phase === 'retreat' ? 'de la retraite' : g.phase === 'ambushOffer' ? "s'il joue son Embuscade" : g.phase === 'combatOffer' ? 's\'il joue une carte Combat' : 'de sa réponse'}` : '')
        + '. Envoyez-lui le lien, puis attendez le sien.';
      d.buttons.push({ id: 'sendRemote', label: '📨 Envoyer à mon adversaire (WhatsApp)', primary: true });
      return d;
    }
    if (this.aiBusy()) {
      d.message = `L'IA (${this.camp[this.aiSide]}) joue…` + (this.recent.length ? `\n${this.recent.slice(-2).join('\n')}` : '');
      return d;
    }

    if (this._describeCombat(d) || this._describeAir(d)) return d;
    if (['play', 'activate', 'move', 'combat', 'takeGround'].includes(g.phase) && !this.calling) this._combatButton(d);
    if (this._describeOverlord(d)) return d;
    if (this._describeSpecial(d)) return d;
    switch (g.phase) {
      case 'equip': {
        if (g.pending.choose) { // Funnies : un accessoire au choix par unité
          const id = this._equipping();
          d.message = id ? `Avant la bataille : choisissez l'accessoire des Funnies${g.pending.left.length > 1 ? ' (unité jaune)' : ''}. Pont : à poser une fois sur une rivière. Bobine : plage, marais et barbelés sans gêne. Fascines : gués et embouchures sans gêne. Soc : enlève les mines. Pétard : détruit les bunkers.`
            : `Avant la bataille : touchez une de vos ${g.pending.left.length} unités de Funnies (cerclées) pour choisir son accessoire.`;
          if (id) for (const b of g.pending.choose) d.buttons.push({ id: `equip:${b}`, label: { funBridge: 'Pont', funBobbin: 'Bobine', funFascine: 'Fascines', funPlough: 'Soc démineur', funPetard: 'Mortier « pétard »' }[b] ?? BADGES[b].name, primary: true });
          break;
        }
        const what = { airborneMortar: 'le mortier (tire jusqu\'à 4 hexagones)', airborneMg: 'la mitrailleuse (une étoile touche aussi l\'infanterie)', commandoAt: 'l\'arme antichar (une étoile touche aussi les blindés)', commandoMortar: 'le mortier (tire jusqu\'à 4 hexagones)', commandoMg: 'la mitrailleuse (une étoile touche aussi l\'infanterie)' }[g.pending.left[0]] ?? BADGES[g.pending.left[0]].name;
        d.message = `Avant la bataille : touchez l'unité cerclée qui reçoit ${what}. Elle s'en sert quand elle ne se déplace pas.`;
        break;
      }
      case 'setupPlace': {
        const it = g.setupItem(), n = g.pending.left;
        const own = { hero: 'Touchez l\'unité d\'infanterie qui reçoit le commandant héroïque.', sandbags: `Avant la bataille : touchez une de vos unités pour lui donner des sacs de sable (${n} restant${n > 1 ? 's' : ''}).`, smoke: `Avant la bataille : touchez des hexagones voisins (bleus) à couvrir de fumée (encore ${n}).`, cargo: 'Le train est en gare : touchez l\'hexagone (bleu) où descend l\'unité transportée.' }[it.kind];
        if (own) { d.message = own; break; }
        d.message = `Avantage de campagne : touchez un hexagone libre (bleu)${it.kind === 'unit' ? ' de votre ligne de départ' : ''} pour y placer ${{ mines: 'un champ de mines', barbed: 'des barbelés', unit: `votre renfort (${BADGES[it.unit?.badge]?.name ?? TYPE_FR[it.unit?.type]})` }[it.kind]}${n > 1 ? ` (encore ${n})` : ''}.`;
        break;
      }
      case 'commissar': {
        d.hand = g.hands[g.pending.side];
        const c = d.hand.find((x) => x.id === this.cardSel);
        d.selectedCard = c?.id ?? null;
        if (c) {
          d.message = `« ${c.name} » — ${c.text}`;
          d.buttons.push(c.reaction ? { id: 'none', label: 'L\'Embuscade reste dans votre main', disabled: true }
            : { id: 'placeCommissar', label: 'Placer sous le commissaire', primary: true });
        } else d.message = 'Commissaire politique : avant la bataille, choisissez la carte que vous jouerez à votre premier tour. Elle est posée face cachée sous le jeton.';
        break;
      }
      case 'play': {
        d.hand = g.hands[g.turn];
        const c = d.hand.find((x) => x.id === this.cardSel);
        d.selectedCard = c?.id ?? null;
        const cc = g.canPlayCommissar() ? g.commissarCard() : null;
        if (cc) { // règles de commandement russe
          if (c) {
            d.message = `« ${c.name} » — ${c.text}\nCommissaire politique : carte préparée « ${cc.name} ».`;
            if (!c.reaction) d.buttons.push({ id: 'playCommissar', label: `Placer sous le commissaire et jouer « ${cc.name} »`, primary: true });
            if (g.canPlayCard(c)) d.buttons.push({ id: 'playSelected', label: 'Jouer cette carte (la carte préparée reste)' });
            if (c.reaction) d.buttons.push({ id: 'none', label: 'Se joue en réaction à l\'adversaire', disabled: true });
          } else {
            d.message = `Commissaire politique : vous devez jouer la carte préparée « ${cc.name} » — ${cc.text}\nTouchez la carte de votre main qui la remplace sous le jeton (vous la jouerez au prochain tour). Une Reconnaissance ou une Contre-attaque peut aussi être jouée directement.`;
          }
          if (!d.hand.some((x) => !x.reaction)) d.buttons.push({ id: 'playCommissarOnly', label: `Jouer « ${cc.name} »`, primary: true });
          break;
        }
        if (c) {
          d.message = `« ${c.name} » — ${c.text}`;
          if (c.effect === 'counter') {
            const src = g.lastPlayed[other(g.turn)];
            d.message += src ? `\nOrdre copié : « ${src.card.name} ».` : '\nVotre adversaire n\'a encore donné aucun ordre à copier.';
          }
          d.buttons.push(c.reaction
            ? { id: 'none', label: 'Se joue en réaction à l\'adversaire', disabled: true }
            : g.canPlayCard(c) ? { id: 'playSelected', label: 'Jouer cette carte', primary: true }
              : { id: 'none', label: 'Pas jouable maintenant', disabled: true });
          if (g.canReconAirstrike(g.turn, c)) d.buttons.push({ id: 'playAir', label: g.scenario.rules?.airRaids === g.turn ? 'Jouer en Attaque aérienne (raid aérien, dans cette section)' : g.scenario.rules?.blitz ? 'Jouer en Attaque aérienne (règles de Blitz : 1 dé par hexagone, dans cette section)' : 'Jouer en Attaque aérienne (colline tenue)' });
          if (g.canReconBarrage(g.turn, c)) d.buttons.push({ id: 'playBarrage', label: 'Jouer en Tir de barrage (soutien d\'artillerie hors-carte)' });
          this._bridgeButtons(d, c);
        } else { d.message = 'Touchez une carte de Commandement pour la lire, puis « Jouer cette carte ».' + this._specialStatus(); this._dropButton(d); }
        if (!g.canPlayAny()) {
          d.message = 'Aucune de vos cartes ne peut être jouée maintenant (Embuscade, ou Contre-attaque sans ordre à copier) : passez votre tour.';
          d.buttons.push({ id: 'passTurn', label: 'Passer le tour', primary: true });
        }
        break;
      }
      case 'drawChoice':
        d.hand = g.pending.cards;
        { const c = d.hand.find((x) => x.id === this.cardSel);
          d.selectedCard = c?.id ?? null;
          if (c) {
            d.message = `« ${c.name} » — ${c.text}`;
            d.buttons.push({ id: 'keepSelected', label: 'Garder cette carte', primary: true });
          } else d.message = 'Reconnaissance : touchez chaque carte pour la lire, puis « Garder cette carte » (l\'autre est défaussée).';
        }
        break;
      case 'sectionChoice':
        d.message = 'Assaut d\'infanterie : choisissez la section (vue depuis votre camp).';
        d.buttons.push({ id: 'secLeft', label: 'Flanc gauche' }, { id: 'secCenter', label: 'Centre' }, { id: 'secRight', label: 'Flanc droit' });
        break;
      case 'ambushOffer': {
        const p = g.pending;
        d.message = `Embuscade possible : ${this.label(p.attackerId)} attaque ${this.label(p.targetId)} au corps à corps. Jouer votre carte Embuscade (vous lancez vos dés en premier) ?`;
        d.buttons.push({ id: 'ambushYes', label: 'Jouer Embuscade', primary: true }, { id: 'ambushNo', label: 'Non' });
        break;
      }
      case 'strike': {
        const air = g.pending.kind === 'airstrike';
        d.message = air
          ? `Attaque aérienne : touchez 1 à 4 unités ennemies adjacentes entre elles (${this.targets.size} choisie(s)).`
          : 'Tir de barrage : touchez 1 unité ennemie.';
        d.buttons.push({ id: 'strikeGo', label: `Lancer les dés (${this.targets.size})`, primary: true, disabled: !g.strikeValid([...this.targets]) });
        break;
      }
      case 'medics': {
        const w = g.woundedUnits();
        if (g.pending.multi && w.length) {
          const p = g.pending.pool;
          const left = ['infantry', 'armor', 'star'].filter((f) => p[f] > 0).map((f) => `${p[f]} ${FACE[f]}`).join('  ');
          d.message = `Médecins & Mécaniciens : il reste ${left}. Touchez une unité cerclée pour lui rendre 1 figurine (⭐ : unité au choix).`;
          d.buttons.push({ id: 'skipMedics', label: 'Terminer les soins' });
        } else if (g.pending.multi) {
          d.message = 'Les dés ne permettent de soigner aucune unité.';
          d.buttons.push({ id: 'skipMedics', label: 'Continuer', primary: true });
        } else if (w.length) d.message = `Médecins & Mécaniciens : touchez une de vos unités qui a subi des pertes (cerclée) — ${g.pending.diceCount} dés.`;
        else {
          d.message = 'Aucune de vos unités n\'a subi de pertes : la carte n\'a pas d\'effet.';
          d.buttons.push({ id: 'skipMedics', label: 'Continuer', primary: true });
        }
        break;
      }
      case 'activate': {
        if (this._describeArmorBreak(d)) break;
        const must = this.mustChooseUnit();
        if (!must && !this.chosen.size) { // aucune unité activable avec cette carte : on laisse continuer
          d.message = `${this._overlordWho()}« ${g.playedCard.name} » : aucune unité ne peut recevoir d'ordre avec cette carte.`;
          d.buttons.push({ id: 'validate', label: 'Continuer sans activer d\'unité', primary: true });
          break;
        }
        d.message = `${this._overlordWho()}« ${g.playedCard.name} » : ${this.orderText()}. Touchez les unités à activer (${this.chosen.size} choisie(s)).`;
        d.buttons.push({ id: 'validate', label: must ? 'Choisissez au moins une unité' : `Valider l'activation (${this.chosen.size})`, primary: true, disabled: must });
        d.buttons.push({ id: 'selectAll', label: 'Tout sélectionner' });
        break;
      }
      case 'move':
        d.message = this.selected
          ? `${this.label(this.selected)} : touchez un hexagone bleu pour la déplacer.`
          : 'Déplacement : touchez une unité activée (cerclée de blanc), puis sa destination.';
        if (g.rule?.moves > 0 && !this.selected && !this.calling) {
          const n = g.rule.moves;
          d.message += ` La carte permet aussi de déplacer ${n} autre${n > 1 ? 's' : ''} unité${n > 1 ? 's' : ''} de votre choix (sans combattre).`;
        }
        if (g.reinf) {
          const n = g.reinf.flags, opts = g.reinforcementOptions();
          if (this.calling) {
            d.message = `${opts.find((o) => o.id === this.calling)?.name ?? 'Renfort'} : touchez l'hexagone d'arrivée (en bleu).`;
            d.buttons.push({ id: 'cancelCall', label: 'Annuler', primary: true });
            break;
          }
          if (n > 0 && !this.selected) d.message += ` Renforts : ${n} drapeau${n > 1 ? 'x' : ''}, donc ${n} unité${n > 1 ? 's' : ''} non activée${n > 1 ? 's' : ''} au choix peu${n > 1 ? 'ven' : ''}t aussi se déplacer (sans combattre).`;
          if (opts.length) d.buttons.push({ id: 'reinforcements', label: `Appeler des renforts (${opts.length} choix)`, primary: true });
        }
        if (this.selected && g.bridgeSites(this.selected).length) {
          if (this.bridging) d.message = 'Pont : touchez l\'hexagone de rivière (vert) où le poser. L\'unité ne combattra pas ce tour-ci.';
          d.buttons.push({ id: 'layBridge', label: this.bridging ? 'Ne pas poser le pont' : 'Poser le pont', primary: !this.bridging });
        }
        if (this.selected && g.canExit(g.unit(this.selected))) { const pays = g.exitScores(g.unit(this.selected)); d.buttons.push({ id: 'exitBoard', label: g.isCraft(g.unit(this.selected)) ? 'Évacuer les soldats à bord (médaille)' : `Quitter le plateau par ce bord (${pays ? 'médaille' : 'sans médaille'})`, primary: pays }); }
        this._specialButtons(d);
        if (this.moveUndo.length) d.buttons.push({ id: 'undoMove', label: 'Annuler le dernier déplacement' });
        d.buttons.push({ id: 'endMove', label: 'Fin des déplacements → Combat', primary: true });
        break;
      case 'combat': {
        const pend = g.pending;
        if (pend?.type === 'breakthrough') {
          d.message = pend.heart ? 'Au cœur du combat : attaquez une nouvelle fois (cible rouge) ou renoncez.' : pend.extraMove
            ? 'Percée de blindés (désert) : vous pouvez d\'abord avancer d\'un hexagone de plus (hexagone bleu), puis attaquer à nouveau (cible rouge) — ou renoncer.'
            : g.unit(pend.unitId)?.type === 'infantry' ? 'Infanterie soutenue : combattez une seconde fois au contact (cible rouge) ou renoncez.'
            : 'Percée de blindés : attaquez à nouveau (cible rouge) ou renoncez.';
          d.buttons.push({ id: 'noBreak', label: g.unit(pend.unitId)?.type === 'infantry' ? 'Renoncer au second combat' : 'Renoncer à la percée' });
        } else if (this.selected) {
          const ts = g.legalTargets(this.selected);
          const u = g.unit(this.selected);
          d.message = ts.length
            ? `${this.label(u.id)} : touchez une cible rouge — ${ts.map((t) => `${this.label(t.targetId)} (${t.dice} dé${t.dice > 1 ? 's' : ''})`).join(' ; ')}.`
            : `${this.label(u.id)} ne peut pas combattre (aucune cible, ou déjà déplacée / bloquée).`;
          if (g.emptyBunkers(u.id).length) d.message = `${this.label(u.id)} : ${ts.length ? 'touchez une cible rouge. Vous pouvez aussi attaquer' : 'vous pouvez attaquer'} le bunker vide voisin (en rouge) : une étoile le détruit.`;
          const rs = g.resupplyTargets(u.id);
          if (rs.length) d.message += ` Renforcement d'effectif : touchez une unité amie voisine (hexagone bleu) pour lui rendre 1 figurine ; le véhicule quitte le plateau.`;
          if (u.inBarbed && !u.fought && !u.cannotFight) d.buttons.push({ id: 'barbed', label: `Enlever ${g.hasObstacle(u.x, u.y, 'barbed') ? 'les barbelés' : 'les abattis'} (au lieu de combattre)` });
          this._specialButtons(d);
          if (g.canDemine(u.id)) d.buttons.push({ id: 'demine', label: 'Retirer les mines (au lieu de combattre)' });
          if (g.canMoveAgain(u.id)) d.buttons.push({ id: 'moveAgain', label: `Se déplacer de nouveau (jusqu'à ${u.raid || 3})`, primary: true });
        } else {
          const anyActive = g.units.some((x) => x.side === g.turn && x.activated);
          d.message = anyActive ? 'Combat : touchez une unité activée, puis sa cible.' : 'Rien d\'autre à faire : terminez le tour.';
        }
        d.buttons.push({ id: 'endTurn', label: 'Fin du tour', primary: !this.selected });
        break;
      }
      case 'takeGround':
        if (g.pending.furia) {
          d.message = 'Furia Francese : prenez le terrain (vert) et cessez le combat, OU restez sur place et attaquez une autre unité au contact (cible rouge) avec 1 dé, sans protection du terrain.';
          if (g.pending.ground !== false) d.buttons.push({ id: 'takeYes', label: 'Prendre le terrain', primary: true });
          d.buttons.push({ id: 'takeNo', label: 'Rester sur place, sans attaquer' });
        } else {
          d.message = 'Prise de terrain possible : avancer sur l\'hexagone vacant (vert) ?';
          d.buttons.push({ id: 'takeYes', label: 'Prendre le terrain', primary: true }, { id: 'takeNo', label: 'Rester sur place' });
        }
        break;
      case 'reinforce':
        d.message = `Renfort britannique (${{ infantry: 'infanterie', armor: 'blindés', artillery: 'artillerie' }[g.pending.unitType]}) : touchez un hexagone libre (bleu) de votre ligne de départ.`;
        break;
      case 'retreat': {
        const p = g.pending;
        d.message = `Retraite de ${this.label(p.targetId)} (${p.flags} drapeau${p.flags > 1 ? 'x' : ''}) : les ${this.camp[g.unit(p.targetId).side]} choisissent un hexagone orange.`
          + (p.penalty ? ` Perte(s) supplémentaire(s) : ${p.penalty}.` : '');
        break;
      }
      case 'over':
        d.message = `Victoire des ${this.camp[g.winner]} !`;
        if (this.campaignEnd) d.end = this.campaignEnd(d.message);
        if (this.remote) { // l'écran de fin couvre le plateau : il porte lui-même le bouton d'envoi
          const foe = this.camp[this.aiSide], st = this.endStatus?.();
          d.end = {
            title: g.winner === this.humanSide ? 'Victoire !' : 'Défaite',
            text: `${d.message} Médailles : ${this.camp[this.humanSide]} ${d.medals[this.humanSide]}, ${foe} ${d.medals[this.aiSide]}.`
              + (st === 'toSend' ? '\nVotre adversaire ne sait pas encore que la partie est finie : envoyez-lui le résultat.'
                : st === 'sent' ? '\nLe lien du résultat a été préparé pour votre adversaire dans WhatsApp.' : ''),
            send: st === 'toSend' ? '📨 Envoyer le résultat (WhatsApp)' : st === 'sent' ? '📨 Renvoyer le résultat' : null,
            urgent: st === 'toSend',
          };
        }
        break;
      default: break;
    }
    return d;
  }
}

installCombatUi(Controller);
installSpecialUi(Controller);
installAirUi(Controller);
installOverlordUi(Controller);
installMultiBoardUi(Controller);
