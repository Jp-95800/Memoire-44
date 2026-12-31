// Interface (DOM) : barre d'état, consigne, boutons, main de cartes, journal, dés, relais.

import { WEATHER_CHOICES, weatherPref } from '../render/weather.js';
import { sfx, soundPref, SOUND_CHOICES } from '../audio/sound.js';
import { objectiveText } from './rules-text.js';
import { BADGES } from '../engine/data/badges.js';

const $ = (id) => document.getElementById(id);

export class Hud {
  constructor() {
    this.ctl = null;
    this._toastTimer = null;
    $('log-toggle').onclick = () => $('log').classList.toggle('open');
    $('reset-cam').onclick = () => this.view?.controls.reset();
    $('quality').onclick = () => this.openSettings();
    $('settings-close').onclick = () => this.closeSettings();
    $('settings').addEventListener('click', (e) => { if (e.target.id === 'settings') this.closeSettings(); });
    $('q-high').onclick = () => this.setQuality('high');
    $('q-low').onclick = () => this.setQuality('low');
    for (const k of ['slow', 'normal', 'fast']) $('ai-' + k).onclick = () => this.setAiSpeed(k);
    for (const k of WEATHER_CHOICES) { const b = $('w-' + k); if (b) b.onclick = () => this.setWeather(k); }
    for (const k of SOUND_CHOICES) $('s-' + k).onclick = () => this.setSound(k);
    $('update').onclick = () => this.updateApp();
    $('to-menu').onclick = () => { if (this.confirmLoss()) location.href = location.pathname; };
    $('hex-rules').onclick = () => { this.closeSettings(); this.ctl?.startInspect(); };
    $('brief-toggle').onclick = () => this.openBrief();
    // les cartes ne s'affichent que quand il faut en choisir une ; ce bouton permet de les consulter à tout moment
    this.peek = false;
    $('hand-toggle').onclick = () => { this.peek = !this.peek; if (this._last) this.update(this._last); };
    $('brief-close').onclick = () => $('brief').classList.remove('show');
    $('brief').addEventListener('click', (e) => { if (e.target.id === 'brief') $('brief').classList.remove('show'); });
  }

  /** Attaque de nuit : jauge de visibilité, de 1 à 6 (6 : il fait jour). `n` = null si le scénario se joue de jour. */
  _nightGauge(n) {
    const el = $('night');
    el.hidden = n == null;
    if (el.hidden || el.dataset.n === String(n)) return;
    el.dataset.n = n;
    el.title = n >= 6 ? 'Il fait jour : combats normaux' : `Nuit : on voit à ${n} hexagone${n > 1 ? 's' : ''}`;
    el.setAttribute('aria-label', el.title);
    el.textContent = '';
    el.append(n >= 6 ? '☀' : '🌙');
    for (let i = 1; i <= 6; i++) { const b = document.createElement('b'); b.textContent = i; if (i <= n) b.className = 'on'; el.append(b); }
  }

  /** Briefing du scénario en cours : conditions de victoire, objectifs à médaille (et qui les tient), consignes. */
  openBrief() {
    const g = this.ctl?.game;
    if (!g) return;
    const sc = g.scenario;
    const CAMP = this.ctl.camp ?? { allies: 'Alliés', axis: 'Allemands' };
    const body = $('brief-body');
    body.textContent = '';
    $('brief-title').textContent = sc.name ?? 'Briefing';
    const add = (tag, text, cls) => { const el = document.createElement(tag); el.textContent = text; if (cls) el.className = cls; body.append(el); return el; };
    add('p', `Victoire : ${sc.victory ?? `${g.medalsToWin} médailles`}.`);
    if (g.objectives.length) {
      add('h3', 'Objectifs à médaille (contour doré sur le plateau)');
      const ul = add('ul', '');
      for (const o of g.objectives) {
        const held = g.objectivesHeld(o.side).includes(o);
        const li = document.createElement('li');
        li.textContent = objectiveText(o, CAMP);
        if (held) { const s = document.createElement('span'); s.className = 'held'; s.textContent = ' — tenu'; li.append(s); }
        ul.append(li);
      }
      if (g.villages) add('p', `Villages contrôlés (drapeaux sur le plateau) : ${CAMP.allies} ${g.villageCount('allies')}, ${CAMP.axis} ${g.villageCount('axis')}.`);
    }
    for (const side of ['allies', 'axis']) {
      const lines = sc.briefing?.[side] ?? [];
      if (!lines.length) continue;
      add('h3', `Briefing — ${CAMP[side]}`);
      const ul = add('ul', '');
      for (const l of lines) { const li = document.createElement('li'); li.textContent = l; ul.append(li); }
    }
    $('brief').classList.add('show');
  }

