import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateAdministrativePriorityScore,
  calculateSosRouteMetrics,
  classifyFacilityCategory,
  decodeGooglePolyline,
  findNearestEmergencyHospital,
  generateChennaiClinicPhone,
  getBedCapacityStatus,
  haversineDistanceKm,
  resolveChennaiCoordinates,
} from '../server/core/geocare';
import { CHENNAI_ZONE_CLINICS_DIRECTORY } from '../server/db/chennaiZoneClinicsData';
import { DISTRICT_HOSPITALS_DIRECTORY } from '../server/db/districtHospitalsData';
import { db, initializeDatabase } from '../server/db/database';

test('Haversine distance calculates Chennai to Vellore accurately (~130 km)', () => {
  const dist = haversineDistanceKm(13.0827, 80.2707, 12.9165, 79.1325);
  assert.ok(dist > 115 && dist < 140, `Expected ~125km, got ${dist}`);
  assert.equal(haversineDistanceKm(13.0, 80.0, 13.0, 80.0), 0);
});

test('Priority score ranks emergency higher than routine with configurable weights', () => {
  const routine = calculateAdministrativePriorityScore({
    urgencyCategory: 'Routine',
    waitMinutes: 15,
    emergencyFlag: false,
    resourceLevel: 1,
  });
  const emergency = calculateAdministrativePriorityScore({
    urgencyCategory: 'Emergency',
    waitMinutes: 20,
    emergencyFlag: true,
    resourceLevel: 3,
  });
  assert.ok(emergency > routine);
  assert.equal(routine, 32.5);
  assert.equal(emergency, 140);
});

test('District hospitals directory contains 54 Chennai and 54 Thiruvallur hospitals with valid PIN codes and coordinates', () => {
  const chennai = DISTRICT_HOSPITALS_DIRECTORY.filter((h) => h.district === 'Chennai');
  const thiruvallur = DISTRICT_HOSPITALS_DIRECTORY.filter((h) => h.district === 'Thiruvallur');
  assert.equal(chennai.length, 54);
  assert.equal(thiruvallur.length, 54);
  assert.equal(chennai.filter((h) => h.facility_type === 'Public').length, 19);
  assert.equal(chennai.filter((h) => h.facility_type === 'Private').length, 35);
  assert.equal(thiruvallur.filter((h) => h.facility_type === 'Public').length, 18);
  assert.equal(thiruvallur.filter((h) => h.facility_type === 'Private').length, 36);

  for (const h of DISTRICT_HOSPITALS_DIRECTORY) {
    assert.match(h.pin_code, /^\d{6}$/, `Invalid PIN code for ${h.name}: ${h.pin_code}`);
    assert.ok(h.latitude > 12.5 && h.latitude < 13.8, `Invalid latitude for ${h.name}`);
    assert.ok(h.longitude > 79.3 && h.longitude < 80.5, `Invalid longitude for ${h.name}`);
  }
});

test('Database initialization imports all 108 district hospitals plus Chennai Zone clinics and supports PIN and category queries', () => {
  initializeDatabase();
  const totalDir = (db.prepare("SELECT COUNT(*) as c FROM hospitals WHERE code LIKE 'CHN-PUB%' OR code LIKE 'CHN-PRV%' OR code LIKE 'TLR-%'").get() as { c: number }).c;
  assert.equal(totalDir, 108);

  const pin602001 = db.prepare('SELECT name FROM hospitals WHERE pin_code = ?').all('602001') as Array<{ name: string }>;
  assert.ok(pin602001.length >= 9, `Expected >= 9 Thiruvallur hospitals for PIN 602001, got ${pin602001.length}`);

  const pin600003 = db.prepare('SELECT name FROM hospitals WHERE pin_code = ?').all('600003') as Array<{ name: string }>;
  assert.ok(pin600003.some((h) => h.name.includes('Rajiv Gandhi')));

  const clinicsCount = (db.prepare("SELECT COUNT(*) as c FROM hospitals WHERE facility_category = 'clinic'").get() as { c: number }).c;
  assert.ok(clinicsCount >= 350, `Expected >= 350 clinics, got ${clinicsCount}`);

  const sampleClinic = db
    .prepare("SELECT id, name, phone, zone, ward, address FROM hospitals WHERE facility_category = 'clinic' AND name LIKE '%SUMITHIRA%'")
    .get() as { id: number; name: string; phone: string; zone: string; ward: string; address: string } | undefined;
  assert.ok(sampleClinic, 'Expected SUMITHIRA CLINIC to be seeded');
  assert.match(sampleClinic.phone, /^\+91-44-\d{4}-\d{4}$/);
  assert.equal(sampleClinic.zone, '01-Thiruvottyur');
  assert.equal(sampleClinic.ward, '001');

  const clinicDepts = db.prepare('SELECT COUNT(*) as c FROM departments WHERE hospital_id = ?').get(sampleClinic.id) as { c: number };
  assert.ok(clinicDepts.c >= 1, 'Expected clinic to have at least one department for appointment booking');
});

