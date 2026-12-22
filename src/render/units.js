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
  } else { // voiture découverte et son fanion
    box(0.86, 0.13, 0.36, 0, 0.22, 0, c.main); box(0.3, 0.1, 0.32, 0.28, 0.32, 0, c.main); box(0.02, 0.13, 0.32, 0.12, 0.4, 0, '#9cc4d6'); box(0.3, 0.1, 0.3, -0.16, 0.3, 0, '#5a4636');
    box(0.015, 0.34, 0.015, 0.4, 0.5, 0.15, '#3a3a3a'); box(0.14, 0.09, 0.012, 0.33, 0.62, 0.15, '#b3261e');
    for (const z of zs) for (const x of [-0.29, 0.29]) wheel(x, z, 0.11);
  }
  g.traverse((m) => { m.castShadow = hi; });
  return g;
}

// Couleurs d'uniforme par nation (le modèle de base allié est américain, vert).
const NATION_TINT = {
  fr: { TEAM_MAIN: '#5b7fb5', TEAM_DARK: '#3d5a88' },   // bleu horizon
  gb: { TEAM_MAIN: '#a08a5a', TEAM_DARK: '#6f5f3c' },   // kaki britannique
  ru: { TEAM_MAIN: '#7d7a4a', TEAM_DARK: '#55522f' },   // kaki soviétique
  fi: { TEAM_MAIN: '#7f8f9c', TEAM_DARK: '#55636e' },   // gris finlandais
  jp: { TEAM_MAIN: '#9a8a4c', TEAM_DARK: '#675b31' },   // kaki moutarde japonais
  it: { TEAM_MAIN: '#b5a273', TEAM_DARK: '#857451' },   // kaki saharien italien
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
export const modelSig = (u) => `${u.badge ?? ''}:${u.maxFigs}`;

/** Crée le groupe 3D d'une unité (figurines + blason). */
export function makeUnitModel(unit, quality, homeEdge) {
  const hi = quality === 'high';
  const root = new THREE.Group();
  root.userData.unitId = unit.id;
  root.userData.sig = modelSig(unit);
  const figs = new THREE.Group();
  const glbName = `${NATION[unit.side] ?? 'us'}_${KIND[unit.type]}`;
  const useGlb = !!getAsset(glbName, quality);
  figs.scale.setScalar(useGlb ? 1.0 : 1.45); // les figurines doivent rester lisibles depuis la caméra
  root.add(figs);
  const total = unit.maxFigs;
  const wheels = BADGES[unit.badge]?.onWheels;
  const mixed = useGlb && MIXED[unit.badge];
  let slots = useGlb ? SLOTS_GLB[unit.type] : SLOTS[unit.type];
  if (mixed) slots = mixed.map((s) => [s[1], s[2]]);
  else if (total === 1) slots = [[0, 0]];                          // Tigre et véhicules : une seule figurine, au centre
  else if (unit.type === 'armor' && total === 4 && useGlb) slots = FOUR_TANKS;
  // les unités à effectif réduit (Résistance : 3 figurines) utilisent les premiers emplacements
  for (let i = 0; i < Math.min(total, slots.length); i++) {
    const m = wheels ? vehicle(unit.badge, unit.side, hi)
      : useGlb ? getAsset(mixed ? `${NATION[unit.side] ?? 'us'}_${mixed[i][0]}` : glbName, quality) : MAKERS[unit.type](unit.side, hi);
    if (useGlb && unit.nation && (unit.side === 'allies' || unit.nation === 'it' || unit.nation === 'jp')) tint(m, unit.nation);
    m.userData.glb = useGlb; m.userData.kind = wheels ? 'armor' : mixed ? { infantry: 'infantry', tank: 'armor' }[mixed[i][0]] : unit.type; m.userData.phase = i * 1.7 + (unit.id.length * 0.9);
    m.position.set(slots[i][0], 0, slots[i][1]);
    // chaque camp regarde vers le bord adverse : le camp parti du bas regarde vers le haut (-z), l'autre vers le bas
    // (les modèles regardent vers +x : une rotation de +90° autour de y les tourne vers -z).
    // Le bord de départ vient du scénario (homeEdge ; à Wake, les Alliés partent du haut).
    const edge = homeEdge?.[unit.side] ?? (unit.side === 'allies' ? 'bottom' : 'top');
    m.rotation.y = edge === 'bottom' ? Math.PI / 2 : -Math.PI / 2;
    if (total === 1) m.scale.setScalar(wheels ? 1.2 : 1.3);
    m.userData.slot = i;
    figs.add(m);
  }
  root.userData.figs = figs;

  // blason posé sur le socle
  const badge = unit.badge ? makeBadge(unit, quality) : null;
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
