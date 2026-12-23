export interface LaunchLocation {
  readonly id: string;
  readonly name: string;
  readonly subtitle: string;
  readonly lat: number;
  readonly lon: number;
  readonly headingDeg: number;
  readonly recommendedAltM: number;
}

const MAP_RINGS = [[[337.9,88.8],[350.2,98.7],[387.8,105.6],[374.6,131.4],[371.3,158.3],[364.1,164.8],[352.3,161.3],[353.1,170.9],[334,192.1],[333.6,209.1],[346.1,203.2],[355.1,219.8],[354,230.4],[361.7,244.6],[352.6,256.1],[359.3,285.2],[373.5,290],[370.5,306.4],[346.8,327.7],[295.4,317.5],[257.4,329.7],[254.4,352.4],[224.2,357.3],[194.8,340.3],[185.3,348.4],[137.3,331.3],[126.9,316.6],[140.4,294],[145.4,218.9],[118.5,179.3],[99.2,160.2],[59.4,145.7],[56.7,118.2],[90.5,110],[134.4,119.7],[126.1,77],[150.7,93.2],[211.4,63.8],[219.3,32.9],[242.1,25.3],[245.9,38.5],[258,39.1],[288.3,72.1],[301.7,69.1],[330.4,89.6],[337.9,88.8]],[[404.7,346.6],[421.5,332.2],[425.9,364.5],[417.3,393.7],[405.5,386],[399.4,360.6],[404.7,346.6]]] as const;

function insideRing(points: readonly (readonly number[])[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i]!;
    const [xj, yj] = points[j]!;
    const crosses = yi! > y !== yj! > y && x < ((xj! - xi!) * (y - yi!)) / (yj! - yi!) + xi!;
    if (crosses) inside = !inside;
  }
  return inside;
}

function insidePolygon(x: number, y: number): boolean {
  return MAP_RINGS.some((ring) => insideRing(ring, x, y));
}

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
  return { x: 20 + ((lon + 6) / 16.1) * 420, y: 12 + ((51.5 - lat) / 10.5) * 396 };
}

export function isMetropolitanCoordinate(lat: number, lon: number): boolean {
  if (lat < 41.0 || lat > 51.5 || lon < -6 || lon > 10.1) return false;
  const point = mapPointForCoordinates(lat, lon);
  return insidePolygon(point.x, point.y);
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
  return isMetropolitanCoordinate(lat, lon) || inBox;
}
