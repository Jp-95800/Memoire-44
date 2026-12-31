// Service worker : permet d'installer le jeu comme une application et de jouer hors ligne.
// Stratégie : les fichiers du jeu sont mis en cache à l'installation ; ensuite on répond depuis le
// cache. Une nouvelle version s'installe en entier, à part, et apparaît au lancement suivant.
// Le nom du cache vient de version.js : changer le numéro de version à chaque déploiement.
// Les scénarios sont découverts via scenarios/index.json : ajouter un scénario ne demande
// aucune modification de ce fichier.

importScripts('./version.js');
const VERSION = 'm44-' + self.APP_VERSION;

const CORE = [
  './',
  './index.html',
  './version.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './vendor/three.module.min.js',
  './src/main.js',
  './src/engine/game.js',
  './src/engine/hex.js',
  './src/engine/los.js',
  './src/engine/rng.js',
  './src/engine/cards.js',
  './src/engine/combat-cards.js',
  './src/engine/special-rules.js',
  './src/engine/extra-rules.js',
  './src/engine/air.js',
  './src/engine/overlord.js',
  './src/engine/multiboard.js',
  './src/engine/campaign-rules.js',
  './src/engine/data/air-deck.js',
  './src/engine/data/combat-decks.js',
  './src/engine/data/terrains.js',
  './src/engine/data/badges.js',
  './src/engine/data/reinforcements.js',
  './src/render/view.js',
  './src/render/fx.js',
  './src/render/dice.js',
  './src/render/water.js',
  './src/render/lake.js',
  './src/render/weather.js',
  './src/render/board.js',
  './src/render/terrain-extras.js',
  './src/render/units.js',
  './src/render/planes.js',
  './src/render/glb.js',
  './src/render/coast.js',
  './assets/manifest.json',
  './src/render/controls.js',
  './src/ui/controller.js',
  './src/ui/combat-cards-ui.js',
  './src/ui/special-rules-ui.js',
  './src/ui/air-ui.js',
  './src/ui/overlord-ui.js',
  './src/ui/multiboard-ui.js',
  './src/ui/campaign.js',
  './src/ui/hud.js',
  './src/ui/menu.js',
  './src/ui/rules-text.js',
  './src/save.js',
  './src/audio/synth.js',
  './src/audio/sound.js',
  './src/remote.js',
  './src/ai/ai.js',
  './src/ai/combat-cards-ai.js',
  './src/ai/air-ai.js',
  './src/ai/overlord-ai.js',
  './src/campaign.js',
  './scenarios/index.json',
];

/** Modèles 3D listés dans assets/manifest.json (les deux niveaux de détail). */
async function assetFiles(fetchOpts) {
  try {
    const res = await fetch('./assets/manifest.json', fetchOpts);
    if (!res.ok) throw new Error(String(res.status));
    return (await res.json()).flatMap((n) => [`./assets/glb/${n}_hi.glb`, `./assets/glb/${n}_lo.glb`]);
  } catch { return []; }
}

/** Fichiers de scénarios listés dans scenarios/index.json (réseau d'abord, sinon cache). */
async function scenarioFiles(fetchOpts) {
  const toList = (idx) => idx.scenarios.map((s) => `./scenarios/${s.id}.json`);
  try {
    const res = await fetch('./scenarios/index.json', fetchOpts);
    if (!res.ok) throw new Error(String(res.status));
    return toList(await res.json());
  } catch {
    const cached = await caches.match('./scenarios/index.json');
    return cached ? toList(await cached.json()) : [];
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    // toujours depuis le serveur : une copie périmée du navigateur mélangerait deux versions du jeu ;
    // trois essais par fichier si la connexion coupe ; rien n'est rangé tant qu'il manque un fichier indispensable
    const fresh = async (u) => {
      for (let essai = 1; ; essai++) {
        try {
          const res = await fetch(u, { cache: 'reload' });
          if (!res.ok) throw new Error(`${u} : ${res.status}`);
          return new Response(await res.blob(), { headers: res.headers });
        } catch (err) { if (essai >= 3) throw err; }
      }
    };
    const core = await Promise.all(CORE.map(async (u) => [u, await fresh(u)])); // indispensable
    await Promise.all(core.map(([u, res]) => cache.put(u, res)));
    // scénarios et modèles 3D : au mieux (un fichier manquant ou un réseau lent ne doit pas bloquer la mise à jour)
    const extra = [...(await scenarioFiles({ cache: 'reload' })), ...(await assetFiles({ cache: 'reload' }))];
    await Promise.allSettled(extra.map(async (u) => cache.put(u, await fresh(u))));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Messages de la page (bouton « Mettre à jour l'application » des Paramètres)
//   'version' → { version }
//   'refresh' → recharge tous les fichiers depuis le serveur (en ignorant le cache du navigateur),
//               ne remplace le cache que pour les fichiers reçus avec succès, et indique combien ont changé.
self.addEventListener('message', (event) => {
  const reply = (data) => event.ports[0]?.postMessage(data);
  if (event.data === 'version') { reply({ version: VERSION }); return; }
  if (event.data !== 'refresh') return;
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    const files = [...CORE, ...(await scenarioFiles({ cache: 'reload' })), ...(await assetFiles({ cache: 'reload' }))];
    let changed = 0, failed = 0;
    await Promise.all(files.map(async (url) => {
      try {
        const res = await fetch(url, { cache: 'reload' });
        if (!res.ok) throw new Error(String(res.status));
        const [oldRes, neu] = [await cache.match(url), await res.clone().arrayBuffer()];
        const old = oldRes ? await oldRes.arrayBuffer() : null;
        let same = old && old.byteLength === neu.byteLength;
        if (same) {
          const a = new Uint8Array(old), b = new Uint8Array(neu);
          for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { same = false; break; }
        }
        if (!same) changed++;
        await cache.put(url, res);
      } catch { failed++; }
    }));
    reply({ version: VERSION, changed, failed, total: files.length });
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    // une version installée ne bouge plus : la rafraîchir fichier par fichier mélangerait deux versions
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    const res = await fetch(req, { cache: 'no-cache' });
    if (res.ok) cache.put(req, res.clone());
    return res;
  })());
});
