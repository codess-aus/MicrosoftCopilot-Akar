// The pitch player: "Play the 7-minute pitch" scrolls the story on the real timings from the speaker script.
//
// Each chapter carries data-start / data-end seconds (chapter 1 starts at 0:00, chapter 12 ends at 7:00).
// From those we build a map of time to scroll position, then glide along it. The visitor is always in charge:
// scrolling, tapping or pressing a navigation key pauses the player, and Resume carries on from wherever they are.

import * as ticker from 'akar/ticker';
import { motion } from 'akar/motion';

const HOLD = 4; // seconds on the opening screen before the page starts to move
const GLIDE = 4; // seconds to float on to the finale once the last timed chapter is done
const SCROLL_KEYS = ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '];

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, t) => a + (b - a) * t;
const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

export function initTour() {
  const root = document.documentElement;
  const bar = document.getElementById('tourbar');
  const toggle = document.getElementById('tour-toggle');
  const closeButton = document.getElementById('tour-stop');
  const chapterLabel = document.getElementById('tour-chapter');
  const timeLabel = document.getElementById('tour-time');
  const progress = document.getElementById('tour-progress');
  const announce = document.getElementById('live');
  const lightbox = document.getElementById('lightbox');
  const topbar = document.querySelector('.topbar');
  const chapters = [...document.querySelectorAll('.chapter[data-start]')];
  const total = Math.max(...chapters.map((c) => Number(c.dataset.end)));

  let anchors = []; // { t: seconds, y: scroll position } pairs, in order
  let active = false; // the player is open
  let paused = false;
  let ended = false;
  let t = 0; // seconds into the pitch
  let y = 0; // where we are scrolling to, smoothed
  let lastSet = 0; // the scroll position we last wrote; any difference means the visitor moved the page
  let slot = -1;
  let lastSecond = -1;
  let lastChapter = -1;
  let sinceMeasure = 0;
  let opener = null; // the button that started the player, so focus can go back to it

  /** Build the time to position map from where the chapters sit on the page right now. */
  function measure() {
    const lead = topbar.offsetHeight + 12; // keep each chapter's heading clear of the fixed top bar
    const topOf = (el) => Math.max(0, el.getBoundingClientRect().top + window.scrollY - lead);
    const list = [
      { t: 0, y: 0 },
      { t: HOLD, y: 0 },
    ];
    chapters.slice(1).forEach((el) => list.push({ t: Number(el.dataset.start), y: topOf(el) }));
    const questions = document.getElementById(`chapter-${chapters.length + 1}`) || document.getElementById('finale');
    list.push({ t: total, y: topOf(questions) });
    list.push({ t: total + GLIDE, y: topOf(document.getElementById('finale')) });
    // The page must only ever move downward, so a mis-measured chapter can never send it backwards.
    const maxY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    list.forEach((a, i) => (a.y = clamp(Math.max(a.y, i ? list[i - 1].y : 0), 0, maxY)));
    anchors = list;
  }

  /** Scroll position for a moment in the pitch. */
  function positionAt(time) {
    if (time <= anchors[0].t) return anchors[0].y;
    for (let i = 1; i < anchors.length; i++) {
      if (time <= anchors[i].t) return lerp(anchors[i - 1].y, anchors[i].y, (time - anchors[i - 1].t) / (anchors[i].t - anchors[i - 1].t));
    }
    return anchors[anchors.length - 1].y;
  }

  /** The moment in the pitch for a scroll position: the reverse of positionAt, used when resuming after a manual scroll. */
  function timeAt(position) {
    if (position <= anchors[0].y) return 0;
    for (let i = 1; i < anchors.length; i++) {
      if (position <= anchors[i].y) {
        const span = anchors[i].y - anchors[i - 1].y;
        return span <= 0 ? anchors[i].t : lerp(anchors[i - 1].t, anchors[i].t, (position - anchors[i - 1].y) / span);
      }
    }
    return total + GLIDE - 0.01;
  }

  function setScroll(position) {
    window.scrollTo({ top: position, left: 0, behavior: 'instant' }); // "instant" skips the page's CSS smooth scrolling
    lastSet = window.scrollY;
  }

  // ----- What the player bar shows -----

  function render() {
    bar.classList.toggle('is-paused', paused || ended);
    toggle.setAttribute('aria-label', ended ? 'Replay the pitch' : paused ? 'Resume the pitch' : 'Pause the pitch');
  }

  function say(text) {
    announce.textContent = text;
  }

  function updateBar() {
    const shown = Math.min(t, total);
    bar.style.setProperty('--tp', (shown / total).toFixed(4));
    const second = Math.floor(shown);
    if (second !== lastSecond) {
      lastSecond = second;
      timeLabel.textContent = clock(second);
      progress.setAttribute('aria-valuenow', String(Math.round((shown / total) * 100)));
    }
    let index = 0;
    chapters.forEach((c, i) => {
      if (Number(c.dataset.start) <= shown) index = i;
    });
    if (index !== lastChapter && !ended) {
      lastChapter = index;
      const text = `Chapter ${chapters[index].dataset.chapter}: ${chapters[index].dataset.headline}`;
      chapterLabel.textContent = text;
      say(text);
    }
  }

  // ----- Controls -----

  function start(trigger) {
    opener = trigger || document.activeElement;
    measure();
    active = true;
    paused = false;
    ended = false;
    t = 0;
    slot = -1;
    lastSecond = -1;
    lastChapter = -1;
    sinceMeasure = 0;
    root.classList.add('touring');
    bar.hidden = false;
    // From far down the page, cut straight to the top instead of racing up through every chapter.
    if (window.scrollY > window.innerHeight * 2) setScroll(0);
    y = window.scrollY;
    lastSet = window.scrollY;
    render();
    updateBar();
    toggle.focus({ preventScroll: true });
  }

  function stop() {
    if (!active) return;
    active = false;
    paused = false;
    ended = false;
    root.classList.remove('touring');
    bar.hidden = true;
    say('Pitch player closed.');
    if (opener && opener.isConnected) opener.focus({ preventScroll: true });
  }

  function pause() {
    if (!active || paused || ended) return;
    paused = true;
    render();
  }

  function resume() {
    if (!active || !paused) return;
    paused = false;
    // If the visitor scrolled while paused, carry on from where they are now.
    if (!motion.reduced && Math.abs(window.scrollY - lastSet) > 3) t = timeAt(window.scrollY);
    y = window.scrollY;
    lastSet = window.scrollY;
    render();
  }

  function finish() {
    ended = true;
    t = total + GLIDE;
    if (motion.reduced) setScroll(anchors[anchors.length - 1].y);
    bar.style.setProperty('--tp', '1');
    timeLabel.textContent = clock(total);
    chapterLabel.textContent = 'That is the pitch. Thank you.';
    progress.setAttribute('aria-valuenow', '100');
    say('The pitch has finished. Thank you.');
    render();
  }

  document.querySelectorAll('[data-tour-start]').forEach((button) => button.addEventListener('click', () => start(button)));
  closeButton.addEventListener('click', stop);
  toggle.addEventListener('click', () => {
    if (ended) start(opener);
    else if (paused) resume();
    else pause();
  });

  // Anything the visitor does to move the page takes over from the player.
  const takeOver = () => {
    if (active && !motion.reduced && !lightbox.open) pause();
  };
  window.addEventListener('wheel', takeOver, { passive: true });
  window.addEventListener('touchmove', takeOver, { passive: true });
  document.addEventListener('keydown', (event) => {
    if (!active) return;
    if (event.key === 'Escape' && !lightbox.open) return stop();
    // Arrow keys on a slider or space on a button do not scroll, so they must not pause the pitch.
    const target = event.target instanceof Element ? event.target : document.body;
    if (SCROLL_KEYS.includes(event.key) && !target.closest('button, a, input, select, textarea, summary')) takeOver();
  });
  window.addEventListener('resize', () => active && measure());
  motion.onChange(() => {
    slot = -1;
    y = window.scrollY;
  });

  // ----- The loop -----

  // main.js registers this before the scroll module's callback, so the page has moved before it reads the position.
  // The shared ticker caps dt at 50 ms to keep animations smooth, which would slow the pitch on a sluggish
  // device. The pitch follows the real clock instead, capped at a quarter second so a stall never jumps ahead.
  let lastNow = 0;
  ticker.add((frameDt, now) => {
    const dt = lastNow ? Math.min(now - lastNow, 0.25) : frameDt;
    lastNow = now;
    if (!active) return;
    sinceMeasure += dt;
    if (sinceMeasure > 2) {
      sinceMeasure = 0;
      measure(); // images and fonts settle, so keep the map honest
    }
    if (paused || ended || lightbox.open) return;

    t += dt;
    if (motion.reduced) {
      // No gliding for visitors who asked for less motion: jump cut to each chapter as its time arrives.
      let next = 0;
      anchors.forEach((a, i) => {
        if (a.t <= t) next = i;
      });
      if (next !== slot) {
        slot = next;
        setScroll(anchors[next].y);
      }
    } else {
      // A big gap means the visitor dragged the scrollbar or followed a link: hand control back.
      if (Math.abs(window.scrollY - lastSet) > 40) return pause();
      y += (positionAt(t) - y) * (1 - Math.exp(-dt * 6));
      setScroll(y);
    }

    if (t >= total + GLIDE) finish();
    else updateBar();
  });

  return { start, stop };
}
