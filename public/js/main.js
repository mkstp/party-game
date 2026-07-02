// App shell: identity, socket wiring, and routing between the join screen,
// the theatre lobby, and whichever game client is on stage.
import { initEyeTracking } from './mascots.js';
import { createLobby } from './lobby.js';
import predictions from './games/predictions.js';
import magnetMasterpieces from './games/magnet-masterpieces.js';

const GAME_CLIENTS = Object.fromEntries(
  [predictions, magnetMasterpieces].map(g => [g.id, g])
);

const els = {
  join: document.getElementById('screen-join'),
  lobby: document.getElementById('screen-lobby'),
  game: document.getElementById('screen-game'),
  gameRoot: document.getElementById('game-root'),
  topbar: document.getElementById('topbar'),
  topbarGame: document.getElementById('topbar-game'),
  topbarSlot: document.getElementById('topbar-slot'),
  toast: document.getElementById('toast'),
  nameInput: document.getElementById('name-input'),
  joinBtn: document.getElementById('join-btn'),
};

const socket = io();
let joined = false;
let lastState = null;
let lastScreen = null;
let activeClient = null;
let clockOffset = 0; // serverNow - clientNow, so timers agree across laptops

// ---- identity: survives refreshes and locked screens ----
const savedName = localStorage.getItem('playhouse.name') || '';
els.nameInput.value = savedName;

function doJoin() {
  const name = els.nameInput.value.trim();
  if (!name) { els.nameInput.focus(); return; }
  localStorage.setItem('playhouse.name', name);
  socket.emit('join', { name, token: localStorage.getItem('playhouse.token') });
  joined = true;
}
els.joinBtn.addEventListener('click', doJoin);
els.nameInput.addEventListener('keydown', e => { if (e.key === 'Enter') doJoin(); });

// ---- screens ----
function show(name) {
  if (lastScreen === 'game' && name !== 'game') {
    if (activeClient && activeClient.destroy) activeClient.destroy();
    activeClient = null;
    els.gameRoot.innerHTML = '';
    els.topbarSlot.innerHTML = '';
  }
  lastScreen = name;
  for (const key of ['join', 'lobby', 'game']) {
    els[key].classList.toggle('active', key === name);
  }
}

const gameCtx = {
  send: (type, payload = {}) => socket.emit('game-event', { type, ...payload }),
  serverNow: () => Date.now() + clockOffset,
  topbarSlot: els.topbarSlot,
};

const lobby = createLobby(els.lobby, {
  select: gameId => socket.emit('select-game', { gameId }),
});

function render(state) {
  lastState = state;
  clockOffset = state.now - Date.now();
  if (!joined) { show('join'); return; }

  if (state.phase === 'lobby') {
    document.body.dataset.scene = 'theatre';
    els.topbar.hidden = true;
    show('lobby');
    lobby.render(state);
    return;
  }

  const client = GAME_CLIENTS[state.activeGameId];
  const meta = state.games.find(g => g.id === state.activeGameId);
  document.body.dataset.scene = (client && client.scene) || 'theatre';
  els.topbar.hidden = false;
  els.topbarGame.textContent = meta ? meta.title : '';
  show('game');
  if (activeClient && activeClient !== client && activeClient.destroy) activeClient.destroy();
  activeClient = client || null;
  if (client) client.render(els.gameRoot, state, gameCtx);
}

// ---- socket events ----
socket.on('welcome', ({ token }) => {
  localStorage.setItem('playhouse.token', token);
});

socket.on('state', render);

socket.on('gallery', payload => {
  for (const client of Object.values(GAME_CLIENTS)) {
    if (client.onGallery) client.onGallery(payload);
  }
  if (lastState) render(lastState); // repaint now that the art has arrived
});

socket.on('connect', () => {
  hideToast();
  if (joined) doJoin(); // pick the same player back up after a hiccup
});

socket.on('disconnect', () => {
  showToast('Lost the theatre — reconnecting…', true);
});

// ---- toast ----
let toastTimer = null;
function showToast(msg, sticky = false) {
  els.toast.textContent = msg;
  els.toast.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  if (!sticky) toastTimer = setTimeout(hideToast, 3500);
}
function hideToast() {
  els.toast.hidden = true;
}

initEyeTracking();
