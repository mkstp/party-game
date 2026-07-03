// Trapdoor Derby — client. Draws the serpentine board, the pace cards, and
// replays the server's `reveal.moves` list as a step-by-step animation with
// captions. The server already moved everyone; this is the puppet show.
import { escapeHtml, createClock, makeViewCache } from '../ui.js';
import { critterSVG } from '../mascots.js';
import { sfx } from '../sound.js';

const ensure = makeViewCache();
const COLS = 7;

const TILE_ICONS = {
  start: '🎟️',
  finish: '🌟',
  trap: '🕳️',
  spring: '➰',
  jack: '🎁',
  portal: '🌀',
  plain: '',
};

const SEGMENT_FX = {
  walked: { text: null, sound: 'hop' },
  collided: { text: '💥 tangled!', sound: 'bonk' },
  cursed: { text: '💀 CURSED!', sound: 'fall' },
  trapdoor: { text: '🕳️ trapdoor!', sound: 'fall' },
  portal: { text: '🌀 portal!', sound: 'whoosh' },
  spring: { text: '➰ boing!', sound: 'hop' },
  'jack-swap': { text: '🎁 SWAP!', sound: 'pop' },
  swapped: { text: '🔁 swapped!', sound: 'whoosh' },
  'jack-setback': { text: '🎁 pop! −4', sound: 'fall' },
  'jack-boost': { text: '🎁 pop! +2', sound: 'hop' },
  'jack-gust': { text: '🎁 a mighty gust!', sound: 'pop' },
  gusted: { text: '💨 −1', sound: 'bonk' },
  'jack-wink': { text: '🎁 …it winked.', sound: 'flip' },
};

function phaseShell({ eyebrow, title, sub, clock }) {
  const el = document.createElement('div');
  el.className = 'phase derby-phase';
  el.innerHTML = `
    <header class="phase-head">
      <div>
        <p class="eyebrow">${escapeHtml(eyebrow)}</p>
        <h2>${escapeHtml(title)}</h2>
        ${sub ? `<p class="phase-sub">${escapeHtml(sub)}</p>` : ''}
      </div>
    </header>
    <div class="phase-body"></div>`;
  if (clock) el.querySelector('.phase-head').appendChild(clock.el);
  return { el, body: el.querySelector('.phase-body') };
}

// Builds the serpentine board plus a token layer, and returns helpers to
// move tokens around it. Tokens are the same fuzzy critters as the lobby.
function buildBoard(g, youId) {
  const wrap = document.createElement('div');
  wrap.className = 'derby-board';
  const rows = Math.ceil((g.lastTile + 1) / COLS);
  wrap.style.setProperty('--rows', rows);
  wrap.style.setProperty('--cols', COLS);

  const tileEls = [];
  for (let i = 0; i <= g.lastTile; i++) {
    const tile = g.board[i];
    const row = Math.floor(i / COLS);
    const col = row % 2 === 0 ? i % COLS : COLS - 1 - (i % COLS);
    const el = document.createElement('div');
    el.className = `derby-tile tile-${tile.t}` + (tile.t === 'portal' ? ` portal-${tile.pair}` : '');
    el.style.gridRow = rows - row;
    el.style.gridColumn = col + 1;
    el.innerHTML = `<i>${TILE_ICONS[tile.t] || ''}</i><em>${i === 0 ? 'GO' : i === g.lastTile ? 'FIN' : i}</em>`;
    wrap.appendChild(el);
    tileEls.push(el);
  }

  const layer = document.createElement('div');
  layer.className = 'derby-tokens';
  wrap.appendChild(layer);

  const tokens = new Map();
  const at = new Map(); // id -> tile
  for (const p of g.positions) {
    const tok = document.createElement('div');
    tok.className = 'derby-token' + (p.id === youId ? ' you' : '') + (p.connected ? '' : ' away');
    tok.innerHTML = `${critterSVG(p.id)}<span>${escapeHtml(p.name)}</span>`;
    layer.appendChild(tok);
    tokens.set(p.id, tok);
    at.set(p.id, p.tile);
  }

  function place() {
    const stacks = new Map();
    for (const [id, tile] of at) {
      if (!stacks.has(tile)) stacks.set(tile, []);
      stacks.get(tile).push(id);
    }
    for (const [tile, ids] of stacks) {
      const cell = tileEls[tile];
      if (!cell) continue;
      ids.forEach((id, i) => {
        const tok = tokens.get(id);
        const spread = (i - (ids.length - 1) / 2) * 14;
        tok.style.transform =
          `translate(${cell.offsetLeft + cell.offsetWidth / 2 + spread}px, ${cell.offsetTop + cell.offsetHeight / 2 - 6 - i * 4}px)`;
        tok.style.zIndex = 10 + i;
      });
    }
  }

  function caption(tile, text) {
    const cell = tileEls[tile];
    if (!cell) return;
    const note = document.createElement('span');
    note.className = 'derby-caption';
    note.textContent = text;
    note.style.left = `${cell.offsetLeft + cell.offsetWidth / 2}px`;
    note.style.top = `${cell.offsetTop}px`;
    wrap.appendChild(note);
    setTimeout(() => note.remove(), 1600);
  }

  return {
    el: wrap,
    place,
    moveToken(id, tile) { at.set(id, tile); place(); },
    setPositions(list) { for (const p of list) at.set(p.id, p.tile); place(); },
    highlight(id, on) { const t = tokens.get(id); if (t) t.classList.toggle('moving', on); },
    caption,
  };
}

