// Deterministic level generator. From a seed it packs the well with tanks of
// mixed shapes, colours them, finds an order the well can be emptied in and
// lines the bottles up so that at least one tap order works.

import { Board } from './board.js';

const NEAR = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

// How often a tank of each size (in cells) is tried.
const DEFAULT_SIZES = { 1: 0.25, 2: 1.2, 3: 2.2, 4: 2.4, 5: 1, 6: 0.5 };

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickWeighted(items, weightOf, rng) {
  let total = 0;
  for (const item of items) total += weightOf(item);
  let roll = rng() * total;
  for (const item of items) {
    roll -= weightOf(item);
    if (roll <= 0) return item;
  }
  return items[items.length - 1];
}

function shuffled(items, rng) {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Fills the w x h grid with tanks grown cell by cell from the bottom-left.
function partition(w, h, sizes, rng) {
  const options = Object.entries(sizes).map(([size, weight]) => ({ size: Number(size), weight }));
  const grid = new Int16Array(w * h).fill(-1);
  const blocks = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (grid[y * w + x] >= 0) continue;
      const id = blocks.length;
      const want = pickWeighted(options, (o) => o.weight, rng).size;
      const cells = [[x, y]];
      grid[y * w + x] = id;
      while (cells.length < want) {
        const edge = [];
        for (const [cx, cy] of cells) {
          for (const [dx, dy] of NEAR) {
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h || grid[ny * w + nx] >= 0) continue;
            // Count a cell once per side it touches, which keeps tanks chunky.
            edge.push([nx, ny]);
          }
        }
        if (!edge.length) break;
        const [nx, ny] = edge[Math.floor(rng() * edge.length)];
        grid[ny * w + nx] = id;
        cells.push([nx, ny]);
      }
      blocks.push({ id, color: null, cells });
    }
  }
  return { blocks, grid };
}

function neighbours(blocks, grid, w, h) {
  const sets = blocks.map(() => new Set());
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = grid[y * w + x];
      if (x + 1 < w && grid[y * w + x + 1] !== a) {
        sets[a].add(grid[y * w + x + 1]);
        sets[grid[y * w + x + 1]].add(a);
      }
      if (y + 1 < h && grid[(y + 1) * w + x] !== a) {
        sets[a].add(grid[(y + 1) * w + x]);
        sets[grid[(y + 1) * w + x]].add(a);
      }
    }
  }
  return sets.map((s) => [...s]);
}

// Colours the well in patches: a few seed points are dropped in, each with a
// colour, and every tank takes the colour of the seed nearest to it. Patches
// are wider than tall, so the colours lie in rough layers and only some of
// them can be reached at a time. `patch` is the size of a patch in cells.
function colorizePatches(blocks, w, h, colors, patch, rng) {
  const total = blocks.reduce((sum, b) => sum + b.cells.length, 0);
  const fair = total / colors.length;
  const count = Math.max(colors.length, Math.round(total / patch));
  const centres = blocks.map((b) => ({
    x: b.cells.reduce((sum, c) => sum + c[0], 0) / b.cells.length,
    y: b.cells.reduce((sum, c) => sum + c[1], 0) / b.cells.length,
  }));
  for (let attempt = 0; attempt < 400; attempt++) {
    const slack = attempt < 250 ? 0.35 : 0.55;
    let bag = [];
    const seeds = Array.from({ length: count }, () => {
      if (!bag.length) bag = shuffled(colors, rng);
      return { x: rng() * w, y: rng() * h, color: bag.pop() };
    });
    const cells = Object.fromEntries(colors.map((c) => [c, 0]));
    const chosen = blocks.map((block, i) => {
      let best = null;
      let bestDist = Infinity;
      for (const seed of seeds) {
        const dist = Math.hypot((seed.x - centres[i].x) * 0.55, seed.y - centres[i].y);
        if (dist < bestDist) {
          bestDist = dist;
          best = seed;
        }
      }
      cells[best.color] += block.cells.length;
      return best.color;
    });
    if (colors.every((c) => Math.abs(cells[c] - fair) <= fair * slack)) {
      blocks.forEach((block, i) => (block.color = chosen[i]));
      return true;
    }
  }
  return false;
}

