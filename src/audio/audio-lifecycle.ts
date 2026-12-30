/**
 * Page-lifecycle gate for flight audio.
 *
 * Leaving the browser used to keep the reactor audible: the viewport
 * stops requestAnimationFrame when hidden, but nothing suspended the
 * AudioContext, so its looping engine sources kept rendering at the
 * last gain in the background (and kept the page's audio graph alive
 * in memory). This gate suspends audio on the first sign the pilot has
 * left — tab hidden, pagehide (tab close / bfcache), window blur —
 * and resumes only when every leave signal has cleared, so overlapping
 * events (blur then hidden, pagehide then pageshow while still hidden)
 * neither double-suspend nor resume into the background. Resume is
 * also refused when the caller says audio should stay off (muted,
 * never unlocked, disposed): a return to the page must not invent
 * sound the pilot did not have.
 */
export type AudioLifecycleEvent =
  | 'hidden'
  | 'visible'
  | 'pagehide'
  | 'pageshow'
  | 'blur'
  | 'focus';

type LeaveReason = 'hidden' | 'pagehide' | 'blur';

const LEAVE: Partial<Record<AudioLifecycleEvent, LeaveReason>> = {
  hidden: 'hidden',
  pagehide: 'pagehide',
  blur: 'blur',
};
const RETURN: Partial<Record<AudioLifecycleEvent, LeaveReason>> = {
  visible: 'hidden',
  pageshow: 'pagehide',
  focus: 'blur',
};

export interface AudioLifecycle {
  handle(event: AudioLifecycleEvent): void;
  readonly suspended: boolean;
  dispose(): void;
}

export function createAudioLifecycle(handlers: {
  suspend: () => void;
  resume: () => void;
  canResume: () => boolean;
}): AudioLifecycle {
  const reasons = new Set<LeaveReason>();
  let disposed = false;
  return {
    get suspended() {
      return reasons.size > 0;
    },
    handle(event) {
      if (disposed) return;
      const leave = LEAVE[event];
      if (leave) {
        if (reasons.has(leave)) return;
        const first = reasons.size === 0;
        reasons.add(leave);
        if (first) handlers.suspend();
        return;
      }
      const back = RETURN[event];
      if (!back || !reasons.delete(back)) return;
      if (reasons.size === 0 && handlers.canResume()) handlers.resume();
    },
    dispose() {
      disposed = true;
      reasons.clear();
    },
  };
}
