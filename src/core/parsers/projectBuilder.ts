import type {
  KeySignature,
  KeySignatureEvent,
  MeasureData,
  ParsedLyricsDsl,
  ParsedMidiFile,
  PhraseData,
  SongNote,
  SongProject,
  SongProjectJsonV11,
  TempoEvent,
  TimeSignatureEvent,
} from '../../types/song';
import {
  midiKeySigToKeySignature,
  pitchSpellingToMidi,
} from '../theory/lineOfFifths';
import { spellMidiInKey } from '../theory/accidentalEngine';
import { TimelineConverter, getKeyAtTick } from '../timeline/timelineConverter';
import { purifyMonophonicNotes } from './midiParser';

export interface BuildProjectResult {
  project: SongProject;
  warnings: string[];
}

function stripExtension(name: string): string {
  return name.replace(/\.[^.]+$/, '');
}

/**
 * Convert raw MIDI TimeSignature events (in ticks) into bar-indexed TimeSignatureEvent[],
 * walking forward from bar 1 so meter changes land on accurate bar numbers.
 */
function buildTimeSignatureMap(
  ppq: number,
  rawTs: ParsedMidiFile['timeSignatures']
): TimeSignatureEvent[] {
  const sorted = [...rawTs].sort((a, b) => a.tick - b.tick);
  const result: TimeSignatureEvent[] = [];

  let curBar = 1;
  let curTick = 0;
  let curNum = 4;
  let curDen = 4;

  // Check if there is an event at tick 0
  let startIdx = 0;
  while (startIdx < sorted.length && sorted[startIdx].tick === 0) {
    curNum = sorted[startIdx].numerator;
    curDen = sorted[startIdx].denominator;
    startIdx++;
  }
  result.push({ bar: 1, numerator: curNum, denominator: curDen });

  for (let i = startIdx; i < sorted.length; i++) {
    const ev = sorted[i];
    const ticksPerBeat = ppq * (4 / curDen);
    const ticksInBar = Math.max(1, Math.round(curNum * ticksPerBeat));
    const barsElapsed = Math.round((ev.tick - curTick) / ticksInBar);
    curBar += Math.max(0, barsElapsed);
    curTick += Math.max(0, barsElapsed) * ticksInBar;
    curNum = ev.numerator;
    curDen = ev.denominator;

    if (result[result.length - 1].bar === curBar) {
      result[result.length - 1] = { bar: curBar, numerator: curNum, denominator: curDen };
    } else {
      result.push({ bar: curBar, numerator: curNum, denominator: curDen });
    }
  }

  return result;
}

/**
 * Build a full SongProject from a parsed MIDI file + chosen melody track + optional Lyrics DSL
 * (SPEC Sections 4.1, 4.2, 4.3).
 */