  /** Fiche de règles (écusson ou hexagone) : { title, sections: [{ title, unit?, lines }] }. */
  openSheet({ title, sections }) {
    const body = $('brief-body');
    body.textContent = '';
    $('brief-title').textContent = title;
    for (const sec of sections) {
      const h = document.createElement('h3');
      if (sec.unit?.badge) h.append(this._badgeImg(sec.unit));
      h.append(sec.title);
      const ul = document.createElement('ul');
      for (const l of sec.lines) { const li = document.createElement('li'); li.textContent = l; ul.append(li); }
      body.append(h, ul);
    }
    $('brief').classList.add('show');
    $('brief').firstElementChild.scrollTop = 0;
  }

  /** Liste de choix (renforts) : { title, intro, items: [{ id, label, note, unit }], onPick }. */
  openList({ title, intro, items, onPick }) {
    const body = $('brief-body');
    body.textContent = '';
    $('brief-title').textContent = title;
    const p = document.createElement('p'); p.textContent = intro; body.append(p);
    for (const it of items) {
      const b = document.createElement('button');
      b.className = (it.note?.length ?? 0) > 30 ? 'choice long' : 'choice'; // longue explication : sous le nom
      if (it.unit?.badge) b.append(this._badgeImg(it.unit));
      const name = document.createElement('span'), note = document.createElement('small');
      name.textContent = it.label; note.textContent = it.note ?? '';
      b.append(name, note);
      b.disabled = !!it.disabled;
      b.onclick = () => { $('brief').classList.remove('show'); onPick(it.id); };
      body.append(b);
    }
    $('brief').classList.add('show');
    $('brief').firstElementChild.scrollTop = 0;
  }

  _badgeImg(unit) {
    const img = document.createElement('img');
    img.className = 'badge-img';
    img.alt = '';
    img.src = this.view.badgeIcon(unit);
    return img;
  }

  /** Écussons des unités sélectionnées, en haut à gauche sous la barre : toucher = règles de l'unité. */
  _showBadges(list) {
    const box = $('badges');
    box.textContent = '';
    box.hidden = !list.length;
    for (const unit of list) {
      const b = document.createElement('button');
      b.className = 'panel';
      b.title = b.ariaLabel = `Règles : ${BADGES[unit.badge].name}`;
      b.append(this._badgeImg(unit));
      b.onclick = () => this.ctl.openBadge(unit.id);
      box.append(b);
    }
    if (list.length) box.style.top = `${$('top').getBoundingClientRect().bottom + 8}px`; // la barre change de hauteur avec la consigne
  }

  // ------------------------------------------------------------------ paramètres
  async openSettings() {
    const q = this.currentQuality();
    $('to-menu').hidden = !this.view;
    $('hex-rules-section').hidden = !this.view;
    $('q-high').classList.toggle('on', q === 'high');
    $('q-low').classList.toggle('on', q === 'low');
    this.setAiSpeed(this.currentAiSpeed(), false);
    this.setWeather(weatherPref(), false);
    this.setSound(soundPref(), false);
    $('update-status').textContent = '';
    $('settings').classList.add('show');
    const v = await this.swRequest('version');
    $('app-version').textContent = `Version : ${self.APP_VERSION ?? '?'}` + (v ? ` (cache ${v.version})` : ' — hors application installée');
  }

