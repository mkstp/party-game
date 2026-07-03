// The Understage — a first-person prop hunt in the dark under the stage.
//
// The server generates a maze (the storage tunnels beneath the Playhouse),
// scatters golden masks, hidden jack-in-the-box traps, and two portal pairs,
// then drops everyone in at distant corners. Players step and turn on a grid;
// each state push hands every player a personal first-person "view slice" —
// the corridor ahead of them, up to five cells deep — which the client draws
// as an old-school dungeon crawl. Most masks when the clock dies wins.
//
// Traps are invisible. Stepping on one pops, steals a mask (it lands
// somewhere else in the maze), and flings you to a random tunnel. Delicious.

const meta = {
  id: 'understage',
  title: 'The Understage',
  tagline: 'First-person mask hunt in the tunnels below the stage.',
  blurb: 'Down the trapdoor and into the dark. Wander the tunnels under the theatre in first person, grab the golden masks, and watch for glowing eyes — that\'s just the other players. Probably. Hidden jack-in-the-boxes steal masks and fling you across the maze. Most masks when the ghost light dies wins.',
  minPlayers: 2,
  maxPlayers: 8,
  bestWith: '3–6 players',
  mascot: { name: 'Wick', color: '#7A4FBF', variant: 'wick' },
};

const FAST = !!process.env.PLAYHOUSE_FAST;
const T = (ms) => (FAST ? Math.max(300, Math.round(ms / 30)) : ms);
const TIMES = {
  curtain: 14000,
  hunt: 180000,
};

const MAZE_W = 17; // odd
const MAZE_H = 13; // odd
const VIEW_DEPTH = 5;
const MOVE_COOLDOWN = 110; // ms between accepted moves per player
// facing: 0=N 1=E 2=S 3=W
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];
const COMPASS = ['N', 'E', 'S', 'W'];

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Recursive backtracker on odd cells, then ~10% of internal walls knocked
// through so the tunnels loop instead of dead-ending everywhere.
function buildMaze() {
  const grid = Array.from({ length: MAZE_H }, () => Array(MAZE_W).fill(1));
  const carve = (x, y) => {
    grid[y][x] = 0;
    for (const [dx, dy] of shuffle([[0, -2], [2, 0], [0, 2], [-2, 0]])) {
      const nx = x + dx;
      const ny = y + dy;
      if (ny > 0 && ny < MAZE_H - 1 && nx > 0 && nx < MAZE_W - 1 && grid[ny][nx] === 1) {
        grid[y + dy / 2][x + dx / 2] = 0;
        carve(nx, ny);
      }
    }
  };
  carve(1, 1);
  for (let y = 1; y < MAZE_H - 1; y++) {
    for (let x = 1; x < MAZE_W - 1; x++) {
      if (grid[y][x] !== 1) continue;
      const holeH = grid[y][x - 1] === 0 && grid[y][x + 1] === 0;
      const holeV = grid[y - 1][x] === 0 && grid[y + 1][x] === 0;
      if ((holeH || holeV) && Math.random() < 0.1) grid[y][x] = 0;
    }
  }
  return grid;
}

const key = (x, y) => `${x},${y}`;

class Game {
  constructor(ctx, roster) {
    this.ctx = ctx;
    this.maze = buildMaze();
    this.floors = [];
    for (let y = 0; y < MAZE_H; y++) {
      for (let x = 0; x < MAZE_W; x++) {
        if (this.maze[y][x] === 0) this.floors.push([x, y]);
      }
    }

    this.phase = 'curtain';
    this.phaseEndsAt = 0;
    this.timer = null;
    this.feed = [];

    // pawns: playerId -> { x, y, facing, score, steps, bumps, ports,
    //                      lastScare, lastMoveAt, visited:Set }
    this.pawns = new Map();
    this.items = new Map(); // "x,y" -> { type: 'mask'|'trap'|'portal'|'popped', link? }
    this.winnerIds = [];
    this.winsAwarded = false;

    const n = roster.length;
    this.masksTotal = Math.min(12, Math.max(6, n * 2));
    const spots = this.pickSpreadCells(n + this.masksTotal + Math.min(6, n + 1) + 4);

    for (const p of roster) this.spawnPawn(p.id, spots.pop());
    for (let i = 0; i < this.masksTotal; i++) this.placeItem(spots.pop(), { type: 'mask' });
    for (let i = 0; i < Math.min(6, n + 1); i++) this.placeItem(spots.pop(), { type: 'trap' });
    for (let i = 0; i < 2; i++) {
      const a = spots.pop();
      const b = spots.pop();
      this.items.set(key(...a), { type: 'portal', link: b });
      this.items.set(key(...b), { type: 'portal', link: a });
    }
    this.masksLeft = this.masksTotal;
  }

