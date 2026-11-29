/**
 * Generative spa music for Akar.
 *
 * Everything is synthesised live with the Web Audio API, so there is no audio file to download
 * and the piece never repeats exactly. A slow chord loop (Cmaj9, Am9, Fmaj9, G6/9) carries a warm
 * pad, a soft bass, kalimba-style plucks, a singing bowl, water drips and a gentle ocean swell,
 * all washed through a long reverb.
 *
 * Two classes:
 *   SpaMusic   builds the sound on any BaseAudioContext, so it can also render offline for tests.
 *   SpaPlayer  owns the live AudioContext: start, pause, volume, fades and level meters.
 */

const mtof = (midi) => 440 * 2 ** ((midi - 69) / 12); // MIDI note number to frequency in Hz
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, t) => a + (b - a) * t;

const BEAT = 1; // seconds per beat. 60 BPM keeps the pulse slow and calming
const CHORD_SECONDS = 12; // each chord lasts twelve beats
const LOOKAHEAD = 2.5; // schedule this far ahead so a busy main thread never causes a gap

/**
 * The chord loop. The upper pad voices only ever move by a step between chords, which keeps the
 * harmony smooth. Notes are MIDI numbers (60 is middle C).
 *   bass   low note under the chord
 *   pad    four sustained voices
 *   pluck  notes the kalimba may play (all belong to the chord)
 *   bowl   singing bowl pitch
 */
const CHORDS = [
  { name: 'Cmaj9', bass: 48, pad: [55, 59, 62, 64], pluck: [67, 71, 72, 74, 76, 79, 83, 84, 86], bowl: 60 },
  { name: 'Am9', bass: 45, pad: [55, 59, 60, 64], pluck: [67, 69, 72, 76, 79, 81, 83, 84], bowl: 57 },
  { name: 'Fmaj9', bass: 41, pad: [55, 57, 60, 64], pluck: [65, 69, 72, 74, 76, 77, 79, 81, 84], bowl: 53 },
  { name: 'G6/9', bass: 43, pad: [57, 59, 62, 64], pluck: [67, 69, 71, 74, 76, 79, 81, 83, 86], bowl: 55 },
];

/** Small seeded random generator (mulberry32), so tests can render the same piece twice. */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Reverb tail: decaying noise that gets darker as it fades, like a large soft room. */
function makeImpulse(ctx, rand, seconds = 4) {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * seconds);
  const buffer = ctx.createBuffer(2, length, rate);
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    let smooth = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const fade = (1 - t) ** 3; // the volume falls away
      const brightness = 0.5 - 0.46 * t; // a heavier and heavier low-pass darkens the tail
      smooth += (rand() * 2 - 1 - smooth) * brightness;
      data[i] = smooth * fade;
    }
  }
  return buffer;
}

/** A few seconds of soft pink noise with a crossfaded seam, so the ocean loop never clicks. */
function makeNoise(ctx, rand, seconds = 9) {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * seconds);
  const seam = Math.floor(rate * 1.5);
  const buffer = ctx.createBuffer(2, length, rate);
  for (let channel = 0; channel < 2; channel++) {
    const raw = new Float32Array(length + seam);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < raw.length; i++) {
      const white = rand() * 2 - 1;
      // Paul Kellet's economy pink-noise filter
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      raw[i] = (b0 + b1 + b2 + white * 0.1848) * 0.11;
    }
    const data = buffer.getChannelData(channel);
    data.set(raw.subarray(0, length));
    // Equal-power crossfade of the extra tail into the start makes the loop point seamless.
    for (let i = 0; i < seam; i++) {
      const t = i / seam;
      data[i] = raw[i] * Math.sin((t * Math.PI) / 2) + raw[length + i] * Math.cos((t * Math.PI) / 2);
    }
  }
  return buffer;
}

