// Hero canvas: glowing roots that grow from the waterline, light that flows up through them,
// fireflies that drift toward the pointer, and ripples. Clicking or tapping the hero plants a new root.
//
// How it stays fast:
//  - One shared frame loop (ticker.js), paused while the hero is off screen or the tab is hidden.
//  - Roots are generated once as plain point lists. Every frame only strokes them, and all roots of the
//    same generation and width tier share ONE path, so a frame costs a few dozen canvas strokes.
//  - Glows are cheap wide, faint strokes added together ("lighter" blending) instead of blur filters.
//  - Fireflies and light pulses are drawn from pre-rendered glow sprites.
// With reduced motion the scene is drawn once as a still picture instead.

import * as ticker from 'akar/ticker';
import { motion } from 'akar/motion';

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** A tiny seeded random generator, so the opening composition is the same on every visit. */
function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Stroke width (px) for each generation: trunk, branch, twig, hair. Each root also thins toward its tip in four tiers.
const GEN_WIDTH = [4.6, 3.0, 2.0, 1.3];
const TIER_TAPER = [1, 0.82, 0.64, 0.48];
const MAX_GEN = 3;
const BRANCH_CHANCE = [0.6, 0.5, 0.34];
// Four passes per root: two wide faint strokes make the glow, a bright thin core, then a white-hot centre.
const PASSES = [
  { width: 8, alpha: 0.06 },
  { width: 3.6, alpha: 0.16 },
  { width: 1.15, alpha: 0.95 },
  { width: 0.45, alpha: 0.85, white: true },
];

/** One root: a wandering polyline with its cumulative length, and the schedule on which it grows. */
class Root {
  constructor(points, gen, parent, parentIdx, t0, speed) {
    this.pts = points;
    this.n = points.length / 2;
    this.gen = gen;
    this.parent = parent;
    this.parentIdx = parentIdx; // the point on the parent where this root branches off
    this.t0 = t0; // time (s) when growth starts
    this.speed = speed; // px per second
    this.cum = new Float32Array(this.n);
    for (let i = 1; i < this.n; i++) {
      this.cum[i] = this.cum[i - 1] + Math.hypot(points[2 * i] - points[2 * i - 2], points[2 * i + 1] - points[2 * i - 1]);
    }
    this.len = this.cum[this.n - 1];
    this.g = 0; // grown length so far
    this.k = 0; // last point the growing tip has passed
    this.tipX = points[0];
    this.tipY = points[1];
    this.dead = false;
  }

  /** Advance the growing tip to `time`. */
  update(time) {
    this.g = clamp((time - this.t0) * this.speed, 0, this.len);
    while (this.k < this.n - 1 && this.cum[this.k + 1] <= this.g) this.k++;
    if (this.k >= this.n - 1) {
      this.tipX = this.pts[2 * (this.n - 1)];
      this.tipY = this.pts[2 * (this.n - 1) + 1];
    } else {
      const span = this.cum[this.k + 1] - this.cum[this.k];
      const f = span > 0 ? (this.g - this.cum[this.k]) / span : 0;
      this.tipX = lerp(this.pts[2 * this.k], this.pts[2 * this.k + 2], f);
      this.tipY = lerp(this.pts[2 * this.k + 1], this.pts[2 * this.k + 3], f);
    }
  }
}

/** Walk one root downward. The heading drifts with smooth noise and bends back toward "down", like gravitropism. */
function growRoot(rng, { x, y, angle, length, gen, parent = null, parentIdx = 0, t0, speed, bounds }) {
  const step = 7;
  const pts = [x, y];
  let heading = angle;
  let turn = 0;
  for (let i = 0, count = Math.round(length / step); i < count; i++) {
    turn = turn * 0.82 + (rng() - 0.5) * 0.34;
    heading += turn + (Math.PI / 2 - heading) * (gen === 0 ? 0.045 : 0.02);
    heading = clamp(heading, 0.25, Math.PI - 0.25);
    x += Math.cos(heading) * step;
    y += Math.sin(heading) * step;
    if (y > bounds.h - 4 || x < -10 || x > bounds.w + 10) break;
    pts.push(x, y);
  }
  return new Root(pts, gen, parent, parentIdx, t0, speed);
}

