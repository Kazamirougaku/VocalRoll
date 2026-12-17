import type { GuideInstrumentId } from '../types/state';

/**
 * Pure Web Audio multi-instrument guide tone synthesizer (CHG-003).
 * Supports 8 distinct synthesized instruments adhering strictly to the active temperament frequency:
 * - clarinet (default)
 * - flute
 * - dizi (Chinese bamboo flute with dimo resonance)
 * - piano
 * - marimba (auto-switches to continuous single-note roll when duration > 0.55s)
 * - musicBox
 * - violin (bowed string)
 * - bass (pizzicato cello/double-bass)
 */

interface SynthCache {
  noiseBuffer: AudioBuffer;
  clarinetWave: PeriodicWave;
  fluteWave: PeriodicWave;
  diziWave: PeriodicWave;
  pianoWave: PeriodicWave;
}

const cacheByCtx = new WeakMap<AudioContext, SynthCache>();

function buildWaveFromHarmonics(ctx: AudioContext, amps: number[]): PeriodicWave {
  const real = new Float32Array(amps.length + 1);
  const imag = new Float32Array(amps.length + 1);
  for (let i = 0; i < amps.length; i++) {
    imag[i + 1] = amps[i];
  }
  return ctx.createPeriodicWave(real, imag, { disableNormalization: false });
}

function getCache(ctx: AudioContext): SynthCache {
  const existing = cacheByCtx.get(ctx);
  if (existing) return existing;

  // 1-second reusable white noise buffer for breath / mallet / bow / pluck transients
  const noiseLen = Math.max(8192, ctx.sampleRate);
  const noiseBuffer = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < noiseLen; i++) {
    data[i] = Math.random() * 2 - 1;
  }

  const cache: SynthCache = {
    noiseBuffer,
    // Clarinet: odd-harmonic rich closed-pipe spectrum
    clarinetWave: buildWaveFromHarmonics(ctx, [1.0, 0.08, 0.55, 0.05, 0.28, 0.03, 0.13, 0.02, 0.06]),
    // Flute: pure warm fundamental with soft 2nd/3rd harmonics
    fluteWave: buildWaveFromHarmonics(ctx, [1.0, 0.34, 0.11, 0.035, 0.012]),
    // Chinese Dizi: bright reedy bamboo membrane harmonic profile
    diziWave: buildWaveFromHarmonics(ctx, [1.0, 0.52, 0.38, 0.25, 0.18, 0.12, 0.07, 0.04]),
    // Piano: rich harmonic string spectrum
    pianoWave: buildWaveFromHarmonics(ctx, [1.0, 0.62, 0.38, 0.26, 0.18, 0.12, 0.08, 0.05, 0.03]),
  };

  cacheByCtx.set(ctx, cache);
  return cache;
}

function trackNode(node: AudioScheduledSourceNode, activeList: AudioScheduledSourceNode[]): void {
  activeList.push(node);
  node.onended = () => {
    const idx = activeList.indexOf(node);
    if (idx >= 0) activeList.splice(idx, 1);
  };
}

function scheduleNoiseBurst(
  ctx: AudioContext,
  dest: AudioNode,
  cache: SynthCache,
  t0: number,
  durSec: number,
  filterType: BiquadFilterType,
  filterFreq: number,
  filterQ: number,
  peakGain: number,
  activeList: AudioScheduledSourceNode[]
): void {
  const src = ctx.createBufferSource();
  src.buffer = cache.noiseBuffer;
  src.loop = true;

  const filt = ctx.createBiquadFilter();
  filt.type = filterType;
  filt.frequency.setValueAtTime(Math.min(ctx.sampleRate * 0.45, Math.max(80, filterFreq)), t0);
  filt.Q.setValueAtTime(filterQ, t0);

  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(peakGain, t0 + Math.min(0.006, durSec * 0.3));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + durSec);

  src.connect(filt);
  filt.connect(g);
  g.connect(dest);

  src.start(t0);
  src.stop(t0 + durSec + 0.01);
  trackNode(src, activeList);
}

