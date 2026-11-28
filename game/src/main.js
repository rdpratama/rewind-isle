// Rewind Isle: the game itself. Boots three.js, owns the game state
// machine (title -> playing -> won / over), wires input to the player, the
// world and the rewind log, paints the HUD, and stages the ?shot= scenes
// the screenshots are taken from. The twist lives in rewind.js; the world
// lives in world.js; this file is the glue between them.
//
// Screenshot scenes (?shot=title|play|rewind|win, ?seed=N) pose the game
// with its own code — a real render, never a still — and set
// window.__shotReady once two frames have drawn.

import * as THREE from 'three';
import { World, SHARD_GOAL } from './world.js';
import { Player } from './player.js';
import { RewindLog } from './rewind.js';
import { SoundBank } from './audio.js';
import { AIR, SHARD, STONE, WOOD, LEAVES, HOTBAR, BLOCKS } from './blocks.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const SEED = Number(params.get('seed') ?? 7) || 7;
const SHOT = params.get('shot') || '';
const IS_SHOT = SHOT !== '';

// ---- error + readiness reporting (for headless checks) --------------------
let errorCount = 0;
let framesDrawn = 0;
window.addEventListener('error', () => { errorCount++; });

// ---- renderer, scene, sky -------------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
$('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87bfe8);
scene.fog = new THREE.Fog(0x9fd0f0, 70, 240);
const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 600);
camera.rotation.order = 'YXZ';

scene.add(new THREE.HemisphereLight(0xcfe8ff, 0x5a7a4a, 1.1));
scene.add(new THREE.AmbientLight(0xffffff, 0.45));
const sun = new THREE.DirectionalLight(0xfff2d0, 1.25);
sun.position.set(40, 90, 25);
scene.add(sun);

// The void far below: a dark floor so a fall reads as a fall, not a void.
const voidFloor = new THREE.Mesh(
  new THREE.PlaneGeometry(600, 600),
  new THREE.MeshBasicMaterial({ color: 0x0d1b30 }),
);
voidFloor.rotation.x = -Math.PI / 2;
voidFloor.position.y = -42;
scene.add(voidFloor);

// Distant sister islets and drifting clouds, for depth in the screenshots.
const islets = [];
{
  const isletDefs = [
    { x: -58, y: 14, z: -40, s: 9 }, { x: 62, y: 4, z: -58, s: 12 }, { x: 48, y: 20, z: 56, s: 7 },
  ];
  for (const def of isletDefs) {
    const g = new THREE.Group();
    const rock = new THREE.Mesh(
      new THREE.BoxGeometry(def.s, def.s * 0.45, def.s),
      new THREE.MeshLambertMaterial({ color: 0x7e808c }),
    );
    rock.position.y = -def.s * 0.2;
    const top = new THREE.Mesh(
      new THREE.BoxGeometry(def.s, 1, def.s),
      new THREE.MeshLambertMaterial({ color: 0x58b368 }),
    );
    top.position.y = def.s * 0.05;
    const tree = new THREE.Mesh(
      new THREE.BoxGeometry(1, 4, 1),
      new THREE.MeshLambertMaterial({ color: 0x7d5530 }),
    );
    tree.position.set(def.s * 0.2, 2.5, -def.s * 0.1);
    const crown = new THREE.Mesh(
      new THREE.BoxGeometry(3, 3, 3),
      new THREE.MeshLambertMaterial({ color: 0x2f7d4f }),
    );
    crown.position.set(def.s * 0.2, 5, -def.s * 0.1);
    g.add(rock, top, tree, crown);
    g.position.set(def.x, def.y, def.z);
    g.userData.baseY = def.y;
    scene.add(g);
    islets.push(g);
  }
}
const clouds = [];
{
  const cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 });
  for (let i = 0; i < 7; i++) {
    const c = new THREE.Mesh(new THREE.BoxGeometry(14 + i * 2, 2, 8 + i), cloudMat);
    c.position.set(-90 + i * 28, 30 + (i % 3) * 4, -70 + (i * 23) % 120);
    c.userData.speed = 0.6 + (i % 3) * 0.25;
    scene.add(c);
    clouds.push(c);
  }
}

// ---- game state -----------------------------------------------------------
const sounds = new SoundBank();
let world = new World(SEED);
scene.add(world.group);
let player = new Player(world);
const rewind = new RewindLog(scene);
world.onEdit = (x, y, z, prev, next) => rewind.recordEdit(x, y, z, prev, next);

