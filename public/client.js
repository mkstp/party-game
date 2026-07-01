const socket = io();

const screens = {
  join: document.getElementById('screen-join'),
  lobby: document.getElementById('screen-lobby'),
  waiting: document.getElementById('screen-waiting'),
  answer: document.getElementById('screen-answer'),
  guess: document.getElementById('screen-guess'),
  reveal: document.getElementById('screen-reveal'),
  gameover: document.getElementById('screen-gameover'),
};

function showScreen(name) {
  Object.values(screens).forEach(s => s.classList.remove('active'));
  screens[name].classList.add('active');
}

let joined = false;
let lastAnsweredTurnKey = null; // prevents re-showing stale input after submit
let lastGuessedTurnKey = null;

// ---- Join ----
const nameInput = document.getElementById('name-input');
const joinBtn = document.getElementById('join-btn');
function doJoin() {
  const name = nameInput.value.trim();
  if (!name) { nameInput.focus(); return; }
  socket.emit('join', name);
  joined = true;
}
joinBtn.addEventListener('click', doJoin);
nameInput.addEventListener('keydown', e => { if (e.key === 'Enter') doJoin(); });

// ---- Lobby ----
const startBtn = document.getElementById('start-btn');
startBtn.addEventListener('click', () => socket.emit('start-game'));

// ---- Answering ----
const answerInput = document.getElementById('answer-input');
const answerSubmit = document.getElementById('answer-submit');
answerSubmit.addEventListener('click', () => {
  const text = answerInput.value.trim();
  if (!text) { answerInput.focus(); return; }
  socket.emit('submit-answer', text);
  answerSubmit.disabled = true;
});

// ---- Guessing ----
const guessInput = document.getElementById('guess-input');
const guessSubmit = document.getElementById('guess-submit');
guessSubmit.addEventListener('click', () => {
  const text = guessInput.value.trim();
  if (!text) { guessInput.focus(); return; }
  socket.emit('submit-guess', text);
  guessSubmit.disabled = true;
});

// ---- Play again ----
document.getElementById('play-again-btn').addEventListener('click', () => {
  socket.emit('play-again');
});

function renderScoreboard(state) {
  const el = document.getElementById('scoreboard');
  el.innerHTML = '';
  state.players.forEach(p => {
    const chip = document.createElement('div');
    chip.className = 'score-chip' + (state.you && p.id === state.you.id ? ' is-you' : '');
    chip.innerHTML = `${escapeHtml(p.name)}: <strong>${p.score}</strong>`;
    el.appendChild(chip);
  });
}

function renderLobby(state) {
  const list = document.getElementById('lobby-players');
  list.innerHTML = '';
  state.players.forEach(p => {
    const li = document.createElement('li');
    li.textContent = p.name + (state.you && p.id === state.you.id ? ' (you)' : '');
    list.appendChild(li);
  });
  startBtn.disabled = !state.minPlayersMet;
  document.getElementById('join-hint').textContent = '';
}

function renderGuesses(state, judgeable) {
  const wrap = document.getElementById('reveal-guesses');
  wrap.innerHTML = '';
  Object.entries(state.guesses).forEach(([pid, g]) => {
    const row = document.createElement('div');
    row.className = 'guess-row' + (g.judged ? (g.correct ? ' correct' : ' incorrect') : '');
    const textPart = document.createElement('div');
    textPart.className = 'guess-row-text';
    textPart.innerHTML = `<div class="guess-row-name">${escapeHtml(g.name)}</div><div class="guess-row-guess">${escapeHtml(g.text)}</div>`;
    row.appendChild(textPart);

    if (judgeable && !g.judged) {
      const btns = document.createElement('div');
      btns.className = 'judge-btns';
      const yes = document.createElement('button');
      yes.className = 'judge-btn yes';
      yes.textContent = '✓';
      yes.title = 'Close enough!';
      yes.addEventListener('click', () => socket.emit('judge-guess', { playerId: pid, correct: true }));
      const no = document.createElement('button');
      no.className = 'judge-btn no';
      no.textContent = '✗';
      no.title = 'Nope';
      no.addEventListener('click', () => socket.emit('judge-guess', { playerId: pid, correct: false }));
      btns.appendChild(yes);
      btns.appendChild(no);
      row.appendChild(btns);
    } else if (g.judged) {
      const tag = document.createElement('span');
      tag.className = 'judged-tag ' + (g.correct ? 'correct' : 'incorrect');
      tag.textContent = g.correct ? '✓ point!' : '✗';
      row.appendChild(tag);
    }
    wrap.appendChild(row);
  });
}

