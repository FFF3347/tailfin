/**
 * Shared, gesture-primed AudioContext.
 *
 * iOS only lets audio start from a user gesture. The Décoller tap happens
 * before the flight (and its audio graph) exists, so unlocking from inside
 * createFlight was always one tap too late: sound only appeared when the
 * pilot next touched a control. Priming a context on the first menu tap and
 * reusing it for the flight makes engine sound start with the flight.
 */
let primed: AudioContext | null = null;

export function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

/** Call from any user gesture (menu tap, Décoller, key press). Idempotent. */
export function primeAudioUnlock(): AudioContext | null {
  const Ctor = getAudioContextCtor();
  if (!Ctor) return null;
  try {
    // The flight lifecycle closes the context definitively when the
    // page is left; a later gesture must create a fresh one, never
    // resurrect the closed graph that kept the reactor audible.
    if (primed?.state === 'closed') primed = null;
    primed ??= new Ctor();
    if (primed.state === 'running') return primed;
    void primed.resume().catch(() => {});
    // Silent buffer: the classic iOS unlock, harmless elsewhere.
    const buffer = primed.createBuffer(1, 1, primed.sampleRate);
    const source = primed.createBufferSource();
    source.buffer = buffer;
    source.connect(primed.destination);
    source.start(0);
    return primed;
  } catch {
    return primed;
  }
}

export function primedAudioContext(): AudioContext | null {
  return primed && primed.state !== 'closed' ? primed : null;
}

/**
 * Install gesture listeners that prime audio as early as possible.
 * They stay installed for the page's life: after the lifecycle closes
 * the context on page leave, the next gesture is what recreates it.
 * primeAudioUnlock is a no-op while the context is already running.
 */
export function installAudioPriming(): void {
  if (typeof window === 'undefined') return;
  const prime = () => {
    primeAudioUnlock();
  };
  window.addEventListener('pointerdown', prime, { capture: true, passive: true });
  window.addEventListener('touchend', prime, { capture: true, passive: true });
  window.addEventListener('keydown', prime, { capture: true, passive: true });
}
