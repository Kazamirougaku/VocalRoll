import { useSyncExternalStore } from 'react';
import type {
  KeySignature,
  ParsedLyricsDsl,
  ParsedMidiFile,
  SongProject,
} from '../types/song';
import type { OverlaySyncState } from '../types/render';
import type {
  GuideInstrumentId,
  LineLabelMode,
  LoopMode,
  MixerState,
  RowId,
  StaffLyricPlacement,
  StudioState,
  TemperamentType,
  ViewMode,
} from '../types/state';
import { THEME_PALETTES, type ThemeId } from '../types/theme';
import { parseMidiArrayBuffer } from '../core/parsers/midiParser';
import { parseLyricsDsl } from '../core/parsers/lyricsDslParser';
import {
  buildProjectFromMidi,
  exportProjectToJsonV11,
  parseProjectFromJsonV11,
} from '../core/parsers/projectBuilder';
import { TimelineConverter, getKeyAtTick } from '../core/timeline/timelineConverter';
import {
  buildTrackRenderPayload,
  scanSongPitchRange,
  type SongPitchRange,
} from '../core/timeline/phraseSlicer';
import { transposeKeySignature } from '../core/theory/lineOfFifths';
import { computeTemperamentHz } from '../core/theory/temperamentEngine';
import {
  audioEngine,
  type GuideScheduleEvent,
  type PhraseWindow,
} from '../audio/audioEngine';
import { downloadTextFile } from '../audio/wavCodec';
import { trackStageRegistry } from '../renderers/trackCanvasController';

type Listener = () => void;

const AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.flac', '.m4a', '.ogg', '.aac', '.webm']);

function getFileExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx).toLowerCase() : '';
}

function createInitialState(): StudioState {
  return {
    themeId: 'midnight',
    viewMode: 'staff',
    lineLabelMode: 'english',
    staffLyricPlacement: 'bottom',

    project: null,
    rawMidi: null,
    selectedMidiTrackIndex: null,
    stagedLyrics: null,
    fileStatus: {
      scoreName: null,
      lyricsName: null,
      accompanimentName: null,
      accompanimentDurationMs: 0,
    },

    semitoneShift: 0,
    octaveShift: 0,
    temperament: 'equal',

    maskHideRuby: false,
    maskHideLyrics: false,
    maskHidePitch: false,

    isPlaying: false,
    loopMode: 'off',
    playbackRate: 1.0,
    currentTimelineMs: 0,
    totalTimelineMs: 0,
    activePhraseIndex: 0,

    activeRowId: 'A',
    rowA: { rowId: 'A', phraseIndex: null, isFadingOut: false },
    rowB: { rowId: 'B', phraseIndex: null, isFadingOut: false },

    mixer: {
      accompanimentVolume: 0.85,
      accompanimentMuted: false,
      guideVolume: 0.65,
      guideMuted: false,
      playbackVolume: 0.85,
      playbackMuted: false,
    },
    guideInstrument: 'clarinet',
    micEnabled: false,
    micTelemetry: {
      rmsDb: -80,
      isClipping: false,
      detectedHz: 0,
      targetHz: 0,
      targetNoteName: '--',
      errorCents: 0,
      isRap: false,
      hasTargetNote: false,
      hasValidPitch: false,
    },
    recording: {
      isRecording: false,
      durationSec: 0,
      hasRecording: false,
      hasImportedWav: false,
      importedWavName: null,
      useImportedForPlayback: false,
      playbackOffsetMs: 0,
    },

    alertModal: {
      open: false,
      title: '',
      message: '',
      severity: 'info',
    },
    midiTrackModal: {
      open: false,
      parsedMidi: null,
    },
  };
}

class StudioStore {
  private state: StudioState = createInitialState();
  private readonly listeners = new Set<Listener>();
  private converter: TimelineConverter | null = null;
  private songRange: SongPitchRange | null = null;
  private fadeOutTimerId: number | null = null;

