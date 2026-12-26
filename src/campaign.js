// Campagnes : plusieurs scénarios joués à la suite, chaque victoire donnant un avantage pour la bataille suivante.
// Vercors : « mm_cb1_vercors_fr.pdf », p. 2 (points) et p. 4-5 (feuilles de route). Degrés de victoire : Campaign Book vol. 1, p. 6-7.
//
// Une campagne en cours : { id, results: [{ winner, medals: {allies, axis}, objectives: {allies, axis} }] } (localStorage).
// `gain` : ce que le vainqueur reçoit pour la bataille suivante.
//   place : à placer par ce joueur avant la bataille (voir _initSetup dans special-rules.js)
//   villages : obstacle posé dans chaque village ; at : unité posée sur un hexagone précis ; paradrop : parachutage

const RES = { type: 'infantry', badge: 'resistance', nation: 'fr' }, GENIE = { type: 'infantry', badge: 'engineer' };
export const CAMPAIGNS = [{
  id: 'vercors', name: 'Bataille du Vercors', tag: '29 janvier - 23 juillet 1944',
  intro: 'Cinq batailles à la suite entre la Résistance et l\'armée allemande. Chaque victoire rapporte un avantage pour la bataille suivante. À la fin, on compte les points : 1 par médaille, 1 de plus par médaille-objectif, et un bonus par bataille gagnée.',
  sides: { allies: 'Résistants', axis: 'Allemands' },
  steps: [
    { scenario: 'maquis-de-malleval', bonus: { allies: 1, axis: 1 }, gain: {
      allies: { text: '3 champs de mines (tirés au hasard) et 4 barbelés à placer sur des hexagones libres.', place: [{ kind: 'mines', n: 3 }, { kind: 'barbed', n: 4 }] },
      axis: { text: 'Une unité de blindés en renfort sur la ligne de départ.', place: [{ kind: 'unit', n: 1, unit: { type: 'armor' } }] } } },
    { scenario: 'saint-nizier', bonus: { allies: 2, axis: 1 }, gain: {
      allies: { text: 'Des sacs de sable dans chaque village.', villages: 'sandbags' },
      axis: { text: 'Un parachutage supplémentaire au deuxième tour.', paradrop: { side: 'axis', count: 4, turn: 2 } } } },
    { scenario: 'assaut-vassieux', bonus: { allies: 1, axis: 1 }, gain: {
      allies: { text: 'Une unité de Résistants en renfort dans la chapelle.', at: { x: 7, y: 7, unit: RES } },
      axis: { text: 'Une unité du Génie en renfort sur la ligne de départ.', place: [{ kind: 'unit', n: 1, unit: GENIE }] } } },
    { scenario: 'valchevriere', bonus: { allies: 2, axis: 1 }, gain: {
      allies: { text: 'Une unité de Résistants en renfort sur la ligne de départ.', place: [{ kind: 'unit', n: 1, unit: RES }] },
      axis: { text: 'Une unité du Génie en renfort sur la ligne de départ.', place: [{ kind: 'unit', n: 1, unit: GENIE }] } } },
    { scenario: 'defense-des-pas', bonus: { allies: 1, axis: 1 } },
  ],
  end: { allies: 'La flamme de la Résistance continuera de briller dans le Vercors !', axis: 'Le Vercors est tombé, mais il a coûté cher à la 157e division.' },
}];
export const campaignById = (id) => CAMPAIGNS.find((c) => c.id === id) ?? null;

/** Avantage gagné à la bataille précédente : { side, ...gain } ou null. */
export function currentGain(camp, results) {
  const last = results.at(-1), gain = last && camp.steps[results.length - 1]?.gain?.[last.winner];
  return gain ? { side: last.winner, ...gain } : null;
}

/** Scénario de la bataille en cours, avec l'avantage gagné à la précédente (le fichier d'origine n'est pas modifié). */
export function prepareScenario(scenario, camp, results) {
  const g = currentGain(camp, results);
  if (!g) return scenario;
  const sc = JSON.parse(JSON.stringify(scenario));
  sc.rules ??= {};
  if (g.villages) for (const h of sc.hexes) if (h.terrain === 'village' && !h.obstacles?.includes(g.villages)) h.obstacles = [...(h.obstacles ?? []), g.villages];
  if (g.at) sc.units.push({ id: 'renfort', side: g.side, x: g.at.x, y: g.at.y, ...g.at.unit });
  if (g.paradrop) sc.paradrop = g.paradrop;
  if (g.place) {
    sc.setup = g.place.map((p) => ({ ...p, side: g.side }));
    if (g.place.some((p) => p.kind === 'mines')) sc.rules.mines ??= g.side;
  }
  for (const s of ['allies', 'axis']) sc.briefing?.[s]?.push(s === g.side ? `Avantage de campagne : ${g.text}` : `L'adversaire reçoit un avantage de campagne : ${g.text}`);
  return sc;
}

/** Résultat d'une bataille terminée. */
export const resultOf = (game) => {
  const per = (f) => ({ allies: f('allies'), axis: f('axis') });
  return { winner: game.winner, medals: per((s) => game.medalCount(s)), objectives: per((s) => game.objectivesHeld(s).reduce((n, o) => n + o.medals, 0)) };
};

/** Points de victoire de chaque camp : { medals, objectives, bonus, total }. */
export function scoreOf(camp, results) {
  const out = {};
  for (const s of ['allies', 'axis']) {
    const medals = results.reduce((n, r) => n + r.medals[s], 0), objectives = results.reduce((n, r) => n + (r.objectives?.[s] ?? 0), 0);
    const bonus = results.reduce((n, r, i) => n + (r.winner === s ? camp.steps[i].bonus[s] : 0), 0);
    out[s] = { medals, objectives, bonus, total: medals + objectives + bonus };
  }
  return out;
}

/** Vainqueur de la campagne et degré de victoire. */
export function verdictOf(score) {
  const a = score.allies.total, x = score.axis.total;
  if (a === x) return { winner: null, degree: 'Égalité : aucun camp n\'a rempli sa mission' };
  const hi = Math.max(a, x), lo = Math.min(a, x);
  return { winner: a > x ? 'allies' : 'axis', degree: hi >= 2 * lo ? 'Victoire décisive' : hi - lo > 3 ? 'Victoire majeure' : 'Victoire mineure' };
}

// ---------------------------------------------------------------- enregistrement
const KEY = 'm44campaigns';
export function loadCampaigns() { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } }
export function saveCampaign(id, results) {
  try { const all = loadCampaigns(); if (results) all[id] = { id, results }; else delete all[id]; localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* stockage indisponible */ }
}