const builders = {
  curtain(g, ctx) {
    const { el, body } = phaseShell({
      eyebrow: 'Trapdoor Derby',
      title: 'Rules of the road',
      sub: 'The stage floor was inspected in 1962. It did not pass.',
    });
    body.innerHTML = `
      <ol class="howto">
        <li><b>Every round, secretly pick a pace card:</b> Tiptoe 1 · Strut 2 · Scurry 3 · Leap 5.</li>
        <li><b>Match someone else's card</b> and you collide backstage — both shuffle forward just 1.</li>
        <li><b>One card each round is cursed</b> by Old Poppy. Pick it and go BACK 2.</li>
        <li><b>The floor plays too:</b> trapdoors 🕳️ drop you, portals 🌀 teleport you, springs ➰ launch you, boxes 🎁 do whatever they feel like.</li>
        <li><b>First to the spotlight 🌟 wins.</b></li>
      </ol>
      <button class="btn btn-primary" id="lets-go">Places, everyone!</button>`;
    body.querySelector('#lets-go').addEventListener('click', () => ctx.send('lets-go'));
    return { el };
  },

  pick(g, ctx, state) {
    const clock = createClock(ctx.serverNow);
    const { el, body } = phaseShell({
      eyebrow: `Round ${g.round} · pick your pace`,
      title: g.youRace ? 'Choose. Quietly.' : 'The racers deliberate…',
      sub: g.youRace ? 'Same card as someone else = collision. And one of these is cursed.' : 'You join at the start of the next round — enjoy the carnage till then.',
      clock,
    });

    const board = buildBoard(g, state.you.id);
    body.appendChild(board.el);

    const hand = document.createElement('div');
    hand.className = 'derby-hand';
    body.appendChild(hand);
    const cardEls = new Map();
    if (g.youRace) {
      for (const card of g.cards) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'pace-card';
        b.innerHTML = `<span>${card.icon}</span><b>${escapeHtml(card.name)}</b><i>${card.value}</i>`;
        b.addEventListener('click', () => { sfx.flip(); ctx.send('pick', { value: card.value }); });
        hand.appendChild(b);
        cardEls.set(card.value, b);
      }
    }

    const meter = document.createElement('p');
    meter.className = 'hint derby-meter';
    body.appendChild(meter);

    requestAnimationFrame(() => board.place());
    const onResize = () => board.place();
    window.addEventListener('resize', onResize);

    return {
      el,
      destroy() { clock.destroy(); window.removeEventListener('resize', onResize); },
      update(g2) {
        clock.set(g2.endsAt);
        board.setPositions(g2.positions);
        for (const [value, b] of cardEls) b.classList.toggle('picked', g2.yourPick === value);
        meter.textContent = `${(g2.lockedIn || []).length}/${g2.expected} paces locked` +
          (g2.yourPick ? ' · you can still change your mind' : '');
      },
    };
  },

  reveal(g, ctx, state) {
    const clock = createClock(ctx.serverNow);
    const { el, body } = phaseShell({
      eyebrow: `Round ${g.round} · the reveal`,
      title: 'And they\'re off!',
      clock,
    });

    // The curse banner and everyone's cards.
    const strip = document.createElement('div');
    strip.className = 'reveal-strip';
    const cursed = g.reveal.cursedCard;
    strip.innerHTML = `
      <p class="curse-banner">💀 Old Poppy cursed <b>${cursed.icon} ${escapeHtml(cursed.name)} (${cursed.value})</b> this round!</p>
      <div class="reveal-cards">
        ${g.reveal.picks.map(p => `
          <span class="reveal-pick ${p.cursed ? 'cursed' : p.collided ? 'collided' : ''}">
            <b>${escapeHtml(p.name)}</b>
            <i>${g.cards.find(c => c.value === p.value).icon} ${p.value}</i>
            <em>${p.cursed ? '💀 −2' : p.collided ? '💥 +1' : `+${p.value}`}</em>
          </span>`).join('')}
      </div>`;
    body.appendChild(strip);

    const board = buildBoard(g, state.you.id);
    body.appendChild(board.el);

    // Rewind every token to its round-start position, then replay the story.
    const startPos = new Map(g.positions.map(p => [p.id, p.tile]));
    const seen = new Set();
    for (const move of g.reveal.moves) {
      if (!seen.has(move.id)) {
        seen.add(move.id);
        startPos.set(move.id, move.path[0].from);
      }
    }

    const timers = [];
    function schedule(fn, ms) { timers.push(setTimeout(fn, ms)); }

    requestAnimationFrame(() => {
      board.setPositions([...startPos].map(([id, tile]) => ({ id, tile })));
      sfx.flip();

      let t = 1400; // let everyone read the cards first
      for (const move of g.reveal.moves) {
        for (const seg of move.path) {
          schedule(() => {
            const fx = SEGMENT_FX[seg.why] || SEGMENT_FX.walked;
            board.highlight(move.id, true);
            board.moveToken(move.id, seg.to);
            const text = seg.why === 'jack-swap' && seg.withName
              ? `🎁 swaps with ${seg.withName}!` : fx.text;
            if (text) board.caption(seg.to, text);
            if (fx.sound && sfx[fx.sound]) sfx[fx.sound]();
            schedule(() => board.highlight(move.id, false), 420);
          }, t);
          t += seg.why === 'walked' ? 480 : 780;
        }
      }
      if (g.reveal.finisherNames.length) {
        schedule(() => {
          sfx.fanfare();
          board.caption(g.lastTile, `🏁 ${g.reveal.finisherNames.join(' & ')}!`);
        }, t + 200);
      }
    });

    const onResize = () => board.place();
    window.addEventListener('resize', onResize);

    return {
      el,
      destroy() {
        clock.destroy();
        window.removeEventListener('resize', onResize);
        for (const timer of timers) clearTimeout(timer);
      },
      update: g2 => clock.set(g2.endsAt),
    };
  },

  podium(g, ctx, state) {
    const { el, body } = phaseShell({
      eyebrow: 'Trapdoor Derby',
      title: g.raceEnded === 'finish' ? 'A winner reaches the spotlight!' : 'The stage manager calls time',
    });
    const winners = g.standings.filter(s => (g.winnerIds || []).includes(s.id)).map(s => s.name);
    body.innerHTML = `
      ${winners.length ? `<p class="podium-banner">👑 ${escapeHtml(winners.join(' & '))} take${winners.length === 1 ? 's' : ''} the derby!</p>` : ''}
      <div class="standings"></div>
      <div class="btn-row">
        <button class="btn btn-primary" id="again">Rematch — new floor</button>
        <button class="btn btn-ghost" id="lobby">Back to the playhouse</button>
      </div>`;
    const standings = body.querySelector('.standings');
    g.standings.forEach((s, i) => {
      const row = document.createElement('div');
      row.className = 'standing-row' + ((g.winnerIds || []).includes(s.id) ? ' winner' : '');
      row.innerHTML = `<span>#${i + 1} ${escapeHtml(s.name)}${s.id === state.you.id ? ' (you)' : ''}</span>` +
        `<b>${s.finished ? '🌟 finished' : `tile ${s.tile}`}</b>`;
      standings.appendChild(row);
    });
    sfx.tada();
    body.querySelector('#again').addEventListener('click', () => ctx.send('play-again'));
    body.querySelector('#lobby').addEventListener('click', () => ctx.send('to-lobby'));
    return { el };
  },
};

export default {
  id: 'trapdoor-derby',
  scene: 'boards',
  destroy() {
    ensure.clear();
  },
  render(root, state, ctx) {
    const g = state.game;
    ctx.topbarSlot.innerHTML = '';
    for (const p of [...g.positions].sort((a, b) => b.tile - a.tile)) {
      const chip = document.createElement('span');
      chip.className = 'score-chip' + (p.id === state.you.id ? ' you' : '');
      chip.innerHTML = `${escapeHtml(p.name)} <b>${p.finished ? '🌟' : p.tile}</b>`;
      ctx.topbarSlot.appendChild(chip);
    }
    const key = `${g.phase}:${g.round}:${g.youRace}`;
    const build = builders[g.phase] || builders.curtain;
    const view = ensure(root, key, () => build(g, ctx, state));
    if (view.update) view.update(g, state);
  },
};
