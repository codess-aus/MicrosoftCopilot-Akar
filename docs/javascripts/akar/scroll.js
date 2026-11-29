// Scroll storytelling: everything on the page that reacts to where the visitor is.
//
//  - The active chapter (found with an IntersectionObserver band) sets the page accents, the top bar label,
//    the chapter dots, the blurred atmosphere picture and the mood of the music.
//  - Chapters get a 0 to 1 progress value (--p) that drives parallax and the word-by-word script highlight.
//  - Blocks fade and rise into view once (.in-view).
//  - The hero has a pointer parallax, a spotlight follows the cursor, and scroll speed skews the ribbons.
//
// All per-frame work happens in one ticker callback and touches only the few elements that are near the screen.

import * as ticker from 'akar/ticker';
import { motion } from 'akar/motion';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const pad = (n) => String(n).padStart(2, '0');

export function initScroll({ player }) {
  const root = document.documentElement;
  const body = document.body;
  const topbar = document.querySelector('.topbar');
  const numEl = document.querySelector('.topbar__num');
  const labelEl = document.querySelector('.topbar__label');
  const progress = document.querySelector('.progress');
  const hero = document.getElementById('top');
  const heroArt = hero.querySelector('.hero__art');
  const heroInner = hero.querySelector('.hero__inner');
  const ribbon = document.querySelector('.ribbon');
  const spot = document.querySelector('.spot');
  const atmosImgs = [...document.querySelectorAll('.atmos img')];
  const finale = document.getElementById('finale');
  const dots = new Map([...document.querySelectorAll('.dots a[data-dot]')].map((a) => [a.dataset.dot, a]));

  // ----- The list of places the story can be "at": hero, 13 chapters, finale -----

  const chapters = [...document.querySelectorAll('.chapter')].map((el) => ({
    el,
    num: pad(el.dataset.chapter),
    label: el.dataset.kicker,
    c1: el.style.getPropertyValue('--c1').trim(),
    c2: el.style.getPropertyValue('--c2').trim(),
    thumb: el.dataset.thumb,
    dot: dots.get(el.dataset.chapter) || null,
    // Elements that follow the chapter's scroll progress. Only these leaves get --p, so no big subtree is restyled.
    leaves: el.querySelectorAll('.chapter__num, .chapter__title, .frame__img, .flow__art img, .people__art img'),
    words: [...el.querySelectorAll('.script .w')],
    script: el.querySelector('.script'),
    lit: 0,
    near: false,
  }));
  const stops = [
    { el: hero, num: '00', label: 'Prologue', c1: '#19f0c8', c2: '#ffb020', thumb: chapters[0].thumb },
    ...chapters,
    { el: finale, num: 'FIN', label: 'The vision', c1: '#c8ff3d', c2: '#8b5cff', thumb: chapters[chapters.length - 2].thumb },
  ];

  // ----- Atmosphere: two stacked images that cross-fade -----

  let front = 0;
  let shown = '';
  function showAtmosphere(src) {
    if (!src || src === shown) return;
    shown = src;
    const next = atmosImgs[1 - front];
    const current = atmosImgs[front];
    next.src = src;
    const swap = () => {
      if (shown !== src) return; // a newer chapter has taken over while this one decoded
      next.classList.add('is-on');
      current.classList.remove('is-on');
      front = 1 - front;
    };
    next.decode().then(swap, swap);
  }

  // ----- Active chapter -----

  let active = -1;
  function activate(index) {
    if (index === active || index < 0) return;
    const previous = stops[active];
    active = index;
    const stop = stops[index];

    body.style.setProperty('--a1', stop.c1);
    body.style.setProperty('--a2', stop.c2);

    if (numEl.textContent !== stop.num || labelEl.textContent !== stop.label) {
      numEl.textContent = stop.num;
      labelEl.textContent = stop.label;
      if (!motion.reduced && numEl.animate) {
        const keyframes = [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }];
        numEl.animate(keyframes, { duration: 500, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
        labelEl.animate(keyframes, { duration: 500, delay: 70, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' });
      }
    }

    if (previous && previous.dot) previous.dot.removeAttribute('aria-current');
    if (previous && previous.el.classList) previous.el.classList.remove('is-active');
    if (stop.dot) stop.dot.setAttribute('aria-current', 'location');
    if (stop.dot) stop.el.classList.add('is-active');

    showAtmosphere(stop.thumb);
    player.setMood(index / (stops.length - 1));
  }

  const band = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) activate(stops.findIndex((s) => s.el === entry.target));
      }
    },
    { rootMargin: '-45% 0px -54% 0px' },
  );
  stops.forEach((s) => band.observe(s.el));

  // Raised whenever sizes or visibility change, so the next frame refreshes the scroll-driven styles.
  let dirty = true;

  // Chapters near the screen get per-frame progress updates; the rest are left alone.
  const nearObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const chapter = chapters.find((c) => c.el === entry.target);
        if (chapter) chapter.near = entry.isIntersecting;
      }
      dirty = true;
    },
    { rootMargin: '150px 0px' },
  );
  chapters.forEach((c) => nearObserver.observe(c.el));

  // ----- Reveal on scroll -----

  const reveal = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('in-view');
        reveal.unobserve(entry.target);
      }
    },
    { rootMargin: '0px 0px -10% 0px' },
  );
  document.querySelectorAll('[data-reveal]').forEach((el) => reveal.observe(el));

  // Warm the cache with the other chapters' pictures so the atmosphere never flashes while it cross-fades.
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 1500));
  idle(() => stops.forEach((s) => (new Image().src = s.thumb)));

  // ----- Pointer: spotlight and hero parallax -----

  const pt = { x: 0, y: 0, tx: 0, ty: 0, live: false, mx: 0, my: 0 };
  window.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerType === 'touch') return;
      pt.tx = event.clientX;
      pt.ty = event.clientY;
      if (!pt.live) {
        pt.live = true;
        pt.x = pt.tx;
        pt.y = pt.ty;
        spot.classList.add('is-live');
      }
    },
    { passive: true },
  );

  // ----- Frame loop -----

  let lastY = window.scrollY;
  let velocity = 0;
  let appliedVelocity = 0;
  let heroHeight = hero.offsetHeight || 800;
  let docHeight = document.documentElement.scrollHeight;
  let heroSettled = false;
  let lastSpotX = -1;
  let lastSpotY = -1;

  new ResizeObserver(() => {
    heroHeight = hero.offsetHeight || heroHeight;
    docHeight = document.documentElement.scrollHeight;
    dirty = true;
  }).observe(body);
  motion.onChange(() => {
    heroSettled = false;
    dirty = true;
  });

  /** Chapter progress: 0 as the chapter enters at the bottom, 1 as it leaves at the top. */
  function updateChapter(chapter, vh, reduced) {
    const rect = chapter.el.getBoundingClientRect();
    const p = reduced ? 0.5 : clamp((vh - rect.top) / (vh + rect.height), 0, 1);
    const value = p.toFixed(3);
    chapter.leaves.forEach((leaf) => leaf.style.setProperty('--p', value));

    if (!chapter.script) return;
    // Light the script word by word as it travels from 85% down the screen to 45%.
    const r = chapter.script.getBoundingClientRect();
    const q = clamp((vh * 0.85 - r.top) / (vh * 0.4 + r.height), 0, 1);
    const lit = Math.round(q * chapter.words.length);
    if (lit === chapter.lit) return;
    const { words } = chapter;
    if (lit > chapter.lit) for (let i = chapter.lit; i < lit; i++) words[i].classList.add('on');
    else for (let i = lit; i < chapter.lit; i++) words[i].classList.remove('on');
    chapter.lit = lit;
  }

  function tick(dt) {
    const y = window.scrollY;
    const vh = window.innerHeight;
    const reduced = motion.reduced;
    const moved = y !== lastY || dirty;

    // Scroll speed, smoothed, skews the ribbons.
    const target = reduced ? 0 : clamp((y - lastY) / Math.max(dt, 0.001) / 3500, -1, 1);
    velocity += (target - velocity) * (1 - Math.exp(-dt * 8));
    if (Math.abs(velocity) < 0.003 && target === 0) velocity = 0;
    if (Math.abs(velocity - appliedVelocity) > 0.003 || (velocity === 0 && appliedVelocity !== 0)) {
      ribbon.style.setProperty('--vel', velocity.toFixed(3));
      appliedVelocity = velocity;
    }

    if (moved) {
      lastY = y;
      dirty = false;
      progress.style.setProperty('--scroll', (y / Math.max(1, docHeight - vh)).toFixed(4));
      topbar.classList.toggle('is-solid', y > 40);
      for (const chapter of chapters) if (chapter.near) updateChapter(chapter, vh, reduced);
    }

    // Spotlight follows the pointer with a little lag.
    if (pt.live) {
      const k = 1 - Math.exp(-dt * 8);
      pt.x += (pt.tx - pt.x) * k;
      pt.y += (pt.ty - pt.y) * k;
      if (Math.abs(pt.x - lastSpotX) > 0.1 || Math.abs(pt.y - lastSpotY) > 0.1) {
        spot.style.transform = `translate3d(${pt.x.toFixed(1)}px, ${pt.y.toFixed(1)}px, 0)`;
        lastSpotX = pt.x;
        lastSpotY = pt.y;
      }
    }

    // Hero parallax: the picture drifts with the pointer and lags the scroll; the text lifts and fades.
    const hs = y / heroHeight;
    if (reduced) {
      if (!heroSettled) {
        heroArt.style.translate = '';
        heroInner.style.translate = '';
        heroInner.style.opacity = '';
        heroSettled = true;
      }
    } else if (hs < 1.15) {
      const k = 1 - Math.exp(-dt * 3);
      pt.mx += ((pt.live ? pt.tx / window.innerWidth - 0.5 : 0) * 2 - pt.mx) * k;
      pt.my += ((pt.live ? pt.ty / vh - 0.5 : 0) * 2 - pt.my) * k;
      heroArt.style.translate = `${(-pt.mx * 18).toFixed(1)}px ${(-pt.my * 12 + hs * 150).toFixed(1)}px`;
      heroInner.style.translate = `0 ${(-hs * 60).toFixed(1)}px`;
      heroInner.style.opacity = (1 - smooth(0.4, 0.95, hs)).toFixed(3);
      heroSettled = false;
    } else if (!heroSettled) {
      heroInner.style.opacity = '0';
      heroSettled = true;
    }
  }

  ticker.add(tick);
  activate(0);

  return { stops };
}
