import type {
  LyricBox,
  OverlayPitchSample,
  OverlaySyncState,
  TrackGeometry,
} from '../types/render';
import type { ThemePalette } from '../types/theme';
import { findSliceAtTick, hexWithAlpha, tickToCanvasX } from './IScoreRenderer';

export interface PitchTrailPoint {
  x: number;
  y: number;
  t: number;
  color: string;
}

export interface OverlayRuntimeState {
  pitchTrail: PitchTrailPoint[];
  lastScanX: number | null;
}

function scoreMsToTickFromTempoMap(
  scoreMs: number,
  ppq: number,
  tempoMap: OverlaySyncState['tempoMap']
): number {
  if (scoreMs <= 0) return 0;
  if (!tempoMap || tempoMap.length === 0) {
    return (scoreMs * 120 * (ppq || 480)) / 60000;
  }

  let accMs = 0;
  for (let i = 0; i < tempoMap.length; i++) {
    const cur = tempoMap[i];
    const msPerTick = 60000 / (Math.max(20, cur.bpm) * (ppq || 480));
    if (i + 1 < tempoMap.length) {
      const next = tempoMap[i + 1];
      const segDurMs = (next.startTick - cur.startTick) * msPerTick;
      if (scoreMs < accMs + segDurMs) {
        return cur.startTick + (scoreMs - accMs) / msPerTick;
      }
      accMs += segDurMs;
    } else {
      return cur.startTick + (scoreMs - accMs) / msPerTick;
    }
  }
  return 0;
}

/**
 * Draw vertical scanline (lineWidth = 2.0) interrupted cleanly across any overlapping lyric boxes
 * (SPEC Section 3.3).
 */