function renderReveal(state) {
  document.getElementById('reveal-question').textContent = state.currentQuestion;
  document.getElementById('reveal-target-label').textContent = `${state.targetName}'s real answer:`;
  document.getElementById('reveal-answer-text').textContent = state.targetAnswer;

  const judgeable = state.targetIsYou;
  renderGuesses(state, judgeable);

  const controls = document.getElementById('reveal-controls');
  controls.innerHTML = '';
  if (state.targetIsYou) {
    const btn = document.createElement('button');
    btn.className = 'btn btn-primary';
    btn.textContent = state.allGuessesJudged ? 'Next Turn →' : 'Mark all guesses to continue';
    btn.disabled = !state.allGuessesJudged;
    btn.addEventListener('click', () => socket.emit('next-turn'));
    controls.appendChild(btn);

    const end = document.createElement('button');
    end.className = 'btn btn-ghost';
    end.textContent = 'End Game';
    end.addEventListener('click', () => socket.emit('end-game'));
    controls.appendChild(end);
  } else {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = `Waiting for ${state.targetName} to score the guesses...`;
    controls.appendChild(p);
  }
}

function renderGameOver(state) {
  const wrap = document.getElementById('final-standings');
  wrap.innerHTML = '';
  const sorted = [...state.players].sort((a, b) => b.score - a.score);
  const topScore = sorted.length ? sorted[0].score : 0;
  sorted.forEach((p, i) => {
    const row = document.createElement('div');
    row.className = 'standing-row' + (p.score === topScore && topScore > 0 ? ' winner' : '');
    row.innerHTML = `<span class="place">#${i + 1} ${escapeHtml(p.name)}${p.score === topScore && topScore > 0 ? ' 👑' : ''}</span><span>${p.score} pt${p.score === 1 ? '' : 's'}</span>`;
    wrap.appendChild(row);
  });
}

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

socket.on('state', (state) => {
  renderScoreboard(state);

  if (!joined) { showScreen('join'); return; }

  if (state.phase === 'lobby') {
    renderLobby(state);
    showScreen('lobby');
    return;
  }

  if (state.phase === 'gameover') {
    renderGameOver(state);
    showScreen('gameover');
    return;
  }

  const turnKey = state.currentQuestion + '::' + (state.targetName || '');

  if (state.phase === 'answering') {
    if (state.targetIsYou) {
      if (lastAnsweredTurnKey !== turnKey) {
        answerInput.value = '';
        answerSubmit.disabled = false;
        lastAnsweredTurnKey = turnKey;
      }
      document.getElementById('answer-question').textContent = state.currentQuestion;
      showScreen('answer');
    } else {
      document.getElementById('waiting-eyebrow').textContent = 'Round 1 · Predictions';
      document.getElementById('waiting-text').textContent = `${state.targetName} is writing their answer...`;
      showScreen('waiting');
    }
    return;
  }

  if (state.phase === 'guessing') {
    if (state.targetIsYou) {
      document.getElementById('waiting-eyebrow').textContent = 'Locked in';
      document.getElementById('waiting-text').textContent = `Everyone's guessing what you wrote...`;
      showScreen('waiting');
    } else if (state.youHaveGuessed) {
      document.getElementById('waiting-eyebrow').textContent = 'Guess locked in';
      document.getElementById('waiting-text').textContent = `Waiting on the others...`;
      showScreen('waiting');
    } else {
      if (lastGuessedTurnKey !== turnKey) {
        guessInput.value = '';
        guessSubmit.disabled = false;
        lastGuessedTurnKey = turnKey;
      }
      document.getElementById('guess-question').textContent = state.currentQuestion;
      document.getElementById('guess-sub').textContent = `What do you think ${state.targetName} wrote?`;
      showScreen('guess');
    }
    return;
  }

  if (state.phase === 'reveal') {
    renderReveal(state);
    showScreen('reveal');
    return;
  }
});

socket.on('connect', () => {
  if (joined && nameInput.value.trim()) {
    // rejoin after a reconnect (e.g. phone screen lock)
    socket.emit('join', nameInput.value.trim());
  }
});
