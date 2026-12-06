export function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371; // Earth radius in km
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

export interface PriorityWeights {
  urgencyWeight: number;
  waitTimeWeight: number;
  emergencyBonus: number;
  resourceWeight: number;
}

export const DEFAULT_PRIORITY_WEIGHTS: PriorityWeights = {
  urgencyWeight: 20,
  waitTimeWeight: 0.5,
  emergencyBonus: 35,
  resourceWeight: 5,
};

export type UrgencyCategory = 'Routine' | 'Moderate' | 'High' | 'Emergency';

const URGENCY_BASE: Record<UrgencyCategory, number> = {
  Routine: 1,
  Moderate: 2,
  High: 3,
  Emergency: 4,
};

/**
 * Administrative queue prioritization score (BCGeo-inspired).
 * Clearly distinct from clinical diagnosis or medical triage;
 * final clinical decisions remain solely with qualified clinicians.
 */
export function calculateAdministrativePriorityScore(
  params: {
    urgencyCategory: UrgencyCategory;
    waitMinutes: number;
    emergencyFlag: boolean;
    resourceLevel: number; // 1-3
  },
  weights: PriorityWeights = DEFAULT_PRIORITY_WEIGHTS
): number {
  const urgencyFactor = URGENCY_BASE[params.urgencyCategory] ?? 1;
  const waitClamped = Math.max(0, Math.min(params.waitMinutes, 240));
  const resourceClamped = Math.max(1, Math.min(params.resourceLevel, 3));

  const score =
    urgencyFactor * weights.urgencyWeight +
    waitClamped * weights.waitTimeWeight +
    (params.emergencyFlag ? weights.emergencyBonus : 0) +
    resourceClamped * weights.resourceWeight;

  return Math.round(score * 10) / 10;
}

export type BedCapacityStatus = 'available' | 'limited' | 'full';

export function getBedCapacityStatus(
  totalBeds: number,
  availableBeds: number
): {
  status: BedCapacityStatus;
  totalBeds: number;
  availableBeds: number;
  occupiedBeds: number;
  occupancyPct: number;
  label: string;
} {
  const safeTotal = Math.max(0, Math.floor(Number.isFinite(totalBeds) ? totalBeds : 0));
  const rawAvailable = Math.max(0, Math.floor(Number.isFinite(availableBeds) ? availableBeds : 0));
  const safeAvailable = safeTotal > 0 ? Math.min(rawAvailable, safeTotal) : 0;
  const occupiedBeds = Math.max(0, safeTotal - safeAvailable);
  const occupancyPct = safeTotal > 0 ? Math.round((occupiedBeds / safeTotal) * 100) : 100;

  if (safeAvailable <= 0) {
    return {
      status: 'full',
      totalBeds: safeTotal,
      availableBeds: 0,
      occupiedBeds,
      occupancyPct: 100,
      label: 'Full',
    };
  }

  const ratio = safeTotal > 0 ? safeAvailable / safeTotal : 0;
  if (ratio <= 0.15) {
    return {
      status: 'limited',
      totalBeds: safeTotal,
      availableBeds: safeAvailable,
      occupiedBeds,
      occupancyPct,
      label: 'Limited Beds',
    };
  }

  return {
    status: 'available',
    totalBeds: safeTotal,
    availableBeds: safeAvailable,
    occupiedBeds,
    occupancyPct,
    label: 'Beds Available',
  };
}

export interface EmergencyHospitalCandidate {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  emergency_available: number;
  available_beds?: number;
}

export function findNearestEmergencyHospital<T extends EmergencyHospitalCandidate>(
  hospitals: T[],
  fromLat: number,
  fromLng: number
): { hospital: T; distanceKm: number } | null {
  const emergencyReady = hospitals.filter((h) => Number(h.emergency_available) === 1);
  if (emergencyReady.length === 0) return null;

  const withBeds = emergencyReady.filter((h) => h.available_beds === undefined || Number(h.available_beds) > 0);
  const pool = withBeds.length > 0 ? withBeds : emergencyReady;

  let best: T = pool[0];
  let bestDist = haversineDistanceKm(fromLat, fromLng, best.latitude, best.longitude);

  for (let i = 1; i < pool.length; i++) {
    const candidate = pool[i];
    const dist = haversineDistanceKm(fromLat, fromLng, candidate.latitude, candidate.longitude);
    if (dist < bestDist) {
      best = candidate;
      bestDist = dist;
    }
  }

  return { hospital: best, distanceKm: bestDist };
}

