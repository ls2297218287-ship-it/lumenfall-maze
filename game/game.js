"use strict";
/* ============================================================
   Lumenfall Maze — an original procedural labyrinth game.
   Pure static files, no network requests, keyboard + mouse.
   ============================================================ */

// ---------- deterministic RNG (mulberry32) ----------
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashSeed(a, b, c) {
  let h = (a >>> 0) ^ Math.imul(b + 1, 0x9e3779b1) ^ Math.imul(c + 7, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
function fmtTime(sec) {
  const m = Math.floor(sec / 60), s = sec - m * 60;
  return m + ":" + (s < 10 ? "0" : "") + s.toFixed(1);
}

// ---------- tiny WebAudio synth (no audio files) ----------
const Sound = {
  ctx: null, muted: false,
  ensure() {
    if (!this.ctx) {
      try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* no audio */ }
    }
    if (this.ctx && this.ctx.state === "suspended") this.ctx.resume();
  },
  tone(freq, dur, type, gain, delay, slideTo) {
    if (this.muted || !this.ctx) return;
    const t0 = this.ctx.currentTime + (delay || 0);
    const osc = this.ctx.createOscillator(), g = this.ctx.createGain();
    osc.type = type || "sine"; osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain || 0.08, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  },
  click() { this.tone(660, 0.09, "triangle", 0.05); },
  step() { this.tone(210, 0.05, "sine", 0.012); },
  bump() { this.tone(95, 0.12, "sine", 0.05, 0, 60); },
  shard() { this.tone(1175, 0.22, "sine", 0.07); this.tone(1760, 0.34, "sine", 0.06, 0.09); },
  win() { [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.5, "triangle", 0.08, i * 0.11)); },
  start() { this.tone(392, 0.18, "triangle", 0.06); this.tone(587, 0.26, "triangle", 0.06, 0.1); },
};

// ---------- maze generation ----------
const DIRS = [
  { dx: 0, dy: -1, wall: "n", opp: "s" },
  { dx: 1, dy: 0, wall: "e", opp: "w" },
  { dx: 0, dy: 1, wall: "s", opp: "n" },
  { dx: -1, dy: 0, wall: "w", opp: "e" },
];

function generateMaze(cols, rows, seed) {
  const rand = mulberry32(seed);
  const cells = [];
  for (let r = 0; r < rows; r++) {
    const row = [];
    for (let c = 0; c < cols; c++) row.push({ c, r, n: true, e: true, s: true, w: true, seen: false });
    cells.push(row);
  }
  // iterative recursive-backtracker
  const stack = [cells[0][0]];
  cells[0][0].seen = true;
  while (stack.length) {
    const cur = stack[stack.length - 1];
    const options = DIRS.filter(d => {
      const nc = cur.c + d.dx, nr = cur.r + d.dy;
      return nc >= 0 && nr >= 0 && nc < cols && nr < rows && !cells[nr][nc].seen;
    });
    if (!options.length) { stack.pop(); continue; }
    const d = options[Math.floor(rand() * options.length)];
    const nxt = cells[cur.r + d.dy][cur.c + d.dx];
    cur[d.wall] = false; nxt[d.opp] = false; nxt.seen = true;
    stack.push(nxt);
  }
  // braid: knock out ~11% of remaining interior walls to create loops & shortcuts
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const cell = cells[r][c];
    if (c < cols - 1 && cell.e && rand() < 0.11) { cell.e = false; cells[r][c + 1].w = false; }
    if (r < rows - 1 && cell.s && rand() < 0.11) { cell.s = false; cells[r + 1][c].n = false; }
  }
  return cells;
}

function neighbors(cells, cols, rows, c, r) {
  const cell = cells[r][c], out = [];
  for (const d of DIRS) {
    if (cell[d.wall]) continue;
    const nc = c + d.dx, nr = r + d.dy;
    if (nc >= 0 && nr >= 0 && nc < cols && nr < rows) out.push({ c: nc, r: nr });
  }
  return out;
}

// BFS shortest path (also used for exit / shard placement and demo mode)
function bfsPath(cells, cols, rows, from, to) {
  const key = (c, r) => r * cols + c;
  const prev = new Map(), dist = new Map(), queue = [from];
  dist.set(key(from.c, from.r), 0);
  while (queue.length) {
    const cur = queue.shift(), d = dist.get(key(cur.c, cur.r));
    if (cur.c === to.c && cur.r === to.r) break;
    for (const nb of neighbors(cells, cols, rows, cur.c, cur.r)) {
      if (!dist.has(key(nb.c, nb.r))) {
        dist.set(key(nb.c, nb.r), d + 1);
        prev.set(key(nb.c, nb.r), cur);
        queue.push(nb);
      }
    }
  }
  if (!dist.has(key(to.c, to.r))) return null;
  const path = []; let cur = to;
  while (cur) { path.push(cur); cur = prev.get(key(cur.c, cur.r)); }
  return path.reverse();
}
function bfsDistances(cells, cols, rows, from) {
  const dist = new Array(cols * rows).fill(-1), queue = [from];
  dist[from.r * cols + from.c] = 0;
  while (queue.length) {
    const cur = queue.shift();
    for (const nb of neighbors(cells, cols, rows, cur.c, cur.r)) {
      if (dist[nb.r * cols + nb.c] < 0) {
        dist[nb.r * cols + nb.c] = dist[cur.r * cols + cur.c] + 1;
        queue.push(nb);
      }
    }
  }
  return dist;
}

