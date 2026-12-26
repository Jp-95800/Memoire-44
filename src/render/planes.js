// Avions (New Flight Plan) : trois silhouettes par armée, faites de formes simples, sur une tige transparente comme les
// figurines de la boîte. Le nez regarde vers +x. Cocardes simplifiées ; croix droite pour l'Allemagne.

import * as THREE from 'three';

export const FLY_Y = 1.75;
export const PLANE_NAMES = {
  de: ['Bf 109', 'Ju 87 Stuka', 'He 111'], gb: ['Spitfire', 'Typhoon', 'Lancaster'], us: ['P-51 Mustang', 'P-47 Thunderbolt', 'B-17'],
  usp: ['F4U Corsair', 'P-47 Thunderbolt', 'B-17'], jp: ['A6M Zero', 'D3A Val', 'G4M Betty'], ru: ['Yak-9', 'Il-2 Sturmovik', 'Il-4'],
};
const LOOK = {
  de: { top: '#5f6b73', dark: '#444d55', nose: '#e0b52c', mark: 'cross' }, gb: { top: '#7a6f4a', dark: '#4e5a3a', nose: '#b9b9ad', mark: 'gb' },
  us: { top: '#a9b0b2', dark: '#5d6a45', nose: '#b8372e', mark: 'us' }, usp: { top: '#3f618a', dark: '#2c4666', nose: '#dfe4e6', mark: 'us' },
  jp: { top: '#c3c7b0', dark: '#5d6f45', nose: '#33363a', mark: 'jp' }, ru: { top: '#5f7a48', dark: '#465b36', nose: '#b8372e', mark: 'ru' },
};
const TYPES = ['fighter', 'fb', 'bomber'];

/** Armée de l'avion d'un camp : les livrets n'ont que cinq armées ; les autres prennent les avions de leur allié. */
export function planeNation(scenario, side) {
  const n = scenario.units.find((u) => u.side === side)?.nation;
  if (side === 'axis') return n === 'jp' ? 'jp' : 'de';
  if (n === 'ru' || n === 'gb') return n;
  if (n === 'fr' || n === 'gr') return 'gb';
  return scenario.front === 'pacifique' ? 'usp' : 'us';
}
export const planeName = (scenario, side, type) => PLANE_NAMES[planeNation(scenario, side)][TYPES.indexOf(type)];

const mats = new Map();
const mat = (c, hi) => { const k = c + hi; if (!mats.has(k)) mats.set(k, hi ? new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 }) : new THREE.MeshLambertMaterial({ color: c })); return mats.get(k); };

function star(r) {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + (i * Math.PI) / 5, q = i % 2 ? r * 0.42 : r; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * q, Math.sin(a) * q); }
  return new THREE.ShapeGeometry(s);
}

