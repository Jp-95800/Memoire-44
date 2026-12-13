// Eau animée : les matériaux « WATER » des tuiles (mer, rivière, étang) reçoivent un motif de vaguelettes
// et de reflets qui bougent, calculé dans le shader (aucun coût côté processeur, aucune géométrie en plus).

import * as THREE from 'three';

export const waterTime = { value: 0 };
const cache = new Map();

/** Copie animée d'un matériau d'eau (partagée entre toutes les tuiles qui utilisent le même). */
export function animatedWater(base, quality) {
  if (cache.has(base)) return cache.get(base);
  const m = base.clone();
  if (quality === 'high' && m.isMeshStandardMaterial) { m.roughness = 0.22; m.metalness = 0.1; }
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = waterTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nuniform float uTime;')
      .replace('#include <color_fragment>', `#include <color_fragment>
      {
        vec2 p = vWPos.xz;
        float t = uTime;
        float w = sin(p.x * 2.3 + t * 1.1) * sin(p.y * 1.9 - t * 0.9)
                + 0.6 * sin((p.x + p.y) * 4.1 - t * 1.7)
                + 0.35 * sin((p.x - p.y) * 7.3 + t * 2.3);
        diffuseColor.rgb *= 0.86 + 0.11 * w;
        float glint = sin(p.x * 9.0 + t * 2.1) * sin(p.y * 8.0 - t * 1.6) * sin((p.x + p.y) * 5.0 + t);
        diffuseColor.rgb += vec3(0.6, 0.68, 0.74) * smoothstep(0.45, 0.9, glint) * 0.6;
        // longues ondulations qui traversent la surface
        float swell = sin(dot(p, vec2(0.8, 1.3)) * 1.6 - t * 1.4);
        diffuseColor.rgb += vec3(0.08, 0.1, 0.12) * smoothstep(0.7, 1.0, swell);
      }`);
  };
  m.customProgramCacheKey = () => 'm44water';
  cache.set(base, m);
  return m;
}
