// Modèles 3D des unités : formes simples stylisées, un modèle par type.
// Les spécialités sont distinguées par un blason posé sur le socle (élément séparé).

import * as THREE from 'three';
import { getAsset } from './glb.js';
import { BADGES } from '../engine/data/badges.js';

const SIDE_COLORS = {
  allies: { main: '#5b8a3a', dark: '#3d5f27' },
  axis: { main: '#7a8aa3', dark: '#505e74' },
};
// repli si le modèle de l'écusson manque (couleurs des écussons de modeles/src/pieces2.py)
const BADGE_COLORS = {
  elite: ['#5a2a86', '#f2c230'], ranger: ['#1f4fa0', '#f2c230'], para: ['#8a2433', '#f6f3ea'], commando: ['#1f5a35', '#f6f3ea'],
  kommando: ['#2a2a30', '#f6f3ea'], resistance: ['#1f4fa0', '#f4f4f4', '#d2433a'], ski: ['#f6f3ea', '#1f4fa0'],
  mortar: ['#f5cb2e', '#1d1a1f'], mg: ['#e8762a', '#1d1a1f'], at: ['#4c5c26', '#f6f3ea'], at1941: ['#4c5c26', '#f6f3ea'],
  cavalry: ['#e8762a', '#f6f3ea'], sniper: ['#1f5a35', '#f6f3ea'], jeep: ['#f5cb2e', '#1d1a1f'],
};

// Positions des figurines dans l'hexagone (x, z), selon l'effectif maximal
const SLOTS = {
  infantry: [[-0.33, -0.28], [0.33, -0.28], [-0.33, 0.3], [0.33, 0.3]],
  armor: [[0, -0.42], [-0.42, 0.28], [0.42, 0.28]],
  artillery: [[-0.32, 0.0], [0.32, 0.0]],
};

// Emplacements pour les modèles .glb (taille réelle des figurines, sans échelle supplémentaire)
const SLOTS_GLB = {
  infantry: [[-0.48, -0.41], [0.48, -0.41], [-0.48, 0.435], [0.48, 0.435]],
  armor: [[0, -0.61], [-0.61, 0.41], [0.61, 0.41]],
  artillery: [[-0.46, 0.0], [0.46, 0.0]],
};
// Jour J : figurine de soutien au milieu de l'unité (retirée à la 3e perte : les figurines disparaissent en partant de la fin)
const MIXED = {
  supInf: [['infantry', -0.5, -0.45], ['infantry', 0.5, -0.45], ['tank', 0, 0], ['infantry', -0.5, 0.45], ['infantry', 0.5, 0.45]],
  supArm: [['tank', 0, -0.55], ['infantry', 0, 0.12], ['tank', -0.52, 0.42], ['tank', 0.52, 0.42]],
};
const FOUR_TANKS = [[-0.36, -0.5], [0.36, -0.5], [-0.42, 0.5], [0.42, 0.5]]; // blindés d'élite, chasseurs de chars
const NATION = { allies: 'us', axis: 'de' };
const KIND = { infantry: 'infantry', armor: 'tank', artillery: 'gun' };

const cache = {};
const mat = (color, hi) => {
  const k = color + hi;
  return (cache[k] ??= new (hi ? THREE.MeshStandardMaterial : THREE.MeshLambertMaterial)({ color, flatShading: true }));
};

function soldier(side, hi) {
  const c = SIDE_COLORS[side];
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.26, 6), mat(c.main, hi));
  body.position.y = 0.18;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.065, 6, 5), mat('#e0b48c', hi));
  head.position.y = 0.37;
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.075, 6, 4, 0, Math.PI * 2, 0, Math.PI / 2), mat(c.dark, hi));
  helmet.position.y = 0.38;
  const rifle = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.03, 0.03), mat('#3a2e22', hi));
  rifle.position.set(0.12, 0.22, 0.09);
  g.add(body, head, helmet, rifle);
  g.traverse((m) => { m.castShadow = hi; });
  return g;
}