export class SpaMusic {
  /**
   * @param {BaseAudioContext} ctx  a live or offline audio context
   * @param {object} [options]
   * @param {AudioNode} [options.destination]  where the music is sent (defaults to the speakers)
   * @param {number} [options.seed]  random seed, fixed in tests and random in the browser
   */
  constructor(ctx, { destination = ctx.destination, seed = Math.floor(Math.random() * 2 ** 32) } = {}) {
    this.ctx = ctx;
    this.rand = seeded(seed);
    this.mood = 0.5;
    this.started = false;
    this.persistent = []; // long-running sources, stopped in dispose()
    this.buildGraph(destination);
  }

  /** A mixing bus: one input that feeds the dry mix, the reverb and the echo at chosen levels. */
  bus({ dry = 1, reverb = 0, echo = 0 }) {
    const input = this.ctx.createGain();
    const send = (target, amount) => {
      if (amount <= 0) return;
      const gain = this.ctx.createGain();
      gain.gain.value = amount;
      input.connect(gain);
      gain.connect(target);
    };
    send(this.mix, dry);
    send(this.reverbIn, reverb);
    send(this.echoIn, echo);
    return input;
  }

  /** An oscillator that starts at `start`, plays for `seconds` and cleans itself up. */
  tone(destination, type, frequency, start, seconds, detune = 0) {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = frequency;
    osc.detune.value = detune;
    osc.connect(destination);
    osc.start(start);
    osc.stop(start + seconds);
    return osc;
  }

  buildGraph(destination) {
    const { ctx } = this;

    // Output chain: everything -> gentle compressor -> output (the player adds fades after this).
    // The compressor "glues" the layers together and catches the sharp start of plucks that land on top of each other.
    this.mix = ctx.createGain();
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -28;
    compressor.knee.value = 20;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.02;
    compressor.release.value = 0.45;
    // Level trim: lands the piece near -17 dBFS RMS with peaks under 0.85. The player's master fader sits after this.
    this.out = ctx.createGain();
    this.out.gain.value = 1;
    this.mix.connect(compressor);
    compressor.connect(this.out);
    this.out.connect(destination);

    // Reverb: a generated impulse response, so there is no file to load.
    this.reverbIn = ctx.createGain();
    const preDelay = ctx.createDelay(0.1);
    preDelay.delayTime.value = 0.03;
    const reverb = ctx.createConvolver();
    reverb.buffer = makeImpulse(ctx, this.rand);
    const reverbOut = ctx.createGain();
    reverbOut.gain.value = 0.9;
    this.reverbIn.connect(preDelay);
    preDelay.connect(reverb);
    reverb.connect(reverbOut);
    reverbOut.connect(this.mix);

    // Echo: three quarters of a beat, with a dark feedback loop so the repeats melt away.
    this.echoIn = ctx.createGain();
    const echo = ctx.createDelay(2);
    echo.delayTime.value = BEAT * 0.75;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.36;
    const echoTone = ctx.createBiquadFilter();
    echoTone.type = 'lowpass';
    echoTone.frequency.value = 2200;
    this.echoIn.connect(echo);
    echo.connect(echoTone);
    echoTone.connect(feedback);
    feedback.connect(echo);
    echoTone.connect(this.mix);
    echoTone.connect(this.reverbIn);

    // Pad: soft voices pass through one low-pass filter that slowly breathes.
    this.padFilter = ctx.createBiquadFilter();
    this.padFilter.type = 'lowpass';
    this.padFilter.Q.value = 0.4;
    this.padFilter.frequency.value = 1500;
    this.padBus = this.bus({ dry: 0.8, reverb: 0.55 });
    this.padFilter.connect(this.padBus);
    const breath = ctx.createOscillator();
    breath.frequency.value = 0.05;
    const breathDepth = ctx.createGain();
    breathDepth.gain.value = 380;
    breath.connect(breathDepth);
    breathDepth.connect(this.padFilter.frequency);
    breath.start();
    this.persistent.push(breath);

    // One bus per instrument, each with its own amount of reverb and echo.
    this.bassBus = this.bus({ dry: 0.9, reverb: 0.15 });
    this.pluckBus = this.bus({ dry: 0.85, reverb: 0.6, echo: 0.4 });
    this.bowlBus = this.bus({ dry: 0.6, reverb: 0.7 });
    this.dripBus = this.bus({ dry: 0.4, reverb: 0.9, echo: 0.5 });
    this.oceanBus = this.bus({ dry: 1, reverb: 0.25 });
  }

