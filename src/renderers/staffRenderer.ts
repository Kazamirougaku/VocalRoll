import type {
  LyricBox,
  PitchBandRect,
  TrackGeometry,
  TrackRenderPayload,
} from '../types/render';
import type { LineLabelMode, StaffLyricPlacement } from '../types/state';
import type { ThemePalette } from '../types/theme';
import { accidentalKindToSymbol } from '../core/theory/accidentalEngine';
import { staffStepToLetterOctave } from '../core/theory/lineOfFifths';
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

const TREBLE_LINE_SET = new Set<number>([2, 4, 6, 8, 10]); // E4, G4, B4, D5, F5
const BASS_LINE_SET = new Set<number>([-10, -8, -6, -4, -2]); // G2, B2, D3, F3, A3

const LABEL_COL_W = 36;
const KEY_COL_W = 22;
const LEFT_TOTAL_W = LABEL_COL_W + KEY_COL_W; // 58px (SPEC Section 3.1.C)

/**
 * Draw Jianpu number + Canvas-drawn solid octave dots with generous gap & optical centering
 * avoiding OS font combining-mark misalignment or dot-digit crowding (SPEC 3.1.C, CHG-017).
 */
function drawJianpuLabel(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  staffStep: number,
  color: string,
  fontSize: number
): void {
  const { step, octave } = staffStepToLetterOctave(staffStep);
  drawJianpuPitchText(ctx, centerX, centerY, `${step}${octave}`, color, fontSize, 'center');
}

function drawPitchLineLabel(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  staffStep: number,
  mode: LineLabelMode,
  color: string,
  noteHeight: number
): void {
  const fontSize =
    mode === 'jianpu'
      ? Math.max(8, Math.min(10.5, noteHeight * 0.42))
      : Math.max(8.5, Math.min(11, noteHeight * 0.52));
  if (mode === 'jianpu') {
    drawJianpuLabel(ctx, centerX, centerY, staffStep, color, fontSize);
    return;
  }
  const { step, octave } = staffStepToLetterOctave(staffStep);
  ctx.save();
  ctx.fillStyle = color;
  ctx.font = `700 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${step}${octave}`, centerX, centerY);
  ctx.restore();
}

type ResolvedLyricZone =
  | { kind: 'bottom' }
  | { kind: 'top' }
  | { kind: 'c4-below-treble' }
  | { kind: 'c4-above-bass' };

/**
 * Resolve StaffLyricPlacement ('bottom' | 'top' | 'smart') per SPEC Section 3.1.E.
 */
function resolveLyricZone(
  placement: StaffLyricPlacement,
  songMinStep: number,
  songMaxStep: number
): ResolvedLyricZone {
  if (placement === 'bottom') return { kind: 'bottom' };
  if (placement === 'top') return { kind: 'top' };

  // Smart mode:
  // Case 1: Song does NOT cross C4
  if (songMinStep >= 1) {
    return { kind: 'c4-below-treble' };
  }
  if (songMaxStep <= -1) {
    return { kind: 'c4-above-bass' };
  }

  // Case 2: Song crosses C4 -> compare treble overflow above F5(10) vs bass below G2(-10)
  const trebleExcess = Math.max(0, songMaxStep - 10);
  const bassExcess = Math.max(0, -10 - songMinStep);
  if (bassExcess > trebleExcess || songMinStep + songMaxStep < -2) {
    return { kind: 'top' };
  }
  return { kind: 'bottom' };
}

/**
 * Mode A: Classical Five-Line Staff + Bar Notes Renderer (SPEC Section 3.1).
 * - Fixed note bar height H; 1 StaffStep = H; distance between adjacent staff lines = 2H.
 * - C4 dashed anchor line, ledger lines, English/Jianpu line pitch labels, single-column key sigs.
 * - 3 unified lyric band placements ('bottom' | 'top' | 'smart').
 */
