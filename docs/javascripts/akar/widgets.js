// Widgets: the small interactive pieces inside the chapters.
//
//   1. Count-up numbers on the fact tiles.
//   2. The Penjaringan root map, a heat map you can step through time.
//   3. The ten-year freeboard chart, drawn as SVG with a year scrubber.
//   4. Tilt and glare on the slide frames and cards.
//   5. The length of the travelling pulse on the "wells to living stone" wire.
//
// The map and chart are drawn here rather than written into the HTML, so their numbers live in one place.
// The chart's data comes from hooks/story.yml through data attributes. Nothing runs until initWidgets() is called.

import * as ticker from 'akar/ticker';
import { motion } from 'akar/motion';

const SVG_NS = 'http://www.w3.org/2000/svg';
const MINUS = '\u2212'; // a true minus sign; the hyphen-minus looks too short next to digits
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeOut = (t) => 1 - (1 - t) ** 3;

/** Create an SVG element, set its attributes, and optionally attach it to a parent. */
function svg(tag, attrs = {}, parent = null) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  if (parent) parent.append(el);
  return el;
}

/** A small seeded random number generator (mulberry32). The map looks the same on every visit. */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// 1. Count-up numbers
// ---------------------------------------------------------------------------

/** Every number inside a fact such as "6 to 8 m" or "+0.15 m" counts up from zero when the tile scrolls into view. */
function initCounters() {
  const counters = [];

  document.querySelectorAll('.fact__value[data-count]').forEach((tile) => {
    const finalText = tile.textContent.trim();
    // Find each number and remember how many decimals it has, so 0.15 counts as 0.00, 0.01, 0.02 and so on.
    const numbers = [...finalText.matchAll(/\d+(?:\.(\d+))?/g)].map((m) => ({
      at: m.index,
      length: m[0].length,
      value: Number(m[0]),
      decimals: m[1] ? m[1].length : 0,
    }));
    if (!numbers.length) return; // "Domain II" has nothing to count

    // Screen readers get the finished text once. The ticking copy is hidden from them so they never hear "37".
    const plain = document.createElement('span');
    plain.className = 'sr-only';
    plain.textContent = finalText;
    const shown = document.createElement('span');
    shown.setAttribute('aria-hidden', 'true');
    tile.replaceChildren(plain, shown);

    /** The text at progress k (0 to 1) with every number scaled by k. */
    const render = (k) => {
      let out = '';
      let cursor = 0;
      for (const n of numbers) {
        out += finalText.slice(cursor, n.at) + (n.value * k).toFixed(n.decimals);
        cursor = n.at + n.length;
      }
      return out + finalText.slice(cursor);
    };

    const counter = { tile, shown, render, done: false, stop: null };
    shown.textContent = render(motion.reduced ? 1 : 0);
    counters.push(counter);
  });

  /** Show the finished number and cancel any count that is running. */
  const finish = (counter) => {
    counter.done = true;
    if (counter.stop) counter.stop();
    counter.shown.textContent = counter.render(1);
  };

  const run = (counter) => {
    if (counter.done) return;
    if (motion.reduced) return finish(counter);
    counter.done = true;
    let elapsed = 0;
    counter.stop = ticker.add((dt) => {
      elapsed += dt;
      const k = clamp(elapsed / 1.6, 0, 1);
      counter.shown.textContent = counter.render(easeOut(k));
      if (k === 1) finish(counter);
    });
  };

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        observer.unobserve(entry.target);
        run(counters.find((c) => (c.tile.closest('.fact') || c.tile) === entry.target));
      }
    },
    { threshold: 0.6 },
  );
  counters.forEach((c) => observer.observe(c.tile.closest('.fact') || c.tile));

  // If motion is switched off part way through, jump every number to its final value.
  motion.onChange((reduced) => {
    if (reduced) counters.forEach(finish);
  });
}

// ---------------------------------------------------------------------------
// 2. Penjaringan root map
// ---------------------------------------------------------------------------

// Where the sea is, how fast each patch of ground sinks, and where the seed wells are. It is all invented,
// but shaped by the story: the sinking is worst under the pump station and along the coast, the roots take hold
// around the pump first, and the ring of rooted ground widens over the next twelve months.

