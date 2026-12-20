import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// three.js n'est pas installé pour Node : on teste la fonction de distance seule, extraite du fichier
const code = readFileSync(new URL('../src/render/lake.js', import.meta.url), 'utf8')
  .replace(/^import .*$/m, '').split('/** Hauteur relative')[0];
const { shoreDistance } = await import(`data:text/javascript,${encodeURIComponent(code)}`);
const A = Math.sqrt(3) / 2;

test('plan d\'eau : la berge se raccorde sur le côté commun de deux hexagones voisins', () => {
  // deux hexagones seuls au milieu des terres : est ouvert pour l'un, ouest pour l'autre
  const a = [0, 1, 1, 1, 1, 1], b = [1, 1, 1, 0, 1, 1];
  for (let z = -0.5; z <= 0.5; z += 0.05) {
    assert.ok(Math.abs(shoreDistance(A, z, a) - shoreDistance(-A, z, b)) < 1e-9, `z = ${z}`);
  }
  assert.ok(shoreDistance(A, 0, a) > 0.3, 'le milieu du côté commun est en eau');
  assert.ok(shoreDistance(-A, 0, a) < 0, 'le côté terre est en berge');
  assert.equal(shoreDistance(0, 0, [0, 0, 0, 0, 0, 0]), Infinity, 'aucune berge au milieu d\'un lac');
});
