import { useMemo, useState } from 'react';
import { START_ALTITUDE_M, type LaunchLocation } from '@/navigation/france-launch';
import { bearingDegrees, nearestFranceAirport } from '@/navigation/france-airports';
import { FLEET, type AircraftId } from '@/config/fleet.catalog';
import type { WeatherPreset } from '@/contracts';
import type { QualityMode } from '@/engine/core/flight-quality';
import { isAppleMobileDevice } from '@engine/three/device-capabilities';
import { preferences } from '@/platform/storage/preferences';

/** Everything chosen in the Départ section of the unified menu. */
export interface LaunchSelection {
  readonly location: LaunchLocation;
  readonly aircraft: AircraftId;
  readonly weather: WeatherPreset;
  readonly quality: QualityMode;
}

export const AIRCRAFT_ORDER: AircraftId[] = [
  'mirage-2000',
  ...(Object.keys(FLEET) as AircraftId[]).filter((id) => id !== 'mirage-2000'),
];

export const WEATHER_OPTIONS: ReadonlyArray<readonly [WeatherPreset, string]> = [
  ['sky-clear', 'Ciel dégagé'],
  ['golden-cumulus', 'Cumulus dorés'],
  ['clear-alpine', 'Alpin dégagé'],
  ['overcast-rain', 'Couvert et pluie'],
  ['thunderstorm', 'Orage'],
  ['imc-storm', 'Tempête IMC'],
];

export const QUALITY_OPTIONS: ReadonlyArray<readonly [QualityMode, string]> = [
  ['auto', 'Automatique'],
  ['performance', 'Performance (portable)'],
  ['balanced', 'Équilibrée'],
  ['high', 'Haute (PC)'],
  ['ultra', 'Ultra (PC)'],
];

/** Top-view Mirage 2000 silhouette, same proportions as the 3D model. */
export function MirageSilhouette() {
  return (
    <svg viewBox="0 0 100 150" role="img" aria-label="Silhouette du Mirage 2000 vue de dessus">
      <path
        d="M50 4 L54 34 L57 52 L94 104 L94 116 L58 108 L57 132 L62 142 L55 140 L52 146 L48 146 L45 140 L38 142 L43 132 L42 108 L6 116 L6 104 L43 52 L46 34 Z"
        fill="#9fb8c8"
        stroke="#e9ae72"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <ellipse cx="50" cy="46" rx="4.5" ry="13" fill="#1d3348" />
      <path d="M50 4 L50 30" stroke="#e9ae72" strokeWidth="1.6" />
    </svg>
  );
}

export interface DepartureState {
  readonly selected: LaunchLocation | null;
  readonly setSelected: (place: LaunchLocation) => void;
  readonly aircraft: AircraftId;
  readonly setAircraft: (id: AircraftId) => void;
  readonly weather: WeatherPreset;
  readonly setWeather: (weather: WeatherPreset) => void;
  readonly quality: QualityMode;
  readonly setQuality: (quality: QualityMode) => void;
  readonly departure: 'airport' | 'city';
  readonly setDeparture: (departure: 'airport' | 'city') => void;
  readonly airport: ReturnType<typeof nearestFranceAirport>;
  readonly canConfirm: boolean;
  /** Resolved selection (airport or city), or null when nothing is chosen. */
  readonly selection: () => LaunchSelection | null;
}

/**
 * Departure state shared by the preflight menu and the in-flight menu:
 * the Départ section is literally the same component in both contexts.
 */
export function useDepartureState(initial?: {
  readonly aircraft?: AircraftId;
  readonly weather?: WeatherPreset;
  readonly quality?: QualityMode;
}): DepartureState {
  const [selected, setSelected] = useState<LaunchLocation | null>(() =>
    preferences.launchLocation.read(),
  );
  const [aircraft, setAircraft] = useState<AircraftId>(initial?.aircraft ?? 'mirage-2000');
  const [weather, setWeather] = useState<WeatherPreset>(initial?.weather ?? 'golden-cumulus');
  const [quality, setQuality] = useState<QualityMode>(
    () => initial?.quality ?? (isAppleMobileDevice() ? 'performance' : preferences.quality.read()),
  );
  const [departure, setDeparture] = useState<'airport' | 'city'>('airport');
  const airport = useMemo(
    () => (selected ? nearestFranceAirport(selected.lat, selected.lon) : null),
    [selected],
  );
  return {
    selected,
    setSelected,
    aircraft,
    setAircraft,
    weather,
    setWeather,
    quality,
    setQuality,
    departure,
    setDeparture,
    airport,
    canConfirm: selected !== null,
    selection: () => {
      if (!selected) return null;
      preferences.launchLocation.write(selected);
      preferences.quality.write(quality);
      const location: LaunchLocation =
        departure === 'airport' && airport
          ? {
              id: 'airport-' + airport.code.toLowerCase(),
              name: airport.name,
              subtitle: 'Départ au-dessus de l’aéroport · ' + selected.name,
              lat: airport.lat,
              lon: airport.lon,
              headingDeg: Math.round(
                bearingDegrees(airport.lat, airport.lon, selected.lat, selected.lon),
              ),
              recommendedAltM: START_ALTITUDE_M,
            }
          : { ...selected, recommendedAltM: START_ALTITUDE_M };
      return { location, aircraft, weather, quality };
    },
  };
}
