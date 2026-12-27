import { describe, expect, it } from 'vitest';
import { SUPERSONIC_CRUISE } from '@/config/flight-profiles';
import { DEG_TO_RAD } from '@/simulation/flight-atmosphere';
import { LateralControl } from '@/simulation/lateral-control';

function turnDeg(speedMps: number, seconds = 10): number {
  const lateral = new LateralControl();
  lateral.reset(0, SUPERSONIC_CRUISE.lateral.bank * DEG_TO_RAD);
  for (let t = 0; t < seconds; t += 1 / 60) {
    lateral.step({
      dt: 1 / 60,
      response: 'standard',
      level: false,
      autoLevel: false,
      gustRad: 0,
      tuning: SUPERSONIC_CRUISE.lateral,
      speedMps,
      rollAxis: 1,
      rudderAxis: 0,
      autopilotBankRad: null,
    });
  }
  return Math.abs(lateral.trackYawRad) / DEG_TO_RAD;
}

describe('arcade lateral coupling', () => {
  it('keeps a readable Mirage turn rate at Mach 2 speed', () => {
    // Before: g*tan(55deg)/640 m/s = 1.25 deg/s, a 180 took ~144 s.
    expect(turnDeg(640)).toBeGreaterThan(70);
  });

  it('does not widen the turn further above the arcade speed cap', () => {
    expect(turnDeg(640)).toBeCloseTo(turnDeg(300), 0);
  });
});
