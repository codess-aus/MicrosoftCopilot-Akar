// Start-up: wires the modules together.
//
// Each module exports an init function and does nothing until it is called, so a visitor without
// import-map support (or without JavaScript) never gets half an experience. The head script in
// overrides/home.html gives up on the animated page if window.__akarReady is not set within 8 seconds.

import { initMotion } from 'akar/motion';
import * as ticker from 'akar/ticker';
import { SpaPlayer } from 'akar/music';
import { initUi } from 'akar/ui';
import { initTour } from 'akar/tour';
import { initScroll } from 'akar/scroll';
import { initWidgets } from 'akar/widgets';
import { initRoots } from 'akar/roots';

if (document.documentElement.classList.contains('js')) boot();

function boot() {
  initMotion();

  const player = new SpaPlayer();
  // Registered first, so it reads the audio levels once per frame before anything else uses them.
  ticker.add(() => player.measure());

  const ui = initUi({ player });
  initTour(); // before initScroll, so the pitch player moves the page before the scroll effects read it
  initScroll({ player });
  initWidgets();

  // The root canvas is decoration. If it fails (for example, no canvas support) the rest of the page still works.
  let roots = null;
  try {
    roots = initRoots({ player });
  } catch (error) {
    console.error('[akar] The hero roots could not start.', error);
  }
  // The roots start growing as the gate closes, so the first thing visitors see is the hero coming alive.
  ui.entered.then(() => roots && roots.begin());

  window.__akarReady = true;
}