  constructor() {
    audioEngine.setCallbacks({
      onPlaybackTick: (tlMs) => {
        this.setState({ currentTimelineMs: tlMs });
      },
      onPlaybackEnded: () => {
        this.cancelPendingFade();
        this.setState({
          isPlaying: false,
          currentTimelineMs: 0,
        });
        this.resetRowsForPhrase(0);
        this.syncOverlayState();
      },
      onPhraseEntered: (phraseIndex) => {
        this.handlePhraseEntered(phraseIndex);
      },
      onPhrase65Percent: (phraseIndex) => {
        this.handlePhrase65Percent(phraseIndex);
      },
      onMicTelemetry: (telemetry) => {
        this.setState({ micTelemetry: telemetry });
      },
      onRecordingStateChanged: (recording) => {
        this.setState({ recording });
      },
      onDynamicFrame: (timelineMs, pitchSample) => {
        // Direct 60fps Canvas render — zero React re-render
        trackStageRegistry.renderDynamicFrame(timelineMs, pitchSample);
      },
    });
  }

  getState = (): StudioState => this.state;

  getConverter = (): TimelineConverter | null => this.converter;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private setState(partial: Partial<StudioState>): void {
    this.state = { ...this.state, ...partial };
    this.emit();
  }

  // --- Computed helpers ---

  getActiveOriginalKey(): KeySignature | null {
    const project = this.state.project;
    if (!project || !this.converter) return null;
    const scoreMs = this.converter.timelineMsToScoreMs(this.state.currentTimelineMs);
    const tick = scoreMs <= 0 ? 0 : this.converter.scoreMsToTick(scoreMs);
    return getKeyAtTick(project.keySignatureMap, project.meta.baseKey, tick);
  }

  getEffectiveKey(): KeySignature | null {
    const orig = this.getActiveOriginalKey();
    if (!orig) return null;
    return transposeKeySignature(orig, this.state.semitoneShift);
  }

  private computeTotalTimelineMs(project: SongProject | null, accDurMs: number): number {
    const scoreWithOffset = project
      ? project.totalScoreMs + Math.max(0, project.meta.audioOffsetMs)
      : 0;
    return Math.max(scoreWithOffset, accDurMs);
  }

  private computeLoopBounds(): { start: number | null; end: number | null } {
    const { loopMode, project, activePhraseIndex, totalTimelineMs } = this.state;
    if (loopMode === 'off') {
      return { start: null, end: null };
    }
    if (loopMode === 'allSong') {
      return totalTimelineMs > 0 ? { start: 0, end: totalTimelineMs } : { start: null, end: null };
    }
    // singlePhrase
    if (!project || project.phrases.length === 0) {
      return { start: null, end: null };
    }
    const idx = Math.max(0, Math.min(project.phrases.length - 1, activePhraseIndex));
    const p = project.phrases[idx];
    const off = project.meta.audioOffsetMs;
    const start = Math.max(0, p.startMs + off);
    const end = Math.max(start + 100, p.endMs + off);
    return { start, end };
  }

  // --- Theme & View Preferences ---

  setTheme(themeId: ThemeId): void {
    if (this.state.themeId === themeId) return;
    this.setState({ themeId });
    trackStageRegistry.setTheme(THEME_PALETTES[themeId]);
    this.rerenderBothRows();
  }

  setViewMode(viewMode: ViewMode): void {
    if (this.state.viewMode === viewMode) return;
    this.setState({ viewMode });
    this.rerenderBothRows();
    this.syncOverlayState();
  }

  setLineLabelMode(lineLabelMode: LineLabelMode): void {
    if (this.state.lineLabelMode === lineLabelMode) return;
    this.setState({ lineLabelMode });
    this.rerenderBothRows();
  }

  setStaffLyricPlacement(staffLyricPlacement: StaffLyricPlacement): void {
    if (this.state.staffLyricPlacement === staffLyricPlacement) return;
    this.setState({ staffLyricPlacement });
    this.rerenderBothRows();
  }

  toggleMask(mask: 'ruby' | 'lyrics' | 'pitch'): void {
    if (mask === 'ruby') {
      this.setState({ maskHideRuby: !this.state.maskHideRuby });
    } else if (mask === 'lyrics') {
      this.setState({ maskHideLyrics: !this.state.maskHideLyrics });
    } else {
      this.setState({ maskHidePitch: !this.state.maskHidePitch });
    }
    this.rerenderBothRows();
    this.syncOverlayState();
  }

  // --- Transposition & Temperament ---

  async adjustSemitoneShift(delta: number): Promise<void> {
    const next = Math.max(-24, Math.min(24, this.state.semitoneShift + delta));
    if (next === this.state.semitoneShift) return;
    this.setState({ semitoneShift: next });
    this.rebuildPitchRangeAndSchedule();
    this.rerenderBothRows();
    await audioEngine.setSemitoneShift(next);
  }

