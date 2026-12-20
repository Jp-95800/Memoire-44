import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { RATE, SOUNDS, synth } from '../src/audio/synth.js';

const src = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');

test('sons : chaque recette donne un son audible, sans saturation ni claquement final', () => {
  for (const name of SOUNDS) {
    const s = synth(name);
    const rms = Math.sqrt(s.reduce((a, x) => a + x * x, 0) / s.length);
    assert.ok(s.every((x) => Number.isFinite(x) && Math.abs(x) <= 0.91), `${name} : valeurs`);
    assert.ok(rms > 0.02, `${name} : trop faible (${rms})`);
    assert.ok(s.length < 9 * RATE, `${name} : trop long`);
    if (name !== 'wind') assert.ok(Math.abs(s.at(-1)) < 0.01, `${name} : fin`);
  }
});

test('sons : tout son demandé par le jeu existe et a un volume', () => {
  const code = ['render/fx.js', 'render/dice.js', 'ui/controller.js', 'ui/hud.js'].map(src).join('\n');
  const used = new Set();
  for (const [call] of code.matchAll(/sfx\.play\([^;]*/g)) for (const [, w] of call.matchAll(/'(\w+)'/g)) used.add(w);
  for (const w of ['infantry']) used.delete(w);
  for (const w of used) assert.ok(SOUNDS.includes(w), `son inconnu : ${w}`);
  const level = src('audio/sound.js').match(/const LEVEL = \{([^}]*)\}/)[1];
  for (const w of SOUNDS) assert.match(level, new RegExp(`\\b${w}:`), `pas de volume : ${w}`);
});

test('hors ligne : tous les fichiers de src/ sont dans le service worker', () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  for (const f of readdirSync(new URL('../src/', import.meta.url), { recursive: true }).map((x) => x.replaceAll('\\', '/')).filter((x) => x.endsWith('.js')))
    assert.ok(sw.includes(`'./src/${f}'`), `absent de sw.js : ${f}`);
});
