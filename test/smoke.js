const assert = require('assert');
const { spawn } = require('child_process');
const { io } = require('socket.io-client');

const PORT = 3456 + Math.floor(Math.random() * 1000);
const URL = `http://127.0.0.1:${PORT}`;

class Player {
  constructor(name) {
    this.name = name;
    this.state = null;
    this.gallery = null;
    this.socket = io(URL, {
      transports: ['websocket'],
      reconnection: false,
    });
    this.socket.on('state', state => {
      this.state = state;
      for (const waiter of [...this.waiters]) {
        if (waiter.predicate(state)) waiter.resolve(state);
      }
      this.waiters = this.waiters.filter(w => !w.done);
    });
    this.socket.on('gallery', payload => {
      this.gallery = payload;
    });
    this.waiters = [];
  }

  async join() {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${this.name} failed to connect`)), 3000);
      this.socket.on('connect', () => {
        clearTimeout(timer);
        this.socket.emit('join', { name: this.name });
        resolve();
      });
    });
    await this.waitFor(s => s.you && s.you.name === this.name);
  }

  send(type, payload = {}) {
    this.socket.emit('game-event', { type, ...payload });
  }

  waitFor(predicate, timeout = 5000) {
    if (this.state && predicate(this.state)) return Promise.resolve(this.state);
    return new Promise((resolve, reject) => {
      const waiter = {
        predicate,
        done: false,
        resolve: state => {
          waiter.done = true;
          clearTimeout(timer);
          resolve(state);
        },
      };
      const timer = setTimeout(() => {
        waiter.done = true;
        const phase = this.state && this.state.game ? this.state.game.phase : this.state && this.state.phase;
        reject(new Error(`${this.name} timed out waiting; last phase=${phase || 'none'}`));
      }, timeout);
      this.waiters.push(waiter);
    });
  }

  close() {
    this.socket.close();
  }
}

async function waitAll(players, predicate, timeout) {
  return Promise.all(players.map(p => p.waitFor(predicate, timeout)));
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function startServer() {
  const server = spawn(process.execPath, ['server.js'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(PORT), PLAYHOUSE_FAST: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  server.stdout.on('data', chunk => { output += chunk.toString(); });
  server.stderr.on('data', chunk => { output += chunk.toString(); });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server did not start\n${output}`)), 5000);
    server.stdout.on('data', () => {
      if (output.includes(`http://localhost:${PORT}`)) {
        clearTimeout(timer);
        resolve();
      }
    });
    server.on('exit', code => reject(new Error(`server exited early with ${code}\n${output}`)));
  });
  return server;
}

async function playPredictions(players) {
  players[0].socket.emit('select-game', { gameId: 'predictions' });
  await waitAll(players, s => s.activeGameId === 'predictions' && s.game.phase === 'writing');

  const targetId = players[0].state.game.targetId;
  const target = players.find(p => p.state.you.id === targetId);
  const guessers = players.filter(p => p !== target);
  assert(target, 'predictions target exists');

  target.send('answer', { text: 'Secret karaoke yacht' });
  guessers[0].send('guess', { text: 'A suspicious yacht party' });
  guessers[1].send('guess', { text: 'Buying seven matching hats' });

  await waitAll(players, s => s.game && s.game.phase === 'judging');
  const judgingForBystander = guessers[0].state.game;
  assert(judgingForBystander.entries.every(e => e.text && !('name' in e) && !('playerId' in e)), 'judging entries are anonymous');

  const keys = target.state.game.entries.map(e => e.key);
  assert.strictEqual(keys.length, 2, 'two anonymous predictions');
  target.send('submit-ranking', { order: keys });

  await waitAll(players, s => s.game && s.game.phase === 'reveal');
  const reveal = players[0].state.game;
  assert.strictEqual(reveal.results.filter(r => r.point).length, 1, 'exactly one prediction scores');
  assert(reveal.results.every(r => r.name && r.text), 'reveal includes names and text');
  assert.strictEqual(reveal.scores.reduce((sum, p) => sum + p.score, 0), 1, 'only one total point awarded');

  players[0].send('end-game');
  await waitAll(players, s => s.game && s.game.phase === 'gameover');
  players[0].send('to-lobby');
  await waitAll(players, s => s.phase === 'lobby');
}

async function playMagnetMasterpieces(players) {
  players[0].socket.emit('select-game', { gameId: 'magnet-masterpieces' });
  await waitAll(players, s => s.activeGameId === 'magnet-masterpieces' && s.game.phase === 'curtain');
  players[0].send('lets-go');

  const words = ['sparkle', 'noodle', 'volcano'];
  const totalRounds = players.length; // everyone curates once
  for (let round = 1; round <= totalRounds; round++) {
    await waitAll(players, s => s.game && s.game.phase === 'wordstorm' && s.game.round === round, 8000);
    for (const [i, player] of players.entries()) {
      player.send('word', { text: `${words[i]}${round}` });
    }

    await waitAll(players, s => s.game && s.game.phase === 'magnetpick', 5000);
    const judge = players.find(p => p.state.game.youAreJudge);
    assert(judge, 'magnet judge exists');
    const picked = judge.state.game.magnets.slice(0, 3);
    for (const word of picked) judge.send('pick', { word });
    judge.send('confirm-prompt');

    await waitAll(players, s => s.game && s.game.phase === 'drawing', 5000);
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    for (const player of players) {
      if (player.state.game.youDraw) player.send('drawing', { art: png });
    }

    await waitAll(players, s => s.game && s.game.phase === 'judging', 5000);
    const judgeNow = players.find(p => p.state.game.youAreJudge);
    const order = judgeNow.state.game.entries.map(e => e.key);
    assert(order.length > 0, 'gallery has entries to rank');
    judgeNow.send('submit-ranking', { order });

    await waitAll(players, s => s.game && s.game.phase === 'reveal', 5000);
    assert(players[0].state.game.results.length > 0, 'magnet reveal has ranked results');
    players[0].send('next');
  }

  await waitAll(players, s => s.game && s.game.phase === 'podium', 8000);
  players[0].send('to-lobby');
  await waitAll(players, s => s.phase === 'lobby');
}

