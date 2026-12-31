// Page de démarrage en 3 étapes :
//   1. Collection (jeu de base, extensions…) — les collections pas encore faites sont grisées
//   2. Scénario : liste de la collection ; toucher un scénario déplie ses conditions
//   3. Partie : mode (IA / 2 joueurs), camp, briefing, puis « Lancer la partie »
// Aucune partie ne démarre tant que le joueur n'a pas appuyé sur « Lancer la partie ».

import { listSaves, clearSave } from '../save.js';
import { loadRemotes, deleteRemote, endStatus } from '../remote.js';
import { COMBAT_SPECIALS } from '../engine/data/combat-decks.js';
import { airSuperiority, airAllowed } from '../engine/data/air-deck.js';
import { CAMPAIGNS, renderCampaign } from './campaign.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const other = (s) => (s === 'allies' ? 'axis' : 'allies');
const SIDE_FR = { allies: 'Alliés', axis: 'Allemands' };
/** Nom d'un camp pour ce scénario (index : « sides », sinon Alliés / Allemands). */
const campOf = (s, k) => s?.sides?.[k] ?? SIDE_FR[k];

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* stockage indisponible */ } },
};
const K = { scn: 'm44lastScenario', side: 'm44side', mode: 'm44mode', format: 'm44format' };
const SAVES_SHOWN = 3; // parties en cours affichées avant « Voir toutes les parties »
const FORMATS = [
  { id: 'classique', name: 'Classique', hint: 'Un plateau de 13 × 9 hexagones, deux joueurs.' },
  { id: 'overlord', name: 'Overlord', hint: 'Plusieurs plateaux côte à côte. Vous êtes le commandant en chef et donnez vos cartes à trois généraux. Jour J : jusqu\'à six plateaux réunis.' },
  { id: 'breakthrough', name: 'Breakthrough', hint: 'Le grand plateau en profondeur et son paquet de 80 cartes.' },
  { id: 'serie', name: 'Série', hint: 'Une campagne : plusieurs scénarios à la suite, chaque victoire compte pour la bataille suivante.' },
];

/** Fichier complet d'un scénario (conditions, briefing) : lu à la demande, mis en cache. */
const cache = new Map();
async function loadScenario(id) {
  if (cache.has(id)) return cache.get(id);
  let sc = null;
  try { sc = await (await fetch(`./scenarios/${id}.json`)).json(); } catch { /* hors ligne sans cache */ }
  cache.set(id, sc);
  return sc;
}

const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;

/**
 * Affiche le menu.
 * @param {{onPlay: Function, onResume: Function, onSettings: Function}} h
 */