function attachDelayedVibrato(
  ctx: AudioContext,
  targetFreqParam: AudioParam,
  baseFreqHz: number,
  t0: number,
  durSec: number,
  delaySec: number,
  rateHz: number,
  depthRatio: number,
  activeList: AudioScheduledSourceNode[]
): void {
  if (durSec <= delaySec + 0.08) return;
  const lfo = ctx.createOscillator();
  const lfoGain = ctx.createGain();
  lfo.type = 'sine';
  lfo.frequency.setValueAtTime(rateHz, t0);

  const depthHz = baseFreqHz * depthRatio;
  lfoGain.gain.setValueAtTime(0, t0);
  lfoGain.gain.setValueAtTime(0, t0 + delaySec);
  lfoGain.gain.linearRampToValueAtTime(depthHz, Math.min(t0 + durSec, t0 + delaySec + 0.16));

  lfo.connect(lfoGain);
  lfoGain.connect(targetFreqParam);
  lfo.start(t0);
  lfo.stop(t0 + durSec + 0.05);
  trackNode(lfo, activeList);
}

function scheduleSine(
  ctx: AudioContext,
  dest: AudioNode,
  t0: number,
  durSec: number,
  freqHz: number,
  activeList: AudioScheduledSourceNode[]
): void {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freqHz, t0);

  // Classic pure sine envelope (SPEC 6.2, volume-matched with synthesized instruments)
  const fadeOutStart = Math.max(t0 + 0.02, t0 + durSec - 0.015);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(0.9, t0 + 0.015);
  g.gain.exponentialRampToValueAtTime(0.78, Math.min(fadeOutStart, t0 + 0.055));
  g.gain.setValueAtTime(0.78, fadeOutStart);
  g.gain.linearRampToValueAtTime(0.0001, t0 + durSec);

  osc.connect(g);
  g.connect(dest);
  osc.start(t0);
  osc.stop(t0 + durSec + 0.015);
  trackNode(osc, activeList);
}

function scheduleClarinet(
  ctx: AudioContext,
  dest: AudioNode,
  cache: SynthCache,
  t0: number,
  durSec: number,
  freqHz: number,
  activeList: AudioScheduledSourceNode[]
): void {
  const osc = ctx.createOscillator();
  osc.setPeriodicWave(cache.clarinetWave);
  osc.frequency.setValueAtTime(freqHz, t0);

  const lpf = ctx.createBiquadFilter();
  lpf.type = 'lowpass';
  lpf.frequency.setValueAtTime(Math.min(3200, Math.max(950, freqHz * 4.5)), t0);
  lpf.Q.setValueAtTime(0.8, t0);

  const g = ctx.createGain();
  const atk = Math.min(0.026, durSec * 0.35);
  const rel = Math.min(0.032, durSec * 0.3);
  const fadeStart = Math.max(t0 + atk + 0.005, t0 + durSec - rel);

  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(0.82, t0 + atk);
  g.gain.exponentialRampToValueAtTime(0.72, Math.min(fadeStart, t0 + atk + 0.05));
  g.gain.setValueAtTime(0.72, fadeStart);
  g.gain.linearRampToValueAtTime(0.0001, t0 + durSec);

  osc.connect(lpf);
  lpf.connect(g);
  g.connect(dest);

  osc.start(t0);
  osc.stop(t0 + durSec + 0.02);
  trackNode(osc, activeList);

  // Subtle woodwind reed chiff
  scheduleNoiseBurst(ctx, dest, cache, t0, 0.022, 'bandpass', 1500, 2.2, 0.055, activeList);
}

function scheduleFlute(
  ctx: AudioContext,
  dest: AudioNode,
  cache: SynthCache,
  t0: number,
  durSec: number,
  freqHz: number,
  activeList: AudioScheduledSourceNode[]
): void {
  const osc = ctx.createOscillator();
  osc.setPeriodicWave(cache.fluteWave);
  osc.frequency.setValueAtTime(freqHz, t0);

  attachDelayedVibrato(ctx, osc.frequency, freqHz, t0, durSec, 0.18, 5.2, 0.0032, activeList);

  const lpf = ctx.createBiquadFilter();
  lpf.type = 'lowpass';
  lpf.frequency.setValueAtTime(Math.min(4800, Math.max(1400, freqHz * 5.2)), t0);

  const g = ctx.createGain();
  const atk = Math.min(0.045, durSec * 0.4);
  const rel = Math.min(0.04, durSec * 0.35);
  const fadeStart = Math.max(t0 + atk + 0.005, t0 + durSec - rel);

  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(0.82, t0 + atk);
  g.gain.setValueAtTime(0.76, fadeStart);
  g.gain.linearRampToValueAtTime(0.0001, t0 + durSec);

  osc.connect(lpf);
  lpf.connect(g);
  g.connect(dest);

  osc.start(t0);
  osc.stop(t0 + durSec + 0.02);
  trackNode(osc, activeList);

  // Airy flute chiff + soft breath layer
  scheduleNoiseBurst(
    ctx,
    dest,
    cache,
    t0,
    Math.min(0.045, durSec),
    'bandpass',
    Math.min(4200, freqHz * 2.5),
    2.4,
    0.095,
    activeList
  );
  if (durSec > 0.08) {
    scheduleNoiseBurst(
      ctx,
      dest,
      cache,
      t0,
      durSec,
      'bandpass',
      Math.min(4500, freqHz * 2.2),
      3.0,
      0.032,
      activeList
    );
  }
}

