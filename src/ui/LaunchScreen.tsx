import { useState, type KeyboardEvent, type MouseEvent } from 'react';
import { parseCoordinates } from '@/navigation';
import { useUi } from '@/i18n/LanguageProvider';
import './launch-screen.css';

export interface LaunchLocation {
  readonly id: string;
  readonly name: string;
  readonly subtitle: string;
  readonly lat: number;
  readonly lon: number;
  readonly headingDeg: number;
  readonly recommendedAltM: number;
}

interface LaunchScreenProps {
  onLaunch: (location: LaunchLocation) => void;
}

interface NominatimPlace {
  place_id?: number;
  name?: string;
  display_name?: string;
  lat?: string;
  lon?: string;
  address?: { country?: string; state?: string; city?: string; town?: string; village?: string };
}

const STORAGE_KEY = 'tailfin.last-launch-location';
const MAP_POINTS = [
  [78, 70], [148, 48], [220, 55], [270, 77], [330, 91], [365, 142],
  [350, 190], [390, 240], [365, 292], [315, 345], [245, 363], [190, 342],
  [145, 355], [103, 318], [68, 282], [48, 225], [58, 170], [45, 122],
] as const;
const QUICK_PLACES: readonly LaunchLocation[] = [
  { id: 'pau', name: 'Pau', subtitle: 'Pyrénées-Atlantiques · Nouvelle-Aquitaine', lat: 43.2951, lon: -0.3708, headingDeg: 335, recommendedAltM: 6000 },
  { id: 'paris', name: 'Paris', subtitle: 'Île-de-France', lat: 48.8566, lon: 2.3522, headingDeg: 335, recommendedAltM: 6000 },
  { id: 'chamonix', name: 'Chamonix', subtitle: 'Haute-Savoie · Alpes', lat: 45.9237, lon: 6.8694, headingDeg: 335, recommendedAltM: 6000 },
  { id: 'nice', name: 'Nice', subtitle: 'Alpes-Maritimes · Côte d’Azur', lat: 43.7102, lon: 7.262, headingDeg: 335, recommendedAltM: 6000 },
];
const TERRITORIES: readonly LaunchLocation[] = [
  { id: 'corsica', name: 'Ajaccio', subtitle: 'Corse', lat: 41.9192, lon: 8.7386, headingDeg: 335, recommendedAltM: 6000 },
  { id: 'guadeloupe', name: 'Pointe-à-Pitre', subtitle: 'Guadeloupe · Antilles', lat: 16.241, lon: -61.533, headingDeg: 335, recommendedAltM: 6000 },
  { id: 'martinique', name: 'Fort-de-France', subtitle: 'Martinique · Antilles', lat: 14.616, lon: -61.058, headingDeg: 335, recommendedAltM: 6000 },
  { id: 'guyane', name: 'Cayenne', subtitle: 'Guyane française', lat: 4.9224, lon: -52.3135, headingDeg: 335, recommendedAltM: 6000 },
  { id: 'reunion', name: 'Saint-Denis', subtitle: 'La Réunion · Océan Indien', lat: -20.8823, lon: 55.4504, headingDeg: 335, recommendedAltM: 6000 },
  { id: 'mayotte', name: 'Mamoudzou', subtitle: 'Mayotte · Océan Indien', lat: -12.7806, lon: 45.2278, headingDeg: 335, recommendedAltM: 6000 },
  { id: 'wallis', name: 'Mata-Utu', subtitle: 'Wallis-et-Futuna · Pacifique', lat: -13.2825, lon: -176.1736, headingDeg: 335, recommendedAltM: 6000 },
  { id: 'saint-pierre', name: 'Saint-Pierre', subtitle: 'Saint-Pierre-et-Miquelon · Atlantique', lat: 46.7811, lon: -56.1764, headingDeg: 335, recommendedAltM: 6000 },
  { id: 'saint-martin', name: 'Marigot', subtitle: 'Saint-Martin · Antilles', lat: 18.0686, lon: -63.082, headingDeg: 335, recommendedAltM: 6000 },
  { id: 'saint-barthelemy', name: 'Gustavia', subtitle: 'Saint-Barthélemy · Antilles', lat: 17.8962, lon: -62.8498, headingDeg: 335, recommendedAltM: 6000 },
  { id: 'polynesie', name: 'Papeete', subtitle: 'Polynésie française · Pacifique', lat: -17.5516, lon: -149.5585, headingDeg: 335, recommendedAltM: 6000 },
  { id: 'nouvelle-caledonie', name: 'Nouméa', subtitle: 'Nouvelle-Calédonie · Pacifique', lat: -22.2558, lon: 166.4505, headingDeg: 335, recommendedAltM: 6000 },
];

