// Fiches de règles en français (écusson d'une unité, hexagone du plateau).
// Les textes sont construits à partir des attributs du moteur (terrains.js, badges.js, rules.* du scénario) :
// ils disent ce que le jeu applique vraiment. Aucune dépendance au rendu ni au DOM (testé dans test/rules-text.test.js).

import { TERRAINS, OBSTACLES } from '../engine/data/terrains.js';
import { BADGES, DEFAULT_FIGURES } from '../engine/data/badges.js';

const TYPE_FR = { infantry: 'Infanterie', armor: 'Blindés', artillery: 'Artillerie' };
const AGAINST = { infantry: "l'infanterie", armor: 'les blindés' };
const CAMP = { allies: 'Alliés', axis: 'Allemands' };
const s = (n) => (n > 1 ? 's' : '');
const hexes = (n) => `${n} hexagone${s(n)}`;

// ---------------------------------------------------------------- unités
/** Dés lancés à chaque distance : « 3 au contact, 2 à 2 hexagones… ». */
function diceLine(game, u) {
  const mountain = game._mountainArtillery(u);
  const parts = [];
  for (let d = 1; d <= game.range(u); d++) {
    const n = mountain ? [0, 3, 3, 2, 2, 1, 1, 1][d] : game.baseDice(u.type, d, u.badge);
    if (n > 0) parts.push(d === 1 ? `${n} au contact` : `${n} à ${d}`);
  }
  return `Dés selon la distance en hexagones : ${parts.join(', ')}.`;
}

function moveLine(game, u) {
  const B = BADGES[u.badge] ?? {};
  if (u.type === 'artillery' && game._inBunker(u)) return 'Posée dans un bunker : elle ne peut pas se déplacer.';
  // déplacement normal, sans l'effet de la carte jouée ce tour-ci
  const n = game.movementAllowance({ ...u, noMove: false, infiltrator: false, artyCard: false, assault: false });
  if (u.type === 'artillery' || B.moveOrFight) return `Se déplace de ${hexes(n)}${n > 1 ? ' au maximum' : ''} OU combat.`;
  if (u.type === 'armor' || B.moveAndFight) return `Se déplace de ${hexes(n)} au maximum et peut combattre.`;
  return `Se déplace d'1 hexagone et peut combattre, ou de ${hexes(n)} sans combattre.`;
}

/** Règles d'une unité (type, spécialité de l'écusson, règles de nation du scénario). */
export function unitRules(game, u) {
  const B = BADGES[u.badge] ?? {};
  const r = game.scenario.rules ?? {};
  const out = [moveLine(game, u), diceLine(game, u)];
  const std = DEFAULT_FIGURES[u.type];
  if (u.maxFigs !== std) out.unshift(`Effectif complet : ${u.maxFigs} figurine${s(u.maxFigs)} au lieu de ${std}.`);
  if (B.ignoreEnterNoCombat) out.push("Peut combattre juste après être entrée dans un terrain qui l'interdit (forêt, village, bocage…).");
  if (u.type === 'artillery' || (B.noLOS && B.ignoreTerrain)) out.push('Tire sans ligne de mire et ignore les protections du terrain.');
  for (const t of B.starHits ?? []) out.push(`Une étoile touche aussi ${AGAINST[t]}.`);
  const sym = { infantry: 'soldat ou grenade', armor: 'char ou grenade', artillery: 'grenade seulement' }[u.type];
  out.push(`Quand elle est attaquée, elle perd une figurine par symbole ${sym}.`);
  if (game._isItalian(u)) out.push('Armée italienne : retraite de 1 à 3 hexagones par drapeau.');
  else if (B.retreatPerFlag > 1) out.push(`Retraite : jusqu'à ${hexes(B.retreatPerFlag)} par drapeau, au choix.`);
  else out.push('Retraite : 1 hexagone par drapeau.');
  if (u.type === 'artillery' || B.noTakeGround) out.push('Ne fait pas de prise de terrain.');
  else if (u.type === 'armor') out.push("Après un combat au contact, si l'hexagone se vide : prise de terrain, puis percée (un second combat)" + (r.desert ? ", avec 1 hexagone d'avance en plus dans le désert." : '.'));
  else out.push("Après un combat au contact, si l'hexagone se vide : prise de terrain possible.");
  // règles de nation
  if (game._isJapInf(u)) {
    out.push('Infanterie japonaise : ignore 1 drapeau.');
    out.push('Infanterie japonaise : 1 dé de plus au contact tant que son effectif est complet.');
    out.push('Infanterie japonaise : peut avancer de 2 hexagones puis combattre, au contact seulement (Banzaï).');
  }
  if (game._isItalian(u) && u.type === 'artillery') out.push('Artillerie italienne : ignore 1 drapeau.');
  if (game._isBcf(u)) out.push('Flegme britannique : réduite à 1 figurine par un combat au contact, sans devoir reculer, elle riposte avec 1 dé.');
  if (game._isFrenchInf(u)) out.push("Furia Francese : au lieu de prendre le terrain, peut attaquer une autre unité au contact avec 1 dé, sans tenir compte du terrain (une fois par tour).");
  return out;
}

