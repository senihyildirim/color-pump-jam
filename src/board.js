// Game rules, with no rendering. A Board holds the tanks stacked in the well,
// the bottle columns and the pump slots. Everything a tap causes is decided
// here at once; the scene only plays the result back as animation.
//
// Cells are (x, y) with y = 0 the bottom row of the well.

import { SLOTS } from './config.js';

const NEAR = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

export class Board {
  // level: { w, h, view?, slots?, blocks: [{ color, cells: [[x, y], ...] }], columns: [[{ color, amount }, ...], ...] }
  constructor(level) {
    this.level = level;
    this.w = level.w;
    this.h = level.h;
    this.view = Math.min(level.view ?? level.h, level.h); // rows of the well on screen
    this.slotCount = level.slots ?? SLOTS;

    this.blocks = level.blocks.map((b, id) => ({ id, color: b.color, cells: b.cells, size: b.cells.length }));
    const n = this.blocks.length;
    this.fill = new Uint8Array(n); // cells' worth of water in each tank
    this.drop = new Uint8Array(n); // rows each tank has fallen
    this.gone = new Uint8Array(n);
    this.grid = new Int16Array(this.w * this.h);
    this.blocksLeft = n;

    let bottleId = 0;
    this.columns = level.columns.map((column, col) => column.map((b) => ({ id: bottleId++, col, color: b.color, amount: b.amount })));
    this.bottles = this.columns.flat();
    this.left = Uint8Array.from(this.bottles, (b) => b.amount); // water left in each bottle
    this.front = new Uint8Array(this.columns.length); // index of the next bottle of each column
    this.slots = new Int16Array(this.slotCount).fill(-1); // bottle id per slot
    this.state = 'playing'; // 'playing' | 'won' | 'lost'

    this.rebuild();
    this.settle(); // levels are stored already settled; this is only a safeguard
  }

  clone() {
    const copy = Object.create(Board.prototype);
    Object.assign(copy, this);
    copy.fill = this.fill.slice();
    copy.drop = this.drop.slice();
    copy.gone = this.gone.slice();
    copy.grid = this.grid.slice();
    copy.left = this.left.slice();
    copy.front = this.front.slice();
    copy.slots = this.slots.slice();
    return copy;
  }

  // Identifies a position for the solver.
  key() {
    return `${this.front.join(',')}|${this.slots.join(',')}|${this.left.join('')}|${this.fill.join('')}|${this.gone.join('')}|${this.drop.join(',')}`;
  }

  // ----------------------------------------------------------------- tanks --

  rebuild() {
    this.grid.fill(-1);
    for (const b of this.blocks) {
      if (this.gone[b.id]) continue;
      const d = this.drop[b.id];
      for (const [x, y] of b.cells) this.grid[(y - d) * this.w + x] = b.id;
    }
  }

  // Tanks with nothing under them fall, as rigid pieces, until they rest on
  // the floor or on another tank. Returns [{ block, rows }] for those that fell.
  settle() {
    const n = this.blocks.length;
    const fell = new Uint8Array(n);
    for (;;) {
      const held = new Uint8Array(n);
      let changed = true;
      while (changed) {
        changed = false;
        for (const b of this.blocks) {
          if (this.gone[b.id] || held[b.id]) continue;
          const d = this.drop[b.id];
          for (const [x, y] of b.cells) {
            const cy = y - d;
            const under = cy === 0 ? -2 : this.grid[(cy - 1) * this.w + x];
            if (under === -2 || (under >= 0 && under !== b.id && held[under])) {
              held[b.id] = 1;
              changed = true;
              break;
            }
          }
        }
      }
      let any = false;
      for (const b of this.blocks) {
        if (this.gone[b.id] || held[b.id]) continue;
        this.drop[b.id]++;
        fell[b.id]++;
        any = true;
      }
      if (!any) break;
      this.rebuild();
    }
    const out = [];
    for (let id = 0; id < n; id++) if (fell[id]) out.push({ block: id, rows: fell[id] });
    return out;
  }