export class StaffRenderer implements IScoreRenderer {
  renderStatic(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    payload: TrackRenderPayload,
    theme: ThemePalette
  ): TrackGeometry {
    ctx.clearRect(0, 0, width, height);

    const gridLeftX = LEFT_TOTAL_W;
    const gridRightX = Math.max(gridLeftX + 100, width - 12);
    const gridW = gridRightX - gridLeftX;

    const topHeaderH = 26;
    const lyricBandH = payload.maskHideLyrics
      ? 10
      : Math.max(44, Math.min(56, Math.round(height * 0.21)));

    const lyricZone = resolveLyricZone(
      payload.staffLyricPlacement,
      payload.songMinStep,
      payload.songMaxStep
    );

    // Dynamic visible diatonic step cropping based on song range (CHG-002),
    // then expand upward & downward to fill the entire remaining staff area (CHG-010).
    let baseMinStep: number;
    let baseMaxStep: number;
    if (payload.isEmpty) {
      baseMinStep = 1; // D4
      baseMaxStep = 11; // G5
    } else {
      baseMinStep = payload.songMinStep - 2;
      baseMaxStep = payload.songMaxStep + 2;
      const minSpan = 11;
      while (baseMaxStep - baseMinStep + 1 < minSpan) {
        baseMaxStep += 1;
        if (baseMaxStep - baseMinStep + 1 < minSpan) {
          baseMinStep -= 1;
        }
      }
    }

    if (lyricZone.kind === 'c4-below-treble' || lyricZone.kind === 'c4-above-bass') {
      baseMinStep = Math.min(baseMinStep, 0);
      baseMaxStep = Math.max(baseMaxStep, 0);
    }

    // Partition vertical space between header, staff area, and unified lyric band
    let staffAreaTop = topHeaderH + 4;
    let staffAreaBottom = height - 6;
    let lyricBandTopY = height - lyricBandH - 2;

    if (lyricZone.kind === 'bottom' || lyricZone.kind === 'c4-below-treble') {
      lyricBandTopY = height - lyricBandH - 2;
      staffAreaBottom = lyricBandTopY - 4;
    } else if (lyricZone.kind === 'top' || lyricZone.kind === 'c4-above-bass') {
      lyricBandTopY = topHeaderH + 2;
      staffAreaTop = lyricBandTopY + lyricBandH + 4;
      staffAreaBottom = height - 6;
    }

    const staffAreaH = Math.max(48, staffAreaBottom - staffAreaTop);
    const baseVisibleSteps = Math.max(1, baseMaxStep - baseMinStep + 1);
    const songRequiredSteps = payload.isEmpty
      ? 9
      : Math.max(1, payload.songMaxStep - payload.songMinStep + 3);

    // Core geometry formula (CHG-009 + CHG-012 + CHG-013):
    // Distance between two adjacent staff lines = H (1 note height), 1 StaffStep = H / 2.
    // Scaled up by 5/4 (1.25x) and snapped to exact integer pixels so staff lines,
    // square noteheads, and 2/3-alpha tails align flush to the exact pixel!
    const rawStepSpacing = Math.min(
      13.125, // 10.5 * 5/4 => H up to ~26px
      (staffAreaH / (baseVisibleSteps + 1)) * 1.25,
      staffAreaH / (songRequiredSteps + 1)
    );
    const stepSpacing = Math.max(5, Math.round(rawStepSpacing));
    const H = stepSpacing * 2;

    // Anchor song's natural center to an integer pixel midpoint of staffArea,
    // then expand visMaxStep / visMinStep to fill all remaining vertical space (CHG-010).
    const baseMidStep = Math.round((baseMinStep + baseMaxStep) / 2);
    const areaMidY = Math.round(staffAreaTop + staffAreaH / 2);
    const stepToCenterY = (step: number) => areaMidY - (step - baseMidStep) * stepSpacing;

    let visMaxStep = baseMaxStep;
    while (stepToCenterY(visMaxStep + 1) - stepSpacing * 0.5 >= staffAreaTop) {
      visMaxStep += 1;
    }
    let visMinStep = baseMinStep;
    while (stepToCenterY(visMinStep - 1) + stepSpacing * 0.5 <= staffAreaBottom) {
      visMinStep -= 1;
    }

    const gridTopY = Math.max(Math.floor(staffAreaTop), stepToCenterY(visMaxStep) - stepSpacing);
    const gridBottomY = Math.min(Math.ceil(staffAreaBottom), stepToCenterY(visMinStep) + stepSpacing);
    const totalStaffH = Math.max(1, gridBottomY - gridTopY);

    // Build exact step -> Y geometry map aligned to the 0.5px staff-line centerline system:
    // Staff lines sit at centerY (integer + 0.5), so space notes (e.g. D4) span [E4_line .. C4_line]
    // and line notes (e.g. E4) center symmetrically on E4_line to sub-pixel precision (CHG-013).
    const stepRects = new Map<number, PitchBandRect>();
    for (let step = visMaxStep; step >= visMinStep; step--) {
      const centerY = stepToCenterY(step) + 0.5;
      stepRects.set(step, {
        top: centerY - stepSpacing,
        bottom: centerY + stepSpacing,
        height: H,
        centerY,
      });
    }

    // Refine smart C4 lyric band vertical anchor to sit right next to C4 when in C4 corridor
    if (!payload.maskHideLyrics) {
      const c4Rect = stepRects.get(0);
      if (lyricZone.kind === 'c4-below-treble' && c4Rect) {
        lyricBandTopY = Math.min(height - lyricBandH - 2, Math.max(c4Rect.centerY + 4, gridBottomY - stepSpacing));
      } else if (lyricZone.kind === 'c4-above-bass' && c4Rect) {
        lyricBandTopY = Math.max(topHeaderH + 2, Math.min(c4Rect.centerY - lyricBandH - 4, gridTopY - lyricBandH + stepSpacing));
      }
    }

    const measureLayouts = computeMeasureLayouts(payload, gridLeftX, gridW, true);
    const lyricBoxes: LyricBox[] = [];

    // 1. Left column background (0 .. gridLeftX)
    ctx.fillStyle = theme.keySigColumnBackground;
    ctx.fillRect(0, 0, gridLeftX, height);

    // Subtle divider between line-pitch label col and key-sig col
    ctx.strokeStyle = hexWithAlpha(theme.borderColor, 0.55);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(LABEL_COL_W + 0.5, 0);
    ctx.lineTo(LABEL_COL_W + 0.5, height);
    ctx.stroke();

    // 2a. Neutral alternating track backdrop (clipped cleanly to gridTopY..gridBottomY)
    ctx.save();
    ctx.beginPath();
    ctx.rect(LABEL_COL_W, gridTopY, KEY_COL_W + gridW, totalStaffH);
    ctx.clip();

    if (measureLayouts.length === 0) {
      ctx.fillStyle = hexWithAlpha(theme.spaceTrackBackground, 0.45);
      ctx.fillRect(LABEL_COL_W, gridTopY, KEY_COL_W + gridW, totalStaffH);
    } else {
      ctx.fillStyle = hexWithAlpha(theme.spaceTrackBackground, 0.45);
      ctx.fillRect(LABEL_COL_W, gridTopY, KEY_COL_W, totalStaffH);
      for (const ml of measureLayouts) {
        ctx.fillStyle = ml.isPickup
          ? desaturateColor(theme.lineTrackBackground, 0.88, 0.78)
          : hexWithAlpha(theme.spaceTrackBackground, 0.45);
        ctx.fillRect(ml.left, gridTopY, ml.width + 0.3, totalStaffH);
      }
    }

    // Subtle darker tint on odd-indexed spaces so spaces remain gently legible
    for (let step = visMaxStep; step >= visMinStep; step--) {
      if (Math.abs(step) % 2 === 1 && ((Math.floor((step - 1) / 2) % 2) + 2) % 2 === 1) {
        const r = stepRects.get(step)!;
        ctx.fillStyle = hexWithAlpha(theme.lineTrackBackground, 0.32);
        ctx.fillRect(LABEL_COL_W, r.top, KEY_COL_W + gridW, r.height);
      }
    }

    // 2b. High-visibility Tonic track highlight spanning exact note track height H (CHG-001 + CHG-009)
    for (let step = visMaxStep; step >= visMinStep; step--) {
      const r = stepRects.get(step)!;
      const mod7 = ((step % 7) + 7) % 7;

      // Key-signature column tonic band
      if (!payload.isEmpty && mod7 === payload.tonicStepMod7) {
        ctx.fillStyle = hexWithAlpha(theme.tonicHighlightBackground, 0.72);
        ctx.fillRect(LABEL_COL_W, r.top, KEY_COL_W, r.height);
      }

      // Measure grid tonic band (follows per-measure inline modulations)
      for (const ml of measureLayouts) {
        if (mod7 === ml.tonicStepMod7) {
          const tonicBase = ml.isPickup
            ? desaturateColor(theme.tonicHighlightBackground, 0.65, 0.75)
            : theme.tonicHighlightBackground;
          ctx.fillStyle = hexWithAlpha(tonicBase, ml.isPickup ? 0.55 : 0.76);
          ctx.fillRect(ml.left, r.top, ml.width + 0.3, r.height);
        }
      }
    }
    ctx.restore();

    // 3. Draw vertical beat lines & barlines
    ctx.save();
    for (let i = 0; i < measureLayouts.length; i++) {
      const ml = measureLayouts[i];

      // Beat subdivisions inside note area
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

      // Measure left barline
      ctx.strokeStyle = theme.barlineColor;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(Math.round(ml.left) + 0.5, gridTopY);
      ctx.lineTo(Math.round(ml.left) + 0.5, gridBottomY);
      ctx.stroke();

      // Inline modulation block (double thin barline + single-column new key / naturals)
      if (ml.inlineKeyBlockW > 0) {
        ctx.fillStyle = hexWithAlpha(theme.keySigColumnBackground, 0.85);
        ctx.fillRect(ml.left + 1, gridTopY, ml.inlineKeyBlockW - 1, totalStaffH);

        ctx.strokeStyle = theme.barlineColor;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(Math.round(ml.left + 3) + 0.5, gridTopY);
        ctx.lineTo(Math.round(ml.left + 3) + 0.5, gridBottomY);
        ctx.moveTo(Math.round(ml.noteAreaLeft) + 0.5, gridTopY);
        ctx.lineTo(Math.round(ml.noteAreaLeft) + 0.5, gridBottomY);
        ctx.stroke();

        const symX = ml.left + 3 + (ml.inlineKeyBlockW - 3) / 2;
        const symFontSize = Math.max(9.5, Math.min(13.5, H * 0.78));
        ctx.font = `700 ${symFontSize}px "Segoe UI Symbol", "Noto Music", serif`;
        ctx.fillStyle = theme.keySigSymbolColor;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const ks of ml.inlineKeyBlockSymbols) {
          const r = stepRects.get(ks.step);
          if (r) {
            ctx.fillText(ks.symbol, symX, r.centerY + 0.5);
          }
        }
      }
    }

