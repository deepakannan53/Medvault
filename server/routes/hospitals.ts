import { Router, type Response } from 'express';
import bcrypt from 'bcryptjs';
import multer from 'multer';
import * as XLSX from 'xlsx';
import { db, writeAuditLog, createNotification } from '../db/database';
import {
  calculateSosRouteMetrics,
  decodeGooglePolyline,
  findNearestEmergencyHospital,
  getBedCapacityStatus,
  haversineDistanceKm,
  resolveChennaiCoordinates,
} from '../core/geocare';
import { enforcePermission, requireAuth, type AuthenticatedRequest } from '../middleware/auth';

export const hospitalsRouter = Router();
const uploadMem = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

const capacityStreamClients = new Set<Response>();

function broadcastCapacityUpdate(payload: {
  hospitalId: number;
  total_beds: number;
  available_beds: number;
  capacity_status: 'available' | 'limited' | 'full';
  capacity_updated_at: string;
}) {
  const data = `event: capacity_updated\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of capacityStreamClients) {
    try {
      client.write(data);
    } catch {
      capacityStreamClients.delete(client);
    }
  }
}

hospitalsRouter.get('/geocare/capacity-stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(': connected\n\n');

  capacityStreamClients.add(res);
  const keepAlive = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(keepAlive);
      capacityStreamClients.delete(res);
    }
  }, 25000);
  keepAlive.unref?.();

  req.on('close', () => {
    clearInterval(keepAlive);
    capacityStreamClients.delete(res);
  });
});

const MAPS_SOLUTION_ID = 'gmp_mcp_codeassist_v1_aistudio';

function getGoogleMapsServerKey(): string {
  return String(process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
}

async function geocodeWithGoogleV4(addressQuery: string): Promise<{
  ok: true;
  lat: number;
  lng: number;
  display: string;
  placeId?: string;
} | {
  ok: false;
  quotaExceeded?: boolean;
  error?: string;
}> {
  const apiKey = getGoogleMapsServerKey();
  if (!apiKey) return { ok: false };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const encodedAddr = encodeURIComponent(addressQuery);
    const url = `https://geocode.googleapis.com/v4/geocode/address/${encodedAddr}?regionCode=in&languageCode=en&locationBias.rectangle.low.latitude=12.75&locationBias.rectangle.low.longitude=79.55&locationBias.rectangle.high.latitude=13.45&locationBias.rectangle.high.longitude=80.40`;
    const resp = await fetch(url, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'results.placeId,results.location,results.formattedAddress',
        'X-Goog-Maps-Solution-ID': MAPS_SOLUTION_ID,
      },
      signal: controller.signal,
    });
    clearTimeout(timer);

    const json = (await resp.json().catch(() => ({}))) as any;
    if (resp.status === 429 || json?.error?.status === 'RESOURCE_EXHAUSTED') {
      return {
        ok: false,
        quotaExceeded: true,
        error: json?.error?.message || 'Google Maps Geocoding API quota exceeded',
      };
    }

    const first = json?.results?.[0];
    if (resp.ok && first?.location?.latitude !== undefined && first?.location?.longitude !== undefined) {
      return {
        ok: true,
        lat: Number(first.location.latitude),
        lng: Number(first.location.longitude),
        display: String(first.formattedAddress || addressQuery),
        placeId: first.placeId ? String(first.placeId) : undefined,
      };
    }
    return { ok: false };
  } catch {
    return { ok: false };
  }
}

async function computeRouteWithGoogleRoutesApi(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number
): Promise<{
  ok: true;
  distance_km: number;
  duration_min: number;
  coordinates: [number, number][];
} | {
  ok: false;
  quotaExceeded?: boolean;
  error?: string;
}> {
  const apiKey = getGoogleMapsServerKey();
  if (!apiKey) return { ok: false };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const resp = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline',
        'X-Goog-Maps-Solution-ID': MAPS_SOLUTION_ID,
      },
      body: JSON.stringify({
        origin: { location: { latLng: { latitude: fromLat, longitude: fromLng } } },
        destination: { location: { latLng: { latitude: toLat, longitude: toLng } } },
        travelMode: 'DRIVE',
        routingPreference: 'TRAFFIC_AWARE',
        computeAlternativeRoutes: false,
        languageCode: 'en-IN',
        units: 'METRIC',
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    const json = (await resp.json().catch(() => ({}))) as any;
    if (resp.status === 429 || json?.error?.status === 'RESOURCE_EXHAUSTED') {
      return {
        ok: false,
        quotaExceeded: true,
        error: json?.error?.message || 'Google Maps Routes API quota exceeded',
      };
    }

    const route = json?.routes?.[0];
    if (resp.ok && route) {
      const distMeters = Number(route.distanceMeters || 0);
      const durSec = Number(String(route.duration || '0s').replace(/[^0-9.]/g, '')) || 0;
      const encoded = String(route.polyline?.encodedPolyline || '');
      const decoded = decodeGooglePolyline(encoded);
      return {
        ok: true,
        distance_km: Math.round((distMeters / 1000) * 100) / 100,
        duration_min: Math.max(1, Math.round(durSec / 60)),
        coordinates: decoded.length >= 2 ? decoded : [[fromLat, fromLng], [toLat, toLng]],
      };
    }
    return { ok: false };
  } catch {
    return { ok: false };
  }
}

