// Effets visuels de combat : traçantes, obus, explosions, fumée, poussière, traces au sol.
// Tout est préparé à l'avance et recyclé (réserve d'objets) : aucune création de géométrie
// pendant la partie. Le mode « Économe » (quality 'low') utilise moins de particules et pas de
// lumière ponctuelle.

import * as THREE from 'three';
import { sfx } from '../audio/sound.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const rand = (a, b) => a + Math.random() * (b - a);

/** Texture ronde et douce (dégradé radial) dessinée une seule fois. */
function softTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Fx {
  constructor(scene, quality = 'high') {
    this.scene = scene;
    this.hi = quality === 'high';
    this.k = this.hi ? 1 : 0.55;          // densité des particules
    this.time = 0;
    this.shake = 0;                      // secousse de caméra (lue par la vue)
    this.queue = [];                     // actions différées { at, fn }
    this.parts = [];                     // particules vivantes
    this.free = [];                      // sprites disponibles
    this.max = this.hi ? 260 : 120;
    this.count = 0;
    this.tex = softTexture();
    this.group = new THREE.Group();
    scene.add(this.group);

    // traçantes et obus : petites barres lumineuses
    this.streakGeo = new THREE.BoxGeometry(0.035, 0.035, 0.42);
    this.shellGeo = new THREE.SphereGeometry(0.06, 6, 4);
    this.streaks = [];
    // éclats : petits cubes sombres
    this.debrisGeo = new THREE.BoxGeometry(0.06, 0.06, 0.06);
    this.debrisMat = new THREE.MeshLambertMaterial({ color: '#3b3328' });
    this.debris = [];
    // traces noires au sol (cratères)
    this.scorchGeo = new THREE.CircleGeometry(0.55, 16);
    this.scorchGeo.rotateX(-Math.PI / 2);
    this.scorches = [];
    // colonnes de fumée (unité détruite)
    this.columns = [];
    // éclair de lumière (mode Élevé)
    if (this.hi) {
      this.light = new THREE.PointLight('#ffb15a', 0, 7, 2);
      scene.add(this.light);
    }
  }

  // ------------------------------------------------------------------ particules
  _sprite() {
    let s = this.free.pop();
    if (!s) {
      if (this.count >= this.max) return null;
      s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, transparent: true, depthWrite: false }));
      s.raycast = () => {};
      this.count++;
      this.group.add(s);
    }
    s.visible = true;
    return s;
  }

  /**
   * Une particule : pos, vitesse, couleur, taille de départ → d'arrivée, durée, opacité,
   * additive (feu, éclair) ou normale (fumée, poussière), gravité, freinage.
   */
  _part(pos, { vel = V(), color = '#ffffff', s0 = 0.3, s1 = 0.6, life = 1, op = 0.9, add = false, grav = 0, drag = 0, delay = 0 }) {
    const s = this._sprite();
    if (!s) return;
    s.position.copy(pos);
    s.material.color.set(color);
    s.material.blending = add ? THREE.AdditiveBlending : THREE.NormalBlending;
    s.material.opacity = 0;
    s.scale.setScalar(s0);
    this.parts.push({ s, vel: vel.clone(), t: -delay, life, s0, s1, op, grav, drag });
  }

  _flash(pos, power = 1) {
    if (!this.light) return;
    this.light.position.copy(pos).add(V(0, 0.6, 0));
    this.light.intensity = Math.max(this.light.intensity, 14 * power);
  }

  _later(delay, fn) { this.queue.push({ at: this.time + delay, fn }); }

  // ------------------------------------------------------------------ effets publics
  /** Éclair de départ du coup. */
  muzzle(pos, dir, type) {
    const big = type !== 'infantry';
    const p = pos.clone().addScaledVector(dir, big ? 0.45 : 0.25).add(V(0, big ? 0.28 : 0.25, 0));
    this._part(p, { color: '#ffe9a8', s0: big ? 0.5 : 0.28, s1: big ? 0.9 : 0.45, life: 0.12, op: 1, add: true });
    this._part(p, { color: '#ff9a3c', s0: big ? 0.35 : 0.2, s1: big ? 0.7 : 0.3, life: 0.18, op: 0.9, add: true });
    const n = Math.round((big ? 4 : 2) * this.k) || 1;
    for (let i = 0; i < n; i++) {
      this._part(p, { vel: dir.clone().multiplyScalar(rand(0.3, 0.8)).add(V(rand(-0.1, 0.1), rand(0.2, 0.4), rand(-0.1, 0.1))),
        color: '#d8d4c8', s0: 0.2, s1: big ? 0.9 : 0.55, life: rand(0.8, 1.4), op: 0.45, drag: 1.5, delay: 0.05 });
    }
    if (big) this._flash(p, 0.5);
  }

  /**
   * Un tir complet : départ, projectile, arrivée. Renvoie la durée avant l'impact (s).
   * type : 'infantry' (rafales de traçantes), 'armor' (obus tendu), 'artillery' (obus en cloche).
   */
  shot(from, to, type, hits) {
    const dir = to.clone().sub(from).setY(0).normalize();
    this.muzzle(from, dir, type);
    sfx.play({ armor: 'cannon', artillery: 'howitzer' }[type] ?? 'rifle');
    const start = from.clone().add(V(0, 0.3, 0)).addScaledVector(dir, 0.3);
    const end = to.clone().add(V(0, 0.25, 0));
    let travel;
    if (type === 'artillery') {
      travel = 0.55 + from.distanceTo(to) * 0.05;
      this._projectile(start, end, travel, 1.2 + from.distanceTo(to) * 0.25, 'shell');
    } else if (type === 'armor') {
      travel = 0.12 + from.distanceTo(to) * 0.03;
      this._projectile(start, end, travel, 0.15, 'shell');
    } else {
      travel = 0.1 + from.distanceTo(to) * 0.025;
      const n = this.hi ? 4 : 3;
      for (let i = 0; i < n; i++) {
        const jitter = V(rand(-0.25, 0.25), rand(-0.05, 0.1), rand(-0.25, 0.25));
        this._later(i * 0.07, () => this._projectile(start, end.clone().add(jitter), travel, 0, 'tracer'));
      }
      travel += (n - 1) * 0.07;
    }
    this._later(travel, () => this.impact(to, hits, type));
    return travel;
  }

  /** Attaque aérienne (bombes qui tombent en biais) ou tir de barrage (obus venus de loin). */
  strike(to, kind, hits, homeDir = 1) {
    const n = kind === 'airstrike' ? 3 : 2;
    let last = 0;
    if (kind === 'airstrike') sfx.play('plane', { gap: 1 }); // un seul passage pour toutes les cibles
    sfx.play('shell', { gap: 0.2 });
    for (let i = 0; i < n; i++) {
      const d = i * 0.22;
      const target = to.clone().add(V(rand(-0.35, 0.35), 0, rand(-0.35, 0.35)));
      const from = kind === 'airstrike'
        ? target.clone().add(V(-4, 9, 2))
        : target.clone().add(V(rand(-2, 2), 7, 10 * homeDir));
      const travel = kind === 'airstrike' ? 0.6 : 0.75;
      this._later(d, () => this._projectile(from, target.clone().add(V(0, 0.2, 0)), travel, 0, 'shell'));
      this._later(d + travel, () => this.impact(target, i === 0 ? hits : (hits > 0 ? 1 : 0), 'artillery'));
      last = d + travel;
    }
    return last;
  }

  _projectile(a, b, dur, arc, kind) {
    let m = this.streaks.find((x) => !x.m.visible);
    if (!m) {
      const mat = new THREE.MeshBasicMaterial({ color: '#ffd77a', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
      m = { m: new THREE.Mesh(this.streakGeo, mat) };
      m.m.raycast = () => {};
      this.group.add(m.m);
      this.streaks.push(m);
    }
    m.m.geometry = kind === 'tracer' ? this.streakGeo : this.shellGeo;
    m.m.material.color.set(kind === 'tracer' ? '#ffe27a' : '#ffb347');
    m.m.scale.setScalar(kind === 'tracer' ? 1 : 1.2);
    m.m.visible = true;
    Object.assign(m, { a: a.clone(), b: b.clone(), dur, arc, t: 0, trail: kind === 'shell' ? 0 : -1 });
    m.m.position.copy(a);
  }

  /** Arrivée d'un coup : explosion si touché, gerbes de terre à côté si manqué. */
  impact(pos, hits, type = 'infantry') {
    const ground = pos.clone().add(V(0, 0.15, 0));
    sfx.play(hits > 0 ? 'hit' : 'miss', { vol: type === 'infantry' ? 0.7 : 1, gap: 0.05 });
    if (hits > 0) {
      const big = type !== 'infantry';
      const power = Math.min(1.6, 0.7 + hits * 0.3 + (big ? 0.3 : 0));
      this._explosion(ground, power);
      this.shake = Math.max(this.shake, 0.08 * power);
    } else {
      for (let i = 0; i < 2; i++) {
        const p = ground.clone().add(V(rand(-0.7, 0.7), 0, rand(-0.7, 0.7)));
        this._dirt(p, 0.7);
      }
    }
  }

  _explosion(p, power = 1) {
    this._flash(p, power);
    this._part(p, { color: '#fff1c4', s0: 0.4 * power, s1: 1.3 * power, life: 0.16, op: 1, add: true });
    const nf = Math.round(6 * this.k * power) + 1;
    for (let i = 0; i < nf; i++) {
      const v = V(rand(-1, 1), rand(0.6, 1.6), rand(-1, 1)).multiplyScalar(0.9 * power);
      this._part(p, { vel: v, color: i % 2 ? '#ff8a2a' : '#ffc04a', s0: 0.3 * power, s1: 0.7 * power, life: rand(0.25, 0.45), op: 0.95, add: true, drag: 3 });
    }
    const ns = Math.round(7 * this.k * power) + 1;
    for (let i = 0; i < ns; i++) {
      const v = V(rand(-0.4, 0.4), rand(0.5, 1.1), rand(-0.4, 0.4)).multiplyScalar(power);
      const grey = ['#4a4744', '#5d5953', '#6e6a62'][i % 3];
      this._part(p, { vel: v, color: grey, s0: 0.35 * power, s1: rand(1.2, 1.8) * power, life: rand(1.4, 2.4), op: 0.6, drag: 1.2, delay: 0.08 });
    }
    this._dirt(p, power);
    const nd = Math.round(6 * this.k * power);
    for (let i = 0; i < nd; i++) this._chunk(p, power);
  }

  _dirt(p, power) {
    const n = Math.round(4 * this.k) + 1;
    for (let i = 0; i < n; i++) {
      const v = V(rand(-0.5, 0.5), rand(1.2, 2.2), rand(-0.5, 0.5)).multiplyScalar(power);
      this._part(p, { vel: v, color: '#7a6646', s0: 0.18, s1: 0.5 * power, life: rand(0.6, 0.9), op: 0.75, grav: 5, drag: 0.5 });
    }
  }

  _chunk(p, power) {
    let d = this.debris.find((x) => !x.m.visible);
    if (!d) {
      if (this.debris.length >= (this.hi ? 40 : 16)) return;
      d = { m: new THREE.Mesh(this.debrisGeo, this.debrisMat) };
      d.m.raycast = () => {};
      d.m.castShadow = this.hi;
      this.group.add(d.m);
      this.debris.push(d);
    }
    d.m.visible = true;
    d.m.position.copy(p);
    d.m.scale.setScalar(rand(0.6, 1.5));
    Object.assign(d, { vel: V(rand(-1.6, 1.6), rand(2, 3.6), rand(-1.6, 1.6)).multiplyScalar(power), spin: V(rand(-9, 9), rand(-9, 9), rand(-9, 9)), floor: p.y - 0.12, t: 0 });
  }

  /** Unité éliminée : grosse explosion, cratère, colonne de fumée qui dure quelques secondes. */
  destroyed(pos, type = 'infantry', delay = 0) {
    this._later(delay, () => {
      const p = pos.clone().add(V(0, 0.2, 0));
      this._explosion(p, type === 'infantry' ? 1.2 : 1.7);
      this.shake = Math.max(this.shake, 0.18);
      this._scorch(pos);
      sfx.play('boom', { vol: type === 'infantry' ? 0.75 : 1 });
      sfx.play('medal', { delay: 0.7, gap: 0.5 });
      this.columns.push({ p, until: this.time + (type === 'infantry' ? 4 : 8), acc: 0, fire: type !== 'infantry' });
    });
  }

  _scorch(pos) {
    let s = this.scorches.find((x) => !x.m.visible);
    if (!s) {
      if (this.scorches.length >= 12) s = this.scorches.reduce((a, b) => (a.t > b.t ? a : b));
      else {
        s = { m: new THREE.Mesh(this.scorchGeo, new THREE.MeshBasicMaterial({ color: '#1d1a16', transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })) };
        s.m.raycast = () => {};
        this.group.add(s.m);
        this.scorches.push(s);
      }
    }
    s.m.visible = true;
    s.m.position.copy(pos).add(V(0, 0.03, 0));
    s.m.rotation.y = rand(0, 6.28);
    s.m.scale.setScalar(rand(0.8, 1.1));
    s.t = 0;
  }

  /** Poussière soulevée par un véhicule qui roule. */
  dust(pos) {
    this._part(pos.clone().add(V(rand(-0.25, 0.25), 0.08, rand(-0.25, 0.25))),
      { vel: V(rand(-0.1, 0.1), rand(0.15, 0.35), rand(-0.1, 0.1)), color: '#b8a37c', s0: 0.2, s1: 0.75, life: rand(0.8, 1.3), op: 0.4, drag: 1 });
  }

  // ------------------------------------------------------------------ animation
  update(dt) {
    this.time += dt;
    if (this.queue.length) {
      const due = this.queue.filter((q) => q.at <= this.time);
      if (due.length) { this.queue = this.queue.filter((q) => q.at > this.time); for (const q of due) q.fn(); }
    }
    // particules
    const alive = [];
    for (const p of this.parts) {
      p.t += dt;
      if (p.t < 0) { alive.push(p); continue; }
      const k = p.t / p.life;
      if (k >= 1) { p.s.visible = false; this.free.push(p.s); continue; }
      if (p.drag) p.vel.multiplyScalar(Math.max(0, 1 - p.drag * dt));
      p.vel.y -= p.grav * dt;
      p.s.position.addScaledVector(p.vel, dt);
      p.s.scale.setScalar(p.s0 + (p.s1 - p.s0) * Math.sqrt(k));
      // apparition rapide puis effacement
      p.s.material.opacity = p.op * Math.min(1, k * 8) * (1 - k);
      alive.push(p);
    }
    this.parts = alive;
    // projectiles
    for (const m of this.streaks) {
      if (!m.m.visible) continue;
      m.t += dt;
      const k = Math.min(1, m.t / m.dur);
      const pos = m.a.clone().lerp(m.b, k);
      pos.y += Math.sin(k * Math.PI) * m.arc;
      m.m.lookAt(pos);
      m.m.position.copy(pos);
      if (m.trail >= 0 && (m.trail += dt) > 0.035) {
        m.trail = 0;
        this._part(pos, { color: '#cfc9bb', s0: 0.08, s1: 0.3, life: 0.5, op: 0.35 });
      }
      if (k >= 1) m.m.visible = false;
    }
    // éclats
    for (const d of this.debris) {
      if (!d.m.visible) continue;
      d.t += dt;
      d.vel.y -= 9 * dt;
      d.m.position.addScaledVector(d.vel, dt);
      d.m.rotation.x += d.spin.x * dt; d.m.rotation.y += d.spin.y * dt; d.m.rotation.z += d.spin.z * dt;
      if (d.m.position.y < d.floor) { d.m.position.y = d.floor; d.vel.set(d.vel.x * 0.3, Math.abs(d.vel.y) * 0.25, d.vel.z * 0.3); d.spin.multiplyScalar(0.4); }
      if (d.t > 1.6) d.m.scale.multiplyScalar(Math.max(0, 1 - dt * 4));
      if (d.t > 2.4) d.m.visible = false;
    }
    // cratères : restent 25 s puis s'effacent
    for (const s of this.scorches) {
      if (!s.m.visible) continue;
      s.t += dt;
      s.m.material.opacity = 0.55 * Math.min(1, (28 - s.t) / 3);
      if (s.t > 28) s.m.visible = false;
    }
    // colonnes de fumée
    this.columns = this.columns.filter((c) => {
      if (this.time > c.until) return false;
      c.acc += dt;
      const every = this.hi ? 0.12 : 0.22;
      while (c.acc > every) {
        c.acc -= every;
        this._part(c.p.clone().add(V(rand(-0.15, 0.15), 0.1, rand(-0.15, 0.15))),
          { vel: V(rand(-0.05, 0.12), rand(0.5, 0.8), rand(-0.05, 0.05)), color: c.fire ? '#2f2c29' : '#57534d', s0: 0.25, s1: 1.4, life: 2.6, op: 0.5, drag: 0.2 });
        if (c.fire && Math.random() < 0.5) this._part(c.p.clone().add(V(rand(-0.1, 0.1), 0.05, rand(-0.1, 0.1))), { vel: V(0, rand(0.3, 0.6), 0), color: '#ff7a24', s0: 0.2, s1: 0.35, life: 0.4, op: 0.9, add: true });
      }
      return true;
    });
    if (this.light) this.light.intensity = Math.max(0, this.light.intensity - dt * 60);
    this.shake = Math.max(0, this.shake - dt * 0.6);
  }
}
