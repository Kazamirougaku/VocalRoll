import type { OverlayPitchSample } from '../types/render';
import type { GuideInstrumentId, MicTelemetry, MixerState, RecordingState } from '../types/state';
import { scheduleSynthesizedGuideTone } from './guideSynth';
import { VocalRecorder } from './recorder';

export interface GuideScheduleEvent {
  startMs: number;
  endMs: number;
  freqHz: number;
  midi: number;
  isRap: boolean;
}

export interface PhraseWindow {
  index: number;
  startMs: number;
  endMs: number;
}

export interface AudioLoadResult {
  success: boolean;
  fileName: string;
  durationMs: number;
  errorMsg?: string;
}

export interface AudioEngineCallbacks {
  onPlaybackTick?: (timelineMs: number) => void;
  onPlaybackEnded?: () => void;
  onPhraseEntered?: (phraseIndex: number) => void;
  onPhrase65Percent?: (phraseIndex: number) => void;
  onMicTelemetry?: (telemetry: MicTelemetry) => void;
  onRecordingStateChanged?: (state: RecordingState) => void;
  onDynamicFrame?: (timelineMs: number, pitchSample: OverlayPitchSample) => void;
}

interface SignalsmithStretchNode {
  connect(dest: AudioNode): void;
  disconnect(): void;
  stop(): void;
  latency(): Promise<number>;
  setUpdateInterval(seconds: number, cb: (inputTimeSec: number) => void): Promise<void>;
  addBuffers(channels: Float32Array[]): Promise<void>;
  schedule(opts: {
    output?: number;
    active?: boolean;
    input?: number;
    rate?: number;
    semitones?: number;
  }): Promise<void>;
}

type SignalsmithFactory = (ctx: AudioContext) => Promise<SignalsmithStretchNode>;

const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

function midiToNoteName(midi: number): string {
  const pc = ((midi % 12) + 12) % 12;
  const oct = Math.floor(midi / 12) - 1;
  return `${NOTE_NAMES[pc]}${oct}`;
}

/**
 * Pure TypeScript Web Audio Engine (SPEC Section 6):
 * - 3 independent gain buses (Accompaniment / Guide / Recording Playback)
 * - SignalsmithStretch STFT real-time pitch shifting (semitones only, never octaveShift)
 * - 25ms / 100ms lookahead sine guide tone + triangle [rap] woodblock
 * - AudioWorklet MPM pitch detection + RMS/CLIP (1.5s Peak Hold)
 * - Timeline-aligned Punch-in overwrite recording & Offset playback
 * - 60fps requestAnimationFrame driver directly feeding Canvas overlay renderer
 */
export class AudioEngine {
  private audioCtx: AudioContext | null = null;
  private musicGainNode: GainNode | null = null;
  private guideGainNode: GainNode | null = null;
  private playbackGainNode: GainNode | null = null;

  private stretchFactoryPromise: Promise<SignalsmithFactory> | null = null;
  private stretchNode: SignalsmithStretchNode | null = null;
  private stretchLatencySec = 0.08;

  private hasAccompaniment = false;
  private accompanimentDurationMs = 0;

  private isPlaying = false;
  private semitoneShift = 0;
  private playbackRate = 1.0; // 0.25..2.0 (CHG-027)
  private audioOffsetMs = 0;
  private totalScoreMs = 0;
  private totalTimelineMs = 0;
  private currentTimelineMs = 0;

  private playAnchorTimelineMs = 0;
  private playAnchorCtxTime = 0;
  private stretchInputTime = 0;
  private stretchAnchorCtxTime = 0;
  private useStretchClock = false;

  private loopStartTimelineMs: number | null = null;
  private loopEndTimelineMs: number | null = null;
  private isReschedulingLoop = false;

  private guideEvents: GuideScheduleEvent[] = [];
  private phraseWindows: PhraseWindow[] = [];
  private scheduledEventIndices = new Set<number>();
  private activeGuideNodes: AudioScheduledSourceNode[] = [];
  private guideInstrument: GuideInstrumentId = 'clarinet';
  private guideTimerId: number | null = null;
  private rafId: number | null = null;
  private lastUiTickPushTime = 0;
  private lastPhraseIndex = -1;
  private reached65PhraseIndices = new Set<number>();