  /** Mood from 0 (dark, sparse) to 1 (bright, a little busier). The page drives it from the scroll. */
  setMood(mood) {
    this.mood = clamp(mood, 0, 1);
    this.padFilter.frequency.setTargetAtTime(lerp(900, 2400, this.mood), this.ctx.currentTime, 2);
  }

  /** The chord that is playing at time `t`. */
  chordAt(t) {
    if (!this.started) return CHORDS[0];
    const index = Math.max(0, Math.floor((t - this.t0) / CHORD_SECONDS));
    return CHORDS[index % CHORDS.length];
  }

  /**
   * Schedule every musical event that starts before `until` (seconds on the context clock).
   * Call it again and again from a timer; it only schedules what has not been scheduled yet.
   */
  schedule(until) {
    if (!this.started) {
      this.started = true;
      this.t0 = this.ctx.currentTime + 0.2;
      this.nextChord = this.t0;
      this.nextStep = this.t0 + 3; // let the first chord bloom before any melody
      this.nextDrip = this.t0 + 7 + this.rand() * 5;
      this.cursor = 4; // melodic cursor, an index into the chord's pluck notes
      this.startOcean(this.t0);
    }
    while (this.nextChord < until) {
      this.playChord(this.nextChord, Math.round((this.nextChord - this.t0) / CHORD_SECONDS));
      this.nextChord += CHORD_SECONDS;
    }
    while (this.nextStep < until) {
      this.playStep(this.nextStep);
      this.nextStep += BEAT / 2;
    }
    while (this.nextDrip < until) {
      this.drip(this.nextDrip);
      this.nextDrip += 7 + this.rand() * 12;
    }
  }

  /** One chord: pad, bass, a harp-like roll up the chord and, every other chord, a singing bowl. */
  playChord(t, index) {
    const chord = CHORDS[index % CHORDS.length];
    const hold = CHORD_SECONDS + 0.5;
    chord.pad.forEach((midi, i) => this.padNote(t, midi, hold, lerp(-0.55, 0.55, i / 3)));
    this.bassNote(t, chord.bass, hold);
    chord.pad.forEach((midi, i) => this.pluck(t + 0.25 + i * 0.18, midi + 12, 0.16 - i * 0.014, lerp(-0.6, 0.6, i / 3)));
    if (index % 2 === 0) this.bowl(t + 0.4, chord.bowl, 0.15);
  }

  /** A sustained pad voice: two slightly detuned triangles and a quiet octave sine, swelling in and out. */
  padNote(t, midi, hold, pan) {
    const { ctx } = this;
    const f = mtof(midi);
    const env = ctx.createGain();
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    env.connect(panner);
    panner.connect(this.padFilter);
    env.gain.setValueAtTime(0, t);
    env.gain.setTargetAtTime(0.036, t, 1.2); // swell in
    env.gain.setTargetAtTime(0, t + hold, 1.6); // long fade out, overlapping the next chord
    const stop = hold + 8;
    this.tone(env, 'triangle', f, t, stop, -6);
    this.tone(env, 'triangle', f, t, stop, 6);
    const shimmer = ctx.createGain();
    shimmer.gain.value = 0.3;
    shimmer.connect(env);
    this.tone(shimmer, 'sine', f * 2, t, stop);
  }

