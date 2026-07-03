// The Understage — client. Draws the server's per-player view slice as an
// old-school first-person dungeon crawl: nested corridor frames, candle
// flicker, golden masks glowing in the dark, and other players as pairs of
// googly eyes. Movement is grid-based (turn/step), so the server stays boss.
import { escapeHtml, createClock, makeViewCache } from '../ui.js';
import { sfx } from '../sound.js';

const ensure = makeViewCache();

const CW = 640;
const CH = 460;
const K = 0.58;             // how much each depth plane shrinks
const MAX_PLANES = 7;
const CLIENT_COOLDOWN = 100; // ms between sends; server enforces its own

function frame(d) {
  const hw = (CW / 2) * Math.pow(K, d);
  const hh = (CH / 2) * Math.pow(K, d);
  return { x0: CW / 2 - hw, x1: CW / 2 + hw, y0: CH / 2 - hh, y1: CH / 2 + hh };
}
const FRAMES = Array.from({ length: MAX_PLANES }, (_, d) => frame(d));

function quad(ctx, a, b, c, d, fill) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(a[0], a[1]);
  ctx.lineTo(b[0], b[1]);
  ctx.lineTo(c[0], c[1]);
  ctx.lineTo(d[0], d[1]);
  ctx.closePath();
  ctx.fill();
}

