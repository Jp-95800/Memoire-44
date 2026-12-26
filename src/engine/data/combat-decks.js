// Cartes Combat (scans de l'utilisateur, docs/REGLES_CARTES_COMBAT.md) : trois paquets de 20 cartes, un seul par partie.
//
//   when   : moment où la carte se joue
//     'command'  avec sa carte de Commandement, avant tout déplacement ou combat (l'adversaire ne peut plus jouer de carte contre ce joueur)
//     'before'   avant d'activer ses unités          'move'  avant le déplacement d'une unité activée
//     'fight'    avant le combat d'une unité         'after' après un déplacement et/ou un combat
//     'ground'   prise de terrain de l'infanterie    'end'   à la fin de son tour, avant de piocher
//     'any'      n'importe quand pendant son tour
//     'oppCommand', 'oppMove', 'oppMoveEnd', 'oppAttack', 'oppDice' : en réaction à l'adversaire
//   effect : effet (voir combat-cards.js) ; les autres champs en sont les réglages
//   sym    : peut se jouer en Action spéciale du paquet, au lieu de son effet
//   side   : carte réservée à un camp (l'autre camp ne peut la jouer qu'en Action spéciale)

export const COMBAT_SPECIALS = {
  winter: { id: 'tenacity', name: 'Ténacité', text: 'Votre unité ignore un drapeau.' },
  desert: { id: 'ardor', name: 'Ardeur', text: 'Une unité d\'infanterie ou de blindés combat à distance avec 1 dé de plus.' },
  jungle: { id: 'fury', name: 'Furie tropicale', text: 'Une unité d\'infanterie activée, sur un hexagone de jungle, combat au contact avec 1 dé de plus.' },
};
export const COMBAT_DECK_NAMES = { winter: 'Combat d\'hiver', desert: 'Combat du désert', jungle: 'Combat de jungle' };

const HEART = 'Une unité d\'infanterie activée qui prend le terrain après un combat rapproché peut combattre aussitôt une nouvelle fois, même si l\'hexagone l\'interdit normalement.';
const FIRST = 'Une unité ennemie attaque la vôtre au contact : lancez vos dés en premier. Si elle n\'est ni éliminée ni en retraite, elle attaque normalement.';
const FALL = 'Votre unité attaquée se replie jusqu\'à 3 hexagones, à travers les unités et sans tenir compte du terrain (sauf infranchissable). L\'ennemi perd son attaque et ne combat plus ce tour-ci.';
const AMMO4 = 'Une unité ennemie vous attaque à distance : elle est replacée 4 hexagones en arrière dans sa section, ou sur un hexagone libre de sa ligne de départ. Elle ne combat pas ce tour-ci.';
const SHELTER = 'Placez des sacs de sable sur les hexagones de toutes vos unités d\'infanterie activées qui se sont déplacées et/ou ont combattu ce tour-ci.';
const REPO3 = 'Une unité d\'artillerie activée qui vient de combattre se déplace jusqu\'à 3 hexagones, sans tenir compte du terrain (sauf infranchissable).';
const RAID3 = 'Une unité d\'infanterie activée se déplace jusqu\'à 3 hexagones, combat avec 1 dé de plus, puis se déplace encore jusqu\'à 3 hexagones. Elle ignore les restrictions de déplacement, pas celles de combat.';
const RECRUITS = 'Avant tout déplacement ou combat, lancez 2 dés pour chaque unité d\'infanterie activée qui a subi des pertes : chaque soldat ou étoile lui rend 1 figurine.';
const inf = { type: 'infantry' }, arm = { type: 'armor' }, gun = { type: 'artillery' };

