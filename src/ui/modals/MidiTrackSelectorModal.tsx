import { midiNumberToSimpleName } from '../../core/parsers/midiParser';
import { studioStore, useStudioState } from '../../state/studioStore';

export function MidiTrackSelectorModal() {
  const { midiTrackModal } = useStudioState();
  if (!midiTrackModal.open || !midiTrackModal.parsedMidi) return null;

  const { fileName, tracks } = midiTrackModal.parsedMidi;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="挑選主旋律音軌">
      <div className="modal-dialog">
        <div className="modal-header">
          <span className="modal-title">挑選主旋律音軌 — {fileName}</span>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => studioStore.cancelMidiTrackModal()}
          >
            ✕
          </button>
        </div>

        <div className="modal-body">
          <p className="modal-message">
            此 MIDI 檔案包含 {tracks.length} 條含有音符的音軌，請選擇作為主唱旋律的音軌：
          </p>

          <div className="track-option-list">
            {tracks.map((tr) => (
              <button
                key={tr.trackIndex}
                type="button"
                className="track-option-btn"
                onClick={() => studioStore.selectMidiTrack(tr.trackIndex)}
              >
                <span className="track-option-main">
                  #{tr.trackIndex + 1} — {tr.name}
                </span>
                <span className="track-option-meta tabular-nums">
                  {tr.notes.length} 音符 ｜ {midiNumberToSimpleName(tr.minMidi)} ~{' '}
                  {midiNumberToSimpleName(tr.maxMidi)}
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn"
            onClick={() => studioStore.cancelMidiTrackModal()}
          >
            取消
          </button>
        </div>
      </div>
    </div>
  );
}
