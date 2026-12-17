import { studioStore, useStudioState } from '../../state/studioStore';

export function MicTunerPanel() {
  const { micEnabled, micTelemetry } = useStudioState();

  // Map -60 .. 0 dBFS to 0 .. 100%
  const rmsPct = micEnabled
    ? Math.max(0, Math.min(100, ((micTelemetry.rmsDb + 60) / 60) * 100))
    : 0;

  // Map -50 .. +50 cents to 0 .. 100%
  const clampedCents = Math.max(-50, Math.min(50, micTelemetry.errorCents));
  const needlePct = ((clampedCents + 50) / 100) * 100;

  let needleColor = 'var(--pitch-accurate)';
  if (micTelemetry.errorCents > 20) needleColor = 'var(--pitch-high)';
  else if (micTelemetry.errorCents < -20) needleColor = 'var(--pitch-low)';

  const showNeedle = micEnabled && micTelemetry.hasValidPitch && !micTelemetry.isRap;

  const targetText = micTelemetry.isRap
    ? 'RAP 模式'
    : micTelemetry.targetHz > 0
      ? `${micTelemetry.targetNoteName} (${micTelemetry.targetHz.toFixed(0)})`
      : '--';

  const detectedText =
    micEnabled && micTelemetry.detectedHz > 0
      ? `${micTelemetry.detectedHz.toFixed(1)} Hz`
      : '--';

  const errorText = micTelemetry.isRap
    ? 'RAP 模式'
    : showNeedle
      ? `${micTelemetry.errorCents >= 0 ? '+' : ''}${micTelemetry.errorCents.toFixed(0)} c`
      : '--';

  return (
    <section className="ctrl-card">
      <div className="ctrl-card-header">
        <span className="ctrl-card-title">7. 麥克風與調音誤差</span>
        <button
          type="button"
          className={`btn btn-sm ${micEnabled ? 'btn-active' : ''}`}
          onClick={() => void studioStore.toggleMic()}
        >
          {micEnabled ? '🎙 麥克風已開' : '🎙 開啟麥克風'}
        </button>
      </div>

      {/* RMS Bar + CLIP Peak Hold Lamp */}
      <div className="rms-row">
        <div className="rms-track" title={`輸入電平: ${micTelemetry.rmsDb.toFixed(1)} dBFS`}>
          <div className="rms-fill" style={{ width: `${rmsPct}%` }} />
        </div>
        <span className={`clip-lamp ${micTelemetry.isClipping ? 'is-clipping' : ''}`}>
          CLIP
        </span>
      </div>

      {/* ±50c Needle Gauge with ±20c Green Safe Zone */}
      <div>
        <div className="tuner-gauge">
          <div className="tuner-safe-zone" />
          <div className="tuner-center-line" />
          {showNeedle && (
            <div
              className="tuner-needle"
              style={{ left: `${needlePct}%`, backgroundColor: needleColor }}
            />
          )}
        </div>
        <div className="tuner-scale tabular-nums">
          <span>-50c</span>
          <span>-20c</span>
          <span>0</span>
          <span>+20c</span>
          <span>+50c</span>
        </div>
      </div>

      {/* Readouts */}
      <div className="tuner-readouts">
        <div className="tuner-box">
          <div className="k">目標</div>
          <div className="v">{targetText}</div>
        </div>
        <div className="tuner-box">
          <div className="k">實測</div>
          <div className="v">{detectedText}</div>
        </div>
        <div className="tuner-box">
          <div className="k">誤差</div>
          <div className="v" style={{ color: showNeedle ? needleColor : undefined }}>
            {errorText}
          </div>
        </div>
      </div>
    </section>
  );
}
