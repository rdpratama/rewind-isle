// Rewind Isle's world: one floating island of voxels, its terrain, its
// meshing, and the raycast that lets the player mine and place. The island
// is a 48 x 48 column grid, at most 24 blocks high, held in a flat
// Uint8Array. Terrain is deterministic from a seed: rolling hills, a sand
// rim, sky-pine trees, emberstone flecks, and exactly 8 starshard crystals
// buried in the stone for the player to hunt.

import * as THREE from 'three';
import { AIR, GRASS, DIRT, STONE, SAND, WOOD, LEAVES, SHARD, EMBER, BLOCKS } from './blocks.js';
import { fbm2D, makeRng } from './noise.js';

export const WORLD_W = 48;
export const WORLD_D = 48;
export const WORLD_H = 24;
export const CHUNK = 16;
export const SHARD_GOAL = 8;

const indexOf = (x, y, z) => (y * WORLD_D + z) * WORLD_W + x;

// Face table: for each of the 6 faces, the outward normal, the neighbour
// offset, the brightness baked into its vertices, and the 4 corners (in
// block-local 0..1 space, wound so the face points outward).
const FACES = [
  { n: [1, 0, 0], d: [1, 0, 0], b: 0.8, c: [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]] },
  { n: [-1, 0, 0], d: [-1, 0, 0], b: 0.8, c: [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]] },
  { n: [0, 1, 0], d: [0, 1, 0], b: 1.0, c: [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]] },
  { n: [0, -1, 0], d: [0, -1, 0], b: 0.55, c: [[0, 0, 1], [0, 0, 0], [1, 0, 0], [1, 0, 1]] },
  { n: [0, 0, 1], d: [0, 0, 1], b: 0.68, c: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { n: [0, 0, -1], d: [0, 0, -1], b: 0.68, c: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]] },
];

export class World {
  constructor(seed = 7) {
    this.seed = seed;
    this.data = new Uint8Array(WORLD_W * WORLD_H * WORLD_D);
    this.shards = []; // {x, y, z} of every starshard block still in the rock
    this.spawn = { x: WORLD_W / 2 + 0.5, y: 16, z: WORLD_D / 2 + 0.5 };
    this.group = new THREE.Group();
    this.chunkMeshes = new Map();
    this.onEdit = null; // (x, y, z, prev, next) — main.js wires the rewind log here
    this.generate();
  }

  inBounds(x, y, z) {
    return x >= 0 && x < WORLD_W && y >= 0 && y < WORLD_H && z >= 0 && z < WORLD_D;
  }

  getBlock(x, y, z) {
    if (!this.inBounds(x, y, z)) return AIR;
    return this.data[indexOf(x, y, z)];
  }

  /** Raw set with no logging and no remesh (used while generating). */
  rawSet(x, y, z, id) {
    if (!this.inBounds(x, y, z)) return;
    this.data[indexOf(x, y, z)] = id;
  }

  /** Player-facing set: logs the edit, remeshes the touched chunk. */
  setBlock(x, y, z, id, silent = false) {
    if (!this.inBounds(x, y, z)) return false;
    const prev = this.data[indexOf(x, y, z)];
    if (prev === id) return false;
    this.data[indexOf(x, y, z)] = id;
    if (id === SHARD) this.shards.push({ x, y, z });
    else if (prev === SHARD) this.shards = this.shards.filter((s) => !(s.x === x && s.y === y && s.z === z));
    if (!silent && this.onEdit) this.onEdit(x, y, z, prev, id);
    this.remeshChunk(Math.floor(x / CHUNK), Math.floor(z / CHUNK));
    return true;
  }

  /** Height of the top solid block in a column, or -1 when empty. */
  columnTop(x, z) {
    for (let y = WORLD_H - 1; y >= 0; y--) {
      if (this.getBlock(x, y, z) !== AIR) return y;
    }
    return -1;
  }

