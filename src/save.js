// Sauvegarde des parties en cours dans le navigateur (localStorage) : une clé par partie, « m44save:<id> »,
// pour n'écrire que la partie jouée à chaque action. Avant la v0.28.0 il n'y avait qu'une partie (clé « m44save »).
// Tout est protégé par try/catch : sans stockage disponible, le jeu fonctionne simplement sans sauvegarde.

const OLD = 'm44save', PREFIX = 'm44save:';

export const newSaveId = () => Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);

const parse = (raw, id) => {
  try { const s = JSON.parse(raw); return s?.state?.v === 1 && s.scenarioId ? { ...s, id } : null; } catch { return null; }
};

/** L'ancienne partie unique devient une partie de la liste. */
function migrate() {
  const raw = localStorage.getItem(OLD);
  if (!raw) return;
  if (parse(raw, 'v1')) localStorage.setItem(`${PREFIX}v1`, raw);
  localStorage.removeItem(OLD);
}

/** Parties enregistrées, la plus récente d'abord.
 * @returns {Array<{id, scenarioId, scenarioName, hotseat, humanSide, aiSide, modules, state, savedAt, turnCount, appVersion}>} */
export function listSaves() {
  try {
    migrate();
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter((k) => k.startsWith(PREFIX));
    return keys.map((k) => parse(localStorage.getItem(k), k.slice(PREFIX.length))).filter(Boolean).sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0));
  } catch { return []; }
}

export function loadSave(id) {
  try { migrate(); return parse(localStorage.getItem(PREFIX + id), id); } catch { return null; }
}

/** @returns {boolean} false si l'enregistrement a échoué (stockage plein ou indisponible) */
export function writeSave(id, data) {
  try { localStorage.setItem(PREFIX + id, JSON.stringify({ ...data, savedAt: Date.now(), appVersion: self.APP_VERSION })); return true; } catch { return false; }
}

export function clearSave(id) {
  try { localStorage.removeItem(PREFIX + id); } catch { /* rien à faire */ }
}

/** Partie en cours d'une campagne (une seule à la fois : la bataille suivante dépend de son résultat). */
export const campaignSaves = (campaignId) => listSaves().filter((s) => s.campaign?.id === campaignId);
