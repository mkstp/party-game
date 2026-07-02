// Small shared UI helpers for game clients.

export function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str == null ? '' : String(str);
  return div.innerHTML;
}

// A countdown pill with a draining bar. Call set(endsAt) on every state
// update; it measures the full duration the first time it sees a deadline.
export function createClock(serverNow) {
  const el = document.createElement('div');
  el.className = 'clock';
  el.innerHTML = '<b class="clock-num"></b><span class="clock-bar"><i></i></span>';
  const num = el.querySelector('.clock-num');
  const bar = el.querySelector('.clock-bar i');
  let endsAt = 0;
  let total = 1;
  const interval = setInterval(tick, 200);
  function tick() {
    if (!endsAt) { el.style.visibility = 'hidden'; return; }
    el.style.visibility = 'visible';
    const rem = Math.max(0, endsAt - serverNow());
    num.textContent = `${Math.ceil(rem / 1000)}`;
    bar.style.width = `${Math.max(0, Math.min(100, (rem / total) * 100))}%`;
    el.classList.toggle('urgent', rem < 6000 && rem > 0);
  }
  return {
    el,
    set(e) {
      if (e !== endsAt) { endsAt = e; total = Math.max(1000, e - serverNow()); }
      tick();
    },
    destroy() { clearInterval(interval); },
  };
}

// Per-game view cache: rebuilds the DOM only when the phase key changes,
// so live widgets (like a half-finished drawing) survive state pushes.
export function makeViewCache() {
  let view = null;
  function clear() {
    if (view && view.destroy) view.destroy();
    view = null;
  }
  function ensure(root, key, build) {
    if (view && view.key === key && root.contains(view.el)) return view;
    clear();
    root.innerHTML = '';
    view = build();
    view.key = key;
    root.appendChild(view.el);
    return view;
  }
  ensure.clear = clear;
  return ensure;
}

export function renderScoreChips(slot, scores, youId, judgeId) {
  slot.innerHTML = '';
  for (const s of scores) {
    const chip = document.createElement('span');
    chip.className = 'score-chip' + (s.id === youId ? ' you' : '');
    chip.innerHTML = `${s.id === judgeId ? '🧲 ' : ''}${escapeHtml(s.name)} <b>${s.score}</b>`;
    slot.appendChild(chip);
  }
}
