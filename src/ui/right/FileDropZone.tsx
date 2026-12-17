import { useRef, useState, type DragEvent } from 'react';
import { studioStore, useStudioState } from '../../state/studioStore';

const ACCEPT_ATTR = '.mid,.midi,.txt,.json,.mp3,.wav,.flac,.m4a,.ogg';

export function FileDropZone() {
  const { project, fileStatus } = useStudioState();
  const [isDragging, setIsDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const onDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void studioStore.handleFiles(e.dataTransfer.files);
    }
  };

  return (
    <section className="ctrl-card">
      <div className="ctrl-card-header">
        <span className="ctrl-card-title">2. 檔案載入</span>
        <button
          type="button"
          className="btn btn-sm btn-accent"
          disabled={!project}
          onClick={() => studioStore.exportProjectJson()}
          title="匯出未套用即時移調與八度的基準 JSON v1.1 專案"
        >
          匯出 JSON
        </button>
      </div>

      <div
        className={`drop-zone ${isDragging ? 'is-dragging' : ''}`}
        role="button"
        tabIndex={0}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click();
        }}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        <div className="drop-zone-main">拖放或點擊載入多檔</div>
        <div className="drop-zone-sub">.mid / .txt / .json / .mp3 / .wav / .flac / .m4a / .ogg</div>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPT_ATTR}
          style={{ display: 'none' }}
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              void studioStore.handleFiles(e.target.files);
              e.target.value = '';
            }
          }}
        />
      </div>

      <div className="file-status-list">
        <div className="file-status-row">
          <span className="tag">樂譜</span>
          <span
            className={`val ${fileStatus.scoreName ? '' : 'empty'}`}
            title={fileStatus.scoreName ?? ''}
          >
            {fileStatus.scoreName ?? '未載入'}
          </span>
        </div>
        <div className="file-status-row">
          <span className="tag">歌詞</span>
          <span
            className={`val ${fileStatus.lyricsName ? '' : 'empty'}`}
            title={fileStatus.lyricsName ?? ''}
          >
            {fileStatus.lyricsName ?? '未載入'}
          </span>
        </div>
        <div className="file-status-row">
          <span className="tag">伴奏</span>
          <span
            className={`val ${fileStatus.accompanimentName ? '' : 'empty'}`}
            title={fileStatus.accompanimentName ?? ''}
          >
            {fileStatus.accompanimentName ?? '未載入'}
          </span>
        </div>
      </div>
    </section>
  );
}
