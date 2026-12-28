// Météo : effet VISUEL seulement (aucune règle du jeu n'est modifiée).
// « neige » (flocons qui tombent), « tempête » de neige (flocons denses poussés par le vent + voile blanc),
// « brouillard » (voile gris qui s'épaissit avec la distance).
// Les flocons sont animés entièrement sur la carte graphique (un seul appel de dessin) : coût négligeable,
// y compris en qualité « Économe ».

import * as THREE from 'three';
import { sfx } from '../audio/sound.js';

export const WEATHER_CHOICES = ['auto', 'none', 'snow', 'blizzard', 'fog'];

/** Réglage enregistré du joueur ('auto' par défaut). */
export function weatherPref() {
  try { return localStorage.getItem('m44weather') ?? 'auto'; } catch { return 'auto'; }
}

/** Météo à afficher : choix du joueur, sinon celle du scénario (`weather`), sinon neige sur les plateaux d'hiver. */
export function resolveWeather(pref, scenario) {
  if (pref && pref !== 'auto') return pref;
  if (scenario?.weather) return scenario.weather;
  return ['hiver', 'winter'].includes(scenario?.board) ? 'snow' : 'none';
}

// Zone couverte par les flocons (le plateau fait environ 21 × 13 unités)
const BOX = { x0: -4, x1: 25, z0: -4, z1: 17, h: 9 };

const SETTINGS = {
  //           flocons hi / lo, vitesse, taille, vent (x, z) par unité de chute, voile
  snow:     { hi: 1400, lo: 450, speed: 0.9, size: 1, wind: [0.08, 0.04], veil: null },
  blizzard: { hi: 3200, lo: 1100, speed: 3.2, size: 0.85, wind: [0.75, 0.2], veil: { color: '#dfe6ec', near: 0.55, far: 2.1 } },
  fog:      { hi: 0, lo: 0, speed: 0, size: 0, wind: [0, 0], veil: { color: '#c3ccd2', near: 0.3, far: 1.55 } },
};

const VERT = `
uniform float uTime; uniform float uSpeed; uniform float uH; uniform vec2 uWind; uniform float uSize;
attribute float aSeed;
void main() {
  vec3 p = position;
  float y = mod(p.y - uTime * uSpeed * (0.7 + 0.6 * aSeed), uH);
  float fallen = uH - y;
  p.y = y;
  p.x += sin(uTime * 1.3 + aSeed * 40.0) * 0.18 + uWind.x * fallen;
  p.z += cos(uTime * 1.1 + aSeed * 30.0) * 0.14 + uWind.y * fallen;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = uSize * (0.6 + 0.8 * aSeed) / -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = `
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float a = smoothstep(0.5, 0.15, length(c));
  if (a < 0.02) discard;
  gl_FragColor = vec4(1.0, 1.0, 1.0, a * 0.9);
}`;

export class Weather {
  /** `depth` : longueur du plateau (12 ; 33 pour le grand plateau) ; `width` : largeur (20,8 ; 43,3 pour Overlord). */
  constructor(scene, quality, pixelRatio, depth = 12, width = 20.8) {
    this.x1 = width + 4.2;
    this.z1 = depth + 5;
    this.scene = scene;
    this.quality = quality;
    this.pixelRatio = pixelRatio;
    this.background = scene.background?.clone();
    this.kind = 'none';
    this.points = null;
  }

  set(kind) {
    if (!SETTINGS[kind]) kind = 'none';
    this.kind = kind;
    sfx.setWind(kind === 'blizzard');
    if (this.points) { this.scene.remove(this.points); this.points.geometry.dispose(); this.points.material.dispose(); this.points = null; }
    this.scene.fog = null;
    if (this.background) this.scene.background = this.background.clone();
    if (kind === 'none') return;
    const s = SETTINGS[kind];
    const n = Math.round((this.quality === 'high' ? s.hi : s.lo) * (this.z1 - BOX.z0) / (BOX.z1 - BOX.z0) * (this.x1 - BOX.x0) / (BOX.x1 - BOX.x0));
    if (n) {
      const pos = new Float32Array(n * 3), seed = new Float32Array(n);
      // avec du vent, les flocons partent plus en amont pour couvrir tout le plateau
      const sx = s.wind[0] * BOX.h, sz = s.wind[1] * BOX.h;
      for (let i = 0; i < n; i++) {
        pos[i * 3] = BOX.x0 - sx + Math.random() * (this.x1 - BOX.x0);
        pos[i * 3 + 1] = Math.random() * BOX.h;
        pos[i * 3 + 2] = BOX.z0 - sz + Math.random() * (this.z1 - BOX.z0);
        seed[i] = Math.random();
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
      geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(10, 4, 7), 40); // pas de calcul inutile
      this.uniforms = {
        uTime: { value: 0 }, uSpeed: { value: s.speed }, uH: { value: BOX.h },
        uWind: { value: new THREE.Vector2(s.wind[0], s.wind[1]) },
        uSize: { value: 90 * s.size * this.pixelRatio },
      };
      const mat = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false });
      this.points = new THREE.Points(geo, mat);
      this.points.frustumCulled = false;
      this.points.renderOrder = 5;
      this.scene.add(this.points);
    }
    if (s.veil) {
      this.scene.fog = new THREE.Fog(s.veil.color, 10, 40);
      this.scene.background = new THREE.Color(s.veil.color);
    }
  }

  /** t : secondes ; camDist : distance caméra-plateau (le voile suit le zoom). */
  update(t, camDist) {
    if (this.uniforms) this.uniforms.uTime.value = t;
    const v = SETTINGS[this.kind]?.veil;
    if (v && this.scene.fog) { this.scene.fog.near = camDist * v.near; this.scene.fog.far = camDist * v.far; }
  }
}
