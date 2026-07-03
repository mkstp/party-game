// Magnet Masterpieces — the fridge-poetry drawing game.
//
// Each round: everyone dumps words onto the fridge (word storm), the round's
// Curator snaps 2–5 of the 12 magnets into a prompt, everyone else draws it
// on their trackpad against the clock, and the Curator ranks the anonymous
// gallery. New round, new Curator. Everyone curates once.

const BACKUP_WORDS = require('./magnet-words');

const meta = {
  id: 'magnet-masterpieces',
  title: 'Magnet Masterpieces',
  tagline: 'Fridge-poetry prompts. Trackpad art. One ruthless Curator.',
  blurb: 'Everyone dumps words onto the fridge, the Curator assembles a few magnets into a prompt, and the rest of you have 90 seconds to draw it. The Curator ranks the results — anonymously, allegedly fairly. Everyone gets a turn as Curator.',
  minPlayers: 2,
  maxPlayers: 10,
  bestWith: '3–8 players (works with 2, but ranking one drawing is a formality)',
  mascot: { name: 'Smudge', color: '#45BFB3', variant: 'smudge' },
};

// All phase lengths in one place. PLAYHOUSE_FAST=1 shrinks them ~30x so a
// full game plays out in seconds (used by test/smoke.js and quick manual runs).
const FAST = !!process.env.PLAYHOUSE_FAST;
const T = (ms) => (FAST ? Math.max(300, Math.round(ms / 30)) : ms);
const TIMES = {
  curtain: 12000,   // how-to-play card at the start
  wordstorm: 25000, // everyone types words
  magnetpick: 30000, // Curator assembles the prompt
  drawing: 90000,
  judging: 120000,
  judgingGrace: 12000, // shortened clock if the Curator vanishes
  reveal: 22000,
};

const MAGNET_COUNT = 12;
const PICK_MIN = 2;
const PICK_MAX = 5;
const MAX_WORD_LEN = 18;
const MAX_WORDS_PER_STORM = 25;
const MAX_ROUNDS = 8;
const LABELS = 'ABCDEFGHIJ';

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

class Game {
  constructor(ctx, roster) {
    this.ctx = ctx;
    this.roster = roster.map(p => p.id);
    this.scores = new Map(this.roster.map(id => [id, 0]));
    this.judgeQueue = shuffle([...this.roster]);
    this.round = 0;
    this.phase = 'curtain';
    this.phaseEndsAt = 0;
    this.timer = null;

    this.judgeId = null;
    this.words = [];          // this round's storm: [{ text, by }]
    this.stormCounts = new Map(); // playerId -> words submitted this storm
    this.leftovers = [];      // seeded words that didn't make it onto the fridge yet
    this.usedWords = new Set(); // words already shown as magnets (no repeats all night)
    this.backupDeck = shuffle(BACKUP_WORDS);
    this.magnets = [];
    this.picked = [];         // ordered prompt words
    this.prompt = null;
    this.drawers = [];        // playerIds expected to draw this round
    this.drawings = new Map(); // playerId -> png data URL
    this.entries = [];        // [{ key, playerId }] shuffled for anonymity
    this.rankOrder = [];      // Curator's working ranking (entry keys)
    this.results = null;      // [{ key, playerId, name, rank, points }]
    this.pendingJoiners = [];
    this.winsAwarded = false;
  }