  /**
   * The note under the chord. Laptop and phone speakers cannot play the deepest fundamental, so a
   * quieter second and third harmonic are stacked on top. The ear fills in the missing bass note
   * from them ("the missing fundamental"), so the bass is felt on small speakers too.
   */
  bassNote(t, midi, hold) {
    const { ctx } = this;
    const f = mtof(midi);
    const env = ctx.createGain();
    const soften = ctx.createBiquadFilter();
    soften.type = 'lowpass';
    soften.frequency.value = 700;
    env.connect(soften);
    soften.connect(this.bassBus);
    env.gain.setValueAtTime(0, t);
    env.gain.setTargetAtTime(0.045, t, 1); // soft swell in
    env.gain.setTargetAtTime(0, t + hold, 1.3);
    const stop = hold + 7;
    // [harmonic, level] pairs: the root, its octave and its twelfth
    [[1, 1], [2, 0.55], [3, 0.2]].forEach(([harmonic, level]) => {
      const part = ctx.createGain();
      part.gain.value = level;
      part.connect(env);
      this.tone(part, 'sine', f * harmonic, t, stop);
    });
  }

  /** A kalimba or music-box note: a pure tone with a very short, quiet "tink" on top. */
  pluck(t, midi, velocity = 0.17, pan = 0) {
    const { ctx } = this;
    const f = mtof(midi);
    const env = ctx.createGain();
    const panner = ctx.createStereoPanner();
    panner.pan.value = clamp(pan, -1, 1);
    env.connect(panner);
    panner.connect(this.pluckBus);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(velocity, t + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 3.4);
    this.tone(env, 'sine', f, t, 3.5);

    const octave = ctx.createGain();
    octave.gain.value = 0.25;
    octave.connect(env);
    this.tone(octave, 'sine', f * 2, t, 3.5);

    const tink = ctx.createGain();
    tink.gain.setValueAtTime(0.2, t);
    tink.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    tink.connect(env);
    this.tone(tink, 'sine', f * 6.27, t, 0.15);
  }

  /** A singing bowl. Its partials are not whole multiples, which gives that bell-like shimmer. */
  bowl(t, midi, velocity = 0.15) {
    const { ctx } = this;
    const f = mtof(midi);
    const panner = ctx.createStereoPanner();
    panner.pan.value = (this.rand() - 0.5) * 0.6;
    panner.connect(this.bowlBus);
    // [frequency ratio, level]. The detuned twin of the fundamental creates a slow beating pulse.
    [[1, 1], [1.004, 0.6], [2.71, 0.35], [5.19, 0.12]].forEach(([ratio, level]) => {
      const decay = 13 / ratio ** 0.8; // higher partials fade sooner, as in a real bowl
      const env = ctx.createGain();
      env.connect(panner);
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(velocity * level, t + 0.015);
      env.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      this.tone(env, 'sine', f * ratio, t, decay + 0.2);
    });
  }

  /** One step of the melody grid (an eighth note). Most steps are silent, which leaves room to breathe. */
  playStep(t) {
    const chord = this.chordAt(t);
    const intoChord = (t - this.t0) % CHORD_SECONDS;
    if (intoChord < 2.5 || intoChord > CHORD_SECONDS - 0.5) return; // keep the harp roll and the change clear
    if (this.rand() > lerp(0.13, 0.34, this.mood)) return;

    // Melodic random walk: mostly small steps up or down through the chord's notes, sometimes a leap.
    const pool = chord.pluck;
    const leap = this.rand() < 0.2;
    this.cursor = clamp(this.cursor + (leap ? Math.round((this.rand() - 0.5) * 6) : this.rand() < 0.5 ? -1 : 1), 0, pool.length - 1);
    const velocity = 0.14 + this.rand() * 0.09;
    const pan = (this.rand() - 0.5) * 1.3;
    this.pluck(t, pool[this.cursor], velocity, pan);
    if (this.rand() < 0.14) this.pluck(t + BEAT * 0.5, pool[this.cursor], velocity * 0.5, pan); // a soft repeat
  }

