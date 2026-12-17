import { ThemeSelector } from './ThemeSelector';
import { FileDropZone } from './FileDropZone';
import { PlaybackBar } from './PlaybackBar';
import { AudioMixerPanel } from './AudioMixerPanel';
import { TemperamentPanel } from './TemperamentPanel';
import { MaskTogglePanel } from './MaskTogglePanel';
import { MicTunerPanel } from './MicTunerPanel';
import { RecordingPanel } from './RecordingPanel';

export function ControlPanel() {
  return (
    <aside className="control-panel">
      <ThemeSelector />
      <FileDropZone />
      <PlaybackBar />
      <AudioMixerPanel />
      <TemperamentPanel />
      <MaskTogglePanel />
      <MicTunerPanel />
      <RecordingPanel />
    </aside>
  );
}
