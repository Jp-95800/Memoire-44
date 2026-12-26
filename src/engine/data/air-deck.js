// New Flight Plan : les 30 cartes Combat aérien et les trois types d'avions (docs/CARTES_BREAKTHROUGH_ET_AERIENNES.md, § 2).
//
//   types  : avions concernés ; absent = carte jouée par une unité au sol
//   when   : 'plane'  avec un avion activé, avant son déplacement       'duel'      avant les dés d'un duel
//            'ground' quand une de vos unités au sol attaque un avion   'oppToken'  un avion ennemi pose un jeton sur votre unité
//            'oppDuel' un avion ennemi engage le vôtre
//   mgDice, bombDice : dés par jeton ; antitank : dés par bombe sur des blindés ou un bunker ; stack : jetons sur un seul hexagone
//   star   : l'étoile touche ; firm : les drapeaux ne peuvent pas être ignorés

export const PLANES = {
  fighter: { name: 'Chasseur', mg: 9, bomb: 0, duel: 3 },
  fb: { name: 'Chasseur-bombardier', mg: 3, bomb: 3, duel: 2 },
  bomber: { name: 'Bombardier', mg: 0, bomb: 6, duel: 1 },
};
export const PLANE_TYPES = Object.keys(PLANES);
export const AIR_MOVE = 4;

const C = ['fighter'], CB = ['fb'], B = ['bomber'];
export const AIR_CARDS = [
  { code: 'AC01', name: 'Roquettes antichar', count: 2, types: CB, when: 'plane', antitank: 3, star: true, firm: true, text: 'Attaque standard, mais 3 dés par bombe posée sur des blindés ou un bunker (1 dé sur les autres cibles). L\'étoile touche, les drapeaux ne peuvent pas être ignorés.' },
  { code: 'AC02', name: 'Cible prioritaire', count: 2, types: CB, when: 'plane', stack: 'bomb', star: true, firm: true, text: 'Jusqu\'à 3 bombes sur un même hexagone, et 1 jeton sur chacun des autres. L\'étoile touche, les drapeaux ne peuvent pas être ignorés.' },
  { code: 'AC03', name: 'Tirs nourris', count: 2, types: CB, when: 'plane', mgDice: 2, star: true, text: 'Attaque standard, mais 2 dés par jeton mitrailleuse. L\'étoile touche pour tous les lancers de cette attaque.' },
  { code: 'AC04', name: 'Tapis de bombes', count: 2, types: B, when: 'plane', carpet: true, star: true, firm: true, text: 'Une seule bombe sur un hexagone survolé : 2 dés sur cet hexagone et 1 dé sur chaque hexagone voisin, vos unités comprises. L\'étoile touche, les drapeaux ne peuvent pas être ignorés.' },
  { code: 'AC05', name: 'Saturation', count: 2, types: B, when: 'plane', stack: 'bomb', star: true, firm: true, text: 'Jusqu\'à 3 bombes sur un même hexagone, et 1 sur chacun des autres. L\'étoile touche, les drapeaux ne peuvent pas être ignorés.' },
  { code: 'AC06', name: 'Bombardement ciblé', count: 2, types: B, when: 'plane', bombDice: 2, star: true, firm: true, text: 'Attaque standard, mais 2 dés par bombe. L\'étoile touche, les drapeaux ne peuvent pas être ignorés.' },
  { code: 'AC07', name: 'Batteries anti-aériennes', count: 2, when: 'ground', flak: 2, text: 'Une de vos unités au sol attaque un avion : 2 dés de plus, la grenade et l\'étoile touchent. Le coup doit toujours être confirmé.' },
  { code: 'AC08', name: 'DCA camouflée', count: 2, when: 'oppToken', flak: 1, text: 'Un avion ennemi pose un jeton sur votre unité : elle tire aussitôt sur lui avec 1 dé de plus, la grenade et l\'étoile touchent. L\'avion qui survit continue.' },
  { code: 'AC09', name: 'Dans le soleil', count: 2, types: [...C, ...CB, ...B], when: 'oppDuel', flak: 1, text: 'Un avion ennemi engage un duel avec le vôtre : vous tirez en premier avec 1 dé de plus, la grenade et l\'étoile touchent. L\'ennemi qui survit continue son duel.' },
  { code: 'AC10', name: 'Tête brûlée', count: 3, types: [...C, ...CB, ...B], when: 'plane', free: true, draw: true, text: 'Activez votre avion gratuitement, où qu\'il soit, en plus des unités de votre carte de Commandement. Piochez une carte Combat aérien à la fin du tour.' },
  { code: 'AC11', name: 'Doublez le feu', count: 3, types: C, when: 'plane', mgDice: 2, star: true, text: 'Attaque standard, mais 2 dés par jeton mitrailleuse. L\'étoile touche.' },
  { code: 'AC12', name: 'Feu à volonté', count: 2, types: C, when: 'plane', stack: 'mg', star: true, text: 'Jusqu\'à 3 jetons mitrailleuse sur un même hexagone, et 1 sur chacun des autres. L\'étoile touche.' },
  { code: 'AC13', name: 'Pleins gaz', count: 1, types: C, when: 'plane', move: 8, noFight: true, text: 'Le chasseur se déplace jusqu\'à 8 hexagones, mais ne combat pas ce tour-ci.' },
  { code: 'AC14', name: 'As des as', count: 1, types: C, when: 'duel', ace: 2, text: 'En duel, votre chasseur lance 2 dés de plus, la grenade et l\'étoile touchent. Le coup doit toujours être confirmé.' },
  { code: 'AC15', name: 'Repérage', count: 2, types: C, when: 'plane', noFight: true, spot: true, text: 'Le chasseur ne combat pas. Les unités ennemies voisines de son hexagone d\'arrivée sont repérées : vos unités au sol les attaquent avec 1 dé de plus ce tour-ci.' },
];
export function makeAirDeck() {
  const out = [];
  for (const { count, ...c } of AIR_CARDS) for (let i = 0; i < count; i++) out.push({ ...c, id: `${c.code}-${i + 1}` });
  return out;
}

/** Supériorité aérienne, de 1939 à 1945 (livret New Flight Plan, p. 3) : A = Axe, L = Alliés, - = personne. */
const TABLE = { ouest: 'AAAAALL', pacifique: 'AAAA-LL', est: 'AAAA---', mediterranee: '-AA--LL' };
export function airSuperiority(scenario) {
  const forced = scenario.rules?.airSuperiority;
  if (forced) return forced;
  return { A: 'axis', L: 'allies' }[TABLE[scenario.front]?.[scenario.year - 1939]] ?? null;
}
/** Les règles aériennes ont-elles un sens ici ? (`noAir` : le livret du scénario les interdit) */
export const airAllowed = (scenario) => !scenario?.noAir;