const unitTitle = (u) => TYPE_FR[u.type] + (u.badge ? ` — ${BADGES[u.badge].name}` : '');

/** Fiche ouverte par l'écusson : d'abord ce qui diffère d'une unité ordinaire du même type, puis le reste. */
export function badgeSheet(game, u) {
  const plain = new Set(unitRules(game, { ...u, badge: null, maxFigs: DEFAULT_FIGURES[u.type] }));
  const lines = unitRules(game, u);
  const special = lines.filter((l) => !plain.has(l));
  if (!special.length) special.push("Aucune différence avec une unité ordinaire dans ce scénario.");
  return { title: `${BADGES[u.badge].name} (${TYPE_FR[u.type].toLowerCase()})`, sections: [
    { title: "Ce que change l'écusson", lines: special },
    { title: 'Règles communes', lines: lines.filter((l) => plain.has(l)) },
  ] };
}

// ---------------------------------------------------------------- terrain
const defenseLine = (d) => (d.infantry === d.armor
  ? `Protection : −${d.infantry} dé${s(d.infantry)} contre l'infanterie et les blindés (l'artillerie n'est pas gênée).`
  : `Protection : −${d.infantry} dé${s(d.infantry)} contre l'infanterie, −${d.armor} dé${s(d.armor)} contre les blindés (l'artillerie n'est pas gênée).`);