const MAP = { w: 640, h: 340, cell: 20 };
// The PS-07 pin is placed with percentages in story.css (.map__pin), so these must match them.
const PUMP = { x: MAP.w * 0.495, y: MAP.h * 0.37 };

/** Y of the coastline at x. Everything above it is sea. */
const coastY = (x) => 84 + 20 * Math.sin(x / 85 + 0.5) + 8 * Math.sin(x / 27 + 1.7) - 0.02 * (x - 320);

/** A soft round bump: 1 at its centre, fading to nearly 0 at about two radii. */
const bump = (x, y, cx, cy, rx, ry) => Math.exp(-(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2));

/** Ground movement in metres a year (negative is sinking) at a point, at each of the three moments. */
function groundRates(x, y, noise) {
  const hot =
    0.78 * bump(x, y, PUMP.x, PUMP.y, 130, 80) + // under the pump station
    0.5 * bump(x, y, 110, 170, 100, 70) + // a second sinking bowl to the west
    0.42 * bump(x, y, 540, 150, 110, 70) + // and one to the east
    0.18 * bump(x, y, 330, 280, 220, 70); // a general slump inland
  const then = -clamp(0.08 + hot + noise, 0.04, 0.95);

  const rooted = bump(x, y, PUMP.x, PUMP.y, 175, 120); // where roots hold today
  const now = then * (1 - 0.96 * rooted);

  const widened = bump(x, y, PUMP.x, PUMP.y, 330, 220); // the ring of rooted ground widens
  const next = now * (1 - 0.6 * widened) + 0.16 * bump(x, y, PUMP.x, PUMP.y, 150, 100);
  return { then, now, next };
}

// Colours for the heat map, matching the key under it: sinking fast, sinking, rooted, rising.
const HEAT = [
  [-0.7, [255, 77, 109]],
  [-0.3, [255, 176, 32]],
  [-0.03, [25, 240, 200]],
  [0.14, [200, 255, 61]],
];

/** Blend between the two heat stops either side of `rate`. */
function heat(rate) {
  if (rate <= HEAT[0][0]) return `rgb(${HEAT[0][1].join(' ')})`;
  for (let i = 1; i < HEAT.length; i++) {
    const [r1, c1] = HEAT[i];
    if (rate <= r1) {
      const [r0, c0] = HEAT[i - 1];
      const t = (rate - r0) / (r1 - r0);
      return `rgb(${c0.map((v, k) => Math.round(lerp(v, c1[k], t))).join(' ')})`;
    }
  }
  return `rgb(${HEAT[HEAT.length - 1][1].join(' ')})`;
}

