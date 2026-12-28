// Catalogue des terrains et obstacles du jeu de base (livret, annexe 2).
// Chaque terrain est décrit par des attributs, pas par du code : les extensions
// ajouteront d'autres entrées (jungle, rizière, oasis...) dans les mêmes champs.
//
// Champs :
//   stopOnEnter      : l'unité qui entre doit s'arrêter
//   noCombatOnEnter  : l'unité qui entre ne peut pas combattre ce tour-ci
//   defense          : dés retirés à l'attaquant { infantry, armor } (artillerie : jamais)
//   blocksLOS        : bloque la ligne de mire ('unlessViewerOnHill' pour les collines)
//   armorAttackPenalty : dés retirés aux blindés qui attaquent DEPUIS ce terrain
//   infantryOnly     : seules les unités d'infanterie peuvent y entrer
//   impassableUnless : infranchissable sauf si l'hexagone porte cet obstacle (pont)

/** Effets communs aux villes, villages et bâtiments du même genre. */
const TOWN = { stopOnEnter: true, noCombatOnEnter: true, defense: { infantry: 1, armor: 2 }, armorAttackPenalty: 2, blocksLOS: true };

export const TERRAINS = {
  plain: { name: 'Plaine' },
  forest: {
    name: 'Forêt',
    stopOnEnter: true,
    noCombatOnEnter: true,
    defense: { infantry: 1, armor: 2 },
    blocksLOS: true,
  },
  orchard: { // Verger (Campaign Book) : règle absente des PDF ; l'utilisateur a choisi les règles de la forêt (17/12/2026)
    name: 'Verger',
    stopOnEnter: true,
    noCombatOnEnter: true,
    defense: { infantry: 1, armor: 2 },
    blocksLOS: true,
  },
  forestHill: { // Compendium, Terrain 48 : forêt sur colline, mêmes effets qu'une forêt (Winter Wars, scénario 10)
    name: 'Forêt sur colline',
    stopOnEnter: true,
    noCombatOnEnter: true,
    defense: { infantry: 1, armor: 2 },
    blocksLOS: true,
  },
  cemetery: { name: 'Cimetière', ignoreFirstFlag: true }, // Terrain Pack p. 10 : seul effet, le premier drapeau ignoré
  ruins: { // Compendium, Terrain 45
    name: 'Ruines urbaines',
    stopOnEnter: true,
    noCombatOnEnter: true,
    infantryOnly: true,
    ignoreFirstFlag: true,
    blocksLOS: true,
  },
  // noArmor : infranchissable pour les blindés seulement (règles de scénario : Vinovka, Oran)
  ditch: { name: 'Fossé antichar (Tranchée des Tartares)', noArmor: true },
  saltLake: { name: 'Lac de sel', noArmor: true },
  shore: { name: 'Littoral (désert)', isSea: true, shore: true }, // Méditerranée p. 4 : 1 hexagone par tour, ni combat ni retraite
  oasis: { // Terrain Pack p. 3 : arrêt, combat permis en entrant, -1 dé (infanterie, blindés), ignore le 1er drapeau, bloque la vue
    name: 'Oasis',
    stopOnEnter: true,
    defense: { infantry: 1, armor: 1 },
    ignoreFirstFlag: true,
    blocksLOS: true,
  },
  bocage: {
    name: 'Bocage normand',
    stopOnEnter: true,
    noCombatOnEnter: true,
    // entrée seulement depuis un hexagone adjacent au départ du tour,
    // et sortie obligatoirement sur 1 seul hexagone
    enterOnlyFromStart: true,
    leaveStops: true,
    defense: { infantry: 1, armor: 2 },
    blocksLOS: true,
  },
  hill: {
    name: 'Colline',
    // protège contre une attaque venant de la plaine (voir rules.js, hillAdvantage)
    hillAdvantage: true,
    blocksLOS: 'unlessViewerOnHill',
  },
  village: {
    name: 'Ville & village',
    stopOnEnter: true,
    noCombatOnEnter: true,
    defense: { infantry: 1, armor: 2 },
    armorAttackPenalty: 2,
    blocksLOS: true,
  },
  church: { // Terrain Pack p. 10 : comme une ville, et l'unité ignore le premier drapeau
    name: 'Église',
    stopOnEnter: true,
    noCombatOnEnter: true,
    defense: { infantry: 1, armor: 2 },
    armorAttackPenalty: 2,
    ignoreFirstFlag: true,
    blocksLOS: true,
  },
  jungle: { // Pacifique p. 5 : arrêt obligatoire, combat seulement si l'on vient d'un hexagone adjacent, aucune protection
    name: 'Jungle',
    stopOnEnter: true,
    jungle: true,
    blocksLOS: true,
  },
  mountain: { // Terrain Pack p. 5 : infanterie seulement, entrée/sortie par une colline adjacente (ou de montagne à montagne),
    // artillerie en montagne : portée 3-3-2-2-1-1-1, -2 dés à l'infanterie et aux blindés venus d'en bas,
    // bloque la ligne de mire sauf entre montagnes d'une même chaîne (voir game.js : _mountainStepOk, _sameMassif)
    name: 'Montagne',
    mountain: true,
    defense: { infantry: 2, armor: 2 },
    blocksLOS: 'unlessSameMassif',
  },
  river: {
    name: 'Rivière',
    fordable: true,
    impassableUnless: 'bridge',
    // ne bloque jamais la ligne de mire
  },
  frozenRiver: { // Front de l'Est p. 3 : franchissable, mais 2 dés à l'entrée (une perte par étoile)
    name: 'Rivière gelée',
    iceDice: 2,
  },
  road: { // Théâtre méditerranéen p. 6 : +1 hexagone si tout le déplacement se fait sur la route
    name: 'Route',
    road: true,
  },
  rail: { // Terrain Pack p. 5 : les blindés et l'artillerie s'arrêtent en arrivant sur la voie ferrée
    name: 'Voie ferrée',
    stopTypes: ['armor', 'artillery'],
  },
  railRoad: { // Terrain Pack p. 6 : croisement route / voie ferrée = route normale
    name: 'Passage à niveau',
    road: true,
  },
  airfield: { // Théâtre méditerranéen p. 4 : aucun effet sans les règles aériennes
    name: 'Aérodrome',
  },
  escarpment: { // Théâtre méditerranéen p. 5 : infranchissable, bloque la ligne de mire
    name: 'Escarpement rocheux',
    impassableUnless: 'escarpment-never',
    blocksLOS: true,
  },
  dune: { // Théâtre méditerranéen p. 4, ergs et dunes : une colline où l'on s'arrête en montant (combat permis)
    name: 'Dune',
    stopOnEnter: true,
    hillAdvantage: true,
    blocksLOS: 'unlessViewerOnHill',
  },
  wadi: { // Terrain Pack p. 3 et Théâtre méditerranéen p. 6 : berges infranchissables, passage par les extrémités
    // (`openings` de l'hexagone) ; infanterie et blindés n'y combattent, et ne l'attaquent, qu'au contact ;
    // -1 dé pour tout attaquant, artillerie comprise ; ne bloque pas la ligne de mire
    name: 'Oued',
    banks: true,
    closeOnly: true,
    defenseAll: 1,
  },
  marsh: { // Terrain Pack p. 4 et Front de l'Est p. 3 : arrêt en entrant ET en sortant, jamais d'artillerie ;
    // les blindés ne combattent pas le tour où ils entrent ou sortent (donc pas de percée après la prise de terrain)
    name: 'Marécage',
    stopOnEnter: true,
    leaveStops: true,
    noArtillery: true,
    armorNoCombat: true,
    // ne bloque pas la ligne de mire
  },
  pond: {
    name: 'Étang',
    impassableUnless: 'pond-never', // infranchissable, aucun pont possible
    // ne bloque pas la ligne de mire
  },
  sea: {
    name: 'Mer',
    isSea: true, // 1 hexagone par tour, aucun combat, pas de retraite dedans
  },
  beach: {
    name: 'Plage',
    isBeach: true, // 2 hexagones maximum dans le sable
  },
  coast: { // Jour J p. 2 : règles de la plage ; une colline voisine est une falaise (rules.bluffs). Ne compte pas comme plage à contrôler.
    name: 'Littoral',
    isBeach: true,
    coast: true,
  },
  estuary: { // Jour J p. 3 : comme un gué (arrêt, -1 dé pour l'unité qui y combat) ; jamais de passage vers un pont
    name: 'Embouchure',
    stopOnEnter: true,
    fightPenalty: 1,
    noBridgeAccess: true,
  },
  // ---- Terrains du Terrain Pack, du Front de l'Est et de la Guerre du Pacifique (règles recopiées dans docs/MOTEUR_ET_SCENARIOS.md) ----
  ...Object.fromEntries(Object.entries({ barracks: 'Baraquements', industrial: 'Complexe industriel', lighthouse: 'Phare', station: 'Gare', laborCamp: 'Camp de travail',
    powerPlant: 'Centrale électrique', chateau: 'Château' }).map(([k, name]) => [k, { name, ...TOWN }])), // mêmes effets que Ville & village
  prisonCamp: { name: 'Camp de prisonniers', ...TOWN, ignoreFirstFlag: true }, // Compendium, Terrain 35
  palmGrove: { name: 'Palmeraie', stopOnEnter: true, noCombatOnEnter: true, defense: { infantry: 1, armor: 2 }, blocksLOS: true }, // = forêt
  radar: { name: 'Station radar', stopOnEnter: true, defense: { infantry: 1, armor: 1 }, ignoreFirstFlag: true, blocksLOS: true }, // Terrain Pack p. 11
  dam: { name: 'Barrage', infantryOnly: true, ignoreFirstFlag: true, blocksLOS: true }, // Terrain Pack p. 9
  fortress: { name: 'Forteresse', infantryOnly: true, defense: { infantry: 1, armor: 2 }, ignoreAllFlags: true, blocksLOS: true }, // Terrain Pack p. 10
  depot: { name: 'Dépôt de ravitaillement', blocksLOS: true },
  hospital: { name: 'Hôpital', blocksLOS: true }, // soins : rules.healing
  hq: { name: 'Quartier général de campagne', blocksLOS: true }, // capture : rules.hq
  quay: { name: 'Quai', noSeaAccess: true }, // Pacifique p. 6 : on n'y entre jamais depuis la mer
  levee: { name: 'Digue & hauteur' }, // Terrain Pack p. 4 : au sec, aucun effet
  flooded: { name: 'Champ inondé', stopOnEnter: true, enterOnlyFromStart: true, leaveStops: true, armorNoCombat: true }, // Terrain Pack p. 4
  ravine: { name: 'Ravin', infantryOnly: true, ignoreFirstFlag: true }, // Front de l'Est p. 3
  trench: { name: 'Tranchées', stopOnEnter: true, noArtillery: true, armorNoFight: true, defense: { infantry: 1, armor: 1 }, ignoreFlagInf: true }, // Front de l'Est p. 2
  ricePaddy: { name: 'Rizière', stopOnEnter: true, leaveStops: true, noArtillery: true, armorNoCombat: true }, // Pacifique p. 6 : comme un marais
  waterHole: { name: "Trou d'eau", stopOnEnter: true, leaveStops: true, noArtillery: true, armorNoCombat: true, noCombatOnEnter: true }, // personne ne combat en y entrant
  stream: { name: 'Ruisseau', stopOnEnter: true }, // Pacifique p. 6
  balka: { name: 'Balka', stopOnEnter: true, leaveStops: true, fightPenalty: 1, defenseAll: 1 }, // Compendium, Terrain 65
  // cave : terrain qui reste quand la caverne est comblée (voir special-rules.js)
  hillCave: { name: 'Caverne de colline', cave: 'hill', infantryOnly: true, hillAdvantage: true, blocksLOS: 'unlessViewerOnHill' },
  mountainCave: { name: 'Caverne de montagne', cave: 'mountain', infantryOnly: true, mountain: true, defense: { infantry: 2, armor: 2 }, blocksLOS: 'unlessSameMassif' },
};