function scheduleDizi(
  ctx: AudioContext,
  dest: AudioNode,
  cache: SynthCache,
  t0: number,
  durSec: number,
  freqHz: number,
  activeList: AudioScheduledSourceNode[]
): void {
  const osc = ctx.createOscillator();
  osc.setPeriodicWave(cache.diziWave);
  osc.frequency.setValueAtTime(freqHz, t0);

  attachDelayedVibrato(ctx, osc.frequency, freqHz, t0, durSec, 0.14, 5.8, 0.0038, activeList);

  // Bamboo membrane (dimo) resonant buzz formant around 2.6 kHz
  const dimoPeak = ctx.createBiquadFilter();
  dimoPeak.type = 'peaking';
  dimoPeak.frequency.setValueAtTime(2600, t0);
  dimoPeak.Q.setValueAtTime(2.5, t0);
  dimoPeak.gain.setValueAtTime(6.5, t0);

  const lpf = ctx.createBiquadFilter();
  lpf.type = 'lowpass';
  lpf.frequency.setValueAtTime(6200, t0);

  const g = ctx.createGain();
  const atk = Math.min(0.03, durSec * 0.35);
  const rel = Math.min(0.035, durSec * 0.3);
  const fadeStart = Math.max(t0 + atk + 0.005, t0 + durSec - rel);

  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(0.76, t0 + atk);
  g.gain.exponentialRampToValueAtTime(0.68, Math.min(fadeStart, t0 + atk + 0.05));
  g.gain.setValueAtTime(0.68, fadeStart);
  g.gain.linearRampToValueAtTime(0.0001, t0 + durSec);

  osc.connect(dimoPeak);
  dimoPeak.connect(lpf);
  lpf.connect(g);
  g.connect(dest);

  osc.start(t0);
  osc.stop(t0 + durSec + 0.02);
  trackNode(osc, activeList);

  // Pronounced bamboo breath attack
  scheduleNoiseBurst(ctx, dest, cache, t0, 0.032, 'bandpass', 2400, 1.8, 0.14, activeList);
}

function schedulePiano(
  ctx: AudioContext,
  dest: AudioNode,
  cache: SynthCache,
  t0: number,
  durSec: number,
  freqHz: number,
  activeList: AudioScheduledSourceNode[]
): void {
  const osc1 = ctx.createOscillator();
  const osc2 = ctx.createOscillator();
  osc1.setPeriodicWave(cache.pianoWave);
  osc2.setPeriodicWave(cache.pianoWave);
  osc1.frequency.setValueAtTime(freqHz, t0);
  osc2.frequency.setValueAtTime(freqHz, t0);
  osc2.detune.setValueAtTime(1.8, t0);

  const lpf = ctx.createBiquadFilter();
  lpf.type = 'lowpass';
  const brightCutoff = Math.min(9000, Math.max(2200, freqHz * 9));
  const warmCutoff = Math.min(2600, Math.max(650, freqHz * 2.8));
  lpf.frequency.setValueAtTime(brightCutoff, t0);
  lpf.frequency.exponentialRampToValueAtTime(warmCutoff, t0 + Math.min(0.45, durSec + 0.1));

  const g = ctx.createGain();
  const releaseTail = 0.065;
  const noteEnd = t0 + durSec;
  const decayEnd = t0 + Math.max(0.25, durSec);
  const sustainLevel = Math.max(0.18, 0.85 * Math.exp(-durSec / 1.6));

  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(0.85, t0 + 0.005);
  g.gain.exponentialRampToValueAtTime(sustainLevel, decayEnd);
  g.gain.setValueAtTime(sustainLevel, noteEnd);
  g.gain.exponentialRampToValueAtTime(0.0001, noteEnd + releaseTail);

  const mix2 = ctx.createGain();
  mix2.gain.value = 0.45;

  osc1.connect(lpf);
  osc2.connect(mix2);
  mix2.connect(lpf);
  lpf.connect(g);
  g.connect(dest);

  osc1.start(t0);
  osc2.start(t0);
  osc1.stop(noteEnd + releaseTail + 0.02);
  osc2.stop(noteEnd + releaseTail + 0.02);
  trackNode(osc1, activeList);
  trackNode(osc2, activeList);

  // Subtle felt hammer thump
  scheduleNoiseBurst(ctx, dest, cache, t0, 0.016, 'lowpass', 700, 0.8, 0.08, activeList);
}

