/**
 * Lumenfall Maze — entry point & self-test.
 *
 * Run with Node 22+ (type stripping) or Node 24:
 *   node main.ts            # verify the game bundle + maze generator
 *   node main.ts --serve    # also serve game/ at http://localhost:8137
 *
 * The game itself is fully static and offline: open game/index.html
 * in any desktop browser. No network requests, no dependencies.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root: string = dirname(fileURLToPath(import.meta.url));

// ---------- maze core (mirrors game/game.js) ----------
interface Cell { c: number; r: number; n: boolean; e: boolean; s: boolean; w: boolean; seen: boolean }

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function (): number {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DIRS = [
  { dx: 0, dy: -1, wall: "n", opp: "s" },
  { dx: 1, dy: 0, wall: "e", opp: "w" },
  { dx: 0, dy: 1, wall: "s", opp: "n" },
  { dx: -1, dy: 0, wall: "w", opp: "e" },
] as const;

function generateMaze(cols: number, rows: number, seed: number): Cell[][] {
  const rand = mulberry32(seed);
  const cells: Cell[][] = [];
  for (let r = 0; r < rows; r++) {
    const row: Cell[] = [];
    for (let c = 0; c < cols; c++)
      row.push({ c, r, n: true, e: true, s: true, w: true, seen: false });
    cells.push(row);
  }
  const stack: Cell[] = [cells[0][0]];
  cells[0][0].seen = true;
  while (stack.length) {
    const cur = stack[stack.length - 1];
    const options = DIRS.filter((d) => {
      const nc = cur.c + d.dx, nr = cur.r + d.dy;
      return nc >= 0 && nr >= 0 && nc < cols && nr < rows && !cells[nr][nc].seen;
    });
    if (!options.length) { stack.pop(); continue; }
    const d = options[Math.floor(rand() * options.length)];
    const nxt = cells[cur.r + d.dy][cur.c + d.dx];
    cur[d.wall] = false; nxt[d.opp] = false; nxt.seen = true;
    stack.push(nxt);
  }
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const cell = cells[r][c];
    if (c < cols - 1 && cell.e && rand() < 0.11) { cell.e = false; cells[r][c + 1].w = false; }
    if (r < rows - 1 && cell.s && rand() < 0.11) { cell.s = false; cells[r + 1][c].n = false; }
  }
  return cells;
}

/** BFS distance from start to the farthest cell; -1 if any cell is unreachable. */
function farthestDistance(cells: Cell[][], cols: number, rows: number): number {
  const dist: number[] = new Array(cols * rows).fill(-1);
  const start = { c: 0, r: rows - 1 };
  const queue = [start];
  dist[start.r * cols + start.c] = 0;
  let farthest = 0;
  while (queue.length) {
    const cur = queue.shift() as { c: number; r: number };
    const cell = cells[cur.r][cur.c];
    for (const d of DIRS) {
      if (cell[d.wall]) continue;
      const nc = cur.c + d.dx, nr = cur.r + d.dy;
      if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
      if (dist[nr * cols + nc] < 0) {
        dist[nr * cols + nc] = dist[cur.r * cols + cur.c] + 1;
        farthest = Math.max(farthest, dist[nr * cols + nc]);
        queue.push({ c: nc, r: nr });
      }
    }
  }
  return dist.some((d) => d < 0) ? -1 : farthest;
}

// ---------- checks ----------
let failures = 0;
function check(label: string, ok: boolean, detail: string = ""): void {
  console.log((ok ? "  ✓ " : "  ✗ ") + label + (detail ? " — " + detail : ""));
  if (!ok) failures++;
}

console.log("Lumenfall Maze — bundle check");
const required: string[] = [
  "game/index.html", "game/style.css", "game/game.js",
  "README.md", "LICENSE",
  "screenshots/01-start.png", "screenshots/02-exploring.png",
  "screenshots/03-near-exit.png", "screenshots/04-victory.png",
];
for (const rel of required) {
  const p = join(root, rel);
  check(rel, existsSync(p) && statSync(p).size > 0,
    existsSync(p) ? statSync(p).size + " bytes" : "missing");
}

// the game must run offline: no external URLs in the shipped web files
for (const rel of ["game/index.html", "game/style.css", "game/game.js"]) {
  const text = readFileSync(join(root, rel), "utf8");
  const external = text.match(/https?:\/\/[^\s"')]+/g) || [];
  check(rel + " has no network references", external.length === 0,
    external.length ? external.join(", ") : "fully offline");
}

console.log("Maze generator — solvability across difficulties, levels, seeds");
const sizes: Array<[string, number, number]> = [
  ["Explorer Lv1", 13, 9], ["Wayfarer Lv1", 17, 13],
  ["Labyrinthine Lv1", 23, 17], ["Wayfarer Lv6", 27, 23], ["Max size", 41, 31],
];
for (const [name, cols, rows] of sizes) {
  let ok = true, minPath = Infinity, maxPath = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const d = farthestDistance(generateMaze(cols, rows, seed * 7919), cols, rows);
    if (d < 0) { ok = false; break; }
    minPath = Math.min(minPath, d); maxPath = Math.max(maxPath, d);
  }
  check(name + " " + cols + "×" + rows + " (40 seeds)", ok,
    ok ? "exit path " + minPath + "–" + maxPath + " steps, every cell reachable" : "UNSOLVABLE MAZE");
}

if (failures) {
  console.error("\n" + failures + " check(s) failed.");
  process.exit(1);
}
console.log("\nAll checks passed. Play by opening game/index.html in a desktop browser");
console.log("(WASD / arrows to move, click a tile to pathfind, P pause, R restart, M mute).");

if (process.argv.includes("--serve")) {
  const types: Record<string, string> = {
    ".html": "text/html", ".css": "text/css", ".js": "text/javascript",
  };
  createServer((req, res) => {
    const rel = (req.url === "/" ? "/index.html" : req.url || "/index.html").split("?")[0];
    const file = join(root, "game", rel);
    if (!existsSync(file)) { res.writeHead(404); res.end("not found"); return; }
    res.writeHead(200, { "Content-Type": types[extname(file)] || "application/octet-stream" });
    res.end(readFileSync(file));
  }).listen(8137, () => console.log("Serving game/ at http://localhost:8137 (Ctrl+C to stop)"));
}