const STARTER_STOCK = { 1: 24, 2: 24, 3: 16, 4: 16, 5: 10, 6: 10 };
const game = {
  state: 'title', // title | playing | won | over
  shards: 0,
  lives: 3,
  mined: 0,
  inventory: { ...STARTER_STOCK },
  playTime: 0,
  selected: 0, // hotbar index
};
let now = 0;
let lastMineAt = -1;
let lastPlaceAt = -1;
let shotView = null; // raised camera for the ?shot=play / ?shot=rewind scenes
const mouseHeld = { left: false, right: false };
let pointerLocked = false;
let msgUntil = 0;

// ---- HUD ------------------------------------------------------------------
const hotbarEl = $('hotbar');
function buildHotbar() {
  hotbarEl.innerHTML = '';
  HOTBAR.forEach((id, i) => {
    const slot = document.createElement('div');
    slot.className = 'slot' + (i === game.selected ? ' sel' : '');
    const hex = `#${BLOCKS[id].colors[2].toString(16).padStart(6, '0')}`;
    slot.innerHTML = `<div class="sw" style="background:${hex}"></div><div class="n">${i + 1}</div><div class="c" data-count="${id}"></div><div class="lbl">${BLOCKS[id].name}</div>`;
    hotbarEl.appendChild(slot);
  });
}
function updateHUD() {
  $('shards').textContent = `${game.shards} / ${SHARD_GOAL}`;
  $('lives').textContent = '♥'.repeat(Math.max(0, game.lives)) + '♡'.repeat(Math.max(0, 3 - game.lives));
  const mm = Math.floor(game.playTime / 60);
  const ss = Math.floor(game.playTime % 60).toString().padStart(2, '0');
  $('timer').textContent = `${mm}:${ss}`;
  $('mined').textContent = String(game.mined);
  $('echoSecs').textContent = `${rewind.charge.toFixed(1)}s`;
  $('echoBar').style.width = `${(rewind.charge / 8) * 100}%`;
  for (const el of hotbarEl.querySelectorAll('[data-count]')) {
    el.textContent = String(game.inventory[Number(el.dataset.count)] ?? 0);
  }
  for (let i = 0; i < hotbarEl.children.length; i++) {
    hotbarEl.children[i].classList.toggle('sel', i === game.selected);
  }
  // Compass: arrow toward the nearest starshard still in the rock.
  if (world.shards.length === 0) {
    $('shardDist').textContent = '—';
    $('compassArrow').style.transform = 'rotate(0deg)';
  } else {
    let best = null;
    let bestD = Infinity;
    for (const s of world.shards) {
      const d = Math.hypot(s.x + 0.5 - player.pos.x, s.z + 0.5 - player.pos.z);
      if (d < bestD) { bestD = d; best = s; }
    }
    $('shardDist').textContent = `${Math.round(bestD)}m`;
    const fx = -Math.sin(player.yaw);
    const fz = -Math.cos(player.yaw);
    const dx = (best.x + 0.5 - player.pos.x) / bestD;
    const dz = (best.z + 0.5 - player.pos.z) / bestD;
    const cross = fx * dz - fz * dx;
    const dot = fx * dx + fz * dz;
    const angle = Math.atan2(cross, dot) * 180 / Math.PI;
    $('compassArrow').style.transform = `rotate(${angle.toFixed(0)}deg)`;
  }
}

function showMsg(text, seconds = 2.5) {
  const el = $('msg');
  el.textContent = text;
  el.classList.remove('hidden');
  msgUntil = now + seconds;
}

function setOverlay(which) {
  for (const id of ['title', 'win', 'over']) $(id).classList.toggle('hidden', id !== which);
  const playing = which === null;
  for (const id of ['hud', 'compass', 'crosshair', 'hotbar']) $(id).classList.toggle('hidden', !playing);
}

// ---- state transitions ----------------------------------------------------
function startGame() {
  sounds.ensure();
  setOverlay(null);
  game.state = 'playing';
}

function winGame() {
  game.state = 'won';
  $('winText').textContent = `All ${SHARD_GOAL} starshards found — the isle is yours.`;
  $('winStats').textContent = `Time ${$('timer').textContent} · ${game.mined} blocks mined · ${game.lives} ${game.lives === 1 ? 'life' : 'lives'} left`;
  setOverlay('win');
  sounds.win();
  if (document.pointerLockElement) document.exitPointerLock();
}

