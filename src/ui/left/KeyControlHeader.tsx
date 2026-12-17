import { formatKeyDisplay } from '../../core/theory/lineOfFifths';
import { isModulatedFromBaseKey } from '../../core/timeline/timelineConverter';
import { studioStore, useStudioState } from '../../state/studioStore';
import type { StaffLyricPlacement } from '../../types/state';

function formatSigned(n: number): string {
  if (n > 0) return `+${n}`;
  return String(n);
}

export function KeyControlHeader() {
  const state = useStudioState();
  const baseKey = state.project?.meta.baseKey ?? null;
  const activeOrigKey = studioStore.getActiveOriginalKey();
  const effectiveKey = studioStore.getEffectiveKey();

  const isModulated =
    baseKey !== null &&
    activeOrigKey !== null &&
    isModulatedFromBaseKey(activeOrigKey, baseKey);

  return (
    <header className="top-header-bar">
      {/* 1. Key & Transposition Controls */}
      <div className="header-group">
        <div className="header-key-chip">
          <span className="label">原調：</span>
          <span className="value">{formatKeyDisplay(baseKey)}</span>
        </div>

        <div
          className={`header-key-chip modulation-chip ${isModulated ? 'is-modulated' : 'is-idle'}`}
          title="MIDI 0xFF 0x59 曲中轉調段落指示"
        >
          <span className="label">轉調：</span>
          <span className="value">{isModulated ? formatKeyDisplay(activeOrigKey) : ''}</span>
        </div>

        <div className="shift-cluster" title="八度移位（僅影響譜面與提示音，不動伴奏）">
          <button
            type="button"
            className="btn btn-sm"
            disabled={state.octaveShift <= -2}
            onClick={() => void studioStore.adjustOctaveShift(-1)}
          >
            -8度
          </button>
          {state.octaveShift !== 0 && (
            <span className="octave-badge tabular-nums">
              8度: {formatSigned(state.octaveShift)}
            </span>
          )}
          <button
            type="button"
            className="btn btn-sm"
            disabled={state.octaveShift >= 2}
            onClick={() => void studioStore.adjustOctaveShift(1)}
          >
            +8度
          </button>
        </div>

        <div className="shift-cluster" title="即時移調（同步更新譜面、提示音與伴奏音高）">
          <button
            type="button"
            className="btn btn-sm"
            disabled={state.semitoneShift <= -24}
            onClick={() => void studioStore.adjustSemitoneShift(-1)}
          >
            -半音
          </button>
          <span className="shift-readout tabular-nums">
            移調：{formatSigned(state.semitoneShift)}
          </span>
          <button
            type="button"
            className="btn btn-sm"
            disabled={state.semitoneShift >= 24}
            onClick={() => void studioStore.adjustSemitoneShift(1)}
          >
            +半音
          </button>
        </div>

        <div className="header-key-chip effective-chip">
          <span className="label">=&gt; 當前真正調性：</span>
          <span className="value">{formatKeyDisplay(effectiveKey)}</span>
        </div>
      </div>

      {/* 2. View Mode & Display Preferences (Right-aligned: Lyrics -> English/Jianpu -> Staff/MIDI Editor, CHG-005/006) */}
      <div className="header-group">
        {state.viewMode === 'staff' && (
          <select
            className="studio-select"
            aria-label="五線譜歌詞位置"
            value={state.staffLyricPlacement}
            onChange={(e) =>
              studioStore.setStaffLyricPlacement(e.target.value as StaffLyricPlacement)
            }
          >
            <option value="bottom">歌詞：集中底部</option>
            <option value="top">歌詞：集中頂部</option>
            <option value="smart">歌詞：智慧音域外(實驗)</option>
          </select>
        )}

        <button
          type="button"
          className="segmented segmented-toggle"
          role="switch"
          aria-checked={state.lineLabelMode === 'jianpu'}
          aria-label="切換音高標記格式（英文 C4 / 簡譜 1）"
          title="點擊任意處切換英文 / 簡譜顯示"
          onClick={() =>
            studioStore.setLineLabelMode(
              state.lineLabelMode === 'english' ? 'jianpu' : 'english'
            )
          }
        >
          <span className={state.lineLabelMode === 'english' ? 'is-selected' : ''}>
            英文 C4
          </span>
          <span className={state.lineLabelMode === 'jianpu' ? 'is-selected' : ''}>
            簡譜 1
          </span>
        </button>

        <button
          type="button"
          className="segmented segmented-toggle"
          role="switch"
          aria-checked={state.viewMode === 'pianoRoll'}
          aria-label="切換視圖模式（五線譜 / MIDI 編輯器）"
          title="點擊任意處切換五線譜 / MIDI 編輯器"
          onClick={() =>
            studioStore.setViewMode(state.viewMode === 'staff' ? 'pianoRoll' : 'staff')
          }
        >
          <span className={state.viewMode === 'staff' ? 'is-selected' : ''}>五線譜</span>
          <span className={state.viewMode === 'pianoRoll' ? 'is-selected' : ''}>
            MIDI 編輯器
          </span>
        </button>
      </div>
    </header>
  );
}