// A* for click-to-move
function aStar(cells, cols, rows, from, to) {
  const key = (c, r) => r * cols + c;
  const open = [{ c: from.c, r: from.r, g: 0, f: 0 }];
  const came = new Map(), gScore = new Map([[key(from.c, from.r), 0]]);
  const h = (c, r) => Math.abs(c - to.c) + Math.abs(r - to.r);
  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i].f < open[bi].f) bi = i;
    const cur = open.splice(bi, 1)[0];
    if (cur.c === to.c && cur.r === to.r) {
      const path = []; let node = cur;
      while (node) { path.push({ c: node.c, r: node.r }); node = came.get(key(node.c, node.r)); }
      return path.reverse();
    }
    for (const nb of neighbors(cells, cols, rows, cur.c, cur.r)) {
      const g = cur.g + 1;
      if (g < (gScore.get(key(nb.c, nb.r)) ?? Infinity)) {
        gScore.set(key(nb.c, nb.r), g);
        came.set(key(nb.c, nb.r), cur);
        open.push({ c: nb.c, r: nb.r, g, f: g + h(nb.c, nb.r) });
      }
    }
  }
  return null;
}

// ---------- persistent records (guarded: file:// may restrict storage) ----------
const store = {
  get(k, fallback) { try { const v = localStorage.getItem("lumenfall." + k); return v == null ? fallback : JSON.parse(v); } catch (e) { return fallback; } },
  set(k, v) { try { localStorage.setItem("lumenfall." + k, JSON.stringify(v)); } catch (e) { /* ignore */ } },
};

// ---------- game state ----------
const DIFFS = [
  { name: "Explorer", cols: 13, rows: 9 },
  { name: "Wayfarer", cols: 17, rows: 13 },
  { name: "Labyrinthine", cols: 23, rows: 17 },
];
const VIEW_W = 920, VIEW_H = 640;
const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const minimap = document.getElementById("minimap");
const mctx = minimap.getContext("2d");
const DPR = Math.min(window.devicePixelRatio || 1, 2);
canvas.width = VIEW_W * DPR; canvas.height = VIEW_H * DPR;

const G = {
  state: "menu",           // menu | playing | paused | won
  diff: 1, level: 1,
  baseSeed: (Math.random() * 0xffffffff) >>> 0,
  seed: 0, cols: 0, rows: 0, cells: null, segments: [],
  start: { c: 0, r: 0 }, exit: { c: 0, r: 0 }, solution: [],
  shards: [], explored: new Set(),
  player: { x: 0.5, y: 0.5, vx: 0, vy: 0, cellC: 0, cellR: 0, face: 1 },
  path: [], pathTarget: null,
  elapsed: 0, timerOn: false, steps: 0, shardsGot: 0,
  games: store.get("games", 0), totalScore: store.get("score", 0),
  best: store.get("best", {}),
  particles: [], fireflies: [], keys: new Set(),
  cell: 40, ox: 0, oy: 0, fogDirty: true, mapDirty: true,
  shotMode: false, bumpAt: 0, winAt: 0,
};
Sound.muted = store.get("muted", false);

const staticLayer = document.createElement("canvas");
const fogLayer = document.createElement("canvas");
staticLayer.width = fogLayer.width = VIEW_W * DPR;
staticLayer.height = fogLayer.height = VIEW_H * DPR;

function levelSize(diff, level) {
  const base = DIFFS[diff];
  return {
    cols: Math.min(base.cols + (level - 1) * 2, 41),
    rows: Math.min(base.rows + (level - 1) * 2, 31),
  };
}

function setupLevel() {
  const { cols, rows } = levelSize(G.diff, G.level);
  G.cols = cols; G.rows = rows;
  G.seed = hashSeed(G.baseSeed, G.level, G.diff);
  G.cells = generateMaze(cols, rows, G.seed);
  G.start = { c: 0, r: rows - 1 };
  // exit = farthest cell from start (by true maze distance) in the far half
  const dist = bfsDistances(G.cells, cols, rows, G.start);
  let bestD = -1;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (dist[r * cols + c] > bestD) { bestD = dist[r * cols + c]; G.exit = { c, r }; }
  }
  G.solution = bfsPath(G.cells, cols, rows, G.start, G.exit) || [];
  // star shards: far-apart cells, off the direct route where possible
  const rand = mulberry32(G.seed ^ 0x5f3759df);
  const onPath = new Set(G.solution.map(p => p.r * cols + p.c));
  const candidates = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const d = dist[r * cols + c];
    if (d > bestD * 0.3 && !(c === G.exit.c && r === G.exit.r) && !(c === G.start.c && r === G.start.r))
      candidates.push({ c, r, d, off: onPath.has(r * cols + c) ? 0 : 1, jitter: rand() });
  }
  candidates.sort((a, b) => (b.off - a.off) || (b.d + b.jitter * 8) - (a.d + a.jitter * 8));
  const shardCount = Math.min(3 + Math.floor((G.level - 1) / 2), 5);
  G.shards = [];
  for (const cand of candidates) {
    if (G.shards.length >= shardCount) break;
    if (G.shards.every(s => Math.abs(s.c - cand.c) + Math.abs(s.r - cand.r) >= Math.floor(cols / 3)))
      G.shards.push({ c: cand.c, r: cand.r, got: false, phase: rand() * Math.PI * 2 });
  }
  // wall segments (cell units) for drawing + collision
  G.segments = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const cell = G.cells[r][c];
    if (cell.n) G.segments.push([c, r, c + 1, r]);
    if (cell.w) G.segments.push([c, r, c, r + 1]);
    if (c === cols - 1 && cell.e) G.segments.push([c + 1, r, c + 1, r + 1]);
    if (r === rows - 1 && cell.s) G.segments.push([c, r + 1, c + 1, r + 1]);
  }
  // layout
  G.cell = Math.floor(Math.min((VIEW_W - 56) / cols, (VIEW_H - 56) / rows));
  G.ox = Math.round((VIEW_W - G.cell * cols) / 2);
  G.oy = Math.round((VIEW_H - G.cell * rows) / 2);
  resetRun();
  renderStaticLayer();
  G.fogDirty = true; G.mapDirty = true;
  updateSidebar();
}

