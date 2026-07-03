// The Playhouse pit orchestra: a tiny WebAudio synth, no assets required.
// Every game grabs the same handful of stings. Muting persists per browser.
//
// Browsers refuse to make noise before a user gesture, so the AudioContext is
// created lazily on the first pointerdown (see prime()) and every helper
// no-ops until it exists.

let ctx = null;
let muted = localStorage.getItem('playhouse.mute') === '1';

export function prime() {
  const wake = () => {
    if (!ctx) {
      try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { /* no audio, no problem */ }
    }
    if (ctx && ctx.state === 'suspended') ctx.resume();
  };
  window.addEventListener('pointerdown', wake, { capture: true });
  window.addEventListener('keydown', wake, { capture: true });
}

export function isMuted() { return muted; }
export function setMuted(v) {
  muted = !!v;
  localStorage.setItem('playhouse.mute', muted ? '1' : '0');
}

function tone(freq, { at = 0, dur = 0.14, type = 'square', gain = 0.05, slide = 0 } = {}) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + at;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  amp.gain.setValueAtTime(0.0001, t);
  amp.gain.exponentialRampToValueAtTime(gain, t + 0.012);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(amp).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}

function thump({ at = 0, dur = 0.09, gain = 0.16, freq = 120 } = {}) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + at;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, t);
  osc.frequency.exponentialRampToValueAtTime(40, t + dur);
  amp.gain.setValueAtTime(gain, t);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(amp).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}

// "Pop Goes the Weasel", one plink per crank. The last note is the pop —
// the box never actually gets that far before deciding things for itself.
const WEASEL = [
  262, 262, 294, 294, 330, 392, 330, 262,
  262, 262, 294, 294, 330, 262,
  262, 262, 294, 294, 330, 392, 330, 262,
  440, 294, 330, 262,
];

export const sfx = {
  // Crank It!
  crank(i) {
    const note = WEASEL[i % WEASEL.length];
    tone(note, { dur: 0.16, type: 'square', gain: 0.055 });
    tone(note * 2, { dur: 0.08, type: 'triangle', gain: 0.02 });
  },
  pop() {
    thump({ gain: 0.3, freq: 200, dur: 0.28 });
    tone(180, { dur: 0.5, type: 'sawtooth', gain: 0.09, slide: 700 });
    tone(700, { at: 0.05, dur: 0.35, type: 'square', gain: 0.05, slide: -500 });
  },
  creak() { tone(90, { dur: 0.3, type: 'sawtooth', gain: 0.025, slide: 25 }); },

  // The Understage
  step() { thump({ gain: 0.07, freq: 95, dur: 0.06 }); },
  bonk() { tone(110, { dur: 0.12, type: 'square', gain: 0.06, slide: -40 }); },
  chime() {
    tone(880, { dur: 0.3, type: 'triangle', gain: 0.06 });
    tone(1320, { at: 0.09, dur: 0.4, type: 'triangle', gain: 0.05 });
  },
  whoosh() { tone(300, { dur: 0.35, type: 'sine', gain: 0.06, slide: 500 }); },

  // Trapdoor Derby
  flip() { tone(520, { dur: 0.09, type: 'triangle', gain: 0.05 }); },
  hop() { tone(330, { dur: 0.1, type: 'square', gain: 0.04, slide: 180 }); },
  fall() { tone(500, { dur: 0.4, type: 'square', gain: 0.05, slide: -350 }); },
  fanfare() {
    [523, 659, 784, 1047].forEach((f, i) => tone(f, { at: i * 0.11, dur: 0.24, type: 'triangle', gain: 0.06 }));
  },

  // Everywhere
  emote() { tone(700, { dur: 0.07, type: 'triangle', gain: 0.025 }); },
  tada() {
    [392, 523, 659, 784].forEach((f, i) => tone(f, { at: i * 0.09, dur: 0.3, type: 'triangle', gain: 0.055 }));
  },
};