// Public GeoCare hospital & clinic directory + search + PIN code + zone + distance
hospitalsRouter.get('/geocare/hospitals', (req, res) => {
  const { q, district, facility_type, category, zone, ward, city, area, pin_code, department, emergency, lat, lng } = req.query;
  const rows = db.prepare('SELECT * FROM hospitals ORDER BY id ASC').all() as Array<Record<string, any>>;

  const depts = db.prepare('SELECT * FROM departments').all() as Array<{
    id: number;
    hospital_id: number;
    name: string;
    floor: string;
    head_doctor: string;
  }>;

  const branches = db.prepare('SELECT hospital_id, COUNT(*) as c FROM hospital_branches GROUP BY hospital_id').all() as Array<{
    hospital_id: number;
    c: number;
  }>;

  const deptByHospital = new Map<number, typeof depts>();
  for (const d of depts) {
    const list = deptByHospital.get(d.hospital_id) || [];
    list.push(d);
    deptByHospital.set(d.hospital_id, list);
  }
  const branchCountByHospital = new Map<number, number>();
  for (const b of branches) {
    branchCountByHospital.set(b.hospital_id, b.c);
  }

  const zonesSet = new Set<string>();
  const allEnriched: Array<Record<string, any>> = rows.map((h) => {
    const hDepts = deptByHospital.get(h.id) || [];
    const branchCount = branchCountByHospital.get(h.id) || 1;
    const totalBeds = Number(h.total_beds ?? 100);
    const availableBeds = Number(h.available_beds ?? 40);
    const cap = getBedCapacityStatus(totalBeds, availableBeds);
    const zoneVal = String(h.zone || '');
    if (zoneVal) zonesSet.add(zoneVal);
    const dist =
      lat && lng && !Number.isNaN(Number(lat)) && !Number.isNaN(Number(lng))
        ? haversineDistanceKm(Number(lat), Number(lng), Number(h.latitude), Number(h.longitude))
        : undefined;
    return {
      ...h,
      facility_category: String(h.facility_category || 'hospital'),
      zone: zoneVal,
      ward: String(h.ward || ''),
      location_verified: Number(h.location_verified || 0),
      total_beds: cap.totalBeds,
      available_beds: cap.availableBeds,
      capacity_status: cap.status,
      branches_count: branchCount,
      departments: hDepts,
      distance_km: dist,
    };
  });

  let filtered = allEnriched;

  if (district && String(district).trim()) {
    const distTerm = String(district).trim().toLowerCase();
    filtered = filtered.filter(
      (h) =>
        String(h.district || '').toLowerCase().includes(distTerm) ||
        String(h.city || '').toLowerCase().includes(distTerm)
    );
  }
  if (zone && String(zone).trim()) {
    const zTerm = String(zone).trim().toLowerCase();
    filtered = filtered.filter((h) => String(h.zone || '').toLowerCase() === zTerm);
  }
  if (ward && String(ward).trim()) {
    const wTerm = String(ward).trim().toLowerCase();
    filtered = filtered.filter((h) => String(h.ward || '').toLowerCase().includes(wTerm));
  }
  if (facility_type && String(facility_type).trim()) {
    const ft = String(facility_type).trim().toLowerCase();
    filtered = filtered.filter((h) => String(h.facility_type || '').toLowerCase() === ft);
  }
  if (city && String(city).trim()) {
    const c = String(city).trim().toLowerCase();
    filtered = filtered.filter((h) => String(h.city || '').toLowerCase().includes(c));
  }
  if (area && String(area).trim()) {
    const a = String(area).trim().toLowerCase();
    filtered = filtered.filter((h) => String(h.area || '').toLowerCase().includes(a));
  }
  if (pin_code && String(pin_code).trim()) {
    const p = String(pin_code).trim();
    filtered = filtered.filter((h) => String(h.pin_code || '').includes(p));
  }
  if (department && String(department).trim()) {
    const dep = String(department).trim().toLowerCase();
    filtered = filtered.filter(
      (h) =>
        String(h.specialties || '').toLowerCase().includes(dep) ||
        h.departments.some((d: any) => d.name.toLowerCase().includes(dep))
    );
  }
  if (emergency === '1' || emergency === 'true') {
    filtered = filtered.filter((h) => Number(h.emergency_available) === 1);
  }

  let pinFallback = false;
  const rawQ = q ? String(q).trim() : '';
  const extractedPinMatch = rawQ.match(/\b(\d{3,6})\b/);
  const isPurePinPrefix = /^\d{3,6}$/.test(rawQ);

  if (rawQ) {
    const term = rawQ.toLowerCase();
    const qMatches = filtered.filter(
      (h) =>
        String(h.pin_code || '').includes(isPurePinPrefix ? rawQ : term) ||
        (extractedPinMatch ? String(h.pin_code || '').includes(extractedPinMatch[1]) : false) ||
        String(h.name || '').toLowerCase().includes(term) ||
        String(h.city || '').toLowerCase().includes(term) ||
        String(h.district || '').toLowerCase().includes(term) ||
        String(h.zone || '').toLowerCase().includes(term) ||
        String(h.ward || '').toLowerCase().includes(term) ||
        String(h.area || '').toLowerCase().includes(term) ||
        String(h.address || '').toLowerCase().includes(term) ||
        String(h.phone || '').toLowerCase().includes(term) ||
        String(h.specialties || '').toLowerCase().includes(term) ||
        String(h.facility_type || '').toLowerCase().includes(term) ||
        h.departments.some((d: any) => d.name.toLowerCase().includes(term))
    );

    if (qMatches.length > 0) {
      filtered = qMatches;
    } else if (/^\d{6}$/.test(rawQ) && lat && lng && !Number.isNaN(Number(lat)) && !Number.isNaN(Number(lng))) {
      pinFallback = true;
      filtered = filtered
        .filter((h) => h.distance_km === undefined || h.distance_km <= 25)
        .sort((a, b) => (a.distance_km ?? 9999) - (b.distance_km ?? 9999))
        .slice(0, 20);
    } else {
      filtered = [];
    }
  }

  const counts = {
    all: filtered.length,
    hospitals: filtered.filter((h) => h.facility_category !== 'clinic').length,
    clinics: filtered.filter((h) => h.facility_category === 'clinic').length,
  };

  if (category && String(category).trim() && String(category).trim() !== 'all') {
    const catTerm = String(category).trim().toLowerCase();
    filtered = filtered.filter((h) => String(h.facility_category || 'hospital').toLowerCase() === catTerm);
  }

  if (filtered.some((h) => h.distance_km !== undefined)) {
    filtered.sort((a, b) => (a.distance_km ?? 9999) - (b.distance_km ?? 9999));
  }

  const zones = Array.from(zonesSet).sort((a, b) => a.localeCompare(b));
  res.json({ hospitals: filtered, total: filtered.length, counts, zones, pinFallback });
});