function resetRun() {
  G.player.x = G.start.c + 0.5; G.player.y = G.start.r + 0.5;
  G.player.vx = G.player.vy = 0;
  G.player.cellC = G.start.c; G.player.cellR = G.start.r;
  G.path = []; G.pathTarget = null;
  G.elapsed = 0; G.timerOn = false; G.steps = 0; G.shardsGot = 0;
  G.shards.forEach(s => { s.got = false; });
  G.explored = new Set();
  reveal(G.start.c, G.start.r);
  G.particles = [];
  G.fogDirty = true; G.mapDirty = true;
}

function reveal(c, r) {
  let changed = false;
  for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
    if (Math.abs(dc) + Math.abs(dr) > 3) continue;
    const nc = c + dc, nr = r + dr;
    if (nc < 0 || nr < 0 || nc >= G.cols || nr >= G.rows) continue;
    const k = nr * G.cols + nc;
    if (!G.explored.has(k)) { G.explored.add(k); changed = true; }
  }
  if (changed) { G.fogDirty = true; G.mapDirty = true; }
}

// ---------- static maze layer ----------
function renderStaticLayer() {
  const g = staticLayer.getContext("2d");
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  // backdrop
  const bg = g.createRadialGradient(VIEW_W / 2, VIEW_H * 0.42, 80, VIEW_W / 2, VIEW_H / 2, 720);
  bg.addColorStop(0, "#141e46"); bg.addColorStop(0.55, "#0c1332"); bg.addColorStop(1, "#070b1e");
  g.fillStyle = bg; g.fillRect(0, 0, VIEW_W, VIEW_H);
  // distant stars
  const rand = mulberry32(G.seed ^ 0xabcdef);
  for (let i = 0; i < 130; i++) {
    g.fillStyle = "rgba(200,220,255," + (0.08 + rand() * 0.3).toFixed(2) + ")";
    g.beginPath(); g.arc(rand() * VIEW_W, rand() * VIEW_H, rand() * 1.4 + 0.3, 0, 7); g.fill();
  }
  const { cell, ox, oy, cols, rows } = G;
  // floor tiles
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = ox + c * cell, y = oy + r * cell;
    g.fillStyle = (c + r) % 2 ? "#18224c" : "#141d42";
    g.fillRect(x, y, cell, cell);
    // subtle sparkle in some tiles
    const h = hashSeed(G.seed, c * 31 + r, 7);
    if (h % 5 === 0) {
      g.fillStyle = "rgba(140,190,255,.16)";
      g.beginPath(); g.arc(x + cell * (0.25 + (h % 50) / 100), y + cell * (0.3 + (h % 40) / 100), 1.3, 0, 7); g.fill();
    }
  }
  // start & exit pads
  const pad = (p, color) => {
    const x = ox + (p.c + 0.5) * cell, y = oy + (p.r + 0.5) * cell;
    const rg = g.createRadialGradient(x, y, 2, x, y, cell * 0.62);
    rg.addColorStop(0, color); rg.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = rg; g.beginPath(); g.arc(x, y, cell * 0.62, 0, 7); g.fill();
  };
  pad(G.start, "rgba(94,231,255,.35)");
  pad(G.exit, "rgba(255,209,102,.45)");
  // walls: glow pass, body pass, highlight pass
  const drawWalls = (width, style, dy) => {
    g.strokeStyle = style; g.lineWidth = width; g.lineCap = "round"; g.lineJoin = "round";
    g.beginPath();
    for (const [x1, y1, x2, y2] of G.segments) {
      g.moveTo(ox + x1 * cell, oy + y1 * cell + dy);
      g.lineTo(ox + x2 * cell, oy + y2 * cell + dy);
    }
    g.stroke();
  };
  drawWalls(cell * 0.34, "rgba(94,231,255,.07)", 0);
  const grad = g.createLinearGradient(0, oy, 0, oy + rows * cell);
  grad.addColorStop(0, "#4a68b8"); grad.addColorStop(0.5, "#33498c"); grad.addColorStop(1, "#24356b");
  drawWalls(cell * 0.21, grad, 0);
  drawWalls(cell * 0.075, "rgba(196,224,255,.5)", -cell * 0.045);
}

function renderFog() {
  const g = fogLayer.getContext("2d");
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  g.clearRect(0, 0, VIEW_W, VIEW_H);
  g.fillStyle = "rgba(4,7,18,.72)";
  g.fillRect(G.ox - 4, G.oy - 4, G.cols * G.cell + 8, G.rows * G.cell + 8);
  g.globalCompositeOperation = "destination-out";
  for (const k of G.explored) {
    const c = k % G.cols, r = Math.floor(k / G.cols);
    const x = G.ox + (c + 0.5) * G.cell, y = G.oy + (r + 0.5) * G.cell;
    const rg = g.createRadialGradient(x, y, G.cell * 0.1, x, y, G.cell * 0.95);
    rg.addColorStop(0, "rgba(0,0,0,1)"); rg.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = rg;
    g.beginPath(); g.arc(x, y, G.cell * 0.95, 0, 7); g.fill();
  }
  g.globalCompositeOperation = "source-over";
  G.fogDirty = false;
}

