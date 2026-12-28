// Décors des terrains du Terrain Pack, du Front de l'Est et de la Guerre du Pacifique : bâtiments, cavernes, tranchées, ravins, ruisseaux…
// Formes simples (quelques boîtes et cylindres), posées au fond et sur les bords de l'hexagone : le centre reste libre pour les figurines.
import * as THREE from 'three';

const rad = (d) => (d * Math.PI) / 180;
const DIRS = [[2, 0, 0], [1, 1, 60], [-1, 1, 120], [-2, 0, 180], [-1, -1, 240], [1, -1, 300]];

/** Modèle de tuile qui sert de fond (les autres terrains de cette liste sont posés sur la plaine). */
export const BASE = { palmGrove: 'plain', forestHill: 'forest', hillCave: 'hill', mountainCave: 'mountain' };
for (const t of ['barracks', 'industrial', 'lighthouse', 'station', 'laborCamp', 'powerPlant', 'chateau', 'prisonCamp', 'radar', 'dam', 'fortress', 'depot', 'hospital', 'hq', 'quay', 'levee', 'flooded', 'ravine', 'trench', 'ricePaddy', 'waterHole', 'stream', 'balka']) BASE[t] = 'plain';

/** Tracés continus d'un hexagone à l'autre : largeur et couleurs [bord, fond]. */
const LINES = { ravine: [0.62, '#6d5232', '#33261a'], trench: [0.4, '#a58a5c', '#4a3822'], balka: [0.8, '#8c7a48', '#6f6a3c'], stream: [0.3, '#a99a68', '#4f97cf'], levee: [0.5, '#8a9a5c', '#a7ae74'], dam: [0.42, '#8d9196', '#b9bdc0'] };

