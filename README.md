# Lumenfall Maze

[![make.fun bounty](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)
![rank](https://make.fun/badge/best-maze-game-20261212-1200/ls2297218287-ship-it/lumenfall-maze/rank.svg)
![reward](https://make.fun/badge/best-maze-game-20261212-1200/ls2297218287-ship-it/lumenfall-maze/reward.svg)

Entry for the make.fun bounty: [Make the best maze game](https://make.fun/bounty/best-maze-game-20261212-1200)

An original procedural labyrinth game for the desktop browser. Guide a glowing
wisp through a twilight maze that is grown fresh from a seed every level —
gather star shards, watch your exploration map fill in, and escape through the
gilded exit marked by its golden beacon.

![Exploring the labyrinth](screenshots/02-exploring.png)

## How to play

Open `game/index.html` in any desktop browser — it runs fully offline from
static files, with **zero network requests** and no dependencies.

| Input | Action |
|---|---|
| `W A S D` / arrow keys | Move the wisp (smooth, with wall collision) |
| Mouse click on a tile | Pathfind there automatically (A\*) |
| `P` / `Esc` | Pause / resume |
| `R` | Restart the current maze |
| `M` | Mute / unmute sound |
| `Enter` | Start / next level |

## Features

- **Procedural mazes** — recursive-backtracker generation with braided loops,
  seeded so every level is reproducible; three difficulties (Explorer /
  Wayfarer / Labyrinthine) and levels that grow larger as you escape.
- **Exploration & fog** — unexplored paths lie in twilight; the side
  **exploration map fills in as you roam**, with explored percentage, your
  position, discovered star shards, and the always-charted golden exit.
- **Marked goal** — the gilded exit shines with a beacon pillar, swirling
  portal rings, and an `★ EXIT` label visible across the maze.
- **Timer & counters** — per-run timer, step counter, games played, shard
  count, cumulative score, and persistent best times per difficulty/level.
- **Collectibles & scoring** — optional star shards placed off the direct
  route; victory screen with time / steps / shards / score, a 1–3 star
  rating based on route efficiency, and new-record detection.
- **Presentation** — canvas rendering with gradient crystal walls, dynamic
  wisp lighting, particle trails and bursts, drifting fireflies, vignette,
  and synthesized WebAudio sound effects (no audio files; mutable).
- **Pause / restart / new maze**, difficulty select, and a how-to-play panel.

## Project layout

```
main.ts               Node 22+ entry: bundle + maze-solvability self-test
game/
  index.html          page structure & HUD
  style.css           twilight UI theme
  game.js             the whole game (generation, rendering, input, audio)
screenshots/          real rendered captures (start / exploring / near exit / victory)
LICENSE               MIT
```

## Verify / run

```sh
node main.ts            # checks files, offline-ness, and maze solvability
node main.ts --serve    # optional: serve game/ at http://localhost:8137
```

Deterministic demo states (used for the screenshots) are available via URL
parameters, e.g. `game/index.html?seed=20261213&diff=1&state=explore`
(`state` = `start` | `explore` | `near` | `win`).

## Submission note (make.fun kit)

`vendor/makefun-game.ts` from the official make.fun game kit is **not included
yet**: it could not be obtained without signing in, and it has deliberately
not been recreated or faked. Before submitting, drop the kit's original
`vendor/makefun-game.ts` into this repository (and wire it up per the kit
instructions if required), then re-run `node main.ts`.

## License

MIT — see [LICENSE](LICENSE). All code, art direction, and names are original;
no commercial game assets are used.
