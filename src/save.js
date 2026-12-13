// Sauvegarde de la partie en cours dans le navigateur (localStorage). Une seule partie enregistrée.
// Tout est protégé par try/catch : sans stockage disponible, le jeu fonctionne simplement sans sauvegarde.

const KEY = 'm44save';

/** @returns {null | {scenarioId, scenarioName, hotseat, humanSide, aiSide, modules, seed, state, savedAt, turnCount, appVersion}} */
export function loadSave() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    return s?.state?.v === 1 && s.scenarioId ? s : null;
  } catch { return null; }
}

export function writeSave(data) {
  try { localStorage.setItem(KEY, JSON.stringify({ ...data, savedAt: Date.now(), appVersion: self.APP_VERSION })); return true; } catch { return false; }
}

export function clearSave() {
  try { localStorage.removeItem(KEY); } catch { /* rien à faire */ }
}
