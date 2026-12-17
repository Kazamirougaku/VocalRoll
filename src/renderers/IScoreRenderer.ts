import type {
  LyricBox,
  MeasurePixelLayout,
  TrackGeometry,
  TrackRenderPayload,
  VisualNoteSlice,
} from '../types/render';
import { RAINBOW_STEP_COLORS, type ThemePalette } from '../types/theme';

export interface IScoreRenderer {
  renderStatic(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    payload: TrackRenderPayload,
    theme: ThemePalette
  ): TrackGeometry;
}

/**
 * Parse a hex color (#RGB / #RRGGBB) or rgb/rgba string and return an opaque desaturated color
 * (SPEC Section 3.1.D: Ghost uses (0.82, 0.72), pickup measure uses (0.88, 0.78)).
 */
export function desaturateColor(
  color: string,
  saturationScale: number,
  lightnessScale: number
): string {
  let r = 128;
  let g = 128;
  let b = 128;

  const trimmed = color.trim();
  if (trimmed.startsWith('#')) {
    const hex = trimmed.slice(1);
    if (hex.length === 3) {
      r = parseInt(hex[0] + hex[0], 16);
      g = parseInt(hex[1] + hex[1], 16);
      b = parseInt(hex[2] + hex[2], 16);
    } else if (hex.length >= 6) {
      r = parseInt(hex.slice(0, 2), 16);
      g = parseInt(hex.slice(2, 4), 16);
      b = parseInt(hex.slice(4, 6), 16);
    }
  } else {
    const m = trimmed.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
    if (m) {
      r = Number(m[1]);
      g = Number(m[2]);
      b = Number(m[3]);
    }
  }

  // Convert RGB (0..255) to HSL
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;

  let h = 0;
  let s = 0;
  let l = (max + min) / 2;

  if (delta > 1e-6) {
    s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);
    if (max === rn) h = ((gn - bn) / delta + (gn < bn ? 6 : 0)) / 6;
    else if (max === gn) h = ((bn - rn) / delta + 2) / 6;
    else h = ((rn - gn) / delta + 4) / 6;
  }

  // Apply desaturation & darkening (saturationScale=0.82 means reduce saturation strongly: s * (1 - 0.82))
  s = Math.max(0, Math.min(1, s * (1 - saturationScale)));
  l = Math.max(0.05, Math.min(0.92, l * lightnessScale));

  const hue2rgb = (p: number, q: number, t: number): number => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };

  let outR: number;
  let outG: number;
  let outB: number;
  if (s === 0) {
    outR = outG = outB = l;
  } else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    outR = hue2rgb(p, q, h + 1 / 3);
    outG = hue2rgb(p, q, h);
    outB = hue2rgb(p, q, h - 1 / 3);
  }

  return `rgb(${Math.round(outR * 255)}, ${Math.round(outG * 255)}, ${Math.round(outB * 255)})`;
}

