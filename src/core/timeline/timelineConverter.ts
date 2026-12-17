import type {
  BarBeat,
  KeySignature,
  KeySignatureEvent,
  SongProject,
  TempoEvent,
  TimeSignatureEvent,
} from '../../types/song';

export interface BarTimelineInfo {
  bar: number;
  startTick: number;
  endTick: number;
  numerator: number;
  denominator: number;
  ticksPerBeat: number;
  ticksInBar: number;
}

export interface TempoSegment {
  startTick: number;
  startMs: number;
  bpm: number;
  msPerTick: number;
}

export class TimelineConverter {
  readonly ppq: number;
  readonly audioOffsetMs: number;
  readonly bars: BarTimelineInfo[];
  readonly tempoSegments: TempoSegment[];
  readonly totalBars: number;
  readonly totalTicks: number;
  readonly totalScoreMs: number;

  constructor(
    ppq: number,
    tempoMap: TempoEvent[],
    timeSignatureMap: TimeSignatureEvent[],
    totalBars: number,
    audioOffsetMs: number
  ) {
    this.ppq = Math.max(1, ppq || 480);
    this.audioOffsetMs = audioOffsetMs || 0;
    this.totalBars = Math.max(1, totalBars);

    // 1. Build bar table from timeSignatureMap
    const sortedTs = [...timeSignatureMap].sort((a, b) => a.bar - b.bar);
    if (sortedTs.length === 0 || sortedTs[0].bar > 1) {
      sortedTs.unshift({ bar: 1, numerator: 4, denominator: 4 });
    }

    const bars: BarTimelineInfo[] = [];
    let tsIdx = 0;
    let tickCursor = 0;
    for (let bar = 1; bar <= this.totalBars; bar++) {
      while (tsIdx + 1 < sortedTs.length && sortedTs[tsIdx + 1].bar <= bar) {
        tsIdx++;
      }
      const ts = sortedTs[tsIdx];
      const numerator = Math.max(1, ts.numerator || 4);
      const denominator = Math.max(1, ts.denominator || 4);
      const ticksPerBeat = this.ppq * (4 / denominator);
      const ticksInBar = Math.round(numerator * ticksPerBeat);
      bars.push({
        bar,
        startTick: tickCursor,
        endTick: tickCursor + ticksInBar,
        numerator,
        denominator,
        ticksPerBeat,
        ticksInBar,
      });
      tickCursor += ticksInBar;
    }
    this.bars = bars;
    this.totalTicks = tickCursor;

    // 2. Build tempo segments sorted by startTick
    const normalizedTempos = tempoMap
      .map((t) => ({
        startTick:
          typeof t.startTick === 'number' && !Number.isNaN(t.startTick)
            ? Math.max(0, Math.round(t.startTick))
            : this.barBeatToTick(t.bar, t.beat),
        bpm: Math.max(20, Math.min(400, t.bpm || 120)),
      }))
      .sort((a, b) => a.startTick - b.startTick);

    // Deduplicate same startTick (keep last)
    const dedupTempos: Array<{ startTick: number; bpm: number }> = [];
    for (const t of normalizedTempos) {
      if (dedupTempos.length > 0 && dedupTempos[dedupTempos.length - 1].startTick === t.startTick) {
        dedupTempos[dedupTempos.length - 1] = t;
      } else {
        dedupTempos.push(t);
      }
    }
    if (dedupTempos.length === 0 || dedupTempos[0].startTick > 0) {
      dedupTempos.unshift({ startTick: 0, bpm: 120 });
    }

    const segments: TempoSegment[] = [];
    let msCursor = 0;
    for (let i = 0; i < dedupTempos.length; i++) {
      const cur = dedupTempos[i];
      if (i > 0) {
        const prev = segments[i - 1];
        msCursor += (cur.startTick - prev.startTick) * prev.msPerTick;
      }
      segments.push({
        startTick: cur.startTick,
        startMs: msCursor,
        bpm: cur.bpm,
        msPerTick: 60000 / (cur.bpm * this.ppq),
      });
    }
    this.tempoSegments = segments;
    this.totalScoreMs = this.tickToScoreMs(this.totalTicks);
  }

  static fromProject(project: SongProject): TimelineConverter {
    return new TimelineConverter(
      project.meta.ppq,
      project.tempoMap,
      project.timeSignatureMap,
      project.totalBars,
      project.meta.audioOffsetMs
    );
  }

  timelineMsToScoreMs(timelineMs: number): number {
    return timelineMs - this.audioOffsetMs;
  }

  scoreMsToTimelineMs(scoreMs: number): number {
    return scoreMs + this.audioOffsetMs;
  }

