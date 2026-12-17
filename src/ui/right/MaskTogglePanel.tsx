import { studioStore, useStudioState } from '../../state/studioStore';

export function MaskTogglePanel() {
  const { maskHideRuby, maskHideLyrics, maskHidePitch } = useStudioState();

  return (
    <section className="ctrl-card">
      <div className="ctrl-card-header">
        <span className="ctrl-card-title">6. 記憶遮罩</span>
      </div>

      <div className="mask-grid">
        <button
          type="button"
          className={`btn btn-sm ${maskHideRuby ? 'btn-active' : ''}`}
          onClick={() => studioStore.toggleMask('ruby')}
        >
          隱藏拼音
        </button>
        <button
          type="button"
          className={`btn btn-sm ${maskHideLyrics ? 'btn-active' : ''}`}
          onClick={() => studioStore.toggleMask('lyrics')}
        >
          隱藏歌詞
        </button>
        <button
          type="button"
          className={`btn btn-sm ${maskHidePitch ? 'btn-active' : ''}`}
          onClick={() => studioStore.toggleMask('pitch')}
        >
          隱藏音高
        </button>
      </div>
    </section>
  );
}
