export interface GeoResult {
  lat: number;
  lng: number;
  displayName: string;
}

export async function geocodeAddress(query: string): Promise<GeoResult[]> {
  const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(
    query
  )}&limit=5&countrycodes=de,at,ch`;
  const res = await fetch(url, {
    headers: {
      'Accept-Language': 'de',
    },
  });
  if (!res.ok) {
    throw new Error('Adresssuche fehlgeschlagen');
  }
  const data = (await res.json()) as Array<{
    lat: string;
    lon: string;
    display_name: string;
  }>;
  return data.map((item) => ({
    lat: parseFloat(item.lat),
    lng: parseFloat(item.lon),
    displayName: item.display_name,
  }));
}

export function haversineKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export interface RouteLegSummary {
  distanceKm: number;
  durationMinutes: number;
}

export interface RouteResult {
  totalDistanceKm: number;
  totalDurationMinutes: number;
  legs: RouteLegSummary[];
  geometry: [number, number][]; // [lat, lng][]
  isFallback: boolean;
}

export async function fetchOsrmRoute(
  points: { lat: number; lng: number }[]
): Promise<RouteResult> {
  if (points.length < 2) {
    return {
      totalDistanceKm: 0,
      totalDurationMinutes: 0,
      legs: [],
      geometry: points.map((p) => [p.lat, p.lng]),
      isFallback: false,
    };
  }

  const coords = points.map((p) => `${p.lng},${p.lat}`).join(';');
  const url = `https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson`;

  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error('OSRM error');
    const data = await res.json();
    if (data.code !== 'Ok' || !data.routes?.length) {
      throw new Error('No route found');
    }
    const route = data.routes[0];
    const geometry: [number, number][] = route.geometry.coordinates.map(
      ([lng, lat]: [number, number]) => [lat, lng]
    );
    const legs: RouteLegSummary[] = (route.legs || []).map(
      (leg: { distance: number; duration: number }) => ({
        distanceKm: leg.distance / 1000,
        durationMinutes: leg.duration / 60,
      })
    );
    return {
      totalDistanceKm: route.distance / 1000,
      totalDurationMinutes: route.duration / 60,
      legs,
      geometry,
      isFallback: false,
    };
  } catch {
    // Fallback: Haversine * 1.35 road factor at 32 km/h city average
    const legs: RouteLegSummary[] = [];
    let totalDistanceKm = 0;
    let totalDurationMinutes = 0;
    for (let i = 0; i < points.length - 1; i++) {
      const dist = haversineKm(points[i], points[i + 1]) * 1.35;
      const dur = (dist / 32) * 60;
      legs.push({ distanceKm: dist, durationMinutes: dur });
      totalDistanceKm += dist;
      totalDurationMinutes += dur;
    }
    return {
      totalDistanceKm,
      totalDurationMinutes,
      legs,
      geometry: points.map((p) => [p.lat, p.lng]),
      isFallback: true,
    };
  }
}
