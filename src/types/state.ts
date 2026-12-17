import type { ParsedLyricsDsl, ParsedMidiFile, SongProject } from './song';
import type { ThemeId } from './theme';

export type ViewMode = 'staff' | 'pianoRoll';
export type LineLabelMode = 'english' | 'jianpu';
export type StaffLyricPlacement = 'bottom' | 'top' | 'smart';
export type LoopMode = 'off' | 'singlePhrase' | 'allSong';
export type TemperamentType = 'equal' | 'just' | 'meantone';
export type RowId = 'A' | 'B';

export type GuideInstrumentId =
  | 'clarinet'
  | 'sine'
  | 'flute'
  | 'piano'
  | 'marimba'
  | 'musicBox'
  | 'violin'
  | 'bass';

export const GUIDE_INSTRUMENT_OPTIONS: ReadonlyArray<{
  id: GuideInstrumentId;
  label: string;
}> = [
  { id: 'clarinet', label: '豎笛 (預設)' },
  { id: 'sine', label: '正弦波' },
  { id: 'flute', label: '長笛' },
  { id: 'piano', label: '鋼琴' },
  { id: 'marimba', label: 'Marimba (長音滾奏)' },
  { id: 'musicBox', label: '音樂盒' },
  { id: 'violin', label: '小提琴 (拉弦)' },
  { id: 'bass', label: 'Bass (大提琴彈撥)' },
];

export interface MixerState {
  accompanimentVolume: number;
  accompanimentMuted: boolean;
  guideVolume: number;
  guideMuted: boolean;
  playbackVolume: number;
  playbackMuted: boolean;
}

export interface MicTelemetry {
  rmsDb: number;
  isClipping: boolean;
  detectedHz: number;
  targetHz: number;
  targetNoteName: string;
  errorCents: number;
  isRap: boolean;
  hasTargetNote: boolean;
  hasValidPitch: boolean;
}

export interface RecordingState {
  isRecording: boolean;
  durationSec: number;
  hasRecording: boolean;
  hasImportedWav: boolean;
  importedWavName: string | null;
  useImportedForPlayback: boolean;
  playbackOffsetMs: number;
}

export interface TrackRowDisplayState {
  rowId: RowId;
  phraseIndex: number | null; // 0-based index into project.phrases, null = empty
  isFadingOut: boolean;
}

export interface AlertModalState {
  open: boolean;
  title: string;
  message: string;
  details?: string[];
  severity: 'info' | 'warning' | 'error';
}

export interface MidiTrackSelectorState {
  open: boolean;
  parsedMidi: ParsedMidiFile | null;
}

export interface FileStatusInfo {
  scoreName: string | null;
  lyricsName: string | null;
  accompanimentName: string | null;
  accompanimentDurationMs: number;
}

export interface StudioState {
  // Theme & view preferences
  themeId: ThemeId;
  viewMode: ViewMode;
  lineLabelMode: LineLabelMode;
  staffLyricPlacement: StaffLyricPlacement;

  // Loaded project & staging
  project: SongProject | null;
  rawMidi: ParsedMidiFile | null;
  selectedMidiTrackIndex: number | null;
  stagedLyrics: ParsedLyricsDsl | null;
  fileStatus: FileStatusInfo;

  // Transposition & temperament
  semitoneShift: number; // -24..+24
  octaveShift: number; // -2..+2
  temperament: TemperamentType;

  // Masks
  maskHideRuby: boolean;
  maskHideLyrics: boolean;
  maskHidePitch: boolean;

  // Playback
  isPlaying: boolean;
  loopMode: LoopMode;
  playbackRate: number; // 0.25..2.0 (25%..200%)
  currentTimelineMs: number;
  totalTimelineMs: number;
  activePhraseIndex: number; // 0-based

  // Dual track stage
  activeRowId: RowId;
  rowA: TrackRowDisplayState;
  rowB: TrackRowDisplayState;

  // Audio mixer, mic & recording
  mixer: MixerState;
  guideInstrument: GuideInstrumentId;
  micEnabled: boolean;
  micTelemetry: MicTelemetry;
  recording: RecordingState;

  // Modals
  alertModal: AlertModalState;
  midiTrackModal: MidiTrackSelectorState;
}