  start() {
    this.setPhase('curtain', TIMES.curtain, () => this.beginRound());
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

  isConnected(id) {
    const p = this.ctx.playerById(id);
    return !!(p && p.connected);
  }

  nameOf(id) {
    const p = this.ctx.playerById(id);
    return p ? p.name : '???';
  }

  totalRounds() {
    return Math.min(this.judgeQueue.length, MAX_ROUNDS);
  }

  // ---- round lifecycle ----

  beginRound() {
    // Fold in anyone who joined mid-round; they draw now and curate at the end.
    for (const id of this.pendingJoiners) {
      if (!this.roster.includes(id)) {
        this.roster.push(id);
        this.scores.set(id, 0);
        this.judgeQueue.push(id);
      }
    }
    this.pendingJoiners = [];

    this.round += 1;
    if (this.round > this.totalRounds()) { this.showPodium(); return; }

    // Next connected Curator; swap forward past anyone who left.
    const idx = this.judgeQueue.slice(this.round - 1).findIndex(id => this.isConnected(id));
    if (idx === -1) { this.showPodium(); return; }
    if (idx > 0) {
      const i = this.round - 1;
      [this.judgeQueue[i], this.judgeQueue[i + idx]] = [this.judgeQueue[i + idx], this.judgeQueue[i]];
    }
    this.judgeId = this.judgeQueue[this.round - 1];

    this.words = [];
    this.stormCounts = new Map();
    this.magnets = [];
    this.picked = [];
    this.prompt = null;
    this.drawings = new Map();
    this.entries = [];
    this.rankOrder = [];
    this.results = null;
    this.setPhase('wordstorm', TIMES.wordstorm, () => this.endWordstorm());
  }

  endWordstorm() {
    const seeded = shuffle([...new Set(this.words.map(w => w.text))].filter(w => !this.usedWords.has(w)));
    const magnets = seeded.slice(0, MAGNET_COUNT);
    this.leftovers.push(...seeded.slice(MAGNET_COUNT));
    // Top up from earlier rounds' spare words, then the backup dictionary.
    this.leftovers = shuffle(this.leftovers.filter(w => !this.usedWords.has(w)));
    while (magnets.length < MAGNET_COUNT && this.leftovers.length) {
      const w = this.leftovers.pop();
      if (!magnets.includes(w)) magnets.push(w);
    }
    while (magnets.length < MAGNET_COUNT && this.backupDeck.length) {
      const w = this.backupDeck.pop();
      if (!magnets.includes(w) && !this.usedWords.has(w)) magnets.push(w);
    }
    for (const w of magnets) this.usedWords.add(w);
    this.magnets = shuffle(magnets);
    this.picked = [];
    this.setPhase('magnetpick', TIMES.magnetpick, () => this.autoConfirmPrompt());
  }

  autoConfirmPrompt() {
    // Curator ran out of time (or vanished): keep their picks if enough,
    // otherwise the fridge decides for them.
    const spare = shuffle(this.magnets.filter(w => !this.picked.includes(w)));
    while (this.picked.length < Math.max(PICK_MIN, 3) && spare.length) {
      this.picked.push(spare.pop());
    }
    this.startDrawing();
  }

  startDrawing() {
    this.prompt = [...this.picked];
    this.drawers = this.roster.filter(id => id !== this.judgeId && this.isConnected(id));
    this.drawings = new Map();
    if (this.drawers.length === 0) { this.finishJudging([]); return; }
    this.setPhase('drawing', TIMES.drawing, () => this.startJudging());
  }

  allDrawingsIn() {
    return this.drawers.every(id => this.drawings.has(id) || !this.isConnected(id));
  }

  startJudging() {
    this.entries = shuffle([...this.drawings.keys()]).map((playerId, i) => ({
      key: LABELS[i], playerId,
    }));
    if (this.entries.length === 0) { this.finishJudging([]); return; }
    this.rankOrder = [];
    this.emitGallery();
    const ms = this.isConnected(this.judgeId) ? TIMES.judging : TIMES.judgingGrace;
    this.setPhase('judging', ms, () => this.autoRank());
  }

  emitGallery(player) {
    const images = {};
    for (const e of this.entries) images[e.key] = this.drawings.get(e.playerId);
    const payload = { round: this.round, images };
    if (player) this.ctx.emitTo(player, 'gallery', payload);
    else this.ctx.emitAll('gallery', payload);
  }

  autoRank() {
    const remaining = shuffle(this.entries.map(e => e.key).filter(k => !this.rankOrder.includes(k)));
    this.finishJudging([...this.rankOrder, ...remaining]);
  }

  finishJudging(order) {
    const n = order.length;
    this.results = order.map((key, i) => {
      const entry = this.entries.find(e => e.key === key);
      const points = (n - i) * 100;
      this.scores.set(entry.playerId, (this.scores.get(entry.playerId) || 0) + points);
      return { key, playerId: entry.playerId, name: this.nameOf(entry.playerId), rank: i + 1, points };
    });
    this.setPhase('reveal', TIMES.reveal, () => this.nextOrPodium());
  }

  nextOrPodium() {
    if (this.round >= this.totalRounds()) this.showPodium();
    else this.beginRound();
  }

  showPodium() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.phase = 'podium';
    this.phaseEndsAt = 0;
    if (!this.winsAwarded) {
      this.winsAwarded = true;
      const top = Math.max(0, ...this.scores.values());
      if (top > 0) {
        this.ctx.awardWins([...this.scores.entries()].filter(([, s]) => s === top).map(([id]) => id));
      }
    }
  }

  // ---- events from players ----