// GeoCare Address / PIN / Area Geocoding proxy (Google Geocoding API v4 + local Chennai/Thiruvallur directory fallback)
hospitalsRouter.get('/geocare/geocode', async (req, res) => {
  const query = String(req.query.q || '').trim();
  if (!query) {
    res.status(400).json({ error: 'Search query required' });
    return;
  }

  const lower = query.toLowerCase();

  // 1. Check exact/prefix PIN code in our Chennai & Thiruvallur hospitals & clinics database
  const pinMatch = query.match(/\b(\d{3,6})\b/);
  if (pinMatch && /^\d{3,6}$/.test(query.replace(/\s+/g, ''))) {
    const pinPrefix = pinMatch[1];
    const matchedByPin = db
      .prepare('SELECT latitude, longitude, area, city, district, pin_code FROM hospitals WHERE pin_code LIKE ?')
      .all(`${pinPrefix}%`) as Array<{
      latitude: number;
      longitude: number;
      area: string;
      city: string;
      district: string;
      pin_code: string;
    }>;

    if (matchedByPin.length > 0) {
      const avgLat = matchedByPin.reduce((acc, r) => acc + r.latitude, 0) / matchedByPin.length;
      const avgLng = matchedByPin.reduce((acc, r) => acc + r.longitude, 0) / matchedByPin.length;
      const sample = matchedByPin[0];
      res.json({
        lat: Number(avgLat.toFixed(6)),
        lng: Number(avgLng.toFixed(6)),
        display: `PIN ${pinPrefix} — ${sample.area}, ${sample.district || sample.city} (${matchedByPin.length} ${
          matchedByPin.length === 1 ? 'facility' : 'facilities'
        })`,
        source: 'directory_pincode',
      });
      return;
    }
  }

  // 2. Try Google Maps Geocoding API v4 for street addresses / landmarks when configured
  const googleQuery = lower.includes('chennai') || lower.includes('thiruvallur') || lower.includes('india')
    ? query
    : `${query}, Chennai, Tamil Nadu, India`;
  const gResult = await geocodeWithGoogleV4(googleQuery);
  if (gResult.ok) {
    res.json({
      lat: gResult.lat,
      lng: gResult.lng,
      display: gResult.display,
      placeId: gResult.placeId,
      source: 'google_geocoding_v4',
    });
    return;
  }
  if (gResult.quotaExceeded) {
    res.status(429).json({ error: gResult.error || 'Google Maps quota exceeded', quotaExceeded: true });
    return;
  }

  // 3. Match district / zone / area / address keywords in local hospitals & clinics directory
  const matchedByPlace = db
    .prepare(
      'SELECT latitude, longitude, area, city, district FROM hospitals WHERE LOWER(area) LIKE ? OR LOWER(zone) LIKE ? OR LOWER(district) LIKE ? OR LOWER(city) LIKE ? OR LOWER(address) LIKE ? LIMIT 50'
    )
    .all(`%${lower}%`, `%${lower}%`, `%${lower}%`, `%${lower}%`, `%${lower}%`) as Array<{
    latitude: number;
    longitude: number;
    area: string;
    city: string;
    district: string;
  }>;

  if (matchedByPlace.length > 0) {
    const avgLat = matchedByPlace.reduce((acc, r) => acc + r.latitude, 0) / matchedByPlace.length;
    const avgLng = matchedByPlace.reduce((acc, r) => acc + r.longitude, 0) / matchedByPlace.length;
    const sample = matchedByPlace[0];
    res.json({
      lat: Number(avgLat.toFixed(6)),
      lng: Number(avgLng.toFixed(6)),
      display: `${query} — ${sample.area}, ${sample.district || sample.city}`,
      source: 'directory_area',
    });
    return;
  }

  // 4. Local Chennai / Tamil Nadu / PIN anchor fallback
  const resolved = resolveChennaiCoordinates('', query, 1);
  if (resolved.pinCode !== '600001' || lower.includes('chennai')) {
    res.json({
      lat: resolved.latitude,
      lng: resolved.longitude,
      display: `${resolved.area}, Chennai ${resolved.pinCode}`,
      source: 'chennai_address_locator',
    });
    return;
  }

  res.json({
    lat: 13.0827,
    lng: 80.2707,
    display: `${query} (Chennai Center reference)`,
    source: 'local_fallback',
  });
});

