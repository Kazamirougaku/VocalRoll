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

  // Synchronize CSS custom properties with active ThemePalette (supports both dark & light themes, CHG-028)
  useEffect(() => {
    const p = THEME_PALETTES[themeId];
    const root = document.documentElement.style;
    root.setProperty('--bg-outer', p.outerBackground);
    root.setProperty('--bg-panel', p.panelBackground);
    root.setProperty('--bg-card', p.cardBackground);
    root.setProperty('--border-color', p.borderColor);
    root.setProperty('--accent-color', p.accentColor);
    root.setProperty('--accent-contrast', p.accentContrastText ?? '#0B1320');
    root.setProperty('--text-primary', p.textPrimary);
    root.setProperty('--text-muted', p.textMuted);
    root.setProperty('--bg-row-active', p.activeRowBackground);
    root.setProperty('--bg-row-inactive', p.inactiveRowBackground);
    root.setProperty('--bg-badge', p.lyricPillBackground);
    root.setProperty('--scanline-color', p.scanlineColor);
    root.setProperty('--pitch-accurate', p.pitchAccurateColor);
    root.setProperty('--pitch-high', p.pitchHighColor);
    root.setProperty('--pitch-low', p.pitchLowColor);
    root.setProperty('--btn-bg', p.isLight ? 'rgba(43, 31, 22, 0.05)' : 'rgba(255, 255, 255, 0.04)');
    root.setProperty('--btn-hover', p.isLight ? 'rgba(43, 31, 22, 0.11)' : 'rgba(255, 255, 255, 0.10)');
    root.setProperty('--dropzone-bg', p.isLight ? 'rgba(139, 114, 85, 0.08)' : 'rgba(0, 0, 0, 0.16)');
    root.setProperty('--modulation-text', p.isLight ? '#92400E' : '#FCD34D');
    root.setProperty('--danger-text', p.isLight ? '#B91C1C' : '#FCA5A5');
    root.setProperty('--tuner-center', p.isLight ? 'rgba(43, 31, 22, 0.35)' : 'rgba(255, 255, 255, 0.35)');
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
