/**
 * French and overseas airports with scheduled service (plus large airports),
 * embedded so the launch menu can propose the nearest airport without a
 * network call or an API key on iPhone.
 *
 * Source: OurAirports open data (https://ourairports.com/data/), snapshot
 * generated 2026-12-24. Columns: [name, IATA/ICAO code, latitude, longitude].
 */

export interface FranceAirport {
  readonly name: string;
  readonly code: string;
  readonly lat: number;
  readonly lon: number;
  readonly distanceKm: number;
}

const AIRPORTS: ReadonlyArray<readonly [string, string, number, number]> = [
  ['St. Jean Airport', 'SBH', 17.9044, -62.84333],
  ['Ajaccio Napoléon Bonaparte airport', 'AJA', 41.9236, 8.80292],
  ['Annecy Meythet airport', 'NCY', 45.92895, 6.0987],
  ['Aurillac airport', 'AUR', 44.8914, 2.42194],
  ['Avignon Caumont airport', 'AVN', 43.9073, 4.90183],
  ['Bastia-Poretta International airport', 'BIA', 42.5527, 9.48373],
  ['Beauvais-Tillé airport', 'BVA', 49.4544, 2.11278],
  ['Bergerac Dordogne-Périgord airport', 'EGC', 44.8253, 0.51861],
  ['Biarritz Pays Basque airport', 'BIQ', 43.46837, -1.52322],
  ['Bordeaux–Mérignac Airport', 'BOD', 44.82865, -0.71536],
  ['Brest Bretagne airport', 'BES', 48.4479, -4.41854],
  ['Brive Souillac airport', 'BVE', 45.03972, 1.48556],
  ['Béziers Vias airport', 'BZR', 43.3235, 3.3539],
  ['Caen Carpiquet airport', 'CFR', 49.17678, -0.45488],
  ['Calvi Sainte Catherine Airport', 'CLY', 42.53042, 8.79298],
  ['Cannes Croisette Heliport', '', 43.53529, 7.0383],
  ['Carcassonne Salvaza Airport', 'CCF', 43.216, 2.30632],
  ['Castres Mazamet Airport', 'DCM', 43.5563, 2.28918],
  ['Chalons Vatry airport', 'XCR', 48.77333, 4.20611],
  ['Chambéry Aix les Bains airport', 'CMF', 45.6381, 5.88023],
  ['Charles de Gaulle International Airport', 'CDG', 49.00896, 2.55412],
  ['Clermont-Ferrand Auvergne airport', 'CFE', 45.7867, 3.16917],
  ['Deauville Normandie airport', 'DOL', 49.36524, 0.15448],
  ['Dole Tavaux Airport', 'DLE', 47.03896, 5.42759],
  ['EuroAirport Basel–Mulhouse–Freiburg', 'BSL', 47.60068, 7.52112],
  ['Figari Sud-Corse Airport', 'FSC', 41.50185, 9.09709],
  ['Grenoble Alpes Isère Airport', 'GNB', 45.3629, 5.32937],
  ["Ile D'Yeu Port Joinville Heliport", '', 46.72833, -2.35068],
  ['La Môle Airport', 'LTT', 43.2054, 6.482],
  ['La Rochelle Île de Ré Airport', 'LRH', 46.1792, -1.19528],
  ['Le Puy-Loudes Airfield', 'LPY', 45.0807, 3.76289],
  ['Lille Airport', 'LIL', 50.56656, 3.10243],
  ['Limoges Airport', 'LIG', 45.8628, 1.17944],
  ['Lyon Saint-Exupéry Airport', 'LYS', 45.726, 5.09014],
  ['Marseille Provence Airport', 'MRS', 43.43809, 5.2125],
  ['Metz-Nancy-Lorraine Airport', 'ETZ', 48.9821, 6.25132],
  ['Montpellier-Méditerranée Airport', 'MPL', 43.5762, 3.96301],
  ['Nantes Atlantique Airport', 'NTE', 47.1532, -1.61073],
  ["Nice-Côte d'Azur Airport", 'NCE', 43.6584, 7.21587],
  ['Nîmes-Arles-Camargue Airport', 'FNI', 43.7574, 4.41635],
  ['Ouessant Airport', 'OUI', 48.4632, -5.06358],
  ['Paris-Le Bourget International Airport', 'LBG', 48.96228, 2.43654],
  ['Paris-Orly Airport', 'ORY', 48.7295, 2.35896],
  ['Pau Pyrénées Airport', 'PUF', 43.38, -0.41861],
  ['Perpignan-Rivesaltes (Llabanère) Airport', 'PGF', 42.7404, 2.87067],
  ['Poitiers-Biard Airport', 'PIS', 46.5877, 0.30667],
  ['Rennes-Saint-Jacques Airport', 'RNS', 48.0695, -1.73479],
  ['Rodez–Aveyron Airport', 'RDZ', 44.4079, 2.48267],
  ['Strasbourg Airport', 'SXB', 48.5383, 7.62823],
  ['Tarbes-Lourdes-Pyrénées Airport', 'LDE', 43.1787, -0.00644],
  ['Toulon-Hyères Airport', 'TLN', 43.0973, 6.14603],
  ['Toulouse-Blagnac Airport', 'TLS', 43.6291, 1.36382],
  ['Tours Val de Loire Airport', 'TUF', 47.4322, 0.72761],
  ['Cayenne – Félix Eboué Airport', 'CAY', 4.81996, -52.36133],
  ['Maripasoula Airport', 'MPY', 3.65591, -54.03943],
  ['Saint-Laurent-du-Maroni Airport', 'LDX', 5.48189, -54.03496],
  ['Basse-Terre Baillif Airport', 'BBR', 16.01365, -61.74293],
  ['La Désirade Airport', 'DSD', 16.2969, -61.0844],
  ['Marie-Galante Airport', 'GBJ', 15.86893, -61.27009],
  ['Maryse Condé International Airport', 'PTP', 16.26544, -61.53275],
  ['St-François Airport', 'SFC', 16.2578, -61.2625],
  ["Grand Case-l'Espérance Airport", 'SFG', 18.10006, -63.04744],
  ['Martinique Aimé Césaire International Airport', 'FDF', 14.591, -61.0032],
  ['Koné Airport', 'KNQ', -21.05355, 164.83877],
  ['Koumac Airport', 'KOC', -20.54632, 164.25565],
  ['La Tontouta International Airport', 'NOU', -22.0146, 166.213],
  ['Lifou Airport', 'LIF', -20.77456, 167.23933],
  ['Maré Airport', 'MEE', -21.48244, 168.03847],
  ['Nouméa Magenta Airport', 'GEA', -22.25771, 166.47282],
  ['Ouvéa Airport', 'UVE', -20.64093, 166.57302],
  ['Tiga Airport', 'TGJ', -21.09641, 167.80379],
  ['Touho Airport', 'TOU', -20.79013, 165.25952],
  ['Île Art - Waala Airport', 'BMY', -19.72052, 163.66108],
  ['Île des Pins Airport', 'ILP', -22.5889, 167.45599],
  ['Ahe Airport', 'AHE', -14.4281, -146.257],
  ['Anaa Airport', 'AAA', -17.3526, -145.51],
  ['Apataki Airport', 'APK', -15.57544, -146.41313],
  ['Arutua Airport', 'AXR', -15.2483, -146.617],
  ['Bora Bora Airport', 'BOB', -16.4444, -151.75101],
  ["Fa'a'ā International Airport", 'PPT', -17.55347, -149.60694],
  ['Fakahina Airport', 'FHZ', -15.99209, -140.16479],
  ['Fakarava Airport', 'FAV', -16.0547, -145.65793],
  ['Fangatau Airport', 'FGU', -15.82004, -140.88807],
  ['Hao Airport', 'HOI', -18.0748, -140.946],
  ['Hikueru Airport', 'HHZ', -17.5483, -142.61204],
  ['Hiva Oa-Atuona Airport', 'AUQ', -9.76594, -139.00971],
  ['Huahine-Fare Airport', 'HUH', -16.68708, -151.02159],
  ['Kauehi Airport', 'KHZ', -15.78062, -145.12844],
  ['Kaukura Airport', 'KKR', -15.6633, -146.885],
  ['Makemo Airport', 'MKP', -16.5839, -143.65801],
  ['Manihi Airport', 'XMH', -14.43536, -146.06843],
  ['Mataiva Airport', 'MVT', -14.87272, -148.714],
  ['Maupiti Airport', 'MAU', -16.4265, -152.244],
  ['Moorea Temae Airport', 'MOZ', -17.48979, -149.76178],
  ['Naiu Airport', 'NIU', -16.1193, -146.36877],
  ['Napuka Island Airport', 'NAU', -14.1774, -141.26611],
  ['Nuku Hiva Airport', 'NHV', -8.7956, -140.229],
  ['PAGO HELIPAD', 'NTHB', -16.51825, -151.73494],
  ['Puka Puka Airport', 'PKP', -14.80955, -138.81262],
  ['Raiatea Airport', 'RFP', -16.7229, -151.466],
  ['Raivavae Airport', 'RVV', -23.8852, -147.662],
  ['Rangiroa Airport', 'RGI', -14.9543, -147.661],
  ['Raroia Airport', 'RRR', -16.05048, -142.47657],
  ['Rimatara Airport', 'RMT', -22.63725, -152.8059],
  ['Rurutu Airport', 'RUR', -22.43359, -151.36073],
  ['Takapoto Airport', 'TKP', -14.7095, -145.246],
  ['Takaroa Airport', 'TKX', -14.4558, -145.02499],
  ['Tatakoto Airport', 'TKV', -17.35523, -138.44734],
  ['Tikehau Airport', 'TIH', -15.1196, -148.231],
  ['Totegegie Airport', 'GMR', -23.0799, -134.89],
  ['Tubuai Airport', 'TUB', -23.3654, -149.524],
  ['Ua Huka Airport', 'UAH', -8.93623, -139.55406],
  ['Ua Pou Airport', 'UAP', -9.34715, -140.07986],
  ['Miquelon Airport', 'MQC', 47.0955, -56.3803],
  ['Saint-Pierre Pointe-Blanche Airport', 'FSP', 46.76265, -56.17499],
  ['Roland Garros Airport', 'RUN', -20.89009, 55.51889],
  ['Saint-Pierre Pierrefonds Airport', 'ZSE', -21.31936, 55.42251],
  ['Hihifo Airport', 'WLS', -13.23944, -176.19865],
  ['Pointe Vele Airport', 'FUT', -14.31156, -178.06649],
  ['Dzaoudzi Pamandzi International Airport', 'DZA', -12.80932, 45.28182],
];

export const FRANCE_AIRPORT_COUNT = AIRPORTS.length;

function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 12_742 * Math.asin(Math.sqrt(h));
}

/** Nearest embedded airport, or null when none is within `maxDistanceKm`. */
export function nearestFranceAirport(
  lat: number,
  lon: number,
  maxDistanceKm = 250,
): FranceAirport | null {
  let best: FranceAirport | null = null;
  for (const [name, code, airportLat, airportLon] of AIRPORTS) {
    const distance = distanceKm(lat, lon, airportLat, airportLon);
    if (distance <= maxDistanceKm && (!best || distance < best.distanceKm)) {
      best = { name, code, lat: airportLat, lon: airportLon, distanceKm: distance };
    }
  }
  return best;
}

/** Initial bearing in degrees from one point to another (0 = north). */
export function bearingDegrees(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const dLon = (lon2 - lon1) * rad;
  const y = Math.sin(dLon) * Math.cos(lat2 * rad);
  const x =
    Math.cos(lat1 * rad) * Math.sin(lat2 * rad) -
    Math.sin(lat1 * rad) * Math.cos(lat2 * rad) * Math.cos(dLon);
  return (Math.atan2(y, x) / rad + 360) % 360;
}
