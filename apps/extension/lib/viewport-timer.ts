import { VIEWABILITY_THRESHOLD, MIN_VIEWABLE_MS } from "@meantime/shared";

/**
 * Cumulative active-viewport timer. Combines IntersectionObserver (>= 75% of
 * the element visible), document.visibilityState, and window focus into one
 * boolean "actively viewable" signal, and integrates its true-intervals with
 * performance.now() deltas. Pausing and resuming never lose accrued time.
 */
export class ViewportTimer {
  private accumulatedMs = 0;
  private lastTick: number | null = null;

  private inViewport = false;
  private pageVisible = true;
  private windowFocused = true;
  private isHoverPaused = false;

  private observer: IntersectionObserver | null = null;
  private rafHandle: number | null = null;

  onEarned: (() => void) | null = null;
  /** Called whenever the whole-percent view progress changes (0..1). */
  onProgress: ((ratio: number) => void) | null = null;
  private earnedFired = false;
  private lastProgressPercent = -1;

  constructor(
    private readonly target: HTMLElement,
    readonly requiredDurationMs: number = MIN_VIEWABLE_MS,
  ) {}

  start(): void {
    this.pageVisible = document.visibilityState === "visible";
    this.windowFocused = document.hasFocus();

    this.observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        this.tick(); // settle time accrued under the old state first
        this.inViewport = !!entry && entry.intersectionRatio >= VIEWABILITY_THRESHOLD;
        this.tick();
      },
      { threshold: [0, VIEWABILITY_THRESHOLD, 1] },
    );
    this.observer.observe(this.target);

    document.addEventListener("visibilitychange", this.onVisibility, { passive: true });
    window.addEventListener("focus", this.onFocus, { passive: true });
    window.addEventListener("blur", this.onBlur, { passive: true });

    // rAF loop only while viewable, so an idle ad costs ~zero CPU.
    this.tick();
  }

  pause(): void {
    if (this.isHoverPaused) return;
    const now = performance.now();
    if (this.lastTick !== null && this.activelyViewable) {
      this.accumulatedMs += now - this.lastTick;
    }
    this.lastTick = null;
    this.isHoverPaused = true;
    if (this.rafHandle !== null) {
      cancelAnimationFrame(this.rafHandle);
      this.rafHandle = null;
    }
  }

  resume(): void {
    if (!this.isHoverPaused) return;
    this.isHoverPaused = false;
    this.lastTick = this.activelyViewable ? performance.now() : null;
    this.tick();
  }

  get isPaused(): boolean {
    return this.isHoverPaused;
  }

  // Each handler settles the interval under the old state before switching,
  // so the time since the last animation frame is neither lost nor credited.
  private onVisibility = () => {
    this.tick();
    this.pageVisible = document.visibilityState === "visible";
    this.tick();
  };
  private onFocus = () => {
    this.tick();
    this.windowFocused = true;
    this.tick();
  };
  private onBlur = () => {
    this.tick();
    this.windowFocused = false;
    this.tick();
  };

  private get activelyViewable(): boolean {
    return this.inViewport && this.pageVisible && this.windowFocused && !this.isHoverPaused;
  }

  private tick = () => {
    const now = performance.now();
    if (this.lastTick !== null && this.activelyViewable) {
      this.accumulatedMs += now - this.lastTick;
    }
    this.lastTick = this.activelyViewable ? now : null;

    if (!this.earnedFired && this.accumulatedMs >= this.requiredDurationMs) {
      this.earnedFired = true;
      this.onEarned?.();
    }

    this.emitProgress();

    if (this.rafHandle !== null) cancelAnimationFrame(this.rafHandle);
    this.rafHandle = this.activelyViewable ? requestAnimationFrame(this.tick) : null;
  };

  private emitProgress(): void {
    const ratio = Math.max(0, Math.min(1, this.cumulativeMs / this.requiredDurationMs));
    const percent = Math.round(ratio * 100);
    if (percent === this.lastProgressPercent) return;
    this.lastProgressPercent = percent;
    this.onProgress?.(ratio);
  }

  get cumulativeMs(): number {
    const now = performance.now();
    if (this.lastTick !== null && this.activelyViewable) {
      return this.accumulatedMs + (now - this.lastTick);
    }
    return this.accumulatedMs;
  }

  get earned(): boolean {
    return this.cumulativeMs >= this.requiredDurationMs;
  }

  destroy(): void {
    this.observer?.disconnect();
    this.observer = null;
    if (this.rafHandle !== null) cancelAnimationFrame(this.rafHandle);
    this.rafHandle = null;
    document.removeEventListener("visibilitychange", this.onVisibility);
    window.removeEventListener("focus", this.onFocus);
    window.removeEventListener("blur", this.onBlur);
  }
}