// Locate a specific clinic/hospital or free-text address using Google Geocoding API v4 (and cache coordinates)
hospitalsRouter.post('/geocare/locate-address', async (req, res) => {
  const hospitalId = req.body?.hospitalId ? Number(req.body.hospitalId) : null;
  const rawAddress = String(req.body?.address || req.body?.query || '').trim();

  let facility: Record<string, any> | undefined;
  if (hospitalId) {
    facility = db.prepare('SELECT * FROM hospitals WHERE id = ?').get(hospitalId) as Record<string, any> | undefined;
    if (!facility) {
      res.status(404).json({ error: 'Facility not found' });
      return;
    }
  }

  const lookupAddress =
    rawAddress ||
    [facility?.name, facility?.address, facility?.area, facility?.city || 'Chennai', facility?.pin_code, 'Tamil Nadu, India']
      .filter(Boolean)
      .join(', ');

  if (!lookupAddress) {
    res.status(400).json({ error: 'Address or hospitalId is required' });
    return;
  }

  const googleQuery = /chennai|thiruvallur|india|tamil nadu/i.test(lookupAddress)
    ? lookupAddress
    : `${lookupAddress}, Chennai, Tamil Nadu, India`;

  const gResult = await geocodeWithGoogleV4(googleQuery);
  if (gResult.ok) {
    if (facility) {
      db.prepare('UPDATE hospitals SET latitude = ?, longitude = ?, location_verified = 1 WHERE id = ?').run(
        gResult.lat,
        gResult.lng,
        facility.id
      );
    }
    res.json({
      lat: gResult.lat,
      lng: gResult.lng,
      display: gResult.display,
      placeId: gResult.placeId,
      verified: true,
      source: 'google_geocoding_v4',
    });
    return;
  }

  if (gResult.quotaExceeded) {
    res.status(429).json({ error: gResult.error || 'Google Maps quota exceeded', quotaExceeded: true });
    return;
  }

  // Fallback to deterministic Chennai zone/PIN address resolver
  if (facility) {
    res.json({
      lat: Number(facility.latitude),
      lng: Number(facility.longitude),
      display: `${facility.address}, ${facility.area}, ${facility.city} ${facility.pin_code}`,
      verified: Number(facility.location_verified || 0) === 1,
      source: 'directory_address_locator',
    });
    return;
  }

  const resolved = resolveChennaiCoordinates('', lookupAddress, 1);
  res.json({
    lat: resolved.latitude,
    lng: resolved.longitude,
    display: `${resolved.area}, Chennai ${resolved.pinCode}`,
    verified: false,
    source: 'chennai_address_locator',
  });
});

// GeoCare Route Proxy (Google Routes API computeRoutes with Haversine fallback)
hospitalsRouter.get('/geocare/route', async (req, res) => {
  const fromLat = Number(req.query.fromLat);
  const fromLng = Number(req.query.fromLng);
  const toLat = Number(req.query.toLat);
  const toLng = Number(req.query.toLng);

  if ([fromLat, fromLng, toLat, toLng].some((v) => Number.isNaN(v))) {
    res.status(400).json({ error: 'Valid fromLat, fromLng, toLat, toLng are required' });
    return;
  }

  const gRoute = await computeRouteWithGoogleRoutesApi(fromLat, fromLng, toLat, toLng);
  if (gRoute.ok) {
    res.json({
      distance_km: gRoute.distance_km,
      duration_min: gRoute.duration_min,
      coordinates: gRoute.coordinates,
      source: 'google_routes_api',
    });
    return;
  }
  if (gRoute.quotaExceeded) {
    res.status(429).json({ error: gRoute.error || 'Google Maps Routes quota exceeded', quotaExceeded: true });
    return;
  }

  const straightKm = haversineDistanceKm(fromLat, fromLng, toLat, toLng);
  res.json({
    distance_km: straightKm,
    duration_min: Math.max(4, Math.round((straightKm / 28) * 60)),
    coordinates: [
      [fromLat, fromLng],
      [toLat, toLng],
    ],
    source: 'haversine_fallback',
  });
});

