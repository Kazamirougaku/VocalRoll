import type { SongNote, SongProject } from '../../types/song';
import type {
  KeySigSymbol,
  RenderMeasureInput,
  RenderTempoMarker,
  TrackRenderPayload,
  VisualNoteSlice,
} from '../../types/render';
import type { LineLabelMode, StaffLyricPlacement, ViewMode } from '../../types/state';
import {
  buildFullOctaveKeySigSymbols,
  buildModulationKeySigSymbols,
  formatPitchSpelling,
  getKeyTonicPitchClass,
  getKeyTonicStepMod7,
  transposeKeySignature,
} from '../theory/lineOfFifths';
import { MeasureAccidentalState, transposePitch } from '../theory/accidentalEngine';
import { TimelineConverter, getKeyAtBar, getKeyAtTick } from './timelineConverter';

export interface SongPitchRange {
  hasPitchedNotes: boolean;
  songMinStep: number;
  songMaxStep: number;
  songMinMidi: number;
  songMaxMidi: number;
  showTreble: boolean;
  showBass: boolean;
}

export interface SliceBuildOptions {
  semitoneShift: number;
  octaveShift: number;
  viewMode: ViewMode;
  lineLabelMode: LineLabelMode;
  staffLyricPlacement: StaffLyricPlacement;
  maskHideRuby: boolean;
  maskHideLyrics: boolean;
  maskHidePitch: boolean;
  songRange?: SongPitchRange;
}

/**
 * Scan every non-Rap note in the project (with active transposition & octave shift)
 * so Track A and Track B share identical vertical range and proportions (SPEC Section 3).
 */
export function scanSongPitchRange(
  project: SongProject,
  semitoneShift: number,
  octaveShift: number
): SongPitchRange {
  let minStep = Number.POSITIVE_INFINITY;
  let maxStep = Number.NEGATIVE_INFINITY;
  let minMidi = Number.POSITIVE_INFINITY;
  let maxMidi = Number.NEGATIVE_INFINITY;
  let hasPitchedNotes = false;

  for (const measure of project.measures) {
    for (const note of measure.notes) {
      if (note.isRap) continue;
      hasPitchedNotes = true;
      const origKey = getKeyAtTick(project.keySignatureMap, project.meta.baseKey, note.startTick);
      const { effectiveMidi, staffStep } = transposePitch(
        note.pitch,
        note.midi,
        origKey,
        semitoneShift,
        octaveShift
      );
      if (staffStep < minStep) minStep = staffStep;
      if (staffStep > maxStep) maxStep = staffStep;
      if (effectiveMidi < minMidi) minMidi = effectiveMidi;
      if (effectiveMidi > maxMidi) maxMidi = effectiveMidi;
    }
  }

  if (!hasPitchedNotes) {
    return {
      hasPitchedNotes: false,
      songMinStep: 2, // E4
      songMaxStep: 10, // F5
      songMinMidi: 60, // C4
      songMaxMidi: 76, // E5
      showTreble: true,
      showBass: false,
    };
  }

  // SPEC Section 3.1.B:
  // Treble shown if songMaxStep >= 1 (D4) or only C4(0)
  // Bass shown if songMinStep <= -1 (B3)
  const showBass = minStep <= -1;
  const showTreble = maxStep >= 1 || (!showBass && minStep === 0 && maxStep === 0);

  return {
    hasPitchedNotes: true,
    songMinStep: minStep,
    songMaxStep: maxStep,
    songMinMidi: minMidi,
    songMaxMidi: maxMidi,
    showTreble,
    showBass,
  };
}

/** Determine the visual vertical center staffStep for [rap] notes (SPEC Section 3.1.D) */
export function getRapVisualStep(showTreble: boolean, showBass: boolean): number {
  if (showTreble && showBass) return 0; // C4
  if (showTreble) return 6; // B4
  return -6; // D3
}

/** Collect all notes in a project as a flat array sorted by startTick */
function collectAllNotes(project: SongProject): SongNote[] {
  const all: SongNote[] = [];
  for (const m of project.measures) {
    for (const n of m.notes) {
      all.push(n);
    }
  }
  all.sort((a, b) => a.startTick - b.startTick);
  return all;
}

export function buildEmptyRenderPayload(
  options: SliceBuildOptions,
  songRange?: SongPitchRange
): TrackRenderPayload {
  const range = songRange ?? {
    hasPitchedNotes: false,
    songMinStep: 2,
    songMaxStep: 10,
    songMinMidi: 60,
    songMaxMidi: 76,
    showTreble: true,
    showBass: false,
  };
  return {
    isEmpty: true,
    phraseId: 0,
    phraseStartMs: 0,
    phraseEndMs: 0,
    songMinStep: range.songMinStep,
    songMaxStep: range.songMaxStep,
    songMinMidi: range.songMinMidi,
    songMaxMidi: range.songMaxMidi,
    showTreble: range.showTreble,
    showBass: range.showBass,
    tonicStepMod7: 0,
    tonicPitchClass: 0,
    keySigSymbols: [],
    measures: [],
    viewMode: options.viewMode,
    lineLabelMode: options.lineLabelMode,
    staffLyricPlacement: options.staffLyricPlacement,
    maskHideRuby: options.maskHideRuby,
    maskHideLyrics: options.maskHideLyrics,
    maskHidePitch: options.maskHidePitch,
  };
}

