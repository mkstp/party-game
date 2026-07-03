// Trapdoor Derby — a footrace across a booby-trapped stage.
//
// Every round, everyone secretly picks a pace card (1 / 2 / 3 / 5). Then the
// reveal: players who picked the SAME card collide in the wings and shuffle
// forward 1. One card each round is secretly cursed by Old Poppy — picking it
// sends you 2 tiles backwards. Survivors move, then the stage itself gets a
// say: trapdoors, portal pairs, springs, and jack-in-the-boxes full of chaos.
// First to the spotlight tile wins.
//
// The server owns the board, the curse, and all movement; the client replays
// the `reveal.moves` list as an animation.

const meta = {
  id: 'trapdoor-derby',
  title: 'Trapdoor Derby',
  tagline: 'Pick a pace. Dodge the curse. Mind the floor.',
  blurb: 'A board-game footrace across the stage. Everyone secretly picks a pace card each round — match someone else\'s card and you collide; pick the secretly cursed card and the floor bites you. Trapdoors, portals, springs, and jack-in-the-boxes handle the rest. First to the spotlight wins.',
  minPlayers: 2,
  maxPlayers: 10,
  bestWith: '3–8 players',
  mascot: { name: 'Dash', color: '#E8842E', variant: 'dash' },
};

const FAST = !!process.env.PLAYHOUSE_FAST;
const T = (ms) => (FAST ? Math.max(300, Math.round(ms / 30)) : ms);
const TIMES = {
  curtain: 12000,
  pick: 16000,
  revealBase: 5000, // + per-mover padding, computed per round
};

const LAST_TILE = 33; // 34 tiles, 0 = start, 33 = the spotlight
const ROUND_CAP = 25;
const CHAIN_CAP = 3;  // max tile effects triggered by one move

const CARDS = [
  { value: 1, name: 'Tiptoe', icon: '🤫' },
  { value: 2, name: 'Strut', icon: '💃' },
  { value: 3, name: 'Scurry', icon: '🏃' },
  { value: 5, name: 'Leap', icon: '🤸' },
];
const CARD_VALUES = CARDS.map(c => c.value);

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Lay traps on a fresh board. Specials never touch start, finish, or each
// other's tiles, and they stay spread out so no stretch is pure carnage.
function buildBoard() {
  const tiles = Array.from({ length: LAST_TILE + 1 }, () => ({ t: 'plain' }));
  tiles[0] = { t: 'start' };
  tiles[LAST_TILE] = { t: 'finish' };

  const free = shuffle(Array.from({ length: 29 }, (_, i) => i + 3)); // tiles 3..31
  const take = () => free.pop();

  for (let i = 0; i < 4; i++) {
    const at = take();
    tiles[at] = { t: 'trap', fall: Math.max(1, at - (4 + Math.floor(Math.random() * 4))) };
  }
  for (let i = 0; i < 2; i++) {
    const a = take();
    const b = take();
    tiles[a] = { t: 'portal', pair: i, link: b };
    tiles[b] = { t: 'portal', pair: i, link: a };
  }
  for (let i = 0; i < 3; i++) tiles[take()] = { t: 'spring' };
  for (let i = 0; i < 3; i++) tiles[take()] = { t: 'jack' };
  return tiles;
}

