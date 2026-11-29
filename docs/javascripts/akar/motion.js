// Motion preference.
//
// The class `fx` on <html> switches every animation and transition on (see base.css). The head script sets it
// unless the system asks for reduced motion. This module keeps it in sync and powers the Motion button.
//
// `manual` has three states: null follows the system setting, true means the visitor paused motion,
// false means the visitor switched motion on even though the system prefers less.

const root = document.documentElement;
const query = matchMedia('(prefers-reduced-motion: reduce)');
const listeners = new Set();
let manual = null;

export const motion = {
  /** True when animation should be off. */
  get reduced() {
    return manual === null ? query.matches : manual;
  },
  /** Flip the current state (used by the Motion button). */
  toggle() {
    manual = !this.reduced;
    apply();
  },
  /** Subscribe to changes. The callback receives the new `reduced` value. */
  onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};

function apply() {
  root.classList.toggle('fx', !motion.reduced);
  root.classList.toggle('motion-paused', motion.reduced);
  listeners.forEach((fn) => fn(motion.reduced));
}

/** Sync the page with the current preference and keep following the system setting. Call once at start-up. */
export function initMotion() {
  apply();
  // If the visitor changes their system setting while the page is open (and has not overridden it), follow it.
  query.addEventListener('change', () => {
    if (manual === null) apply();
  });
}
