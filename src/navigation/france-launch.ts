export interface LaunchLocation {
  readonly id: string;
  readonly name: string;
  readonly subtitle: string;
  readonly lat: number;
  readonly lon: number;
  readonly headingDeg: number;
  readonly recommendedAltM: number;
}

const MAP_POINTS = [
  [111, 333],
  [117, 316],
  [129, 304],
  [129, 270],
  [123, 241],
  [120, 212],
  [105, 187],
  [82, 166],
  [47, 150],
  [21, 137],
  [12, 121],
  [26, 104],
  [64, 104],
  [94, 112],
  [114, 96],
  [117, 67],
  [135, 54],
  [193, 17],
  [234, 4],
  [252, 4],
  [305, 12],
  [334, 29],
  [384, 87],
  [396, 108],
  [398, 121],
  [390, 158],
  [366, 204],
  [340, 212],
  [369, 220],
  [375, 229],
  [390, 229],
  [381, 254],
  [375, 291],
  [393, 312],
  [381, 324],
  [346, 341],
  [319, 345],
  [296, 345],
  [258, 370],
  [223, 370],
  [211, 362],
  [179, 353],
  [155, 345],
  [135, 337],
] as const;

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

export const QUICK_PLACES: readonly LaunchLocation[] = [
  {
    id: 'pau',
    name: 'Pau',
    subtitle: 'Pyrénées-Atlantiques · Nouvelle-Aquitaine',
    lat: 43.2951,
    lon: -0.3708,
    headingDeg: 335,
    recommendedAltM: 1800,
  },
  {
    id: 'paris',
    name: 'Paris',
    subtitle: 'Île-de-France',
    lat: 48.8566,
    lon: 2.3522,
    headingDeg: 335,
    recommendedAltM: 1800,
  },
  {
    id: 'chamonix',
    name: 'Chamonix',
    subtitle: 'Haute-Savoie · Alpes',
    lat: 45.9237,
    lon: 6.8694,
    headingDeg: 335,
    recommendedAltM: 1800,
  },
  {
    id: 'nice',
    name: 'Nice',
    subtitle: 'Alpes-Maritimes · Côte d’Azur',
    lat: 43.7102,
    lon: 7.262,
    headingDeg: 335,
    recommendedAltM: 1800,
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
    recommendedAltM: 1800,
  },
  {
    id: 'guadeloupe',
    name: 'Pointe-à-Pitre',
    subtitle: 'Guadeloupe · Antilles',
    lat: 16.241,
    lon: -61.533,
    headingDeg: 335,
    recommendedAltM: 1800,
  },
  {
    id: 'martinique',
    name: 'Fort-de-France',
    subtitle: 'Martinique · Antilles',
    lat: 14.616,
    lon: -61.058,
    headingDeg: 335,
    recommendedAltM: 1800,
  },
  {
    id: 'guyane',
    name: 'Cayenne',
    subtitle: 'Guyane française',
    lat: 4.9224,
    lon: -52.3135,
    headingDeg: 335,
    recommendedAltM: 1800,
  },
  {
    id: 'reunion',
    name: 'Saint-Denis',
    subtitle: 'La Réunion · Océan Indien',
    lat: -20.8823,
    lon: 55.4504,
    headingDeg: 335,
    recommendedAltM: 1800,
  },
  {
    id: 'mayotte',
    name: 'Mamoudzou',
    subtitle: 'Mayotte · Océan Indien',
    lat: -12.7806,
    lon: 45.2278,
    headingDeg: 335,
    recommendedAltM: 1800,
  },
  {
    id: 'wallis',
    name: 'Mata-Utu',
    subtitle: 'Wallis-et-Futuna · Pacifique',
    lat: -13.2825,
    lon: -176.1736,
    headingDeg: 335,
    recommendedAltM: 1800,
  },
  {
    id: 'saint-pierre',
    name: 'Saint-Pierre',
    subtitle: 'Saint-Pierre-et-Miquelon · Atlantique',
    lat: 46.7811,
    lon: -56.1764,
    headingDeg: 335,
    recommendedAltM: 1800,
  },
  {
    id: 'saint-martin',
    name: 'Marigot',
    subtitle: 'Saint-Martin · Antilles',
    lat: 18.0686,
    lon: -63.082,
    headingDeg: 335,
    recommendedAltM: 1800,
  },
  {
    id: 'saint-barthelemy',
    name: 'Gustavia',
    subtitle: 'Saint-Barthélemy · Antilles',
    lat: 17.8962,
    lon: -62.8498,
    headingDeg: 335,
    recommendedAltM: 1800,
  },
  {
    id: 'polynesie',
    name: 'Papeete',
    subtitle: 'Polynésie française · Pacifique',
    lat: -17.5516,
    lon: -149.5585,
    headingDeg: 335,
    recommendedAltM: 1800,
  },
  {
    id: 'nouvelle-caledonie',
    name: 'Nouméa',
    subtitle: 'Nouvelle-Calédonie · Pacifique',
    lat: -22.2558,
    lon: 166.4505,
    headingDeg: 335,
    recommendedAltM: 1800,
  },
];

export function isMapPointInside(x: number, y: number): boolean {
  return insidePolygon(x, y);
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
