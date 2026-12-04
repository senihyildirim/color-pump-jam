// Where everything sits in the world for one board. The well stands upright
// with its floor at y = 0; the pump slots hang under it and the bottle rack
// under those. x runs right, y up, z toward the player.

import { BOTTLE_H, BOTTLE_Z } from './config.js';

const COLUMN_PITCH = 1.3;
const ROW_PITCH = 1.5;

export function makeLayout(board) {
  const W = board.w;
  const V = board.view;
  const cols = board.columns.length;
  const slots = board.slotCount;

  const slotPitch = Math.min(1.16, Math.max(1.04, (W + 0.7) / slots));
  const slotY = -0.72 - BOTTLE_H - 0.2; // where a bottle in a slot stands
  const dock = { x0: (-slotPitch * slots) / 2 - 0.2, x1: (slotPitch * slots) / 2 + 0.2, y0: slotY - 0.16, y1: -0.66 };

  const rowY = (row) => slotY - 0.36 - BOTTLE_H - 0.14 - row * ROW_PITCH;
  const rows = Math.max(1, ...board.columns.map((c) => c.length));
  const rackHalf = (cols * COLUMN_PITCH) / 2 + 0.22;
  const rack = { x0: -rackHalf, x1: rackHalf, y0: rowY(rows - 1) - 0.5, y1: rowY(0) + BOTTLE_H + 0.2 };

  return {
    W,
    V,
    cols,
    slots,
    rows,
    slotPitch,
    slotY,
    dock,
    rack,
    halfWidth: Math.max(W / 2 + 0.42, dock.x1, rack.x1) + 0.08,
    bottleZ: BOTTLE_Z,
    rowY,
    colX: (c) => (c - (cols - 1) / 2) * COLUMN_PITCH,
    slotX: (i) => (i - (slots - 1) / 2) * slotPitch,
    // Centre of cell (cx, cy), cy counted up from the floor of the well.
    cell: (cx, cy) => ({ x: -W / 2 + cx + 0.5, y: cy + 0.5 }),
  };
}