export function calculateSosRouteMetrics(params: {
  distanceKm: number;
  standardDurationMin: number;
}): {
  distance_km: number;
  standard_duration_min: number;
  optimized_duration_min: number;
  target_window_min: number;
  within_five_minutes: boolean;
} {
  // Emergency corridor optimization (~55 km/h priority green-corridor or 45% faster than standard urban traffic)
  const corridorEstimate = Math.max(1, Math.round((params.distanceKm / 55) * 60));
  const scaledStandard = Math.max(1, Math.round(params.standardDurationMin * 0.55));
  const rawOptimized = Math.min(corridorEstimate, scaledStandard);
  const optimized_duration_min = params.distanceKm <= 5 ? Math.min(5, Math.max(1, rawOptimized)) : Math.max(1, rawOptimized);

  return {
    distance_km: Math.round(params.distanceKm * 100) / 100,
    standard_duration_min: Math.max(1, Math.round(params.standardDurationMin)),
    optimized_duration_min,
    target_window_min: 5,
    within_five_minutes: optimized_duration_min <= 5,
  };
}

export type FacilityCategory = 'hospital' | 'clinic';

export function classifyFacilityCategory(name: string): FacilityCategory {
  const upper = String(name || '').toUpperCase();
  if (
    upper.includes('HOSPITAL') ||
    upper.includes('HOSPSITAL') ||
    upper.includes('RAJIV GANDHI GOVERNMENT GENERAL') ||
    upper.includes('KASTHURIBAI GANDHI') ||
    upper.includes('SANKARA NETHRALAYA') ||
    upper.includes('INSTITUTE') ||
    upper.includes('SANATORIUM')
  ) {
    return 'hospital';
  }
  return 'clinic';
}