  /** Qualité en vigueur : celle de la partie, sinon celle enregistrée, sinon celle par défaut de l'appareil. */
  currentQuality() {
    if (this.view) return this.view.quality;
    try { return localStorage.getItem('m44quality') ?? this.defaultQuality ?? 'high'; } catch { return this.defaultQuality ?? 'high'; }
  }

  currentAiSpeed() {
    try { return localStorage.getItem('m44aispeed') ?? 'normal'; } catch { return 'normal'; }
  }

  setAiSpeed(k, save = true) {
    if (save) { try { localStorage.setItem('m44aispeed', k); } catch { /* stockage indisponible */ } }
    for (const x of ['slow', 'normal', 'fast']) $('ai-' + x).classList.toggle('on', x === k);
  }

  /** Météo visuelle (décor seulement) : appliquée tout de suite à la partie en cours. */
  setWeather(k, save = true) {
    if (save) { try { localStorage.setItem('m44weather', k); } catch { /* stockage indisponible */ } }
    for (const x of WEATHER_CHOICES) $('w-' + x)?.classList.toggle('on', x === k);
    if (save) this.view?.setWeather(k);
  }

  /** Effets sonores : volume, avec un exemple joué tout de suite. */
  setSound(k, save = true) {
    for (const x of SOUND_CHOICES) $('s-' + x).classList.toggle('on', x === k);
    if (save) { sfx.setPref(k); sfx.play('rifle'); }
  }

  closeSettings() { $('settings').classList.remove('show'); }

  /** Une partie est-elle en cours ? (pas encore de sauvegarde : recharger la perdrait) */
  gameInProgress() {
    const g = this.ctl?.game;
    return !!g && (g.turnCount > 1 || g.phase !== 'play') && g.phase !== 'over';
  }

  /** La partie est enregistrée automatiquement : plus rien n'est perdu en quittant. */
  confirmLoss() { return true; }

  /** Recharge la page puis reprend automatiquement la partie enregistrée. */
  reloadKeepingGame() {
    this.saveNow?.();
    try { sessionStorage.setItem('m44resume', this.saveId ?? '1'); } catch { /* sans effet */ }
    location.reload();
  }

  setQuality(q) {
    if (q === this.currentQuality() || !this.confirmLoss()) return;
    try { localStorage.setItem('m44quality', q); } catch { /* stockage indisponible */ }
    if (!this.view) { // depuis le menu : pas de partie à redémarrer
      $('q-high').classList.toggle('on', q === 'high');
      $('q-low').classList.toggle('on', q === 'low');
      return;
    }
    this.reloadKeepingGame();
  }