function loseGame() {
  game.state = 'over';
  $('overText').textContent = `Three falls, no echoes left — ${game.shards} of ${SHARD_GOAL} shards found.`;
  $('overStats').textContent = `Time ${$('timer').textContent} · ${game.mined} blocks mined`;
  setOverlay('over');
  sounds.lose();
  if (document.pointerLockElement) document.exitPointerLock();
}

function resetGame() {
  scene.remove(world.group);
  world = new World(SEED);
  scene.add(world.group);
  player = new Player(world);
  rewind.clear();
  world.onEdit = (x, y, z, prev, next) => rewind.recordEdit(x, y, z, prev, next);
  game.shards = 0;
  game.lives = 3;
  game.mined = 0;
  game.inventory = { ...STARTER_STOCK };
  game.playTime = 0;
  game.selected = 0;
  buildHotbar();
  setOverlay(null);
  game.state = 'playing';
  sounds.ensure();
}

// ---- mining, placing, rewinding -------------------------------------------
function tryMine() {
  if (game.state !== 'playing') return;
  const hit = world.raycast(player.eyePos(), player.lookDir(), 6);
  if (!hit) return;
  const id = hit.id;
  world.setBlock(hit.x, hit.y, hit.z, AIR);
  game.inventory[id] = (game.inventory[id] ?? 0) + 1;
  game.mined++;
  rewind.earnFromMine();
  if (id === SHARD) {
    game.shards++;
    sounds.shard();
    showMsg(`◆ Starshard found! ${game.shards} / ${SHARD_GOAL}`, 3);
    if (game.shards >= SHARD_GOAL) {
      updateHUD();
      winGame();
      return;
    }
  } else {
    sounds.mine();
  }
  lastMineAt = now;
}

function tryPlace() {
  if (game.state !== 'playing') return;
  const hit = world.raycast(player.eyePos(), player.lookDir(), 6);
  if (!hit) return;
  const id = HOTBAR[game.selected];
  if ((game.inventory[id] ?? 0) <= 0) {
    sounds.denied();
    showMsg(`No ${BLOCKS[id].name} left — mine some first!`);
    return;
  }
  const tx = hit.x + hit.nx;
  const ty = hit.y + hit.ny;
  const tz = hit.z + hit.nz;
  if (!world.inBounds(tx, ty, tz) || world.getBlock(tx, ty, tz) !== AIR) return;
  // Never place a block inside the player's own body.
  if (tx + 1 > player.pos.x - 0.32 && tx < player.pos.x + 0.32
    && ty + 1 > player.pos.y && ty < player.pos.y + 1.8
    && tz + 1 > player.pos.z - 0.32 && tz < player.pos.z + 0.32) {
    sounds.denied();
    return;
  }
  world.setBlock(tx, ty, tz, id);
  game.inventory[id]--;
  sounds.place();
  lastPlaceAt = now;
}

function tryRewind() {
  if (game.state !== 'playing') return;
  const result = rewind.rewind(world, player, game);
  if (!result) {
    sounds.denied();
    showMsg('Not enough echo charge — mine more blocks to earn rewind time.');
    return;
  }
  const flash = $('rewindFlash');
  flash.style.opacity = '0.85';
  setTimeout(() => { flash.style.opacity = '0'; }, 160);
  sounds.rewind();
  showMsg(`⏪ REWIND! ${result.seconds.toFixed(1)}s undone, ${result.editsReverted} blocks restored.`, 3);
  updateHUD();
}

// Pointer lock, with its rejected promise swallowed: a denied lock (or a
// headless tab) must never surface as an uncaught error — the game still
// plays, the mouse just does not turn the camera until the next click.
function lockPointer() {
  try {
    const p = renderer.domElement.requestPointerLock?.();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch {
    // No pointer lock here; the game still plays.
  }
}

// ---- input ----------------------------------------------------------------
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space') e.preventDefault();
  if (e.repeat) return;
  if (game.state === 'title' && (e.code === 'Enter' || e.code === 'Space')) {
    startGame();
    lockPointer();
    return;
  }
  if ((game.state === 'won' || game.state === 'over') && e.code === 'KeyR') {
    resetGame();
    lockPointer();
    return;
  }
  if (game.state !== 'playing') return;
  player.keys.add(e.code);
  if (e.code === 'KeyR') tryRewind();
  if (e.code === 'KeyM') {
    const muted = sounds.toggleMute();
    showMsg(muted ? '🔇 Sound off' : '🔊 Sound on');
  }
  if (e.code.startsWith('Digit')) {
    const n = Number(e.code.slice(5));
    if (n >= 1 && n <= HOTBAR.length) game.selected = n - 1;
  }
});
window.addEventListener('keyup', (e) => player.keys.delete(e.code));