// GeoCare Quick SOS: finds nearest emergency-ready hospital & computes 5-minute optimized route
hospitalsRouter.get('/geocare/quick-sos', async (req, res) => {
  const fromLat = req.query.fromLat !== undefined ? Number(req.query.fromLat) : 13.0827;
  const fromLng = req.query.fromLng !== undefined ? Number(req.query.fromLng) : 80.2707;

  if (Number.isNaN(fromLat) || Number.isNaN(fromLng)) {
    res.status(400).json({ error: 'Valid fromLat and fromLng coordinates are required' });
    return;
  }

  const emergencyRows = db
    .prepare('SELECT * FROM hospitals WHERE emergency_available = 1 ORDER BY id ASC')
    .all() as Array<Record<string, any>>;

  const nearest = findNearestEmergencyHospital(
    emergencyRows.map((r) => ({
      ...r,
      id: Number(r.id),
      name: String(r.name || ''),
      latitude: Number(r.latitude),
      longitude: Number(r.longitude),
      emergency_available: Number(r.emergency_available),
      available_beds: Number(r.available_beds ?? 0),
    })),
    fromLat,
    fromLng
  );

  if (!nearest) {
    res.status(404).json({ error: 'No emergency-ready hospitals found in directory' });
    return;
  }

  const target = nearest.hospital as Record<string, any>;
  const cap = getBedCapacityStatus(Number(target.total_beds ?? 100), Number(target.available_beds ?? 0));
  const depts = db.prepare('SELECT * FROM departments WHERE hospital_id = ?').all(target.id);
  const enrichedHospital = {
    ...target,
    total_beds: cap.totalBeds,
    available_beds: cap.availableBeds,
    capacity_status: cap.status,
    departments: depts,
    distance_km: nearest.distanceKm,
  };

  let routeDistanceKm = nearest.distanceKm;
  let standardDurationMin = Math.max(2, Math.round((nearest.distanceKm / 30) * 60));
  let coordinates: [number, number][] = [
    [fromLat, fromLng],
    [target.latitude, target.longitude],
  ];
  let source = 'sos_corridor_haversine';

  const gRoute = await computeRouteWithGoogleRoutesApi(fromLat, fromLng, target.latitude, target.longitude);
  if (gRoute.ok) {
    routeDistanceKm = gRoute.distance_km;
    standardDurationMin = gRoute.duration_min;
    coordinates = gRoute.coordinates;
    source = 'google_routes_sos_corridor';
  } else if (gRoute.quotaExceeded) {
    res.status(429).json({ error: gRoute.error || 'Google Maps Routes quota exceeded', quotaExceeded: true });
    return;
  }

  const metrics = calculateSosRouteMetrics({
    distanceKm: routeDistanceKm,
    standardDurationMin,
  });

  res.json({
    hospital: enrichedHospital,
    route: {
      ...metrics,
      coordinates,
      source,
    },
  });
});

// Create Hospital (Super Admin)
hospitalsRouter.post('/hospitals', requireAuth, enforcePermission('hospitals:manage'), (req: AuthenticatedRequest, res) => {
  const { code, name, city, area, pin_code, address, phone, email, latitude, longitude, emergency_available, total_beds, available_beds } =
    req.body || {};
  if (!code || !name || !city || !pin_code) {
    res.status(400).json({ error: 'Hospital code, name, city, and PIN code are required' });
    return;
  }

  const parsedTotal = total_beds !== undefined ? Math.floor(Number(total_beds)) : 100;
  const parsedAvail = available_beds !== undefined ? Math.floor(Number(available_beds)) : Math.min(parsedTotal, 45);
  if (Number.isNaN(parsedTotal) || parsedTotal < 1 || Number.isNaN(parsedAvail) || parsedAvail < 0 || parsedAvail > parsedTotal) {
    res.status(400).json({ error: 'Valid total_beds (>= 1) and available_beds (0 to total_beds) are required' });
    return;
  }

  const now = new Date().toISOString();
  try {
    const r = db
      .prepare(`
      INSERT INTO hospitals (code, name, city, area, pin_code, address, phone, email, latitude, longitude, emergency_available, accreditation, total_beds, available_beds, capacity_updated_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'MedVault Standard', ?, ?, ?, ?)
    `)
      .run(
        String(code).trim(),
        String(name).trim(),
        String(city).trim(),
        String(area || city).trim(),
        String(pin_code).trim(),
        String(address || `${area || ''}, ${city}`).trim(),
        String(phone || '+91-44-0000-0000'),
        String(email || 'info@medvault.in'),
        Number(latitude || 13.0827),
        Number(longitude || 80.2707),
        emergency_available ? 1 : 0,
        parsedTotal,
        parsedAvail,
        now,
        now
      );
    const hid = Number(r.lastInsertRowid);
    db.prepare('INSERT INTO hospital_branches (hospital_id, branch_name, area, city, phone, is_main) VALUES (?, ?, ?, ?, ?, 1)').run(
      hid,
      `${name} - Main`,
      String(area || city),
      String(city),
      String(phone || '+91-44-0000-0000')
    );
    writeAuditLog({
      actorId: req.actor!.userId,
      actorName: req.actor!.name,
      actorRole: req.actor!.role,
      hospitalId: hid,
      action: 'HOSPITAL_CREATED',
      resourceType: 'hospital',
      resourceId: String(hid),
      details: `Created hospital ${name} (${code}) with ${parsedAvail}/${parsedTotal} available beds`,
    });
    res.status(201).json({ id: hid });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to create hospital' });
  }
});

