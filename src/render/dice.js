// Dés de bataille en 3D : lancés au-dessus du plateau, ils roulent, rebondissent et s'arrêtent
// sur la face tirée par le moteur (le résultat est décidé AVANT, l'animation ne fait que le montrer).
// Ils ont leur propre petite scène, dessinée par-dessus le plateau dans un rectangle de l'écran
// (même moteur de rendu : pas de second contexte WebGL sur le téléphone).
// Un dé de Mémoire 44 : 2 faces soldat, 1 char, 1 grenade, 1 étoile, 1 drapeau.

import * as THREE from 'three';
import { sfx } from '../audio/sound.js';

// ordre des faces d'un cube Three.js : +x, -x, +y, -y, +z, -z
const LAYOUT = ['infantry', 'armor', 'infantry', 'grenade', 'star', 'flag'];
const NORMALS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map((n) => new THREE.Vector3(...n));
const ROLL = 1.0;     // durée du roulé (s)
const HOLD = 2.6;     // durée pendant laquelle les dés restent visibles

/** Face dessinée sur un canevas : fond ivoire, coins arrondis, symbole. */
function faceTexture(kind) {
  const S = 128, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#f3ecd9';
  g.fillRect(0, 0, S, S);
  g.strokeStyle = '#c9bfa6'; g.lineWidth = 6;
  g.strokeRect(3, 3, S - 6, S - 6);
  g.save();
  g.translate(S / 2, S / 2);
  const ink = '#2b2a26';
  g.fillStyle = ink; g.strokeStyle = ink; g.lineJoin = 'round'; g.lineCap = 'round';
  if (kind === 'infantry') { // casque de soldat
    g.beginPath(); g.arc(0, 8, 34, Math.PI, 0); g.closePath(); g.fill();
    g.fillRect(-46, 6, 92, 10);
    g.fillStyle = '#5c6b3c'; g.beginPath(); g.arc(0, 8, 26, Math.PI, 0); g.closePath(); g.fill();
  } else if (kind === 'armor') { // char vu de profil
    g.fillRect(-44, 4, 88, 20);
    g.beginPath(); g.arc(-44, 14, 10, Math.PI / 2, 1.5 * Math.PI); g.arc(44, 14, 10, -Math.PI / 2, Math.PI / 2); g.fill();
    g.fillRect(-26, -16, 46, 20);
    g.fillRect(16, -10, 36, 7);
    g.fillStyle = '#f3ecd9';
    for (const x of [-32, -16, 0, 16, 32]) { g.beginPath(); g.arc(x, 14, 5, 0, 7); g.fill(); }
  } else if (kind === 'grenade') { // grenade à manche
    g.save(); g.rotate(-0.6);
    g.fillRect(-6, -6, 12, 52);
    g.beginPath(); g.ellipse(0, -22, 20, 24, 0, 0, 7); g.fill();
    g.restore();
  } else if (kind === 'star') {
    g.fillStyle = '#c0392b';
    g.beginPath();
    for (let i = 0; i < 10; i++) { const r = i % 2 ? 19 : 44, a = -Math.PI / 2 + (i * Math.PI) / 5; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    g.closePath(); g.fill();
  } else if (kind === 'flag') {
    g.lineWidth = 7; g.beginPath(); g.moveTo(-30, -44); g.lineTo(-30, 46); g.stroke();
    g.fillStyle = '#c0392b';
    g.beginPath(); g.moveTo(-27, -42); g.quadraticCurveTo(0, -52, 38, -36); g.lineTo(38, -6); g.quadraticCurveTo(0, -20, -27, -10); g.closePath(); g.fill();
  }
  g.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export class Dice3D {
  constructor(quality = 'high') {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, 2.4, 0.1, 60);
    this.camera.position.set(0, 9.5, 5.2);
    this.camera.lookAt(0, 0, 0.2);
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#6b6150', 1.3));
    const sun = new THREE.DirectionalLight('#fff4dd', 1.6);
    sun.position.set(-3, 8, 4);
    this.scene.add(sun);
    const M = quality === 'high' ? THREE.MeshStandardMaterial : THREE.MeshLambertMaterial;
    const tex = {};
    for (const k of new Set(LAYOUT)) tex[k] = faceTexture(k);
    this.mats = LAYOUT.map((k) => new M({ map: tex[k], ...(quality === 'high' ? { roughness: 0.45 } : {}) }));
    this.geo = new THREE.BoxGeometry(1, 1, 1);
    // ombre portée : disque sombre et flou sous chaque dé
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 4, 32, 32, 32);
    gr.addColorStop(0, 'rgba(0,0,0,.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    this.shadowMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false });
    this.shadowGeo = new THREE.PlaneGeometry(1.6, 1.6).rotateX(-Math.PI / 2);
    this.dice = [];
    this.t = 0;
    this.active = false;
  }

  /** Lance les dés : faces = ['infantry', 'flag', …] (résultat du moteur). */
  roll(faces) {
    for (const d of this.dice) { this.scene.remove(d.mesh, d.shadow); }
    this.dice = [];
    if (!faces?.length) { this.active = false; return; }
    const n = faces.length;
    const perRow = n > 5 ? Math.ceil(n / 2) : n;
    const gap = 1.45;
    faces.forEach((f, i) => {
      const row = Math.floor(i / perRow), col = i % perRow;
      const inRow = Math.min(perRow, n - row * perRow);
      const end = new THREE.Vector3((col - (inRow - 1) / 2) * gap + (Math.random() - 0.5) * 0.25, 0.5, (n > 5 ? (row - 0.5) * 1.4 : 0) + (Math.random() - 0.5) * 0.3);
      const start = new THREE.Vector3(end.x - 5 - Math.random() * 2, 3.2 + Math.random(), end.z + 2.5);
      // orientation finale : la face tirée vers le haut, tournée au hasard autour de la verticale
      const options = LAYOUT.map((k, j) => (k === f ? j : -1)).filter((j) => j >= 0);
      const face = options[Math.floor(Math.random() * options.length)];
      const up = new THREE.Quaternion().setFromUnitVectors(NORMALS[face], new THREE.Vector3(0, 1, 0));
      const final = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (Math.random() - 0.5) * 0.7).multiply(up);
      const axis = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      const mesh = new THREE.Mesh(this.geo, this.mats);
      const shadow = new THREE.Mesh(this.shadowGeo, this.shadowMat);
      shadow.position.set(end.x, 0.01, end.z);
      this.scene.add(mesh, shadow);
      this.dice.push({ mesh, shadow, start, end, final, axis, spins: 3 + Math.random() * 2, delay: i * 0.06 });
    });
    // un choc à chaque rebond (voir `bounce` dans update), de plus en plus faible
    for (const d of this.dice) [[0.2, 1], [0.6, 0.6], [0.97, 0.3]].forEach(([k, vol]) => sfx.play('die', { delay: d.delay + k * ROLL + Math.random() * 0.03, vol }));
    this.t = 0;
    this.active = true;
  }

  update(dt) {
    if (!this.active) return;
    this.t += dt;
    const q = new THREE.Quaternion();
    for (const d of this.dice) {
      const t = Math.max(0, this.t - d.delay);
      const k = Math.min(1, t / ROLL);
      // trajectoire : glisse vers l'arrivée, hauteur = rebonds de plus en plus petits
      const e = 1 - Math.pow(1 - k, 3);
      d.mesh.position.lerpVectors(d.start, d.end, e);
      const bounce = Math.abs(Math.cos(k * Math.PI * 2.5)) * Math.pow(1 - k, 1.6);
      d.mesh.position.y = d.end.y + bounce * (d.start.y - d.end.y);
      // rotation : tourne sur lui-même et ralentit jusqu'à la face tirée
      q.setFromAxisAngle(d.axis, (1 - e) * d.spins * Math.PI * 2);
      d.mesh.quaternion.copy(d.final).premultiply(q);
      // disparition
      const out = Math.max(0, this.t - ROLL - HOLD) / 0.35;
      const s = Math.max(0.001, 1 - out);
      d.mesh.scale.setScalar(s);
      d.shadow.material.opacity = Math.min(1, 1.2 - d.mesh.position.y * 0.25) * s;
    }
    if (this.t > ROLL + HOLD + 0.4) { this.roll([]); }
  }

  /** Dessine les dés par-dessus l'image du plateau, dans une bande au-dessus du centre de l'écran. */
  render(renderer, width, height) {
    if (!this.active) return;
    // bande de 20 % à 42 % depuis le haut (sous le journal, au-dessus du résultat écrit)
    const w = Math.min(width, 620), h = Math.round(Math.min(height * 0.22, w / 2.2));
    const x = Math.round((width - w) / 2), y = Math.round(height * 0.58); // origine en bas à gauche
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const n = this.dice.length;
    // recule la caméra quand il y a beaucoup de dés
    const far = n > 5 ? 0.95 : n > 3 ? 0.78 : 0.64;
    this.camera.position.set(0, 9.5 * far, 5.2 * far);
    this.camera.lookAt(0, 0, 0.2);
    renderer.autoClear = false;
    renderer.setViewport(x, y, w, h);
    renderer.setScissor(x, y, w, h);
    renderer.setScissorTest(true);
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, width, height);
    renderer.autoClear = true;
  }

  get rollTime() { return ROLL; }
}