export async function showMenu({ onPlay, onResume, onSettings, onRemote }) {
  const menu = $('menu');
  menu.hidden = false;
  $('menu-version').textContent = `Version ${self.APP_VERSION ?? '?'}`;
  $('menu-settings').onclick = onSettings;

  // --- parties à distance en cours (une ligne par partie) ---
  function renderRemotes() {
    const list = Object.values(loadRemotes()).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
    $('menu-remotes').hidden = !list.length;
    const box = $('menu-remotes-list');
    box.textContent = '';
    for (const r of list) {
      const row = el('div', 'remote-item');
      const when = r.updatedAt ? new Date(r.updatedAt).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '';
      const end = !r.winner ? '' : `terminée, ${r.winner === r.mySide ? 'victoire' : 'défaite'}${endStatus(r) === 'toSend' ? ' (résultat à envoyer)' : ''} — `;
      const go = el('button', 'go', r.scenarioName ?? r.scenarioId);
      go.append(el('small', null, `vous : ${SIDE_FR[r.mySide]} — ${end}${r.log?.length ?? 0} actions — ${when}`));
      go.onclick = () => { menu.hidden = true; onRemote?.(r); };
      const del = el('button', null, '🗑');
      del.title = 'Supprimer cette partie de ce téléphone';
      del.onclick = () => { if (confirm('Supprimer cette partie à distance de ce téléphone ?')) { deleteRemote(r.id); renderRemotes(); } };
      row.append(go, del);
      box.append(row);
    }
  }
  renderRemotes();

  // --- parties enregistrées sur cet appareil : reprise ou suppression (la plus récente d'abord) ---
  const resume = (save) => { menu.hidden = true; onResume(save); };
  let allSaves = false;
  function renderSaves() {
    const list = listSaves(), box = $('menu-resume-list'), shown = allSaves ? list : list.slice(0, SAVES_SHOWN);
    $('menu-resume').hidden = !list.length;
    $('menu-resume-title').textContent = list.length > 1 ? `Parties en cours (${list.length})` : 'Partie en cours';
    box.textContent = '';
    for (const s of shown) {
      const row = el('div', 'remote-item'), camp = s.campaign && CAMPAIGNS.find((c) => c.id === s.campaign.id);
      const when = new Date(s.savedAt).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
      const go = el('button', 'go', s.scenarioName ?? s.scenarioId);
      go.append(el('small', null, [`tour ${s.turnCount}`, s.medals && `médailles ${s.medals.allies} – ${s.medals.axis}`, s.aiSide ? `contre l'IA (vous : ${SIDE_FR[s.humanSide]})` : '2 joueurs'].filter(Boolean).join(' — ')));
      go.append(el('small', null, `${camp ? `campagne ${camp.name}, bataille ${s.campaign.results.length + 1} — ` : ''}${when}`));
      go.onclick = () => resume(s);
      const del = el('button', null, '🗑');
      del.title = 'Supprimer cette partie';
      del.onclick = () => { if (confirm(`Supprimer cette partie (${s.scenarioName ?? s.scenarioId}, tour ${s.turnCount}) ?`)) { clearSave(s.id); renderSaves(); } };
      row.append(go, del);
      box.append(row);
    }
    if (list.length > shown.length) {
      const more = el('button', null, `Voir toutes les parties (${list.length})`);
      more.onclick = () => { allSaves = true; renderSaves(); };
      box.append(more);
    }
  }
  renderSaves();

  // --- liste des scénarios et des collections ---
  let index;
  try {
    const res = await fetch('./scenarios/index.json');
    if (!res.ok) throw new Error(String(res.status));
    index = await res.json();
  } catch {
    $('menu-collections').textContent = 'Impossible de charger la liste des scénarios. Vérifiez votre connexion puis rechargez la page.';
    return;
  }
  const scenarios = index.scenarios ?? [];
  const collections = index.collections ?? [{ id: 'base', name: 'Scénarios' }];
  const formatOf = (s) => s.format ?? 'classique';
  let format = FORMATS.some((f) => f.id === store.get(K.format)) ? store.get(K.format) : 'classique';
  let campaign = null; // campagne en cours (format « Série »)
  const inColl = (c) => scenarios.filter((s) => (s.collection ?? 'base') === c.id && formatOf(s) === format);

  let coll = null, selected = null;
  let side = store.get(K.side) === 'axis' ? 'axis' : 'allies';
  let mode = ['ai', 'hot', 'remote'].includes(store.get(K.mode)) ? store.get(K.mode) : 'ai';
  const sideChoice = () => mode !== 'hot'; // contre l'IA ou à distance : on choisit son camp

  // --- navigation entre les étapes ---
  const go = (n) => {
    for (const i of [1, 2, 3]) $(`step${i}`).hidden = i !== n;
    for (const li of $('menu-steps').children) {
      const i = Number(li.dataset.step);
      li.classList.toggle('on', i === n);
      li.classList.toggle('done', i < n);
    }
    menu.scrollTop = 0;
  };
  for (const b of menu.querySelectorAll('.back')) b.onclick = () => go(Number(b.dataset.go));

  // ================================================================ étape 1
  const collBox = $('menu-collections');
  function renderFormat() {
    const box = $('menu-format');
    box.textContent = '';
    for (const f of FORMATS) {
      const n = f.id === 'serie' ? CAMPAIGNS.length : scenarios.filter((s) => formatOf(s) === f.id).length;
      const b = el('button', f.id === format ? 'on' : '', `${f.name} (${n})`);
      b.onclick = () => { format = f.id; store.set(K.format, f.id); renderFormat(); };
      box.append(b);
    }
    $('menu-format-hint').textContent = FORMATS.find((f) => f.id === format).hint;
    $('menu-collections-title').hidden = !scenarios.some((s) => formatOf(s) === format) && format !== 'serie';
    $('menu-collections-title').textContent = format === 'serie' ? 'Choisissez une campagne' : 'Choisissez une collection';
    renderCollections();
  }
  function openCampaign(c) {
    campaign = null;
    renderCampaign(c, scenarios, { onResume: resume, onChange: renderSaves, onPlay: (s, state) => { choose(s); campaign = state; if (mode === 'remote') mode = 'ai'; renderMode(); renderSides(); renderBrief(); renderAir(); } });
    go(2);
  }
  function renderCollections() {
  collBox.textContent = '';
  if (format === 'serie') for (const c of CAMPAIGNS) {
    const b = el('button', 'coll');
    b.append(el('b', null, c.name), el('small', null, c.tag), el('span', 'count', `${c.steps.length} batailles`));
    b.onclick = () => openCampaign(c);
    collBox.append(b);
  } else for (const c of collections) {
    const n = inColl(c).length;
    if (!n && format !== 'classique') continue;
    if (!n && scenarios.some((s) => (s.collection ?? 'base') === c.id)) continue; // collection rangée dans un autre format
    const b = el('button', 'coll');
    b.append(el('b', null, c.name));
    if (c.note) b.append(el('small', null, c.note));
    if (n) b.append(el('span', 'count', plural(n, 'scénario')));
    else {
      b.classList.add('off');
      b.disabled = true;
      b.append(el('span', 'count', c.planned ? `À venir · ${plural(c.planned, 'scénario')}` : 'À venir'));
    }
    b.onclick = () => openCollection(c);
    collBox.append(b);
  }
  }
  renderFormat();
  // raccourci : rejouer le dernier scénario
  const last = scenarios.find((s) => s.id === store.get(K.scn));
  const lastBtn = $('menu-last');
  lastBtn.hidden = !last;
  if (last) {
    lastBtn.textContent = `↻ Dernier scénario joué : ${last.name}`;
    lastBtn.onclick = () => {
      format = formatOf(last); store.set(K.format, format); renderFormat();
      openCollection(collections.find((c) => c.id === (last.collection ?? 'base')) ?? collections[0]);
      choose(last);
    };
  }

  // ================================================================ étape 2
  const list = $('menu-scenarios');
  function openCollection(c) {
    coll = c;
    $('menu-coll-name').textContent = c.name;
    list.textContent = '';
    for (const s of inColl(c)) {
      const b = el('button', 'scn');
      b.setAttribute('role', 'radio');
      b.append(el('b', null, s.name));
      if (s.tag) b.append(el('small', null, s.tag));
      const detail = el('div', 'scn-detail');
      detail.hidden = true;
      b.onclick = () => toggle(s, b, detail);
      list.append(b, detail);
      if (s.id === store.get(K.scn)) toggle(s, b, detail);
    }
    go(2);
  }

  let open = null;
  async function toggle(s, btn, detail) {
    if (open && open.detail !== detail) { open.detail.hidden = true; open.btn.classList.remove('on'); open.btn.setAttribute('aria-checked', 'false'); }
    const show = detail.hidden;
    detail.hidden = !show;
    btn.classList.toggle('on', show);
    btn.setAttribute('aria-checked', String(show));
    open = show ? { btn, detail } : null;
    if (show) requestAnimationFrame(() => btn.scrollIntoView({ block: 'start', behavior: 'smooth' }));
    if (!show || detail.dataset.ready) return;
    detail.dataset.ready = '1';
    const sc = await loadScenario(s.id);
    fillDetail(detail, s, sc);
  }

  function fillDetail(detail, s, sc) {
    detail.textContent = '';
    if (s.description) detail.append(el('p', null, s.description));
    const facts = el('div', 'facts');
    const fact = (t) => facts.append(el('span', null, t));
    if (s.tag) fact(`📅 ${s.tag}`);
    if (sc?.medalsToWin) fact(`🏅 Victoire à ${sc.medalsToWin} médailles`);
    if (sc) fact(`▶ ${campOf(s, sc.firstPlayer ?? 'allies')} commencent`);
    if (sc?.handSize) fact(`🂠 Cartes : ${campOf(s, 'allies')} ${sc.handSize.allies}, ${campOf(s, 'axis')} ${sc.handSize.axis}`);
    if (facts.children.length) detail.append(facts);
    if (sc?.victory) { detail.append(el('h3', null, 'Conditions de victoire')); detail.append(el('p', null, sc.victory)); }
    for (const k of ['allies', 'axis']) {
      const lines = sc?.briefing?.[k] ?? [];
      if (!lines.length) continue;
      detail.append(el('h3', null, `Règles et consignes — ${campOf(s, k)}`));
      const ul = el('ul');
      for (const l of lines) ul.append(el('li', null, l));
      detail.append(ul);
    }
    if (!sc) detail.append(el('p', 'hint', 'Détails indisponibles hors connexion.'));
    const goBtn = el('button', 'primary go', 'Choisir ce scénario ›');
    goBtn.onclick = () => choose(s);
    detail.append(goBtn);
  }

  // ================================================================ étape 3
  const sideBox = $('menu-sides'), briefBox = $('menu-brief'), modBox = $('menu-modules');
  function choose(s) {
    selected = s;
    store.set(K.scn, s.id);
    $('menu-scn-name').textContent = s.name;
    campaign = null;
    air = false;
    combat = s.combat ?? ''; // choix à refaire pour chaque partie (`combat` : paquet demandé par le livret)
    renderMode(); renderSides(); renderBrief(); renderModules(); renderCombat(); renderAir();
    go(3);
  }
  function renderMode() {
    for (const k of ['ai', 'hot', 'remote']) $(`menu-mode-${k}`).classList.toggle('on', mode === k);
    $('menu-side-section').hidden = !sideChoice();
    $('menu-mode-remote').hidden = !!campaign; // une campagne se joue sur un seul appareil
    $('menu-relay-label').hidden = mode !== 'hot';
    $('menu-remote-box').hidden = mode !== 'remote';
    $('menu-play').textContent = mode === 'remote' ? '▶ Créer la partie à distance' : '▶ Lancer la partie';
  }
  for (const k of ['ai', 'hot', 'remote']) $(`menu-mode-${k}`).onclick = () => { mode = k; store.set(K.mode, k); renderMode(); renderBrief(); renderCombat(); renderAir(); };

  function renderSides() {
    const sides = selected.playableSides ?? ['allies', 'axis'];
    if (!sides.includes(side)) side = sides[0];
    sideBox.textContent = '';
    for (const k of sides) {
      const b = el('button', k === side ? 'on' : '', campOf(selected, k));
      b.onclick = () => { side = k; store.set(K.side, k); renderSides(); renderBrief(); };
      sideBox.append(b);
    }
  }
  async function renderBrief() {
    const sc = await loadScenario(selected.id);
    briefBox.textContent = '';
    if (sc?.victory) briefBox.append(el('p', null, `Victoire : ${sc.victory}`));
    const shown = sideChoice() ? [side] : [];
    for (const k of shown) {
      const lines = sc?.briefing?.[k] ?? [];
      if (!lines.length) continue;
      briefBox.append(el('p', 'brief-title', `Briefing — ${campOf(selected, k)} :`));
      const ul = el('ul');
      for (const l of lines) ul.append(el('li', null, l));
      briefBox.append(ul);
    }
  }
  // cartes Combat : un seul paquet par partie, dans tous les modes de jeu
  let combat = '';
  function renderCombat() {
    const ov = selected?.format === 'overlord'; // Overlord : ni cartes Combat, ni avions pour l'instant
    $('menu-combat-section').hidden = ov; $('menu-air-section').hidden = ov;
    if (ov) combat = '';
    for (const b of $('menu-combat').children) {
      b.classList.toggle('on', b.dataset.k === combat);
      b.onclick = () => { combat = b.dataset.k; renderCombat(); };
    }
    const sp = COMBAT_SPECIALS[combat];
    $('menu-combat-hint').textContent = !sp ? 'Un paquet de 20 cartes à ajouter à n\'importe quel scénario.'
      : `2 cartes par joueur au départ, jouées en plus des cartes de Commandement, à son tour ou en réaction à l'adversaire. Certaines peuvent se jouer en « ${sp.name} » : ${sp.text.toLowerCase()}`
        + (mode === 'remote' ? ' À distance, chaque réaction possible demande un aller-retour de liens en plus.' : '')
        + (selected?.combat === combat ? ' Prévu par le livret de ce scénario.' : '');
  }
  // avions (New Flight Plan) : dans tous les scénarios, sauf ceux dont le livret interdit les règles aériennes
  let air = false;
  async function renderAir() {
    const s = selected, sc = await loadScenario(s.id);
    if (s !== selected) return;
    const ok = !!sc && airAllowed(sc);
    if (!ok) air = false;
    for (const b of $('menu-air').children) {
      b.classList.toggle('on', !!b.dataset.k === air);
      b.disabled = !ok && !!b.dataset.k;
      b.onclick = () => { air = !!b.dataset.k; renderAir(); };
    }
    const sup = sc && airSuperiority(sc);
    $('menu-air-hint').textContent = !ok ? 'Le livret de ce scénario interdit les règles aériennes.'
      : !air ? 'Extension New Flight Plan : chasseurs, bombardiers et 30 cartes Combat aérien.'
        : `2 cartes Combat aérien par joueur${sup ? `, 1 de plus pour les ${campOf(s, sup)} (supériorité aérienne)` : ''}. Pour déployer un avion : une carte Section et une carte aérienne. La carte Attaque aérienne est retirée du paquet.${mode === 'remote' ? ' À distance, chaque réaction possible demande un aller-retour de liens en plus.' : ''}`;
  }
  function renderModules() {
    modBox.textContent = '';
    const mods = selected.optionalModules ?? [];
    $('menu-modules-section').hidden = !mods.length;
    for (const m of mods) {
      const label = el('label', m.available ? '' : 'off');
      const cb = el('input');
      cb.type = 'checkbox'; cb.value = m.id; cb.disabled = !m.available;
      label.append(cb, ` ${m.name}${m.available ? '' : ' (bientôt)'}`);
      modBox.append(label);
    }
  }

  $('menu-play').onclick = () => {
    menu.hidden = true;
    const modules = [...modBox.querySelectorAll('input:checked')].map((i) => i.value);
    if (mode === 'remote') { onPlay({ scenarioId: selected.id, remote: { side, phone: $('menu-remote-phone').value }, combatCards: combat || null, air }); return; }
    const ai = mode === 'ai';
    onPlay({
      scenarioId: selected.id, hotseat: !ai && $('menu-relay').checked,
      humanSide: ai ? side : null, aiSide: ai ? other(side) : null, modules, combatCards: combat || null, air, campaign,
    });
  };

  go(1);
  let wanted = null; // retour d'une bataille de campagne
  try { wanted = sessionStorage.getItem('m44campaign'); sessionStorage.removeItem('m44campaign'); } catch { /* sans effet */ }
  const back = CAMPAIGNS.find((c) => c.id === wanted);
  if (back) { format = 'serie'; renderFormat(); openCampaign(back); }
}