export function makePlane(type, nation, quality) {
  const hi = quality === 'high', L = LOOK[nation], root = new THREE.Group(), body = new THREE.Group();
  const add = (geo, col, x, y, z, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat(col, hi)); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = hi; body.add(m); return m; };
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d), seg = hi ? 14 : 8, Q = Math.PI / 2;
  const tube = (a, b, l) => new THREE.CylinderGeometry(a, b, l, seg);
  /** Aile en trapèze, des deux côtés : corde à l'emplanture, corde au bout, demi-envergure, relevé du bout. */
  const wing = (x, y, c0, c1, half, rise, th, col) => {
    for (const k of [-1, 1]) {
      const g = new THREE.BufferGeometry(), P = [];
      const pts = (h) => [[c0 / 2, h, 0], [-c0 / 2, h, 0], [-c1 / 2 - 0.02, rise + h * 0.5, half * k], [c1 / 2 - 0.02, rise + h * 0.5, half * k]];
      const T = pts(th / 2), B = pts(-th / 2), f = (...v) => { for (const i of k > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) P.push(...v[i]); };
      f(T[1], T[0], T[3], T[2]); f(B[0], B[1], B[2], B[3]);
      for (let i = 0; i < 4; i++) f(T[i], T[(i + 1) % 4], B[(i + 1) % 4], B[i]);
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.computeVertexNormals();
      add(g, col, x, y, 0);
    }
  };
  const mark = (x, y, z, r) => {
    const flat = (geo, col, dy) => add(geo, col, x, y + dy, z, -Q);
    const disc = (q) => new THREE.CircleGeometry(q, hi ? 20 : 12);
    if (L.mark === 'cross') { flat(new THREE.PlaneGeometry(r * 2, r * 0.8), '#f2f2f2', 0.002); flat(new THREE.PlaneGeometry(r * 0.8, r * 2), '#f2f2f2', 0.003); flat(new THREE.PlaneGeometry(r * 2, r * 0.42), '#17181a', 0.006); flat(new THREE.PlaneGeometry(r * 0.42, r * 2), '#17181a', 0.007); }
    else if (L.mark === 'gb') { flat(disc(r), '#24406e', 0.002); flat(disc(r * 0.66), '#f2f2f2', 0.005); flat(disc(r * 0.34), '#b3282d', 0.008); }
    else if (L.mark === 'us') { flat(disc(r), '#24406e', 0.002); flat(star(r * 0.95), '#f6f6f6', 0.005); }
    else if (L.mark === 'jp') flat(disc(r * 0.9), '#b3282d', 0.004);
    else { flat(star(r * 1.25), '#f2f2f2', 0.002); flat(star(r), '#c3262b', 0.005); }
  };
  const props = [];
  const prop = (x, y, z, r) => props.push([x, y, z, r]);

  if (type === 'bomber') {
    const four = ['gb', 'us', 'usp'].includes(nation);
    add(tube(0.13, 0.12, 0.95), L.top, 0.12, 0, 0, 0, 0, Q); add(tube(0.12, 0.05, 0.62), L.top, -0.66, 0.015, 0, 0, 0, -Q);
    add(new THREE.SphereGeometry(0.128, seg, hi ? 10 : 6), nation === 'de' ? '#bcd4de' : L.dark, 0.6, 0, 0).scale.set(1.3, 1, 1);
    add(new THREE.SphereGeometry(0.075, seg, 6), '#bcd4de', 0.3, 0.12, 0).scale.set(1.5, 0.8, 1); add(new THREE.SphereGeometry(0.06, seg, 6), '#bcd4de', -0.15, 0.12, 0);
    wing(0.12, -0.03, 0.46, 0.18, 1.12, 0.07, 0.05, L.top); wing(-0.84, 0.05, 0.26, 0.14, 0.42, 0, 0.03, L.top);
    if (nation === 'gb') for (const z of [-0.4, 0.4]) add(box(0.22, 0.24, 0.025), L.dark, -0.88, 0.12, z); else add(box(0.26, 0.3, 0.03), L.dark, -0.86, 0.17, 0, 0, 0, 0.2);
    for (const z of four ? [-0.7, -0.36, 0.36, 0.7] : [-0.4, 0.4]) { const w = four ? 0.055 : 0.075; add(tube(w, w * 0.8, 0.36), L.dark, 0.36, 0, z, 0, 0, Q); prop(0.56, 0, z, four ? 0.15 : 0.2); }
    for (const z of [-0.88, 0.88]) mark(0.1, 0.055, z, 0.1);
  } else {
    const fb = type === 'fb', k = fb ? 1.1 : 0.95, fat = fb && ['us', 'usp', 'ru', 'jp'].includes(nation) || nation === 'usp' || nation === 'jp' ? 0.115 : 0.09;
    add(tube(fat, fat * 0.95, 0.5 * k), L.top, 0.2 * k, 0, 0, 0, 0, Q); add(tube(fat * 0.95, 0.03, 0.62 * k), L.top, -0.36 * k, 0.01, 0, 0, 0, -Q);
    add(tube(fat * 0.95, fat * 1.02, 0.1), L.nose, 0.49 * k, 0, 0, 0, 0, Q); add(new THREE.ConeGeometry(0.05, 0.1, seg), L.dark, 0.58 * k, 0, 0, 0, 0, -Q);
    add(new THREE.SphereGeometry(0.07, seg, 6), '#bcd4de', fb ? 0.02 : -0.02, fat, 0).scale.set(fb ? 2.2 : 1.6, 0.9, 0.8);
    if (nation === 'usp' && !fb || nation === 'de' && fb) { // ailes en W : Corsair, Stuka
      wing(0.1, -0.05, 0.36, 0.33, 0.26, -0.1, 0.045, L.dark);
      for (const s of [-1, 1]) { const g = add(box(0.3, 0.035, 0.5), L.top, 0.1, -0.09, 0.48 * s, -0.17 * s); g.scale.set(1, 1, 1); }
      for (const z of [-0.52, 0.52]) mark(0.1, -0.055, z, 0.09);
      if (nation === 'de') for (const z of [-0.26, 0.26]) { add(box(0.05, 0.16, 0.04), L.dark, 0.14, -0.21, z); add(tube(0.055, 0.055, 0.04), '#2b2b2b', 0.15, -0.3, z, Q); }
    } else {
      const round = nation === 'gb' && !fb;
      wing(0.08, -0.05, round ? 0.38 : 0.34, round ? 0.12 : 0.18, fb ? 0.78 : 0.68, 0.07, 0.045, L.top);
      for (const z of [-0.5, 0.5]) mark(0.07, 0.025, z, 0.09);
    }
    wing(-0.6 * k, 0.02, 0.18, 0.1, 0.27, 0, 0.025, L.top); add(box(0.18, 0.21, 0.025), L.dark, -0.61 * k, 0.12, 0, 0, 0, 0.2);
    if (fb) { add(tube(0.045, 0.045, 0.26), '#3a3d38', 0.12, -0.18, 0, 0, 0, Q); add(new THREE.SphereGeometry(0.045, 8, 6), '#3a3d38', 0.25, -0.18, 0); }
    prop(0.62 * k, 0, 0, 0.24);
  }
  if (!hi) mergeByColor(body); // téléphone : un seul maillage
  const spin = new THREE.MeshBasicMaterial({ color: '#dfe6ea', transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false });
  for (const [x, y, z, r] of props) { const m = new THREE.Mesh(new THREE.CircleGeometry(r, hi ? 20 : 10), spin); m.position.set(x, y, z); m.rotation.y = Q; body.add(m); }
  body.name = 'Body';
  // tige et socle : on voit tout de suite l'hexagone survolé
  const stand = new THREE.Group(), clear = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.45, depthWrite: false });
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, FLY_Y, 6), clear); rod.position.y = -FLY_Y / 2;
  const base = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.52, 24), clear); base.rotation.x = -Q; base.position.y = -FLY_Y + 0.12;
  stand.add(rod, base); stand.name = 'Stand';
  root.add(body, stand);
  body.scale.setScalar(1.08);
  return root;
}