function terrainRules(game, cell) {
  const T = TERRAINS[cell.terrain];
  const r = game.scenario.rules ?? {};
  const out = [];
  const blocked = game._blocked(cell);
  if (blocked) out.push(T.impassableUnless === 'bridge' && !cell.impassable ? 'Infranchissable, sauf par un pont.' : 'Infranchissable.');
  else if (cell.ford) out.push('Franchissable à gué : on doit s\'arrêter en y entrant.');
  else if (T.impassableUnless === 'bridge') out.push('Franchissable ici grâce au pont.');
  if (T.isSea) out.push("On s'y déplace d'1 hexagone par tour.", 'Une unité en mer ne peut pas combattre.', 'On ne peut pas battre en retraite vers la mer.');
  if (T.isBeach) out.push('2 hexagones de déplacement au maximum.');
  if (T.stopOnEnter) out.push("L'unité qui y entre doit s'arrêter.");
  if (T.stopTypes) out.push("Les blindés et l'artillerie qui y entrent doivent s'arrêter.");
  if (T.noCombatOnEnter) out.push("L'unité qui y entre ne peut pas combattre ce tour-ci (sauf Résistance et troupes à skis).");
  if (T.jungle) out.push("On ne peut combattre en y entrant que si l'on vient d'un hexagone voisin.");
  if (T.enterOnlyFromStart) out.push("On n'y entre que depuis un hexagone voisin, occupé au début du déplacement.");
  if (T.leaveStops) out.push("On n'en sort que d'1 hexagone.");
  if (T.mountain) {
    out.push("Seule l'infanterie peut y entrer, depuis une colline ou une montagne voisine ; elle en sort de la même façon.");
    out.push("Pas de protection contre un attaquant placé sur la même chaîne de montagnes.");
    out.push("Une artillerie placée ici tire à 7 hexagones.");
  }
  if (T.iceDice) out.push(`En y entrant (ou en y reculant), on lance ${T.iceDice} dés : une figurine perdue par étoile.`);
  if (T.road) out.push('Une unité qui part d\'une route et reste dessus avance d\'1 hexagone de plus.');
  if (cell.cliff) out.push("Falaise : depuis la plage ou la mer, y monter compte pour 2 hexagones ; les blindés ne peuvent pas.");
  if (T.hillAdvantage && r.highHills) out.push("Colline haute : y monter compte pour 2 hexagones, 1 seul de colline à colline.");
  if (T.defense && !blocked) out.push(defenseLine(T.defense));
  if (T.hillAdvantage && !blocked) out.push("Protection : −1 dé contre l'infanterie et les blindés qui n'attaquent pas depuis une colline (l'artillerie n'est pas gênée).");
  if (T.armorAttackPenalty) out.push(`Les blindés qui attaquent depuis cet hexagone lancent ${T.armorAttackPenalty} dés de moins.`);
  if (T.ignoreFirstFlag) out.push("L'unité qui l'occupe ignore 1 drapeau.");
  if (cell.terrain === 'river' && r.noInfantryFireAcrossRiver) out.push("Règle du scénario : l'infanterie ne peut pas tirer par-dessus, sauf au contact.");
  if (cell.terrain === 'hill' && r.artilleryNoFireOverHills) out.push("Règle du scénario : l'artillerie ne peut pas tirer par-dessus.");
  if (T.blocksLOS === true) out.push('Bloque la ligne de mire.');
  if (T.blocksLOS === 'unlessViewerOnHill') out.push('Bloque la ligne de mire, sauf pour une unité placée sur une colline.');
  if (T.blocksLOS === 'unlessSameMassif') out.push("Bloque la ligne de mire, sauf entre montagnes d'une même chaîne.");
  if (!out.length) out.push('Aucun effet : déplacement, combat et ligne de mire normaux.');
  return out;
}

// ---------------------------------------------------------------- particularités
function obstacleRules(game, cell, name, camp) {
  const O = OBSTACLES[name];
  const r = game.scenario.rules ?? {};
  const out = [];
  if (O.infantryOnly) out.push("Seule l'infanterie peut y entrer.");
  if (name === 'bunker' && r.bunkerSide) out.push(`Règle du scénario : seuls les ${camp[r.bunkerSide]} peuvent l'occuper.`);
  if (name === 'bunker' || name === 'casemate') out.push("Une artillerie placée dedans ne peut ni se déplacer ni reculer.");
  if (O.stopOnEnter) out.push("L'unité qui y entre doit s'arrêter.");
  if (name === 'barbed') {
    out.push("L'infanterie arrêtée dedans attaque avec 1 dé de moins ; elle peut enlever les barbelés au lieu de combattre.");
    out.push('Les blindés qui y entrent les détruisent.');
  }
  if (name === 'mines') {
    const m = game.mines?.[`${cell.x},${cell.y}`];
    out.push(`En s'y arrêtant, une unité ${r.mines ? `ennemie des ${camp[r.mines]} ` : ''}révèle le jeton et lance autant de dés : une figurine perdue par grenade ou par symbole de l'unité.`);
    out.push(m?.shown ? `Jeton révélé : ${m.v} dé${s(m.v)}.` : 'Jeton encore caché (il peut être un leurre).');
    out.push('Sans effet sur une unité qui bat en retraite.');
  }
  if (name === 'bridge') {
    out.push(cell.terrain === 'river' ? 'Permet de franchir la rivière.' : 'Se traverse normalement.');
    if (r.bridgeEntries) out.push("Règle du scénario : on n'entre sur le pont et on n'en sort que par ses hexagones d'accès.");
  }
  if (O.defense) out.push(defenseLine(O.defense));
  if (O.ignoreFirstFlag) out.push("L'unité qui l'occupe ignore 1 drapeau.");
  if (O.removeOnLeave) out.push("Retirés dès que l'unité quitte l'hexagone.");
  if (O.blocksLOS) out.push('Bloque la ligne de mire.');
  return out;
}

