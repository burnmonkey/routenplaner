import { useEffect, useState } from 'react';
import {
  MapPin,
  Truck,
  Package,
  Building2,
  Play,
  RotateCcw,
  Plus,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Search,
  Printer,
  Pin,
} from 'lucide-react';
import {
  DEFAULT_CONFIG,
  DEFAULT_HUBS,
  DEFAULT_ORDERS,
} from './data/sampleData';
import type {
  DonationOrder,
  Hub,
  OrderType,
  TourConfig,
  TourPlan,
  WeatherFactor,
} from './types';
import { buildTourPlan } from './services/planner';
import {
  geocodeAddress,
  getGoogleApiKey,
  setGoogleApiKey,
  type GeoResult,
} from './services/geo';
import { MapView } from './components/MapView';

const STORAGE_KEY = 'buchspenden_routenplaner_v1';

type Tab = 'planner' | 'pool' | 'hubs';

const ORDER_TYPE_LABELS: Record<OrderType, string> = {
  donor_pickup: 'Abholung Spender',
  shop_to_warehouse: 'Ladenlokal → Lager',
  warehouse_to_shop: 'Lager → Ladenlokal',
  disposal_paper: 'Altpapier-Entsorgung',
  disposal_glass: 'Altglas-Entsorgung',
};