  /** Envoie un message au service worker et attend sa réponse (null si indisponible). */
  async swRequest(msg, timeoutMs = 20000) {
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      const worker = reg?.active;
      if (!worker) return null;
      return await new Promise((resolve) => {
        const ch = new MessageChannel();
        const timer = setTimeout(() => resolve(null), timeoutMs);
        ch.port1.onmessage = (e) => { clearTimeout(timer); resolve(e.data); };
        worker.postMessage(msg, [ch.port2]);
      });
    } catch { return null; }
  }

  /**
   * Bouton « Mettre à jour l'application » :
   *  1. cherche une nouvelle version du service worker (sw.js) ;
   *  2. recharge tous les fichiers du jeu depuis le serveur (même si le numéro de version n'a pas changé) ;
   *  3. propose de redémarrer si quelque chose a changé.
   */
  async updateApp() {
    const btn = $('update'), st = $('update-status');
    if (!('serviceWorker' in navigator) || !window.isSecureContext) {
      st.textContent = 'Mise à jour indisponible ici : il faut l\'application installée ou une adresse en https.';
      return;
    }
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg?.active) { st.textContent = 'L\'application n\'est pas encore prête : rechargez la page une fois, puis réessayez.'; return; }
    btn.disabled = true;
    st.textContent = 'Recherche de mises à jour…';
    let updateErr = null;
    try {
      const before = (await this.swRequest('version'))?.version;
      try { await reg.update(); } catch (e) { updateErr = e; } // échoue sans connexion ou si l'installation échoue
      const incoming = reg.installing ?? reg.waiting;
      if (incoming && incoming.state !== 'activated') {
        await new Promise((resolve) => {
          const t = setTimeout(resolve, 15000);
          incoming.addEventListener('statechange', () => { if (incoming.state === 'activated') { clearTimeout(t); resolve(); } });
        });
      }
      st.textContent = 'Téléchargement des fichiers…';
      const res = await this.swRequest('refresh');
      if (!res) throw new Error('pas de réponse');
      if (res.failed === res.total) {
        st.textContent = 'Impossible de joindre le serveur. Vérifiez votre connexion et réessayez.' + (updateErr ? ` (${updateErr.message})` : '');
      } else if (res.changed > 0 || (before && res.version !== before)) {
        const warn = res.failed ? ` (${res.failed} fichier(s) non récupéré(s))` : '';
        st.textContent = `Mise à jour installée : ${res.changed} fichier(s) modifié(s)${warn}. Version ${res.version}.`;
        if (confirm('Mise à jour prête. Redémarrer maintenant ?' + (this.gameInProgress() ? ' (La partie en cours est enregistrée.)' : ''))) {
          this.reloadKeepingGame();
          return;
        }
        st.textContent += ' Elle s\'appliquera au prochain lancement.';
      } else {
        st.textContent = `Votre application est déjà à jour (version ${res.version}).` + (updateErr ? ` Note : la recherche de nouveau code a échoué (${updateErr.message}).` : '');
      }
    } catch (e) {
      st.textContent = `Échec de la mise à jour (${e?.message ?? e}). Vérifiez la connexion.`;
    } finally {
      btn.disabled = false;
    }
  }

  bind(ctl) { this.ctl = ctl; $('ready').onclick = () => ctl.act('ready'); }

  toast(text, ms = 2600) {
    const t = $('toast');
    t.textContent = text; t.classList.add('show');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => t.classList.remove('show'), ms);
  }

  log(text) {
    const li = document.createElement('div');
    li.textContent = text;
    const box = $('log-body');
    box.appendChild(li);
    box.scrollTop = box.scrollHeight;
  }

  /** Résultat des dés. `roll3d` = durée du roulé des dés 3D (s) : on n'écrit alors que le résultat, une fois les dés arrêtés. */
  showDice(faces, hits, flags, FACE, FACE_FR, roll3d = 0, text = null) {
    const p = $('dice');
    p.innerHTML = '';
    p.classList.remove('show');
    p.classList.toggle('r3d', !!roll3d);
    clearTimeout(this._diceShow);
    for (const f of roll3d ? [] : faces) {
      const s = document.createElement('span');
      s.className = 'die'; s.textContent = FACE[f]; s.title = FACE_FR[f];
      p.appendChild(s);
    }
    const r = document.createElement('div');
    r.className = 'dice-result';
    r.textContent = text ?? `${hits} touche(s)` + (flags ? ` · ${flags} drapeau(x)` : '');
    p.appendChild(r);
    clearTimeout(this._diceTimer);
    this._diceShow = setTimeout(() => {
      p.classList.add('show');
      this._diceTimer = setTimeout(() => p.classList.remove('show'), 3500 - roll3d * 1000);
    }, roll3d * 1000);
  }

  update(d) {
    // « Tour 3 — Alliés » : sur petit écran, seul le camp reste affiché (le numéro du tour est masqué)
    const [turnNo, camp] = d.turnText.split(' — ');
    const turnEl = $('turn');
    turnEl.textContent = '';
    const no = document.createElement('span');
    no.className = 'tn'; no.textContent = `${turnNo} — `;
    turnEl.append(no, camp ?? '');
    $('turn').dataset.side = d.turnSide ?? d.side;
    // médailles : pastille verte = Alliés, pastille bleue = Allemands
    $('score').innerHTML = `<span>🏅&nbsp;<i class="dot a"></i>${Number(d.medals.allies)} – ${Number(d.medals.axis)}<i class="dot x"></i><small>/&nbsp;${String(d.medalsToWin).replace(/[^\d –]/g, '')}</small></span>`;
    this._nightGauge(d.night);
    $('medals').title = `Médailles : ${d.camp?.allies ?? 'Alliés'} ${d.medals.allies}, ${d.camp?.axis ?? 'Allemands'} ${d.medals.axis} (objectif ${d.medalsToWin})`;

    // passage de relais
    const cover = $('cover');
    cover.classList.toggle('show', d.covered && d.phase !== 'over');
    if (d.covered) $('cover-text').textContent = `Au tour des ${d.camp?.[d.side] ?? (d.side === 'allies' ? 'Alliés' : 'Allemands')}`;

    $('message').textContent = d.message;
    $('message').style.display = d.message ? '' : 'none';
    $('message').classList.toggle('tall', !!d.tall); // texte des cartes à lire avant de répondre

    this._showBadges(d.badges ?? []);

    // boutons
    const bar = $('actions');
    bar.innerHTML = '';
    for (const b of d.buttons) {
      const el = document.createElement('button');
      el.textContent = b.label;
      if (b.primary) el.className = 'primary';
      if (b.disabled) el.disabled = true;
      el.onclick = () => this.ctl.act(b.id);
      bar.appendChild(el);
    }

    // main de cartes (visible seulement pour le joueur dont c'est le tour, jamais pendant le relais)
    const hand = $('hand');
    hand.innerHTML = '';
    this._last = d;
    const choosing = d.hand.length > 0;                       // il faut choisir une carte : la main est affichée
    const peekable = !choosing && (d.peekHand?.length ?? 0) > 0; // sinon : consultable avec le bouton 🂠
    if (choosing || !peekable) this.peek = false;
    $('hand-toggle').hidden = !peekable;
    $('hand-toggle').classList.toggle('on', this.peek);
    const cards = choosing ? d.hand : this.peek ? d.peekHand : [];
    hand.classList.toggle('peek', !choosing);
    for (const c of cards) {
      const el = document.createElement('button');
      el.className = 'card' + (c.combat ? ' combat' : '') + (c.id === d.selectedCard ? ' sel' : '');
      el.title = c.text ?? '';
      el.innerHTML = `<b>${c.air ? '✈ Aérien' : c.combat ? '⚡ Combat' : c.kind === 'tactic' ? 'Tactique' : 'Section'}</b><span></span>`;
      el.querySelector('span').textContent = c.name;
      if (c.given) { el.classList.add('given'); el.querySelector('b').textContent = `➜ ${c.given}`; }
      el.onclick = choosing ? () => this.ctl.playCard(c.id) : c.combat ? () => this.toast(c.text, 7000) : () => { this.peek = false; this.update(d); };
      hand.appendChild(el);
    }
    hand.style.display = cards.length ? 'flex' : 'none';
    document.body.classList.toggle('nohand', !cards.length);

    // victoire
    const win = $('win');
    win.classList.toggle('show', !!d.winner);
    if (d.winner) $('win-text').textContent = d.end?.title ?? `Victoire des ${d.camp?.[d.winner] ?? (d.winner === 'allies' ? 'Alliés' : 'Allemands')} !`;
    $('win-detail').textContent = d.end?.text ?? '';
    const send = $('win-send');
    send.hidden = !d.end?.send;
    send.textContent = d.end?.send ?? '';
    send.classList.toggle('primary', !!d.end?.urgent);
    send.onclick = () => this.ctl.act('sendRemote');
    $('win-menu').classList.toggle('primary', !d.end?.urgent);
  }
}
