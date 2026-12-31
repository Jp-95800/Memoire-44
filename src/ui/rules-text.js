// Fiches de règles en français (écusson d'une unité, hexagone du plateau).
// Les textes sont construits à partir des attributs du moteur (terrains.js, badges.js, rules.* du scénario) :
// ils disent ce que le jeu applique vraiment. Aucune dépendance au rendu ni au DOM (testé dans test/rules-text.test.js).

import { neighbors } from '../engine/hex.js';
import { TERRAINS, OBSTACLES } from '../engine/data/terrains.js';
import { BADGES, DEFAULT_FIGURES } from '../engine/data/badges.js';
import { PLANES, AIR_MOVE } from '../engine/data/air-deck.js';

const TYPE_FR = { infantry: 'Infanterie', armor: 'Blindés', artillery: 'Artillerie' };
const AGAINST = { infantry: "l'infanterie", armor: 'les blindés', artillery: "l'artillerie" };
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
  if (game.isAboard(u)) return "À bord d'une barge : 2 hexagones au maximum en mer. Elle s'arrête à la côte, où l'unité débarque sans combattre ce tour-ci.";
  const n = game.movementAllowance({ ...u, noMove: false, infiltrator: false, artyCard: false, assault: false });
  if (B.naval) return 'Navigue seulement en pleine mer, jamais à côté de la côte : 2 hexagones au maximum, et peut tirer.';
  if (B.noFight) return `Se déplace de ${hexes(n)} au maximum${B.roadBonus ? ` (${B.roadBonus} de plus en restant sur une route)` : ''}. Ne combat pas.`;
  if (B.mobile) return `Se déplace d'1 hexagone et peut combattre, ou de ${hexes(n)} sans combattre.`;
  if (u.type === 'artillery' || B.moveOrFight) return `Se déplace de ${hexes(n)}${n > 1 ? ' au maximum' : ''} OU combat.`;
  if (u.type === 'armor' || B.moveAndFight) return `Se déplace de ${hexes(n)} au maximum et peut combattre.`;
  return `Se déplace d'1 hexagone et peut combattre, ou de ${hexes(n)} sans combattre.`;
}

