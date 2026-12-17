import type {
  LyricBox,
  PitchBandRect,
  TrackGeometry,
  TrackRenderPayload,
} from '../types/render';
import type { ThemePalette } from '../types/theme';
import { midiNumberToSimpleName } from '../core/parsers/midiParser';
import {
  type IScoreRenderer,
  computeMeasureLayouts,
  desaturateColor,
  drawJianpuPitchText,
  drawMeasureHeaderBar,
  drawNoteJianpuExternalDots,
  drawRoundedRect,
  drawUnifiedLyricBand,
  getNoteBaseFill,
  getNoteBorderColor,
  hexWithAlpha,
  tickToMeasureX,
} from './IScoreRenderer';

const PIANO_KEY_W = 54; // SPEC Section 3.2.B
const RANGE_BAR_W = 4;
const BLACK_KEY_PCS = new Set([1, 3, 6, 8, 10]);

/**
 * Mode B: Classic MIDI Editor (Piano Roll) Renderer (SPEC Section 3.2).
 * - 12-TET semitone rows cropped to song range ±2 (minimum 16 semitones).
 * - 54px vertical piano keyboard on the left with 4px Vocal Range Indicator bar.
 * - White/black key row shading, octave C divider, tonic highlight, note name inside wide bars.
 * - Unified bottom horizontal lyric band.
 */
