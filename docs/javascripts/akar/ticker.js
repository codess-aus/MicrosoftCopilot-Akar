// One shared animation loop for the whole page.
//
// Every animated module adds a callback here instead of starting its own requestAnimationFrame loop.
// That keeps the work to a single frame callback per tick, and lets us stop everything at once.

const callbacks = new Set();
let frameId = 0;
let last = 0;

function frame(now) {
  frameId = requestAnimationFrame(frame);
  // Cap the step at 50 ms so a long pause (tab switch, debugger) never makes things jump.
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  for (const fn of callbacks) fn(dt, now / 1000);
}

function start() {
  if (frameId) return;
  last = performance.now();
  frameId = requestAnimationFrame(frame);
}

function stop() {
  cancelAnimationFrame(frameId);
  frameId = 0;
}

/** Run `fn(dt, seconds)` every frame. Returns a function that removes it again. */
export function add(fn) {
  callbacks.add(fn);
  start();
  return () => {
    callbacks.delete(fn);
    if (!callbacks.size) stop();
  };
}

// Browsers already slow down hidden tabs; stopping outright means zero work, and the clock restarts cleanly on return.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stop();
  else if (callbacks.size) start();
});
