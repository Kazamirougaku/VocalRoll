import { useStudioState } from '../../state/studioStore';
import { PitchTrackRow } from './PitchTrackRow';

export function DualTrackStage() {
  const state = useStudioState();
  const project = state.project;

  const phraseA =
    project && state.rowA.phraseIndex !== null
      ? project.phrases[state.rowA.phraseIndex] ?? null
      : null;

  const phraseB =
    project && state.rowB.phraseIndex !== null
      ? project.phrases[state.rowB.phraseIndex] ?? null
      : null;

  return (
    <main className="dual-track-stage">
      <PitchTrackRow
        rowId="A"
        isActive={state.activeRowId === 'A'}
        isFadingOut={state.rowA.isFadingOut}
        hasProject={project !== null}
        phrase={phraseA}
      />
      <PitchTrackRow
        rowId="B"
        isActive={state.activeRowId === 'B'}
        isFadingOut={state.rowB.isFadingOut}
        hasProject={project !== null}
        phrase={phraseB}
      />
    </main>
  );
}