  /** A single water drop: a tiny rising sine blip, drenched in reverb. */
  drip(t) {
    const { ctx } = this;
    const pool = this.chordAt(t).pluck;
    const f = mtof(pool[Math.floor(this.rand() * pool.length)] + 12);
    const env = ctx.createGain();
    const panner = ctx.createStereoPanner();
    panner.pan.value = (this.rand() - 0.5) * 1.6;
    env.connect(panner);
    panner.connect(this.dripBus);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(0.2, t + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    const osc = this.tone(env, 'sine', f, t, 0.45);
    osc.frequency.setValueAtTime(f * 0.72, t);
    osc.frequency.exponentialRampToValueAtTime(f, t + 0.07);
  }

  /** Quiet ocean: looped pink noise whose volume and brightness rise and fall like slow waves. */
  startOcean(t) {
    const { ctx } = this;
    const source = ctx.createBufferSource();
    source.buffer = makeNoise(ctx, this.rand);
    source.loop = true;
    // Remove the rumble below 150 Hz, which small speakers cannot play and which only muddies the mix.
    const rumble = ctx.createBiquadFilter();
    rumble.type = 'highpass';
    rumble.frequency.value = 150;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 800;
    const swell = ctx.createGain();
    swell.gain.value = 0.1;
    const tide = ctx.createOscillator();
    tide.frequency.value = 1 / 14; // one wave roughly every fourteen seconds
    const swellDepth = ctx.createGain();
    swellDepth.gain.value = 0.07;
    const toneDepth = ctx.createGain();
    toneDepth.gain.value = 420; // each wave is brighter at its crest, like foam
    tide.connect(swellDepth);
    swellDepth.connect(swell.gain);
    tide.connect(toneDepth);
    toneDepth.connect(tone.frequency);
    source.connect(rumble);
    rumble.connect(tone);
    tone.connect(swell);
    swell.connect(this.oceanBus);
    source.start(t);
    tide.start(t);
    this.persistent.push(source, tide);
  }

  /** A single soft note in the current chord, used for tap feedback. */
  chime(t) {
    const pool = this.chordAt(t).pluck;
    this.pluck(t, pool[Math.floor(this.rand() * pool.length)], 0.2, (this.rand() - 0.5) * 1.2);
  }

  /** Stop the long-running sources and detach from the destination. */
  dispose() {
    this.persistent.forEach((node) => {
      try {
        node.stop();
      } catch {
        // already stopped
      }
    });
    this.out.disconnect();
  }
}

/**
 * Where each band usually sits on the analyser's 0 to 1 scale (bass, low mids, high mids, treble),
 * found by measuring the finished music. The calm pads barely move within these windows, so the
 * player stretches each one to the full 0 to 1 range, which makes the visuals follow the music visibly.
 */
const BAND_WINDOWS = [
  [0.78, 0.94],
  [0.8, 0.96],
  [0.45, 0.8],
  [0, 0.38],
];

/**
 * The live player. It must be started from a user gesture (a click or key press), because browsers
 * block audio that starts on its own. It also pauses itself when the tab is hidden.
 */
export class SpaPlayer {
  constructor() {
    this.ctx = null;
    this.music = null;
    this.playing = false;
    this.volume = 0.8;
    this.mood = 0.5;
    this.level = 0; // smoothed loudness, 0 to 1
    this.bands = [0, 0, 0, 0]; // bass, low mids, high mids, treble, each 0 to 1
    this.listeners = new Set();
    this.resumeWhenVisible = false;
    document.addEventListener('visibilitychange', () => this.onVisibility());
  }

  /** Subscribe to play/pause changes. The callback receives true while music is playing. */
  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit() {
    this.listeners.forEach((fn) => fn(this.playing));
  }

  /** Volume slider values (0 to 1) feel natural when squared. The 0.9 cap keeps the loudest setting free of clipping. */
  gainFor(volume) {
    return 0.9 * volume * volume;
  }