  handleEvent(player, type, payload) {
    if (type === 'lets-go' && this.phase === 'curtain') {
      this.beginRound();
      return;
    }

    if (type === 'word' && this.phase === 'wordstorm') {
      const count = this.stormCounts.get(player.id) || 0;
      if (count >= MAX_WORDS_PER_STORM) return;
      const text = String(payload.text || '')
        .toLowerCase().replace(/\s+/g, ' ').trim().slice(0, MAX_WORD_LEN).trim();
      if (!text || !/[a-z0-9à-ÿ]/i.test(text)) return;
      if (this.words.some(w => w.text === text)) return;
      this.words.push({ text, by: player.id });
      this.stormCounts.set(player.id, count + 1);
      return;
    }

    if (type === 'pick' && this.phase === 'magnetpick' && player.id === this.judgeId) {
      const word = String(payload.word || '');
      if (!this.magnets.includes(word)) return;
      const at = this.picked.indexOf(word);
      if (at >= 0) this.picked.splice(at, 1);
      else if (this.picked.length < PICK_MAX) this.picked.push(word);
      return;
    }

    if (type === 'confirm-prompt' && this.phase === 'magnetpick' && player.id === this.judgeId) {
      if (this.picked.length >= PICK_MIN && this.picked.length <= PICK_MAX) this.startDrawing();
      return;
    }

    if (type === 'drawing' && this.phase === 'drawing') {
      if (!this.drawers.includes(player.id) || this.drawings.has(player.id)) return;
      const art = payload.art;
      if (typeof art !== 'string' || !art.startsWith('data:image/png;base64,') || art.length > 2_500_000) return;
      this.drawings.set(player.id, art);
      if (this.allDrawingsIn()) this.startJudging();
      return;
    }

    if (type === 'rank-progress' && this.phase === 'judging' && player.id === this.judgeId) {
      this.rankOrder = this.validOrder(payload.order, false);
      return;
    }

    if (type === 'submit-ranking' && this.phase === 'judging' && player.id === this.judgeId) {
      const order = this.validOrder(payload.order, true);
      if (order) this.finishJudging(order);
      return;
    }

    if (type === 'next' && this.phase === 'reveal') {
      this.nextOrPodium();
      return;
    }

    if (type === 'play-again' && this.phase === 'podium') {
      const here = this.ctx.connected().map(p => p.id);
      this.roster = [...here];
      this.scores = new Map(here.map(id => [id, 0]));
      this.judgeQueue = shuffle(here);
      this.round = 0;
      this.winsAwarded = false;
      this.pendingJoiners = [];
      this.beginRound(); // skip the how-to card on a rematch
      return;
    }

    if (type === 'to-lobby' && this.phase === 'podium') {
      this.ctx.end();
    }
  }

  validOrder(order, requireComplete) {
    const keys = this.entries.map(e => e.key);
    if (!Array.isArray(order)) return requireComplete ? null : [];
    const clean = order.filter((k, i) => keys.includes(k) && order.indexOf(k) === i);
    if (requireComplete && clean.length !== keys.length) return null;
    return clean;
  }

  // ---- hub hooks ----

  onPlayerJoin(player) {
    if (!this.pendingJoiners.includes(player.id)) this.pendingJoiners.push(player.id);
    if (this.phase === 'judging' || this.phase === 'reveal') this.emitGallery(player);
  }

  onReconnect(player) {
    if (this.phase === 'judging' || this.phase === 'reveal') this.emitGallery(player);
  }

  onDisconnect(player) {
    if (player.id === this.judgeId) {
      // Give the Curator a short window to come back, then decide without them.
      if (this.phase === 'magnetpick') {
        this.setPhase('magnetpick', TIMES.judgingGrace, () => this.autoConfirmPrompt());
      } else if (this.phase === 'judging') {
        this.setPhase('judging', TIMES.judgingGrace, () => this.autoRank());
      }
    }
    if (this.phase === 'drawing' && this.allDrawingsIn()) this.startJudging();
  }

  dispose() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  // ---- state ----

  stateFor(player) {
    const isJudge = player.id === this.judgeId;
    const base = {
      phase: this.phase,
      endsAt: this.phaseEndsAt,
      round: this.round,
      totalRounds: this.totalRounds(),
      judgeId: this.judgeId,
      judgeName: this.nameOf(this.judgeId),
      youAreJudge: isJudge,
      scores: [...this.roster]
        .map(id => ({ id, name: this.nameOf(id), score: this.scores.get(id) || 0 }))
        .sort((a, b) => b.score - a.score),
    };

    if (this.phase === 'wordstorm') {
      return { ...base, words: this.words.map(w => w.text), yourCount: this.stormCounts.get(player.id) || 0, maxWords: MAX_WORDS_PER_STORM };
    }
    if (this.phase === 'magnetpick') {
      return { ...base, magnets: this.magnets, picked: this.picked, pickMin: PICK_MIN, pickMax: PICK_MAX };
    }
    if (this.phase === 'drawing') {
      return {
        ...base,
        prompt: this.prompt,
        youDraw: this.drawers.includes(player.id),
        youSubmitted: this.drawings.has(player.id),
        board: this.drawers.map(id => ({ id, name: this.nameOf(id), submitted: this.drawings.has(id) })),
      };
    }
    if (this.phase === 'judging') {
      return { ...base, prompt: this.prompt, entries: this.entries.map(e => ({ key: e.key })), rankOrder: this.rankOrder };
    }
    if (this.phase === 'reveal') {
      return { ...base, prompt: this.prompt, results: this.results };
    }
    if (this.phase === 'podium') {
      const standings = [...base.scores];
      const top = standings.length ? standings[0].score : 0;
      return { ...base, standings, winnerIds: standings.filter(s => s.score === top && top > 0).map(s => s.id) };
    }
    return base; // curtain
  }
}

module.exports = { meta, Game };
