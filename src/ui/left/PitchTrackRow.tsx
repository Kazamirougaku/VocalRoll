import { useEffect, useRef } from 'react';
import type { PhraseData } from '../../types/song';
import type { RowId } from '../../types/state';
import { trackStageRegistry } from '../../renderers/trackCanvasController';
import { studioStore } from '../../state/studioStore';

interface PitchTrackRowProps {
  rowId: RowId;
  isActive: boolean;
  isFadingOut: boolean;
  hasProject: boolean;
  phrase: PhraseData | null;
}

function formatBeatNum(beat: number): string {
  return Number.isInteger(beat) ? String(beat) : beat.toFixed(1);
}

function buildStatusBadge(
  hasProject: boolean,
  isActive: boolean,
  phrase: PhraseData | null
): string {
  if (!hasProject) return '待機';
  if (!phrase) return '空白預備';
  const tag = isActive ? '[演唱中]' : '[預讀]';
  const range = `${phrase.start.bar}.${formatBeatNum(phrase.start.beat)} - ${phrase.end.bar}.${formatBeatNum(phrase.end.beat)}`;
  return `${tag} ${phrase.id}. ${range}`;
}

export function PitchTrackRow({
  rowId,
  isActive,
  isFadingOut,
  hasProject,
  phrase,
}: PitchTrackRowProps) {
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const bg = bgCanvasRef.current;
    const ov = overlayCanvasRef.current;
    if (!bg || !ov) return;

    trackStageRegistry.mount(rowId, bg, ov);
    studioStore.rerenderRow(rowId);
    studioStore.syncOverlayState();

    return () => {
      trackStageRegistry.unmount(rowId);
    };
  }, [rowId]);

  const classNames = [
    'pitch-track-row',
    isActive ? 'is-active' : '',
    !isActive && isFadingOut ? 'is-fading-out' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={classNames} data-row-id={rowId}>
      <canvas ref={bgCanvasRef} className="track-canvas-layer" />
      <canvas ref={overlayCanvasRef} className="track-canvas-layer" />
      <div className="track-status-badge tabular-nums">
        {buildStatusBadge(hasProject, isActive, phrase)}
      </div>
    </div>
  );
}