export class PianoRollRenderer implements IScoreRenderer {
  renderStatic(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    payload: TrackRenderPayload,
    theme: ThemePalette
  ): TrackGeometry {
    ctx.clearRect(0, 0, width, height);

    const gridLeftX = PIANO_KEY_W;
    const gridRightX = Math.max(gridLeftX + 100, width - 12);
    const gridW = gridRightX - gridLeftX;

    const topHeaderH = 26;
    const lyricBandH = payload.maskHideLyrics
      ? 10
      : Math.max(44, Math.min(56, Math.round(height * 0.21)));

    const gridTopY = topHeaderH + 2;
    const lyricBandTopY = height - lyricBandH - 2;
    const gridBottomY = Math.max(gridTopY + 60, lyricBandTopY - 4);
    const gridH = gridBottomY - gridTopY;

    // Semitone range cropping (SPEC 3.2.A + CHG-022):
    // Start with full-song range ±2 (min 16 semitones). If the song's total range is so wide
    // (e.g. > 2 octaves) that semiH would fall below a readable 12px, gracefully crop to the
    // current phrase's active pitch range (±2, min 16 semitones) so note bars remain thick & legible!
    let minMidi = Math.max(0, payload.songMinMidi - 2);
    let maxMidi = Math.min(127, payload.songMaxMidi + 2);
    while (maxMidi - minMidi + 1 < 16) {
      if (maxMidi < 127) maxMidi++;
      if (maxMidi - minMidi + 1 < 16 && minMidi > 0) minMidi--;
      if (minMidi === 0 && maxMidi === 127) break;
    }

    const fullSongSemiH = gridH / (maxMidi - minMidi + 1);
    if (!payload.isEmpty && fullSongSemiH < 12) {
      let phMin = Number.POSITIVE_INFINITY;
      let phMax = Number.NEGATIVE_INFINITY;
      for (const m of payload.measures) {
        for (const s of m.slices) {
          if (s.isRap) continue;
          if (s.effectiveMidi < phMin) phMin = s.effectiveMidi;
          if (s.effectiveMidi > phMax) phMax = s.effectiveMidi;
        }
      }
      if (Number.isFinite(phMin) && Number.isFinite(phMax)) {
        minMidi = Math.max(0, phMin - 2);
        maxMidi = Math.min(127, phMax + 2);
        while (maxMidi - minMidi + 1 < 16) {
          if (maxMidi < 127) maxMidi++;
          if (maxMidi - minMidi + 1 < 16 && minMidi > 0) minMidi--;
          if (minMidi === 0 && maxMidi === 127) break;
        }
      }
    }

    const totalSemis = maxMidi - minMidi + 1;
    const semiH = gridH / totalSemis;

    const midiRects = new Map<number, PitchBandRect>();
    for (let midi = maxMidi; midi >= minMidi; midi--) {
      const idx = maxMidi - midi;
      const top = gridTopY + idx * semiH;
      midiRects.set(midi, {
        top,
        bottom: top + semiH,
        height: semiH,
        centerY: top + semiH / 2,
      });
    }

    const measureLayouts = computeMeasureLayouts(payload, gridLeftX, gridW, false);
    const lyricBoxes: LyricBox[] = [];

    // 1. Semitone grid rows (white vs black shading + tonic highlight + C octave divider)
    for (let midi = maxMidi; midi >= minMidi; midi--) {
      const r = midiRects.get(midi)!;
      const pc = ((midi % 12) + 12) % 12;
      const isBlack = BLACK_KEY_PCS.has(pc);

      if (measureLayouts.length === 0) {
        ctx.fillStyle = isBlack ? theme.lineTrackBackground : theme.spaceTrackBackground;
        ctx.fillRect(gridLeftX, r.top, gridW, r.height + 0.3);
      } else {
        for (const ml of measureLayouts) {
          let rowColor = isBlack ? theme.lineTrackBackground : theme.spaceTrackBackground;
          if (ml.isPickup) {
            rowColor = desaturateColor(rowColor, 0.88, 0.78);
          }
          ctx.fillStyle = rowColor;
          ctx.fillRect(ml.left, r.top, ml.width + 0.3, r.height + 0.3);

          // Tonic highlight tint (consistent high-visibility tonic anchor, CHG-001)
          if (pc === ml.tonicPitchClass) {
            ctx.fillStyle = hexWithAlpha(theme.tonicHighlightBackground, ml.isPickup ? 0.38 : 0.62);
            ctx.fillRect(ml.left, r.top, ml.width + 0.3, r.height + 0.3);
          }
        }
      }

      // Horizontal semitone border (stronger below every C note)
      const isC = pc === 0;
      ctx.strokeStyle = isC
        ? hexWithAlpha(theme.staffLineColor, 0.75)
        : hexWithAlpha(theme.beatLineColor, 0.65);
      ctx.lineWidth = isC ? 1.25 : 0.75;
      const lineY = Math.round(r.bottom) + 0.5;
      ctx.beginPath();
      ctx.moveTo(gridLeftX, lineY);
      ctx.lineTo(gridRightX, lineY);
      ctx.stroke();
    }

    // 2. Vertical beat lines & barlines
    ctx.save();
    for (const ml of measureLayouts) {
      const wholeBeats = Math.ceil(ml.beatsInDisplay);
      ctx.strokeStyle = theme.beatLineColor;
      ctx.lineWidth = 1;
      for (let b = 1; b < wholeBeats; b++) {
        const bx = ml.noteAreaLeft + (b / ml.beatsInDisplay) * ml.noteAreaWidth;
        if (bx > ml.noteAreaLeft + 2 && bx < ml.right - 2) {
          ctx.beginPath();
          ctx.moveTo(Math.round(bx) + 0.5, gridTopY);
          ctx.lineTo(Math.round(bx) + 0.5, gridBottomY);
          ctx.stroke();
        }
      }

      ctx.strokeStyle = theme.barlineColor;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(Math.round(ml.left) + 0.5, gridTopY);
      ctx.lineTo(Math.round(ml.left) + 0.5, gridBottomY);
      ctx.stroke();
    }

    ctx.strokeStyle = theme.barlineColor;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(Math.round(gridRightX) + 0.5, gridTopY);
    ctx.lineTo(Math.round(gridRightX) + 0.5, gridBottomY);
    ctx.stroke();
    ctx.restore();

    // 3. Left Vertical Piano Keyboard (4px range bar + 50px keys)
    ctx.fillStyle = theme.keySigColumnBackground;
    ctx.fillRect(0, 0, PIANO_KEY_W, height);

    const keyX = RANGE_BAR_W;
    const keyW = PIANO_KEY_W - RANGE_BAR_W;

    for (let midi = maxMidi; midi >= minMidi; midi--) {
      const r = midiRects.get(midi)!;
      const pc = ((midi % 12) + 12) % 12;
      const isBlack = BLACK_KEY_PCS.has(pc);

      // Key fill (white vs dark black key — plain right-side C text removed to avoid duplication, CHG-017)
      ctx.fillStyle = isBlack
        ? (theme.isLight ? '#3B2E24' : '#111827')
        : (theme.isLight ? '#FFFDF9' : '#CBD5E1');
      ctx.fillRect(keyX, r.top + 0.5, keyW - 1, Math.max(1, r.height - 1));

      if (isBlack) {
        // Subtle 3D bevel on black key
        ctx.fillStyle = theme.isLight ? '#4E3E31' : '#1F2937';
        ctx.fillRect(keyX, r.top + 1, Math.max(4, keyW * 0.65), Math.max(1, r.height - 2));
      }
    }

    // 4. Vocal Range Indicator bar (leftmost 4px) + unified dark-pill pitch badges (CHG-017):
    // Keeps dark pill badges cleanly on the keyboard without duplicate plain text on the right.
    const highRect = midiRects.get(Math.min(maxMidi, payload.songMaxMidi));
    const lowRect = midiRects.get(Math.max(minMidi, payload.songMinMidi));
    if (highRect && lowRect) {
      ctx.fillStyle = theme.accentColor;
      ctx.fillRect(0, highRect.top, RANGE_BAR_W, Math.max(2, lowRect.bottom - highRect.top));
    }

    const drawKeyboardPill = (midi: number, y: number, isRangeExtreme: boolean) => {
      const name = midiNumberToSimpleName(midi);
      const oct = Math.floor(midi / 12) - 1;
      const absOctDiff = Math.abs(oct - 4);
      const isJianpu = payload.lineLabelMode === 'jianpu';
      const tagFontSize = isJianpu ? 8.5 : 9;
      const tagH = isJianpu ? (absOctDiff >= 2 ? 22 : absOctDiff === 1 ? 18 : 14) : 13;
      const pillW = Math.min(keyW - 4, isJianpu ? 28 : 30);

      ctx.save();
      ctx.fillStyle = hexWithAlpha(theme.outerBackground, isRangeExtreme ? 0.92 : 0.78);
      drawRoundedRect(ctx, RANGE_BAR_W + 2, y - tagH / 2, pillW, tagH, 3);
      ctx.fill();

      if (isRangeExtreme) {
        ctx.strokeStyle = hexWithAlpha(theme.accentColor, 0.7);
        ctx.lineWidth = 0.9;
        ctx.stroke();
      }

      const textColor = isRangeExtreme ? theme.accentColor : theme.textPrimary;
      if (isJianpu) {
        drawJianpuPitchText(
          ctx,
          RANGE_BAR_W + 2 + pillW / 2,
          y,
          name,
          textColor,
          tagFontSize,
          'center'
        );
      } else {
        ctx.font = `700 ${tagFontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
        ctx.fillStyle = textColor;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(name, RANGE_BAR_W + 2 + pillW / 2, y + 0.5);
      }
      ctx.restore();
    };

    // Draw dark pills for C octave references (skipping any within ±1 semitone of visible range extremes)
    const visibleHighMidi = Math.min(maxMidi, payload.songMaxMidi);
    const visibleLowMidi = Math.max(minMidi, payload.songMinMidi);
    const showHighTag = payload.songMaxMidi >= minMidi && payload.songMaxMidi <= maxMidi;
    const showLowTag = payload.songMinMidi >= minMidi && payload.songMinMidi <= maxMidi;

    for (let midi = maxMidi; midi >= minMidi; midi--) {
      if (((midi % 12) + 12) % 12 !== 0) continue;
      if (
        !payload.isEmpty &&
        ((showHighTag && Math.abs(midi - payload.songMaxMidi) <= 1) ||
          (showLowTag && Math.abs(midi - payload.songMinMidi) <= 1))
      ) {
        continue;
      }
      const r = midiRects.get(midi);
      if (r) drawKeyboardPill(midi, r.centerY, false);
    }

    // Draw highlighted dark pills for visible song range extremes
    if (!payload.isEmpty) {
      if (showHighTag) {
        const hr = midiRects.get(visibleHighMidi);
        if (hr) drawKeyboardPill(payload.songMaxMidi, hr.centerY, true);
      }
      if (showLowTag && payload.songMinMidi !== payload.songMaxMidi) {
        const lr = midiRects.get(visibleLowMidi);
        if (lr) drawKeyboardPill(payload.songMinMidi, lr.centerY, true);
      }
    }

    // Keyboard right border
    ctx.strokeStyle = theme.barlineColor;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(Math.round(gridLeftX) + 0.5, gridTopY);
    ctx.lineTo(Math.round(gridLeftX) + 0.5, gridBottomY);
    ctx.stroke();

    // 5. Top bar numbers & BPM markers
    drawMeasureHeaderBar(ctx, measureLayouts, 2, theme);

    // 6. MIDI Note Bars (hidden when maskHidePitch is ON)
    if (!payload.isEmpty && !payload.maskHidePitch) {
      const noteBarH = Math.max(5, semiH - 1.5);
      const noteRadius = Math.min(4, noteBarH / 2);

      for (const ml of measureLayouts) {
        for (const slice of ml.slices) {
          const clampedMidi = Math.max(minMidi, Math.min(maxMidi, slice.effectiveMidi));
          const r = midiRects.get(clampedMidi);
          if (!r) continue;

          const nx1 = tickToMeasureX(slice.startTick, ml);
          const nx2 = Math.max(nx1 + 4, tickToMeasureX(slice.endTick, ml));
          const nw = Math.max(4, nx2 - nx1);
          const ny = r.centerY - noteBarH / 2;

          ctx.save();
          drawRoundedRect(ctx, nx1, ny, nw, noteBarH, noteRadius);
          ctx.fillStyle = getNoteBaseFill(slice, theme);
          ctx.fill();

          ctx.strokeStyle = getNoteBorderColor(slice, theme);
          ctx.lineWidth = slice.isRap ? 1.2 : 1.0;
          if (slice.isRap) {
            ctx.setLineDash([3, 2]);
          }
          ctx.stroke();

          // Print note name inside wide bars (> 20px) in English or lyric-sized Jianpu + external dots (CHG-024)
          if (nw > 20 && noteBarH >= 8 && !slice.isGhost && !slice.tiedFromPrev) {
            const labelColor = slice.isRap
              ? theme.textPrimary
              : (theme.noteTextColor ?? '#0B1320');
            if (payload.lineLabelMode === 'jianpu' && !slice.isRap) {
              const targetFont = Math.min(14, Math.max(10, noteBarH * 0.88));
              drawNoteJianpuExternalDots(ctx, {
                x: nx1 + 5,
                noteTopY: ny,
                noteBottomY: ny + noteBarH,
                maxWidth: Math.max(8, nw - 8),
                noteName: slice.noteName,
                digitColor: labelColor,
                dotColor: theme.noteBorder,
                dotOutlineColor: theme.outerBackground,
                fontSize: targetFont,
                align: 'left',
                clipTopY: gridTopY,
                clipBottomY: gridBottomY,
              });
            } else {
              const engFont = Math.max(9, Math.min(14, noteBarH * 0.82));
              ctx.font = `700 ${engFont}px ui-monospace, SFMono-Regular, Menlo, monospace`;
              ctx.fillStyle = labelColor;
              ctx.textAlign = 'left';
              ctx.textBaseline = 'middle';
              ctx.fillText(slice.noteName, nx1 + 4, r.centerY + 0.5, nw - 6);
            }
          }
          ctx.restore();

          // Tie indicator for cross-measure tied notes
          if (slice.tiedToNext && !slice.isGhost) {
            ctx.save();
            ctx.strokeStyle = theme.tieColor;
            ctx.lineWidth = 1.5;
            const arcStartX = Math.max(nx1 + 2, nx2 - Math.min(10, nw * 0.35));
            const arcEndX = Math.min(gridRightX, nx2 + 6);
            ctx.beginPath();
            ctx.moveTo(arcStartX, ny - 1);
            ctx.quadraticCurveTo((arcStartX + arcEndX) / 2, ny - 5.5, arcEndX, ny - 1);
            ctx.stroke();
            ctx.restore();
          }
        }
      }
    }

    // 7. Unified bottom horizontal lyric band
    if (!payload.isEmpty && !payload.maskHideLyrics) {
      ctx.save();
      ctx.strokeStyle = hexWithAlpha(theme.borderColor, 0.5);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(gridLeftX, Math.round(lyricBandTopY) + 0.5);
      ctx.lineTo(gridRightX, Math.round(lyricBandTopY) + 0.5);
      ctx.stroke();
      ctx.restore();

      drawUnifiedLyricBand(
        ctx,
        measureLayouts,
        lyricBandTopY,
        lyricBandH,
        gridLeftX,
        gridRightX,
        theme,
        payload.maskHideLyrics,
        payload.maskHideRuby,
        lyricBoxes
      );
    }

    return {
      viewMode: 'pianoRoll',
      width,
      height,
      gridLeftX,
      gridRightX,
      gridTopY,
      gridBottomY,
      pianoKeyWidth: PIANO_KEY_W,
      pianoMinMidi: minMidi,
      pianoMaxMidi: maxMidi,
      stepRects: new Map(),
      midiRects,
      measures: measureLayouts,
      lyricBoxes,
    };
  }
}