export function drawTerrain(board, g, cell, h) {
  const t = cell.terrain;
  if (!BASE[t]) return null;
  const hi = board.quality === 'high', out = new THREE.Group();
  const put = (geo, color, x, y, z, ry = 0) => {
    const m = new THREE.Mesh(geo, board.mat(color));
    m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = hi; m.receiveShadow = hi; m.raycast = () => {};
    out.add(m); return m;
  };
  const box = (w, k, d, color, x, z, y = k / 2, ry = 0) => put(new THREE.BoxGeometry(w, k, d), color, x, y, z, ry);
  const cyl = (r, k, color, x, z, y = k / 2, r2 = r, n = hi ? 12 : 7) => put(new THREE.CylinderGeometry(r2, r, k, n), color, x, y, z);
  /** Bâtiment à toit à deux pans (prisme couché). */
  const house = (w, k, d, wall, roof, x, z, ry = 0) => {
    box(w, k, d, wall, x, z, k / 2, ry);
    const p = put(new THREE.CylinderGeometry(d * 0.62, d * 0.62, w * 1.06, 3), roof, x, k + d * 0.17, z);
    p.rotation.set(0, ry, Math.PI / 2, 'YXZ'); p.scale.set(0.6, 1, 1);
  };
  const post = (x, z, k = 0.3, color = '#5a4426') => box(0.035, k, 0.035, color, x, z);
  const back = -0.52; // fond de l'hexagone (côté opposé au joueur du bas)

  if (LINES[t]) {
    const [w, edge, inner] = LINES[t];
    const same = DIRS.filter(([dx, dy]) => board.game.board.get(`${h.x + dx},${h.y + dy}`)?.terrain === t).map((d) => d[2]);
    const angs = same.length > 1 ? same : same.length ? [same[0], same[0] + 180] : [0, 180];
    const high = t === 'dam' ? 0.16 : t === 'levee' ? 0.08 : 0.014;
    for (const a of angs) for (const [k, ww, col] of [[0, w, edge], [1, w * 0.6, inner]]) {
      const m = box(ww, high, 0.88, col, Math.cos(rad(a)) * 0.43, Math.sin(rad(a)) * 0.43, high / 2 + k * 0.012 + 0.004, -rad(a) + Math.PI / 2);
      m.castShadow = high > 0.05 && hi;
    }
    cyl(w / 2, high, edge, 0, 0, high / 2 + 0.005); cyl(w * 0.3, high, inner, 0, 0, high / 2 + 0.018);
    if (t === 'trench') for (const a of angs) for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { // sacs de terre au bord
      const u = 0.25 + i * 0.22, v = s * w * 0.62;
      box(0.17, 0.09, 0.1, i % 2 ? '#c9b27a' : '#b79f68', Math.cos(rad(a)) * u - Math.sin(rad(a)) * v, Math.sin(rad(a)) * u + Math.cos(rad(a)) * v, 0.05, -rad(a));
    }
    if (t === 'dam') for (const a of angs) box(0.1, 0.22, 0.06, '#6f7478', Math.cos(rad(a)) * 0.6, Math.sin(rad(a)) * 0.6, 0.26);
  } else if (t === 'forestHill') { // rebord de la colline autour des arbres
    for (const [, , a] of DIRS) box(0.84, 0.12, 0.14, board.winter ? '#8f9a94' : '#7d8a4c', Math.cos(rad(a)) * 0.76, Math.sin(rad(a)) * 0.76, 0.06, -rad(a) + Math.PI / 2);
  } else if (t === 'flooded' || t === 'ricePaddy' || t === 'waterHole') {
    const pool = (x, z, sx, sz) => { const m = cyl(1, 0.015, board.winter ? '#c9dfea' : t === 'waterHole' ? '#6b7f5f' : '#5b9fb5', x, z, 0.012); m.scale.set(sx, 1, sz); m.castShadow = false; };
    if (t === 'flooded') { pool(0, 0, 0.78, 0.7); for (const [x, z] of [[-0.45, -0.35], [0.4, 0.42], [0.1, -0.5]]) box(0.03, 0.2, 0.03, '#7d8f4a', x, z); }
    else if (t === 'waterHole') for (const [x, z, r] of [[-0.42, -0.35, 0.24], [0.4, -0.4, 0.2], [0.45, 0.3, 0.26], [-0.4, 0.4, 0.2], [0, 0, 0.17]]) { cyl(r * 1.25, 0.02, '#7a6240', x, z, 0.008).castShadow = false; pool(x, z, r, r * 0.85); }
    else for (let i = -1; i <= 1; i++) { // casiers noyés séparés par des diguettes
      const w = i ? 1.0 : 1.45;
      box(w, 0.012, 0.4, '#6fb0a6', 0, i * 0.46, 0.012).castShadow = false; box(w, 0.05, 0.05, '#7c6a3c', 0, i * 0.46 + 0.23, 0.025);
      for (let k = -2; k <= 2; k++) box(0.03, 0.14, 0.03, '#7fb04a', k * w * 0.19, i * 0.46);
    }
  } else if (t === 'palmGrove') {
    for (const [x, z, k] of [[-0.55, -0.35, 0.7], [0.05, -0.66, 0.85], [0.58, -0.32, 0.65], [0.55, 0.4, 0.6], [-0.55, 0.42, 0.75]]) {
      cyl(0.045, k, '#8a6a42', x, z, k / 2, 0.03, 5);
      for (let i = 0; i < (hi ? 6 : 4); i++) { const a = i * Math.PI * 2 / (hi ? 6 : 4) + x, m = box(0.4, 0.02, 0.11, i % 2 ? '#4f8f3a' : '#3f7a30', x + Math.cos(a) * 0.17, z + Math.sin(a) * 0.17, k + 0.01); m.rotation.set(0, -a, -0.35, 'YXZ'); }
    }
  } else if (t === 'hillCave' || t === 'mountainCave') { // entrée noire encadrée de bois, au pied du relief, visible des deux camps
    const y = 0.44, z = -0.42; // bouche ouverte dans un tertre, sur le plateau du relief
    {
      const m = put(new THREE.SphereGeometry(0.42, hi ? 12 : 8, hi ? 8 : 5), t === 'hillCave' ? '#8a8272' : '#6e6c64', 0, 0.36, -0.62); m.scale.set(1.15, 0.95, 0.6);
      box(0.4, 0.3, 0.14, '#15120f', 0, z, y + 0.12); box(0.54, 0.07, 0.18, '#6b4b2a', 0, z, y + 0.3); for (const x of [-0.24, 0.24]) box(0.07, 0.32, 0.18, '#6b4b2a', x, z, y + 0.12);
    }
  } else if (t === 'quay') { // quai de planches et bittes d'amarrage
    box(1.5, 0.07, 0.95, '#8f887b', 0, 0, 0.035); for (const x of [-0.6, 0, 0.6]) cyl(0.05, 0.14, '#33363a', x, 0.42, 0.13);
    for (const [x, z] of [[-0.5, -0.32], [0.55, -0.3]]) box(0.24, 0.2, 0.2, '#a5814d', x, z, 0.17, 0.3);
  } else if (t === 'lighthouse') {
    cyl(0.2, 0.95, '#f1ede1', -0.42, back + 0.1, 0.475, 0.13); cyl(0.17, 0.16, '#c0392b', -0.42, back + 0.1, 0.42, 0.16); cyl(0.1, 0.16, '#f7d560', -0.42, back + 0.1, 1.02); cyl(0.15, 0.12, '#c0392b', -0.42, back + 0.1, 1.16, 0.01);
    house(0.42, 0.24, 0.3, '#eadfc4', '#a04632', 0.35, back);
  } else if (t === 'radar') { // antenne grillagée sur un socle de béton
    box(0.34, 0.2, 0.34, '#8a8d86', 0, back); const d = box(0.85, 0.5, 0.04, '#4c5a4a', 0, back, 0.55); d.rotation.x = -0.25;
    for (let i = -2; i <= 2; i++) { const m = box(0.02, 0.5, 0.06, '#aab4a5', i * 0.18, back, 0.55); m.rotation.x = -0.25; }
    house(0.3, 0.2, 0.24, '#7c8274', '#59614f', 0.55, 0.35);
  } else if (t === 'fortress') { // enceinte de béton crénelée
    for (const [x, z, ry, w] of [[0, -0.7, 0, 1.0], [-0.62, -0.32, 1.047, 0.8], [0.62, -0.32, -1.047, 0.8]]) box(w, 0.34, 0.16, '#8f928b', x, z, 0.17, ry);
    for (const [x, z] of [[-0.48, -0.66], [0.48, -0.66], [-0.76, 0.02], [0.76, 0.02]]) { cyl(0.17, 0.46, '#7e817a', x, z); cyl(0.19, 0.07, '#6b6e68', x, z, 0.48); }
    box(0.3, 0.06, 0.03, '#1d1d1d', 0, -0.61, 0.22);
  } else if (t === 'hospital') { // tente blanche à croix rouge
    house(0.95, 0.24, 0.5, '#f4f1e8', '#ffffff', 0, back); box(0.24, 0.02, 0.07, '#d2433a', 0, back + 0.2, 0.41).rotation.x = 0.9; box(0.07, 0.02, 0.24, '#d2433a', 0, back + 0.2, 0.41).rotation.x = 0.9;
    post(0.62, back, 0.75); box(0.24, 0.17, 0.02, '#ffffff', 0.5, back, 0.66); box(0.13, 0.04, 0.03, '#d2433a', 0.5, back, 0.66); box(0.04, 0.13, 0.03, '#d2433a', 0.5, back, 0.66);
  } else if (t === 'hq') { // tente de commandement, antenne, fanion
    house(0.75, 0.24, 0.5, '#6f7a4c', '#59643c', -0.15, back); post(0.42, back, 0.95, '#333333'); post(-0.65, back, 0.8); box(0.26, 0.17, 0.02, '#c0392b', -0.52, back, 0.7);
    box(0.3, 0.14, 0.2, '#8b6b3e', 0.58, 0.1);
  } else if (t === 'depot') {
    house(0.7, 0.26, 0.42, '#8a7a58', '#5d5340', -0.25, back); for (const [x, z, y] of [[0.42, -0.45, 0.09], [0.6, -0.3, 0.09], [0.5, -0.38, 0.27]]) box(0.2, 0.18, 0.18, '#a5814d', x, z, y, 0.4);
    for (const [x, z] of [[0.62, 0.3], [0.5, 0.44], [-0.62, 0.3]]) cyl(0.08, 0.2, '#6a4a3a', x, z);
  } else if (t === 'industrial' || t === 'powerPlant') {
    const p = t === 'powerPlant'; box(0.8, 0.36, 0.44, p ? '#a9a59a' : '#a4674e', -0.1, back); for (let i = 0; i < 3; i++) box(0.24, 0.1, 0.4, '#5f666b', -0.37 + i * 0.27, back, 0.4).rotation.z = 0.4;
    for (const x of p ? [0.5, 0.68] : [0.5]) { cyl(0.08, 0.85, p ? '#c9c5ba' : '#8a4f3c', x, back + 0.1, 0.425, 0.055); cyl(0.065, 0.07, '#3a3a3a', x, back + 0.1, 0.82); }
    if (p) for (const x of [-0.6, 0.6]) { post(x, 0.35, 0.6, '#555555'); box(0.3, 0.03, 0.03, '#555555', x, 0.35, 0.52); }
  } else if (t === 'station') { // gare : bâtiment long, horloge, quai
    house(1.0, 0.3, 0.36, '#d8b48c', '#7a4a3a', 0, back); box(0.26, 0.46, 0.38, '#e4c7a2', 0, back); cyl(0.07, 0.03, '#ffffff', 0, back + 0.2, 0.36).rotation.x = Math.PI / 2; box(1.15, 0.05, 0.16, '#9a958a', 0, back + 0.3);
  } else if (t === 'chateau') {
    box(0.62, 0.42, 0.36, '#e3d8bd', 0, back); const r = cyl(0.42, 0.26, '#4e5a68', 0, back, 0.55, 0.12, 4); r.rotation.y = Math.PI / 4; r.scale.z = 0.7;
    for (const x of [-0.42, 0.42]) { cyl(0.13, 0.55, '#e9dfc7', x, back); cyl(0.17, 0.26, '#4e5a68', x, back, 0.68, 0.01); }
  } else { // baraquements, camp de travail, camp de prisonniers : baraques alignées, clôture et mirador
    for (const [x, z] of t === 'barracks' ? [[-0.36, back], [0.36, back], [-0.58, 0.05]] : [[-0.3, back], [0.32, back]]) house(0.5, 0.2, 0.26, '#8d7a56', '#5e5a4a', x, z);
    if (t !== 'barracks') {
      for (const [x, z] of [[-0.72, 0], [-0.55, 0.42], [-0.2, 0.68], [0.2, 0.68], [0.55, 0.42], [0.72, 0]]) post(x, z, 0.32, '#4a4a4a');
      for (const [x, z, w, ry] of [[0, 0.68, 0.4, 0], [0.38, 0.55, 0.44, 0.62], [-0.38, 0.55, 0.44, -0.62], [0.64, 0.2, 0.46, 1.19], [-0.64, 0.2, 0.46, -1.19]]) for (const y of [0.14, 0.26]) box(w, 0.012, 0.012, '#8a8a8a', x, z, y, ry);
      if (t === 'prisonCamp') { for (const [x, z] of [[0.62, -0.32], [0.76, -0.32], [0.62, -0.18], [0.76, -0.18]]) post(x, z, 0.55); box(0.24, 0.16, 0.24, '#7a5b36', 0.69, -0.25, 0.62); box(0.3, 0.04, 0.3, '#4a3822', 0.69, -0.25, 0.76); }
    }
  }
  out.traverse((m) => { m.userData.special = true; });
  g.add(out);
  return out;
}