/** Règles d'une unité (type, spécialité de l'écusson, règles de nation du scénario). */
export function unitRules(game, u) {
  const B = BADGES[u.badge] ?? {};
  const r = game.scenario.rules ?? {};
  const out = [moveLine(game, u)];
  if (!B.noFight) out.push(diceLine(game, u));
  const std = DEFAULT_FIGURES[u.type];
  if (u.maxFigs !== std) out.unshift(`Effectif complet : ${u.maxFigs} figurine${s(u.maxFigs)} au lieu de ${std}.`);
  if (B.ignoreEnterNoCombat) out.push("Peut combattre juste après être entrée dans un terrain qui l'interdit (forêt, village, bocage…).");
  if (B.needsLOS) out.push('Doit voir sa cible (ligne de mire), mais ignore les protections du terrain.');
  else if (u.type === 'artillery' || (B.noLOS && B.ignoreTerrain)) out.push('Tire sans ligne de mire et ignore les protections du terrain.');
  for (const t of B.starHits ?? []) out.push(`Une étoile touche aussi ${AGAINST[t]}${B.starStill ? ", si l'unité ne s'est pas déplacée ce tour-ci" : ''}.`);
  if (B.still?.dice) out.push(`Sans se déplacer : tire jusqu'à ${hexes(B.still.dice.length - 1)} (${B.still.dice.slice(1).join(', ')} dés), sans ligne de mire et sans tenir compte du terrain.`);
  else if (B.still) out.push("Sans se déplacer : ignore les protections du terrain de sa cible.");
  if (B.closeDefense === 0) out.push('Au contact : ignore les protections du terrain et des obstacles.');
  else if (B.closeDefense) out.push(`Au contact : le terrain ne lui retire jamais plus de ${B.closeDefense} dé.`);
  if (B.closeAsInfantry) out.push("Au contact : le terrain lui retire des dés comme à l'infanterie, pas comme aux blindés.");
  if (B.funnies && !B.layBridge && !B.asPlain && !B.petard && !B.clearsMines) out.push('Char spécial : reçoit un accessoire avant la bataille.');
  if (B.layBridge) out.push(`Pose un pont, une fois par partie, sur une rivière voisine pendant les déplacements ; l'unité ne combat pas ce tour-ci${u.bridgeLaid ? ' (pont déjà posé)' : ''}.`);
  if (B.asPlain) out.push(`${B.asPlain.includes('ford') ? 'Gués et embouchures' : 'Plages, marais et barbelés'} : elle les traverse et y combat comme en plaine${B.asPlain.includes('barbed') ? ', et enlève les barbelés traversés' : ''}.`);
  if (B.petard) out.push("Au contact d'un bunker : 1 dé de plus, et une étoile détruit le bunker. Peut aussi attaquer un bunker vide.");
  if (B.clearsMines === 'free') out.push('Champ de mines : le retire en y entrant, sans explosion, et peut encore combattre.');
  else if (B.clearsMines) out.push('Champ de mines : le retire en y entrant, sans explosion, mais ne combat pas ce tour-ci.');
  if (B.targetMarker) out.push("Une cible touchée qui reste en place reçoit un jeton : +1 dé contre elle pour toute artillerie lourde, tant que ni la cible ni l'artillerie ne bougent.");
  if (B.flagsNotIgnored) out.push('Obus incendiaires : la cible ne peut ignorer aucun drapeau.');
  if (B.noCover) out.push('Aucun terrain ne la protège.');
  if (B.support) out.push(`À sa ${B.support}e perte, la figurine de soutien et l'écusson sont retirés : l'unité redevient ordinaire (${DEFAULT_FIGURES[u.type]} figurines au complet).`);
  if (B.command) out.push('Quand vous jouez une carte Section qui couvre sa section, vous y activez 1 unité de plus.');
  if (B.resupply) {
    out.push(r.noResupply ? 'Dans ce scénario, ne peut pas renforcer une autre unité.' : "Pendant les combats, peut rendre 1 figurine à une unité amie voisine qui a subi des pertes : le véhicule quitte alors le plateau, sans médaille, et l'unité renforcée ne combat pas ce tour-ci.");
    out.push('Trois véhicules détruits rapportent 1 médaille.');
  }
  const sym = { infantry: 'soldat ou grenade', armor: 'char ou grenade', artillery: 'grenade seulement' }[u.type];
  if (B.tough) out.push(`Difficile à détruire : chaque dé qui la touche (${sym}) est relancé, et il faut alors une grenade. Les drapeaux ne la font pas reculer.`);
  else out.push(`Quand elle est attaquée, elle perd une figurine par symbole ${sym}.`);
  if (B.naval) out.push('Ignore le premier drapeau ; les suivants la font reculer en pleine mer.', "Pas activée par « Tir d'artillerie » ; par « Action héroïque », seulement avec une étoile. Ne peut pas être réparée.");
  if (r.lowVisibility && u.type !== 'artillery' && !B.sniper) out.push("Visibilité réduite : à distance, le symbole de l'unité ne la touche pas (seulement la grenade).");
  if (B.sniper) out.push('Ne peut pas attaquer les blindés.', "N'est touché que par une grenade (et par une étoile quand elle touche l'infanterie : attaque aérienne, mitrailleuse, autre tireur d'élite).");
  if (B.noMedal) out.push("L'éliminer ne rapporte pas de médaille.");
  if (u.hero) out.push('Commandant héroïque : 1 dé de plus et 1 drapeau ignoré. Si l\'unité est éliminée, 2 dés : une étoile donne 1 médaille de plus à l\'ennemi, sinon il rejoint l\'infanterie amie la plus proche.');
  if (game._train(u)) out.push('Train : la locomotive et son wagon s\'activent ensemble, depuis la section de l\'un ou de l\'autre, et roulent de 1 à 3 hexagones sur la voie, en avant ou en arrière.', 'Il ignore le premier drapeau, puis recule d\'1 hexagone le long de la voie par drapeau. À la 3e perte, le wagon est détruit ; à la 4e, la locomotive (1 médaille).');
  if (game._train(u) && r.train?.cargo) out.push('Train de ravitaillement : quand la locomotive atteint la gare, les unités transportées descendent à côté du train. Elles ne bougent ni ne combattent ce tour-là.');
  if (u.gun) out.push('Train blindé : le canon du wagon tire comme une artillerie, même après un déplacement.');
  if (u.fixed) out.push('Position fixe : ne se déplace jamais et ne bat pas en retraite (1 perte par drapeau).');
  if (u.ignoreFlag) out.push('Équipage hors pair : ignore le premier drapeau.');
  if (u.noBattle) out.push('Prête à être évacuée : elle ne combat pas.');
  if (u.waitKills) out.push(`En réserve : on ne peut l'activer qu'après avoir éliminé ${u.waitKills} unités ennemies (${Math.min(game._kills(u.side), u.waitKills)} pour l'instant).`);
  if (u.bunkerFalls) out.push('Si elle est éliminée, son bunker est retiré.');
  if (u.onlySection) out.push(`Embrasure : elle ne tire que sur des cibles de la section ${{ left: 'gauche', center: 'du centre', right: 'droite' }[u.onlySection]} du plateau.`);
  if (u.groupMedal || u.group) out.push(`Quand toutes les unités de ce groupe sont éliminées : ${u.groupMedal ?? 1} médaille à l'ennemi.`);
  if (u.noExit) out.push('Ne peut pas sortir par les hexagones de sortie.');
  if (B.craft) out.push(`Embarcation : en mer seulement. Une infanterie de 1 ou 2 soldats, voisine, y monte quand l'embarcation touche la plage ; si vous l'activez au tour suivant, elle évacue les soldats (1 médaille définitive) puis revient à sa place.${u.cargo ? ' Des soldats sont à bord.' : ''}`, "Une étoile d'une Attaque aérienne la touche aussi. Si un drapeau la chasse du plateau, elle est perdue.");
  if (B.disguise) out.push(u.disguised ? "Déguisés : 3 commandos et 1 soldat ennemi. Quand ils sont touchés, l'adversaire relance 1 dé : un soldat, et les pertes comptent (le soldat ennemi est retiré) ; sinon, aucune perte. Dès qu'ils combattent, le soldat ennemi est retiré." : 'Découverts : ils se battent comme une infanterie d\'élite.');
  if (r.orderNation === u.side && u.nation) out.push('Commandement partagé : à chaque tour, on n\'active que les unités d\'une seule nation.');
  if (r.artilleryLOS && u.type === 'artillery') out.push('Règle du scénario : elle doit voir sa cible.');
  if (u.medalPerHit) out.push('Chaque perte subie rapporte aussitôt 1 médaille à l\'ennemi.');
  if (game._gurkha(u)) out.push('Gurkhas : 1 dé de plus au contact, riposte comprise.');
  if (r.smoke === u.side && u.type === 'artillery' && !B.naval) out.push('Peut tirer un écran de fumée au lieu de combattre : 3 hexagones voisins à portée, qui bloquent la vue jusqu\'à la fin de votre prochain tour.');
  if (u.boat) out.push('Canots : elle peut entrer sur une rivière (elle s\'y arrête), y combat avec 1 dé de moins et n\'y recule pas (1 perte par drapeau). Les canots sont abandonnés sur l\'autre rive.');
  if (B.starVulnerable) out.push("Une étoile la touche aussi, sauf si l'attaque vient de l'infanterie.");
  if (B.tough || B.naval) { /* pas de retraite ordinaire */ }
  else if (game.scenario.rules?.retreatAnyDir?.some((d) => d.side === u.side && (!d.badge || d.badge === u.badge))) out.push('Retraite : 1 hexagone par drapeau, dans la direction de votre choix.');
  else if (game._isItalian(u)) out.push('Armée italienne : retraite de 1 à 3 hexagones par drapeau.');
  else if (B.retreatPerFlag > 1) out.push(`Retraite : jusqu'à ${hexes(B.retreatPerFlag)} par drapeau, au choix.`);
  else out.push('Retraite : 1 hexagone par drapeau.');
  if (B.overrun === 'any') out.push("Après un combat au contact, si l'hexagone se vide : prise de terrain, puis percée (un second combat), comme les blindés.");
  else if (B.tough && u.type === 'infantry') out.push("Après un combat au contact, si l'hexagone se vide : prise de terrain possible, sans percée.");
  else if (u.type === 'infantry' && B.overrun) out.push("Après un combat au contact, si l'hexagone se vide : prise de terrain, puis un second combat, au contact seulement.");
  else if (u.type === 'artillery' || B.noTakeGround) out.push('Ne fait pas de prise de terrain.');
  else if (u.type === 'armor' && !B.noOverrun) out.push("Après un combat au contact, si l'hexagone se vide : prise de terrain, puis percée (un second combat)" + (r.desert ? ", avec 1 hexagone d'avance en plus dans le désert." : '.'));
  else out.push("Après un combat au contact, si l'hexagone se vide : prise de terrain possible.");
  // cartes Combat et règles de scénario : état de l'unité
  if (u.camo) out.push('Camouflée : ne peut être attaquée qu\'au contact. Elle perd son camouflage dès qu\'elle se déplace ou combat.');
  if (u.rooted) out.push('Position dissimulée : ne se déplace jamais et ne bat pas en retraite (1 perte par drapeau). L\'éliminer ne rapporte pas de médaille.');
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
  else if (cell.railBridge) out.push('Pont de chemin de fer : l\'infanterie passe librement, les blindés et l\'artillerie doivent s\'arrêter en y entrant.');
  else if (cell.ford) out.push('Franchissable à gué : on doit s\'arrêter en y entrant.' + (cell.fordPenalty ? ' L\'unité qui y combat lance 1 dé de moins.' : ''));
  if (!blocked && cell.fordFor && !cell.obstacles.includes('bridge')) out.push(`Règle du scénario : seule l'infanterie des ${CAMP[cell.fordFor]} peut y entrer.`);
  if (!blocked && !cell.ford && T.impassableUnless === 'bridge') out.push('Franchissable ici grâce au pont.');
  if (r.boardSplit !== undefined && Math.abs(cell.x - r.boardSplit) <= 1) out.push('Bord de l\'île : aucune unité ne passe d\'une moitié du plateau à l\'autre.');
  if (T.isSea) out.push(`On s'y déplace d'1 hexagone par tour${r.barges ? ' (2 à bord d\'une barge)' : ''}.`, 'Une unité en mer ne peut pas combattre.', 'On ne peut pas battre en retraite vers la mer.');
  if (T.isBeach) out.push('2 hexagones de déplacement au maximum.');
  if (T.stopOnEnter) out.push("L'unité qui y entre doit s'arrêter.");
  if (T.stopTypes) out.push("Les blindés et l'artillerie qui y entrent doivent s'arrêter.");
  if (T.noCombatOnEnter) out.push("L'unité qui y entre ne peut pas combattre ce tour-ci (sauf Résistance et troupes à skis).");
  if (T.jungle) out.push("On ne peut combattre en y entrant que si l'on vient d'un hexagone voisin.");
  if (T.armorNoFight) out.push("Les blindés n'y combattent jamais.");
  if (T.noSeaAccess) out.push("On n'y entre jamais depuis la mer.");
  if (T.fightPenalty) out.push(`L'unité qui l'occupe combat avec ${T.fightPenalty} dé de moins.`);
  if (T.noBridgeAccess) out.push("On ne passe pas directement de cet hexagone à un pont, ni l'inverse.");
  if (T.coast) out.push('Ne compte pas comme plage pour le contrôle des plages.');
  if (r.bluffs && T.hillAdvantage) {
    const near = ['sea', 'coast', 'beach'].filter((k) => neighbors(cell.x, cell.y, game.dims).some((h) => game._bluff(cell, h) === k));
    if (near.includes('sea') || near.includes('coast')) out.push("Falaise du côté de la mer : l'infanterie seule y monte ou en descend par le littoral, pour 2 hexagones de déplacement ; jamais de prise de terrain par là.");
    if (near.includes('beach')) out.push("Escarpement du côté de la plage : l'infanterie seule y monte ou en descend, pour 2 hexagones de déplacement.");
  }
  if (T.banks) out.push("Berges infranchissables : on n'y entre et on n'en sort que par ses deux extrémités.");
  if (T.closeOnly) out.push("L'infanterie et les blindés n'y combattent, et ne l'attaquent, qu'au contact.");
  if (T.enterOnlyFromStart) out.push("On n'y entre que depuis un hexagone voisin, occupé au début du déplacement.");
  if (T.leaveStops) out.push("On n'en sort que d'1 hexagone.");
  if (T.noArmor) out.push('Infranchissable pour les blindés ; sans effet sur les autres unités.');
  if (T.infantryOnly) out.push("Seule l'infanterie peut y entrer.");
  if (T.noArtillery) out.push("L'artillerie ne peut pas y entrer.");
  if (T.armorNoCombat) out.push('Les blindés ne combattent pas le tour où ils y entrent ou en sortent.');
  if (T.mountain) {
    out.push("Seule l'infanterie peut y entrer, depuis une colline ou une montagne voisine ; elle en sort de la même façon.");
    out.push("Pas de protection contre un attaquant placé sur la même chaîne de montagnes.");
    out.push("Une artillerie placée ici tire à 7 hexagones.");
  }
  if (T.iceDice) out.push(`En y entrant (ou en y reculant), on lance ${T.iceDice} dés : une figurine perdue par étoile.`);
  if (T.road || cell.road) out.push('Une unité qui part d\'une route et reste dessus avance d\'1 hexagone de plus.');
  if (cell.footOnly) out.push("Passage étroit : seule l'infanterie peut l'emprunter.");
  if (r.hillWalls?.some((w) => [...w.hills].some(([a, b]) => a === cell.x && b === cell.y))) out.push("Escarpement : infranchissable du côté indiqué dans les consignes du scénario ; colline ordinaire ailleurs.");
  if (cell.cliff) out.push(r.cliffFrom ? "Falaise du côté de la rivière : y monter par là compte pour 2 hexagones, et l'infanterie seule le peut. Colline ordinaire des autres côtés." : "Falaise : depuis la plage ou la mer, y monter compte pour 2 hexagones ; les blindés ne peuvent pas.");
  if (game._steep(cell)) out.push(r.plateau ? "Colline escarpée : y monter depuis l'extérieur compte pour 2 hexagones ; 1 seul depuis une autre colline ou depuis le plateau." : "Colline haute : y monter compte pour 2 hexagones, 1 seul de colline à colline.");
  if (r.plateau?.some(([a, b]) => a === cell.x && b === cell.y)) out.push("Plateau : à la hauteur des collines qui l'entourent. L'infanterie et les blindés qui attaquent d'en bas lancent 1 dé de moins.");
  if (T.defense && !blocked) out.push(defenseLine(T.defense));
  if (T.defenseAll) out.push(`Protection : −${T.defenseAll} dé contre tout attaquant, artillerie comprise.`);
  if (T.hillAdvantage && !blocked) out.push("Protection : −1 dé contre l'infanterie et les blindés qui n'attaquent pas depuis une colline (l'artillerie n'est pas gênée).");
  if (T.armorAttackPenalty) out.push(`Les blindés qui attaquent depuis cet hexagone lancent ${T.armorAttackPenalty} dés de moins.`);
  if (T.ignoreAllFlags) out.push("L'unité qui l'occupe ignore tous les drapeaux.");
  if (T.ignoreFlagInf) out.push("L'infanterie qui l'occupe ignore 1 drapeau.");
  if (T.cave) out.push("L'infanterie japonaise peut passer d'une caverne à n'importe quelle autre caverne libre (tout son déplacement) et combattre ensuite. À l'intérieur, elle ignore tous les drapeaux et l'infanterie et les blindés l'attaquent avec 2 dés de moins.", "Une infanterie du camp adverse qui l'occupe, sans ennemi voisin, peut lancer ses dés au contact au lieu de combattre : une étoile comble la caverne.");
  if (r.healing?.includes(cell.terrain)) out.push(`Soins : une infanterie activée, sans ennemi voisin, lance ici ${cell.terrain === 'hospital' ? '6 dés' : 'autant de dés que vous aviez de cartes en main'} ; +1 figurine par soldat ou étoile. Elle ne se déplace pas et ne combat pas ce tour-ci.`);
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
  if (name === 'abatis') out.push("L'infanterie arrêtée dedans attaque avec 1 dé de moins ; elle peut les enlever au lieu de combattre.");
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
  if (o.control) {
    const how = {
      village: `tant que les Alliés contrôlent ${o.side === 'axis' ? `moins de ${o.count}` : `au moins ${o.count}`} villages`,
      beach: o.side === 'axis' ? 'tant qu\'une de ses unités est sur cette plage ou à côté' : 'tant qu\'aucun ennemi n\'est sur cette plage ni à côté',
      bridge: 'tant qu\'une de ses unités est sur le pont ou à côté, sans ennemi sur le pont ni à côté',
      sections: 'tant que l\'adversaire n\'a pas d\'unité dans chacune des trois sections',
      bridges: 's\'ils contrôlent plus de la moitié des ponts au début de leur tour : une unité sur le pont ou à côté, sans ennemi dessus ni à côté',
      relief: 'définitive, si une de leurs unités de secours est à côté d\'une garnison du village au début de leur tour',
      clear: `tant que la section ne contient aucune unité des ${camp[o.of]}`,
    }[o.control].replace('les Alliés', `les ${camp.allies}`);
    return `${o.name} : ${n} pour les ${camp[o.side]} (${how})`;
  }
  const nh = o.hexes?.length ?? 1;
  if (o.vacant) return `${o.name} : ${n} pour les ${camp[o.side]} (si aucune unité ${{ gb: 'britannique' }[o.vacant] ?? 'ennemie'} ne s'y trouve au début de votre tour ; perdue dès qu'une y revient)`;
  if (o.clear) return `${o.name} : ${n} pour les ${camp[o.side]} (tant que ce camp a une unité sur un de ces ${nh} hexagones et que l'adversaire n'en a aucune${o.turnStart ? ' ; gagnée au début de son tour' : ''})`;
  if (o.last) return `${o.name} : ${n} pour les ${camp[o.side]} (au dernier camp qui a occupé l'hexagone, même s'il l'a quitté)`;
  if (o.hold) return `${o.name} : ${n} pour les ${camp[o.side]} (tant qu'aucune unité ennemie n'est sur ces ${nh} hexagones, même vides)`;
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
  const v = game.villages?.[`${x},${y}`];
  if (v) out.push(`Village contrôlé par les ${camp[v]} : il change de camp dès qu'une unité ennemie y entre, et le reste quand elle repart.`);
  const conf = (side) => (game.boards ? game.boardsOf({ x, y }).map((i) => game.boards[i].rules.reinforcements?.[side]).find((c) => c?.entry?.some(([a, b]) => a === x && b === y) || c?.barges) : r.reinforcements?.[side]);
  for (const c of r.crossMedals ?? []) if (c.hexes.some(([a, b]) => a === x && b === y)) out.push(game.isCrossHex(x, y, c.side) ? `${c.name} : la première unité des ${camp[c.side]} qui passe sur la carte voisine par cet hexagone rapporte 1 médaille définitive, et reste en jeu.` : `${c.name} : passage déjà emprunté, il ne rapporte plus de médaille.`);
  for (const side of ['allies', 'axis']) if (conf(side)?.entry?.some(([a, b]) => a === x && b === y)) out.push(`Hexagone d'arrivée des renforts des ${camp[side]}.`);
  if (game.bargeAt(x, y)) out.push(game.isAboard(game.unitAt(x, y)) ? 'Barge de débarquement, avec une unité à bord.' : 'Barge vide : aucune autre unité ne peut entrer ici.' + (conf(r.barges.side)?.barges ? ' Un renfort peut y arriver.' : ''));
  else if (game.bargeIcons.some((h) => h.x === x && h.y === y)) out.push('Les barges vides reviennent ici.');
  for (const q of r.sabotage ?? []) if (q.x === x && q.y === y) out.push(game.special?.razed[`${x},${y}`] ? 'Objectif de sabotage : détruit.' : `Objectif de sabotage : une unité des ${camp[q.side]} placée ici lance ses dés au contact au lieu de combattre ; une étoile le détruit (${(q.medals ?? 1) > 1 ? `${q.medals} médailles` : '1 médaille'})${q.slowArmor ? ' et les blindés ennemis avancent d\'1 hexagone de moins' : ''}.`);
  const ds = r.damSabotage;
  if (ds?.hexes.some(([a, b]) => a === x && b === y)) out.push(`Sabotage : quand l'infanterie des ${camp[ds.side]} tient un barrage, ils lancent 2 dés à chaque tour, après avoir montré leur carte. ${ds.stars ?? 4} étoiles : ${ds.medals ?? 4} médailles. Si l'ennemi occupe un barrage, tout repart de zéro.`);
  for (const side of ['allies', 'axis']) if (r.hq?.[side]?.[0] === x && r.hq[side][1] === y) out.push(`Quartier général des ${camp[side]} : si l'ennemi l'occupe, ils perdent une carte au hasard et jouent avec une carte de moins jusqu'à ce qu'ils le reprennent (ils piochent alors 1 carte).`);
  if (r.spotting?.x === x && r.spotting.y === y) out.push(`Poste d'observation : tant que les ${camp[r.spotting.side]} l'occupent, toute leur artillerie tire comme de l'artillerie lourde.`);
  if (r.blowBridges?.hexes.some(([a, b]) => a === x && b === y) && game.hasObstacle(x, y, 'bridge')) out.push(`Les ${camp[r.blowBridges.side]} peuvent faire sauter ce pont avec une carte Section de ce côté : ${(r.blowBridges.option ?? 2) === 1 ? 'il est détruit à coup sûr, mais ils ne repiochent pas' : '2 dés, une étoile suffit'}${r.blowBridges.max ? ` (${r.blowBridges.max} ponts au plus dans la partie, ${game.special.blown ?? 0} déjà détruit${(game.special.blown ?? 0) > 1 ? 's' : ''})` : ''}.`);
  const bm = [...game.bridgeMedals('allies'), ...game.bridgeMedals('axis')].find((m) => m.hexes.some(([a, b]) => a === x && b === y));
  if (bm) out.push(`Rivière ${bm.name ?? 'désignée'} : le premier pont posé ici par des Funnies rapporte ${bm.medals ?? 1} médailles aux ${camp[bm.side]}.`);
  if (r.exit?.once && game.exitUsed(x, y) && game.isExitHex(x, y, r.exit.side)) out.push('Sortie déjà empruntée : elle ne rapporte plus de médaille.');
  else if (r.exit && game.isExitHex(x, y, r.exit.side)) {
    if (r.exit.win) out.push(`Mort subite : dès qu'une unité des ${camp[r.exit.side]} quitte le plateau par ici, ils gagnent la partie.`);
    else out.push(`Sortie : une unité des ${camp[r.exit.side]} peut quitter le plateau par ici et rapporte ${r.exit.medals > 1 ? `${r.exit.medals} médailles` : '1 médaille'}`
      + (r.exit.fullStrengthOnly ? ', si son effectif est complet' : '') + (r.exit.fullStrengthMedals ? ` (${r.exit.fullStrengthMedals} si son effectif est complet)` : '') + (r.exit.once ? ' (une seule fois)' : '') + (r.exit.startOnly ? '. Elle doit commencer son tour sur cet hexagone.' : '.'));
  }
  if (r.exit?.types && game.isExitHex(x, y, r.exit.side)) out.push(`Sortie réservée : ${r.exit.types.map((t) => TYPE_FR[t].toLowerCase()).join(', ')}${r.exit.plain ? ' sans écusson' : ''}.`);
  if (r.exit?.per && game.isExitHex(x, y, r.exit.side)) out.push(`Il faut ${r.exit.per} unités sorties pour 1 médaille.`);
  if (r.mustExit && game.isExitHex(x, y, r.mustExit.side)) out.push(`Les ${camp[r.mustExit.side]} ne peuvent pas gagner avant d'avoir fait sortir une unité par ici.`);
  for (const side of ['allies', 'axis']) if (r.armorBreak?.[side]?.hexes?.some(([a, b]) => a === x && b === y)) out.push(`Percée : un blindé des ${camp[side]} peut surgir ici${r.armorBreak[side].after ? `, une fois ${r.armorBreak[side].after} unités ennemies éliminées` : ''}.`);
  if (r.exit?.enter && game.isExitHex(x, y, r.exit.side)) out.push("L'unité qui entre sur cet hexagone sort aussitôt du plateau.");
  if (r.exit?.byType && game.isExitHex(x, y, r.exit.side)) out.push(`Selon l'unité sortie : ${Object.entries(r.exit.byType).map(([t, n]) => `${TYPE_FR[t].toLowerCase()} ${n} médaille${n > 1 ? 's' : ''}`).join(', ')}.`);
  if (game._smoky(x, y)) out.push('Écran de fumée : il bloque la vue. Les unités y entrent et y combattent normalement.');
  const rl = r.radarAlert;
  if (rl?.x === x && rl.y === y) out.push(`Alerte radar : tant que les ${camp[rl.side]} occupent cet hexagone, l'ennemi annonce son Attaque aérienne un tour à l'avance, puis doit la jouer.`);
  const sl = r.sandbagLoss;
  if (sl?.x === x && sl.y === y) out.push(`Si les ${camp[sl.side]} prennent cet hexagone, l'artillerie ennemie voisine perd ses sacs de sable.`);
  if (r.blowBridges?.adjacent && r.blowBridges.hexes.some(([a, b]) => a === x && b === y)) out.push('Il faut pour cela une unité à côté du pont. L\'unité qui se trouve dessus est détruite avec lui.');
  const dm = r.decoyMedal;
  if (dm && !game.decoyFound && game.hasObstacle(x, y, 'mines')) out.push(`Voie de ravitaillement : le premier leurre (0) révélé par les ${camp[dm.side]} leur rapporte ${dm.medals ?? 1} médaille définitive.`);
  const mh = r.mustHold, mo = mh && game.objectives.find((o) => o.id === mh.id);
  if (mo && (mo.hexes ?? [mo]).some((h) => h.x === x && h.y === y)) out.push(`Médaille obligatoire : les ${camp[mh.side]} ne peuvent pas gagner sans elle.`);
  const w = r.instantWin;
  if (w?.hexes.some(([a, b]) => a === x && b === y)) out.push(`Les ${camp[w.side]} gagnent aussitôt s'ils tiennent ${w.count} des ${w.hexes.length} hexagones désignés par le scénario${w.now ? '' : ' à la fin de leur tour'}.`);
  const ra = r.reconAirstrike;
  if (ra && ra.x === x && ra.y === y) out.push(`Tant que les ${camp[ra.side]} tiennent cet hexagone, ils peuvent jouer une Reconnaissance comme une Attaque aérienne.`);
  return out;
}

