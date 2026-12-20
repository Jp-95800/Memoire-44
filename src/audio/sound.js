// Lecture des effets sonores (Web Audio). Un seul objet partagé : `sfx`.
// Les navigateurs interdisent le son avant que le joueur ait touché l'écran : les sons demandés
// avant sont simplement ignorés.

import { RATE, SOUNDS, synth } from './synth.js';

export const SOUND_CHOICES = ['off', 'low', 'normal', 'high'];
const MASTER = { off: 0, low: 0.3, normal: 0.65, high: 1 };
// volume propre à chaque son (tous sont calculés au même niveau maximal)
const LEVEL = {
  rifle: 0.55, cannon: 0.8, howitzer: 0.85, shell: 0.3, plane: 0.6, miss: 0.45, hit: 0.8, boom: 1,
  march: 0.35, engine: 0.4, wheels: 0.35, ice: 0.6, snip: 0.45, heal: 0.4, whistle: 0.35,
  medal: 0.4, victory: 0.55, defeat: 0.5, die: 0.4, card: 0.4, click: 0.18, wind: 0.22,
};
const MUSICAL = new Set(['medal', 'victory', 'defeat', 'heal', 'whistle']); // pas de variation de hauteur

/** Réglage enregistré du joueur ('normal' par défaut). */
export function soundPref() {
  try { const v = localStorage.getItem('m44sound'); return SOUND_CHOICES.includes(v) ? v : 'normal'; } catch { return 'normal'; }
}

class Sound {
  constructor() {
    this.pref = soundPref();
    this.ctx = null;
    this.buffers = new Map();
    this.last = new Map();
    this.windy = false;
    if (typeof window === 'undefined') return;
    const unlock = () => this._unlock();
    for (const ev of ['pointerdown', 'pointerup', 'click', 'keydown']) window.addEventListener(ev, unlock, { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => { // jeu en arrière-plan : silence
      if (document.hidden) this.ctx?.suspend(); else if (this.pref !== 'off') this.ctx?.resume().catch(() => {});
    });
    document.addEventListener('click', (e) => { if (e.target.closest?.('button')) this.play('click'); });
  }

  _unlock() {
    if (this.pref === 'off') return;
    if (!this.ctx) {
      const AC = window.AudioContext ?? window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = MASTER[this.pref];
      const limiter = this.ctx.createDynamicsCompressor(); // plusieurs explosions à la fois : pas de saturation
      this.master.connect(limiter).connect(this.ctx.destination);
      this._prepare([...SOUNDS]);
    }
    if (this.ctx.state !== 'running') this.ctx.resume().then(() => this._wind()).catch(() => {});
  }

  /** Calcule les sons un par un, entre deux images, pour ne pas bloquer le jeu. */
  _prepare(list) {
    const name = list.shift();
    if (!name) { this._wind(); return; }
    this._buffer(name);
    setTimeout(() => this._prepare(list), 30);
  }

  _buffer(name) {
    let b = this.buffers.get(name);
    if (!b) {
      const data = synth(name);
      b = this.ctx.createBuffer(1, data.length, RATE);
      b.copyToChannel(data, 0);
      this.buffers.set(name, b);
    }
    return b;
  }

  /** Joue un son. delay (s) ; gap (s) : ignore une répétition trop rapprochée du même son. */
  play(name, { delay = 0, vol = 1, gap = 0 } = {}) {
    if (this.pref === 'off' || this.ctx?.state !== 'running' || document.hidden) return;
    const now = this.ctx.currentTime;
    if (gap && now - (this.last.get(name) ?? -99) < gap) return;
    this.last.set(name, now);
    const src = this.ctx.createBufferSource(), g = this.ctx.createGain();
    src.buffer = this._buffer(name);
    if (!MUSICAL.has(name)) src.playbackRate.value = 0.93 + Math.random() * 0.14;
    g.gain.value = LEVEL[name] * vol;
    src.connect(g).connect(this.master);
    src.start(now + delay);
  }

  /** Réglage du volume : 'off' | 'low' | 'normal' | 'high'. */
  setPref(k) {
    this.pref = k;
    try { localStorage.setItem('m44sound', k); } catch { /* stockage indisponible */ }
    if (k === 'off') { this.ctx?.suspend(); return; }
    this._unlock();
    if (this.master) this.master.gain.value = MASTER[k];
  }

  /** Vent de la tempête de neige. */
  setWind(on) { this.windy = on; this._wind(); }
  _wind() {
    if (this.windy && !this._windSrc && this.ctx?.state === 'running') {
      const src = this._windSrc = this.ctx.createBufferSource(), g = this.ctx.createGain();
      src.buffer = this._buffer('wind');
      src.loop = true;
      g.gain.value = LEVEL.wind;
      src.connect(g).connect(this.master);
      src.start();
    } else if (!this.windy && this._windSrc) { this._windSrc.stop(); this._windSrc = null; }
  }
}

export const sfx = new Sound();