function triggerSingleMarimbaStrike(
  ctx: AudioContext,
  dest: AudioNode,
  cache: SynthCache,
  tStart: number,
  freqHz: number,
  velocity: number,
  maxRingSec: number,
  activeList: AudioScheduledSourceNode[]
): void {
  const ringSec = Math.max(0.09, Math.min(0.36, maxRingSec));

  // Fundamental wooden bar resonance
  const oscFund = ctx.createOscillator();
  oscFund.type = 'sine';
  oscFund.frequency.setValueAtTime(freqHz, tStart);

  const gFund = ctx.createGain();
  gFund.gain.setValueAtTime(0.0001, tStart);
  gFund.gain.linearRampToValueAtTime(0.92 * velocity, tStart + 0.003);
  gFund.gain.exponentialRampToValueAtTime(0.0001, tStart + ringSec);

  oscFund.connect(gFund);
  gFund.connect(dest);
  oscFund.start(tStart);
  oscFund.stop(tStart + ringSec + 0.015);
  trackNode(oscFund, activeList);

  // Tuned 4th-harmonic marimba overtone (2 octaves up, fast woody decay)
  const overtoneHz = freqHz * 4;
  if (overtoneHz < ctx.sampleRate * 0.45) {
    const oscOver = ctx.createOscillator();
    oscOver.type = 'sine';
    oscOver.frequency.setValueAtTime(overtoneHz, tStart);

    const gOver = ctx.createGain();
    const overDecay = Math.min(0.06, ringSec * 0.4);
    gOver.gain.setValueAtTime(0.0001, tStart);
    gOver.gain.linearRampToValueAtTime(0.22 * velocity, tStart + 0.002);
    gOver.gain.exponentialRampToValueAtTime(0.0001, tStart + overDecay);

    oscOver.connect(gOver);
    gOver.connect(dest);
    oscOver.start(tStart);
    oscOver.stop(tStart + overDecay + 0.015);
    trackNode(oscOver, activeList);
  }

  // Soft yarn/rubber mallet impact click
  scheduleNoiseBurst(
    ctx,
    dest,
    cache,
    tStart,
    0.012,
    'bandpass',
    Math.min(2400, Math.max(700, freqHz * 2.8)),
    2.0,
    0.11 * velocity,
    activeList
  );
}

/**
 * Marimba with automatic single-note roll when note exceeds 0.55s (CHG-003).
 */
function scheduleMarimba(
  ctx: AudioContext,
  dest: AudioNode,
  cache: SynthCache,
  t0: number,
  durSec: number,
  freqHz: number,
  activeList: AudioScheduledSourceNode[]
): void {
  const ROLL_THRESHOLD_SEC = 0.55;
  const ROLL_INTERVAL_SEC = 0.105; // ~9.5 mallet strikes/sec

  if (durSec <= ROLL_THRESHOLD_SEC) {
    triggerSingleMarimbaStrike(ctx, dest, cache, t0, freqHz, 1.0, Math.max(0.24, durSec + 0.06), activeList);
    return;
  }

  // Initial accent strike
  triggerSingleMarimbaStrike(ctx, dest, cache, t0, freqHz, 1.0, 0.24, activeList);

  // Continuous single-note roll until near note end
  let tStrike = t0 + 0.14;
  const rollStop = t0 + durSec - 0.045;
  let strikeIdx = 0;

  while (tStrike < rollStop) {
    const remaining = t0 + durSec - tStrike;
    const progress = (tStrike - t0) / durSec;
    // Alternating left/right mallet feel with gentle taper near end
    const handAccent = strikeIdx % 2 === 0 ? 0.84 : 0.72;
    const taper = progress > 0.8 ? Math.max(0.45, 1 - (progress - 0.8) * 2.2) : 1.0;
    triggerSingleMarimbaStrike(
      ctx,
      dest,
      cache,
      tStrike,
      freqHz,
      handAccent * taper,
      Math.min(0.2, remaining + 0.05),
      activeList
    );
    tStrike += ROLL_INTERVAL_SEC;
    strikeIdx++;
  }
}

