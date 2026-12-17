export type KeyMode = 'major' | 'minor';

export type PitchStep = 'C' | 'D' | 'E' | 'F' | 'G' | 'A' | 'B';

export interface PitchSpelling {
  step: PitchStep;
  /** -2 (bb), -1 (b), 0 (natural), +1 (#), +2 (##) */
  alter: number;
  /** Scientific pitch octave where C4 = MIDI 60 */
  octave: number;
}

export interface KeySignature {
  tonic: string;
  mode: KeyMode;
}

export interface KeySignatureEvent {
  bar: number;
  startTick: number;
  tonic: string;
  mode: KeyMode;
}

export interface TempoEvent {
  bar: number;
  beat: number;
  bpm: number;
  startTick: number;
}

export interface TimeSignatureEvent {
  bar: number;
  numerator: number;
  denominator: number;
}

export interface BarBeat {
  bar: number;
  beat: number;
}

export interface LyricSegment {
  text: string;
  ruby?: string | null;
}

export interface SongNote {
  startTick: number;
  durationTick: number;
  /** Original untransposed MIDI note number (0..127) */
  midi: number;
  pitch: PitchSpelling;
  isRap: boolean;
  isMelisma: boolean;
  lyrics: LyricSegment[];
}

export interface MeasureData {
  bar: number;
  widthScale: number;
  notes: SongNote[];
}

export interface PhraseData {
  id: number;
  start: BarBeat;
  end: BarBeat;
  startTick: number;
  endTick: number;
  startMs: number;
  endMs: number;
}

export interface SongMeta {
  title: string;
  ppq: number;
  audioOffsetMs: number;
  baseKey: KeySignature;
}

export interface SongProject {
  version: '1.1';
  meta: SongMeta;
  tempoMap: TempoEvent[];
  timeSignatureMap: TimeSignatureEvent[];
  keySignatureMap: KeySignatureEvent[];
  phrases: PhraseData[];
  measures: MeasureData[];
  totalBars: number;
  totalTicks: number;
  totalScoreMs: number;
}

/** Strict JSON v1.1 wire schema (SPEC Section 4.4) */
export interface SongProjectJsonV11 {
  version: string;
  meta: {
    title: string;
    ppq: number;
    audioOffsetMs: number;
    baseKey: KeySignature;
  };
  tempoMap: TempoEvent[];
  timeSignatureMap: TimeSignatureEvent[];
  keySignatureMap?: KeySignatureEvent[];
  phrases: Array<{
    id: number;
    start: BarBeat;
    end: BarBeat;
  }>;
  measures: Array<{
    bar: number;
    widthScale: number;
    notes: Array<{
      startTick: number;
      durationTick: number;
      pitch: PitchSpelling;
      isRap: boolean;
      isMelisma: boolean;
      lyrics: LyricSegment[];
    }>;
  }>;
}

export interface MidiRawNote {
  startTick: number;
  endTick: number;
  midi: number;
  velocity: number;
}

export interface MidiTrackData {
  trackIndex: number;
  name: string;
  notes: MidiRawNote[];
  minMidi: number;
  maxMidi: number;
}

export interface MidiKeySigRaw {
  tick: number;
  sf: number; // -7..+7
  mi: number; // 0 = major, 1 = minor
}

export interface MidiTempoRaw {
  tick: number;
  bpm: number;
}

export interface MidiTimeSigRaw {
  tick: number;
  numerator: number;
  denominator: number;
}

export interface ParsedMidiFile {
  fileName: string;
  format: number;
  ppq: number;
  tracks: MidiTrackData[];
  tempos: MidiTempoRaw[];
  timeSignatures: MidiTimeSigRaw[];
  keySignatures: MidiKeySigRaw[];
}

export interface LyricsDslToken {
  isRap: boolean;
  isMelisma: boolean;
  lyrics: LyricSegment[];
  raw: string;
}

export interface LyricsDslPhrase {
  lineNumber: number;
  start: BarBeat;
  end: BarBeat;
  tokens: LyricsDslToken[];
}

export interface ParsedLyricsDsl {
  fileName: string;
  title?: string;
  key?: KeySignature;
  offsetMs?: number;
  scales: Map<number, number>;
  phrases: LyricsDslPhrase[];
  warnings: string[];
  errors: string[];
}