/** Obstacles du Terrain Pack et du Front de l'Est : barrage routier, dents de dragon, abattis. */
export function drawObstacle(board, o, add) {
  const box = (w, k, d, c) => new THREE.Mesh(new THREE.BoxGeometry(w, k, d), board.mat(c));
  if (o === 'roadblock') {
    for (const [x, ry] of [[-0.32, 0.25], [0.32, -0.25]]) { const m = add(box(0.62, 0.07, 0.07, '#e8e2cf'), x, 0.3, -0.42); m.rotation.y = ry; for (const s of [-0.2, 0.05]) { const r = add(box(0.11, 0.075, 0.075, '#c0392b'), x + s, 0.3, -0.42 - s * Math.sin(ry)); r.rotation.y = ry; } }
    for (const x of [-0.58, -0.08, 0.08, 0.58]) for (const s of [-1, 1]) add(box(0.05, 0.4, 0.05, '#5a4426'), x, 0.16, -0.42).rotation.x = s * 0.5;
    for (let i = 0; i < 4; i++) add(box(0.22, 0.13, 0.14, '#b79f68'), -0.36 + i * 0.24, 0.065, -0.62);
    return true;
  }
  if (o === 'dragonTeeth') {
    for (const [z, n] of [[-0.55, 4], [0.55, 4]]) for (let i = 0; i < n; i++) { const m = add(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.14, 0.26, 4), board.mat(i % 2 ? '#a3a69f' : '#8f928b')), -0.45 + i * 0.3, 0.13, z); m.rotation.y = Math.PI / 4; }
    return true;
  }
  if (o === 'abatis') { // troncs abattus, branches vers l'ennemi
    for (let i = 0; i < 5; i++) { const x = -0.5 + i * 0.25; const m = add(new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.8, 5), board.mat(i % 2 ? '#6b4b2a' : '#7d5a34')), x, 0.13, -0.38); m.rotation.set(1.35, 0, (i % 2 ? 1 : -1) * 0.45); for (const s of [-1, 1]) add(new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.26, 5), board.mat('#4b6b36')), x + s * 0.07, 0.2, -0.66 + (i % 2) * 0.12); }
    return true;
  }
  return false;
}