  // Greedy far-apart sampling so spawns and loot aren't clumped in one tunnel.
  pickSpreadCells(count) {
    const pool = shuffle(this.floors);
    const picked = [pool.pop()];
    while (picked.length < count && pool.length) {
      let best = null;
      let bestD = -1;
      for (let i = 0; i < Math.min(12, pool.length); i++) {
        const c = pool[Math.floor(Math.random() * pool.length)];
        const d = Math.min(...picked.map(p => Math.abs(p[0] - c[0]) + Math.abs(p[1] - c[1])));
        if (d > bestD) { bestD = d; best = c; }
      }
      picked.push(best);
      pool.splice(pool.findIndex(c => c === best), 1);
    }
    return picked;
  }

  placeItem(cell, item) {
    if (cell) this.items.set(key(...cell), item);
  }

  spawnPawn(id, cell) {
    const [x, y] = cell || this.randomFreeCell();
    this.pawns.set(id, {
      x, y,
      facing: Math.floor(Math.random() * 4),
      score: 0, steps: 0, bumps: 0, ports: 0,
      lastScare: 0, lastMoveAt: 0,
      visited: new Set([key(x, y)]),
    });
  }

  randomFreeCell() {
    for (let tries = 0; tries < 200; tries++) {
      const [x, y] = this.floors[Math.floor(Math.random() * this.floors.length)];
      if (!this.items.has(key(x, y))) return [x, y];
    }
    return this.floors[0];
  }

  start() {
    this.setPhase('curtain', TIMES.curtain, () => this.beginHunt());
  }

  // ---- plumbing ----

  setPhase(name, ms, onTimeout) {
    if (this.timer) clearTimeout(this.timer);
    this.phase = name;
    this.phaseEndsAt = Date.now() + T(ms);
    this.timer = setTimeout(() => {
      this.timer = null;
      onTimeout();
      this.ctx.update();
    }, T(ms));
  }

  nameOf(id) {
    const p = this.ctx.playerById(id);
    return p ? p.name : '???';
  }

  say(text, tone = 'plain') {
    this.feed.push({ text, tone, at: Date.now() });
    if (this.feed.length > 6) this.feed.shift();
  }

  isWall(x, y) {
    if (y < 0 || y >= MAZE_H || x < 0 || x >= MAZE_W) return true;
    return this.maze[y][x] === 1;
  }

  beginHunt() {
    this.say('🕯️ the ghost light is lit — find the golden masks!', 'spooky');
    this.setPhase('hunt', TIMES.hunt, () => this.endHunt());
  }

