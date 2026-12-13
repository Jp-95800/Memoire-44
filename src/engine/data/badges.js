// Spécialités (badges / blasons) des unités du jeu de base.
// Les règles de chaque spécialité sont rattachées à la fiche de données,
// pas au modèle 3D : le rendu ne fait qu'afficher le blason.
//
//   moveAndFight   : peut se déplacer de 2 hexagones ET combattre
//   ignoreEnterNoCombat : peut combattre juste après être entré dans un terrain
//                    qui l'interdit (forêt, village, bocage)
//   retreatPerFlag : nombre maximal d'hexagones de retraite par drapeau
//   figures        : nombre de figurines par défaut (si non précisé par le scénario)

export const BADGES = {
  elite: { name: "Forces d'élite", moveAndFight: true },
  ranger: { name: 'Rangers américains', moveAndFight: true },
  para: { name: 'Parachutistes britanniques', moveAndFight: true },
  commando: { name: 'Commandos', moveAndFight: true },
  kommando: { name: 'Kommandos allemands', moveAndFight: true },
  ski: { // Front de l'Est p. 6 : troupes à skis finlandaises
    name: 'Troupes à skis finlandaises',
    move: 3,
    moveAndFight: true,
    ignoreEnterNoCombat: true,
    retreatPerFlag: 3,
    figures: 3,
    dice: [0, 3, 2], // 3 dés au contact, 2 dés à 2 hexagones, pas au-delà
  },
  // Matériel avant 1942 (Equipment Pack p. 19-20 ; Compendium, Matériel 2, 3 et 8). L'unité reste de l'infanterie.
  mortar: {
    name: 'Mortier',
    moveOrFight: true, // se déplace jusqu'à 2 hexagones OU combat
    range: 3,
    ignoreTerrain: true,
    noLOS: true,
    noTakeGround: true,
  },
  mg: {
    name: 'Mitrailleuse',
    moveOrFight: true,
    range: 3,
    starHits: ['infantry'],
    noTakeGround: true,
  },
  at: {
    name: 'Arme antichar',
    starHits: ['armor'],
    noTakeGround: true,
  },
  at1941: { // Méditerranée p. 9 (avant 1942) : 1-2 hex OU combat, portée 3, une étoile touche les blindés
    name: 'Arme antichar',
    moveOrFight: true,
    range: 3,
    starHits: ['armor'],
    noTakeGround: true,
  },
  resistance: {
    name: 'Résistance française (FFI)',
    ignoreEnterNoCombat: true,
    retreatPerFlag: 3,
    figures: 3,
  },
};

// Effectif standard par type (livret p.4 : 4 soldats, 3 tanks, 2 canons)
export const DEFAULT_FIGURES = { infantry: 4, armor: 3, artillery: 2 };