class Game {
  constructor(ctx, roster) {
    this.ctx = ctx;
    this.racers = roster.map(p => p.id);
    this.board = buildBoard();
    this.positions = new Map(this.racers.map(id => [id, 0]));
    this.round = 0;
    this.phase = 'curtain';
    this.phaseEndsAt = 0;
    this.timer = null;

    this.picks = new Map();   // playerId -> card value (this round)
    this.cursedValue = null;  // secret until reveal
    this.reveal = null;       // last round's full story, for the animation
    this.finishers = [];      // ids that have crossed, in finish order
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

  activeRacers() {
    return this.racers.filter(id => this.isConnected(id) && !this.finishers.includes(id));
  }

  // ---- rounds ----

  beginRound() {
    for (const id of this.pendingJoiners) {
      if (!this.racers.includes(id)) {
        this.racers.push(id);
        this.positions.set(id, 0);
      }
    }
    this.pendingJoiners = [];

    this.round += 1;
    if (this.round > ROUND_CAP) { this.showPodium(); return; }
    this.picks = new Map();
    this.cursedValue = CARD_VALUES[Math.floor(Math.random() * CARD_VALUES.length)];
    this.setPhase('pick', TIMES.pick, () => this.resolveRound());
  }

  allPicksIn() {
    return this.activeRacers().every(id => this.picks.has(id));
  }

  resolveRound() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;

    const movers = this.activeRacers();
    // Stragglers get a random card slapped into their hand.
    for (const id of movers) {
      if (!this.picks.has(id)) this.picks.set(id, CARD_VALUES[Math.floor(Math.random() * CARD_VALUES.length)]);
    }

    // Collisions: everyone who matched cards shuffles forward 1 instead.
    const byValue = new Map();
    for (const id of movers) {
      const v = this.picks.get(id);
      if (!byValue.has(v)) byValue.set(v, []);
      byValue.get(v).push(id);
    }

    const picksOut = movers.map(id => {
      const value = this.picks.get(id);
      return {
        id,
        name: this.nameOf(id),
        value,
        cursed: value === this.cursedValue,
        collided: byValue.get(value).length > 1,
      };
    });

    const moves = [];
    const newFinishers = [];

    for (const id of shuffle(movers)) {
      const pick = picksOut.find(p => p.id === id);
      const path = [];
      const from = this.positions.get(id);
      let delta;
      let why;
      if (pick.cursed) { delta = -2; why = 'cursed'; }
      else if (pick.collided) { delta = 1; why = 'collided'; }
      else { delta = pick.value; why = 'walked'; }

      let to = Math.max(0, Math.min(LAST_TILE, from + delta));
      path.push({ from, to, why });
      this.positions.set(id, to);

      // The floor reacts. Chained effects are capped so nobody pinballs forever.
      for (let hop = 0; hop < CHAIN_CAP && to < LAST_TILE; hop++) {
        const tile = this.board[to];
        if (tile.t === 'trap') {
          const fell = tile.fall;
          path.push({ from: to, to: fell, why: 'trapdoor' });
          to = fell;
        } else if (tile.t === 'portal') {
          path.push({ from: to, to: tile.link, why: 'portal' });
          to = tile.link;
          this.positions.set(id, to);
          break; // the twin is a portal too — no bouncing back, walk off it
        } else if (tile.t === 'spring') {
          const sprung = Math.min(LAST_TILE, to + 3);
          path.push({ from: to, to: sprung, why: 'spring' });
          to = sprung;
        } else if (tile.t === 'jack') {
          const chaos = this.jackChaos(id, to, moves);
          if (chaos) { path.push(chaos); to = chaos.to; }
          else break;
        } else break;
        this.positions.set(id, to);
      }

      moves.push({ id, name: this.nameOf(id), path });
      if (to >= LAST_TILE) newFinishers.push(id);
    }

    for (const id of newFinishers) this.finishers.push(id);

    this.reveal = {
      round: this.round,
      cursedValue: this.cursedValue,
      cursedCard: CARDS.find(c => c.value === this.cursedValue),
      picks: picksOut,
      moves,
      finisherNames: newFinishers.map(id => this.nameOf(id)),
    };

    const ms = TIMES.revealBase + moves.length * 900;
    this.setPhase('reveal', Math.min(ms, 14000), () => {
      if (this.finishers.length > 0) this.showPodium();
      else this.beginRound();
    });
  }

