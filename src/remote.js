// Partie à distance : chaque joueur joue sur son téléphone, à son rythme.
// Le moteur est déterministe (graine + paquet mélangé par la graine) : une partie se résume donc à
// { scénario, graine, liste des actions jouées }. Cette liste, compressée, voyage dans un lien
// (envoyé par WhatsApp) ; le téléphone qui le reçoit rejoue les actions qu'il ne connaît pas encore.
// Rien ne passe par un serveur : le lien porte la partie après le « # » (jamais envoyé au site).

const other = (s) => (s === 'allies' ? 'axis' : 'allies');

/** Méthodes du moteur qui modifient la partie : ce sont elles qu'on enregistre puis rejoue. */
export const ACTIONS = [
  'playCard', 'placeCommissar', 'passTurn', 'chooseSection', 'activate', 'move', 'exitBoard', 'removeBarbed',
  'endMovePhase', 'moveAgain', 'attack', 'respondAmbush', 'chooseRetreat', 'furiaAttack', 'takeGround',
  'overrunMove', 'declineBreakthrough', 'strike', 'chooseMedic', 'skipMedics', 'endTurn', 'chooseDraw',
  'placeReinforcement', 'callReinforcement', 'flagMove', 'resupply', 'equipUnit', 'layBridge', 'attackBunker',
  'playCombat', 'respondCombat', 'placeCombat', 'skipCombatPlace', 'demine',
  'heal', 'demolish', 'playBridgeCard', 'fireSmoke', 'announceAir', 'callDrop', 'callBreakReinforcement', 'chooseReinforcement',
  'armorBreak',
  'giveOrders', 'initiative', 'initiativeUnit', 'mbSwitch', 'selectReinf',
  'placeSetup', 'airWithdraw', 'airDeploy', 'airActivate', 'airCancel', 'airMoveOrder', 'airPlay', 'airCardEffect', 'airMove', 'airRespond', 'airAttack', 'airDuel', 'attackPlane',
];

/**
 * Enregistre dans `log` chaque action réussie, sous la forme [nom, arguments].
 * Seuls les appels « extérieurs » comptent (une action qui en appelle une autre n'est notée qu'une fois).
 */
export function recordActions(game, log) {
  let depth = 0;
  for (const m of ACTIONS) {
    const f = game[m].bind(game);
    game[m] = (...args) => {
      depth++;
      try {
        const r = f(...args);
        if (depth === 1) {
          while (args.length && args[args.length - 1] === undefined) args.pop();
          log.push([m, JSON.parse(JSON.stringify(args))]);
        }
        return r;
      } finally { depth--; }
    };
  }
  return log;
}

/** Rejoue des actions enregistrées sur une partie (lève une erreur si une action est refusée). */
export function replay(game, actions) {
  for (const [m, args] of actions) {
    if (!ACTIONS.includes(m)) throw new Error(`Action inconnue : ${m}`);
    game[m](...args);
  }
}

// ---------------------------------------------------------------- lien compressé
const b64url = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64url = (str) => {
  const s = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
};
async function pipe(bytes, stream) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}

/** Objet partie → texte court (deflate + base64 adapté aux adresses). */
export async function encodePayload(p) {
  const bytes = new TextEncoder().encode(JSON.stringify(p));
  return b64url(await pipe(bytes, new CompressionStream('deflate-raw')));
}
export async function decodePayload(str) {
  const bytes = await pipe(unb64url(str), new DecompressionStream('deflate-raw'));
  const p = JSON.parse(new TextDecoder().decode(bytes));
  if (p?.v !== 1 || !p.id || !p.sc || !Array.isArray(p.log)) throw new Error('Lien de partie invalide');
  return p;
}

/** Contenu du lien envoyé à l'adversaire. */
export function payloadOf(rec) {
  return { v: 1, id: rec.id, sc: rec.scenarioId, seed: rec.seed, from: rec.mySide, app: self.APP_VERSION ?? null, log: rec.log, ...(rec.combatCards ? { cc: rec.combatCards } : {}), ...(rec.air ? { air: 1 } : {}) };
}

/** Adresse complète du jeu avec la partie : https://…/Memoire-44/#p=… */
export async function linkFor(rec, base = location.origin + location.pathname) {
  return `${base}#p=${await encodePayload(payloadOf(rec))}`;
}

/** Message WhatsApp qui accompagne le lien ; en fin de partie il annonce déjà le résultat. */
export function messageFor(rec, game, camp, link) {
  const head = `Mémoire 44 — ${rec.scenarioName} : `;
  if (!game.winner) return `${head}à toi de jouer (les ${camp[rec.mySide]} ont joué).\n${link}`;
  const foe = other(rec.mySide);
  const score = `${game.medalCount(foe)} à ${game.medalCount(rec.mySide)} en médailles`;
  return `${head}partie terminée ! ${game.winner === foe ? 'Tu as gagné' : 'Tu as perdu'} avec les ${camp[foe]} (${score}). Ouvre le lien pour voir la fin.\n${link}`;
}