/** Un avion et ses effets au sol (New Flight Plan p. 3-7). */
function planeRules(p) {
  const P = PLANES[p.type], ammo = [p.mg && `${p.mg} jeton${s(p.mg)} mitrailleuse`, p.bomb && `${p.bomb} bombe${s(p.bomb)}`].filter(Boolean).join(' et ') || 'aucune : il quitte le plateau au prochain tour de son camp';
  return [
    `Munitions restantes : ${ammo}.`,
    p.landed ? "Posé sur un aérodrome : il est ravitaillé au début de son tour. On l'attaque comme une unité au sol ; un seul coup au but le détruit." : `En vol : ${AIR_MOVE} hexagones par activation, au-dessus de tout. Il pose ses jetons sur les ennemis survolés : 1 dé par jeton.`,
    `Duel contre un avion ennemi : ${P.duel} dé${s(P.duel)}.`,
    p.landed ? "L'abattre rapporte 1 médaille." : "Une unité ennemie voisine (l'artillerie : à 2 hexagones) peut lui tirer dessus. Une grenade touche ; on relance ce dé : grenade, l'avion est abattu (1 médaille) ; drapeau, il quitte le plateau.",
    "Une unité ennemie voisine doit combattre au contact, et aucune ne peut entrer sur son hexagone.",
  ];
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
  const pl = game.planeAt?.(x, y);
  if (pl) sections.push({ kind: 'plane', title: `Avion (${camp[pl.side]}) : ${PLANES[pl.type].name}`, lines: planeRules(pl) });
  const u = game.unitAt(x, y);
  if (u) {
    const state = [`${u.figs} figurine${s(u.figs)} sur ${u.maxFigs}.`];
    if (u.medalValue > 1) state.push(`L'éliminer rapporte ${u.medalValue} médailles.`);
    sections.push({ kind: 'unit', unit: u, title: `Unité (${camp[u.side]}) : ${unitTitle(u)}`, lines: [...state, ...unitRules(game, u)] });
  }
  return { title: [name, ...obstacles.map((o) => OBSTACLES[o].name)].join(' + '), sections };
}
