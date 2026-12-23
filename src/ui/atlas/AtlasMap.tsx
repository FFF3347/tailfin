import { coordinatePlace, formatLatLon, type GlobalLocationResult } from '@/navigation/global-geocoder';
import { isMetropolitanCoordinate, type LaunchLocation } from '@/navigation/france-launch';
import { FranceLaunchMap } from '../FranceLaunchMap';
import { WorldLaunchMap } from '../WorldLaunchMap';

function launchLocation(place: GlobalLocationResult): LaunchLocation {
  return {
    id: place.id,
    name: place.name,
    subtitle: place.subtitle ?? place.region,
    lat: place.lat,
    lon: place.lon,
    headingDeg: place.headingDeg,
    recommendedAltM: place.recommendedAltM,
  };
}

export function AtlasMap({
  place,
  onSelect,
}: {
  place: GlobalLocationResult;
  onSelect: (place: GlobalLocationResult) => void;
}) {
  const selected = launchLocation(place);
  const metropolitan = isMetropolitanCoordinate(place.lat, place.lon);

  return (
    <div className="tf-atlas-map-overlay">
      {metropolitan ? (
        <FranceLaunchMap
          selected={selected}
          onSelect={(location) =>
            onSelect(
              coordinatePlace({
                lat: location.lat,
                lon: location.lon,
                polarClamped: false,
                formatted: formatLatLon(location.lat, location.lon, 5),
              }),
            )
          }
        />
      ) : (
        <WorldLaunchMap selected={selected} />
      )}
    </div>
  );
}
