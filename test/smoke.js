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

  await waitAll(players, s => s.game && s.game.phase === 'wordstorm');
  const words = ['sparkle', 'noodle', 'volcano'];
  for (const [i, player] of players.entries()) {
    player.send('word', { text: words[i] });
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
}

(async () => {
  const server = await startServer();
  const players = [new Player('Anna'), new Player('Edith'), new Player('Max')];
  try {
    await Promise.all(players.map(p => p.join()));
    await waitAll(players, s => s.phase === 'lobby' && s.games.length === 2);
    assert.deepStrictEqual(players[0].state.games.map(g => g.id).sort(), ['magnet-masterpieces', 'predictions']);

    await playPredictions(players);
    await playMagnetMasterpieces(players);

    console.log('smoke ok: both multiplayer games are playable');
  } finally {
    for (const player of players) player.close();
    server.kill('SIGTERM');
  }
})().catch(err => {
  console.error(err);
  process.exit(1);
});