function tank(side, hi) {
  const c = SIDE_COLORS[side];
  const g = new THREE.Group();
  const hull = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.14, 0.34), mat(c.main, hi));
  hull.position.y = 0.14;
  const trackL = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.12, 0.08), mat('#2b2b2b', hi));
  trackL.position.set(0, 0.1, 0.2);
  const trackR = trackL.clone(); trackR.position.z = -0.2;
  const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.1, 6), mat(c.dark, hi));
  turret.position.set(-0.03, 0.26, 0);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.38, 5), mat('#2b2b2b', hi));
  barrel.rotation.z = Math.PI / 2; barrel.position.set(0.22, 0.27, 0);
  g.add(hull, trackL, trackR, turret, barrel);
  g.traverse((m) => { m.castShadow = hi; });
  return g;
}

function gun(side, hi) {
  const c = SIDE_COLORS[side];
  const g = new THREE.Group();
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 0.5, 6), mat('#3a3a3a', hi));
  barrel.rotation.z = Math.PI / 2; barrel.position.set(0.18, 0.22, 0);
  const shield = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.2, 0.28), mat(c.main, hi));
  shield.position.set(0.0, 0.2, 0);
  const wheelGeo = new THREE.CylinderGeometry(0.1, 0.1, 0.04, 8);
  const w1 = new THREE.Mesh(wheelGeo, mat('#2b2b2b', hi)); w1.rotation.x = Math.PI / 2; w1.position.set(-0.02, 0.1, 0.17);
  const w2 = w1.clone(); w2.position.z = -0.17;
  const trail = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.03, 0.05), mat(c.dark, hi));
  trail.position.set(-0.2, 0.06, 0);
  g.add(barrel, shield, w1, w2, trail);
  g.traverse((m) => { m.castShadow = hi; });
  return g;
}

/** Camion, half-track, voiture de commandement (Jour J) : quelques boîtes, avant vers +x, taille réelle des figurines. */
function vehicle(kind, side, hi) {
  const c = side === 'allies' ? SIDE_COLORS.allies : { main: '#7d8a78', dark: '#4f5a4c' };
  const g = new THREE.Group();
  const box = (w, h, d, x, y, z, col) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(col, hi)); m.position.set(x, y, z); g.add(m); };
  const wheel = (x, z, r = 0.12) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.08, hi ? 12 : 8), mat('#2b2b2b', hi)); m.rotation.x = Math.PI / 2; m.position.set(x, r, z); g.add(m); };
  const zs = [-0.2, 0.2];
  if (kind === 'truck') { // plateau bâché et cabine
    box(1.1, 0.06, 0.4, 0, 0.2, 0, c.dark); box(0.66, 0.34, 0.46, -0.2, 0.42, 0, '#b9a878'); box(0.24, 0.3, 0.42, 0.25, 0.38, 0, c.main); box(0.2, 0.16, 0.34, 0.45, 0.3, 0, c.main); box(0.02, 0.1, 0.34, 0.375, 0.45, 0, '#9cc4d6');
    for (const z of zs) for (const x of [-0.4, -0.14, 0.42]) wheel(x, z);
  } else if (kind === 'halftrack') { // caisse ouverte, chenilles à l'arrière, roues à l'avant
    box(0.7, 0.24, 0.42, -0.14, 0.33, 0, c.main); box(0.62, 0.02, 0.32, -0.14, 0.46, 0, '#2b2b2b'); box(0.34, 0.17, 0.32, 0.36, 0.29, 0, c.main); box(0.3, 0.03, 0.03, 0.1, 0.52, 0, '#3a3a3a');
    for (const z of zs) { box(0.68, 0.18, 0.1, -0.18, 0.11, z, '#2b2b2b'); wheel(0.4, z, 0.11); }
  } else if (kind === 'jeep') { // jeep : capot plat, pare-brise rabattable, mitrailleuse
    box(0.82, 0.14, 0.4, 0, 0.23, 0, c.main); box(0.28, 0.1, 0.36, 0.27, 0.33, 0, c.main); box(0.02, 0.15, 0.34, 0.1, 0.42, 0, '#9cc4d6'); for (const z of [-0.09, 0.09]) box(0.12, 0.14, 0.14, -0.08, 0.36, z, '#5a4636');
    box(0.02, 0.26, 0.02, -0.26, 0.43, 0, '#3a3a3a'); box(0.3, 0.03, 0.03, -0.16, 0.56, 0, '#2b2b2b'); box(0.05, 0.2, 0.2, -0.44, 0.32, 0, '#2b2b2b');
    for (const z of zs) for (const x of [-0.27, 0.28]) wheel(x, z, 0.12);
  } else { // voiture découverte et son fanion
    box(0.86, 0.13, 0.36, 0, 0.22, 0, c.main); box(0.3, 0.1, 0.32, 0.28, 0.32, 0, c.main); box(0.02, 0.13, 0.32, 0.12, 0.4, 0, '#9cc4d6'); box(0.3, 0.1, 0.3, -0.16, 0.3, 0, '#5a4636');
    box(0.015, 0.34, 0.015, 0.4, 0.5, 0.15, '#3a3a3a'); box(0.14, 0.09, 0.012, 0.33, 0.62, 0.15, '#b3261e');
    for (const z of zs) for (const x of [-0.29, 0.29]) wheel(x, z, 0.11);
  }
  g.traverse((m) => { m.castShadow = hi; });
  return g;
}

