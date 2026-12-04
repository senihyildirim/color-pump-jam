// Three.js view of a Board: the well of tanks, the bottles, the streams of
// water and every animation. The Board decides what happens; this file only
// shows it.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/RoomEnvironment.js';
import { BOTTLE_H, COLORS, WATER_Z1 } from './config.js';
import { makeLayout } from './layout.js';
import { createBottle, createStage, createTank, labelTexture, lighten, setEnvironmentMap } from './models.js';

const PITCH = THREE.MathUtils.degToRad(9); // the camera looks slightly down at the board
const FOV = 24;
const GAME_BAND = { top: 0.1, bottom: 0.995 }; // share of the frame the level may use
const MENU_BAND = { top: 0.335, bottom: 0.6 }; // on the menu the well is a showpiece
const ROWS_SHOWN = 2; // full rows of the bottle rack on screen; the next one peeks in

const FLY_TIME = 0.34; // a bottle's trip to its slot
const POUR_BASE = 0.26; // seconds a pour takes, plus POUR_PER_CELL for every cell
const POUR_PER_CELL = 0.09;
const CATCH_UP = { behind: 1.4, speed: 1.8 }; // playback runs faster when taps pile up
const GROW = 0.13; // the stream reaching out, and letting go again
const POP_TIME = 0.22;
const LEAVE_TIME = 0.26; // an empty bottle shrinking away
const BACK_SCALE = 0.84; // bottles behind the front row stand a little smaller
const STREAM_SEGMENTS = 28;
const STREAM_SIDES = 8;

export const ease = {
  linear: (t) => t,
  outCubic: (t) => 1 - (1 - t) ** 3,
  inCubic: (t) => t * t * t,
  inQuad: (t) => t * t,
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  outBack: (t) => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2,
};

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (t) => Math.min(1, Math.max(0, t));

