// Level tuning helper:
//   node tools/tune.mjs [easy|medium|hard|all] [seedCount] [specOverridesJson] [show|sum]
// For each seed it prints the size of the level, the fewest slots it can be
// won with, and how often simple bots win it. Seeds in src/levels.js were
// picked here. "show" also draws each well; "sum" prints only the totals.

import { generateLevel, mulberry32 } from '../src/generator.js';
import { LEVEL_SPECS } from '../src/levels.js';
import { bots, greedyWins, minSlots, winRate } from '../src/sim.js';

const which = process.argv[2];
const seedCount = Number(process.argv[3] ?? 30);
const overrides = JSON.parse(process.argv[4] ?? '{}');
const mode = process.argv[5] ?? '';
const pct = (v) => `${Math.round(v * 100)}%`.padStart(4);

function draw(level) {
  const letter = { blue: 'B', green: 'G', yellow: 'Y', pink: 'P', purple: 'U', orange: 'O' };
  const rows = [];
  for (let y = level.h - 1; y >= 0; y--) {
    let line = '   ';
    for (let x = 0; x < level.w; x++) {
      const block = level.blocks.find((b) => b.cells.some(([cx, cy]) => cx === x && cy === y));
      const ch = letter[block.color];
      line += block.id % 2 ? ch.toLowerCase() : ch;
    }
    rows.push(line);
  }
  console.log(rows.join('\n'));
  console.log('   ' + level.columns.map((c) => c.map((b) => `${letter[b.color]}${b.amount}`).join(' ')).join('  |  '));
}

for (const base of LEVEL_SPECS) {
  if (which && which !== 'all' && base.id !== which) continue;
  const spec = { ...base, ...overrides };
  console.log(`\n== ${spec.id}  ${spec.w}x${spec.h}  colors=${spec.colors.length}  cols=${spec.cols}  (current seed ${base.seed})`);
  if (mode !== 'sum') console.log('seed  tanks bottles  minSlots | random match greedy');
  const tally = {};
  let random = 0;
  let match = 0;
  let made = 0;
  for (let seed = 1; seed <= seedCount; seed++) {
    let level;
    try {
      level = generateLevel({ ...spec, seed });
    } catch (error) {
      console.log(String(seed).padStart(4), ' ', error.message);
      continue;
    }
    const rng = mulberry32(seed);
    const least = minSlots(level, 150000);
    const r = winRate(level, bots.random, rng, 300);
    const m = winRate(level, bots.match, rng, 300);
    tally[least] = (tally[least] ?? 0) + 1;
    random += r;
    match += m;
    made++;
    if (mode === 'sum') continue;
    console.log(
      String(seed).padStart(4),
      String(level.blocks.length).padStart(6),
      String(level.columns.flat().length).padStart(7),
      String(least).padStart(9),
      '|',
      pct(r),
      pct(m),
      greedyWins(level) ? '  wins' : '  loses',
    );
    if (mode === 'show') draw(level);
  }
  console.log(`minSlots ${JSON.stringify(tally)}  random ${pct(random / made)}  match ${pct(match / made)}`);
}
