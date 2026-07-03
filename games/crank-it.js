// Crank It! — press-your-luck with Old Poppy, the Playhouse's cursed
// jack-in-the-box.
//
// The box goes around the circle. On your turn you must crank at least once;
// every crank past the hidden safe zone might be the one that pops it. Crank
// twice in one turn and the box coughs up a charm (skip, reverse, peek…).
// Pop it and you lose a life — lose them all and you become a ghost, and
// ghosts get to secretly haunt the box with invisible cranks. Last monster
// standing wins the night.
//
// The server rolls every crank; nothing about the spring exists client-side.

const meta = {
  id: 'crank-it',
  title: 'Crank It!',
  tagline: 'Pop goes the weasel. Eventually. For someone.',
  blurb: 'Old Poppy the jack-in-the-box goes around the circle and every crank winds the spring tighter. Crank twice in a turn to charm a power out of the box — or pop it, lose a life, and come back as a ghost who haunts the crank in secret. Last monster standing wins.',
  minPlayers: 2,
  maxPlayers: 12,
  bestWith: '4–10 players',
  mascot: { name: 'Poppy', color: '#D6382E', variant: 'poppy' },
};

const FAST = !!process.env.PLAYHOUSE_FAST;
const T = (ms) => (FAST ? Math.max(300, Math.round(ms / 30)) : ms);
const TIMES = {
  curtain: 12000,
  turn: 25000,
  popped: 7000,
};

const SAFE_START = 5;      // cranks that can never pop (shrinks after each pop)
const HAZARD = 0.085;      // pop chance added per crank past the safe zone
const HAND_CAP = 2;

