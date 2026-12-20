import { describe, expect, it } from 'vitest';
import { isAppleMobileDevice } from '../src/engine/three/device-capabilities';

describe('Apple mobile device detection', () => {
  it('detects iPhone browsers including Safari and Chrome', () => {
    expect(
      isAppleMobileDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 'iPhone', 5),
    ).toBe(true);
  });

  it('detects iPadOS desktop-mode devices', () => {
    expect(isAppleMobileDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X)', 'MacIntel', 5)).toBe(
      true,
    );
  });

  it('does not classify desktop browsers as mobile', () => {
    expect(isAppleMobileDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Win32', 0)).toBe(
      false,
    );
    expect(isAppleMobileDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X)', 'MacIntel', 0)).toBe(
      false,
    );
  });
});
