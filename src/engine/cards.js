// Les 60 cartes de Commandement du jeu de base (d'après les photos fournies) :
// 40 cartes Section + 20 cartes Tactiques.
//
// Carte Section : orders = { left, center, right } (nombre d'unités par section ; 99 = toutes).
// Carte Tactique : `effect` désigne la règle spéciale (voir game.js, _setupTactic).
//   filter    : type d'unités activables ('infantry' | 'armor' | 'artillery' | 'infArt' | 'contact' | 'free')
//   fallback  : si aucune unité ne convient, on active à la place 1 unité au choix
// Le champ `text` reprend le texte de la carte (affiché au joueur).

const ALL = 99;
export const SECTION_LABEL = { left: 'flanc gauche', center: 'centre', right: 'flanc droit' };

export function makeDeck() {
  const cards = [];
  let n = 1;
  const add = (card, count = 1) => {
    for (let i = 0; i < count; i++) cards.push({ id: `c${n++}`, ...card });
  };
  const sec = (name, orders, count, extra = {}) =>
    add({ kind: 'section', name, orders, text: describeOrders(orders), ...extra }, count);
  const tac = (name, effect, spec, text, count = 1) =>
    add({ kind: 'tactic', name, effect, ...spec, text }, count);

  // --- 40 cartes Section ---
  const recon = { drawTwo: true, text1: 'Durant la pioche, tirez deux cartes, gardez-en une.' };
  sec('Reconnaissance (flanc gauche)', { left: 1 }, 2, recon);
  sec('Reconnaissance (centre)', { center: 1 }, 2, recon);
  sec('Reconnaissance (flanc droit)', { right: 1 }, 2, recon);
  sec('Reconnaissance en force', { left: 1, center: 1, right: 1 }, 3);
  sec('Accrochage (flanc gauche)', { left: 2 }, 4);
  sec('Accrochage (centre)', { center: 2 }, 5);
  sec('Accrochage (flanc droit)', { right: 2 }, 4);
  sec('Attaque (flanc gauche)', { left: 3 }, 3);
  sec('Attaque (centre)', { center: 3 }, 4);
  sec('Attaque (flanc droit)', { right: 3 }, 3);
  sec('Assaut (flanc gauche)', { left: ALL }, 2);
  sec('Assaut (centre)', { center: ALL }, 2);
  sec('Assaut (flanc droit)', { right: ALL }, 2);
  sec('Attaque frontale', { left: 2, center: 2, right: 2 }, 1);
  sec('Encerclement', { left: 2, right: 2 }, 1);

  // --- 20 cartes Tactiques ---
  tac('Ordre du QG', 'any', { orders: { any: 4 } }, 'Activez 4 unités de votre choix.', 2);
  tac('À l\'assaut !', 'any', { orders: { any: 4 }, filter: 'infantry', fallback: true },
    'Activez 4 unités d\'infanterie. Les restrictions de mouvement et de combat s\'appliquent normalement. Sans infanterie : 1 autre unité.', 2);
  tac('Assaut d\'infanterie', 'infantryAssault', { orders: { any: ALL }, filter: 'infantry', sameSection: true, fallback: true },
    'Activez toutes les unités d\'infanterie d\'une section. Elles peuvent se déplacer de 2 hexagones et combattre, ou de 3 hexagones sans combattre.', 2);
  tac('Assaut de blindés', 'armorAssault', { orders: { any: 4 }, filter: 'armor', fallback: true },
    'Activez 4 unités de blindés. Chaque blindé en combat rapproché attaque avec 1 dé de plus. Sans blindés : 1 autre unité.', 2);
  tac('Tir d\'artillerie', 'artillery', { orders: { any: ALL }, filter: 'artillery', fallback: true },
    'Activez toutes vos unités d\'artillerie : avancer jusqu\'à 3 hexagones, ou tirer deux fois de suite. Sans artillerie : 1 autre unité.');
  tac('Combat rapproché', 'closeCombat', { orders: { any: ALL }, filter: 'contact' },
    'Activez toutes vos unités d\'infanterie et de blindés au contact de l\'ennemi. Elles ne se déplacent pas mais combattent avec 1 dé de plus.');
  tac('Fusillade', 'firefight', { orders: { any: 4 }, filter: 'free' },
    'Activez 4 unités qui ne sont pas au contact de l\'ennemi. Elles ne se déplacent pas et tirent avec 1 dé de plus.');
  tac('Consolidation de position', 'consolidate', { orders: { any: 4 }, filter: 'infantry', fallback: true },
    'Activez 4 unités d\'infanterie : elles placent des sacs de sable sur leur hexagone.');
  tac('Infiltration', 'infiltration', { orders: { any: 1 }, filter: 'infantry', fallback: true },
    'Une unité d\'infanterie se déplace jusqu\'à 3 hexagones (sans restriction de terrain), combat avec 1 dé de plus, puis se déplace de nouveau jusqu\'à 3 hexagones.');
  tac('Action héroïque', 'heroic', { orders: {} },
    'Lancez autant de dés que de cartes en main (celle-ci comprise). Par symbole d\'unité, activez une unité de ce type ; par étoile, une unité de votre choix. Chacune combat avec 1 dé de plus. Puis mélangez pioche et défausse.');
  tac('Médecins & Mécaniciens', 'medics', { orders: {} },
    'Choisissez une unité qui a subi des pertes. Lancez autant de dés que de cartes en main (celle-ci comprise) : par symbole de ce type d\'unité ou étoile, rajoutez une figurine (sans dépasser l\'effectif initial). Si au moins une figurine revient, activez cette unité.');
  tac('Attaque aérienne', 'airstrike', { orders: {} },
    'Ciblez 1 à 4 unités ennemies adjacentes. 2 dés par hexagone pour les Alliés (1 pour les Allemands), sans tenir compte du terrain. Une perte par symbole de l\'unité, grenade ou étoile ; un drapeau = retraite d\'1 hexagone (jamais ignoré).');
  tac('Tir de barrage', 'barrage', { orders: {} },
    'Ciblez 1 unité ennemie. 4 dés, sans tenir compte du terrain. Une perte par symbole de l\'unité visée et par grenade (l\'étoile ne touche pas) ; un drapeau = retraite d\'1 hexagone (jamais ignoré).');
  tac('Embuscade', 'ambush', { reaction: 'ambush', orders: {} },
    'À jouer quand l\'adversaire déclare une attaque en combat rapproché, avant les dés : vous lancez vos dés en premier. Si l\'unité ennemie n\'est pas éliminée ni en retraite, elle attaque normalement. À la fin du tour, vous piochez une carte en premier.');
  // Carte jouée pendant SON tour (texte de la carte : « Donnez le même ordre que celui que vient de jouer votre adversaire »)
  tac('Contre-attaque', 'counter', { orders: {} },
    'Donnez le même ordre que celui que vient de jouer votre adversaire. Contre une carte Section, le flanc droit devient le flanc gauche et inversement. Contre un Assaut d\'infanterie, la contre-attaque a lieu dans la même section que celle de l\'adversaire.', 2);
  return cards;
}

