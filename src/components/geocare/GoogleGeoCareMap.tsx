import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  APIProvider,
  APILoadingStatus,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { BedDouble, CalendarPlus, MapPin, Navigation, Phone } from 'lucide-react';
import type { Hospital } from '../../types/medvault';

export interface GoogleGeoCareMapProps {
  facilities: Hospital[];
  selected: Hospital | null;
  onSelect: (facility: Hospital) => void;
  userPos: { lat: number; lng: number } | null;
  routeCoords: [number, number][] | null;
  isSosRoute: boolean;
  onShowRoute: (facility: Hospital) => void;
  onLocateAddress: (facility: Hospital) => void;
  onBookAppointment?: (facility: Hospital) => void;
  fitVersion: number;
}

const DEFAULT_CENTER = { lat: 13.0827, lng: 80.22 };
const ATTRIBUTION_IDS = ['gmp_mcp_codeassist_v1_aistudio'];

function getPinPalette(h: Hospital): { background: string; borderColor: string; statusText: string; statusClass: string } {
  const total = h.total_beds ?? 100;
  const avail = h.available_beds ?? 0;
  const status = h.capacity_status || (avail <= 0 ? 'full' : avail / total <= 0.15 ? 'limited' : 'available');
  const isClinic = h.facility_category === 'clinic';

  if (status === 'full') {
    return {
      background: '#dc2626',
      borderColor: '#7f1d1d',
      statusText: `Full (0 / ${total} ${isClinic ? 'bays' : 'beds'})`,
      statusClass: 'text-rose-700',
    };
  }
  if (status === 'limited') {
    return {
      background: '#d97706',
      borderColor: '#78350f',
      statusText: `Limited (${avail} / ${total} ${isClinic ? 'bays' : 'beds'})`,
      statusClass: 'text-amber-700',
    };
  }
  return {
    background: isClinic ? '#0f766e' : '#16a34a',
    borderColor: isClinic ? '#134e4a' : '#14532d',
    statusText: `Available (${avail} / ${total} ${isClinic ? 'bays' : 'beds'})`,
    statusClass: 'text-emerald-700',
  };
}

interface MarkerItemProps {
  facility: Hospital;
  isSelected: boolean;
  onSelect: (h: Hospital) => void;
  onShowRoute: (h: Hospital) => void;
  onLocateAddress: (h: Hospital) => void;
  onBookAppointment?: (h: Hospital) => void;
}