export function decodeGooglePolyline(encoded: string): [number, number][] {
  if (!encoded || typeof encoded !== 'string') return [];
  const points: [number, number][] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte = 0;
    do {
      if (index >= encoded.length) return points;
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    const dLat = result & 1 ? ~(result >> 1) : result >> 1;
    lat += dLat;

    shift = 0;
    result = 0;
    do {
      if (index >= encoded.length) return points;
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    const dLng = result & 1 ? ~(result >> 1) : result >> 1;
    lng += dLng;

    points.push([Math.round((lat / 1e5) * 1e6) / 1e6, Math.round((lng / 1e5) * 1e6) / 1e6]);
  }
  return points;
}

interface ChennaiGeoAnchor {
  pinCode: string;
  area: string;
  lat: number;
  lng: number;
}

export const CHENNAI_PIN_ANCHORS: Record<string, { area: string; lat: number; lng: number }> = {
  '600001': { area: 'Parrys / George Town', lat: 13.0914, lng: 80.2877 },
  '600002': { area: 'Anna Salai / Chintadripet', lat: 13.0715, lng: 80.2704 },
  '600003': { area: 'Park Town', lat: 13.0818, lng: 80.2756 },
  '600004': { area: 'Mylapore', lat: 13.0338, lng: 80.2687 },
  '600005': { area: 'Triplicane', lat: 13.0588, lng: 80.2756 },
  '600006': { area: 'Greams Road / Thousand Lights', lat: 13.0631, lng: 80.2516 },
  '600007': { area: 'Vepery / Purasawalkam', lat: 13.0872, lng: 80.2584 },
  '600008': { area: 'Egmore', lat: 13.0732, lng: 80.2609 },
  '600010': { area: 'Kilpauk', lat: 13.0813, lng: 80.2414 },
  '600011': { area: 'Perambur', lat: 13.1121, lng: 80.2442 },
  '600012': { area: 'Perambur Barracks / Otteri', lat: 13.0972, lng: 80.2528 },
  '600013': { area: 'Royapuram', lat: 13.1135, lng: 80.2932 },
  '600014': { area: 'Royapettah', lat: 13.0543, lng: 80.2642 },
  '600015': { area: 'Saidapet', lat: 13.0213, lng: 80.2231 },
  '600016': { area: 'Alandur / St. Thomas Mount', lat: 13.0012, lng: 80.2008 },
  '600017': { area: 'T. Nagar', lat: 13.0418, lng: 80.2341 },
  '600018': { area: 'Teynampet / Alwarpet', lat: 13.0389, lng: 80.2517 },
  '600019': { area: 'Thiruvottiyur', lat: 13.1636, lng: 80.3005 },
  '600020': { area: 'Adyar', lat: 13.0064, lng: 80.2575 },
  '600021': { area: 'Washermenpet', lat: 13.1173, lng: 80.2816 },
  '600023': { area: 'Ayanavaram', lat: 13.0994, lng: 80.2329 },
  '600024': { area: 'Kodambakkam', lat: 13.0521, lng: 80.2255 },
  '600026': { area: 'Vadapalani', lat: 13.0500, lng: 80.2121 },
  '600028': { area: 'R.A. Puram / Mandaveli', lat: 13.0247, lng: 80.2633 },
  '600029': { area: 'Aminjikarai', lat: 13.0715, lng: 80.2226 },
  '600030': { area: 'Shenoy Nagar', lat: 13.0792, lng: 80.2275 },
  '600031': { area: 'Chetpet', lat: 13.0718, lng: 80.2412 },
  '600032': { area: 'Guindy', lat: 13.0067, lng: 80.2206 },
  '600033': { area: 'West Mambalam', lat: 13.0382, lng: 80.2274 },
  '600034': { area: 'Nungambakkam', lat: 13.0569, lng: 80.2425 },
  '600035': { area: 'Nandanam', lat: 13.0315, lng: 80.2407 },
  '600039': { area: 'Vyasarpadi', lat: 13.1194, lng: 80.2586 },
  '600040': { area: 'Anna Nagar', lat: 13.0850, lng: 80.2101 },
  '600041': { area: 'Thiruvanmiyur', lat: 12.9830, lng: 80.2594 },
  '600042': { area: 'Velachery', lat: 12.9815, lng: 80.2180 },
  '600049': { area: 'Villivakkam', lat: 13.1086, lng: 80.2089 },
  '600050': { area: 'Padi / Korattur', lat: 13.0972, lng: 80.1895 },
  '600053': { area: 'Ambattur', lat: 13.1143, lng: 80.1548 },
  '600057': { area: 'Ennore / Kathivakkam', lat: 13.2146, lng: 80.3204 },
  '600058': { area: 'Ambattur Industrial Estate', lat: 13.0981, lng: 80.1618 },
  '600060': { area: 'Madhavaram', lat: 13.1488, lng: 80.2306 },
  '600061': { area: 'Nanganallur', lat: 12.9811, lng: 80.1886 },
  '600068': { area: 'Manali', lat: 13.1665, lng: 80.2579 },
  '600078': { area: 'K.K. Nagar', lat: 13.0410, lng: 80.1994 },
  '600081': { area: 'Tondiarpet', lat: 13.1282, lng: 80.2879 },
  '600082': { area: 'Perambur / Thiru-Vi-Ka Nagar', lat: 13.1182, lng: 80.2345 },
  '600083': { area: 'Ashok Nagar', lat: 13.0373, lng: 80.2123 },
  '600084': { area: 'Purasawalkam / Kilpauk', lat: 13.0853, lng: 80.2535 },
  '600087': { area: 'Valasaravakkam', lat: 13.0403, lng: 80.1723 },
  '600088': { area: 'Adambakkam', lat: 12.9880, lng: 80.2047 },
  '600089': { area: 'Ramapuram', lat: 13.0317, lng: 80.1817 },
  '600090': { area: 'Besant Nagar', lat: 13.0002, lng: 80.2667 },
  '600091': { area: 'Madipakkam', lat: 12.9647, lng: 80.1961 },
  '600092': { area: 'Virugambakkam', lat: 13.0532, lng: 80.1921 },
  '600093': { area: 'Saligramam', lat: 13.0536, lng: 80.2016 },
  '600094': { area: 'Choolaimedu', lat: 13.0628, lng: 80.2255 },
  '600095': { area: 'Maduravoyal', lat: 13.0652, lng: 80.1636 },
  '600096': { area: 'Perungudi', lat: 12.9654, lng: 80.2461 },
  '600097': { area: 'Thoraipakkam', lat: 12.9385, lng: 80.2367 },
  '600099': { area: 'Kolathur', lat: 13.1240, lng: 80.2121 },
  '600100': { area: 'Pallikaranai', lat: 12.9349, lng: 80.2137 },
  '600101': { area: 'Anna Nagar West Extension', lat: 13.0954, lng: 80.1972 },
  '600102': { area: 'Anna Nagar East', lat: 13.0894, lng: 80.2215 },
  '600106': { area: 'Arumbakkam', lat: 13.0725, lng: 80.2116 },
  '600107': { area: 'Koyambedu', lat: 13.0694, lng: 80.1948 },
  '600110': { area: 'Kodungaiyur', lat: 13.1369, lng: 80.2471 },
  '600112': { area: 'Choolai', lat: 13.0921, lng: 80.2647 },
  '600113': { area: 'Taramani', lat: 12.9863, lng: 80.2432 },
  '600116': { area: 'Porur', lat: 13.0382, lng: 80.1565 },
  '600118': { area: 'Kodungaiyur East / MKB Nagar', lat: 13.1319, lng: 80.2562 },
  '600119': { area: 'Sholinganallur', lat: 12.9010, lng: 80.2279 },
};

const CHENNAI_ZONE_ANCHORS: Record<string, ChennaiGeoAnchor> = {
  '01-Thiruvottyur': { pinCode: '600019', area: 'Thiruvottiyur', lat: 13.1636, lng: 80.3005 },
  '02-Manali': { pinCode: '600068', area: 'Manali', lat: 13.1665, lng: 80.2579 },
  '03-Madhavaram': { pinCode: '600060', area: 'Madhavaram', lat: 13.1488, lng: 80.2306 },
  '04-Tondiarpet': { pinCode: '600081', area: 'Tondiarpet', lat: 13.1282, lng: 80.2879 },
  '05-Royapuram': { pinCode: '600013', area: 'Royapuram', lat: 13.1135, lng: 80.2932 },
  '06-Thiru-Vi-Ka Nagar': { pinCode: '600082', area: 'Thiru-Vi-Ka Nagar', lat: 13.1182, lng: 80.2345 },
  '07-Ambattur': { pinCode: '600053', area: 'Ambattur', lat: 13.1143, lng: 80.1548 },
  '08-Anna Nagar': { pinCode: '600040', area: 'Anna Nagar', lat: 13.0850, lng: 80.2101 },
  '08-Kodambakkam': { pinCode: '600017', area: 'T. Nagar / Kodambakkam', lat: 13.0418, lng: 80.2341 },
  '09-Teynampet': { pinCode: '600018', area: 'Teynampet', lat: 13.0389, lng: 80.2517 },
  '10-Kodambakkam': { pinCode: '600024', area: 'Kodambakkam', lat: 13.0521, lng: 80.2255 },
  '11-Valasaravakkam': { pinCode: '600087', area: 'Valasaravakkam', lat: 13.0403, lng: 80.1723 },
  '12-Alandur': { pinCode: '600016', area: 'Alandur', lat: 13.0012, lng: 80.2008 },
  '13-Adyar': { pinCode: '600020', area: 'Adyar', lat: 13.0064, lng: 80.2575 },
  '14-Perungudi': { pinCode: '600096', area: 'Perungudi', lat: 12.9654, lng: 80.2461 },
  '15-Cholinganallur': { pinCode: '600119', area: 'Sholinganallur', lat: 12.9010, lng: 80.2279 },
};

const CHENNAI_LOCALITY_KEYWORDS: Array<{ keyword: string; pinCode: string; area: string; lat: number; lng: number }> = [
  { keyword: 'KATHIVAKKAM', pinCode: '600057', area: 'Kathivakkam', lat: 13.2146, lng: 80.3204 },
  { keyword: 'ENNORE', pinCode: '600057', area: 'Ennore', lat: 13.2162, lng: 80.3231 },
  { keyword: 'THIRUVOTTIYUR', pinCode: '600019', area: 'Thiruvottiyur', lat: 13.1636, lng: 80.3005 },
  { keyword: 'MANALI', pinCode: '600068', area: 'Manali', lat: 13.1665, lng: 80.2579 },
  { keyword: 'MADHAVARAM', pinCode: '600060', area: 'Madhavaram', lat: 13.1488, lng: 80.2306 },
  { keyword: 'KOLATHUR', pinCode: '600099', area: 'Kolathur', lat: 13.1240, lng: 80.2121 },
  { keyword: 'KODUNGAIYUR', pinCode: '600118', area: 'Kodungaiyur', lat: 13.1319, lng: 80.2562 },
  { keyword: 'VYASARPADI', pinCode: '600039', area: 'Vyasarpadi', lat: 13.1194, lng: 80.2586 },
  { keyword: 'TONDIARPET', pinCode: '600081', area: 'Tondiarpet', lat: 13.1282, lng: 80.2879 },
  { keyword: 'WASHERMENPET', pinCode: '600021', area: 'Washermenpet', lat: 13.1173, lng: 80.2816 },
  { keyword: 'ROYAPURAM', pinCode: '600013', area: 'Royapuram', lat: 13.1135, lng: 80.2932 },
  { keyword: 'PERAMBUR', pinCode: '600011', area: 'Perambur', lat: 13.1121, lng: 80.2442 },
  { keyword: 'AYANAVARAM', pinCode: '600023', area: 'Ayanavaram', lat: 13.0994, lng: 80.2329 },
  { keyword: 'VILLIVAKKAM', pinCode: '600049', area: 'Villivakkam', lat: 13.1086, lng: 80.2089 },
  { keyword: 'KORATTUR', pinCode: '600050', area: 'Korattur', lat: 13.1112, lng: 80.1844 },
  { keyword: 'AMBATTUR', pinCode: '600053', area: 'Ambattur', lat: 13.1143, lng: 80.1548 },
  { keyword: 'ANNA NAGAR', pinCode: '600040', area: 'Anna Nagar', lat: 13.0850, lng: 80.2101 },
  { keyword: 'KILPAUK', pinCode: '600010', area: 'Kilpauk', lat: 13.0813, lng: 80.2414 },
  { keyword: 'EGMORE', pinCode: '600008', area: 'Egmore', lat: 13.0732, lng: 80.2609 },
  { keyword: 'NUNGAMBAKKAM', pinCode: '600034', area: 'Nungambakkam', lat: 13.0569, lng: 80.2425 },
  { keyword: 'MYLAPORE', pinCode: '600004', area: 'Mylapore', lat: 13.0338, lng: 80.2687 },
  { keyword: 'TRIPLICANE', pinCode: '600005', area: 'Triplicane', lat: 13.0588, lng: 80.2756 },
  { keyword: 'ROYAPETTAH', pinCode: '600014', area: 'Royapettah', lat: 13.0543, lng: 80.2642 },
  { keyword: 'TEYNAMPET', pinCode: '600018', area: 'Teynampet', lat: 13.0389, lng: 80.2517 },
  { keyword: 'T.NAGAR', pinCode: '600017', area: 'T. Nagar', lat: 13.0418, lng: 80.2341 },
  { keyword: 'T. NAGAR', pinCode: '600017', area: 'T. Nagar', lat: 13.0418, lng: 80.2341 },
  { keyword: 'KODAMBAKKAM', pinCode: '600024', area: 'Kodambakkam', lat: 13.0521, lng: 80.2255 },
  { keyword: 'VADAPALANI', pinCode: '600026', area: 'Vadapalani', lat: 13.0500, lng: 80.2121 },
  { keyword: 'ASHOK NAGAR', pinCode: '600083', area: 'Ashok Nagar', lat: 13.0373, lng: 80.2123 },
  { keyword: 'K.K. NAGAR', pinCode: '600078', area: 'K.K. Nagar', lat: 13.0410, lng: 80.1994 },
  { keyword: 'VALASARAVAKKAM', pinCode: '600087', area: 'Valasaravakkam', lat: 13.0403, lng: 80.1723 },
  { keyword: 'PORUR', pinCode: '600116', area: 'Porur', lat: 13.0382, lng: 80.1565 },
  { keyword: 'RAMAPURAM', pinCode: '600089', area: 'Ramapuram', lat: 13.0317, lng: 80.1817 },
  { keyword: 'VIRUGAMBAKKAM', pinCode: '600092', area: 'Virugambakkam', lat: 13.0532, lng: 80.1921 },
  { keyword: 'SALIGRAMAM', pinCode: '600093', area: 'Saligramam', lat: 13.0536, lng: 80.2016 },
  { keyword: 'ALANDUR', pinCode: '600016', area: 'Alandur', lat: 13.0012, lng: 80.2008 },
  { keyword: 'NANGANALLUR', pinCode: '600061', area: 'Nanganallur', lat: 12.9811, lng: 80.1886 },
  { keyword: 'SAIDAPET', pinCode: '600015', area: 'Saidapet', lat: 13.0213, lng: 80.2231 },
  { keyword: 'GUINDY', pinCode: '600032', area: 'Guindy', lat: 13.0067, lng: 80.2206 },
  { keyword: 'ADYAR', pinCode: '600020', area: 'Adyar', lat: 13.0064, lng: 80.2575 },
  { keyword: 'BESANT NAGAR', pinCode: '600090', area: 'Besant Nagar', lat: 13.0002, lng: 80.2667 },
  { keyword: 'THIRUVANMIYUR', pinCode: '600041', area: 'Thiruvanmiyur', lat: 12.9830, lng: 80.2594 },
  { keyword: 'VELACHERY', pinCode: '600042', area: 'Velachery', lat: 12.9815, lng: 80.2180 },
  { keyword: 'PERUNGUDI', pinCode: '600096', area: 'Perungudi', lat: 12.9654, lng: 80.2461 },
  { keyword: 'MADIPAKKAM', pinCode: '600091', area: 'Madipakkam', lat: 12.9647, lng: 80.1961 },
  { keyword: 'PALLIKARANAI', pinCode: '600100', area: 'Pallikaranai', lat: 12.9349, lng: 80.2137 },
  { keyword: 'SHOLINGANALLUR', pinCode: '600119', area: 'Sholinganallur', lat: 12.9010, lng: 80.2279 },
  { keyword: 'CHOLINGANALLUR', pinCode: '600119', area: 'Sholinganallur', lat: 12.9010, lng: 80.2279 },
];

export function resolveChennaiCoordinates(
  zone: string,
  address: string,
  slno: number
): { pinCode: string; area: string; latitude: number; longitude: number } {
  const upperAddr = String(address || '').toUpperCase();
  const zoneAnchor = CHENNAI_ZONE_ANCHORS[zone] || {
    pinCode: '600001',
    area: zone.replace(/^\d+-/, '') || 'Chennai',
    lat: 13.0827,
    lng: 80.2707,
  };

  let pinCode = zoneAnchor.pinCode;
  let area = zoneAnchor.area;
  let baseLat = zoneAnchor.lat;
  let baseLng = zoneAnchor.lng;

  const pinMatch = upperAddr.match(/\b(60\d{4})\b/);
  if (pinMatch) {
    pinCode = pinMatch[1];
    const pinAnchor = CHENNAI_PIN_ANCHORS[pinCode];
    if (pinAnchor) {
      area = pinAnchor.area;
      baseLat = pinAnchor.lat;
      baseLng = pinAnchor.lng;
    }
  } else {
    const locMatch = CHENNAI_LOCALITY_KEYWORDS.find((k) => upperAddr.includes(k.keyword));
    if (locMatch) {
      pinCode = locMatch.pinCode;
      area = locMatch.area;
      baseLat = locMatch.lat;
      baseLng = locMatch.lng;
    }
  }

  // Deterministic micro-offset (~250m grid) so co-located clinics/hospitals stay distinct on Google Maps
  const angle = ((slno * 137.508) % 360) * (Math.PI / 180);
  const radius = 0.0012 + ((slno % 7) * 0.00055);
  const latitude = Math.round((baseLat + Math.cos(angle) * radius) * 1e6) / 1e6;
  const longitude = Math.round((baseLng + Math.sin(angle) * radius) * 1e6) / 1e6;

  return { pinCode, area, latitude, longitude };
}

export function generateChennaiClinicPhone(slno: number, ward: string): string {
  const wardNum = parseInt(String(ward || '1').replace(/\D/g, ''), 10) || 1;
  const blockA = 2200 + ((wardNum * 17 + slno * 3) % 699);
  const blockB = 1000 + ((slno * 73 + wardNum * 19) % 8999);
  return `+91-44-${String(blockA).padStart(4, '0')}-${String(blockB).padStart(4, '0')}`;
}


