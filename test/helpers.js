import { Game } from '../src/engine/game.js';
import { makeRng } from '../src/engine/rng.js';

/**
 * Prépare une partie minimale : les unités de `turn` sont toutes activées,
 * on est en phase de déplacement.
 * units : [{ id, side, type, x, y, figs?, badge? }]   (coordonnées doublées)
 * hexes : [{ x, y, terrain?, obstacles? }]
 */
export function setup({ units, hexes = [], turn = 'allies', medalsToWin = 6, activate = true }) {
  const g = new Game(
    { units, hexes, firstPlayer: turn, handSize: { allies: 0, axis: 0 }, medalsToWin },
    { rng: makeRng(1) },
  );
  g.hands[turn].push({ id: 'c', orders: { any: 20 } });
  g.playCard(turn, 'c');
  if (activate) g.activate(units.filter((u) => u.side === turn).map((u) => u.id));
  return g;
}

export const inf = (id, side, x, y, extra = {}) => ({ id, side, type: 'infantry', x, y, ...extra });
export const arm = (id, side, x, y, extra = {}) => ({ id, side, type: 'armor', x, y, ...extra });
export const art = (id, side, x, y, extra = {}) => ({ id, side, type: 'artillery', x, y, ...extra });

export const toCombat = (g) => g.endMovePhase();
export const reach = (g, id) => new Set(g.legalMoves(id).map((m) => `${m.x},${m.y}`));