// Gives every tank a colour so that no two touching tanks share one and the
// colours get about the same number of cells each.
function colorize(blocks, near, colors, rng) {
  const total = blocks.reduce((sum, b) => sum + b.cells.length, 0);
  const fair = total / colors.length;
  for (let attempt = 0; attempt < 400; attempt++) {
    const slack = attempt < 250 ? 0.3 : 0.5;
    const chosen = new Array(blocks.length).fill(null);
    const cells = Object.fromEntries(colors.map((c) => [c, 0]));
    let clash = false;
    for (const block of shuffled(blocks, rng)) {
      const taken = new Set(near[block.id].map((id) => chosen[id]));
      const free = colors.filter((c) => !taken.has(c));
      if (!free.length) {
        clash = true;
        break;
      }
      // Prefer the colour that is furthest behind.
      const pick = pickWeighted(free, (c) => Math.max(0.05, fair * 1.3 - cells[c]) ** 2, rng);
      chosen[block.id] = pick;
      cells[pick] += block.cells.length;
    }
    if (clash) continue;
    if (colors.every((c) => Math.abs(cells[c] - fair) <= fair * slack)) {
      for (const block of blocks) block.color = chosen[block.id];
      return true;
    }
  }
  return false;
}

// Empties the well one reachable tank at a time and returns the order. `deep`
// above 1 favours tanks higher up, which leaves more lying open at once.
function clearOrder(level, deep, rng) {
  const board = new Board({ ...level, columns: [] });
  const order = [];
  while (board.blocksLeft > 0) {
    const open = board.reach();
    const options = board.blocks.filter((b) => !board.gone[b.id] && open[b.id]);
    const pick = pickWeighted(options, (b) => deep ** board.foot(b.id).y, rng);
    order.push(pick.id);
    board.remove(pick.id);
  }
  return order;
}

// Cuts each colour's water, in the order the tanks above take it, into bottles
// of min..max cells. A bottle is due when the first tank it pumps into opens.
function bottleUp(blocks, order, min, max, rng) {
  const streams = {};
  order.forEach((id, when) => {
    const block = blocks[id];
    (streams[block.color] ??= []).push({ when, size: block.cells.length });
  });
  const bottles = [];
  for (const [color, stream] of Object.entries(streams)) {
    let left = stream.reduce((sum, s) => sum + s.size, 0);
    let index = 0;
    let used = 0; // cells of stream[index] already bottled
    while (left > 0) {
      let amount = min + Math.floor(rng() * (max - min + 1));
      if (amount > left || left - amount < min) amount = left;
      if (amount > 9) amount = Math.ceil(left / 2); // keeps the label to one digit
      bottles.push({ color, amount, when: stream[index].when + used / 100 });
      left -= amount;
      let pour = amount;
      while (pour > 0) {
        const take = Math.min(pour, stream[index].size - used);
        pour -= take;
        used += take;
        if (used === stream[index].size) {
          index++;
          used = 0;
        }
      }
    }
  }
  return bottles.sort((a, b) => a.when - b.when);
}

// Deals the bottles to the columns in the order they are due. `mix` then
// swaps that share of them with one up to `reach` places later, so the queue
// is not a plain read-out of the solution and some bottles have to wait.
function queueBottles(bottles, cols, mix, reach, rng) {
  const sequence = bottles.map(({ color, amount }) => ({ color, amount }));
  const swaps = Math.round(mix * sequence.length);
  for (let n = 0; n < swaps; n++) {
    const i = Math.floor(rng() * sequence.length);
    const j = Math.min(sequence.length - 1, i + 1 + Math.floor(rng() * reach));
    [sequence[i], sequence[j]] = [sequence[j], sequence[i]];
  }
  const columns = Array.from({ length: cols }, () => []);
  sequence.forEach((bottle, i) => columns[i % cols].push(bottle));
  return columns;
}

// spec: { seed, w, h, view?, colors, cols, slots?, sizes?, deep?, bottle?: [min, max], mix?, reach? }
export function generateLevel(spec) {
  const rng = mulberry32(spec.seed * 7919 + 101);
  const sizes = { ...DEFAULT_SIZES, ...spec.sizes };
  const [min, max] = spec.bottle ?? [3, 7];
  for (let attempt = 0; attempt < 300; attempt++) {
    const { blocks, grid } = partition(spec.w, spec.h, sizes, rng);
    const coloured = spec.patch
      ? colorizePatches(blocks, spec.w, spec.h, spec.colors, spec.patch, rng)
      : colorize(blocks, neighbours(blocks, grid, spec.w, spec.h), spec.colors, rng);
    if (!coloured) continue;
    const level = { id: spec.id, name: spec.name, w: spec.w, h: spec.h, view: spec.view ?? spec.h, slots: spec.slots, blocks };
    const order = clearOrder(level, spec.deep ?? 1, rng);
    const bottles = bottleUp(blocks, order, min, max, rng);
    return { ...level, columns: queueBottles(bottles, spec.cols, spec.mix ?? 0, spec.reach ?? 2, rng), order };
  }
  throw new Error(`Could not generate level for seed ${spec.seed}`);
}
