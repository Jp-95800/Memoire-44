// Chargeur minimal de modèles .glb (glTF binaire) produits par m44_modeles : maillages + hiérarchie de nœuds nommés.
// Si un fichier manque ou échoue, getAsset() renvoie null et le jeu retombe sur les formes simples du code.

import * as THREE from 'three';

const store = new Map();          // nom → groupe modèle (clonable)
const matCache = new Map();

function material(json, quality, factor) {
  const k = quality + factor.join(',');
  if (!matCache.has(k)) {
    const color = new THREE.Color().setRGB(factor[0], factor[1], factor[2]);
    matCache.set(k, quality === 'high'
      ? new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0 })
      : new THREE.MeshLambertMaterial({ color }));
  }
  return matCache.get(k);
}

function parse(buf, quality) {
  const dv = new DataView(buf);
  const jl = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jl)));
  const bin = buf.slice(20 + jl + 8);
  const mats = json.materials.map((m) => material(m, quality, m.pbrMetallicRoughness.baseColorFactor));
  const acc = (i) => {
    const a = json.accessors[i], v = json.bufferViews[a.bufferView];
    const n = a.count * (a.type === 'VEC3' ? 3 : 1);
    const T = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array }[a.componentType];
    return new T(bin, v.byteOffset, n);
  };
  const build = (i) => {
    const n = json.nodes[i];
    const g = new THREE.Group();
    g.name = n.name;
    if (n.translation) g.position.set(...n.translation);
    if (n.mesh !== undefined) {
      for (const p of json.meshes[n.mesh].primitives) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(acc(p.attributes.POSITION), 3));
        if (p.attributes.NORMAL !== undefined) geo.setAttribute('normal', new THREE.BufferAttribute(acc(p.attributes.NORMAL), 3));
        else geo.computeVertexNormals();
        geo.setIndex(new THREE.BufferAttribute(acc(p.indices), 1));
        const mesh = new THREE.Mesh(geo, mats[p.material]);
        mesh.userData.matName = json.materials[p.material].name;
        g.add(mesh);
      }
    }
    for (const c of n.children ?? []) g.add(build(c));
    return g;
  };
  return build(json.scenes[0].nodes[0]);
}

/** Précharge tous les modèles de la qualité demandée ('high' → _hi, sinon _lo). Ne lève jamais d'erreur. */
export async function loadAssets(quality) {
  const suffix = quality === 'high' ? 'hi' : 'lo';
  let names = [];
  try { names = await (await fetch('./assets/manifest.json')).json(); } catch { return 0; }
  await Promise.all(names.map(async (n) => {
    const k = `${quality}:${n}`;
    if (store.has(k)) return;
    for (let essai = 0; essai < 3; essai++) { // connexion coupée : on réessaie, sinon il manque des morceaux de plateau
      try {
        const res = await fetch(`./assets/glb/${n}_${suffix}.glb`);
        if (res.ok) store.set(k, parse(await res.arrayBuffer(), quality));
        return;
      } catch { await new Promise((ok) => setTimeout(ok, 300 * (essai + 1))); }
    } // repli sur les formes du code
  }));
  return store.size;
}

/** Copie indépendante d'un modèle, ou null s'il n'est pas disponible. */
export function getAsset(name, quality) {
  const m = store.get(`${quality}:${name}`);
  if (!m) return null;
  const c = m.clone(true);
  c.traverse((o) => { if (o.isMesh) { o.castShadow = quality === 'high'; o.receiveShadow = quality === 'high'; } });
  return c;
}