// Update Real-Time Hospital Bed Capacity (Super Admin / Assigned Hospital Admin)
hospitalsRouter.patch(
  '/hospitals/:hospitalId/capacity',
  requireAuth,
  enforcePermission('hospitals:manage', (req) => ({ targetHospitalId: Number(req.params.hospitalId) })),
  (req: AuthenticatedRequest, res) => {
    const hospitalId = Number(req.params.hospitalId);
    const hospital = db.prepare('SELECT id, name, total_beds, available_beds FROM hospitals WHERE id = ?').get(hospitalId) as
      | { id: number; name: string; total_beds: number; available_beds: number }
      | undefined;

    if (!hospital) {
      res.status(404).json({ error: 'Hospital not found' });
      return;
    }

    const totalBeds = req.body?.total_beds !== undefined ? Math.floor(Number(req.body.total_beds)) : Number(hospital.total_beds || 100);
    const availableBeds =
      req.body?.available_beds !== undefined ? Math.floor(Number(req.body.available_beds)) : Number(hospital.available_beds ?? 0);

    if (Number.isNaN(totalBeds) || totalBeds < 1 || totalBeds > 20000) {
      res.status(400).json({ error: 'total_beds must be a whole number between 1 and 20,000' });
      return;
    }
    if (Number.isNaN(availableBeds) || availableBeds < 0 || availableBeds > totalBeds) {
      res.status(400).json({ error: 'available_beds must be between 0 and total_beds' });
      return;
    }

    const now = new Date().toISOString();
    db.prepare('UPDATE hospitals SET total_beds = ?, available_beds = ?, capacity_updated_at = ? WHERE id = ?').run(
      totalBeds,
      availableBeds,
      now,
      hospitalId
    );

    const cap = getBedCapacityStatus(totalBeds, availableBeds);
    const payload = {
      hospitalId,
      total_beds: cap.totalBeds,
      available_beds: cap.availableBeds,
      capacity_status: cap.status,
      capacity_updated_at: now,
    };

    writeAuditLog({
      actorId: req.actor!.userId,
      actorName: req.actor!.name,
      actorRole: req.actor!.role,
      hospitalId,
      action: 'HOSPITAL_CAPACITY_UPDATED',
      resourceType: 'hospital',
      resourceId: String(hospitalId),
      details: `Updated ${hospital.name} bed capacity to ${cap.availableBeds}/${cap.totalBeds} (${cap.label})`,
    });

    req.app.locals.io?.emit('hospital:capacity_updated', payload);
    broadcastCapacityUpdate(payload);

    res.json({
      ok: true,
      hospital: {
        id: hospitalId,
        name: hospital.name,
        ...payload,
      },
    });
  }
);

// Add Department (Super Admin / Hospital Admin)
hospitalsRouter.post('/hospitals/:hospitalId/departments', requireAuth, enforcePermission('hospitals:manage', (req) => ({ targetHospitalId: Number(req.params.hospitalId) })), (req: AuthenticatedRequest, res) => {
  const hospitalId = Number(req.params.hospitalId);
  const { name, floor, head_doctor } = req.body || {};
  if (!name) {
    res.status(400).json({ error: 'Department name is required' });
    return;
  }
  const r = db.prepare('INSERT INTO departments (hospital_id, name, floor, head_doctor) VALUES (?, ?, ?, ?)').run(
    hospitalId,
    String(name).trim(),
    String(floor || 'Floor 1'),
    String(head_doctor || '')
  );
  res.status(201).json({ id: Number(r.lastInsertRowid) });
});

// List Doctors (available to authenticated users for booking/directory)
hospitalsRouter.get('/doctors', requireAuth, (req, res) => {
  const hospitalId = req.query.hospital_id ? Number(req.query.hospital_id) : null;
  const departmentId = req.query.department_id ? Number(req.query.department_id) : null;

  let query = `
    SELECT d.id, d.user_id, u.name, u.email, u.phone, d.hospital_id, h.name as hospital_name,
           d.department_id, dep.name as department_name, d.specialty, d.registration_no, d.experience_years
    FROM doctors d
    JOIN users u ON u.id = d.user_id
    JOIN hospitals h ON h.id = d.hospital_id
    LEFT JOIN departments dep ON dep.id = d.department_id
    WHERE u.status = 'active'
  `;
  const params: any[] = [];
  if (hospitalId) {
    query += ' AND d.hospital_id = ?';
    params.push(hospitalId);
  }
  if (departmentId) {
    query += ' AND d.department_id = ?';
    params.push(departmentId);
  }
  query += ' ORDER BY d.id ASC';

  const doctors = db.prepare(query).all(...params);
  res.json({ doctors });
});

// Register Doctor (Super Admin / Hospital Admin)
hospitalsRouter.post('/doctors', requireAuth, enforcePermission('users:manage_hospital', (req) => ({ targetHospitalId: Number(req.body?.hospital_id) })), (req: AuthenticatedRequest, res) => {
  const { name, email, phone, password, hospital_id, department_id, specialty, registration_no, experience_years } = req.body || {};
  if (!name || !email || !hospital_id || !specialty) {
    res.status(400).json({ error: 'Name, email, hospital, and specialty are required' });
    return;
  }
  const cleanEmail = String(email).trim().toLowerCase();
  if (db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(cleanEmail)) {
    res.status(409).json({ error: 'Email already exists' });
    return;
  }
  const now = new Date().toISOString();
  const hash = bcrypt.hashSync(String(password || 'DemoPass@123'), 10);
  const uRes = db
    .prepare("INSERT INTO users (name, email, phone, password_hash, role, status, hospital_id, language_pref, created_at) VALUES (?, ?, ?, ?, 'doctor', 'active', ?, 'en', ?)")
    .run(String(name).trim(), cleanEmail, String(phone || ''), hash, Number(hospital_id), now);
  const userId = Number(uRes.lastInsertRowid);
  const dRes = db
    .prepare('INSERT INTO doctors (user_id, hospital_id, department_id, specialty, registration_no, experience_years) VALUES (?, ?, ?, ?, ?, ?)')
    .run(userId, Number(hospital_id), department_id ? Number(department_id) : null, String(specialty), String(registration_no || `REG-${userId}`), Number(experience_years || 5));
  const doctorId = Number(dRes.lastInsertRowid);
  for (const slot of ['09:30 AM', '10:30 AM', '11:30 AM', '02:30 PM', '04:00 PM']) {
    db.prepare('INSERT INTO appointment_slots (doctor_id, slot_time, is_active) VALUES (?, ?, 1)').run(doctorId, slot);
  }

  writeAuditLog({
    actorId: req.actor!.userId,
    actorName: req.actor!.name,
    actorRole: req.actor!.role,
    hospitalId: Number(hospital_id),
    action: 'DOCTOR_REGISTERED',
    resourceType: 'doctor',
    resourceId: String(doctorId),
    details: `Registered ${name} (${specialty})`,
  });

  res.status(201).json({ id: doctorId, user_id: userId });
});