// ---------- minimap (fills in as you explore) ----------
function drawMinimap() {
  const W = minimap.width, H = minimap.height;
  const scale = Math.min((W - 16) / G.cols, (H - 16) / G.rows);
  const ox = (W - scale * G.cols) / 2, oy = (H - scale * G.rows) / 2;
  mctx.clearRect(0, 0, W, H);
  mctx.fillStyle = "#05081a"; mctx.fillRect(0, 0, W, H);
  for (let r = 0; r < G.rows; r++) for (let c = 0; c < G.cols; c++) {
    if (!G.explored.has(r * G.cols + c)) continue;
    mctx.fillStyle = (c + r) % 2 ? "#23336e" : "#1d2b5e";
    mctx.fillRect(ox + c * scale, oy + r * scale, scale, scale);
  }
  mctx.strokeStyle = "rgba(150,185,255,.85)"; mctx.lineWidth = Math.max(1, scale * 0.14); mctx.lineCap = "round";
  mctx.beginPath();
  for (const [x1, y1, x2, y2] of G.segments) {
    // only chart walls touching explored cells
    const near = [[x1, y1], [x2, y2], [(x1 + x2) / 2, (y1 + y2) / 2]].some(([px, py]) => {
      const cc = clamp(Math.floor(px), 0, G.cols - 1), rr = clamp(Math.floor(py), 0, G.rows - 1);
      return G.explored.has(rr * G.cols + cc);
    });
    if (!near) continue;
    mctx.moveTo(ox + x1 * scale, oy + y1 * scale);
    mctx.lineTo(ox + x2 * scale, oy + y2 * scale);
  }
  mctx.stroke();
  // shards (once discovered)
  for (const s of G.shards) {
    if (s.got || !G.explored.has(s.r * G.cols + s.c)) continue;
    mctx.save();
    mctx.translate(ox + (s.c + 0.5) * scale, oy + (s.r + 0.5) * scale);
    mctx.rotate(Math.PI / 4); mctx.fillStyle = "#c9a7ff";
    const d = Math.max(3, scale * 0.34); mctx.fillRect(-d / 2, -d / 2, d, d);
    mctx.restore();
  }
  // exit beacon — always charted, it's the goal you're hunting
  const ex = ox + (G.exit.c + 0.5) * scale, ey = oy + (G.exit.r + 0.5) * scale;
  mctx.fillStyle = "rgba(255,209,102,.28)";
  mctx.beginPath(); mctx.arc(ex, ey, scale * 0.85, 0, 7); mctx.fill();
  mctx.fillStyle = "#ffd166";
  mctx.beginPath(); mctx.arc(ex, ey, Math.max(3, scale * 0.3), 0, 7); mctx.fill();
  // player
  const px = ox + G.player.x * scale, py = oy + G.player.y * scale;
  mctx.fillStyle = "#5ee7ff"; mctx.strokeStyle = "#ffffff"; mctx.lineWidth = 1.6;
  mctx.beginPath(); mctx.arc(px, py, Math.max(3.4, scale * 0.32), 0, 7); mctx.fill(); mctx.stroke();
  document.getElementById("map-pct").textContent =
    Math.round(100 * G.explored.size / (G.cols * G.rows)) + "% explored";
}

// ---------- sidebar / HUD ----------
const $ = id => document.getElementById(id);
function updateSidebar() {
  $("st-level").textContent = G.level;
  $("st-time").textContent = fmtTime(G.elapsed);
  $("st-steps").textContent = G.steps;
  $("st-games").textContent = G.games;
  $("st-shards").textContent = "◆ " + G.shardsGot + "/" + G.shards.length;
  $("st-score").textContent = G.totalScore;
  $("seed-label").textContent = DIFFS[G.diff].name + " · seed " + G.seed.toString(36);
  const entries = Object.entries(G.best).sort((a, b) => a[0].localeCompare(b[0]));
  $("best-list").innerHTML = entries.length
    ? entries.map(([k, v]) => "<li><span>" + k + "</span><strong>" + fmtTime(v) + "</strong></li>").join("")
    : '<li class="empty">No escapes yet — your records will appear here.</li>';
}

// ---------- particles & ambience ----------
function spawnParticles(x, y, n, colors, speed, life, size) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = (0.3 + Math.random() * 0.7) * speed;
    G.particles.push({
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.25,
      life: life * (0.6 + Math.random() * 0.7), age: 0,
      size: size * (0.6 + Math.random() * 0.8),
      color: colors[Math.floor(Math.random() * colors.length)],
    });
  }
}
for (let i = 0; i < 42; i++) G.fireflies.push({
  x: Math.random() * VIEW_W, y: Math.random() * VIEW_H,
  phase: Math.random() * Math.PI * 2, drift: 4 + Math.random() * 9,
});

