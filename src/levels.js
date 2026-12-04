// The three demo levels. Each one is generated from its seed (see
// generator.js). Seeds were picked with tools/tune.mjs: a bot that taps any
// bottle wins them 85% / 58% / 11% of the time, and one that prefers colours
// with a tank in reach 100% / 73% / 44%. They can be won with as few as
// 2 / 3 / 3 of the five slots.
//
// view: rows of the well on screen; taller wells sink into view as they empty.
// patch: size of the colour patches in cells; without it no two touching tanks match.
// bottle: smallest and largest bottle, in cells of water.
// mix / reach: how far the bottle queue is shuffled away from the built-in solution.

import { generateLevel } from './generator.js';

export const LEVEL_SPECS = [
  {
    id: 'easy',
    name: 'EASY',
    seed: 16,
    w: 5,
    h: 6,
    colors: ['blue', 'green', 'yellow'],
    cols: 3,
    patch: 8,
    bottle: [2, 4],
    mix: 1,
    reach: 4,
    reward: 50,
  },
  {
    id: 'medium',
    name: 'MEDIUM',
    seed: 21,
    w: 6,
    h: 8,
    colors: ['blue', 'green', 'yellow', 'pink'],
    cols: 3,
    patch: 10,
    bottle: [2, 5],
    mix: 2,
    reach: 8,
    reward: 100,
  },
  {
    id: 'hard',
    name: 'HARD',
    seed: 30,
    w: 6,
    h: 11,
    view: 8,
    colors: ['blue', 'green', 'yellow', 'pink', 'purple'],
    cols: 4,
    patch: 10,
    bottle: [2, 5],
    mix: 2.5,
    reach: 10,
    reward: 200,
  },
];

export const LEVELS = LEVEL_SPECS.map((spec) => ({ ...spec, build: () => generateLevel(spec) }));
