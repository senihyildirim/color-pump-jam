// Procedural toy models: the tanks, their water, the pump bottles, and the
// well, slot dock and bottle rack they sit in. No model files.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/BufferGeometryUtils.js';
import { BOTTLE_BODY_H, BOTTLE_D, BOTTLE_H, BOTTLE_W, COLORS, RIM, TANK_DEPTH, WATER_Z0, WATER_Z1 } from './config.js';

const WELL = '#333b59';
const WELL_TILE = '#3e4768';
const FRAME = '#fff3dc';
const PANEL = '#fffaf0';
const SLOT = '#ecdcc3';
const SHELF = '#f6e6cb';
const RACK = '#f1dcba';
const NECK = '#fff7e8';
const INK = '#3b2a1e';

const GAP = 0.03; // space left round a tank so neighbours read as separate

const geometryCache = new Map();
function cached(key, build) {
  if (!geometryCache.has(key)) geometryCache.set(key, build());
  return geometryCache.get(key);
}

let environmentMap = null;
export function setEnvironmentMap(texture) {
  environmentMap = texture;
}

// ------------------------------------------------------------- helpers ----

function paint(geometry, color) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.deleteAttribute('uv');
  const c = new THREE.Color(color);
  const count = g.attributes.position.count;
  const data = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    data[i * 3] = c.r;
    data[i * 3 + 1] = c.g;
    data[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(data, 3));
  return g;
}

export function lighten(color, amount) {
  return new THREE.Color(color).lerp(new THREE.Color('#ffffff'), amount);
}

export function darken(color, amount) {
  return new THREE.Color(color).lerp(new THREE.Color('#1a1626'), amount);
}

function box(w, h, d, radius, x, y, z, color, segments = 3) {
  const g = new RoundedBoxGeometry(w, h, d, segments, Math.min(radius, w / 2, h / 2, d / 2));
  g.translate(x, y, z);
  return paint(g, color);
}

function rectOutline(x0, y0, x1, y1) {
  return [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
}

function roundedShape(points, radius) {
  const shape = new THREE.Shape();
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const p = points[i];
    const prev = points[(i - 1 + n) % n];
    const next = points[(i + 1) % n];
    const toPrev = new THREE.Vector2(prev[0] - p[0], prev[1] - p[1]);
    const toNext = new THREE.Vector2(next[0] - p[0], next[1] - p[1]);
    const r = Math.min(radius, toPrev.length() / 2, toNext.length() / 2);
    toPrev.setLength(r);
    toNext.setLength(r);
    const ax = p[0] + toPrev.x;
    const ay = p[1] + toPrev.y;
    if (i === 0) shape.moveTo(ax, ay);
    else shape.lineTo(ax, ay);
    shape.quadraticCurveTo(p[0], p[1], p[0] + toNext.x, p[1] + toNext.y);
  }
  shape.closePath();
  return shape;
}

// Extrudes a shape drawn in (x, y) toward the player, spanning z in [z0, z0 + depth].
function extrude(shape, z0, depth, bevel) {
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: depth - bevel * 2,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 3,
    curveSegments: 8,
  });
  geometry.translate(0, 0, z0 + bevel);
  return geometry;
}

function slab(points, radius, z0, depth, bevel) {
  return extrude(roundedShape(points, radius), z0, depth, bevel);
}

function plasticMaterial(extra = {}) {
  return new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.4,
    metalness: 0,
    clearcoat: 0.7,
    clearcoatRoughness: 0.25,
    envMap: environmentMap,
    envMapIntensity: 0.3,
    ...extra,
  });
}

function matteMaterial(extra = {}) {
  return new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.85,
    metalness: 0,
    envMap: environmentMap,
    envMapIntensity: 0.15,
    ...extra,
  });
}

// ---------------------------------------------------------------- tanks ----

