# Color Pump Jam

A small HTML5 puzzle demo. The well is packed with empty tanks of mixed shapes
and colours. Tap the front bottle of a column and it moves to one of five
slots, then pumps its water into tanks of its colour that a hose can reach
from under the well. The number on a bottle is how many squares it fills. A
full tank pops, whatever was resting on it drops, and new tanks come into
reach. A bottle with water left keeps its slot. Fill every tank before all
five slots hold a bottle that cannot pump.

**Play:** https://senihyildirim.github.io/color-pump-jam/

Three levels: Easy, Medium and Hard.

## Run locally

The game is plain static files with no build step. ES modules do not load from
`file://`, so start the small local server:

```
python serve.py
```

Then open http://localhost:8767.

## Handy URLs

- `?level=1` … `?level=3` starts a level directly.
- `?sim=1` shows how the tuning bots do on each level.

## Tuning levels

Levels are generated from a seed (`src/generator.js`, specs in
`src/levels.js`). To look for other seeds:

```
node tools/tune.mjs hard 50
```

It prints, per seed, the fewest slots the level can be won with and how often
a random-tapping bot and a colour-matching bot win.

## Credits

- [three.js](https://threejs.org) (MIT), vendored in `vendor/three`.
- [Fredoka](https://fonts.google.com/specimen/Fredoka) font (OFL), vendored in `vendor/fonts`.

All models are generated in code (`src/models.js`) and all sounds are
synthesized with WebAudio (`src/audio.js`).
