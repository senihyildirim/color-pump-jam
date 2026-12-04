// Color Pump Jam: boot and game flow (menu -> level -> win / fail).

import { Sfx } from './audio.js';
import { Board } from './board.js';
import { COLORS, COLOR_LABELS, START_COINS, STORAGE_KEY } from './config.js';
import { Fx } from './fx.js';
import { Hud } from './hud.js';
import { LEVELS } from './levels.js';
import { GameScene } from './scene.js';
import { bestMove } from './sim.js';

const IDLE_HINT_DELAY = 5; // seconds without a tap before the first hint
const IDLE_HINT_REPEAT = 3;
const FAIL_CARD_DELAY = 1.2; // seconds the stuck slots are shown before the fail card

function loadSave() {
  const fallback = { coins: START_COINS, done: {}, sound: true };
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (data && typeof data.coins === 'number') return { ...fallback, ...data, done: { ...data.done } };
  } catch {
    // Private mode or corrupted data: start fresh.
  }
  return fallback;
}

function storeSave(save) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(save));
  } catch {
    // Storage unavailable; progress simply lasts for this visit.
  }
}

class Game {
  constructor() {
    this.frame = document.getElementById('frame');
    const glCanvas = document.getElementById('gl');

    this.save = loadSave();
    this.sfx = new Sfx();
    this.sfx.enabled = this.save.sound;
    this.scene = new GameScene(glCanvas);
    this.fx = new Fx(document.getElementById('fx'));
    this.levels = LEVELS.map((spec) => {
      const level = spec.build();
      return { ...spec, level, tanks: level.blocks.length, bottles: level.columns.flat().length };
    });

    const withClick = (fn) => () => {
      this.sfx.click();
      fn();
    };
    this.hud = new Hud({
      pickLevel: (i) => {
        this.sfx.click();
        this.startLevel(i);
      },
      next: withClick(() => this.startLevel(this.levelIndex + 1)),
      replay: withClick(() => this.startLevel(this.levelIndex)),
      home: withClick(() => this.showMenu()),
      resume: withClick(() => this.setPaused(false)),
      openSettings: () => {
        // Only while a round is running; the end-of-level cards have their own buttons.
        if (this.state !== 'intro' && this.state !== 'playing') return;
        this.sfx.click();
        this.setPaused(true);
      },
      toggleSound: () => this.toggleSound(),
    });

    this.state = 'boot'; // menu | intro | playing | winning | losing | ended
    this.levelIndex = 0;
    this.board = null;
    this.tutorial = 0;
    this.idle = 0;
    this.paused = false;
    this.peak = 0; // most bottles left waiting in the slots this round
    this.hint = { key: '', move: -1 };

    this.scene.on.dock = () => this.sfx.dock();
    this.scene.on.pour = (color, units, dur) => this.sfx.pour(units, dur);
    this.scene.on.splash = (color, at) => this.fx.splash(at.x, at.y, COLORS[color]);
    this.scene.on.pop = (color, at, size) => {
      this.sfx.pop();
      this.fx.burst(at.x, at.y, COLORS[color], size);
    };
    this.scene.on.land = () => this.sfx.land();
    this.scene.on.leave = () => this.sfx.leave();

    glCanvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      this.tapAt(e.clientX, e.clientY);
    });
    glCanvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('pointerdown', () => this.sfx.unlock(), { capture: true });
    new ResizeObserver(() => this.resize()).observe(this.frame);
    this.resize();

    this.hud.setCoins(this.save.coins);
    this.scene.onFrame = (dt) => this.frameTick(dt);
    this.scene.start();
  }

  resize() {
    const rect = this.frame.getBoundingClientRect();
    const width = Math.round(rect.width);
    const height = Math.round(rect.height);
    if (!width || !height) return;
    this.frame.style.fontSize = `${width / 36}px`;
    this.scene.resize(width, height);
    this.fx.resize(width, height);
    if (this.tutorial > 0 && this.state === 'playing') this.showTutorial();
  }

  frameTick(dt) {
    this.fx.update(dt);
    this.hud.update(dt);
    this.updateIdleHint(dt);
  }

  // ------------------------------------------------------------------ flow --

  setPaused(paused) {
    this.paused = paused;
    if (paused) {
      this.hud.showSettings(this.save.sound);
    } else {
      this.idle = 0;
      this.hud.hideSettings();
    }
  }

  resetRound() {
    this.paused = false;
    this.peak = 0;
    this.fx.clear();
    this.hud.hideModals();
    this.hud.hideHint();
  }

  showMenu() {
    this.resetRound();
    this.state = 'menu';
    this.tutorial = 0;
    this.board = new Board(this.levels[0].level);
    this.scene.loadBoard(this.board, { menu: true });
    this.hud.showMenu(this.levels, this.save.done);
  }

  startLevel(index) {
    this.resetRound();
    this.levelIndex = Math.max(0, Math.min(this.levels.length - 1, index));
    this.hud.hideMenu();

    this.board = new Board(this.levels[this.levelIndex].level);
    const introTime = this.scene.loadBoard(this.board);
    this.hud.setLevel(this.levelIndex + 1);

    this.tutorial = this.levelIndex === 0 ? 2 : 0;
    this.idle = 0;
    this.state = 'intro';
    this.scene.after(introTime, () => {
      this.state = 'playing';
      this.showTutorial();
    });
  }

  // A tap that keeps the level winnable, worked out once per position.
  hintMove() {
    const key = this.board.key();
    if (this.hint.key !== key) this.hint = { key, move: bestMove(this.board) };
    return this.hint.move;
  }

  showTutorial() {
    if (this.tutorial <= 0 || this.state !== 'playing') return;
    const move = this.hintMove();
    if (move < 0) return;
    const bottle = this.board.frontBottle(move);
    const label = `<b style="color:${COLORS[bottle.color]}">${COLOR_LABELS[bottle.color]}</b>`;
    this.hud.showHint(
      this.tutorial === 2
        ? `Tap a bottle! It pumps ${bottle.amount} squares of ${label} into ${label} tanks.`
        : 'A full tank pops. A bottle with water left keeps its slot, so pick colours that can reach a tank from below!',
    );
    const at = this.scene.bottleClientPos(move);
    if (!at) return;
    const reach = this.frame.getBoundingClientRect().width * 0.12;
    this.hud.setHandPath([{ x: at.x + reach * 0.6, y: at.y + reach }, at]);
  }

  // After a few seconds without a tap, a bottle that is safe to send hops.
  updateIdleHint(dt) {
    if (this.state !== 'playing' || this.paused) return;
    this.idle += dt;
    if (this.idle < IDLE_HINT_DELAY) return;
    this.idle = IDLE_HINT_DELAY - IDLE_HINT_REPEAT;
    const move = this.hintMove();
    if (move >= 0) this.scene.nudge(move);
  }

  toggleSound() {
    this.save.sound = !this.save.sound;
    this.sfx.enabled = this.save.sound;
    storeSave(this.save);
    this.hud.setSoundLabel(this.save.sound);
    this.sfx.click();
  }

  // ------------------------------------------------------------------ taps --

  tapAt(clientX, clientY) {
    if (this.state !== 'playing' || this.paused) return;
    const hit = this.scene.pick(clientX, clientY);
    if (!hit) return;
    if (hit.row > 0) {
      // Only the front bottle of a column can go.
      this.scene.deny(hit.col, hit.row);
      this.sfx.thud();
      return;
    }
    this.tap(hit.col);
  }

  tap(col) {
    if (this.state !== 'playing') return;
    const result = this.board.tap(col);
    if (!result) return;
    this.idle = 0;
    if (!result.ok) {
      // Every slot is taken: nothing moves and nothing is lost.
      this.scene.refuse(col);
      this.sfx.thud();
      this.sfx.warn();
      return;
    }

    this.sfx.whoosh();
    const wait = this.scene.send(result);
    const waiting = this.board.slotsUsed();
    if (waiting > this.peak) {
      this.peak = waiting;
      if (waiting === this.board.slotCount - 1) this.scene.after(wait, () => this.state === 'playing' && this.sfx.warn());
    }
    if (this.tutorial > 0) {
      this.tutorial -= 1;
      this.hud.hideHint();
      if (this.tutorial > 0) this.scene.after(wait + 0.2, () => this.showTutorial());
    }

    if (result.state === 'won') {
      this.state = 'winning';
      this.hud.hideHint();
      this.scene.after(wait + 0.15, () => this.win());
    } else if (result.state === 'lost') {
      this.state = 'losing';
      this.hud.hideHint();
      this.scene.after(wait + 0.1, () => {
        this.scene.setStuck(true);
        this.sfx.thud();
        this.sfx.warn();
      });
      this.scene.after(wait + FAIL_CARD_DELAY, () => this.lose());
    }
  }

  win() {
    if (this.state !== 'winning') return;
    this.state = 'ended';
    const level = this.levels[this.levelIndex];
    this.save.done[level.id] = true;
    this.save.coins += level.reward;
    storeSave(this.save);
    this.fx.confetti();
    this.sfx.win();
    this.hud.setCoins(this.save.coins, true);
    this.scene.after(0.75, () => {
      this.hud.showWin({
        reward: level.reward,
        peak: this.peak,
        slots: this.board.slotCount,
        hasNext: this.levelIndex < this.levels.length - 1,
      });
    });
  }

  lose() {
    if (this.state !== 'losing') return;
    this.state = 'ended';
    this.sfx.lose();
    this.hud.showFail({ tanksLeft: this.board.blocksLeft, slotsFull: this.board.freeSlot() < 0 });
  }

  // Debug helper: plays the hinted tap.
  autoTap() {
    if (this.state !== 'playing') return -1;
    const move = this.hintMove();
    if (move >= 0) this.tap(move);
    return move;
  }
}

async function boot() {
  const params = new URLSearchParams(location.search);
  const loading = document.getElementById('loading');

  if (params.has('sim')) {
    const target = document.getElementById('sim-report');
    target.classList.add('show');
    loading.classList.add('hidden');
    import('./sim.js').then((sim) => sim.renderReport(target));
    return;
  }

  // The bottle labels are drawn with the game font, so wait for it (briefly).
  try {
    await Promise.race([document.fonts.load("700 80px 'Fredoka'"), new Promise((resolve) => setTimeout(resolve, 1500))]);
  } catch {
    // The labels fall back to the system font.
  }

  let game;
  try {
    game = new Game();
  } catch (error) {
    console.error(error);
    loading.textContent = 'This device could not start WebGL.';
    return;
  }
  window.CP = game;

  const level = Number.parseInt(params.get('level') ?? '', 10);
  if (Number.isInteger(level) && level >= 1 && level <= game.levels.length) game.startLevel(level - 1);
  else game.showMenu();
  requestAnimationFrame(() => game.hud.hideLoading());
}

boot();
