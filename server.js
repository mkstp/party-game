const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const os = require('os');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(__dirname + '/public'));

// ---- Placeholder chaotic/funny personal prompts ----
// Feel free to swap these for real inside jokes later — just edit this array.
const PROMPTS = [
  "What's the weirdest thing you've Googled at 3am?",
  "If you got permanently banned from a store, which one and why?",
  "What's your most unhinged food combination?",
  "What fake talent would you confidently claim on a dating app?",
  "What's the most chaotic thing you'd do with an unlimited budget for one day?",
  "What conspiracy theory do you secretly find a little bit convincing?",
  "What's your villain origin story?",
  "What's the worst gift you'd actually be thrilled to receive?",
  "If you had a warning label, what would it say?",
  "What's a hill you would die on that literally nobody asked about?",
  "What's your go-to excuse for being late?",
  "If your life had a plot twist next week, what would it be?",
  "What's the pettiest thing you've ever held a grudge about?",
  "What's a weirdly specific thing that always makes you laugh?",
  "What's the most 'you' object currently in your bag or backpack?",
  "What's a skill you'd love to master purely to show off?",
  "What's your most irrational fear?",
  "What's a bad habit you have zero plans to fix?",
  "If you were kicked out of the friend group, what would you have done?",
  "What's the most dramatic reaction you've had to a minor inconvenience?"
];

function shuffledPrompts() {
  const arr = [...PROMPTS];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// ---- Game state ----
let players = []; // { id, name, score }
let promptDeck = shuffledPrompts();
let turnIndex = 0;
let phase = 'lobby'; // lobby | answering | guessing | reveal | gameover
let currentQuestion = null;
let targetId = null;
let targetAnswer = null;
let guesses = {}; // playerId -> { text, judged, correct }

function resetGameKeepPlayers() {
  promptDeck = shuffledPrompts();
  turnIndex = 0;
  phase = players.length >= 2 ? 'lobby' : 'lobby';
  currentQuestion = null;
  targetId = null;
  targetAnswer = null;
  guesses = {};
  players.forEach(p => p.score = 0);
}

function nextPrompt() {
  if (promptDeck.length === 0) promptDeck = shuffledPrompts();
  return promptDeck.pop();
}

function startTurn() {
  if (players.length < 2) { phase = 'lobby'; return; }
  targetId = players[turnIndex % players.length].id;
  currentQuestion = nextPrompt();
  targetAnswer = null;
  guesses = {};
  players.forEach(p => {
    if (p.id !== targetId) guesses[p.id] = { text: null, judged: false, correct: false };
  });
  phase = 'answering';
}

function allGuessesIn() {
  return Object.values(guesses).every(g => g.text !== null);
}

function allGuessesJudged() {
  return Object.values(guesses).every(g => g.judged);
}

function buildStateFor(socketId) {
  const me = players.find(p => p.id === socketId);
  const target = players.find(p => p.id === targetId);
  const isTarget = socketId === targetId;

  const guessesOut = {};
  Object.entries(guesses).forEach(([pid, g]) => {
    const guesser = players.find(p => p.id === pid);
    guessesOut[pid] = {
      name: guesser ? guesser.name : '???',
      text: (phase === 'reveal' || pid === socketId) ? g.text : (g.text !== null ? '(submitted)' : null),
      judged: g.judged,
      correct: g.correct
    };
  });

  return {
    you: me ? { id: me.id, name: me.name, score: me.score, isTarget } : null,
    players: players.map(p => ({ id: p.id, name: p.name, score: p.score })),
    phase,
    minPlayersMet: players.length >= 2,
    currentQuestion,
    targetName: target ? target.name : null,
    targetIsYou: isTarget,
    targetAnswer: (phase === 'reveal' || isTarget) ? targetAnswer : null,
    guesses: guessesOut,
    youHaveGuessed: !isTarget && guesses[socketId] ? guesses[socketId].text !== null : false,
    allGuessesJudged: allGuessesJudged()
  };
}

function broadcastState() {
  players.forEach(p => {
    io.to(p.id).emit('state', buildStateFor(p.id));
  });
}

io.on('connection', (socket) => {
  socket.on('join', (name) => {
    name = (name || '').trim().slice(0, 20) || 'Mystery Guest';
    if (!players.find(p => p.id === socket.id)) {
      players.push({ id: socket.id, name, score: 0 });
    }
    broadcastState();
  });

  socket.on('start-game', () => {
    if (phase === 'lobby' && players.length >= 2) {
      startTurn();
      broadcastState();
    }
  });

  socket.on('submit-answer', (text) => {
    if (phase !== 'answering' || socket.id !== targetId) return;
    targetAnswer = (text || '').trim().slice(0, 200) || '(left it blank, bold move)';
    phase = 'guessing';
    broadcastState();
  });

  socket.on('submit-guess', (text) => {
    if (phase !== 'guessing' || !guesses[socket.id] || guesses[socket.id].text !== null) return;
    guesses[socket.id].text = (text || '').trim().slice(0, 200) || '(no guess, chickened out)';
    if (allGuessesIn()) {
      phase = 'reveal';
    }
    broadcastState();
  });

  socket.on('judge-guess', ({ playerId, correct }) => {
    if (phase !== 'reveal' || socket.id !== targetId) return;
    if (!guesses[playerId]) return;
    guesses[playerId].judged = true;
    guesses[playerId].correct = !!correct;
    if (correct) {
      const p = players.find(pl => pl.id === playerId);
      if (p) p.score += 1;
    }
    broadcastState();
  });

  socket.on('next-turn', () => {
    if (phase !== 'reveal') return;
    turnIndex += 1;
    startTurn();
    broadcastState();
  });

  socket.on('end-game', () => {
    phase = 'gameover';
    broadcastState();
  });

  socket.on('play-again', () => {
    resetGameKeepPlayers();
    broadcastState();
  });

  socket.on('disconnect', () => {
    const wasTarget = socket.id === targetId;
    players = players.filter(p => p.id !== socket.id);
    delete guesses[socket.id];
    if (players.length < 2) {
      phase = 'lobby';
    } else if (wasTarget && (phase === 'answering' || phase === 'guessing' || phase === 'reveal')) {
      // target left mid-turn, just move on
      startTurn();
    } else if (phase === 'guessing' && allGuessesIn()) {
      phase = 'reveal';
    }
    broadcastState();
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
  console.log('\n🎉 How Well Do You Know Us? is running!\n');
  console.log(`   Locally:   http://localhost:${PORT}`);
  addresses.forEach(addr => console.log(`   On your network: http://${addr}:${PORT}`));
  console.log('\n   Share the "On your network" link with your friends.\n');
});
