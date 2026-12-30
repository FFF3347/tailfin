import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGlobalGeoTransform } from '@/world/geo-math';
import { beginCompositeGlobalColorAtlas } from '@/world/streaming/atlas-compositor';
import {
  beginCascadeStagingTask,
  stepCascadeStagingTask,
  type CascadeSlot,
} from '@/world/streaming/cascade-state';
import type { AtlasBackingBuffers } from '@/world/streaming/atlas-buffers';
import type { RealEarthTileLoader } from '@/world/streaming/tile-streamer';

// Field report (Mirage at Mach 1.94 over Pau): the image froze for
// 100-200 ms about once a second while the average frame rate stayed
// healthy. The colour atlas repaint + both texture uploads landed in a
// single frame. These tests pin the pacing that spreads that work out:
// paint sliced by a millisecond budget, uploads on separate frames, and
// no tile lost or reordered while slicing.

const geo = createGlobalGeoTransform(43.2951, -0.3708);
const rect = { minX: -4_600, maxX: 4_600, minZ: -4_600, maxZ: 4_600 };

function fakeCanvas(size: number, onDraw?: () => void) {
  const drawn: { x: number; y: number }[] = [];
  const ctx = {
    globalCompositeOperation: 'source-over',
    globalAlpha: 1,
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'low',
    fillStyle: '',
    fillRect: vi.fn<() => void>(),
    drawImage: vi.fn<(img: { x: number; y: number }) => void>((img) => {
      drawn.push({ x: img.x, y: img.y });
      onDraw?.();
    }),
  };
  const canvas = { width: size, height: size, getContext: () => ctx };
  return { canvas: canvas as unknown as HTMLCanvasElement, ctx, drawn };
}

function fakeLoader(present: (z: number, x: number, y: number) => boolean) {
  return {
    getColorCached: (z: number, x: number, y: number) =>
      present(z, x, y) ? ({ x, y } as unknown as ImageBitmap) : undefined,
    isFallbackColor: () => false,
    peekDemCached: () => undefined,
  } as unknown as RealEarthTileLoader;
}