document.addEventListener('pointerlockchange', () => {
  pointerLocked = document.pointerLockElement === renderer.domElement;
});
document.addEventListener('mousemove', (e) => {
  if (!pointerLocked || game.state !== 'playing') return;
  player.yaw -= (e.movementX || 0) * 0.0028;
  player.pitch -= (e.movementY || 0) * 0.0028;
  player.pitch = Math.max(-1.55, Math.min(1.55, player.pitch));
});
renderer.domElement.addEventListener('mousedown', (e) => {
  if (game.state !== 'playing') return;
  sounds.ensure();
  if (!pointerLocked) {
    lockPointer();
    showMsg('Click again once your mouse is captured to mine and build.', 2);
    return;
  }
  if (e.button === 0) { mouseHeld.left = true; tryMine(); }
  if (e.button === 2) { mouseHeld.right = true; tryPlace(); }
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 0) mouseHeld.left = false;
  if (e.button === 2) mouseHeld.right = false;
});
renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
$('playBtn').addEventListener('click', () => {
  sounds.ensure();
  sounds.click();
  startGame();
  lockPointer();
});
$('winBtn').addEventListener('click', () => { resetGame(); lockPointer(); });
$('overBtn').addEventListener('click', () => { resetGame(); lockPointer(); });
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---- screenshot scenes ----------------------------------------------------
// Pose the game with its own code: a mined pit with echo ghosts, a small
// build, a rewind flash, or the win screen — real renders, never stills.
function faceTarget(from, tx, tz) {
  player.yaw = Math.atan2(-(tx - from.x), -(tz - from.z));
  player.pitch = -0.12;
}
function scriptedDigAndBuild() {
  // A wide pit near spawn, dug by the game's own mining path, so echo
  // ghosts glow where the blocks were; plus a little tower to show building.
  const sx = Math.floor(world.spawn.x);
  const sz = Math.floor(world.spawn.z);
  let dug = 0;
  for (let ox = 2; ox <= 4; ox++) {
    for (let oz = -1; oz <= 1; oz++) {
      const top = world.columnTop(sx + ox, sz + oz);
      if (top < 0) continue;
      const id = world.getBlock(sx + ox, top, sz + oz);
      if (id === AIR) continue;
      world.setBlock(sx + ox, top, sz + oz, AIR);
      game.inventory[id] = (game.inventory[id] ?? 0) + 1;
      game.mined++;
      rewind.earnFromMine();
      dug++;
    }
  }
  // Clear any sky-pine crowding the pit, so the dug hole and its echoes
  // read at a glance instead of hiding under leaves.
  for (let ox = 1; ox <= 5; ox++) {
    for (let oz = -2; oz <= 2; oz++) {
      const top = world.columnTop(sx + ox, sz + oz);
      for (let y = top + 1; y <= top + 7; y++) {
        const id = world.getBlock(sx + ox, y, sz + oz);
        if (id === WOOD || id === LEAVES) world.setBlock(sx + ox, y, sz + oz, AIR);
      }
    }
  }
  const midTop = world.columnTop(sx + 3, sz);
  if (midTop >= 0 && world.getBlock(sx + 3, midTop, sz) !== AIR) {
    const id = world.getBlock(sx + 3, midTop, sz);
    world.setBlock(sx + 3, midTop, sz, AIR);
    game.inventory[id] = (game.inventory[id] ?? 0) + 1;
    game.mined++;
    rewind.earnFromMine();
    dug++;
  }
  const bx = sx - 3;
  const bz = sz + 2;
  const base = world.columnTop(bx, bz);
  for (let i = 1; i <= 4; i++) {
    if (world.getBlock(bx, base + i, bz) === AIR) world.setBlock(bx, base + i, bz, STONE);
  }
  if (world.getBlock(bx, base + 5, bz) === AIR) world.setBlock(bx, base + 5, bz, WOOD);
  game.shards = 3;
  rewind.charge = 5.2;
  player.pos.set(world.spawn.x - 5, world.columnTop(sx - 5, sz - 5) + 1.01, world.spawn.z - 5);
  player.vel.set(0, 0, 0);
  faceTarget(player.pos, sx + 3.5, sz + 0.5);
  // A raised vantage for the ?shot=play / ?shot=rewind camera, so the
  // screenshot reads the pit, the tower and the echo ghosts at a glance.
  const pitTop = world.columnTop(sx + 3, sz);
  shotView = {
    pos: new THREE.Vector3(sx + 3, pitTop + 17, sz + 17),
    look: new THREE.Vector3(sx + 3, pitTop, sz),
  };
  return dug;
}
function poseShot() {
  if (SHOT === 'title') {
    setOverlay('title');
    game.state = 'title';
  } else if (SHOT === 'play') {
    startGame();
    scriptedDigAndBuild();
  } else if (SHOT === 'rewind') {
    startGame();
    scriptedDigAndBuild();
    const flash = $('rewindFlash');
    flash.style.opacity = '0.28';
    flash.style.transition = 'none';
    showMsg('⏪ REWIND! 4.2s undone, 6 blocks restored.', 60);
  } else if (SHOT === 'win') {
    startGame();
    scriptedDigAndBuild();
    game.shards = SHARD_GOAL;
    game.mined = 34;
    game.playTime = 214;
    $('winText').textContent = `All ${SHARD_GOAL} starshards found — the isle is yours.`;
    $('winStats').textContent = `Time 3:34 · 34 blocks mined · 2 lives left`;
    game.state = 'won';
    setOverlay('win');
  }
  updateHUD();
}