function scheduleMusicBox(
  ctx: AudioContext,
  dest: AudioNode,
  _cache: SynthCache,
  t0: number,
  durSec: number,
  freqHz: number,
  activeList: AudioScheduledSourceNode[]
): void {
  const ringSec = Math.min(Math.max(0.35, durSec + 0.22), 1.35);

  const oscFund = ctx.createOscillator();
  oscFund.type = 'sine';
  oscFund.frequency.setValueAtTime(freqHz, t0);

  const gFund = ctx.createGain();
  gFund.gain.setValueAtTime(0.0001, t0);
  gFund.gain.linearRampToValueAtTime(0.75, t0 + 0.002);
  gFund.gain.exponentialRampToValueAtTime(0.0001, t0 + ringSec);

  oscFund.connect(gFund);
  gFund.connect(dest);
  oscFund.start(t0);
  oscFund.stop(t0 + ringSec + 0.02);
  trackNode(oscFund, activeList);

  // Sparkling high metallic tine partials
  const p2Hz = freqHz * 2.996;
  if (p2Hz < ctx.sampleRate * 0.45) {
    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(p2Hz, t0);

    const g2 = ctx.createGain();
    const p2Dur = Math.min(0.24, ringSec * 0.45);
    g2.gain.setValueAtTime(0.0001, t0);
    g2.gain.linearRampToValueAtTime(0.24, t0 + 0.0015);
    g2.gain.exponentialRampToValueAtTime(0.0001, t0 + p2Dur);

    osc2.connect(g2);
    g2.connect(dest);
    osc2.start(t0);
    osc2.stop(t0 + p2Dur + 0.015);
    trackNode(osc2, activeList);
  }

  const p3Hz = freqHz * 6.24;
  if (p3Hz < ctx.sampleRate * 0.45) {
    const osc3 = ctx.createOscillator();
    osc3.type = 'sine';
    osc3.frequency.setValueAtTime(p3Hz, t0);

    const g3 = ctx.createGain();
    g3.gain.setValueAtTime(0.0001, t0);
    g3.gain.linearRampToValueAtTime(0.11, t0 + 0.001);
    g3.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.045);

    osc3.connect(g3);
    g3.connect(dest);
    osc3.start(t0);
    osc3.stop(t0 + 0.055);
    trackNode(osc3, activeList);
  }
}

function scheduleViolin(
  ctx: AudioContext,
  dest: AudioNode,
  cache: SynthCache,
  t0: number,
  durSec: number,
  freqHz: number,
  activeList: AudioScheduledSourceNode[]
): void {
  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(freqHz, t0);

  attachDelayedVibrato(ctx, osc.frequency, freqHz, t0, durSec, 0.2, 5.6, 0.004, activeList);

  const hpf = ctx.createBiquadFilter();
  hpf.type = 'highpass';
  hpf.frequency.setValueAtTime(180, t0);

  // Warm wooden body resonance
  const bodyPeak = ctx.createBiquadFilter();
  bodyPeak.type = 'peaking';
  bodyPeak.frequency.setValueAtTime(480, t0);
  bodyPeak.Q.setValueAtTime(1.6, t0);
  bodyPeak.gain.setValueAtTime(3.5, t0);

  // Expressive string sheen
  const lpf = ctx.createBiquadFilter();
  lpf.type = 'lowpass';
  lpf.frequency.setValueAtTime(Math.min(3800, Math.max(1800, freqHz * 5.0)), t0);
  lpf.Q.setValueAtTime(1.0, t0);

  const g = ctx.createGain();
  const atk = Math.min(0.075, durSec * 0.45);
  const rel = Math.min(0.06, durSec * 0.35);
  const fadeStart = Math.max(t0 + atk + 0.005, t0 + durSec - rel);

  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(0.55, t0 + atk);
  g.gain.setValueAtTime(0.52, fadeStart);
  g.gain.linearRampToValueAtTime(0.0001, t0 + durSec + 0.025);

  osc.connect(hpf);
  hpf.connect(bodyPeak);
  bodyPeak.connect(lpf);
  lpf.connect(g);
  g.connect(dest);

  osc.start(t0);
  osc.stop(t0 + durSec + 0.04);
  trackNode(osc, activeList);

  // Subtle rosin bow draw friction
  scheduleNoiseBurst(ctx, dest, cache, t0, Math.min(0.06, durSec), 'bandpass', 3200, 2.5, 0.035, activeList);
}

