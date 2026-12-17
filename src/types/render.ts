import type { LyricSegment, PitchStep, TempoEvent } from './song';
import type { LineLabelMode, RowId, StaffLyricPlacement, ViewMode } from './state';

export type AccidentalKind =
  | 'none'
  | 'sharp'
  | 'flat'
  | 'natural'
  | 'doubleSharp'
  | 'doubleFlat';

export interface KeySigSymbol {
  /** Diatonic staff step where C4 = 0 */
  step: number;
  symbol: '♯' | '♭' | '♮';
}

export interface VisualNoteSlice {
  /** Diatonic staff step (C4 = 0) after transposition & octave shift */
  staffStep: number;
  /** Letter name A..G after transposition (used for rainbow coloring) */
  stepLetter: PitchStep;
  /** Effective MIDI number (0..127) after transposition & octave shift */
  effectiveMidi: number;
  /** Human readable note name e.g. F#4, Eb5 */
  noteName: string;
  startTick: number;
  endTick: number;
  accidental: AccidentalKind;
  tiedFromPrev: boolean;
  tiedToNext: boolean;
  isRap: boolean;
  isGhost: boolean;
  isMelisma: boolean;
  lyrics: LyricSegment[];
}

export interface RenderTempoMarker {
  tick: number;
  bpm: number;
}

export interface RenderMeasureInput {
  bar: number;
  widthWeight: number;
  displayStartTick: number;
  displayEndTick: number;
  isPickup: boolean;
  numerator: number;
  denominator: number;
  beatsInDisplay: number;
  tonicStepMod7: number;
  tonicPitchClass: number;
  inlineKeyBlockSymbols: KeySigSymbol[];
  tempoMarkers: RenderTempoMarker[];
  slices: VisualNoteSlice[];
}

export interface TrackRenderPayload {
  isEmpty: boolean;
  phraseId: number;
  phraseStartMs: number;
  phraseEndMs: number;
  songMinStep: number;
  songMaxStep: number;
  songMinMidi: number;
  songMaxMidi: number;
  showTreble: boolean;
  showBass: boolean;
  tonicStepMod7: number;
  tonicPitchClass: number;
  keySigSymbols: KeySigSymbol[];
  measures: RenderMeasureInput[];
  viewMode: ViewMode;
  lineLabelMode: LineLabelMode;
  staffLyricPlacement: StaffLyricPlacement;
  maskHideRuby: boolean;
  maskHideLyrics: boolean;
  maskHidePitch: boolean;
}

export interface LyricBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface MeasurePixelLayout {
  bar: number;
  left: number;
  right: number;
  width: number;
  noteAreaLeft: number;
  noteAreaWidth: number;
  startTick: number;
  endTick: number;
  isPickup: boolean;
  beatsInDisplay: number;
  slices: VisualNoteSlice[];
}

export interface PitchBandRect {
  top: number;
  bottom: number;
  height: number;
  centerY: number;
}

export interface TrackGeometry {
  viewMode: ViewMode;
  width: number;
  height: number;
  gridLeftX: number;
  gridRightX: number;
  gridTopY: number;
  gridBottomY: number;
  /** Piano roll keyboard geometry (present when viewMode === 'pianoRoll') */
  pianoKeyWidth?: number;
  pianoMinMidi?: number;
  pianoMaxMidi?: number;
  /** Staff mode step -> Y rect (key = staffStep) */
  stepRects: Map<number, PitchBandRect>;
  /** PianoRoll mode midi -> Y rect (key = midi) */
  midiRects: Map<number, PitchBandRect>;
  measures: MeasurePixelLayout[];
  lyricBoxes: LyricBox[];
}

export interface OverlayPitchSample {
  rmsDb: number;
  isClipping: boolean;
  detectedHz: number;
  targetHz: number;
  targetNoteName: string;
  errorCents: number;
  isRap: boolean;
  hasTargetNote: boolean;
  hasValidPitch: boolean;
  targetMidi?: number;
}

export interface OverlaySyncState {
  activeRowId: RowId;
  phraseId: number;
  phraseStartMs: number;
  phraseEndMs: number;
  audioOffsetMs: number;
  ppq: number;
  tempoMap: TempoEvent[];
  hidePitch: boolean;
  isPlaying: boolean;
  viewMode: ViewMode;
}