// The outline of a set of unit cells, anticlockwise, corners only.
function outline(cells) {
  const has = new Set(cells.map(([x, y]) => `${x},${y}`));
  const next = new Map(); // start corner -> end corner of each boundary edge
  const add = (x0, y0, x1, y1) => next.set(`${x0},${y0}`, [x1, y1]);
  for (const [x, y] of cells) {
    if (!has.has(`${x},${y - 1}`)) add(x, y, x + 1, y);
    if (!has.has(`${x + 1},${y}`)) add(x + 1, y, x + 1, y + 1);
    if (!has.has(`${x},${y + 1}`)) add(x + 1, y + 1, x, y + 1);
    if (!has.has(`${x - 1},${y}`)) add(x, y + 1, x, y);
  }
  const start = next.keys().next().value;
  const loop = [];
  let at = start.split(',').map(Number);
  do {
    loop.push(at);
    at = next.get(`${at[0]},${at[1]}`);
  } while (`${at[0]},${at[1]}` !== start);
  // Keep only the corners.
  return loop.filter((p, i) => {
    const a = loop[(i - 1 + loop.length) % loop.length];
    const b = loop[(i + 1) % loop.length];
    return (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]) !== 0;
  });
}

// Moves every edge of an anticlockwise right-angled outline inward by `by`.
function inset(points, by) {
  const n = points.length;
  return points.map((p, i) => {
    const a = points[(i - 1 + n) % n];
    const b = points[(i + 1) % n];
    const inX = Math.sign(p[0] - a[0]);
    const inY = Math.sign(p[1] - a[1]);
    const outX = Math.sign(b[0] - p[0]);
    const outY = Math.sign(b[1] - p[1]);
    // The inward normal of a direction (dx, dy) is (-dy, dx).
    return [p[0] + by * (-inY - outY), p[1] + by * (inX + outX)];
  });
}

// Geometry of a tank shape, shared by every tank of that shape. Local
// coordinates have the middle of the shape's bounding box at the origin.
function tankShape(block) {
  const minX = Math.min(...block.cells.map((c) => c[0]));
  const minY = Math.min(...block.cells.map((c) => c[1]));
  const local = block.cells.map(([x, y]) => [x - minX, y - minY]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const key = local.map((c) => c.join('.')).join('_');
  const shape = cached(`tank:${key}`, () => {
    const bw = Math.max(...local.map((c) => c[0])) + 1;
    const bh = Math.max(...local.map((c) => c[1])) + 1;
    const ox = -bw / 2;
    const oy = -bh / 2;
    const edge = outline(local).map(([x, y]) => [x + ox, y + oy]);

    const rimShape = roundedShape(inset(edge, GAP), 0.2);
    rimShape.holes.push(roundedShape(inset(edge, GAP + RIM), 0.11));
    const rim = extrude(rimShape, 0.015, TANK_DEPTH - 0.015, 0.035);
    const plate = slab(inset(edge, GAP + 0.03), 0.17, 0.012, 0.05, 0);

    // One bar of water per cell, drawn bottom row first.
    const has = new Set(local.map(([x, y]) => `${x},${y}`));
    const pad = GAP + RIM * 0.55;
    const cells = local.map(([x, y]) => ({
      row: y,
      x0: x + ox + (has.has(`${x - 1},${y}`) ? 0 : pad),
      x1: x + 1 + ox - (has.has(`${x + 1},${y}`) ? 0 : pad),
      y0: y + oy + (has.has(`${x},${y - 1}`) ? 0 : pad),
      y1: y + 1 + oy - (has.has(`${x},${y + 1}`) ? 0 : pad),
    }));
    // Per row: where it starts, how many cells it has, and the stretches of
    // water surface across it.
    const rows = [];
    for (let y = 0; y < bh; y++) {
      const inRow = cells.filter((c) => c.row === y);
      const runs = [];
      for (const c of inRow) {
        const last = runs[runs.length - 1];
        if (last && Math.abs(last.x1 - c.x0) < 1e-6) last.x1 = c.x1;
        else runs.push({ x0: c.x0, x1: c.x1 });
      }
      rows.push({ base: y + oy, count: inRow.length, runs, top: Math.max(...inRow.map((c) => c.y1)) });
    }
    return { bw, bh, rim, plate, cells, rows, maxRuns: Math.max(...rows.map((r) => r.runs.length)) };
  });
  return { ...shape, minX, minY };
}

// A tank: a coloured rim round a dark back plate, with bars of water inside.
// `clip` hides whatever part of it is above the top of the well.
export function createTank(block, clip) {
  const shape = tankShape(block);
  const hex = COLORS[block.color];
  const clippingPlanes = [clip];
  const group = new THREE.Group();

  const rim = new THREE.Mesh(
    shape.rim,
    new THREE.MeshPhysicalMaterial({
      color: hex,
      roughness: 0.36,
      clearcoat: 0.8,
      clearcoatRoughness: 0.2,
      emissive: hex,
      emissiveIntensity: 0.1,
      envMap: environmentMap,
      envMapIntensity: 0.35,
      clippingPlanes,
      clipShadows: true,
    }),
  );
  rim.castShadow = true;
  rim.receiveShadow = true;

  const plate = new THREE.Mesh(
    shape.plate,
    new THREE.MeshStandardMaterial({ color: new THREE.Color(WELL).lerp(new THREE.Color(hex), 0.34), roughness: 0.75, envMap: environmentMap, envMapIntensity: 0.15, clippingPlanes }),
  );
  plate.receiveShadow = true;
  group.add(plate, rim);

  const waterMaterial = new THREE.MeshPhysicalMaterial({
    color: lighten(hex, 0.16),
    roughness: 0.14,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
    emissive: hex,
    emissiveIntensity: 0.32,
    envMap: environmentMap,
    envMapIntensity: 0.5,
    clippingPlanes,
  });
  const foamMaterial = new THREE.MeshStandardMaterial({ color: lighten(hex, 0.62), roughness: 0.3, emissive: hex, emissiveIntensity: 0.2, clippingPlanes });
  const unit = cached('unit-box', () => new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0));
  const depth = WATER_Z1 - WATER_Z0;
  const midZ = (WATER_Z0 + WATER_Z1) / 2;

  const cells = shape.cells.map((c) => {
    const mesh = new THREE.Mesh(unit, waterMaterial);
    mesh.position.set((c.x0 + c.x1) / 2, c.y0, midZ);
    mesh.scale.set(c.x1 - c.x0, 0.001, depth);
    mesh.visible = false;
    group.add(mesh);
    return { mesh, row: c.row, y0: c.y0, y1: c.y1 };
  });
  const foam = Array.from({ length: shape.maxRuns }, () => {
    const mesh = new THREE.Mesh(unit, foamMaterial);
    mesh.visible = false;
    group.add(mesh);
    return mesh;
  });

  return { group, rim, plate, cells, foam, rows: shape.rows, waterMaterial, foamMaterial, bw: shape.bw, bh: shape.bh, minX: shape.minX, minY: shape.minY, depth, midZ };
}