export function App() {
  const [tab, setTab] = useState<Tab>('planner');
  const [hubs, setHubs] = useState<Hub[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try {
        return JSON.parse(saved).hubs ?? DEFAULT_HUBS;
      } catch {
        return DEFAULT_HUBS;
      }
    }
    return DEFAULT_HUBS;
  });

  const [orders, setOrders] = useState<DonationOrder[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try {
        return JSON.parse(saved).orders ?? DEFAULT_ORDERS;
      } catch {
        return DEFAULT_ORDERS;
      }
    }
    return DEFAULT_ORDERS;
  });

  const [config, setConfig] = useState<TourConfig>(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try {
        return JSON.parse(saved).config ?? DEFAULT_CONFIG;
      } catch {
        return DEFAULT_CONFIG;
      }
    }
    return DEFAULT_CONFIG;
  });

  const [plan, setPlan] = useState<TourPlan | null>(null);
  const [isPlanning, setIsPlanning] = useState(false);
  const [googleKey, setGoogleKey] = useState(() => getGoogleApiKey());
  const [poolSearch, setPoolSearch] = useState('');

  // New order form state
  const [newTitle, setNewTitle] = useState('');
  const [newAddress, setNewAddress] = useState('');
  const [newBoxes, setNewBoxes] = useState(6);
  const [newType, setNewType] = useState<OrderType>('donor_pickup');
  const [newNotes, setNewNotes] = useState('');
  const [geoResults, setGeoResults] = useState<GeoResult[]>([]);
  const [selectedGeo, setSelectedGeo] = useState<GeoResult | null>(null);
  const [geoLoading, setGeoLoading] = useState(false);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ hubs, orders, config }));
  }, [hubs, orders, config]);

  const handleCalculateTour = async () => {
    setIsPlanning(true);
    try {
      const result = await buildTourPlan(hubs, orders, config);
      setPlan(result);
    } finally {
      setIsPlanning(false);
    }
  };

  const handleResetDemo = () => {
    setHubs(DEFAULT_HUBS);
    setOrders(DEFAULT_ORDERS);
    setConfig(DEFAULT_CONFIG);
    setPlan(null);
  };

  const handleSearchAddress = async () => {
    if (!newAddress.trim()) return;
    setGeoLoading(true);
    try {
      const results = await geocodeAddress(newAddress);
      setGeoResults(results);
      if (results.length > 0) {
        setSelectedGeo(results[0]);
      }
    } catch {
      alert('Adresssuche fehlgeschlagen. Bitte später erneut versuchen.');
    } finally {
      setGeoLoading(false);
    }
  };

  const handleAddOrder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newAddress.trim()) return;
    const lat = selectedGeo?.lat ?? 52.5 + (Math.random() - 0.5) * 0.04;
    const lng = selectedGeo?.lng ?? 13.42 + (Math.random() - 0.5) * 0.06;

    const order: DonationOrder = {
      id: `ord-${Date.now()}`,
      title: newTitle.trim(),
      address: selectedGeo?.displayName ?? newAddress.trim(),
      lat,
      lng,
      boxes: Math.max(1, newBoxes),
      type: newType,
      status: 'pool',
      createdAt: new Date().toISOString().slice(0, 10),
      notes: newNotes.trim() || undefined,
    };

    setOrders((prev) => [order, ...prev]);
    setNewTitle('');
    setNewAddress('');
    setNewBoxes(6);
    setNewNotes('');
    setGeoResults([]);
    setSelectedGeo(null);
  };

  const handleMarkPlanDone = () => {
    if (!plan || plan.usedOrderIds.length === 0) return;
    const used = new Set(plan.usedOrderIds);
    setOrders((prev) =>
      prev.map((o) => (used.has(o.id) ? { ...o, status: 'done' } : o))
    );
    setPlan(null);
  };

  const togglePinned = (id: string) => {
    setOrders((prev) =>
      prev.map((o) => (o.id === id ? { ...o, pinned: !o.pinned } : o))
    );
  };

  const eligiblePoolOrders = orders.filter((o) => {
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

  const poolCount = orders.filter((o) => o.status === 'pool').length;

  const filteredPoolOrders = orders.filter((o) => {
    const q = poolSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      o.title.toLowerCase().includes(q) ||
      o.address.toLowerCase().includes(q) ||
      (o.notes?.toLowerCase().includes(q) ?? false)
    );
  });

  return (
    <div className="app-shell">
      <header className="topbar no-print">
        <div className="brand">
          <Truck size={22} />
          <div>
            <h1>Buchspenden-Tourenplaner</h1>
            <span className="subtitle">VW T5 (~{config.maxBoxes} Kartons) · Max. {config.maxHours} Std.</span>
          </div>
        </div>

        <nav className="tabs">
          <button
            className={tab === 'planner' ? 'tab active' : 'tab'}
            onClick={() => setTab('planner')}
          >
            <MapPin size={16} /> Tourenplaner
          </button>
          <button
            className={tab === 'pool' ? 'tab active' : 'tab'}
            onClick={() => setTab('pool')}
          >
            <Package size={16} /> Spenden-Pool ({poolCount})
          </button>
          <button
            className={tab === 'hubs' ? 'tab active' : 'tab'}
            onClick={() => setTab('hubs')}
          >
            <Building2 size={16} /> Feste Orte
          </button>
        </nav>

        <button className="btn-ghost" onClick={handleResetDemo} title="Testdaten zurücksetzen">
          <RotateCcw size={15} /> Testdaten
        </button>
      </header>

      <main className="main-content">
        {tab === 'planner' && (
          <div className="planner-grid">
            <section className="panel left-panel">
              <div className="card no-print">
                <h2>Tages-Konfiguration</h2>
                <div className="form-grid">
                  <label>
                    Tagestyp
                    <select
                      value={config.dayType}
                      onChange={(e) =>
                        setConfig({
                          ...config,
                          dayType: e.target.value as TourConfig['dayType'],
                        })
                      }
                    >
                      <option value="pickup_delivery">Abhol- & Liefertag</option>
                      <option value="disposal">Entsorgungstag (Altpapier/Glas)</option>
                    </select>
                  </label>

                  <label>
                    Tour-Datum
                    <input
                      type="date"
                      value={
                        config.tourDate ??
                        new Date(Date.now() + 86400000).toISOString().slice(0, 10)
                      }
                      onChange={(e) =>
                        setConfig({ ...config, tourDate: e.target.value })
                      }
                    />
                  </label>

                  <label>
                    Startzeit
                    <input
                      type="time"
                      value={config.startTime}
                      onChange={(e) =>
                        setConfig({ ...config, startTime: e.target.value })
                      }
                    />
                  </label>

                  <label>
                    Fahrer-Team
                    <select
                      value={config.drivers}
                      onChange={(e) =>
                        setConfig({
                          ...config,
                          drivers: Number(e.target.value) as 1 | 2,
                        })
                      }
                    >
                      <option value={2}>2 Fahrer (schnelleres Laden)</option>
                      <option value={1}>1 Fahrer</option>
                    </select>
                  </label>

                  <label>
                    Wetter / Jahreszeit
                    <select
                      value={config.weather}
                      onChange={(e) =>
                        setConfig({
                          ...config,
                          weather: e.target.value as WeatherFactor,
                        })
                      }
                    >
                      <option value="normal">Normal (+0 %)</option>
                      <option value="rain">Regen / Herbst (+15 %)</option>
                      <option value="winter">Winter / Schnee (+25 %)</option>
                    </select>
                  </label>

                  <label>
                    Max. Kartons (VW T5)
                    <input
                      type="number"
                      min={5}
                      max={100}
                      value={config.maxBoxes}
                      onChange={(e) =>
                        setConfig({ ...config, maxBoxes: Number(e.target.value) })
                      }
                    />
                  </label>

                  <label>
                    Max. Arbeitszeit (Std.)
                    <input
                      type="number"
                      min={1}
                      max={10}
                      step={0.5}
                      value={config.maxHours}
                      onChange={(e) =>
                        setConfig({ ...config, maxHours: Number(e.target.value) })
                      }
                    />
                  </label>
                </div>

                <div className="pin-section">
                  <div className="pin-header">
                    <span>Fest einplanen (Pflichtstopps aus Pool)</span>
                    <span className="pin-count">
                      {eligiblePoolOrders.filter((o) => o.pinned).length} fest
                    </span>
                  </div>
                  <div className="pin-chips">
                    {eligiblePoolOrders.map((o) => (
                      <button
                        key={o.id}
                        type="button"
                        className={o.pinned ? 'pin-chip active' : 'pin-chip'}
                        onClick={() => togglePinned(o.id)}
                        title={o.address}
                      >
                        <Pin size={12} /> {o.title} ({o.boxes})
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  className="btn-primary full-width"
                  onClick={handleCalculateTour}
                  disabled={isPlanning}
                >
                  <Play size={16} />
                  {isPlanning ? 'Berechne Route (OSRM)...' : 'Tour aus Pool berechnen'}
                </button>
              </div>

              {plan && (
                <div className="card">
                  <div className="card-header">
                    <h2>Geplante Tour</h2>
                    <div className="header-actions no-print">
                      <button className="btn-secondary" onClick={() => window.print()}>
                        <Printer size={14} /> Drucken
                      </button>
                      {plan.usedOrderIds.length > 0 && (
                        <button className="btn-success" onClick={handleMarkPlanDone}>
                          <CheckCircle2 size={14} /> Erledigt
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="kpi-row">
                    <div className="kpi">
                      <span>Dauer</span>
                      <strong>
                        {Math.floor(plan.totalMinutes / 60)}h {plan.totalMinutes % 60}m
                      </strong>
                    </div>
                    <div className="kpi">
                      <span>Strecke</span>
                      <strong>{plan.totalDistanceKm} km</strong>
                    </div>
                    <div className="kpi">
                      <span>Max. Ladung</span>
                      <strong>
                        {plan.maxLoad} / {config.maxBoxes}
                      </strong>
                    </div>
                    <div className="kpi">
                      <span>Stopps</span>
                      <strong>{plan.stops.length}</strong>
                    </div>
                  </div>

                  {plan.warnings.length > 0 && (
                    <div className="warnings">
                      {plan.warnings.map((w, i) => (
                        <div key={i} className="warning-item">
                          <AlertTriangle size={15} />
                          <span>{w}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <ol className="stop-list">
                    {plan.stops.map((stop, idx) => (
                      <li key={stop.id} className="stop-item">
                        <div className={`stop-badge ${stop.hubId ? 'hub' : 'order'}`}>
                          {idx + 1}
                        </div>
                        <div className="stop-body">
                          <div className="stop-top">
                            <strong>{stop.label}</strong>
                            <span className="time-window">{stop.windowText}</span>
                          </div>
                          <div className="stop-meta">{stop.address}</div>
                          <div className="stop-details">
                            <span>{stop.action}</span>
                            <span>
                              Fahrt: {stop.travelMinutes}m · Vor Ort: {stop.serviceMinutes}m · Ladung: {stop.loadAfter}
                            </span>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </section>

            <section className="panel map-panel no-print">
              <MapView hubs={hubs} orders={orders} plan={plan} />
            </section>
          </div>
        )}

        {tab === 'pool' && (
          <div className="pool-grid">
            <section className="card">
              <h2>Neue Spendenanfrage erfassen</h2>
              <form onSubmit={handleAddOrder} className="stack-form">
                <label>
                  Name / Bezeichnung
                  <input
                    type="text"
                    placeholder="z. B. Familie Müller"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    required
                  />
                </label>

                <label>
                  Adresse
                  <div className="input-row">
                    <input
                      type="text"
                      placeholder="Straße, Hausnummer, PLZ Ort"
                      value={newAddress}
                      onChange={(e) => {
                        setNewAddress(e.target.value);
                        setSelectedGeo(null);
                      }}
                      required
                    />
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={handleSearchAddress}
                      disabled={geoLoading}
                    >
                      <Search size={15} /> {geoLoading ? '...' : 'Suchen'}
                    </button>
                  </div>
                </label>

                {geoResults.length > 0 && (
                  <div className="geo-results">
                    {geoResults.map((g, i) => (
                      <button
                        type="button"
                        key={i}
                        className={
                          selectedGeo === g ? 'geo-option selected' : 'geo-option'
                        }
                        onClick={() => setSelectedGeo(g)}
                      >
                        {g.displayName}
                      </button>
                    ))}
                  </div>
                )}

                <div className="form-grid">
                  <label>
                    Anzahl Umzugskartons
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={newBoxes}
                      onChange={(e) => setNewBoxes(Number(e.target.value))}
                    />
                  </label>
                  <label>
                    Auftragstyp
                    <select
                      value={newType}
                      onChange={(e) => setNewType(e.target.value as OrderType)}
                    >
                      {Object.entries(ORDER_TYPE_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label>
                  Notizen (optional)
                  <input
                    type="text"
                    placeholder="z. B. 3. OG ohne Aufzug"
                    value={newNotes}
                    onChange={(e) => setNewNotes(e.target.value)}
                  />
                </label>

                <button type="submit" className="btn-primary">
                  <Plus size={16} /> Zum Pool hinzufügen
                </button>
              </form>
            </section>

            <section className="card">
              <div className="card-header">
                <h2>Spenden-Pool ({filteredPoolOrders.length} / {orders.length})</h2>
              </div>
              <div className="input-row" style={{ marginBottom: '0.75rem' }}>
                <input
                  type="search"
                  placeholder="Nach Spendername, Adresse oder Notiz suchen..."
                  value={poolSearch}
                  onChange={(e) => setPoolSearch(e.target.value)}
                />
              </div>
              <div className="order-list">
                {filteredPoolOrders.map((order) => (
                  <div
                    key={order.id}
                    className={`order-row ${order.status === 'done' ? 'done' : ''}`}
                  >
                    <div>
                      <div className="order-title">
                        <strong>{order.title}</strong>
                        <span className="badge">{order.boxes} Kartons</span>
                        <span className="badge muted">
                          {ORDER_TYPE_LABELS[order.type]}
                        </span>
                      </div>
                      <div className="order-sub">
                        {order.address} · Gemeldet am: {order.createdAt}
                      </div>
                      {order.notes && <div className="order-notes">{order.notes}</div>}
                    </div>
                    <div className="order-actions">
                      {order.status === 'pool' && (
                        <button
                          className={order.pinned ? 'btn-secondary' : 'btn-ghost'}
                          onClick={() => togglePinned(order.id)}
                          title="Für nächste Tour fest einplanen"
                        >
                          <Pin size={14} /> {order.pinned ? 'Fest' : 'Pinnen'}
                        </button>
                      )}
                      <button
                        className="btn-ghost"
                        onClick={() =>
                          setOrders((prev) =>
                            prev.map((o) =>
                              o.id === order.id
                                ? {
                                    ...o,
                                    status: o.status === 'pool' ? 'done' : 'pool',
                                  }
                                : o
                            )
                          )
                        }
                      >
                        {order.status === 'pool' ? 'Als erledigt' : 'Wieder öffnen'}
                      </button>
                      <button
                        className="btn-ghost danger"
                        onClick={() =>
                          setOrders((prev) => prev.filter((o) => o.id !== order.id))
                        }
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {tab === 'hubs' && (
          <section className="card">
            <h2>Google Maps API-Key (Live-Verkehr & Geocoding)</h2>
            <p className="hint">
              Wird nur lokal in deinem Browser (<code>localStorage</code>) gespeichert. Ohne Key nutzt die App automatisch OpenStreetMap/OSRM.
            </p>
            <div className="input-row" style={{ marginBottom: '1.25rem' }}>
              <input
                type="password"
                placeholder="AIza..."
                value={googleKey}
                onChange={(e) => {
                  setGoogleKey(e.target.value);
                  setGoogleApiKey(e.target.value);
                }}
              />
            </div>

            <h2>Feste Orte (Lager, Ladenlokal, Entsorgung)</h2>
            <p className="hint">
              Hier kannst du die festen Standorte anpassen. Änderungen werden lokal im Browser gespeichert.
            </p>
            <div className="hubs-list">
              {hubs.map((hub) => (
                <div key={hub.id} className="hub-row">
                  <div className="form-grid">
                    <label>
                      Bezeichnung
                      <input
                        type="text"
                        value={hub.name}
                        onChange={(e) =>
                          setHubs((prev) =>
                            prev.map((h) =>
                              h.id === hub.id ? { ...h, name: e.target.value } : h
                            )
                          )
                        }
                      />
                    </label>
                    <label>
                      Adresse
                      <input
                        type="text"
                        value={hub.address}
                        onChange={(e) =>
                          setHubs((prev) =>
                            prev.map((h) =>
                              h.id === hub.id ? { ...h, address: e.target.value } : h
                            )
                          )
                        }
                      />
                    </label>
                    <label>
                      Breitengrad (Lat)
                      <input
                        type="number"
                        step="0.0001"
                        value={hub.lat}
                        onChange={(e) =>
                          setHubs((prev) =>
                            prev.map((h) =>
                              h.id === hub.id
                                ? { ...h, lat: parseFloat(e.target.value) || 0 }
                                : h
                            )
                          )
                        }
                      />
                    </label>
                    <label>
                      Längengrad (Lng)
                      <input
                        type="number"
                        step="0.0001"
                        value={hub.lng}
                        onChange={(e) =>
                          setHubs((prev) =>
                            prev.map((h) =>
                              h.id === hub.id
                                ? { ...h, lng: parseFloat(e.target.value) || 0 }
                                : h
                            )
                          )
                        }
                      />
                    </label>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

export default App;