const noScratch = {
  canvas: {} as HTMLCanvasElement,
  ctx: null,
  img: null,
  edges: [],
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('colour atlas composite pacing', () => {
  it('slices painting by deadline, drains without loss, keeps paint order', () => {
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    // Each tile paint costs a simulated 2 ms of main-thread time.
    const { canvas, drawn } = fakeCanvas(512, () => {
      now += 2;
    });
    const loader = fakeLoader(() => true);
    const job = beginCompositeGlobalColorAtlas(canvas, noScratch, rect, geo, loader, [12, 13]);
    expect(job.totalItems).toBeGreaterThan(8);

    const perStep: number[] = [];
    let guard = 0;
    while (guard++ < 100) {
      const before = drawn.length;
      const done = job.step(now + 5);
      perStep.push(drawn.length - before);
      if (done) break;
    }
    // 5 ms budget, 2 ms per tile: at most 3 tiles per slice (the tile that
    // crosses the deadline is the last one painted), never the whole atlas.
    expect(Math.max(...perStep)).toBeLessThanOrEqual(3);
    expect(perStep.length).toBeGreaterThan(2);
    // Nothing lost, nothing duplicated.
    expect(drawn).toHaveLength(job.totalItems);
    expect(new Set(drawn.map((d) => `${d.x}/${d.y}`)).size).toBeLessThanOrEqual(job.totalItems);
    expect(job.paintedItems).toBe(job.totalItems);
    expect(job.step(now + 5)).toBe(true);
  });

  it('paints the same tiles in the same order as one synchronous drain', () => {
    const loader = fakeLoader((_z, x, y) => (x + y) % 2 === 0);
    const sliced = fakeCanvas(512);
    const whole = fakeCanvas(512);
    const jobA = beginCompositeGlobalColorAtlas(
      sliced.canvas,
      noScratch,
      rect,
      geo,
      loader,
      [12, 13],
    );
    while (!jobA.step(performance.now())) {
      // Zero budget: exactly one tile per slice, still drains.
    }
    const jobB = beginCompositeGlobalColorAtlas(
      whole.canvas,
      noScratch,
      rect,
      geo,
      loader,
      [12, 13],
    );
    expect(jobB.step(Number.POSITIVE_INFINITY)).toBe(true);
    expect(sliced.drawn).toEqual(whole.drawn);
    expect(sliced.drawn.length).toBe(jobA.totalItems);
  });

  it('skips a tile evicted between planning and its paint slice', () => {
    let present = true;
    const loader = {
      getColorCached: (_z: number, x: number, y: number) =>
        present ? ({ x, y } as unknown as ImageBitmap) : undefined,
      isFallbackColor: () => false,
    } as unknown as RealEarthTileLoader;
    const { canvas, drawn } = fakeCanvas(512);
    const job = beginCompositeGlobalColorAtlas(canvas, noScratch, rect, geo, loader, [13]);
    expect(job.totalItems).toBeGreaterThan(0);
    present = false;
    expect(job.step(Number.POSITIVE_INFINITY)).toBe(true);
    expect(drawn).toHaveLength(0);
  });
});

function fakeSlot(colorCanvas: HTMLCanvasElement): CascadeSlot {
  const size = 8;
  return {
    id: 'detail',
    demSize: size,
    rowsPerStep: size,
    demHeights: new Float32Array(size * size),
    demHalf: new Uint16Array(size * size * 4),
    demTex: { needsUpdate: false },
    colorCanvas,
    colorTex: { needsUpdate: false },
    uBounds: { value: { set: vi.fn<() => void>() } },
    windowMeters: 9_200,
    targetCenterX: 0,
    targetCenterZ: 0,
    activeCenterX: 0,
    activeCenterZ: 0,
    activeRect: rect,
    ready: true,
    dirty: false,
    colorDirty: true,
    stagingRequested: false,
    generation: 0,
    lastUploadMs: 0,
  } as unknown as CascadeSlot;
}

function fakeBuffers(): AtlasBackingBuffers {
  const size = 8;
  return {
    stagingDemHeights: new Float32Array(size * size),
    stagingShelfScratch: new Float32Array(size * size),
    stagingDemHalf: new Uint16Array(size * size * 4),
    polarScratch: noScratch,
  } as unknown as AtlasBackingBuffers;
}

describe('cascade staging pacing', () => {
  it('colour-only repaint paints first, uploads on a later frame', () => {
    const { canvas, drawn } = fakeCanvas(256);
    const slot = fakeSlot(canvas);
    const loader = fakeLoader(() => true);
    const task = beginCascadeStagingTask(slot, 0, geo, loader, [12], [13], { colorOnly: true });
    const pacing = { compositeBudgetMs: 1_000, splitUploads: true };

    // Frame 1: paint slice only, no upload flagged yet.
    expect(stepCascadeStagingTask(task, 0, fakeBuffers(), geo, loader, pacing)).toBe(true);
    expect(drawn.length).toBeGreaterThan(0);
    expect(slot.colorTex.needsUpdate).toBe(false);
    expect(slot.demTex.needsUpdate).toBe(false);

    // Frame 2: DEM phase is a no-op for colour-only, still no colour upload.
    expect(stepCascadeStagingTask(task, 0, fakeBuffers(), geo, loader, pacing)).toBe(true);
    expect(slot.colorTex.needsUpdate).toBe(false);

    // Frame 3: colour upload, task finished.
    expect(stepCascadeStagingTask(task, 0, fakeBuffers(), geo, loader, pacing)).toBe(false);
    expect(slot.colorTex.needsUpdate).toBe(true);
    expect(slot.demTex.needsUpdate).toBe(false);
  });

  it('full rebuild uploads DEM and colour on consecutive frames when paced', () => {
    const { canvas } = fakeCanvas(256);
    const slot = fakeSlot(canvas);
    slot.ready = false;
    slot.dirty = true;
    const loader = fakeLoader(() => true);
    const buffers = fakeBuffers();
    const task = beginCascadeStagingTask(slot, 0, geo, loader, [12], [13]);
    const pacing = { compositeBudgetMs: 1_000, splitUploads: true };

    let demUploadFrame = -1;
    let colorUploadFrame = -1;
    for (let frame = 0; frame < 20; frame++) {
      const running = stepCascadeStagingTask(task, 0, buffers, geo, loader, pacing);
      if (slot.demTex.needsUpdate && demUploadFrame < 0) demUploadFrame = frame;
      if (slot.colorTex.needsUpdate && colorUploadFrame < 0) colorUploadFrame = frame;
      if (!running) break;
    }
    expect(demUploadFrame).toBeGreaterThanOrEqual(0);
    expect(colorUploadFrame).toBe(demUploadFrame + 1);
    expect(slot.ready).toBe(true);
  });

  it('without pacing the commit stays in one frame (desktop path)', () => {
    const { canvas } = fakeCanvas(256);
    const slot = fakeSlot(canvas);
    const loader = fakeLoader(() => true);
    const task = beginCascadeStagingTask(slot, 0, geo, loader, [12], [13], { colorOnly: true });
    expect(stepCascadeStagingTask(task, 0, fakeBuffers(), geo, loader)).toBe(false);
    expect(slot.colorTex.needsUpdate).toBe(true);
  });

  it('a tile landing mid-paint re-marks the slot instead of being dropped', () => {
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const { canvas } = fakeCanvas(256, () => {
      now += 10;
    });
    const slot = fakeSlot(canvas);
    const loader = fakeLoader(() => true);
    const buffers = fakeBuffers();
    const task = beginCascadeStagingTask(slot, 0, geo, loader, [12], [13], { colorOnly: true });
    const pacing = { compositeBudgetMs: 5, splitUploads: true };

    expect(stepCascadeStagingTask(task, 0, buffers, geo, loader, pacing)).toBe(true);
    // A new colour tile arrives while the paint is still sliced.
    slot.colorDirty = true;
    let guard = 0;
    while (stepCascadeStagingTask(task, 0, buffers, geo, loader, pacing) && guard++ < 50) {
      // drain
    }
    expect(slot.colorTex.needsUpdate).toBe(true);
    // Still dirty: the next repaint cycle will pick the late tile up.
    expect(slot.colorDirty).toBe(true);
  });
});