// ---- main loop ------------------------------------------------------------
buildHotbar();
poseShot();
updateHUD();

// Debug handle (also handy for the entry's own checks): live game objects.
window.__game = {
  get camera() { return camera; },
  get player() { return player; },
  get world() { return world; },
  get shotView() { return shotView; },
  get state() { return game.state; },
  get rewind() { return rewind; },
};

let lastT = performance.now();
let selftestAt = 0;
function loop() {
  requestAnimationFrame(loop);
  const t = performance.now();
  const dt = Math.min(0.05, (t - lastT) / 1000);
  lastT = t;
  now += dt;
  rewind.setClock(now);
  if (game.state === 'playing') {
    game.playTime += dt;
    player.update(dt);
    // Hold-to-mine / hold-to-place, at a steady repeat rate.
    if (mouseHeld.left && now - lastMineAt > 0.28) tryMine();
    if (mouseHeld.right && now - lastPlaceAt > 0.3) tryPlace();
    rewind.snapshot(game, player);
    // Fell off the isle: lose a life (rewind mid-fall can still save you).
    if (player.pos.y < -30) {
      game.lives--;
      sounds.fall();
      if (game.lives <= 0) {
        loseGame();
      } else {
        player.resetToSpawn();
        showMsg(`You fell into the void! ${game.lives} ${game.lives === 1 ? 'life' : 'lives'} left — press R to rewind a fall.`, 3.5);
      }
    }
    if (now > msgUntil) $('msg').classList.add('hidden');
    if (IS_SHOT && shotView && (SHOT === 'play' || SHOT === 'rewind')) {
      // Staged screenshot camera: a raised vantage over the pit and tower.
      camera.position.copy(shotView.pos);
      camera.lookAt(shotView.look);
    } else {
      // Camera follows the player's eyes.
      const eye = player.eyePos();
      camera.position.copy(eye);
      camera.rotation.y = player.yaw;
      camera.rotation.x = player.pitch;
      camera.rotation.z = 0;
    }
  } else {
    // Title and win screens: a slow cinematic orbit around the isle, high
    // enough to read its green top rather than its dark underside.
    const a = now * 0.06;
    camera.position.set(24 + Math.cos(a) * 48, 55 + Math.sin(a * 0.6) * 4, 24 + Math.sin(a) * 48);
    camera.lookAt(24, 8, 24);
  }
  // Ambient motion: clouds drift, sister islets bob.
  for (const c of clouds) {
    c.position.x += c.userData.speed * dt;
    if (c.position.x > 110) c.position.x = -110;
  }
  for (let i = 0; i < islets.length; i++) {
    islets[i].position.y = islets[i].userData.baseY + Math.sin(now * 0.3 + i * 2.1) * 1.4;
  }
  rewind.update();
  updateHUD();
  renderer.render(scene, camera);
  framesDrawn++;
  if (framesDrawn === 2) window.__shotReady = true;
  if (t - selftestAt > 1000) {
    selftestAt = t;
    $('selftest').textContent = `ok frames=${framesDrawn} errors=${errorCount} state=${game.state} shards=${game.shards} charge=${rewind.charge.toFixed(1)}`;
  }
}
loop();