  generate() {
    const rng = makeRng(this.seed * 7919 + 13);
    const cx = WORLD_W / 2;
    const cz = WORLD_D / 2;
    // Terrain: rolling hills that sink toward the island's rim, so the edge
    // falls away into sky and the rim wears a sand beach.
    for (let x = 0; x < WORLD_W; x++) {
      for (let z = 0; z < WORLD_D; z++) {
        const dx = (x - cx) / cx;
        const dz = (z - cz) / cz;
        const r = Math.sqrt(dx * dx + dz * dz);
        const falloff = Math.max(0, 1 - Math.pow(r, 2.2));
        const hills = fbm2D(x * 0.09, z * 0.09, this.seed, 4);
        const top = Math.floor(4 + hills * 6 * falloff + falloff * 3);
        if (top < 1) continue;
        const rim = r > 0.82;
        for (let y = 0; y <= top; y++) {
          let id = STONE;
          if (y === top) id = rim ? SAND : GRASS;
          else if (y >= top - 2) id = rim ? SAND : DIRT;
          this.rawSet(x, y, z, id);
        }
        // Sky-pines on the grass, clear of the centre spawn.
        if (!rim && this.getBlock(x, top, z) === GRASS && rng() < 0.045 && Math.abs(x - cx) + Math.abs(z - cz) > 6) {
          const h = 3 + Math.floor(rng() * 2);
          for (let y = top + 1; y <= top + h; y++) this.rawSet(x, y, z, WOOD);
          for (let ly = top + h - 1; ly <= top + h + 1; ly++) {
            for (let ox = -1; ox <= 1; ox++) {
              for (let oz = -1; oz <= 1; oz++) {
                if (ox === 0 && oz === 0 && ly <= top + h) continue;
                if (Math.abs(ox) === 1 && Math.abs(oz) === 1 && rng() < 0.5) continue;
                if (this.getBlock(x + ox, ly, z + oz) === AIR) this.rawSet(x + ox, ly, z + oz, LEAVES);
              }
            }
          }
          if (this.getBlock(x, top + h + 2, z) === AIR) this.rawSet(x, top + h + 2, z, LEAVES);
        }
      }
    }
    // Emberstone flecks deep in the stone, and the 8 starshards: buried
    // 2-5 blocks under the surface, spread across the island, never under
    // the spawn clearing so the player must explore to find them.
    for (let i = 0; i < 90; i++) {
      const x = 2 + Math.floor(rng() * (WORLD_W - 4));
      const z = 2 + Math.floor(rng() * (WORLD_D - 4));
      const top = this.columnTop(x, z);
      if (top < 6) continue;
      const y = 2 + Math.floor(rng() * Math.max(1, top - 4));
      if (this.getBlock(x, y, z) === STONE) this.rawSet(x, y, z, EMBER);
    }
    let placed = 0;
    let guard = 0;
    while (placed < SHARD_GOAL && guard++ < 4000) {
      const x = 3 + Math.floor(rng() * (WORLD_W - 6));
      const z = 3 + Math.floor(rng() * (WORLD_D - 6));
      if (Math.abs(x - cx) + Math.abs(z - cz) < 5) continue;
      const top = this.columnTop(x, z);
      if (top < 5) continue;
      const y = top - 2 - Math.floor(rng() * 3);
      if (this.getBlock(x, y, z) !== STONE) continue;
      if (this.shards.some((s) => Math.abs(s.x - x) + Math.abs(s.z - z) < 6)) continue;
      this.rawSet(x, y, z, SHARD);
      this.shards.push({ x, y, z });
      placed++;
    }
    // Spawn on the meadow at the island's heart.
    const sx = Math.floor(cx);
    const sz = Math.floor(cz);
    this.spawn = { x: sx + 0.5, y: this.columnTop(sx, sz) + 1.01, z: sz + 0.5 };
    this.remeshAll();
  }

  remeshAll() {
    for (let cx = 0; cx < WORLD_W / CHUNK; cx++) {
      for (let cz = 0; cz < WORLD_D / CHUNK; cz++) this.remeshChunk(cx, cz);
    }
  }

