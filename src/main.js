import { Game } from './engine/game.js';
import { deckFor } from './engine/cards.js';
import { makeRng } from './engine/rng.js';
import { View } from './render/view.js';
import { loadAssets } from './render/glb.js';
import { Controller } from './ui/controller.js';
import { Hud } from './ui/hud.js';
import { showMenu } from './ui/menu.js';
import { loadSave, writeSave, clearSave } from './save.js';
import {
  recordActions, replay, RemotePlayer, messageFor, endStatus, decodePayload, mergeIncoming, loadRemotes, saveRemote, newRemote,
  linkFor, sendToOpponent, normPhone,
} from './remote.js';

// --- application installable (PWA) : fonctionne hors ligne une fois installée ---
if ('serviceWorker' in navigator && window.isSecureContext) { // HTTPS (Netlify) ou localhost
  navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('Hors ligne indisponible :', err.message));
}
let installEvent = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installEvent = e;
  document.getElementById('install').hidden = false;
});
document.getElementById('install').onclick = async () => {
  if (!installEvent) return;
  installEvent.prompt();
  await installEvent.userChoice;
  installEvent = null;
  document.getElementById('install').hidden = true;
};
window.addEventListener('appinstalled', () => { document.getElementById('install').hidden = true; });

const params = new URLSearchParams(location.search);

const lowEnd = /Android/i.test(navigator.userAgent) || (navigator.hardwareConcurrency ?? 8) <= 4;
const hud = new Hud();
hud.defaultQuality = lowEnd ? 'low' : 'high';

/** Lance une partie neuve, ou reprend la partie enregistrée (`resume`). */
async function startGame({ scenarioId, hotseat, humanSide = null, aiSide = null, modules = [], combatCards = null, resume = null, remote = null }) {
  if (remote) { // nouvelle partie à distance créée depuis le menu
    const sc = await (await fetch(`./scenarios/${scenarioId}.json`)).json();
    return startRemote(newRemote({ scenarioId, scenarioName: sc.name, mySide: remote.side, phone: remote.phone, combatCards }), []);
  }
  let quality = hud.currentQuality();
  if (params.get('q')) quality = params.get('q');
  const scenario = await (await fetch(`./scenarios/${scenarioId}.json`)).json();
  const seed = params.get('seed') ? Number(params.get('seed')) : undefined;
  const game = new Game(scenario, { rng: makeRng(seed), deck: deckFor(scenario), modules, humanSide, combatCards });
  if (resume) game.restore(resume.state);
  await loadAssets(quality);
  const view = new View(document.getElementById('c'), game, quality);
  hud.view = view;
  // sauvegarde automatique après chaque action ; effacée quand la partie est terminée
  const meta = { scenarioId, scenarioName: scenario.name, hotseat, humanSide, aiSide, modules, combatCards };
  const onChange = (g) => {
    if (g.winner) clearSave();
    else writeSave({ ...meta, turnCount: g.turnCount, turn: g.turn, state: g.serialize() });
  };
  const ctl = new Controller(game, view, hud, { hotseat, humanSide, aiSide, onChange });
  if (!resume) { onChange(game); ctl.after(); } // premier enregistrement ; journal (parachutage éventuel)
  // pour le débogage et les tests automatisés
  window.__m44 = { game, view, ctl };
}

const otherSide = (s) => (s === 'allies' ? 'axis' : 'allies');

/**
 * Partie à distance : reconstruit la partie à partir de la graine et des actions connues,
 * puis rejoue à l'écran les actions reçues (`fresh`) jouées sur le téléphone de l'adversaire.
 */
