export type HubType = 'warehouse' | 'shop' | 'disposal_paper' | 'disposal_glass';

export interface Hub {
  id: string;
  name: string;
  type: HubType;
  address: string;
  lat: number;
  lng: number;
}

export type OrderType =
  | 'donor_pickup'
  | 'shop_to_warehouse'
  | 'warehouse_to_shop'
  | 'disposal_paper'
  | 'disposal_glass';

export type OrderStatus = 'pool' | 'planned' | 'done';

export interface DonationOrder {
  id: string;
  title: string;
  address: string;
  lat: number;
  lng: number;
  boxes: number;
  type: OrderType;
  status: OrderStatus;
  pinned?: boolean;
  createdAt: string;
  notes?: string;
}

export type WeatherFactor = 'normal' | 'rain' | 'winter';
export type DayType = 'pickup_delivery' | 'disposal';

export interface TourConfig {
  dayType: DayType;
  tourDate?: string; // YYYY-MM-DD
  startTime: string; // HH:MM, e.g. "09:30"
  maxHours: number; // default 5
  maxBoxes: number; // default 30 (VW T5)
  drivers: 1 | 2;
  weather: WeatherFactor;
  minBoxesForIsolated: number; // e.g. 4
}

export interface PlannedStop {
  id: string;
  orderId?: string;
  hubId?: string;
  label: string;
  address: string;
  lat: number;
  lng: number;
  action: string;
  boxDelta: number; // + pickup, - unload
  loadAfter: number;
  travelMinutes: number;
  serviceMinutes: number;
  etaStart: string;
  etaEnd: string;
  windowText: string;
}

export interface TourPlan {
  stops: PlannedStop[];
  totalMinutes: number;
  totalDistanceKm: number;
  maxLoad: number;
  warnings: string[];
  geometry: [number, number][]; // [lat, lng][]
  usedOrderIds: string[];
}
