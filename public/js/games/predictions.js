// How Well Do You Know Us? — client for the anonymous prediction game.
import { escapeHtml, createClock, makeViewCache, renderScoreChips } from '../ui.js';
import { monsterSVG } from '../mascots.js';

const MEDALS = ['1st', '2nd', '3rd'];
const ensure = makeViewCache();

function mascotColor(state) {
  const meta = state.games.find(m => m.id === 'predictions');
  return meta ? meta.mascot.color : '#E05FA9';
}

function shell(g, state, { eyebrow, title, sub, clock }) {
  const el = document.createElement('div');
  el.className = 'parlor-card knowus-card';
  el.style.setProperty('--mascot-color', mascotColor(state));
  el.innerHTML = `
    <div class="knowus-layout">
      <aside class="knowus-mascot" aria-hidden="true">
        ${monsterSVG('gabby', mascotColor(state))}
        <span class="speech-bubble">${escapeHtml(g.targetName)} is in the hot seat</span>
      </aside>
      <section class="knowus-main">
        <header class="phase-head">
          <div>
            <p class="eyebrow">${escapeHtml(eyebrow)}</p>
            <h2>${escapeHtml(title)}</h2>
            ${sub ? `<p class="phase-sub">${escapeHtml(sub)}</p>` : ''}
          </div>
        </header>
        <div class="prompt-card">
          <span>Tonight's prompt</span>
          <p>${escapeHtml(g.question)}</p>
        </div>
        <div class="card-body"></div>
      </section>
    </div>`;
  if (clock) el.querySelector('.phase-head').appendChild(clock.el);
  return { el, body: el.querySelector('.card-body') };
}