function initMap() {
  const widget = document.querySelector('[data-map]');
  if (!widget) return;
  const canvas = widget.querySelector('.map__svg');
  const rand = seeded(7);
  const { w, h, cell } = MAP;

  // Land, one square for every 20 units. Squares that would sit deep in the sea are skipped.
  const land = svg('g', {}, canvas);
  for (let row = 0; row < h / cell; row++) {
    for (let col = 0; col < w / cell; col++) {
      // Draw both random numbers first so the pattern never changes, even if the coast does.
      const noise = (rand() - 0.5) * 0.14;
      const shade = 0.82 + rand() * 0.18;
      const cx = col * cell + cell / 2;
      const cy = row * cell + cell / 2;
      if (cy < coastY(cx) - cell) continue;
      const rates = groundRates(cx, cy, noise);
      const distance = Math.hypot(cx - PUMP.x, cy - PUMP.y);
      svg(
        'rect',
        {
          class: 'cell',
          x: col * cell + 1,
          y: row * cell + 1,
          width: cell - 2,
          height: cell - 2,
          rx: 4,
          'fill-opacity': shade.toFixed(2),
          style: `--then:${heat(rates.then)};--now:${heat(rates.now)};--next:${heat(rates.next)};--d:${Math.min(0.9, distance / 420).toFixed(2)}s`,
        },
        land,
      );
    }
  }

  // The sea is drawn over the squares so the coast looks natural instead of stepped.
  const shore = [];
  for (let x = 0; x <= w; x += 8) shore.push(`${x},${coastY(x).toFixed(1)}`);
  svg('path', { class: 'm-sea', d: `M0,0H${w}V${coastY(w).toFixed(1)}L${[...shore].reverse().join('L')}Z` }, canvas);
  // Three lines of moving ripples, each a little further from the shore.
  [14, 30, 46].forEach((offset) => {
    const wave = [];
    for (let x = 0; x <= w; x += 8) wave.push(`${x},${(coastY(x) - offset + Math.sin(x / 19 + offset) * 2).toFixed(1)}`);
    svg('path', { class: 'm-wave', d: `M${wave.join('L')}` }, canvas);
  });
  svg('path', { class: 'm-foam', d: `M${shore.join('L')}` }, canvas);

  // 41 seed wells, spread around the pump and no closer than 20 units to one another.
  const wells = [];
  for (let tries = 0; wells.length < 41 && tries < 6000; tries++) {
    const x = PUMP.x + (rand() * 2 - 1) * 200;
    const y = PUMP.y + (rand() * 2 - 1) * 110;
    if (y < coastY(x) + 16 || rand() > bump(x, y, PUMP.x, PUMP.y, 170, 100)) continue;
    if (wells.some((p) => Math.hypot(p.x - x, p.y - y) < 20)) continue;
    wells.push({ x, y });
  }
  wells.forEach((p, i) => {
    svg('circle', { class: 'm-seed', cx: p.x.toFixed(1), cy: p.y.toFixed(1), r: 3.6, style: `transition-delay:${i * 28}ms` }, canvas);
  });

  svg('circle', { class: 'm-ring', cx: PUMP.x, cy: PUMP.y, r: 10 }, canvas);
  svg('circle', { class: 'm-ps', cx: PUMP.x, cy: PUMP.y, r: 7 }, canvas);

  // The three buttons switch the picture and the readout.
  const buttons = [...widget.querySelectorAll('.seg button')];
  const readout = widget.querySelector('.map__read');
  const rate = widget.querySelector('.map__rate');
  const note = widget.querySelector('.map__note');
  let timer = 0;

  function show(button, announce) {
    canvas.dataset.state = button.dataset.state;
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
    // A change the visitor asked for is read out. An automatic one is kept quiet by muting the region for a moment.
    if (!announce) {
      readout.setAttribute('aria-live', 'off');
      window.setTimeout(() => readout.setAttribute('aria-live', 'polite'), 300);
    }
    rate.textContent = button.dataset.rate.replace('-', MINUS);
    note.textContent = button.dataset.note;
  }

  show(buttons[0], false);
  buttons.forEach((button) =>
    button.addEventListener('click', () => {
      clearTimeout(timer);
      show(button, true);
    }),
  );

  // The first time the map is on screen, it plays "3 years ago" for a moment, then settles on "Today".
  const once = new IntersectionObserver(
    ([entry]) => {
      if (!entry.isIntersecting) return;
      once.disconnect();
      if (motion.reduced) return;
      timer = window.setTimeout(() => show(buttons[1], false), 2200);
    },
    { threshold: 0.5 },
  );
  once.observe(widget);
}

// ---------------------------------------------------------------------------
// 3. Ten-year chart
// ---------------------------------------------------------------------------

/**
 * A smooth line through the points that never overshoots them (monotone cubic interpolation, the same idea as
 * d3.curveMonotoneX). A plain spline can swing above or below a data point, which would misreport the number.
 */
