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
  at1941: {
    model: 'at', // Méditerranée p. 9 (avant 1942) : 1-2 hex OU combat, portée 3, une étoile touche les blindés
    name: 'Arme antichar',
    moveOrFight: true,
    range: 3,
    starHits: ['armor'],
    noTakeGround: true,
  },
  // Front de l'Est p. 6 : 3 hexagones et combat, 2 dés au contact et 1 à 2 hexagones, percée comme les blindés (overrun 'any' : second combat à toute portée)
  cavalry: { name: 'Cavalerie', move: 3, moveAndFight: true, dice: [0, 2, 1], overrun: 'any' },
  // Front de l'Est p. 5 et Equipment Pack p. 9 : 1 dé jusqu'à 5 hexagones, l'étoile touche ; jamais contre les blindés ; ne rapporte pas de médaille
  sniper: { name: "Tireur d'élite", figures: 1, moveAndFight: true, ignoreEnterNoCombat: true, retreatPerFlag: 3, dice: [0, 1, 1, 1, 1, 1], ignoreTerrain: true, starHits: ['infantry', 'artillery'], sniper: true, noMedal: true },
  resistance: {
    name: 'Résistance française (FFI)',
    ignoreEnterNoCombat: true,
    retreatPerFlag: 3,
    figures: 3,
  },
  // ---- Jour J (livret p. 4, 6 et 7), Equipment Pack p. 15-19 et Compendium ----
  // still : capacités de l'unité qui ne s'est pas déplacée ce tour-ci (starStill : pareil pour l'étoile)
  airborne: { name: 'Parachutistes américains', moveAndFight: true },
  // model : dessin de l'écusson, s'il est partagé avec une autre spécialité
  at1942: { model: 'at', name: 'Arme antichar (après 1942)', starHits: ['armor'], starStill: true, noTakeGround: true },
  mortar1942: { model: 'mortar', name: 'Mortier (après 1942)', noTakeGround: true, still: { dice: [0, 3, 2, 1, 1], ignoreTerrain: true, noLOS: true } },
  mg1942: { model: 'mg', name: 'Mitrailleuse (après 1942)', starHits: ['infantry'], starStill: true, noTakeGround: true },
  // parachutistes équipés (American Airborne) : matériel utilisable sans bouger ; sinon, 2 hexagones et combat comme une élite
  airborneMortar: { model: 'mortar', name: 'Parachutistes américains avec mortier', moveAndFight: true, noTakeGround: true, still: { dice: [0, 3, 2, 1, 1], ignoreTerrain: true, noLOS: true } },
  airborneMg: { model: 'mg', name: 'Parachutistes américains avec mitrailleuse', moveAndFight: true, starHits: ['infantry'], starStill: true, noTakeGround: true },
  // même chose pour une armée quelconque (New Flight Plan : Vierville, djébel Djaffa)
  eliteMortar: { model: 'mortar', name: "Forces d'élite avec mortier", moveAndFight: true, noTakeGround: true, still: { dice: [0, 3, 2, 1, 1], ignoreTerrain: true, noLOS: true } },
  eliteMg: { model: 'mg', name: "Forces d'élite avec mitrailleuse", moveAndFight: true, starHits: ['infantry'], starStill: true, noTakeGround: true },
  eliteAt: { model: 'at', name: "Forces d'élite avec arme antichar", moveAndFight: true, starHits: ['armor'], starStill: true, noTakeGround: true }, // VE-Day, Hitdorf
  engineer: { name: 'Troupes du Génie', closeDefense: 0, clearsMines: true },
  eliteEngineer: { model: 'engineer', name: "Troupes du Génie d'élite", moveAndFight: true, closeDefense: 0, clearsMines: true }, // Winter Wars, scénario 6
  supInf: { name: 'Infanterie soutenue', figures: 5, dice: [0, 3, 3, 2], support: 3, overrun: true },
  supArm: { name: 'Blindés soutenus', figures: 4, support: 3, closeAsInfantry: true },
  // commandos équipés (Sword Beach) : comme les parachutistes équipés
  commandoAt: { model: 'at', name: 'Commandos avec arme antichar', moveAndFight: true, starHits: ['armor'], starStill: true, noTakeGround: true },
  commandoMortar: { model: 'mortar', name: 'Commandos avec mortier', moveAndFight: true, noTakeGround: true, still: { dice: [0, 3, 2, 1, 1], ignoreTerrain: true, noLOS: true } },
  commandoMg: { model: 'mg', name: 'Commandos avec mitrailleuse', moveAndFight: true, starHits: ['infantry'], starStill: true, noTakeGround: true },
  // Funnies de Hobart (Equipment Pack p. 15) : blindés standard avec un accessoire ; asPlain = terrains et obstacles qui comptent comme une plaine
  funnies: { name: 'Funnies de Hobart', funnies: true },
  funBridge: { name: 'Funnies : pont', funnies: true, layBridge: true },
  funBobbin: { name: 'Funnies : bobine', funnies: true, asPlain: ['beach', 'marsh', 'barbed'] },
  funFascine: { name: 'Funnies : fascines', funnies: true, asPlain: ['ford'] },
  funPlough: { name: 'Funnies : soc démineur', funnies: true, clearsMines: 'free' },
  funPetard: { name: 'Funnies : mortier « pétard »', funnies: true, petard: true },
  // destroyer (Jour J p. 6-7) : unité de type artillerie, mais navale
  destroyer: { name: 'Destroyer', figures: 3, naval: true, move: 2, dice: [0, 3, 3, 2, 2, 1, 1, 1, 1], targetMarker: true, noTakeGround: true },
  // Campaign Book p. 77 (Dunkerque) : embarcation d'évacuation, activée comme une unité, en mer seulement
  craft: { name: "Embarcation d'évacuation", figures: 1, naval: true, craft: true, move: 2, noFight: true, noTakeGround: true, noBadge: true },
  // Campaign Book p. 11 (Troupes 21) : 3 commandos et 1 soldat ennemi qui les couvre tant qu'ils n'ont pas combattu
  brandenburg: { model: 'commando', name: 'Brandebourgeois', figures: 4, moveAndFight: true, disguise: true },
  flame: { name: 'Blindés lance-flammes', closeDefense: 1 },
  hunter: { // chasseurs de chars : 2 hexagones, 2 dés jusqu'à 4 ; à l'arrêt, ignorent les protections
    name: 'Chasseurs de chars', figures: 4, move: 2, dice: [0, 2, 2, 2, 2], starHits: ['armor'], starVulnerable: true,
    still: { ignoreTerrain: true }, retreatPerFlag: 2, noOverrun: true,
  },
  tiger: { name: 'Tigre', figures: 1, tough: true },
  heavyArt: { name: 'Artillerie lourde', dice: [0, 3, 3, 2, 2, 1, 1, 1, 1], targetMarker: true },
  mobile: { name: 'Artillerie mobile', move: 2, mobile: true },
  flak: { name: 'FLAK 88 (canons antichars lourds)', dice: [0, 2, 2, 2, 2], starHits: ['armor'], needsLOS: true },
  nebel: { name: 'Nebelwerfer', noCover: true, flagsNotIgnored: true },
  truck: { name: 'Camion de transport', figures: 1, vehicle: true, onWheels: true, noFight: true, noTakeGround: true, roadBonus: 2, resupply: true },
  halftrack: { name: 'Half-track', figures: 1, vehicle: true, onWheels: true, move: 2, dice: [0, 2, 2], noOverrun: true, resupply: true },
  // Trains (Terrain Pack p. 12-13) : locomotive et wagon activés ensemble, 1 à 3 hexagones sur la voie ; la grenade seule les touche
  train: { name: 'Train', figures: 4, noTakeGround: true, noBadge: true }, // pas d'écusson : le modèle suffit (le wagon n'est qu'un dessin)
  jeep: { name: 'Voitures tout-terrain', figures: 1, onWheels: true, move: 4, dice: [0, 3, 2, 1], moveAndFight: true, tough: true }, // Equipment Pack p. 7 : 1 à 3 figurines
  car: { name: 'Voiture de commandement', figures: 1, onWheels: true, move: 3, noFight: true, noTakeGround: true, tough: true, command: true },
};

// Effectif standard par type (livret p.4 : 4 soldats, 3 tanks, 2 canons)
export const DEFAULT_FIGURES = { infantry: 4, armor: 3, artillery: 2 };