    // Closing right barline
    ctx.strokeStyle = theme.barlineColor;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(Math.round(gridRightX) + 0.5, gridTopY);
    ctx.lineTo(Math.round(gridRightX) + 0.5, gridBottomY);
    ctx.stroke();
    ctx.restore();

    // 4. Draw full-height staff lines across all visible even steps (CHG-010):
    // - Treble (E4..F5) & Bass (G2..A3) => solid lines
    // - C4 (step 0) => accented dashed line
    // - All outer steps above F5 or below G2 => dashed extension lines
    const drawnSolidLines: number[] = [];
    const drawnDashedOuterLines: number[] = [];
    let hasVisibleC4 = false;

    ctx.save();
    for (let step = visMaxStep; step >= visMinStep; step--) {
      if (Math.abs(step) % 2 !== 0) continue;
      const r = stepRects.get(step);
      if (!r) continue;
      const y = r.centerY;

      if (TREBLE_LINE_SET.has(step) || BASS_LINE_SET.has(step)) {
        ctx.save();
        ctx.strokeStyle = theme.staffLineColor;
        ctx.lineWidth = 1.15;
        ctx.beginPath();
        ctx.moveTo(LABEL_COL_W, y);
        ctx.lineTo(gridRightX, y);
        ctx.stroke();
        ctx.restore();
        drawnSolidLines.push(step);
      } else if (step === 0) {
        ctx.save();
        ctx.strokeStyle = hexWithAlpha(theme.accentColor, 0.72);
        ctx.lineWidth = 1.15;
        ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ctx.moveTo(LABEL_COL_W, y);
        ctx.lineTo(gridRightX, y);
        ctx.stroke();
        ctx.restore();
        hasVisibleC4 = true;
      } else {
        ctx.save();
        ctx.strokeStyle = hexWithAlpha(theme.staffLineColor, 0.62);
        ctx.lineWidth = 1.05;
        ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ctx.moveTo(LABEL_COL_W, y);
        ctx.lineTo(gridRightX, y);
        ctx.stroke();
        ctx.restore();
        drawnDashedOuterLines.push(step);
      }
    }
    ctx.restore();

