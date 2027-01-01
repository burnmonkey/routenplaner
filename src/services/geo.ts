export interface GeoResult {
  lat: number;
  lng: number;
  displayName: string;
}

const API_KEY_STORAGE = 'google_maps_api_key';

export function getGoogleApiKey(): string {
  const local = localStorage.getItem(API_KEY_STORAGE)?.trim();
  if (local) return local;
  return (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() || '';
}

export function setGoogleApiKey(key: string): void {
  const trimmed = key.trim();
  if (trimmed) {
    localStorage.setItem(API_KEY_STORAGE, trimmed);
  } else {
    localStorage.removeItem(API_KEY_STORAGE);
  }
}

export async function geocodeAddress(query: string): Promise<GeoResult[]> {
  const apiKey = getGoogleApiKey();
  if (apiKey) {
    const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(
      query
    )}&key=${encodeURIComponent(apiKey)}&language=de&region=de`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('Google Geocoding fehlgeschlagen');
    const data = (await res.json()) as {
      status: string;
      results: Array<{
        formatted_address: string;
        geometry: { location: { lat: number; lng: number } };
      }>;
    };
    if (data.status === 'OK' && data.results?.length) {
      return data.results.slice(0, 5).map((r) => ({
        lat: r.geometry.location.lat,
        lng: r.geometry.location.lng,
        displayName: r.formatted_address,
      }));
    }
  }

  // Fallback: OpenStreetMap Nominatim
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

function parseGoogleDurationSeconds(duration?: string): number {
  if (!duration) return 0;
  return parseFloat(duration.replace('s', '')) || 0;
}

async function fetchGoogleRoute(
  points: { lat: number; lng: number }[],
  apiKey: string,
  departureTimeIso?: string
): Promise<RouteResult> {
  const origin = points[0];
  const destination = points[points.length - 1];
  const intermediates = points.slice(1, -1).map((p) => ({
    location: { latLng: { latitude: p.lat, longitude: p.lng } },
  }));

  const body: Record<string, unknown> = {
    origin: { location: { latLng: { latitude: origin.lat, longitude: origin.lng } } },
    destination: {
      location: { latLng: { latitude: destination.lat, longitude: destination.lng } },
    },
    intermediates,
    travelMode: 'DRIVE',
    routingPreference: 'TRAFFIC_AWARE',
    polylineEncoding: 'GEO_JSON_LINESTRING',
    languageCode: 'de-DE',
    units: 'METRIC',
  };

  if (departureTimeIso && new Date(departureTimeIso).getTime() > Date.now() + 60000) {
    body.departureTime = departureTimeIso;
  }

  const res = await fetch(
    'https://routes.googleapis.com/directions/v2:computeRoutes',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask':
          'routes.distanceMeters,routes.duration,routes.legs.distanceMeters,routes.legs.duration,routes.polyline.geoJsonLinestring',
      },
      body: JSON.stringify(body),
    }
  );

  if (!res.ok) throw new Error('Google Routes API error');
  const data = (await res.json()) as {
    routes?: Array<{
      distanceMeters?: number;
      duration?: string;
      legs?: Array<{ distanceMeters?: number; duration?: string }>;
      polyline?: { geoJsonLinestring?: { coordinates?: [number, number][] } };
    }>;
  };

  const route = data.routes?.[0];
  if (!route) throw new Error('No Google route found');

  const coords = route.polyline?.geoJsonLinestring?.coordinates ?? [];
  const geometry: [number, number][] = coords.map(([lng, lat]) => [lat, lng]);
  const legs: RouteLegSummary[] = (route.legs ?? []).map((leg) => ({
    distanceKm: (leg.distanceMeters ?? 0) / 1000,
    durationMinutes: parseGoogleDurationSeconds(leg.duration) / 60,
  }));

  return {
    totalDistanceKm: (route.distanceMeters ?? 0) / 1000,
    totalDurationMinutes: parseGoogleDurationSeconds(route.duration) / 60,
    legs,
    geometry: geometry.length > 0 ? geometry : points.map((p) => [p.lat, p.lng]),
    isFallback: false,
  };
}

export async function fetchOsrmRoute(
  points: { lat: number; lng: number }[],
  departureTimeIso?: string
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

  const apiKey = getGoogleApiKey();
  if (apiKey) {
    try {
      return await fetchGoogleRoute(points, apiKey, departureTimeIso);
    } catch {
      // Fall through to OSRM/Haversine if Google Routes fails
    }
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
