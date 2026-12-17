import type {
  OverlayPitchSample,
  OverlaySyncState,
  TrackGeometry,
  TrackRenderPayload,
} from '../types/render';
import type { RowId } from '../types/state';
import { THEME_PALETTES, type ThemePalette } from '../types/theme';
import type { IScoreRenderer } from './IScoreRenderer';
import { StaffRenderer } from './staffRenderer';
import { PianoRollRenderer } from './pianoRollRenderer';
import { type OverlayRuntimeState, renderOverlayFrame } from './overlayRenderer';

/**
 * Manages the dual-layer high-DPI <canvas> lifecycle for a single track row (Track A or Track B).
 * Completely framework-agnostic (zero React dependency).
 */
export class TrackCanvasController {
  readonly rowId: RowId;
  private bgCanvas: HTMLCanvasElement;
  private overlayCanvas: HTMLCanvasElement;
  private width = 0;
  private height = 0;
  private dpr = 1;

  private lastPayload: TrackRenderPayload | null = null;
  private geometry: TrackGeometry | null = null;
  private theme: ThemePalette = THEME_PALETTES.midnight;
  private readonly overlayRuntime: OverlayRuntimeState = {
    pitchTrail: [],
    lastScanX: null,
  };
  private resizeObserver: ResizeObserver | null = null;

  private readonly staffRenderer: IScoreRenderer = new StaffRenderer();
  private readonly pianoRollRenderer: IScoreRenderer = new PianoRollRenderer();

  constructor(rowId: RowId, bgCanvas: HTMLCanvasElement, overlayCanvas: HTMLCanvasElement) {
    this.rowId = rowId;
    this.bgCanvas = bgCanvas;
    this.overlayCanvas = overlayCanvas;

    const parent = bgCanvas.parentElement;
    if (parent && typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        if (this.syncCanvasSize() && this.lastPayload) {
          this.redrawStatic();
        }
      });
      this.resizeObserver.observe(parent);
    }

    this.syncCanvasSize();
  }

  dispose(): void {
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
  }

  private syncCanvasSize(): boolean {
    const parent = this.bgCanvas.parentElement;
    if (!parent) return false;
    const rect = parent.getBoundingClientRect();
    const w = Math.max(300, Math.floor(rect.width));
    const h = Math.max(140, Math.floor(rect.height));
    const dpr = window.devicePixelRatio || 1;

    if (this.width === w && this.height === h && this.dpr === dpr) {
      return false;
    }

    this.width = w;
    this.height = h;
    this.dpr = dpr;

    for (const c of [this.bgCanvas, this.overlayCanvas]) {
      c.width = Math.floor(w * dpr);
      c.height = Math.floor(h * dpr);
      c.style.width = `${w}px`;
      c.style.height = `${h}px`;
    }
    return true;
  }

  setTheme(theme: ThemePalette): void {
    this.theme = theme;
    if (this.lastPayload) {
      this.redrawStatic();
    }
  }

  renderStatic(payload: TrackRenderPayload, theme: ThemePalette): void {
    this.lastPayload = payload;
    this.theme = theme;
    this.syncCanvasSize();
    this.redrawStatic();
  }

  private redrawStatic(): void {
    if (!this.lastPayload || this.width <= 0 || this.height <= 0) return;
    const ctx = this.bgCanvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    const renderer =
      this.lastPayload.viewMode === 'pianoRoll'
        ? this.pianoRollRenderer
        : this.staffRenderer;
    this.geometry = renderer.renderStatic(
      ctx,
      this.width,
      this.height,
      this.lastPayload,
      this.theme
    );
  }

  renderOverlay(
    sync: OverlaySyncState,
    timelineMs: number,
    pitchSample: OverlayPitchSample | null
  ): void {
    if (!this.geometry || this.lastPayload?.isEmpty) return;
    const ctx = this.overlayCanvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    renderOverlayFrame(
      ctx,
      this.geometry,
      sync,
      this.theme,
      timelineMs,
      pitchSample,
      this.overlayRuntime
    );
  }

  clearOverlay(): void {
    this.overlayRuntime.pitchTrail = [];
    this.overlayRuntime.lastScanX = null;
    const ctx = this.overlayCanvas.getContext('2d');
    if (ctx) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, this.overlayCanvas.width, this.overlayCanvas.height);
    }
  }
}

/**
 * Registry connecting Track A and Track B controllers directly to the 60fps AudioEngine loop.
 */
class TrackStageRegistry {
  private readonly controllers = new Map<RowId, TrackCanvasController>();
  private activeSync: OverlaySyncState | null = null;
  private lastPayloads = new Map<RowId, TrackRenderPayload>();
  private currentTheme: ThemePalette = THEME_PALETTES.midnight;

  mount(rowId: RowId, bgCanvas: HTMLCanvasElement, overlayCanvas: HTMLCanvasElement): TrackCanvasController {
    this.unmount(rowId);
    const ctrl = new TrackCanvasController(rowId, bgCanvas, overlayCanvas);
    this.controllers.set(rowId, ctrl);
    const cached = this.lastPayloads.get(rowId);
    if (cached) {
      ctrl.renderStatic(cached, this.currentTheme);
    }
    return ctrl;
  }

  unmount(rowId: RowId): void {
    const existing = this.controllers.get(rowId);
    if (existing) {
      existing.dispose();
      this.controllers.delete(rowId);
    }
  }

  setTheme(theme: ThemePalette): void {
    this.currentTheme = theme;
    for (const ctrl of this.controllers.values()) {
      ctrl.setTheme(theme);
    }
  }

  renderRow(rowId: RowId, payload: TrackRenderPayload, theme: ThemePalette): void {
    this.currentTheme = theme;
    this.lastPayloads.set(rowId, payload);
    const ctrl = this.controllers.get(rowId);
    if (ctrl) {
      ctrl.renderStatic(payload, theme);
    }
  }

  setActiveSync(sync: OverlaySyncState | null): void {
    const prevRowId = this.activeSync?.activeRowId;
    this.activeSync = sync;
    if (prevRowId && prevRowId !== sync?.activeRowId) {
      this.controllers.get(prevRowId)?.clearOverlay();
    }
    if (!sync) {
      this.clearAllOverlays();
    }
  }

  renderDynamicFrame(timelineMs: number, pitchSample: OverlayPitchSample): void {
    if (!this.activeSync) return;
    const ctrl = this.controllers.get(this.activeSync.activeRowId);
    if (ctrl) {
      ctrl.renderOverlay(this.activeSync, timelineMs, pitchSample);
    }
  }

  clearAllOverlays(): void {
    for (const ctrl of this.controllers.values()) {
      ctrl.clearOverlay();
    }
  }
}

export const trackStageRegistry = new TrackStageRegistry();
