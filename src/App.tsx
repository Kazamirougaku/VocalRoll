import { useEffect, type DragEvent } from 'react';
import { THEME_PALETTES } from './types/theme';
import { studioStore, useStudioState } from './state/studioStore';
import { KeyControlHeader } from './ui/left/KeyControlHeader';
import { DualTrackStage } from './ui/left/DualTrackStage';
import { SongStatusFooter } from './ui/left/SongStatusFooter';
import { ControlPanel } from './ui/right/ControlPanel';
import { MidiTrackSelectorModal } from './ui/modals/MidiTrackSelectorModal';
import { AlertModal } from './ui/modals/AlertModal';

export function App() {
  const { themeId } = useStudioState();

  // Synchronize CSS custom properties with active ThemePalette
  useEffect(() => {
    const p = THEME_PALETTES[themeId];
    const root = document.documentElement.style;
    root.setProperty('--bg-outer', p.outerBackground);
    root.setProperty('--bg-panel', p.panelBackground);
    root.setProperty('--bg-card', p.cardBackground);
    root.setProperty('--border-color', p.borderColor);
    root.setProperty('--accent-color', p.accentColor);
    root.setProperty('--text-primary', p.textPrimary);
    root.setProperty('--text-muted', p.textMuted);
    root.setProperty('--bg-row-active', p.activeRowBackground);
    root.setProperty('--bg-row-inactive', p.inactiveRowBackground);
    root.setProperty('--scanline-color', p.scanlineColor);
    root.setProperty('--pitch-accurate', p.pitchAccurateColor);
    root.setProperty('--pitch-high', p.pitchHighColor);
    root.setProperty('--pitch-low', p.pitchLowColor);
  }, [themeId]);

  // Global Spacebar play/pause shortcut (ignores inputs/selects/buttons)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || tag === 'button') return;
      e.preventDefault();
      void studioStore.togglePlay();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleShellDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
  };

  const handleShellDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void studioStore.handleFiles(e.dataTransfer.files);
    }
  };

  return (
    <div
      className="studio-shell"
      onDragOver={handleShellDragOver}
      onDrop={handleShellDrop}
    >
      <div className="studio-main">
        <KeyControlHeader />
        <DualTrackStage />
        <SongStatusFooter />
      </div>

      <ControlPanel />

      <MidiTrackSelectorModal />
      <AlertModal />
    </div>
  );
}