// One continuous painter. State pushes replace `latest`; a rAF loop keeps
// the candle flickering and the portals spinning between pushes.
function createCrawlView() {
  const el = document.createElement('div');
  el.className = 'crawl-wrap';
  const canvas = document.createElement('canvas');
  canvas.className = 'crawl-canvas';
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = CW * dpr;
  canvas.height = CH * dpr;
  el.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);

  let latest = null; // { view, warmth }
  let raf = null;

  function wallColor(d, flicker, side) {
    const l = Math.max(7, (30 - d * 4.5) * flicker * (side ? 0.8 : 1));
    return `hsl(266, 20%, ${l}%)`;
  }

  function paint(now) {
    raf = requestAnimationFrame(paint);
    if (!latest) return;
    const t = now / 1000;
    const flicker = 1 + Math.sin(t * 9.3) * 0.03 + Math.sin(t * 23.7) * 0.02;
    const view = latest.view || [];

    ctx.clearRect(0, 0, CW, CH);
    ctx.fillStyle = '#07040a';
    ctx.fillRect(0, 0, CW, CH);

    const deepest = view.length - 1;
    for (let d = deepest; d >= 0; d--) {
      const row = view[d];
      const f = FRAMES[d];
      const g = FRAMES[d + 1];

      // Far wall, if this is where the corridor ends.
      if (d === deepest && row.front) {
        ctx.fillStyle = wallColor(d + 1, flicker, false);
        ctx.fillRect(g.x0, g.y0, g.x1 - g.x0, g.y1 - g.y0);
        // faint boards
        ctx.strokeStyle = 'rgba(0,0,0,0.25)';
        ctx.lineWidth = 1;
        for (let i = 1; i < 4; i++) {
          const y = g.y0 + ((g.y1 - g.y0) * i) / 4;
          ctx.beginPath(); ctx.moveTo(g.x0, y); ctx.lineTo(g.x1, y); ctx.stroke();
        }
      }

      // Ceiling and floor bands between the two planes.
      const ceil = `hsl(266, 24%, ${Math.max(3, (10 - d * 1.5) * flicker)}%)`;
      quad(ctx, [f.x0, f.y0], [f.x1, f.y0], [g.x1, g.y0], [g.x0, g.y0], ceil);
      const floor = `hsl(26, 32%, ${Math.max(6, (22 - d * 3) * flicker)}%)`;
      quad(ctx, [f.x0, f.y1], [f.x1, f.y1], [g.x1, g.y1], [g.x0, g.y1], floor);
      // converging plank seams
      ctx.strokeStyle = 'rgba(0,0,0,0.3)';
      for (const fr of [0.25, 0.5, 0.75]) {
        ctx.beginPath();
        ctx.moveTo(f.x0 + (f.x1 - f.x0) * fr, f.y1);
        ctx.lineTo(g.x0 + (g.x1 - g.x0) * fr, g.y1);
        ctx.stroke();
      }

      // Side walls or dark openings into cross-tunnels.
      if (row.left) {
        quad(ctx, [f.x0, f.y0], [g.x0, g.y0], [g.x0, g.y1], [f.x0, f.y1], wallColor(d, flicker, true));
      } else {
        ctx.fillStyle = `hsl(266, 25%, ${Math.max(2, 4 * flicker)}%)`;
        ctx.fillRect(f.x0, g.y0, g.x0 - f.x0, g.y1 - g.y0);
      }
      if (row.right) {
        quad(ctx, [f.x1, f.y0], [g.x1, g.y0], [g.x1, g.y1], [f.x1, f.y1], wallColor(d, flicker, true));
      } else {
        ctx.fillStyle = `hsl(266, 25%, ${Math.max(2, 4 * flicker)}%)`;
        ctx.fillRect(g.x1, g.y0, f.x1 - g.x1, g.y1 - g.y0);
      }
    }

    // Items and other players, far to near so close things paint over.
    for (let d = deepest; d >= 0; d--) {
      const row = view[d];
      const g = FRAMES[d + 1];
      const cx = CW / 2;
      const size = 130 * Math.pow(K, d);

      if (row.item === 'mask') {
        const y = g.y1 - 2;
        const glow = ctx.createRadialGradient(cx, y - size * 0.35, 2, cx, y - size * 0.35, size);
        glow.addColorStop(0, 'rgba(244, 200, 74, 0.5)');
        glow.addColorStop(1, 'rgba(244, 200, 74, 0)');
        ctx.fillStyle = glow;
        ctx.fillRect(cx - size, y - size * 1.4, size * 2, size * 1.8);
        ctx.font = `${size}px serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText('🎭', cx, y);
      } else if (row.item === 'portal') {
        const y = (g.y0 + g.y1) / 2;
        const r = size * 0.55;
        for (let i = 0; i < 3; i++) {
          ctx.strokeStyle = `hsla(${175 + i * 40}, 70%, 60%, ${0.7 - i * 0.18})`;
          ctx.lineWidth = Math.max(1.5, 5 * Math.pow(K, d));
          ctx.beginPath();
          ctx.arc(cx, y, r * (1 - i * 0.26), t * (2 + i), t * (2 + i) + Math.PI * 1.4);
          ctx.stroke();
        }
      } else if (row.item === 'popped') {
        ctx.globalAlpha = 0.65;
        ctx.font = `${size * 0.7}px serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText('🎁', cx, g.y1 - 2);
        ctx.globalAlpha = 1;
      }

      // Googly eyes in the dark. It's fine. It's probably fine.
      row.players.forEach((p, i) => {
        const ex = cx + (i - (row.players.length - 1) / 2) * size * 0.9;
        const ey = (g.y0 + g.y1) / 2 - size * 0.15;
        const r = Math.max(4, size * 0.16);
        const blink = Math.sin(t * 1.7 + p.name.length) > 0.97 ? 0.15 : 1;
        for (const s of [-1, 1]) {
          ctx.fillStyle = '#FFFDF6';
          ctx.beginPath();
          ctx.ellipse(ex + s * r * 1.15, ey, r, r * blink, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#1D1C1A';
          ctx.beginPath();
          ctx.arc(ex + s * r * 1.15, ey + r * 0.2 * blink, r * 0.45 * blink, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.font = `bold ${Math.max(9, size * 0.16)}px Nunito, sans-serif`;
        ctx.fillStyle = 'rgba(255, 244, 217, 0.85)';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(p.name, ex, ey + r * 1.6);
      });
    }

    // Lantern vignette; warms toward gold when a mask is near.
    const warmth = latest.warmth || 0;
    const vig = ctx.createRadialGradient(CW / 2, CH / 2, CH * 0.28, CW / 2, CH / 2, CH * 0.72);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, `rgba(${Math.round(20 + warmth * 60)}, ${Math.round(8 + warmth * 30)}, 4, 0.82)`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, CW, CH);
    if (warmth > 0.55) {
      ctx.fillStyle = `rgba(244, 200, 74, ${(warmth - 0.55) * 0.14 * flicker})`;
      ctx.fillRect(0, 0, CW, CH);
    }
  }

  raf = requestAnimationFrame(paint);
  return {
    el,
    set(state) { latest = state; },
    destroy() { if (raf) cancelAnimationFrame(raf); },
  };
}

function drawMinimap(canvas, g) {
  const S = 9;
  const ctx = canvas.getContext('2d');
  canvas.width = g.minimap.w * S;
  canvas.height = g.minimap.h * S;
  ctx.fillStyle = 'rgba(10, 6, 14, 0.9)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (const [x, y, kind] of g.minimap.cells) {
    ctx.fillStyle = kind === 'p' ? 'rgba(69, 191, 179, 0.9)' : 'rgba(255, 244, 217, 0.28)';
    ctx.fillRect(x * S + 1, y * S + 1, S - 2, S - 2);
  }
  // you, as a little golden arrow
  const { x, y, facing } = g.you;
  ctx.save();
  ctx.translate(x * S + S / 2, y * S + S / 2);
  ctx.rotate((facing * Math.PI) / 2);
  ctx.fillStyle = '#f4c84a';
  ctx.beginPath();
  ctx.moveTo(0, -S * 0.45);
  ctx.lineTo(S * 0.38, S * 0.4);
  ctx.lineTo(-S * 0.38, S * 0.4);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function phaseShell({ eyebrow, title, sub, clock }) {
  const el = document.createElement('div');
  el.className = 'phase under-phase';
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
      eyebrow: 'The Understage',
      title: 'Down the trapdoor',
      sub: 'The tunnels under the stage. No stage manager has returned from inventory duty since 1974.',
    });
    body.innerHTML = `
      <ol class="howto">
        <li><b>You're in the dark, in first person.</b> Turn with ◀ ▶, step with ▲ ▼ (or WASD / arrow keys).</li>
        <li><b>Grab the golden masks 🎭.</b> Walk into one to take it. Most masks wins.</li>
        <li><b>Jack-in-the-boxes hide in the dark.</b> Step on one: POP — it takes a mask and flings you across the maze.</li>
        <li><b>Portals 🌀 teleport you.</b> Glowing eyes ahead? That's another player. Wave. Or don't.</li>
        <li><b>When the ghost light dies,</b> the hunt is over.</li>
      </ol>
      <button class="btn btn-primary" id="lets-go">Into the dark</button>`;
    body.querySelector('#lets-go').addEventListener('click', () => ctx.send('lets-go'));
    return { el };
  },

  hunt(g, ctx) {
    const clock = createClock(ctx.serverNow);
    const { el, body } = phaseShell({
      eyebrow: 'The Understage',
      title: 'Find the masks',
      clock,
    });

    body.innerHTML = `
      <div class="under-hud">
        <span class="under-stat">🧭 <b class="hud-compass"></b></span>
        <span class="under-stat">🎭 you: <b class="hud-score"></b></span>
        <span class="under-stat">left in the dark: <b class="hud-left"></b></span>
      </div>
      <div class="crawl-slot"></div>
      <div class="under-lower">
        <div class="under-pad">
          <button class="pad-btn" data-act="turn:left" title="Turn left (A / ←)">⟲</button>
          <button class="pad-btn" data-act="step:forward" title="Step forward (W / ↑)">▲</button>
          <button class="pad-btn" data-act="turn:right" title="Turn right (D / →)">⟳</button>
          <button class="pad-btn pad-back" data-act="step:back" title="Step back (S / ↓)">▼</button>
        </div>
        <canvas class="under-minimap" title="Where you've been"></canvas>
        <ul class="crank-feed under-feed"></ul>
      </div>
      <div class="scare-flash" hidden></div>`;

    const crawl = createCrawlView();
    body.querySelector('.crawl-slot').appendChild(crawl.el);
    const minimap = body.querySelector('.under-minimap');
    const feedEl = body.querySelector('.under-feed');
    const flash = body.querySelector('.scare-flash');

    let lastSend = 0;
    function act(action) {
      const now = Date.now();
      if (now - lastSend < CLIENT_COOLDOWN) return;
      lastSend = now;
      const [type, dir] = action.split(':');
      ctx.send(type, { dir });
    }
    for (const btn of body.querySelectorAll('.pad-btn')) {
      btn.addEventListener('click', () => act(btn.dataset.act));
    }
    const KEYS = {
      ArrowUp: 'step:forward', KeyW: 'step:forward',
      ArrowDown: 'step:back', KeyS: 'step:back',
      ArrowLeft: 'turn:left', KeyA: 'turn:left',
      ArrowRight: 'turn:right', KeyD: 'turn:right',
    };
    const onKey = (e) => {
      const action = KEYS[e.code];
      if (!action) return;
      e.preventDefault();
      act(action);
    };
    window.addEventListener('keydown', onKey);

    let prev = null;
    let feedSig = null;
    let flashTimer = null;

    return {
      el,
      destroy() {
        clock.destroy();
        crawl.destroy();
        window.removeEventListener('keydown', onKey);
        if (flashTimer) clearTimeout(flashTimer);
      },
      update(g2) {
        clock.set(g2.endsAt);
        if (!g2.you) return; // spectating a hunt you're not in
        crawl.set({ view: g2.view, warmth: g2.warmth });
        body.querySelector('.hud-compass').textContent = g2.compass;
        body.querySelector('.hud-score').textContent = g2.you.score;
        body.querySelector('.hud-left').textContent = g2.masksLeft;
        drawMinimap(minimap, g2);

        if (prev) {
          if (g2.you.steps > prev.steps) sfx.step();
          if (g2.you.bumps > prev.bumps) sfx.bonk();
          if (g2.you.score > prev.score) sfx.chime();
          if (g2.you.ports > prev.ports) sfx.whoosh();
          if (g2.you.lastScare > prev.lastScare) {
            sfx.pop();
            flash.hidden = false;
            document.body.classList.add('shaken');
            if (flashTimer) clearTimeout(flashTimer);
            flashTimer = setTimeout(() => {
              flash.hidden = true;
              document.body.classList.remove('shaken');
            }, 650);
          }
        }
        prev = { ...g2.you };

        const fSig = JSON.stringify(g2.feed);
        if (fSig !== feedSig) {
          feedSig = fSig;
          feedEl.innerHTML = '';
          for (const line of [...(g2.feed || [])].reverse()) {
            const li = document.createElement('li');
            li.className = `feed-${line.tone}`;
            li.textContent = line.text;
            feedEl.appendChild(li);
          }
        }
      },
    };
  },

  podium(g, ctx, state) {
    const { el, body } = phaseShell({
      eyebrow: 'The Understage',
      title: 'The ghost light dies',
    });
    const winners = g.standings.filter(s => (g.winnerIds || []).includes(s.id)).map(s => s.name);
    body.innerHTML = `
      ${winners.length ? `<p class="podium-banner">👑 ${escapeHtml(winners.join(' & '))} emerge${winners.length === 1 ? 's' : ''} clutching the most masks!</p>` : '<p class="podium-banner">Nobody found a single mask. The understage is unimpressed.</p>'}
      <div class="standings"></div>
      <div class="btn-row">
        <button class="btn btn-primary" id="again">Back down — new tunnels</button>
        <button class="btn btn-ghost" id="lobby">Back to the playhouse</button>
      </div>`;
    const standings = body.querySelector('.standings');
    g.standings.forEach((s, i) => {
      const row = document.createElement('div');
      row.className = 'standing-row' + ((g.winnerIds || []).includes(s.id) ? ' winner' : '');
      row.innerHTML = `<span>#${i + 1} ${escapeHtml(s.name)}${s.id === state.you.id ? ' (you)' : ''}</span><b>🎭 ${s.score}</b>`;
      standings.appendChild(row);
    });
    sfx.tada();
    body.querySelector('#again').addEventListener('click', () => ctx.send('play-again'));
    body.querySelector('#lobby').addEventListener('click', () => ctx.send('to-lobby'));
    return { el };
  },
};

export default {
  id: 'understage',
  scene: 'basement',
  destroy() {
    ensure.clear();
    document.body.classList.remove('shaken');
  },
  render(root, state, ctx) {
    const g = state.game;
    ctx.topbarSlot.innerHTML = '';
    for (const p of g.scores) {
      const chip = document.createElement('span');
      chip.className = 'score-chip' + (p.id === state.you.id ? ' you' : '');
      chip.innerHTML = `${escapeHtml(p.name)} <b>🎭${p.score}</b>`;
      ctx.topbarSlot.appendChild(chip);
    }
    const key = `${g.phase}`;
    const build = builders[g.phase] || builders.curtain;
    const view = ensure(root, key, () => build(g, ctx, state));
    if (view.update) view.update(g, state);
  },
};
