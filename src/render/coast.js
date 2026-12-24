// Trait de côte des grands plateaux du Jour J : le rivage traverse les hexagones de littoral et d'embouchure
// en une ligne continue, comme sur le plateau imprimé (sable côté terre, eau côté mer).
// Calcul seul, sans three.js : la mise en maillage est dans lake.js (sheetGeometry).

const APO = Math.sqrt(3) / 2;
const SIDE = [0, 1, 2, 3, 4, 5].map((k) => ({ nx: Math.cos((k * Math.PI) / 3), nz: Math.sin((k * Math.PI) / 3) }));
const SEAWARD = new Set(['sea', 'coast', 'estuary']);
const RIVER = new Set(['river', 'frozenRiver', 'pond']);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Distance d'un point au segment qui va du centre de l'hexagone à (bx, bz). */
function toCentre(x, z, bx, bz) {
  const t = clamp((x * bx + z * bz) / (bx * bx + bz * bz), 0, 1);
  return Math.hypot(x - bx * t, z - bz * t);
}

/** Valeur au sommet commun à trois hexagones (dans n'importe quel ordre) : 1 = terre, -1 = mer, 0 = la côte passe par ce sommet. */
export function cornerValue(terrains) {
  const t = terrains.filter((v) => v !== undefined);
  const sea = t.includes('sea');
  if (t.some((v) => !SEAWARD.has(v))) return sea ? 0 : 1;
  return sea ? -1 : -0.3;
}

/**
 * Fonction f(x, z) d'un hexagone de littoral ou d'embouchure : positive sur le sable, négative dans l'eau.
 * `near[k]` : terrain du voisin à l'angle 60·k (undefined hors du plateau) ; `inland[k]` : ce voisin est une embouchure
 * en amont, qui ne touche pas la mer. Le long d'un côté, f ne dépend que des deux sommets : les hexagones se raccordent.
 */
export function coastField(terrain, near, inland = []) {
  // hors du plateau : même terrain que de l'autre côté, pour que la côte sorte tout droit
  const mirror = [3, 2, 1, 0, 5, 4];
  const corner = SIDE.map((_, k) => {
    const a = near[k], b = near[(k + 1) % 6];
    if (a === undefined && b === undefined) return cornerValue([terrain, near[mirror[k]], near[mirror[(k + 1) % 6]]]);
    return cornerValue([terrain, inland[k] ? 'river' : a, inland[(k + 1) % 6] ? 'river' : b]);
  });
  const mouths = terrain === 'estuary' ? SIDE.filter((_, k) => RIVER.has(near[k]) || inland[k]) : [];
  const out = SIDE.filter((_, k) => near[k] === 'sea').reduce((s, v) => [s[0] + v.nx, s[1] + v.nz], [0, 0]);
  const len = Math.hypot(...out);
  const beds = mouths.map((s) => [s.nx * APO, s.nz * APO]);
  if (beds.length && len > 0.1) beds.push([(out[0] / len) * APO, (out[1] / len) * APO]);
  return (x, z) => {
    const h = SIDE.map((s) => Math.max(0, APO - (x * s.nx + z * s.nz)));
    let sum = 0, f = 0;
    for (let i = 0; i < 6; i++) { // interpolation lisse entre les six sommets, linéaire le long des côtés
      const w = h[(i + 2) % 6] * h[(i + 3) % 6] * h[(i + 4) % 6] * h[(i + 5) % 6];
      sum += w; f += w * corner[i];
    }
    f = sum > 1e-9 ? f / sum : 0;
    for (const [bx, bz] of beds) f = Math.min(f, (toCentre(x, z, bx, bz) - 0.4) / 0.1); // lit du cours d'eau
    return f;
  };
}