function drawInterruptedScanline(
  ctx: CanvasRenderingContext2D,
  scanX: number,
  topY: number,
  bottomY: number,
  lyricBoxes: LyricBox[],
  color: string
): void {
  const gaps: Array<{ y1: number; y2: number }> = [];
  for (const box of lyricBoxes) {
    if (scanX >= box.x - 2 && scanX <= box.x + box.w + 2) {
      gaps.push({ y1: box.y - 1, y2: box.y + box.h + 1 });
    }
  }
  gaps.sort((a, b) => a.y1 - b.y1);

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.0;

  let curY = topY;
  for (const g of gaps) {
    if (g.y1 > curY) {
      ctx.beginPath();
      ctx.moveTo(scanX, curY);
      ctx.lineTo(scanX, Math.min(bottomY, g.y1));
      ctx.stroke();
    }
    curY = Math.max(curY, g.y2);
  }

  if (curY < bottomY) {
    ctx.beginPath();
    ctx.moveTo(scanX, curY);
    ctx.lineTo(scanX, bottomY);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Dual-source live piano keyboard highlight in Piano Roll mode (SPEC Section 3.2.C):
 * 1. Target note key (when playing & !hidePitch)
 * 2. Real-time sung pitch key (both while playing and while paused/resting)
 */
function drawPianoRollKeyHighlights(
  ctx: CanvasRenderingContext2D,
  geometry: TrackGeometry,
  theme: ThemePalette,
  targetMidi: number | null,
  pitchSample: OverlayPitchSample | null,
  isPlaying: boolean,
  hidePitch: boolean
): void {
  if (
    geometry.viewMode !== 'pianoRoll' ||
    geometry.pianoKeyWidth === undefined ||
    geometry.pianoMinMidi === undefined ||
    geometry.pianoMaxMidi === undefined
  ) {
    return;
  }

  const keyX = 4;
  const keyW = geometry.pianoKeyWidth - 5;

  let sungMidi: number | null = null;
  let sungColor = theme.pitchAccurateColor;
  if (pitchSample && pitchSample.detectedHz > 0) {
    const rounded = Math.round(69 + 12 * Math.log2(pitchSample.detectedHz / 440));
    if (rounded >= geometry.pianoMinMidi && rounded <= geometry.pianoMaxMidi) {
      sungMidi = rounded;
      if (isPlaying && pitchSample.hasTargetNote && !pitchSample.isRap) {
        if (pitchSample.errorCents > 20) sungColor = theme.pitchHighColor;
        else if (pitchSample.errorCents < -20) sungColor = theme.pitchLowColor;
        else sungColor = theme.pitchAccurateColor;
      } else {
        sungColor = theme.pitchAccurateColor;
      }
    }
  }

  const effectiveTargetMidi = !hidePitch && isPlaying ? targetMidi : null;
  const bothSameKey =
    effectiveTargetMidi !== null && sungMidi !== null && effectiveTargetMidi === sungMidi;

  // 1. Target note key highlight
  if (effectiveTargetMidi !== null && !bothSameKey) {
    const r = geometry.midiRects.get(effectiveTargetMidi);
    if (r) {
      ctx.save();
      ctx.fillStyle = hexWithAlpha(theme.accentColor, 0.82);
      ctx.fillRect(keyX, r.top + 0.5, keyW, Math.max(2, r.height - 1));
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(keyX + 0.5, r.top + 1, keyW - 1, Math.max(1, r.height - 2));
      ctx.restore();
    }
  }

  // 2. Sung pitch key highlight (or combined glowing match when target === sung)
  if (sungMidi !== null) {
    const r = geometry.midiRects.get(sungMidi);
    if (r) {
      ctx.save();
      if (bothSameKey) {
        ctx.shadowColor = theme.pitchAccurateColor;
        ctx.shadowBlur = 10;
        ctx.fillStyle = hexWithAlpha(theme.pitchAccurateColor, 0.92);
        ctx.fillRect(keyX, r.top + 0.5, keyW, Math.max(2, r.height - 1));
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.8;
        ctx.strokeRect(keyX + 0.5, r.top + 1, keyW - 1, Math.max(1, r.height - 2));
      } else {
        ctx.fillStyle = hexWithAlpha(sungColor, 0.85);
        ctx.fillRect(keyX, r.top + 0.5, keyW, Math.max(2, r.height - 1));
        ctx.strokeStyle = sungColor;
        ctx.lineWidth = 1.4;
        ctx.strokeRect(keyX + 0.5, r.top + 1, keyW - 1, Math.max(1, r.height - 2));
      }
      ctx.restore();
    }
  }
}

/**
 * Shared 60fps Upper Overlay Renderer (SPEC Section 3.3 & 3.2.C).
 */
export function renderOverlayFrame(
  ctx: CanvasRenderingContext2D,
  geometry: TrackGeometry,
  sync: OverlaySyncState,
  theme: ThemePalette,
  timelineMs: number,
  pitchSample: OverlayPitchSample | null,
  runtime: OverlayRuntimeState
): void {
  ctx.clearRect(0, 0, geometry.width, geometry.height);

  const scoreMs = timelineMs - (sync.audioOffsetMs || 0);
  let scanX: number | null = null;
  let currentTick: number | null = null;

  if (scoreMs < 0) {
    // Positive offset intro: scanline parks at gridLeftX
    if (geometry.measures.length > 0) {
      scanX = geometry.gridLeftX;
    }
  } else if (scoreMs >= sync.phraseStartMs && scoreMs <= sync.phraseEndMs) {
    currentTick = scoreMsToTickFromTempoMap(scoreMs, sync.ppq, sync.tempoMap);
    scanX = tickToCanvasX(currentTick, geometry.measures);
  } else {
    // Interlude between phrases -> hide scanline & clear trail
    runtime.pitchTrail = [];
    runtime.lastScanX = null;
  }

  let activeTargetSlice = null;
  if (currentTick !== null && geometry.measures.length > 0) {
    const candidate = findSliceAtTick(currentTick, geometry.measures);
    if (candidate && !candidate.isGhost && !candidate.isRap) {
      activeTargetSlice = candidate;
    }
  }

  // Piano Roll live keyboard highlights (even during interlude/pause for sung pitch!)
  drawPianoRollKeyHighlights(
    ctx,
    geometry,
    theme,
    activeTargetSlice ? activeTargetSlice.effectiveMidi : null,
    pitchSample,
    sync.isPlaying,
    sync.hidePitch
  );

  if (scanX === null) return;

  // Draw interrupted vertical scanline
  drawInterruptedScanline(
    ctx,
    scanX,
    Math.max(26, geometry.gridTopY - 4),
    geometry.height - 4,
    geometry.lyricBoxes,
    theme.scanlineColor
  );

  // Pitch accuracy dot & 300ms trail (SPEC Section 3.3)
  const now = performance.now();
  if (runtime.lastScanX !== null && Math.abs(scanX - runtime.lastScanX) > 60) {
    runtime.pitchTrail = [];
  }

  if (
    !sync.hidePitch &&
    sync.isPlaying &&
    scoreMs >= sync.phraseStartMs &&
    activeTargetSlice !== null &&
    pitchSample &&
    !pitchSample.isRap &&
    pitchSample.hasValidPitch &&
    pitchSample.hasTargetNote &&
    pitchSample.targetHz > 0 &&
    pitchSample.detectedHz > 0
  ) {
    const bandRect =
      geometry.viewMode === 'staff'
        ? geometry.stepRects.get(activeTargetSlice.staffStep)
        : geometry.midiRects.get(activeTargetSlice.effectiveMidi);

    if (bandRect) {
      const rawCents = 1200 * Math.log2(pitchSample.detectedHz / pitchSample.targetHz);
      const clampedCents = Math.max(-150, Math.min(150, rawCents));
      // 0.15 px / cent (±150c => ±22.5px), sharp = upward (smaller Y)
      const dotY = bandRect.centerY - clampedCents * 0.15;

      let dotColor = theme.pitchAccurateColor;
      if (rawCents > 20) dotColor = theme.pitchHighColor;
      else if (rawCents < -20) dotColor = theme.pitchLowColor;

      runtime.pitchTrail.push({ x: scanX, y: dotY, t: now, color: dotColor });
    }
  }

  runtime.lastScanX = scanX;
  runtime.pitchTrail = runtime.pitchTrail.filter((p) => now - p.t <= 300);

  if (!sync.hidePitch && runtime.pitchTrail.length > 0) {
    for (let i = 0; i < runtime.pitchTrail.length; i++) {
      const pt = runtime.pitchTrail[i];
      const ageRatio = Math.max(0, 1 - (now - pt.t) / 300);
      const alpha = Math.max(0.08, ageRatio * 0.85);
      const isLatest = i === runtime.pitchTrail.length - 1;
      const radius = isLatest ? 5.5 : 2.5 + ageRatio * 2.0;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
      ctx.fill();

      if (isLatest) {
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#FFFFFF';
        ctx.stroke();
      }
      ctx.restore();
    }
  }
}
