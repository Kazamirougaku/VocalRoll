import { studioStore, useStudioState } from '../../state/studioStore';

export function SongStatusFooter() {
  const state = useStudioState();
  const project = state.project;
  const converter = studioStore.getConverter();

  let barBeatText = '--:--';
  let bpmText = '--';
  let timeSigText = '--/--';

  if (project && converter) {
    const scoreMs = converter.timelineMsToScoreMs(state.currentTimelineMs);
    if (scoreMs < 0) {
      barBeatText = '前奏待機 (1:1)';
      const firstBar = converter.getBarInfo(1);
      bpmText = String(Math.round(converter.getTempoAtTick(0)));
      timeSigText = `${firstBar.numerator}/${firstBar.denominator}`;
    } else {
      const tick = converter.scoreMsToTick(scoreMs);
      const bb = converter.tickToBarBeat(tick);
      barBeatText = `${bb.bar}:${bb.beat.toFixed(1)}`;
      const baseBpm = Math.round(converter.getTempoAtTick(tick));
      bpmText =
        Math.abs(state.playbackRate - 1.0) > 1e-3
          ? `${baseBpm} (×${Math.round(state.playbackRate * 100)}%)`
          : String(baseBpm);
      timeSigText = `${bb.numerator}/${bb.denominator}`;
    }
  }

  return (
    <footer className="bottom-status-bar">
      <div
        className={`footer-song-title ${project ? '' : 'is-placeholder'}`}
        title={project?.meta.title ?? ''}
      >
        {project ? project.meta.title : '尚未載入曲目 — 請由右側拖放 MIDI / 歌詞 / 伴奏或 JSON 專案檔'}
      </div>

      <div className="footer-metrics tabular-nums">
        <div className="footer-metric-pill">
          <span className="k">小節:拍點</span>
          <span className="v">{barBeatText}</span>
        </div>
        <div className="footer-metric-pill">
          <span className="k">BPM:</span>
          <span className="v">{bpmText}</span>
        </div>
        <div className="footer-metric-pill">
          <span className="k">拍號:</span>
          <span className="v">{timeSigText}</span>
        </div>
      </div>
    </footer>
  );
}
