import { describe, expect, it, vi } from 'vitest';
import { createAudioLifecycle } from '@/audio/audio-lifecycle';

function setup(canResume = true) {
  const suspend = vi.fn();
  const resume = vi.fn();
  const lifecycle = createAudioLifecycle({
    suspend,
    resume,
    canResume: () => canResume,
  });
  return { lifecycle, suspend, resume };
}

describe('flight audio page lifecycle', () => {
  it('suspends on hidden and resumes on visible, once each', () => {
    const { lifecycle, suspend, resume } = setup();
    lifecycle.handle('hidden');
    lifecycle.handle('hidden');
    expect(suspend).toHaveBeenCalledTimes(1);
    expect(lifecycle.suspended).toBe(true);
    lifecycle.handle('visible');
    lifecycle.handle('visible');
    expect(resume).toHaveBeenCalledTimes(1);
    expect(lifecycle.suspended).toBe(false);
  });

  it('suspends on pagehide and blur too (tab close, app switch)', () => {
    for (const [leave, back] of [
      ['pagehide', 'pageshow'],
      ['blur', 'focus'],
    ] as const) {
      const { lifecycle, suspend, resume } = setup();
      lifecycle.handle(leave);
      expect(suspend).toHaveBeenCalledTimes(1);
      lifecycle.handle(back);
      expect(resume).toHaveBeenCalledTimes(1);
    }
  });

  it('overlapping leave signals suspend once and resume only when all clear', () => {
    const { lifecycle, suspend, resume } = setup();
    lifecycle.handle('blur');
    lifecycle.handle('hidden');
    lifecycle.handle('pagehide');
    expect(suspend).toHaveBeenCalledTimes(1);
    // bfcache restore while the tab is still hidden and unfocused:
    // no resume into the background.
    lifecycle.handle('pageshow');
    lifecycle.handle('focus');
    expect(resume).not.toHaveBeenCalled();
    expect(lifecycle.suspended).toBe(true);
    lifecycle.handle('visible');
    expect(resume).toHaveBeenCalledTimes(1);
  });

  it('never resumes audio that should stay off (muted / never unlocked)', () => {
    const { lifecycle, suspend, resume } = setup(false);
    lifecycle.handle('hidden');
    expect(suspend).toHaveBeenCalledTimes(1);
    lifecycle.handle('visible');
    expect(resume).not.toHaveBeenCalled();
    expect(lifecycle.suspended).toBe(false);
  });

  it('ignores return events that never left, and everything after dispose', () => {
    const { lifecycle, suspend, resume } = setup();
    lifecycle.handle('visible');
    lifecycle.handle('focus');
    lifecycle.handle('pageshow');
    expect(resume).not.toHaveBeenCalled();
    lifecycle.dispose();
    lifecycle.handle('hidden');
    expect(suspend).not.toHaveBeenCalled();
  });

  it('a second leave/return cycle suspends and resumes again (no stuck state)', () => {
    const { lifecycle, suspend, resume } = setup();
    for (let cycle = 0; cycle < 3; cycle += 1) {
      lifecycle.handle('hidden');
      lifecycle.handle('visible');
    }
    expect(suspend).toHaveBeenCalledTimes(3);
    expect(resume).toHaveBeenCalledTimes(3);
  });
});