    // 5. Left column: Line pitch labels (0..36px) & Single-column key signature (36..58px)
    const labelCenterX = LABEL_COL_W / 2;
    for (const lineStep of drawnSolidLines) {
      const r = stepRects.get(lineStep);
      if (r) {
        drawPitchLineLabel(
          ctx,
          labelCenterX,
          r.centerY,
          lineStep,
          payload.lineLabelMode,
          theme.textMuted,
          H
        );
      }
    }
    for (const lineStep of drawnDashedOuterLines) {
      const r = stepRects.get(lineStep);
      if (r) {
        drawPitchLineLabel(
          ctx,
          labelCenterX,
          r.centerY,
          lineStep,
          payload.lineLabelMode,
          hexWithAlpha(theme.textMuted, 0.72),
          H
        );
      }
    }
    if (hasVisibleC4) {
      const r = stepRects.get(0);
      if (r) {
        drawPitchLineLabel(
          ctx,
          labelCenterX,
          r.centerY,
          0,
          payload.lineLabelMode,
          theme.accentColor,
          H
        );
      }
    }

    // Single-column full-octave key signature symbols
    if (!payload.isEmpty && payload.keySigSymbols.length > 0) {
      const symX = LABEL_COL_W + KEY_COL_W / 2;
      const symFontSize = Math.max(9.5, Math.min(13.5, H * 0.78));
      ctx.save();
      ctx.font = `700 ${symFontSize}px "Segoe UI Symbol", "Noto Music", serif`;
      ctx.fillStyle = theme.keySigSymbolColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const ks of payload.keySigSymbols) {
        const r = stepRects.get(ks.step);
        if (r) {
          ctx.fillText(ks.symbol, symX, r.centerY + 0.5);
        }
      }
      ctx.restore();
    }

    // Separator between key-sig column and bar 1
    ctx.strokeStyle = theme.barlineColor;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(Math.round(gridLeftX) + 0.5, gridTopY);
    ctx.lineTo(Math.round(gridLeftX) + 0.5, gridBottomY);
    ctx.stroke();

    // 6. Bar numbers & tempo markers
    drawMeasureHeaderBar(ctx, measureLayouts, 2, theme);

    // 7. Notes: flush-aligned square head (inset border + centered pitch label) + 2/3-alpha borderless tail
    // (CHG-011, CHG-013, CHG-014)
    if (!payload.isEmpty && !payload.maskHidePitch) {
      const barH = H; // Exact full height H: top = r.top, bottom = r.bottom (flush to staff lines!)
      const headRadius = Math.min(2.5, barH / 5);
      const tailRadius = Math.min(3.5, barH / 4);
      const strokeW = 1.4;
      const strokeInset = strokeW / 2;

      // 7a. Note Heads, Duration Tails, Pitch Labels, Accidentals (above head) & Ties (deduplicated)
      for (let mlIndex = 0; mlIndex < measureLayouts.length; mlIndex++) {
        const ml = measureLayouts[mlIndex];
        for (const slice of ml.slices) {
          const r = stepRects.get(slice.staffStep);
          if (!r) continue;

          const nx1 = tickToMeasureX(slice.startTick, ml);
          const nx2 = Math.max(nx1 + 4, tickToMeasureX(slice.endTick, ml));
          const nw = Math.max(4, nx2 - nx1);
          const ny = r.top;
          const headW = Math.min(barH, nw);

          const fillColor = getNoteBaseFill(slice, theme);
          const borderColor = getNoteBorderColor(slice, theme);
          let accTopClearance = 0;

          ctx.save();
          if (slice.tiedFromPrev) {
            // Tied continuation across barline: seamless 2/3 opacity borderless sustain bar
            ctx.globalAlpha = 2 / 3;
            drawRoundedRect(ctx, nx1, ny, nw, barH, tailRadius);
            ctx.fillStyle = fillColor;
            ctx.fill();
          } else {
            // Bordered square head (compressed to nw when tight) + 2/3 opacity borderless tail
            const tailW = nw - headW;

            if (tailW > 0.5) {
              ctx.save();
              ctx.globalAlpha = 2 / 3;
              // Start right at headW edge with tiny 0.5px tuck to avoid subpixel gap; exact same ny & barH!
              const tx = nx1 + headW - 0.5;
              const tw = tailW + 0.5;
              const tr = Math.min(tailRadius, tw / 2, barH / 2);
              ctx.beginPath();
              ctx.moveTo(tx, ny);
              ctx.lineTo(tx + tw - tr, ny);
              ctx.quadraticCurveTo(tx + tw, ny, tx + tw, ny + tr);
              ctx.lineTo(tx + tw, ny + barH - tr);
              ctx.quadraticCurveTo(tx + tw, ny + barH, tx + tw - tr, ny + barH);
              ctx.lineTo(tx, ny + barH);
              ctx.closePath();
              ctx.fillStyle = fillColor;
              ctx.fill();
              ctx.restore();
            }

            // Square note head fill (flush to ny .. ny + barH)
            const hr = Math.min(headRadius, headW / 4);
            drawRoundedRect(ctx, nx1, ny, headW, barH, hr);
            ctx.fillStyle = fillColor;
            ctx.fill();

            // Inset border so outer stroke edge lands strictly on ny & ny + barH (zero height mismatch!)
            if (headW > strokeW + 1 && barH > strokeW + 1) {
              drawRoundedRect(
                ctx,
                nx1 + strokeInset,
                ny + strokeInset,
                headW - strokeW,
                barH - strokeW,
                Math.max(0.5, hr - strokeInset * 0.5)
              );
              ctx.strokeStyle = borderColor;
              ctx.lineWidth = slice.isRap ? 1.2 : strokeW;
              if (slice.isRap) {
                ctx.setLineDash([3, 2]);
              }
              ctx.stroke();
            }

            // Centered pitch label inside square note head (CHG-014, CHG-024):
            // In Jianpu mode, draw large lyric-sized digit inside head & bright dots outside above/below!
            if (!slice.isGhost && headW >= 11 && barH >= 11) {
              const labelColor = slice.isRap
                ? theme.textPrimary
                : (theme.noteTextColor ?? '#0B1320');
              const centerX = nx1 + headW / 2;
              const centerY = r.centerY + 0.5;

              if (payload.lineLabelMode === 'jianpu' && !slice.isRap) {
                const targetFont = Math.min(14, barH * 0.72);
                const dotRes = drawNoteJianpuExternalDots(ctx, {
                  x: centerX,
                  noteTopY: ny,
                  noteBottomY: ny + barH,
                  maxWidth: Math.max(8, headW - 3),
                  noteName: slice.noteName,
                  digitColor: labelColor,
                  dotColor: theme.noteBorder,
                  dotOutlineColor: theme.outerBackground,
                  fontSize: targetFont,
                  align: 'center',
                  clipTopY: gridTopY,
                  clipBottomY: gridBottomY,
                });
                accTopClearance = dotRes.topDotClearance;
              } else {
                const textLen = slice.noteName.length;
                const widthScale = textLen >= 3 ? 0.4 : 0.48;
                const engFont = Math.max(8, Math.min(12.5, Math.min(headW * widthScale, barH * 0.52)));
                ctx.font = `700 ${engFont}px ui-monospace, SFMono-Regular, Menlo, monospace`;
                ctx.fillStyle = labelColor;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(slice.noteName, centerX, centerY, Math.max(6, headW - 3));
              }
            }
          }
          ctx.restore();

          // Temporary accidental placed ABOVE the notehead AND above any upper Jianpu dots (CHG-019, CHG-025)
          if (slice.accidental !== 'none' && !slice.isGhost && !slice.isRap && !slice.tiedFromPrev) {
            const sym = accidentalKindToSymbol(slice.accidental);
            if (sym) {
              const accFontSize = Math.max(10.5, Math.min(14, H * 0.56));
              ctx.save();
              ctx.font = `700 ${accFontSize}px "Segoe UI Symbol", "Noto Music", serif`;
              const symW = ctx.measureText(sym).width;
              const pillW = Math.max(13, symW + 5);
              const pillH = Math.max(13, accFontSize + 2);
              const pillX = Math.max(
                gridLeftX + 1,
                Math.min(gridRightX - pillW - 1, nx1 + headW / 2 - pillW / 2)
              );
              const pillY = Math.max(gridTopY + 1, ny - accTopClearance - pillH - 2);

              ctx.fillStyle = theme.lyricPillBackground;
              drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 3);
              ctx.fill();

              ctx.fillStyle = theme.accidentalColor;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(sym, pillX + pillW / 2, pillY + pillH / 2 + 0.5);
              ctx.restore();
            }
          }

          // Cross-measure / cross-phrase quadratic Bezier tie arcs (deduplicated within same row, CHG-021):
          // - Always draw outgoing arc on tiedToNext (spans cleanly across the barline to next bar)
          // - Only draw incoming arc on tiedFromPrev when this is the FIRST bar of the row (cross-row tie)
          if (slice.tiedToNext && !slice.isGhost) {
            ctx.save();
            ctx.strokeStyle = theme.tieColor;
            ctx.lineWidth = 1.6;
            const arcStartX = Math.max(nx1 + 2, nx2 - Math.min(12, nw * 0.4));
            const arcEndX = Math.min(gridRightX, nx2 + 10);
            const arcY = ny - 1.5;
            ctx.beginPath();
            ctx.moveTo(arcStartX, arcY);
            ctx.quadraticCurveTo((arcStartX + arcEndX) / 2, arcY - 6.5, arcEndX, arcY);
            ctx.stroke();
            ctx.restore();
          }

          if (slice.tiedFromPrev && mlIndex === 0 && !slice.isGhost) {
            ctx.save();
            ctx.strokeStyle = theme.tieColor;
            ctx.lineWidth = 1.6;
            const arcStartX = Math.max(gridLeftX, nx1 - 8);
            const arcEndX = Math.min(nx2 - 2, nx1 + Math.min(12, nw * 0.4));
            const arcY = ny - 1.5;
            ctx.beginPath();
            ctx.moveTo(arcStartX, arcY);
            ctx.quadraticCurveTo((arcStartX + arcEndX) / 2, arcY - 6.5, arcEndX, arcY);
            ctx.stroke();
            ctx.restore();
          }
        }
      }
    }

    // 8. Unified Horizontal Lyric Band
    if (!payload.isEmpty && !payload.maskHideLyrics) {
      // Subtle divider line separating lyric corridor
      ctx.save();
      ctx.strokeStyle = hexWithAlpha(theme.borderColor, 0.45);
      ctx.lineWidth = 1;
      const divY =
        lyricZone.kind === 'top' || lyricZone.kind === 'c4-above-bass'
          ? lyricBandTopY + lyricBandH
          : lyricBandTopY;
      ctx.beginPath();
      ctx.moveTo(gridLeftX, Math.round(divY) + 0.5);
      ctx.lineTo(gridRightX, Math.round(divY) + 0.5);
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
      viewMode: 'staff',
      width,
      height,
      gridLeftX,
      gridRightX,
      gridTopY,
      gridBottomY,
      stepRects,
      midiRects: new Map(),
      measures: measureLayouts,
      lyricBoxes,
    };
  }
}