  // Which tanks a bottle can pump into: the ones a hose can get to from under
  // the well, running only through empty cells. Returns a flag per tank.
  reach() {
    const { w, h, grid } = this;
    const open = new Uint8Array(this.blocks.length);
    const seen = new Uint8Array(w * h);
    const stack = [];
    for (let x = 0; x < w; x++) {
      const id = grid[x];
      if (id >= 0) open[id] = 1;
      else {
        seen[x] = 1;
        stack.push(x);
      }
    }
    while (stack.length) {
      const at = stack.pop();
      const x = at % w;
      const y = (at - x) / w;
      for (const [dx, dy] of NEAR) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const next = ny * w + nx;
        const id = grid[next];
        if (id >= 0) open[id] = 1;
        else if (!seen[next]) {
          seen[next] = 1;
          stack.push(next);
        }
      }
    }
    return open;
  }

  // Lowest cell of a tank where it stands now; ties go to the left.
  foot(id) {
    const d = this.drop[id];
    let best = null;
    for (const [x, y] of this.blocks[id].cells) {
      if (!best || y - d < best.y || (y - d === best.y && x < best.x)) best = { x, y: y - d };
    }
    return best;
  }

  // Removes a tank whatever is in it. The level generator uses this to find
  // an order the well can be emptied in.
  remove(id) {
    this.gone[id] = 1;
    this.blocksLeft--;
    this.rebuild();
    return this.settle();
  }

  // --------------------------------------------------------------- bottles --

  frontBottle(col) {
    return this.columns[col][this.front[col]] ?? null;
  }

  freeSlot() {
    return this.slots.indexOf(-1);
  }

  slotsUsed() {
    let used = 0;
    for (const id of this.slots) if (id >= 0) used++;
    return used;
  }

  // Columns that can be tapped right now.
  moves() {
    if (this.state !== 'playing' || this.freeSlot() < 0) return [];
    const out = [];
    for (let c = 0; c < this.columns.length; c++) if (this.frontBottle(c)) out.push(c);
    return out;
  }

  // Would a bottle of this colour find a tank to pump into right now?
  wanted(color) {
    const open = this.reach();
    return this.blocks.some((b) => !this.gone[b.id] && open[b.id] && b.color === color);
  }

  // One round: every bottle in a slot picks a tank it can reach and pumps as
  // much as fits. The tank closest to full goes first, then the lowest one.
  // Returns null when nobody could pump.
  round(record) {
    const open = this.reach();
    const need = this.blocks.map((b) => (this.gone[b.id] ? 0 : b.size - this.fill[b.id]));
    const pours = [];
    for (let slot = 0; slot < this.slotCount; slot++) {
      const id = this.slots[slot];
      if (id < 0 || this.left[id] === 0) continue;
      const color = this.bottles[id].color;
      let target = null;
      let targetFoot = null;
      for (const b of this.blocks) {
        if (!open[b.id] || b.color !== color || need[b.id] === 0) continue;
        const foot = this.foot(b.id);
        const better =
          !target ||
          need[b.id] * target.size < need[target.id] * b.size ||
          (need[b.id] * target.size === need[target.id] * b.size &&
            (foot.y < targetFoot.y || (foot.y === targetFoot.y && foot.x < targetFoot.x)));
        if (better) {
          target = b;
          targetFoot = foot;
        }
      }
      if (!target) continue;
      const units = Math.min(this.left[id], need[target.id]);
      need[target.id] -= units;
      pours.push({ bottle: id, slot, block: target.id, units });
    }
    if (!pours.length) return null;

    const pops = [];
    const leaves = [];
    for (const p of pours) {
      this.left[p.bottle] -= p.units;
      this.fill[p.block] += p.units;
      if (this.left[p.bottle] === 0) {
        this.slots[p.slot] = -1;
        leaves.push({ bottle: p.bottle, slot: p.slot });
      }
    }
    for (const b of this.blocks) {
      if (this.gone[b.id] || this.fill[b.id] < b.size) continue;
      this.gone[b.id] = 1;
      this.blocksLeft--;
      pops.push(b.id);
    }
    let falls = [];
    if (pops.length) {
      this.rebuild();
      falls = this.settle();
    }
    return record ? { pours, pops, leaves, falls, open: this.reach() } : true;
  }

  // ------------------------------------------------------------------- tap --

  // Sends the front bottle of a column to a slot and lets every bottle pump.
  // Returns null when the tap does nothing, { ok: false } when all slots are
  // taken, and otherwise { ok: true, bottle, slot, rounds, state } where each
  // round is { pours: [{ bottle, slot, block, units }], pops: [block],
  // leaves: [{ bottle, slot }], falls: [{ block, rows }], open }.
  tap(col, record = true) {
    if (this.state !== 'playing') return null;
    const bottle = this.frontBottle(col);
    if (!bottle) return null;
    const slot = this.freeSlot();
    if (slot < 0) return { ok: false, bottle: bottle.id };

    this.front[col]++;
    this.slots[slot] = bottle.id;
    const rounds = [];
    for (;;) {
      const round = this.round(record);
      if (!round) break;
      if (record) rounds.push(round);
    }

    // Stuck: every slot holds a bottle that cannot pump, or no bottle is left to send.
    const queued = this.columns.some((column, c) => this.front[c] < column.length);
    if (this.blocksLeft === 0) this.state = 'won';
    else if (this.freeSlot() < 0 || !queued) this.state = 'lost';
    return { ok: true, bottle: bottle.id, slot, rounds, state: this.state };
  }
}