async function startRemote(rec, fresh) {
  document.getElementById('menu').hidden = true;
  let quality = hud.currentQuality();
  if (params.get('q')) quality = params.get('q');
  const scenario = await (await fetch(`./scenarios/${rec.scenarioId}.json`)).json();
  rec.scenarioName ??= scenario.name;
  const game = new Game(scenario, { rng: makeRng(rec.seed), deck: deckFor(scenario), combatCards: rec.combatCards ?? null });
  // au-delà de 40 actions reçues (nouveau téléphone…), les plus anciennes sont rejouées sans animation
  const shown = fresh.slice(-40);
  const silent = [...rec.log, ...fresh.slice(0, fresh.length - shown.length)];
  rec.log = [];
  recordActions(game, rec.log);
  try { replay(game, silent); } catch (err) {
    alert(`Impossible de reconstruire la partie (${err.message}). Avez-vous, votre adversaire et vous, la même version du jeu ?`);
    location.href = location.pathname; return;
  }
  game.drainEvents();
  rec.winner = game.winner ?? null; // affiché dans la liste des parties
  saveRemote(rec);
  await loadAssets(quality);
  const view = new View(document.getElementById('c'), game, quality);
  hud.view = view;
  const remote = new RemotePlayer(game, otherSide(rec.mySide), shown);
  let ctl = null;
  const onSend = async () => {
    if (!rec.phone && !rec.askedPhone) {
      const n = prompt('Numéro WhatsApp de votre adversaire (ex. 06 12 34 56 78).\nLaissez vide pour choisir la conversation dans WhatsApp.', '');
      rec.askedPhone = true;
      if (n) rec.phone = normPhone(n);
    }
    let link;
    try { link = await linkFor(rec); } catch (err) { hud.toast(`Lien impossible : ${err.message}`); return; }
    const before = { sentLen: rec.sentLen, endSent: rec.endSent };
    rec.sentLen = rec.log.length;
    if (game.winner) rec.endSent = true;
    saveRemote(rec); // avant l'envoi : la page peut être quittée pour WhatsApp
    if (await sendToOpponent(messageFor(rec, game, ctl.camp, link), rec.phone) === 'cancel') { Object.assign(rec, before); saveRemote(rec); }
    ctl.render();
  };
  ctl = new Controller(game, view, hud, {
    hotseat: false, humanSide: rec.mySide, aiSide: otherSide(rec.mySide), remote, onSend, log: rec.log,
    onChange: () => { rec.winner = game.winner ?? null; saveRemote(rec); },
    endStatus: () => endStatus(rec),
  });
  if (!rec.log.length && !shown.length) ctl.after(); // nouvelle partie : premier enregistrement
  window.__m44 = { game, view, ctl, rec };
}

/** Ouverture d'un lien de partie reçu (adresse se terminant par #p=…). */
async function openIncoming(hash) {
  history.replaceState(null, '', location.pathname + location.search); // le lien ne reste pas dans l'adresse
  let p;
  try { p = await decodePayload(hash); } catch {
    alert('Ce lien de partie est illisible : il a peut-être été coupé. Demandez à votre adversaire de le renvoyer.');
    return false;
  }
  if (p.app && p.app !== self.APP_VERSION) {
    alert(`Votre adversaire joue avec la version ${p.app} du jeu, vous avec la ${self.APP_VERSION}. Mettez tous les deux le jeu à jour (Paramètres → Mettre à jour) si la partie ne s'ouvre pas.`);
  }
  const known = loadRemotes()[p.id];
  const m = mergeIncoming(p, known);
  if (m.status === 'conflict') alert('Ce lien ne correspond pas à votre partie (les coups diffèrent). Votre partie est conservée telle quelle.');
  if (m.status === 'older') alert('Ce lien est plus ancien que votre partie : il est ignoré.');
  await startRemote(m.rec, m.fresh);
  return true;
}

// un lien de partie ouvert alors que le jeu est déjà affiché dans cet onglet : recharger pour l'ouvrir
window.addEventListener('hashchange', () => { if (location.hash.startsWith('#p=')) location.reload(); });

const resumeOpts = (save) => ({
  scenarioId: save.scenarioId, hotseat: save.hotseat, humanSide: save.humanSide,
  aiSide: save.aiSide ?? null, modules: save.modules ?? [], combatCards: save.combatCards ?? null, resume: save,
});

let autoResume = false;
try { autoResume = sessionStorage.getItem('m44resume') === '1'; sessionStorage.removeItem('m44resume'); } catch { /* sans effet */ }

if (location.hash.startsWith('#p=') && await openIncoming(location.hash.slice(3))) {
  // partie à distance ouverte depuis le lien reçu
} else if (['s', 'seed', 'hotseat', 'autostart', 'ai'].some((k) => params.has(k))) {
  // paramètres d'adresse : lancent directement une partie (tests, raccourcis)
  document.getElementById('menu').hidden = true;
  const aiSide = params.get('ai');
  await startGame({
    scenarioId: params.get('s') ?? 'pegasus-bridge', hotseat: params.get('hotseat') !== '0' && !aiSide,
    humanSide: aiSide ? (aiSide === 'axis' ? 'allies' : 'axis') : null, aiSide: aiSide || null, combatCards: params.get('combat') || null,
  });
} else if (autoResume && loadSave()) {
  document.getElementById('menu').hidden = true;
  await startGame(resumeOpts(loadSave()));
} else {
  await showMenu({
    onPlay: startGame,
    onResume: (save) => startGame(resumeOpts(save)),
    onRemote: (rec) => startRemote(rec, []),
    onSettings: () => hud.openSettings(),
  });
}
