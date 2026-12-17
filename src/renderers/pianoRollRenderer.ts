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

    const topHeaderH = 22;
    const lyricBandH = payload.maskHideLyrics
      ? 10
      : Math.max(44, Math.min(56, Math.round(height * 0.21)));

    const gridTopY = topHeaderH + 2;
    const lyricBandTopY = height - lyricBandH - 2;
    const gridBottomY = Math.max(gridTopY + 60, lyricBandTopY - 4);
    const gridH = gridBottomY - gridTopY;

    // Semitone range cropping (SPEC Section 3.2.A: songMinMidi - 2 .. songMaxMidi + 2, min 16 semis)
    let minMidi = Math.max(0, payload.songMinMidi - 2);
    let maxMidi = Math.min(127, payload.songMaxMidi + 2);
    while (maxMidi - minMidi + 1 < 16) {
      if (maxMidi < 127) maxMidi++;
      if (maxMidi - minMidi + 1 < 16 && minMidi > 0) minMidi--;
      if (minMidi === 0 && maxMidi === 127) break;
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
    const keyFontSize = Math.max(8, Math.min(10, semiH * 0.78));

    for (let midi = maxMidi; midi >= minMidi; midi--) {
      const r = midiRects.get(midi)!;
      const pc = ((midi % 12) + 12) % 12;
      const isBlack = BLACK_KEY_PCS.has(pc);
      const isC = pc === 0;

      // Key fill (white vs dark black key)
      ctx.fillStyle = isBlack ? '#111827' : '#CBD5E1';
      ctx.fillRect(keyX, r.top + 0.5, keyW - 1, Math.max(1, r.height - 1));

      if (isBlack) {
        // Subtle 3D bevel on black key
        ctx.fillStyle = '#1F2937';
        ctx.fillRect(keyX, r.top + 1, Math.max(4, keyW * 0.65), Math.max(1, r.height - 2));
      }

      // Octave label on every C key (supports both English C4 and Jianpu 1 with octave dots, CHG-006)
      if (isC) {
        const oct = Math.floor(midi / 12) - 1;
        const cName = `C${oct}`;
        if (payload.lineLabelMode === 'jianpu') {
          drawJianpuPitchText(
            ctx,
            PIANO_KEY_W - 6,
            r.centerY + 0.5,
            cName,
            '#0F172A',
            Math.max(7.5, Math.min(9.5, keyFontSize)),
            'right'
          );
        } else {
          ctx.save();
          ctx.font = `700 ${keyFontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
          ctx.fillStyle = '#0F172A';
          ctx.textAlign = 'right';
          ctx.textBaseline = 'middle';
          ctx.fillText(cName, PIANO_KEY_W - 4, r.centerY + 0.5);
          ctx.restore();
        }
      }
    }

    // 4. Vocal Range Indicator bar (leftmost 4px) + extreme pitch badges (SPEC 3.2.B + CHG-006)
    const highRect = midiRects.get(Math.min(maxMidi, payload.songMaxMidi));
    const lowRect = midiRects.get(Math.max(minMidi, payload.songMinMidi));
    if (highRect && lowRect) {
      ctx.fillStyle = theme.accentColor;
      ctx.fillRect(0, highRect.top, RANGE_BAR_W, Math.max(2, lowRect.bottom - highRect.top));

      // Extreme note labels (e.g. G5 / E3 or Jianpu equivalent) when non-empty
      if (!payload.isEmpty) {
        ctx.save();
        const drawRangeTag = (midi: number, y: number) => {
          const name = midiNumberToSimpleName(midi);
          const tagFontSize = 8.5;
          ctx.font = `700 ${tagFontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
          const tw =
            payload.lineLabelMode === 'jianpu'
              ? Math.max(16, ctx.measureText(name).width + 2)
              : ctx.measureText(name).width + 4;
          const tagH = payload.lineLabelMode === 'jianpu' ? 14 : 11;
          ctx.fillStyle = hexWithAlpha(theme.outerBackground, 0.88);
          drawRoundedRect(ctx, RANGE_BAR_W + 1, y - tagH / 2, tw, tagH, 2);
          ctx.fill();

          if (payload.lineLabelMode === 'jianpu') {
            drawJianpuPitchText(
              ctx,
              RANGE_BAR_W + 1 + tw / 2,
              y + 0.5,
              name,
              theme.accentColor,
              tagFontSize,
              'center'
            );
          } else {
            ctx.fillStyle = theme.accentColor;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText(name, RANGE_BAR_W + 3, y + 0.5);
          }
        };

        drawRangeTag(payload.songMaxMidi, highRect.centerY);
        if (payload.songMinMidi !== payload.songMaxMidi) {
          drawRangeTag(payload.songMinMidi, lowRect.centerY);
        }
        ctx.restore();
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
      const noteBarH = Math.max(4, semiH - 2);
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

          // Print note name inside wide bars (> 26px) in English or Jianpu format (SPEC 3.2.D + CHG-006)
          if (nw > 26 && noteBarH >= 9 && !slice.isGhost && !slice.tiedFromPrev) {
            const fontSize = Math.max(8, Math.min(10.5, noteBarH * 0.68));
            const labelColor = slice.isRap ? theme.textPrimary : '#0B1320';
            if (payload.lineLabelMode === 'jianpu' && !slice.isRap) {
              drawJianpuPitchText(
                ctx,
                nx1 + 4,
                r.centerY + 0.5,
                slice.noteName,
                labelColor,
                fontSize,
                'left'
              );
            } else {
              ctx.font = `700 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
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