async function playCrankIt(players) {
  players[0].socket.emit('select-game', { gameId: 'crank-it' });
  await waitAll(players, s => s.activeGameId === 'crank-it' && s.game.phase === 'curtain');
  players[0].send('lets-go');
  await waitAll(players, s => s.game && s.game.phase === 'playing');

  // Everyone mashes the crank on their turn until only one monster stands.
  // The box is guaranteed to pop within a bounded number of cranks.
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    const g = players[0].state.game;
    if (g && g.phase === 'gameover') break;
    for (const p of players) {
      const mine = p.state.game;
      if (mine && mine.phase === 'playing' && mine.yourTurn) p.send('crank');
    }
    await sleep(100);
  }
  await waitAll(players, s => s.game && s.game.phase === 'gameover', 10000);
  assert(players[0].state.game.winnerIds.length >= 1, 'crank-it crowned a survivor');
  assert(players[0].state.game.standings.length === players.length, 'crank-it standings cover everyone');
  players[0].send('to-lobby');
  await waitAll(players, s => s.phase === 'lobby');
}

async function playUnderstage(players) {
  players[0].socket.emit('select-game', { gameId: 'understage' });
  await waitAll(players, s => s.activeGameId === 'understage' && s.game.phase === 'curtain');
  players[0].send('lets-go');
  await waitAll(players, s => s.game && s.game.phase === 'hunt');

  for (const p of players) {
    const g = p.state.game;
    assert(g.you && Array.isArray(g.view) && g.view.length >= 1, `${p.name} got a first-person view slice`);
    assert(g.minimap && g.minimap.cells.length >= 1, `${p.name} got a minimap`);
  }

  // Wander: turns and steps are accepted (server enforces walls + cooldown).
  const before = players[0].state.game.you;
  for (let i = 0; i < 8; i++) {
    for (const p of players) {
      p.send(i % 2 ? 'turn' : 'step', i % 2 ? { dir: 'right' } : { dir: 'forward' });
    }
    await sleep(130);
  }
  const after = players[0].state.game.you;
  assert(after.steps > before.steps || after.bumps > before.bumps || after.facing !== before.facing,
    'understage movement events register');

  // FAST mode shrinks the hunt to ~6s; the podium arrives on its own.
  await waitAll(players, s => s.game && s.game.phase === 'podium', 20000);
  assert(players[0].state.game.standings.length === players.length, 'understage podium standings');
  players[0].send('to-lobby');
  await waitAll(players, s => s.phase === 'lobby');
}

async function playTrapdoorDerby(players) {
  players[0].socket.emit('select-game', { gameId: 'trapdoor-derby' });
  await waitAll(players, s => s.activeGameId === 'trapdoor-derby' && s.game.phase === 'curtain');
  const board = players[0].state.game.board;
  assert(board.length === 34 && board.filter(t => t.t === 'portal').length === 4, 'derby board has portals');
  players[0].send('lets-go');

  // Distinct picks every round (no collisions), so the leader marches ~5/round
  // minus whatever the curse and the floor decide. Round cap backstops us.
  const values = [5, 3, 2];
  for (let round = 0; round < 40; round++) {
    const st = await players[0].waitFor(
      s => s.game && (s.game.phase === 'pick' || s.game.phase === 'podium'), 25000);
    if (st.game.phase === 'podium') break;
    const seen = st.game.round;
    players.forEach((p, i) => p.send('pick', { value: values[i] }));
    await players[0].waitFor(
      s => s.game && (s.game.phase === 'podium' || s.game.phase === 'reveal' ||
        (s.game.phase === 'pick' && s.game.round > seen)), 25000);
  }

  await waitAll(players, s => s.game && s.game.phase === 'podium', 25000);
  const podium = players[0].state.game;
  assert(podium.standings.length === players.length, 'derby standings cover everyone');
  players[0].send('to-lobby');
  await waitAll(players, s => s.phase === 'lobby');
}

(async () => {
  const server = await startServer();
  const players = [new Player('Anna'), new Player('Edith'), new Player('Max')];
  try {
    await Promise.all(players.map(p => p.join()));
    await waitAll(players, s => s.phase === 'lobby' && s.games.length === 5);
    assert.deepStrictEqual(
      players[0].state.games.map(g => g.id).sort(),
      ['crank-it', 'magnet-masterpieces', 'predictions', 'trapdoor-derby', 'understage']);

    await playPredictions(players);
    await playMagnetMasterpieces(players);
    await playCrankIt(players);
    await playUnderstage(players);
    await playTrapdoorDerby(players);

    console.log('smoke ok: all five multiplayer games are playable');
  } finally {
    for (const player of players) player.close();
    server.kill('SIGTERM');
  }
})().catch(err => {
  console.error(err);
  process.exit(1);
});