  remeshChunk(cx, cz) {
    const key = `${cx},${cz}`;
    const old = this.chunkMeshes.get(key);
    if (old) {
      this.group.remove(old);
      old.geometry.dispose();
      old.material.dispose();
    }
    const positions = [];
    const colors = [];
    const indices = [];
    const color = new THREE.Color();
    const x0 = cx * CHUNK;
    const z0 = cz * CHUNK;
    const x1 = Math.min(WORLD_W, x0 + CHUNK);
    const z1 = Math.min(WORLD_D, z0 + CHUNK);
    for (let x = x0; x < x1; x++) {
      for (let z = z0; z < z1; z++) {
        for (let y = 0; y < WORLD_H; y++) {
          const id = this.getBlock(x, y, z);
          if (id === AIR) continue;
          const def = BLOCKS[id];
          for (let f = 0; f < 6; f++) {
            const face = FACES[f];
            const nid = this.getBlock(x + face.d[0], y + face.d[1], z + face.d[2]);
            if (nid !== AIR) continue;
            const faceColor = def.colors[f === 2 ? 0 : f === 3 ? 1 : 2];
            color.setHex(faceColor);
            // Starshards and emberstone read as glowing: full bright, no
            // face shading, so they catch the eye through the rock face.
            const bright = def.glow ? 1.0 : face.b;
            const base = positions.length / 3;
            for (const c of face.c) {
              positions.push(x + c[0], y + c[1], z + c[2]);
              colors.push(color.r * bright, color.g * bright, color.b * bright);
            }
            indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
          }
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeBoundingSphere();
    // Unlit on purpose: the baked per-face brightness IS the shading, so the
    // island reads the same on every renderer (and in every screenshot).
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.matrixAutoUpdate = false;
    this.group.add(mesh);
    this.chunkMeshes.set(key, mesh);
  }

  /**
   * Voxel raycast (Amanatides & Woo DDA) from `origin` along `dir`, up to
   * maxDist. Returns the hit block and the face normal, or null.
   */
  raycast(origin, dir, maxDist = 6) {
    let x = Math.floor(origin.x);
    let y = Math.floor(origin.y);
    let z = Math.floor(origin.z);
    const stepX = dir.x > 0 ? 1 : -1;
    const stepY = dir.y > 0 ? 1 : -1;
    const stepZ = dir.z > 0 ? 1 : -1;
    const tDeltaX = dir.x !== 0 ? Math.abs(1 / dir.x) : Infinity;
    const tDeltaY = dir.y !== 0 ? Math.abs(1 / dir.y) : Infinity;
    const tDeltaZ = dir.z !== 0 ? Math.abs(1 / dir.z) : Infinity;
    let tMaxX = dir.x !== 0 ? (dir.x > 0 ? x + 1 - origin.x : origin.x - x) * tDeltaX : Infinity;
    let tMaxY = dir.y !== 0 ? (dir.y > 0 ? y + 1 - origin.y : origin.y - y) * tDeltaY : Infinity;
    let tMaxZ = dir.z !== 0 ? (dir.z > 0 ? z + 1 - origin.x : origin.z - z) * tDeltaZ : Infinity;
    let nx = 0;
    let ny = 0;
    let nz = 0;
    let t = 0;
    for (let i = 0; i < 128; i++) {
      if (tMaxX < tMaxY && tMaxX < tMaxZ) {
        x += stepX;
        t = tMaxX;
        tMaxX += tDeltaX;
        nx = -stepX; ny = 0; nz = 0;
      } else if (tMaxY < tMaxZ) {
        y += stepY;
        t = tMaxY;
        tMaxY += tDeltaY;
        nx = 0; ny = -stepY; nz = 0;
      } else {
        z += stepZ;
        t = tMaxZ;
        tMaxZ += tDeltaZ;
        nx = 0; ny = 0; nz = -stepZ;
      }
      if (t > maxDist) return null;
      const id = this.getBlock(x, y, z);
      if (id !== AIR) return { x, y, z, nx, ny, nz, id, dist: t };
    }
    return null;
  }
}
