// Rendu du plateau : tuiles hexagonales, terrains, obstacles, surbrillances.
// Les tuiles et obstacles utilisent les modèles .glb (assets/glb) ; à défaut, formes simples générées par le code.

import * as THREE from 'three';
import { planePos, key, maxXOf, sectionLines, BOARD_WIDTH } from '../engine/hex.js';
import { getAsset } from './glb.js';
import { animatedWater } from './water.js';
import { lakeGeometry, coastGeometry, streamGeometry } from './lake.js';
import { coastField } from './coast.js';
import { BASE, drawTerrain, drawObstacle } from './terrain-extras.js';

export const hexWorld = (x, y) => {
  const p = planePos(x, y);
  return new THREE.Vector3(p.px, 0, p.py);
};

/** Hauteur du sol où se posent les unités. */
const RAISED = new Set(['hill', 'dune', 'hillCave', 'mountain', 'mountainCave', 'escarpment']); // reliefs dessinés sur la tuile de colline
export function groundY(terrain) {
  return RAISED.has(terrain) ? 0.42 : terrain === 'coast' ? -0.07 : 0; // littoral : les pieds dans l'eau
}

const hash = (x, y) => (((x * 73856093) ^ (y * 19349663)) >>> 0) % 1000 / 1000;
const rnd = (seed) => { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; };

const TOP = { plain: 0, forest: 0, jungle: 0, bocage: 0, hill: 0, village: 0, church: 0, river: -0.1, frozenRiver: -0.1, pond: -0.1, sea: -0.18, beach: 0, estuary: -0.1 };
const COLORS = {
  plain: '#8fb060', forest: '#5f8a45', orchard: '#86a94f', jungle: '#3f6a2e', bocage: '#78a352', hill: '#9aa766', village: '#9fb26c', church: '#9fb26c',
  marsh: '#5f9c86', river: '#3d7fbf', frozenRiver: '#c9dfea', pond: '#3d7fbf', sea: '#2a6fa8', beach: '#e3d29b', coast: '#c9b382', estuary: '#4a8fc4',
};
// Plateau d'hiver (« board »: "hiver") : couleurs de remplacement par nom de matériau des modèles .glb
const WINTER = {
  GRASS: '#e9eef1', GRASS_DARK: '#d3dde3', HUMUS: '#c9d3d8', EARTH: '#c4cdd2', REED: '#d6dde1',
  ROOF_GRASS: '#e4eaee', ROOF_RED: '#d9e0e4', ROOF_SLATE: '#cdd6dc', ROOF_B: '#dbe2e6',
  BANK: '#dce4e8', LEAF_A: '#4f6b5c', LEAF_B: '#5f7c6c', LEAF_C: '#a9bdb3', SAND: '#e3e8ea', SAND_DARK: '#cfd6da',
};
// Plateau désert (« board »: "desert") : sable
const DESERT = {
  GRASS: '#e3c48c', GRASS_DARK: '#d2b076', HUMUS: '#c49e63', EARTH: '#b8915a', REED: '#c9ad78',
  ROOF_GRASS: '#d8bd88', LEAF_C: '#b9a46c',
};
// Escarpement rocheux : colline rocailleuse
const ROCKY = { GRASS: '#a8875a', GRASS_DARK: '#8f714a', HUMUS: '#7d6342', EARTH: '#6f5838', LEAF_A: '#6f5838', LEAF_B: '#7d6342', LEAF_C: '#8f714a' };
// Dune : colline de sable, plus chaude que le sol du désert
const DUNE = { GRASS: '#d3a562', GRASS_DARK: '#b98645', HUMUS: '#a87a40', EARTH: '#9b7038' };
// Montagne : colline grise et rocheuse (sommets ajoutés dans _extras)
const MOUNTAIN = { GRASS: '#8d8f86', GRASS_DARK: '#77796f', HUMUS: '#6a6a60', EARTH: '#5f5d55', LEAF_A: '#5f6b52', LEAF_B: '#6d785d', LEAF_C: '#80866f' };
// Jungle : forêt plus sombre et plus dense
// Verger : feuillage clair et jaune-vert (pommiers), herbe claire
const ORCHARD = { GRASS: '#9dbb5c', GRASS_DARK: '#8aa94e', LEAF_A: '#7fa83a', LEAF_B: '#9cc24a', LEAF_C: '#c2d66a' };
const JUNGLE = { GRASS: '#4d7a34', GRASS_DARK: '#3d6a2a', HUMUS: '#3a4f25', LEAF_A: '#1f5a22', LEAF_B: '#2f7a2a', LEAF_C: '#3f8f35' };
// Marécage : herbe détrempée, vert-bleu
const MARSH = { GRASS: '#6aa089', GRASS_DARK: '#548a78', HUMUS: '#4c7a68', EARTH: '#5d6b4a', REED: '#7fa05a' };
// Fossé antichar : tranchée sèche, dessinée comme une rivière de terre
const DITCH = { WATER: '#6b4f33', WATER_DEEP: '#4f3924', FOAM: '#7d6040', BANK: '#93754c', REED: '#8a7a4a', SEAWEED: '#6b4f33' };
// Lac de sel : croûte claire
const SALT = { SAND: '#f1ecdf', SAND_DARK: '#dcd3bf' };
// Rivière gelée : glace mate, sans animation
const ICE = { WATER: '#cfe2ec', WATER_DEEP: '#b3cfdf', FOAM: '#f2f7fa', BANK: '#dfe6ea', REED: '#d6dde1', SEAWEED: '#c5d2d8' };

const DIRS = [[2, 0, 0], [1, 1, 60], [-1, 1, 120], [-2, 0, 180], [-1, -1, 240], [1, -1, 300]]; // dx, dy (coordonnées doublées), angle monde (°)
const WATERISH = new Set(['river', 'frozenRiver', 'pond', 'sea', 'estuary', 'shore']);
const rad = (d) => (d * Math.PI) / 180;

export class BoardView {
  constructor(game, quality = 'high') {
    this.game = game;
    this.quality = quality;
    this.big = game.hexes.length > 113; // plus grand que le plateau habituel : décor réuni, eau simplifiée
    this.group = new THREE.Group();
    this.tiles = new Map();          // clé → mesh de la tuile (cible des clics)
    this.obstacleGroups = new Map(); // clé → groupe d'obstacles
    this.obstacleSig = new Map();
    this.highlightGroup = new THREE.Group();
    this._mats = new Map();
    this.foam = [];                  // écume animée
    this.winter = ['hiver', 'winter'].includes(game.scenario?.board);
    this.desert = game.scenario?.board === 'desert';
    this.palette = this.winter ? WINTER : this.desert ? DESERT : null;
    this._recolored = new Map();
    this._build();
    this.group.add(this.highlightGroup);
  }

  mat(color, opts = {}) {
    const k = color + JSON.stringify(opts);
    if (!this._mats.has(k)) {
      const M = this.quality === 'high' ? THREE.MeshStandardMaterial : THREE.MeshLambertMaterial;
      this._mats.set(k, new M({ color, flatShading: true, ...opts }));
    }
    return this._mats.get(k);
  }

