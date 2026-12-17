import { getTonicAnchor } from '../../core/theory/temperamentEngine';
import { studioStore, useStudioState } from '../../state/studioStore';
import type { TemperamentType } from '../../types/state';

const OPTIONS: Array<{ id: TemperamentType; label: string }> = [
  { id: 'equal', label: '十二平均律' },
  { id: 'just', label: '純律' },
  { id: 'meantone', label: '中庸全音' },
];

export function TemperamentPanel() {
  const { temperament } = useStudioState();
  const effectiveKey = studioStore.getEffectiveKey() ?? { tonic: 'C', mode: 'major' };
  const { tonicHz } = getTonicAnchor(effectiveKey);

  return (
    <section className="ctrl-card">
      <div className="ctrl-card-header">
        <span className="ctrl-card-title">5. 音律切換</span>
        <span className="ctrl-card-meta tabular-nums">1:1 = {tonicHz.toFixed(2)} Hz</span>
      </div>

      <div className="segmented full-width" role="group" aria-label="音律模式">
        {OPTIONS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            className={temperament === opt.id ? 'is-selected' : ''}
            onClick={() => studioStore.setTemperament(opt.id)}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </section>
  );
}