  private mixerState: MixerState = {
    accompanimentVolume: 0.85,
    accompanimentMuted: false,
    guideVolume: 0.65,
    guideMuted: false,
    playbackVolume: 0.85,
    playbackMuted: false,
  };

  // Microphone
  private micStream: MediaStream | null = null;
  private micSourceNode: MediaStreamAudioSourceNode | null = null;
  private micWorkletNode: AudioWorkletNode | null = null;
  private micSilentSink: GainNode | null = null;
  private micWorkletLoaded = false;
  private micEnabled = false;
  private clipHoldUntilMs = 0;
  private lastTelemetryPushMs = 0;
  private latestPitchSample: OverlayPitchSample = {
    rmsDb: -80,
    isClipping: false,
    detectedHz: 0,
    targetHz: 0,
    targetNoteName: '--',
    errorCents: 0,
    isRap: false,
    hasTargetNote: false,
    hasValidPitch: false,
  };

  // Recorder & playback
  private readonly recorder = new VocalRecorder();
  private activePlaybackSource: AudioBufferSourceNode | null = null;

  private callbacks: AudioEngineCallbacks = {};

  setCallbacks(callbacks: AudioEngineCallbacks): void {
    this.callbacks = callbacks;
  }

  getIsPlaying(): boolean {
    return this.isPlaying;
  }

  getCurrentTimelineMs(): number {
    if (!this.isPlaying || !this.audioCtx) return this.currentTimelineMs;
    const now = this.audioCtx.currentTime;
    const audioStartTimelineMs = this.audioOffsetMs < 0 ? -this.audioOffsetMs : 0;

    if (this.hasAccompaniment && this.useStretchClock && now >= this.playAnchorCtxTime) {
      const audioSec =
        this.stretchInputTime + Math.max(0, now - this.stretchAnchorCtxTime) * this.playbackRate;
      return Math.max(0, audioSec * 1000 + audioStartTimelineMs);
    }

    if (now < this.playAnchorCtxTime) {
      return this.playAnchorTimelineMs;
    }

    const elapsedMs = (now - this.playAnchorCtxTime) * 1000 * this.playbackRate;
    const pos = this.playAnchorTimelineMs + elapsedMs;

    if (this.hasAccompaniment && !this.useStretchClock && pos >= audioStartTimelineMs) {
      this.useStretchClock = true;
      this.stretchInputTime = (pos - audioStartTimelineMs) / 1000;
      this.stretchAnchorCtxTime = now;
    }
    return pos;
  }

  getAccompanimentDurationMs(): number {
    return this.accompanimentDurationMs;
  }

  getRecordingState(): RecordingState {
    return this.recorder.getStateSnapshot();
  }

  private async ensureContextRunning(): Promise<AudioContext> {
    if (!this.audioCtx) {
      const AudioCtxCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audioCtx = new AudioCtxCtor();
      this.musicGainNode = this.audioCtx.createGain();
      this.guideGainNode = this.audioCtx.createGain();
      this.playbackGainNode = this.audioCtx.createGain();

      this.musicGainNode.connect(this.audioCtx.destination);
      this.guideGainNode.connect(this.audioCtx.destination);
      this.playbackGainNode.connect(this.audioCtx.destination);
      this.applyMixerGains();
    }
    if (this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume();
    }
    return this.audioCtx;
  }

  private async loadSignalsmithFactory(): Promise<SignalsmithFactory> {
    if (!this.stretchFactoryPromise) {
      const url = new URL(
        `${import.meta.env.BASE_URL}vendor/SignalsmithStretch.mjs`,
        window.location.href
      ).href;
      this.stretchFactoryPromise = import(/* @vite-ignore */ url).then(
        (mod) => mod.default as SignalsmithFactory
      );
    }
    return this.stretchFactoryPromise;
  }

