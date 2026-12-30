/**
 * iPhone volumetric-cloud safety guard.
 *
 * Drops back to the instanced clouds only on *sustained* slow rendering.
 * A pause must never count as slow rendering: opening the flight menu
 * pauses the simulation while the volumetric pipeline keeps drawing
 * behind the dialog (slow compositing on iPhone), and a hidden tab or a
 * modal can also stop requestAnimationFrame entirely, so the first
 * resumed frame spans the whole pause. Both used to accumulate into the
 * slow-frame budget and silently restored the old white instanced
 * clouds on resume. Paused frames and single long gaps therefore reset
 * the clock instead of feeding the budget; genuinely sustained frames
 * below 18 fps still trigger the fallback after ~4 s.
 */
export interface CloudFallbackGuard {
  /**
   * Observe one rendered volumetric frame.
   * Returns true when the caller must fall back to instanced clouds,
   * and whether a late black-frame probe is due on this frame (never
   * immediately after a pause or a long gap, when the canvas may not
   * have presented a fresh frame yet).
   */
  observe(nowMs: number, paused: boolean): { fallback: boolean; probeDue: boolean };
}

const SLOW_FRAME_MS = 1000 / 18;
const GAP_MS = 250;
const SLOW_BUDGET_MS = 4000;
const PROBE_EVERY_FRAMES = 300;

export function createCloudFallbackGuard(): CloudFallbackGuard {
  let lastMs: number | null = null;
  let slowMs = 0;
  let framesSinceProbe = 0;
  return {
    observe(nowMs, paused) {
      if (paused || lastMs === null) {
        // Paused rendering (menu open) is not flight performance, and
        // the first frame has no predecessor to measure against.
        lastMs = nowMs;
        framesSinceProbe = 0;
        return { fallback: false, probeDue: false };
      }
      const frameMs = nowMs - lastMs;
      if (!(frameMs > 0)) {
        // Duplicate/non-monotonic timestamp: no time elapsed, keep the
        // accumulated budget instead of silently clearing it.
        return { fallback: false, probeDue: false };
      }
      lastMs = nowMs;
      if (frameMs > GAP_MS) {
        // A single long gap is a pause/hidden tab/hitch, not sustained
        // slowness: give the volumetric path a fresh budget on resume
        // instead of falling back on the first resumed frame.
        slowMs = 0;
        framesSinceProbe = 0;
        return { fallback: false, probeDue: false };
      }
      slowMs =
        frameMs > SLOW_FRAME_MS
          ? slowMs + frameMs
          : Math.max(0, slowMs - frameMs * 0.5);
      framesSinceProbe += 1;
      const probeDue = framesSinceProbe >= PROBE_EVERY_FRAMES;
      if (probeDue) framesSinceProbe = 0;
      return { fallback: slowMs > SLOW_BUDGET_MS, probeDue };
    },
  };
}