  async adjustOctaveShift(delta: number): Promise<void> {
    const next = Math.max(-2, Math.min(2, this.state.octaveShift + delta));
    if (next === this.state.octaveShift) return;
    this.setState({ octaveShift: next });
    this.rebuildPitchRangeAndSchedule();
    this.rerenderBothRows();
  }

  setTemperament(temperament: TemperamentType): void {
    if (this.state.temperament === temperament) return;
    this.setState({ temperament });
    this.rebuildGuideSchedule();
  }

  // --- File Ingestion (SPEC Section 4.1) ---

  async handleFiles(fileList: FileList | File[]): Promise<void> {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    // Process .json first, then .txt, then .mid, then audio so dropping .mid + .txt together merges seamlessly
    const jsonFiles = files.filter((f) => getFileExtension(f.name) === '.json');
    const txtFiles = files.filter((f) => getFileExtension(f.name) === '.txt');
    const midiFiles = files.filter((f) => {
      const ext = getFileExtension(f.name);
      return ext === '.mid' || ext === '.midi';
    });
    const audioFiles = files.filter((f) => AUDIO_EXTENSIONS.has(getFileExtension(f.name)));

    for (const f of jsonFiles) {
      await this.loadJsonFile(f);
    }
    for (const f of txtFiles) {
      await this.loadLyricsFile(f);
    }
    for (const f of midiFiles) {
      await this.loadMidiFile(f);
    }
    for (const f of audioFiles) {
      await this.loadAccompanimentFile(f);
    }

    const unsupported = files.filter((f) => {
      const ext = getFileExtension(f.name);
      return (
        ext !== '.json' &&
        ext !== '.txt' &&
        ext !== '.mid' &&
        ext !== '.midi' &&
        !AUDIO_EXTENSIONS.has(ext)
      );
    });
    if (unsupported.length > 0) {
      this.showAlert(
        '不支援的檔案格式',
        `以下檔案格式不受支援：${unsupported.map((f) => f.name).join('、')}`,
        undefined,
        'warning'
      );
    }
  }

  private async loadJsonFile(file: File): Promise<void> {
    try {
      const text = await file.text();
      const project = parseProjectFromJsonV11(text, file.name);

      // SPEC 4.1: Replace full project, clear staged lyrics, reset transposition/octave to 0, stop playback
      audioEngine.stop();
      this.cancelPendingFade();
      await audioEngine.setSemitoneShift(0);

      this.converter = TimelineConverter.fromProject(project);
      const totalTimelineMs = this.computeTotalTimelineMs(
        project,
        this.state.fileStatus.accompanimentDurationMs
      );

      this.setState({
        project,
        rawMidi: null,
        selectedMidiTrackIndex: null,
        stagedLyrics: null,
        semitoneShift: 0,
        octaveShift: 0,
        isPlaying: false,
        currentTimelineMs: 0,
        totalTimelineMs,
        activePhraseIndex: 0,
        fileStatus: {
          ...this.state.fileStatus,
          scoreName: file.name,
          lyricsName: '內嵌於 JSON',
        },
      });

      this.rebuildPitchRangeAndSchedule();
      this.resetRowsForPhrase(0);
      this.syncOverlayState();
    } catch (err) {
      this.showAlert(
        'JSON 專案載入失敗',
        err instanceof Error ? err.message : String(err),
        undefined,
        'error'
      );
    }
  }

  private async loadLyricsFile(file: File): Promise<void> {
    try {
      const text = await file.text();
      const parsed: ParsedLyricsDsl = parseLyricsDsl(text, file.name);

      if (parsed.errors.length > 0) {
        this.showAlert(
          '歌詞 DSL 語法錯誤',
          `檔案「${file.name}」包含 ${parsed.errors.length} 項語法錯誤，請修正後重新載入。`,
          [...parsed.errors, ...parsed.warnings],
          'error'
        );
        return;
      }

      if (this.state.rawMidi && this.state.selectedMidiTrackIndex !== null) {
        // Already have MIDI loaded: overwrite headers, phrases, lyrics and re-align
        this.applyMidiAndLyrics(
          this.state.rawMidi,
          this.state.selectedMidiTrackIndex,
          parsed
        );
      } else {
        // Stage lyrics until MIDI is loaded (SPEC 4.1)
        this.setState({
          stagedLyrics: parsed,
          fileStatus: {
            ...this.state.fileStatus,
            lyricsName: `${file.name}（待合併 MIDI）`,
          },
        });
        if (parsed.warnings.length > 0) {
          this.showAlert(
            '歌詞已暫存（含提醒）',
            `已驗證並暫存「${file.name}」，請接著拖入 MIDI 檔自動合併。`,
            parsed.warnings,
            'warning'
          );
        }
      }
    } catch (err) {
      this.showAlert(
        '歌詞讀取失敗',
        err instanceof Error ? err.message : String(err),
        undefined,
        'error'
      );
    }
  }

