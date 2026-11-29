// Interface chrome: the entry gate, the music / volume / motion controls and the full-slide lightbox.
//
// The gate exists because browsers only allow sound after a click or key press, and because WCAG asks that
// audio never starts uninvited. Choosing "music" starts the player inside that very click, then the gate
// closes like an iris onto the button.

import * as ticker from 'akar/ticker';
import { motion } from 'akar/motion';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function initUi({ player }) {
  const root = document.documentElement;
  const page = document.getElementById('page');
  const main = document.getElementById('main');
  const hasAudio = 'AudioContext' in window;

  // ----- The entry gate -----

  const gate = document.getElementById('gate');
  const musicChoice = document.getElementById('gate-music');
  const silentChoice = gate.querySelector('[data-gate="silent"]');
  let resolveEntered;
  const entered = new Promise((resolve) => (resolveEntered = resolve));
  let isOpen = true;

  // Always begin at the top, unless the visitor arrived with a link to one chapter.
  if (!location.hash) {
    history.scrollRestoration = 'manual';
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }

  // The page behind the gate cannot be reached by keyboard or screen reader until the gate closes.
  page.inert = true;
  if (!hasAudio) {
    musicChoice.hidden = true;
    gate.querySelector('.gate__desc').textContent = 'This browser cannot play the soundtrack, so the story is silent. Everything else works.';
  }
  (hasAudio ? musicChoice : silentChoice).focus({ preventScroll: true });

  /** Close the gate. `button` is where the iris shrinks to. */
  function enter(button) {
    if (!isOpen) return;
    isOpen = false;
    document.removeEventListener('keydown', onGateKey);

    const rect = button.getBoundingClientRect();
    gate.style.setProperty('--ix', `${rect.left + rect.width / 2}px`);
    gate.style.setProperty('--iy', `${rect.top + rect.height / 2}px`);
    root.classList.add('entered');
    page.inert = false;
    main.focus({ preventScroll: true });

    let closed = false;
    const done = () => {
      if (closed) return;
      closed = true;
      gate.remove();
      // Honour a link such as .../#chapter-8 now that the page is allowed to scroll.
      const target = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1)));
      if (target) target.scrollIntoView({ behavior: 'instant' });
    };
    if (root.classList.contains('fx')) {
      gate.classList.add('is-leaving');
      gate.addEventListener('transitionend', (event) => {
        if (event.target === gate && event.propertyName === 'clip-path') done();
      });
      window.setTimeout(done, 1400); // in case the transition never reports
    } else {
      done();
    }
    resolveEntered();
  }

  function onGateKey(event) {
    if (event.key === 'Escape') enter(silentChoice);
  }
  document.addEventListener('keydown', onGateKey);

  // Starting the music must happen synchronously inside the click, or the browser will refuse to play it.
  musicChoice.addEventListener('click', () => {
    player.start().catch(() => {});
    enter(musicChoice);
  });
  silentChoice.addEventListener('click', () => enter(silentChoice));

  // ----- Music, volume and the equaliser -----

  const musicToggle = document.getElementById('music-toggle');
  const volume = document.getElementById('music-volume');
  const eq = musicToggle.querySelector('.eq');

  if (hasAudio) {
    musicToggle.addEventListener('click', () => {
      Promise.resolve(player.toggle()).catch(() => {});
    });
    player.onChange((playing) => musicToggle.setAttribute('aria-pressed', String(playing)));

    const setVolume = () => {
      player.setVolume(Number(volume.value) / 100);
      volume.style.setProperty('--fill', `${volume.value}%`);
      // A bare "20" is ambiguous to a screen reader; "20 percent" says what the number is.
      volume.setAttribute('aria-valuetext', `${volume.value} percent`);
    };
    volume.addEventListener('input', setVolume);
    setVolume();
  } else {
    musicToggle.hidden = true;
    volume.closest('.vol').hidden = true;
  }

  // The four bars follow the bass, low mids, high mids and treble of the actual sound.
  let eqWasLive = false;
  ticker.add(() => {
    const live = hasAudio && !motion.reduced && player.bands.some((b) => b > 0.02);
    if (!live) {
      if (eqWasLive) ['--b0', '--b1', '--b2', '--b3'].forEach((name) => eq.style.removeProperty(name));
      eqWasLive = false;
      return;
    }
    eqWasLive = true;
    player.bands.forEach((band, i) => eq.style.setProperty(`--b${i}`, clamp(band, 0, 1).toFixed(2)));
  });

  // ----- Motion -----

  const motionToggle = document.getElementById('motion-toggle');
  const showMotion = () => motionToggle.setAttribute('aria-pressed', String(motion.reduced));
  motionToggle.addEventListener('click', () => motion.toggle());
  motion.onChange(showMotion);
  showMotion();

  // ----- Lightbox -----

  const lightbox = document.getElementById('lightbox');
  const lightboxImage = document.getElementById('lightbox-img');
  const lightboxTitle = document.getElementById('lightbox-title');
  const lightboxPng = document.getElementById('lightbox-png');

  document.querySelectorAll('[data-lightbox]').forEach((button) => {
    button.addEventListener('click', () => {
      const chapter = button.closest('.chapter');
      const picture = chapter.querySelector('.frame__img');
      lightboxImage.src = picture.currentSrc || picture.src;
      lightboxImage.alt = picture.alt;
      lightboxTitle.textContent = `Slide ${chapter.dataset.chapter}: ${chapter.dataset.headline}`;
      lightboxPng.href = chapter.querySelector('.frame__cap a').href;
      lightbox.showModal();
    });
  });
  // A click on the dimmed area outside the slide closes it (the dialog itself is the click target there).
  lightbox.addEventListener('click', (event) => event.target === lightbox && lightbox.close());

  return { entered };
}