function scheduleBassPizzicato(
  ctx: AudioContext,
  dest: AudioNode,
  cache: SynthCache,
  t0: number,
  durSec: number,
  freqHz: number,
  activeList: AudioScheduledSourceNode[]
): void {
  // Drop 1 octave when pitch is high so it retains warm cello/bass pizzicato character?
  // NO — strictly preserve exact target pitch freqHz so sight-singing pitch reference stays 100% accurate!
  const oscBody = ctx.createOscillator();
  const oscEdge = ctx.createOscillator();
  oscBody.type = 'triangle';
  oscEdge.type = 'sawtooth';
  oscBody.frequency.setValueAtTime(freqHz, t0);
  oscEdge.frequency.setValueAtTime(freqHz, t0);

  const edgeGain = ctx.createGain();
  edgeGain.gain.value = 0.42;

  const lpf = ctx.createBiquadFilter();
  lpf.type = 'lowpass';
  const pluckStartHz = Math.min(2600, Math.max(600, freqHz * 6.5));
  const pluckEndHz = Math.min(900, Math.max(220, freqHz * 1.75));
  lpf.frequency.setValueAtTime(pluckStartHz, t0);
  lpf.frequency.exponentialRampToValueAtTime(pluckEndHz, t0 + 0.18);
  lpf.Q.setValueAtTime(1.3, t0);

  const lowBoost = ctx.createBiquadFilter();
  lowBoost.type = 'peaking';
  lowBoost.frequency.setValueAtTime(Math.max(120, Math.min(300, freqHz)), t0);
  lowBoost.Q.setValueAtTime(1.2, t0);
  lowBoost.gain.setValueAtTime(3.5, t0);

  const ringSec = Math.min(0.65, Math.max(0.18, durSec + 0.08));
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(0.95, t0 + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + ringSec);

  oscBody.connect(lpf);
  oscEdge.connect(edgeGain);
  edgeGain.connect(lpf);
  lpf.connect(lowBoost);
  lowBoost.connect(g);
  g.connect(dest);

  oscBody.start(t0);
  oscEdge.start(t0);
  oscBody.stop(t0 + ringSec + 0.02);
  oscEdge.stop(t0 + ringSec + 0.02);
  trackNode(oscBody, activeList);
  trackNode(oscEdge, activeList);

  // Woody finger-pluck transient
  scheduleNoiseBurst(ctx, dest, cache, t0, 0.015, 'bandpass', 380, 1.4, 0.11, activeList);
}

/**
 * Schedule a single guide note using the chosen synthesized instrument.
 */
export function scheduleSynthesizedGuideTone(
  ctx: AudioContext,
  dest: AudioNode,
  instrument: GuideInstrumentId,
  t0: number,
  durSec: number,
  freqHz: number,
  activeList: AudioScheduledSourceNode[]
): void {
  const safeDur = Math.max(0.035, durSec);
  const cache = getCache(ctx);

  switch (instrument) {
    case 'clarinet':
      scheduleClarinet(ctx, dest, cache, t0, safeDur, freqHz, activeList);
      break;
    case 'sine':
      scheduleSine(ctx, dest, t0, safeDur, freqHz, activeList);
      break;
    case 'flute':
      scheduleFlute(ctx, dest, cache, t0, safeDur, freqHz, activeList);
      break;
    case 'dizi':
      scheduleDizi(ctx, dest, cache, t0, safeDur, freqHz, activeList);
      break;
    case 'piano':
      schedulePiano(ctx, dest, cache, t0, safeDur, freqHz, activeList);
      break;
    case 'marimba':
      scheduleMarimba(ctx, dest, cache, t0, safeDur, freqHz, activeList);
      break;
    case 'musicBox':
      scheduleMusicBox(ctx, dest, cache, t0, safeDur, freqHz, activeList);
      break;
    case 'violin':
      scheduleViolin(ctx, dest, cache, t0, safeDur, freqHz, activeList);
      break;
    case 'bass':
      scheduleBassPizzicato(ctx, dest, cache, t0, safeDur, freqHz, activeList);
      break;
  }
}