  private async rebuildStretchNode(): Promise<void> {
    const ctx = await this.ensureContextRunning();
    if (this.stretchNode) {
      try {
        this.stretchNode.stop();
        this.stretchNode.disconnect();
      } catch {
        // ignore cleanup error
      }
      this.stretchNode = null;
    }

    const factory = await this.loadSignalsmithFactory();
    const node = await factory(ctx);
    node.connect(this.musicGainNode!);
    const lat = await node.latency();
    this.stretchLatencySec = typeof lat === 'number' && lat > 0 ? lat : 0.08;

    await node.setUpdateInterval(0.02, (inputTimeSec: number) => {
      if (this.audioCtx && this.isPlaying) {
        this.stretchInputTime = inputTimeSec;
        this.stretchAnchorCtxTime = this.audioCtx.currentTime;
      }
    });

    this.stretchNode = node;
  }

  async loadAccompanimentFile(file: File): Promise<AudioLoadResult> {
    try {
      const ctx = await this.ensureContextRunning();
      const arrayBuf = await file.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arrayBuf);

      // Stop playback & clear master recording buffer (keep score/lyrics intact, SPEC 4.1)
      this.stopInternal();
      this.recorder.clearMasterBuffer();
      this.emitRecordingState();

      await this.rebuildStretchNode();

      const ch0 = decoded.getChannelData(0);
      const ch1 = decoded.numberOfChannels > 1 ? decoded.getChannelData(1) : ch0;
      await this.stretchNode!.addBuffers([ch0, ch1]);

      this.hasAccompaniment = true;
      this.accompanimentDurationMs = decoded.duration * 1000;
      this.currentTimelineMs = 0;

      return {
        success: true,
        fileName: file.name,
        durationMs: this.accompanimentDurationMs,
      };
    } catch (err) {
      return {
        success: false,
        fileName: file.name,
        durationMs: 0,
        errorMsg:
          err instanceof Error
            ? err.message
            : '瀏覽器無法解碼此音訊格式（例如 Chrome 不支援 ALAC .m4a，建議轉檔為 MP3 或 WAV）',
      };
    }
  }

  async loadImportedWavFile(file: File): Promise<AudioLoadResult> {
    try {
      const ctx = await this.ensureContextRunning();
      const arrayBuf = await file.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arrayBuf);
      this.recorder.setImportedWav(decoded, file.name);
      this.emitRecordingState();
      return {
        success: true,
        fileName: file.name,
        durationMs: decoded.duration * 1000,
      };
    } catch (err) {
      return {
        success: false,
        fileName: file.name,
        durationMs: 0,
        errorMsg: err instanceof Error ? err.message : '無法解碼匯入的 WAV 音檔',
      };
    }
  }

  loadGuideSchedule(
    offsetMs: number,
    scoreDurationMs: number,
    events: GuideScheduleEvent[],
    windows: PhraseWindow[]
  ): void {
    this.audioOffsetMs = offsetMs || 0;
    this.totalScoreMs = scoreDurationMs || 0;
    this.guideEvents = events;
    this.phraseWindows = windows;
    this.scheduledEventIndices.clear();
    this.reached65PhraseIndices.clear();
  }

  async setSemitoneShift(semitones: number): Promise<void> {
    this.semitoneShift = semitones || 0;
    // Never trigger playback while paused; reschedule seamlessly if playing (SPEC 6.1)
    if (this.isPlaying && this.audioCtx) {
      const curMs = this.getCurrentTimelineMs();
      await this.schedulePlaybackFrom(curMs);
    }
  }

  async setPlaybackRate(rate: number): Promise<void> {
    const clamped = Math.max(0.25, Math.min(2.0, Number.isFinite(rate) ? rate : 1.0));
    if (Math.abs(clamped - this.playbackRate) < 1e-4) return;
    if (this.recorder.recordingActive) {
      this.stopRecordingInternal();
    }
    const curMs = this.getCurrentTimelineMs();
    this.playbackRate = clamped;
    if (this.isPlaying && this.audioCtx) {
      await this.schedulePlaybackFrom(curMs);
    }
  }

  async play(
    fromTimelineMs: number,
    loopStart: number | null,
    loopEnd: number | null,
    totalMs: number
  ): Promise<void> {
    await this.ensureContextRunning();
    this.totalTimelineMs = Math.max(
      totalMs || 0,
      this.accompanimentDurationMs,
      this.totalScoreMs + Math.max(0, this.audioOffsetMs)
    );
    this.loopStartTimelineMs = loopStart;
    this.loopEndTimelineMs = loopEnd;
    this.currentTimelineMs = Math.max(0, fromTimelineMs);
    this.lastPhraseIndex = -1;
    this.reached65PhraseIndices.clear();

    this.isPlaying = true;
    await this.schedulePlaybackFrom(this.currentTimelineMs);
    this.startSchedulers();
  }

  pause(): void {
    if (!this.isPlaying) return;
    this.currentTimelineMs = this.getCurrentTimelineMs();
    this.isPlaying = false;

    if (this.recorder.recordingActive) {
      this.stopRecordingInternal();
    }

    this.haltAudioNodes();
    this.stopSchedulers();
    this.emitDynamicFrame(this.currentTimelineMs);
  }

  stop(): void {
    this.stopInternal();
  }

  private stopInternal(): void {
    this.isPlaying = false;
    this.currentTimelineMs = 0;
    this.lastPhraseIndex = -1;
    this.reached65PhraseIndices.clear();

    if (this.recorder.recordingActive) {
      this.stopRecordingInternal();
    }

    this.haltAudioNodes();
    this.stopSchedulers();
    this.emitDynamicFrame(0);
  }

  async seekTo(timelineMs: number): Promise<void> {
    const wasPlaying = this.isPlaying;
    if (this.recorder.recordingActive) {
      this.stopRecordingInternal();
    }

    this.currentTimelineMs = Math.max(0, timelineMs);
    this.lastPhraseIndex = -1;
    this.reached65PhraseIndices.clear();
    this.scheduledEventIndices.clear();

    this.haltAudioNodes();

    if (wasPlaying && this.audioCtx) {
      await this.schedulePlaybackFrom(this.currentTimelineMs);
    } else {
      this.emitDynamicFrame(this.currentTimelineMs);
    }
  }

  setLoopRange(loopStart: number | null, loopEnd: number | null, totalMs?: number): void {
    this.loopStartTimelineMs = loopStart;
    this.loopEndTimelineMs = loopEnd;
    if (totalMs) {
      this.totalTimelineMs = Math.max(totalMs, this.totalTimelineMs);
    }
    if (this.recorder.recordingActive) {
      this.stopRecordingInternal();
    }
  }

  setMixerState(mixer: MixerState): void {
    this.mixerState = { ...mixer };
    this.applyMixerGains();
  }

  setGuideInstrument(instrument: GuideInstrumentId): void {
    this.guideInstrument = instrument;
  }

  private applyMixerGains(): void {
    if (!this.audioCtx) return;
    const now = this.audioCtx.currentTime;
    if (this.musicGainNode) {
      this.musicGainNode.gain.setValueAtTime(
        this.mixerState.accompanimentMuted ? 0 : this.mixerState.accompanimentVolume,
        now
      );
    }
    if (this.guideGainNode) {
      this.guideGainNode.gain.setValueAtTime(
        this.mixerState.guideMuted ? 0 : this.mixerState.guideVolume,
        now
      );
    }
    if (this.playbackGainNode) {
      // Automatically mute vocal playback while recording (SPEC 6.4)
      const muteForRec = this.recorder.recordingActive || this.mixerState.playbackMuted;
      this.playbackGainNode.gain.setValueAtTime(
        muteForRec ? 0 : this.mixerState.playbackVolume,
        now
      );
    }
  }

  private async schedulePlaybackFrom(timelineMs: number): Promise<void> {
    if (!this.audioCtx) return;
    this.haltAudioNodes();
    this.scheduledEventIndices.clear();

    const tSync = this.audioCtx.currentTime + Math.max(0.05, this.stretchLatencySec);
    this.playAnchorTimelineMs = timelineMs;
    this.playAnchorCtxTime = tSync;

    // 1. Schedule SignalsmithStretch accompaniment
    const audioStartTimelineMs = this.audioOffsetMs < 0 ? -this.audioOffsetMs : 0;
    if (this.hasAccompaniment && this.stretchNode) {
      if (timelineMs >= audioStartTimelineMs) {
        const audioSec = (timelineMs - audioStartTimelineMs) / 1000;
        this.useStretchClock = true;
        this.stretchInputTime = audioSec;
        this.stretchAnchorCtxTime = tSync;
        await this.stretchNode.schedule({
          output: tSync,
          active: true,
          input: audioSec,
          rate: this.playbackRate,
          semitones: this.semitoneShift,
        });
      } else {
        // Negative offset: accompaniment stays silent until |audioOffsetMs|
        this.useStretchClock = false;
        const delaySec = (audioStartTimelineMs - timelineMs) / (1000 * this.playbackRate);
        await this.stretchNode.schedule({
          output: tSync + delaySec,
          active: true,
          input: 0,
          rate: this.playbackRate,
          semitones: this.semitoneShift,
        });
      }
    } else {
      this.useStretchClock = false;
    }

    // 2. Schedule vocal recording / imported WAV playback with Offset compensation
    this.schedulePlaybackTrack(timelineMs, tSync);
  }

  private schedulePlaybackTrack(timelineMs: number, tSync: number): void {
    if (!this.audioCtx || !this.playbackGainNode) return;
    const audioBuf = this.recorder.getActivePlaybackBuffer(this.audioCtx);
    if (!audioBuf) return;

    const songStartSec = timelineMs / 1000;
    const offSec = this.recorder.offsetMs / 1000;
    const src = this.audioCtx.createBufferSource();
    src.buffer = audioBuf;
    src.playbackRate.setValueAtTime(this.playbackRate, tSync);
    src.connect(this.playbackGainNode);

    if (offSec >= 0) {
      const readOffset = songStartSec + offSec;
      if (readOffset < audioBuf.duration) {
        src.start(tSync, readOffset);
        this.activePlaybackSource = src;
      }
    } else {
      const delay = -offSec;
      if (songStartSec >= delay) {
        const readOffset = songStartSec - delay;
        if (readOffset < audioBuf.duration) {
          src.start(tSync, readOffset);
          this.activePlaybackSource = src;
        }
      } else {
        const waitSec = (delay - songStartSec) / this.playbackRate;
        src.start(tSync + waitSec, 0);
        this.activePlaybackSource = src;
      }
    }
  }

  private haltAudioNodes(): void {
    if (this.stretchNode && this.audioCtx) {
      try {
        void this.stretchNode.schedule({ active: false, output: this.audioCtx.currentTime });
      } catch {
        // ignore
      }
    }

    for (const node of this.activeGuideNodes) {
      try {
        node.stop();
      } catch {
        // ignore
      }
      try {
        node.disconnect();
      } catch {
        // ignore
      }
    }
    this.activeGuideNodes = [];

    if (this.activePlaybackSource) {
      try {
        this.activePlaybackSource.stop();
      } catch {
        // ignore
      }
      try {
        this.activePlaybackSource.disconnect();
      } catch {
        // ignore
      }
      this.activePlaybackSource = null;
    }
  }

  private startSchedulers(): void {
    this.stopSchedulers();
    this.guideTimerId = window.setInterval(() => this.lookaheadGuideScheduler(), 25);

    const frame = () => {
      if (!this.isPlaying) return;
      this.onAnimationFrame();
      this.rafId = requestAnimationFrame(frame);
    };
    this.rafId = requestAnimationFrame(frame);
  }

  private stopSchedulers(): void {
    if (this.guideTimerId !== null) {
      clearInterval(this.guideTimerId);
      this.guideTimerId = null;
    }
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private lookaheadGuideScheduler(): void {
    if (!this.isPlaying || !this.audioCtx || !this.guideGainNode) return;
    const nowCtx = this.audioCtx.currentTime;
    const curTlMs = this.getCurrentTimelineMs();
    const rate = this.playbackRate;
    // Scale lookahead timeline window by rate so high speeds (up to 2.0x) always schedule ahead cleanly
    const lookaheadMs = 110 * Math.max(1, rate);

    for (let i = 0; i < this.guideEvents.length; i++) {
      if (this.scheduledEventIndices.has(i)) continue;
      const ev = this.guideEvents[i];
      const evStartTl = ev.startMs + this.audioOffsetMs;
      const evEndTl = ev.endMs + this.audioOffsetMs;

      if (evEndTl < curTlMs) {
        this.scheduledEventIndices.add(i);
        continue;
      }
      if (evStartTl > curTlMs + lookaheadMs) break;

      this.scheduledEventIndices.add(i);
      const startDeltaSec = Math.max(0, (evStartTl - curTlMs) / (1000 * rate));
      const durSec = Math.max(0.03, (evEndTl - Math.max(evStartTl, curTlMs)) / (1000 * rate));
      const t0 = Math.max(nowCtx, this.playAnchorCtxTime) + startDeltaSec;

      if (ev.isRap) {
        this.scheduleWoodblock(t0);
      } else if (ev.freqHz > 0) {
        scheduleSynthesizedGuideTone(
          this.audioCtx,
          this.guideGainNode,
          this.guideInstrument,
          t0,
          durSec,
          ev.freqHz,
          this.activeGuideNodes
        );
      }
    }
  }

  private scheduleWoodblock(t0: number): void {
    if (!this.audioCtx || !this.guideGainNode) return;
    // SPEC 6.2: triangle 1250Hz -> 880Hz (1ms), gain 0.9 -> 0.0001 (35ms)
    const osc = this.audioCtx.createOscillator();
    const g = this.audioCtx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1250, t0);
    osc.frequency.exponentialRampToValueAtTime(880, t0 + 0.001);

    g.gain.setValueAtTime(0.9, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.035);

    osc.connect(g);
    g.connect(this.guideGainNode);
    osc.start(t0);
    osc.stop(t0 + 0.045);

    this.activeGuideNodes.push(osc);
    osc.onended = () => {
      const idx = this.activeGuideNodes.indexOf(osc);
      if (idx >= 0) this.activeGuideNodes.splice(idx, 1);
    };
  }

  private onAnimationFrame(): void {
    if (this.isReschedulingLoop) return;
    const tlMs = this.getCurrentTimelineMs();
    this.currentTimelineMs = tlMs;

    // 1. Loop or natural end
    if (
      this.loopStartTimelineMs !== null &&
      this.loopEndTimelineMs !== null &&
      tlMs >= this.loopEndTimelineMs
    ) {
      this.isReschedulingLoop = true;
      void this.seekTo(this.loopStartTimelineMs).finally(() => {
        this.isReschedulingLoop = false;
      });
      return;
    }

    if (this.totalTimelineMs > 0 && tlMs >= this.totalTimelineMs && this.loopStartTimelineMs === null) {
      this.stopInternal();
      this.callbacks.onPlaybackEnded?.();
      return;
    }

    // 2. Phrase entrance & 65% preload trigger
    const scoreMs = tlMs - this.audioOffsetMs;
    if (scoreMs >= 0 && this.phraseWindows.length > 0) {
      for (let i = 0; i < this.phraseWindows.length; i++) {
        const pw = this.phraseWindows[i];
        if (scoreMs >= pw.startMs && scoreMs < pw.endMs) {
          if (i !== this.lastPhraseIndex) {
            this.lastPhraseIndex = i;
            this.callbacks.onPhraseEntered?.(i);
          }
          const progress = (scoreMs - pw.startMs) / Math.max(1, pw.endMs - pw.startMs);
          if (progress >= 0.65 && !this.reached65PhraseIndices.has(i)) {
            this.reached65PhraseIndices.add(i);
            this.callbacks.onPhrase65Percent?.(i);
          }
          break;
        }
      }
    }

    // 3. 60fps direct Canvas dynamic overlay render
    this.emitDynamicFrame(tlMs);

    // 4. Throttled UI progress tick (~15Hz)
    const nowPerf = performance.now();
    if (nowPerf - this.lastUiTickPushTime >= 66) {
      this.lastUiTickPushTime = nowPerf;
      this.callbacks.onPlaybackTick?.(tlMs);
    }
  }

  private emitDynamicFrame(tlMs: number): void {
    const scoreMs = tlMs - this.audioOffsetMs;
    const pitchInfo = this.computePitchInfoForScoreMs(scoreMs, this.latestPitchSample.detectedHz);
    const merged: OverlayPitchSample = {
      ...this.latestPitchSample,
      ...pitchInfo,
    };
    this.callbacks.onDynamicFrame?.(tlMs, merged);
  }

  private computePitchInfoForScoreMs(
    scoreMs: number,
    detectedHz: number
  ): Omit<OverlayPitchSample, 'rmsDb' | 'isClipping' | 'detectedHz'> {
    let activeEv: GuideScheduleEvent | null = null;
    if (this.isPlaying && scoreMs >= 0) {
      for (let i = 0; i < this.guideEvents.length; i++) {
        const ev = this.guideEvents[i];
        if (scoreMs >= ev.startMs && scoreMs <= ev.endMs) {
          activeEv = ev;
          break;
        }
        if (ev.startMs > scoreMs) break;
      }
    }

    if (activeEv && activeEv.isRap) {
      return {
        isRap: true,
        hasTargetNote: true,
        targetHz: 0,
        targetNoteName: 'RAP 模式',
        errorCents: 0,
        hasValidPitch: false,
      };
    }

    if (activeEv && activeEv.freqHz > 0) {
      const errorCents = detectedHz > 0 ? 1200 * Math.log2(detectedHz / activeEv.freqHz) : 0;
      return {
        isRap: false,
        hasTargetNote: true,
        targetHz: activeEv.freqHz,
        targetNoteName: midiToNoteName(activeEv.midi),
        errorCents,
        hasValidPitch: detectedHz > 0,
        targetMidi: activeEv.midi,
      };
    }

    // Rest / intro / paused -> 12-TET chromatic tuner (SPEC 6.3)
    if (detectedHz > 0) {
      const midiNearest = Math.round(69 + 12 * Math.log2(detectedHz / 440));
      const targetHz = 440 * Math.pow(2, (midiNearest - 69) / 12);
      const errorCents = 1200 * Math.log2(detectedHz / targetHz);
      return {
        isRap: false,
        hasTargetNote: false,
        targetHz,
        targetNoteName: midiToNoteName(midiNearest),
        errorCents,
        hasValidPitch: true,
      };
    }

    return {
      isRap: false,
      hasTargetNote: false,
      targetHz: 0,
      targetNoteName: '--',
      errorCents: 0,
      hasValidPitch: false,
    };
  }

  // --- Microphone & Worklet ---

  async toggleMicrophone(enable: boolean): Promise<{ enabled: boolean; errorMsg?: string }> {
    if (!enable) {
      if (this.recorder.recordingActive) {
        this.stopRecordingInternal();
      }
      if (this.micWorkletNode) {
        this.micWorkletNode.port.onmessage = null;
        this.micWorkletNode.disconnect();
        this.micWorkletNode = null;
      }
      if (this.micSourceNode) {
        this.micSourceNode.disconnect();
        this.micSourceNode = null;
      }
      if (this.micSilentSink) {
        this.micSilentSink.disconnect();
        this.micSilentSink = null;
      }
      if (this.micStream) {
        this.micStream.getTracks().forEach((t) => t.stop());
        this.micStream = null;
      }
      this.micEnabled = false;
      this.latestPitchSample = {
        rmsDb: -80,
        isClipping: false,
        detectedHz: 0,
        targetHz: 0,
        targetNoteName: '--',
        errorCents: 0,
        isRap: false,
        hasTargetNote: false,
        hasValidPitch: false,
      };
      this.callbacks.onMicTelemetry?.({ ...this.latestPitchSample });
      if (!this.isPlaying) {
        this.emitDynamicFrame(this.currentTimelineMs);
      }
      return { enabled: false };
    }

    try {
      const ctx = await this.ensureContextRunning();
      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });

      if (!this.micWorkletLoaded) {
        const workletUrl = new URL(
          `${import.meta.env.BASE_URL}worklets/micProcessor.worklet.js`,
          window.location.href
        ).href;
        await ctx.audioWorklet.addModule(workletUrl);
        this.micWorkletLoaded = true;
      }

      this.micSourceNode = ctx.createMediaStreamSource(this.micStream);
      this.micWorkletNode = new AudioWorkletNode(ctx, 'mic-processor-worklet');

      // Keep worklet alive in Chromium without routing mic to speakers (zero feedback)
      this.micSilentSink = ctx.createGain();
      this.micSilentSink.gain.value = 0;
      this.micSourceNode.connect(this.micWorkletNode);
      this.micWorkletNode.connect(this.micSilentSink);
      this.micSilentSink.connect(ctx.destination);

      this.micWorkletNode.port.onmessage = (e: MessageEvent) => this.handleWorkletMessage(e);
      this.micEnabled = true;
      return { enabled: true };
    } catch (err) {
      this.micEnabled = false;
      return {
        enabled: false,
        errorMsg:
          err instanceof Error
            ? `無法開啟麥克風：${err.message}`
            : '無法存取麥克風，請確認瀏覽器權限與 HTTPS / localhost 環境',
      };
    }
  }

  private handleWorkletMessage(e: MessageEvent): void {
    const msg = e.data as
      | { type: 'pcm'; buffer: ArrayBuffer }
      | { type: 'telemetry'; rmsDb: number; isClipping: boolean; detectedHz: number }
      | undefined;
    if (!msg) return;

    if (msg.type === 'pcm' && this.recorder.recordingActive && this.audioCtx) {
      const chunk = new Float32Array(msg.buffer);
      const shouldPush = this.recorder.writePcmChunk(chunk, this.audioCtx.sampleRate);
      if (shouldPush) {
        this.emitRecordingState();
      }
      return;
    }

    if (msg.type === 'telemetry') {
      const now = performance.now();
      if (msg.isClipping) {
        this.clipHoldUntilMs = now + 1500; // 1.5s Peak Hold
      }
      const clippingActive = now < this.clipHoldUntilMs;

      const curMs = this.getCurrentTimelineMs();
      const scoreMs = curMs - this.audioOffsetMs;
      const pitchInfo = this.computePitchInfoForScoreMs(scoreMs, msg.detectedHz);

      this.latestPitchSample = {
        rmsDb: msg.rmsDb,
        isClipping: clippingActive,
        detectedHz: msg.detectedHz,
        ...pitchInfo,
      };

      // Update Piano Roll sung-key highlight even while paused
      if (!this.isPlaying) {
        this.callbacks.onDynamicFrame?.(curMs, this.latestPitchSample);
      }

      // Throttled ~25Hz telemetry for React MicTunerPanel
      if (now - this.lastTelemetryPushMs >= 40) {
        this.lastTelemetryPushMs = now;
        this.callbacks.onMicTelemetry?.({ ...this.latestPitchSample });
      }
    }
  }

  // --- Recording Controls ---

  startRecording(): boolean {
    if (!this.micEnabled || !this.micWorkletNode || !this.audioCtx) return false;
    const tlMs = this.getCurrentTimelineMs();
    this.recorder.startPunchIn(tlMs, this.audioCtx.sampleRate);
    this.applyMixerGains();
    this.micWorkletNode.port.postMessage({ type: 'setRecording', value: true });
    this.emitRecordingState();
    return true;
  }

  stopRecording(): void {
    this.stopRecordingInternal();
  }

  private stopRecordingInternal(): void {
    if (!this.recorder.stop()) return;
    if (this.micWorkletNode) {
      this.micWorkletNode.port.postMessage({ type: 'setRecording', value: false });
    }
    this.applyMixerGains();
    this.emitRecordingState();
  }

  setPlaybackOffsetMs(offsetMs: number): void {
    this.recorder.setPlaybackOffsetMs(offsetMs);
    this.emitRecordingState();
  }

  exportRecordingWav(songTitle: string): boolean {
    return this.recorder.exportMasterWav(songTitle);
  }

  private emitRecordingState(): void {
    this.callbacks.onRecordingStateChanged?.(this.recorder.getStateSnapshot());
  }
}

export const audioEngine = new AudioEngine();
