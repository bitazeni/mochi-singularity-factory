/**
 * IndustrialAudioEngine — Procedural Web Audio API synthesizer.
 *
 * Audio quality architecture:
 * - Master DynamicsCompressorNode prior to destination to prevent clipping on polyphonic hits.
 * - Strictly ramp-based gain & frequency envelopes (linear/exponential) to eliminate click/pop artifacts.
 * - Pre-generated Paul Kellet pink noise buffer reused across hydraulic, metallic, and squash layers.
 */

const EPSILON = 0.0001;

class IndustrialAudioEngine {
  constructor() {
    this._ctx = null;
    this._masterGain = null;
    this._compressor = null;
    this._pinkBuffer = null;
    this._enabled = true;
  }

  setEnabled(enabled) {
    this._enabled = Boolean(enabled);
    if (this._masterGain && this._ctx) {
      const now = this._ctx.currentTime;
      this._masterGain.gain.cancelScheduledValues(now);
      this._masterGain.gain.setValueAtTime(Math.max(EPSILON, this._masterGain.gain.value), now);
      this._masterGain.gain.linearRampToValueAtTime(this._enabled ? 0.85 : 0.0, now + 0.02);
    }
  }

  isEnabled() {
    return this._enabled;
  }

  /**
   * Lazily initialize & resume AudioContext on first user gesture.
   */
  unlock() {
    if (!this._ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;

      this._ctx = new AudioCtx();

      this._masterGain = this._ctx.createGain();
      this._masterGain.gain.setValueAtTime(this._enabled ? 0.85 : 0.0, this._ctx.currentTime);

      this._compressor = this._ctx.createDynamicsCompressor();
      this._compressor.threshold.setValueAtTime(-14, this._ctx.currentTime);
      this._compressor.knee.setValueAtTime(12, this._ctx.currentTime);
      this._compressor.ratio.setValueAtTime(6, this._ctx.currentTime);
      this._compressor.attack.setValueAtTime(0.003, this._ctx.currentTime);
      this._compressor.release.setValueAtTime(0.14, this._ctx.currentTime);

      this._masterGain.connect(this._compressor);
      this._compressor.connect(this._ctx.destination);

      this._pinkBuffer = this._createPinkNoiseBuffer(this._ctx, 2.0);
    }

    if (this._ctx.state === 'suspended') {
      this._ctx.resume().catch(() => {});
    }
    return this._ctx;
  }

  _ensureReady() {
    if (!this._enabled) return null;
    const ctx = this.unlock();
    if (!ctx) return null;
    return ctx;
  }