export function buildProjectFromMidi(
  parsedMidi: ParsedMidiFile,
  trackIndex: number,
  lyricsDsl?: ParsedLyricsDsl | null
): BuildProjectResult {
  const warnings: string[] = [];
  const chosenTrack =
    parsedMidi.tracks.find((t) => t.trackIndex === trackIndex) ?? parsedMidi.tracks[0];
  if (!chosenTrack) {
    throw new Error('MIDI 檔案中找不到任何包含音符的音軌');
  }

  const ppq = parsedMidi.ppq || 480;
  const monoRawNotes = purifyMonophonicNotes(chosenTrack.notes);
  const timeSignatureMap = buildTimeSignatureMap(ppq, parsedMidi.timeSignatures);

  // Estimate initial totalBars from last note and DSL phrases
  let maxNoteEndTick = 0;
  for (const n of monoRawNotes) {
    if (n.endTick > maxNoteEndTick) maxNoteEndTick = n.endTick;
  }

  const probeConverter = new TimelineConverter(ppq, [], timeSignatureMap, 512, 0);
  let totalBars = Math.max(1, probeConverter.tickToBarBeat(Math.max(0, maxNoteEndTick - 1)).bar);
  if (lyricsDsl) {
    for (const p of lyricsDsl.phrases) {
      if (p.end.bar > totalBars) totalBars = p.end.bar;
    }
  }

  // Build TempoMap with bar/beat/startTick
  const tempConverterForBars = new TimelineConverter(ppq, [], timeSignatureMap, totalBars, 0);
  const tempoMap: TempoEvent[] = [];
  const rawTempos =
    parsedMidi.tempos.length > 0 ? parsedMidi.tempos : [{ tick: 0, bpm: 120 }];
  for (const rt of rawTempos) {
    const bb = tempConverterForBars.tickToBarBeat(rt.tick);
    const roundedBpm = Math.round(rt.bpm * 100) / 100;
    if (tempoMap.length > 0 && tempoMap[tempoMap.length - 1].startTick === rt.tick) {
      tempoMap[tempoMap.length - 1] = {
        bar: bb.bar,
        beat: Math.round(bb.beat * 100) / 100,
        bpm: roundedBpm,
        startTick: rt.tick,
      };
    } else {
      tempoMap.push({
        bar: bb.bar,
        beat: Math.round(bb.beat * 100) / 100,
        bpm: roundedBpm,
        startTick: rt.tick,
      });
    }
  }
  if (tempoMap.length === 0 || tempoMap[0].startTick > 0) {
    tempoMap.unshift({ bar: 1, beat: 1, bpm: 120, startTick: 0 });
  }

  // Build KeySignatureMap (MIDI 0xFF 0x59, with optional @key override on bar 1)
  const keySignatureMap: KeySignatureEvent[] = [];
  for (const rk of parsedMidi.keySignatures) {
    const ks = midiKeySigToKeySignature(rk.sf, rk.mi);
    const bb = tempConverterForBars.tickToBarBeat(rk.tick);
    if (
      keySignatureMap.length > 0 &&
      keySignatureMap[keySignatureMap.length - 1].startTick === rk.tick
    ) {
      keySignatureMap[keySignatureMap.length - 1] = {
        bar: bb.bar,
        startTick: rk.tick,
        tonic: ks.tonic,
        mode: ks.mode,
      };
    } else {
      keySignatureMap.push({
        bar: bb.bar,
        startTick: rk.tick,
        tonic: ks.tonic,
        mode: ks.mode,
      });
    }
  }

  if (keySignatureMap.length === 0 || keySignatureMap[0].startTick > 0) {
    keySignatureMap.unshift({
      bar: 1,
      startTick: 0,
      tonic: 'C',
      mode: 'major',
    });
  }

  if (lyricsDsl?.key) {
    keySignatureMap[0] = {
      bar: 1,
      startTick: 0,
      tonic: lyricsDsl.key.tonic,
      mode: lyricsDsl.key.mode,
    };
  }

  const baseKey: KeySignature = {
    tonic: keySignatureMap[0].tonic,
    mode: keySignatureMap[0].mode,
  };

  const audioOffsetMs = lyricsDsl?.offsetMs ?? 0;
  const converter = new TimelineConverter(
    ppq,
    tempoMap,
    timeSignatureMap,
    totalBars,
    audioOffsetMs
  );

  // Initial pitch spelling for all monophonic notes
  const songNotes: SongNote[] = [];
  let prevMidi: number | undefined;
  for (const raw of monoRawNotes) {
    const activeKey = getKeyAtTick(keySignatureMap, baseKey, raw.startTick);
    const pitch = spellMidiInKey(raw.midi, activeKey, prevMidi);
    prevMidi = raw.midi;
    songNotes.push({
      startTick: raw.startTick,
      durationTick: Math.max(1, raw.endTick - raw.startTick),
      midi: raw.midi,
      pitch,
      isRap: false,
      isMelisma: false,
      lyrics: [],
    });
  }

  // Build phrases & align lyrics
  const phrases: PhraseData[] = [];
  if (lyricsDsl && lyricsDsl.phrases.length > 0) {
    lyricsDsl.phrases.forEach((dslP, idx) => {
      const startTick = converter.barBeatToTick(dslP.start.bar, dslP.start.beat);
      const endTick = Math.max(startTick + 1, converter.phraseEndToTick(dslP.end));
      const startMs = converter.tickToScoreMs(startTick);
      const endMs = converter.tickToScoreMs(endTick);

      // 1:1 alignment with -2 tick boundary tolerance on startTick (SPEC Section 4.3)
      const matchedNotes = songNotes.filter(
        (n) => n.startTick >= startTick - 2 && n.startTick < endTick
      );

      const pairCount = Math.min(matchedNotes.length, dslP.tokens.length);
      for (let i = 0; i < pairCount; i++) {
        const note = matchedNotes[i];
        const tok = dslP.tokens[i];
        note.isRap = tok.isRap;
        note.isMelisma = tok.isMelisma;
        note.lyrics = tok.lyrics;
      }

      if (matchedNotes.length !== dslP.tokens.length) {
        warnings.push(
          `第 ${idx + 1} 句 (${dslP.start.bar}.${dslP.start.beat} - ${dslP.end.bar}.${dslP.end.beat})：MIDI 音符數 ${matchedNotes.length} ≠ 歌詞 Token 數 ${dslP.tokens.length}（已盡力對位前 ${pairCount} 音）`
        );
      }

      phrases.push({
        id: idx + 1,
        start: { ...dslP.start },
        end: { ...dslP.end },
        startTick,
        endTick,
        startMs,
        endMs,
      });
    });
  } else {
    // Pure MIDI (no lyrics): auto-group every 4 measures (SPEC Section 4.1)
    let id = 1;
    for (let bar = 1; bar <= totalBars; bar += 4) {
      const endBar = Math.min(totalBars, bar + 3);
      const endBarInfo = converter.getBarInfo(endBar);
      const startTick = converter.getBarInfo(bar).startTick;
      const endTick = endBarInfo.endTick;
      phrases.push({
        id: id++,
        start: { bar, beat: 1 },
        end: { bar: endBar, beat: endBarInfo.numerator },
        startTick,
        endTick,
        startMs: converter.tickToScoreMs(startTick),
        endMs: converter.tickToScoreMs(endTick),
      });
    }
  }

  // Distribute notes into all 1..totalBars measures
  const measures: MeasureData[] = [];
  for (let bar = 1; bar <= totalBars; bar++) {
    measures.push({
      bar,
      widthScale: lyricsDsl?.scales.get(bar) ?? 1.0,
      notes: [],
    });
  }
  for (const note of songNotes) {
    const bb = converter.tickToBarBeat(note.startTick);
    const barIdx = Math.max(0, Math.min(totalBars - 1, bb.bar - 1));
    measures[barIdx].notes.push(note);
  }

  const title = lyricsDsl?.title || stripExtension(parsedMidi.fileName);

  const project: SongProject = {
    version: '1.1',
    meta: {
      title,
      ppq,
      audioOffsetMs,
      baseKey,
    },
    tempoMap,
    timeSignatureMap,
    keySignatureMap,
    phrases,
    measures,
    totalBars,
    totalTicks: converter.totalTicks,
    totalScoreMs: converter.totalScoreMs,
  };

  return { project, warnings };
}

