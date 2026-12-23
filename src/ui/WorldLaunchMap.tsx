import { WORLD_LAND_PATH } from './map-geometry';
import type { LaunchLocation } from '@/navigation/france-launch';
import './launch-screen.css';

interface WorldLaunchMapProps {
  selected: LaunchLocation;
}

export function WorldLaunchMap({ selected }: WorldLaunchMapProps) {
  const x = ((selected.lon + 180) / 360) * 720;
  const y = ((90 - selected.lat) / 180) * 360;
  const labelX = x > 560 ? x - 12 : x + 12;
  const labelY = y < 34 ? y + 26 : y - 14;
  const anchor = x > 560 ? 'end' : 'start';

  return (
    <div
      className="tf-launch-world-map-wrap"
      role="img"
      aria-label={`Carte du monde, repère sur ${selected.name} à ${selected.lat.toFixed(3)}, ${selected.lon.toFixed(3)}.`}
    >
      <svg className="tf-launch-world-map" viewBox="0 0 720 360" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id="tf-world-ocean" x1="0" x2="1" y1="0" y2="1">
            <stop offset="0%" stopColor="#173b52" />
            <stop offset="100%" stopColor="#081b2b" />
          </linearGradient>
          <linearGradient id="tf-world-land" x1="0" x2="1" y1="0" y2="1">
            <stop offset="0%" stopColor="#527b82" />
            <stop offset="100%" stopColor="#294f60" />
          </linearGradient>
          <pattern id="tf-world-graticule" width="60" height="45" patternUnits="userSpaceOnUse">
            <path d="M60 0H0V45" fill="none" stroke="#9db9c2" strokeOpacity=".12" strokeWidth=".7" />
          </pattern>
          <clipPath id="tf-world-clip"><rect width="720" height="360" rx="14" /></clipPath>
        </defs>
        <g clipPath="url(#tf-world-clip)">
          <rect width="720" height="360" fill="url(#tf-world-ocean)" />
          <rect width="720" height="360" fill="url(#tf-world-graticule)" />
          <path d={WORLD_LAND_PATH} fill="url(#tf-world-land)" fillRule="evenodd" stroke="#a4c1c6" strokeOpacity=".52" strokeWidth=".65" vectorEffect="non-scaling-stroke" />
          <path d="M0 180H720 M360 0V360" fill="none" stroke="#b6d0d5" strokeOpacity=".2" strokeDasharray="3 5" />
          <g transform={`translate(${x} ${y})`} pointerEvents="none">
            <circle r="19" fill="#ffb76b" fillOpacity=".14" />
            <circle r="11" fill="none" stroke="#ffbd72" strokeOpacity=".7" strokeWidth="1.5" />
            <circle r="5.5" fill="#ffbd72" stroke="#fff4e7" strokeWidth="2" />
            <circle r="2" fill="#fff" />
          </g>
          <path d={`M${x} ${y} L${labelX} ${labelY}`} stroke="#ffd09c" strokeWidth="1.2" strokeOpacity=".9" fill="none" />
          <text x={labelX} y={labelY - 5} textAnchor={anchor} fill="#fff0dd" fontSize="12" fontWeight="700" paintOrder="stroke" stroke="#102535" strokeWidth="3">{selected.name}</text>
          <text x={labelX} y={labelY + 9} textAnchor={anchor} fill="#b7d0d7" fontSize="8.5" letterSpacing=".6" paintOrder="stroke" stroke="#102535" strokeWidth="2">{selected.lat.toFixed(3)}°, {selected.lon.toFixed(3)}°</text>
        </g>
      </svg>
    </div>
  );
}