/**
 * Paquet Breakthrough (80 cartes : 52 Section + 28 Tactiques), relevé dans docs/CARTES_BREAKTHROUGH_ET_AERIENNES.md.
 * `moves` : ordres de déplacement en plus, pour des unités prises n'importe où, qui bougent sans combattre.
 */
export function makeBreakthroughDeck() {
  const base = Object.fromEntries(makeDeck().map((c) => [c.name, c]));
  const cards = [];
  const add = (count, card) => { for (let i = 0; i < count; i++) cards.push({ ...card, id: `b${cards.length + 1}` }); };
  const sec = (name, count, moves = 0) => add(count, { ...base[name], ...(moves ? { moves } : {}), text: describeOrders(base[name].orders, moves) });
  const tac = (name, count, extra = {}) => add(count, { ...base[name], ...extra });
  const three = (name, [l, c, r], moves) => { sec(`${name} (flanc gauche)`, l, moves); sec(`${name} (centre)`, c, moves); sec(`${name} (flanc droit)`, r, moves); };

  // --- 52 cartes Section ---
  three('Reconnaissance', [2, 2, 2], 2);
  three('Accrochage', [5, 6, 5], 2);
  three('Attaque', [4, 5, 4], 1);
  three('Assaut', [3, 3, 3]);
  sec('Reconnaissance en force', 4);
  sec('Attaque frontale', 2);
  sec('Encerclement', 2);

  // --- 28 cartes Tactiques ---
  tac('Ordre du QG', 3);
  tac('À l\'assaut !', 3);
  tac('Assaut d\'infanterie', 2);
  tac('Assaut de blindés', 3);
  tac('Contre-attaque', 3);
  tac('Tir d\'artillerie', 2);
  tac('Fusillade', 2);
  tac('Embuscade', 2);
  tac('Action héroïque', 2);
  tac('Combat rapproché', 1);
  tac('Infiltration', 1);
  tac('Consolidation de position', 1, { filter: 'infArt',
    text: 'Activez 4 unités d\'infanterie et/ou d\'artillerie : elles placent des sacs de sable sur leur hexagone.' });
  tac('Médecins & Mécaniciens', 1, { multi: 4,
    text: 'Lancez 4 dés. Chaque symbole infanterie ou blindé rend une figurine à une de vos unités de ce type, chaque étoile à une unité de votre choix (sans dépasser l\'effectif initial). Vous pouvez activer toutes les unités ainsi soignées.' });
  tac('Attaque aérienne', 1, { bothSides: true,
    text: 'Ciblez 1 à 4 unités ennemies adjacentes. 2 dés par hexagone, sans tenir compte du terrain. Une perte par symbole de l\'unité, grenade ou étoile ; un drapeau = retraite d\'1 hexagone (jamais ignoré).' });
  tac('Tir de barrage', 1, { starHits: true,
    text: 'Ciblez 1 unité ennemie. 4 dés, sans tenir compte du terrain. Une perte par symbole de l\'unité visée, grenade ou étoile ; un drapeau = retraite d\'1 hexagone (jamais ignoré).' });
  return cards;
}

