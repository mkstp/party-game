// Crank It! — client. All the theatre for the cursed jack-in-the-box:
// the wobbling box, the plink-plink of Pop Goes the Weasel, the burst.
// The server rolls the dice; this file just flinches.
import { escapeHtml, createClock, makeViewCache } from '../ui.js';
import { monsterSVG } from '../mascots.js';
import { sfx } from '../sound.js';

const ensure = makeViewCache();
let lastCrankSeq = 0;

function livesHearts(p, livesStart) {
  if (p.lives <= 0) return '👻';
  return '❤️'.repeat(p.lives) + '🖤'.repeat(Math.max(0, livesStart - p.lives));
}

function boxArt() {
  return `
    <div class="jack-box">
      <div class="jack-lid"></div>
      <div class="jack-latch"></div>
      <div class="jack-body">
        <span class="jack-label">OLD&nbsp;POPPY</span>
      </div>
      <div class="jack-crank"><span class="jack-handle"></span></div>
    </div>`;
}

function phaseShell({ eyebrow, title, sub, clock }) {
  const el = document.createElement('div');
  el.className = 'phase crank-phase';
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

function renderCircle(slot, g) {
  slot.innerHTML = '';
  for (const p of g.players) {
    const chip = document.createElement('span');
    chip.className = 'crank-chip'
      + (p.id === g.currentId ? ' current' : '')
      + (p.lives <= 0 ? ' ghost' : '')
      + (p.connected ? '' : ' away');
    chip.innerHTML = `<b>${escapeHtml(p.name)}</b><span>${livesHearts(p, g.livesStart)}${p.charms ? ' 🃏'.repeat(p.charms) : ''}</span>`;
    slot.appendChild(chip);
  }
}

function renderFeed(slot, feed) {
  slot.innerHTML = '';
  for (const line of [...(feed || [])].reverse()) {
    const li = document.createElement('li');
    li.className = `feed-${line.tone}`;
    li.textContent = line.text;
    slot.appendChild(li);
  }
}

const builders = {
  curtain(g, ctx) {
    const { el, body } = phaseShell({
      eyebrow: 'Crank It!',
      title: 'Meet Old Poppy',
      sub: 'A jack-in-the-box with a temper and no printed safety information.',
    });
    body.innerHTML = `
      <ol class="howto">
        <li><b>On your turn, crank at least once.</b> Every crank winds the spring tighter.</li>
        <li><b>Crank a second time</b> and the box coughs up a charm — skip, reverse, peek, and worse.</li>
        <li><b>If it pops on you,</b> you lose a life. Lose them all and you're a ghost.</li>
        <li><b>Ghosts haunt.</b> Once per box, a ghost can secretly crank it one extra notch.</li>
        <li><b>Last monster standing wins.</b> The spring gets angrier after every pop.</li>
      </ol>
      <button class="btn btn-primary" id="lets-go">Wind it up</button>`;
    body.querySelector('#lets-go').addEventListener('click', () => ctx.send('lets-go'));
    return { el };
  },

  playing(g, ctx) {
    const clock = createClock(ctx.serverNow);
    const { el, body } = phaseShell({
      eyebrow: `Box #${g.pops + 1} · circle goes ${g.direction === 1 ? '→ clockwise' : '← widdershins'}`,
      title: g.yourTurn ? 'Your hands. The crank.' : `${g.currentName} holds the box`,
      sub: g.yourTurn
        ? (g.minCranks > 1 ? `The spring is overwound — you owe ${g.minCranks} cranks.` : 'Crank once, then push your luck or pass it on.')
        : 'Watch their face, not the box.',
      clock,
    });

    body.innerHTML = `
      <div class="crank-stage">
        ${boxArt()}
        <p class="crank-count"></p>
        <p class="peek-note" hidden></p>
      </div>
      <div class="crank-controls"></div>
      <div class="crank-circle"></div>
      <ul class="crank-feed"></ul>`;

    const box = body.querySelector('.jack-box');
    const handle = body.querySelector('.jack-handle');
    const controls = body.querySelector('.crank-controls');
    const circle = body.querySelector('.crank-circle');
    const feedEl = body.querySelector('.crank-feed');
    const countEl = body.querySelector('.crank-count');
    const peekEl = body.querySelector('.peek-note');

    if (g.yourTurn) {
      controls.innerHTML = `
        <button class="btn btn-primary btn-crank" id="crank">CRANK</button>
        <button class="btn btn-ghost" id="pass"></button>
        <div class="charm-hand"></div>`;
      controls.querySelector('#crank').addEventListener('click', () => ctx.send('crank'));
      controls.querySelector('#pass').addEventListener('click', () => ctx.send('pass'));
    } else if (g.youAreGhost) {
      controls.innerHTML = `
        <p class="hint">You're a ghost. Being dead has one perk:</p>
        <button class="btn btn-ghost btn-haunt" id="haunt" ${g.canHaunt ? '' : 'disabled'}>
          👻 Haunt the box (+1 secret crank)
        </button>`;
      controls.querySelector('#haunt').addEventListener('click', () => ctx.send('haunt'));
    } else if (g.youAreAudience) {
      controls.innerHTML = `<p class="hint">You wandered in mid-séance — heckle from the balcony, you're dealt in next game.</p>`;
    } else {
      controls.innerHTML = `<p class="hint">The box is coming. It's always coming.</p>`;
    }

    let handSig = null;
    function paintHand(g2) {
      const slot = controls.querySelector('.charm-hand');
      if (!slot) return;
      const sig = JSON.stringify([g2.yourCharms.map(c => c.key), g2.charmPlayed, g2.crankedThisTurn > 0]);
      if (sig === handSig) return;
      handSig = sig;
      slot.innerHTML = '';
      for (const charm of g2.yourCharms) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'charm-chip';
        const locked = g2.charmPlayed || (charm.key === 'gloves' && g2.crankedThisTurn > 0);
        b.disabled = locked;
        b.innerHTML = `<span>${charm.icon}</span><b>${escapeHtml(charm.name)}</b><i>${escapeHtml(charm.hint)}</i>`;
        b.addEventListener('click', () => ctx.send('charm', { charm: charm.key }));
        slot.appendChild(b);
      }
    }

    let circleSig = null;
    let feedSig = null;
    return {
      el,
      destroy: () => clock.destroy(),
      update(g2) {
        clock.set(g2.endsAt);
        countEl.textContent = g2.cranks === 0
          ? 'The box sits still. Too still.'
          : `Cranked ${g2.cranks} time${g2.cranks === 1 ? '' : 's'} and counting…`;

        // Wobble grows with the crank count (ghost haunts stay invisible).
        const amp = Math.min(9, g2.cranks * 0.45 + g2.pops * 0.5);
        box.style.setProperty('--amp', amp.toFixed(2));
        box.classList.toggle('trembling', g2.cranks > 4);

        if (g2.lastCrank && g2.lastCrank.seq !== lastCrankSeq) {
          lastCrankSeq = g2.lastCrank.seq;
          sfx.crank(g2.cranks - 1);
          handle.classList.remove('spun');
          void handle.offsetWidth; // restart the spin animation
          handle.classList.add('spun');
        }

        const pass = controls.querySelector('#pass');
        if (pass) {
          const owed = g2.minCranks - g2.crankedThisTurn;
          pass.disabled = owed > 0;
          pass.textContent = owed > 0 ? `Crank ${owed} more to pass` : 'Pass the box 😌';
        }
        paintHand(g2);

        peekEl.hidden = !g2.peek;
        if (g2.peek) peekEl.textContent = `🤫 Only you know: the box is ${g2.peek}`;

        const cSig = JSON.stringify(g2.players) + g2.currentId;
        if (cSig !== circleSig) { circleSig = cSig; renderCircle(circle, g2); }
        const fSig = JSON.stringify(g2.feed);
        if (fSig !== feedSig) { feedSig = fSig; renderFeed(feedEl, g2.feed); }
      },
    };
  },

  popped(g, ctx, state) {
    const meta = state.games.find(m => m.id === 'crank-it');
    const color = meta ? meta.mascot.color : '#D6382E';
    const { el, body } = phaseShell({
      eyebrow: `The box only needed ${g.lastPop.cranks} crank${g.lastPop.cranks === 1 ? '' : 's'}`,
      title: 'POP!!!',
    });
    el.classList.add('pop-scene');
    body.innerHTML = `
      <div class="pop-burst">
        <div class="pop-spring"></div>
        <div class="pop-monster">${monsterSVG('poppy', color)}</div>
        <div class="pop-confetti"></div>
      </div>
      <p class="pop-caption">
        ${g.lastPop.out
          ? `💀 <b>${escapeHtml(g.lastPop.name)}</b> is OUT — welcome to the ghost balcony`
          : `<b>${escapeHtml(g.lastPop.name)}</b> lost a life (${'❤️'.repeat(g.lastPop.livesLeft)} left)`}
      </p>
      <p class="hint">The spring resets… a little angrier than before.</p>`;

    const confetti = body.querySelector('.pop-confetti');
    const hues = ['#F3B93F', '#E05FA9', '#45BFB3', '#7A4FBF', '#D6382E'];
    for (let i = 0; i < 26; i++) {
      const bit = document.createElement('i');
      bit.style.setProperty('--dx', `${(Math.random() * 2 - 1) * 320}px`);
      bit.style.setProperty('--dy', `${-120 - Math.random() * 260}px`);
      bit.style.setProperty('--rz', `${Math.random() * 720 - 360}deg`);
      bit.style.setProperty('--dur', `${0.9 + Math.random() * 0.8}s`);
      bit.style.background = hues[i % hues.length];
      confetti.appendChild(bit);
    }
    sfx.pop();
    document.body.classList.add('shaken');
    const unshake = setTimeout(() => document.body.classList.remove('shaken'), 700);
    const clock = createClock(ctx.serverNow);
    el.querySelector('.phase-head').appendChild(clock.el);
    return {
      el,
      destroy() { clock.destroy(); clearTimeout(unshake); document.body.classList.remove('shaken'); },
      update: g2 => clock.set(g2.endsAt),
    };
  },

  gameover(g, ctx) {
    const { el, body } = phaseShell({
      eyebrow: 'Crank It!',
      title: 'The box is satisfied',
    });
    const winners = (g.winnerNames || []).join(' & ');
    body.innerHTML = `
      ${winners ? `<p class="podium-banner">👑 ${escapeHtml(winners)} out-cranked the whole room!</p>` : ''}
      <div class="standings"></div>
      <div class="btn-row">
        <button class="btn btn-primary" id="again">Wind it again</button>
        <button class="btn btn-ghost" id="lobby">Back to the playhouse</button>
      </div>`;
    const standings = body.querySelector('.standings');
    (g.standings || []).forEach((s, i) => {
      const row = document.createElement('div');
      row.className = 'standing-row' + (g.winnerIds.includes(s.id) ? ' winner' : '');
      row.innerHTML = `<span>#${i + 1} ${escapeHtml(s.name)}</span><b>${s.lives > 0 ? '❤️'.repeat(s.lives) : '👻'}</b>`;
      standings.appendChild(row);
    });
    sfx.tada();
    body.querySelector('#again').addEventListener('click', () => ctx.send('play-again'));
    body.querySelector('#lobby').addEventListener('click', () => ctx.send('to-lobby'));
    return { el };
  },
};

export default {
  id: 'crank-it',
  scene: 'workshop',
  destroy() {
    ensure.clear();
    document.body.classList.remove('shaken');
  },
  render(root, state, ctx) {
    const g = state.game;
    // Topbar: hearts instead of scores.
    ctx.topbarSlot.innerHTML = '';
    for (const p of g.players) {
      const chip = document.createElement('span');
      chip.className = 'score-chip' + (p.id === state.you.id ? ' you' : '');
      chip.innerHTML = `${escapeHtml(p.name)} <b>${livesHearts(p, g.livesStart)}</b>`;
      ctx.topbarSlot.appendChild(chip);
    }
    const key = `${g.phase}:${g.currentId}:${g.yourTurn}:${g.youAreGhost}:${g.canHaunt}:${g.pops}`;
    const build = builders[g.phase] || builders.curtain;
    const view = ensure(root, key, () => build(g, ctx, state));
    if (view.update) view.update(g, state);
  },
};