function isFrenchCoordinate(lat: number, lon: number): boolean {
  const boxes = [
    [41.2, 51.3, -5.6, 10.1],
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
    [46.6, 47.4, -56.7, -55.9],
    [17.7, 18.2, -63.3, -62.6],
  ];
  const inBox = boxes.some(([south, north, west, east], index) => {
    if (index === 0) return false;
    return lat >= south! && lat <= north! && lon >= west! && lon <= east!;
  });
  const mainland = lat >= 41.2 && lat <= 51.3 && lon >= -5.6 && lon <= 10.1;
  const corsica = lat >= 41.2 && lat <= 43.1 && lon >= 8.4 && lon <= 9.7;
  if (mainland && !corsica) {
    const point = toMapPoint(lat, lon);
    return insidePolygon(point.x, point.y);
  }
  return corsica || inBox;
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

function readLastLocation(): LaunchLocation | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (
      typeof value === 'object' && value !== null &&
      'lat' in value && 'lon' in value && 'name' in value &&
      typeof value.lat === 'number' && typeof value.lon === 'number' &&
      typeof value.name === 'string' && isFrenchCoordinate(value.lat, value.lon)
    ) return value as LaunchLocation;
  } catch {
    // Storage may be disabled; location selection remains available for this session.
  }
  return null;
}

function toMapPoint(lat: number, lon: number) {
  return { x: ((lon + 5.6) / 15.7) * 460, y: ((51.3 - lat) / 10.1) * 420 };
}