let merged = null;
function mergeByColor(group) {
  group.updateMatrixWorld(true);
  const pos = [], nor = [], col = [], v = new THREE.Vector3(), N = new THREE.Matrix3();
  for (const o of [...group.children]) {
    const { position: p, normal: q } = o.geometry.attributes, idx = o.geometry.index, c = o.material.color;
    N.getNormalMatrix(o.matrix);
    for (let i = 0; i < (idx?.count ?? p.count); i++) {
      const j = idx ? idx.getX(i) : i;
      v.fromBufferAttribute(p, j).applyMatrix4(o.matrix).toArray(pos, pos.length);
      v.fromBufferAttribute(q, j).applyMatrix3(N).normalize().toArray(nor, nor.length);
      col.push(c.r, c.g, c.b);
    }
    o.geometry.dispose(); group.remove(o);
  }
  const geo = new THREE.BufferGeometry();
  for (const [n, a] of [['position', pos], ['normal', nor], ['color', col]]) geo.setAttribute(n, new THREE.Float32BufferAttribute(a, 3));
  merged ??= new THREE.MeshLambertMaterial({ vertexColors: true });
  group.add(new THREE.Mesh(geo, merged));
}

// ---------------------------------------------------------------- méthodes ajoutées à la vue
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const methods = {
  _initPlanes() {
    this.planeGroups = {};
    this.planeLayer = new THREE.Group();
    this.scene.add(this.planeLayer);
    this._leaving = [];
  },
  _planePos(p) { const w = this._world(p); return V(w.x, w.y + (p.landed ? 0.24 : FLY_Y), w.z); },
  _syncPlanes(instant) {
    for (const side of ['allies', 'axis']) {
      const p = this.game.air?.planes[side], waiting = p && this.game.air.act?.entering && side === this.game.turn;
      let g = this.planeGroups[side];
      if (g && (!p || g.userData.type !== p.type)) {
        delete this.planeGroups[side]; g.userData.gone = true;
        if (instant) this.planeLayer.remove(g); else { this._leaving.push(g); g.userData.t = 0; g.userData.how = 'leave'; }
        g = null;
      }
      if (!p) continue;
      if (!g) {
        g = this.planeGroups[side] = makePlane(p.type, planeNation(this.game.scenario, side), this.quality);
        Object.assign(g.userData, { type: p.type, side, way: [], yaw: this.game.homeEdge[side] === 'bottom' ? Math.PI / 2 : -Math.PI / 2 });
        g.position.copy(this._planePos(p)); g.rotation.y = g.userData.yaw;
        this.planeLayer.add(g);
      }
      g.visible = !waiting;
      g.userData.hex = { x: p.x, y: p.y };
      g.userData.landed = p.landed;
      const end = this._planePos(p);
      if (instant) { g.position.copy(end); g.userData.way = []; } else if (!waiting) g.userData.way = [end];
    }
  },
  /** Vol (événement 'airMove') : l'avion passe par chaque hexagone survolé ; un avion déployé arrive de son bord. */
  flyPlane(e) {
    const g = this.planeGroups[e.side] ?? this._leaving.at(-1);
    if (!g) return;
    if (e.entering) { const a = this._planePos(e.path[0]); g.position.set(a.x, a.y + 2, a.z + (this.game.homeEdge[e.side] === 'bottom' ? 14 : -14)); g.visible = true; }
    const pts = e.path.map((h) => this._planePos({ ...h, landed: false }));
    if (g.userData.landed && !g.userData.gone) pts.push(this._planePos({ ...e.path.at(-1), landed: true }));
    g.userData.way = pts;
  },
  /** Avion abattu (il tombe en fumée) ou replié (il s'éloigne). */
  planeGone(e) {
    const g = this._leaving.at(-1);
    if (!g) return;
    g.userData.how = e.reason === 'down' ? 'fall' : 'leave';
    g.userData.at = this._world(e);
  },
  /** Tir vers un avion, ou d'un avion vers le sol. */
  firePlane(e) {
    const to = this._planePos(e.to), from = e.duel && e.from ? this._planePos(e.from) : e.from ? this._world(e.from) : null;
    if (!from) return;
    const d = this.fx.shot(from, to, 'infantry', 0);
    this._impactAt = Math.max(this._impactAt, this.fx.time + d);
  },
  airStrafe(e, to) {
    const g = this.planeGroups[e.side] ?? this._leaving.at(-1);
    if (e.air === 'bomb') return this.fx.strike(to, 'airstrike', e.hits);
    return this.fx.shot(g ? g.position.clone() : to.clone().add(V(-3, FLY_Y + 1, 0)), to, 'infantry', e.hits);
  },
  _animatePlanes(dt, t) {
    const turnTo = (g, dir) => {
      const want = Math.atan2(-dir.z, dir.x); let d = want - g.userData.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      g.userData.yaw += d * Math.min(1, dt * 6); g.rotation.y = g.userData.yaw; return d;
    };
    for (const g of Object.values(this.planeGroups)) {
      const u = g.userData, b = g.children[0], s = g.children[1];
      let bank = 0, step = dt * 7;
      while (u.way.length && step > 0) {
        const dir = u.way[0].clone().sub(g.position), n = dir.length();
        if (n > 0.3) bank = -turnTo(g, dir) * 0.8;
        if (n <= step) { g.position.copy(u.way.shift()); step -= n; } else { g.position.addScaledVector(dir, step / n); step = 0; }
      }
      const still = !u.way.length;
      b.rotation.x += (Math.max(-0.7, Math.min(0.7, bank)) - b.rotation.x) * Math.min(1, dt * 5);
      b.position.y = u.landed && still ? 0 : Math.sin(t * 1.7 + (u.side === 'axis' ? 2 : 0)) * 0.035;
      s.visible = !u.landed;
    }
    this._leaving = this._leaving.filter((g) => {
      const u = g.userData;
      if (u.way?.length) { const dir = u.way[0].clone().sub(g.position), n = dir.length(); if (n > 0.3) turnTo(g, dir); if (n < dt * 7) u.way.shift(); else g.position.addScaledVector(dir, (dt * 7) / n); return true; }
      if (this.fx.time < this._impactAt) return true;
      u.t += dt; g.children[1].visible = false;
      const f = V(Math.cos(u.yaw), 0, -Math.sin(u.yaw));
      if (u.how === 'fall') {
        g.position.addScaledVector(f, dt * 0.7); g.position.y -= dt * (0.6 + u.t * 4); g.children[0].rotation.x += dt * 5; g.children[0].rotation.z = -0.7;
        this.fx._part(g.position, { color: '#3a3733', s0: 0.2, s1: 0.8, life: 1.2, op: 0.6 });
        if (g.position.y > 0.1) return true;
        this.fx.destroyed(V(g.position.x, 0, g.position.z), 'armor');
      } else { g.position.addScaledVector(f, dt * (4 + u.t * 6)); g.position.y += dt * 2.5; if (u.t < 2) return true; }
      this.planeLayer.remove(g);
      return false;
    });
  },
};
export const installPlanes = (View) => { for (const [k, f] of Object.entries(methods)) Object.defineProperty(View.prototype, k, { value: f, writable: true, configurable: true }); };
