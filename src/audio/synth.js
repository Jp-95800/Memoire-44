// Fabrique des effets sonores par calcul : aucun fichier audio, donc ni droits d'auteur, ni téléchargement,
// et tout fonctionne hors ligne. Ce fichier ne dépend pas du navigateur (testé par test/sound.test.js).
// Chaque recette renvoie un Float32Array mono ; `sound.js` les joue.

export const RATE = 22050;
const TAU = Math.PI * 2;

const buf = (dur) => new Float32Array(Math.round(dur * RATE));
const noise = () => Math.random() * 2 - 1;
const rand = (a, b) => a + Math.random() * (b - a);

/** Ajoute à `out` un signal f(t) commençant à `at` (s) et durant `dur` (s). */
function add(out, at, dur, f) {
  const i0 = Math.round(at * RATE), n = Math.min(Math.round(dur * RATE), out.length - i0);
  for (let i = 0; i < n; i++) out[i0 + i] += f(i / RATE);
}
/** Filtre à état variable : kind 'lp' | 'bp' | 'hp', fréquence fixe ou fonction du temps. */
function filter(kind, freq, q = 0.7) {
  let low = 0, band = 0;
  const fq = typeof freq === 'function' ? freq : () => freq;
  return (x, t) => {
    const f = 2 * Math.sin(Math.PI * Math.min(fq(t), RATE / 6.5) / RATE);
    low += f * band;
    const high = x - low - band / q;
    band += f * high;
    return kind === 'lp' ? low : kind === 'bp' ? band / q : high;
  };
}
/** Bruit filtré qui s'éteint : attaque `a`, décroissance exponentielle `d`. */
function burst(out, at, { dur, d, a = 0.001, kind = 'lp', freq, q, vol = 1 }) {
  const flt = filter(kind, freq, q);
  add(out, at, dur, (t) => vol * flt(noise(), t) * Math.min(1, t / a) * Math.exp(-t / d));
}
/** Son de hauteur glissante f0 → f1 (coup sourd, sifflement…). */
function sweep(out, at, { dur, f0, f1, d, a = 0.002, glide = dur, vol = 1 }) {
  let ph = 0;
  add(out, at, dur, (t) => {
    ph += (TAU * f0 * (f1 / f0) ** Math.min(1, t / glide)) / RATE;
    return vol * Math.sin(ph) * Math.min(1, t / a) * Math.exp(-t / d);
  });
}
/** Note de cuivre (harmoniques, petite attaque) pour les médailles et la fin de partie. */
function brass(out, at, freq, dur, vol = 0.3) {
  add(out, at, dur, (t) => {
    const env = Math.min(1, t / 0.03) * Math.min(1, (dur - t) / 0.12) * (0.75 + 0.25 * Math.exp(-t * 6));
    let s = 0;
    for (let h = 1; h <= 7; h++) s += Math.sin(TAU * freq * h * t) / h ** (1.15 + 0.5 * Math.min(1, t / dur));
    return vol * env * s;
  });
}
/** Coup de caisse claire. */
const snare = (out, at, vol = 0.4) => {
  burst(out, at, { dur: 0.12, d: 0.035, kind: 'bp', freq: 2200, q: 0.8, vol });
  sweep(out, at, { dur: 0.1, f0: 230, f1: 170, d: 0.03, vol: vol * 0.5 });
};

/** Explosion : claquement, souffle grave (avec du médium, pour les petits haut-parleurs), débris. */
function boom(out, at, { size = 1, vol = 1 }) {
  burst(out, at, { dur: 0.1, d: 0.02, kind: 'hp', freq: 900, vol: 0.5 * vol });
  burst(out, at, { dur: 1.2 * size, d: 0.22 * size, a: 0.004, freq: (t) => 450 + 2400 * Math.exp(-t * 6 / size), vol: 2.1 * vol });
  sweep(out, at, { dur: 0.7 * size, f0: 130, f1: 38, d: 0.2 * size, glide: 0.3 * size, vol: 0.5 * vol });
  for (let i = 0; i < 9 * size; i++) { // terre et éclats qui retombent
    burst(out, at + rand(0.25, 0.9) * size, { dur: 0.05, d: 0.01, kind: 'bp', freq: rand(900, 3200), q: 2, vol: rand(0.04, 0.13) * vol });
  }
}