function FacilityMarker({
  facility,
  isSelected,
  onSelect,
  onShowRoute,
  onLocateAddress,
  onBookAppointment,
}: MarkerItemProps) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const [infoOpen, setInfoOpen] = useState(false);

  const palette = getPinPalette(facility);
  const isClinic = facility.facility_category === 'clinic';

  const handleClick = useCallback(() => {
    onSelect(facility);
    setInfoOpen(true);
  }, [facility, onSelect]);

  useEffect(() => {
    if (!isSelected) {
      setInfoOpen(false);
    }
  }, [isSelected]);

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: facility.latitude, lng: facility.longitude }}
        title={`${facility.name} (${isClinic ? 'Clinic' : 'Hospital'})`}
        onClick={handleClick}
        zIndex={isSelected ? 50 : isClinic ? 10 : 20}
      >
        <Pin
          background={palette.background}
          borderColor={isSelected ? '#0f172a' : palette.borderColor}
          glyphColor="#ffffff"
          glyph={isClinic ? '+' : 'H'}
          scale={isSelected ? 1.25 : isClinic ? 0.92 : 1.02}
        />
      </AdvancedMarker>

      {infoOpen && marker && (
        <InfoWindow anchor={marker} maxWidth={290} onCloseClick={() => setInfoOpen(false)}>
          <div className="space-y-1.5 p-0.5 text-slate-900">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-wide text-teal-700">
                {isClinic ? 'Clinic' : 'Hospital'} · {facility.facility_type || 'Private'}
              </span>
              {facility.zone && (
                <span className="font-mono text-[10px] text-slate-500">
                  {facility.zone} {facility.ward ? `· W-${facility.ward}` : ''}
                </span>
              )}
            </div>
            <p className="text-xs font-bold leading-snug text-slate-900">{facility.name}</p>
            <p className="text-[11px] leading-snug text-slate-600">
              {facility.address}, {facility.area} · PIN {facility.pin_code}
            </p>
            <p className={`text-[11px] font-semibold ${palette.statusClass}`}>{palette.statusText}</p>
            <a
              href={`tel:${facility.phone}`}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 hover:underline"
            >
              <Phone className="h-3 w-3" />
              <span>{facility.phone}</span>
            </a>
            <div className="flex flex-wrap gap-1.5 pt-1">
              <button
                type="button"
                onClick={() => onLocateAddress(facility)}
                className="rounded border border-slate-300 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-50"
              >
                Locate Address
              </button>
              <button
                type="button"
                onClick={() => onShowRoute(facility)}
                className="rounded bg-teal-700 px-2 py-1 text-[10px] font-semibold text-white hover:bg-teal-800"
              >
                Route
              </button>
              {onBookAppointment && (
                <button
                  type="button"
                  onClick={() => onBookAppointment(facility)}
                  className="rounded border border-teal-700 bg-teal-50 px-2 py-1 text-[10px] font-semibold text-teal-800 hover:bg-teal-100"
                >
                  Book Appointment
                </button>
              )}
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

function MapViewportAndRouteController({
  facilities,
  selected,
  userPos,
  routeCoords,
  isSosRoute,
  fitVersion,
}: {
  facilities: Hospital[];
  selected: Hospital | null;
  userPos: { lat: number; lng: number } | null;
  routeCoords: [number, number][] | null;
  isSosRoute: boolean;
  fitVersion: number;
}) {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');
  const coreLib = useMapsLibrary('core');

  // Render active Google Polyline route
  useEffect(() => {
    if (!map || !mapsLib || !routeCoords || routeCoords.length < 2) return;

    const polyline = new mapsLib.Polyline({
      path: routeCoords.map(([lat, lng]) => ({ lat, lng })),
      strokeColor: isSosRoute ? '#be123c' : '#0284c7',
      strokeOpacity: 0.92,
      strokeWeight: isSosRoute ? 5 : 4,
      geodesic: true,
      map,
    });

    if (coreLib) {
      const bounds = new coreLib.LatLngBounds();
      routeCoords.forEach(([lat, lng]) => bounds.extend({ lat, lng }));
      map.fitBounds(bounds, 48);
    }

    return () => {
      polyline.setMap(null);
    };
  }, [map, mapsLib, coreLib, routeCoords, isSosRoute]);

  // Fit bounds when search/filters change
  useEffect(() => {
    if (!map || !coreLib || (routeCoords && routeCoords.length >= 2)) return;
    if (facilities.length === 0) {
      if (userPos) {
        map.panTo(userPos);
        map.setZoom(12);
      }
      return;
    }
    if (facilities.length === 1) {
      map.panTo({ lat: facilities[0].latitude, lng: facilities[0].longitude });
      map.setZoom(14);
      return;
    }

    const bounds = new coreLib.LatLngBounds();
    facilities.slice(0, 50).forEach((f) => bounds.extend({ lat: f.latitude, lng: f.longitude }));
    map.fitBounds(bounds, 40);
  }, [map, coreLib, fitVersion]);

  // Gently pan to selected facility card
  useEffect(() => {
    if (!map || !selected || (routeCoords && routeCoords.length >= 2)) return;
    map.panTo({ lat: selected.latitude, lng: selected.longitude });
  }, [map, selected?.id, selected?.latitude, selected?.longitude]);

  return null;
}

function MapsApiStatusNotice({ children }: { children: React.ReactNode }) {
  const status = useApiLoadingStatus();

  if (status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center bg-slate-100 p-6 text-center">
        <MapPin className="h-7 w-7 text-amber-600" />
        <p className="mt-2 font-display text-sm font-semibold text-slate-900">
          Google Maps Tile Service Unavailable
        </p>
        <p className="mt-1 max-w-md text-xs text-slate-600">
          Directory listings, address coordinates, clinics search, and appointment booking remain active in the list panel.
        </p>
      </div>
    );
  }

  return <>{children}</>;
}

/**
 * Interactive Chennai & Thiruvallur coordinate plotter shown only when VITE_GOOGLE_MAPS_API_KEY
 * is not injected into the client build environment. Uses zero third-party map tiles.
 */
function OfflineCoordinatePlotter({
  facilities,
  selected,
  onSelect,
  userPos,
  routeCoords,
  isSosRoute,
  onShowRoute,
  onLocateAddress,
  onBookAppointment,
}: GoogleGeoCareMapProps) {
  const markers = useMemo(() => {
    const base = facilities.slice(0, 60);
    if (selected && !base.some((f) => f.id === selected.id)) {
      return [selected, ...base];
    }
    return base;
  }, [facilities, selected]);

  const bounds = useMemo(() => {
    const pts: Array<{ lat: number; lng: number }> = markers.map((m) => ({ lat: m.latitude, lng: m.longitude }));
    if (userPos) pts.push(userPos);
    if (pts.length === 0) {
      return { minLat: 12.88, maxLat: 13.24, minLng: 79.88, maxLng: 80.34 };
    }
    let minLat = Math.min(...pts.map((p) => p.lat));
    let maxLat = Math.max(...pts.map((p) => p.lat));
    let minLng = Math.min(...pts.map((p) => p.lng));
    let maxLng = Math.max(...pts.map((p) => p.lng));
    const latPad = Math.max(0.025, (maxLat - minLat) * 0.14);
    const lngPad = Math.max(0.025, (maxLng - minLng) * 0.14);
    return {
      minLat: minLat - latPad,
      maxLat: maxLat + latPad,
      minLng: minLng - lngPad,
      maxLng: maxLng + lngPad,
    };
  }, [markers, userPos]);

  const toPercent = (lat: number, lng: number) => {
    const x = ((lng - bounds.minLng) / Math.max(0.001, bounds.maxLng - bounds.minLng)) * 100;
    const y = (1 - (lat - bounds.minLat) / Math.max(0.001, bounds.maxLat - bounds.minLat)) * 100;
    return {
      x: Math.max(4, Math.min(96, x)),
      y: Math.max(6, Math.min(90, y)),
    };
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-gradient-to-br from-slate-100 via-teal-50/40 to-slate-100 select-none">
      {/* Subtle coordinate grid */}
      <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none">
        {[20, 40, 60, 80].map((v) => (
          <React.Fragment key={v}>
            <line x1={v} y1={0} x2={v} y2={100} stroke="#cbd5e1" strokeWidth="0.2" strokeDasharray="1 1" />
            <line x1={0} y1={v} x2={100} y2={v} stroke="#cbd5e1" strokeWidth="0.2" strokeDasharray="1 1" />
          </React.Fragment>
        ))}
        {routeCoords && routeCoords.length >= 2 && (
          <polyline
            fill="none"
            stroke={isSosRoute ? '#be123c' : '#0284c7'}
            strokeWidth="0.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={routeCoords
              .map(([lat, lng]) => {
                const pt = toPercent(lat, lng);
                return `${pt.x},${pt.y}`;
              })
              .join(' ')}
          />
        )}
      </svg>

      {userPos && (() => {
        const pt = toPercent(userPos.lat, userPos.lng);
        return (
          <div
            style={{ left: `${pt.x}%`, top: `${pt.y}%` }}
            title="Reference Location"
            className="absolute z-10 -translate-x-1/2 -translate-y-1/2"
          >
            <span className="block h-3.5 w-3.5 rounded-full border-2 border-white bg-sky-600 shadow" />
          </div>
        );
      })()}

      {markers.map((h) => {
        const pt = toPercent(h.latitude, h.longitude);
        const palette = getPinPalette(h);
        const isSel = selected?.id === h.id;
        const isClinic = h.facility_category === 'clinic';
        return (
          <button
            key={h.id}
            type="button"
            onClick={() => onSelect(h)}
            title={`${h.name} (${h.pin_code})`}
            style={{ left: `${pt.x}%`, top: `${pt.y}%`, backgroundColor: palette.background, borderColor: isSel ? '#0f172a' : palette.borderColor }}
            className={`absolute -translate-x-1/2 -translate-y-1/2 flex items-center justify-center rounded-full border-2 text-[9px] font-bold text-white shadow transition-transform ${
              isSel ? 'z-30 h-7 w-7 scale-110 ring-2 ring-slate-900/20' : 'z-20 h-5 w-5 hover:scale-110'
            }`}
          >
            {isClinic ? '+' : 'H'}
          </button>
        );
      })}

      {/* Floating Info Card for Selected Facility */}
      {selected && (
        <div className="absolute right-3 top-3 z-30 max-w-[270px] rounded-xl border border-slate-200 bg-white/95 p-3 shadow-md backdrop-blur">
          <p className="font-mono text-[10px] font-semibold uppercase text-teal-700">
            {selected.facility_category === 'clinic' ? 'Clinic' : 'Hospital'} · {selected.zone || selected.district || selected.city}
            {selected.ward ? ` · Ward ${selected.ward}` : ''}
          </p>
          <p className="mt-0.5 text-xs font-bold text-slate-900">{selected.name}</p>
          <p className="mt-0.5 text-[11px] text-slate-600">
            {selected.address} · PIN {selected.pin_code}
          </p>
          <p className={`mt-1 text-[11px] font-semibold ${getPinPalette(selected).statusClass}`}>
            <BedDouble className="mr-1 inline h-3 w-3" />
            {getPinPalette(selected).statusText}
          </p>
          <a href={`tel:${selected.phone}`} className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 hover:underline">
            <Phone className="h-3 w-3" />
            <span>{selected.phone}</span>
          </a>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => onLocateAddress(selected)}
              className="rounded border border-slate-300 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-50"
            >
              Locate Address
            </button>
            <button
              type="button"
              onClick={() => onShowRoute(selected)}
              className="inline-flex items-center gap-1 rounded bg-teal-700 px-2 py-1 text-[10px] font-semibold text-white hover:bg-teal-800"
            >
              <Navigation className="h-2.5 w-2.5" />
              <span>Route</span>
            </button>
            {onBookAppointment && (
              <button
                type="button"
                onClick={() => onBookAppointment(selected)}
                className="inline-flex items-center gap-1 rounded border border-teal-700 bg-teal-50 px-2 py-1 text-[10px] font-semibold text-teal-800 hover:bg-teal-100"
              >
                <CalendarPlus className="h-2.5 w-2.5" />
                <span>Book</span>
              </button>
            )}
          </div>
        </div>
      )}

      <div className="pointer-events-none absolute right-3 bottom-3 rounded-lg border border-slate-200 bg-white/90 px-2.5 py-1 text-[10px] font-medium text-slate-600 shadow-sm">
        Chennai &amp; Thiruvallur Coordinate Locator (Google Maps ready)
      </div>
    </div>
  );
}