/**
 * Export canonical untransposed SongProject to JSON v1.1 (SPEC Section 4.4).
 */
export function exportProjectToJsonV11(project: SongProject): string {
  const dto: SongProjectJsonV11 = {
    version: '1.1',
    meta: {
      title: project.meta.title,
      ppq: project.meta.ppq,
      audioOffsetMs: project.meta.audioOffsetMs,
      baseKey: {
        tonic: project.meta.baseKey.tonic,
        mode: project.meta.baseKey.mode,
      },
    },
    tempoMap: project.tempoMap.map((t) => ({
      bar: t.bar,
      beat: t.beat,
      bpm: t.bpm,
      startTick: t.startTick,
    })),
    timeSignatureMap: project.timeSignatureMap.map((ts) => ({
      bar: ts.bar,
      numerator: ts.numerator,
      denominator: ts.denominator,
    })),
    ...(project.keySignatureMap.length > 1
      ? {
          keySignatureMap: project.keySignatureMap.map((k) => ({
            bar: k.bar,
            startTick: k.startTick,
            tonic: k.tonic,
            mode: k.mode,
          })),
        }
      : {}),
    phrases: project.phrases.map((p) => ({
      id: p.id,
      start: { bar: p.start.bar, beat: p.start.beat },
      end: { bar: p.end.bar, beat: p.end.beat },
    })),
    measures: project.measures.map((m) => ({
      bar: m.bar,
      widthScale: m.widthScale,
      notes: m.notes.map((n) => ({
        startTick: n.startTick,
        durationTick: n.durationTick,
        pitch: {
          step: n.pitch.step,
          alter: n.pitch.alter,
          octave: n.pitch.octave,
        },
        isRap: n.isRap,
        isMelisma: n.isMelisma,
        lyrics: n.lyrics.map((l) => ({
          text: l.text,
          ...(l.ruby ? { ruby: l.ruby } : {}),
        })),
      })),
    })),
  };

  return JSON.stringify(dto, null, 2);
}

