import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const root = 'public/cloud-lab-test/';
const read = (name: string) => readFileSync(root + name, 'utf8');

describe('Cloud Lab standalone test page', () => {
  it('ships the vendored engine with its binary noise volume and MIT license', () => {
    for (const name of [
      'engine/index.mjs',
      'engine/library.mjs',
      'engine/forms.mjs',
      'engine/samples.mjs',
      'engine/noise.mjs',
      'engine/bake.glsl',
      'engine/trace.glsl',
      'engine/volume.glsl',
      'camera.mjs',
      'experiences.mjs',
    ]) {
      expect(statSync(root + name).size, name).toBeGreaterThan(0);
    }
    // Upstream cells.dat at ca81df1: exact size guards against a truncated or text-mangled copy.
    expect(statSync(root + 'engine/cells.dat').size).toBe(3_538_944);
    const license = read('LICENSE-cloud-lab.txt');
    expect(license).toContain('MIT License');
    expect(license).toContain('Copyright (c) 2026 Lovis Odin');
    // The engine folder carries its own copy so it stays self-sufficient if reused alone.
    expect(read('engine/LICENSE')).toBe(license);
    expect(read('README.md')).toContain('ca81df11147cdfc32b9a65cac83fc8c7dc6e5ba3');
  });

  it('shows the test badge, DIAG FPS, adaptive quality and WebGL2 fallback', () => {
    const page = read('index.html');
    expect(page).toContain('+ Cloud Lab test');
    expect(page).toContain('DIAG');
    expect(page).toContain('FPS');
    expect(page).toContain('quality: 0');
    expect(page).toContain('pixelBudget');
    expect(page).toContain("getContext('webgl2')");
    expect(page).toContain('WebGL2 est absent');
    expect(page).toContain('En mobilité');
    expect(page).toContain('Tactile');
    expect(page).not.toContain('sur iPhone');
  });

  it('keeps DIAG honest across pause/background and falls back on context loss', () => {
    const page = read('index.html');
    // FPS window resets on resume/restart/visibility/resize: pause or hidden
    // time must never read as low FPS and drop the resolution.
    expect(page).toContain('function resetDiagWindow');
    expect(page).toContain('fpsWindowStart = now');
    expect(page).toContain("document.addEventListener('visibilitychange'");
    expect(page).toContain('now - lastFrameAt > 1000');
    // Repeated >1 s gaps are slow rendering, not background: they must still
    // be measured so adaptation can drop the budget.
    expect(page).toContain('slowGapStreak');
    // Context loss and render exceptions show the fallback and halt the loop.
    expect(page).toContain("'webglcontextlost'");
    expect(page).toContain('function safeRender()');
    expect(page).toContain('halted = true');
    // Buttons stay disabled until the engine rendered, fallback sits on top,
    // reduced-motion pause is explained instead of a stuck FPS measurement.
    expect(page).toContain('id="toggle" type="button" disabled');
    expect(page).toContain('id="restart" type="button" disabled');
    expect(page).toContain('z-index: 10');
    expect(page).toContain('mouvement réduit');
    expect(page).toContain("glisse un doigt sur l'écran");
  });

  it('makes no external request from the vendored engine', () => {
    const engine = read('engine/index.mjs');
    expect(engine).not.toMatch(/https?:\/\//);
    expect(engine).toContain('import.meta.url');
  });
});