export const OBSTACLES = {
  roadblock: { // Terrain Pack p. 12
    name: 'Obstacle routier',
    fixed: true,
    infantryOnly: true,
    stopOnEnter: true,
    defense: { infantry: 1, armor: 1 },
    ignoreFirstFlag: true,
  },
  dragonTeeth: { name: 'Dents de dragon', fixed: true, infantryOnly: true, stopOnEnter: true }, // Front de l'Est p. 5
  abatis: { name: 'Abattis', removable: true, infantryOnly: true, stopOnEnter: true, infantryAttackPenalty: 1 }, // Compendium, Terrain 66
  bunker: {
    name: 'Bunker',
    fixed: true,
    infantryOnly: true,
    defense: { infantry: 1, armor: 2 },
    ignoreFirstFlag: true,
    blocksLOS: true,
  },
  casemate: { // Pacifique p. 9 : effets d'un bunker, utilisable par les deux camps
    name: 'Casemate',
    fixed: true,
    infantryOnly: true,
    defense: { infantry: 1, armor: 2 },
    ignoreFirstFlag: true,
    blocksLOS: true,
  },
  antitank: {
    name: 'Obstacle antichar',
    fixed: true,
    infantryOnly: true,
    ignoreFirstFlag: true,
  },
  sandbags: {
    name: 'Sacs de sable',
    removable: true,
    removeOnLeave: true,
    // « si le terrain n'apporte pas de défense, -1 dé contre infanterie et blindés »
    defense: { infantry: 1, armor: 1 },
    ignoreFirstFlag: true,
  },
  seawall: {
    name: 'Digue',
    fixed: true, // permanente, se traverse sans effet sur le déplacement (Omaha)
    defense: { infantry: 1, armor: 1 },
    ignoreFirstFlag: true,
  },
  barbed: {
    name: 'Barbelés',
    removable: true,
    stopOnEnter: true,
    infantryAttackPenalty: 1,
    armorRemoves: true,
  },
  mines: { // Terrain Pack p. 10 : arrêt obligatoire ; jeton révélé par l'ennemi (voir Game._mineCheck)
    name: 'Champ de mines',
    stopOnEnter: true,
  },
  bridge: {
    name: 'Pont',
    fixed: true,
  },
};
