import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { distanceMeters, type GeoPoint, type LiveLocationDto } from '@dogui/shared';
import { useEffect, useRef, useState } from 'react';

// Iconos SVG (trazos de lucide «bike» y «house»): se ven igual en todos los celulares, a
// diferencia de los emojis.
const svg = (paths: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const BIKE = svg(
  '<circle cx="18.5" cy="17.5" r="3.5"/><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="15" cy="5" r="1"/><path d="M12 17.5V14l-3-3 4-3 2 3h2"/>',
);
const HOUSE = svg(
  '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
);
const icon = (glyph: string, label: string, bg: string) =>
  L.divIcon({
    className: '',
    html: `<div role="img" aria-label="${label}" style="display:flex;align-items:center;justify-content:center;width:40px;height:40px;border-radius:9999px;background:${bg};border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.35)">${glyph}</div>`,
    iconSize: [40, 40],
    iconAnchor: [20, 20],
  });
const DRIVER = icon(BIKE, 'Repartidor', '#ef6210');
const HOME = icon(HOUSE, 'Entrega', '#14213d');

const ago = (iso: string, now: number) => {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return `hace ${s} s`;
  return `hace ${Math.round(s / 60)} min`;
};
const km = (m: number) =>
  m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`;

/**
 * Mapa en vivo del pedido: dónde va el repartidor y el punto de entrega (si el cliente lo
 * compartió). Mapas de OpenStreetMap; se carga solo cuando hace falta.
 */
export default function LiveMap({
  driver,
  destination,
}: {
  driver: LiveLocationDto | null;
  destination: GeoPoint | null;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const driverMarker = useRef<L.Marker | null>(null);
  const homeMarker = useRef<L.Marker | null>(null);
  const touched = useRef(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 5_000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    if (!box.current || map.current) return;
    const m = L.map(box.current, { zoomControl: true, attributionControl: true });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© OpenStreetMap',
      // OpenStreetMap pide saber qué sitio usa sus mapas: se envía solo el dominio, nunca el
      // enlace privado del pedido.
      referrerPolicy: 'strict-origin',
    }).addTo(m);
    // Si la persona mueve el mapa, ya no lo recentramos solos.
    m.on('dragstart zoomstart', (e) => {
      if ((e as L.LeafletEvent & { originalEvent?: Event }).originalEvent) touched.current = true;
    });
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
      driverMarker.current = null;
      homeMarker.current = null;
    };
  }, []);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const points: L.LatLngExpression[] = [];
    if (driver) {
      const at: L.LatLngExpression = [driver.lat, driver.lng];
      if (driverMarker.current) driverMarker.current.setLatLng(at);
      else driverMarker.current = L.marker(at, { icon: DRIVER, zIndexOffset: 1000 }).addTo(m);
      points.push(at);
    } else if (driverMarker.current) {
      driverMarker.current.remove();
      driverMarker.current = null;
    }
    if (destination) {
      const at: L.LatLngExpression = [destination.lat, destination.lng];
      if (homeMarker.current) homeMarker.current.setLatLng(at);
      else homeMarker.current = L.marker(at, { icon: HOME }).addTo(m);
      points.push(at);
    }
    if (points.length === 0) return;
    if (!touched.current || !m.getZoom()) {
      if (points.length === 1) m.setView(points[0]!, 16);
      else m.fitBounds(L.latLngBounds(points), { padding: [48, 48], maxZoom: 17 });
    }
  }, [driver, destination]);

  const stale = driver ? now - new Date(driver.updatedAt).getTime() > 120_000 : false;
  const away = driver && destination ? distanceMeters(driver, destination) : null;

  return (
    <section className="overflow-hidden rounded-2xl bg-white ring-1 ring-black/5">
      <div ref={box} className="h-72 w-full bg-slate-100" role="img" aria-label="Mapa del pedido" />
      <p className="px-4 py-3 text-sm text-slate-600">
        {driver ? (
          <>
            {stale ? 'Última ubicación ' : 'Ubicación actualizada '}
            {ago(driver.updatedAt, now)}
            {away !== null && ` · a ${km(away)} de tu punto de entrega`}
            {stale && '. El repartidor puede estar sin señal.'}
          </>
        ) : (
          'Esperando la ubicación del repartidor…'
        )}
      </p>
    </section>
  );
}
