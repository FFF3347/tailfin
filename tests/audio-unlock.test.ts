import { afterEach, describe, expect, it, vi } from 'vitest';
import { primeAudioUnlock, primedAudioContext } from '@/audio/audio-unlock';

class FakeAudioContext {
  state: AudioContextState = 'suspended';
  sampleRate = 48_000;
  destination = {};
  resume = vi.fn(async () => {
    if (this.state !== 'closed') this.state = 'running';
  });
  close = vi.fn(async () => {
    this.state = 'closed';
  });
  createBuffer = vi.fn(() => ({}));
  createBufferSource = vi.fn(() => ({ buffer: null, connect: vi.fn(), start: vi.fn() }));
}

describe('audio unlock priming', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('creates and resumes a shared context from a menu gesture', async () => {
    vi.stubGlobal('window', { AudioContext: FakeAudioContext });
    const ctx = primeAudioUnlock();
    expect(ctx).not.toBeNull();
    await Promise.resolve();
    expect(ctx?.state).toBe('running');
    // Same shared instance reused by the flight audio graph.
    expect(primeAudioUnlock()).toBe(ctx);
    expect(primedAudioContext()).toBe(ctx);
  });

  it('creates a fresh context on the next gesture after a lifecycle close', async () => {
    vi.stubGlobal('window', { AudioContext: FakeAudioContext });
    const first = primeAudioUnlock();
    await Promise.resolve();
    expect(first?.state).toBe('running');
    // Page leave closes the context definitively (reactor must not
    // stay alive in the background); it is never handed out again.
    await first?.close();
    expect(primedAudioContext()).toBeNull();
    const second = primeAudioUnlock();
    expect(second).not.toBeNull();
    expect(second).not.toBe(first);
    await Promise.resolve();
    expect(second?.state).toBe('running');
    expect(primedAudioContext()).toBe(second);
  });
});
