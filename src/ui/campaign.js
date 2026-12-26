// Menu, format « Série » : page d'une campagne (batailles, résultats, points, avantage de la prochaine bataille).

import { CAMPAIGNS, campaignById, currentGain, loadCampaigns, saveCampaign, scoreOf, verdictOf } from '../campaign.js';
import { campaignSaves, clearSave } from '../save.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
export { CAMPAIGNS };

/** Remplit la liste de l'étape 2 avec la campagne ; `onPlay(scénario, {id, results})` prépare la bataille suivante. */
export function renderCampaign(camp, scenarios, h) {
  const { onPlay, onResume, onChange } = h;
  const box = $('menu-scenarios'), results = loadCampaigns()[camp.id]?.results ?? [], n = results.length, score = scoreOf(camp, results);
  $('menu-coll-name').textContent = camp.name;
  box.textContent = '';
  box.append(el('p', 'hint', camp.intro));
  camp.steps.forEach((step, i) => {
    const s = scenarios.find((q) => q.id === step.scenario), r = results[i];
    const row = el('div', `scn camp-step${r ? ' done' : i === n ? ' now' : ''}`);
    row.append(el('b', null, `${i + 1}. ${s?.name ?? step.scenario}`));
    row.append(el('small', null, r ? `${r.winner === 'allies' ? '🟢' : '🔵'} Victoire : ${camp.sides[r.winner]} — médailles ${r.medals.allies} – ${r.medals.axis}` : i === n ? 'Prochaine bataille' : 'À venir'));
    const g = r && step.gain?.[r.winner];
    if (g) row.append(el('small', null, `Avantage : ${g.text}`));
    box.append(row);
  });
  if (n) {
    const facts = el('div', 'camp-score');
    for (const k of ['allies', 'axis']) { const p = score[k]; facts.append(el('p', null, `${camp.sides[k]} : ${p.total} point${p.total > 1 ? 's' : ''} (médailles ${p.medals}${p.objectives ? `, objectifs ${p.objectives}` : ''}, bonus ${p.bonus})`)); }
    box.append(facts);
  }
  if (n < camp.steps.length) {
    const g = currentGain(camp, results);
    if (g) box.append(el('p', 'hint', `Pour cette bataille, ${camp.sides[g.side]} : ${g.text}`));
    const save = campaignSaves(camp.id).find((s) => s.campaign.results.length === n); // bataille déjà commencée
    const go = el('button', 'primary go', save ? `▶ Reprendre la bataille ${n + 1} (tour ${save.turnCount})` : n ? `▶ Jouer la bataille ${n + 1}` : '▶ Commencer la campagne');
    go.onclick = () => save ? onResume(save) : onPlay(scenarios.find((q) => q.id === camp.steps[n].scenario), { id: camp.id, results });
    box.append(go);
  } else {
    const v = verdictOf(score);
    box.append(el('h3', null, v.winner ? `${v.degree} : ${camp.sides[v.winner]}` : v.degree));
    if (v.winner) box.append(el('p', null, camp.end[v.winner]));
  }
  if (n || campaignSaves(camp.id).length) {
    const again = el('button', null, 'Recommencer la campagne depuis le début');
    again.onclick = () => { if (confirm('Effacer les résultats et la bataille en cours de cette campagne, et recommencer ?')) { saveCampaign(camp.id, null); for (const s of campaignSaves(camp.id)) clearSave(s.id); onChange?.(); renderCampaign(camp, scenarios, h); } };
    box.append(again);
  }
}

/** Écran de fin d'une bataille de campagne. */
export function campaignEndText(campaign, message) {
  const camp = campaignById(campaign.id), results = loadCampaigns()[campaign.id]?.results ?? [], score = scoreOf(camp, results), last = results.length >= camp.steps.length;
  const r = results.at(-1), g = r && camp.steps[results.length - 1].gain?.[r.winner], v = last && verdictOf(score);
  return { title: undefined, urgent: true, send: last ? 'Voir le bilan de la campagne ›' : 'Suite de la campagne ›',
    text: `${message}\nCampagne : ${camp.sides.allies} ${score.allies.total} – ${score.axis.total} ${camp.sides.axis}.${last ? `\n${v.degree}${v.winner ? ` : ${camp.sides[v.winner]}` : ''}.` : g ? `\nAvantage pour la prochaine bataille : ${g.text}` : ''}` };
}