/**
 * Slice a phrase into visual measures, notes, cross-measure/cross-phrase ties,
 * pickup measures, ghost preview notes, inline modulations, and tempo markers.
 */
export function buildTrackRenderPayload(
  project: SongProject | null,
  converter: TimelineConverter | null,
  phraseIndex: number | null,
  options: SliceBuildOptions
): TrackRenderPayload {
  if (!project || !converter) {
    return buildEmptyRenderPayload(options);
  }

  const songRange =
    options.songRange ?? scanSongPitchRange(project, options.semitoneShift, options.octaveShift);

  if (phraseIndex === null || phraseIndex < 0 || phraseIndex >= project.phrases.length) {
    return buildEmptyRenderPayload(options, songRange);
  }

  const phrase = project.phrases[phraseIndex];
  const phraseStartTick = phrase.startTick;
  const phraseEndTick = Math.max(phraseStartTick + 1, phrase.endTick);

  // Key signatures appear ONLY inside the classical Treble (E4..F5 => 2..10)
  // and Bass (G2..A3 => -10..-2) staff ranges, matching standard sheet music (CHG-020).
  const isInClassicalStaffKeyRange = (step: number): boolean =>
    (step >= 2 && step <= 10) || (step >= -10 && step <= -2);

  const staffMinStep = -10;
  const staffMaxStep = 10;

  const phraseOrigKey = getKeyAtTick(
    project.keySignatureMap,
    project.meta.baseKey,
    phraseStartTick
  );
  const phraseEffKey = transposeKeySignature(phraseOrigKey, options.semitoneShift);
  const leftKeySigSymbols = buildFullOctaveKeySigSymbols(
    phraseEffKey,
    staffMinStep,
    staffMaxStep
  ).filter((s) => isInClassicalStaffKeyRange(s.step));

  // Determine covered bar range
  const startBarInfo = converter.tickToBarBeat(phraseStartTick);
  const endBarInfo = converter.tickToBarBeat(Math.max(phraseStartTick, phraseEndTick - 1));
  const firstBar = Math.max(1, startBarInfo.bar);
  const lastBar = Math.max(firstBar, Math.min(project.totalBars, endBarInfo.bar));

  const measureByBar = new Map<number, { widthScale: number }>();
  for (const m of project.measures) {
    measureByBar.set(m.bar, { widthScale: m.widthScale || 1.0 });
  }

  const allNotes = collectAllNotes(project);
  // Center [rap] notes inside the song's dynamically cropped vertical range (CHG-002)
  const rapVisualStep = songRange.hasPitchedNotes
    ? Math.round((songRange.songMinStep + songRange.songMaxStep) / 2)
    : getRapVisualStep(songRange.showTreble, songRange.showBass);
  const rapVisualMidi = Math.round((songRange.songMinMidi + songRange.songMaxMidi) / 2);

  const renderMeasures: RenderMeasureInput[] = [];
  let prevBarEffKey = phraseEffKey;

  for (let bar = firstBar; bar <= lastBar; bar++) {
    const barInfo = converter.getBarInfo(bar);
    const isFirstBar = bar === firstBar;
    const isPickup = isFirstBar && phraseStartTick > barInfo.startTick + 2;
    const displayStartTick = isPickup ? phraseStartTick : barInfo.startTick;
    const displayEndTick = barInfo.endTick;
    const beatsInDisplay = Math.max(
      0.25,
      (displayEndTick - displayStartTick) / barInfo.ticksPerBeat
    );
    const widthScale = measureByBar.get(bar)?.widthScale ?? 1.0;
    const widthWeight = Math.max(
      0.15,
      (beatsInDisplay / barInfo.numerator) * widthScale
    );

    const barOrigKey = getKeyAtBar(project.keySignatureMap, project.meta.baseKey, bar);
    const barEffKey = transposeKeySignature(barOrigKey, options.semitoneShift);

    let inlineKeyBlockSymbols: KeySigSymbol[] = [];
    if (
      !isFirstBar &&
      (barEffKey.tonic !== prevBarEffKey.tonic || barEffKey.mode !== prevBarEffKey.mode)
    ) {
      inlineKeyBlockSymbols = buildModulationKeySigSymbols(
        prevBarEffKey,
        barEffKey,
        staffMinStep,
        staffMaxStep
      ).filter((s) => isInClassicalStaffKeyRange(s.step));
    }
    prevBarEffKey = barEffKey;

    // Tempo markers inside this measure's display range
    const tempoMarkers: RenderTempoMarker[] = [];
    for (let t = 0; t < project.tempoMap.length; t++) {
      const te = project.tempoMap[t];
      const teTick = te.startTick;
      if (teTick >= displayStartTick && teTick < displayEndTick) {
        // Show first bar tempo or any tempo change
        if (bar === 1 || t > 0) {
          tempoMarkers.push({ tick: teTick, bpm: Math.round(te.bpm) });
        }
      }
    }

    // Accidental state machine resets each measure
    const accState = new MeasureAccidentalState(barEffKey);
    const slices: VisualNoteSlice[] = [];

    for (const note of allNotes) {
      const noteStart = note.startTick;
      const noteEnd = note.startTick + Math.max(1, note.durationTick);

      // Quick skip outside this displayed bar
      if (noteEnd <= displayStartTick) continue;
      if (noteStart >= displayEndTick) break;

      // Determine if this note is a Ghost preview note (starts at or after phraseEndTick in last bar)
      // Allow -2 tick tolerance matching DSL boundary rule
      const isGhost = noteStart >= phraseEndTick - 2 && noteStart >= phraseStartTick;

      // Clamp slice to this measure's displayed boundaries
      const sliceStart = Math.max(noteStart, displayStartTick);
      const sliceEnd = Math.min(noteEnd, displayEndTick);
      if (sliceEnd <= sliceStart) continue;

      // For normal phrase notes that extend past phraseEndTick into the ghost area of the same bar,
      // keep them tied/active inside this bar, or if it's a ghost note starting after phraseEndTick, clamp at displayEndTick.
      const tiedFromPrev = sliceStart > noteStart;
      const tiedToNext = sliceEnd < noteEnd;

      if (note.isRap) {
        slices.push({
          staffStep: rapVisualStep,
          stepLetter: 'C',
          effectiveMidi: rapVisualMidi,
          noteName: 'RAP',
          startTick: sliceStart,
          endTick: sliceEnd,
          accidental: 'none',
          tiedFromPrev,
          tiedToNext,
          isRap: true,
          isGhost,
          isMelisma: note.isMelisma,
          lyrics: !tiedFromPrev && !isGhost ? note.lyrics : [],
        });
        continue;
      }

      const noteOrigKey = getKeyAtTick(
        project.keySignatureMap,
        project.meta.baseKey,
        noteStart
      );
      const { pitch, effectiveMidi, staffStep } = transposePitch(
        note.pitch,
        note.midi,
        noteOrigKey,
        options.semitoneShift,
        options.octaveShift
      );

      const accidental = accState.resolve(pitch, staffStep, {
        isGhost,
        isRap: false,
        tiedFromPrev,
      });

      slices.push({
        staffStep,
        stepLetter: pitch.step,
        effectiveMidi,
        noteName: formatPitchSpelling(pitch),
        startTick: sliceStart,
        endTick: sliceEnd,
        accidental,
        tiedFromPrev,
        tiedToNext,
        isRap: false,
        isGhost,
        isMelisma: note.isMelisma,
        lyrics: !tiedFromPrev && !isGhost ? note.lyrics : [],
      });
    }

    renderMeasures.push({
      bar,
      widthWeight,
      displayStartTick,
      displayEndTick,
      isPickup,
      numerator: barInfo.numerator,
      denominator: barInfo.denominator,
      beatsInDisplay,
      tonicStepMod7: getKeyTonicStepMod7(barEffKey),
      tonicPitchClass: getKeyTonicPitchClass(barEffKey),
      inlineKeyBlockSymbols,
      tempoMarkers,
      slices,
    });
  }

  return {
    isEmpty: false,
    phraseId: phrase.id,
    phraseStartMs: phrase.startMs,
    phraseEndMs: phrase.endMs,
    songMinStep: songRange.songMinStep,
    songMaxStep: songRange.songMaxStep,
    songMinMidi: songRange.songMinMidi,
    songMaxMidi: songRange.songMaxMidi,
    showTreble: songRange.showTreble,
    showBass: songRange.showBass,
    tonicStepMod7: getKeyTonicStepMod7(phraseEffKey),
    tonicPitchClass: getKeyTonicPitchClass(phraseEffKey),
    keySigSymbols: leftKeySigSymbols,
    measures: renderMeasures,
    viewMode: options.viewMode,
    lineLabelMode: options.lineLabelMode,
    staffLyricPlacement: options.staffLyricPlacement,
    maskHideRuby: options.maskHideRuby,
    maskHideLyrics: options.maskHideLyrics,
    maskHidePitch: options.maskHidePitch,
  };
}