/**
 * Partie terminée : ce téléphone a-t-il le dernier coup, que l'adversaire n'a pas joué lui-même ?
 * 'toSend' : résultat à envoyer ; 'sent' : déjà envoyé ; null : l'adversaire connaît déjà la fin.
 */
export function endStatus(rec) {
  if (rec.log.length > (rec.sentLen ?? 0)) return 'toSend';
  return rec.endSent ? 'sent' : null;
}

// ---------------------------------------------------------------- parties à distance enregistrées
const KEY = 'm44remote';
export function loadRemotes() {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { return {}; }
}
export function saveRemote(rec) {
  try {
    const all = loadRemotes();
    all[rec.id] = { ...rec, updatedAt: Date.now() };
    localStorage.setItem(KEY, JSON.stringify(all));
    return true;
  } catch { return false; }
}
export function deleteRemote(id) {
  try { const all = loadRemotes(); delete all[id]; localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* rien */ }
}

/** Nouvelle partie à distance créée sur ce téléphone. */
export function newRemote({ scenarioId, scenarioName, mySide, phone = '', combatCards = null, air = false }) {
  const rnd = new Uint32Array(2);
  crypto.getRandomValues(rnd);
  return { id: rnd[0].toString(36) + Date.now().toString(36), scenarioId, scenarioName, seed: rnd[1], mySide, phone: normPhone(phone), log: [], sentLen: 0, ...(combatCards ? { combatCards } : {}), ...(air ? { air: true } : {}) };
}

/**
 * Fusionne un lien reçu avec ce que ce téléphone connaît déjà.
 * @returns {{ rec, fresh: Array, status: 'new'|'update'|'same'|'older'|'conflict' }}
 *   fresh : actions jouées sur l'autre téléphone, à rejouer à l'écran.
 */
export function mergeIncoming(p, known) {
  if (!known) {
    const rec = { id: p.id, scenarioId: p.sc, scenarioName: null, seed: p.seed, mySide: other(p.from), phone: '', log: [], sentLen: p.log.length, ...(p.cc ? { combatCards: p.cc } : {}), ...(p.air ? { air: true } : {}) };
    return { rec, fresh: p.log, status: 'new' };
  }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const n = Math.min(known.log.length, p.log.length);
  if (!same(known.log.slice(0, n), p.log.slice(0, n))) return { rec: known, fresh: [], status: 'conflict' };
  if (p.log.length <= known.log.length) return { rec: known, fresh: [], status: p.log.length < known.log.length ? 'older' : 'same' };
  return { rec: { ...known, sentLen: Math.max(known.sentLen ?? 0, p.log.length) }, fresh: p.log.slice(known.log.length), status: 'update' };
}

/** Numéro au format international sans « + » (ex. 06 12 34 56 78 → 33612345678). */
export function normPhone(s) {
  let d = String(s ?? '').replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  else if (d.startsWith('00')) d = d.slice(2);
  else if (/^0\d{9}$/.test(d)) d = '33' + d.slice(1); // numéro français
  return d.replace(/\D/g, '');
}

/** Ouvre WhatsApp avec le message prêt (conversation de l'adversaire si son numéro est connu). */
export async function sendToOpponent(text, phone) {
  const num = normPhone(phone);
  if (!num && navigator.share) {
    try { await navigator.share({ text }); return 'share'; } catch (e) { if (e?.name === 'AbortError') return 'cancel'; }
  }
  const url = `https://wa.me/${num}?text=${encodeURIComponent(text)}`;
  const w = window.open(url, '_blank');
  if (!w) location.href = url;
  return 'whatsapp';
}

/**
 * Adversaire « à distance » : se branche dans le contrôleur à la place de l'IA.
 * Il rejoue une à une les actions reçues ; quand il n'en a plus, on attend le prochain lien.
 */
export class RemotePlayer {
  constructor(game, side, queue = []) { this.g = game; this.side = side; this.queue = [...queue]; this.remote = true; }
  /** L'interface est bloquée : actions reçues à rejouer, ou c'est à l'adversaire de jouer. */
  isMyMove() {
    if (this.queue.length) return true;
    return !this.g.winner && this.g.phase !== 'over' && this.g.actor() === this.side;
  }
  idle() { return this.queue.length === 0; }
  step() {
    const a = this.queue.shift();
    if (!a) return false;
    replay(this.g, [a]);
    return true;
  }
}
