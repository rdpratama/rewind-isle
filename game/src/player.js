// Rewind Isle's player: first-person movement with voxel collision. One
// job: turn keys and mouse into a body that walks, jumps and lands on the
// island's blocks, and never clips through them. Gravity is plain and
// strong; the twist lives in rewind.js, not here.

import * as THREE from 'three';

const HALF_W = 0.32; // half width of the player's body
const HEIGHT = 1.8; // body height in blocks
const EYE = 1.62; // eye height above the feet
const GRAVITY = 28;
const JUMP_SPEED = 9.6;
const WALK_SPEED = 5.2;
const SPRINT_SPEED = 7.8;

export class Player {
  constructor(world) {
    this.world = world;
    this.pos = new THREE.Vector3(world.spawn.x, world.spawn.y, world.spawn.z);
    this.vel = new THREE.Vector3(0, 0, 0);
    this.yaw = Math.PI * 0.25; // facing across the meadow, not at the edge
    this.pitch = -0.08;
    this.onGround = false;
    this.keys = new Set();
  }

  resetToSpawn() {
    this.pos.set(this.world.spawn.x, this.world.spawn.y, this.world.spawn.z);
    this.vel.set(0, 0, 0);
    this.yaw = Math.PI * 0.25;
    this.pitch = -0.08;
  }

  eyePos() {
    return new THREE.Vector3(this.pos.x, this.pos.y + EYE, this.pos.z);
  }

  /** Unit vector the player is looking along, from yaw and pitch. */
  lookDir() {
    const cp = Math.cos(this.pitch);
    return new THREE.Vector3(
      -Math.sin(this.yaw) * cp,
      Math.sin(this.pitch),
      -Math.cos(this.yaw) * cp,
    );
  }

  /** Whether the block at (x, y, z) is solid for collision. */
  solidAt(x, y, z) {
    return this.world.getBlock(Math.floor(x), Math.floor(y), Math.floor(z)) !== 0;
  }

  /** Whether the player's box at `p` overlaps any solid block. */
  collidesAt(p) {
    const x0 = p.x - HALF_W;
    const x1 = p.x + HALF_W;
    const y0 = p.y;
    const y1 = p.y + HEIGHT;
    const z0 = p.z - HALF_W;
    const z1 = p.z + HALF_W;
    for (let x = Math.floor(x0); x <= Math.floor(x1); x++) {
      for (let y = Math.floor(y0); y <= Math.floor(y1); y++) {
        for (let z = Math.floor(z0); z <= Math.floor(z1); z++) {
          if (this.solidAt(x, y, z)) return true;
        }
      }
    }
    return false;
  }

  update(dt) {
    const k = this.keys;
    const sprint = k.has('ShiftLeft') || k.has('ShiftRight');
    const speed = sprint ? SPRINT_SPEED : WALK_SPEED;
    // Wish direction on the ground plane, from yaw and the held keys.
    let fx = 0;
    let fz = 0;
    if (k.has('KeyW')) { fx += -Math.sin(this.yaw); fz += -Math.cos(this.yaw); }
    if (k.has('KeyS')) { fx += Math.sin(this.yaw); fz += Math.cos(this.yaw); }
    if (k.has('KeyA')) { fx += -Math.cos(this.yaw); fz += Math.sin(this.yaw); }
    if (k.has('KeyD')) { fx += Math.cos(this.yaw); fz += -Math.sin(this.yaw); }
    const len = Math.hypot(fx, fz);
    if (len > 0) {
      fx = (fx / len) * speed;
      fz = (fz / len) * speed;
    }
    this.vel.x = fx;
    this.vel.z = fz;
    this.vel.y -= GRAVITY * dt;
    if (this.vel.y < -32) this.vel.y = -32;
    if ((k.has('Space')) && this.onGround) {
      this.vel.y = JUMP_SPEED;
      this.onGround = false;
    }
    // Move one axis at a time and stop at the first solid block, so the
    // player slides along walls instead of sticking to them.
    this.onGround = false;
    const next = this.pos.clone();
    next.x += this.vel.x * dt;
    if (!this.collidesAt(next)) this.pos.x = next.x;
    next.set(this.pos.x, this.pos.y, this.pos.z);
    next.z += this.vel.z * dt;
    if (!this.collidesAt(next)) this.pos.z = next.z;
    next.set(this.pos.x, this.pos.y, this.pos.z);
    next.y += this.vel.y * dt;
    if (!this.collidesAt(next)) {
      this.pos.y = next.y;
    } else if (this.vel.y < 0) {
      // Landed: snap the feet onto the block top we hit.
      this.pos.y = Math.floor(next.y) + 1.001;
      this.vel.y = 0;
      this.onGround = true;
    } else {
      this.vel.y = 0;
    }
  }
}