  /**
   * Pre-generate 2 seconds of smooth pink noise via Paul Kellet's filter.
   */
  _createPinkNoiseBuffer(ctx, durationSec) {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;

    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      const sample = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
      data[i] = Math.max(-1, Math.min(1, sample));
    }
    return buffer;
  }

  _createNoiseSource(ctx, offset = null) {
    const src = ctx.createBufferSource();
    src.buffer = this._pinkBuffer;
    src.loop = true;
    const startOffset = offset !== null ? offset : Math.random() * 1.2;
    return { src, startOffset };
  }

  /**
   * 1. UI決定音 (SFC-style industrial system confirmation chime)
   */
  playUiConfirm() {
    const ctx = this._ensureReady();
    if (!ctx) return;

    const now = ctx.currentTime;

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(3400, now);
    lpf.frequency.exponentialRampToValueAtTime(1900, now + 0.15);
    lpf.Q.setValueAtTime(1.4, now);
    lpf.connect(this._masterGain);

    // Primary crisp retro pulse/triangle pair with 2-note SFC confirmation step
    const notes = [
      { freq: 880, start: 0.0, dur: 0.055, gain: 0.22 },
      { freq: 1318.5, start: 0.048, dur: 0.11, gain: 0.24 },
    ];

    for (const n of notes) {
      const t0 = now + n.start;
      const tEnd = t0 + n.dur;

      const oscMain = ctx.createOscillator();
      const oscSub = ctx.createOscillator();
      const g = ctx.createGain();

      oscMain.type = 'square';
      oscSub.type = 'triangle';
      oscMain.frequency.setValueAtTime(n.freq, t0);
      oscSub.frequency.setValueAtTime(n.freq * 0.5, t0);

      g.gain.setValueAtTime(EPSILON, t0);
      g.gain.linearRampToValueAtTime(n.gain, t0 + 0.005);
      g.gain.exponentialRampToValueAtTime(EPSILON, tEnd);

      const mainMix = ctx.createGain();
      mainMix.gain.setValueAtTime(0.45, t0);
      const subMix = ctx.createGain();
      subMix.gain.setValueAtTime(0.75, t0);

      oscMain.connect(mainMix);
      oscSub.connect(subMix);
      mainMix.connect(g);
      subMix.connect(g);
      g.connect(lpf);

      oscMain.start(t0);
      oscSub.start(t0);
      oscMain.stop(tEnd + 0.015);
      oscSub.stop(tEnd + 0.015);
    }
  }

  /**
   * 2. 警告アラート音 (Detuned dual-oscillator industrial klaxon + LPF)
   * @param {number} pitchMultiplier Optional escalation multiplier
   */
  playWarningAlert(pitchMultiplier = 1.0) {
    const ctx = this._ensureReady();
    if (!ctx) return;

    const now = ctx.currentTime;
    const baseFreq = 698.46 * pitchMultiplier; // F5 industrial alert
    const dur = 0.14;

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(2400 * pitchMultiplier, now);
    lpf.frequency.exponentialRampToValueAtTime(1150 * pitchMultiplier, now + dur);
    lpf.Q.setValueAtTime(4.2, now);
    lpf.connect(this._masterGain);

    const g = ctx.createGain();
    g.gain.setValueAtTime(EPSILON, now);
    g.gain.linearRampToValueAtTime(0.24, now + 0.008);
    g.gain.linearRampToValueAtTime(0.19, now + dur * 0.65);
    g.gain.exponentialRampToValueAtTime(EPSILON, now + dur);
    g.connect(lpf);

    const oscA = ctx.createOscillator();
    const oscB = ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscB.type = 'sawtooth';

    // Subtle industrial detune for metallic beating texture
    oscA.frequency.setValueAtTime(baseFreq, now);
    oscA.detune.setValueAtTime(-11, now);
    oscB.frequency.setValueAtTime(baseFreq * 1.005, now);
    oscB.detune.setValueAtTime(13, now);

    oscA.connect(g);
    oscB.connect(g);

    oscA.start(now);
    oscB.start(now);
    oscA.stop(now + dur + 0.015);
    oscB.stop(now + dur + 0.015);
  }

  /**
   * 3. お餅の「むにっ／びよーん」変形音
   * Triangle wave pitch sweep + high-resonance BiquadFilterNode LPF.
   * @param {'squash'|'stretch'|'poke'} mode
   */
  playMochiDeform(mode = 'squash') {
    const ctx = this._ensureReady();
    if (!ctx) return;

    const now = ctx.currentTime;
    const isStretch = mode === 'stretch';
    const isPoke = mode === 'poke';
    const dur = isPoke ? 0.16 : 0.21;

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.Q.setValueAtTime(isStretch ? 10.5 : 9.0, now);

    if (isStretch) {
      // "びよーん" upward resonant elastic sweep
      lpf.frequency.setValueAtTime(360, now);
      lpf.frequency.exponentialRampToValueAtTime(1850, now + 0.09);
      lpf.frequency.exponentialRampToValueAtTime(920, now + dur);
    } else if (isPoke) {
      // "むにっ" short cute rubbery squish
      lpf.frequency.setValueAtTime(950, now);
      lpf.frequency.exponentialRampToValueAtTime(340, now + 0.06);
      lpf.frequency.exponentialRampToValueAtTime(760, now + dur);
    } else {
      // "ぺちゃんこ" wide bouncy squish & recoil
      lpf.frequency.setValueAtTime(1100, now);
      lpf.frequency.exponentialRampToValueAtTime(290, now + 0.07);
      lpf.frequency.exponentialRampToValueAtTime(860, now + dur);
    }
    lpf.connect(this._masterGain);

    const osc = ctx.createOscillator();
    osc.type = 'triangle';

    if (isStretch) {
      osc.frequency.setValueAtTime(185, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.085);
      osc.frequency.exponentialRampToValueAtTime(340, now + dur);
    } else if (isPoke) {
      osc.frequency.setValueAtTime(310, now);
      osc.frequency.exponentialRampToValueAtTime(155, now + 0.055);
      osc.frequency.exponentialRampToValueAtTime(265, now + dur);
    } else {
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(135, now + 0.065);
      osc.frequency.exponentialRampToValueAtTime(290, now + dur);
    }

    // Subtle soft sine body layer for chewy weight
    const subOsc = ctx.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(isStretch ? 120 : 145, now);
    subOsc.frequency.exponentialRampToValueAtTime(isStretch ? 240 : 88, now + dur * 0.8);

    const oscGain = ctx.createGain();
    oscGain.gain.setValueAtTime(EPSILON, now);
    oscGain.gain.linearRampToValueAtTime(0.42, now + 0.012);
    oscGain.gain.exponentialRampToValueAtTime(EPSILON, now + dur);

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(EPSILON, now);
    subGain.gain.linearRampToValueAtTime(0.22, now + 0.01);
    subGain.gain.exponentialRampToValueAtTime(EPSILON, now + dur * 0.85);

    osc.connect(oscGain);
    oscGain.connect(lpf);
    subOsc.connect(subGain);
    subGain.connect(this._masterGain);

    osc.start(now);
    subOsc.start(now);
    osc.stop(now + dur + 0.02);
    subOsc.stop(now + dur + 0.02);
  }

  /**
   * 4. 巨大油圧プレスの重厚な金属着弾音
   * Sub-bass sine pitch drop + bandpass-filtered pink noise + metallic clang layer.
   * @param {number} intensity 0.5 .. 1.3
   */
  playHydraulicPress(intensity = 1.0) {
    const ctx = this._ensureReady();
    if (!ctx) return;

    const now = ctx.currentTime;
    const gainScale = Math.max(0.5, Math.min(1.3, intensity));

    // Layer A: Sub-bass sine pitch drop (heavy hydraulic weight)
    const subOsc = ctx.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(142, now);
    subOsc.frequency.exponentialRampToValueAtTime(34, now + 0.19);

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(EPSILON, now);
    subGain.gain.linearRampToValueAtTime(0.68 * gainScale, now + 0.004);
    subGain.gain.exponentialRampToValueAtTime(EPSILON, now + 0.28);

    subOsc.connect(subGain);
    subGain.connect(this._masterGain);
    subOsc.start(now);
    subOsc.stop(now + 0.30);

    // Layer B: Bandpass-filtered pink noise (heavy steel crunch + pneumatic release)
    const { src: noiseSrc, startOffset } = this._createNoiseSource(ctx);
    const bpf = ctx.createBiquadFilter();
    bpf.type = 'bandpass';
    bpf.frequency.setValueAtTime(920, now);
    bpf.frequency.exponentialRampToValueAtTime(260, now + 0.22);
    bpf.Q.setValueAtTime(1.8, now);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(EPSILON, now);
    noiseGain.gain.linearRampToValueAtTime(0.75 * gainScale, now + 0.005);
    noiseGain.gain.exponentialRampToValueAtTime(0.14 * gainScale, now + 0.09);
    noiseGain.gain.exponentialRampToValueAtTime(EPSILON, now + 0.26);

    noiseSrc.connect(bpf);
    bpf.connect(noiseGain);
    noiseGain.connect(this._masterGain);
    noiseSrc.start(now, startOffset, 0.29);

    // Layer C: Brief metallic steel anvil ring (inharmonic pair)
    const ringFreqs = [412, 687];
    for (const freq of ringFreqs) {
      const mOsc = ctx.createOscillator();
      mOsc.type = 'triangle';
      mOsc.frequency.setValueAtTime(freq, now);
      mOsc.frequency.exponentialRampToValueAtTime(freq * 0.94, now + 0.14);

      const mGain = ctx.createGain();
      mGain.gain.setValueAtTime(EPSILON, now);
      mGain.gain.linearRampToValueAtTime(0.14 * gainScale, now + 0.003);
      mGain.gain.exponentialRampToValueAtTime(EPSILON, now + 0.15);

      mOsc.connect(mGain);
      mGain.connect(this._masterGain);
      mOsc.start(now);
      mOsc.stop(now + 0.17);
    }
  }

  /**
   * 5. 押し潰され失敗音 (Heavy press impact + viscous downward resonant squelch)
   */
  playSquashFail() {
    const ctx = this._ensureReady();
    if (!ctx) return;

    // Trigger heavy press slam base
    this.playHydraulicPress(1.15);

    const now = ctx.currentTime;
    const dur = 0.56;

    // Viscous downward resonant filter sweep (mochi flattened into noshimochi)
    const resFilter = ctx.createBiquadFilter();
    resFilter.type = 'lowpass';
    resFilter.Q.setValueAtTime(12.5, now);
    resFilter.frequency.setValueAtTime(1350, now + 0.02);
    resFilter.frequency.exponentialRampToValueAtTime(115, now + dur);
    resFilter.connect(this._masterGain);

    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.setValueAtTime(240, now + 0.02);
    osc1.frequency.exponentialRampToValueAtTime(58, now + dur);

    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(246, now + 0.02);
    osc2.frequency.exponentialRampToValueAtTime(55, now + dur);

    const squelchGain = ctx.createGain();
    squelchGain.gain.setValueAtTime(EPSILON, now);
    squelchGain.gain.linearRampToValueAtTime(0.32, now + 0.045);
    squelchGain.gain.linearRampToValueAtTime(0.24, now + 0.24);
    squelchGain.gain.exponentialRampToValueAtTime(EPSILON, now + dur);

    osc1.connect(squelchGain);
    osc2.connect(squelchGain);
    squelchGain.connect(resFilter);

    osc1.start(now + 0.015);
    osc2.start(now + 0.015);
    osc1.stop(now + dur + 0.02);
    osc2.stop(now + dur + 0.02);

    // Sticky filtered pink noise tail
    const { src: wetNoise, startOffset } = this._createNoiseSource(ctx);
    const wetBpf = ctx.createBiquadFilter();
    wetBpf.type = 'bandpass';
    wetBpf.Q.setValueAtTime(5.5, now);
    wetBpf.frequency.setValueAtTime(880, now + 0.03);
    wetBpf.frequency.exponentialRampToValueAtTime(170, now + 0.44);

    const wetGain = ctx.createGain();
    wetGain.gain.setValueAtTime(EPSILON, now + 0.02);
    wetGain.gain.linearRampToValueAtTime(0.26, now + 0.06);
    wetGain.gain.exponentialRampToValueAtTime(EPSILON, now + 0.46);

    wetNoise.connect(wetBpf);
    wetBpf.connect(wetGain);
    wetGain.connect(this._masterGain);
    wetNoise.start(now + 0.02, startOffset, 0.48);
  }

  /**
   * Subtle pneumatic brake hiss for feint stops & mechanical servo cues.
   */
  playPneumaticBrake() {
    const ctx = this._ensureReady();
    if (!ctx) return;

    const now = ctx.currentTime;
    const { src, startOffset } = this._createNoiseSource(ctx);

    const hpf = ctx.createBiquadFilter();
    hpf.type = 'bandpass';
    hpf.frequency.setValueAtTime(2200, now);
    hpf.frequency.exponentialRampToValueAtTime(1200, now + 0.11);
    hpf.Q.setValueAtTime(2.6, now);

    const g = ctx.createGain();
    g.gain.setValueAtTime(EPSILON, now);
    g.gain.linearRampToValueAtTime(0.22, now + 0.008);
    g.gain.exponentialRampToValueAtTime(EPSILON, now + 0.12);

    src.connect(hpf);
    hpf.connect(g);
    g.connect(this._masterGain);
    src.start(now, startOffset, 0.14);

    // Tiny metallic latch click
    const latch = ctx.createOscillator();
    latch.type = 'triangle';
    latch.frequency.setValueAtTime(520, now);
    latch.frequency.exponentialRampToValueAtTime(190, now + 0.04);

    const lg = ctx.createGain();
    lg.gain.setValueAtTime(EPSILON, now);
    lg.gain.linearRampToValueAtTime(0.18, now + 0.004);
    lg.gain.exponentialRampToValueAtTime(EPSILON, now + 0.045);

    latch.connect(lg);
    lg.connect(this._masterGain);
    latch.start(now);
    latch.stop(now + 0.055);
  }

  /**
   * 6. 遠心データ採取完了ビープ (Crisp rising monitor-green point harvest chime)
   */
  playCentrifugeTick(score = 1) {
    const ctx = this._ensureReady();
    if (!ctx) return;

    const now = ctx.currentTime;
    const step = Math.min(12, Math.max(0, score));
    const baseFreq = 587.33 * Math.pow(1.045, step); // Gentle escalating D5+ telemetry ping

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(3200, now);
    lpf.frequency.exponentialRampToValueAtTime(1600, now + 0.14);
    lpf.connect(this._masterGain);

    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc.type = 'triangle';
    osc2.type = 'square';

    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.25, now + 0.045);
    osc2.frequency.setValueAtTime(baseFreq * 2.0, now);

    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(EPSILON, now);
    g1.gain.linearRampToValueAtTime(0.26, now + 0.006);
    g1.gain.exponentialRampToValueAtTime(EPSILON, now + 0.14);

    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(EPSILON, now);
    g2.gain.linearRampToValueAtTime(0.08, now + 0.005);
    g2.gain.exponentialRampToValueAtTime(EPSILON, now + 0.08);

    osc.connect(g1);
    osc2.connect(g2);
    g1.connect(lpf);
    g2.connect(lpf);

    osc.start(now);
    osc2.start(now);
    osc.stop(now + 0.16);
    osc2.stop(now + 0.10);
  }

  /**
   * 7. 張力軋み音 (Taut rubbery mochi tension creak near breaking limit)
   */
  playTensionCreak(ratio = 0.85) {
    const ctx = this._ensureReady();
    if (!ctx) return;

    const now = ctx.currentTime;
    const clamped = Math.max(0, Math.min(1, ratio));
    const f0 = 260 + clamped * 340;

    const bpf = ctx.createBiquadFilter();
    bpf.type = 'bandpass';
    bpf.Q.setValueAtTime(8.5, now);
    bpf.frequency.setValueAtTime(f0 * 1.5, now);
    bpf.frequency.exponentialRampToValueAtTime(f0 * 2.3, now + 0.09);
    bpf.connect(this._masterGain);

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(f0 * 1.18, now + 0.09);

    const g = ctx.createGain();
    g.gain.setValueAtTime(EPSILON, now);
    g.gain.linearRampToValueAtTime(0.14, now + 0.01);
    g.gain.exponentialRampToValueAtTime(EPSILON, now + 0.095);

    osc.connect(g);
    g.connect(bpf);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  /**
   * 8. ちぎれ失敗音 (Elastic snap crack + twin sticky rebound plops)
   */
  playStretchSnapFail() {
    const ctx = this._ensureReady();
    if (!ctx) return;

    const now = ctx.currentTime;

    // Layer A: High-pitched snap whip transient (bandpass pink noise burst)
    const { src, startOffset } = this._createNoiseSource(ctx);
    const bpf = ctx.createBiquadFilter();
    bpf.type = 'bandpass';
    bpf.frequency.setValueAtTime(2800, now);
    bpf.frequency.exponentialRampToValueAtTime(620, now + 0.14);
    bpf.Q.setValueAtTime(2.2, now);

    const ng = ctx.createGain();
    ng.gain.setValueAtTime(EPSILON, now);
    ng.gain.linearRampToValueAtTime(0.72, now + 0.003);
    ng.gain.exponentialRampToValueAtTime(EPSILON, now + 0.16);

    src.connect(bpf);
    bpf.connect(ng);
    ng.connect(this._masterGain);
    src.start(now, startOffset, 0.18);

    // Layer B: Rapid upward elastic tear chirp -> sudden drop
    const snapOsc = ctx.createOscillator();
    snapOsc.type = 'triangle';
    snapOsc.frequency.setValueAtTime(340, now);
    snapOsc.frequency.exponentialRampToValueAtTime(1120, now + 0.032);
    snapOsc.frequency.exponentialRampToValueAtTime(110, now + 0.24);

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.Q.setValueAtTime(10.0, now);
    lpf.frequency.setValueAtTime(2400, now);
    lpf.frequency.exponentialRampToValueAtTime(220, now + 0.26);

    const sg = ctx.createGain();
    sg.gain.setValueAtTime(EPSILON, now);
    sg.gain.linearRampToValueAtTime(0.46, now + 0.006);
    sg.gain.exponentialRampToValueAtTime(EPSILON, now + 0.27);

    snapOsc.connect(sg);
    sg.connect(lpf);
    lpf.connect(this._masterGain);
    snapOsc.start(now);
    snapOsc.stop(now + 0.29);

    // Layer C: Two sticky half-mochi bounce plops
    for (const delay of [0.16, 0.27]) {
      const t0 = now + delay;
      const plop = ctx.createOscillator();
      plop.type = 'sine';
      plop.frequency.setValueAtTime(195, t0);
      plop.frequency.exponentialRampToValueAtTime(72, t0 + 0.11);

      const pg = ctx.createGain();
      pg.gain.setValueAtTime(EPSILON, t0);
      pg.gain.linearRampToValueAtTime(0.32, t0 + 0.006);
      pg.gain.exponentialRampToValueAtTime(EPSILON, t0 + 0.13);

      plop.connect(pg);
      pg.connect(this._masterGain);
      plop.start(t0);
      plop.stop(t0 + 0.15);
    }
  }

  /**
   * 9. 過収縮ロックアップ失敗音 (Mechanical core stall + low detuned buzz)
   */
  playOverClenchFail() {
    const ctx = this._ensureReady();
    if (!ctx) return;

    this.playHydraulicPress(0.75);
    const now = ctx.currentTime;
    const dur = 0.42;

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.Q.setValueAtTime(6.0, now);
    lpf.frequency.setValueAtTime(980, now);
    lpf.frequency.exponentialRampToValueAtTime(140, now + dur);
    lpf.connect(this._masterGain);

    const oscA = ctx.createOscillator();
    const oscB = ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscB.type = 'square';
    oscA.frequency.setValueAtTime(165, now);
    oscA.frequency.exponentialRampToValueAtTime(52, now + dur);
    oscB.frequency.setValueAtTime(171, now);
    oscB.frequency.exponentialRampToValueAtTime(49, now + dur);

    const g = ctx.createGain();
    g.gain.setValueAtTime(EPSILON, now);
    g.gain.linearRampToValueAtTime(0.30, now + 0.012);
    g.gain.exponentialRampToValueAtTime(EPSILON, now + dur);

    oscA.connect(g);
    oscB.connect(g);
    g.connect(lpf);
    oscA.start(now);
    oscB.start(now);
    oscA.stop(now + dur + 0.02);
    oscB.stop(now + dur + 0.02);
  }

  /**
   * 10. 熱風バーナー噴射音 (Bandpass pink noise thermal jet whoosh)
   */
  playFlameWhoosh() {
    const ctx = this._ensureReady();
    if (!ctx) return;

    const now = ctx.currentTime;
    const dur = 0.24;
    const { src, startOffset } = this._createNoiseSource(ctx);

    const bpf = ctx.createBiquadFilter();
    bpf.type = 'bandpass';
    bpf.Q.setValueAtTime(1.6, now);
    bpf.frequency.setValueAtTime(360, now);
    bpf.frequency.exponentialRampToValueAtTime(980, now + 0.08);
    bpf.frequency.exponentialRampToValueAtTime(280, now + dur);

    const g = ctx.createGain();
    g.gain.setValueAtTime(EPSILON, now);
    g.gain.linearRampToValueAtTime(0.32, now + 0.03);
    g.gain.exponentialRampToValueAtTime(EPSILON, now + dur);

    src.connect(bpf);
    bpf.connect(g);
    g.connect(this._masterGain);
    src.start(now, startOffset, dur + 0.02);
  }

  /**
   * 11. 焼印レーザー照射ロックオン音 (High-tech rising targeting sweep)
   */
  playLaserCharge() {
    const ctx = this._ensureReady();
    if (!ctx) return;

    const now = ctx.currentTime;
    const dur = 0.16;

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(3200, now);
    lpf.connect(this._masterGain);

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(1480, now + dur);

    const g = ctx.createGain();
    g.gain.setValueAtTime(EPSILON, now);
    g.gain.linearRampToValueAtTime(0.18, now + 0.015);
    g.gain.exponentialRampToValueAtTime(EPSILON, now + dur);

    osc.connect(g);
    g.connect(lpf);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  /**
   * 12. 焼印レーザー発射音 (Crisp plasma beam zap + high-pass sizzle)
   */
  playLaserFire() {
    const ctx = this._ensureReady();
    if (!ctx) return;

    const now = ctx.currentTime;
    const dur = 0.18;

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1640, now);
    osc.frequency.exponentialRampToValueAtTime(260, now + dur);

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.Q.setValueAtTime(4.0, now);
    lpf.frequency.setValueAtTime(3600, now);
    lpf.frequency.exponentialRampToValueAtTime(640, now + dur);

    const g = ctx.createGain();
    g.gain.setValueAtTime(EPSILON, now);
    g.gain.linearRampToValueAtTime(0.24, now + 0.005);
    g.gain.exponentialRampToValueAtTime(EPSILON, now + dur);

    osc.connect(g);
    g.connect(lpf);
    lpf.connect(this._masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.02);

    // Sizzle layer
    const { src, startOffset } = this._createNoiseSource(ctx);
    const hpf = ctx.createBiquadFilter();
    hpf.type = 'highpass';
    hpf.frequency.setValueAtTime(2400, now);

    const ng = ctx.createGain();
    ng.gain.setValueAtTime(EPSILON, now);
    ng.gain.linearRampToValueAtTime(0.20, now + 0.006);
    ng.gain.exponentialRampToValueAtTime(EPSILON, now + 0.14);

    src.connect(hpf);
    hpf.connect(ng);
    ng.connect(this._masterGain);
    src.start(now, startOffset, 0.16);
  }

  /**
   * 13. 焼印・焦げ失敗音 (Branding iron sizzle hiss + scorch thud + descending alert)
   */
  playLaserBrandFail() {
    const ctx = this._ensureReady();
    if (!ctx) return;

    const now = ctx.currentTime;

    // Layer A: Searing sizzle hiss (high-Q bandpass + highpass pink noise)
    const { src, startOffset } = this._createNoiseSource(ctx);
    const bpf = ctx.createBiquadFilter();
    bpf.type = 'bandpass';
    bpf.Q.setValueAtTime(1.4, now);
    bpf.frequency.setValueAtTime(3800, now);
    bpf.frequency.exponentialRampToValueAtTime(1500, now + 0.52);

    const ng = ctx.createGain();
    ng.gain.setValueAtTime(EPSILON, now);
    ng.gain.linearRampToValueAtTime(0.68, now + 0.008);
    ng.gain.linearRampToValueAtTime(0.36, now + 0.22);
    ng.gain.exponentialRampToValueAtTime(EPSILON, now + 0.56);

    src.connect(bpf);
    bpf.connect(ng);
    ng.connect(this._masterGain);
    src.start(now, startOffset, 0.58);

    // Layer B: Heavy scorch impact thump
    const thump = ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(160, now);
    thump.frequency.exponentialRampToValueAtTime(42, now + 0.20);

    const tg = ctx.createGain();
    tg.gain.setValueAtTime(EPSILON, now);
    tg.gain.linearRampToValueAtTime(0.55, now + 0.005);
    tg.gain.exponentialRampToValueAtTime(EPSILON, now + 0.22);

    thump.connect(tg);
    tg.connect(this._masterGain);
    thump.start(now);
    thump.stop(now + 0.24);

    // Layer C: Deadpan industrial rejection buzz
    const buzz = ctx.createOscillator();
    buzz.type = 'sawtooth';
    buzz.frequency.setValueAtTime(290, now + 0.04);
    buzz.frequency.exponentialRampToValueAtTime(84, now + 0.44);

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.Q.setValueAtTime(5.0, now);
    lpf.frequency.setValueAtTime(1200, now + 0.04);
    lpf.frequency.exponentialRampToValueAtTime(220, now + 0.44);

    const bg = ctx.createGain();
    bg.gain.setValueAtTime(EPSILON, now + 0.04);
    bg.gain.linearRampToValueAtTime(0.24, now + 0.06);
    bg.gain.exponentialRampToValueAtTime(EPSILON, now + 0.46);

    buzz.connect(bg);
    bg.connect(lpf);
    lpf.connect(this._masterGain);
    buzz.start(now + 0.04);
    buzz.stop(now + 0.48);
  }
}

export const audioEngine = new IndustrialAudioEngine();
