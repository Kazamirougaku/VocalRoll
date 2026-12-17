import { THEME_LIST, type ThemeId } from '../../types/theme';
import { studioStore, useStudioState } from '../../state/studioStore';

export function ThemeSelector() {
  const { themeId } = useStudioState();

  return (
    <section className="ctrl-card">
      <div className="ctrl-card-header">
        <span className="ctrl-card-title">1. 佈景主題</span>
      </div>
      <select
        className="studio-select full-width"
        aria-label="佈景主題選擇"
        value={themeId}
        onChange={(e) => studioStore.setTheme(e.target.value as ThemeId)}
      >
        {THEME_LIST.map((t) => (
          <option key={t.id} value={t.id}>
            {t.label}
          </option>
        ))}
      </select>
    </section>
  );
}