// -------------------------------------------------------------- bottles ----

const labelCache = new Map();

// A white disc with a number on it.
export function labelTexture(number) {
  if (!labelCache.has(number)) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(64, 64, 58, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(70, 45, 20, 0.22)';
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.font = "700 86px 'Fredoka', system-ui, sans-serif";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(number), 64, 70);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    labelCache.set(number, texture);
  }
  return labelCache.get(number);
}

function bottleTop(hex) {
  const neck = new THREE.CylinderGeometry(0.17, 0.21, 0.12, 18);
  neck.translate(0, BOTTLE_BODY_H + 0.05, 0);
  const nozzle = new THREE.CylinderGeometry(0.06, 0.08, 0.1, 12);
  nozzle.translate(0, BOTTLE_H - 0.04, 0);
  return mergeGeometries([
    paint(neck, NECK),
    box(0.52, 0.2, 0.42, 0.08, 0, BOTTLE_BODY_H + 0.2, 0, darken(hex, 0.08)),
    paint(nozzle, NECK),
  ]);
}

// A pump bottle standing on y = 0: a clear shell with coloured liquid inside,
// a cap, and a label showing how many cells of water are left in it.
export function createBottle(color, amount) {
  const hex = COLORS[color];
  const group = new THREE.Group();

  const liquidH = BOTTLE_BODY_H - 0.13;
  const liquid = new THREE.Mesh(
    cached('bottle-liquid', () => new RoundedBoxGeometry(BOTTLE_W - 0.14, liquidH, BOTTLE_D - 0.14, 3, 0.1).translate(0, liquidH / 2, 0)),
    new THREE.MeshStandardMaterial({ color: hex, roughness: 0.3, emissive: hex, emissiveIntensity: 0.4, envMap: environmentMap, envMapIntensity: 0.3 }),
  );
  liquid.position.y = 0.065;

  const shell = new THREE.Mesh(
    cached('bottle-shell', () => new RoundedBoxGeometry(BOTTLE_W, BOTTLE_BODY_H, BOTTLE_D, 4, 0.17).translate(0, BOTTLE_BODY_H / 2, 0)),
    new THREE.MeshPhysicalMaterial({
      color: lighten(hex, 0.7),
      transparent: true,
      opacity: 0.24,
      roughness: 0.08,
      clearcoat: 1,
      clearcoatRoughness: 0.06,
      envMap: environmentMap,
      envMapIntensity: 0.7,
      depthWrite: false,
    }),
  );
  shell.castShadow = true;
  shell.renderOrder = 1;

  const top = new THREE.Mesh(cached(`bottle-top:${color}`, () => bottleTop(hex)), plasticMaterial());
  top.castShadow = true;

  const label = new THREE.Mesh(
    cached('bottle-label', () => new THREE.PlaneGeometry(0.54, 0.54)),
    new THREE.MeshBasicMaterial({ map: labelTexture(amount), transparent: true, toneMapped: false }),
  );
  label.position.set(0, BOTTLE_BODY_H * 0.5, BOTTLE_D / 2 + 0.012);
  label.renderOrder = 2;

  group.add(liquid, top, shell, label);
  return { group, liquid, shell, top, label };
}