/**
 * Parse a JSON v1.1 (or compatible v1.0) project file into runtime SongProject.
 */
export function parseProjectFromJsonV11(jsonText: string, fileName: string): SongProject {
  let raw: SongProjectJsonV11;
  try {
    raw = JSON.parse(jsonText) as SongProjectJsonV11;
  } catch (err) {
    throw new Error(`JSON 格式解析失敗：${err instanceof Error ? err.message : String(err)}`);
  }

  if (!raw || typeof raw !== 'object' || !raw.meta || !Array.isArray(raw.measures)) {
    throw new Error('JSON 缺少必要的 meta 或 measures 欄位');
  }

  const ppq = Math.max(1, Number(raw.meta.ppq) || 480);
  const audioOffsetMs = Math.round(Number(raw.meta.audioOffsetMs) || 0);
  const baseKey: KeySignature = {
    tonic: raw.meta.baseKey?.tonic || 'C',
    mode: raw.meta.baseKey?.mode === 'minor' ? 'minor' : 'major',
  };

  const timeSignatureMap: TimeSignatureEvent[] =
    Array.isArray(raw.timeSignatureMap) && raw.timeSignatureMap.length > 0
      ? raw.timeSignatureMap.map((ts) => ({
          bar: Math.max(1, Number(ts.bar) || 1),
          numerator: Math.max(1, Number(ts.numerator) || 4),
          denominator: Math.max(1, Number(ts.denominator) || 4),
        }))
      : [{ bar: 1, numerator: 4, denominator: 4 }];

  let totalBars = 1;
  for (const m of raw.measures) {
    if (m.bar > totalBars) totalBars = m.bar;
  }
  if (Array.isArray(raw.phrases)) {
    for (const p of raw.phrases) {
      if (p.end?.bar > totalBars) totalBars = p.end.bar;
    }
  }

  const barProbe = new TimelineConverter(ppq, [], timeSignatureMap, totalBars, audioOffsetMs);

  const tempoMap: TempoEvent[] =
    Array.isArray(raw.tempoMap) && raw.tempoMap.length > 0
      ? raw.tempoMap.map((t) => {
          const bar = Math.max(1, Number(t.bar) || 1);
          const beat = Math.max(1, Number(t.beat) || 1);
          const startTick =
            typeof t.startTick === 'number' && !Number.isNaN(t.startTick)
              ? Math.max(0, Math.round(t.startTick))
              : barProbe.barBeatToTick(bar, beat);
          return { bar, beat, bpm: Number(t.bpm) || 120, startTick };
        })
      : [{ bar: 1, beat: 1, bpm: 120, startTick: 0 }];

  const keySignatureMap: KeySignatureEvent[] =
    Array.isArray(raw.keySignatureMap) && raw.keySignatureMap.length > 0
      ? raw.keySignatureMap
          .map((k) => {
            const bar = Math.max(1, Number(k.bar) || 1);
            const startTick =
              typeof k.startTick === 'number' && !Number.isNaN(k.startTick)
                ? Math.max(0, Math.round(k.startTick))
                : barProbe.getBarInfo(bar).startTick;
            return {
              bar,
              startTick,
              tonic: k.tonic || baseKey.tonic,
              mode: (k.mode === 'minor' ? 'minor' : 'major') as 'major' | 'minor',
            };
          })
          .sort((a, b) => a.startTick - b.startTick)
      : [{ bar: 1, startTick: 0, tonic: baseKey.tonic, mode: baseKey.mode }];

  const converter = new TimelineConverter(
    ppq,
    tempoMap,
    timeSignatureMap,
    totalBars,
    audioOffsetMs
  );

  const measuresByBar = new Map<number, MeasureData>();
  for (const m of raw.measures) {
    const bar = Math.max(1, Math.floor(m.bar));
    const notes: SongNote[] = Array.isArray(m.notes)
      ? m.notes.map((n) => {
          const pitch = {
            step: n.pitch?.step ?? 'C',
            alter: Number(n.pitch?.alter) || 0,
            octave: typeof n.pitch?.octave === 'number' ? n.pitch.octave : 4,
          };
          return {
            startTick: Math.max(0, Math.round(Number(n.startTick) || 0)),
            durationTick: Math.max(1, Math.round(Number(n.durationTick) || 1)),
            midi: pitchSpellingToMidi(pitch),
            pitch,
            isRap: Boolean(n.isRap),
            isMelisma: Boolean(n.isMelisma),
            lyrics: Array.isArray(n.lyrics)
              ? n.lyrics.map((l) => ({
                  text: String(l.text ?? ''),
                  ruby: l.ruby ?? null,
                }))
              : [],
          };
        })
      : [];
    measuresByBar.set(bar, {
      bar,
      widthScale: typeof m.widthScale === 'number' && m.widthScale > 0 ? m.widthScale : 1.0,
      notes,
    });
  }

  const measures: MeasureData[] = [];
  for (let bar = 1; bar <= totalBars; bar++) {
    measures.push(
      measuresByBar.get(bar) ?? {
        bar,
        widthScale: 1.0,
        notes: [],
      }
    );
  }

  const phrases: PhraseData[] = [];
  if (Array.isArray(raw.phrases) && raw.phrases.length > 0) {
    raw.phrases.forEach((p, idx) => {
      const start = {
        bar: Math.max(1, Number(p.start?.bar) || 1),
        beat: Math.max(1, Number(p.start?.beat) || 1),
      };
      const end = {
        bar: Math.max(start.bar, Number(p.end?.bar) || start.bar),
        beat: Math.max(1, Number(p.end?.beat) || 1),
      };
      const startTick = converter.barBeatToTick(start.bar, start.beat);
      const endTick = Math.max(startTick + 1, converter.phraseEndToTick(end));
      phrases.push({
        id: typeof p.id === 'number' ? p.id : idx + 1,
        start,
        end,
        startTick,
        endTick,
        startMs: converter.tickToScoreMs(startTick),
        endMs: converter.tickToScoreMs(endTick),
      });
    });
  } else {
    let id = 1;
    for (let bar = 1; bar <= totalBars; bar += 4) {
      const endBar = Math.min(totalBars, bar + 3);
      const endBarInfo = converter.getBarInfo(endBar);
      const startTick = converter.getBarInfo(bar).startTick;
      const endTick = endBarInfo.endTick;
      phrases.push({
        id: id++,
        start: { bar, beat: 1 },
        end: { bar: endBar, beat: endBarInfo.numerator },
        startTick,
        endTick,
        startMs: converter.tickToScoreMs(startTick),
        endMs: converter.tickToScoreMs(endTick),
      });
    }
  }

  return {
    version: '1.1',
    meta: {
      title: raw.meta.title || stripExtension(fileName),
      ppq,
      audioOffsetMs,
      baseKey,
    },
    tempoMap,
    timeSignatureMap,
    keySignatureMap,
    phrases,
    measures,
    totalBars,
    totalTicks: converter.totalTicks,
    totalScoreMs: converter.totalScoreMs,
  };
}
