// Tableau des renforts de l'extension Jour J (livret p. 4 ; Compendium, Actions 28).
// cost  : dés à dépenser (chaque dé ne sert qu'une fois) ; symboles : infantry, armor, grenade, star.
// place : règle de placement propre à l'unité (forest = forêt voisine d'une unité amie, near = à côté d'une unité amie,
//         supply = camion ou half-track : village contrôlé, et littoral pour le camion).
// funnies : seulement si la règle du scénario le permet (Sword, Juno, Gold) ; l'accessoire est choisi à l'appel.

export const REINFORCEMENTS = [
  { id: 'infantry', name: 'Infanterie', type: 'infantry', cost: { star: 1, infantry: 2 } },
  { id: 'at', name: 'Infanterie avec arme antichar', type: 'infantry', badge: 'at1942', cost: { star: 1, infantry: 3 } },
  { id: 'mortar', name: 'Infanterie avec mortier', type: 'infantry', badge: 'mortar1942', cost: { star: 1, infantry: 3 } },
  { id: 'mg', name: 'Infanterie avec mitrailleuse', type: 'infantry', badge: 'mg1942', cost: { star: 1, infantry: 3 } },
  { id: 'resistance', name: 'Résistants', type: 'infantry', badge: 'resistance', nation: 'fr', side: 'allies', place: 'forest', cost: { star: 1, infantry: 3 } },
  { id: 'elite', name: "Infanterie d'élite", type: 'infantry', badge: 'elite', cost: { star: 1, infantry: 4 } },
  { id: 'airborne', name: 'Parachutistes', type: 'infantry', badge: 'airborne', side: 'allies', place: 'near', cost: { star: 1, infantry: 4 } },
  { id: 'engineer', name: 'Génie', type: 'infantry', badge: 'engineer', cost: { star: 1, infantry: 4 } },
  { id: 'armor', name: 'Blindés', type: 'armor', cost: { star: 1, armor: 2 } },
  { id: 'funBridge', name: 'Funnies avec pont', type: 'armor', badge: 'funBridge', side: 'allies', funnies: true, cost: { star: 1, armor: 2 } },
  { id: 'funBobbin', name: 'Funnies avec bobine', type: 'armor', badge: 'funBobbin', side: 'allies', funnies: true, cost: { star: 1, armor: 2 } },
  { id: 'funFascine', name: 'Funnies avec fascines', type: 'armor', badge: 'funFascine', side: 'allies', funnies: true, cost: { star: 1, armor: 2 } },
  { id: 'funPlough', name: 'Funnies avec soc démineur', type: 'armor', badge: 'funPlough', side: 'allies', funnies: true, cost: { star: 1, armor: 2 } },
  { id: 'funPetard', name: 'Funnies avec mortier « pétard »', type: 'armor', badge: 'funPetard', side: 'allies', funnies: true, cost: { star: 1, armor: 2 } },
  { id: 'eliteArmor', name: "Blindés d'élite", type: 'armor', badge: 'elite', figs: 4, cost: { star: 1, armor: 3 } },
  { id: 'flame', name: 'Blindés lance-flammes', type: 'armor', badge: 'flame', side: 'allies', cost: { star: 1, armor: 3 } },
  { id: 'hunter', name: 'Chasseurs de chars', type: 'armor', badge: 'hunter', side: 'axis', cost: { star: 1, armor: 3 } },
  { id: 'artillery', name: 'Artillerie', type: 'artillery', cost: { star: 1, grenade: 3 } },
  { id: 'flak', name: 'Canons FLAK 88', type: 'artillery', badge: 'flak', side: 'axis', cost: { star: 1, grenade: 3 } },
  { id: 'mobile', name: 'Artillerie mobile', type: 'artillery', badge: 'mobile', cost: { star: 1, grenade: 4 } },
  { id: 'nebel', name: 'Nebelwerfer', type: 'artillery', badge: 'nebel', side: 'axis', cost: { star: 1, grenade: 4 } },
  { id: 'supInf', name: 'Infanterie soutenue', type: 'infantry', badge: 'supInf', cost: { star: 1, infantry: 2, grenade: 2 } },
  { id: 'supArm', name: 'Blindés soutenus', type: 'armor', badge: 'supArm', cost: { star: 1, armor: 2, grenade: 2 } },
  { id: 'tiger', name: 'Tigre', type: 'armor', badge: 'tiger', side: 'axis', cost: { star: 1, armor: 1, grenade: 3 } },
  { id: 'truck', name: 'Camion de transport', type: 'infantry', badge: 'truck', side: 'allies', place: 'supply', cost: { star: 1, infantry: 1, armor: 1, grenade: 1 } },
  { id: 'halftrack', name: 'Half-track', type: 'armor', badge: 'halftrack', side: 'axis', place: 'supply', cost: { star: 1, infantry: 1, armor: 1, grenade: 1 } },
  { id: 'car', name: 'Voiture de commandement', type: 'infantry', badge: 'car', side: 'axis', only5: true, max: 1 },
];
/** 4 étoiles : une unité au choix ; 5 étoiles : au choix, et elle peut arriver à côté d'une unité amie. */
export const ANY_COST = { star: 4 };
export const ANY_NEAR_COST = { star: 5 };
