import { describe, expect, it } from 'vitest';
import { createCloudFallbackGuard } from '@/app/cloud-fallback-guard';

/** Feed frames at a fixed interval; returns the last observation. */
function runFrames(
  guard: ReturnType<typeof createCloudFallbackGuard>,
  startMs: number,
  frameMs: number,
  count: number,
  paused = false,
) {
  let now = startMs;
  let last = guard.observe(now, paused);
  for (let i = 0; i < count; i += 1) {
    now += frameMs;
    last = guard.observe(now, paused);
  }
  return { last, now };
}

describe('iPhone volumetric cloud fallback guard', () => {
  it('keeps the real clouds after a long pause with no frames (hidden tab / modal)', () => {
    const guard = createCloudFallbackGuard();
    // Healthy flight at ~59 fps, then a 30 s pause with no RAF at all.
    const { now } = runFrames(guard, 0, 17, 120);
    const resumed = guard.observe(now + 30_000, false);
    expect(resumed.fallback).toBe(false);
    expect(resumed.probeDue).toBe(false);
    // And it stays volumetric at healthy frame times after resume.
    const after = runFrames(guard, now + 30_000, 17, 120);
    expect(after.last.fallback).toBe(false);
  });

  it('does not count slow rendering behind the pause menu', () => {
    const guard = createCloudFallbackGuard();
    const { now } = runFrames(guard, 0, 17, 60);
    // Menu open for ~10 s: pipeline still draws, slowly, while paused.
    const paused = runFrames(guard, now, 120, 90, true);
    expect(paused.last.fallback).toBe(false);
    const resumed = runFrames(guard, paused.now, 17, 60);
    expect(resumed.last.fallback).toBe(false);
  });

  it('still falls back on sustained frames below 18 fps in flight', () => {
    const guard = createCloudFallbackGuard();
    guard.observe(0, false);
    // 100 ms frames: budget is 4 s of accumulated slow time.
    const early = runFrames(guard, 0, 100, 30);
    expect(early.last.fallback).toBe(false);
    const late = runFrames(guard, early.now, 100, 20);
    expect(late.last.fallback).toBe(true);
  });

  it('a pause gap clears accumulated slow time instead of completing it', () => {
    const guard = createCloudFallbackGuard();
    guard.observe(0, false);
    const struggling = runFrames(guard, 0, 100, 35); // 3.5 s slow, no fallback yet
    expect(struggling.last.fallback).toBe(false);
    const resumed = guard.observe(struggling.now + 5_000, false);
    expect(resumed.fallback).toBe(false);
    // Fresh budget: another 3.5 s of slow frames still does not fall back.
    const again = runFrames(guard, struggling.now + 5_000, 100, 35);
    expect(again.last.fallback).toBe(false);
  });

  it('healthy frames decay the slow budget', () => {
    const guard = createCloudFallbackGuard();
    guard.observe(0, false);
    const slow = runFrames(guard, 0, 100, 30);
    const healthy = runFrames(guard, slow.now, 16, 400);
    expect(healthy.last.fallback).toBe(false);
    const slowAgain = runFrames(guard, healthy.now, 100, 30);
    expect(slowAgain.last.fallback).toBe(false);
  });

  it('never probes for a black frame immediately after resume', () => {
    const guard = createCloudFallbackGuard();
    const { now } = runFrames(guard, 0, 17, 400);
    const resumed = guard.observe(now + 10_000, false);
    expect(resumed.probeDue).toBe(false);
    const soon = runFrames(guard, now + 10_000, 17, 60);
    expect(soon.last.probeDue).toBe(false);
  });
});
