// Magnet Masterpieces — client. Renders each phase of the fridge-poetry
// drawing game. The server is the referee; this file is all theatre.
import { createDoodlePad } from '../canvas.js';
import { escapeHtml, createClock, makeViewCache, renderScoreChips } from '../ui.js';

const MEDALS = ['🥇', '🥈', '🥉'];
const gallery = { round: 0, images: {} };
const ensure = makeViewCache();

function magnetEl(word, tag = 'span') {
  const el = document.createElement(tag);
  if (tag === 'button') el.type = 'button';
  el.className = 'magnet';
  el.textContent = word;
  let hash = 0;
  for (const ch of word) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  el.style.setProperty('--rot', `${(hash % 11) - 5}deg`);
  return el;
}

function promptRail(words) {
  const rail = document.createElement('div');
  rail.className = 'magnet-rail';
  for (const w of words || []) rail.appendChild(magnetEl(w));
  return rail;
}

function phaseShell({ eyebrow, title, sub, clock }) {
  const el = document.createElement('div');
  el.className = 'phase';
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

const builders = {
  curtain(g, ctx) {
    const { el, body } = phaseShell({
      eyebrow: 'Magnet Masterpieces',
      title: 'How it goes',
    });
    body.innerHTML = `
      <ol class="howto">
        <li><b>Word storm.</b> Everyone dumps words onto the fridge — type fast, Enter between words.</li>
        <li><b>The Curator</b> snaps 2–5 magnets together into tonight's prompt.</li>
        <li><b>Everyone else draws it.</b> Trackpad art. The clock is not your friend.</li>
        <li><b>The Curator ranks the gallery.</b> Anonymously. Allegedly fairly.</li>
      </ol>
      <p class="hint">New round, new Curator — everyone gets a turn holding the magnets.</p>
      <button class="btn btn-primary" id="lets-go">Let's go</button>`;
    body.querySelector('#lets-go').addEventListener('click', () => ctx.send('lets-go'));
    return { el };
  },

  wordstorm(g, ctx, state) {
    const clock = createClock(ctx.serverNow);
    const { el, body } = phaseShell({
      eyebrow: `Round ${g.round} of ${g.totalRounds} · Word storm`,
      title: 'Dump the dictionary!',
      sub: `${g.judgeName} curates this round and will build the prompt from these words.`,
      clock,
    });
    body.innerHTML = `
      <form class="storm-form">
        <input maxlength="18" placeholder="any word… then Enter" autocomplete="off" autofocus>
        <button class="btn btn-primary" type="submit">Slap it on</button>
      </form>
      <div class="fridge"><div class="fridge-door storm-board"></div></div>
      <p class="hint storm-count"></p>`;
    const input = body.querySelector('input');
    const board = body.querySelector('.storm-board');
    body.querySelector('form').addEventListener('submit', e => {
      e.preventDefault();
      const text = input.value.trim();
      if (text) ctx.send('word', { text });
      input.value = '';
      input.focus();
    });
    setTimeout(() => input.focus(), 50);
    let shown = 0;
    return {
      el,
      destroy: () => clock.destroy(),
      update(g2) {
        clock.set(g2.endsAt);
        for (; shown < g2.words.length; shown++) {
          board.appendChild(magnetEl(g2.words[shown]));
        }
        el.querySelector('.storm-count').textContent =
          `${g2.yourCount} from you · ${g2.words.length} on the fridge`;
      },
    };
  },

  magnetpick(g, ctx) {
    const clock = createClock(ctx.serverNow);
    const { el, body } = phaseShell({
      eyebrow: `Round ${g.round} of ${g.totalRounds} · The prompt`,
      title: g.youAreJudge ? 'You hold the magnets, Curator' : `${g.judgeName} is composing…`,
      sub: g.youAreJudge
        ? `Snap ${g.pickMin}–${g.pickMax} magnets together. Order matters.`
        : 'Watch the prompt assemble itself on the rail.',
      clock,
    });
    body.innerHTML = `
      <div class="magnet-rail rail-live"></div>
      <div class="fridge"><div class="fridge-door pick-board"></div></div>
      ${g.youAreJudge ? '<button class="btn btn-primary" id="confirm-prompt"></button>' : ''}`;
    const rail = body.querySelector('.rail-live');
    const board = body.querySelector('.pick-board');
    const tiles = new Map();
    for (const word of g.magnets) {
      const tile = magnetEl(word, g.youAreJudge ? 'button' : 'span');
      if (g.youAreJudge) tile.addEventListener('click', () => ctx.send('pick', { word }));
      board.appendChild(tile);
      tiles.set(word, tile);
    }
    const confirm = body.querySelector('#confirm-prompt');
    if (confirm) confirm.addEventListener('click', () => ctx.send('confirm-prompt'));
    return {
      el,
      destroy: () => clock.destroy(),
      update(g2) {
        clock.set(g2.endsAt);
        rail.innerHTML = '';
        if (g2.picked.length === 0) {
          rail.innerHTML = '<span class="rail-hint">the prompt rail awaits…</span>';
        }
        for (const w of g2.picked) rail.appendChild(magnetEl(w));
        for (const [word, tile] of tiles) tile.classList.toggle('picked', g2.picked.includes(word));
        if (confirm) {
          const n = g2.picked.length;
          const ok = n >= g2.pickMin && n <= g2.pickMax;
          confirm.disabled = !ok;
          confirm.textContent = ok ? `Post the prompt (${n} magnets)` : `Pick ${Math.max(g2.pickMin - n, 0) || ''}${n < g2.pickMin ? ' more' : `at most ${g2.pickMax}`}`.trim();
        }
      },
    };
  },

  drawing(g, ctx) {
    const clock = createClock(ctx.serverNow);
    const youDraw = g.youDraw;
    const youSubmitted = g.youSubmitted;
    const { el, body } = phaseShell({
      eyebrow: `Round ${g.round} of ${g.totalRounds} · Studio time`,
      title: youDraw && !youSubmitted ? 'Draw the prompt!' : 'Artists at work',
      sub: youDraw && !youSubmitted ? 'Trackpad, mouse, finger — whatever you have. Submit before the clock dies.'
                   : 'No peeking. The gallery opens when the clock runs out.',
      clock,
    });
    body.appendChild(promptRail(g.prompt));

    let pad = null;
    let sent = false;
    let watchdog = null;
    const status = document.createElement('p');
    status.className = 'hint drawing-status';

    if (youDraw && !youSubmitted) {
      pad = createDoodlePad();
      body.appendChild(pad.el);
      const submit = document.createElement('button');
      submit.className = 'btn btn-primary';
      submit.textContent = 'Submit masterpiece';
      submit.addEventListener('click', deliver);
      body.appendChild(submit);

      function deliver() {
        if (sent) return;
        sent = true;
        pad.setDisabled(true);
        submit.disabled = true;
        submit.textContent = 'Delivered to the gallery ✓';
        ctx.send('drawing', { art: pad.toPNG() });
      }
      // Auto-deliver whatever's on the canvas just before time runs out.
      watchdog = setInterval(() => {
        if (!sent && g.endsAt && g.endsAt - ctx.serverNow() < 1200) deliver();
      }, 300);
    } else {
      const easel = document.createElement('div');
      easel.className = 'easel-board';
      if (youSubmitted) easel.innerHTML = '<span class="easel-chip done">✓ Your masterpiece is in the gallery</span>';
      body.appendChild(easel);
    }
    body.appendChild(status);

    return {
      el,
      destroy() { clock.destroy(); if (watchdog) clearInterval(watchdog); },
      update(g2) {
        clock.set(g2.endsAt);
        const done = g2.board.filter(b => b.submitted).length;
        status.textContent = `${done}/${g2.board.length} masterpieces in`;
        const easel = body.querySelector('.easel-board');
        if (easel) {
          easel.innerHTML = g2.board.map(b =>
            `<span class="easel-chip ${b.submitted ? 'done' : ''}">${b.submitted ? '✓' : '✏️'} ${escapeHtml(b.name)}</span>`
          ).join('');
        }
      },
    };
  },

  judging(g, ctx) {
    const clock = createClock(ctx.serverNow);
    const { el, body } = phaseShell({
      eyebrow: `Round ${g.round} of ${g.totalRounds} · The gallery`,
      title: g.youAreJudge ? 'Rank them, Curator' : `${g.judgeName} deliberates…`,
      sub: g.youAreJudge
        ? 'Click your favorite first, then your next favorite, and so on. Click again to un-rank.'
        : 'The rankings appear as the Curator makes up their mind.',
      clock,
    });
    body.appendChild(promptRail(g.prompt));
    const grid = document.createElement('div');
    grid.className = 'gallery-grid';
    body.appendChild(grid);

    const cards = new Map();
    for (const entry of g.entries) {
      const card = document.createElement(g.youAreJudge ? 'button' : 'div');
      if (g.youAreJudge) card.type = 'button';
      card.className = 'art-card';
      card.innerHTML = `
        <span class="art-label">${entry.key}</span>
        <span class="art-rank" hidden></span>
        <img alt="Drawing ${entry.key}">`;
      grid.appendChild(card);
      cards.set(entry.key, card);
    }

    let order = [...(g.rankOrder || [])];
    let lockBtn = null;
    if (g.youAreJudge) {
      lockBtn = document.createElement('button');
      lockBtn.className = 'btn btn-primary';
      lockBtn.addEventListener('click', () => ctx.send('submit-ranking', { order }));
      body.appendChild(lockBtn);
      for (const [key, card] of cards) {
        card.addEventListener('click', () => {
          const at = order.indexOf(key);
          if (at >= 0) order.splice(at, 1);
          else order.push(key);
          ctx.send('rank-progress', { order });
          paint(order, g);
        });
      }
    }

    function paint(ord, gg) {
      for (const [key, card] of cards) {
        const img = card.querySelector('img');
        if (!img.src && gallery.round === gg.round && gallery.images[key]) {
          img.src = gallery.images[key];
        }
        const rank = ord.indexOf(key);
        const badge = card.querySelector('.art-rank');
        badge.hidden = rank < 0;
        if (rank >= 0) badge.textContent = MEDALS[rank] || `#${rank + 1}`;
        card.classList.toggle('ranked', rank >= 0);
      }
      if (lockBtn) {
        const done = ord.length === cards.size;
        lockBtn.disabled = !done;
        lockBtn.textContent = done ? 'Lock in the ranking' : `Ranked ${ord.length} of ${cards.size}`;
      }
    }
    paint(order, g);

    return {
      el,
      destroy: () => clock.destroy(),
      update(g2) {
        clock.set(g2.endsAt);
        if (!g2.youAreJudge) order = [...(g2.rankOrder || [])];
        paint(order, g2);
      },
    };
  },

  reveal(g, ctx) {
    const clock = createClock(ctx.serverNow);
    const { el, body } = phaseShell({
      eyebrow: `Round ${g.round} of ${g.totalRounds} · The verdict`,
      title: 'The Curator has spoken',
      clock,
    });
    body.appendChild(promptRail(g.prompt));
    const list = document.createElement('div');
    list.className = 'verdict-list';
    if (!g.results || g.results.length === 0) {
      list.innerHTML = '<p class="hint">No drawings this round. The fridge is disappointed in all of you.</p>';
    }
    for (const r of g.results || []) {
      const row = document.createElement('div');
      row.className = 'verdict-row' + (r.rank === 1 ? ' first' : '');
      row.dataset.key = r.key;
      const src = (gallery.round === g.round && gallery.images[r.key]) || '';
      row.innerHTML = `
        <span class="verdict-medal">${MEDALS[r.rank - 1] || `#${r.rank}`}</span>
        <img alt="Drawing ${r.key}" ${src ? `src="${src}"` : ''}>
        <span class="verdict-name">${escapeHtml(r.name)}</span>
        <b class="verdict-points">+${r.points}</b>`;
      list.appendChild(row);
    }
    body.appendChild(list);
    const next = document.createElement('button');
    next.className = 'btn btn-primary';
    next.textContent = g.round >= g.totalRounds ? 'To the podium →' : 'Next round →';
    next.addEventListener('click', () => ctx.send('next'));
    body.appendChild(next);
    function paintImages(g2) {
      if (gallery.round !== g2.round) return;
      for (const row of list.querySelectorAll('.verdict-row')) {
        const img = row.querySelector('img');
        const src = gallery.images[row.dataset.key];
        if (src && img && img.src !== src) img.src = src;
      }
    }
    paintImages(g);
    return {
      el,
      destroy: () => clock.destroy(),
      update(g2) {
        clock.set(g2.endsAt);
        paintImages(g2);
      },
    };
  },

  podium(g, ctx) {
    const { el, body } = phaseShell({
      eyebrow: 'Magnet Masterpieces',
      title: 'Final curtain!',
    });
    const winners = g.standings.filter(s => g.winnerIds.includes(s.id)).map(s => s.name);
    body.innerHTML = `
      ${winners.length ? `<p class="podium-banner">👑 ${escapeHtml(winners.join(' & '))} take${winners.length === 1 ? 's' : ''} the night!</p>` : ''}
      <div class="standings"></div>
      <div class="btn-row">
        <button class="btn btn-primary" id="again">Run it back</button>
        <button class="btn btn-ghost" id="lobby">Back to the playhouse</button>
      </div>`;
    const standings = body.querySelector('.standings');
    g.standings.forEach((s, i) => {
      const row = document.createElement('div');
      row.className = 'standing-row' + (g.winnerIds.includes(s.id) ? ' winner' : '');
      row.innerHTML = `<span>${MEDALS[i] || `#${i + 1}`} ${escapeHtml(s.name)}</span><b>${s.score} pts</b>`;
      standings.appendChild(row);
    });
    body.querySelector('#again').addEventListener('click', () => ctx.send('play-again'));
    body.querySelector('#lobby').addEventListener('click', () => ctx.send('to-lobby'));
    return { el };
  },
};

export default {
  id: 'magnet-masterpieces',
  scene: 'studio',
  destroy() {
    ensure.clear();
  },
  onGallery(payload) {
    gallery.round = payload.round;
    gallery.images = payload.images;
  },
  render(root, state, ctx) {
    const g = state.game;
    renderScoreChips(ctx.topbarSlot, g.scores, state.you.id, g.judgeId);
    const key = `${g.phase}:${g.round}:${g.youAreJudge}:${!!g.youSubmitted}`;
    const build = builders[g.phase] || builders.curtain;
    const view = ensure(root, key, () => build(g, ctx, state));
    if (view.update) view.update(g, state);
  },
};