/** Locomotive à vapeur ou wagon (Terrain Pack) : avant vers +x. */
function railcar(unit, hi) {
  const g = new THREE.Group(), c = SIDE_COLORS[unit.side], Q = Math.PI / 2;
  const add = (geo, x, y, z, col, rx = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat(col, hi)); m.position.set(x, y, z); m.rotation.set(rx, 0, rz); m.castShadow = hi; g.add(m); };
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d), cyl = (r, l) => new THREE.CylinderGeometry(r, r, l, hi ? 14 : 8);
  add(box(1.3, 0.08, 0.42), 0, 0.2, 0, '#2b2b2b');
  for (const z of [-0.2, 0.2]) for (const x of [-0.42, -0.1, 0.22, 0.48]) add(cyl(0.12, 0.05), x, 0.12, z, '#7a2a22', Q);
  if (unit.badge === 'train') {
    add(cyl(0.19, 0.8), 0.2, 0.44, 0, '#30343a', 0, Q); add(box(0.4, 0.5, 0.44), -0.4, 0.48, 0, c.main); add(box(0.46, 0.05, 0.5), -0.4, 0.75, 0, c.dark);
    add(cyl(0.065, 0.24), 0.46, 0.7, 0, '#1f2226'); add(cyl(0.05, 0.1), 0.12, 0.66, 0, '#b08a3a');
  } else {
    add(box(1.2, 0.2, 0.44), 0, 0.33, 0, c.main);
    if (unit.gun) { add(cyl(0.19, 0.14), 0, 0.5, 0, c.dark); add(cyl(0.04, 0.72), 0.4, 0.6, 0, '#2b2b2b', 0, Q - 0.2); } else for (const x of [-0.38, 0, 0.38]) add(box(0.3, 0.2, 0.32), x, 0.53, 0, '#8a6a3c');
  }
  return g;
}

/** Destroyer (Jour J) : trois petits navires, un par figurine ; avant vers +x. */
function ship(hi) {
  const g = new THREE.Group();
  const add = (geo, x, y, z, col) => { const m = new THREE.Mesh(geo, mat(col, hi)); m.position.set(x, y, z); m.castShadow = hi; g.add(m); return m; };
  add(new THREE.BoxGeometry(0.8, 0.16, 0.26), -0.12, 0.05, 0, '#7f8e99');
  const bow = add(new THREE.CylinderGeometry(0.15, 0.15, 0.16, 3), 0.33, 0.05, 0, '#7f8e99'); bow.rotation.y = Math.PI / 2; bow.scale.set(1, 1, 1.7);
  add(new THREE.BoxGeometry(0.3, 0.13, 0.16), 0, 0.19, 0, '#aab6bf'); add(new THREE.BoxGeometry(0.13, 0.12, 0.13), 0.08, 0.31, 0, '#c3ccd3');
  add(new THREE.CylinderGeometry(0.04, 0.045, 0.2, 7), -0.08, 0.33, 0, '#4b555d'); add(new THREE.CylinderGeometry(0.008, 0.008, 0.3, 4), 0.08, 0.48, 0, '#3a3a3a');
  for (const x of [0.25, -0.36]) { add(new THREE.BoxGeometry(0.11, 0.07, 0.11), x, 0.165, 0, '#5d6a74'); add(new THREE.BoxGeometry(0.17, 0.02, 0.02), x + (x > 0 ? 0.1 : -0.1), 0.18, 0, '#3a3a3a'); }
  return g;
}