const CHARMS = {
  reverse: { icon: '🔁', name: 'Turnabout', hint: 'Reverse the circle.' },
  skip: { icon: '⏭️', name: 'Understudy', hint: 'Skip the next player.' },
  double: { icon: '🌀', name: 'Overwind', hint: 'Next player owes 2 cranks.' },
  peek: { icon: '👀', name: 'Peek', hint: 'Secretly check the box’s mood.' },
  gloves: { icon: '🧤', name: 'Velvet Gloves', hint: 'Pass without cranking at all.' },
};
const CHARM_KEYS = Object.keys(CHARMS);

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
    this.order = shuffle(roster.map(p => p.id));
    this.livesStart = roster.length >= 7 ? 1 : 2;
    this.lives = new Map(this.order.map(id => [id, this.livesStart]));
    this.hands = new Map(this.order.map(id => [id, []]));
    this.outOrder = []; // ids in the order they were eliminated

    this.phase = 'curtain';
    this.phaseEndsAt = 0;
    this.timer = null;

    this.currentIdx = 0;
    this.direction = 1;
    this.cranks = 0;        // public crank count on the current box
    this.haunts = 0;        // ghosts' secret extra cranks
    this.hauntedThisBox = new Set();
    this.pops = 0;
    this.crankedThisTurn = 0;
    this.charmPlayedThisTurn = false;
    this.minCranks = 1;
    this.pendingSkip = false;
    this.pendingDouble = false;

    this.feed = [];
    this.crankSeq = 0;      // monotonic, so clients know a new note happened
    this.lastCrank = null;  // { seq, by }
    this.lastPop = null;    // { id, name, cranks, out, livesLeft }
    this.peeks = new Map(); // playerId -> mood string (private, this turn only)
    this.winnerIds = [];
    this.winsAwarded = false;
  }

  start() {
    this.setPhase('curtain', TIMES.curtain, () => this.beginTurn(0));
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

  say(text, tone = 'plain') {
    this.feed.push({ text, tone });
    if (this.feed.length > 8) this.feed.shift();
  }

  aliveIds() { return this.order.filter(id => (this.lives.get(id) || 0) > 0); }
  alivePlayable() { return this.aliveIds().filter(id => this.isConnected(id)); }
  safeZone() { return Math.max(2, SAFE_START - this.pops); }
  currentId() { return this.order[this.currentIdx]; }

  popChance(extraCranks = 0) {
    const effective = this.cranks + this.haunts + extraCranks;
    return Math.max(0, (effective - this.safeZone()) * HAZARD);
  }

  // ---- turns ----

  beginTurn(idx) {
    if (this.alivePlayable().length <= 1) { this.gameOver(); return; }
    // Whoever's at idx may have died or left (e.g. during the curtain) —
    // never hand the box to an empty chair.
    const id = this.order[idx];
    if (!((this.lives.get(id) || 0) > 0 && this.isConnected(id))) {
      idx = this.nextIdxFrom(idx, 1);
    }
    this.currentIdx = idx;
    this.crankedThisTurn = 0;
    this.charmPlayedThisTurn = false;
    this.minCranks = this.pendingDouble ? 2 : 1;
    this.pendingDouble = false;
    this.peeks.delete(this.currentId());
    this.setPhase('playing', TIMES.turn, () => this.autoTurn());
  }

  // Turn clock ran out: the box does not wait. One reluctant crank, then on.
  autoTurn() {
    if (this.phase !== 'playing') return;
    if (this.crankedThisTurn === 0) {
      this.say(`⏰ ${this.nameOf(this.currentId())} froze — the box cranked itself`, 'spooky');
      const popped = this.doCrank(this.currentId());
      if (popped) return;
    }
    this.nextTurn();
  }

  nextIdxFrom(idx, hops = 1) {
    const n = this.order.length;
    let i = idx;
    let remaining = hops;
    for (let guard = 0; guard < n * 3 && remaining > 0; guard++) {
      i = (i + this.direction + n) % n;
      const id = this.order[i];
      if ((this.lives.get(id) || 0) > 0 && this.isConnected(id)) remaining--;
    }
    return i;
  }

  nextTurn() {
    let hops = 1;
    if (this.pendingSkip) {
      hops = 2;
      this.pendingSkip = false;
      this.say(`⏭️ the box skips right past ${this.nameOf(this.order[this.nextIdxFrom(this.currentIdx, 1)])}`, 'charm');
    }
    this.beginTurn(this.nextIdxFrom(this.currentIdx, hops));
  }

  // Returns true if the box popped (and phase moved on).
  doCrank(playerId) {
    this.cranks += 1;
    this.crankedThisTurn += 1;
    this.crankSeq += 1;
    this.lastCrank = { seq: this.crankSeq, by: playerId };

    if (Math.random() < this.popChance()) {
      this.popOn(playerId);
      return true;
    }

    if (this.crankedThisTurn === 2) this.drawCharm(playerId);
    return false;
  }

  drawCharm(playerId) {
    const hand = this.hands.get(playerId) || [];
    if (hand.length >= HAND_CAP) return;
    const charm = CHARM_KEYS[Math.floor(Math.random() * CHARM_KEYS.length)];
    hand.push(charm);
    this.hands.set(playerId, hand);
    this.say(`✨ ${this.nameOf(playerId)} coaxed a charm out of the box`, 'charm');
  }

  popOn(playerId) {
    const left = (this.lives.get(playerId) || 1) - 1;
    this.lives.set(playerId, left);
    const out = left <= 0;
    if (out) this.outOrder.push(playerId);
    this.lastPop = { id: playerId, name: this.nameOf(playerId), cranks: this.cranks, out, livesLeft: left };
    this.say(out
      ? `💥 POP! ${this.nameOf(playerId)} is OUT — the theatre gains a ghost`
      : `💥 POP! Right in ${this.nameOf(playerId)}'s face (${left} ❤️ left)`, 'pop');

    // Reset the box, wound a little tighter than before.
    this.pops += 1;
    this.cranks = 0;
    this.haunts = 0;
    this.hauntedThisBox.clear();
    this.pendingDouble = false;
    this.pendingSkip = false;
    this.peeks.clear();

    this.setPhase('popped', TIMES.popped, () => this.afterPop());
  }

  afterPop() {
    if (this.alivePlayable().length <= 1) { this.gameOver(); return; }
    this.nextTurn();
  }

  // ---- events ----

  handleEvent(player, type, payload) {
    if (type === 'lets-go' && this.phase === 'curtain') {
      this.beginTurn(0);
      return;
    }

    const yourTurn = this.phase === 'playing' && player.id === this.currentId();

    if (type === 'crank' && yourTurn) {
      this.doCrank(player.id);
      return;
    }

    if (type === 'pass' && yourTurn && this.crankedThisTurn >= this.minCranks) {
      this.nextTurn();
      return;
    }

    if (type === 'charm' && yourTurn && !this.charmPlayedThisTurn) {
      const charm = String(payload.charm || '');
      const hand = this.hands.get(player.id) || [];
      const at = hand.indexOf(charm);
      if (at < 0) return;
      if (charm === 'gloves' && this.crankedThisTurn > 0) return; // too late, you touched it
      hand.splice(at, 1);
      this.charmPlayedThisTurn = true;

      if (charm === 'reverse') {
        this.direction = -this.direction;
        this.say(`🔁 ${player.name} spun the circle around`, 'charm');
      } else if (charm === 'skip') {
        this.pendingSkip = true;
        this.say(`⏭️ ${player.name} readies a skip`, 'charm');
      } else if (charm === 'double') {
        this.pendingDouble = true;
        this.say(`🌀 ${player.name} overwound the spring — next player owes 2 cranks`, 'charm');
      } else if (charm === 'peek') {
        const p = this.popChance(1);
        const mood = p <= 0 ? 'fast asleep 😴' : p < 0.18 ? 'stirring 🫨' : p < 0.4 ? 'grumbling 😾' : 'FURIOUS 🌋';
        this.peeks.set(player.id, mood);
        this.say(`👀 ${player.name} peeked into the box and said nothing`, 'charm');
      } else if (charm === 'gloves') {
        this.say(`🧤 ${player.name} passed the box along, untouched`, 'charm');
        this.nextTurn();
      }
      return;
    }

    if (type === 'haunt' && this.phase === 'playing') {
      const isGhost = (this.lives.get(player.id) === 0);
      if (!isGhost || this.hauntedThisBox.has(player.id)) return;
      this.hauntedThisBox.add(player.id);
      this.haunts += 1;
      this.say('👻 a cold draft turns the crank one notch…', 'spooky');
      return;
    }

    if (type === 'end-game' && this.phase !== 'gameover') {
      this.gameOver();
      return;
    }

    if (type === 'play-again' && this.phase === 'gameover') {
      const here = this.ctx.connected().map(p => p.id);
      this.order = shuffle(here);
      this.livesStart = here.length >= 7 ? 1 : 2;
      this.lives = new Map(here.map(id => [id, this.livesStart]));
      this.hands = new Map(here.map(id => [id, []]));
      this.outOrder = [];
      this.direction = 1;
      this.cranks = 0;
      this.haunts = 0;
      this.hauntedThisBox.clear();
      this.pops = 0;
      this.pendingSkip = false;
      this.pendingDouble = false;
      this.feed = [];
      this.lastPop = null;
      this.peeks.clear();
      this.winnerIds = [];
      this.winsAwarded = false;
      this.beginTurn(0);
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
    // Whoever still breathes wins — preferring players who are actually
    // here (fleeing the theatre should not win you the night).
    const alive = this.alivePlayable().length ? this.alivePlayable() : this.aliveIds();
    const most = Math.max(0, ...alive.map(id => this.lives.get(id) || 0));
    this.winnerIds = alive.filter(id => (this.lives.get(id) || 0) === most);
    if (!this.winsAwarded && this.winnerIds.length) {
      this.winsAwarded = true;
      this.ctx.awardWins(this.winnerIds);
    }
  }

  // ---- hub hooks ----

  onPlayerJoin() {
    // Latecomers heckle from the audience tonight and deal in at play-again.
  }

  onDisconnect(player) {
    if (this.phase === 'gameover') return;
    if (this.alivePlayable().length <= 1) { this.gameOver(); return; }
    if (this.phase === 'playing' && player.id === this.currentId()) {
      this.say(`🚪 ${player.name} fled mid-turn — the box moves on`, 'spooky');
      this.nextTurn();
    }
  }

  dispose() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  // ---- state ----

  stateFor(player) {
    const yourLives = this.lives.get(player.id);
    const base = {
      phase: this.phase,
      endsAt: this.phaseEndsAt,
      cranks: this.cranks,
      pops: this.pops,
      direction: this.direction,
      currentId: this.currentId(),
      currentName: this.nameOf(this.currentId()),
      yourTurn: this.phase === 'playing' && player.id === this.currentId(),
      minCranks: this.minCranks,
      crankedThisTurn: this.crankedThisTurn,
      charmPlayed: this.charmPlayedThisTurn,
      players: this.order.map(id => ({
        id,
        name: this.nameOf(id),
        lives: this.lives.get(id) || 0,
        charms: (this.hands.get(id) || []).length,
        connected: this.isConnected(id),
      })),
      youAreGhost: yourLives === 0,
      youAreAudience: yourLives === undefined,
      canHaunt: yourLives === 0 && !this.hauntedThisBox.has(player.id) && this.phase === 'playing',
      yourCharms: (this.hands.get(player.id) || []).map(k => ({ key: k, ...CHARMS[k] })),
      charmInfo: CHARMS,
      feed: this.feed,
      lastCrank: this.lastCrank,
      livesStart: this.livesStart,
    };

    if (this.peeks.has(player.id)) base.peek = this.peeks.get(player.id);
    if (this.phase === 'popped') base.lastPop = this.lastPop;
    if (this.phase === 'gameover') {
      base.winnerIds = this.winnerIds;
      base.winnerNames = this.winnerIds.map(id => this.nameOf(id));
      // Standings: survivors by lives, then the fallen in reverse death order.
      const alive = this.aliveIds().sort((a, b) => (this.lives.get(b) || 0) - (this.lives.get(a) || 0));
      base.standings = [...alive, ...[...this.outOrder].reverse()].map(id => ({
        id, name: this.nameOf(id), lives: this.lives.get(id) || 0,
      }));
    }
    return base;
  }
}

module.exports = { meta, Game };
