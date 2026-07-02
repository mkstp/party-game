// The Playhouse troupe: fuzzy SVG monsters with googly eyes that follow the
// cursor. Every game registers a mascot variant; the lobby puts them in portals.
//
// Variants: 'gabby' (big-eared gossip), 'smudge' (beret-wearing artist),
// 'mystery' (just eyes in a dark portal, for games not yet written).

let uid = 0;

function furFilter(id, seed) {
  return `
    <filter id="${id}" x="-20%" y="-20%" width="140%" height="140%">
      <feTurbulence type="fractalNoise" baseFrequency="0.05 0.09" numOctaves="3" seed="${seed}" result="noise"/>
      <feDisplacementMap in="SourceGraphic" in2="noise" scale="13"/>
    </filter>`;
}

function googlyEye(cx, cy, r, lidColor, blinkDelay) {
  return `
    <g class="googly" transform="translate(${cx} ${cy})">
      <circle r="${r}" fill="#FFFDF6" stroke="#1D1C1A" stroke-width="2.5"/>
      <circle class="pupil" r="${r * 0.42}" fill="#1D1C1A"/>
      <circle class="lid" r="${r + 1.5}" fill="${lidColor}" style="animation-delay:${blinkDelay}s"/>
    </g>`;
}

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const c = v => Math.max(0, Math.min(255, v + amt));
  const [r, g, b] = [c(n >> 16), c((n >> 8) & 255), c(n & 255)];
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

export function monsterSVG(variant, color) {
  uid += 1;
  const fid = `fur${uid}`;
  const gid = `bodygrad${uid}`;
  const dark = shade(color, -46);
  const light = shade(color, 34);
  const seed = (uid * 7) % 100;
  const blink = (uid % 5) * 0.9;

  if (variant === 'mystery') {
    return `
      <svg class="monster monster-mystery" viewBox="0 0 220 200" role="img" aria-label="A mysterious pair of eyes">
        ${googlyEye(84, 108, 15, '#12081A', blink)}
        ${googlyEye(134, 104, 18, '#12081A', blink + 0.35)}
      </svg>`;
  }

  const ears = variant === 'gabby' ? `
    <ellipse cx="28" cy="88" rx="26" ry="40" fill="url(#${gid})" transform="rotate(-20 28 88)"/>
    <ellipse cx="28" cy="92" rx="13" ry="24" fill="${dark}" transform="rotate(-20 28 92)"/>
    <ellipse cx="192" cy="88" rx="26" ry="40" fill="url(#${gid})" transform="rotate(20 192 88)"/>
    <ellipse cx="192" cy="92" rx="13" ry="24" fill="${dark}" transform="rotate(20 192 92)"/>` : '';

  const beret = variant === 'smudge' ? `
    <g transform="rotate(-10 110 52)">
      <ellipse cx="104" cy="54" rx="52" ry="17" fill="#8E4585"/>
      <ellipse cx="104" cy="49" rx="46" ry="14" fill="#A3559A"/>
      <circle cx="104" cy="34" r="6" fill="#8E4585"/>
    </g>` : '';

  const brush = variant === 'smudge' ? `
    <g transform="translate(178 128) rotate(32)">
      <rect x="-3" y="0" width="6" height="46" rx="3" fill="#B98A5A"/>
      <rect x="-5" y="-14" width="10" height="16" rx="3" fill="#1D1C1A"/>
      <ellipse cx="0" cy="-16" rx="5" ry="5" fill="#F3B93F"/>
    </g>` : '';

  return `
    <svg class="monster monster-${variant}" viewBox="0 0 220 200" role="img" aria-label="A fuzzy monster">
      <defs>
        ${furFilter(fid, seed)}
        <radialGradient id="${gid}" cx="50%" cy="30%" r="80%">
          <stop offset="0%" stop-color="${light}"/>
          <stop offset="100%" stop-color="${color}"/>
        </radialGradient>
      </defs>
      <g filter="url(#${fid})">
        ${ears}
        <ellipse cx="110" cy="145" rx="82" ry="78" fill="url(#${gid})"/>
        <ellipse cx="110" cy="196" rx="70" ry="30" fill="${dark}" opacity="0.45"/>
      </g>
      <path d="M66 138 Q110 176 154 138 Q132 158 110 158 Q88 158 66 138Z" fill="#411020"/>
      <ellipse cx="110" cy="152" rx="18" ry="7" fill="#E0606B"/>
      ${googlyEye(82, 96, 20, color, blink)}
      ${googlyEye(140, 92, 23, color, blink + 0.4)}
      ${beret}
      ${brush}
    </svg>`;
}

// Small fuzzy ball with eyes, used for player chips in the troupe row.
const CRITTER_COLORS = ['#E05FA9', '#45BFB3', '#F3B93F', '#7A4FBF', '#E8842E', '#3E9C8E', '#D6382E', '#2D6BC4'];

export function critterSVG(playerId) {
  uid += 1;
  let hash = 0;
  for (const ch of String(playerId)) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const color = CRITTER_COLORS[hash % CRITTER_COLORS.length];
  const fid = `fur${uid}`;
  const blink = (hash % 6) * 0.7;
  return `
    <svg class="critter" viewBox="0 0 60 60" aria-hidden="true">
      <defs>${furFilter(fid, hash % 100)}</defs>
      <circle cx="30" cy="32" r="22" fill="${color}" filter="url(#${fid})"/>
      ${googlyEye(23, 26, 7, color, blink)}
      ${googlyEye(38, 25, 8, color, blink + 0.3)}
    </svg>`;
}

// One listener aims every pupil on the page at the cursor. Pupil offsets are
// in SVG user units, so magnitude is fixed and only direction is computed.
export function initEyeTracking() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  let raf = null;
  window.addEventListener('mousemove', e => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = null;
      aimEyes(e.clientX, e.clientY);
    });
  });
}

function aimEyes(x, y) {
  for (const eye of document.querySelectorAll('.googly')) {
    const r = eye.getBoundingClientRect();
    if (!r.width) continue;
    const dx = x - (r.left + r.width / 2);
    const dy = y - (r.top + r.height / 2);
    const d = Math.hypot(dx, dy) || 1;
    const reach = Math.min(1, d / 160) * 6.5;
    const pupil = eye.querySelector('.pupil');
    if (pupil) pupil.style.transform = `translate(${(dx / d) * reach}px, ${(dy / d) * reach}px)`;
  }
}
