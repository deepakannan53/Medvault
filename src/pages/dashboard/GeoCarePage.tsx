import React, { useEffect, useMemo, useState } from 'react';
import {
  BedDouble,
  Building2,
  CalendarPlus,
  Compass,
  MapPin,
  Navigation,
  Phone,
  RotateCcw,
  ShieldAlert,
  Siren,
  Stethoscope,
  X,
} from 'lucide-react';
import { GoogleGeoCareMap } from '../../components/geocare/GoogleGeoCareMap';
import type { Hospital } from '../../types/medvault';
import { apiFetch } from '../../utils/api';

const QUICK_PIN_LINKS = [
  { pin: '600003', label: '600003 (Park Town)' },
  { pin: '600057', label: '600057 (Kathivakkam)' },
  { pin: '600040', label: '600040 (Anna Nagar)' },
  { pin: '600020', label: '600020 (Adyar)' },
  { pin: '602001', label: '602001 (Thiruvallur)' },
];

type FacilityCategoryFilter = 'all' | 'hospital' | 'clinic';

export function GeoCarePage({
  onBookAppointment,
}: {
  onBookAppointment?: (facility: Hospital) => void;
}) {
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [counts, setCounts] = useState<{ all: number; hospitals: number; clinics: number }>({
    all: 0,
    hospitals: 0,
    clinics: 0,
  });
  const [zones, setZones] = useState<string[]>([]);
  const [selected, setSelected] = useState<Hospital | null>(null);
  const [compareIds, setCompareIds] = useState<number[]>([]);
  const [userPos, setUserPos] = useState<{ lat: number; lng: number } | null>({
    lat: 13.0827,
    lng: 80.2707,
  });

  const [routeCoords, setRouteCoords] = useState<[number, number][] | null>(null);
  const [routeInfo, setRouteInfo] = useState<{
    distance_km: number;
    duration_min: number;
    source: string;
  } | null>(null);
  const [sosLoading, setSosLoading] = useState(false);
  const [sosRoute, setSosRoute] = useState<{
    hospital: Hospital;
    distance_km: number;
    standard_duration_min: number;
    optimized_duration_min: number;
    within_five_minutes: boolean;
    source: string;
  } | null>(null);

  const [categoryTab, setCategoryTab] = useState<FacilityCategoryFilter>('all');
  const [searchQ, setSearchQ] = useState('');
  const [districtFilter, setDistrictFilter] = useState('');
  const [zoneFilter, setZoneFilter] = useState('');
  const [facilityTypeFilter, setFacilityTypeFilter] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [emergencyOnly, setEmergencyOnly] = useState(false);
  const [bedsAvailableOnly, setBedsAvailableOnly] = useState(false);
  const [pinFallbackNote, setPinFallbackNote] = useState(false);
  const [locatingAddressId, setLocatingAddressId] = useState<number | null>(null);
  const [displayLimit, setDisplayLimit] = useState(40);
  const [fitVersion, setFitVersion] = useState(1);
  const [geoNotice, setGeoNotice] = useState(
    'Google Maps GeoCare loaded with Chennai & Thiruvallur hospitals plus Chennai Zone & Ward Clinics. Search by address, Zone, or PIN code.'
  );

  async function fetchHospitals(
    pos = userPos,
    overrides?: {
      q?: string;
      category?: FacilityCategoryFilter;
      district?: string;
      zone?: string;
      facilityType?: string;
      department?: string;
      emergency?: boolean;
    }
  ) {
    const qVal = overrides?.q !== undefined ? overrides.q : searchQ;
    const catVal = overrides?.category !== undefined ? overrides.category : categoryTab;
    const distVal = overrides?.district !== undefined ? overrides.district : districtFilter;
    const zoneVal = overrides?.zone !== undefined ? overrides.zone : zoneFilter;
    const typeVal = overrides?.facilityType !== undefined ? overrides.facilityType : facilityTypeFilter;
    const deptVal = overrides?.department !== undefined ? overrides.department : departmentFilter;
    const emergVal = overrides?.emergency !== undefined ? overrides.emergency : emergencyOnly;

    const params = new URLSearchParams();
    if (qVal.trim()) params.set('q', qVal.trim());
    if (catVal && catVal !== 'all') params.set('category', catVal);
    if (distVal) params.set('district', distVal);
    if (zoneVal) params.set('zone', zoneVal);
    if (typeVal) params.set('facility_type', typeVal);
    if (deptVal) params.set('department', deptVal);
    if (emergVal) params.set('emergency', '1');
    if (pos) {
      params.set('lat', String(pos.lat));
      params.set('lng', String(pos.lng));
    }

    const data = await apiFetch<{
      hospitals: Hospital[];
      counts?: { all: number; hospitals: number; clinics: number };
      zones?: string[];
      pinFallback?: boolean;
    }>(`/api/geocare/hospitals?${params.toString()}`);

    setHospitals(data.hospitals);
    if (data.counts) setCounts(data.counts);
    if (data.zones && data.zones.length > 0) setZones(data.zones);
    setPinFallbackNote(Boolean(data.pinFallback));
    setDisplayLimit(40);
    setFitVersion((v) => v + 1);

    if (data.hospitals.length > 0) {
      setSelected((prev) => data.hospitals.find((h) => h.id === prev?.id) || data.hospitals[0]);
    } else {
      setSelected(null);
    }
  }

  useEffect(() => {
    fetchHospitals();
  }, [categoryTab, districtFilter, zoneFilter, facilityTypeFilter, departmentFilter, emergencyOnly]);

  // Real-time hospital/clinic bed capacity stream (SSE)
  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    const es = new EventSource('/api/geocare/capacity-stream');
    const onCapacity = (event: MessageEvent) => {
      try {
        const payload = JSON.parse(event.data) as {
          hospitalId: number;
          total_beds: number;
          available_beds: number;
          capacity_status: 'available' | 'limited' | 'full';
          capacity_updated_at: string;
        };
        setHospitals((prev) =>
          prev.map((h) =>
            h.id === payload.hospitalId
              ? {
                  ...h,
                  total_beds: payload.total_beds,
                  available_beds: payload.available_beds,
                  capacity_status: payload.capacity_status,
                  capacity_updated_at: payload.capacity_updated_at,
                }
              : h
          )
        );
        setSelected((prev) =>
          prev && prev.id === payload.hospitalId
            ? {
                ...prev,
                total_beds: payload.total_beds,
                available_beds: payload.available_beds,
                capacity_status: payload.capacity_status,
                capacity_updated_at: payload.capacity_updated_at,
              }
            : prev
        );
        setSosRoute((prev) =>
          prev && prev.hospital.id === payload.hospitalId
            ? {
                ...prev,
                hospital: {
                  ...prev.hospital,
                  total_beds: payload.total_beds,
                  available_beds: payload.available_beds,
                  capacity_status: payload.capacity_status,
                  capacity_updated_at: payload.capacity_updated_at,
                },
              }
            : prev
        );
      } catch {
        // ignore malformed event
      }
    };
    es.addEventListener('capacity_updated', onCapacity as EventListener);
    return () => {
      es.removeEventListener('capacity_updated', onCapacity as EventListener);
      es.close();
    };
  }, []);

  const visibleHospitals = useMemo(
    () => (bedsAvailableOnly ? hospitals.filter((h) => (h.available_beds ?? 0) > 0) : hospitals),
    [hospitals, bedsAvailableOnly]
  );

  const displayedCards = useMemo(
    () => visibleHospitals.slice(0, displayLimit),
    [visibleHospitals, displayLimit]
  );

  async function runAddressOrPinSearch(queryText: string) {
    let nextPos = userPos;
    if (queryText.trim()) {
      try {
        const geo = await apiFetch<{
          lat: number;
          lng: number;
          display: string;
          source: string;
        }>(`/api/geocare/geocode?q=${encodeURIComponent(queryText.trim())}`);
        nextPos = { lat: geo.lat, lng: geo.lng };
        setUserPos(nextPos);
        setGeoNotice(`Location centered on address: ${geo.display} (${geo.source})`);
      } catch {
        // continue with text search
      }
    }
    await fetchHospitals(nextPos, { q: queryText });
  }

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    await runAddressOrPinSearch(searchQ);
  }

  async function handleLocateFreeAddress() {
    if (!searchQ.trim()) {
      setGeoNotice('Enter a street address, area, clinic name, or PIN code to locate it on Google Maps.');
      return;
    }
    try {
      const geo = await apiFetch<{
        lat: number;
        lng: number;
        display: string;
        source: string;
      }>('/api/geocare/locate-address', {
        method: 'POST',
        body: JSON.stringify({ address: searchQ.trim() }),
      });
      const coords = { lat: geo.lat, lng: geo.lng };
      setUserPos(coords);
      setRouteCoords(null);
      setRouteInfo(null);
      setGeoNotice(`Located address on Google Maps: ${geo.display} (${geo.source})`);
      await fetchHospitals(coords, { q: '' });
    } catch (err: any) {
      setGeoNotice(err?.message || 'Unable to locate entered address.');
    }
  }

  async function handleLocateFacilityAddress(facility: Hospital) {
    setLocatingAddressId(facility.id);
    setSelected(facility);
    setSosRoute(null);
    setRouteCoords(null);
    setRouteInfo(null);
    try {
      const geo = await apiFetch<{
        lat: number;
        lng: number;
        display: string;
        verified: boolean;
        source: string;
      }>('/api/geocare/locate-address', {
        method: 'POST',
        body: JSON.stringify({ hospitalId: facility.id }),
      });
      const updated: Hospital = {
        ...facility,
        latitude: geo.lat,
        longitude: geo.lng,
        location_verified: geo.verified ? 1 : facility.location_verified,
      };
      setHospitals((prev) => prev.map((item) => (item.id === facility.id ? updated : item)));
      setSelected(updated);
      setFitVersion((v) => v + 1);
      setGeoNotice(
        `Address located for ${facility.name}: ${geo.display} (${geo.lat.toFixed(5)}, ${geo.lng.toFixed(5)} · ${geo.source})`
      );
    } catch (err: any) {
      setGeoNotice(err?.message || `Showing saved address coordinates for ${facility.name}.`);
    } finally {
      setLocatingAddressId(null);
    }
  }

  async function handleQuickPin(pin: string) {
    setSearchQ(pin);
    await runAddressOrPinSearch(pin);
  }

  async function handleReset() {
    const defaultPos = { lat: 13.0827, lng: 80.2707 };
    setSearchQ('');
    setCategoryTab('all');
    setDistrictFilter('');
    setZoneFilter('');
    setFacilityTypeFilter('');
    setDepartmentFilter('');
    setEmergencyOnly(false);
    setBedsAvailableOnly(false);
    setPinFallbackNote(false);
    setUserPos(defaultPos);
    setRouteCoords(null);
    setRouteInfo(null);
    setSosRoute(null);
    setGeoNotice('Showing full Chennai & Thiruvallur Hospitals + Chennai Zone Clinics directory.');
    await fetchHospitals(defaultPos, {
      q: '',
      category: 'all',
      district: '',
      zone: '',
      facilityType: '',
      department: '',
      emergency: false,
    });
  }

  function handleUseMyLocation() {
    if (!navigator.geolocation) {
      setGeoNotice('Browser geolocation unavailable; using Chennai reference.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setUserPos(coords);
        setGeoNotice(`Using live browser location (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)})`);
        fetchHospitals(coords);
      },
      () => {
        setGeoNotice('Location permission declined; enter an address, Zone, or PIN code instead.');
      }
    );
  }

  async function handleRouteToHospital(h: Hospital) {
    const origin = userPos || { lat: 13.0827, lng: 80.2707 };
    setSelected(h);
    setSosRoute(null);
    try {
      const r = await apiFetch<{
        distance_km: number;
        duration_min: number;
        coordinates: [number, number][];
        source: string;
      }>(`/api/geocare/route?fromLat=${origin.lat}&fromLng=${origin.lng}&toLat=${h.latitude}&toLng=${h.longitude}`);
      setRouteInfo({ distance_km: r.distance_km, duration_min: r.duration_min, source: r.source });
      setRouteCoords(r.coordinates);
      setGeoNotice(`Route mapped to ${h.name} (${r.distance_km} km · ~${r.duration_min} mins via ${r.source})`);
    } catch {
      // ignore
    }
  }

  async function handleQuickSos() {
    const origin = userPos || { lat: 13.0827, lng: 80.2707 };
    setSosLoading(true);
    setRouteInfo(null);
    try {
      const data = await apiFetch<{
        hospital: Hospital;
        route: {
          distance_km: number;
          standard_duration_min: number;
          optimized_duration_min: number;
          target_window_min: number;
          within_five_minutes: boolean;
          coordinates: [number, number][];
          source: string;
        };
      }>(`/api/geocare/quick-sos?fromLat=${origin.lat}&fromLng=${origin.lng}`);

      const target = data.hospital;
      setHospitals((prev) => {
        const others = prev.filter((item) => item.id !== target.id);
        return [target, ...others];
      });
      setSelected(target);
      setRouteCoords(data.route.coordinates);
      setSosRoute({
        hospital: target,
        distance_km: data.route.distance_km,
        standard_duration_min: data.route.standard_duration_min,
        optimized_duration_min: data.route.optimized_duration_min,
        within_five_minutes: data.route.within_five_minutes,
        source: data.route.source,
      });
      setGeoNotice(
        `Quick SOS locked onto nearest emergency hospital: ${target.name} (${data.route.distance_km} km · ~${data.route.optimized_duration_min} min optimized corridor)`
      );
    } catch {
      setGeoNotice('Unable to compute Quick SOS route right now. Call 112 / 108 for immediate dispatch.');
    } finally {
      setSosLoading(false);
    }
  }

  function clearSosRoute() {
    setSosRoute(null);
    setRouteCoords(null);
    setRouteInfo(null);
  }

  function toggleCompare(id: number) {
    setCompareIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 3 ? [...prev, id] : prev
    );
  }

  const comparedHospitals = hospitals.filter((h) => compareIds.includes(h.id));

  return (
    <div className="space-y-5">
      {/* Section Switcher: All Facilities / Hospitals / Clinics */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
        <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="GeoCare facility sections">
          <button
            type="button"
            role="tab"
            aria-selected={categoryTab === 'all'}
            onClick={() => setCategoryTab('all')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
              categoryTab === 'all'
                ? 'bg-teal-700 text-white'
                : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <MapPin className="h-3.5 w-3.5" />
            <span>All Facilities</span>
            <span className="font-mono text-[11px] opacity-90">({counts.all})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={categoryTab === 'hospital'}
            onClick={() => setCategoryTab('hospital')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
              categoryTab === 'hospital'
                ? 'bg-teal-700 text-white'
                : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Building2 className="h-3.5 w-3.5" />
            <span>Hospitals</span>
            <span className="font-mono text-[11px] opacity-90">({counts.hospitals})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={categoryTab === 'clinic'}
            onClick={() => setCategoryTab('clinic')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
              categoryTab === 'clinic'
                ? 'bg-teal-700 text-white'
                : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Stethoscope className="h-3.5 w-3.5" />
            <span>Clinics Section</span>
            <span className="font-mono text-[11px] opacity-90">({counts.clinics})</span>
          </button>
        </div>

        <p className="text-[11px] text-slate-500">
          {categoryTab === 'clinic'
            ? 'Chennai Corporation Zone & Ward Clinics · Phone, Address Locator & Direct Appointment Booking'
            : 'Powered by Google Maps · Live Hospital & Clinic Bed/Bay Capacity'}
        </p>
      </div>

      {/* Search & Address Locator + Filters */}
      <form onSubmit={handleSearch} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="grid gap-3 md:grid-cols-12">
          <div className="md:col-span-4">
            <label htmlFor="geo-search" className="sr-only">
              Search address, PIN code, zone, area, or clinic
            </label>
            <input
              id="geo-search"
              type="text"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="Address (e.g. Kathivakkam, T.Nagar), PIN, or clinic..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
            />
          </div>

          <div className="md:col-span-2">
            <label htmlFor="geo-zone" className="sr-only">Chennai Zone</label>
            <select
              id="geo-zone"
              value={zoneFilter}
              onChange={(e) => setZoneFilter(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs text-slate-900"
            >
              <option value="">All Zones (01–15)</option>
              {zones.map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="geo-district" className="sr-only">District</label>
            <select
              id="geo-district"
              value={districtFilter}
              onChange={(e) => setDistrictFilter(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs text-slate-900"
            >
              <option value="">All Districts</option>
              <option value="Chennai">Chennai District</option>
              <option value="Thiruvallur">Thiruvallur District</option>
              <option value="Bengaluru">Bengaluru</option>
              <option value="Coimbatore">Coimbatore</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="geo-dept" className="sr-only">Specialty</label>
            <select
              id="geo-dept"
              value={departmentFilter}
              onChange={(e) => setDepartmentFilter(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs text-slate-900"
            >
              <option value="">All Specialties</option>
              <option value="General Medicine">General Medicine</option>
              <option value="Pediatrics">Pediatrics</option>
              <option value="Obstetrics">Obstetrics &amp; Maternity</option>
              <option value="Ophthalmology">Ophthalmology (Eye)</option>
              <option value="Dental">Dental</option>
              <option value="ENT">ENT</option>
              <option value="Cardiology">Cardiology</option>
              <option value="Orthopedics">Orthopedics</option>
              <option value="Diagnostics">Diagnostics &amp; Scan</option>
              <option value="Dermatology">Dermatology</option>
              <option value="Diabetology">Diabetology</option>
              <option value="Emergency">Emergency &amp; Trauma</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5 md:col-span-2">
            <button
              type="submit"
              className="flex-1 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
            >
              Search
            </button>
            <button
              type="button"
              onClick={handleLocateFreeAddress}
              title="Locate entered street address on Google Maps"
              aria-label="Locate address on map"
              className="rounded-lg border border-teal-700 bg-teal-50 px-2.5 py-2 text-teal-800 hover:bg-teal-100"
            >
              <MapPin className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleUseMyLocation}
              title="Use Browser Location"
              aria-label="Use my location"
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-slate-700 hover:bg-slate-50"
            >
              <Compass className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleReset}
              title="Reset Filters"
              aria-label="Reset filters"
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-slate-700 hover:bg-slate-50"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-slate-600">
            <span className="font-medium text-slate-700">Quick PIN lookup:</span>
            {QUICK_PIN_LINKS.map((item, idx) => (
              <React.Fragment key={item.pin}>
                {idx > 0 && <span className="text-slate-300">·</span>}
                <button
                  type="button"
                  onClick={() => handleQuickPin(item.pin)}
                  className="font-mono text-xs font-medium text-teal-700 hover:underline"
                >
                  {item.label}
                </button>
              </React.Fragment>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <select
              aria-label="Public or Private filter"
              value={facilityTypeFilter}
              onChange={(e) => setFacilityTypeFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-2 py-1 text-xs text-slate-700"
            >
              <option value="">Public &amp; Private</option>
              <option value="Public">Public (Govt / Corp / CWC)</option>
              <option value="Private">Private</option>
            </select>
            <label className="flex items-center gap-1.5 font-medium text-slate-700">
              <input
                type="checkbox"
                checked={emergencyOnly}
                onChange={(e) => setEmergencyOnly(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>Emergency 24x7</span>
            </label>
            <label className="flex items-center gap-1.5 font-medium text-slate-700">
              <input
                type="checkbox"
                checked={bedsAvailableOnly}
                onChange={(e) => setBedsAvailableOnly(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>Beds/Bays Open</span>
            </label>
          </div>
        </div>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <p>
          {pinFallbackNote
            ? `No facility directly inside PIN ${searchQ.trim()} — showing nearest verified facilities by distance.`
            : geoNotice}
        </p>
        <p className="font-mono font-semibold text-slate-800 tabular-nums">
          Showing {visibleHospitals.length} {categoryTab === 'clinic' ? 'clinics' : categoryTab === 'hospital' ? 'hospitals' : 'facilities'}
        </p>
      </div>

      {/* Google Map + Clinics / Hospitals Directory */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white lg:col-span-7">
          <div className="relative">
            <GoogleGeoCareMap
              facilities={visibleHospitals}
              selected={selected}
              onSelect={setSelected}
              userPos={userPos}
              routeCoords={routeCoords}
              isSosRoute={Boolean(sosRoute)}
              onShowRoute={handleRouteToHospital}
              onLocateAddress={handleLocateFacilityAddress}
              onBookAppointment={onBookAppointment}
              fitVersion={fitVersion}
            />
            <button
              type="button"
              onClick={handleQuickSos}
              disabled={sosLoading}
              aria-label="Quick SOS — Route to nearest emergency hospital"
              className="absolute bottom-10 left-3 z-30 inline-flex items-center gap-2 rounded-xl bg-rose-700 px-4 py-2.5 text-xs font-semibold text-white shadow-lg transition-colors hover:bg-rose-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-700 disabled:opacity-60"
            >
              <Siren className="h-4 w-4 shrink-0" />
              <span className="whitespace-nowrap">{sosLoading ? 'Routing SOS...' : 'Quick SOS'}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-[11px] text-slate-700">
            <div className="flex flex-wrap items-center gap-4 font-medium">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-green-600 ring-1 ring-green-900/30" />
                <span>Hospital (H) Available</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-teal-700 ring-1 ring-teal-900/30" />
                <span>Clinic (+) Open</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-600 ring-1 ring-amber-900/30" />
                <span>Limited (&le;15%)</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-red-600 ring-1 ring-red-900/30" />
                <span>Full (0)</span>
              </span>
            </div>
            <span className="font-mono text-slate-500">Google Maps · Live Status</span>
          </div>

          {sosRoute && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-950">
              <div className="min-w-0">
                <p className="font-semibold text-rose-900">
                  Quick SOS 5-Min Corridor: {sosRoute.hospital.name}
                </p>
                <p className="mt-0.5 text-[11px] text-rose-800">
                  {sosRoute.hospital.area}, {sosRoute.hospital.district || sosRoute.hospital.city} · PIN{' '}
                  {sosRoute.hospital.pin_code} · {sosRoute.hospital.phone} · India Emergency: 112 / 108
                </p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="font-mono font-bold text-rose-800 tabular-nums">
                  {sosRoute.optimized_duration_min} min SOS ({sosRoute.distance_km} km · std{' '}
                  {sosRoute.standard_duration_min} min)
                </span>
                <button
                  type="button"
                  onClick={clearSosRoute}
                  aria-label="Clear SOS route"
                  className="rounded-md p-1 text-rose-700 hover:bg-rose-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {routeInfo && selected && !sosRoute && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-teal-50 px-4 py-2.5 text-xs text-teal-900">
              <span>
                Route to <strong>{selected.name}</strong>
              </span>
              <span className="font-mono font-semibold tabular-nums">
                {routeInfo.distance_km} km · Est. {routeInfo.duration_min} mins ({routeInfo.source})
              </span>
            </div>
          )}
        </div>

        <div className="max-h-[580px] space-y-3 overflow-y-auto pr-1 lg:col-span-5">
          {visibleHospitals.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 text-xs text-slate-500">
              No hospitals or clinics matched your address, zone, or PIN filter. Try clearing filters or clicking
              &ldquo;Locate address on map&rdquo;.
            </div>
          ) : (
            <>
              {displayedCards.map((h) => {
                const isClinic = h.facility_category === 'clinic';
                const totalBeds = h.total_beds ?? (isClinic ? 10 : 100);
                const availableBeds = h.available_beds ?? 0;
                const status =
                  h.capacity_status ||
                  (availableBeds <= 0 ? 'full' : availableBeds / totalBeds <= 0.15 ? 'limited' : 'available');
                const capacityClass =
                  status === 'full' ? 'text-rose-700' : status === 'limited' ? 'text-amber-700' : 'text-emerald-700';
                const unitLabel = isClinic ? 'bays' : 'beds';
                const capacityLabel =
                  status === 'full'
                    ? `Full (0 / ${totalBeds} ${unitLabel})`
                    : status === 'limited'
                    ? `Limited (${availableBeds} / ${totalBeds} ${unitLabel})`
                    : `${availableBeds} / ${totalBeds} ${unitLabel} open`;

                return (
                  <div
                    key={h.id}
                    onClick={() => setSelected(h)}
                    className={`cursor-pointer rounded-xl border p-4 transition-colors ${
                      selected?.id === h.id
                        ? 'border-teal-700 bg-teal-50/40'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-mono text-[11px] text-slate-500">
                          <span className={isClinic ? 'font-semibold text-teal-700' : 'font-semibold text-slate-700'}>
                            {isClinic ? 'CLINIC' : 'HOSPITAL'}
                          </span>
                          {' · '}
                          {h.facility_type || 'Private'}
                          {h.zone ? ` · ${h.zone}` : ` · ${h.district || h.city}`}
                          {h.ward ? ` · Ward ${h.ward}` : ''}
                          {` · PIN ${h.pin_code}`}
                        </p>
                        <h3 className="mt-0.5 font-display text-sm font-semibold text-slate-900">{h.name}</h3>
                        <p className="mt-1 text-xs text-slate-600">{h.address}</p>
                      </div>
                      {h.distance_km !== undefined && (
                        <span className="font-mono text-xs font-semibold text-teal-700 tabular-nums whitespace-nowrap">
                          {h.distance_km} km
                        </span>
                      )}
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
                      <span className={`inline-flex items-center gap-1 font-semibold tabular-nums ${capacityClass}`}>
                        <BedDouble className="h-3.5 w-3.5" /> {capacityLabel}
                      </span>
                      <a
                        href={`tel:${h.phone}`}
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 font-medium text-teal-700 hover:underline"
                      >
                        <Phone className="h-3 w-3" /> {h.phone}
                      </a>
                      {h.emergency_available === 1 && (
                        <span className="inline-flex items-center gap-1 font-semibold text-rose-700">
                          <ShieldAlert className="h-3 w-3" /> Emergency 24x7
                        </span>
                      )}
                    </div>

                    {(h.specialties || (h.departments && h.departments.length > 0)) && (
                      <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                        Specialties: {h.specialties || h.departments?.map((d) => d.name).join(', ')}
                      </p>
                    )}

                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={locatingAddressId === h.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleLocateFacilityAddress(h);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                      >
                        <MapPin className="h-3 w-3 text-teal-700" />
                        <span>{locatingAddressId === h.id ? 'Locating...' : 'Locate Address'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRouteToHospital(h);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                      >
                        <Navigation className="h-3 w-3" />
                        <span>Show Route</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleCompare(h.id);
                        }}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        {compareIds.includes(h.id) ? 'Remove Compare' : 'Compare'}
                      </button>
                      {onBookAppointment && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onBookAppointment(h);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-teal-700 px-2.5 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-50"
                        >
                          <CalendarPlus className="h-3 w-3" />
                          <span>Book Appointment</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              {visibleHospitals.length > displayLimit && (
                <button
                  type="button"
                  onClick={() => setDisplayLimit((n) => n + 40)}
                  className="w-full rounded-xl border border-slate-300 bg-white py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Load more ({visibleHospitals.length - displayLimit} remaining)
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Facility Comparison Table */}
      {comparedHospitals.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white p-4">
          <h3 className="mb-3 font-display text-sm font-semibold text-slate-900">Facility Comparison</h3>
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2 pr-4">Facility</th>
                <th className="py-2 pr-4">Category &amp; Zone</th>
                <th className="py-2 pr-4">Address &amp; PIN</th>
                <th className="py-2 pr-4">Phone</th>
                <th className="py-2 pr-4">Distance</th>
                <th className="py-2 pr-4">Capacity</th>
                <th className="py-2">Specialties</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {comparedHospitals.map((h) => (
                <tr key={h.id}>
                  <td className="py-2.5 pr-4 font-semibold text-slate-900">{h.name}</td>
                  <td className="py-2.5 pr-4">
                    {h.facility_category === 'clinic' ? 'Clinic' : 'Hospital'} · {h.zone || h.district || h.city}
                  </td>
                  <td className="py-2.5 pr-4">
                    {h.address} ({h.pin_code})
                  </td>
                  <td className="py-2.5 pr-4 font-mono">{h.phone}</td>
                  <td className="py-2.5 pr-4 font-mono tabular-nums">{h.distance_km ?? '—'} km</td>
                  <td className="py-2.5 pr-4 font-mono tabular-nums">
                    {h.available_beds ?? 0} / {h.total_beds ?? 100}
                  </td>
                  <td className="py-2.5">{h.specialties || h.departments?.map((d) => d.name).join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
