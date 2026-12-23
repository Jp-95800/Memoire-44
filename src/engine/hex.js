// Géométrie hexagonale du plateau de Mémoire 44.
//
// Le plateau fait 9 rangées, alternativement 13 et 12 hexagones (pointe en haut).
// On utilise des coordonnées « doublées » : x = 2*col + (row impair ? 1 : 0), y = row.
//   - rangée paire  (0,2,4,6,8) : 13 hexagones, x = 0,2,...,24
//   - rangée impaire (1,3,5,7)  : 12 hexagones, x = 1,3,...,23
// Voisins d'un hexagone (x,y) : (x±2,y) et (x±1,y±1).
// Grand plateau (Breakthrough étendu, Jour J) : même largeur, 23 rangées (champ `rows` du scénario).
// Les fonctions ci-dessous prennent le nombre de rangées en dernier paramètre (9 par défaut).

export const ROWS = 9;
export const MAX_X = 24;

export const key = (x, y) => `${x},${y}`;
export const parseKey = (k) => k.split(',').map(Number);

/** Convertit (rangée, colonne dans la rangée) en coordonnées doublées. */
export const fromRowCol = (row, col) => ({ x: 2 * col + (row & 1), y: row });
export const toRowCol = (x, y) => ({ row: y, col: (x - (y & 1)) / 2 });

export function isValid(x, y, rows = ROWS) {
  if (!Number.isInteger(x) || !Number.isInteger(y)) return false;
  if (y < 0 || y >= rows) return false;
  if (((x + y) & 1) !== 0) return false;
  if (y % 2 === 0) return x >= 0 && x <= MAX_X;
  return x >= 1 && x <= MAX_X - 1;
}

const DIRS = [
  [2, 0], [1, -1], [-1, -1], [-2, 0], [-1, 1], [1, 1],
];

export function neighbors(x, y, rows = ROWS) {
  const out = [];
  for (const [dx, dy] of DIRS) {
    const nx = x + dx, ny = y + dy;
    if (isValid(nx, ny, rows)) out.push({ x: nx, y: ny });
  }
  return out;
}

export function distance(a, b) {
  const dy = Math.abs(a.y - b.y);
  const dx = Math.abs(a.x - b.x);
  return dy + Math.max(0, (dx - dy) / 2);
}

export function allHexes(rows = ROWS) {
  const out = [];
  for (let y = 0; y < rows; y++) {
    for (let x = y & 1; x <= MAX_X; x += 2) if (isValid(x, y, rows)) out.push({ x, y });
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
 */
export function sectionsOf(x, y) {
  if (y % 2 === 0) {
    if (x <= 6) return ['left'];
    if (x <= 16) return ['center'];
    return ['right'];
  }
  if (x <= 5) return ['left'];
  if (x === 7) return ['left', 'center'];
  if (x <= 15) return ['center'];
  if (x === 17) return ['center', 'right'];
  return ['right'];
}

/**
 * Sections vues DEPUIS le camp d'un joueur : la gauche et la droite d'un joueur sont
 * inversées par rapport à celles de son adversaire, puisqu'ils se font face.
 * Le camp du bas (homeEdge = 'bottom') voit « gauche » du côté des x petits ;
 * le camp du haut voit « gauche » du côté des x grands.
 */
export function sectionsFor(x, y, homeEdge) {
  const abs = sectionsOf(x, y);
  if (homeEdge !== 'top') return abs;
  const mirror = { left: 'right', center: 'center', right: 'left' };
  return abs.map((s) => mirror[s]);
}

/**
 * Directions de retraite : « vers son camp ».
 * homeEdge = 'top' (camp en haut, y décroissant) ou 'bottom' (y croissant).
 */
export function retreatNeighbors(x, y, homeEdge, rows = ROWS) {
  const dy = homeEdge === 'top' ? -1 : 1;
  return [
    { x: x - 1, y: y + dy },
    { x: x + 1, y: y + dy },
  ].filter((h) => isValid(h.x, h.y, rows));
}
