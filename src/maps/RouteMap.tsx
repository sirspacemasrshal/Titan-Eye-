// Route map on the phone (Google Maps via expo-maps). Numbered stop markers,
// the driving route (or straight lines when it has not been calculated), and
// an optional "tap to drop a pin" mode. Web version: RouteMap.web.tsx.
import { useImage } from 'expo-image';
import { GoogleMaps } from 'expo-maps';
import { Platform, View } from 'react-native';

import { Banner, Body } from '@/ui/components';
import { colors } from '@/ui/theme';

import { type LatLng, mapsConfigured } from './provider';

export type MapStop = { seq: number; title: string } & LatLng;
export type RouteMapProps = {
  stops: MapStop[];
  path?: LatLng[] | null; // calculated route; straight lines if absent
  pin?: LatLng | null;
  onPick?: (p: LatLng) => void; // tap to drop a pin
  height?: number;
};

const DELHI: LatLng = { latitude: 28.6139, longitude: 77.209 };

function useStopIcons() {
  // Fixed number of hooks: markers 1–12 have numbered icons, later ones the default pin.
  return [
    useImage(require('../../assets/markers/stop-1.png')), useImage(require('../../assets/markers/stop-2.png')),
    useImage(require('../../assets/markers/stop-3.png')), useImage(require('../../assets/markers/stop-4.png')),
    useImage(require('../../assets/markers/stop-5.png')), useImage(require('../../assets/markers/stop-6.png')),
    useImage(require('../../assets/markers/stop-7.png')), useImage(require('../../assets/markers/stop-8.png')),
    useImage(require('../../assets/markers/stop-9.png')), useImage(require('../../assets/markers/stop-10.png')),
    useImage(require('../../assets/markers/stop-11.png')), useImage(require('../../assets/markers/stop-12.png')),
  ];
}

export function RouteMap({ stops, path, pin, onPick, height = 260 }: RouteMapProps) {
  const icons = useStopIcons();
  if (!mapsConfigured()) {
    return <Banner tone="warn">Maps not configured: add a Google Maps key to show the map. Stops still work without it.</Banner>;
  }
  if (Platform.OS !== 'android') return <Body muted>The map is shown on Android and on the web.</Body>;

  const centre = pin ?? stops[0] ?? DELHI;
  const line = path && path.length > 1 ? path : stops.length > 1 ? stops : null;
  return (
    <View style={{ height, borderRadius: 8, overflow: 'hidden', borderWidth: 1, borderColor: colors.border }}>
      <GoogleMaps.View
        style={{ flex: 1 }}
        cameraPosition={{ coordinates: centre, zoom: stops.length > 1 && !pin ? 10 : 13 }}
        markers={[
          ...stops.map((s) => ({
            id: `stop-${s.seq}`,
            coordinates: { latitude: s.latitude, longitude: s.longitude },
            title: `${s.seq}. ${s.title}`,
            icon: icons[s.seq - 1] ?? undefined,
            anchor: { x: 0.5, y: 0.5 },
            showCallout: true,
          })),
          ...(pin ? [{ id: 'pin', coordinates: pin, title: 'Selected position', draggable: false }] : []),
        ]}
        polylines={line ? [{ id: 'route', coordinates: line, color: colors.primary, width: path ? 8 : 4 }] : []}
        onMapClick={onPick ? (e) => {
          const c = e.coordinates;
          if (c.latitude != null && c.longitude != null) onPick({ latitude: c.latitude, longitude: c.longitude });
        } : undefined}
        uiSettings={{ zoomControlsEnabled: true, myLocationButtonEnabled: false }}
      />
    </View>
  );
}
