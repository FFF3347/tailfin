import { describe, expect, it } from 'vitest';
import { isFrenchCoordinate } from '@/navigation/france-launch';

describe('French launch location coverage', () => {
  it('accepts metropolitan locations from coast to coast', () => {
    const places = [
      [43.2951, -0.3708], // Pau
      [48.8566, 2.3522], // Paris
      [45.9237, 6.8694], // Chamonix
      [43.7102, 7.262], // Nice
      [48.3904, -4.4861], // Brest
      [48.573, 7.752], // Strasbourg
      [41.9192, 8.7386], // Ajaccio, Corsica
    ];
    for (const [lat, lon] of places) {
      expect(isFrenchCoordinate(lat!, lon!)).toBe(true);
    }
  });

  it('accepts the main French overseas territories', () => {
    const places = [
      [16.241, -61.533], // Guadeloupe
      [14.616, -61.058], // Martinique
      [4.9224, -52.3135], // French Guiana
      [-20.8823, 55.4504], // Réunion
      [-12.7806, 45.2278], // Mayotte
      [-13.2825, -176.1736], // Wallis-et-Futuna
      [46.7811, -56.1764], // Saint-Pierre-et-Miquelon
      [18.0686, -63.082], // Saint-Martin
      [17.8962, -62.8498], // Saint-Barthélemy
      [-17.5516, -149.5585], // French Polynesia
      [-22.2558, 166.4505], // New Caledonia
    ];
    for (const [lat, lon] of places) {
      expect(isFrenchCoordinate(lat!, lon!)).toBe(true);
    }
  });

  it('rejects coordinates outside French territory', () => {
    expect(isFrenchCoordinate(51.5074, -0.1278)).toBe(false); // London
    expect(isFrenchCoordinate(40.4168, -3.7038)).toBe(false); // Madrid
    expect(isFrenchCoordinate(46.2044, 6.1432)).toBe(false); // Geneva
    expect(isFrenchCoordinate(40.7128, -74.006)).toBe(false); // New York
  });
});
