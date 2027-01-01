import type {
  DonationOrder,
  Hub,
  PlannedStop,
  TourConfig,
  TourPlan,
  WeatherFactor,
} from '../types';
import { fetchOsrmRoute, haversineKm } from './geo';

const WEATHER_MULTIPLIER: Record<WeatherFactor, number> = {
  normal: 1.0,
  rain: 1.15,
  winter: 1.25,
};

function parseTimeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((n) => parseInt(n, 10));
  return (isNaN(h) ? 9 : h) * 60 + (isNaN(m) ? 0 : m);
}

function formatMinutesToHHMM(totalMinutes: number): string {
  const rounded = Math.round(totalMinutes);
  const h = Math.floor(rounded / 60) % 24;
  const m = rounded % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function estimateLegMinutes(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
  weatherFactor: number
): number {
  const distKm = haversineKm(a, b) * 1.35;
  const baseMinutes = (distKm / 32) * 60;
  return Math.max(4, baseMinutes * weatherFactor);
}

function calcServiceMinutes(boxes: number, drivers: 1 | 2): number {
  const perBox = drivers === 2 ? 0.9 : 1.5;
  return Math.round(5 + boxes * perBox);
}

export async function buildTourPlan(
  hubs: Hub[],
  poolOrders: DonationOrder[],
  config: TourConfig
): Promise<TourPlan> {
  const warehouse = hubs.find((h) => h.type === 'warehouse');
  if (!warehouse) {
    return {
      stops: [],
      totalMinutes: 0,
      totalDistanceKm: 0,
      maxLoad: 0,
      warnings: ['Kein Bücherlager als Start-/Zielort definiert.'],
      geometry: [],
      usedOrderIds: [],
    };
  }

  const weatherMult = WEATHER_MULTIPLIER[config.weather];
  const maxMinutes = config.maxHours * 60;
  const warnings: string[] = [];

  // Filter orders matching dayType and status === 'pool'
  const eligible = poolOrders.filter((o) => {
    if (o.status !== 'pool') return false;
    if (config.dayType === 'pickup_delivery') {
      return (
        o.type === 'donor_pickup' ||
        o.type === 'shop_to_warehouse' ||
        o.type === 'warehouse_to_shop'
      );
    }
    return o.type === 'disposal_paper' || o.type === 'disposal_glass';
  });

  if (eligible.length === 0) {
    return {
      stops: [],
      totalMinutes: 0,
      totalDistanceKm: 0,
      maxLoad: 0,
      warnings: ['Keine passenden offenen Aufträge im Pool für diesen Tagestyp.'],
      geometry: [],
      usedOrderIds: [],
    };
  }

  // Build candidate sequence: pinned (must-include) orders first, then nearest-neighbor from remaining pool
  const pinnedOrders = eligible.filter((o) => o.pinned);
  const unpinnedOrders = eligible.filter((o) => !o.pinned);
  const rawStops: Array<{
    orderId?: string;
    hubId?: string;
    label: string;
    address: string;
    lat: number;
    lng: number;
    action: string;
    boxDelta: number;
    serviceMinutes: number;
  }> = [];

  // Start at warehouse
  rawStops.push({
    hubId: warehouse.id,
    label: warehouse.name,
    address: warehouse.address,
    lat: warehouse.lat,
    lng: warehouse.lng,
    action: 'Tourstart (Fahrzeug übernehmen)',
    boxDelta: 0,
    serviceMinutes: 10,
  });

  let currentPos = { lat: warehouse.lat, lng: warehouse.lng };
  let currentLoad = 0;
  let elapsedMinutes = 10;
  const usedOrderIds: string[] = [];

  const tryAddOrder = (next: DonationOrder, forceInclude: boolean): boolean => {
    if (next.boxes > config.maxBoxes) {
      warnings.push(
        `"${next.title}" (${next.boxes} Kartons) übersteigt die Fahrzeugkapazität (${config.maxBoxes} Kartons) und wurde übersprungen.`
      );
      return false;
    }

    const isPickup =
      next.type === 'donor_pickup' ||
      next.type === 'shop_to_warehouse' ||
      next.type === 'disposal_paper' ||
      next.type === 'disposal_glass';

    let extraMinutes = 0;
    let needsUnload = false;
    if (isPickup && currentLoad + next.boxes > config.maxBoxes) {
      needsUnload = true;
      const toWarehouse = estimateLegMinutes(currentPos, warehouse, weatherMult);
      const unloadTime = calcServiceMinutes(currentLoad, config.drivers);
      const warehouseToNext = estimateLegMinutes(warehouse, next, weatherMult);
      extraMinutes = toWarehouse + unloadTime + warehouseToNext;
    } else {
      extraMinutes = estimateLegMinutes(currentPos, next, weatherMult);
    }

    const serviceMin = calcServiceMinutes(next.boxes, config.drivers);
    const returnToWarehouse = estimateLegMinutes(next, warehouse, weatherMult);

    if (
      !forceInclude &&
      elapsedMinutes + extraMinutes + serviceMin + returnToWarehouse > maxMinutes
    ) {
      return false;
    }

    if (
      !forceInclude &&
      next.type === 'donor_pickup' &&
      next.boxes < config.minBoxesForIsolated &&
      haversineKm(currentPos, next) > 4
    ) {
      warnings.push(
        `Hinweis: "${next.title}" hat nur ${next.boxes} Kartons bei >4 km Anfahrt (evtl. auf nächsten Pool-Zuwachs warten).`
      );
    }

    if (needsUnload) {
      rawStops.push({
        hubId: warehouse.id,
        label: warehouse.name,
        address: warehouse.address,
        lat: warehouse.lat,
        lng: warehouse.lng,
        action: `Zwischenentladung (${currentLoad} Kartons)`,
        boxDelta: -currentLoad,
        serviceMinutes: calcServiceMinutes(currentLoad, config.drivers),
      });
      currentLoad = 0;
    }

    const actionLabel =
      next.type === 'donor_pickup'
        ? `Abholung (${next.boxes} Kartons)${next.pinned ? ' [Fest]' : ''}`
        : next.type === 'shop_to_warehouse'
        ? `Abholung Ladenlokal (${next.boxes} Kartons)${next.pinned ? ' [Fest]' : ''}`
        : next.type === 'warehouse_to_shop'
        ? `Lieferung Ladenlokal (${next.boxes} Kartons)${next.pinned ? ' [Fest]' : ''}`
        : `Entsorgung (${next.boxes} Kartons)${next.pinned ? ' [Fest]' : ''}`;

    const delta = next.type === 'warehouse_to_shop' ? -next.boxes : next.boxes;
    currentLoad = Math.max(0, currentLoad + delta);

    rawStops.push({
      orderId: next.id,
      label: next.title,
      address: next.address,
      lat: next.lat,
      lng: next.lng,
      action: actionLabel,
      boxDelta: delta,
      serviceMinutes: serviceMin,
    });

    usedOrderIds.push(next.id);
    elapsedMinutes += extraMinutes + serviceMin;
    currentPos = { lat: next.lat, lng: next.lng };
    return true;
  };

  // 1. Always include pinned orders (nearest-neighbor among pinned)
  const pinnedRemaining = [...pinnedOrders];
  while (pinnedRemaining.length > 0) {
    pinnedRemaining.sort(
      (a, b) => haversineKm(currentPos, a) - haversineKm(currentPos, b)
    );
    const next = pinnedRemaining.shift()!;
    tryAddOrder(next, true);
  }

  // 2. Fill remaining time & capacity with unpinned pool orders
  const unpinnedRemaining = [...unpinnedOrders];
  while (unpinnedRemaining.length > 0) {
    unpinnedRemaining.sort(
      (a, b) => haversineKm(currentPos, a) - haversineKm(currentPos, b)
    );
    const next = unpinnedRemaining.shift()!;
    tryAddOrder(next, false);
  }

  // Return to warehouse
  rawStops.push({
    hubId: warehouse.id,
    label: warehouse.name,
    address: warehouse.address,
    lat: warehouse.lat,
    lng: warehouse.lng,
    action: currentLoad > 0 ? `Tourende & Entladen (${currentLoad} Kartons)` : 'Tourende',
    boxDelta: -currentLoad,
    serviceMinutes: currentLoad > 0 ? calcServiceMinutes(currentLoad, config.drivers) : 5,
  });

  // Fetch real route (Google Routes with departureTime or OSRM fallback)
  let departureTimeIso: string | undefined;
  if (config.tourDate) {
    const dt = new Date(`${config.tourDate}T${config.startTime || '09:30'}:00`);
    if (!isNaN(dt.getTime())) {
      departureTimeIso = dt.toISOString();
    }
  }
  const routeResult = await fetchOsrmRoute(
    rawStops.map((s) => ({ lat: s.lat, lng: s.lng })),
    departureTimeIso
  );

  if (routeResult.isFallback) {
    warnings.push(
      'OSRM-Routing nicht erreichbar – Fahrzeiten wurden per Luftlinien-Näherung berechnet.'
    );
  }

  // Build final PlannedStops with exact ETA windows
  const startMin = parseTimeToMinutes(config.startTime);
  let cursorMin = startMin;
  let runningLoad = 0;
  let maxLoad = 0;

  const stops: PlannedStop[] = rawStops.map((s, idx) => {
    const legMin =
      idx === 0
        ? 0
        : (routeResult.legs[idx - 1]?.durationMinutes ?? 10) * weatherMult;
    cursorMin += legMin;
    const etaStartMin = cursorMin;
    const etaEndMin = cursorMin + s.serviceMinutes;
    runningLoad = Math.max(0, runningLoad + s.boxDelta);
    if (runningLoad > maxLoad) maxLoad = runningLoad;
    cursorMin = etaEndMin;

    const windowStart = formatMinutesToHHMM(Math.max(startMin, etaStartMin - 15));
    const windowEnd = formatMinutesToHHMM(etaStartMin + 15);

    return {
      id: `stop-${idx}`,
      orderId: s.orderId,
      hubId: s.hubId,
      label: s.label,
      address: s.address,
      lat: s.lat,
      lng: s.lng,
      action: s.action,
      boxDelta: s.boxDelta,
      loadAfter: runningLoad,
      travelMinutes: Math.round(legMin),
      serviceMinutes: s.serviceMinutes,
      etaStart: formatMinutesToHHMM(etaStartMin),
      etaEnd: formatMinutesToHHMM(etaEndMin),
      windowText: `${windowStart} – ${windowEnd} Uhr`,
    };
  });

  const totalMinutes = Math.round(cursorMin - startMin);
  if (totalMinutes > maxMinutes) {
    warnings.push(
      `Achtung: Gesamtdauer (${Math.round(totalMinutes / 60 * 10) / 10} Std.) überschreitet das ${config.maxHours}-Stunden-Limit.`
    );
  }

  return {
    stops,
    totalMinutes,
    totalDistanceKm: Math.round(routeResult.totalDistanceKm * 10) / 10,
    maxLoad,
    warnings,
    geometry: routeResult.geometry,
    usedOrderIds,
  };
}
