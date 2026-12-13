import { Game } from './engine/game.js';
import { makeDeck } from './engine/cards.js';
import { makeRng } from './engine/rng.js';
import { View } from './render/view.js';
import { loadAssets } from './render/glb.js';
import { Controller } from './ui/controller.js';
import { Hud } from './ui/hud.js';
import { showMenu } from './ui/menu.js';
import { loadSave, writeSave, clearSave } from './save.js';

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
async function startGame({ scenarioId, hotseat, humanSide = null, aiSide = null, modules = [], resume = null }) {
  let quality = hud.currentQuality();
  if (params.get('q')) quality = params.get('q');
  const scenario = await (await fetch(`./scenarios/${scenarioId}.json`)).json();
  const seed = params.get('seed') ? Number(params.get('seed')) : undefined;
  const game = new Game(scenario, { rng: makeRng(seed), deck: makeDeck(), modules, humanSide });
  if (resume) game.restore(resume.state);
  await loadAssets(quality);
  const view = new View(document.getElementById('c'), game, quality);
  hud.view = view;
  // sauvegarde automatique après chaque action ; effacée quand la partie est terminée
  const meta = { scenarioId, scenarioName: scenario.name, hotseat, humanSide, aiSide, modules };
  const onChange = (g) => {
    if (g.winner) clearSave();
    else writeSave({ ...meta, turnCount: g.turnCount, turn: g.turn, state: g.serialize() });
  };
  const ctl = new Controller(game, view, hud, { hotseat, humanSide, aiSide, onChange });
  if (!resume) { onChange(game); ctl.after(); } // premier enregistrement ; journal (parachutage éventuel)
  // pour le débogage et les tests automatisés
  window.__m44 = { game, view, ctl };
}

const resumeOpts = (save) => ({
  scenarioId: save.scenarioId, hotseat: save.hotseat, humanSide: save.humanSide,
  aiSide: save.aiSide ?? null, modules: save.modules ?? [], resume: save,
});

let autoResume = false;
try { autoResume = sessionStorage.getItem('m44resume') === '1'; sessionStorage.removeItem('m44resume'); } catch { /* sans effet */ }

if (['s', 'seed', 'hotseat', 'autostart', 'ai'].some((k) => params.has(k))) {
  // paramètres d'adresse : lancent directement une partie (tests, raccourcis)
  document.getElementById('menu').hidden = true;
  const aiSide = params.get('ai');
  await startGame({
    scenarioId: params.get('s') ?? 'pegasus-bridge', hotseat: params.get('hotseat') !== '0' && !aiSide,
    humanSide: aiSide ? (aiSide === 'axis' ? 'allies' : 'axis') : null, aiSide: aiSide || null,
  });
} else if (autoResume && loadSave()) {
  document.getElementById('menu').hidden = true;
  await startGame(resumeOpts(loadSave()));
} else {
  await showMenu({
    onPlay: startGame,
    onResume: (save) => startGame(resumeOpts(save)),
    onSettings: () => hud.openSettings(),
  });
}