  /** Détails ajoutés par le code : piste (route), croix de l'aérodrome, rochers de l'escarpement. */
  _extras(g, cell, h) {
    const t = cell.terrain;
    if (cell.fordPenalty) { // gué : pierres plates en travers du courant
      const rot = this.bridgeAngle(h.x, h.y), r = rnd(11 + Math.floor(hash(h.x, h.y) * 1e6));
      this._stoneGeo ??= new THREE.CylinderGeometry(0.15, 0.17, 0.08, 7);
      for (let i = 0; i < 8; i++) {
        const along = -0.56 + (i >> 1) * 0.375, side = (i % 2 ? 0.17 : -0.17) + (r() - 0.5) * 0.08;
        const s = new THREE.Mesh(this._stoneGeo, this.mat(i % 3 ? '#a9a497' : '#8f8b80'));
        s.position.set(Math.sin(rot) * along + Math.cos(rot) * side, -0.05, Math.cos(rot) * along - Math.sin(rot) * side);
        s.rotation.y = r() * 3; s.raycast = () => {}; g.add(s);
      }
    }
    const flat = (w, l, color, ang, off = 0, y = 0.012 + groundY(t === 'hill' ? t : '')) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.02, l), this.mat(color));
      m.rotation.y = -rad(ang) + Math.PI / 2;
      m.position.set(Math.cos(rad(ang)) * off, y, Math.sin(rad(ang)) * off);
      m.receiveShadow = true; m.raycast = () => {};
      g.add(m);
    };
    const isRail = (x, y) => { const c = this.game.cell(x, y); return !!c && (c.terrain === 'rail' || c.terrain === 'railRoad' || !!c.rail); };
    if (isRail(h.x, h.y)) { // voie ferrée : ballast, traverses et deux rails
      const angs = DIRS.filter(([dx, dy]) => isRail(h.x + dx, h.y + dy)).map((d) => d[2]);
      if (angs.length === 1) { const out = this._wayOut(h, angs[0]); if (out !== undefined) angs.push(out); }
      const up = cell.railBridge ? 0.13 : 0; // la voie passe sur le tablier du pont
      for (const a of angs.length ? angs : [90, 270]) {
        flat(0.3, 0.9, '#8c8577', a, 0.43, 0.014 + up);
        for (let i = 0; i < 4; i++) flat(0.36, 0.06, '#5a4630', a, 0.12 + i * 0.22, 0.03 + up);
        for (const off of [-0.08, 0.08]) {
          const r = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.03, 0.9), this.mat('#3a3a3a'));
          r.rotation.y = -rad(a) + Math.PI / 2;
          r.position.set(Math.cos(rad(a)) * 0.43 - Math.sin(rad(a)) * off, 0.045 + up, Math.sin(rad(a)) * 0.43 + Math.cos(rad(a)) * off);
          r.raycast = () => {}; g.add(r);
        }
      }
    }
    if (t === 'road' || t === 'railRoad' || (t === 'hill' && cell.road)) {
      const col = this.winter ? '#b9c3c9' : this.desert ? '#a77f4c' : '#9b7d55';
      // seulement vers les hexagones de la même route, ponts compris (voir Game._roadLinked)
      const angs = DIRS.filter(([dx, dy]) => this.game._roadLinked(h, { x: h.x + dx, y: h.y + dy })).map((d) => d[2]);
      if (angs.length === 1) { // la route quitte le plateau, ou finit dans le village d'en face
        const on = (angs[0] + 180) % 360, d = DIRS.find((q) => q[2] === on);
        const out = this._wayOut(h, angs[0]) ?? (['village', 'church'].includes(this.game.cell(h.x + d[0], h.y + d[1])?.terrain) ? on : undefined);
        if (out !== undefined) angs.push(out);
      }
      // `rules.roadExits` : branche d'une fourche qui sort du plateau
      for (const [x, y, ox, oy] of this.game.scenario.rules?.roadExits ?? []) if (x === h.x && y === h.y) angs.push(DIRS.find(([dx, dy]) => dx === ox - x && dy === oy - y)[2]);
      for (const a of angs.length ? angs : [0, 180]) flat(0.34, 0.9, col, a, 0.43);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.02, 12), this.mat(col));
      hub.position.y = 0.013 + groundY(t); hub.raycast = () => {}; g.add(hub);
    } else if (t === 'airfield') {
      const col = this.desert ? '#b39c74' : '#8d8b82';
      const strips = cell.runways ?? [0, 60];
      strips.forEach((a, i) => flat(0.36, 1.72, col, a, 0, 0.012 + i * 0.003));
      for (const a of [strips[0], strips[0] + 180]) flat(0.05, 0.2, '#f1ede1', a, 0.5, 0.026);
    } else if (t === 'wadi') { // oued : lit clair entre deux berges rocheuses, ouvert aux deux extrémités
      const r = rnd(13 + Math.floor(hash(h.x, h.y) * 1e6));
      const open = (cell.openings ?? []).map(([x, y]) => DIRS.find(([dx, dy]) => dx === x - h.x && dy === y - h.y)?.[2]);
      for (const a of open) flat(0.72, 0.86, '#ecd9a4', a, 0.42);
      this._rockGeo ??= new THREE.DodecahedronGeometry(1, 0);
      for (const [, , a] of DIRS) if (!open.includes(a)) for (let i = -2; i <= 2; i += this.quality === 'high' ? 1 : 2) { // moins de rochers sur le téléphone
        const rock = new THREE.Mesh(this._rockGeo, this.mat((i + 2) % 4 ? '#7a5b36' : '#96713f'));
        const d = 0.7 + r() * 0.08, off = i * 0.18;
        rock.position.set(Math.cos(rad(a)) * d - Math.sin(rad(a)) * off, 0.05, Math.sin(rad(a)) * d + Math.cos(rad(a)) * off);
        const w = (this.quality === 'high' ? 0.12 : 0.18) + r() * 0.05;
        rock.scale.set(w, 0.16 + r() * 0.1, w); rock.rotation.y = r() * 3;
        rock.castShadow = this.quality === 'high'; rock.raycast = () => {}; g.add(rock);
      }
    } else if (t === 'marsh') {
      // flaques et touffes de roseaux, sur le pourtour (le centre reste libre pour les figurines)
      const r = rnd(9 + Math.floor(hash(h.x, h.y) * 1e6));
      this._marshGeo ??= { pool: new THREE.CylinderGeometry(1, 1, 0.02, 9), reed: new THREE.ConeGeometry(0.07, 0.34, 4) };
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + r(), d = 0.42 + r() * 0.12, s = 0.2 + r() * 0.1;
        const pool = new THREE.Mesh(this._marshGeo.pool, this.mat(this.winter ? '#c9dfea' : '#3f8f9c'));
        pool.scale.set(s, 1, s * 0.8); pool.position.set(Math.cos(a) * d, 0.012, Math.sin(a) * d);
        pool.raycast = () => {}; g.add(pool);
      }
      const n = this.quality === 'high' ? 9 : 4;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + r() * 0.5, d = 0.6 + r() * 0.12;
        const reed = new THREE.Mesh(this._marshGeo.reed, this.mat(i % 2 ? '#7f9a4a' : '#557f45'));
        reed.position.set(Math.cos(a) * d, 0.16, Math.sin(a) * d); reed.rotation.z = (r() - 0.5) * 0.3;
        reed.castShadow = this.quality === 'high'; reed.raycast = () => {}; g.add(reed);
      }
    } else if (t === 'oasis') {
      // mare et palmiers
      const pool = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.03, 14), this.mat('#3d8fb5'));
      pool.position.set(0.05, 0.012, 0.1); pool.raycast = () => {}; g.add(pool);
      const r = rnd(3 + Math.floor(hash(h.x, h.y) * 1e6));
      const n = this.quality === 'high' ? 5 : 3;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + r(), d = 0.5 + r() * 0.15;
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.045, 0.6, 5), this.mat('#7a5a34'));
        trunk.position.set(Math.cos(a) * d, 0.3, Math.sin(a) * d); trunk.rotation.z = (r() - 0.5) * 0.4;
        const crown = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.16, 7), this.mat(i % 2 ? '#3f7d32' : '#4f9440'));
        crown.position.set(Math.cos(a) * d, 0.62, Math.sin(a) * d);
        for (const m of [trunk, crown]) { m.castShadow = this.quality === 'high'; m.raycast = () => {}; g.add(m); }
      }
    } else if (t === 'church') {
      // église en croix au fond de l'hexagone (le devant reste libre pour les figurines) : nef, transept, clocher
      const add = (geo, color, x, y, z, ry = 0) => {
        const m = new THREE.Mesh(geo, this.mat(color));
        m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = this.quality === 'high'; m.raycast = () => {}; g.add(m);
      };
      const wall = '#e6dcc3', roof = this.winter ? '#dfe5e9' : '#a5563a';
      const gable = (w, len, hgt) => { // toit à deux pentes, faîte dans le sens x
        const s = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, hgt)]);
        return new THREE.ExtrudeGeometry(s, { depth: len, bevelEnabled: false }).translate(0, 0, -len / 2).rotateY(Math.PI / 2);
      };
      add(new THREE.BoxGeometry(0.8, 0.26, 0.26), wall, 0.05, 0.13, -0.5); add(gable(0.32, 0.84, 0.2), roof, 0.05, 0.26, -0.5);
      add(new THREE.BoxGeometry(0.24, 0.24, 0.5), wall, 0.2, 0.12, -0.46); add(gable(0.3, 0.54, 0.17), roof, 0.2, 0.24, -0.46, Math.PI / 2);
      add(new THREE.BoxGeometry(0.24, 0.6, 0.24), wall, -0.42, 0.3, -0.5); add(new THREE.ConeGeometry(0.2, 0.4, 4), roof, -0.42, 0.8, -0.5, Math.PI / 4);
    } else if (t === 'cemetery') {
      // muret et stèles sur le pourtour (le centre reste libre pour les figurines)
      const r = rnd(17 + Math.floor(hash(h.x, h.y) * 1e6));
      this._graveGeo ??= { wall: new THREE.BoxGeometry(0.86, 0.12, 0.07), stone: new THREE.BoxGeometry(0.1, 0.2, 0.05) };
      const put = (geo, color, x, y, z, ry) => { const m = new THREE.Mesh(geo, this.mat(color)); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = this.quality === 'high'; m.raycast = () => {}; g.add(m); };
      for (const [, , a] of DIRS) if (a !== 180) put(this._graveGeo.wall, '#9a968a', Math.cos(rad(a)) * 0.78, 0.06, Math.sin(rad(a)) * 0.78, Math.PI / 2 - rad(a));
      for (let i = 0; i < (this.quality === 'high' ? 12 : 7); i++) {
        const row = i % 2, x = -0.55 + (i >> 1) * 0.22;
        put(this._graveGeo.stone, i % 3 ? '#c9c6ba' : '#aaa79b', x, 0.1, row ? 0.6 - Math.abs(x) * 0.35 : -0.6 + Math.abs(x) * 0.35, (r() - 0.5) * 0.3);
      }
    } else if (t === 'ruins') {
      // pans de murs brisés et gravats
      const r = rnd(19 + Math.floor(hash(h.x, h.y) * 1e6));
      const n = this.quality === 'high' ? 8 : 5;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + r() * 0.3, d = 0.6 + r() * 0.1, hgt = i % 2 ? 0.2 + r() * 0.35 : 0.1 + r() * 0.1;
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.16 + r() * 0.22, hgt, 0.1 + r() * 0.08), this.mat(['#8d8578', '#a39a8a', '#6f675c'][i % 3]));
        m.position.set(Math.cos(a) * d, hgt / 2, Math.sin(a) * d); m.rotation.y = -a + Math.PI / 2 + (r() - 0.5) * 0.8; m.rotation.z = (r() - 0.5) * 0.2;
        m.castShadow = this.quality === 'high'; m.raycast = () => {}; g.add(m);
      }
    } else if (t === 'mountain') {
      // sommets rocheux aux cimes enneigées, sur le pourtour (le centre reste libre pour les figurines)
      const r = rnd(5 + Math.floor(hash(h.x, h.y) * 1e6));
      const peaks = this.quality === 'high' ? 4 : 3;
      for (let i = 0; i < peaks; i++) {
        const a = (i / peaks) * Math.PI * 2 + r() * 0.6, d = 0.6;
        const hgt = 0.6 + r() * 0.3, rad0 = 0.28 + r() * 0.06;
        const rock = new THREE.Mesh(new THREE.ConeGeometry(rad0, hgt, 6), this.mat(i % 2 ? '#6e6c64' : '#7d7b72'));
        rock.position.set(Math.cos(a) * d, 0.2 + hgt / 2, Math.sin(a) * d); rock.rotation.y = r() * 3;
        const cap = new THREE.Mesh(new THREE.ConeGeometry(rad0 * 0.38, hgt * 0.38, 6), this.mat('#eef2f4'));
        cap.position.set(rock.position.x, 0.2 + hgt - hgt * 0.19 + 0.01, rock.position.z); cap.rotation.y = rock.rotation.y;
        for (const m of [rock, cap]) { m.castShadow = this.quality === 'high'; m.raycast = () => {}; g.add(m); }
      }
    } else if (t === 'escarpment') {
      const r = rnd(1 + Math.floor(hash(h.x, h.y) * 1e6));
      for (let i = 0; i < (this.quality === 'high' ? 7 : 4); i++) {
        const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.16 + r() * 0.14, 0), this.mat(i % 2 ? '#6f5838' : '#8a6d45'));
        const a = r() * Math.PI * 2, d = r() * 0.55;
        rock.position.set(Math.cos(a) * d, 0.32 + r() * 0.15, Math.sin(a) * d);
        rock.scale.y = 1.4 + r();
        rock.castShadow = this.quality === 'high'; rock.raycast = () => {};
        g.add(rock);
      }
    }
  }

  /** Copie d'un matériau .glb avec une autre couleur (une seule copie par nom de matériau). */
  _recolor(m, name, color) {
    const k = `${name}:${color}`;
    if (!this._recolored.has(k)) {
      const c = m.clone();
      c.color?.set(color);
      if (c.map) c.map = null;
      c.needsUpdate = true;
      this._recolored.set(k, c);
    }
    return this._recolored.get(k);
  }

  /** Hexagone du bord : angle par lequel une rivière ou une route venue de l'angle `a` quitte le plateau (undefined si elle y reste). */
  _wayOut(h, a) {
    return [180, 120, 240].map((d) => (a + d) % 360).find((v) => { const d = DIRS.find((q) => q[2] === v); return !this.game.cell(h.x + d[0], h.y + d[1]); });
  }

  /** Angles (°) des voisins dont le terrain vérifie le test. */
  _neighborAngles(x, y, test) {
    return DIRS.filter(([dx, dy]) => test(this.game.board.get(key(x + dx, y + dy))?.terrain)).map((d) => d[2]);
  }

  /**
   * Hexagone d'eau qui fait partie d'un plan d'eau plus large : berge seulement du côté de la terre.
   * Les couleurs sont celles du modèle `like` (étang ou rivage) ; null si ce modèle n'est pas disponible.
   */
  _waterTile(h, like, opts = {}) {
    const model = getAsset(like, this.quality);
    if (!model) return null;
    const mats = {};
    model.traverse((o) => { if (o.isMesh) mats[o.userData.matName] ??= o.material; });
    const near = DIRS.map(([dx, dy]) => this.game.board.get(key(h.x + dx, h.y + dy))?.terrain);
    const shore = near.map((t) => !WATERISH.has(t) && (t !== undefined || !opts.openEdge));
    const geo = opts.stream ? streamGeometry(opts.stream, { n: this.quality === 'high' ? 14 : 7 }) : lakeGeometry(shore, { n: this.quality === 'high' ? 14 : 7, ...opts, sea: opts.level ? [] : near.map((t) => t === 'sea') });
    const g = new THREE.Group();
    for (const [name, matName] of [['bank', opts.bank ?? 'BANK'], ['water', 'WATER'], ['side', opts.side ?? 'EARTH']]) {
      const m = new THREE.Mesh(geo[name], mats[matName]);
      m.userData.matName = matName;
      m.receiveShadow = this.quality === 'high';
      g.add(m);
    }
    return { m: g, rot: 0 };
  }

  /** Terrains des six voisins, dans l'ordre des angles 0°, 60°, … (undefined hors du plateau). */
  _near(x, y) { return DIRS.map(([dx, dy]) => this.game.board.get(key(x + dx, y + dy))?.terrain); }

  /** Hexagone de littoral ou d'embouchure : le rivage le traverse. Null pour une embouchure en amont, qui ne touche pas la mer. */
  _coastTile(h, terrain) {
    const model = getAsset('tile_sea_shore', this.quality);
    const near = this._near(h.x, h.y);
    if (!model || (terrain === 'estuary' && !near.includes('sea'))) return null;
    const mats = {};
    model.traverse((o) => { if (o.isMesh) mats[o.userData.matName] ??= o.material; });
    const inland = near.map((t, k) => t === 'estuary' && !this._near(h.x + DIRS[k][0], h.y + DIRS[k][1]).includes('sea'));
    const river = near.map((t, k) => terrain === 'estuary' && (inland[k] || t === 'river'));
    const geo = coastGeometry(coastField(terrain, near, inland), river, { n: this.quality === 'high' ? 14 : 7 });
    const g = new THREE.Group();
    for (const [name, matName] of [['bank', 'SAND'], ['water', 'WATER'], ['side', 'SAND_DARK'], ['surf', 'SURF']]) {
      if (!geo[name]) continue;
      const m = new THREE.Mesh(geo[name], mats[matName] ?? this.mat('#e4f1f5'));
      m.userData.matName = matName;
      m.receiveShadow = this.quality === 'high';
      g.add(m);
    }
    return { m: g, rot: 0 };
  }

  /** Choisit le modèle .glb et la rotation (autour de y) d'une tuile ; null si indisponible. */
  _tileAsset(cell, h) {
    const q = this.quality;
    const t = BASE[cell.terrain] ?? cell.terrain;
    const has = (a, b) => a.includes(b);
    const tile = (name, rotDeg = 0) => { const m = getAsset(name, q); return m ? { m, rot: rotDeg } : null; };
    if (t === 'road' || t === 'airfield' || t === 'rail' || t === 'railRoad' || t === 'oasis' || t === 'church' || t === 'cemetery' || t === 'ruins' || t === 'marsh' || t === 'wadi') return tile(['tile_plain', 'tile_plain_1', 'tile_plain_2'][Math.floor(hash(h.x, h.y) * 3)]);
    if (t === 'escarpment' || t === 'mountain' || t === 'dune') return tile('tile_hill', Math.floor(hash(h.x, h.y) * 6) * 60);
    if (t === 'plain') return tile(['tile_plain', 'tile_plain_1', 'tile_plain_2'][Math.floor(hash(h.x, h.y) * 3)]);
    if (t === 'forest' || t === 'jungle' || t === 'orchard') return tile('tile_forest', Math.floor(hash(h.x, h.y) * 6) * 60);
    if (t === 'saltLake') return tile('tile_beach', Math.floor(hash(h.x, h.y) * 6) * 60);
    if (t === 'shore') return this._waterTile(h, 'tile_sea_shore', { level: -0.18, openEdge: true, bank: 'SAND', side: 'SAND_DARK' }) ?? tile('tile_sea');
    if (t === 'ditch') { // fossé : même tracé qu'une rivière
      const a = this._neighborAngles(h.x, h.y, (tt) => tt === 'ditch');
      return tile(a.length === 2 && (a[1] - a[0]) % 180 ? 'tile_river_curve' : 'tile_river_straight', -(a[0] ?? 0));
    }
    if (t === 'bocage') return tile('tile_bocage', Math.floor(hash(h.x, h.y) * 6) * 60);
    if (t === 'village') return tile('tile_village', Math.floor(hash(h.x, h.y) * 6) * 60);
    if (t === 'sea') {
      // mer en contact avec la plage (au nord) : rivage droit, comme sur le plateau imprimé (un littoral dessine lui-même le sien)
      const north = this._neighborAngles(h.x, h.y, (tt) => tt === 'beach').some((a) => a === 240 || a === 300);
      // embouchure : le sable s'ouvre devant la rivière
      if (north && this._neighborAngles(h.x, h.y, (tt) => tt === 'river' || tt === 'pond').length) {
        const w = this._waterTile(h, 'tile_sea_shore', { level: -0.18, openEdge: true, bank: 'SAND', side: 'SAND_DARK' });
        if (w) return w;
      }
      if (north) return tile('tile_sea_shore');
      return tile(hash(h.x, h.y) < 0.5 ? 'tile_sea' : 'tile_sea_b', Math.floor(hash(h.x, h.y) * 6) * 60);
    }
    if (t === 'pond') return (this._neighborAngles(h.x, h.y, (tt) => WATERISH.has(tt)).length && this._waterTile(h, 'tile_pond')) || tile('tile_pond');
    if (t === 'hill') return tile('tile_hill', Math.floor(hash(h.x, h.y) * 6) * 60); // falaise = colline (seule la règle d'escalade diffère)
    if (t === 'coast' || t === 'estuary') { const c = this._coastTile(h, t); if (c) return c; }
    // embouchure en amont : la rivière traverse le sable
    const mouth = this._neighborAngles(h.x, h.y, (tt) => tt === 'river' || tt === 'estuary');
    if (t === 'estuary') return this._waterTile(h, 'tile_sea_shore', { stream: mouth.length ? mouth : null, openEdge: true, bank: 'SAND', side: 'SAND_DARK' }) ?? tile('tile_pond');
    if (t === 'beach' || t === 'coast') return tile('tile_beach', Math.floor(hash(h.x, h.y) * 6) * 60);
    if (t === 'river' || t === 'frozenRiver') {
      // `rules.riverBreaks` : hexagones de rivière voisins que le cours d'eau dessiné ne relie pas ;
      // `rules.riverLinks` : hexagone sans eau (village sur la rivière) vers lequel le cours d'eau continue
      const pair = (list, x, y) => !!list?.some(([a, b, c, d]) => (a === h.x && b === h.y && c === x && d === y) || (c === h.x && d === h.y && a === x && b === y));
      const r = this.game.scenario.rules, cut = (x, y) => pair(r?.riverBreaks, x, y);
      const a = DIRS.filter(([dx, dy]) => (WATERISH.has(this.game.board.get(key(h.x + dx, h.y + dy))?.terrain) && !cut(h.x + dx, h.y + dy)) || pair(r?.riverLinks, h.x + dx, h.y + dy)).map((d) => d[2]);
      const pool = () => this._waterTile(h, 'tile_pond', this.big ? { stream: a } : {}); // grand plateau : filet d'eau, pas de bassin
      if (!a.length) return tile('tile_pond');
      if (a.length === 1) { // la rivière sort du plateau (tout droit de préférence) ; sinon elle finit là, en petit bassin
        const out = this._wayOut(h, a[0]);
        if (out !== undefined) { a.push(out); a.sort((p, q) => p - q); }
        else if (t === 'river' && this.game.rows <= 9) a.push((a[0] + 180) % 360); // le cours d'eau s'arrête au pied du relief d'en face
        else { const w = pool(); if (w) return w; }
      }
      // bassin, confluent, coude serré : aucune tuile de rivière ne relie tous les voisins
      const bend = a.length === 2 && [120, 180, 240].includes(a[1] - a[0]);
      if (a.length > 1 && !bend) { const w = pool(); if (w) return w; }
      for (const v of a) if (has(a, (v + 180) % 360)) return tile('tile_river_straight', -v);
      for (const v of a) if (has(a, (v + 120) % 360)) return tile('tile_river_curve', -v);
      return tile('tile_river_end', -(a[0] - 180));
    }
    return null;
  }

  _build() {
    const hexes = this.game.hexes;
    const depth = (this.game.rows - 1) * 1.5; // 12 sur le plateau habituel, 33 sur le grand (23 rangées)
    const maxPx = maxXOf(this.game.dims) * (Math.sqrt(3) / 2); // 20,8 ; 43,3 sur le plateau Overlord
    // plaque du plateau
    const W = 24 * (Math.sqrt(3) / 2), step = BOARD_WIDTH * (Math.sqrt(3) / 2); // plateaux du Jour J réunis : une plaque par carte, à sa hauteur
    const plates = this.game.boards?.map((b, i) => [i * step + W / 2, (b.y + (b.rows - 1) / 2) * 1.5, W + 3.2, (b.rows - 1) * 1.5 + 3.2]) ?? [[maxPx / 2, depth / 2, maxPx + 3.2, depth + 3.2]];
    plates.forEach(([x, z, w, d], i) => {
      const plate = new THREE.Mesh(new THREE.BoxGeometry(w, 0.3, d), this.mat('#4a3f2c'));
      plate.position.set(x, -0.42 - (i % 2) * 0.004, z); // les bords se recouvrent : hauteurs à peine différentes
      plate.receiveShadow = true;
      plate.raycast = () => {};
      this.group.add(plate);
    });
    const wide = Math.max(120, maxPx + 80), table = new THREE.Mesh(new THREE.PlaneGeometry(wide, wide), this.mat('#2f3b2a'));
    table.rotation.x = -Math.PI / 2; table.position.set(maxPx / 2, -0.6, depth / 2);
    table.receiveShadow = true; table.raycast = () => {};
    this.group.add(table);

    const tileGeo = new THREE.CylinderGeometry(0.985, 0.985, 0.3, 6);
    for (const h of hexes) {
      const cell = this.game.cell(h.x, h.y);
      const g = new THREE.Group();
      const p = hexWorld(h.x, h.y);
      g.position.copy(p);
      g.userData.hex = { x: h.x, y: h.y };

      const top = TOP[cell.terrain] ?? 0;
      const glb = this._tileAsset(cell, h);
      let tile;
      if (glb) {
        tile = glb.m;
        tile.rotation.y = rad(glb.rot);
        g.add(tile);
      } else {
        const base = new THREE.Color(COLORS[cell.terrain] ?? '#8fb060');
        base.offsetHSL(0, 0, (hash(h.x, h.y) - 0.5) * 0.05);
        tile = new THREE.Mesh(tileGeo, this.mat('#' + base.getHexString()));
        tile.position.y = top - 0.15;
        tile.receiveShadow = true;
        g.add(tile);
      }
      // plateau d'hiver et glace : couleurs remplacées (matériaux partagés, un par nom)
      const frozen = cell.terrain === 'frozenRiver', ditch = cell.terrain === 'ditch', salt = cell.terrain === 'saltLake';
      const rocky = cell.terrain === 'escarpment', dune = cell.terrain === 'dune';
      const jungle = cell.terrain === 'jungle';
      const mount = cell.terrain === 'mountain' || cell.terrain === 'mountainCave';
      const orchard = cell.terrain === 'orchard';
      const marsh = cell.terrain === 'marsh';
      if (glb && (marsh || this.palette || frozen || rocky || dune || jungle || mount || orchard || ditch || salt)) tile.traverse((o) => {
        if (!o.isMesh) return;
        const n = o.userData.matName;
        // hiver : l'eau des villages (mares, puits) est gelée aussi
        const c = (frozen && ICE[n]) || (ditch && DITCH[n]) || (salt && SALT[n]) || (rocky && ROCKY[n]) || (dune && DUNE[n]) || (mount && MOUNTAIN[n]) || (jungle && JUNGLE[n]) || (orchard && ORCHARD[n]) || (marsh && !this.winter && MARSH[n]) || this.palette?.[n] || (this.winter && !WATERISH.has(cell.terrain) && ICE[n]);
        if (c) { o.material = this._recolor(o.material, n, c); o.userData.iced = !!ICE[n] || ditch; }
      });
      // eau animée (mer, rivière, étang) ; mate sur le grand plateau, où le reflet du soleil l'éblouissait
      if (glb && !frozen) tile.traverse((o) => {
        if (!o.isMesh || o.userData.iced) return;
        if (o.userData.matName === 'WATER' || o.userData.matName === 'WATER_DEEP') o.material = animatedWater(o.material, this.big ? 'low' : this.quality);
        if (o.userData.matName === 'FOAM') { // écume : glisse et respire doucement (voir view._animate)
          o.userData.base = o.position.clone();
          o.userData.phase = hash(h.x, h.y) * 6.28 + this.foam.length * 0.7;
          this.foam.push(o);
        }
      });
      else if (WATERISH.has(cell.terrain) && !frozen) tile.material = animatedWater(tile.material, this.big ? 'low' : this.quality);
      this.tiles.set(key(h.x, h.y), tile);
      tile.userData.hex = { x: h.x, y: h.y };

      if (!glb) this._decorate(g, cell, h);
      this._extras(g, cell, h);
      const special = drawTerrain(this, g, cell, h);
      if (special) (this.specials ??= new Map()).set(key(h.x, h.y), [special, cell.terrain]);
      const og = new THREE.Group();
      g.add(og);
      this.obstacleGroups.set(key(h.x, h.y), og);
      this.group.add(g);
    }
    this._sectionLines();
    if (this.big) this._mergeScenery(); // avant les obstacles, qui changent en cours de partie
    this.refreshObstacles();
  }

  /**
   * Grand plateau : le décor fixe est réuni en un maillage par matière et par bande de 4 rangées (ou de 3 à 4 hexagones de large)
   * (beaucoup moins de dessins pour le téléphone). Les originaux, invisibles, restent la cible des touchers.
   */
  _mergeScenery() {
    const lots = new Map();
    const foam = new Set(this.foam), wide = maxXOf(this.game.dims) > 24; // plateau Overlord : bandes dans le sens de la largeur
    this.group.updateMatrixWorld(true);
    this.group.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || foam.has(o) || o.userData.special || Array.isArray(o.material)) return;
      const a = o.geometry.attributes, names = Object.keys(a).sort();
      if (names.some((n) => a[n].isInterleavedBufferAttribute)) return;
      const at = o.getWorldPosition(new THREE.Vector3());
      const band = Math.floor((wide ? at.x : at.z) / 6);
      const k = [o.material.uuid, band, o.castShadow, o.receiveShadow, o.renderOrder, ...names.map((n) => n + a[n].itemSize)].join();
      if (!lots.has(k)) lots.set(k, []);
      lots.get(k).push(o);
    });
    const v = new THREE.Vector3(), nm = new THREE.Matrix3();
    for (const list of lots.values()) {
      if (list.length < 2) continue;
      const size = (o) => o.geometry.index?.count ?? o.geometry.attributes.position.count;
      const total = list.reduce((n, o) => n + size(o), 0);
      const geo = new THREE.BufferGeometry();
      for (const [name, ref] of Object.entries(list[0].geometry.attributes)) {
        const s = ref.itemSize, out = new Float32Array(total * s);
        let at = 0;
        for (const o of list) {
          const src = o.geometry.attributes[name], idx = o.geometry.index, n = size(o);
          nm.getNormalMatrix(o.matrixWorld);
          for (let i = 0; i < n; i++, at += s) {
            const j = idx ? idx.getX(i) : i;
            if (name === 'position' || name === 'normal') {
              v.fromBufferAttribute(src, j);
              if (name === 'position') v.applyMatrix4(o.matrixWorld); else v.applyMatrix3(nm).normalize();
              v.toArray(out, at);
            } else for (let c = 0; c < s; c++) out[at + c] = src.getComponent(j, c);
          }
        }
        geo.setAttribute(name, new THREE.BufferAttribute(out, s));
      }
      const m = new THREE.Mesh(geo, list[0].material);
      m.castShadow = list[0].castShadow; m.receiveShadow = list[0].receiveShadow; m.renderOrder = list[0].renderOrder;
      m.raycast = () => {};
      for (const o of list) o.visible = false;
      this.group.add(m);
    }
  }

  _sectionLines() {
    // pointillé rouge entre les sections (x = 7 et x = 17 sur le plateau habituel)
    const B = this.game.boards, multi = !!this.game.mb; // une main par plateau : les sections de chaque carte, et la limite entre deux cartes
    const overlord = multi ? B.slice(1).map((b, i) => (i + 1) * BOARD_WIDTH - 1) : this.game.ov ? [7, 25, 43] : []; // Overlord : chaque général commande deux sections, séparées par une ligne claire
    for (const x of [...(multi ? B.flatMap((b, i) => [7, 17].map((x) => x + i * BOARD_WIDTH)) : sectionLines(this.game.dims)), ...overlord]) {
      const mat = this.mat(overlord.includes(x) ? '#e9dfc4' : '#c0392b');
      const px = x * (Math.sqrt(3) / 2);
      const near = B?.filter((b, i) => Math.abs(x - (i * BOARD_WIDTH + 12)) <= 13), z0 = near ? Math.max(...near.map((b) => b.y)) * 1.5 : 0, z1 = near ? Math.min(...near.map((b) => b.y + b.rows - 1)) * 1.5 : (this.game.rows - 1) * 1.5;
      for (let z = z0 - 0.9; z <= z1 + 0.9; z += 0.45) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.03, 0.22), mat);
        m.position.set(px, 0.02, z);
        m.raycast = () => {};
        this.group.add(m);
      }
    }
  }

  _decorate(g, cell, h) {
    const t = cell.terrain;
    const R = rnd(Math.floor(hash(h.x, h.y) * 99991) + 7);
    const hi = this.quality === 'high';
    const add = (mesh, x, y, z) => { mesh.position.set(x, y, z); mesh.castShadow = hi; mesh.receiveShadow = hi; g.add(mesh); return mesh; };

    if (t === 'forest' || t === 'orchard') {
      const orch = t === 'orchard';
      const n = hi ? 6 : 3;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + R();
        const r = 0.15 + R() * 0.45;
        const s = 0.8 + R() * 0.5;
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.2, 5), this.mat('#6b4b2a'));
        add(trunk, Math.cos(a) * r, 0.1, Math.sin(a) * r);
        const crown = orch
          ? new THREE.Mesh(new THREE.SphereGeometry(0.2 * s, 7, 5), this.mat(i % 2 ? '#7fa83a' : '#9cc24a'))
          : new THREE.Mesh(new THREE.ConeGeometry(0.24 * s, 0.7 * s, 6), this.mat(i % 2 ? '#2f6b3a' : '#3b7d3f'));
        add(crown, Math.cos(a) * r, orch ? 0.2 + 0.18 * s : 0.2 + 0.33 * s, Math.sin(a) * r);
      }
    } else if (t === 'bocage') {
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3;
        const hedge = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.22, 0.14), this.mat('#3f6b32'));
        add(hedge, Math.sin(a) * 0.74, 0.11, Math.cos(a) * 0.74);
        hedge.rotation.y = a;
      }
      if (hi) for (let i = 0; i < 3; i++) {
        const a = R() * 6.28, r = 0.2 + R() * 0.4;
        add(new THREE.Mesh(new THREE.SphereGeometry(0.17, 6, 5), this.mat('#2f6b3a')), Math.cos(a) * r, 0.2, Math.sin(a) * r);
      }
    } else if (t === 'hill' || t === 'dune') {
      const hill = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.95, 0.42, 6), this.mat('#a9b070'));
      add(hill, 0, 0.21, 0);
      if (hi) for (let i = 0; i < 4; i++) {
        const a = R() * 6.28, r = 0.15 + R() * 0.35;
        add(new THREE.Mesh(new THREE.DodecahedronGeometry(0.07 + R() * 0.05), this.mat('#8d8d85')), Math.cos(a) * r, 0.45, Math.sin(a) * r);
      }
    } else if (t === 'village') {
      const spots = [[-0.4, -0.25, 0.4], [0.3, -0.35, 0.35], [0.1, 0.35, 0.45], [-0.45, 0.3, 0.3]];
      spots.slice(0, hi ? 4 : 3).forEach(([x, z, w], i) => {
        const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 0.3, w * 0.8), this.mat('#eadfc4'));
        add(wall, x, 0.15, z);
        const roof = new THREE.Mesh(new THREE.ConeGeometry(w * 0.78, 0.25, 4), this.mat(i % 2 ? '#b5523b' : '#a04632'));
        roof.rotation.y = Math.PI / 4;
        add(roof, x, 0.42, z);
      });
    } else if (t === 'river' || t === 'pond' || t === 'frozenRiver') {
      const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.02, 6), this.mat('#5aa0d8', { transparent: true, opacity: 0.8 }));
      add(stripe, 0, -0.08, 0);
      stripe.castShadow = false;
    } else if (t === 'sea') {
      const foam = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.02, 6), this.mat('#4f97cf', { transparent: true, opacity: 0.7 }));
      add(foam, 0, -0.17, 0);
      foam.castShadow = false;
    }
  }

  /** (Re)construit les obstacles de chaque hexagone si leur liste a changé. */
  refreshObstacles() {
    const hi = this.quality === 'high';
    for (const [k, [m, t]] of this.specials ?? []) m.visible = this.game.board.get(k).terrain === t; // bâtiment ou caverne détruit
    for (const [k, og] of this.obstacleGroups) {
      const [x, y] = k.split(',').map(Number);
      const cell = this.game.cell(x, y);
      const mine = this.game.mines?.[k];
      const sig = cell.obstacles.join('|') + (mine?.shown ? `#${mine.v}` : '');
      if (this.obstacleSig.get(k) === sig) continue;
      this.obstacleSig.set(k, sig);
      while (og.children.length) og.remove(og.children[0]);
      const top = TOP[cell.terrain] ?? 0;
      const base = RAISED.has(cell.terrain) ? 0.42 : top;
      const add = (mesh, px, py, pz) => { mesh.position.set(px, base + py, pz); mesh.castShadow = hi; og.add(mesh); return mesh; };
      for (const o of cell.obstacles) {
        if (drawObstacle(this, o, add)) continue;
        const NAMES = { bunker: 'ob_bunker', casemate: 'ob_bunker', sandbags: 'ob_sandbags', seawall: 'ob_sandbags', barbed: 'ob_barbed', antitank: 'ob_hedgehog', bridge: 'ob_bridge' };
        const asset = NAMES[o] ? getAsset(NAMES[o], this.quality) : null;
        if (asset) {
          asset.position.y = base;
          if (o === 'bridge') asset.rotation.y = this.bridgeAngle(x, y);
          if (this.palette) asset.traverse((m) => { const c = m.isMesh && this.palette[m.userData.matName]; if (c) m.material = this._recolor(m.material, m.userData.matName, c); });
          if (o === 'casemate') { // casemate : béton camouflé (vert), pour la distinguer du bunker
            asset.traverse((m) => { if (m.isMesh) m.material = this._recolor(m.material, `cas_${m.userData.matName}`, '#' + m.material.color.clone().lerp(new THREE.Color('#5f7040'), 0.5).getHexString()); });
          }
          og.add(asset);
          continue;
        }
        if (o === 'bunker' || o === 'casemate') {
          add(new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.3, 0.62), this.mat('#8a8d86')), 0, 0.15, 0);
          add(new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.06, 0.04), this.mat('#1d1d1d')), 0, 0.2, 0.32);
          add(new THREE.Mesh(new THREE.BoxGeometry(0.97, 0.05, 0.64), this.mat('#6f726c')), 0, 0.31, 0);
        } else if (o === 'sandbags' || o === 'seawall') {
          for (let i = 0; i < 7; i++) {
            const a = -0.9 + i * 0.3;
            const bag = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.26, 6), this.mat('#c9b27a'));
            bag.rotation.z = Math.PI / 2;
            bag.rotation.y = a * 0.6;
            add(bag, Math.sin(a) * 0.72 * 0.9 + 0.0, 0.08 + (i % 2) * 0.1, -Math.cos(a) * 0.68 + 0.0);
          }
        } else if (o === 'barbed') {
          for (let i = 0; i < 3; i++) {
            const coil = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.04, 5, 12), this.mat('#1c1c1c'));
            coil.rotation.y = Math.PI / 2; coil.rotation.z = i * 0.5;
            add(coil, -0.4 + i * 0.4, 0.2, 0.15);
          }
        } else if (o === 'mines') {
          // jeton de champ de mines : disque kaki à tête de mort ; rouge une fois révélé, avec autant de points que de dés
          add(new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.05, 16), this.mat(mine?.shown ? '#9c3b2e' : '#5d6b4f')), 0.3, 0.03, 0.3);
          add(new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), this.mat('#e8e2cf')), 0.3, 0.09, 0.3);
          if (mine?.shown) for (let i = 0; i < mine.v; i++) add(new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.03, 8), this.mat('#f4e9c8')), 0.12 + i * 0.12, 0.07, 0.52);
        } else if (o === 'antitank') {
          for (let i = 0; i < 3; i++) {
            const beam = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.8), this.mat('#4a5a6a'));
            beam.rotation.set(i * 1.05, i * 0.9, i * 0.6);
            add(beam, 0, 0.28, 0);
          }
        } else if (o === 'bridge') {
          // le pont franchit la rivière : son grand axe est perpendiculaire au cours d'eau
          const rot = this.bridgeAngle(x, y);
          const parts = [
            [new THREE.BoxGeometry(1.0, 0.1, 1.9), '#8b6b3e', 0, 0.02],
            [new THREE.BoxGeometry(0.06, 0.12, 1.9), '#5a4426', -0.5, 0.1],
            [new THREE.BoxGeometry(0.06, 0.12, 1.9), '#5a4426', 0.5, 0.1],
          ];
          for (const [geo, col, px] of parts) {
            const m = add(new THREE.Mesh(geo, this.mat(col)), 0, 0, 0);
            m.position.set(Math.cos(rot) * px, base + (geo.parameters.height > 0.11 ? 0.1 : 0.02), -Math.sin(rot) * px);
            m.rotation.y = rot;
          }
        }
      }
    }
  }

  /** Angle (autour de l'axe vertical) du pont de l'hexagone x,y : perpendiculaire à la rivière voisine. */
  bridgeAngle(x, y) {
    const offs = [[2, 0], [-2, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]];
    const road = this.game.cell(x, y).road ? offs.filter(([dx, dy]) => this.game._roadLinked({ x, y }, { x: x + dx, y: y + dy }))
      : this.game.cell(x, y).railBridge ? offs.filter(([dx, dy]) => { const c = this.game.cell(x + dx, y + dy); return !!c && (c.rail || ['rail', 'railRoad'].includes(c.terrain)); }) : [];
    if (road.length) { // pont d'une route : dans le sens de la route
      const [a, b = [0, 0]] = road;
      return Math.atan2((a[0] - b[0]) * Math.sqrt(3) / 2, (a[1] - b[1]) * 1.5);
    }
    // pont de plusieurs hexagones, en partie sur la terre (Arnhem) : tous les tronçons dans la même ligne
    const has = (h) => !!this.game.cell(h[0], h[1])?.obstacles.includes('bridge'), dry = (h) => !WATERISH.has(this.game.cell(h[0], h[1]).terrain);
    const next = offs.map(([dx, dy]) => [x + dx, y + dy]).filter(has);
    if (has([x, y]) && next.length && (dry([x, y]) || next.some(dry))) return Math.atan2((next[0][0] - x) * Math.sqrt(3) / 2, (next[0][1] - y) * 1.5);
    const river = offs.filter(([dx, dy]) => this.game.board.get(key(x + dx, y + dy))?.terrain === 'river');
    if (!river.length) return 0;
    const vec = ([dx, dy]) => [dx * Math.sqrt(3) / 2, dy * 1.5];
    const [ax, az] = river.length >= 2
      ? vec(river[0]).map((v, i) => v - vec(river[1])[i])
      : vec(river[0]);
    // perpendiculaire (cx, cz) ; une boîte dont le grand axe est z tournée de θ pointe vers (sin θ, cos θ)
    return Math.atan2(-az, ax);
  }

  /**
   * Objectifs à médaille : contour doré de l'hexagone (ou de chaque hexagone d'une zone) et médaille
   * flottante aux couleurs du camp qui peut la gagner. Une médaille définitive déjà gagnée est posée au sol.
   */
  /** Hexagones de sortie (pions « Exit ») : liseré doré et flèche tournée vers le bord. */
  _drawExits() {
    const cross = (this.game.scenario.rules?.crossMedals ?? []).flatMap((c) => c.hexes.map(([x, y]) => [x, y, true])); // passages vers la carte voisine : flèche à droite
    const out = this.game.scenario.rules?.exit, ex = cross.length ? { ...out, hexes: [...(out?.hexes ?? []), ...cross] } : out;
    if (!ex || this._exitsDrawn) return;
    this._exitsDrawn = true;
    const ring = new THREE.RingGeometry(0.8, 0.95, 6, 1, Math.PI / 2).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ color: '#e0a526', transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });
    this._exitMarks = new Map(); // sortie à usage unique : effacée après la première unité
    const arrow = new THREE.ConeGeometry(0.2, 0.42, 3).rotateX(Math.PI / 2);
    const mid = maxXOf(this.game.dims) / 2;
    const sideways = ex.hexes.length > 1 && new Set(ex.hexes.map(([x]) => x < mid)).size === 1 && ex.hexes.every(([x]) => x < 2 || x > 2 * mid - 2); // toutes sur le même côté
    const rings = [], arrows = new Map(), many = !cross.length && !ex.once && ex.hexes.length > 4; // aucune sortie à effacer : un seul dessin
    for (const [x, y, right] of ex.hexes) {
      const p = hexWorld(x, y);
      const gy = groundY(this.game.cell(x, y).terrain) + 0.03;
      if (many) {
        const [ox, oz] = sideways ? [x < mid ? -1 : 1, 0] : y === 0 ? [0, -1] : y === this.game.rows - 1 ? [0, 1] : x < mid ? [-1, 0] : [1, 0], dir = `${ox},${oz}`;
        rings.push([p.x, gy, p.z]);
        if (!arrows.has(dir)) arrows.set(dir, []);
        arrows.get(dir).push([p.x + ox * 0.6, gy + 0.02, p.z + oz * 0.6]);
        continue;
      }
      const r = new THREE.Mesh(ring, mat); r.position.set(p.x, gy, p.z); r.raycast = () => {}; this.group.add(r);
      const a = new THREE.Mesh(arrow, mat); // pointe vers le bord du plateau (haut, bas, sinon gauche ou droite)
      const [ox, oz] = right ? [1, 0] : sideways ? [x < mid ? -1 : 1, 0] : y === 0 ? [0, -1] : y === this.game.rows - 1 ? [0, 1] : x < mid ? [-1, 0] : [1, 0];
      a.rotation.y = Math.atan2(ox, oz);
      a.position.set(p.x + ox * 0.6, gy + 0.02, p.z + oz * 0.6); a.scale.y = 0.15; a.raycast = () => {}; this.group.add(a);
      this._exitMarks.set(key(x, y), [r, a]);
    }
    if (rings.length) this.group.add(this._instances(ring, mat, rings));
    for (const [dir, at] of arrows) { const [ox, oz] = dir.split(',').map(Number); this.group.add(this._instances(arrow.clone().scale(1, 0.15, 1).rotateY(Math.atan2(ox, oz)), mat, at)); }
  }

  /** La même forme posée à plusieurs endroits, en un seul dessin (téléphone). */
  _instances(geo, mat, at) {
    const m = new THREE.InstancedMesh(geo, mat, at.length), M = new THREE.Matrix4();
    at.forEach(([x, y, z], i) => m.setMatrixAt(i, M.makeTranslation(x, y, z)));
    m.raycast = () => {}; m.frustumCulled = false;
    return m;
  }

  /** Icônes de barge : anneau clair sur les hexagones où reviennent les barges vides. */
  _drawBargeIcons() {
    if (this._iconsDrawn) return;
    this._iconsDrawn = true;
    const ring = new THREE.RingGeometry(0.78, 0.86, 6, 1, Math.PI / 2).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ color: '#e8f3fa', transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide });
    for (const { x, y } of this.game.bargeIcons) {
      const p = hexWorld(x, y), r = new THREE.Mesh(ring, mat);
      r.position.set(p.x, 0, p.z); r.raycast = () => {}; this.group.add(r);
    }
  }

  setObjectives(all) {
    const objectives = all.filter((o) => !o.hidden); // villages, plages, sections : voir setControl
    this._drawExits();
    this._drawBargeIcons();
    for (const [k, marks] of this._exitMarks ?? []) { const [x, y] = k.split(',').map(Number); for (const m of marks) m.visible = !((this.game.scenario.rules.exit?.once || this.game.boards) && this.game.exitUsed(x, y)); }
    if (!this.objGroup) { this.objGroup = new THREE.Group(); this.group.add(this.objGroup); }
    const sig = objectives.map((o) => `${o.id}:${o.claimed}`).join('|');
    if (sig === this._objSig) return;
    this._objSig = sig;
    while (this.objGroup.children.length) this.objGroup.remove(this.objGroup.children[0]);
    const SIDE = { allies: '#5b9a35', axis: '#6d84b0' };
    this._objRing ??= new THREE.RingGeometry(0.83, 0.95, 6, 1, Math.PI / 2).rotateX(-Math.PI / 2);
    this._objMat ??= new THREE.MeshBasicMaterial({ color: '#f2c94c', transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide });
    // tous les contours en un seul dessin (Hauteurs de Seelow : 36 hexagones)
    const ringed = new Map(objectives.flatMap((o) => o.hexes ?? [{ x: o.x, y: o.y }]).map((h) => [key(h.x, h.y), h]));
    if (ringed.size) this.objGroup.add(this._instances(this._objRing, this._objMat, [...ringed.values()].map((h) => { const p = hexWorld(h.x, h.y); return [p.x, groundY(this.game.cell(h.x, h.y).terrain) + 0.02, p.z]; })));
    const taken = new Set(); // deux médailles sur le même hexagone (zone disputée) : côte à côte
    for (const o of objectives) {
      const hexes = o.hexes ?? [{ x: o.x, y: o.y }];
      // une seule médaille par objectif : sur l'hexagone de la zone le plus proche de son centre
      const cx = hexes.reduce((n, h) => n + h.x, 0) / hexes.length, cy = hexes.reduce((n, h) => n + h.y, 0) / hexes.length;
      const h = [...hexes].sort((a, b) => Math.hypot(a.x - cx, (a.y - cy) * 1.7) - Math.hypot(b.x - cx, (b.y - cy) * 1.7))[0];
      const medal = this._medal(SIDE[o.side] ?? '#c9a227');
      const p = hexWorld(h.x, h.y);
      const ground = groundY(this.game.cell(h.x, h.y).terrain);
      const n = Math.max(1, o.medals ?? 1);
      medal.scale.setScalar(1.5);
      if (o.claimed) { // médaille définitive gagnée : posée à plat dans un coin de l'hexagone
        medal.position.set(p.x + 0.55, ground + 0.03, p.z + 0.35);
      } else {
        medal.position.set(p.x, ground + 1.25, p.z);
        medal.children[0].rotation.x = Math.PI / 2; // debout ; le groupe tourne lentement sur lui-même
        medal.userData.spin = true;
      }
      if (taken.has(key(h.x, h.y))) medal.position.x += 0.75;
      taken.add(key(h.x, h.y));
      this.objGroup.add(medal);
      for (let k = 1; k < n; k++) { // objectif qui rapporte plusieurs médailles : médailles empilées
        const extra = medal.clone(); extra.position.y += 0.34 * k; this.objGroup.add(extra);
      }
    }
  }

  /** Jour J : drapeau du camp qui contrôle chaque village, pions d'arrivée des renforts et jetons « cible » de l'artillerie lourde. */
  setControl(game) {
    const marks = Object.values(game.marks ?? {}), all = game.boards?.map((b) => b.rules.reinforcements ?? {}), entries = all ? { allies: { entry: all.flatMap((r) => r.allies?.entry ?? []) }, axis: { entry: all.flatMap((r) => r.axis?.entry ?? []) } } : game.scenario.rules?.reinforcements ?? {};
    const crew = game.units.filter((u) => u.hero || u.boat).map((u) => [u.x, u.y, !!u.hero, !!u.boat]); // commandant héroïque, canots
    const hidden = game.units.filter((u) => u.camo || u.rooted).map((u) => [u.x, u.y, !!u.rooted]); // unités camouflées, positions dissimulées
    const smoke = game.special?.smoke ?? [];
    const sig = JSON.stringify([smoke, hidden, crew, game.villages, marks, !!entries.allies, !!entries.axis]);
    if (sig === this._ctlSig) return;
    this._ctlSig = sig;
    if (!this.ctlGroup) { this.ctlGroup = new THREE.Group(); this.group.add(this.ctlGroup); }
    this.ctlGroup.clear();
    const SIDE = { allies: '#5b9a35', axis: '#6d84b0' };
    const add = (geo, color, h, dx, dy, dz) => {
      const m = new THREE.Mesh(geo, this.mat(color)), p = hexWorld(h.x, h.y);
      m.position.set(p.x + dx, groundY(this.game.cell(h.x, h.y).terrain) + dy, p.z + dz);
      m.raycast = () => {}; this.ctlGroup.add(m); return m;
    };
    this._ctlGeo ??= { pole: new THREE.CylinderGeometry(0.025, 0.025, 1.15, 5), flag: new THREE.BoxGeometry(0.42, 0.26, 0.03), entry: new THREE.ConeGeometry(0.13, 0.3, 4).rotateX(Math.PI / 2),
      rings: [0.34, 0.24, 0.12].map((r, i) => new THREE.CylinderGeometry(r, r, 0.04 + i * 0.015, 16)) };
    for (const [x, y, hero, boat] of crew) {
      if (hero) { add(this._ctlGeo.pole, '#5a4426', { x, y }, -0.68, 0.5, 0); add(this._ctlGeo.flag, '#e0b02e', { x, y }, -0.48, 0.92, 0); }
      if (boat) for (const s of [-1, 1]) { const m = add(this._ctlGeo.rings[0], '#4a5a34', { x, y }, 0, 0.04, s * 0.66); m.scale.set(1.5, 1.6, 0.42); }
    }
    for (const [k, side] of Object.entries(game.villages ?? {})) {
      const [x, y] = k.split(',').map(Number);
      add(this._ctlGeo.pole, '#5a4426', { x, y }, 0.66, 0.57, -0.3); add(this._ctlGeo.flag, SIDE[side], { x, y }, 0.45, 1.0, -0.3);
    }
    for (const side of ['allies', 'axis']) for (const [x, y] of entries[side]?.entry ?? []) {
      const top = game.boards?.[Math.floor(x / BOARD_WIDTH)], up = top ? y < top.y + top.rows / 2 : y < game.rows / 2;
      const m = add(this._ctlGeo.entry, SIDE[side], { x, y }, 0, 0.05, up ? -0.68 : 0.68); // flèche vers l'intérieur du plateau
      m.scale.y = 0.3; if (!up) m.rotation.y = Math.PI;
    }
    this._ctlGeo.leaf ??= new THREE.ConeGeometry(0.17, 0.72, 5);
    for (const [x, y, rooted] of hidden) for (let i = 0; i < 9; i++) { // branchages autour de l'unité
      const a = (i / 9) * Math.PI * 2, r = 0.62 + (i % 3) * 0.05;
      const m = add(this._ctlGeo.leaf, rooted ? '#b98a3a' : i % 2 ? '#9bbf3c' : '#5f8f24', { x, y }, Math.cos(a) * r, 0.3, Math.sin(a) * r);
      m.rotation.set(Math.sin(a) * 0.5, a, -Math.cos(a) * 0.5);
    }
    this._ctlGeo.puff ??= new THREE.IcosahedronGeometry(0.34, 1);
    for (const h of smoke) for (let i = 0; i < 7; i++) { // écran de fumée ; plus clair avant de disparaître
      const a = (i / 6) * Math.PI * 2, m = add(this._ctlGeo.puff, h.turns ? '#dfe3e6' : '#aeb5ba', h, i ? Math.cos(a) * 0.55 : 0, i ? 0.35 + (i % 2) * 0.25 : 0.8, i ? Math.sin(a) * 0.55 : 0);
      m.scale.setScalar(h.turns ? 0.75 : 1.05);
    }
    for (const t of marks) this._ctlGeo.rings.forEach((geo, i) => add(geo, i % 2 ? '#f4f4f4' : '#c0392b', t, -0.55, 0.03, 0.4));
  }

  _medal(color) {
    const glb = getAsset('mk_medal', this.quality);
    const g = new THREE.Group();
    if (glb) {
      this._medalMats ??= {};
      glb.traverse((m) => {
        if (!m.isMesh || m.userData.matName !== 'TEAM_MAIN') return;
        m.material = (this._medalMats[color] ??= (() => { const c = m.material.clone(); c.color.set(color); return c; })());
      });
      g.add(glb);
    } else {
      g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 16), this.mat('#d4a62a')));
      const star = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.06, 5), this.mat(color));
      star.position.y = 0.01; g.add(star);
    }
    g.traverse((m) => { m.raycast = () => {}; });
    return g;
  }

  /** Surbrillances : [{x, y, kind}] avec kind ∈ move | target | selected | retreat | ground | activated */
  setHighlights(list) {
    const colors = {
      move: '#3aa0ff', target: '#ff4040', selected: '#ffd84a', retreat: '#ff9a2e', ground: '#4be37a', activated: '#ffffff',
    };
    while (this.highlightGroup.children.length) this.highlightGroup.remove(this.highlightGroup.children[0]);
    this._hlGeo ??= new THREE.CylinderGeometry(0.92, 0.92, 0.03, 6);
    this._hlMats ??= {};
    for (const h of list) {
      const m = (this._hlMats[h.kind] ??= new THREE.MeshBasicMaterial({
        color: colors[h.kind], transparent: true, opacity: h.kind === 'activated' ? 0.28 : 0.5, depthWrite: false,
      }));
      const mesh = new THREE.Mesh(this._hlGeo, m);
      const p = hexWorld(h.x, h.y);
      mesh.position.set(p.x, groundY(this.game.cell(h.x, h.y).terrain) + 0.03, p.z);
      mesh.raycast = () => {};
      this.highlightGroup.add(mesh);
    }
  }
}