/** Grow a root, then side branches along it, each of which can branch again. Appends every root to `out`. */
function growTree(rng, spec, out) {
  const root = growRoot(rng, spec);
  if (root.n < 3) return;
  out.push(root);
  if (spec.gen >= MAX_GEN) return;
  for (let i = 2 + Math.floor(rng() * 3); i < root.n - 3; ) {
    if (rng() < BRANCH_CHANCE[spec.gen]) {
      const dx = root.pts[2 * i] - root.pts[2 * i - 2];
      const dy = root.pts[2 * i + 1] - root.pts[2 * i - 1];
      const side = rng() < 0.5 ? -1 : 1;
      growTree(
        rng,
        {
          x: root.pts[2 * i],
          y: root.pts[2 * i + 1],
          angle: Math.atan2(dy, dx) + side * lerp(0.55, 1.15, rng()),
          length: (root.len - root.cum[i]) * lerp(0.5, 0.95, rng()) + 24,
          gen: spec.gen + 1,
          parent: root,
          parentIdx: i,
          t0: root.t0 + root.cum[i] / root.speed + 0.06,
          speed: root.speed * 0.92,
          bounds: spec.bounds,
        },
        out,
      );
      i += 4 + Math.floor(rng() * 6);
    } else {
      i += 2;
    }
  }
}

/** Pre-render a soft round glow. Drawing this image is much cheaper than a fresh radial gradient. */
function makeGlow(r, g, b) {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d');
  const grad = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.16, `rgba(${r},${g},${b},0.85)`);
  grad.addColorStop(0.5, `rgba(${r},${g},${b},0.22)`);
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
  x.fillStyle = grad;
  x.fillRect(0, 0, size, size);
  return c;
}

