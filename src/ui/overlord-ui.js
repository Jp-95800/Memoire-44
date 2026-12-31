// Overlord à l'écran : cartes données aux généraux par le commandant en chef, prise d'initiative.
// Méthodes ajoutées à la classe Controller (le moteur est dans engine/overlord.js).

const WHO = { left: 'général de gauche', center: 'général du centre', right: 'général de droite', chief: 'commandant en chef' };
const SHORT = { left: 'gauche', center: 'centre', right: 'droite', chief: 'commandant en chef' };
const same = (a, b) => a.id === b.id && a.to === b.to && !!a.asBarrage === !!b.asBarrage && !!a.asAirstrike === !!b.asAirstrike && (a.src ?? null) === (b.src ?? null);
const cap = (t) => t[0].toUpperCase() + t.slice(1);
const n = (k, w) => `${k >= 99 ? 'toutes les' : k} ${w}${k > 1 ? 's' : ''}`;

const methods = {
  _describeOverlord(d) {
    const g = this.game, p = g.pending;
    if (!g.ov) return false;
    if (g.phase === 'initiative') {
      d.message = `${cap(WHO[p.to])} : il n'a pas reçu de carte. Il peut prendre l'initiative et lancer un dé.\n🪖 active 1 infanterie, 🛡️ 1 blindé, ⭐ 1 unité au choix ; 💣 une unité perd une figurine, 🚩 une unité recule.`;
      d.buttons.push({ id: 'ovRoll', label: 'Lancer le dé', primary: true }, { id: 'ovNoRoll', label: 'Ne pas le lancer' });
      return true;
    }
    if (g.phase === 'initiativeHit') {
      d.message = p.face === 'grenade' ? `💣 ${cap(WHO[p.to])} : touchez l'unité (cerclée) qui perd une figurine.`
        : `🚩 ${cap(WHO[p.to])} : touchez l'unité (cerclée) qui bat en retraite d'un hexagone${g.initiativeUnits().some((u) => g._retreatOptions(u, 1).dests.length) ? '' : ' (aucune ne peut reculer : elle perd une figurine)'}.`;
      d.message += ' Elle ne combattra pas ce tour-ci.';
      return true;
    }
    if (g.phase !== 'play') return false;
    this.ovPlays = this.ovPlays.filter((w) => g.hands[g.turn].some((c) => c.id === w.id));
    const plays = this.ovPlays, max = g.ovMax();
    const name = (id) => g.hands[g.turn].find((c) => c.id === id).name;
    d.hand = g.hands[g.turn].map((c) => { const w = plays.find((q) => q.id === c.id); return w ? { ...c, given: SHORT[w.to] } : c; });
    const c = g.hands[g.turn].find((q) => q.id === this.cardSel);
    d.selectedCard = c?.id ?? null;
    if (c) {
      const given = plays.find((w) => w.id === c.id);
      d.message = `« ${c.name} » — ${c.text}`;
      if (c.kind === 'section' && !given) d.message += Object.values(c.orders).filter(Boolean).length < 3 ? '\nDans l\'une des deux sections du général, à son choix.' : '\nDans chacune des deux sections du général.';
      if (['heroic', 'medics'].includes(c.effect)) d.message += c.effect === 'heroic' ? '\nOverlord : 4 dés par général, et aucune autre carte ce tour-ci.' : '\nOverlord : toujours 4 dés.';
      if (given) d.buttons.push({ id: 'ovTake', label: `Reprendre cette carte (${SHORT[given.to]})`, primary: true });
      else if (c.reaction) d.buttons.push({ id: 'none', label: 'Se joue en réaction à l\'adversaire', disabled: true });
      else {
        const ways = g.ovWays(c);
        if (!ways.length) d.buttons.push({ id: 'none', label: c.effect === 'counter' ? 'Aucun ordre adverse à copier' : 'Pas jouable maintenant', disabled: true });
        let why = null;
        ways.forEach((w, i) => {
          const err = g.ovError([...plays, w]);
          why ??= err;
          const src = w.src !== undefined ? ` : copie « ${g.ov.last[g.turn === 'allies' ? 'axis' : 'allies'][w.src].card.name} »` : '';
          const label = w.asBarrage ? 'Tir de barrage (commandant en chef)' : w.asAirstrike ? 'Attaque aérienne (commandant en chef)' : w.to === 'chief' ? 'Jouer moi-même (commandant en chef)' : `➜ ${cap(WHO[w.to])}${src}`;
          d.buttons.push({ id: `ovGive:${i}`, label, primary: !err && !w.asBarrage && !w.asAirstrike, disabled: !!err });
        });
        if (why) d.message += `\n${why}.`;
      }
    } else if (!g.canPlayAny()) {
      d.message = 'Aucune de vos cartes ne peut être donnée maintenant. Vos généraux peuvent encore prendre l\'initiative.';
      d.buttons.push({ id: 'passTurn', label: 'Continuer sans carte', primary: true });
      return true;
    } else {
      d.message = plays.length ? `Cartes données : ${plays.map((w) => `${SHORT[w.to]} « ${name(w.id)} »`).join(' ; ')}.${plays.length < max ? ` Encore ${max - plays.length} possible${max - plays.length > 1 ? 's' : ''}.` : ''}`
        : `Commandant en chef : donnez 1 à ${max} carte${max > 1 ? 's' : ''} à vos généraux. Touchez une carte, puis choisissez qui la reçoit.` + this._specialStatus();
    }
    if (plays.length) d.buttons.push({ id: 'ovGo', label: `Donner les ordres (${plays.length} carte${plays.length > 1 ? 's' : ''})`, primary: !c });
    return true;
  },

  _actOverlord(name) {
    const g = this.game;
    if (!name.startsWith('ov')) return false;
    if (name === 'ovRoll' || name === 'ovNoRoll') g.initiative(name === 'ovRoll');
    else if (name === 'ovTake') { this.ovPlays = this.ovPlays.filter((w) => w.id !== this.cardSel); this.cardSel = null; }
    else if (name === 'ovGo') { const l = this.ovPlays; g.giveOrders(l); this.ovPlays = []; this.cardSel = null; this.chosen = new Set(); }
    else if (name.startsWith('ovGive:')) {
      const c = g.hands[g.turn].find((q) => q.id === this.cardSel), w = g.ovWays(c)[Number(name.slice(7))];
      if (w && !this.ovPlays.some((q) => same(q, w))) this.ovPlays = [...this.ovPlays, w];
      this.cardSel = null;
    }
    return true;
  },
  _tapInitiative(u) {
    if (!u || !this.game.initiativeUnits().includes(u)) { this.ui.toast('Touchez une unité cerclée'); return; }
    this.game.initiativeUnit(u.id);
    this.after();
  },

  /** Unités sous les ordres du général dont c'est le tour. */
  _overlordHighlights(hl) {
    const g = this.game;
    if (!g.ov) return;
    if (g.phase === 'initiativeHit') for (const u of g.initiativeUnits()) hl.push({ x: u.x, y: u.y, kind: 'selected' });
    if (g.phase === 'initiative') for (const u of g.ovUnits(g.pending.to)) hl.push({ x: u.x, y: u.y, kind: 'activated' });
    if (g.phase === 'activate' && !this.aiBusy()) for (const u of g.units) if (!this.chosen.has(u.id) && g.canActivate([...this.chosen, u.id])) hl.push({ x: u.x, y: u.y, kind: 'activated' });
  },

  /** Consigne de l'activation : qui donne l'ordre et dans quelle section. */
  _overlordOrder() {
    const g = this.game, r = g.rule ?? {}, w = { infantry: 'infanterie', armor: 'blindé', artillery: 'pièce d\'artillerie' }[r.filter] ?? 'unité';
    if (!g.ov || !r.general || r.byType) return null;
    const plus = g.ov.gung && g.playedCard?.kind === 'section' ? ' (+ 1 grâce à Gung-Ho !, une seule fois par tour)' : '';
    if (r.sameHalf) return `${n(r.sameHalf, w)}, dans une seule de ses deux sections${plus}`;
    if (r.perHalf) return `${n(r.perHalf, w)} dans chacune de ses deux sections${plus}`;
    return null;
  },
  _overlordWho() { const r = this.game.rule; return this.game.ov && r?.general ? `${cap(WHO[r.general])} — ` : ''; },

  _overlordEvent(e, L, FACE, FACE_FR) {
    if (e.type === 'initiative') {
      const what = { infantry: '1 infanterie peut agir', armor: '1 blindé peut agir', star: '1 unité au choix peut agir', grenade: 'une unité perd une figurine', flag: 'une unité bat en retraite' }[e.face];
      L(`Initiative du ${WHO[e.to]} : ${FACE[e.face]} ${what}`);
      this.ui.showDice([e.face], 0, 0, FACE, FACE_FR, this.view.rollDice?.([e.face]), 'Prise d\'initiative');
    }
    if (e.type === 'reconMedal') L(`★ Reconnaissance jouée : ${e.medals} médaille${e.medals > 1 ? 's' : ''} pour les ${this.camp[e.side]}`);
  },
  _overlordTo(e) { return this.game.ov && e.to ? ` (${WHO[e.to]})` : ''; },
};

export const installOverlordUi = (Controller) => { for (const [k, f] of Object.entries(methods)) Object.defineProperty(Controller.prototype, k, { value: f, writable: true, configurable: true }); };