const builders = {
  writing(g, ctx, state) {
    const clock = createClock(ctx.serverNow);
    const { el, body } = shell(g, state, {
      eyebrow: `Spotlight: ${g.targetName}`,
      title: g.targetIsYou ? 'Write the truth. Quickly.' : `Predict ${g.targetName}`,
      sub: g.targetIsYou
        ? 'Everyone already sees the prompt. Your answer stays hidden until the reveal.'
        : 'Guess the exact vibe of their answer. Names stay hidden while the spotlight ranks.',
      clock,
    });

    if (g.youSubmitted) {
      body.innerHTML = `
        <div class="locked-note">
          <b>${g.targetIsYou ? 'Answer sealed.' : 'Prediction sealed.'}</b>
          <span>Waiting on the rest of the room.</span>
        </div>
        <p class="hint submit-meter"></p>`;
    } else {
      body.innerHTML = `
        <textarea maxlength="200" placeholder="${g.targetIsYou ? 'Your true answer...' : `Your prediction for ${escapeHtml(g.targetName)}...`}"></textarea>
        <button class="btn btn-primary">${g.targetIsYou ? 'Seal my answer' : 'Send anonymous prediction'}</button>
        <p class="hint submit-meter"></p>`;
      const input = body.querySelector('textarea');
      const btn = body.querySelector('button');
      btn.addEventListener('click', () => {
        if (!input.value.trim()) { input.focus(); return; }
        btn.disabled = true;
        ctx.send(g.targetIsYou ? 'answer' : 'guess', { text: input.value });
      });
      setTimeout(() => input.focus(), 50);
    }

    return {
      el,
      destroy: () => clock.destroy(),
      update(g2) {
        clock.set(g2.endsAt);
        const meter = body.querySelector('.submit-meter');
        if (meter) meter.textContent = `${g2.submittedCount}/${g2.expectedCount} sealed`;
      },
    };
  },

  judging(g, ctx, state) {
    const clock = createClock(ctx.serverNow);
    const { el, body } = shell(g, state, {
      eyebrow: 'Anonymous pile',
      title: g.targetIsYou ? 'Rank the predictions' : `${g.targetName} is ranking`,
      sub: g.targetIsYou
        ? 'Click the closest prediction first, then the rest. Only your #1 gives out a point.'
        : 'The cards stay anonymous until the ranking is locked.',
      clock,
    });

    if (g.targetIsYou && g.targetAnswer) {
      const truth = document.createElement('div');
      truth.className = 'truth-reminder';
      truth.innerHTML = `<span>Your sealed answer</span><p>${escapeHtml(g.targetAnswer)}</p>`;
      body.appendChild(truth);
    }

    const grid = document.createElement('div');
    grid.className = 'anonymous-grid';
    body.appendChild(grid);
    const cards = new Map();
    for (const entry of g.entries || []) {
      const card = document.createElement(g.targetIsYou ? 'button' : 'div');
      if (g.targetIsYou) card.type = 'button';
      card.className = 'anonymous-card';
      card.innerHTML = `
        <span class="anon-label">${entry.key}</span>
        <span class="anon-rank" hidden></span>
        <p>${escapeHtml(entry.text)}</p>`;
      grid.appendChild(card);
      cards.set(entry.key, card);
    }

    let order = [...(g.rankOrder || [])];
    let submit = null;
    if (g.targetIsYou) {
      submit = document.createElement('button');
      submit.className = 'btn btn-primary';
      submit.addEventListener('click', () => ctx.send('submit-ranking', { order }));
      body.appendChild(submit);
      for (const [key, card] of cards) {
        card.addEventListener('click', () => {
          const at = order.indexOf(key);
          if (at >= 0) order.splice(at, 1);
          else order.push(key);
          ctx.send('rank-progress', { order });
          paint(order);
        });
      }
    }

    function paint(ord) {
      for (const [key, card] of cards) {
        const rank = ord.indexOf(key);
        const badge = card.querySelector('.anon-rank');
        badge.hidden = rank < 0;
        if (rank >= 0) badge.textContent = MEDALS[rank] || `#${rank + 1}`;
        card.classList.toggle('ranked', rank >= 0);
      }
      if (submit) {
        const done = ord.length === cards.size;
        submit.disabled = !done;
        submit.textContent = done ? 'Lock ranking and reveal names' : `Ranked ${ord.length} of ${cards.size}`;
      }
    }
    paint(order);

    return {
      el,
      destroy: () => clock.destroy(),
      update(g2) {
        clock.set(g2.endsAt);
        if (!g2.targetIsYou) order = [...(g2.rankOrder || [])];
        paint(order);
      },
    };
  },

  reveal(g, ctx, state) {
    const clock = createClock(ctx.serverNow);
    const { el, body } = shell(g, state, {
      eyebrow: 'Names on the evidence board',
      title: 'The reveal',
      sub: 'Only the top-ranked prediction gets the point.',
      clock,
    });
    body.innerHTML = `
      <div class="reveal-answer">
        <span class="reveal-label">${escapeHtml(g.targetName)} actually wrote</span>
        <p>${escapeHtml(g.targetAnswer)}</p>
      </div>
      <div class="prediction-results"></div>
      <div class="btn-row">
        <button class="btn btn-primary" id="next-turn">Next prompt</button>
        <button class="btn btn-ghost" id="end-game">End game</button>
      </div>`;
    const list = body.querySelector('.prediction-results');
    if (!g.results || g.results.length === 0) {
      list.innerHTML = '<p class="hint">No predictions made it to the board this round.</p>';
    }
    for (const r of g.results || []) {
      const row = document.createElement('div');
      row.className = 'prediction-row' + (r.point ? ' winner' : '');
      row.innerHTML = `
        <span class="prediction-rank">${r.rank ? (MEDALS[r.rank - 1] || `#${r.rank}`) : '-'}</span>
        <div>
          <b>${escapeHtml(r.name)}</b>
          <p>${escapeHtml(r.text)}</p>
        </div>
        <strong>${r.point ? '+1' : ''}</strong>`;
      list.appendChild(row);
    }
    body.querySelector('#next-turn').addEventListener('click', () => ctx.send('next-turn'));
    body.querySelector('#end-game').addEventListener('click', () => ctx.send('end-game'));
    return { el, destroy: () => clock.destroy(), update: g2 => clock.set(g2.endsAt) };
  },

  gameover(g, ctx, state) {
    const el = document.createElement('div');
    el.className = 'parlor-card knowus-card finale-card';
    el.innerHTML = `
      <div class="knowus-layout">
        <aside class="knowus-mascot" aria-hidden="true">${monsterSVG('gabby', mascotColor(state))}</aside>
        <section class="knowus-main">
          <p class="eyebrow">Final curtain</p>
          <h2>Who knows the room?</h2>
          <div class="card-body">
            <div class="standings"></div>
            <div class="btn-row">
              <button class="btn btn-primary" id="again">Play again</button>
              <button class="btn btn-ghost" id="lobby">Back to the playhouse</button>
            </div>
          </div>
        </section>
      </div>`;
    const sorted = [...g.scores].sort((a, b) => b.score - a.score);
    const top = sorted.length ? sorted[0].score : 0;
    const standings = el.querySelector('.standings');
    sorted.forEach((s, i) => {
      const row = document.createElement('div');
      row.className = 'standing-row' + (s.score === top && top > 0 ? ' winner' : '');
      row.innerHTML = `<span>#${i + 1} ${escapeHtml(s.name)}</span><b>${s.score} pt${s.score === 1 ? '' : 's'}</b>`;
      standings.appendChild(row);
    });
    el.querySelector('#again').addEventListener('click', () => ctx.send('play-again'));
    el.querySelector('#lobby').addEventListener('click', () => ctx.send('to-lobby'));
    return { el };
  },
};

export default {
  id: 'predictions',
  scene: 'parlor',
  destroy() {
    ensure.clear();
  },
  render(root, state, ctx) {
    const g = state.game;
    renderScoreChips(ctx.topbarSlot, g.scores, state.you.id, null);
    const key = `${g.phase}:${g.question}:${g.targetId}:${g.targetIsYou}:${g.youSubmitted}`;
    const build = builders[g.phase];
    if (!build) return;
    const view = ensure(root, key, () => build(g, ctx, state));
    if (view.update) view.update(g, state);
  },
};
