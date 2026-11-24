import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { distanceMeters, type GeoPoint, type LiveLocationDto } from '@dogui/shared';
import { useEffect, useRef, useState } from 'react';

const icon = (emoji: string, label: string, bg: string) =>
  L.divIcon({
    className: '',
    html: `<div aria-label="${label}" style="display:flex;align-items:center;justify-content:center;width:40px;height:40px;border-radius:9999px;background:${bg};border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.35);font-size:22px">${emoji}</div>`,
    iconSize: [40, 40],
    iconAnchor: [20, 20],
  });
const DRIVER = icon('🛵', 'Repartidor', '#ef6210');
const HOME = icon('🏠', 'Entrega', '#14213d');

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
