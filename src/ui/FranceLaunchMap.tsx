import { Button } from '@ui-sdk/react/button';
import { useUi } from '@/i18n/LanguageProvider';
import type { MouseEvent } from 'react';
import {
  isMapPointInside,
  mapPointForCoordinates,
  type LaunchLocation,
} from '@/navigation/france-launch';
import './launch-screen.css';

interface FranceLaunchMapProps {
  selected: LaunchLocation | null;
  onSelect: (location: LaunchLocation) => void;
}

const MAP_PATH =
  'M111 333 L117 316 L129 304 L129 270 L123 241 L120 212 L105 187 L82 166 L47 150 L21 137 L12 121 L26 104 L64 104 L94 112 L114 96 L117 67 L135 54 L193 17 L234 4 L252 4 L305 12 L334 29 L384 87 L396 108 L398 121 L390 158 L366 204 L340 212 L369 220 L375 229 L390 229 L381 254 L375 291 L393 312 L381 324 L346 341 L319 345 L296 345 L258 370 L223 370 L211 362 L179 353 L155 345 L135 337 Z';

export function FranceLaunchMap({ selected, onSelect }: FranceLaunchMapProps) {
  const { t: translate } = useUi();
  const t = translate as unknown as (key: string, options?: { defaultValue: string }) => string;
  function chooseMapPoint(event: MouseEvent<HTMLElement>) {
    const svg = event.currentTarget.querySelector('svg');
    const rect = svg?.getBoundingClientRect();
    if (!rect) return;
    if (event.detail === 0) {
      onSelect({
        id: 'map-centre-france',
        name: 'Centre de la France',
        subtitle: 'Point de départ approximatif',
        lat: 46.6,
        lon: 2.4,
        headingDeg: 335,
        recommendedAltM: 6000,
      });
      return;
    }
    const x = ((event.clientX - rect.left) / rect.width) * 460;
    const y = ((event.clientY - rect.top) / rect.height) * 420;
    if (!isMapPointInside(x, y)) return;
    const lon = -5.6 + (x / 460) * 15.7;
    const lat = 51.3 - (y / 420) * 10.1;
    onSelect({
      id: 'map-' + lat.toFixed(4) + '-' + lon.toFixed(4),
      name: 'Point de départ personnalisé',
      subtitle: 'France métropolitaine · ' + lat.toFixed(4) + ', ' + lon.toFixed(4),
      lat,
      lon,
      headingDeg: 335,
      recommendedAltM: 6000,
    });
  }

  const selectedPoint = selected ? mapPointForCoordinates(selected.lat, selected.lon) : null;
  const marker =
    selectedPoint && isMapPointInside(selectedPoint.x, selectedPoint.y) ? selectedPoint : null;

  return (
    <Button
      className="tf-launch-map-button"
      aria-label={t('launch.mapAccessibleLabel', {
        defaultValue:
          'Carte interactive de France métropolitaine. Cliquez pour choisir votre point de départ.',
      })}
      onClick={chooseMapPoint}
    >
      <svg className="tf-launch-map" viewBox="0 0 460 420" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id="tf-france-fill" x1="0" x2="1" y1="0" y2="1">
            <stop offset="0%" stopColor="#284f67" />
            <stop offset="100%" stopColor="#122d43" />
          </linearGradient>
          <pattern id="tf-map-grid" width="32" height="32" patternUnits="userSpaceOnUse">
            <path
              d="M 32 0 L 0 0 0 32"
              fill="none"
              stroke="#7193a5"
              strokeOpacity=".13"
              strokeWidth="1"
            />
          </pattern>
        </defs>
        <rect x="0" y="0" width="460" height="420" rx="18" fill="url(#tf-map-grid)" />
        <path d={MAP_PATH} fill="url(#tf-france-fill)" stroke="#82b6c8" strokeWidth="2.5" />
        <path d={MAP_PATH} fill="none" stroke="#d7e8eb" strokeOpacity=".22" strokeDasharray="4 7" />
        <path
          d="M405 333 l13 10 -3 23 -15 7 -8 -15 4 -18z"
          fill="#284f67"
          stroke="#82b6c8"
          strokeWidth="2"
        />
        <text x="225" y="204" textAnchor="middle" fill="#eaf4f5" fontSize="19" letterSpacing="4">
          {t('launch.franceLabel', { defaultValue: 'FRANCE' })}
        </text>
        <text x="225" y="229" textAnchor="middle" fill="#a9c5d0" fontSize="10" letterSpacing="2">
          {t('launch.metropolitanLabel', { defaultValue: 'MÉTROPOLITAINE' })}
        </text>
        {marker && (
          <g transform={`translate(${marker.x} ${marker.y})`} pointerEvents="none">
            <circle r="13" fill="#ffb76b" fillOpacity=".2" />
            <circle r="6" fill="#ffbd72" stroke="#fff4e7" strokeWidth="2" />
            <path d="M0 -9 V-22" stroke="#ffbd72" strokeWidth="2" />
          </g>
        )}
      </svg>
    </Button>
  );
}
