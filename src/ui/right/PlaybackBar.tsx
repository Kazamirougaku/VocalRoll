import { useState } from 'react';
import { studioStore, useStudioState } from '../../state/studioStore';
import type { LoopMode } from '../../types/state';

function formatTimeMMSSd(ms: number): string {
  const safe = Math.max(0, ms);
  const totalSec = safe / 1000;
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const tenths = Math.floor((safe % 1000) / 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

function getLoopLabel(mode: LoopMode): string {
  switch (mode) {
    case 'singlePhrase':
      return 'Loop: 單句';
    case 'allSong':
      return 'Loop: 全曲';
    default:
      return 'Loop: 關閉';
  }
}

const SPEED_PRESETS = [25, 50, 75, 100, 150, 200] as const;

export function PlaybackBar() {
  const state = useStudioState();
  const [barInput, setBarInput] = useState('1');

  const phrases = state.project?.phrases ?? [];
  const hasPlayable = state.totalTimelineMs > 0;
  const hasPhrases = phrases.length > 0;
  const speedPercent = Math.round(state.playbackRate * 100);

  const handleJumpBar = () => {
    const parsed = Number.parseInt(barInput, 10);
    if (!Number.isNaN(parsed) && parsed >= 1) {
      void studioStore.jumpToBar(parsed);
    }
  };

  return (
    <section className="ctrl-card">
      <div className="ctrl-card-header">
        <span className="ctrl-card-title">3. 播放控制與跳轉</span>
        <button
          type="button"
          className={`btn btn-sm ${state.loopMode !== 'off' ? 'btn-accent' : ''}`}
          onClick={() => studioStore.cycleLoopMode()}
          title="循環模式切換：關閉 → 單句循環 → 全曲循環"
        >
          {getLoopLabel(state.loopMode)}
        </button>
      </div>

      {/* Play / Pause / Stop */}
      <div className="playback-row">
        <button
          type="button"
          className={`btn grow ${state.isPlaying ? 'btn-active' : 'btn-accent'}`}
          disabled={!hasPlayable}
          onClick={() => void studioStore.togglePlay()}
        >
          {state.isPlaying ? '⏸ 暫停' : '▶ 播放'}
        </button>
        <button
          type="button"
          className="btn"
          disabled={!hasPlayable}
          onClick={() => studioStore.stop()}
          title="停止並歸零"
        >
          ⏹ 歸零
        </button>
      </div>

      {/* Progress slider & MM:SS.d */}
      <div>
        <input
          type="range"
          className="range-slider"
          min={0}
          max={Math.max(1, Math.round(state.totalTimelineMs))}
          value={Math.min(
            Math.round(state.totalTimelineMs),
            Math.round(state.currentTimelineMs)
          )}
          disabled={!hasPlayable}
          onChange={(e) => void studioStore.seekToTimelineMs(Number(e.target.value))}
        />
        <div className="time-readout tabular-nums">
          <span>{formatTimeMMSSd(state.currentTimelineMs)}</span>
          <span>{formatTimeMMSSd(state.totalTimelineMs)}</span>
        </div>
      </div>

      {/* Jump to Bar */}
      <div className="playback-row">
        <span style={{ fontSize: 11.5, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
          跳至小節
        </span>
        <input
          type="number"
          className="studio-input grow tabular-nums"
          min={1}
          max={state.project?.totalBars ?? 999}
          value={barInput}
          disabled={!state.project}
          onChange={(e) => setBarInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleJumpBar();
          }}
        />
        <button
          type="button"
          className="btn btn-sm"
          disabled={!state.project}
          onClick={handleJumpBar}
        >
          跳轉
        </button>
      </div>

      {/* Phrase Prev / Dropdown / Next */}
      <div className="playback-row">
        <button
          type="button"
          className="btn btn-sm"
          disabled={!hasPhrases || state.activePhraseIndex <= 0}
          onClick={() => void studioStore.prevPhrase()}
          title="上一句"
        >
          ◀
        </button>

        <select
          className="studio-select grow tabular-nums"
          aria-label="選擇樂句"
          disabled={!hasPhrases}
          value={hasPhrases ? state.activePhraseIndex : ''}
          onChange={(e) => void studioStore.selectPhrase(Number(e.target.value))}
        >
          {!hasPhrases ? (
            <option value="">尚無樂句</option>
          ) : (
            phrases.map((p, idx) => (
              <option key={p.id} value={idx}>
                {p.id}. {p.start.bar}.{p.start.beat} - {p.end.bar}.{p.end.beat}
              </option>
            ))
          )}
        </select>

        <button
          type="button"
          className="btn btn-sm"
          disabled={!hasPhrases || state.activePhraseIndex >= phrases.length - 1}
          onClick={() => void studioStore.nextPhrase()}
          title="下一句"
        >
          ▶
        </button>
      </div>

      {/* Playback Speed Control (25%..200%, slider + quick presets, CHG-027) */}
      <div className="speed-control-block">
        <div className="speed-header-row">
          <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>播放速度</span>
          <span
            className={`speed-value tabular-nums ${speedPercent !== 100 ? 'is-modified' : ''}`}
          >
            {speedPercent}%
          </span>
        </div>

        <input
          type="range"
          className="range-slider"
          aria-label="播放速度調整（25% 至 200%）"
          min={25}
          max={200}
          step={5}
          value={speedPercent}
          onChange={(e) => void studioStore.setPlaybackRate(Number(e.target.value) / 100)}
        />

        <div className="speed-preset-grid">
          {SPEED_PRESETS.map((pct) => (
            <button
              key={pct}
              type="button"
              className={`btn btn-xs tabular-nums ${speedPercent === pct ? 'btn-active' : ''}`}
              onClick={() => void studioStore.setPlaybackRate(pct / 100)}
            >
              {pct}%
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