function smoothPath(points) {
  const n = points.length;
  const slope = [];
  for (let i = 0; i < n - 1; i++) slope.push((points[i + 1][1] - points[i][1]) / (points[i + 1][0] - points[i][0]));

  // The tangent at each point: zero at a peak or dip, otherwise limited so the curve stays between neighbours.
  const tangent = new Array(n);
  for (let i = 1; i < n - 1; i++) {
    const h0 = points[i][0] - points[i - 1][0];
    const h1 = points[i + 1][0] - points[i][0];
    const p = (slope[i - 1] * h1 + slope[i] * h0) / (h0 + h1);
    tangent[i] = (Math.sign(slope[i - 1]) + Math.sign(slope[i])) * Math.min(Math.abs(slope[i - 1]), Math.abs(slope[i]), 0.5 * Math.abs(p)) || 0;
  }
  tangent[0] = (3 * slope[0] - tangent[1]) / 2;
  tangent[n - 1] = (3 * slope[n - 2] - tangent[n - 2]) / 2;

  let d = `M${points[0][0].toFixed(1)},${points[0][1].toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[i + 1];
    const reach = (x1 - x0) / 3;
    d += `C${(x0 + reach).toFixed(1)},${(y0 + tangent[i] * reach).toFixed(1)} ${(x1 - reach).toFixed(1)},${(y1 - tangent[i + 1] * reach).toFixed(1)} ${x1.toFixed(1)},${y1.toFixed(1)}`;
  }
  return d;
}

/** "+1.7" or "−5.8" with a real minus sign. */
const signed = (v) => (v < 0 ? MINUS : '+') + Math.abs(v).toFixed(1);
/** The same number the way a screen reader should say it. */
const spoken = (v) => (v < 0 ? 'minus ' : 'plus ') + Math.abs(v).toFixed(1);

/**
 * Draws the chart into `canvas` at `width` CSS pixels and returns what the scrubber needs to move.
 * It is drawn at the size it is shown, so the labels stay readable on a phone instead of being scaled down with the SVG.
 */
function drawChart(canvas, width, statusQuo, akar) {
  const years = akar.length;
  const height = Math.round(clamp(width * 0.56, 300, 400));
  canvas.replaceChildren();
  canvas.setAttribute('viewBox', `0 0 ${width} ${height}`);

  // The plot area inside the drawing. The side margins hold the axis numbers and the end labels, so they are tighter on a phone.
  const narrow = width < 520;
  const area = { left: narrow ? 48 : 64, right: width - (narrow ? 76 : 84), top: 22, bottom: height - 62 };
  // The range of metres the plot shows, in steps of 2.
  const yMax = Math.max(2, Math.ceil(Math.max(...akar, ...statusQuo) / 2) * 2);
  const yMin = Math.min(-2, Math.floor(Math.min(...akar, ...statusQuo) / 2) * 2);
  const X = (year) => area.left + ((area.right - area.left) * year) / (years - 1);
  const Y = (metres) => area.top + ((area.bottom - area.top) * (yMax - metres)) / (yMax - yMin);
  const zeroY = Y(0);

  // Gradients and clip paths: the colour under each line fades away from the high-tide line, and each area is
  // clipped to its own side of that line, so "safe" ground and "flooded" ground can never swap colours.
  const defs = svg('defs', {}, canvas);
  const above = svg('linearGradient', { id: 'chart-fill-ak', x1: 0, y1: area.top, x2: 0, y2: zeroY, gradientUnits: 'userSpaceOnUse' }, defs);
  svg('stop', { offset: 0, 'stop-color': '#19f0c8', 'stop-opacity': 0.42 }, above);
  svg('stop', { offset: 1, 'stop-color': '#19f0c8', 'stop-opacity': 0.02 }, above);
  const below = svg('linearGradient', { id: 'chart-fill-sq', x1: 0, y1: zeroY, x2: 0, y2: area.bottom, gradientUnits: 'userSpaceOnUse' }, defs);
  svg('stop', { offset: 0, 'stop-color': '#ff4d6d', 'stop-opacity': 0.02 }, below);
  svg('stop', { offset: 1, 'stop-color': '#ff4d6d', 'stop-opacity': 0.5 }, below);
  const clipAbove = svg('clipPath', { id: 'chart-clip-above' }, defs);
  svg('rect', { x: area.left, y: area.top - 20, width: area.right - area.left, height: zeroY - area.top + 20 }, clipAbove);
  const clipBelow = svg('clipPath', { id: 'chart-clip-below' }, defs);
  svg('rect', { x: area.left, y: zeroY, width: area.right - area.left, height: area.bottom - zeroY + 20 }, clipBelow);

  // The ground below high tide, then the grid and its labels.
  svg('rect', { class: 'c-zone', x: area.left, y: zeroY, width: area.right - area.left, height: area.bottom - zeroY }, canvas);
  for (let m = yMin; m <= yMax; m += 2) {
    if (m !== 0) svg('line', { class: 'c-grid', x1: area.left, x2: area.right, y1: Y(m), y2: Y(m) }, canvas);
    const label = svg('text', { x: area.left - 12, y: Y(m) + 4, 'text-anchor': 'end' }, canvas);
    label.textContent = m === 0 ? '0' : (m < 0 ? MINUS : '+') + Math.abs(m);
  }
  for (let year = 0; year < years; year += 2) {
    svg('line', { class: 'c-grid', x1: X(year), x2: X(year), y1: area.top, y2: area.bottom }, canvas);
    const label = svg('text', { x: X(year), y: area.bottom + 24, 'text-anchor': 'middle' }, canvas);
    label.textContent = year;
  }
  const yTitle = svg('text', { class: 'c-axis-title', x: 14, y: (area.top + area.bottom) / 2, 'text-anchor': 'middle', transform: `rotate(-90 14 ${(area.top + area.bottom) / 2})` }, canvas);
  yTitle.textContent = 'Metres above high tide';
  const xTitle = svg('text', { class: 'c-axis-title', x: (area.left + area.right) / 2, y: area.bottom + 54, 'text-anchor': 'middle' }, canvas);
  xTitle.textContent = 'Years from today';

  // High tide: the line everything is measured against.
  svg('line', { class: 'c-zero', x1: area.left, x2: area.right, y1: zeroY, y2: zeroY }, canvas);
  const zeroLabel = svg('text', { class: 'c-zero-label', x: area.right, y: zeroY - 9, 'text-anchor': 'end' }, canvas);
  zeroLabel.textContent = 'High tide';

  // Both lines, plus the shaded area between each line and high tide.
  const toPoints = (values) => values.map((v, year) => [X(year), Y(v)]);
  const akarPath = smoothPath(toPoints(akar));
  const statusQuoPath = smoothPath(toPoints(statusQuo));
  const close = `L${X(years - 1).toFixed(1)},${zeroY.toFixed(1)}L${X(0).toFixed(1)},${zeroY.toFixed(1)}Z`;
  svg('path', { class: 'c-area', d: statusQuoPath + close, fill: 'url(#chart-fill-sq)', 'clip-path': 'url(#chart-clip-below)' }, canvas);
  svg('path', { class: 'c-area', d: akarPath + close, fill: 'url(#chart-fill-ak)', 'clip-path': 'url(#chart-clip-above)' }, canvas);
  // pathLength="1" lets the CSS draw each line on by animating one dash from 1 to 0, whatever its real length.
  svg('path', { class: 'c-line c-line--sq', d: statusQuoPath, pathLength: 1 }, canvas);
  svg('path', { class: 'c-line c-line--ak', d: akarPath, pathLength: 1 }, canvas);

  // Labels, the year cursor and its two dots fade in after the lines have drawn.
  const late = svg('g', { class: 'c-fade' }, canvas);
  const startLabel = svg('text', { x: X(0) + 12, y: Y(akar[0]) - 14 }, late);
  startLabel.textContent = `Start ${akar[0].toFixed(1)} m`;
  const endAkar = svg('text', { class: 'c-end c-end--ak', x: X(years - 1) + 12, y: Y(akar[years - 1]) + 5 }, late);
  endAkar.textContent = `${signed(akar[years - 1])} m`;
  const endStatusQuo = svg('text', { class: 'c-end c-end--sq', x: X(years - 1) + 12, y: Y(statusQuo[years - 1]) + 5 }, late);
  endStatusQuo.textContent = `${signed(statusQuo[years - 1])} m`;
  const cursor = svg('line', { class: 'c-cursor', y1: area.top, y2: area.bottom }, late);
  const dotStatusQuo = svg('circle', { class: 'c-dot c-dot--sq', r: 7 }, late);
  const dotAkar = svg('circle', { class: 'c-dot c-dot--ak', r: 7 }, late);
  return { X, Y, cursor, dotStatusQuo, dotAkar };
}

function initChart() {
  const widget = document.querySelector('[data-chart]');
  if (!widget) return;
  const canvas = widget.querySelector('.chart__svg');
  const statusQuo = JSON.parse(widget.dataset.statusQuo);
  const akar = JSON.parse(widget.dataset.akar);
  const years = akar.length;

  const slider = widget.querySelector('#chart-scrub');
  const yearOut = widget.querySelector('#chart-year');
  const akarOut = widget.querySelector('[data-akar-val]');
  const statusQuoOut = widget.querySelector('[data-sq-val]');

  // The latest drawing. The scrubber reads its scales and moves its cursor and dots.
  let plot = null;

  // The scrubber moves the cursor and updates the three readouts.
  function show(year) {
    if (plot) {
      plot.cursor.setAttribute('x1', plot.X(year));
      plot.cursor.setAttribute('x2', plot.X(year));
      plot.dotAkar.setAttribute('cx', plot.X(year));
      plot.dotAkar.setAttribute('cy', plot.Y(akar[year]));
      plot.dotStatusQuo.setAttribute('cx', plot.X(year));
      plot.dotStatusQuo.setAttribute('cy', plot.Y(statusQuo[year]));
    }
    yearOut.textContent = year;
    akarOut.textContent = `${signed(akar[year])} m`;
    statusQuoOut.textContent = `${signed(statusQuo[year])} m`;
    slider.style.setProperty('--fill', `${(year / (years - 1)) * 100}%`);
    slider.setAttribute('aria-valuetext', `Year ${year}: with Akar ${spoken(akar[year])} metres, status quo ${spoken(statusQuo[year])} metres`);
  }
  slider.addEventListener('input', () => show(Number(slider.value)));
  show(Number(slider.value));

  // Draw at the width the plot really has, and again whenever it changes (a phone turned sideways, a resized window).
  // Drawing changes the plot's height, so it waits for the next frame instead of running inside the observer.
  let drawnWidth = 0;
  new ResizeObserver(([entry]) => {
    const width = Math.round(entry.contentRect.width);
    if (width < 200 || width === drawnWidth) return;
    drawnWidth = width;
    requestAnimationFrame(() => {
      plot = drawChart(canvas, width, statusQuo, akar);
      show(Number(slider.value));
    });
  }).observe(canvas);
}

// ---------------------------------------------------------------------------
// 4. Tilt and glare
// ---------------------------------------------------------------------------

/** Slide frames and cards lean toward the pointer, with a soft light that follows it. Mouse only, motion only. */
function initTilt() {
  const root = document.documentElement;
  const mouse = matchMedia('(hover: hover) and (pointer: fine)');

  document.querySelectorAll('[data-tilt]').forEach((el) => {
    const max = el.classList.contains('frame') ? 4 : 7; // degrees; the big slide frame leans less
    el.addEventListener('pointermove', (event) => {
      if (event.pointerType !== 'mouse' || !mouse.matches || !root.classList.contains('fx')) return;
      const rect = el.getBoundingClientRect();
      const px = clamp((event.clientX - rect.left) / rect.width, 0, 1);
      const py = clamp((event.clientY - rect.top) / rect.height, 0, 1);
      // The edge nearest the pointer tips away, as if the pointer were pressing on it.
      el.style.setProperty('--ry', `${((px - 0.5) * 2 * max).toFixed(2)}deg`);
      el.style.setProperty('--rx', `${((0.5 - py) * 2 * max).toFixed(2)}deg`);
      el.style.setProperty('--gx', `${(px * 100).toFixed(1)}%`);
      el.style.setProperty('--gy', `${(py * 100).toFixed(1)}%`);
      el.classList.add('is-hot');
    });
    el.addEventListener('pointerleave', () => {
      el.classList.remove('is-hot');
      ['--rx', '--ry'].forEach((name) => el.style.removeProperty(name));
    });
  });
}

// ---------------------------------------------------------------------------
// 5. The wire in "wells to living stone"
// ---------------------------------------------------------------------------

/** The glowing dot travels along the wire; CSS needs the wire's length in pixels, so we measure it. */
function initFlow() {
  const flow = document.querySelector('.flow');
  if (!flow) return;
  const measure = () => {
    // The wire runs from 12.5% to 87.5% of the row, and the dot itself is 18px wide.
    flow.style.setProperty('--wire', `${Math.max(0, flow.clientWidth * 0.75 - 18).toFixed(0)}px`);
  };
  new ResizeObserver(measure).observe(flow);
  measure();
}

export function initWidgets() {
  initCounters();
  initMap();
  initChart();
  initTilt();
  initFlow();
}