export function LaunchScreen({ onLaunch }: LaunchScreenProps) {
  const { t } = useUi();
  const [selected, setSelected] = useState<LaunchLocation | null>(readLastLocation);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<LaunchLocation[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');

  async function searchPlaces() {
    const term = query.trim();
    if (!term) return;
    setError('');
    setResults([]);
    const coordinate = parseCoordinates(term);
    if (coordinate) {
      if (!isFrenchCoordinate(coordinate.lat, coordinate.lon)) {
        setError('Choisissez des coordonnées situées sur le territoire français.');
        return;
      }
      setResults([{
        id: 'gps-' + coordinate.lat.toFixed(5) + '-' + coordinate.lon.toFixed(5),
        name: coordinate.formatted,
        subtitle: 'Coordonnées GPS · France',
        lat: coordinate.lat,
        lon: coordinate.lon,
        headingDeg: 335,
        recommendedAltM: 6000,
      }]);
      return;
    }
    setSearching(true);
    try {
      const url = new URL('https://nominatim.openstreetmap.org/search');
      url.search = new URLSearchParams({
        format: 'jsonv2',
        addressdetails: '1',
        countrycodes: 'fr',
        limit: '8',
        q: term,
      }).toString();
      const response = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error('search');
      const payload: unknown = await response.json();
      const places = Array.isArray(payload) ? payload as NominatimPlace[] : [];
      const mapped = places.flatMap((place, index) => {
        const lat = Number(place.lat);
        const lon = Number(place.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lon) || !isFrenchCoordinate(lat, lon)) return [];
        const parts = (place.display_name ?? '').split(',').map((part) => part.trim()).filter(Boolean);
        const name = place.name?.trim() || parts[0] || 'Emplacement sélectionné';
        const subtitle = [place.address?.city || place.address?.town || place.address?.village || place.address?.state, place.address?.country || 'France'].filter(Boolean).join(' · ');
        return [{
          id: 'fr-' + String(place.place_id ?? index),
          name,
          subtitle: subtitle || parts.slice(1, 3).join(', '),
          lat,
          lon,
          headingDeg: 335,
          recommendedAltM: 6000,
        }];
      });
      setResults(mapped);
      if (!mapped.length) setError(t('atlas.none'));
    } catch {
      setError('Recherche indisponible. Vérifiez votre connexion puis réessayez.');
    } finally {
      setSearching(false);
    }
  }

  function chooseMapPoint(event: MouseEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * 460;
    const y = ((event.clientY - rect.top) / rect.height) * 420;
    if (!insidePolygon(x, y)) return;
    const lon = -5.6 + (x / 460) * 15.7;
    const lat = 51.3 - (y / 420) * 10.1;
    setSelected({
      id: 'map-' + lat.toFixed(4) + '-' + lon.toFixed(4),
      name: 'Point de départ personnalisé',
      subtitle: 'France métropolitaine · ' + lat.toFixed(4) + ', ' + lon.toFixed(4),
      lat,
      lon,
      headingDeg: 335,
      recommendedAltM: 6000,
    });
  }

  function mapKeyDown(event: KeyboardEvent<SVGSVGElement>) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      setSelected({
        id: 'map-centre-france',
        name: 'Centre de la France',
        subtitle: 'Point de départ approximatif',
        lat: 46.6,
        lon: 2.4,
        headingDeg: 335,
        recommendedAltM: 6000,
      });
    }
  }

  function confirm() {
    if (!selected) return;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(selected)); } catch { /* Optional persistence. */ }
    onLaunch(selected);
  }

  const marker = selected && selected.lat > 41.2 && selected.lat < 51.3 && selected.lon > -5.6 && selected.lon < 10.1
    ? toMapPoint(selected.lat, selected.lon)
    : null;

  return (
    <main className="tf-launch">
      <div className="tf-launch-shell">
        <header className="tf-launch-header">
          <img src={import.meta.env.BASE_URL + 'tailfin.svg'} alt="Tailfin" />
          <span>TAILFIN <i>FLIGHT SIMULATOR</i></span>
          <span className="tf-launch-region">FRANCE · OUTRE-MER</span>
        </header>
        <section className="tf-launch-intro">
          <p className="tf-launch-eyebrow">YOUR NEXT FLIGHT STARTS HERE</p>
          <h1>Choisissez votre point de départ.</h1>
          <p>De la pointe bretonne aux Alpes, de la Corse aux territoires ultramarins.</p>
        </section>
        <section className="tf-launch-grid">
          <div className="tf-launch-map-panel">
            <div className="tf-launch-panel-heading">
              <div><span>01 / CARTE</span><strong>France métropolitaine</strong></div>
              <small>Cliquer sur la carte pour choisir</small>
            </div>
            <svg className="tf-launch-map" viewBox="0 0 460 420" role="button" tabIndex={0} aria-label="Carte interactive de France métropolitaine. Cliquez pour choisir votre point de départ." onClick={chooseMapPoint} onKeyDown={mapKeyDown}>
              <defs>
                <linearGradient id="tf-france-fill" x1="0" x2="1" y1="0" y2="1">
                  <stop offset="0%" stopColor="#284f67" />
                  <stop offset="100%" stopColor="#122d43" />
                </linearGradient>
                <pattern id="tf-map-grid" width="32" height="32" patternUnits="userSpaceOnUse">
                  <path d="M 32 0 L 0 0 0 32" fill="none" stroke="#7193a5" strokeOpacity=".13" strokeWidth="1" />
                </pattern>
              </defs>
              <rect x="0" y="0" width="460" height="420" rx="18" fill="url(#tf-map-grid)" />
              <path d="M78 70 L148 48 L220 55 L270 77 L330 91 L365 142 L350 190 L390 240 L365 292 L315 345 L245 363 L190 342 L145 355 L103 318 L68 282 L48 225 L58 170 L45 122 Z" fill="url(#tf-france-fill)" stroke="#82b6c8" strokeWidth="2.5" />
              <path d="M78 70 L148 48 L220 55 L270 77 L330 91 L365 142 L350 190 L390 240 L365 292 L315 345 L245 363 L190 342 L145 355 L103 318 L68 282 L48 225 L58 170 L45 122 Z" fill="none" stroke="#d7e8eb" strokeOpacity=".22" strokeDasharray="4 7" />
              <path d="M405 333 l13 10 -3 23 -15 7 -8 -15 4 -18z" fill="#284f67" stroke="#82b6c8" strokeWidth="2" />
              <text x="225" y="204" textAnchor="middle" fill="#eaf4f5" fontSize="19" letterSpacing="4">FRANCE</text>
              <text x="225" y="229" textAnchor="middle" fill="#a9c5d0" fontSize="10" letterSpacing="2">MÉTROPOLITAINE</text>
              {marker && <g transform={`translate(${marker.x} ${marker.y})`} pointerEvents="none"><circle r="13" fill="#ffb76b" fillOpacity=".2" /><circle r="6" fill="#ffbd72" stroke="#fff4e7" strokeWidth="2" /><path d="M0 -9 V-22" stroke="#ffbd72" strokeWidth="2" /></g>}
            </svg>
            <div className="tf-launch-map-foot"><span>◉ Sélection libre</span><span>Corse et outre-mer ci-dessous</span></div>
            <div className="tf-launch-quick" aria-label="Destinations rapides">
              {QUICK_PLACES.map((place) => (
                <button key={place.id} type="button" className={selected?.id === place.id ? 'is-selected' : ''} onClick={() => setSelected(place)}>
                  {place.name}
                </button>
              ))}
            </div>
            <div className="tf-launch-territories">
              {TERRITORIES.map((place) => (
                <button key={place.id} type="button" className={selected?.id === place.id ? 'is-selected' : ''} onClick={() => setSelected(place)}>
                  <span>{place.subtitle.split(' · ')[0]}</span><small>{place.name}</small>
                </button>
              ))}
            </div>
          </div>
          <aside className="tf-launch-side">
            <div className="tf-launch-search">
              <div className="tf-launch-panel-heading"><div><span>02 / RECHERCHE</span><strong>Un lieu précis ?</strong></div></div>
              <form onSubmit={(event) => { event.preventDefault(); void searchPlaces(); }}>
                <label htmlFor="tf-launch-search">Ville, village, site ou coordonnées GPS</label>
                <div className="tf-launch-search-row">
                  <input id="tf-launch-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Ex. Pau, Mont Blanc, 43.29, -0.37" />
                  <button type="submit" disabled={searching || !query.trim()} aria-label={t('atlas.submit')}>{searching ? '…' : '⌕'}</button>
                </div>
              </form>
              {error && <p className="tf-launch-error" role="status">{error}</p>}
              {results.length > 0 && <div className="tf-launch-results" aria-label="Résultats de recherche">{results.map((place) => (
                <button type="button" key={place.id} className={selected?.id === place.id ? 'is-selected' : ''} onClick={() => setSelected(place)}>
                  <span><strong>{place.name}</strong><small>{place.subtitle}</small></span><b>↗</b>
                </button>
              ))}</div>}
            </div>
            <div className="tf-launch-selected">
              <span>03 / POINT DE DÉPART</span>
              {selected ? <><strong>{selected.name}</strong><p>{selected.subtitle}</p><small>{selected.lat.toFixed(5)}° · {selected.lon.toFixed(5)}°</small></> : <p>Sélectionnez un point sur la carte ou recherchez une destination.</p>}
              <button type="button" className="tf-launch-start" disabled={!selected} onClick={confirm}>{t('atlas.fly')} <span>→</span></button>
            </div>
          </aside>
        </section>
        <footer className="tf-launch-footer"><span>TAILFIN · WORLD FLIGHT SIMULATOR</span><span>Recherche géographique © OpenStreetMap contributors</span></footer>
      </div>
    </main>
  );
}
