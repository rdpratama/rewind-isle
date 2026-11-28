# Rewind Isle — the voxel sandbox where every mistake can be un-mined

[![Make Minecraft (with a twist!)](https://make.fun/badge/make-minecraft-01.svg)](https://make.fun/bounty/make-minecraft-01)
[![Rank](https://make.fun/badge/make-minecraft-01/rdpratama/rewind-isle/rank.svg)](https://make.fun/bounty/make-minecraft-01)
[![Reward](https://make.fun/badge/make-minecraft-01/rdpratama/rewind-isle/reward.svg)](https://make.fun/bounty/make-minecraft-01)

A floating island of blocks hangs in a bright sky — and time on it runs
backwards when you ask it to. Mine the island, build what you like, and hunt
down 8 starshards buried in its stone. Every block you break leaves a fading
**echo** behind; press **R** and the last few seconds rewind — the blocks come
back, you return to where you were, and even a fatal fall off the edge is
undone, as long as you have echo charge to spend.

Open `game/index.html` in a desktop browser (or serve `game/` with any static
server, e.g. `node serve.ts`). No build step, no network request: three.js is
vendored under `game/vendor/`, all art is flat-coloured voxels drawn in code,
all sounds are synthesised with WebAudio.

- **Mine, build, explore** — left-click breaks a block, right-click places the
  selected one, keys 1–6 pick from the hotbar. The island generates fresh from
  a seed: hills, trees, sand rims and starshard veins in the stone.
- **The twist: rewind** — mined blocks leave glowing echo ghosts. **R**
  rewinds up to 8 seconds: edits revert, your position restores, and shards
  collected inside the rewound window go back into the rock. Mining earns the
  echo charge that rewind spends, so every undo is paid for with digging.
- **A goal worth chasing** — 8 starshards to win. A HUD compass points at the
  nearest one, so you always know which way to dig.
- **A way to lose** — fall off the island and you lose a life (3 lives); run
  out and the run ends. Rewind mid-fall if your charge holds.
- **Complete game** — title screen, HUD (shards, lives, echo charge, timer,
  hotbar), win screen and game-over screen, restart with R.
- **Sound** — mining thocks, placement clicks, shard chimes and the rewind
  whoosh, all synthesised (M mutes).

Built for the make.fun bounty
[make-minecraft-01](https://make.fun/bounty/make-minecraft-01).