  /** Start or resume the music. Call from a click or key handler. */
  async start() {
    if (this.playing) return;
    const first = !this.ctx;
    if (first) {
      this.ctx = new AudioContext({ latencyHint: 'playback' });
      this.master = this.ctx.createGain();
      this.master.gain.value = 0;
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 512;
      this.analyser.smoothingTimeConstant = 0.8;
      // The music plays into a bus. The analyser listens to the bus before the volume control,
      // so the visuals keep moving at the same size however quietly the visitor listens.
      this.bus = this.ctx.createGain();
      this.bus.connect(this.analyser);
      this.bus.connect(this.master);
      this.master.connect(this.ctx.destination);
      this.music = new SpaMusic(this.ctx, { destination: this.bus });
      this.music.setMood(this.mood);
      this.wave = new Uint8Array(this.analyser.fftSize);
      this.spectrum = new Uint8Array(this.analyser.frequencyBinCount);
    }
    this.playing = true;
    this.emit();
    await this.ctx.resume();
    this.music.schedule(this.ctx.currentTime + LOOKAHEAD);
    clearInterval(this.timer);
    this.timer = setInterval(() => this.music.schedule(this.ctx.currentTime + LOOKAHEAD), 400);
    this.fadeTo(this.gainFor(this.volume), first ? 4 : 1.5);
  }

  /** Fade out, then suspend the audio engine so it costs no battery while paused. */
  pause() {
    if (!this.playing) return;
    this.playing = false;
    this.emit();
    this.fadeTo(0, 1.2);
    clearTimeout(this.suspendTimer);
    this.suspendTimer = setTimeout(() => {
      if (!this.playing) {
        clearInterval(this.timer);
        this.ctx.suspend();
      }
    }, 1400);
  }

  toggle() {
    return this.playing ? this.pause() : this.start();
  }

  fadeTo(gain, seconds) {
    this.master.gain.setTargetAtTime(gain, this.ctx.currentTime, seconds / 3);
  }

  setVolume(volume) {
    this.volume = clamp(volume, 0, 1);
    if (this.playing) this.fadeTo(this.gainFor(this.volume), 0.25);
  }

  setMood(mood) {
    this.mood = mood;
    if (this.music) this.music.setMood(mood);
  }

  /** A gentle chime, used when the visitor plants a root. */
  chime() {
    if (this.playing) this.music.chime(this.ctx.currentTime + 0.02);
  }

  /** Quietly pause while the tab is hidden and come back when it returns. */
  onVisibility() {
    if (document.hidden && this.playing) {
      this.resumeWhenVisible = true;
      this.pause();
    } else if (!document.hidden && this.resumeWhenVisible) {
      this.resumeWhenVisible = false;
      this.start();
    }
  }

  /** Read the analyser. Call once per animation frame; the results are in `level` and `bands`. */
  measure() {
    if (!this.playing || !this.analyser) {
      this.level *= 0.9;
      this.bands = this.bands.map((b) => b * 0.9);
      return;
    }
    this.analyser.getByteTimeDomainData(this.wave);
    let sum = 0;
    for (let i = 0; i < this.wave.length; i++) {
      const v = (this.wave[i] - 128) / 128;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / this.wave.length);
    // The typical rms of the finished music is about 0.11, so this maps it to a mid-range level that swells up and down.
    this.level += (clamp((rms * 7 - 0.5) / 0.6, 0, 1) - this.level) * 0.2;

    this.analyser.getByteFrequencyData(this.spectrum);
    const edges = [0, 2, 7, 21, 60]; // bin ranges for the four bands
    this.bands = this.bands.map((old, band) => {
      let total = 0;
      for (let i = edges[band]; i < edges[band + 1]; i++) total += this.spectrum[i];
      const raw = total / (edges[band + 1] - edges[band]) / 255;
      const [low, high] = BAND_WINDOWS[band];
      const value = clamp((raw - low) / (high - low), 0, 1);
      return old + (value - old) * 0.25;
    });
  }
}
