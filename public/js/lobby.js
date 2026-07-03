// The theatre lobby: marquee, curtains, and one portal per game with its
// mascot peeking out. Built once; render() only refreshes the dynamic bits
// (troupe roster, player counts, the playbill panel).
import { monsterSVG, critterSVG } from './mascots.js';

export function createLobby(root, { select }) {
  let built = false;
  let selectedId = null;
  let latest = null;

  function build(state) {
    root.innerHTML = `
      <div class="theatre">
        <div class="marquee">
          <div class="bulbs" aria-hidden="true"></div>
          <h1 class="marquee-title">The Portal Playhouse</h1>
          <div class="bulbs" aria-hidden="true"></div>
        </div>
        <div class="stage">
          <div class="stage-backwall"></div>
          <div class="portals" id="portals"></div>
          <div class="curtain curtain-top" aria-hidden="true"></div>
          <div class="curtain curtain-left" aria-hidden="true"></div>
          <div class="curtain curtain-right" aria-hidden="true"></div>
          <div class="stage-floor" aria-hidden="true"></div>
        </div>
        <div class="apron">
          <div class="playbill" id="playbill"></div>
          <div class="troupe">
            <p class="troupe-label">In the building tonight</p>
            <div class="troupe-chips" id="troupe-chips"></div>
          </div>
        </div>
      </div>`;

    const portals = root.querySelector('#portals');
    for (const game of state.games) {
      const portal = document.createElement('button');
      portal.className = 'portal';
      portal.dataset.game = game.id;
      portal.style.setProperty('--portal-color', game.mascot.color);
      portal.innerHTML = `
        <span class="portal-ring" aria-hidden="true"></span>
        <span class="portal-hole" aria-hidden="true"></span>
        <span class="portal-monster">${monsterSVG(game.mascot.variant, game.mascot.color)}</span>
        <span class="portal-sign"><b>${escapeHtml(game.title)}</b><i>${game.minPlayers}–${game.maxPlayers} players</i></span>`;
      portal.addEventListener('click', () => {
        selectedId = selectedId === game.id ? null : game.id;
        refresh();
      });
      portals.appendChild(portal);
    }

    // One dark portal for the next act — whoever writes the next game.
    const dark = document.createElement('div');
    dark.className = 'portal portal--dark';
    dark.innerHTML = `
      <span class="portal-ring" aria-hidden="true"></span>
      <span class="portal-hole" aria-hidden="true"></span>
      <span class="portal-monster">${monsterSVG('mystery', '#443355')}</span>
      <span class="portal-sign"><b>???</b><i>now rehearsing…</i></span>`;
    portals.appendChild(dark);

    built = true;
  }

  function refresh() {
    const state = latest;
    if (!state) return;

    // portal selection glow
    for (const portal of root.querySelectorAll('.portal[data-game]')) {
      portal.classList.toggle('selected', portal.dataset.game === selectedId);
    }

    // troupe roster
    const chips = root.querySelector('#troupe-chips');
    chips.innerHTML = '';
    for (const p of state.players) {
      const chip = document.createElement('span');
      chip.className = 'troupe-chip' + (p.connected ? '' : ' away') + (p.id === state.you.id ? ' you' : '');
      chip.innerHTML = `${critterSVG(p.id)}<span>${escapeHtml(p.name)}${p.id === state.you.id ? ' (you)' : ''}</span>` +
        (p.wins > 0 ? `<b class="wins" title="${p.wins} win${p.wins === 1 ? '' : 's'} tonight">★${p.wins}</b>` : '');
      chips.appendChild(chip);
    }

    // playbill panel for the selected game
    const playbill = root.querySelector('#playbill');
    const game = state.games.find(g => g.id === selectedId);
    if (!game) {
      playbill.innerHTML = `<p class="playbill-idle">Pick a portal — each one leads to a different game.</p>`;
      return;
    }
    const here = state.players.filter(p => p.connected).length;
    const enough = here >= game.minPlayers;
    playbill.innerHTML = `
      <div class="playbill-card" style="--portal-color:${game.mascot.color}">
        <p class="eyebrow">Hosted by ${escapeHtml(game.mascot.name)}</p>
        <h2>${escapeHtml(game.title)}</h2>
        <p class="playbill-tagline">${escapeHtml(game.tagline)}</p>
        <p class="playbill-blurb">${escapeHtml(game.blurb)}</p>
        <p class="hint">Best with ${escapeHtml(game.bestWith)} · ${here} in the building now</p>
        <button class="btn btn-primary" id="take-stage" ${enough ? '' : 'disabled'}>
          ${enough ? 'Take the stage' : `Needs ${game.minPlayers - here} more player${game.minPlayers - here === 1 ? '' : 's'}`}
        </button>
      </div>`;
    if (enough) {
      playbill.querySelector('#take-stage').addEventListener('click', () => select(game.id));
    }
  }

  return {
    render(state) {
      latest = state;
      if (!built || !root.querySelector('.theatre')) build(state);
      refresh();
    },
  };
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str == null ? '' : String(str);
  return div.innerHTML;
}