// ---------- movement & collision ----------
const PLAYER_R = 0.3, SPEED = 4.7; // cells per second
function collide() {
  const p = G.player;
  for (const [x1, y1, x2, y2] of G.segments) {
    if (Math.abs((x1 + x2) / 2 - p.x) > 1.2 || Math.abs((y1 + y2) / 2 - p.y) > 1.2) continue;
    const dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy;
    let t = len2 ? ((p.x - x1) * dx + (p.y - y1) * dy) / len2 : 0;
    t = clamp(t, 0, 1);
    const cx = x1 + t * dx, cy = y1 + t * dy;
    let ox = p.x - cx, oy = p.y - cy;
    const d2 = ox * ox + oy * oy, min = PLAYER_R + 0.085; // + half wall thickness
    if (d2 < min * min && d2 > 1e-9) {
      const d = Math.sqrt(d2);
      p.x = cx + ox / d * min; p.y = cy + oy / d * min;
    }
  }
  p.x = clamp(p.x, PLAYER_R, G.cols - PLAYER_R);
  p.y = clamp(p.y, PLAYER_R, G.rows - PLAYER_R);
}

function update(dt, now) {
  // ambient particles always drift
  for (const f of G.fireflies) {
    f.x += Math.sin(now / 1600 + f.phase) * f.drift * dt;
    f.y += Math.cos(now / 2100 + f.phase * 1.7) * f.drift * 0.7 * dt;
    if (f.x < -10) f.x = VIEW_W + 10; if (f.x > VIEW_W + 10) f.x = -10;
    if (f.y < -10) f.y = VIEW_H + 10; if (f.y > VIEW_H + 10) f.y = -10;
  }
  G.particles = G.particles.filter(pt => {
    pt.age += dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt;
    pt.vx *= 0.96; pt.vy = pt.vy * 0.96 - 0.25 * dt;
    return pt.age < pt.life;
  });
  if (G.state !== "playing") return;
  if (G.timerOn && !G.shotMode) G.elapsed += dt;

  const p = G.player;
  let mx = 0, my = 0;
  if (G.keys.has("left")) mx -= 1;
  if (G.keys.has("right")) mx += 1;
  if (G.keys.has("up")) my -= 1;
  if (G.keys.has("down")) my += 1;
  if (mx || my) { G.path = []; G.pathTarget = null; }
  else if (G.path.length) {
    const wp = G.path[0];
    const tx = wp.c + 0.5 - p.x, ty = wp.r + 0.5 - p.y;
    const d = Math.hypot(tx, ty);
    if (d < 0.07) { G.path.shift(); if (!G.path.length) G.pathTarget = null; }
    else { mx = tx / d; my = ty / d; }
  }
  const mag = Math.hypot(mx, my);
  if (mag > 0) {
    if (!G.timerOn) G.timerOn = true;
    mx /= mag; my /= mag;
    if (mx) p.face = Math.sign(mx);
    const dist = SPEED * dt, sub = Math.max(1, Math.ceil(dist / 0.04));
    const beforeX = p.x, beforeY = p.y;
    for (let i = 0; i < sub; i++) {
      p.x += mx * dist / sub; p.y += my * dist / sub;
      collide();
    }
    const moved = Math.hypot(p.x - beforeX, p.y - beforeY);
    if (moved < dist * 0.25 && now - G.bumpAt > 350) { G.bumpAt = now; Sound.bump(); }
    p.vx = lerp(p.vx, mx, 0.35); p.vy = lerp(p.vy, my, 0.35);
    if (Math.random() < 0.55) spawnParticles(p.x, p.y + 0.12, 1, ["#5ee7ff", "#9beaff", "#c9a7ff"], 0.35, 0.55, 2.4);
  } else { p.vx *= 0.8; p.vy *= 0.8; }

  const cc = clamp(Math.floor(p.x), 0, G.cols - 1), cr = clamp(Math.floor(p.y), 0, G.rows - 1);
  if (cc !== p.cellC || cr !== p.cellR) {
    p.cellC = cc; p.cellR = cr; G.steps++;
    reveal(cc, cr); Sound.step(); updateSidebar();
  }
  for (const s of G.shards) {
    if (!s.got && Math.hypot(p.x - (s.c + 0.5), p.y - (s.r + 0.5)) < 0.48) {
      s.got = true; G.shardsGot++; Sound.shard();
      spawnParticles(s.c + 0.5, s.r + 0.5, 26, ["#c9a7ff", "#5ee7ff", "#ffffff"], 1.7, 0.8, 3);
      updateSidebar();
    }
  }
  if (Math.hypot(p.x - (G.exit.c + 0.5), p.y - (G.exit.r + 0.5)) < 0.42) winLevel();
  $("st-time").textContent = fmtTime(G.elapsed);
}

function winLevel() {
  if (G.state !== "playing") return;
  G.state = "won"; G.winAt = performance.now();
  Sound.win();
  spawnParticles(G.exit.c + 0.5, G.exit.r + 0.5, 90,
    ["#ffd166", "#5ee7ff", "#c9a7ff", "#ffffff", "#7bf1a8"], 2.6, 1.5, 3.4);
  const optimal = Math.max(1, G.solution.length - 1);
  const efficiency = optimal / Math.max(G.steps, optimal);
  const shardBonus = G.shards.length ? G.shardsGot / G.shards.length : 1;
  const score = Math.max(100, Math.round(
    600 * efficiency + 450 * shardBonus + G.level * 120 - G.elapsed * 1.5));
  const stars = efficiency > 0.72 && shardBonus >= 0.99 ? 3 : efficiency > 0.45 || shardBonus >= 0.66 ? 2 : 1;
  G.totalScore += score; if (!G.shotMode) store.set("score", G.totalScore);
  const key = DIFFS[G.diff].name + " · Lv " + G.level;
  const prevBest = G.best[key];
  const isRecord = prevBest == null || G.elapsed < prevBest;
  if (isRecord) { G.best[key] = Math.round(G.elapsed * 10) / 10; if (!G.shotMode) store.set("best", G.best); }
  $("win-title").textContent = G.level >= 5 ? "Labyrinth master!" : "You escaped!";
  $("win-stars").textContent = "★★★".slice(0, stars) + "☆☆☆".slice(0, 3 - stars);
  $("win-time").textContent = fmtTime(G.elapsed);
  $("win-steps").textContent = G.steps;
  $("win-shards").textContent = G.shardsGot + " / " + G.shards.length;
  $("win-score").textContent = "+" + score;
  $("win-best").textContent = isRecord
    ? "✦ New best time for " + key + "!"
    : "Best " + key + ": " + fmtTime(prevBest) + " — the next labyrinth grows larger.";
  updateSidebar();
  const show = () => { if (G.state === "won") $("overlay-win").classList.remove("hidden"); };
  if (G.shotMode) show(); else setTimeout(show, 700);
}