export function initRoots({ player }) {
  const hero = document.querySelector('.hero');
  const canvas = document.getElementById('roots');
  const ctx = canvas && canvas.getContext('2d');
  if (!hero || !ctx) return { begin() {} };

  const sprites = { pulse: makeGlow(150, 255, 235), warm: makeGlow(255, 226, 140), cool: makeGlow(120, 245, 220), node: makeGlow(200, 255, 61) };
  const coarse = matchMedia('(pointer: coarse)').matches;

  let W = 0;
  let H = 0;
  let scale = 1;
  let wide = true;
  let started = false;
  let visible = true;
  let time = 0;
  let ambient = []; // roots that grow on their own
  let trees = []; // roots the visitor planted: { roots, born, alpha, fading }
  let pulses = [];
  let ripples = [];
  let fireflies = [];
  let gradients = [];
  const pointer = { x: 0, y: 0, inside: false };

  /** Where the waterline sits at a given x: low behind the text, high over the flooded picture. */
  function surfaceY(x) {
    return wide ? H * lerp(0.86, 0.55, smooth(0.3 * W, 0.62 * W, x)) : H * 0.87;
  }

  /** A vertical colour ramp (lime at the surface, through teal and sky, to violet) at a given opacity. */
  function ramp(alpha) {
    const g = ctx.createLinearGradient(0, H * 0.5, 0, H);
    g.addColorStop(0, `rgba(200,255,61,${alpha})`);
    g.addColorStop(0.35, `rgba(25,240,200,${alpha})`);
    g.addColorStop(0.7, `rgba(56,189,248,${alpha * 0.85})`);
    g.addColorStop(1, `rgba(139,92,255,${alpha * 0.35})`);
    return g;
  }

  function buildAmbient() {
    const rng = seeded(20240611);
    const bounds = { w: W, h: H };
    const trunks = wide ? 8 : 4;
    ambient = [];
    for (let i = 0; i < trunks; i++) {
      const fx = wide ? lerp(0.3, 0.98, (i + rng() * 0.6) / trunks) : lerp(0.1, 0.9, (i + rng() * 0.6) / trunks);
      const x = fx * W;
      const y = surfaceY(x);
      growTree(
        rng,
        {
          x,
          y,
          angle: Math.PI / 2 + (rng() - 0.5) * 0.7,
          length: (H - y) * lerp(1.1, 1.6, rng()),
          gen: 0,
          t0: 0.25 + i * 0.22 + rng() * 0.3,
          speed: lerp(150, 210, rng()),
          bounds,
        },
        ambient,
      );
    }
  }

  function buildFireflies() {
    const rng = seeded(7788);
    const count = wide ? 46 : 20;
    fireflies = Array.from({ length: count }, () => ({
      hx: rng() * W,
      hy: lerp(0.06, 0.8, rng()) * H,
      ax: lerp(14, 60, rng()),
      ay: lerp(10, 44, rng()),
      fx: lerp(0.15, 0.5, rng()),
      fy: lerp(0.12, 0.42, rng()),
      phase: rng() * TAU,
      twinkle: lerp(0.6, 1.8, rng()),
      size: lerp(6, 13, rng()),
      warm: rng() < 0.62,
      ox: 0,
      oy: 0,
    }));
  }

  /** Size the canvas to the hero and rebuild everything that depends on its shape. */
  function layout() {
    const rect = hero.getBoundingClientRect();
    const w = Math.round(rect.width);
    const h = Math.round(rect.height);
    if (!w || !h || (Math.abs(w - W) < 2 && Math.abs(h - H) < 2)) return;
    W = w;
    H = h;
    wide = W > 820;
    scale = clamp(W / 1440, 0.72, 1.15);
    const dpr = Math.min(window.devicePixelRatio || 1, coarse ? 1.25 : 1.5);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    gradients = PASSES.map((pass) => (pass.white ? 'rgba(255,255,255,1)' : ramp(pass.alpha)));
    trees = [];
    pulses = [];
    ripples = [];
    buildAmbient();
    buildFireflies();
    if (motion.reduced) renderStill();
  }

  /** Stroke a set of roots. All roots sharing a generation and tier go through one path. */
  function strokeRoots(roots, alpha) {
    if (!roots.length) return;
    ctx.globalAlpha = alpha;
    for (let p = 0; p < PASSES.length; p++) {
      ctx.strokeStyle = gradients[p];
      for (let gen = 0; gen <= MAX_GEN; gen++) {
        for (let tier = 0; tier < 4; tier++) {
          ctx.lineWidth = PASSES[p].width * GEN_WIDTH[gen] * TIER_TAPER[tier] * scale;
          ctx.beginPath();
          let any = false;
          for (const r of roots) {
            if (r.gen !== gen) continue;
            const a = Math.floor((r.n * tier) / 4);
            const b = Math.min(r.n - 1, Math.floor((r.n * (tier + 1)) / 4));
            if (r.k < a) continue; // the growing tip has not reached this tier yet
            const to = Math.min(b, r.k);
            ctx.moveTo(r.pts[2 * a], r.pts[2 * a + 1]);
            for (let i = a + 1; i <= to; i++) ctx.lineTo(r.pts[2 * i], r.pts[2 * i + 1]);
            if (to === r.k && r.k < b) ctx.lineTo(r.tipX, r.tipY);
            any = true;
          }
          if (any) ctx.stroke();
        }
      }
    }
  }

  /** A glowing seed where each trunk meets the waterline. */
  function drawNodes(roots, level, alpha) {
    for (const r of roots) {
      if (r.gen !== 0 || r.g <= 0) continue;
      const size = (30 + level * 26) * scale;
      ctx.globalAlpha = alpha * 0.85;
      ctx.drawImage(sprites.node, r.pts[0] - size / 2, r.pts[1] - size / 2, size, size);
    }
  }

  // ----- Light pulses: bright dots that climb from a root tip up to the waterline -----

  function allGrown() {
    const list = ambient.filter((r) => r.g > 40);
    for (const tree of trees) for (const r of tree.roots) if (!r.dead && r.g > 40) list.push(r);
    return list;
  }

  function spawnPulse(rng = Math.random) {
    const pool = allGrown();
    if (!pool.length) return null;
    const root = pool[Math.floor(rng() * pool.length)];
    return { root, s: root.g, i: root.k, speed: lerp(80, 190, rng()) * scale };
  }

  function stepPulse(p, dt) {
    p.s -= p.speed * dt;
    while (p.i > 0 && p.root.cum[p.i] > p.s) p.i--;
    if (p.s > 0 && !p.root.dead) return true;
    if (p.root.parent && !p.root.dead) {
      // Reached the base of a branch: carry on along the parent root.
      p.s = p.root.parent.cum[p.root.parentIdx];
      p.i = p.root.parentIdx;
      p.root = p.root.parent;
      return true;
    }
    // Reached the waterline: a ripple spreads, and the pulse is reborn at a fresh tip.
    if (!p.root.dead) ripples.push({ x: p.root.pts[0], y: p.root.pts[1], age: 0, dur: 2.2, size: 0.8 });
    return false;
  }

  /** The x, y at distance `s` along a root. `i` is a starting guess for the segment, searched in either direction. */
  function pointAt(root, i, s) {
    while (i < root.n - 2 && root.cum[i + 1] < s) i++;
    while (i > 0 && root.cum[i] > s) i--;
    const j = Math.min(i + 1, root.n - 1);
    const span = root.cum[j] - root.cum[i];
    const f = span > 0 ? clamp((s - root.cum[i]) / span, 0, 1) : 0;
    return [lerp(root.pts[2 * i], root.pts[2 * j], f), lerp(root.pts[2 * i + 1], root.pts[2 * j + 1], f)];
  }

  function drawPulses(dt, level) {
    const target = wide ? 11 : 6;
    while (pulses.length < target) {
      const p = spawnPulse();
      if (!p) break;
      pulses.push(p);
    }
    const size = (22 + level * 20) * scale;
    for (let n = pulses.length - 1; n >= 0; n--) {
      const p = pulses[n];
      if (!stepPulse(p, dt)) {
        const next = spawnPulse();
        if (next) pulses[n] = next;
        else pulses.splice(n, 1);
        continue;
      }
      const [x, y] = pointAt(p.root, p.i, p.s);
      // A short tail of dimmer dots behind the head makes the motion read as light flowing.
      for (let t = 3; t >= 0; t--) {
        const behind = Math.min(p.s + t * 9 * scale, p.root.g);
        const [tx, ty] = t === 0 ? [x, y] : pointAt(p.root, Math.max(p.i, 0), behind);
        const r = size * (1 - t * 0.2);
        ctx.globalAlpha = t === 0 ? 1 : 0.5 - t * 0.12;
        ctx.drawImage(sprites.pulse, tx - r / 2, ty - r / 2, r, r);
      }
    }
  }

  function drawRipples(dt) {
    ctx.strokeStyle = 'rgba(190,255,235,1)';
    ctx.lineWidth = 1.5;
    for (let n = ripples.length - 1; n >= 0; n--) {
      const rp = ripples[n];
      rp.age += dt;
      const p = rp.age / rp.dur;
      if (p >= 1) {
        ripples.splice(n, 1);
        continue;
      }
      for (let ring = 0; ring < 2; ring++) {
        const q = p - ring * 0.18;
        if (q <= 0) continue;
        const r = q * 95 * rp.size * scale;
        ctx.globalAlpha = (1 - q) * (1 - q) * 0.75;
        ctx.beginPath();
        ctx.ellipse(rp.x, rp.y, r, r * 0.3, 0, 0, TAU);
        ctx.stroke();
      }
    }
  }

  // ----- Fireflies -----

  function drawFireflies(dt, seconds, level, still) {
    for (const f of fireflies) {
      const t = still ? 0 : seconds;
      let x = f.hx + Math.sin(t * f.fx + f.phase) * f.ax;
      let y = f.hy + Math.cos(t * f.fy + f.phase * 1.7) * f.ay;
      if (!still) {
        // Gently drawn toward the pointer when it is near.
        let tx = 0;
        let ty = 0;
        if (pointer.inside) {
          const dx = pointer.x - x;
          const dy = pointer.y - y;
          const d = Math.hypot(dx, dy);
          if (d < 240) {
            const pull = (1 - d / 240) ** 2 * 0.6;
            tx = dx * pull;
            ty = dy * pull;
          }
        }
        const k = 1 - Math.exp(-dt * 3);
        f.ox += (tx - f.ox) * k;
        f.oy += (ty - f.oy) * k;
        x += f.ox;
        y += f.oy;
      }
      const glow = still ? 0.7 : 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(seconds * f.twinkle + f.phase));
      const r = f.size * scale * (1 + level * 0.8) * 2;
      ctx.globalAlpha = glow;
      ctx.drawImage(f.warm ? sprites.warm : sprites.cool, x - r / 2, y - r / 2, r, r);
    }
  }

  // ----- Frames -----

  function updateTrees(dt) {
    for (const tree of trees) {
      if (!tree.fading && time - tree.born > 20) tree.fading = true;
      if (tree.fading) tree.alpha -= dt / 2.5;
    }
    trees = trees.filter((tree) => {
      if (tree.alpha > 0) return true;
      tree.roots.forEach((r) => (r.dead = true));
      return false;
    });
  }

  function frame(dt, seconds) {
    if (!started || !visible || motion.reduced) return;
    time += dt;
    const level = player.level;
    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';

    for (const r of ambient) r.update(time);
    updateTrees(dt);
    for (const tree of trees) for (const r of tree.roots) r.update(time);

    // The roots breathe a little with the music.
    const breathe = 0.82 + level * 0.4;
    strokeRoots(ambient, breathe);
    drawNodes(ambient, level, 1);
    for (const tree of trees) {
      strokeRoots(tree.roots, clamp(tree.alpha, 0, 1) * breathe);
      drawNodes(tree.roots, level, clamp(tree.alpha, 0, 1));
    }
    drawPulses(dt, level);
    drawRipples(dt);
    drawFireflies(dt, seconds, level, false);
    ctx.globalAlpha = 1;
  }

  /** One finished frame, used when motion is reduced. */
  function renderStill() {
    if (!W) return;
    time = Math.max(time, 40);
    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';
    for (const r of ambient) r.update(time);
    for (const tree of trees) for (const r of tree.roots) r.update(time);
    strokeRoots(ambient, 0.85);
    drawNodes(ambient, 0, 1);
    for (const tree of trees) {
      strokeRoots(tree.roots, 0.85);
      drawNodes(tree.roots, 0, 1);
    }
    drawFireflies(0, 0, 0, true);
    ctx.globalAlpha = 1;
  }

  // ----- Planting a root -----

  function plant(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    if (x < 0 || y < 0 || x > W || y > H) return;
    const still = motion.reduced;
    const roots = [];
    if (H - y > 50) {
      growTree(
        Math.random,
        {
          x,
          y,
          angle: Math.PI / 2 + (Math.random() - 0.5) * 0.5,
          length: clamp(H - y, 90, 330) * 1.35,
          gen: 0,
          t0: still ? -1000 : time,
          speed: 230,
          bounds: { w: W, h: H },
        },
        roots,
      );
    }
    if (roots.length) {
      trees.push({ roots, born: time, alpha: 1, fading: false });
      // Keep at most six planted roots on screen; the oldest fades away first.
      const live = trees.filter((tree) => !tree.fading);
      if (live.length > 6) live[0].fading = true;
    }
    if (!still) ripples.push({ x, y, age: 0, dur: 2.8, size: 1.5 });
    player.chime();
    if (still) renderStill();
  }

  // ----- Wiring -----

  hero.addEventListener('click', (event) => {
    if (!started || event.target.closest('a, button, input, select, textarea, label, summary')) return;
    plant(event.clientX, event.clientY);
  });
  window.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerType === 'touch') return;
      const rect = canvas.getBoundingClientRect();
      pointer.x = event.clientX - rect.left;
      pointer.y = event.clientY - rect.top;
      pointer.inside = pointer.x >= 0 && pointer.y >= 0 && pointer.x <= W && pointer.y <= H;
    },
    { passive: true },
  );
  document.documentElement.addEventListener('pointerleave', () => (pointer.inside = false));

  new IntersectionObserver((entries) => (visible = entries[entries.length - 1].isIntersecting)).observe(hero);
  let resizeTimer = 0;
  new ResizeObserver(() => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(layout, 120);
  }).observe(hero);

  motion.onChange((reduced) => {
    if (!started) return;
    if (reduced) renderStill();
    else time = Math.max(time, 14); // roots are already grown; carry on live from there
  });

  layout();
  ticker.add(frame);

  return {
    /** Called when the visitor passes the gate: the roots start to grow. */
    begin() {
      started = true;
      time = 0;
      if (motion.reduced) renderStill();
    },
  };
}