// Allocate Patient to Doctor
hospitalsRouter.post('/allocations', requireAuth, enforcePermission('patients:allocate'), (req: AuthenticatedRequest, res) => {
  const { doctor_id, patient_id, hospital_id, purpose } = req.body || {};
  if (!doctor_id || !patient_id) {
    res.status(400).json({ error: 'doctor_id and patient_id are required' });
    return;
  }
  const doc = db.prepare('SELECT user_id, hospital_id FROM doctors WHERE id = ?').get(Number(doctor_id)) as { user_id: number; hospital_id: number } | undefined;
  const pat = db.prepare('SELECT user_id, hospital_id FROM patients WHERE id = ?').get(Number(patient_id)) as { user_id: number; hospital_id: number } | undefined;
  if (!doc || !pat) {
    res.status(404).json({ error: 'Doctor or Patient not found' });
    return;
  }

  const hid = Number(hospital_id || doc.hospital_id);
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO doctor_patient_assignments (doctor_id, patient_id, hospital_id, purpose, status, assigned_at)
    VALUES (?, ?, ?, ?, 'active', ?)
    ON CONFLICT(doctor_id, patient_id) DO UPDATE SET status = 'active', purpose = excluded.purpose
  `).run(Number(doctor_id), Number(patient_id), hid, String(purpose || 'Consultation & Care'), now);

  // Ensure a chat conversation exists between this doctor and patient
  const existingConv = db
    .prepare(`
    SELECT c.id FROM conversations c
    JOIN conversation_members cm1 ON cm1.conversation_id = c.id AND cm1.user_id = ?
    JOIN conversation_members cm2 ON cm2.conversation_id = c.id AND cm2.user_id = ?
    LIMIT 1
  `)
    .get(doc.user_id, pat.user_id) as { id: number } | undefined;

  if (!existingConv) {
    const docUser = db.prepare('SELECT name FROM users WHERE id = ?').get(doc.user_id) as { name: string };
    const patUser = db.prepare('SELECT name FROM users WHERE id = ?').get(pat.user_id) as { name: string };
    const convRes = db
      .prepare('INSERT INTO conversations (title, patient_id, created_at) VALUES (?, ?, ?)')
      .run(`${docUser.name} — ${patUser.name}`, Number(patient_id), now);
    const cid = Number(convRes.lastInsertRowid);
    db.prepare('INSERT INTO conversation_members (conversation_id, user_id) VALUES (?, ?)').run(cid, doc.user_id);
    db.prepare('INSERT INTO conversation_members (conversation_id, user_id) VALUES (?, ?)').run(cid, pat.user_id);
  }

  writeAuditLog({
    actorId: req.actor!.userId,
    actorName: req.actor!.name,
    actorRole: req.actor!.role,
    patientId: Number(patient_id),
    hospitalId: hid,
    action: 'PATIENT_ALLOCATED',
    resourceType: 'assignment',
    resourceId: `${doctor_id}-${patient_id}`,
    details: `Allocated patient #${patient_id} to doctor #${doctor_id}`,
  });

  res.json({ ok: true });
});

// Download Bulk Patient Excel Template (exact 9 columns)
hospitalsRouter.get('/hospitals/patients/template', requireAuth, enforcePermission('patients:bulk_import'), (_req, res) => {
  const headers = [
    'Name',
    'Email',
    'Phone',
    'Date of Birth',
    'Gender',
    'Blood Group',
    'Address',
    'Emergency Contacts',
    'Hospital Code',
  ];
  const sampleRow = [
    'Meenakshi Sundaram',
    'meenakshi.demo@medvault.in',
    '+91-98400-77881',
    '1990-08-19',
    'Female',
    'AB+',
    '12 Besant Nagar, Chennai',
    'Suresh (+91-98400-77882)',
    'MV-CHE-01',
  ];
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([headers, sampleRow]);
  XLSX.utils.book_append_sheet(wb, ws, 'PatientsTemplate');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

  res.setHeader('Content-Disposition', 'attachment; filename="medvault_patient_import_template.xlsx"');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buf);
});