export class GameScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.toneMapping = THREE.NoToneMapping; // keeps the toy colours fully saturated
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.localClippingEnabled = true; // tanks above the top of the well are cut off

    this.scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.envMap = pmrem.fromScene(room, 0.04).texture;
    room.dispose();
    pmrem.dispose();
    setEnvironmentMap(this.envMap);

    this.scene.add(new THREE.HemisphereLight('#ffffff', '#f3dcc0', 1.15));
    this.keyLight = new THREE.DirectionalLight('#ffffff', 1.9);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.bias = -0.0004;
    this.keyLight.shadow.normalBias = 0.03;
    this.keyLight.shadow.radius = 3;
    const shadowCam = this.keyLight.shadow.camera;
    shadowCam.near = 1;
    shadowCam.far = 60;
    shadowCam.left = shadowCam.bottom = -12;
    shadowCam.right = shadowCam.top = 12;
    this.scene.add(this.keyLight, this.keyLight.target);

    // The wall everything hangs on; it only catches shadows.
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.ShadowMaterial({ opacity: 0.16 }));
    wall.position.z = -0.17;
    wall.receiveShadow = true;
    this.scene.add(wall);

    this.camera = new THREE.PerspectiveCamera(FOV, 9 / 16, 1, 400);
    this.clip = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);

    this.world = new THREE.Group();
    this.scene.add(this.world);

    this.board = null;
    this.layout = null;
    this.menu = false;
    this.tanks = []; // tank views, by block id
    this.bottles = []; // bottle views, by bottle id
    this.queues = []; // per column, the bottle views still on the rack, front first
    this.fillNow = []; // what the animation has caught up to, per tank and per bottle
    this.leftNow = [];
    this.pads = null;
    this.docked = 0; // bottles on their way to a slot or standing in one
    // Per slot on screen, the scene time from which it is empty: -Infinity when
    // nothing stands there, Infinity while its bottle has no leave queued yet.
    this.slotFreeAt = [];
    this.stuck = false;
    this.flash = 0;
    this.danger = 0;
    this.busyUntil = 0; // scene time at which the last queued animation ends

    // Hooks for sound and effects; main.js fills these in.
    this.on = { dock: null, pour: null, splash: null, pop: null, land: null, leave: null };

    this.tweens = [];
    this.time = 0;
    this.width = 360;
    this.height = 640;
    this.onFrame = null;
    this.raf = 0;

    this.v3 = new THREE.Vector3();
    this.white = new THREE.Color('#ffffff');
    this.red = new THREE.Color('#ff6f6f');
    this.shade = new THREE.Color('#2a3050');
  }

  // ------------------------------------------------------------ sizing ----

  resize(width, height) {
    this.width = width;
    this.height = height;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.fitCamera();
  }

  // Backs the camera off until the level (or, on the menu, just the well)
  // fits its band of the frame, then slides the picture to centre it there.
  fitCamera() {
    const L = this.layout;
    if (!L) return;
    const points = [];
    let band = GAME_BAND;
    if (this.menu) {
      band = MENU_BAND;
      const hw = L.W / 2 + 0.5;
      for (const x of [-hw, hw]) points.push([x, -0.5, 0.66], [x, L.V + 0.5, 0.66]);
    } else {
      const bottom = L.rowY(Math.min(ROWS_SHOWN, L.rows) - 1) - 0.62;
      for (const x of [-L.halfWidth, L.halfWidth]) points.push([x, L.V + 0.46, 0.66], [x, L.V + 0.46, -0.1], [x, bottom, 1]);
    }
    const ys = points.map((p) => p[1]);
    const target = new THREE.Vector3(0, (Math.min(...ys) + Math.max(...ys)) / 2, 0.3);
    const back = new THREE.Vector3(0, Math.sin(PITCH), Math.cos(PITCH));
    const camera = this.camera;
    camera.aspect = this.width / this.height;
    camera.clearViewOffset();

    const probe = new THREE.Vector3();
    const measure = (distance) => {
      camera.position.copy(target).addScaledVector(back, distance);
      camera.lookAt(target);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      let maxX = 0;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const [x, y, z] of points) {
        probe.set(x, y, z).project(camera);
        maxX = Math.max(maxX, Math.abs(probe.x));
        minY = Math.min(minY, probe.y);
        maxY = Math.max(maxY, probe.y);
      }
      return { maxX, minY, maxY };
    };

    let lo = 4;
    let hi = 300;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      const m = measure(mid);
      if (m.maxX <= 0.965 && m.maxY - m.minY <= 2 * (band.bottom - band.top)) hi = mid;
      else lo = mid;
    }
    const m = measure(hi);
    const wanted = 1 - (band.top + band.bottom); // where the middle of the band is, in NDC
    const shift = (((m.maxY + m.minY) / 2 - wanted) / 2) * this.height;
    camera.setViewOffset(this.width, this.height, 0, -shift, this.width, this.height);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);

    this.keyLight.target.position.copy(target);
    this.keyLight.position.copy(target).add(new THREE.Vector3(-6, 10, 17));
  }

  // ------------------------------------------------------------- level ----

  clearWorld() {
    this.tweens.length = 0;
    this.world.traverse((o) => {
      if (!o.isMesh) return;
      // Shared geometries live in the cache in models.js; the stage and the streams do not.
      if (o.userData.ownGeometry) o.geometry.dispose();
      o.material.dispose();
    });
    this.world.clear();
    this.tanks = [];
    this.bottles = [];
    this.queues = [];
    this.fillNow = [];
    this.leftNow = [];
    this.docked = 0;
    this.stuck = false;
    this.flash = 0;
    this.danger = 0;
    this.busyUntil = 0;
  }

  // Builds the view of a fresh board. Returns the seconds the intro takes.
  loadBoard(board, { intro = true, menu = false } = {}) {
    this.clearWorld();
    this.board = board;
    this.menu = menu;
    const L = (this.layout = makeLayout(board));
    this.clip.constant = L.V + 0.03;
    this.slotFreeAt = new Array(L.slots).fill(-Infinity);

    const stage = createStage(L);
    stage.group.traverse((o) => {
      if (o.isMesh) o.userData.ownGeometry = true;
    });
    this.world.add(stage.group);
    this.pads = stage.pads;

    const open = board.reach();
    for (const block of board.blocks) {
      const tank = createTank(block, this.clip);
      const view = {
        ...tank,
        block,
        x: -L.W / 2 + tank.minX + tank.bw / 2,
        y: tank.minY + tank.bh / 2, // where its middle rests
        drop: 0, // rows it has fallen
        shown: menu && block.id % 3 !== 1 ? block.size * (0.25 + ((block.id * 37) % 60) / 100) : 0, // cells of water drawn
        drawn: -1,
        scale: 1,
        squash: 0,
        dim: open[block.id] ? 0 : 1,
        dimTo: open[block.id] ? 0 : 1,
        tint: -1,
        gone: false,
        rimColor: tank.rim.material.color.clone(),
        plateColor: tank.plate.material.color.clone(),
      };
      this.tanks[block.id] = view;
      this.fillNow[block.id] = 0;
      this.world.add(view.group);
    }

    this.queues = board.columns.map(() => []);
    if (!menu) {
      for (const bottle of board.bottles) {
        const row = this.queues[bottle.col].length;
        const view = {
          ...createBottle(bottle.color, bottle.amount),
          bottle,
          col: bottle.col,
          row,
          slot: -1,
          state: 'queue', // queue | fly | slot | leave | gone
          x: L.colX(bottle.col),
          y: L.rowY(row),
          z: L.bottleZ,
          scale: row === 0 ? 1 : BACK_SCALE,
          grow: 1,
          off: new THREE.Vector3(),
          shown: bottle.amount, // cells of water drawn
          number: bottle.amount,
          pumping: 0,
          phase: Math.random() * Math.PI * 2,
        };
        this.bottles[bottle.id] = view;
        this.leftNow[bottle.id] = bottle.amount;
        this.queues[bottle.col].push(view);
        this.world.add(view.group);
      }
    }

    this.fitCamera();
    if (!intro) return 0;

    for (const view of this.tanks) {
      view.scale = 0.001;
      this.tween({
        delay: view.y * 0.05 + Math.random() * 0.06,
        dur: 0.4,
        ease: ease.outBack,
        update: (k) => {
          view.scale = Math.max(0.001, k);
        },
      });
    }
    for (const view of this.bottles) {
      view.grow = 0.001;
      this.tween({
        delay: 0.2 + view.row * 0.09 + view.col * 0.05,
        dur: 0.36,
        ease: ease.outBack,
        update: (k) => {
          view.grow = Math.max(0.001, k);
        },
      });
    }
    return 0.95;
  }

  // ---------------------------------------------------------- playback ----

  // Plays what Board.tap returned: the bottle flies to a slot, then every
  // round of pumping, popping and falling follows in order. Taps made while
  // an earlier one is still playing queue up behind it. The Board frees a slot
  // the moment its bottle runs dry, which can be well before that shows, so
  // the bottle takes whichever slot is empty on screen and, when none is yet,
  // waits for the first one to clear. Returns the seconds until this tap has
  // played out.
  send(result) {
    const L = this.layout;
    const view = this.bottles[result.bottle];
    let slot = 0;
    for (let i = 1; i < this.slotFreeAt.length; i++) if (this.slotFreeAt[i] < this.slotFreeAt[slot]) slot = i;
    const clear = this.slotFreeAt[slot];
    const hold = Number.isFinite(clear) ? Math.max(0, clear - this.time) : 0;
    this.slotFreeAt[slot] = Infinity;

    const queue = this.queues[view.col];
    queue.shift();
    queue.forEach((other, row) => {
      other.row = row;
      const y0 = other.y;
      const y1 = L.rowY(row);
      const s0 = other.scale;
      const s1 = row === 0 ? 1 : BACK_SCALE;
      this.tween({
        key: `row:${other.bottle.id}`,
        delay: hold + 0.07 + row * 0.04,
        dur: 0.32,
        ease: ease.outBack,
        update: (k) => {
          other.y = lerp(y0, y1, k);
          other.scale = lerp(s0, s1, clamp01(k));
        },
      });
    });

    view.state = 'fly';
    view.slot = slot;
    this.docked++;
    let from = null; // taken at take-off: a bottle that waits may still move up the rack
    const to = { x: L.slotX(slot), y: L.slotY };
    this.cancel(`off:${view.bottle.id}`);
    view.off.set(0, 0, 0);
    this.tween({
      delay: hold,
      dur: FLY_TIME,
      ease: ease.inOutCubic,
      update: (k) => {
        if (!from) {
          this.cancel(`row:${view.bottle.id}`);
          from = { x: view.x, y: view.y, scale: view.scale };
        }
        const arc = Math.sin(Math.PI * k);
        view.x = lerp(from.x, to.x, k);
        view.y = lerp(from.y, to.y, k) + arc * 0.2;
        view.z = L.bottleZ + arc * 1.1;
        view.scale = lerp(from.scale, 1, k) + arc * 0.12;
      },
      done: () => {
        view.state = 'slot';
        view.scale = 1;
        this.bounce(view);
        this.on.dock?.();
      },
    });

    let at = Math.max(this.busyUntil - this.time, hold + FLY_TIME + 0.05);
    for (const round of result.rounds) {
      let longest = 0;
      for (const pour of round.pours) {
        const dur = POUR_BASE + pour.units * POUR_PER_CELL;
        longest = Math.max(longest, dur);
        this.after(at, () => this.pour(pour, dur, round));
      }
      at += longest + 0.02;
      this.after(at, () => this.finishRound(round));
      for (const leave of round.leaves) this.slotFreeAt[this.bottles[leave.bottle].slot] = this.time + at + LEAVE_TIME + 0.04;
      if (round.pops.length) at += POP_TIME;
      if (round.falls.length) {
        const dur = 0.14 + 0.07 * Math.max(...round.falls.map((f) => f.rows));
        this.after(at, () => this.fall(round.falls, dur));
        at += dur + 0.08;
      }
      this.after(at, () => this.setOpen(round.open));
      at += 0.03;
    }
    this.busyUntil = this.time + at;
    return at;
  }

  // A bottle pumps `units` cells of water into a tank in a stream. Once the
  // round is closed the amounts are final and the stream only finishes drawing.
  pour(pour, dur, round) {
    const bottle = this.bottles[pour.bottle];
    const tank = this.tanks[pour.block];
    const L = this.layout;
    const hex = COLORS[bottle.bottle.color];

    // Aim at the lowest cell of the tank, the nearest one sideways.
    let aim = null;
    for (const [cx, cy] of tank.block.cells) {
      const at = L.cell(cx, cy - tank.drop);
      if (!aim || at.y < aim.y - 0.01 || (Math.abs(at.y - aim.y) < 0.01 && Math.abs(at.x - bottle.x) < Math.abs(aim.x - bottle.x))) aim = at;
    }
    const start = new THREE.Vector3(bottle.x, bottle.y + BOTTLE_H - 0.02, bottle.z);
    const end = new THREE.Vector3(aim.x, aim.y, WATER_Z1 + 0.03);
    const bend = new THREE.Vector3(lerp(start.x, end.x, 0.2), end.y + 0.55, 1.25);
    const curve = new THREE.QuadraticBezierCurve3(start, bend, end);

    const material = new THREE.MeshStandardMaterial({ color: lighten(hex, 0.2), roughness: 0.2, emissive: hex, emissiveIntensity: 0.45, envMap: this.envMap, envMapIntensity: 0.4 });
    const stream = new THREE.Mesh(new THREE.TubeGeometry(curve, STREAM_SEGMENTS, 0.07, STREAM_SIDES, false), material);
    stream.userData.ownGeometry = true;
    stream.geometry.setDrawRange(0, 0);
    const blob = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 10), material);
    blob.userData.ownGeometry = true;
    blob.position.copy(end);
    blob.visible = false;
    this.world.add(stream, blob);

    this.on.pour?.(bottle.bottle.color, pour.units, dur);
    bottle.pumping++;
    let flowed = 0;
    let nextSplash = 0;
    this.tween({
      dur,
      update: (_, raw) => {
        const t = raw * dur;
        const head = clamp01(t / GROW);
        const tail = clamp01((t - (dur - GROW)) / GROW);
        const a = Math.floor(tail * STREAM_SEGMENTS);
        const b = Math.ceil(head * STREAM_SEGMENTS);
        stream.geometry.setDrawRange(a * STREAM_SIDES * 6, Math.max(0, b - a) * STREAM_SIDES * 6);

        const flow = clamp01((t - GROW * 0.7) / (dur - GROW * 1.7));
        const delta = (flow - flowed) * pour.units;
        flowed = flow;
        if (!round.closed) {
          tank.shown += delta;
          bottle.shown -= delta;
        }

        const hitting = head >= 1 && tail < 0.6;
        blob.visible = hitting;
        if (hitting) blob.scale.setScalar(0.85 + 0.25 * Math.sin(t * 34));
        if (hitting && t >= nextSplash) {
          nextSplash = t + 0.07;
          this.on.splash?.(bottle.bottle.color, this.toClient(end));
        }
      },
      done: () => {
        bottle.pumping--;
        stream.removeFromParent();
        blob.removeFromParent();
        stream.geometry.dispose();
        blob.geometry.dispose();
        material.dispose();
      },
    });
  }

  // The pumping of a round is over: full tanks pop and empty bottles leave.
  finishRound(round) {
    round.closed = true;
    for (const pour of round.pours) {
      this.fillNow[pour.block] += pour.units;
      this.leftNow[pour.bottle] -= pour.units;
      this.tanks[pour.block].shown = this.fillNow[pour.block];
      this.bottles[pour.bottle].shown = this.leftNow[pour.bottle];
    }
    for (const id of round.pops) this.pop(this.tanks[id]);
    for (const { bottle } of round.leaves) this.leave(this.bottles[bottle]);
  }

  pop(view) {
    view.gone = true;
    this.on.pop?.(view.block.color, this.toClient({ x: view.x, y: view.y, z: 0.45 }), view.block.size);
    this.tween({
      dur: POP_TIME,
      update: (k) => {
        const s = k < 0.35 ? 1 + (k / 0.35) * 0.13 : 1.13 * (1 - (k - 0.35) / 0.65);
        view.group.scale.setScalar(Math.max(0.001, s));
      },
      done: () => {
        view.group.removeFromParent();
        view.group.traverse((o) => o.isMesh && o.material.dispose());
      },
    });
  }

  leave(view) {
    view.state = 'leave';
    this.docked--;
    this.on.leave?.(this.toClient({ x: view.x, y: view.y + BOTTLE_H / 2, z: view.z }));
    const y0 = view.y;
    this.tween({
      dur: LEAVE_TIME,
      ease: ease.inCubic,
      update: (k) => {
        view.grow = Math.max(0.001, 1 - k);
        view.y = y0 + k * 0.3;
      },
      done: () => {
        view.state = 'gone';
        view.group.removeFromParent();
        view.group.traverse((o) => o.isMesh && o.material.dispose());
      },
    });
  }

  // Tanks left hanging drop onto whatever is under them.
  fall(falls, dur) {
    for (const { block, rows } of falls) {
      const view = this.tanks[block];
      view.drop += rows;
      const from = view.y;
      const to = from - rows;
      this.tween({
        key: `fall:${block}`,
        dur,
        ease: ease.inQuad,
        update: (k) => {
          view.y = lerp(from, to, k);
        },
        done: () => {
          view.y = to;
          this.tween({
            key: `fall:${block}`,
            dur: 0.16,
            update: (k) => {
              view.squash = Math.sin(k * Math.PI) * 0.07;
            },
            done: () => {
              view.squash = 0;
            },
          });
        },
      });
    }
    this.after(dur, () => this.on.land?.());
  }

  // Which tanks a bottle could reach now; the rest are drawn a little darker.
  setOpen(open) {
    for (const view of this.tanks) view.dimTo = open[view.block.id] ? 0 : 1;
  }

  bounce(view) {
    this.tween({
      key: `off:${view.bottle.id}`,
      dur: 0.2,
      update: (k) => {
        view.off.y = -Math.sin(k * Math.PI) * 0.05;
      },
      done: () => view.off.set(0, 0, 0),
    });
  }

  // Idle hint: the front bottle of a column hops.
  nudge(col) {
    const view = this.queues[col]?.[0];
    if (!view || view.state !== 'queue') return;
    this.tween({
      key: `off:${view.bottle.id}`,
      dur: 0.6,
      update: (k) => {
        view.off.y = Math.sin(k * Math.PI) * 0.22;
      },
      done: () => view.off.set(0, 0, 0),
    });
  }

  // A bottle that cannot be sent shakes its head.
  deny(col, row = 0) {
    const view = this.queues[col]?.[row];
    if (!view || view.state !== 'queue') return;
    this.tween({
      key: `off:${view.bottle.id}`,
      dur: 0.34,
      update: (k) => {
        view.off.x = Math.sin(k * Math.PI * 4) * (1 - k) * 0.1;
      },
      done: () => view.off.set(0, 0, 0),
    });
  }

  // Every slot is taken: the slots flash and the bottles in them rattle.
  refuse(col) {
    this.deny(col);
    this.flash = 1;
    for (const view of this.bottles) {
      if (view.state !== 'slot') continue;
      this.tween({
        key: `off:${view.bottle.id}`,
        dur: 0.34,
        update: (k) => {
          view.off.x = Math.sin(k * Math.PI * 4) * (1 - k) * 0.06;
        },
        done: () => view.off.set(0, 0, 0),
      });
    }
  }

  setStuck(stuck) {
    this.stuck = stuck;
  }

  // ----------------------------------------------------------- per frame ----

  // Lays the water of a tank out for the amount it shows: rows fill from the
  // bottom, and a strip of foam marks the surface.
  drawWater(view) {
    view.drawn = view.shown;
    let left = Math.max(0, view.shown);
    let surface = -1;
    const levels = view.rows.map((row, i) => {
      const part = clamp01(left / row.count);
      left -= part * row.count;
      if (part > 0.001) surface = i;
      return part;
    });
    for (const cell of view.cells) {
      const top = Math.min(cell.y1, view.rows[cell.row].base + levels[cell.row]);
      const height = top - cell.y0;
      cell.mesh.visible = levels[cell.row] > 0.001 && height > 0.004;
      if (cell.mesh.visible) cell.mesh.scale.y = height;
    }
    const foaming = surface >= 0 && view.shown < view.block.size - 0.02;
    const row = foaming ? view.rows[surface] : null;
    view.foam.forEach((mesh, i) => {
      const run = row?.runs[i];
      mesh.visible = Boolean(run);
      if (!run) return;
      const level = Math.min(row.top, row.base + levels[surface]);
      mesh.position.set((run.x0 + run.x1) / 2, level - 0.035, view.midZ + 0.006);
      mesh.scale.set(run.x1 - run.x0, 0.055, view.depth + 0.012);
    });
  }

  stepTanks(dt) {
    for (const view of this.tanks) {
      if (view.gone) continue;
      const s = view.scale;
      view.group.position.set(view.x, view.y - view.squash * view.bh * 0.5, 0);
      view.group.scale.set(s * (1 + view.squash * 0.5), s * (1 - view.squash), s);
      if (view.shown !== view.drawn) this.drawWater(view);

      view.dim = lerp(view.dim, view.dimTo, Math.min(1, dt * 9));
      const tint = Math.round(view.dim * 40);
      if (tint !== view.tint) {
        view.tint = tint;
        const k = tint / 40;
        view.rim.material.color.copy(view.rimColor).lerp(this.shade, k * 0.2);
        view.rim.material.emissiveIntensity = 0.1 * (1 - k);
        view.plate.material.color.copy(view.plateColor).lerp(this.shade, k * 0.3);
      }
    }
  }

  stepBottles() {
    for (const view of this.bottles) {
      if (view.state === 'gone') continue;
      const front = view.state === 'queue' && view.row === 0;
      const bob = front ? Math.sin(this.time * 2.6 + view.phase) * 0.022 : 0;
      view.group.position.set(view.x + view.off.x, view.y + view.off.y + bob, view.z);
      let sx = view.scale * view.grow;
      let sy = sx;
      if (view.pumping > 0) {
        const squeeze = Math.sin(this.time * 30) * 0.035;
        sx *= 1 + squeeze;
        sy *= 1 - squeeze;
      }
      view.group.scale.set(sx, sy, view.scale * view.grow);
      view.group.rotation.z = -view.off.x * 1.2;

      const part = view.shown / view.bottle.amount;
      view.liquid.visible = part > 0.01;
      view.liquid.scale.y = Math.max(0.01, part);
      const number = Math.max(0, Math.ceil(view.shown - 0.001));
      if (number !== view.number) {
        view.number = number;
        view.label.material.map = labelTexture(number);
      }
    }
  }

  stepPads(dt) {
    if (!this.pads) return;
    let glow = 0;
    if (this.stuck) glow = 0.55 + 0.45 * Math.sin(this.time * 16);
    else if (this.docked >= this.layout.slots - 1) glow = 0.22 + 0.16 * Math.sin(this.time * 6);
    this.flash = Math.max(0, this.flash - dt * 2.4);
    glow = Math.max(glow, this.flash);
    this.danger = lerp(this.danger, glow, Math.min(1, dt * 12));
    this.pads.material.color.copy(this.white).lerp(this.red, this.danger);
  }

  // True once every queued animation has played out.
  get settled() {
    return this.time >= this.busyUntil;
  }

  // --------------------------------------------------------- projection ----

  canvasRect() {
    return this.canvas.getBoundingClientRect();
  }

  toClient(world) {
    const rect = this.canvasRect();
    const v = this.v3.set(world.x, world.y, world.z ?? 0).project(this.camera);
    return { x: rect.left + ((v.x + 1) / 2) * rect.width, y: rect.top + ((1 - v.y) / 2) * rect.height };
  }

  // The bottle on the rack under a client position: { col, row }, or null.
  pick(clientX, clientY) {
    if (!this.board) return null;
    for (let col = 0; col < this.queues.length; col++) {
      const queue = this.queues[col];
      for (let row = 0; row < Math.min(queue.length, ROWS_SHOWN + 1); row++) {
        const view = queue[row];
        if (view.state !== 'queue') continue;
        const mid = this.toClient({ x: view.x, y: view.y + BOTTLE_H * 0.5, z: view.z });
        const side = this.toClient({ x: view.x + 1, y: view.y + BOTTLE_H * 0.5, z: view.z });
        const unit = side.x - mid.x;
        if (Math.abs(clientX - mid.x) <= unit * 0.6 && Math.abs(clientY - mid.y) <= unit * 0.67) return { col, row };
      }
    }
    return null;
  }

  // Where the front bottle of a column is on screen.
  bottleClientPos(col) {
    const view = this.queues[col]?.[0];
    return view ? this.toClient({ x: view.x, y: view.y + BOTTLE_H * 0.4, z: view.z + 0.3 }) : null;
  }

  // ---------------------------------------------------------- animation ----

  tween({ key = null, delay = 0, dur = 0.3, ease: fn = ease.linear, update, done }) {
    if (key) this.cancel(key);
    this.tweens.push({ key, t: -delay, dur, fn, update, done });
  }

  cancel(key) {
    this.tweens = this.tweens.filter((tw) => tw.key !== key);
  }

  after(seconds, done) {
    this.tween({ delay: seconds, dur: 0.0001, update: () => {}, done });
  }

  step(dt) {
    if (this.busyUntil - this.time > CATCH_UP.behind) dt *= CATCH_UP.speed;
    this.time += dt;
    const active = this.tweens;
    this.tweens = [];
    const finished = [];
    for (const tw of active) {
      tw.t += dt;
      if (tw.t < 0) {
        this.tweens.push(tw);
        continue;
      }
      const k = Math.min(1, tw.t / tw.dur);
      tw.update(tw.fn(k), k);
      if (k < 1) this.tweens.push(tw);
      else if (tw.done) finished.push(tw.done);
    }
    for (const done of finished) done();
    this.stepTanks(dt);
    this.stepBottles();
    this.stepPads(dt);
  }

  start() {
    let last = performance.now();
    const loop = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      this.step(dt);
      this.renderer.render(this.scene, this.camera);
      if (this.onFrame) this.onFrame(dt);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }
}
