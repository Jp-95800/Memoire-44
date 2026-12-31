// Géométrie hexagonale du plateau de Mémoire 44.
//
// Le plateau fait 9 rangées, alternativement 13 et 12 hexagones (pointe en haut).
// On utilise des coordonnées « doublées » : x = 2*col + (row impair ? 1 : 0), y = row.
//   - rangée paire  (0,2,4,6,8) : 13 hexagones, x = 0,2,...,24
//   - rangée impaire (1,3,5,7)  : 12 hexagones, x = 1,3,...,23
// Voisins d'un hexagone (x,y) : (x±2,y) et (x±1,y±1).
// Grand plateau (Breakthrough étendu, Jour J) : même largeur, 23 rangées (champ `rows` du scénario).
// Plateau Overlord : deux plateaux côte à côte, 9 rangées de 26 et 25 hexagones (champ `cols: 26` du scénario).
// Les fonctions ci-dessous prennent la taille en dernier paramètre : un nombre de rangées (9 par défaut),
// ou `{ rows, maxX }` pour un plateau d'une autre largeur (voir `boardDims`).

export const ROWS = 9;
export const MAX_X = 24;
/** Pas en x d'une carte à la suivante quand plusieurs plateaux du Jour J sont posés côte à côte (voir multiboard.js). */
export const BOARD_WIDTH = 26;

/** Taille du plateau d'un scénario, à passer aux fonctions ci-dessous (`game.dims`). */
export function boardDims(scenario) {
  const rows = scenario.rows ?? ROWS, cols = scenario.cols ?? 13;
  if (scenario.boards) return { rows, maxX: 2 * (cols - 1), boards: scenario.boards.map((b) => [b.y, b.y + (b.rows ?? 23) - 1]) }; // cartes décalées en hauteur
  return cols === 13 ? rows : { rows, maxX: 2 * (cols - 1) };
}
export const maxXOf = (size) => size?.maxX ?? MAX_X;

export const key = (x, y) => `${x},${y}`;
export const parseKey = (k) => k.split(',').map(Number);

/** Convertit (rangée, colonne dans la rangée) en coordonnées doublées. */
export const fromRowCol = (row, col) => ({ x: 2 * col + (row & 1), y: row });
export const toRowCol = (x, y) => ({ row: y, col: (x - (y & 1)) / 2 });

export function isValid(x, y, size = ROWS) {
  const rows = size.rows ?? size, maxX = size.maxX ?? MAX_X;
  if (!Number.isInteger(x) || !Number.isInteger(y)) return false;
  if (y < 0 || y >= rows) return false;
  if (((x + y) & 1) !== 0) return false;
  if (size.boards) {
    const i = Math.floor(x / BOARD_WIDTH), on = (r) => !!r && y >= r[0] && y <= r[1];
    if (!on(size.boards[i]) || (x % BOARD_WIDTH === BOARD_WIDTH - 1 && !on(size.boards[i + 1]))) return false; // hexagone de jonction : il faut ses deux moitiés
  }
  if (y % 2 === 0) return x >= 0 && x <= maxX;
  return x >= 1 && x <= maxX - 1;
}

const DIRS = [
  [2, 0], [1, -1], [-1, -1], [-2, 0], [-1, 1], [1, 1],
];

export function neighbors(x, y, size = ROWS) {
  const out = [];
  for (const [dx, dy] of DIRS) {
    const nx = x + dx, ny = y + dy;
    if (isValid(nx, ny, size)) out.push({ x: nx, y: ny });
  }
  return out;
}

export function distance(a, b) {
  const dy = Math.abs(a.y - b.y);
  const dx = Math.abs(a.x - b.x);
  return dy + Math.max(0, (dx - dy) / 2);
}

export function allHexes(size = ROWS) {
  const rows = size.rows ?? size, maxX = maxXOf(size);
  const out = [];
  for (let y = 0; y < rows; y++) {
    for (let x = y & 1; x <= maxX; x += 2) if (isValid(x, y, size)) out.push({ x, y });
  }
  return out;
}

// --- Plan euclidien (hexagones pointe en haut, rayon 1) -----------------------
export const SQRT3 = Math.sqrt(3);
export const planePos = (x, y) => ({ px: x * (SQRT3 / 2), py: y * 1.5 });

/**
 * Sections du plateau traversées par un hexagone : 'left', 'center', 'right'.
 * Le pointillé rouge passe entre les colonnes 3/4 et 8/9 sur les rangées
 * paires, et AU MILIEU d'un hexagone sur les rangées impaires (x = 7 et x = 17),
 * qui appartient alors aux deux sections.
 * (À vérifier sur le plateau physique, cf. synthèse étape 1.)
 * Plateau Overlord : trois sections doubles, une par général (lignes 17 et 33 ; voir `halfSections` pour les six sections).
 */
export function sectionLines(size = ROWS) {
  const maxX = maxXOf(size);
  if (maxX === MAX_X) return [7, 17];
  const a = 2 * Math.floor(maxX / 6) + 1; // impair : la ligne passe au milieu d'un hexagone des rangées impaires
  return [a, maxX - a];
}
export function sectionsOf(x, y, size = ROWS) {
  const [a, b] = sectionLines(size);
  if (y % 2 === 0) {
    if (x < a) return ['left'];
    if (x < b) return ['center'];
    return ['right'];
  }
  if (x < a) return ['left'];
  if (x === a) return ['left', 'center'];
  if (x < b) return ['center'];
  if (x === b) return ['center', 'right'];
  return ['right'];
}

/** Plateau Overlord : lignes des six sections (deux par général) ; celles du milieu de chaque paire sont 7, 25 et 43. */
export const halfLines = (size) => { const maxX = maxXOf(size); return maxX === MAX_X ? [] : [7, 17, 25, maxX - 17, maxX - 7]; };
/** Section(s), de 0 à 5 de gauche à droite, d'un hexagone du plateau Overlord (deux s'il est à cheval sur une ligne). */
export function halfSections(x, y, size) {
  const lines = halfLines(size), i = lines.filter((l) => l < x).length;
  return y % 2 && lines.includes(x) ? [i, i + 1] : [i];
}

/**
 * Sections vues DEPUIS le camp d'un joueur : la gauche et la droite d'un joueur sont
 * inversées par rapport à celles de son adversaire, puisqu'ils se font face.
 * Le camp du bas (homeEdge = 'bottom') voit « gauche » du côté des x petits ;
 * le camp du haut voit « gauche » du côté des x grands.
 */
export function sectionsFor(x, y, homeEdge, size = ROWS) {
  const abs = sectionsOf(x, y, size);
  if (homeEdge !== 'top') return abs;
  const mirror = { left: 'right', center: 'center', right: 'left' };
  return abs.map((s) => mirror[s]);
}

/**
 * Directions de retraite : « vers son camp ».
 * homeEdge = 'top' (camp en haut, y décroissant) ou 'bottom' (y croissant).
 */
export function retreatNeighbors(x, y, homeEdge, size = ROWS) {
  const dy = homeEdge === 'top' ? -1 : 1;
  return [
    { x: x - 1, y: y + dy },
    { x: x + 1, y: y + dy },
  ].filter((h) => isValid(h.x, h.y, size));
}