  endHunt() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.phase = 'podium';
    this.phaseEndsAt = 0;
    const scores = [...this.pawns.entries()].map(([id, p]) => [id, p.score]);
    const top = Math.max(0, ...scores.map(([, s]) => s));
    this.winnerIds = top > 0 ? scores.filter(([, s]) => s === top).map(([id]) => id) : [];
    if (!this.winsAwarded && this.winnerIds.length) {
      this.winsAwarded = true;
      this.ctx.awardWins(this.winnerIds);
    }
  }

  // ---- movement ----

  handleEvent(player, type, payload) {
    if (type === 'lets-go' && this.phase === 'curtain') {
      this.beginHunt();
      return;
    }

    if ((type === 'step' || type === 'turn') && this.phase === 'hunt') {
      const pawn = this.pawns.get(player.id);
      if (!pawn) return;
      const now = Date.now();
      if (now - pawn.lastMoveAt < MOVE_COOLDOWN) return;
      pawn.lastMoveAt = now;

      if (type === 'turn') {
        pawn.facing = (pawn.facing + (payload.dir === 'left' ? 3 : 1)) % 4;
        return;
      }

      const sign = payload.dir === 'back' ? -1 : 1;
      const nx = pawn.x + DX[pawn.facing] * sign;
      const ny = pawn.y + DY[pawn.facing] * sign;
      if (this.isWall(nx, ny)) {
        pawn.bumps += 1;
        return;
      }
      pawn.x = nx;
      pawn.y = ny;
      pawn.steps += 1;
      pawn.visited.add(key(nx, ny));
      this.resolveCell(player, pawn);
      return;
    }

    if (type === 'play-again' && this.phase === 'podium') {
      const fresh = new Game(this.ctx, this.ctx.connected());
      // Steal the fresh instance's world; keep this object (the hub holds it).
      for (const k of ['maze', 'floors', 'pawns', 'items', 'masksTotal', 'masksLeft']) this[k] = fresh[k];
      this.feed = [];
      this.winnerIds = [];
      this.winsAwarded = false;
      this.beginHunt();
      return;
    }

    if (type === 'to-lobby' && this.phase === 'podium') {
      this.ctx.end();
    }
  }

  resolveCell(player, pawn) {
    const k = key(pawn.x, pawn.y);
    const item = this.items.get(k);
    if (!item) return;

    if (item.type === 'mask') {
      this.items.delete(k);
      pawn.score += 1;
      this.masksLeft -= 1;
      this.say(`🎭 ${player.name} found a golden mask${this.masksLeft ? ` — ${this.masksLeft} left` : ''}!`, 'gold');
      if (this.masksLeft <= 0) this.endHunt();
      return;
    }

    if (item.type === 'trap') {
      this.items.set(k, { type: 'popped' }); // the sprung box stays as décor
      pawn.lastScare = Date.now();
      if (pawn.score > 0) {
        pawn.score -= 1;
        this.masksLeft += 1;
        this.placeItem(this.randomFreeCell(), { type: 'mask' });
        this.say(`💥 POP! Something in the dark took a mask from ${player.name}!`, 'pop');
      } else {
        this.say(`💥 POP! Something in the dark got ${player.name}!`, 'pop');
      }
      const [tx, ty] = this.randomFreeCell();
      pawn.x = tx;
      pawn.y = ty;
      pawn.facing = Math.floor(Math.random() * 4);
      pawn.visited.add(key(tx, ty));
      return;
    }

    if (item.type === 'portal') {
      const [tx, ty] = item.link;
      pawn.x = tx;
      pawn.y = ty;
      pawn.ports += 1;
      pawn.visited.add(key(tx, ty));
      this.say(`🌀 ${player.name} shimmered through a portal…`, 'spooky');
      // Landing on the twin doesn't bounce you back — you have to step off.
    }
  }

  // ---- hub hooks ----

  onPlayerJoin(player) {
    if (this.pawns.has(player.id)) return;
    this.spawnPawn(player.id);
    if (this.phase === 'hunt') this.say(`🚪 ${player.name} descends into the understage`, 'spooky');
  }

  onDisconnect() {
    // Their pawn just stands in the dark holding its masks. Very dramatic.
  }

  dispose() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  // ---- state ----

  // The personal view slice: contents of up to VIEW_DEPTH cells straight
  // ahead, with wall info for drawing side openings at each depth.
  viewFor(pawn) {
    const rows = [];
    const f = pawn.facing;
    const lx = DX[(f + 3) % 4];
    const ly = DY[(f + 3) % 4];
    let x = pawn.x;
    let y = pawn.y;
    for (let d = 0; d < VIEW_DEPTH; d++) {
      const row = {
        left: this.isWall(x + lx, y + ly),
        right: this.isWall(x - lx, y - ly),
        front: this.isWall(x + DX[f], y + DY[f]),
        item: null,
        players: [],
      };
      const item = this.items.get(key(x, y));
      if (item && item.type !== 'trap') row.item = item.type; // traps stay invisible
      for (const [id, other] of this.pawns) {
        if (other === pawn) continue;
        if (other.x === x && other.y === y && this.ctx.playerById(id)) {
          row.players.push({ id, name: this.nameOf(id) });
        }
      }
      rows.push(row);
      if (row.front) break;
      x += DX[f];
      y += DY[f];
    }
    return rows;
  }

  nearestMaskDistance(pawn) {
    let best = Infinity;
    for (const [k, item] of this.items) {
      if (item.type !== 'mask') continue;
      const [x, y] = k.split(',').map(Number);
      best = Math.min(best, Math.abs(x - pawn.x) + Math.abs(y - pawn.y));
    }
    return best;
  }

  stateFor(player) {
    const scores = [...this.pawns.entries()]
      .map(([id, p]) => ({
        id, name: this.nameOf(id), score: p.score,
        connected: !!(this.ctx.playerById(id) && this.ctx.playerById(id).connected),
      }))
      .sort((a, b) => b.score - a.score);

    const base = {
      phase: this.phase,
      endsAt: this.phaseEndsAt,
      masksLeft: this.masksLeft,
      masksTotal: this.masksTotal,
      scores,
      feed: this.feed,
    };

    const pawn = this.pawns.get(player.id);
    if (this.phase === 'hunt' && pawn) {
      const dist = this.nearestMaskDistance(pawn);
      return {
        ...base,
        you: {
          x: pawn.x, y: pawn.y, facing: pawn.facing, score: pawn.score,
          steps: pawn.steps, bumps: pawn.bumps, ports: pawn.ports,
          lastScare: pawn.lastScare,
        },
        compass: COMPASS[pawn.facing],
        view: this.viewFor(pawn),
        warmth: Number.isFinite(dist) ? Math.max(0, Math.min(1, 1 - dist / 14)) : 0,
        minimap: {
          w: MAZE_W,
          h: MAZE_H,
          cells: [...pawn.visited].map(k => {
            const [x, y] = k.split(',').map(Number);
            const item = this.items.get(k);
            return [x, y, item && item.type === 'portal' ? 'p' : '.'];
          }),
        },
      };
    }

    if (this.phase === 'podium') {
      return { ...base, standings: scores, winnerIds: this.winnerIds };
    }
    return base; // curtain
  }
}

module.exports = { meta, Game };
