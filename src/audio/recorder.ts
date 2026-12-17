import type { RecordingState } from '../types/state';
import { encodeMonoWav16, triggerFileDownload } from './wavCodec';

/**
 * Manages timeline-aligned Punch-in overwrite recording buffer (Float32Array)
 * and independent read-only imported WAV playback buffer (SPEC Section 6.4).
 */
export class VocalRecorder {
  private isRecording = false;
  private masterBuffer = new Float32Array(0);
  private masterLengthSamples = 0;
  private writeSampleCursor = 0;
  private sampleRate = 48000;

  private importedBuffer: AudioBuffer | null = null;
  private importedName: string | null = null;
  private useImportedForPlayback = false;
  private playbackOffsetMs = 0;

  get recordingActive(): boolean {
    return this.isRecording;
  }

  get offsetMs(): number {
    return this.playbackOffsetMs;
  }

  setPlaybackOffsetMs(offsetMs: number): void {
    this.playbackOffsetMs = Math.round(offsetMs || 0);
  }

  startPunchIn(timelineMs: number, sampleRate: number): void {
    this.sampleRate = sampleRate || 48000;
    this.writeSampleCursor = Math.max(0, Math.round((timelineMs / 1000) * this.sampleRate));
    // Starting recording switches active playback source back to master buffer (SPEC 6.4)
    this.useImportedForPlayback = false;
    this.isRecording = true;
  }

  stop(): boolean {
    if (!this.isRecording) return false;
    this.isRecording = false;
    return true;
  }

  writePcmChunk(chunk: Float32Array, sampleRate: number): boolean {
    if (!this.isRecording || chunk.length === 0) return false;
    this.sampleRate = sampleRate || this.sampleRate;
    const endSample = this.writeSampleCursor + chunk.length;

    if (endSample > this.masterBuffer.length) {
      const newCapacity = Math.max(
        endSample + this.sampleRate * 10,
        this.masterBuffer.length * 2,
        65536
      );
      const grown = new Float32Array(newCapacity);
      grown.set(this.masterBuffer.subarray(0, this.masterLengthSamples));
      this.masterBuffer = grown;
    }

    // Overwrite exact timeline slice (preceding unwritten samples remain 0 silence)
    this.masterBuffer.set(chunk, this.writeSampleCursor);
    this.writeSampleCursor = endSample;
    if (endSample > this.masterLengthSamples) {
      this.masterLengthSamples = endSample;
    }

    // Report UI update roughly every 0.25s
    return this.writeSampleCursor % Math.max(1, this.sampleRate >> 2) < chunk.length;
  }

  clearMasterBuffer(): void {
    this.isRecording = false;
    this.masterBuffer = new Float32Array(0);
    this.masterLengthSamples = 0;
    this.writeSampleCursor = 0;
  }

  setImportedWav(audioBuffer: AudioBuffer, fileName: string): void {
    this.importedBuffer = audioBuffer;
    this.importedName = fileName;
    this.useImportedForPlayback = true;
  }

  getActivePlaybackBuffer(audioCtx: AudioContext): AudioBuffer | null {
    if (!this.useImportedForPlayback && this.masterLengthSamples > 0) {
      const sr = this.sampleRate || audioCtx.sampleRate;
      const buf = audioCtx.createBuffer(1, this.masterLengthSamples, sr);
      buf.copyToChannel(this.masterBuffer.subarray(0, this.masterLengthSamples), 0);
      return buf;
    }
    if (this.useImportedForPlayback && this.importedBuffer) {
      return this.importedBuffer;
    }
    return null;
  }

  exportMasterWav(songTitle: string): boolean {
    if (this.masterLengthSamples === 0) return false;
    const safeTitle = (songTitle || 'SingingStudio').replace(/[\\/:*?"<>|]/g, '_');
    const wavBlob = encodeMonoWav16(
      this.masterBuffer.subarray(0, this.masterLengthSamples),
      this.sampleRate
    );
    triggerFileDownload(wavBlob, `${safeTitle}_vocal.wav`);
    return true;
  }

  getStateSnapshot(): RecordingState {
    const durationSec =
      this.useImportedForPlayback && this.importedBuffer
        ? this.importedBuffer.duration
        : this.masterLengthSamples / Math.max(1, this.sampleRate);

    return {
      isRecording: this.isRecording,
      durationSec,
      hasRecording: this.masterLengthSamples > 0,
      hasImportedWav: this.importedBuffer !== null,
      importedWavName: this.importedName,
      useImportedForPlayback: this.useImportedForPlayback,
      playbackOffsetMs: this.playbackOffsetMs,
    };
  }
}
