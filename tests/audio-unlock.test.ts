import { afterEach, describe, expect, it, vi } from 'vitest';
import { primeAudioUnlock, primedAudioContext } from '@/audio/audio-unlock';

class FakeAudioContext {
  state: AudioContextState = 'suspended';
  sampleRate = 48_000;
  destination = {};
  resume = vi.fn(async () => {
    this.state = 'running';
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
});
