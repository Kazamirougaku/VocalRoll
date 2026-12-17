import type {
  MidiKeySigRaw,
  MidiRawNote,
  MidiTempoRaw,
  MidiTimeSigRaw,
  MidiTrackData,
  ParsedMidiFile,
} from '../../types/song';

class ByteReader {
  private readonly view: DataView;
  private readonly bytes: Uint8Array;
  public pos = 0;

  constructor(buffer: ArrayBuffer) {
    this.view = new DataView(buffer);
    this.bytes = new Uint8Array(buffer);
  }

  get length(): number {
    return this.bytes.length;
  }

  eof(): boolean {
    return this.pos >= this.bytes.length;
  }

  readUint8(): number {
    if (this.pos >= this.bytes.length) throw new Error('MIDI 檔案意外結束');
    return this.bytes[this.pos++];
  }

  readInt8(): number {
    if (this.pos >= this.bytes.length) throw new Error('MIDI 檔案意外結束');
    const v = this.view.getInt8(this.pos);
    this.pos += 1;
    return v;
  }

  readUint16(): number {
    if (this.pos + 2 > this.bytes.length) throw new Error('MIDI 檔案意外結束');
    const v = this.view.getUint16(this.pos, false);
    this.pos += 2;
    return v;
  }

  readUint32(): number {
    if (this.pos + 4 > this.bytes.length) throw new Error('MIDI 檔案意外結束');
    const v = this.view.getUint32(this.pos, false);
    this.pos += 4;
    return v;
  }

  readAscii(len: number): string {
    if (this.pos + len > this.bytes.length) throw new Error('MIDI 檔案意外結束');
    let out = '';
    for (let i = 0; i < len; i++) {
      out += String.fromCharCode(this.bytes[this.pos + i]);
    }
    this.pos += len;
    return out;
  }

  readBytes(len: number): Uint8Array {
    const safeLen = Math.min(len, Math.max(0, this.bytes.length - this.pos));
    const slice = this.bytes.subarray(this.pos, this.pos + safeLen);
    this.pos += safeLen;
    return slice;
  }

  readVlq(): number {
    let value = 0;
    for (let i = 0; i < 4; i++) {
      const b = this.readUint8();
      value = (value << 7) | (b & 0x7f);
      if ((b & 0x80) === 0) break;
    }
    return value;
  }

  skip(len: number): void {
    this.pos = Math.min(this.bytes.length, this.pos + Math.max(0, len));
  }
}

function decodeTrackName(bytes: Uint8Array): string {
  try {
    const utf8 = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return utf8.replace(/\0/g, '').trim();
  } catch {
    let out = '';
    for (let i = 0; i < bytes.length; i++) {
      if (bytes[i] !== 0) out += String.fromCharCode(bytes[i]);
    }
    return out.trim();
  }
}

/**
 * Pure TypeScript Standard MIDI File (SMF Type 0 / Type 1) parser (SPEC Section 4.2).
 */