  private async loadMidiFile(file: File): Promise<void> {
    try {
      const buf = await file.arrayBuffer();
      const parsedMidi: ParsedMidiFile = parseMidiArrayBuffer(buf, file.name);

      if (parsedMidi.tracks.length === 0) {
        this.showAlert(
          'MIDI 無有效音軌',
          `檔案「${file.name}」內找不到任何包含音符事件的音軌。`,
          undefined,
          'error'
        );
        return;
      }

      if (parsedMidi.tracks.length === 1) {
        this.applyMidiAndLyrics(parsedMidi, parsedMidi.tracks[0].trackIndex, this.state.stagedLyrics);
      } else {
        // Open MidiTrackSelectorModal (SPEC 4.2)
        this.setState({
          midiTrackModal: {
            open: true,
            parsedMidi,
          },
        });
      }
    } catch (err) {
      this.showAlert(
        'MIDI 解析失敗',
        err instanceof Error ? err.message : String(err),
        undefined,
        'error'
      );
    }
  }

  selectMidiTrack(trackIndex: number): void {
    const parsedMidi = this.state.midiTrackModal.parsedMidi;
    this.setState({ midiTrackModal: { open: false, parsedMidi: null } });
    if (!parsedMidi) return;
    this.applyMidiAndLyrics(parsedMidi, trackIndex, this.state.stagedLyrics);
  }

  cancelMidiTrackModal(): void {
    this.setState({ midiTrackModal: { open: false, parsedMidi: null } });
  }

  private applyMidiAndLyrics(
    parsedMidi: ParsedMidiFile,
    trackIndex: number,
    lyricsDsl: ParsedLyricsDsl | null
  ): void {
    audioEngine.stop();
    this.cancelPendingFade();

    const { project, warnings } = buildProjectFromMidi(parsedMidi, trackIndex, lyricsDsl);
    this.converter = TimelineConverter.fromProject(project);
    const totalTimelineMs = this.computeTotalTimelineMs(
      project,
      this.state.fileStatus.accompanimentDurationMs
    );

    const track = parsedMidi.tracks.find((t) => t.trackIndex === trackIndex);
    const scoreLabel = track
      ? `${parsedMidi.fileName} [${track.name}]`
      : parsedMidi.fileName;

    this.setState({
      project,
      rawMidi: parsedMidi,
      selectedMidiTrackIndex: trackIndex,
      stagedLyrics: lyricsDsl,
      isPlaying: false,
      currentTimelineMs: 0,
      totalTimelineMs,
      activePhraseIndex: 0,
      fileStatus: {
        ...this.state.fileStatus,
        scoreName: scoreLabel,
        lyricsName: lyricsDsl ? lyricsDsl.fileName : '未載入（4 小節自動分句）',
      },
    });

    this.rebuildPitchRangeAndSchedule();
    this.resetRowsForPhrase(0);
    this.syncOverlayState();

    const allDiagnostics = [...(lyricsDsl?.warnings ?? []), ...warnings];
    if (allDiagnostics.length > 0) {
      this.showAlert(
        '歌詞對位與解析診斷',
        `已完成載入並盡力對位，發現 ${allDiagnostics.length} 項差異或提醒：`,
        allDiagnostics,
        'warning'
      );
    }
  }