  tickToScoreMs(tick: number): number {
    if (tick <= 0) return 0;
    const segs = this.tempoSegments;
    let lo = 0;
    let hi = segs.length - 1;
    let idx = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (segs[mid].startTick <= tick) {
        idx = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    const seg = segs[idx];
    return seg.startMs + (tick - seg.startTick) * seg.msPerTick;
  }

  scoreMsToTick(scoreMs: number): number {
    if (scoreMs <= 0) return 0;
    const segs = this.tempoSegments;
    let lo = 0;
    let hi = segs.length - 1;
    let idx = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (segs[mid].startMs <= scoreMs) {
        idx = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    const seg = segs[idx];
    return seg.startTick + (scoreMs - seg.startMs) / seg.msPerTick;
  }

  getTempoAtTick(tick: number): number {
    const segs = this.tempoSegments;
    let lo = 0;
    let hi = segs.length - 1;
    let idx = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (segs[mid].startTick <= tick) {
        idx = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return segs[idx]?.bpm ?? 120;
  }

  getBarInfo(bar: number): BarTimelineInfo {
    const clampedBar = Math.max(1, Math.floor(bar));
    if (clampedBar <= this.bars.length) {
      return this.bars[clampedBar - 1];
    }
    const last = this.bars[this.bars.length - 1];
    const extraBars = clampedBar - last.bar;
    const startTick = last.startTick + extraBars * last.ticksInBar;
    return {
      bar: clampedBar,
      startTick,
      endTick: startTick + last.ticksInBar,
      numerator: last.numerator,
      denominator: last.denominator,
      ticksPerBeat: last.ticksPerBeat,
      ticksInBar: last.ticksInBar,
    };
  }

  barBeatToTick(bar: number, beat: number): number {
    const info = this.getBarInfo(bar);
    return Math.round(info.startTick + (beat - 1) * info.ticksPerBeat);
  }

  tickToBarBeat(tick: number): BarBeat & { numerator: number; denominator: number } {
    if (tick <= 0) {
      const first = this.bars[0];
      return { bar: 1, beat: 1, numerator: first.numerator, denominator: first.denominator };
    }
    const bars = this.bars;
    const last = bars[bars.length - 1];
    if (tick >= last.endTick) {
      const extraTicks = tick - last.endTick;
      const extraBars = Math.floor(extraTicks / last.ticksInBar);
      const remTicks = extraTicks - extraBars * last.ticksInBar;
      return {
        bar: last.bar + 1 + extraBars,
        beat: 1 + remTicks / last.ticksPerBeat,
        numerator: last.numerator,
        denominator: last.denominator,
      };
    }

    let lo = 0;
    let hi = bars.length - 1;
    let idx = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (bars[mid].startTick <= tick) {
        idx = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    const b = bars[idx];
    return {
      bar: b.bar,
      beat: 1 + (tick - b.startTick) / b.ticksPerBeat,
      numerator: b.numerator,
      denominator: b.denominator,
    };
  }

  /**
   * Resolve inclusive end tick for a phrase DSL endpoint `EndBar.EndBeat`:
   * Spec Section 4.3: inclusive beat rule = Math.floor(EndBeat) + 1.0
   */
  phraseEndToTick(end: BarBeat): number {
    const inclusiveEndBeat = Math.floor(end.beat) + 1.0;
    return this.barBeatToTick(end.bar, inclusiveEndBeat);
  }
}

export function getKeyAtTick(
  keySignatureMap: KeySignatureEvent[],
  baseKey: KeySignature,
  tick: number
): KeySignature {
  if (!keySignatureMap || keySignatureMap.length === 0) return baseKey;
  let chosen: KeySignature = baseKey;
  for (let i = 0; i < keySignatureMap.length; i++) {
    const ev = keySignatureMap[i];
    if (ev.startTick <= tick) {
      chosen = { tonic: ev.tonic, mode: ev.mode };
    } else {
      break;
    }
  }
  return chosen;
}

export function getKeyAtBar(
  keySignatureMap: KeySignatureEvent[],
  baseKey: KeySignature,
  bar: number
): KeySignature {
  if (!keySignatureMap || keySignatureMap.length === 0) return baseKey;
  let chosen: KeySignature = baseKey;
  for (let i = 0; i < keySignatureMap.length; i++) {
    const ev = keySignatureMap[i];
    if (ev.bar <= bar) {
      chosen = { tonic: ev.tonic, mode: ev.mode };
    } else {
      break;
    }
  }
  return chosen;
}

export function isModulatedFromBaseKey(
  currentKey: KeySignature,
  baseKey: KeySignature
): boolean {
  return currentKey.tonic !== baseKey.tonic || currentKey.mode !== baseKey.mode;
}
