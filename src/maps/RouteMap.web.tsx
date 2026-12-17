// Route map in the web admin (Google Maps JavaScript API). Same props as the
// phone version (RouteMap.tsx).
import { useEffect, useRef, useState } from 'react';

import { Banner } from '@/ui/components';
import { colors } from '@/ui/theme';

import { type LatLng, mapsConfigured } from './provider';

export type MapStop = { seq: number; title: string } & LatLng;
export type RouteMapProps = {
  stops: MapStop[];
  path?: LatLng[] | null;
  pin?: LatLng | null;
  onPick?: (p: LatLng) => void;
  height?: number;
};

// Minimal typing of the parts of google.maps used here.
type GLatLng = { lat(): number; lng(): number };
type GObject = { setMap(m: unknown): void };
type GMap = { fitBounds(b: unknown): void; setCenter(c: unknown): void; setZoom(z: number): void; addListener(e: string, f: (ev: { latLng?: GLatLng }) => void): { remove(): void } };
type GMaps = {
  Map: new (el: HTMLElement, o: object) => GMap;
  Marker: new (o: object) => GObject;
  Polyline: new (o: object) => GObject;
  LatLngBounds: new () => { extend(p: object): void };
};
declare global {
  interface Window { google?: { maps: GMaps }; __gmapsLoading?: Promise<void> }
}

const DELHI = { lat: 28.6139, lng: 77.209 };

function loadGoogleMaps(): Promise<void> {
  if (window.google?.maps) return Promise.resolve();
  if (!window.__gmapsLoading) {
    window.__gmapsLoading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY ?? '')}&v=weekly`;
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => { window.__gmapsLoading = undefined; reject(new Error('Could not load Google Maps (offline?)')); };
      document.head.appendChild(s);
    });
  }
  return window.__gmapsLoading;
}

export function RouteMap({ stops, path, pin, onPick, height = 320 }: RouteMapProps) {
  const el = useRef<HTMLDivElement | null>(null);
  const map = useRef<GMap | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const pickRef = useRef(onPick);
  useEffect(() => { pickRef.current = onPick; }, [onPick]);

  useEffect(() => {
    if (!mapsConfigured()) return;
    let active = true;
    loadGoogleMaps().then(() => {
      if (!active || !el.current || !window.google) return;
      map.current = new window.google.maps.Map(el.current, { center: DELHI, zoom: 11, streetViewControl: false });
      map.current.addListener('click', (ev) => {
        if (ev.latLng && pickRef.current) pickRef.current({ latitude: ev.latLng.lat(), longitude: ev.latLng.lng() });
      });
      setReady(true);
    }, (e: Error) => active && setFailed(e.message));
    return () => { active = false; };
  }, []);

  // Draw markers and the line whenever the stops change.
  useEffect(() => {
    const g = window.google?.maps;
    if (!ready || !g || !map.current) return;
    const drawn: GObject[] = [];
    const bounds = new g.LatLngBounds();
    for (const s of stops) {
      const position = { lat: s.latitude, lng: s.longitude };
      drawn.push(new g.Marker({ map: map.current, position, title: `${s.seq}. ${s.title}`,
        label: { text: String(s.seq), color: '#FFFFFF', fontWeight: 'bold' } }));
      bounds.extend(position);
    }
    if (pin) {
      drawn.push(new g.Marker({ map: map.current, position: { lat: pin.latitude, lng: pin.longitude }, title: 'Selected position' }));
      bounds.extend({ lat: pin.latitude, lng: pin.longitude });
    }
    const line = path && path.length > 1 ? path : stops.length > 1 ? stops : null;
    if (line) {
      drawn.push(new g.Polyline({ map: map.current, path: line.map((p) => ({ lat: p.latitude, lng: p.longitude })),
        strokeColor: colors.primary, strokeWeight: path ? 5 : 3, strokeOpacity: path ? 0.9 : 0.6 }));
    }
    const count = stops.length + (pin ? 1 : 0);
    if (count > 1) map.current.fitBounds(bounds);
    else if (count === 1) {
      const p = pin ?? stops[0];
      map.current.setCenter({ lat: p.latitude, lng: p.longitude });
      map.current.setZoom(14);
    }
    return () => drawn.forEach((d) => d.setMap(null));
  }, [ready, stops, path, pin]);

  if (!mapsConfigured()) {
    return <Banner tone="warn">Maps not configured: add a Google Maps key to show the map. Stops still work without it.</Banner>;
  }
  if (failed) return <Banner tone="warn">{failed}</Banner>;
  return <div ref={el} style={{ height, width: '100%', borderRadius: 8, border: `1px solid ${colors.border}` }} />;
}
