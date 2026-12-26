// Avions à l'écran : cartes Combat aérien, déploiement, tracé du vol, jetons, duel, réactions.
// Méthodes ajoutées à la classe Controller (le moteur est dans engine/air.js).

import { PLANES, PLANE_TYPES } from '../engine/data/air-deck.js';
import { planeName } from '../render/planes.js';
import { sfx } from '../audio/sound.js';

const KIND = { mg: 'mitrailleuse', bomb: 'bombe' };
const s = (n) => (n > 1 ? 's' : '');
const ammo = (p) => [p.mg ? `${p.mg} mitrailleuse` : '', p.bomb ? `${p.bomb} bombe${s(p.bomb)}` : ''].filter(Boolean).join(' + ') || 'plus de munitions';
const same = (a, b) => a.x === b.x && a.y === b.y;

const methods = {
  _planeLabel(side, type) { return `${PLANES[type].name} ${planeName(this.game.scenario, side, type)}`; },
  _airHand() { return this.game.air?.hands[this.game.turn] ?? []; },

  // ---------------------------------------------------------------- boutons
  /** Boutons de l'avion pendant son tour. Retourne true si la consigne est complète (déploiement, vol en cours). */
  _describeAir(d) {
    const g = this.game, a = g.air;
    if (!a) return false;
    if (g.phase === 'airOffer') return this._describeAirOffer(d);
    if (!['play', 'activate', 'move', 'combat'].includes(g.phase) || this.calling) return false;
    const p = a.planes[g.turn], t = a.act;
    if (this.airSel) {
      d.message = `Déployer : ${this._planeLabel(g.turn, this.airSel.type)}. Touchez l'hexagone (bleu) où l'avion entre sur le plateau : c'est le premier des 4 hexagones de son vol, qui se tracera après l'activation.`;
      d.buttons.push({ id: 'airSelCancel', label: 'Annuler', primary: true });
      return true;
    }
    if (this.flight) { this._describeFlight(d); return true; }
    if (this._airHand().length) d.buttons.push({ id: 'airCards', label: `✈ Cartes aériennes (${this._airHand().length})` });
    if (g.phase === 'play' && p) {
      d.airNote = `✈ Votre avion : ${this._planeLabel(g.turn, p.type)}${p.landed ? ', au sol' : ''} (${ammo(p)}).`;
      d.buttons.push({ id: 'airWithdraw', label: 'Replier l\'avion' });
    }
    if (g.phase === 'activate') {
      if (g.airDeployTypes().length && g.airDeployHexes().length) d.buttons.push({ id: 'airDeploy', label: '✈ Déployer un avion (1 ordre + 1 carte)' });
      if (g.canAirActivate()) d.buttons.push({ id: 'airActivate', label: '✈ Activer mon avion (1 ordre)' });
      if (g.canAirCancel()) d.buttons.push({ id: 'airCancel', label: t.entering ? 'Annuler le déploiement' : 'Ne plus activer l\'avion' });
      if (t) d.airNote = `✈ ${this._planeLabel(g.turn, p.type)} : ${t.entering ? 'déployé' : 'activé'}${t.card ? `, avec « ${t.card.name} »` : ''}. Son vol se trace pendant les déplacements.`;
    }
    if (g.phase === 'move') {
      if (g.canAirMove()) d.buttons.push({ id: 'airFly', label: t.entering ? '✈ Tracer le vol de l\'avion' : '✈ Déplacer l\'avion', primary: true });
      if (g.canAirMoveOrder()) d.buttons.push({ id: 'airMoveOrder', label: '✈ Déplacer l\'avion sans combattre (ordre de déplacement)' });
    }
    if (g.phase === 'combat') {
      const n = a.tokens.reduce((q, k) => q + k.n, 0) + (a.bombing ? 1 : 0);
      if (g.canAirAttack()) d.buttons.push({ id: 'airAttack', label: `✈ Attaque de l'avion (${n} jeton${s(n)})`, primary: true });
      if (g.canAirDuel()) {
        d.buttons.push({ id: 'airDuel', label: `✈ Duel aérien (${PLANES[p.type].duel + (g.airEffect()?.ace ?? 0)} dés)`, primary: true });
        const ace = !a.played[g.turn] && p.type === 'fighter' && this._airHand().find((c) => c.when === 'duel');
        if (ace) d.buttons.push({ id: `airAce:${ace.id}`, label: `✈ Duel avec « ${ace.name} » (${PLANES[p.type].duel + ace.ace} dés, l'étoile touche)` });
      }
    }
    return false;
  },
  /** Complète la consigne habituelle : rappel de l'avion, tir possible sur l'avion ennemi. */
  _airNotes(d) {
    const g = this.game;
    if (!g.air || this.aiBusy() || this.covered) return;
    if (d.airNote) d.message += `\n${d.airNote}`;
    const id = this.selected ?? (g.pending?.type === 'breakthrough' ? g.pending.unitId : null), t = id && g.phase === 'combat' && g.planeTarget(id);
    if (t) d.message = `${g.legalTargets(id).length ? `${d.message} Ou l'avion ennemi` : `${this.label(id)} : touchez l'avion ennemi`} (${t.dice} dés ; ${t.landed ? 'au sol, une grenade ou un drapeau le détruit' : 'chaque grenade est relancée : grenade = abattu, drapeau = il s\'en va'}).`;
  },
  _describeAirOffer(d) {
    const g = this.game, p = g.pending, c = p.ctx;
    const foe = this._planeLabel(g.turn, g.air.planes[g.turn].type);
    d.message = p.trigger === 'oppToken' ? `L'avion ennemi (${foe}) attaque ${this.label(c.unitId)}. Tirer sur lui tout de suite ?` : `L'avion ennemi (${foe}) engage le vôtre en duel. Tirer en premier ?`;
    d.tall = true;
    const cards = [...new Map(p.cards.map((id) => g._airCard(p.side, id)).map((k) => [k.name, k])).values()];
    for (const k of cards) { d.message += `\n« ${k.name} » — ${k.text}`; d.buttons.push({ id: `airPlayCard:${k.id}`, label: `Jouer « ${k.name} »`, primary: true }); }
    if (p.ambush) { d.message += '\n« Embuscade » — votre unité combat l\'avion en premier.'; d.buttons.push({ id: 'airPlayCard:ambush', label: 'Jouer « Embuscade »', primary: !cards.length }); }
    d.buttons.push({ id: 'airPlayCard:', label: 'Ne rien jouer' });
    return true;
  },

  _actAir(name) {
    const g = this.game;
    if (!g.air || !name.startsWith('air')) return false;
    const run = (f) => { try { f(); } catch (err) { this.ui.toast(err.message); } this.after(); return true; };
    const trim = () => { if (!g.canActivate([...this.chosen])) { this.chosen = new Set(); this.ui.toast('Choisissez de nouveau vos unités : l\'avion a pris un ordre'); } };
    if (name === 'airCards') { this._openAirCards(); return true; }
    if (name === 'airWithdraw') return run(() => g.airWithdraw());
    if (name === 'airDeploy') { this._chooseAirDeploy(); return true; }
    if (name === 'airSelCancel') { this.airSel = null; this.render(); return true; }
    if (name === 'airActivate') return run(() => { g.airActivate(); trim(); });
    if (name === 'airCancel') return run(() => g.airCancel());
    if (name === 'airMoveOrder') return run(() => { this.moveUndo = []; g.airMoveOrder(); this._startFlight(); });
    if (name === 'airFly') { this._startFlight(); this.render(); return true; }
    if (name === 'airAttack') return run(() => { this.selected = null; g.airAttack(); });
    if (name === 'airDuel') return run(() => g.airDuel());
    if (name.startsWith('airAce:')) return run(() => g.airDuel({ card: name.slice(7) }));
    if (name.startsWith('airPlayCard:')) return run(() => g.airRespond(name.slice(12) || null));
    const f = this.flight;
    if (!f) return false;
    if (name === 'airBack') { f.path.pop(); this._flightTokens(); } else if (name === 'airLater') this.flight = null;
    else if (name === 'airBombing') f.bombing = !f.bombing; else if (name === 'airLand') { f.land = !f.land; if (f.land) f.bombing = false; }
    else if (name === 'airTokens') { this._openTokens(); return true; }
    else if (name === 'airEffect') { g.airCardEffect(!!g.air.act.off); this._flightTokens(); }
    else if (name === 'airGo') return run(() => {
      const snap = g.serialize(), mark = this.log?.length;
      g.airMove(f.path, { tokens: f.tokens, bombing: f.bombing, land: f.land });
      this.flight = null; this.selected = null; this.moveUndo.push({ snap, mark });
    });
    this.render();
    return true;
  },

  // ---------------------------------------------------------------- cartes et déploiement
  _openAirCards() {
    const g = this.game, when = { ground: 'Se joue quand une de vos unités attaque un avion.', duel: 'Se joue au moment du duel.', oppToken: 'Vous sera proposée en réaction, pendant le tour adverse.', oppDuel: 'Vous sera proposée en réaction, pendant le tour adverse.' };
    this.ui.openList({
      title: 'Cartes Combat aérien', intro: 'Une seule carte par tour. Elle sert à déployer un avion (elle est défaussée, avec une carte Section) ou pour son effet.',
      items: this._airHand().map((c) => { const ok = g.canAirPlay(c); return { id: c.id, label: `${c.name}${c.types ? ` (${c.types.length === 3 ? 'tous les avions' : PLANES[c.types[0]].name.toLowerCase()})` : ' (unité au sol)'}`, note: c.text + (ok ? '' : ` — ${when[c.when] ?? 'Pas jouable maintenant.'}`), disabled: !ok }; }),
      onPick: (id) => { try { g.airPlay(id); if (g.phase === 'activate' && !g.canActivate([...this.chosen])) this.chosen = new Set(); } catch (err) { this.ui.toast(err.message); } this.flight = null; this.after(); },
    });
  },
  _chooseAirDeploy() {
    const g = this.game, types = g.airDeployTypes();
    this.ui.openList({
      title: 'Déployer un avion', intro: 'L\'avion utilise un ordre de votre carte Section et vous défaussez une carte Combat aérien.',
      items: PLANE_TYPES.map((t) => ({ id: t, label: this._planeLabel(g.turn, t), disabled: !types.includes(t), note: types.includes(t) ? `${ammo(PLANES[t])} ; ${PLANES[t].duel} dé${s(PLANES[t].duel)} en duel` : 'déjà abattu' })),
      onPick: (type) => this.ui.openList({
        title: 'Carte à défausser', intro: `Si la carte correspond au ${PLANES[type].name.toLowerCase()}, son effet peut remplacer l'attaque standard de ce tour. Sinon il est perdu.`,
        items: this._airHand().map((c) => { const ok = c.types?.includes(type) && ['plane', 'duel'].includes(c.when); return { id: c.id, label: `${ok ? '✔ ' : ''}${c.name}`, note: ok ? c.text : `Sans effet pour cet avion. (${c.text})` }; }),
        onPick: (card) => { this.airSel = { type, card }; this.selected = null; this.render(); },
      }),
    });
  },
  _tapAir(hit) {
    const g = this.game, at = hit.unitId ? g.unit(hit.unitId) : hit;
    if (!g.air || !at) return false;
    if (this.airSel) {
      if (!g.airDeployHexes().some((h) => same(h, at))) { this.ui.toast('Touchez un hexagone bleu'); return true; }
      const { type, card } = this.airSel; this.airSel = null;
      try { g.airDeploy(type, card, at.x, at.y); if (!g.canActivate([...this.chosen])) { this.chosen = new Set(); this.ui.toast('Choisissez de nouveau vos unités : l\'avion a pris un ordre'); } } catch (err) { this.ui.toast(err.message); }
      this.after(); return true;
    }
    if (this.flight) { this._tapFlight(at); return true; }
    const mine = g.air.planes[g.turn];
    if (g.phase === 'move' && hit.plane && mine && same(mine, at) && g.canAirMove()) { this._startFlight(); this.render(); return true; }
    if (g.phase === 'combat') {
      const foe = g.planeAt(at.x, at.y), id = this.selected ?? (g.pending?.type === 'breakthrough' ? g.pending.unitId : null);
      if (foe && foe.side !== g.turn && id && g.planeTarget(id) && !(hit.unitId && !hit.plane)) { this._shootAtPlane(id); return true; }
    }
    return false;
  },
  _shootAtPlane(id) {
    const g = this.game, c = !g.air.played[g.turn] && this._airHand().find((k) => k.when === 'ground');
    const go = (card) => { this.selected = null; try { g.attackPlane(id, card ? { card } : {}); } catch (err) { this.ui.toast(err.message); } this.after(); };
    if (!c) return go(null);
    const n = g.planeTarget(id).dice;
    this.ui.openList({ title: 'Tirer sur l\'avion', intro: c.text, items: [{ id: c.id, label: `Avec « ${c.name} »`, note: `${n + c.flak} dés` }, { id: '', label: 'Sans carte', note: `${n} dés` }], onPick: go });
  },

  // ---------------------------------------------------------------- tracé du vol
  _startFlight() {
    const g = this.game;
    this.selected = null; this.flight = { path: [], tokens: [], bombing: false, land: false };
    if (g.air.act.entering) { this.flight.path.push({ x: g.air.planes[g.turn].x, y: g.air.planes[g.turn].y }); this._flightTokens(); }
  },
  _flightTokens() {
    const g = this.game, f = this.flight, end = f.path.at(-1);
    f.tokens = g.airDefaultTokens(f.path);
    f.land = !!end && g.airEnd(end) === 'land'; f.bombing = false;
  },
  _tapFlight(at) {
    const g = this.game, f = this.flight, i = f.path.findIndex((h) => same(h, at)), first = g.air.act.entering ? 1 : 0;
    if (i >= 0) f.path.length = Math.max(first, i === f.path.length - 1 ? i : i + 1); // toucher le dernier hexagone l'enlève ; un autre : on y revient
    else if (g.airSteps(f.path).some((h) => same(h, at))) f.path.push({ x: at.x, y: at.y });
    else { this.ui.toast(f.path.length >= g.airRange() ? `Vol complet : ${g.airRange()} hexagones` : 'Touchez un hexagone bleu, voisin du dernier'); return; }
    sfx.play('click');
    this._flightTokens(); this.render();
  },
  _describeFlight(d) {
    const g = this.game, f = this.flight, p = g.air.planes[g.turn], c = g.airEffect(), end = f.path.at(-1), no = g.airCheck(f.path, f);
    const n = f.tokens.reduce((q, k) => q + k.n, 0) + (f.bombing ? 1 : 0);
    d.message = `✈ ${this._planeLabel(g.turn, p.type)} (${ammo(p)}) : touchez les hexagones survolés un par un (${f.path.length} sur ${g.airRange()}).`
      + (c ? `\n« ${c.name} » — ${c.text}` : '') + (f.path.length && no ? `\n${no}.` : n ? `\n${n} jeton${s(n)} posé${s(n)} (hexagones rouges).` : '');
    d.tall = !!c;
    d.buttons.push({ id: 'airGo', label: n ? `Valider le vol (${n} jeton${s(n)})` : 'Valider le vol', primary: true, disabled: !!no });
    if (this._tokenHexes().length) d.buttons.push({ id: 'airTokens', label: 'Changer les jetons' });
    if (end && p.type !== 'fighter' && g._airMayFight() && g.bombTarget(end)) d.buttons.push({ id: 'airBombing', label: f.bombing ? 'Ne pas bombarder l\'objectif' : 'Bombarder aussi l\'objectif (1 bombe ; grenade = médaille)' });
    if (end && g.airEnd(end) === 'fly' && g.friendlyAirfield(end, g.turn)) d.buttons.push({ id: 'airLand', label: f.land ? 'Rester en vol' : 'Atterrir (munitions refaites au prochain tour)' });
    if (g.air.act.card && ['plane'].includes(g.air.act.card.when) && !g.air.act.card.free) d.buttons.push({ id: 'airEffect', label: g.air.act.off ? `Utiliser « ${g.air.act.card.name} »` : 'Attaque standard, sans la carte' });
    if (f.path.length > (g.air.act.entering ? 1 : 0)) d.buttons.push({ id: 'airBack', label: '↶ Dernier hexagone' });
    d.buttons.push({ id: 'airLater', label: 'Plus tard' });
  },
  /** Rangs du vol où un jeton peut se poser. */
  _tokenHexes() {
    const g = this.game, f = this.flight, c = g.airEffect();
    if (!g._airMayFight()) return [];
    return f.path.map((h, i) => ({ i, u: g.unitAt(h.x, h.y) })).filter(({ u }) => c?.carpet || (u && u.side !== g.turn));
  },
  _openTokens() {
    const g = this.game, f = this.flight, p = g.air.planes[g.turn], c = g.airEffect() ?? {};
    const opts = [null, ...(p.bomb ? [{ kind: 'bomb', n: 1 }] : []), ...(p.mg ? [{ kind: 'mg', n: 1 }] : []), ...(c.stack ? [2, 3].map((n) => ({ kind: c.stack, n })) : [])];
    const text = (k) => (k ? `${k.n} ${KIND[k.kind]}${k.kind === 'bomb' ? s(k.n) : ''}` : 'aucun jeton');
    const at = (i) => { const k = f.tokens.find((q) => q.i === i); return k ? opts.findIndex((o) => o && o.kind === k.kind && o.n === k.n) : 0; };
    this.ui.openList({
      title: 'Jetons de munitions', intro: `Touchez une ligne pour changer son jeton. ${c.carpet ? 'Une seule bombe pour tout le vol.' : '3 hexagones au plus, qui se suivent.'} Mitrailleuse : touche sur le symbole de l'unité. Bombe : aussi sur une grenade.`,
      items: [...this._tokenHexes().map(({ i, u }) => ({ id: i, label: `${i + 1}ᵉ hexagone : ${u ? this.label(u.id) : 'vide'}`, note: text(opts[at(i)]) })), { id: 'ok', label: '✔ Terminé', note: g.airCheck(f.path, f) ?? '' }],
      onPick: (i) => {
        if (i !== 'ok') {
          const next = opts[(Math.max(0, at(i)) + 1) % opts.length];
          f.tokens = (c.carpet ? [] : f.tokens.filter((k) => k.i !== i)); if (next) f.tokens.push({ i, ...next });
          this.render(); this._openTokens(); return;
        }
        this.render();
      },
    });
  },
  _airHighlights(hl) {
    const g = this.game, a = g.air;
    if (!a) return;
    if (g.phase !== 'activate') this.airSel = null;
    if (g.phase !== 'move' || !g.canAirMove()) this.flight = null;
    if (this.aiBusy() || this.covered) return;
    if (this.airSel) { hl.length = 0; for (const h of g.airDeployHexes()) hl.push({ x: h.x, y: h.y, kind: 'move' }); return; }
    const p = a.planes[g.turn], foe = a.planes[g.turn === 'allies' ? 'axis' : 'allies'];
    if (this.flight) {
      hl.length = 0;
      const { path, tokens, bombing } = this.flight;
      path.forEach((h, i) => hl.push({ ...h, kind: tokens.some((k) => k.i === i) || (bombing && i === path.length - 1) ? 'target' : i === path.length - 1 ? 'selected' : 'activated' }));
      if (!path.length) hl.push({ x: p.x, y: p.y, kind: 'selected' });
      for (const h of g.airSteps(path)) hl.push({ ...h, kind: 'move' });
      return;
    }
    if (p && a.act && !a.act.entering && ['activate', 'move'].includes(g.phase)) hl.push({ x: p.x, y: p.y, kind: g.canAirMove() || g.phase === 'activate' ? 'selected' : 'activated' });
    if (p && a.act?.entering && g.phase === 'activate') hl.push({ x: p.x, y: p.y, kind: 'ground' });
    for (const k of a.tokens) hl.push({ x: k.x, y: k.y, kind: 'target' });
    const id = this.selected ?? (g.pending?.type === 'breakthrough' ? g.pending.unitId : null);
    if (foe && id && g.phase === 'combat' && g.planeTarget(id)) hl.push({ x: foe.x, y: foe.y, kind: 'target' });
    if (g.phase === 'airOffer') { const c = g.pending.ctx; hl.push({ x: c.x, y: c.y, kind: 'target' }); }
  },

  // ---------------------------------------------------------------- journal
  _airEvent(e, L, FACE, FACE_FR) {
    if (!e.type.startsWith('air')) return;
    const camp = this.camp[e.side], name = e.plane ? this._planeLabel(e.side, e.plane) : '';
    const say = (t) => { L(t); this.ui.toast(t, 3500); };
    switch (e.type) {
      case 'airDraw': L(`✈ ${camp} : une carte Combat aérien piochée`); break;
      case 'airCard': L(e.note === 'deploy' ? `✈ ${camp} défaussent « ${e.card.name} » pour déployer un avion` : `✈ ${camp} jouent « ${e.card.name} »`); if (!e.note && e.side === this.aiSide) this.ui.toast(`« ${e.card.name} » — ${e.card.text}`, 5000); sfx.play('card', { gap: 0.1 }); break;
      case 'airDeploy': L(`✈ ${camp} : ${name} déployé`); break;
      case 'airActivated': L(`✈ ${camp} : ${name} activé`); break;
      case 'airCancel': L('   Ordre de l\'avion annulé'); break;
      case 'airMove': L(`✈ ${name} (${camp}) survole ${e.path.length} hexagone${s(e.path.length)}`); this.view.flyPlane?.(e); sfx.play('plane', { gap: 1 }); this.focus = e.path.map((h) => ({ ...h, kind: 'activated' })); break;
      case 'airToken': L(`   Jeton ${KIND[e.kind]}${e.n > 1 ? ` ×${e.n}` : ''} posé${e.objective ? ' sur l\'objectif' : ''}`); break;
      case 'airLanded': L(`   ${name} atterrit`); break;
      case 'airRefuel': L(`✈ ${camp} : ${name} ravitaillé, munitions au complet`); break;
      case 'airSpotted': L(e.unitIds.length ? `   Repérage : ${e.unitIds.map((id) => this.label(id)).join(', ')} (+1 dé contre ${e.unitIds.length > 1 ? 'elles' : 'elle'})` : '   Repérage : aucune unité voisine'); break;
      case 'airShot': {
        const f = (q) => q.map((x) => FACE[x]).join(' ');
        const how = { miss: e.confirm ? 'touché, mais le coup n\'est pas confirmé' : 'manqué', down: 'abattu !', left: 'touché, il quitte le combat' }[e.result];
        this.ui.showDice(e.faces, e.hits, 0, FACE, FACE_FR, this.view.rollDice?.(e.faces), e.duel ? 'Duel aérien' : 'Tir sur un avion');
        this.view.firePlane?.(e);
        say(`${e.duel ? 'Duel' : this.label(e.by)} → ${name} : ${f(e.faces)}${e.confirm ? ` — confirmation : ${f(e.confirm)}` : ''} — ${how}`);
        break;
      }
      case 'airGone': {
        const t = { down: `★ ${name} abattu : médaille pour les ${this.camp[e.side === 'allies' ? 'axis' : 'allies']}`, left: `✈ ${name} (${camp}) quitte le plateau`, withdraw: `✈ ${name} (${camp}) se replie`, empty: `✈ ${name} (${camp}) n'a plus de munitions : il se replie`, left0: '' }[e.reason];
        L(t); this.view.planeGone?.(e); break;
      }
      case 'airBombing': this.ui.showDice(e.faces, e.hit ? 1 : 0, 0, FACE, FACE_FR, this.view.rollDice?.(e.faces), 'Bombardement stratégique'); say(e.hit ? `★ Objectif bombardé${e.name ? ` (${e.name})` : ''} : médaille gagnée` : 'Bombardement de l\'objectif : manqué'); break;
      case 'airRetaken': L('L\'ennemi reprend l\'objectif bombardé'); break;
      default: break;
    }
  },
};

export const installAirUi = (Controller) => { for (const [k, f] of Object.entries(methods)) Object.defineProperty(Controller.prototype, k, { value: f, writable: true, configurable: true }); };