// ------------------------------------------------------------ the scene ----

// Everything that does not move: the well, the slot dock and the bottle rack.
// Returns { group, pads } where pads is the mesh of the slot backs, whose
// material colour is tinted when the slots run out.
export function createStage(layout) {
  const group = new THREE.Group();
  const { W, V, dock, rack } = layout;

  // The well: a dark tiled back and a pale frame round it.
  const backParts = [paint(slab(rectOutline(-W / 2 - 0.1, -0.1, W / 2 + 0.1, V + 0.1), 0.12, -0.14, 0.14, 0), WELL)];
  for (let y = 0; y < V; y++) {
    for (let x = 0; x < W; x++) {
      backParts.push(paint(slab(rectOutline(-W / 2 + x + 0.05, y + 0.05, -W / 2 + x + 0.95, y + 0.95), 0.12, 0, 0.012, 0), WELL_TILE));
    }
  }
  const back = new THREE.Mesh(mergeGeometries(backParts), matteMaterial());
  back.receiveShadow = true;
  group.add(back);

  const frameShape = roundedShape(rectOutline(-W / 2 - 0.4, -0.4, W / 2 + 0.4, V + 0.4), 0.4);
  frameShape.holes.push(roundedShape(rectOutline(-W / 2 - 0.05, -0.05, W / 2 + 0.05, V + 0.05), 0.13));
  const frame = new THREE.Mesh(paint(extrude(frameShape, -0.16, 0.84, 0.05), FRAME), plasticMaterial({ roughness: 0.55, clearcoat: 0.3 }));
  frame.castShadow = true;
  frame.receiveShadow = true;
  group.add(frame);

  // The dock: a panel with a recess behind every slot and a ledge to stand on.
  const dockMesh = new THREE.Mesh(
    mergeGeometries([
      paint(slab(rectOutline(dock.x0, dock.y0, dock.x1, dock.y1), 0.3, -0.1, 0.3, 0.03), PANEL),
      box(dock.x1 - dock.x0 - 0.2, 0.12, 0.86, 0.05, 0, layout.slotY - 0.06, 0.2 + 0.4, SHELF),
    ]),
    matteMaterial(),
  );
  dockMesh.castShadow = true;
  dockMesh.receiveShadow = true;
  group.add(dockMesh);

  const padParts = [];
  for (let i = 0; i < layout.slots; i++) {
    const x = layout.slotX(i);
    const half = layout.slotPitch / 2 - 0.07;
    padParts.push(paint(slab(rectOutline(x - half, layout.slotY + 0.02, x + half, dock.y1 - 0.1), 0.2, 0.2, 0.014, 0), SLOT));
  }
  const pads = new THREE.Mesh(mergeGeometries(padParts), matteMaterial());
  pads.receiveShadow = true;
  group.add(pads);

  // The rack: a back panel with a ledge under every row of bottles.
  const rackParts = [paint(slab(rectOutline(rack.x0, rack.y0, rack.x1, rack.y1), 0.3, -0.1, 0.24, 0.03), RACK)];
  for (let row = 0; row < layout.rows; row++) {
    rackParts.push(box(rack.x1 - rack.x0 - 0.24, 0.1, 0.82, 0.045, 0, layout.rowY(row) - 0.05, 0.14 + 0.4, PANEL));
  }
  const rackMesh = new THREE.Mesh(mergeGeometries(rackParts), matteMaterial());
  rackMesh.castShadow = true;
  rackMesh.receiveShadow = true;
  group.add(rackMesh);

  return { group, pads };
}