  // A jack-in-the-box tile pops with a random opinion about the race.
  // Some outcomes move OTHER people; those get their own entries in `moves`
  // so the client can replay everything in exact order.
  jackChaos(id, at, moves) {
    const roll = Math.random();
    // Never yank someone who crossed the line earlier this same round —
    // they're not in this.finishers yet, but their race is over.
    const others = this.activeRacers()
      .filter(o => o !== id && (this.positions.get(o) || 0) < LAST_TILE);
    if (roll < 0.25 && others.length) {
      const mark = others[Math.floor(Math.random() * others.length)];
      const mine = at;
      const theirs = this.positions.get(mark);
      this.positions.set(mark, mine);
      moves.push({ id: mark, name: this.nameOf(mark), path: [{ from: theirs, to: mine, why: 'swapped' }] });
      return { from: mine, to: theirs, why: 'jack-swap', withName: this.nameOf(mark) };
    }
    if (roll < 0.45) {
      return { from: at, to: Math.max(0, at - 4), why: 'jack-setback' };
    }
    if (roll < 0.65) {
      return { from: at, to: Math.min(LAST_TILE, at + 2), why: 'jack-boost' };
    }
    if (roll < 0.85 && others.length) {
      for (const o of others) {
        const was = this.positions.get(o);
        const now = Math.max(0, was - 1);
        if (was !== now) {
          this.positions.set(o, now);
          moves.push({ id: o, name: this.nameOf(o), path: [{ from: was, to: now, why: 'gusted' }] });
        }
      }
      return { from: at, to: at, why: 'jack-gust' };
    }
    return { from: at, to: at, why: 'jack-wink' };
  }

  showPodium() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.phase = 'podium';
    this.phaseEndsAt = 0;
    if (!this.winsAwarded) {
      this.winsAwarded = true;
      if (this.finishers.length) this.ctx.awardWins(this.finishers);
    }
  }

  standings() {
    const rank = (id) => {
      const at = this.finishers.indexOf(id);
      return at >= 0 ? 1000 - at : this.positions.get(id) || 0;
    };
    return [...this.racers]
      .sort((a, b) => rank(b) - rank(a))
      .map(id => ({
        id,
        name: this.nameOf(id),
        tile: this.positions.get(id) || 0,
        finished: this.finishers.includes(id),
      }));
  }

  // ---- events ----

  handleEvent(player, type, payload) {
    if (type === 'lets-go' && this.phase === 'curtain') {
      this.beginRound();
      return;
    }

    if (type === 'pick' && this.phase === 'pick') {
      if (!this.activeRacers().includes(player.id)) return;
      const value = Number(payload.value);
      if (!CARD_VALUES.includes(value)) return;
      this.picks.set(player.id, value); // changing your mind is allowed…
      if (this.allPicksIn()) this.resolveRound(); // …until it isn't
      return;
    }

    if (type === 'play-again' && this.phase === 'podium') {
      const here = this.ctx.connected().map(p => p.id);
      this.racers = [...here];
      this.board = buildBoard();
      this.positions = new Map(here.map(id => [id, 0]));
      this.round = 0;
      this.finishers = [];
      this.reveal = null;
      this.pendingJoiners = [];
      this.winsAwarded = false;
      this.beginRound();
      return;
    }

    if (type === 'to-lobby' && this.phase === 'podium') {
      this.ctx.end();
    }
  }

  // ---- hub hooks ----

  onPlayerJoin(player) {
    if (!this.pendingJoiners.includes(player.id)) this.pendingJoiners.push(player.id);
  }

  onDisconnect() {
    if (this.phase === 'podium') return;
    if (this.ctx.connected().length < 2) { this.showPodium(); return; }
    if (this.phase === 'pick' && this.allPicksIn()) this.resolveRound();
  }

  dispose() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  // ---- state ----

  stateFor(player) {
    const base = {
      phase: this.phase,
      endsAt: this.phaseEndsAt,
      round: this.round,
      roundCap: ROUND_CAP,
      lastTile: LAST_TILE,
      cards: CARDS,
      board: this.board,
      positions: this.racers.map(id => ({
        id,
        name: this.nameOf(id),
        tile: this.positions.get(id) || 0,
        connected: this.isConnected(id),
        finished: this.finishers.includes(id),
      })),
      youRace: this.racers.includes(player.id),
    };

    if (this.phase === 'pick') {
      return {
        ...base,
        yourPick: this.picks.get(player.id) ?? null,
        lockedIn: this.activeRacers().filter(id => this.picks.has(id)).map(id => this.nameOf(id)),
        expected: this.activeRacers().length,
      };
    }
    if (this.phase === 'reveal') {
      return { ...base, reveal: this.reveal };
    }
    if (this.phase === 'podium') {
      return {
        ...base,
        standings: this.standings(),
        winnerIds: this.finishers.length ? [...this.finishers] : [],
        raceEnded: this.finishers.length > 0 ? 'finish' : 'rounds',
      };
    }
    return base; // curtain
  }
}

module.exports = { meta, Game };
