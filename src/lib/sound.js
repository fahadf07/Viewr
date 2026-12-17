// Tiny synthesized sound effects (Web Audio, no asset files). Off-switch persists in localStorage.
const KEY = 'viewr:sound';
let ctx = null;

export function soundEnabled() {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setSoundEnabled(on) {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch { /* private mode */ }
}

function audio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

function tone(freq, start, dur, { type = 'sine', gain = 0.05, slideTo } = {}) {
  const c = audio();
  if (!c) return;
  const t0 = c.currentTime + start;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(c.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.03);
}

function play(fn) {
  if (!soundEnabled()) return;
  try {
    fn();
  } catch { /* audio blocked or unsupported */ }
}

const REACTION_PITCH = { '😭': 440, '🧍‍♀️': 520, '👀': 660, '❤️': 587, '⁉️': 740, '🔥': 784, '😚': 700 };

export const sounds = {
  /** partner joined / came back: soft two-note chime */
  join: () => play(() => { tone(659, 0, 0.18); tone(880, 0.12, 0.28); }),
  /** partner left */
  leave: () => play(() => { tone(587, 0, 0.16); tone(392, 0.11, 0.26); }),
  /** new message while chat is out of view */
  message: () => play(() => tone(988, 0, 0.12, { type: 'triangle', gain: 0.045 })),
  /** emoji reaction pop */
  reaction: (emoji) => play(() => {
    const f = REACTION_PITCH[emoji] ?? 600;
    tone(f * 0.7, 0, 0.1, { type: 'triangle', gain: 0.05, slideTo: f * 1.4 });
  }),
  /** UI confirmation (preview in settings) */
  preview: () => play(() => { tone(784, 0, 0.12); tone(1047, 0.09, 0.18); }),
};