  private async loadAccompanimentFile(file: File): Promise<void> {
    const res = await audioEngine.loadAccompanimentFile(file);
    if (!res.success) {
      this.showAlert(
        '伴奏音檔解碼失敗',
        `無法解碼「${file.name}」：${res.errorMsg ?? '未知錯誤'}。建議轉檔為標準 MP3 或 PCM WAV 後重試。`,
        undefined,
        'error'
      );
      return;
    }

    const totalTimelineMs = this.computeTotalTimelineMs(this.state.project, res.durationMs);
    this.setState({
      isPlaying: false,
      currentTimelineMs: 0,
      totalTimelineMs,
      fileStatus: {
        ...this.state.fileStatus,
        accompanimentName: file.name,
        accompanimentDurationMs: res.durationMs,
      },
    });
    this.resetRowsForPhrase(0);
    this.syncOverlayState();
  }

  exportProjectJson(): void {
    const project = this.state.project;
    if (!project) return;
    const jsonText = exportProjectToJsonV11(project);
    const safeTitle = (project.meta.title || 'SingingStudio').replace(/[\\/:*?"<>|]/g, '_');
    downloadTextFile(jsonText, `${safeTitle}.json`, 'application/json;charset=utf-8');
  }

  // --- Playback Controls ---

  async togglePlay(): Promise<void> {
    if (this.state.isPlaying) {
      audioEngine.pause();
      this.setState({
        isPlaying: false,
        currentTimelineMs: audioEngine.getCurrentTimelineMs(),
      });
      this.syncOverlayState();
      return;
    }

    const { totalTimelineMs, currentTimelineMs } = this.state;
    if (totalTimelineMs <= 0) return;

    const loop = this.computeLoopBounds();
    let startMs = currentTimelineMs;
    if (startMs >= totalTimelineMs - 50) {
      startMs = 0;
    }
    if (loop.start !== null && loop.end !== null) {
      if (startMs < loop.start || startMs >= loop.end) {
        startMs = loop.start;
      }
    }

    this.setState({ isPlaying: true, currentTimelineMs: startMs });
    this.syncOverlayState();
    await audioEngine.play(startMs, loop.start, loop.end, totalTimelineMs);
  }

  stop(): void {
    this.cancelPendingFade();
    audioEngine.stop();
    this.setState({
      isPlaying: false,
      currentTimelineMs: 0,
      activePhraseIndex: 0,
    });
    this.resetRowsForPhrase(0);
    this.syncOverlayState();
  }

  async seekToTimelineMs(timelineMs: number): Promise<void> {
    const clamped = Math.max(0, Math.min(this.state.totalTimelineMs, timelineMs));
    this.cancelPendingFade();

    const targetPhraseIdx = this.findPhraseIndexForTimelineMs(clamped);
    this.setState({
      currentTimelineMs: clamped,
      activePhraseIndex: targetPhraseIdx,
    });
    this.resetRowsForPhrase(targetPhraseIdx);

    const loop = this.computeLoopBounds();
    audioEngine.setLoopRange(loop.start, loop.end, this.state.totalTimelineMs);
    this.syncOverlayState();
    await audioEngine.seekTo(clamped);
  }

  async jumpToBar(barNumber: number): Promise<void> {
    const { project } = this.state;
    if (!project || !this.converter) return;
    const clampedBar = Math.max(1, Math.min(project.totalBars, Math.floor(barNumber)));
    const tick = this.converter.barBeatToTick(clampedBar, 1);
    const scoreMs = this.converter.tickToScoreMs(tick);
    // SPEC 5.1: Jumping to bar 1 with positive offset lands at timelineMs = audioOffsetMs
    const tlMs = Math.max(0, scoreMs + project.meta.audioOffsetMs);
    await this.seekToTimelineMs(tlMs);
  }

  async selectPhrase(phraseIndex: number): Promise<void> {
    const { project } = this.state;
    if (!project || project.phrases.length === 0) return;
    const clamped = Math.max(0, Math.min(project.phrases.length - 1, phraseIndex));
    const phrase = project.phrases[clamped];
    const tlMs = Math.max(0, phrase.startMs + project.meta.audioOffsetMs);

    this.cancelPendingFade();
    this.setState({
      activePhraseIndex: clamped,
      currentTimelineMs: tlMs,
    });
    this.resetRowsForPhrase(clamped);

    const loop = this.computeLoopBounds();
    audioEngine.setLoopRange(loop.start, loop.end, this.state.totalTimelineMs);
    this.syncOverlayState();
    await audioEngine.seekTo(tlMs);
  }

  async prevPhrase(): Promise<void> {
    await this.selectPhrase(this.state.activePhraseIndex - 1);
  }

  async nextPhrase(): Promise<void> {
    await this.selectPhrase(this.state.activePhraseIndex + 1);
  }

  cycleLoopMode(): void {
    const order: LoopMode[] = ['off', 'singlePhrase', 'allSong'];
    const idx = order.indexOf(this.state.loopMode);
    const nextMode = order[(idx + 1) % order.length];
    this.setState({ loopMode: nextMode });
    const loop = this.computeLoopBounds();
    audioEngine.setLoopRange(loop.start, loop.end, this.state.totalTimelineMs);
  }

  async setPlaybackRate(rate: number): Promise<void> {
    const clamped = Math.round(Math.max(0.25, Math.min(2.0, rate)) * 100) / 100;
    if (Math.abs(clamped - this.state.playbackRate) < 1e-4) return;
    this.setState({ playbackRate: clamped });
    await audioEngine.setPlaybackRate(clamped);
  }

  // --- Mixer, Mic & Recording ---

  updateMixer(patch: Partial<MixerState>): void {
    const nextMixer = { ...this.state.mixer, ...patch };
    this.setState({ mixer: nextMixer });
    audioEngine.setMixerState(nextMixer);
  }

  setGuideInstrument(instrument: GuideInstrumentId): void {
    if (this.state.guideInstrument === instrument) return;
    this.setState({ guideInstrument: instrument });
    audioEngine.setGuideInstrument(instrument);
  }

  async toggleMic(): Promise<void> {
    const target = !this.state.micEnabled;
    const res = await audioEngine.toggleMicrophone(target);
    this.setState({ micEnabled: res.enabled });
    if (res.errorMsg) {
      this.showAlert('麥克風初始化失敗', res.errorMsg, undefined, 'error');
    }
  }

  toggleRecording(): void {
    if (this.state.recording.isRecording) {
      audioEngine.stopRecording();
      return;
    }
    if (!this.state.micEnabled) {
      this.showAlert(
        '請先開啟麥克風',
        '開始錄音前，請先在「麥克風與調音誤差」卡片中開啟麥克風。',
        undefined,
        'info'
      );
      return;
    }
    if (Math.abs(this.state.playbackRate - 1.0) > 1e-3) {
      this.showAlert(
        '請先切回 100% 原速',
        '為確保錄音檔與樂譜／伴奏時間軸精準對齊，請先將播放速度調回 100% 後再開始錄音。',
        undefined,
        'warning'
      );
      return;
    }
    audioEngine.startRecording();
  }

  exportRecordingWav(): void {
    const title = this.state.project?.meta.title || 'SingingStudio';
    const ok = audioEngine.exportRecordingWav(title);
    if (!ok) {
      this.showAlert('尚無錄音內容', '目前尚未錄製任何人聲，無法匯出 WAV。', undefined, 'info');
    }
  }

  async importPlaybackWav(file: File): Promise<void> {
    const res = await audioEngine.loadImportedWavFile(file);
    if (!res.success) {
      this.showAlert(
        'WAV 匯入失敗',
        `無法讀取「${file.name}」：${res.errorMsg ?? '未知錯誤'}`,
        undefined,
        'error'
      );
    }
  }

  setPlaybackOffsetMs(offsetMs: number): void {
    audioEngine.setPlaybackOffsetMs(offsetMs);
  }

  // --- Modal Helpers ---

  showAlert(
    title: string,
    message: string,
    details?: string[],
    severity: 'info' | 'warning' | 'error' = 'info'
  ): void {
    this.setState({
      alertModal: { open: true, title, message, details, severity },
    });
  }

  closeAlert(): void {
    this.setState({
      alertModal: { ...this.state.alertModal, open: false },
    });
  }

  // --- Dual-Track 65% Preload State Machine (SPEC Section 2.3) ---

  private cancelPendingFade(): void {
    if (this.fadeOutTimerId !== null) {
      clearTimeout(this.fadeOutTimerId);
      this.fadeOutTimerId = null;
    }
    if (this.state.rowA.isFadingOut || this.state.rowB.isFadingOut) {
      this.setState({
        rowA: { ...this.state.rowA, isFadingOut: false },
        rowB: { ...this.state.rowB, isFadingOut: false },
      });
    }
  }

  private getNextPhraseIndex(currentIdx: number): number | null {
    const project = this.state.project;
    if (!project || project.phrases.length === 0) return null;
    if (currentIdx + 1 < project.phrases.length) {
      return currentIdx + 1;
    }
    if (this.state.loopMode === 'allSong') {
      return 0;
    }
    return null;
  }

  private findPhraseIndexForTimelineMs(tlMs: number): number {
    const { project } = this.state;
    if (!project || project.phrases.length === 0) return 0;
    const scoreMs = tlMs - project.meta.audioOffsetMs;
    if (scoreMs <= 0) return 0;
    for (let i = 0; i < project.phrases.length; i++) {
      const p = project.phrases[i];
      if (scoreMs < p.endMs) {
        return i;
      }
    }
    return project.phrases.length - 1;
  }

  private resetRowsForPhrase(phraseIdx: number): void {
    const { project } = this.state;
    if (!project || project.phrases.length === 0) {
      this.setState({
        activeRowId: 'A',
        rowA: { rowId: 'A', phraseIndex: null, isFadingOut: false },
        rowB: { rowId: 'B', phraseIndex: null, isFadingOut: false },
      });
      this.rerenderBothRows();
      return;
    }

    const clamped = Math.max(0, Math.min(project.phrases.length - 1, phraseIdx));
    const nextIdx = this.getNextPhraseIndex(clamped);
    this.setState({
      activePhraseIndex: clamped,
      activeRowId: 'A',
      rowA: { rowId: 'A', phraseIndex: clamped, isFadingOut: false },
      rowB: { rowId: 'B', phraseIndex: nextIdx, isFadingOut: false },
    });
    this.rerenderBothRows();
  }

  private handlePhraseEntered(phraseIndex: number): void {
    const { project, rowA, rowB } = this.state;
    if (!project || phraseIndex < 0 || phraseIndex >= project.phrases.length) return;

    // Immediately cancel any ongoing fade-out (SPEC 2.3)
    this.cancelPendingFade();

    let nextActiveRowId: RowId = this.state.activeRowId;
    let nextRowA = { ...rowA, isFadingOut: false };
    let nextRowB = { ...rowB, isFadingOut: false };

    if (rowA.phraseIndex === phraseIndex) {
      nextActiveRowId = 'A';
    } else if (rowB.phraseIndex === phraseIndex) {
      nextActiveRowId = 'B';
    } else {
      // Neither row currently holds this phrase (e.g. loop wrap or long jump)
      const nextPreload = this.getNextPhraseIndex(phraseIndex);
      if (nextActiveRowId === 'A') {
        nextRowA = { rowId: 'A', phraseIndex, isFadingOut: false };
        nextRowB = { rowId: 'B', phraseIndex: nextPreload, isFadingOut: false };
      } else {
        nextRowB = { rowId: 'B', phraseIndex, isFadingOut: false };
        nextRowA = { rowId: 'A', phraseIndex: nextPreload, isFadingOut: false };
      }
    }

    this.setState({
      activePhraseIndex: phraseIndex,
      activeRowId: nextActiveRowId,
      rowA: nextRowA,
      rowB: nextRowB,
    });
    this.rerenderBothRows();
    this.syncOverlayState();
  }

  private handlePhrase65Percent(phraseIndex: number): void {
    if (this.state.loopMode === 'singlePhrase') return;
    const standbyRowId: RowId = this.state.activeRowId === 'A' ? 'B' : 'A';
    const standbyRow = standbyRowId === 'A' ? this.state.rowA : this.state.rowB;
    const nextIdx = this.getNextPhraseIndex(phraseIndex);

    // If standby row already holds nextIdx, nothing to swap
    if (standbyRow.phraseIndex === nextIdx) return;

    this.cancelPendingFade();

    // Trigger 250ms fade-out on standby row
    if (standbyRowId === 'A') {
      this.setState({ rowA: { ...standbyRow, isFadingOut: true } });
    } else {
      this.setState({ rowB: { ...standbyRow, isFadingOut: true } });
    }

    this.fadeOutTimerId = window.setTimeout(() => {
      this.fadeOutTimerId = null;
      const latest = this.state;
      if (standbyRowId === 'A') {
        this.setState({
          rowA: { rowId: 'A', phraseIndex: nextIdx, isFadingOut: false },
        });
      } else {
        this.setState({
          rowB: { rowId: 'B', phraseIndex: nextIdx, isFadingOut: false },
        });
      }
      this.rerenderRow(standbyRowId);
      // Keep active row overlay intact
      if (latest.isPlaying) {
        this.syncOverlayState();
      }
    }, 250);
  }

  // --- Rendering & Audio Schedule Sync ---

  private rebuildPitchRangeAndSchedule(): void {
    const { project, semitoneShift, octaveShift } = this.state;
    if (!project) {
      this.songRange = null;
      audioEngine.loadGuideSchedule(0, 0, [], []);
      return;
    }
    this.songRange = scanSongPitchRange(project, semitoneShift, octaveShift);
    this.rebuildGuideSchedule();
  }

  private rebuildGuideSchedule(): void {
    const { project, semitoneShift, octaveShift, temperament } = this.state;
    if (!project || !this.converter) {
      audioEngine.loadGuideSchedule(0, 0, [], []);
      return;
    }

    const events: GuideScheduleEvent[] = [];
    for (const measure of project.measures) {
      for (const note of measure.notes) {
        const startMs = this.converter.tickToScoreMs(note.startTick);
        const endMs = this.converter.tickToScoreMs(
          note.startTick + Math.max(1, note.durationTick)
        );
        const effMidi = Math.max(
          0,
          Math.min(127, note.midi + semitoneShift + octaveShift * 12)
        );

        let freqHz = 0;
        if (!note.isRap) {
          const origKey = getKeyAtTick(
            project.keySignatureMap,
            project.meta.baseKey,
            note.startTick
          );
          const effKey = transposeKeySignature(origKey, semitoneShift);
          freqHz = computeTemperamentHz(effMidi, effKey, temperament);
        }

        events.push({
          startMs,
          endMs,
          freqHz,
          midi: effMidi,
          isRap: note.isRap,
        });
      }
    }
    events.sort((a, b) => a.startMs - b.startMs);

    const windows: PhraseWindow[] = project.phrases.map((p, index) => ({
      index,
      startMs: p.startMs,
      endMs: p.endMs,
    }));

    audioEngine.loadGuideSchedule(
      project.meta.audioOffsetMs,
      project.totalScoreMs,
      events,
      windows
    );
  }

  rerenderBothRows(): void {
    this.rerenderRow('A');
    this.rerenderRow('B');
  }

  rerenderRow(rowId: RowId): void {
    const s = this.state;
    const rowState = rowId === 'A' ? s.rowA : s.rowB;
    const theme = THEME_PALETTES[s.themeId];
    const payload = buildTrackRenderPayload(
      s.project,
      this.converter,
      rowState.phraseIndex,
      {
        semitoneShift: s.semitoneShift,
        octaveShift: s.octaveShift,
        viewMode: s.viewMode,
        lineLabelMode: s.lineLabelMode,
        staffLyricPlacement: s.staffLyricPlacement,
        maskHideRuby: s.maskHideRuby,
        maskHideLyrics: s.maskHideLyrics,
        maskHidePitch: s.maskHidePitch,
        songRange: this.songRange ?? undefined,
      }
    );
    trackStageRegistry.renderRow(rowId, payload, theme);
  }

  syncOverlayState(): void {
    const s = this.state;
    if (!s.project || s.project.phrases.length === 0) {
      trackStageRegistry.setActiveSync(null);
      return;
    }
    const activeRow = s.activeRowId === 'A' ? s.rowA : s.rowB;
    const pIdx = activeRow.phraseIndex;
    if (pIdx === null || pIdx < 0 || pIdx >= s.project.phrases.length) {
      trackStageRegistry.setActiveSync(null);
      return;
    }
    const phrase = s.project.phrases[pIdx];
    const sync: OverlaySyncState = {
      activeRowId: s.activeRowId,
      phraseId: phrase.id,
      phraseStartMs: phrase.startMs,
      phraseEndMs: phrase.endMs,
      audioOffsetMs: s.project.meta.audioOffsetMs,
      ppq: s.project.meta.ppq,
      tempoMap: s.project.tempoMap,
      hidePitch: s.maskHidePitch,
      isPlaying: s.isPlaying,
      viewMode: s.viewMode,
    };
    trackStageRegistry.setActiveSync(sync);
  }
}

export const studioStore = new StudioStore();

export function useStudioState(): StudioState {
  return useSyncExternalStore(studioStore.subscribe, studioStore.getState);
}