// ---------- dynamic rendering ----------
const toPx = (x, y) => [G.ox + x * G.cell, G.oy + y * G.cell];

function draw(now) {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.drawImage(staticLayer, 0, 0, VIEW_W, VIEW_H);
  const t = now / 1000;

  // planned path (click-to-move)
  if (G.path.length && G.state === "playing") {
    ctx.fillStyle = "rgba(94,231,255,.5)";
    for (let i = 0; i < G.path.length; i += 1) {
      const [x, y] = toPx(G.path[i].c + 0.5, G.path[i].r + 0.5);
      const pulse = 2.2 + Math.sin(t * 6 - i * 0.55) * 0.9;
      ctx.beginPath(); ctx.arc(x, y, pulse, 0, 7); ctx.fill();
    }
  }

  // star shards (discovered ones)
  for (const s of G.shards) {
    if (s.got || !G.explored.has(s.r * G.cols + s.c)) continue;
    const [x, y0] = toPx(s.c + 0.5, s.r + 0.5);
    const y = y0 + Math.sin(t * 2.4 + s.phase) * G.cell * 0.07;
    const R = G.cell * 0.21;
    const glow = ctx.createRadialGradient(x, y, 1, x, y, R * 2.6);
    glow.addColorStop(0, "rgba(201,167,255,.55)"); glow.addColorStop(1, "rgba(201,167,255,0)");
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(x, y, R * 2.6, 0, 7); ctx.fill();
    ctx.save(); ctx.translate(x, y); ctx.rotate(t * 1.6 + s.phase);
    const grad = ctx.createLinearGradient(-R, -R, R, R);
    grad.addColorStop(0, "#ffffff"); grad.addColorStop(0.45, "#c9a7ff"); grad.addColorStop(1, "#7b5cff");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, -R); ctx.lineTo(R * 0.62, 0); ctx.lineTo(0, R); ctx.lineTo(-R * 0.62, 0);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  // twilight fog over unexplored maze
  if (G.fogDirty) renderFog();
  ctx.drawImage(fogLayer, 0, 0, VIEW_W, VIEW_H);

  // ---- gilded exit: beacon pillar + swirling portal (always marked) ----
  const [ex, ey] = toPx(G.exit.c + 0.5, G.exit.r + 0.5);
  const pillar = ctx.createLinearGradient(0, ey - G.cell * 2.6, 0, ey);
  pillar.addColorStop(0, "rgba(255,209,102,0)");
  pillar.addColorStop(1, "rgba(255,209,102,.34)");
  ctx.fillStyle = pillar;
  ctx.beginPath();
  ctx.moveTo(ex - G.cell * 0.1, ey - G.cell * 2.6);
  ctx.lineTo(ex + G.cell * 0.1, ey - G.cell * 2.6);
  ctx.lineTo(ex + G.cell * 0.34, ey);
  ctx.lineTo(ex - G.cell * 0.34, ey);
  ctx.closePath(); ctx.fill();
  const halo = ctx.createRadialGradient(ex, ey, 2, ex, ey, G.cell * 0.95);
  halo.addColorStop(0, "rgba(255,233,168,.9)");
  halo.addColorStop(0.4, "rgba(255,183,3,.45)");
  halo.addColorStop(1, "rgba(255,183,3,0)");
  ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(ex, ey, G.cell * 0.95, 0, 7); ctx.fill();
  for (let i = 0; i < 3; i++) {
    ctx.strokeStyle = ["#ffe9a8", "#ffd166", "#ff9e2c"][i];
    ctx.lineWidth = 3 - i * 0.6; ctx.lineCap = "round";
    const rr = G.cell * (0.36 - i * 0.085), a0 = t * (1.4 + i * 0.7) * (i % 2 ? -1 : 1) + i * 2.1;
    ctx.beginPath(); ctx.arc(ex, ey, rr, a0, a0 + Math.PI * 1.35); ctx.stroke();
  }
  ctx.fillStyle = "#fff7dd";
  ctx.beginPath(); ctx.arc(ex, ey, G.cell * 0.09 + Math.sin(t * 3.2) * 1.2, 0, 7); ctx.fill();
  // EXIT label
  const label = "★ EXIT";
  ctx.font = "700 12px 'Segoe UI', system-ui, sans-serif";
  const tw = ctx.measureText(label).width;
  const lx = clamp(ex - tw / 2 - 8, 6, VIEW_W - tw - 22);
  const ly = Math.max(8, ey - G.cell * 0.98 - 14 + Math.sin(t * 2.2) * 2.5);
  ctx.fillStyle = "rgba(58,38,4,.82)";
  ctx.strokeStyle = "rgba(255,209,102,.8)"; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.roundRect(lx, ly, tw + 16, 21, 10); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#ffd166"; ctx.textBaseline = "middle";
  ctx.fillText(label, lx + 8, ly + 11);

  // ---- player wisp ----
  const p = G.player;
  const [px, py0] = toPx(p.x, p.y);
  const bob = Math.sin(t * 3.4) * G.cell * 0.035;
  const py = py0 + bob;
  const light = ctx.createRadialGradient(px, py, 4, px, py, G.cell * 2.5);
  light.addColorStop(0, "rgba(160,240,255,.34)");
  light.addColorStop(0.5, "rgba(94,231,255,.12)");
  light.addColorStop(1, "rgba(94,231,255,0)");
  ctx.fillStyle = light; ctx.beginPath(); ctx.arc(px, py, G.cell * 2.5, 0, 7); ctx.fill();
  // soft shadow
  ctx.fillStyle = "rgba(0,0,0,.35)";
  ctx.beginPath(); ctx.ellipse(px, py0 + G.cell * 0.3, G.cell * 0.24, G.cell * 0.09, 0, 0, 7); ctx.fill();
  const R = G.cell * 0.3;
  const body = ctx.createRadialGradient(px - R * 0.35, py - R * 0.4, R * 0.1, px, py, R * 1.25);
  body.addColorStop(0, "#ffffff"); body.addColorStop(0.35, "#b8f4ff");
  body.addColorStop(0.75, "#38c8ee"); body.addColorStop(1, "rgba(38,150,220,.15)");
  ctx.fillStyle = body;
  ctx.beginPath(); ctx.arc(px, py, R, 0, 7); ctx.fill();
  // flame tuft
  ctx.fillStyle = "rgba(140,235,255,.85)";
  ctx.beginPath();
  const sway = Math.sin(t * 6) * R * 0.16 - p.vx * R * 0.3;
  ctx.moveTo(px - R * 0.34, py - R * 0.78);
  ctx.quadraticCurveTo(px + sway, py - R * 1.75, px + R * 0.4, py - R * 0.72);
  ctx.quadraticCurveTo(px, py - R * 0.45, px - R * 0.34, py - R * 0.78);
  ctx.fill();
  // eyes (look toward movement)
  const exOff = clamp(p.vx, -1, 1) * R * 0.16, eyOff = clamp(p.vy, -1, 1) * R * 0.12;
  ctx.fillStyle = "#07304a";
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(px + s * R * 0.34 + exOff, py - R * 0.05 + eyOff, R * 0.11, R * 0.17, 0, 0, 7);
    ctx.fill();
  }
  ctx.strokeStyle = "rgba(7,48,74,.75)"; ctx.lineWidth = 1.6; ctx.lineCap = "round";
  ctx.beginPath(); ctx.arc(px + exOff, py + R * 0.22 + eyOff, R * 0.2, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
  // rosy cheeks
  ctx.fillStyle = "rgba(255,150,180,.45)";
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(px + s * R * 0.58, py + R * 0.24, R * 0.16, 0, 7); ctx.fill(); }

  // particles
  for (const pt of G.particles) {
    const [x, y] = toPx(pt.x, pt.y);
    ctx.globalAlpha = clamp(1 - pt.age / pt.life, 0, 1);
    ctx.fillStyle = pt.color;
    ctx.beginPath(); ctx.arc(x, y, pt.size, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // fireflies
  for (const f of G.fireflies) {
    const a = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(t * 1.8 + f.phase * 3));
    ctx.fillStyle = "rgba(190,240,255," + a.toFixed(2) + ")";
    ctx.beginPath(); ctx.arc(f.x, f.y, 1.7, 0, 7); ctx.fill();
  }
  // vignette
  const vig = ctx.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.42, VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.95);
  vig.addColorStop(0, "rgba(0,0,0,0)"); vig.addColorStop(1, "rgba(2,4,12,.5)");
  ctx.fillStyle = vig; ctx.fillRect(0, 0, VIEW_W, VIEW_H);

  if (G.mapDirty) { drawMinimap(); G.mapDirty = false; }
  else if (G.state === "playing") drawMinimap(); // keep player dot live
}

