// Solver and bots. The game uses bestMove() for hints; tools/tune.mjs and the
// ?sim=1 page use the rest to pick seeds.

import { Board } from './board.js';
import { mulberry32 } from './generator.js';
import { LEVELS } from './levels.js';

function search(board, memo, budget) {
  if (board.state === 'won') return true;
  const key = board.key();
  const known = memo.get(key);
  if (known !== undefined) return known >= 0;
  if (budget.left-- <= 0) {
    budget.spent = true;
    return false;
  }
  const options = [];
  for (const col of board.moves()) {
    const next = board.clone();
    next.tap(col, false);
    if (next.state !== 'lost') options.push({ col, next, used: next.slotsUsed(), left: next.blocksLeft });
  }
  options.sort((a, b) => a.used - b.used || a.left - b.left);
  for (const option of options) {
    if (search(option.next, memo, budget)) {
      memo.set(key, option.col);
      return true;
    }
    if (budget.spent) return false; // unfinished search: do not record a verdict
  }
  memo.set(key, -1);
  return false;
}

// Is there a tap order from this position that fills every tank?
// Returns { solvable, move } where move is the column of the first tap.
export function solve(board, limit = 300000) {
  const memo = new Map();
  const budget = { left: limit, spent: false };
  const solvable = search(board.clone(), memo, budget);
  return { solvable, move: solvable ? memo.get(board.key()) ?? -1 : -1, complete: !budget.spent };
}

// The tap that leaves the fewest bottles waiting in the slots.
export function greedyMove(board) {
  let best = -1;
  let bestScore = Infinity;
  for (const col of board.moves()) {
    const next = board.clone();
    next.tap(col, false);
    const score = next.slotsUsed() * 100 + next.blocksLeft + (next.state === 'lost' ? 1e6 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = col;
    }
  }
  return best;
}

// Hint: a tap that keeps the level winnable, or the least bad one.
export function bestMove(board) {
  if (board.state !== 'playing') return -1;
  const { solvable, move } = solve(board, 40000);
  return solvable && move >= 0 ? move : greedyMove(board);
}

// Fewest slots the level can be finished with.
export function minSlots(level, limit = 300000) {
  for (let slots = 1; slots <= 8; slots++) {
    const result = solve(new Board({ ...level, slots }), limit);
    if (result.solvable) return slots;
    if (!result.complete) return -slots; // ran out of budget at this size
  }
  return 9;
}

function play(level, choose) {
  const board = new Board(level);
  let taps = 0;
  while (board.state === 'playing') {
    board.tap(choose(board), false);
    taps++;
  }
  return { won: board.state === 'won', taps };
}

export const bots = {
  // Taps any column.
  random: (rng) => (board) => {
    const moves = board.moves();
    return moves[Math.floor(rng() * moves.length)];
  },
  // Taps a bottle whose colour has a tank it can reach, if there is one.
  match: (rng) => (board) => {
    const moves = board.moves();
    const wanted = moves.filter((col) => board.wanted(board.frontBottle(col).color));
    const pool = wanted.length ? wanted : moves;
    return pool[Math.floor(rng() * pool.length)];
  },
  greedy: () => (board) => greedyMove(board),
};

export function winRate(level, makeBot, rng, trials = 400) {
  let wins = 0;
  for (let i = 0; i < trials; i++) if (play(level, makeBot(rng)).won) wins++;
  return wins / trials;
}

export function greedyWins(level) {
  return play(level, bots.greedy()).won;
}

// ?sim=1: one row per level with how hard the bots find it.
export function renderReport(target) {
  const pct = (v) => `${Math.round(v * 100)}%`;
  const rows = LEVELS.map((spec) => {
    const level = spec.build();
    const rng = mulberry32(spec.seed);
    return [
      spec.name,
      level.blocks.length,
      level.columns.flat().length,
      minSlots(level),
      new Board(level).slotCount,
      pct(winRate(level, bots.random, rng)),
      pct(winRate(level, bots.match, rng)),
      greedyWins(level) ? 'wins' : 'loses',
    ];
  });
  const head = ['Level', 'Tanks', 'Bottles', 'Fewest slots that work', 'Slots', 'Random taps win', 'Colour-matching taps win', 'Greedy bot'];
  const table = document.createElement('table');
  const line = (cells, tag) => `<tr>${cells.map((c) => `<${tag}>${c}</${tag}>`).join('')}</tr>`;
  table.innerHTML = line(head, 'th') + rows.map((r) => line(r, 'td')).join('');
  target.replaceChildren(table);
}