/** Barge de débarquement : caisse ouverte dont la rampe est à l'avant (vers +x) ; l'unité transportée se tient dedans. */
export function makeBarge(quality) {
  const hi = quality === 'high', g = new THREE.Group();
  const box = (w, h, d, x, y, z, col) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(col, hi)); m.position.set(x, y, z); m.castShadow = m.receiveShadow = hi; m.raycast = () => {}; g.add(m); return m; };
  box(1.5, 0.1, 1.12, -0.02, -0.08, 0, '#6d7468');
  for (const z of [-0.56, 0.56]) box(1.5, 0.3, 0.07, -0.02, 0.04, z, '#7f887a');
  box(0.2, 0.36, 1.12, -0.76, 0.06, 0, '#59614f');
  const ramp = box(0.06, 0.34, 1.05, 0.77, 0.08, 0, '#939c8c'); ramp.rotation.z = -0.35;
  return g;
}

/** Accessoire des chars « Funnies », ajouté au char (avant vers +x). */
function accessory(m, badge, hi) {
  const add = (geo, x, y, z, col, rx = 0, rz = 0) => { const o = new THREE.Mesh(geo, mat(col, hi)); o.position.set(x, y, z); o.rotation.set(rx, 0, rz); o.castShadow = hi; m.add(o); };
  const roll = (r, l) => new THREE.CylinderGeometry(r, r, l, hi ? 12 : 7), box = (w, h, d) => new THREE.BoxGeometry(w, h, d), Q = Math.PI / 2;
  if (badge === 'funBridge') { // pont replié sur le toit
    add(box(1.05, 0.05, 0.34), 0.06, 0.58, 0, '#8b6b3e', 0, 0.1); for (const z of [-0.18, 0.18]) add(box(1.05, 0.09, 0.03), 0.06, 0.61, z, '#5a4426', 0, 0.1);
  } else if (badge === 'funBobbin') { // rouleau de toile porté devant
    add(roll(0.17, 0.5), 0.52, 0.44, 0, '#d8c48f', Q); for (const z of [-0.27, 0.27]) { add(roll(0.2, 0.03), 0.52, 0.44, z, '#4d4d4a', Q); add(box(0.4, 0.04, 0.04), 0.34, 0.33, z, '#4d4d4a', 0, 0.5); }
  } else if (badge === 'funFascine') { // fagots de bois
    for (const [x, y] of [[0.3, 0.45], [0.44, 0.45], [0.37, 0.57]]) add(roll(0.085, 0.52), x, y, 0, '#8a5f34', Q);
  } else if (badge === 'funPlough') { // soc devant les chenilles
    for (const z of [-0.2, 0.2]) add(box(0.34, 0.04, 0.05), 0.5, 0.16, z, '#4d4d4a'); add(box(0.05, 0.17, 0.62), 0.67, 0.1, 0, '#c9a227', 0, -0.35); for (const z of [-0.22, 0, 0.22]) add(box(0.14, 0.05, 0.04), 0.72, 0.03, z, '#4d4d4a');
  } else if (badge === 'funPetard') add(roll(0.075, 0.26), 0.3, 0.37, 0, '#2b2b2b', 0, Q); // mortier court et épais
}

