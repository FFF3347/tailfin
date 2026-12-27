import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { bearingDegrees, nearestFranceAirport } from '@/navigation/france-airports';
import { QUICK_PLACES, START_ALTITUDE_M, TERRITORIES } from '@/navigation/france-launch';
import { FLEET } from '@/config/fleet.catalog';
import { assemble, MIRAGE_DIMENSIONS } from '@/aircraft/models/mirage/assemble';
import { DEFAULT_FLIGHT_SETTINGS } from '@/config/constants';

describe('nearest French airport proposal', () => {
  it('proposes Pau Pyrénées for Pau', () => {
    const airport = nearestFranceAirport(43.2951, -0.3708);
    expect(airport?.code).toBe('PUF');
    expect(airport?.distanceKm).toBeGreaterThan(5);
    expect(airport?.distanceKm).toBeLessThan(20);
  });

  it('proposes a Paris airport for Paris and a local one overseas', () => {
    expect(['LBG', 'ORY', 'CDG']).toContain(nearestFranceAirport(48.8566, 2.3522)?.code);
    expect(nearestFranceAirport(-17.5516, -149.5585)?.code).toBe('PPT');
    expect(nearestFranceAirport(41.9192, 8.7386)?.code).toBe('AJA');
  });

  it('returns null far from any embedded airport', () => {
    expect(nearestFranceAirport(0, -25)).toBeNull();
  });

  it('computes a sane bearing from the airport toward the city', () => {
    // Pau airport is north-west of Pau: heading back is roughly south-east.
    const bearing = bearingDegrees(43.38, -0.4186, 43.2951, -0.3708);
    expect(bearing).toBeGreaterThan(120);
    expect(bearing).toBeLessThan(180);
  });
});

describe('start altitude', () => {
  it('is 1 500 m for every quick place and territory', () => {
    expect(START_ALTITUDE_M).toBe(1_500);
    for (const place of [...QUICK_PLACES, ...TERRITORIES]) {
      expect(place.recommendedAltM).toBe(START_ALTITUDE_M);
    }
  });
});

describe('Mirage 2000 proportions', () => {
  it('matches the real span in the catalog and the procedural model', async () => {
    expect(FLEET['mirage-2000'].span).toBe(MIRAGE_DIMENSIONS.spanM);
    const airframe = await assemble({
      card: FLEET['mirage-2000'],
      params: { ...DEFAULT_FLIGHT_SETTINGS, aircraft: 'mirage-2000' },
    } as never);
    const bounds = new THREE.Box3().setFromObject(airframe.exterior);
    const size = bounds.getSize(new THREE.Vector3());
    expect(size.x).toBeGreaterThan(8.9);
    expect(size.x).toBeLessThan(9.35);
    // Pitot included, the model stays close to the real 14.36 m length.
    expect(size.z).toBeGreaterThan(14.2);
    expect(size.z).toBeLessThan(15.4);
  });
});

describe('Mirage intakes and cockpit', () => {
  it('keeps intakes longitudinal and builds a cockpit deck', async () => {
    const airframe = await assemble({
      card: FLEET['mirage-2000'],
      params: { ...DEFAULT_FLIGHT_SETTINGS, aircraft: 'mirage-2000', cameraMode: 'cockpit' },
    } as never);
    for (const name of ['IntakeL', 'IntakeR']) {
      const intake = airframe.exterior.getObjectByName(name)!;
      const size = new THREE.Box3().setFromObject(intake).getSize(new THREE.Vector3());
      expect(size.z).toBeGreaterThan(3.4);
      expect(size.x).toBeLessThan(1.1);
    }
    const deck = airframe.root.getObjectByName('FlightDeck')!;
    for (const name of [
      'CockpitPanel',
      'CockpitHud',
      'CockpitStick',
      'CockpitThrottle',
      'CockpitNose',
    ]) {
      expect(deck.getObjectByName(name)).toBeTruthy();
    }
    expect(deck.visible).toBe(true);
  });
});