test('Quick SOS ignores non-emergency clinics and optimizes 5-minute route to nearest emergency hospital', () => {
  const candidates = [
    { id: 1, name: 'Outpatient Eye Clinic', latitude: 13.0827, longitude: 80.2708, emergency_available: 0 },
    { id: 2, name: 'RGGGH Emergency', latitude: 13.0805, longitude: 80.2785, emergency_available: 1 },
    { id: 3, name: 'Far Emergency', latitude: 13.1384, longitude: 79.9073, emergency_available: 1 },
  ];
  const nearest = findNearestEmergencyHospital(candidates, 13.0827, 80.2707);
  assert.ok(nearest);
  assert.equal(nearest.hospital.id, 2);
  assert.ok(nearest.distanceKm < 2);

  const metrics = calculateSosRouteMetrics({ distanceKm: 3.4, standardDurationMin: 11 });
  assert.equal(metrics.within_five_minutes, true);
  assert.ok(metrics.optimized_duration_min <= 5);
  assert.equal(metrics.target_window_min, 5);
});

test('Bed capacity status classifies available, limited, and full accurately and Quick SOS skips full hospitals when beds exist nearby', () => {
  const avail = getBedCapacityStatus(100, 40);
  assert.equal(avail.status, 'available');
  assert.equal(avail.occupiedBeds, 60);
  assert.equal(avail.occupancyPct, 60);

  const limited = getBedCapacityStatus(100, 10);
  assert.equal(limited.status, 'limited');

  const full = getBedCapacityStatus(120, 0);
  assert.equal(full.status, 'full');
  assert.equal(full.occupancyPct, 100);

  const candidates = [
    { id: 10, name: 'Full Nearest Emergency', latitude: 13.0828, longitude: 80.2708, emergency_available: 1, available_beds: 0 },
    { id: 11, name: 'Available Nearby Emergency', latitude: 13.085, longitude: 80.274, emergency_available: 1, available_beds: 22 },
  ];
  const nearestWithBeds = findNearestEmergencyHospital(candidates, 13.0827, 80.2707);
  assert.ok(nearestWithBeds);
  assert.equal(nearestWithBeds.hospital.id, 11);
});

test('Clinic categorization, Google polyline decoder, coordinate resolver, and phone formatter work deterministically', () => {
  assert.equal(classifyFacilityCategory('SUMITHIRA CLINIC'), 'clinic');
  assert.equal(classifyFacilityCategory('URBAN HEALTHPOST'), 'clinic');
  assert.equal(classifyFacilityCategory('SUGAM HOSPITAL'), 'hospital');
  assert.equal(classifyFacilityCategory('SANKARA NETHRALAYA'), 'hospital');

  const decoded = decodeGooglePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
  assert.equal(decoded.length, 3);
  assert.ok(Math.abs(decoded[0][0] - 38.5) < 0.001);
  assert.ok(Math.abs(decoded[0][1] - -120.2) < 0.001);
  assert.deepEqual(decodeGooglePolyline(''), []);

  const resolved = resolveChennaiCoordinates('01-Thiruvottyur', 'K.H. ROAD KATHIVAKKAM THALANKUPPAM 600057', 1);
  assert.equal(resolved.pinCode, '600057');
  assert.ok(resolved.latitude > 13.15 && resolved.latitude < 13.3);
  assert.ok(resolved.longitude > 80.2 && resolved.longitude < 80.4);

  const phone = generateChennaiClinicPhone(1, '001');
  assert.match(phone, /^\+91-44-\d{4}-\d{4}$/);

  assert.equal(CHENNAI_ZONE_CLINICS_DIRECTORY.length, 801);
  assert.equal(CHENNAI_ZONE_CLINICS_DIRECTORY.some((x) => x.name === 'TEST'), false);
});