// Couleurs d'uniforme par nation (le modèle de base allié est américain, vert).
const NATION_TINT = {
  fr: { TEAM_MAIN: '#5b7fb5', TEAM_DARK: '#3d5a88' },   // bleu horizon
  gb: { TEAM_MAIN: '#a08a5a', TEAM_DARK: '#6f5f3c' },   // kaki britannique
  ru: { TEAM_MAIN: '#7d7a4a', TEAM_DARK: '#55522f' },   // kaki soviétique
  fi: { TEAM_MAIN: '#7f8f9c', TEAM_DARK: '#55636e' },   // gris finlandais
  jp: { TEAM_MAIN: '#9a8a4c', TEAM_DARK: '#675b31' },   // kaki moutarde japonais
  it: { TEAM_MAIN: '#b5a273', TEAM_DARK: '#857451' },   // kaki saharien italien
  be: { TEAM_MAIN: '#8f8458', TEAM_DARK: '#625a3a' },   // kaki belge
  nl: { TEAM_MAIN: '#7f8c78', TEAM_DARK: '#566052' },   // gris-vert néerlandais
};
function tint(model, nation) {
  const t = NATION_TINT[nation];
  if (!t) return;
  const cache = {};
  model.traverse((o) => {
    if (!o.isMesh || !t[o.userData.matName]) return;
    const k = o.userData.matName;
    cache[k] ??= (() => { const m = o.material.clone(); m.color.set(t[k]); return m; })();
    o.material = cache[k];
  });
}

/**
 * Niveau « lo » : les pièces d'une figurine sont réunies en un seul maillage coloré par sommet (5 fois moins de dessins
 * pour le téléphone). Le canon ou l'arme, animés par le recul, restent à part. Géométries partagées par `k`.
 */
const baked = new Map();
let bakedMat = null;
function bake(model, k) {
  if (!baked.has(k)) {
    model.updateMatrixWorld(true);
    const inv = model.matrixWorld.clone().invert(), pos = [], nor = [], col = [];
    const v = new THREE.Vector3(), M = new THREE.Matrix4(), N = new THREE.Matrix3();
    model.traverse((o) => {
      if (!o.isMesh || moving(o, model)) return;
      M.multiplyMatrices(inv, o.matrixWorld); N.getNormalMatrix(M);
      const { position: p, normal: q } = o.geometry.attributes, idx = o.geometry.index, c = o.material.color;
      for (let i = 0; i < (idx?.count ?? p.count); i++) {
        const j = idx ? idx.getX(i) : i;
        v.fromBufferAttribute(p, j).applyMatrix4(M).toArray(pos, pos.length);
        v.fromBufferAttribute(q, j).applyMatrix3(N).normalize().toArray(nor, nor.length);
        col.push(c.r, c.g, c.b);
      }
    });
    const geo = new THREE.BufferGeometry();
    for (const [n, a] of [['position', pos], ['normal', nor], ['color', col]]) geo.setAttribute(n, new THREE.Float32BufferAttribute(a, 3));
    baked.set(k, geo);
  }
  const old = [];
  model.traverse((o) => { if (o.isMesh && !moving(o, model)) old.push(o); });
  for (const o of old) { if (o.children.length) { const keep = new THREE.Group(); keep.position.copy(o.position); keep.quaternion.copy(o.quaternion); keep.scale.copy(o.scale); keep.name = o.name; keep.add(...o.children); o.parent.add(keep); } o.removeFromParent(); }
  bakedMat ??= new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  model.add(new THREE.Mesh(baked.get(k), bakedMat));
}
/** Pièce animée par le recul (ou contenue dans une telle pièce). */
function moving(o, root) { for (let p = o; p && p !== root; p = p.parent) if (p.name === 'Barrel' || p.name === 'Weapon') return true; return false; }

const MAKERS = { infantry: soldier, armor: tank, artillery: gun };

const frontMats = new Map();
function frontMat(m) {
  if (!frontMats.has(m)) {
    const c = m.clone();
    c.polygonOffset = true; c.polygonOffsetFactor = 0; c.polygonOffsetUnits = -2500;
    frontMats.set(m, c);
  }
  return frontMats.get(m);
}