export function hexWithAlpha(color: string, alpha: number): string {
  const trimmed = color.trim();
  if (trimmed.startsWith('#')) {
    const raw = trimmed.slice(1);
    if (raw.length === 6) {
      const r = parseInt(raw.slice(0, 2), 16);
      const g = parseInt(raw.slice(2, 4), 16);
      const b = parseInt(raw.slice(4, 6), 16);
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
  } else {
    const m = trimmed.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
    if (m) {
      return `rgba(${m[1]}, ${m[2]}, ${m[3]}, ${alpha})`;
    }
  }
  return trimmed;
}

export function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number
): void {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function getNoteBaseFill(slice: VisualNoteSlice, theme: ThemePalette): string {
  if (slice.isRap) return theme.rapNoteFill;
  const base = theme.isRainbowNotes ? RAINBOW_STEP_COLORS[slice.stepLetter] : theme.noteFill;
  if (slice.isGhost) {
    return desaturateColor(base, 0.82, 0.72);
  }
  return base;
}

export function getNoteBorderColor(slice: VisualNoteSlice, theme: ThemePalette): string {
  if (slice.isRap) return theme.rapNoteBorder;
  if (slice.isGhost) {
    return desaturateColor(theme.noteBorder, 0.85, 0.68);
  }
  return theme.noteBorder;
}

export interface ComputedMeasureLayout extends MeasurePixelLayout {
  inlineKeyBlockW: number;
  inlineKeyBlockSymbols: TrackRenderPayload['measures'][number]['inlineKeyBlockSymbols'];
  tonicStepMod7: number;
  tonicPitchClass: number;
  tempoMarkers: TrackRenderPayload['measures'][number]['tempoMarkers'];
  numerator: number;
  denominator: number;
}

export function computeMeasureLayouts(
  payload: TrackRenderPayload,
  gridLeftX: number,
  gridW: number,
  useInlineKeyBlocks: boolean
): ComputedMeasureLayout[] {
  if (payload.isEmpty || payload.measures.length === 0) return [];

  const totalWeight = payload.measures.reduce(
    (sum, m) => sum + Math.max(0.1, m.widthWeight),
    0
  );
  const layouts: ComputedMeasureLayout[] = [];
  let xCursor = gridLeftX;

  for (const m of payload.measures) {
    const mw = (Math.max(0.1, m.widthWeight) / totalWeight) * gridW;
    const inlineKeyBlockW =
      useInlineKeyBlocks && m.inlineKeyBlockSymbols.length > 0
        ? Math.min(mw * 0.35, 22)
        : 0;
    const noteAreaLeft = xCursor + inlineKeyBlockW;
    const noteAreaWidth = Math.max(12, mw - inlineKeyBlockW);

    layouts.push({
      bar: m.bar,
      left: xCursor,
      right: xCursor + mw,
      width: mw,
      inlineKeyBlockW,
      inlineKeyBlockSymbols: m.inlineKeyBlockSymbols,
      noteAreaLeft,
      noteAreaWidth,
      startTick: m.displayStartTick,
      endTick: m.displayEndTick,
      isPickup: m.isPickup,
      beatsInDisplay: m.beatsInDisplay,
      tonicStepMod7: m.tonicStepMod7,
      tonicPitchClass: m.tonicPitchClass,
      tempoMarkers: m.tempoMarkers,
      numerator: m.numerator,
      denominator: m.denominator,
      slices: m.slices,
    });
    xCursor += mw;
  }

  return layouts;
}

export function tickToMeasureX(tick: number, ml: MeasurePixelLayout): number {
  const span = Math.max(1, ml.endTick - ml.startTick);
  const ratio = Math.max(0, Math.min(1, (tick - ml.startTick) / span));
  return ml.noteAreaLeft + ratio * ml.noteAreaWidth;
}

export function tickToCanvasX(tick: number, measures: MeasurePixelLayout[]): number | null {
  if (measures.length === 0) return null;
  for (let i = 0; i < measures.length; i++) {
    const ml = measures[i];
    if (tick >= ml.startTick && tick <= ml.endTick) {
      return tickToMeasureX(tick, ml);
    }
  }
  if (tick < measures[0].startTick) return measures[0].noteAreaLeft;
  const last = measures[measures.length - 1];
  return last.noteAreaLeft + last.noteAreaWidth;
}

export function findSliceAtTick(
  tick: number,
  measures: MeasurePixelLayout[]
): VisualNoteSlice | null {
  for (const ml of measures) {
    if (tick < ml.startTick || tick > ml.endTick) continue;
    for (const s of ml.slices) {
      if (tick >= s.startTick && tick <= s.endTick) {
        return s;
      }
    }
  }
  return null;
}

/**
 * Draw unified single-line horizontal lyric band with Ruby annotations (SPEC 3.1.E + CHG-018).
 * All primary lyrics remain strictly aligned on ONE horizontal baseline; adjacent pills gently
 * nudge horizontally when tight instead of dropping onto a second line.
 * Records every lyric pill box into `outLyricBoxes` so the 60fps scanline leaves clean gaps.
 */
export function drawUnifiedLyricBand(
  ctx: CanvasRenderingContext2D,
  measures: ComputedMeasureLayout[],
  bandTopY: number,
  bandHeight: number,
  gridLeftX: number,
  gridRightX: number,
  theme: ThemePalette,
  maskHideLyrics: boolean,
  maskHideRuby: boolean,
  outLyricBoxes: LyricBox[]
): void {
  if (maskHideLyrics || measures.length === 0) return;

  const mainFontSize = bandHeight >= 42 ? 14 : 12.5;
  const rubyFontSize = bandHeight >= 42 ? 9.5 : 8.5;
  const mainFont = `600 ${mainFontSize}px "Noto Sans TC", "Microsoft JhengHei", system-ui, sans-serif`;
  const rubyFont = `500 ${rubyFontSize}px "Noto Sans TC", "Microsoft JhengHei", system-ui, sans-serif`;

  const padX = 3.5;
  const padY = 2;
  const rubyGap = 1.5;

  const hasAnyRuby =
    !maskHideRuby &&
    measures.some((ml) =>
      ml.slices.some((s) => s.lyrics.some((seg) => Boolean(seg.ruby)))
    );

  const rubyReserve = hasAnyRuby ? rubyFontSize + rubyGap : 0;
  const totalContentH = rubyReserve + mainFontSize + padY * 2;
  const bandStartY = bandTopY + Math.max(2, Math.floor((bandHeight - totalContentH) / 2));
  const mainTopY = bandStartY + padY + rubyReserve;

  interface LyricItemLayout {
    x: number;
    w: number;
    hasRuby: boolean;
    segMetrics: Array<{
      text: string;
      ruby: string | null;
      segW: number;
    }>;
  }

  const items: LyricItemLayout[] = [];

  ctx.save();
  ctx.textBaseline = 'top';

  for (const ml of measures) {
    for (const slice of ml.slices) {
      if (slice.isGhost || slice.tiedFromPrev) continue;
      if (!slice.lyrics || slice.lyrics.length === 0) continue;

      const segMetrics: LyricItemLayout['segMetrics'] = [];
      let totalW = 0;
      let sliceHasRuby = false;

      for (const seg of slice.lyrics) {
        ctx.font = mainFont;
        const mainW = ctx.measureText(seg.text).width;
        const ruby = !maskHideRuby && seg.ruby ? seg.ruby : null;
        let rubyW = 0;
        if (ruby) {
          sliceHasRuby = true;
          ctx.font = rubyFont;
          rubyW = ctx.measureText(ruby).width;
        }
        const segW = Math.max(mainW, rubyW);
        segMetrics.push({ text: seg.text, ruby, segW });
        totalW += segW;
      }

      if (totalW <= 0) continue;

      const noteX = tickToMeasureX(slice.startTick, ml);
      const pillW = totalW + padX * 2;
      const pillX = Math.max(gridLeftX + 2, noteX);
      items.push({ x: pillX, w: pillW, hasRuby: sliceHasRuby, segMetrics });
    }
  }

  if (items.length === 0) {
    ctx.restore();
    return;
  }

  // Single-line horizontal anti-overlap pass (CHG-018):
  // 1. Push colliding pills gently rightward on the same baseline
  const minGap = 2;
  for (let i = 1; i < items.length; i++) {
    const prevRight = items[i - 1].x + items[i - 1].w + minGap;
    if (items[i].x < prevRight) {
      items[i].x = prevRight;
    }
  }

  // 2. If last pill extends past gridRightX, shift backward just enough to stay inside bounds
  const last = items[items.length - 1];
  if (last.x + last.w > gridRightX) {
    last.x = Math.max(gridLeftX + 2, gridRightX - last.w);
    for (let i = items.length - 2; i >= 0; i--) {
      const maxRight = items[i + 1].x - minGap;
      if (items[i].x + items[i].w > maxRight) {
        items[i].x = Math.max(gridLeftX + 2, maxRight - items[i].w);
      }
    }
  }

  // 3. Draw every pill strictly aligned on the unified single baseline (mainTopY)
  for (const item of items) {
    const pillTopY = item.hasRuby
      ? mainTopY - rubyFontSize - rubyGap - padY
      : mainTopY - padY;
    const pillH =
      (item.hasRuby ? rubyFontSize + rubyGap : 0) + mainFontSize + padY * 2;

    ctx.fillStyle = theme.lyricPillBackground;
    drawRoundedRect(ctx, item.x, pillTopY, item.w, pillH, 4);
    ctx.fill();

    outLyricBoxes.push({ x: item.x, y: pillTopY, w: item.w, h: pillH });

    let xCursor = item.x + padX;
    for (const sm of item.segMetrics) {
      const segCenterX = xCursor + sm.segW / 2;
      if (sm.ruby) {
        ctx.font = rubyFont;
        ctx.fillStyle = theme.rubyTextColor;
        ctx.textAlign = 'center';
        ctx.fillText(sm.ruby, segCenterX, mainTopY - rubyFontSize - rubyGap);
      }
      ctx.font = mainFont;
      ctx.fillStyle = theme.lyricTextColor;
      ctx.textAlign = 'center';
      ctx.fillText(sm.text, segCenterX, mainTopY);
      xCursor += sm.segW;
    }
  }

  ctx.restore();
}

/**
 * Draw bar numbers & BPM tempo markers in the top header strip (0 .. topHeaderH).
 * Font size matches primary lyrics (14px) for effortless sight-reading (CHG-016).
 */
export function drawMeasureHeaderBar(
  ctx: CanvasRenderingContext2D,
  measures: ComputedMeasureLayout[],
  topY: number,
  theme: ThemePalette
): void {
  ctx.save();
  ctx.textBaseline = 'middle';
  const midY = topY + 12;
  const headerFont = '700 14px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.font = headerFont;

  for (const ml of measures) {
    // Bar number
    const barStr = String(ml.bar);
    ctx.fillStyle = theme.textMuted;
    ctx.textAlign = 'left';
    ctx.fillText(barStr, ml.left + 4, midY);
    const barNumRight = ml.left + 4 + ctx.measureText(barStr).width;

    // Tempo markers
    for (const tm of ml.tempoMarkers) {
      const tx = tickToMeasureX(tm.tick, ml);
      const labelX = Math.max(barNumRight + 10, tx);
      if (labelX + 52 <= ml.right + 14) {
        ctx.fillStyle = theme.accentColor;
        ctx.fillText(`♩=${tm.bpm}`, labelX, midY);
      }
    }
  }
  ctx.restore();
}

const STEP_TO_JIANPU_DIGIT: Record<string, string> = {
  C: '1',
  D: '2',
  E: '3',
  F: '4',
  G: '5',
  A: '6',
  B: '7',
};

export interface ParsedNoteLabel {
  digit: string;
  accidental: string;
  octDiff: number;
}

export function parseNoteNameToJianpu(noteName: string): ParsedNoteLabel | null {
  const m = noteName.trim().match(/^([A-Ga-g])(#{1,2}|b{1,2}|♯{1,2}|♭{1,2})?(-?\d+)$/);
  if (!m) return null;
  const letter = m[1].toUpperCase();
  const accRaw = m[2] ?? '';
  const octave = Number.parseInt(m[3], 10);
  const digit = STEP_TO_JIANPU_DIGIT[letter] ?? '1';

  let accidental = '';
  if (accRaw === '#' || accRaw === '♯') accidental = '♯';
  else if (accRaw === 'b' || accRaw === '♭') accidental = '♭';
  else if (accRaw === '##' || accRaw === '♯♯') accidental = '𝄪';
  else if (accRaw === 'bb' || accRaw === '♭♭') accidental = '𝄫';

  return { digit, accidental, octDiff: octave - 4 };
}

/**
 * Draw a fixed-do Jianpu note label (optional accidental + digit + Canvas-drawn octave dots)
 * with generous breathing room between digit ink and octave dots, plus optical vertical centering
 * so dots never smudge into digits even in compact bars/pills (CHG-006, CHG-017).
 * Returns total drawn width in CSS pixels.
 */
export function drawJianpuPitchText(
  ctx: CanvasRenderingContext2D,
  x: number,
  centerY: number,
  noteName: string,
  color: string,
  fontSize: number,
  align: 'left' | 'center' | 'right' = 'left'
): number {
  const parsed = parseNoteNameToJianpu(noteName);
  ctx.save();
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';

  if (!parsed) {
    ctx.font = `700 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.textAlign = align;
    ctx.fillText(noteName, x, centerY);
    const w = ctx.measureText(noteName).width;
    ctx.restore();
    return w;
  }

  const digitFont = `700 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  const accFont = `700 ${Math.max(7.5, fontSize * 0.85)}px "Segoe UI Symbol", "Noto Music", sans-serif`;

  ctx.font = digitFont;
  const digitW = ctx.measureText(parsed.digit).width;
  let accW = 0;
  if (parsed.accidental) {
    ctx.font = accFont;
    accW = ctx.measureText(parsed.accidental).width;
  }
  const totalW = accW + digitW;

  let startX = x;
  if (align === 'right') startX = x - totalW;
  else if (align === 'center') startX = x - totalW / 2;

  // Optical vertical shift: nudge digit slightly away from octave dots so the whole
  // (digit + dots) glyph stays centered while preserving clear white space between digit & dot
  const absOct = Math.min(3, Math.abs(parsed.octDiff));
  const dotR = Math.max(1.25, Math.min(1.55, fontSize * 0.15));
  const dotGap = Math.max(2.3, fontSize * 0.25);
  const dotSpacing = Math.max(3.2, dotR * 2.45);
  const digitHalfCap = fontSize * 0.36; // visual half-height of monospace bold digit

  let digitCenterY = centerY;
  if (parsed.octDiff > 0) {
    digitCenterY = centerY + (absOct === 1 ? 1.8 : 2.6);
  } else if (parsed.octDiff < 0) {
    digitCenterY = centerY - (absOct === 1 ? 1.8 : 2.6);
  }

  ctx.textAlign = 'left';
  if (parsed.accidental) {
    ctx.font = accFont;
    ctx.fillText(parsed.accidental, startX, digitCenterY - 0.4);
  }

  const digitX = startX + accW;
  ctx.font = digitFont;
  ctx.fillText(parsed.digit, digitX, digitCenterY);

  const digitCenterX = digitX + digitW / 2;
  const firstDotDist = digitHalfCap + dotGap + dotR;

  if (parsed.octDiff > 0) {
    for (let i = 0; i < absOct; i++) {
      ctx.beginPath();
      ctx.arc(digitCenterX, digitCenterY - firstDotDist - i * dotSpacing, dotR, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (parsed.octDiff < 0) {
    for (let i = 0; i < absOct; i++) {
      ctx.beginPath();
      ctx.arc(digitCenterX, digitCenterY + firstDotDist + i * dotSpacing, dotR, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
  return totalW;
}

export interface ExternalJianpuDrawResult {
  /** Extra vertical pixels occupied above noteTopY by upper octave dots (0 if none) */
  topDotClearance: number;
  /** Extra vertical pixels occupied below noteBottomY by lower octave dots (0 if none) */
  bottomDotClearance: number;
}

/**
 * Draw a large, uncompressed Jianpu pitch label inside a note bar/square head,
 * placing high octave dots OUTSIDE ABOVE the note top edge and low octave dots
 * OUTSIDE BELOW the note bottom edge in a high-contrast light color with dark outline
 * so dots never blend into dark backgrounds or squeeze the digit (CHG-024, CHG-025).
 */
export function drawNoteJianpuExternalDots(
  ctx: CanvasRenderingContext2D,
  options: {
    x: number;
    noteTopY: number;
    noteBottomY: number;
    maxWidth: number;
    noteName: string;
    digitColor: string;
    dotColor: string;
    dotOutlineColor: string;
    fontSize: number;
    align: 'left' | 'center';
    clipTopY?: number;
    clipBottomY?: number;
  }
): ExternalJianpuDrawResult {
  const {
    x,
    noteTopY,
    noteBottomY,
    maxWidth,
    noteName,
    digitColor,
    dotColor,
    dotOutlineColor,
    fontSize,
    align,
    clipTopY = 0,
    clipBottomY = Number.POSITIVE_INFINITY,
  } = options;

  const parsed = parseNoteNameToJianpu(noteName);
  const centerY = (noteTopY + noteBottomY) / 2 + 0.5;

  ctx.save();
  ctx.textBaseline = 'middle';

  if (!parsed) {
    ctx.font = `700 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillStyle = digitColor;
    ctx.textAlign = align;
    ctx.fillText(noteName, x, centerY, Math.max(6, maxWidth));
    ctx.restore();
    return { topDotClearance: 0, bottomDotClearance: 0 };
  }

  // Fit font smoothly inside narrow/compressed boxes while targeting lyric size (up to 14px)
  const accScale = 0.82;
  let fittedSize = fontSize;
  const measurePair = (sz: number) => {
    ctx.font = `700 ${sz}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    const dw = ctx.measureText(parsed.digit).width;
    let aw = 0;
    if (parsed.accidental) {
      ctx.font = `700 ${Math.max(8, sz * accScale)}px "Segoe UI Symbol", "Noto Music", sans-serif`;
      aw = ctx.measureText(parsed.accidental).width;
    }
    return { dw, aw, tw: dw + aw };
  };

  let metrics = measurePair(fittedSize);
  if (maxWidth > 0 && metrics.tw > maxWidth) {
    fittedSize = Math.max(8, fittedSize * (maxWidth / metrics.tw));
    metrics = measurePair(fittedSize);
  }

  const startX = align === 'center' ? x - metrics.tw / 2 : x;

  // Draw accidental + large crisp digit inside the note
  ctx.fillStyle = digitColor;
  ctx.textAlign = 'left';
  if (parsed.accidental) {
    ctx.font = `700 ${Math.max(8, fittedSize * accScale)}px "Segoe UI Symbol", "Noto Music", sans-serif`;
    ctx.fillText(parsed.accidental, startX, centerY - 0.5);
  }
  const digitX = startX + metrics.aw;
  ctx.font = `700 ${fittedSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.fillText(parsed.digit, digitX, centerY);

  // Draw bright high-contrast octave dots OUTSIDE the note bar (above for high, below for low)
  const digitCenterX = digitX + metrics.dw / 2;
  const absOct = Math.min(3, Math.abs(parsed.octDiff));
  const dotR = 2.1;
  const dotGap = 3.0;
  const dotSpacing = 5.4;

  let topDotClearance = 0;
  let bottomDotClearance = 0;

  if (absOct > 0) {
    ctx.fillStyle = dotColor;
    ctx.strokeStyle = dotOutlineColor;
    ctx.lineWidth = 1.25;

    if (parsed.octDiff > 0) {
      for (let i = 0; i < absOct; i++) {
        const dy = Math.max(clipTopY + dotR + 0.5, noteTopY - dotGap - dotR - i * dotSpacing);
        ctx.beginPath();
        ctx.arc(digitCenterX, dy, dotR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fill();
      }
      topDotClearance = dotGap + (absOct - 1) * dotSpacing + dotR * 2 + 2;
    } else {
      for (let i = 0; i < absOct; i++) {
        const dy = Math.min(
          clipBottomY - dotR - 0.5,
          noteBottomY + dotGap + dotR + i * dotSpacing
        );
        ctx.beginPath();
        ctx.arc(digitCenterX, dy, dotR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fill();
      }
      bottomDotClearance = dotGap + (absOct - 1) * dotSpacing + dotR * 2 + 2;
    }
  }

  ctx.restore();
  return { topDotClearance, bottomDotClearance };
}

