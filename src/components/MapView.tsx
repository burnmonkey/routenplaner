import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { DonationOrder, Hub, TourPlan } from '../types';

interface MapViewProps {
  hubs: Hub[];
  orders: DonationOrder[];
  plan: TourPlan | null;
}

export function MapView({ hubs, orders, plan }: MapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current).setView([52.5, 13.42], 12);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap-Mitwirkende',
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const bounds: L.LatLngExpression[] = [];

    // Draw Hubs
    hubs.forEach((hub) => {
      const color =
        hub.type === 'warehouse'
          ? '#1d4ed8'
          : hub.type === 'shop'
          ? '#7c3aed'
          : '#b45309';

      const icon = L.divIcon({
        className: 'custom-map-pin',
        html: `<div style="background:${color};color:#fff;padding:4px 8px;border-radius:999px;font-size:11px;font-weight:700;white-space:nowrap;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.3);">${hub.name.split(' ')[0]}</div>`,
        iconSize: [80, 24],
        iconAnchor: [40, 12],
      });

      L.marker([hub.lat, hub.lng], { icon })
        .bindPopup(`<strong>${hub.name}</strong><br/>${hub.address}`)
        .addTo(group);
      bounds.push([hub.lat, hub.lng]);
    });

    // Draw Pool Orders (not yet in active route)
    const usedIds = new Set(plan?.usedOrderIds ?? []);
    orders
      .filter((o) => o.status === 'pool' && !usedIds.has(o.id))
      .forEach((order) => {
        const icon = L.divIcon({
          className: 'custom-map-pin',
          html: `<div style="background:#64748b;color:#fff;width:22px;height:22px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,0.25);">${order.boxes}</div>`,
          iconSize: [22, 22],
          iconAnchor: [11, 11],
        });

        L.marker([order.lat, order.lng], { icon })
          .bindPopup(
            `<strong>${order.title}</strong> (${order.boxes} Kartons)<br/>${order.address}`
          )
          .addTo(group);
        bounds.push([order.lat, order.lng]);
      });

    // Draw Planned Route
    if (plan && plan.stops.length > 0) {
      if (plan.geometry.length > 1) {
        L.polyline(plan.geometry, {
          color: '#2563eb',
          weight: 4,
          opacity: 0.85,
        }).addTo(group);
      }

      plan.stops.forEach((stop, idx) => {
        const isHub = Boolean(stop.hubId);
        const bg = isHub ? '#0f172a' : '#16a34a';
        const icon = L.divIcon({
          className: 'custom-map-pin',
          html: `<div style="background:${bg};color:#fff;width:26px;height:26px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.35);">${idx + 1}</div>`,
          iconSize: [26, 26],
          iconAnchor: [13, 13],
        });

        L.marker([stop.lat, stop.lng], { icon })
          .bindPopup(
            `<strong>${idx + 1}. ${stop.label}</strong><br/>${stop.action}<br/>Zeitfenster: ${stop.windowText}<br/>Ladung danach: ${stop.loadAfter} Kartons`
          )
          .addTo(group);
        bounds.push([stop.lat, stop.lng]);
      });
    }

    if (bounds.length > 0) {
      map.fitBounds(L.latLngBounds(bounds), { padding: [40, 40] });
    }
  }, [hubs, orders, plan]);

  return (
    <div
      ref={containerRef}
      style={{ width: '100%', height: '100%', minHeight: '460px', borderRadius: '12px' }}
    />
  );
}
