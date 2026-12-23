// Ligne de mire (livret p.9).
//
// On trace un segment entre les centres de l'attaquant et de la cible.
//  - Un hexagone obstruant (terrain bloquant ou unité) traversé, même
//    partiellement, par l'intérieur du segment bloque la ligne de mire.
//  - Si le segment ne fait que LONGER le bord d'hexagones obstruants, la ligne
//    n'est bloquée que s'il y a des obstructions des DEUX côtés du segment.
//  - Le terrain de la cible et celui de l'attaquant ne bloquent jamais.

import { planePos, SQRT3 } from './hex.js';

const APOTHEM = SQRT3 / 2;
const NORMALS = [0, 1, 2, 3, 4, 5].map((k) => {
  const a = (k * Math.PI) / 3; // hexagone pointe en haut : arêtes à 0°, 60°, ...
  return [Math.cos(a), Math.sin(a)];
});

/** Longueur (en unités de plan) du segment A→B contenue dans l'hexagone centré en c, agrandi de delta. */
function clipLength(A, B, c, delta) {
  let t0 = 0, t1 = 1;
  const dx = B.px - A.px, dy = B.py - A.py;
  for (const [nx, ny] of NORMALS) {
    const limit = APOTHEM + delta;
    const s0 = nx * (A.px - c.px) + ny * (A.py - c.py);
    const ds = nx * dx + ny * dy;
    if (Math.abs(ds) < 1e-12) {
      if (s0 > limit) return 0;
    } else {
      const t = (limit - s0) / ds;
      if (ds > 0) t1 = Math.min(t1, t);
      else t0 = Math.max(t0, t);
      if (t0 >= t1) return 0;
    }
  }
  return (t1 - t0) * Math.hypot(dx, dy);
}

/**
 * @param from {x,y}  hexagone de l'attaquant
 * @param to   {x,y}  hexagone de la cible
 * @param isBlocker (x,y) => boolean  l'hexagone (autre que from/to) obstrue-t-il ?
 * @param candidates liste {x,y} d'hexagones à examiner
 * @returns {boolean} true si la ligne de mire est dégagée
 */
export function hasLineOfSight(from, to, isBlocker, candidates) {
  const A = planePos(from.x, from.y);
  const B = planePos(to.x, to.y);
  const EPS = 1e-4;
  let left = false, right = false;

  // seuls les hexagones du rectangle qui entoure le segment peuvent le toucher (utile sur le grand plateau)
  const x0 = Math.min(from.x, to.x) - 2, x1 = Math.max(from.x, to.x) + 2;
  const y0 = Math.min(from.y, to.y) - 1, y1 = Math.max(from.y, to.y) + 1;

  for (const h of candidates) {
    if (h.y < y0 || h.y > y1 || h.x < x0 || h.x > x1) continue;
    if ((h.x === from.x && h.y === from.y) || (h.x === to.x && h.y === to.y)) continue;
    if (!isBlocker(h.x, h.y)) continue;
    const c = planePos(h.x, h.y);
    // rejet rapide : trop loin du segment
    if (clipLength(A, B, c, EPS) <= 0) continue;
    if (clipLength(A, B, c, -EPS) > 1e-6) return false; // traversée par l'intérieur
    if (clipLength(A, B, c, EPS) > 0.3) {
      // bord longé : de quel côté du segment se trouve cet hexagone ?
      const cross = (B.px - A.px) * (c.py - A.py) - (B.py - A.py) * (c.px - A.px);
      if (cross > 0) right = true; else left = true;
      if (left && right) return false;
    }
  }
  return true;
}