/** Nom du modèle d'écusson d'une unité : l'arme antichar dépend de l'armée (bazooka, Panzerfaust, PIAT, fusil antichar). */
export function badgeModel(unit) {
  const name = BADGES[unit.badge]?.model ?? unit.badge;
  if (name !== 'at') return name;
  const own = `at_${unit.nation}`;
  return AT_MODELS.has(own) ? own : unit.side === 'axis' ? 'at_de' : 'at_us';
}
const AT_MODELS = new Set(['us', 'de', 'gb', 'fr', 'ru', 'it', 'jp', 'fi', 'gr'].map((n) => `at_${n}`));

/** Blason d'une spécialité : modèle .glb (debout, face à +z) ou, à défaut, disques de couleur posés à plat. */
export function makeBadge(unit, quality) {
  const name = badgeModel(unit);
  const glb = getAsset('badge_' + name, quality);
  if (glb) {
    glb.userData.glb = true;
    // rapproché de la caméra dans le tampon de profondeur : ni arbre ni figurine de l'hexagone ne cache l'écusson
    glb.traverse((o) => { if (o.isMesh) { o.material = frontMat(o.material); o.castShadow = o.receiveShadow = false; } });
    return glb;
  }
  const colors = BADGE_COLORS[BADGES[unit.badge]?.model ?? unit.badge] ?? ['#59606b', '#f2c230'];
  if (!colors) return null;
  const badge = new THREE.Group();
  colors.forEach((col, i, arr) => {
    const r = 0.2 - i * (0.14 / arr.length);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.03 + i * 0.012, 8), mat(col, quality === 'high'));
    disc.position.y = 0.015 + i * 0.006;
    badge.add(disc);
  });
  return badge;
}

/** Ce qui change la composition du modèle (une unité soutenue redevient ordinaire à sa 3e perte). */
export const modelSig = (u) => `${u.badge ?? ''}:${u.maxFigs}${u.gun ? ':gun' : ''}${u.cargo ? `:c${u.cargo.figs}` : ''}`;

