// Portal Playhouse — hub server.
// One server = one party: everyone on the WiFi joins the same venue, hangs out
// in the theatre lobby, and someone picks a game. Game rules live in games/;
// this file only knows about players, the lobby, and routing events to the
// active game. See README "Adding a game" for the module contract.
const express = require('express');
const http = require('http');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { Server } = require('socket.io');
const games = require('./games');

const app = express();
const server = http.createServer(app);
// Drawings arrive as PNG data URLs, so allow bigger messages than the default 1MB.
const io = new Server(server, { maxHttpBufferSize: 4e6 });

app.use(express.static(path.join(__dirname, 'public')));

// token -> { id, token, name, socketId, connected, wins }
// The token lives in the browser's localStorage so a refresh or a locked
// phone screen rejoins as the same player, keeping their score and wins.
const players = new Map();

let activeGame = null; // { meta, instance } | null

// The approved heckling vocabulary. Kept server-side so nobody "extends" it.
const EMOTES = ['🎉', '😂', '😱', '👏', '🍅', '💀', '❤️', '🐌'];

function allPlayers() { return [...players.values()]; }
function connectedPlayers() { return allPlayers().filter(p => p.connected); }

function buildStateFor(player) {
  return {
    now: Date.now(),
    you: { id: player.id, name: player.name, wins: player.wins },
    players: allPlayers().map(p => ({ id: p.id, name: p.name, wins: p.wins, connected: p.connected })),
    games: games.list,
    phase: activeGame ? 'game' : 'lobby',
    activeGameId: activeGame ? activeGame.meta.id : null,
    game: activeGame ? activeGame.instance.stateFor(player) : null,
  };
}

function pushState() {
  for (const p of connectedPlayers()) {
    io.to(p.socketId).emit('state', buildStateFor(p));
  }
}

// The context handed to game instances — their only line to the outside world.
const ctx = {
  players: allPlayers,
  connected: connectedPlayers,
  playerById: (id) => allPlayers().find(p => p.id === id) || null,
  update: pushState,
  emitTo: (player, event, payload) => {
    if (player && player.connected) io.to(player.socketId).emit(event, payload);
  },
  emitAll: (event, payload) => {
    for (const p of connectedPlayers()) io.to(p.socketId).emit(event, payload);
  },
  awardWins: (playerIds) => {
    for (const id of playerIds) {
      const p = ctx.playerById(id);
      if (p) p.wins += 1;
    }
  },
  end: () => endGame(),
};

function startGame(gameId) {
  if (activeGame) return;
  const mod = games.byId[gameId];
  if (!mod) return;
  // Sweep out players who wandered off, so the game starts with who's actually here.
  for (const [token, p] of players) {
    if (!p.connected) players.delete(token);
  }
  const roster = connectedPlayers();
  if (roster.length < mod.meta.minPlayers) return;
  activeGame = { meta: mod.meta, instance: new mod.Game(ctx, roster) };
  activeGame.instance.start();
  pushState();
}

function endGame() {
  if (!activeGame) return;
  if (typeof activeGame.instance.dispose === 'function') activeGame.instance.dispose();
  activeGame = null;
  pushState();
}

io.on('connection', (socket) => {
  let me = null;

  socket.on('join', (payload) => {
    const raw = (payload && typeof payload.name === 'string') ? payload.name : '';
    const name = raw.trim().slice(0, 20) || 'Mystery Guest';
    const token = (payload && typeof payload.token === 'string') ? payload.token : null;

    let p = token ? players.get(token) : null;
    if (p) {
      p.name = name;
      p.socketId = socket.id;
      const wasGone = !p.connected;
      p.connected = true;
      if (wasGone && activeGame && typeof activeGame.instance.onReconnect === 'function') {
        activeGame.instance.onReconnect(p);
      }
    } else {
      p = {
        id: crypto.randomUUID().slice(0, 8),
        token: crypto.randomUUID(),
        name,
        socketId: socket.id,
        connected: true,
        wins: 0,
      };
      players.set(p.token, p);
      if (activeGame && typeof activeGame.instance.onPlayerJoin === 'function') {
        activeGame.instance.onPlayerJoin(p);
      }
    }
    me = p;
    socket.emit('welcome', { token: p.token, playerId: p.id });
    pushState();
  });

  socket.on('select-game', (payload) => {
    if (!me || !me.connected) return;
    if (payload && typeof payload.gameId === 'string') startGame(payload.gameId);
  });

  socket.on('game-event', (msg) => {
    if (!me || !activeGame) return;
    if (!msg || typeof msg.type !== 'string') return;
    activeGame.instance.handleEvent(me, msg.type, msg);
    pushState();
  });

  // Heckles: tiny emoji that sail across everyone's screen. Not game state,
  // just party noise — broadcast directly, never through pushState.
  let lastEmoteAt = 0;
  socket.on('emote', (payload) => {
    if (!me || !me.connected) return;
    const emoji = payload && EMOTES.includes(payload.emoji) ? payload.emoji : null;
    if (!emoji) return;
    const now = Date.now();
    if (now - lastEmoteAt < 600) return; // one heckle at a time, please
    lastEmoteAt = now;
    io.emit('emote', { name: me.name, emoji });
  });

  socket.on('disconnect', () => {
    if (!me || me.socketId !== socket.id) return;
    me.connected = false;
    if (activeGame && typeof activeGame.instance.onDisconnect === 'function') {
      activeGame.instance.onDisconnect(me);
    }
    // Everybody left mid-game: strike the set and reopen the lobby.
    if (activeGame && connectedPlayers().length === 0) {
      endGame();
      return;
    }
    pushState();
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  const nets = os.networkInterfaces();
  const addresses = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === 'IPv4' && !net.internal) addresses.push(net.address);
    }
  }
  console.log('\n🎭 The Portal Playhouse is open!\n');
  console.log(`   Locally:         http://localhost:${PORT}`);
  addresses.forEach(addr => console.log(`   On your network: http://${addr}:${PORT}`));
  console.log('\n   Share the network link — everyone on the same WiFi can join.');
  if (process.env.PLAYHOUSE_FAST) console.log('   ⚡ FAST mode: all game timers are ~30x shorter (for testing).');
  console.log('');
});