const RECIPES = {
  // --- tirs
  rifle() { // rafale d'infanterie, calée sur les traçantes
    const o = buf(0.65);
    for (let i = 0; i < 4; i++) {
      const at = i * 0.07 + rand(0, 0.012);
      burst(o, at, { dur: 0.2, d: 0.012, kind: 'hp', freq: 700, vol: 0.45 });
      burst(o, at, { dur: 0.3, d: 0.045, freq: (t) => 700 + 2200 * Math.exp(-t * 30), vol: 1.3 });
    }
    return o;
  },
  cannon() { // canon de char : coup sec
    const o = buf(0.9);
    burst(o, 0, { dur: 0.12, d: 0.02, kind: 'hp', freq: 600, vol: 0.9 });
    burst(o, 0, { dur: 0.9, d: 0.14, freq: (t) => 600 + 2600 * Math.exp(-t * 12), vol: 2 });
    sweep(o, 0, { dur: 0.5, f0: 190, f1: 60, d: 0.1, glide: 0.2, vol: 0.5 });
    return o;
  },
  howitzer() { // artillerie : départ sourd puis obus qui file
    const o = buf(1.2);
    burst(o, 0, { dur: 1.1, d: 0.2, a: 0.004, freq: (t) => 450 + 1600 * Math.exp(-t * 8), vol: 2 });
    sweep(o, 0, { dur: 0.7, f0: 120, f1: 50, d: 0.18, glide: 0.3, vol: 0.5 });
    burst(o, 0.15, { dur: 1, d: 0.35, a: 0.15, kind: 'bp', freq: (t) => 1500 - 800 * t, q: 4, vol: 0.16 });
    return o;
  },
  shell() { // obus ou bombe qui tombe
    const o = buf(0.75);
    let ph = 0;
    add(o, 0, 0.75, (t) => { ph += (TAU * (1750 - 1150 * t / 0.75)) / RATE; return 0.5 * Math.sin(ph) * (t / 0.75) ** 1.3 * Math.min(1, (0.75 - t) / 0.03); });
    burst(o, 0, { dur: 0.74, d: 9, a: 0.6, kind: 'bp', freq: (t) => 2000 - 1400 * t, q: 2, vol: 0.2 });
    return o;
  },
  plane() { // avion qui pique et repasse
    const D = 1.9, o = buf(D), flt = filter('lp', 1500);
    let ph = 0;
    add(o, 0, D, (t) => {
      const doppler = 1.22 - 0.42 / (1 + Math.exp(-(t - 0.75) * 7));
      ph += (TAU * 92 * doppler) / RATE;
      let s = 0;
      for (let h = 1; h <= 9; h++) s += Math.sin(ph * h + h) / h ** 0.7;
      const env = Math.exp(-(((t - 0.75) / 0.5) ** 2)) * Math.min(1, t / 0.08) * Math.min(1, (D - t) / 0.2);
      return flt(0.3 * s + 0.35 * noise(), t) * env;
    });
    return o;
  },
  // --- arrivées
  miss() { // coup manqué : terre soulevée
    const o = buf(0.5);
    burst(o, 0, { dur: 0.4, d: 0.07, freq: (t) => 400 + 1100 * Math.exp(-t * 20), vol: 1 });
    for (let i = 0; i < 6; i++) burst(o, rand(0.08, 0.4), { dur: 0.04, d: 0.008, kind: 'bp', freq: rand(1000, 3000), q: 2, vol: rand(0.08, 0.2) });
    return o;
  },
  hit() { const o = buf(1.2); boom(o, 0, { size: 0.75 }); return o; },
  boom() { const o = buf(2.1); boom(o, 0, { size: 1.5 }); boom(o, 0.14, { size: 0.9, vol: 0.5 }); return o; },
  // --- mouvements
  march() { // pas de soldats
    const o = buf(0.95);
    for (let i = 0; i < 4; i++) for (let k = 0; k < 3; k++) {
      const at = 0.01 + i * 0.22 + rand(0, 0.035);
      burst(o, at, { dur: 0.1, d: 0.02, freq: rand(500, 900), vol: 0.55 });
      burst(o, at + 0.02, { dur: 0.08, d: 0.016, kind: 'bp', freq: rand(1800, 3000), q: 1, vol: 0.09 });
    }
    return o;
  },
  engine() { // moteur et chenilles
    const D = 1.25, o = buf(D), flt = filter('lp', 1700);
    let ph = 0;
    const env = (t) => Math.min(1, t / 0.12) * Math.min(1, (D - t) / 0.45);
    add(o, 0, D, (t) => {
      ph += (TAU * (44 + 16 * Math.sin(Math.PI * t / D))) / RATE;
      let s = 0;
      for (let h = 1; h <= 16; h++) s += Math.sin(ph * h + h * h) * Math.min(1, 0.25 + h / 8); // le médium domine : les téléphones rendent mal le grave
      return flt(0.12 * s + 0.3 * noise() * (0.5 + 0.5 * Math.sin(ph)), t) * env(t);
    });
    for (let at = 0.1; at < D - 0.3; at += 0.085) burst(o, at, { dur: 0.05, d: 0.01, kind: 'bp', freq: rand(1500, 2300), q: 3, vol: 0.16 * env(at) });
    return o;
  },
  wheels() { // canon que l'on pousse : roues et grincement
    const o = buf(0.9);
    burst(o, 0, { dur: 0.85, d: 0.5, a: 0.1, kind: 'bp', freq: (t) => 420 + 120 * Math.sin(t * 25), q: 1.2, vol: 0.6 });
    for (let i = 0; i < 6; i++) burst(o, 0.05 + i * 0.12, { dur: 0.06, d: 0.014, freq: 900, vol: 0.5 });
    return o;
  },
  // --- événements
  ice() { // glace qui craque
    const o = buf(0.8);
    for (let i = 0; i < 14; i++) burst(o, rand(0, 0.45) ** 1.3, { dur: 0.05, d: rand(0.004, 0.012), kind: 'bp', freq: rand(1800, 3300), q: 3, vol: rand(0.3, 0.9) });
    burst(o, 0.35, { dur: 0.4, d: 0.09, freq: 1200, vol: 0.5 });
    return o;
  },
  snip() { // barbelés coupés
    const o = buf(0.4);
    for (const at of [0, 0.17]) {
      burst(o, at, { dur: 0.05, d: 0.006, kind: 'hp', freq: 1800, vol: 0.6 });
      sweep(o, at, { dur: 0.2, f0: 2600, f1: 2500, d: 0.04, vol: 0.25 });
    }
    return o;
  },
  heal() { // figurines qui reviennent : deux notes claires
    const o = buf(0.8);
    [[0, 660], [0.14, 990]].forEach(([at, f]) => { sweep(o, at, { dur: 0.6, f0: f, f1: f, d: 0.16, a: 0.005, vol: 0.5 }); sweep(o, at, { dur: 0.3, f0: f * 2, f1: f * 2, d: 0.07, vol: 0.15 }); });
    return o;
  },
  whistle() { // coup de sifflet (embuscade)
    const o = buf(0.55);
    add(o, 0, 0.5, (t) => 0.5 * Math.sin(TAU * 2350 * t + 4 * Math.sin(TAU * 32 * t)) * Math.min(1, t / 0.02) * Math.min(1, (0.5 - t) / 0.06) + 0.05 * noise() * Math.min(1, (0.5 - t) / 0.06));
    return o;
  },
  medal() { const o = buf(0.95); brass(o, 0, 392, 0.16); brass(o, 0.16, 523.3, 0.16); brass(o, 0.32, 659.3, 0.6); return o; },
  victory() {
    const o = buf(3);
    const song = [[0, 392, 0.18], [0.2, 392, 0.18], [0.4, 523.3, 0.36], [0.8, 523.3, 0.18], [1, 659.3, 0.36], [1.4, 784, 1.5]];
    for (const [at, f, d] of song) { brass(o, at, f, d, 0.24); brass(o, at, f * 0.75, d, 0.12); snare(o, at, 0.3); }
    brass(o, 1.4, 523.3, 1.5, 0.15);
    for (let i = 0; i < 8; i++) snare(o, 1.4 + i * 0.07, 0.16);
    return o;
  },
  defeat() {
    const o = buf(2.8);
    for (const [at, f, d] of [[0, 392, 0.5], [0.55, 349.2, 0.5], [1.1, 311.1, 0.5], [1.65, 261.6, 1.1]]) { brass(o, at, f, d, 0.22); brass(o, at, f / 2, d, 0.14); }
    return o;
  },
  // --- table de jeu
  die() { // un dé qui tape sur la table
    const o = buf(0.14);
    burst(o, 0, { dur: 0.1, d: 0.006, kind: 'bp', freq: 2600, q: 1.5, vol: 0.9 });
    sweep(o, 0, { dur: 0.12, f0: 640, f1: 480, d: 0.02, vol: 0.6 });
    return o;
  },
  card() { // carte posée
    const o = buf(0.28);
    burst(o, 0, { dur: 0.16, d: 0.05, a: 0.05, kind: 'bp', freq: (t) => 1800 + 6000 * t, q: 0.8, vol: 0.6 });
    burst(o, 0.15, { dur: 0.1, d: 0.016, freq: 1300, vol: 0.8 });
    return o;
  },
  click() { const o = buf(0.06); sweep(o, 0, { dur: 0.06, f0: 900, f1: 600, d: 0.01, vol: 0.6 }); burst(o, 0, { dur: 0.02, d: 0.003, kind: 'hp', freq: 1500, vol: 0.3 }); return o; },
  // --- ambiance (boucle)
  wind() {
    const D = 8, X = 1, long = buf(D + X), lo = filter('bp', (t) => 420 + 160 * Math.sin(TAU * t / 4) + 90 * Math.sin(TAU * t * 3 / 8), 1.6);
    add(long, 0, D + X, (t) => lo(noise(), t) * (0.65 + 0.35 * Math.sin(TAU * t / 8 - 1)));
    const o = long.slice(0, D * RATE), n = X * RATE; // fondu de la fin sur le début : raccord inaudible
    for (let i = 0; i < n; i++) { const k = i / n; o[i] = long[i] * Math.sqrt(k) + long[o.length + i] * Math.sqrt(1 - k); }
    return o;
  },
};

export const SOUNDS = Object.keys(RECIPES);

/** Calcule un son : adouci (saturation douce), ramené au même niveau maximal, fin sans claquement. */
export function synth(name) {
  const o = RECIPES[name]();
  const peak = (a) => a.reduce((m, x) => Math.max(m, Math.abs(x)), 1e-6);
  const p = peak(o);
  for (let i = 0; i < o.length; i++) o[i] = Math.tanh((o[i] / p) * 1.5);
  const g = 0.9 / peak(o), tail = name === 'wind' ? 0 : Math.min(o.length, Math.round(0.02 * RATE));
  for (let i = 0; i < o.length; i++) o[i] *= g * Math.min(1, (o.length - 1 - i) / (tail || 1) + (tail ? 0 : 1));
  return o;
}