/** Paquet Overlord : les 60 cartes de deux boîtes, mélangées (Opération Overlord p. 3). */
export const makeOverlordDeck = () => ['o', 'p'].flatMap((l) => makeDeck().map((c) => ({ ...c, id: l + c.id.slice(1) })));

/** Paquet demandé par le scénario (`deck: "breakthrough"`) ; sinon celui du jeu de base. */
export const deckFor = (scenario) => ({ breakthrough: makeBreakthroughDeck, overlord: makeOverlordDeck }[scenario?.deck] ?? makeDeck)();

function describeOrders(o, moves = 0) {
  const q = (n) => (n >= ALL ? 'toutes vos unités' : `${n} unité${n > 1 ? 's' : ''}`);
  const parts = [];
  for (const k of ['left', 'center', 'right']) if (o[k]) parts.push(`${q(o[k])} (${SECTION_LABEL[k]})`);
  const more = moves ? ` Puis déplacez ${moves} autre${moves > 1 ? 's' : ''} unité${moves > 1 ? 's' : ''} de votre choix, n'importe où, sans combattre.` : '';
  return `Activez ${parts.join(' + ')}.${more}`;
}

/** Petit paquet simplifié pour les tests automatiques (pas le vrai paquet). */
export function makeTestDeck() {
  const cards = [];
  let n = 1;
  const add = (name, orders, count) => {
    for (let i = 0; i < count; i++) cards.push({ id: `t${n++}`, kind: 'section', name, orders });
  };
  add('Essai : flanc gauche (2)', { left: 2 }, 4);
  add('Essai : centre (3)', { center: 3 }, 4);
  add('Essai : flanc droit (2)', { right: 2 }, 4);
  add('Essai : partout (1 par section)', { left: 1, center: 1, right: 1 }, 4);
  add('Essai : assaut (n\'importe où, 4)', { any: 4 }, 4);
  return cards;
}
