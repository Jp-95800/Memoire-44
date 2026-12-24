// Plans d'eau de plusieurs hexagones (lacs, bassins, confluents, embouchures) : les hexagones voisins
// forment une seule étendue, avec une berge seulement du côté de la terre.
// La berge touche chaque côté ouvert au même endroit que les tuiles de rivière (demi-largeur 0,42) :
// les deux sortes de tuiles se raccordent.

import * as THREE from 'three';

const APO = Math.sqrt(3) / 2;
// côté k : face au voisin situé à l'angle 60·k (repère monde, z vers le bas)
const SIDE = [0, 1, 2, 3, 4, 5].map((k) => {
  const a = (k * Math.PI) / 3;
  return { nx: Math.cos(a), nz: Math.sin(a), tx: -Math.sin(a), tz: Math.cos(a) };
});
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** Minimum adouci : arrondit l'angle entre deux berges. */
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };

/** Distance à la berge en (x, z) ; `shore[k]` vrai si le côté k donne sur la terre. Infini sans berge. */
export function shoreDistance(x, z, shore) {
  let d = Infinity;
  for (let k = 0; k < 6; k++) {
    if (!shore[k]) continue;
    const s = SIDE[k];
    const along = x * s.tx + z * s.tz, off = APO - (x * s.nx + z * s.nz);
    const c = clamp(along, -0.5, 0.5);
    let e = Math.hypot(off, along - c);
    e -= 0.1 * Math.cos(Math.PI * c) ** 2; // berge un peu plus large au milieu du côté : contour moins raide
    d = d === Infinity ? e : smin(d, e, 0.3);
  }
  return d;
}

/** Hauteur relative de la berge (0 = terre, 1 = fond) : l'eau commence là où commence celle d'une tuile de rivière. */
const depth = (d) => clamp(d / 0.056, 0, 1);

/**
 * Géométries d'une tuile : { bank, water, side }. `shore[k]` / `sea[k]` : le côté k donne sur la terre / sur la mer
 * (l'eau descend alors de `level` à `seaLevel`). n : finesse du maillage.
 */
export function lakeGeometry(shore, { n = 8, level = -0.1, sea = [], seaLevel = -0.18 } = {}) {
  const waterY = (x, z) => {
    let k = 0;
    for (let i = 0; i < 6; i++) if (sea[i]) k = Math.max(k, 1 - (APO - (x * SIDE[i].nx + z * SIDE[i].nz)) / 0.5);
    return level + (seaLevel - level) * clamp(k, 0, 1);
  };
  return sheetGeometry(n, waterY, (x, z) => (waterY(x, z) - 0.04) * depth(shoreDistance(x, z, shore)));
}

/**
 * Tuile de littoral : { bank, water, side, surf }. `field` vient de coastField ; `river[k]` : l'eau remonte
 * au niveau de la rivière de ce côté. `surf` : liseré d'écume le long du rivage.
 */
export function coastGeometry(field, river, { n = 8, level = -0.18, riverLevel = -0.1 } = {}) {
  const waterY = (x, z) => {
    let k = 0;
    for (let i = 0; i < 6; i++) if (river[i]) k = Math.max(k, 1 - (APO - (x * SIDE[i].nx + z * SIDE[i].nz)) / 0.5);
    return level + (riverLevel - level) * clamp(k, 0, 1);
  };
  const landY = (x, z) => {
    const t = clamp((0.25 - field(x, z)) / 0.4, 0, 1); // pente douce : le sable descend sous l'eau
    return (waterY(x, z) - 0.06) * t * t * (3 - 2 * t);
  };
  return sheetGeometry(n, waterY, landY, { field, from: -0.2, to: -0.07 });
}

/** Tuile de rivière qui relie le centre à chaque côté ouvert (confluent en « Y », source) : `open` = angles des côtés, en degrés. */
export function streamGeometry(open, { n = 8, level = -0.1 } = {}) {
  const ends = open.map((a) => SIDE[a / 60]);
  const dist = (x, z) => Math.min(...ends.map((s) => { const t = clamp(x * s.nx + z * s.nz, 0, APO); return Math.hypot(x - s.nx * t, z - s.nz * t); }));
  return sheetGeometry(n, () => level, (x, z) => (level - 0.04) * depth(0.45 - dist(x, z)));
}

function sheetGeometry(n, waterY, landY, surf) {
  // maillage triangulaire régulier de l'hexagone : mêmes points sur les côtés que la tuile voisine
  const pts = [], index = [], id = new Map();
  for (let q = -n; q <= n; q++) for (let r = -n; r <= n; r++) {
    if (Math.abs(q + r) > n) continue;
    id.set(`${q},${r}`, pts.length);
    pts.push([(q * APO) / n, (q * 0.5 + r) / n]);
  }
  const tri = (...ks) => { const v = ks.map((k) => id.get(k.join())); if (v.every((i) => i !== undefined)) index.push(...v); };
  for (let q = -n; q <= n; q++) for (let r = -n; r <= n; r++) {
    tri([q, r], [q, r + 1], [q + 1, r]);
    tri([q + 1, r], [q, r + 1], [q + 1, r + 1]);
  }
  const make = (verts, idx) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    if (idx) g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };
  const sheet = (f) => pts.flatMap(([x, z]) => [x, f(x, z), z]);
  // jupe : tour de l'hexagone, du dessus jusqu'à la base
  const skirt = [];
  for (let k = 0; k < 6; k++) {
    const s = SIDE[k];
    for (let i = 0; i < n; i++) {
      const p = (j) => { const a = j / n - 0.5; return [s.nx * APO + s.tx * a, s.nz * APO + s.tz * a]; };
      const [a, b] = [p(i), p(i + 1)], ya = landY(...a), yb = landY(...b), y0 = -0.3;
      skirt.push(a[0], ya, a[1], b[0], yb, b[1], b[0], y0, b[1], a[0], ya, a[1], b[0], y0, b[1], a[0], y0, a[1]);
    }
  }
  const parts = { bank: make(sheet(landY), index), water: make(sheet(waterY), index), side: make(skirt) };
  if (surf) {
    // bande du maillage où surf.from < champ < surf.to (triangles coupés aux deux limites)
    const cut = (poly, inside) => poly.flatMap((p, i) => {
      const q = poly[(i + 1) % poly.length], a = inside(p[2]), b = inside(q[2]);
      const mid = a * b < 0 ? [p.map((v, c) => v + ((q[c] - v) * a) / (a - b))] : [];
      return a >= 0 ? [p, ...mid] : mid;
    });
    const out = [], val = pts.map(([x, z]) => surf.field(x, z));
    for (let i = 0; i < index.length; i += 3) {
      let poly = index.slice(i, i + 3).map((j) => [...pts[j], val[j]]);
      poly = cut(cut(poly, (v) => v - surf.from), (v) => surf.to - v);
      for (let j = 1; j + 1 < poly.length; j++) for (const [x, z] of [poly[0], poly[j], poly[j + 1]]) out.push(x, waterY(x, z) + 0.012, z);
    }
    if (out.length) parts.surf = make(out);
  }
  return parts;
}