export function GoogleGeoCareMap(props: GoogleGeoCareMapProps) {
  const apiKey = String(import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();

  const visibleMarkers = useMemo(() => {
    const capped = props.facilities.slice(0, 65);
    if (props.selected && !capped.some((h) => h.id === props.selected!.id)) {
      return [props.selected, ...capped];
    }
    return capped;
  }, [props.facilities, props.selected]);

  if (!apiKey) {
    return (
      <div data-testid="geocare-map" className="relative h-[380px] sm:h-[480px] w-full bg-slate-100">
        <OfflineCoordinatePlotter {...props} />
      </div>
    );
  }

  return (
    <div data-testid="geocare-map" className="relative h-[380px] sm:h-[480px] w-full bg-slate-100">
      <APIProvider
        apiKey={apiKey}
        language="en"
        region="IN"
        libraries={['marker']}
      >
        <MapsApiStatusNotice>
          <GoogleMap
            mapId="DEMO_MAP_ID"
            defaultCenter={props.userPos || DEFAULT_CENTER}
            defaultZoom={11}
            gestureHandling="greedy"
            internalUsageAttributionIds={ATTRIBUTION_IDS}
            style={{ width: '100%', height: '100%' }}
          >
            {props.userPos && (
              <AdvancedMarker position={props.userPos} title="Reference / Searched Address" zIndex={40}>
                <div className="h-4 w-4 rounded-full border-2 border-white bg-sky-600 shadow-md ring-2 ring-sky-600/30" />
              </AdvancedMarker>
            )}

            {visibleMarkers.map((facility) => (
              <FacilityMarker
                key={facility.id}
                facility={facility}
                isSelected={props.selected?.id === facility.id}
                onSelect={props.onSelect}
                onShowRoute={props.onShowRoute}
                onLocateAddress={props.onLocateAddress}
                onBookAppointment={props.onBookAppointment}
              />
            ))}

            <MapViewportAndRouteController
              facilities={visibleMarkers}
              selected={props.selected}
              userPos={props.userPos}
              routeCoords={props.routeCoords}
              isSosRoute={props.isSosRoute}
              fitVersion={props.fitVersion}
            />
          </GoogleMap>
        </MapsApiStatusNotice>
      </APIProvider>
    </div>
  );
}
