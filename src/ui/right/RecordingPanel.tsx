import { useRef } from 'react';
import { studioStore, useStudioState } from '../../state/studioStore';

function formatDurationSec(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(1).padStart(4, '0')}`;
}

export function RecordingPanel() {
  const { recording, micEnabled } = useStudioState();
  const wavInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <section className="ctrl-card">
      <div className="ctrl-card-header">
        <span className="ctrl-card-title">8. 錄音與回放校準</span>
        <span className="ctrl-card-meta tabular-nums">
          {formatDurationSec(recording.durationSec)}
        </span>
      </div>

      <button
        type="button"
        className={`btn ${recording.isRecording ? 'btn-danger' : 'btn-accent'}`}
        disabled={!micEnabled && !recording.isRecording}
        onClick={() => studioStore.toggleRecording()}
        title={micEnabled ? '於目前時間軸位置 Punch-in 覆寫錄音' : '請先開啟麥克風'}
      >
        {recording.isRecording ? '⏹ 停止錄音' : '⏺ 開始錄音'}
      </button>

      <div className="rec-actions">
        <button
          type="button"
          className="btn btn-sm"
          disabled={!recording.hasRecording}
          onClick={() => studioStore.exportRecordingWav()}
        >
          匯出 WAV
        </button>

        <button
          type="button"
          className="btn btn-sm"
          onClick={() => wavInputRef.current?.click()}
          title="匯入外部唯讀人聲 WAV 進行同步回放對照（不覆蓋主錄音緩衝）"
        >
          匯入 WAV
        </button>
        <input
          ref={wavInputRef}
          type="file"
          accept=".wav,audio/wav"
          style={{ display: 'none' }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) {
              void studioStore.importPlaybackWav(f);
              e.target.value = '';
            }
          }}
        />
      </div>

      {recording.hasImportedWav && recording.importedWavName && (
        <div
          style={{
            fontSize: 11,
            color: recording.useImportedForPlayback ? 'var(--accent-color)' : 'var(--text-muted)',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
          title={recording.importedWavName}
        >
          {recording.useImportedForPlayback ? '▶ 唯讀回放：' : '已暫存匯入：'}
          {recording.importedWavName}
        </div>
      )}

      {/* Playback Offset(ms) */}
      <div className="offset-row">
        <span style={{ color: 'var(--text-muted)' }} title="正值提前起播抵消錄音延遲，負值延後起播">
          Offset (ms)
        </span>
        <div className="offset-controls">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => studioStore.setPlaybackOffsetMs(recording.playbackOffsetMs - 10)}
          >
            -10
          </button>
          <input
            type="number"
            className="studio-input offset-input tabular-nums"
            step={1}
            value={recording.playbackOffsetMs}
            onChange={(e) => {
              const v = Number.parseInt(e.target.value, 10);
              studioStore.setPlaybackOffsetMs(Number.isNaN(v) ? 0 : v);
            }}
          />
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => studioStore.setPlaybackOffsetMs(recording.playbackOffsetMs + 10)}
          >
            +10
          </button>
        </div>
      </div>
    </section>
  );
}
