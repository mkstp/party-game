// How Well Do You Know Us? — the Playhouse's founding act.
// Everyone sees the prompt together. The spotlight player writes their true
// answer while everyone else predicts it. Predictions stay anonymous until the
// spotlight ranks them, and only the top-ranked prediction scores.

const meta = {
  id: 'predictions',
  title: 'How Well Do You Know Us?',
  tagline: 'Anonymous predictions, one smug point.',
  blurb: 'A prompt hits the whole room at once. The spotlight player writes their real answer while everyone else predicts it, then ranks the anonymous pile. Names reveal only after the ranking is locked, and only the top guess scores.',
  minPlayers: 2,
  maxPlayers: 12,
  bestWith: '3-8 players',
  mascot: { name: 'Gabby', color: '#E05FA9', variant: 'gabby' },
};

// Swap these for real inside jokes — edit and restart, nothing else needed.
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
  "What's the most dramatic reaction you've had to a minor inconvenience?",
];

const FAST = !!process.env.PLAYHOUSE_FAST;
const T = (ms) => (FAST ? Math.max(300, Math.round(ms / 30)) : ms);
const TIMES = {
  writing: 60000,
  judging: 45000,
  reveal: 18000,
};
const LABELS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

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
    this.order = roster.map(p => p.id);
    this.scores = new Map(this.order.map(id => [id, 0]));
    this.deck = shuffle(PROMPTS);
    this.turnIndex = 0;
    this.phase = 'writing';
    this.phaseEndsAt = 0;
    this.timer = null;

    this.roundPlayers = [];
    this.question = null;
    this.targetId = null;
    this.targetAnswer = null;
    this.predictions = new Map(); // playerId -> text
    this.entries = []; // [{ key, playerId, text }]
    this.rankOrder = [];
    this.results = null;
    this.winsAwarded = false;
  }

  start() { this.startTurn(); }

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

  startTurn() {
    const live = this.order.filter(id => this.isConnected(id));
    if (live.length < 2) { this.gameOver(); return; }

    let target = null;
    for (let i = 0; i < this.order.length; i++) {
      const candidate = this.order[this.turnIndex % this.order.length];
      this.turnIndex += 1;
      if (this.isConnected(candidate)) { target = candidate; break; }
    }
    if (!target) { this.gameOver(); return; }

    this.roundPlayers = live;
    this.targetId = target;
    if (this.deck.length === 0) this.deck = shuffle(PROMPTS);
    this.question = this.deck.pop();
    this.targetAnswer = null;
    this.predictions = new Map();
    this.entries = [];
    this.rankOrder = [];
    this.results = null;
    this.setPhase('writing', TIMES.writing, () => this.startJudging());
  }

  predictors() {
    return this.roundPlayers.filter(id => id !== this.targetId);
  }

  activePredictors() {
    return this.predictors().filter(id => this.predictions.has(id) || this.isConnected(id));
  }

  allWritingIn() {
    if (!this.targetAnswer) return false;
    return this.activePredictors().every(id => this.predictions.has(id));
  }

  startJudging() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.targetAnswer) this.targetAnswer = '(ran out of time, which is also an answer)';
    this.entries = shuffle([...this.predictions.entries()])
      .map(([playerId, text], i) => ({ key: LABELS[i], playerId, text }));
    this.rankOrder = [];
    if (this.entries.length === 0) {
      this.finishRanking([]);
      return;
    }
    this.setPhase('judging', TIMES.judging, () => this.autoRank());
  }

  validOrder(order, requireComplete) {
    const keys = this.entries.map(e => e.key);
    if (!Array.isArray(order)) return requireComplete ? null : [];
    const clean = order.filter((k, i) => keys.includes(k) && order.indexOf(k) === i);
    if (requireComplete && clean.length !== keys.length) return null;
    return clean;
  }

  autoRank() {
    const remaining = shuffle(this.entries.map(e => e.key).filter(k => !this.rankOrder.includes(k)));
    this.finishRanking([...this.rankOrder, ...remaining]);
  }

  finishRanking(order) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;

    const winnerKey = order[0] || null;
    const winner = winnerKey ? this.entries.find(e => e.key === winnerKey) : null;
    if (winner && this.scores.has(winner.playerId)) {
      this.scores.set(winner.playerId, this.scores.get(winner.playerId) + 1);
    }

    this.results = this.entries.map(e => {
      const at = order.indexOf(e.key);
      return {
        key: e.key,
        playerId: e.playerId,
        name: this.nameOf(e.playerId),
        text: e.text,
        rank: at >= 0 ? at + 1 : null,
        point: e.key === winnerKey,
      };
    }).sort((a, b) => {
      const ar = a.rank || 999;
      const br = b.rank || 999;
      return ar - br || a.key.localeCompare(b.key);
    });

    this.setPhase('reveal', TIMES.reveal, () => this.startTurn());
  }

  handleEvent(player, type, payload) {
    if (type === 'answer' && this.phase === 'writing' && player.id === this.targetId) {
      const text = String(payload.text || '').trim().slice(0, 200);
      this.targetAnswer = text || '(left it blank, bold move)';
      if (this.allWritingIn()) this.startJudging();
      return;
    }

    if (type === 'guess' && this.phase === 'writing' && player.id !== this.targetId && this.roundPlayers.includes(player.id)) {
      if (this.predictions.has(player.id)) return;
      const text = String(payload.text || '').trim().slice(0, 200);
      this.predictions.set(player.id, text || '(submitted a dramatic silence)');
      if (this.allWritingIn()) this.startJudging();
      return;
    }

    if (type === 'rank-progress' && this.phase === 'judging' && player.id === this.targetId) {
      this.rankOrder = this.validOrder(payload.order, false);
      return;
    }

    if (type === 'submit-ranking' && this.phase === 'judging' && player.id === this.targetId) {
      const order = this.validOrder(payload.order, true);
      if (order) this.finishRanking(order);
      return;
    }

    if (type === 'next-turn' && this.phase === 'reveal') {
      this.startTurn();
      return;
    }

    if (type === 'end-game' && this.phase !== 'gameover') {
      this.gameOver();
      return;
    }

    if (type === 'play-again' && this.phase === 'gameover') {
      const here = this.ctx.connected().map(p => p.id);
      this.order = here;
      this.scores = new Map(here.map(id => [id, 0]));
      this.deck = shuffle(PROMPTS);
      this.turnIndex = 0;
      this.winsAwarded = false;
      this.startTurn();
      return;
    }

    if (type === 'to-lobby' && this.phase === 'gameover') {
      this.ctx.end();
    }
  }

  gameOver() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.phase = 'gameover';
    this.phaseEndsAt = 0;
    if (!this.winsAwarded) {
      this.winsAwarded = true;
      const top = Math.max(0, ...this.scores.values());
      if (top > 0) {
        this.ctx.awardWins([...this.scores.entries()].filter(([, s]) => s === top).map(([id]) => id));
      }
    }
  }

  onPlayerJoin(player) {
    if (!this.order.includes(player.id)) {
      this.order.push(player.id);
      this.scores.set(player.id, 0);
    }
  }

  onDisconnect(player) {
    if (this.phase === 'gameover') return;
    if (this.ctx.connected().length < 2) { this.gameOver(); return; }
    if (player.id === this.targetId && this.phase === 'writing') {
      this.startTurn();
    } else if (player.id === this.targetId && this.phase === 'judging') {
      this.autoRank();
    } else if (this.phase === 'writing' && this.allWritingIn()) {
      this.startJudging();
    }
  }

  dispose() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  stateFor(player) {
    const isTarget = player.id === this.targetId;
    const base = {
      phase: this.phase,
      endsAt: this.phaseEndsAt,
      question: this.question,
      targetId: this.targetId,
      targetName: this.nameOf(this.targetId),
      targetIsYou: isTarget,
      scores: this.order.map(id => ({ id, name: this.nameOf(id), score: this.scores.get(id) || 0 })),
    };

    if (this.phase === 'writing') {
      return {
        ...base,
        targetAnswer: isTarget ? this.targetAnswer : null,
        youSubmitted: isTarget ? !!this.targetAnswer : this.predictions.has(player.id),
        submittedCount: (this.targetAnswer ? 1 : 0) + [...this.predictions.keys()].filter(id => this.roundPlayers.includes(id)).length,
        expectedCount: 1 + this.activePredictors().length,
      };
    }

    if (this.phase === 'judging') {
      return {
        ...base,
        targetAnswer: isTarget ? this.targetAnswer : null,
        entries: this.entries.map(e => ({ key: e.key, text: e.text })),
        rankOrder: this.rankOrder,
      };
    }

    if (this.phase === 'reveal') {
      return {
        ...base,
        targetAnswer: this.targetAnswer,
        results: this.results || [],
      };
    }

    return base;
  }
}

module.exports = { meta, Game };
