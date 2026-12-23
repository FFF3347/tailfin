export interface LaunchLocation {
  readonly id: string;
  readonly name: string;
  readonly subtitle: string;
  readonly lat: number;
  readonly lon: number;
  readonly headingDeg: number;
  readonly recommendedAltM: number;
}

const MAP_RINGS = [
  [
    [423.8, 339.9], [423.2, 345.4], [425, 349.4],
    [425.7, 365.4], [421.8, 373.1], [421.1, 382.4],
    [417.9, 390.6], [416.2, 393.5], [408.6, 388.5],
    [406.3, 385.8], [408.4, 381.6], [403.9, 379.3],
    [405, 375.2], [404.5, 373.1], [401.4, 372.9],
    [401.3, 371.8], [403.5, 368.7], [403.5, 366.7],
    [400.6, 364.2], [400, 362], [402.8, 359.6],
    [401.5, 357.3], [400, 356.8], [401.9, 354.2],
    [403.8, 349.6], [406.5, 347.4], [412.4, 345.3],
    [414.9, 342.6], [418.8, 344.1], [419.5, 343.4],
    [420.1, 341.4], [419.9, 334.7], [420.8, 331.9],
    [422.1, 331.8], [423.4, 333.3], [423.8, 339.9]
  ],
  [
    [375.2, 159.4], [372, 161.1], [370.1, 164.5],
    [368.1, 165.4], [364.4, 165.4], [362.7, 163.2],
    [360.5, 163.3], [358.3, 164.6], [356.5, 166.8],
    [359.1, 169.6], [350.4, 180.7], [344.9, 183.7],
    [343.7, 190.9], [337.2, 196.4], [334.8, 202.1],
    [334.6, 203.3], [336.3, 205.1], [335.5, 208.9],
    [332.3, 211.3], [332.3, 213.7], [333.2, 214.1],
    [335.3, 213.9], [338.2, 212.1], [340.2, 209.9],
    [338.9, 207.4], [339.2, 206.9], [341.4, 204.6],
    [344.2, 203.2], [348.1, 202.9], [353.3, 204.1],
    [353.5, 207.6], [354.4, 209], [353.2, 213.2],
    [357.9, 218.8], [359.7, 222.2], [354, 226.4],
    [353.7, 229.2], [356, 231.9], [359.5, 238.3],
    [363.1, 242], [361.2, 248.1], [358.6, 249],
    [355, 252], [351.1, 251.7], [349.4, 252.7],
    [349.6, 254.6], [351.1, 256.3], [352.3, 260.1],
    [358.9, 263.7], [359.9, 267.8], [358.1, 269.3],
    [355, 275.6], [356.4, 278.7], [355.9, 280.1],
    [356.5, 282.2], [358.3, 284.3], [367.4, 289.7],
    [375.8, 288.6], [376.8, 291.7], [371.7, 300],
    [372, 303.6], [370.6, 304.3], [369.4, 303.7],
    [369, 305], [363.9, 307.7], [355.6, 316],
    [351.7, 318.5], [350.2, 322.7], [347.9, 325.1],
    [336.1, 329.8], [333.8, 328.8], [328.1, 328.9],
    [324.5, 325.9], [317.6, 324], [315.3, 319.6],
    [308.9, 318.7], [308.5, 315.8], [299.4, 318.5],
    [286.7, 314.5], [282.2, 310.2], [278.5, 311.3],
    [275.3, 315.2], [261.5, 325.3], [256.1, 335.8],
    [255.9, 338.7], [257.2, 348], [260.3, 354],
    [254, 352.7], [251.9, 353.1], [247, 354.9],
    [246.2, 355.5], [245.7, 357.4], [233.9, 354.4],
    [229.5, 357], [228.3, 356.8], [226.8, 354.2],
    [221, 351.3], [221.9, 349.3], [221.1, 347.5],
    [215.7, 346], [213.8, 347.8], [211.7, 344.2],
    [196.5, 338.7], [194, 338.8], [193, 344.3],
    [183.2, 344.2], [181.8, 343.2], [175.4, 344.3],
    [168.7, 339.2], [161.2, 340.2], [156.6, 334.8],
    [152.2, 334.5], [145.9, 331.8], [143, 330.3],
    [142.6, 328.8], [140.8, 331.2], [138.4, 330.6],
    [137.9, 329.9], [139.4, 326.9], [139.7, 323.5],
    [131.8, 321], [129.8, 318.5], [129.7, 317.2],
    [134, 316.1], [137.8, 311.3], [141.4, 294.1],
    [144, 273.7], [146, 269.9], [148.4, 268.8],
    [146.4, 266], [144, 269.7], [145.5, 251.1],
    [148.3, 237.1], [155, 242.8], [156.5, 245.3],
    [158.5, 253.6], [162.2, 257.1], [159.8, 253.7],
    [157.4, 242.6], [155.9, 239.5], [145.3, 230.2],
    [145, 228.1], [149.6, 229.2], [147.7, 222.2],
    [146.6, 207.7], [140.2, 206.2], [129.9, 200],
    [126.4, 193.6], [122.8, 188.9], [121.9, 186.8],
    [122, 184.7], [123.9, 180.3], [122.2, 177.5],
    [119.2, 175.6], [121.5, 171.8], [123.6, 171.4],
    [131.1, 173.6], [125, 170], [115.1, 171.2],
    [111.2, 169.9], [110.5, 167.3], [113.2, 164],
    [109.9, 161.8], [104.3, 162.3], [103.6, 161.5],
    [105.2, 159], [103.8, 158.1], [99.2, 159],
    [96.6, 158.3], [94.1, 155.5], [91.4, 155.9],
    [89.7, 154.8], [86.7, 154.9], [85, 153.3],
    [74.8, 150.1], [70.3, 149.7], [66.3, 151.2],
    [64, 150.7], [62.4, 148.6], [61, 145.2],
    [54.5, 142.5], [55.8, 140.8], [62.3, 139.1],
    [63.6, 137.6], [58.8, 135.3], [57.1, 133.1],
    [58.3, 132.3], [65.9, 132.5], [64.3, 130.9],
    [61.9, 130.1], [53.4, 130.3], [52.3, 127],
    [53.4, 123.6], [58.3, 120.6], [70.6, 117.3],
    [79.6, 117.2], [86, 113.3], [92.2, 112.3],
    [98.2, 114.2], [106.3, 123.8], [112.7, 119.6],
    [122.3, 119.7], [124.3, 122], [126.8, 117.7],
    [128.9, 120.2], [140.6, 119.4], [137.9, 117.7],
    [135.7, 113.6], [135.2, 98.7], [129.2, 87.8],
    [127.7, 83.8], [128.1, 80.5], [135.1, 81.1],
    [140.9, 79.6], [143.7, 80.6], [143.5, 83.7],
    [144.4, 87.6], [146.8, 91.7], [162.9, 92.9],
    [172.3, 95.1], [176.2, 93.8], [180.1, 91.1],
    [187.4, 89.4], [188, 88.4], [183.8, 88.8],
    [179.9, 87.1], [179.4, 85.3], [181.4, 79.8],
    [192.6, 73.7], [200.6, 72], [209, 68.6],
    [213.2, 65.2], [216, 60.8], [218.1, 59.1],
    [217, 57.5], [217.7, 40.7], [218.5, 37.7],
    [220.1, 35.2], [226.4, 31.2], [240.3, 28.3],
    [242.4, 27.2], [244.4, 32.5], [243.8, 34.2],
    [244.3, 35.5], [248.5, 40.3], [250.6, 41.7],
    [257.6, 39.2], [259.5, 41], [260.9, 43.6],
    [261.9, 48.5], [263, 49.4], [270.3, 50.6],
    [271.1, 51.3], [272.8, 57], [274.3, 55.6],
    [279.6, 55.9], [282, 56.5], [285.4, 59.3],
    [284.4, 63.1], [285.9, 65], [284.4, 68.6],
    [285.5, 70.1], [290.5, 70.6], [295.1, 70.1],
    [298, 68.5], [299.3, 64.9], [302.2, 62.8],
    [303.3, 63.4], [301.5, 70.1], [302.8, 71.8],
    [303.5, 76.6], [307.1, 76.9], [314.2, 80.7],
    [320.2, 87], [327.6, 86], [328.4, 87.2],
    [333.3, 89.5], [337.8, 87.5], [339.4, 87.6],
    [342, 89.2], [345, 89.6], [347, 91.4],
    [348, 94.2], [352.2, 100.2], [353.3, 100.5],
    [356.3, 98.5], [359.2, 99.5], [360.1, 102],
    [370.9, 100.5], [372.8, 103], [375.1, 104],
    [388.7, 107.3], [388.9, 110.6], [381, 120],
    [377.5, 133.4], [375.2, 138.1], [374.4, 141.6],
    [375, 143.9], [374.6, 147.6], [373.2, 152.5],
    [372.9, 156.3], [373.9, 158.8], [375.2, 159.4]
  ],
  [
    [145.8, 223], [144.9, 226.3], [140.8, 220.6],
    [140.3, 217.5], [143, 219.3], [145.8, 223]
  ]
] as const;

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

function isNearRing(points: readonly (readonly number[])[], x: number, y: number): boolean {
  const toleranceSquared = 4;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, ay] = points[j]!;
    const [bx, by] = points[i]!;
    const dx = bx! - ax!;
    const dy = by! - ay!;
    const lengthSquared = dx * dx + dy * dy;
    const projection = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax!) * dx + (y - ay!) * dy) / lengthSquared));
    const nearestX = ax! + projection * dx;
    const nearestY = ay! + projection * dy;
    if ((x - nearestX) ** 2 + (y - nearestY) ** 2 <= toleranceSquared) return true;
  }
  return false;
}

function insidePolygon(x: number, y: number): boolean {
  return MAP_RINGS.some((ring) => insideRing(ring, x, y) || isNearRing(ring, x, y));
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
