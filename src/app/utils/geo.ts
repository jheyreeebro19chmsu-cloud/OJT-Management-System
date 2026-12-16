import { parseTimeToMinutes, OFFICIAL_AM_START_MINS, OFFICIAL_AM_END_MINS, OFFICIAL_PM_START_MINS, OFFICIAL_PM_END_MINS } from './dtrTime.js';
export * from './dtrTime.js';

export const GEOFENCE_RADIUS_METERS = 40;
export const GEOFENCE_MIN_RADIUS_METERS = 40;

export function calculateDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000; // Earth's radius in meters
  const dLat = (lat2 - lat1) * (Math.PI / 180);
  const dLon = (lon2 - lon1) * (Math.PI / 180);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * (Math.PI / 180)) * Math.cos(lat2 * (Math.PI / 180)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Bounding box for Negros Occidental training area
 * Covers Bacolod, Talisay, Silay, Bago, Murcia, Binalbagan, Cadiz, Sagay, San Carlos, Kabankalan, Hinigaran, etc.
 */
export const NEGROS_OCCIDENTAL_BOUNDS = {
  minLat: 9.0,
  maxLat: 11.2,
  minLng: 122.3,
  maxLng: 123.7,
};

export function isWithinNegrosOccidental(lat?: number | null, lng?: number | null): boolean {
  if (lat == null || lng == null) return false;
  const numLat = Number(lat);
  const numLng = Number(lng);
  if (!Number.isFinite(numLat) || !Number.isFinite(numLng)) return false;
  return (
    numLat >= NEGROS_OCCIDENTAL_BOUNDS.minLat &&
    numLat <= NEGROS_OCCIDENTAL_BOUNDS.maxLat &&
    numLng >= NEGROS_OCCIDENTAL_BOUNDS.minLng &&
    numLng <= NEGROS_OCCIDENTAL_BOUNDS.maxLng
  );
}

export function isWithinGeofence(
  userLat: number,
  userLng: number,
  zoneLat: number,
  zoneLng: number,
  radiusMeters: number,
  accuracyMeters?: number
): boolean {
  const distance = calculateDistance(userLat, userLng, zoneLat, zoneLng);

  // If the measured coordinates are already within the target radius:
  if (distance <= radiusMeters) {
    // Reject only if reading is an excessively coarse IP-based fix (> 500m radius)
    if (typeof accuracyMeters === 'number' && accuracyMeters > 500) {
      return false;
    }
    return true;
  }

  // Account for structural building attenuation, indoor Wi-Fi/cellular triangulation, and GNSS sensor jitter
  // Allow a realistic sensor tolerance allowance (up to 25 meters, or 10m fallback)
  const accuracyAllowance = typeof accuracyMeters === 'number' && accuracyMeters > 0 ? Math.min(accuracyMeters, 25) : 10;
  const maxAllowedDistance = radiusMeters + accuracyAllowance;
  return distance <= maxAllowedDistance;
}

export function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)}m`;
  return `${(meters / 1000).toFixed(1)}km`;
}

// Real-time reverse geocoding via OpenStreetMap Nominatim
export async function reverseGeocode(lat: number, lng: number): Promise<string> {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`,
      {
        headers: {
          'Accept-Language': 'en',
          'User-Agent': 'OJT-Management-System/1.0',
        },
        signal: AbortSignal.timeout(5000),
      }
    );
    if (res.ok) {
      const data = await res.json();
      if (data?.display_name) {
        return data.display_name;
      }
      const addr = data?.address;
      if (addr) {
        const parts = [
          addr.road || addr.suburb || addr.neighbourhood,
          addr.village || addr.quarter || addr.city_district || addr.barangay,
          addr.city || addr.town || addr.municipality,
          addr.state || addr.province || addr.region,
          addr.country,
        ].filter(Boolean);
        if (parts.length > 0) return parts.join(', ');
      }
    }
  } catch (e) {
    console.warn('reverseGeocode failed:', e);
  }
  return `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
}

// Multi-tiered high-res GPS locator with browser & device location services (no IP fallback)
export function getCurrentLocation(options?: { highAccuracy?: boolean; timeout?: number; maximumAge?: number }): Promise<any> {
  const highAccuracy = options?.highAccuracy ?? true;
  const timeoutMs = options?.timeout ?? 15000;
  const maxAgeMs = options?.maximumAge ?? 10000;

  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      return reject(new Error('Geolocation is not supported by your browser. Please use a browser that supports GPS location.'));
    }

    // Step 0: Only check cached coordinates if caller explicitly allows cache (maxAgeMs > 0)
    if (maxAgeMs > 0) {
      try {
        const cached = localStorage.getItem('ojt_last_coords');
        if (cached) {
          const parsed = JSON.parse(cached);
          const age = Date.now() - (parsed.time || 0);
          if (parsed.lat && parsed.lng && age < maxAgeMs) {
            return resolve({
              coords: {
                latitude: parsed.lat,
                longitude: parsed.lng,
                accuracy: parsed.accuracy || 20,
              },
              timestamp: parsed.time || Date.now(),
            });
          }
        }
      } catch {}
    }

    // Step 1: Try high-accuracy device GPS (hardware GNSS / mobile sensor)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        try {
          localStorage.setItem('ojt_last_coords', JSON.stringify({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
            time: Date.now()
          }));
        } catch {}
        resolve(pos);
      },
      (err1) => {
        if (err1.code === 1) {
          // Permission denied explicitly by user
          return reject(err1);
        }

        // Step 2: Try standard network/Wi-Fi assisted geolocation
        navigator.geolocation.getCurrentPosition(
          (pos2) => {
            try {
              localStorage.setItem('ojt_last_coords', JSON.stringify({
                lat: pos2.coords.latitude,
                lng: pos2.coords.longitude,
                accuracy: pos2.coords.accuracy,
                time: Date.now()
              }));
            } catch {}
            resolve(pos2);
          },
          (err2) => {
            if (err2.code === 1) return reject(err2);

            // Step 3: Check cached coords only if caller permits cached results
            if (maxAgeMs > 0) {
              try {
                const cached = localStorage.getItem('ojt_last_coords');
                if (cached) {
                  const parsed = JSON.parse(cached);
                  const age = Date.now() - (parsed.time || 0);
                  if (parsed.lat && parsed.lng && age < 300000) {
                    return resolve({
                      coords: {
                        latitude: parsed.lat,
                        longitude: parsed.lng,
                        accuracy: parsed.accuracy || 25,
                      },
                      timestamp: parsed.time || Date.now(),
                    });
                  }
                }
              } catch {}
            }

            reject(err2);
          },
          { enableHighAccuracy: false, timeout: 8000, maximumAge: maxAgeMs > 0 ? 30000 : 0 }
        );
      },
      { enableHighAccuracy: highAccuracy, timeout: timeoutMs, maximumAge: maxAgeMs }
    );
  });
}

export function isGeolocationPositionError(err: unknown): err is any {
  return (
    typeof err === 'object' && err !== null && 'code' in err && typeof (err as { code?: unknown }).code === 'number'
  );
}

/**
 * Official Civil Service Form 48 / CHMSU DTTR Calendar Date:
 * Returns the exact local calendar date (YYYY-MM-DD, 12:00 AM – 11:59 PM)
 * so every attendance punch lands directly on the matching Day row of the active Monthly DTTR.
 */
export function getDTRSessionDate(date = new Date()): string {
  const targetDate = new Date(date);
  const y = targetDate.getFullYear();
  const m = String(targetDate.getMonth() + 1).padStart(2, '0');
  const d = String(targetDate.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatTime(time: string): string {
  if (!time) return '— —';
  if (time.includes('AM') || time.includes('PM')) return time;
  const parts = time.split(':');
  if (parts.length < 2) return time;
  const hours = Number(parts[0]);
  const minutes = Number(parts[1]);
  if (isNaN(hours) || isNaN(minutes)) return time;
  const period = hours >= 12 ? 'PM' : 'AM';
  const displayHours = hours % 12 || 12;
  return `${displayHours}:${String(minutes).padStart(2, '0')} ${period}`;
}

export function formatRenderedHours(hours?: number | null): string {
  const num = Number(hours);
  if (!Number.isFinite(num) || num <= 0) return '0';
  const rounded = Math.round(num * 100) / 100;
  return Number.isInteger(rounded)
    ? String(rounded)
    : rounded.toFixed(2).replace(/\.?0+$/, '');
}

/**
 * Computes late minutes against the official AM (8:00 AM) and PM (1:00 PM) schedule starts
 * using official DTR minute-level timestamps (HH:MM).
 */
export function calculateLateMinutes(
  amIn?: string,
  pmIn?: string,
  workStartTime = '08:00',
  isBridgePmIn = false
): number {
  const amStart = parseTimeToMinutes(workStartTime) ?? OFFICIAL_AM_START_MINS;
  const pmStart = OFFICIAL_PM_START_MINS;
  let lateMins = 0;

  const amInMin = parseTimeToMinutes(amIn);
  const pmInMin = parseTimeToMinutes(pmIn);

  if (amInMin !== null && amInMin > amStart && amInMin < OFFICIAL_AM_END_MINS) {
    lateMins += amInMin - amStart;
  }
  if (!isBridgePmIn && pmInMin !== null && pmInMin > pmStart && pmInMin < OFFICIAL_PM_END_MINS) {
    lateMins += pmInMin - pmStart;
  }

  return Math.max(0, Math.round(lateMins));
}

/**
 * Attendance evaluation:
 * - Official start: 08:00 AM (8:00am)
 * - Official end: 17:00 (5:00pm)
 * - Clock-in after 08:00 AM (or after lateThresholdMinutes) is marked 'late'.
 * - Clock-in after 17:00 (5:00 PM) is also strictly marked 'late'.
 */
export function getAttendanceStatus(
  timeIn: string,
  workStartTime = '08:00',
  lateThresholdMinutes = 0,
  isGeofenced = true
): 'present' | 'late' | 'offsite' {
  // If attendance was not recorded within the designated HTE geofence premises -> marked 'offsite'
  if (isGeofenced === false) {
    return 'offsite';
  }

  const inTotal = parseTimeToMinutes(timeIn);
  const startTotal = parseTimeToMinutes(workStartTime || '08:00') ?? 8 * 60;

  // Clock-in after late threshold -> marked late
  if (inTotal !== null && inTotal > startTotal + (Number(lateThresholdMinutes) || 0)) {
    return 'late';
  }

  return 'present';
}
