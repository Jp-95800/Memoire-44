import { Game } from './engine/game.js';
import { deckFor } from './engine/cards.js';
import { makeRng } from './engine/rng.js';
import { View } from './render/view.js';
import { loadAssets } from './render/glb.js';
import { Controller } from './ui/controller.js';
import { Hud } from './ui/hud.js';
import { showMenu } from './ui/menu.js';
import { listSaves, loadSave, writeSave, clearSave, newSaveId } from './save.js';
import { campaignById, loadCampaigns, prepareScenario, resultOf, saveCampaign } from './campaign.js';
import { campaignEndText } from './ui/campaign.js';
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
async function startGame({ scenarioId, hotseat, humanSide = null, aiSide = null, modules = [], combatCards = null, air = false, campaign = null, resume = null, remote = null }) {
  if (remote) { // nouvelle partie à distance créée depuis le menu
    const sc = await (await fetch(`./scenarios/${scenarioId}.json`)).json();
    return startRemote(newRemote({ scenarioId, scenarioName: sc.name, mySide: remote.side, phone: remote.phone, combatCards, air }), []);
  }
  let quality = hud.currentQuality();
  if (params.get('q')) quality = params.get('q');
  let scenario = await (await fetch(`./scenarios/${scenarioId}.json`)).json();
  if (campaign) scenario = prepareScenario(scenario, campaignById(campaign.id), campaign.results); // avantage gagné à la bataille précédente
  const seed = params.get('seed') ? Number(params.get('seed')) : undefined;
  const game = new Game(scenario, { rng: makeRng(seed), deck: deckFor(scenario), modules, humanSide, combatCards, air });
  if (resume) game.restore(resume.state);
  await loadAssets(quality);
  const view = new View(document.getElementById('c'), game, quality);
  hud.view = view;
  // sauvegarde automatique après chaque action ; effacée quand la partie est terminée
  const meta = { scenarioId, scenarioName: scenario.name, hotseat, humanSide, aiSide, modules, combatCards, air, campaign };
  const id = resume?.id ?? newSaveId();
  let begun = !!resume, warned = false;
  const write = (g) => {
    begun = true;
    if (!writeSave(id, { ...meta, turnCount: g.turnCount, turn: g.turn, medals: { allies: g.medalCount('allies'), axis: g.medalCount('axis') }, state: g.serialize() }) && !warned) {
      warned = true;
      hud.toast('Partie non enregistrée : la mémoire du navigateur est pleine. Supprimez d\'anciennes parties dans le menu.');
    }
  };
  const onChange = (g) => {
    if (g.winner) {
      clearSave(id);
      // une seule fois, et seulement si la campagne n'a pas été recommencée entre-temps
      if (campaign && (loadCampaigns()[campaign.id]?.results.length ?? 0) === campaign.results.length) saveCampaign(campaign.id, [...campaign.results, resultOf(g)]);
    } else if (begun || g.turnCount > 1 || g.phase !== 'play') write(g); // une partie où rien n'est encore joué n'encombre pas la liste
  };
  hud.saveId = id;
  hud.saveNow = () => { if (!game.winner) write(game); };
  const ctl = new Controller(game, view, hud, { hotseat, humanSide, aiSide, onChange,
    ...(campaign ? { campaignEnd: (t) => { onChange(game); return campaignEndText(campaign, t); }, onSend: () => { try { sessionStorage.setItem('m44campaign', campaign.id); } catch { /* sans effet */ } location.href = location.pathname; } } : {}) });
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
  const game = new Game(scenario, { rng: makeRng(rec.seed), deck: deckFor(scenario), combatCards: rec.combatCards ?? null, air: !!rec.air });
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
  hud.saveId = `remote:${rec.id}`;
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
  aiSide: save.aiSide ?? null, modules: save.modules ?? [], combatCards: save.combatCards ?? null, air: !!save.air, campaign: save.campaign ?? null, resume: save,
});

let autoResume = null; // partie à reprendre après un rechargement ('1' : versions d'avant la 0.28.0)
try { autoResume = sessionStorage.getItem('m44resume'); sessionStorage.removeItem('m44resume'); } catch { /* sans effet */ }

const resumeRemote = autoResume?.startsWith('remote:') ? loadRemotes()[autoResume.slice(7)] : null;
const resumeSave = !autoResume ? null : autoResume === '1' ? listSaves()[0] : loadSave(autoResume);

if (location.hash.startsWith('#p=') && await openIncoming(location.hash.slice(3))) {
  // partie à distance ouverte depuis le lien reçu
} else if (['s', 'seed', 'hotseat', 'autostart', 'ai'].some((k) => params.has(k))) {
  // paramètres d'adresse : lancent directement une partie (tests, raccourcis)
  document.getElementById('menu').hidden = true;
  const aiSide = params.get('ai');
  await startGame({
    scenarioId: params.get('s') ?? 'pegasus-bridge', hotseat: params.get('hotseat') !== '0' && !aiSide,
    humanSide: aiSide ? (aiSide === 'axis' ? 'allies' : 'axis') : null, aiSide: aiSide || null, combatCards: params.get('combat') || null, air: params.get('air') === '1',
  });
} else if (resumeRemote) {
  await startRemote(resumeRemote, []);
} else if (resumeSave) {
  document.getElementById('menu').hidden = true;
  await startGame(resumeOpts(resumeSave));
} else {
  await showMenu({
    onPlay: startGame,
    onResume: (save) => startGame(resumeOpts(save)),
    onRemote: (rec) => startRemote(rec, []),
    onSettings: () => hud.openSettings(),
  });
}
