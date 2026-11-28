// Rewind Isle's twist: time rewind. Every block the player breaks or
// places is written into an edit log, and a snapshot of the whole game state
// is taken four times a second. Pressing R rewinds to the newest snapshot
// the player's echo charge can pay for: the edits after it are undone in
// reverse, the player is put back where they were, and anything collected
// inside the rewound seconds goes back into the rock. Mined blocks also
// leave a fading echo ghost where they were, so the twist is visible even
// before the player ever rewinds.

import * as THREE from 'three';
import { AIR, SHARD, BLOCKS } from './blocks.js';

export const REWIND_MAX_SECONDS = 8;
const SNAPSHOT_EVERY = 0.25;
const SNAPSHOT_KEEP = 10;
const CHARGE_PER_BLOCK = 0.4; // seconds of rewind earned per block mined
const GHOST_LIFE = 6; // seconds an echo ghost stays visible
const MAX_GHOSTS = 60;

export class RewindLog {
  constructor(scene) {
    this.scene = scene;
    this.ghosts = new THREE.Group();
    scene.add(this.ghosts);
    this.ghostList = []; // {mesh, born}
    this.edits = []; // {t, x, y, z, prev, next}, oldest first
    this.snapshots = []; // {t, pos, vel, yaw, pitch, shards, lives, mined, inventory}
    this.charge = 0; // seconds of rewind banked, 0..8
    this.lastSnapshot = -1;
    this.geo = new THREE.BoxGeometry(1.002, 1.002, 1.002);
  }

  now() {
    return this.clock;
  }

  /** The rewind clock is driven by main.js (game seconds, not wall time). */
  setClock(t) {
    this.clock = t;
  }

  /** Log one block change and leave its echo ghost behind. */
  recordEdit(x, y, z, prev, next) {
    const t = this.clock ?? 0;
    this.edits.push({ t, x, y, z, prev, next });
    if (prev !== AIR) this.spawnGhost(x, y, z, prev, t);
    // Forget edits older than any snapshot could rewind to.
    while (this.edits.length > 0 && this.edits[0].t < t - SNAPSHOT_KEEP - 1) this.edits.shift();
  }

  /** Mining earns echo charge: every block dug is a little more undo. */
  earnFromMine() {
    this.charge = Math.min(REWIND_MAX_SECONDS, this.charge + CHARGE_PER_BLOCK);
  }

  canRewind() {
    return this.charge >= 0.5 && this.snapshots.length > 0;
  }

  /** Take a snapshot of the full game state (called on a timer by main.js). */
  snapshot(game, player) {
    const t = this.clock ?? 0;
    if (t - this.lastSnapshot < SNAPSHOT_EVERY) return;
    this.lastSnapshot = t;
    this.snapshots.push({
      t,
      pos: { x: player.pos.x, y: player.pos.y, z: player.pos.z },
      vel: { x: player.vel.x, y: player.vel.y, z: player.vel.z },
      yaw: player.yaw,
      pitch: player.pitch,
      shards: game.shards,
      lives: game.lives,
      mined: game.mined,
      inventory: { ...game.inventory },
    });
    while (this.snapshots.length > 0 && this.snapshots[0].t < t - SNAPSHOT_KEEP) this.snapshots.shift();
  }

  /**
   * Rewind as far back as the banked charge pays for (at most 8 seconds).
   * Returns {seconds, editsReverted} or null when there is nothing to undo.
   * `game` is mutated back to the snapshot's state; the world blocks are
   * restored by undoing the edit log.
   */
  rewind(world, player, game) {
    if (!this.canRewind()) return null;
    const t = this.clock ?? 0;
    const seconds = Math.min(this.charge, REWIND_MAX_SECONDS);
    const target = t - seconds;
    // Newest snapshot at or before the target; fall back to the oldest we
    // hold when the charge reaches further back than our snapshots.
    let snap = this.snapshots[0];
    for (const s of this.snapshots) {
      if (s.t <= target) snap = s;
      else break;
    }
    const actualSeconds = t - snap.t;
    // Undo every edit after the snapshot, newest first, without logging
    // the undo itself as a new edit.
    let editsReverted = 0;
    for (let i = this.edits.length - 1; i >= 0; i--) {
      const e = this.edits[i];
      if (e.t <= snap.t) break;
      world.setBlock(e.x, e.y, e.z, e.prev, true);
      editsReverted++;
    }
    this.edits = this.edits.filter((e) => e.t <= snap.t);
    this.snapshots = this.snapshots.filter((s) => s.t <= snap.t);
    // Echoes of blocks that are back in the rock now vanish with them.
    for (const g of this.ghostList) {
      if (g.born > snap.t) {
        this.ghosts.remove(g.mesh);
        g.mesh.material.dispose();
        g.dead = true;
      }
    }
    this.ghostList = this.ghostList.filter((g) => !g.dead);
    // Restore the player and the game state from the snapshot.
    player.pos.set(snap.pos.x, snap.pos.y, snap.pos.z);
    player.vel.set(snap.vel.x, snap.vel.y, snap.vel.z);
    player.yaw = snap.yaw;
    player.pitch = snap.pitch;
    game.shards = snap.shards;
    game.lives = snap.lives;
    game.mined = snap.mined;
    game.inventory = { ...snap.inventory };
    this.charge = Math.max(0, this.charge - actualSeconds);
    this.lastSnapshot = snap.t;
    return { seconds: actualSeconds, editsReverted };
  }

  /** A translucent echo of a mined block, fading out over GHOST_LIFE. */
  spawnGhost(x, y, z, blockId, born) {
    if (this.ghostList.length >= MAX_GHOSTS) {
      const old = this.ghostList.shift();
      this.ghosts.remove(old.mesh);
      old.mesh.material.dispose();
    }
    const color = new THREE.Color(BLOCKS[blockId]?.colors[0] ?? 0xffffff);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.geo, mat);
    mesh.position.set(x + 0.5, y + 0.5, z + 0.5);
    this.ghosts.add(mesh);
    this.ghostList.push({ mesh, born: born ?? this.clock ?? 0 });
  }

  /** Fade ghosts with age; called every frame. */
  update() {
    const t = this.clock ?? 0;
    for (const g of this.ghostList) {
      const age = t - g.born;
      if (age >= GHOST_LIFE) {
        this.ghosts.remove(g.mesh);
        g.mesh.material.dispose();
        g.dead = true;
      } else {
        g.mesh.material.opacity = 0.45 * (1 - age / GHOST_LIFE);
      }
    }
    if (this.ghostList.some((g) => g.dead)) {
      this.ghostList = this.ghostList.filter((g) => !g.dead);
    }
  }

  /** Clear every ghost (used on restart). */
  clear() {
    for (const g of this.ghostList) {
      this.ghosts.remove(g.mesh);
      g.mesh.material.dispose();
    }
    this.ghostList = [];
    this.edits = [];
    this.snapshots = [];
    this.charge = 0;
    this.lastSnapshot = -1;
  }
}