/** Crée le groupe 3D d'une unité (figurines + blason). */
export function makeUnitModel(unit, quality, homeEdge) {
  const hi = quality === 'high';
  const root = new THREE.Group();
  root.userData.unitId = unit.of ?? unit.id; // toucher le wagon = toucher le train
  root.userData.sig = modelSig(unit);
  const figs = new THREE.Group();
  const glbName = `${NATION[unit.side] ?? 'us'}_${KIND[unit.type]}`;
  const useGlb = !!getAsset(glbName, quality);
  figs.scale.setScalar(useGlb ? 1.0 : 1.45); // les figurines doivent rester lisibles depuis la caméra
  root.add(figs);
  const total = unit.maxFigs;
  const naval = BADGES[unit.badge]?.naval;
  const onRails = unit.badge === 'train' || unit.badge === 'wagon';
  const wheels = BADGES[unit.badge]?.onWheels || onRails;
  const mixed = useGlb && MIXED[unit.badge];
  let slots = useGlb ? SLOTS_GLB[unit.type] : SLOTS[unit.type];
  if (naval) { slots = [[0, -0.05], [-0.52, 0.15], [0.52, 0.15]]; figs.scale.setScalar(1); }
  else if (mixed) slots = mixed.map((s) => [s[1], s[2]]);
  else if (total === 1 || onRails) slots = [[0, 0]];                          // Tigre et véhicules : une seule figurine, au centre
  else if (unit.type === 'armor' && total === 4 && useGlb) slots = FOUR_TANKS;
  // les unités à effectif réduit (Résistance : 3 figurines) utilisent les premiers emplacements
  for (let i = 0; i < Math.min(total, slots.length); i++) {
    const m = BADGES[unit.badge]?.craft ? makeBarge(quality) : naval ? ship(hi) : onRails ? railcar(unit, hi) : wheels ? vehicle(unit.badge, unit.side, hi)
      : useGlb ? getAsset(mixed ? `${NATION[unit.side] ?? 'us'}_${mixed[i][0]}` : glbName, quality) : MAKERS[unit.type](unit.side, hi);
    if (BADGES[unit.badge]?.funnies) accessory(m, unit.badge, hi);
    if (useGlb && unit.nation && (unit.side === 'allies' || unit.nation === 'it' || unit.nation === 'jp')) tint(m, unit.nation);
    if (!hi) bake(m, [unit.side, unit.type, mixed ? mixed[i][0] : '', unit.nation ?? '', wheels || naval || BADGES[unit.badge]?.funnies ? unit.badge + (unit.gun ? 'gun' : '') : ''].join());
    m.userData.glb = useGlb; m.userData.kind = wheels ? 'armor' : naval ? 'ship' : mixed ? { infantry: 'infantry', tank: 'armor' }[mixed[i][0]] : unit.type; m.userData.phase = i * 1.7 + (unit.id.length * 0.9);
    m.position.set(slots[i][0], 0, slots[i][1]);
    // chaque camp regarde vers le bord adverse : le camp parti du bas regarde vers le haut (-z), l'autre vers le bas
    // (les modèles regardent vers +x : une rotation de +90° autour de y les tourne vers -z).
    // Le bord de départ vient du scénario (homeEdge ; à Wake, les Alliés partent du haut).
    const edge = homeEdge?.[unit.side] ?? (unit.side === 'allies' ? 'bottom' : 'top');
    m.rotation.y = edge === 'bottom' ? Math.PI / 2 : -Math.PI / 2;
    if (total === 1 && BADGES[unit.badge]?.craft) m.scale.setScalar(0.95);
    else if (total === 1) m.scale.setScalar(wheels ? 1.2 : 1.3);
    m.userData.slot = i;
    figs.add(m);
  }
  for (let i = 0; i < (unit.cargo?.figs ?? 0); i++) { // soldats à bord de l'embarcation (Dunkerque)
    const glb = `${NATION[unit.side] ?? 'us'}_infantry`, m = getAsset(glb, quality) ?? soldier(unit.side, hi);
    if (getAsset(glb, quality) && unit.cargo.nation) tint(m, unit.cargo.nation);
    m.scale.multiplyScalar(0.8); m.position.set(0, 0.05, i ? 0.38 : -0.38); m.rotation.y = Math.PI / 2; m.userData.kind = 'infantry'; m.userData.phase = i;
    root.add(m);
  }
  root.userData.figs = figs;

  // blason posé sur le socle
  const badge = unit.badge && !onRails ? makeBadge(unit, quality) : null;
  if (badge) {
    badge.scale.setScalar(badge.userData.glb ? 3 : 1.6);
    root.userData.badge = badge;
    faceBadge(root, 0);
    badge.userData.isBadge = true;
    root.add(badge);
  }
  // socle discret pour lire l'appartenance même de loin
  const baseColor = unit.side === 'allies' ? '#4f8f2f' : '#6a7fa6';
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 0.86, 0.04, 6), new THREE.MeshBasicMaterial({ color: baseColor, transparent: true, opacity: 0.45 }));
  base.position.y = 0.012;
  base.raycast = () => {};
  root.add(base);
  return root;
}

/**
 * Place l'écusson devant l'unité, tourné vers la caméra (`azimuth`) : sur téléphone, le plateau est vu de côté
 * et un écusson fixe serait vu par la tranche.
 */
export function faceBadge(root, azimuth) {
  const b = root.userData.badge;
  if (!b || b.userData.azimuth === azimuth) return;
  b.userData.azimuth = azimuth;
  const glb = b.userData.glb;
  b.position.set(Math.sin(azimuth) * 0.64, glb ? 0.26 : 0.02, Math.cos(azimuth) * 0.64);
  if (glb) b.rotation.set(-0.75, azimuth, 0, 'YXZ');
}

/** Affiche autant de figurines que l'unité en compte encore. */
export function setFigureCount(root, count) {
  const figs = root.userData.figs;
  figs.children.forEach((m, i) => { m.visible = i < count; });
}