export function parseMidiArrayBuffer(buffer: ArrayBuffer, fileName: string): ParsedMidiFile {
  const reader = new ByteReader(buffer);
  const headerId = reader.readAscii(4);
  if (headerId !== 'MThd') {
    throw new Error(`無效的 MIDI 標頭（預期 MThd，實際為 "${headerId}"）`);
  }

  const headerLen = reader.readUint32();
  const format = reader.readUint16();
  const numTracks = reader.readUint16();
  const division = reader.readUint16();

  if (format !== 0 && format !== 1) {
    throw new Error(`不支援的 MIDI 格式 Type ${format}（僅支援 Type 0 / Type 1）`);
  }
  if ((division & 0x8000) !== 0) {
    throw new Error('不支援 SMPTE 時間碼模式的 MIDI 檔案，請改以 PPQ 格式匯出');
  }
  const ppq = division || 480;
  if (headerLen > 6) {
    reader.skip(headerLen - 6);
  }

  const tempos: MidiTempoRaw[] = [];
  const timeSignatures: MidiTimeSigRaw[] = [];
  const keySignatures: MidiKeySigRaw[] = [];
  const tracks: MidiTrackData[] = [];

  for (let t = 0; t < numTracks && !reader.eof(); t++) {
    const chunkId = reader.readAscii(4);
    const chunkLen = reader.readUint32();
    const chunkEnd = Math.min(reader.length, reader.pos + chunkLen);

    if (chunkId !== 'MTrk') {
      reader.pos = chunkEnd;
      continue;
    }

    let absTick = 0;
    let runningStatus = 0;
    let trackName = '';
    const notes: MidiRawNote[] = [];
    // Active notes keyed by (channel << 8) | midi -> FIFO array of note starts
    const openNotes = new Map<number, Array<{ startTick: number; velocity: number }>>();

    while (reader.pos < chunkEnd) {
      const delta = reader.readVlq();
      absTick += delta;
      if (reader.pos >= chunkEnd) break;

      let statusByte = reader.readUint8();
      if (statusByte < 0x80) {
        // Running status: rewind 1 byte so data byte is read next
        reader.pos -= 1;
        if (runningStatus === 0) {
          throw new Error(`軌道 ${t + 1} 出現無效的 Running Status`);
        }
        statusByte = runningStatus;
      } else if (statusByte < 0xf0) {
        runningStatus = statusByte;
      } else if (statusByte === 0xf0 || statusByte === 0xf7) {
        // SysEx clears running status
        runningStatus = 0;
        const sysExLen = reader.readVlq();
        reader.skip(sysExLen);
        continue;
      } else if (statusByte === 0xff) {
        // Meta event (does not technically clear running status in all files, leave as-is)
        const metaType = reader.readUint8();
        const metaLen = reader.readVlq();
        const metaEnd = Math.min(chunkEnd, reader.pos + metaLen);

        if (metaType === 0x03) {
          const nameBytes = reader.readBytes(metaLen);
          const decoded = decodeTrackName(nameBytes);
          if (decoded && !trackName) trackName = decoded;
        } else if (metaType === 0x51 && metaLen === 3) {
          const b0 = reader.readUint8();
          const b1 = reader.readUint8();
          const b2 = reader.readUint8();
          const usPerQuarter = (b0 << 16) | (b1 << 8) | b2;
          if (usPerQuarter > 0) {
            tempos.push({ tick: absTick, bpm: 60_000_000 / usPerQuarter });
          }
        } else if (metaType === 0x58 && metaLen >= 2) {
          const nn = reader.readUint8();
          const dd = reader.readUint8();
          const denominator = Math.pow(2, dd);
          if (nn > 0 && denominator > 0) {
            timeSignatures.push({ tick: absTick, numerator: nn, denominator });
          }
        } else if (metaType === 0x59 && metaLen === 2) {
          const sf = reader.readInt8();
          const mi = reader.readUint8();
          keySignatures.push({ tick: absTick, sf, mi });
        } else if (metaType === 0x2f) {
          reader.pos = chunkEnd;
          break;
        }
        reader.pos = metaEnd;
        continue;
      } else {
        // Other system common/realtime bytes
        runningStatus = 0;
        if (statusByte === 0xf1 || statusByte === 0xf3) reader.skip(1);
        else if (statusByte === 0xf2) reader.skip(2);
        continue;
      }

      const eventType = statusByte & 0xf0;
      const channel = statusByte & 0x0f;

      if (eventType === 0x80 || eventType === 0x90) {
        const midi = reader.readUint8() & 0x7f;
        const velocity = reader.readUint8() & 0x7f;
        const key = (channel << 8) | midi;

        if (eventType === 0x90 && velocity > 0) {
          let queue = openNotes.get(key);
          if (!queue) {
            queue = [];
            openNotes.set(key, queue);
          }
          queue.push({ startTick: absTick, velocity });
        } else {
          const queue = openNotes.get(key);
          if (queue && queue.length > 0) {
            const started = queue.shift()!;
            notes.push({
              startTick: started.startTick,
              endTick: Math.max(started.startTick + 1, absTick),
              midi,
              velocity: started.velocity,
            });
          }
        }
      } else if (eventType === 0xa0 || eventType === 0xb0 || eventType === 0xe0) {
        reader.skip(2);
      } else if (eventType === 0xc0 || eventType === 0xd0) {
        reader.skip(1);
      }
    }

    // Close any unclosed Note On events
    for (const [key, queue] of openNotes.entries()) {
      const midi = key & 0x7f;
      for (const started of queue) {
        notes.push({
          startTick: started.startTick,
          endTick: Math.max(started.startTick + 1, absTick),
          midi,
          velocity: started.velocity,
        });
      }
    }

    reader.pos = chunkEnd;

    if (notes.length > 0) {
      let minMidi = 127;
      let maxMidi = 0;
      for (const n of notes) {
        if (n.midi < minMidi) minMidi = n.midi;
        if (n.midi > maxMidi) maxMidi = n.midi;
      }
      tracks.push({
        trackIndex: t,
        name: trackName || `Track ${t + 1}`,
        notes,
        minMidi,
        maxMidi,
      });
    }
  }

  tempos.sort((a, b) => a.tick - b.tick);
  timeSignatures.sort((a, b) => a.tick - b.tick);
  keySignatures.sort((a, b) => a.tick - b.tick);

  return {
    fileName,
    format,
    ppq,
    tracks,
    tempos,
    timeSignatures,
    keySignatures,
  };
}

/**
 * Monophonic note purification WITHOUT quantization (SPEC Section 4.2):
 * - Sort by startTick ascending, then midi descending (retain highest pitch on chords).
 * - If prev.endTick > curr.startTick, truncate prev.endTick to curr.startTick (minimum 1 tick).
 */
export function purifyMonophonicNotes(rawNotes: MidiRawNote[]): MidiRawNote[] {
  if (rawNotes.length === 0) return [];

  const sorted = [...rawNotes].sort((a, b) => {
    if (a.startTick !== b.startTick) return a.startTick - b.startTick;
    return b.midi - a.midi;
  });

  const mono: MidiRawNote[] = [];
  for (const n of sorted) {
    const startTick = Math.max(0, Math.round(n.startTick));
    const endTick = Math.max(startTick + 1, Math.round(n.endTick));

    if (mono.length > 0) {
      const prev = mono[mono.length - 1];
      if (prev.startTick === startTick) {
        // Same startTick: highest midi was already kept first
        continue;
      }
      if (prev.endTick > startTick) {
        prev.endTick = Math.max(prev.startTick + 1, startTick);
      }
    }

    mono.push({
      startTick,
      endTick,
      midi: n.midi,
      velocity: n.velocity,
    });
  }

  return mono;
}

const MIDI_NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

export function midiNumberToSimpleName(midi: number): string {
  const pc = ((midi % 12) + 12) % 12;
  const oct = Math.floor(midi / 12) - 1;
  return `${MIDI_NOTE_NAMES[pc]}${oct}`;
}
