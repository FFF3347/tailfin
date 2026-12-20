export interface LaunchLocation {
  readonly id: string;
  readonly name: string;
  readonly subtitle: string;
  readonly lat: number;
  readonly lon: number;
  readonly headingDeg: number;
  readonly recommendedAltM: number;
}

const STORAGE_KEY = 'tailfin.last-launch-location';

const MAP_POINTS = [
  [78, 70],
  [148, 48],
  [220, 55],
  [270, 77],
  [330, 91],
  [365, 142],
  [350, 190],
  [390, 240],
  [365, 292],
  [315, 345],
  [245, 363],
  [190, 342],
  [145, 355],
  [103, 318],
  [68, 282],
  [48, 225],
  [58, 170],
  [45, 122],
] as const;

export const QUICK_PLACES: readonly LaunchLocation[] = [
  {
    id: 'pau',
    name: 'Pau',
    subtitle: 'Pyrénées-Atlantiques · Nouvelle-Aquitaine',
    lat: 43.2951,
    lon: -0.3708,
    headingDeg: 335,
    recommendedAltM: 6000,
  },
  {
    id: 'paris',
    name: 'Paris',
    subtitle: 'Île-de-France',
    lat: 48.8566,
    lon: 2.3522,
    headingDeg: 335,
    recommendedAltM: 6000,
  },
  {
    id: 'chamonix',
    name: 'Chamonix',
    subtitle: 'Haute-Savoie · Alpes',
    lat: 45.9237,
    lon: 6.8694,
    headingDeg: 335,
    recommendedAltM: 6000,
  },
  {
    id: 'nice',
    name: 'Nice',
    subtitle: 'Alpes-Maritimes · Côte d’Azur',
    lat: 43.7102,
    lon: 7.262,
    headingDeg: 335,
    recommendedAltM: 6000,
  },
];

export const TERRITORIES: readonly LaunchLocation[] = [
  {
    id: 'corsica',
    name: 'Ajaccio',
    subtitle: 'Corse',
    lat: 41.9192,
    lon: 8.7386,
    headingDeg: 335,
    recommendedAltM: 6000,
  },
  {
    id: 'guadeloupe',
    name: 'Pointe-à-Pitre',
    subtitle: 'Guadeloupe · Antilles',
    lat: 16.241,
    lon: -61.533,
    headingDeg: 335,
    recommendedAltM: 6000,
  },
  {
    id: 'martinique',
    name: 'Fort-de-France',
    subtitle: 'Martinique · Antilles',
    lat: 14.616,
    lon: -61.058,
    headingDeg: 335,
    recommendedAltM: 6000,
  },
  {
    id: 'guyane',
    name: 'Cayenne',
    subtitle: 'Guyane française',
    lat: 4.9224,
    lon: -52.3135,
    headingDeg: 335,
    recommendedAltM: 6000,
  },
  {
    id: 'reunion',
    name: 'Saint-Denis',
    subtitle: 'La Réunion · Océan Indien',
    lat: -20.8823,
    lon: 55.4504,
    headingDeg: 335,
    recommendedAltM: 6000,
  },
  {
    id: 'mayotte',
    name: 'Mamoudzou',
    subtitle: 'Mayotte · Océan Indien',
    lat: -12.7806,
    lon: 45.2278,
    headingDeg: 335,
    recommendedAltM: 6000,
  },
  {
    id: 'wallis',
    name: 'Mata-Utu',
    subtitle: 'Wallis-et-Futuna · Pacifique',
    lat: -13.2825,
    lon: -176.1736,
    headingDeg: 335,
    recommendedAltM: 6000,
  },
  {
    id: 'saint-pierre',
    name: 'Saint-Pierre',
    subtitle: 'Saint-Pierre-et-Miquelon · Atlantique',
    lat: 46.7811,
    lon: -56.1764,
    headingDeg: 335,
    recommendedAltM: 6000,
  },
  {
    id: 'saint-martin',
    name: 'Marigot',
    subtitle: 'Saint-Martin · Antilles',
    lat: 18.0686,
    lon: -63.082,
    headingDeg: 335,
    recommendedAltM: 6000,
  },
  {
    id: 'saint-barthelemy',
    name: 'Gustavia',
    subtitle: 'Saint-Barthélemy · Antilles',
    lat: 17.8962,
    lon: -62.8498,
    headingDeg: 335,
    recommendedAltM: 6000,
  },
  {
    id: 'polynesie',
    name: 'Papeete',
    subtitle: 'Polynésie française · Pacifique',
    lat: -17.5516,
    lon: -149.5585,
    headingDeg: 335,
    recommendedAltM: 6000,
  },
  {
    id: 'nouvelle-caledonie',
    name: 'Nouméa',
    subtitle: 'Nouvelle-Calédonie · Pacifique',
    lat: -22.2558,
    lon: 166.4505,
    headingDeg: 335,
    recommendedAltM: 6000,
  },
];

function insidePolygon(x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = MAP_POINTS.length - 1; i < MAP_POINTS.length; j = i++) {
    const [xi, yi] = MAP_POINTS[i]!;
    const [xj, yj] = MAP_POINTS[j]!;
    const crosses = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (crosses) inside = !inside;
  }
  return inside;
}

export function mapPointForCoordinates(lat: number, lon: number) {
  return { x: ((lon + 5.6) / 15.7) * 460, y: ((51.3 - lat) / 10.1) * 420 };
}

export function isFrenchCoordinate(lat: number, lon: number): boolean {
  const boxes = [
    [15.7, 16.7, -62.1, -60.8],
    [14.2, 15.0, -61.4, -60.6],
    [1.8, 6.2, -54.9, -51.4],
    [-21.6, -20.7, 55.1, 55.9],
    [-13.2, -12.4, 44.9, 45.4],
    [-14.5, -13.1, -178.5, -175.5],
    [46.5, 47.2, -56.6, -55.7],
    [-28.0, -7.0, -155.0, -134.0],
    [-23.5, -19.0, 163.0, 169.5],
    [-14.5, -12.8, -178.5, -175.5],
    [17.7, 18.2, -63.3, -62.6],
  ];
  const inBox = boxes.some(
    ([south, north, west, east]) => lat >= south! && lat <= north! && lon >= west! && lon <= east!,
  );
  const mainland = lat >= 41.2 && lat <= 51.3 && lon >= -5.6 && lon <= 10.1;
  const corsica = lat >= 41.2 && lat <= 43.1 && lon >= 8.4 && lon <= 9.7;
  if (mainland && !corsica) {
    const point = mapPointForCoordinates(lat, lon);
    return insidePolygon(point.x, point.y);
  }
  return corsica || inBox;
}

export function readLastLocation(): LaunchLocation | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (
      typeof value === 'object' &&
      value !== null &&
      'lat' in value &&
      'lon' in value &&
      'name' in value &&
      typeof value.lat === 'number' &&
      typeof value.lon === 'number' &&
      typeof value.name === 'string' &&
      isFrenchCoordinate(value.lat, value.lon)
    ) {
      return value as LaunchLocation;
    }
  } catch {
    // Storage may be disabled; location selection remains available for this session.
  }
  return null;
}

export function saveLastLocation(location: LaunchLocation): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(location));
  } catch {
    // Persistence is optional; the current selection remains usable.
  }
}