// ---------- flow control ----------
function beginRun(countGame) {
  if (countGame) { G.games++; store.set("games", G.games); }
  G.state = "playing";
  $("overlay-start").classList.add("hidden");
  $("overlay-pause").classList.add("hidden");
  $("overlay-win").classList.add("hidden");
  updateSidebar();
}
function restartLevel() { resetRun(); beginRun(false); }
function nextLevel() { G.level++; setupLevel(); beginRun(true); }
function newMaze() {
  G.baseSeed = (Math.random() * 0xffffffff) >>> 0;
  setupLevel(); beginRun(true);
}
function togglePause(force) {
  if (G.state === "playing" || force === true) {
    if (G.state !== "playing") return;
    G.state = "paused"; $("overlay-pause").classList.remove("hidden");
  } else if (G.state === "paused") {
    G.state = "playing"; $("overlay-pause").classList.add("hidden");
  }
}
function updateSoundBtn() { $("btn-sound").classList.toggle("off", Sound.muted); $("btn-sound").textContent = Sound.muted ? "✕" : "♪"; }

// ---------- input ----------
const KEYMAP = {
  ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right",
  ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down",
};
window.addEventListener("keydown", e => {
  Sound.ensure();
  if (KEYMAP[e.code]) { G.keys.add(KEYMAP[e.code]); e.preventDefault(); }
  else if (e.code === "KeyP" || e.code === "Escape") togglePause();
  else if (e.code === "KeyR" && (G.state === "playing" || G.state === "paused")) restartLevel();
  else if (e.code === "KeyM") { Sound.muted = !Sound.muted; store.set("muted", Sound.muted); updateSoundBtn(); }
  else if (e.code === "Enter" || e.code === "Space") {
    if (G.state === "menu") { Sound.start(); beginRun(true); }
    else if (G.state === "won" && !$("overlay-win").classList.contains("hidden")) nextLevel();
    else if (G.state === "paused") togglePause();
    e.preventDefault();
  }
});
window.addEventListener("keyup", e => { if (KEYMAP[e.code]) G.keys.delete(KEYMAP[e.code]); });
window.addEventListener("blur", () => { G.keys.clear(); if (G.state === "playing" && G.timerOn) togglePause(true); });

