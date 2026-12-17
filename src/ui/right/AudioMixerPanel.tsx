import { studioStore, useStudioState } from '../../state/studioStore';
import { GUIDE_INSTRUMENT_OPTIONS, type GuideInstrumentId } from '../../types/state';

export function AudioMixerPanel() {
  const { mixer, guideInstrument, recording } = useStudioState();

  return (
    <section className="ctrl-card">
      <div className="ctrl-card-header">
        <span className="ctrl-card-title">4. 三軌獨立混音</span>
      </div>

      {/* Accompaniment */}
      <div className="mixer-row">
        <span className="mixer-label">伴奏音樂</span>
        <button
          type="button"
          className={`btn btn-sm ${mixer.accompanimentMuted ? 'btn-danger' : ''}`}
          style={{ padding: '2px 4px' }}
          onClick={() =>
            studioStore.updateMixer({ accompanimentMuted: !mixer.accompanimentMuted })
          }
          title={mixer.accompanimentMuted ? '取消靜音' : '靜音'}
        >
          {mixer.accompanimentMuted ? '🔇' : '🔊'}
        </button>
        <input
          type="range"
          className="range-slider"
          min={0}
          max={1}
          step={0.01}
          value={mixer.accompanimentVolume}
          onChange={(e) =>
            studioStore.updateMixer({ accompanimentVolume: Number(e.target.value) })
          }
        />
        <span className="mixer-pct tabular-nums">
          {Math.round(mixer.accompanimentVolume * 100)}%
        </span>
      </div>

      {/* Guide Tone */}
      <div className="mixer-row">
        <span className="mixer-label">提示音</span>
        <button
          type="button"
          className={`btn btn-sm ${mixer.guideMuted ? 'btn-danger' : ''}`}
          style={{ padding: '2px 4px' }}
          onClick={() => studioStore.updateMixer({ guideMuted: !mixer.guideMuted })}
          title={mixer.guideMuted ? '取消靜音' : '靜音'}
        >
          {mixer.guideMuted ? '🔇' : '🔊'}
        </button>
        <input
          type="range"
          className="range-slider"
          min={0}
          max={1}
          step={0.01}
          value={mixer.guideVolume}
          onChange={(e) => studioStore.updateMixer({ guideVolume: Number(e.target.value) })}
        />
        <span className="mixer-pct tabular-nums">{Math.round(mixer.guideVolume * 100)}%</span>
      </div>

      {/* Guide Tone Instrument Selector (CHG-003) */}
      <div className="playback-row">
        <span style={{ fontSize: 11.5, color: 'var(--text-muted)', whiteSpace: 'nowrap', width: 56 }}>
          提示音色
        </span>
        <select
          className="studio-select grow"
          aria-label="提示音合成樂器"
          value={guideInstrument}
          onChange={(e) => studioStore.setGuideInstrument(e.target.value as GuideInstrumentId)}
        >
          {GUIDE_INSTRUMENT_OPTIONS.map((inst) => (
            <option key={inst.id} value={inst.id}>
              {inst.label}
            </option>
          ))}
        </select>
      </div>

      {/* Vocal Playback */}
      <div className="mixer-row">
        <span className="mixer-label" title={recording.isRecording ? '錄音期間自動靜音監聽' : ''}>
          錄音回放
        </span>
        <button
          type="button"
          className={`btn btn-sm ${
            mixer.playbackMuted || recording.isRecording ? 'btn-danger' : ''
          }`}
          style={{ padding: '2px 4px' }}
          onClick={() => studioStore.updateMixer({ playbackMuted: !mixer.playbackMuted })}
          title={
            recording.isRecording
              ? '錄音期間自動靜音回放監聽'
              : mixer.playbackMuted
                ? '取消靜音'
                : '靜音'
          }
        >
          {mixer.playbackMuted || recording.isRecording ? '🔇' : '🔊'}
        </button>
        <input
          type="range"
          className="range-slider"
          min={0}
          max={1}
          step={0.01}
          value={mixer.playbackVolume}
          onChange={(e) =>
            studioStore.updateMixer({ playbackVolume: Number(e.target.value) })
          }
        />
        <span className="mixer-pct tabular-nums">
          {Math.round(mixer.playbackVolume * 100)}%
        </span>
      </div>
    </section>
  );
}