/** Texte d'un objectif à médaille (briefing et fiche d'un hexagone). */
export function objectiveText(o, camp = CAMP) {
  const n = o.medals > 1 ? `${o.medals} médailles` : '1 médaille';
  const nh = o.hexes?.length ?? 1;
  const cond = o.majority ? `la majorité des ${nh} hexagones` : (o.count > 1 ? `${o.count} des ${nh} hexagones` : (nh > 1 ? 'un des hexagones' : "l'hexagone"));
  const kind = (o.permanent ? 'définitive' : (o.most ? `tant que ce camp tient plus de ces ${nh} hexagones que l'adversaire` : `tant que ${cond} ${o.majority || o.count > 1 ? 'sont tenus' : 'est tenu'}`)) + (o.turnStart ? ', gagnée au début de votre tour' : '');
  return `${o.name} : ${n} pour les ${camp[o.side]} (${kind})`;
}

function scenarioLines(game, x, y, camp) {
  const r = game.scenario.rules ?? {};
  const out = [];
  for (const o of game.objectives) {
    if (!(o.hexes ?? [o]).some((h) => h.x === x && h.y === y)) continue;
    out.push(objectiveText(o, camp) + (game.objectivesHeld(o.side).includes(o) ? ' — tenu.' : '.'));
  }
  if (r.exit && game.isExitHex(x, y, r.exit.side)) {
    out.push(`Sortie : une unité des ${camp[r.exit.side]} peut quitter le plateau par ici et rapporte ${r.exit.medals > 1 ? `${r.exit.medals} médailles` : '1 médaille'}`
      + (r.exit.fullStrengthOnly ? ', si son effectif est complet' : '') + (r.exit.startOnly ? '. Elle doit commencer son tour sur cet hexagone.' : '.'));
  }
  const w = r.instantWin;
  if (w?.hexes.some(([a, b]) => a === x && b === y)) out.push(`Les ${camp[w.side]} gagnent aussitôt s'ils tiennent ${w.count} des ${w.hexes.length} hexagones désignés par le scénario à la fin de leur tour.`);
  const ra = r.reconAirstrike;
  if (ra && ra.x === x && ra.y === y) out.push(`Tant que les ${camp[ra.side]} tiennent cet hexagone, ils peuvent jouer une Reconnaissance comme une Attaque aérienne.`);
  return out;
}

/** Fiche complète d'un hexagone : terrain, particularités, objectifs, unité. */
export function hexSheet(game, x, y, camp = CAMP) {
  const cell = game.cell(x, y);
  const T = TERRAINS[cell.terrain];
  const name = cell.cliff ? `${T.name} (falaise)` : T.name;
  const sections = [{ kind: 'terrain', title: `Terrain : ${name}`, lines: terrainRules(game, cell) }];
  const obstacles = [...new Set(cell.obstacles)];
  for (const o of obstacles) sections.push({ kind: 'obstacle', title: OBSTACLES[o].name, lines: obstacleRules(game, cell, o, camp) });
  const covers = (T.defense || T.hillAdvantage ? 1 : 0) + obstacles.filter((o) => OBSTACLES[o].defense).length;
  if (covers > 1) sections.at(-1).lines.push("Les protections du terrain et de l'obstacle ne s'additionnent pas : la meilleure compte.");
  const sc = scenarioLines(game, x, y, camp);
  if (sc.length) sections.push({ kind: 'scenario', title: 'Objectif du scénario', lines: sc });
  const u = game.unitAt(x, y);
  if (u) {
    const state = [`${u.figs} figurine${s(u.figs)} sur ${u.maxFigs}.`];
    if (u.medalValue > 1) state.push(`L'éliminer rapporte ${u.medalValue} médailles.`);
    sections.push({ kind: 'unit', unit: u, title: `Unité (${camp[u.side]}) : ${unitTitle(u)}`, lines: [...state, ...unitRules(game, u)] });
  }
  return { title: [name, ...obstacles.map((o) => OBSTACLES[o].name)].join(' + '), sections };
}