// Upload Bulk Patient Excel
hospitalsRouter.post('/hospitals/patients/bulk-import', requireAuth, enforcePermission('patients:bulk_import'), uploadMem.single('file'), (req: AuthenticatedRequest, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'Excel file (.xlsx/.xls/.csv) is required' });
    return;
  }

  const wb = XLSX.read(req.file.buffer, { type: 'buffer' });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

  const successful: Array<{ name: string; email: string; user_id: number; patient_id: number }> = [];
  const failed: Array<{ row: number; email: string; reason: string }> = [];
  const now = new Date().toISOString();
  const placeholderPass = bcrypt.hashSync(Math.random().toString(36), 10);

  rows.forEach((raw, idx) => {
    const rowNum = idx + 2;
    const name = String(raw['Name'] || '').trim();
    const email = String(raw['Email'] || '').trim().toLowerCase();
    const phone = String(raw['Phone'] || '').trim();
    const dob = String(raw['Date of Birth'] || '').trim();
    const gender = String(raw['Gender'] || '').trim();
    const blood = String(raw['Blood Group'] || '').trim();
    const address = String(raw['Address'] || '').trim();
    const emergency = String(raw['Emergency Contacts'] || '').trim();
    const hospCode = String(raw['Hospital Code'] || '').trim();

    if (!name || !email || !email.includes('@') || !hospCode) {
      failed.push({ row: rowNum, email: email || 'N/A', reason: 'Missing required Name, valid Email, or Hospital Code' });
      return;
    }

    const hosp = db.prepare('SELECT id FROM hospitals WHERE code = ?').get(hospCode) as { id: number } | undefined;
    if (!hosp) {
      failed.push({ row: rowNum, email, reason: `Unknown Hospital Code '${hospCode}'` });
      return;
    }

    if (db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(email)) {
      failed.push({ row: rowNum, email, reason: 'Email already registered' });
      return;
    }

    const uRes = db
      .prepare(`
      INSERT INTO users (name, email, phone, password_hash, role, status, hospital_id, language_pref, created_at)
      VALUES (?, ?, ?, ?, 'patient', 'pending_activation', ?, 'en', ?)
    `)
      .run(name, email, phone, placeholderPass, hosp.id, now);
    const uid = Number(uRes.lastInsertRowid);

    const pRes = db
      .prepare(`
      INSERT INTO patients (user_id, hospital_id, dob, gender, blood_group, address, emergency_contact, allergies, existing_conditions)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'Pending intake', 'Pending intake')
    `)
      .run(uid, hosp.id, dob, gender, blood, address, emergency);

    successful.push({ name, email, user_id: uid, patient_id: Number(pRes.lastInsertRowid) });
  });

  writeAuditLog({
    actorId: req.actor!.userId,
    actorName: req.actor!.name,
    actorRole: req.actor!.role,
    hospitalId: req.actor!.hospitalId,
    action: 'BULK_PATIENT_IMPORT',
    resourceType: 'patient_import',
    resourceId: `rows:${rows.length}`,
    details: `Imported ${successful.length} patients (pending_activation), ${failed.length} failed`,
  });

  res.json({ total: rows.length, successful, failed });
});

// List patients for admin allocation / activation (no clinical EHR notes exposed!)
hospitalsRouter.get('/hospitals/patients-directory', requireAuth, enforcePermission('users:manage_hospital'), (req: AuthenticatedRequest, res) => {
  const hospitalFilter = req.actor!.role === 'hospital_admin' && req.actor!.hospitalId ? req.actor!.hospitalId : null;
  let query = `
    SELECT p.id as patient_id, u.id as user_id, u.name, u.email, u.phone, u.status,
           p.hospital_id, h.code as hospital_code, h.name as hospital_name, p.blood_group, p.gender,
           (SELECT GROUP_CONCAT(d_u.name, ', ')
            FROM doctor_patient_assignments dpa
            JOIN doctors d ON d.id = dpa.doctor_id
            JOIN users d_u ON d_u.id = d.user_id
            WHERE dpa.patient_id = p.id AND dpa.status = 'active') as assigned_doctors
    FROM patients p
    JOIN users u ON u.id = p.user_id
    LEFT JOIN hospitals h ON h.id = p.hospital_id
  `;
  const params: any[] = [];
  if (hospitalFilter) {
    query += ' WHERE p.hospital_id = ?';
    params.push(hospitalFilter);
  }
  query += ' ORDER BY p.id DESC';
  const patients = db.prepare(query).all(...params);
  res.json({ patients });
});

// Admin triggers Activate -> sends 6-digit OTP
hospitalsRouter.post('/hospitals/patients/:userId/activate', requireAuth, enforcePermission('patients:activate'), (req: AuthenticatedRequest, res) => {
  const targetUserId = Number(req.params.userId);
  const user = db.prepare('SELECT id, name, email, status, hospital_id FROM users WHERE id = ?').get(targetUserId) as
    | { id: number; name: string; email: string; status: string; hospital_id: number | null }
    | undefined;

  if (!user) {
    res.status(404).json({ error: 'Patient user not found' });
    return;
  }

  const code = String(Math.floor(100000 + Math.random() * 900000));
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

  db.prepare(`
    INSERT INTO otp_verifications (user_id, email, otp_code, purpose, attempts, expires_at, last_sent_at, verified)
    VALUES (?, ?, ?, 'activation', 0, ?, ?, 0)
  `).run(user.id, user.email, code, expiresAt, now);

  writeAuditLog({
    actorId: req.actor!.userId,
    actorName: req.actor!.name,
    actorRole: req.actor!.role,
    hospitalId: user.hospital_id,
    action: 'PATIENT_OTP_SENT',
    resourceType: 'otp',
    resourceId: String(user.id),
    details: `Issued 6-digit activation OTP for ${user.email}`,
  });

  createNotification({
    userId: req.actor!.userId,
    title: 'Activation OTP Issued',
    message: `6-digit OTP generated for ${user.name} (${user.email})`,
    category: 'activation',
    targetTab: 'bulk_import',
  });

  res.json({
    ok: true,
    email: user.email,
    demoOtpPreview: code,
    expiresAt,
  });
});