export const COMBAT_CARDS = {
  winter: [
    { code: 'WC01', name: 'Camouflage', count: 1, when: 'after', effect: 'camouflage', text: 'Placez un jeton de camouflage sur une unité activée qui s\'est déplacée et/ou a combattu ce tour-ci : elle ne peut être attaquée qu\'au contact, jusqu\'à ce qu\'elle bouge ou combatte.' },
    { code: 'WC02', name: 'Renforts', count: 1, sym: true, when: 'before', effect: 'reinforce', where: 'home', fights: true,
      table: { infantry: [inf], armor: [arm], grenade: [inf, arm, gun], star: [{ type: 'infantry', badge: 'engineer' }] },
      text: 'Avant d\'activer vos unités, lancez 1 dé : soldat = infanterie, char = blindés, grenade = unité au choix, étoile = Génie, drapeau = rien. L\'unité complète arrive sur un hexagone libre de votre ligne de départ ; elle ne se déplace pas ce tour-ci, mais peut combattre.' },
    { code: 'WC03', name: 'Sol gelé', count: 2, when: 'move', effect: 'extraMove', max: 3, text: 'Jusqu\'à 3 de vos unités activées peuvent se déplacer d\'un hexagone de plus (et combattre si elles le peuvent). Les restrictions du terrain s\'appliquent.' },
    { code: 'WC04', name: 'Au cœur du combat', count: 2, sym: true, when: 'ground', effect: 'heart', text: HEART },
    { code: 'WC05', name: 'Plus de carburant !', count: 2, sym: true, when: 'oppMove', effect: 'stall', vehicles: true, text: 'Au moment où l\'adversaire déplace un véhicule : il tombe en panne, reste sur place et ne combat pas ce tour-ci.' },
    { code: 'WC06', name: 'À l\'affût', count: 1, when: 'oppAttack', effect: 'firstStrike', close: true, text: FIRST },
    { code: 'WC07', name: 'Repli', count: 1, when: 'oppAttack', effect: 'fallBack', close: true, text: `${FALL} (Attaque au contact seulement.)` },
    { code: 'WC08', name: 'Plus de munitions !', count: 2, when: 'oppAttack', effect: 'noAmmo', where: 'home', text: 'Une unité ennemie vous attaque : elle se replie sur un hexagone libre de la ligne de départ, dans la section où elle se trouve. Elle n\'attaque pas.' },
    { code: 'WC09', name: 'Commandos', count: 1, sym: true, when: 'move', effect: 'raid', types: ['infantry'], move: 3, die: 1, text: RAID3 },
    { code: 'WC10', name: 'Combat de rue', count: 1, sym: true, when: 'fight', effect: 'street', text: 'Une unité d\'infanterie ou de blindés activée, sur un bâtiment ou à côté, combat au contact avec 1 dé de plus.' },
    { code: 'WC11', name: 'Repositionnement', count: 1, sym: true, when: 'after', effect: 'reposition', move: 2, all: true, text: 'Après avoir combattu, toutes vos unités d\'artillerie activées peuvent se déplacer jusqu\'à 2 hexagones.' },
    { code: 'WC12', name: 'Retranchements', count: 2, when: 'after', effect: 'sandbag', both: true, text: 'Placez des sacs de sable sur l\'hexagone d\'une unité activée qui vient de se déplacer et de combattre.' },
    { code: 'WC13', name: 'Observateurs', count: 1, sym: true, when: 'any', effect: 'artyDie', text: 'Toutes vos unités d\'artillerie activées combattent avec 1 dé de plus ce tour-ci.' },
    { code: 'WC14', name: 'Combat en forêt', count: 2, sym: true, when: 'move', effect: 'fightIn', types: ['infantry', 'armor'], terrain: 'forest', text: 'Une unité d\'infanterie ou de blindés activée peut entrer dans une forêt et combattre ce tour-ci. Les autres restrictions s\'appliquent.' },
  ],
  desert: [
    { code: 'DC01', name: 'Tempête de sable', count: 1, sym: true, when: 'oppCommand', effect: 'storm', text: 'Quand l\'adversaire joue une carte de Commandement : ses unités activées ne se déplacent que d\'un hexagone et ne combattent qu\'au contact.' },
    { code: 'DC02', name: 'Renforts', count: 1, when: 'end', effect: 'reinforce', where: 'near',
      table: { infantry: [inf], armor: [arm], grenade: [gun], star: [{ type: 'infantry', badge: 'at1941' }] },
      text: 'À la fin de votre tour, lancez 1 dé : soldat = infanterie, char = blindés, grenade = artillerie, étoile = infanterie avec arme antichar, drapeau = rien. L\'unité complète arrive sur un hexagone libre à côté d\'une de vos unités.' },
    { code: 'DC03', name: 'Terrain difficile', count: 1, when: 'oppMove', effect: 'stall', text: 'Au moment où l\'adversaire déplace une unité : elle reste sur place et ne combat pas ce tour-ci.' },
    { code: 'DC04', name: 'Au cœur du combat', count: 1, sym: true, when: 'ground', effect: 'heart', text: HEART },
    { code: 'DC05', name: 'Moteur ensablé', count: 1, sym: true, when: 'oppMove', effect: 'stall', vehicles: true, canFight: true, text: 'Au moment où l\'adversaire déplace des blindés ou un véhicule : l\'unité reste sur place, mais peut combattre.' },
    { code: 'DC06', name: 'À l\'affût', count: 1, when: 'oppAttack', effect: 'firstStrike', close: true, text: FIRST },
    { code: 'DC07', name: 'Repli', count: 2, when: 'oppAttack', effect: 'fallBack', text: FALL },
    { code: 'DC08', name: 'Plus de munitions !', count: 1, when: 'oppAttack', effect: 'noAmmo', ranged: true, where: 'four', text: AMMO4 },
    { code: 'DC09', name: 'Raid', count: 1, sym: true, side: 'allies', when: 'move', effect: 'raid', types: ['armor', 'vehicle'], move: 4, die: 0, noGround: true, text: 'Une unité de blindés ou de véhicules activée se déplace jusqu\'à 4 hexagones, combat, puis se déplace encore jusqu\'à 4 hexagones. Ni prise de terrain ni percée. Elle ignore les restrictions de déplacement, pas celles de combat.' },
    { code: 'DC10', name: 'Repositionnement', count: 1, sym: true, when: 'after', effect: 'reposition', move: 3, free: true, text: REPO3 },
    { code: 'DC11', name: 'Abris', count: 2, sym: true, when: 'command', effect: 'shelter', text: SHELTER },
    { code: 'DC12', name: 'Observateurs', count: 1, sym: true, when: 'command', effect: 'artyDie', text: 'Toutes vos unités d\'artillerie activées combattent avec 1 dé de plus ce tour-ci.' },
    { code: 'DC13', name: 'Nouvelles recrues', count: 1, when: 'command', effect: 'recruits', text: RECRUITS },
    { code: 'DC14', name: 'Déminage', count: 1, sym: true, when: 'command', effect: 'demine', text: 'Ce tour-ci, vos unités d\'infanterie activées qui sont sur un champ de mines, ou qui y entrent, et qui peuvent combattre, retirent les mines au lieu de combattre.' },
    { code: 'DC15', name: 'Ordres supplémentaires', count: 1, sym: true, side: 'axis', when: 'before', shield: true, effect: 'extraOrder', text: 'Avec une carte Section : activez une unité de plus que le nombre indiqué.' },
    { code: 'DC16', name: 'Baroud d\'honneur', count: 1, sym: true, when: 'oppDice', effect: 'lastStand', text: 'Juste après que l\'adversaire a lancé les dés contre une de vos unités : elle ignore tous les drapeaux ce tour-ci. Après un combat rapproché, elle riposte en plus contre son agresseur, comme pour un combat normal.' },
    { code: 'DC17', name: 'Blindés enterrés', count: 2, sym: true, when: 'after', shield: true, effect: 'sandbag', types: ['armor'], text: 'Placez des sacs de sable sur l\'hexagone d\'une unité de blindés activée qui vient de se déplacer et/ou de combattre.' },
  ],
  jungle: [
    { code: 'JC01', name: 'Position dissimulée', count: 1, sym: true, side: 'axis', when: 'oppMoveEnd', effect: 'hidden', text: 'Juste après la phase de mouvement de l\'adversaire : placez une figurine d\'infanterie sur un hexagone de jungle libre à côté d\'une unité ennemie qui vient de se déplacer. Elle l\'attaque aussitôt. Elle ne se déplacera jamais et ne rapporte pas de médaille.' },
    { code: 'JC02', name: 'Renforts', count: 1, sym: true, side: 'allies', when: 'end', effect: 'reinforce', where: 'near',
      table: { infantry: [inf], armor: [{ type: 'armor', badge: 'flame' }], grenade: [{ type: 'artillery', badge: 'mobile' }], star: [{ type: 'infantry', badge: 'at1942' }, { type: 'infantry', badge: 'mortar1942' }] },
      text: 'À la fin de votre tour, lancez 1 dé : soldat = infanterie, char = blindés lance-flammes, grenade = artillerie mobile, étoile = infanterie avec arme antichar ou mortier, drapeau = rien. L\'unité complète arrive sur un hexagone libre à côté d\'une de vos unités.' },
    { code: 'JC03', name: 'Au cœur du combat', count: 1, sym: true, when: 'ground', effect: 'heart', text: HEART },
    { code: 'JC04', name: 'Fièvre des tropiques', count: 1, when: 'oppMove', effect: 'stall', text: 'Au moment où l\'adversaire déplace une unité : elle reste sur place et ne combat pas ce tour-ci.' },
    { code: 'JC05', name: 'À l\'affût', count: 2, when: 'oppAttack', effect: 'firstStrike', close: true, japDie: true, text: `${FIRST} Une infanterie japonaise lance 1 dé de plus.` },
    { code: 'JC06', name: 'Repli', count: 2, when: 'oppAttack', effect: 'fallBack', text: FALL },
    { code: 'JC07', name: 'Plus de munitions !', count: 1, when: 'oppAttack', effect: 'noAmmo', ranged: true, where: 'four', text: AMMO4 },
    { code: 'JC08', name: 'Giretsu', count: 2, sym: true, side: 'axis', when: 'move', effect: 'raid', types: ['infantry'], move: 3, die: 1, text: RAID3 },
    { code: 'JC09', name: 'Nouvelles recrues', count: 1, when: 'command', effect: 'recruits', text: RECRUITS },
    { code: 'JC10', name: 'Abris', count: 2, sym: true, side: 'allies', when: 'command', effect: 'shelter', text: SHELTER },
    { code: 'JC11', name: 'Vétérans', count: 2, when: 'move', effect: 'plainIn', types: ['infantry'], terrain: 'jungle', text: 'Une unité d\'infanterie activée ignore les restrictions de déplacement ET de combat de la jungle ce tour-ci.' },
    { code: 'JC12', name: 'Tout-terrain', count: 1, sym: true, side: 'allies', when: 'move', effect: 'plainIn', types: ['armor'], terrain: 'jungle', extra: 1, text: 'Une unité de blindés se déplace d\'un hexagone de plus et ignore les restrictions de la jungle (déplacement et combat) ce tour-ci.' },
    { code: 'JC13', name: 'Observateurs', count: 1, sym: true, when: 'command', effect: 'artyDie', naval: true, text: 'Toutes vos unités d\'artillerie et vos destroyers activés combattent avec 1 dé de plus ce tour-ci.' },
    { code: 'JC14', name: 'Repositionnement', count: 1, sym: true, when: 'after', effect: 'reposition', move: 3, free: true, text: REPO3 },
    { code: 'JC15', name: 'Camouflage', count: 1, sym: true, side: 'axis', when: 'command', effect: 'camoAll', text: 'Placez un jeton de camouflage sur toutes vos unités d\'infanterie activées qui se sont déplacées et/ou ont combattu ce tour-ci : elles ne peuvent être attaquées qu\'au contact, jusqu\'à ce qu\'elles bougent ou combattent.' },
  ],
};

/** Les 20 cartes d'un paquet, une entrée par exemplaire. */
export function makeCombatDeck(kind) {
  const out = [];
  for (const { count, ...c } of COMBAT_CARDS[kind] ?? []) for (let i = 1; i <= count; i++) out.push({ id: `${c.code}-${i}`, ...c });
  return out;
}