canvas.addEventListener("pointerdown", e => {
  Sound.ensure();
  if (G.state !== "playing") return;
  const rect = canvas.getBoundingClientRect();
  const x = (e.clientX - rect.left) * VIEW_W / rect.width;
  const y = (e.clientY - rect.top) * VIEW_H / rect.height;
  const c = Math.floor((x - G.ox) / G.cell), r = Math.floor((y - G.oy) / G.cell);
  if (c < 0 || r < 0 || c >= G.cols || r >= G.rows) return;
  const path = aStar(G.cells, G.cols, G.rows,
    { c: G.player.cellC, r: G.player.cellR }, { c, r });
  if (path && path.length > 1) {
    G.path = path.slice(1); G.pathTarget = { c, r };
    if (!G.timerOn) G.timerOn = true;
    Sound.click();
    spawnParticles(c + 0.5, r + 0.5, 12, ["#5ee7ff", "#ffffff"], 1.1, 0.5, 2.6);
  }
});

document.querySelectorAll(".diff-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    Sound.ensure(); Sound.click();
    document.querySelectorAll(".diff-btn").forEach(b => b.classList.remove("selected"));
    btn.classList.add("selected");
    G.diff = Number(btn.dataset.diff); G.level = 1;
    setupLevel();
  });
});
$("btn-play").addEventListener("click", () => { Sound.ensure(); Sound.start(); beginRun(true); });
$("btn-pause").addEventListener("click", () => { Sound.ensure(); togglePause(); });
$("btn-resume").addEventListener("click", () => togglePause());
$("btn-restart").addEventListener("click", () => { if (G.state !== "menu") restartLevel(); });
$("btn-pause-restart").addEventListener("click", restartLevel);
$("btn-next").addEventListener("click", () => { Sound.ensure(); Sound.start(); nextLevel(); });
$("btn-replay").addEventListener("click", restartLevel);
$("btn-new").addEventListener("click", () => { Sound.ensure(); Sound.click(); newMaze(); });
$("btn-sound").addEventListener("click", () => {
  Sound.ensure(); Sound.muted = !Sound.muted; store.set("muted", Sound.muted); updateSoundBtn();
});

// ---------- boot (+ deterministic screenshot/demo states via URL params) ----------
(function boot() {
  const q = new URLSearchParams(location.search);
  if (q.has("seed")) G.baseSeed = Number(q.get("seed")) >>> 0;
  if (q.has("diff")) {
    G.diff = clamp(Number(q.get("diff")) || 0, 0, 2);
    document.querySelectorAll(".diff-btn").forEach(b =>
      b.classList.toggle("selected", Number(b.dataset.diff) === G.diff));
  }
  if (q.has("level")) G.level = Math.max(1, Number(q.get("level")) || 1);
  setupLevel();
  updateSoundBtn();
  const shot = q.get("state");
  if (shot && shot !== "start") {
    // Pose the game mid-run along the true solution path (real rendering,
    // used for screenshots and demos). Timer is frozen in shot mode.
    G.shotMode = true;
    G.games = Math.max(G.games, G.level);
    if (G.level > 1) G.totalScore = Math.max(G.totalScore, 830);
    beginRun(false);
    const frac = shot === "win" ? 1 : shot === "near" ? 0.92 : 0.42;
    const idx = Math.floor((G.solution.length - 1) * frac);
    for (let i = 0; i <= idx; i++) reveal(G.solution[i].c, G.solution[i].r);
    const at = G.solution[idx];
    G.player.x = at.c + 0.5; G.player.y = at.r + 0.5;
    G.player.cellC = at.c; G.player.cellR = at.r;
    G.steps = Math.round(idx * 1.18);
    G.elapsed = Math.round(idx * 1.32 * 10) / 10;
    G.timerOn = true;
    for (const s of G.shards) {
      const near = G.solution.slice(0, idx + 1).some(p => Math.abs(p.c - s.c) + Math.abs(p.r - s.r) <= 2);
      if (near && G.shardsGot < (shot === "win" ? 99 : 1)) { s.got = true; G.shardsGot++; }
      else reveal(s.c, s.r); // discovered shards show on the map
    }
    G.fogDirty = true; G.mapDirty = true;
    updateSidebar();
    if (shot === "win") { G.state = "playing"; winLevel(); }
  }
  let last = performance.now();
  function frame(now) {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    update(dt, now);
    draw(now);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();

// exposed for automated smoke tests
window.__lumen = { G, setupLevel, bfsPath, generateMaze, aStar };
