import { isValidGpsCoordinate } from '@/importing/cross-source-activity-match.policy';

export const USER_LOCATION_TTL_MS = 7 * 86_400_000;
export const ACTIVITY_LOCATION_MAX_FUTURE_SKEW_MS = 10 * 60_000;
export const OUTDOOR_ACTIVITY_MIN_DISTANCE_METERS = 200;

/**
 * Layer 1: Outdoor endurance sport definition whitelist.
 * Indoor or predominantly indoor sports (INDOOR_CYCLING, TREADMILL_RUNNING,
 * POOL_SWIMMING, STRENGTH_TRAINING, ROWING, etc.) are excluded by design.
 */
export const OUTDOOR_GPS_SPORT_DEFINITION_CODES = new Set<string>([
  'ROAD_RUNNING',
  'TRAIL_RUNNING',
  'ROAD_CYCLING',
  'MOUNTAIN_BIKING',
  'GRAVEL_CYCLING',
  'E_BIKING',
  'OPEN_WATER_SWIMMING',
  'WALKING',
  'HIKING',
  'ALPINE_SKIING',
  'SNOWBOARDING',
]);

/**
 * Layer 2: FIT Profile raw `sub_sport` integer blacklist for indoor/virtual sessions.
 */
export const INDOOR_OR_VIRTUAL_FIT_SUB_SPORTS = new Set<number>([
  1, // treadmill
  5, // spin
  6, // indoor_cycling
  14, // indoor_rowing
  15, // elliptical
  16, // stair_climbing
  17, // lap_swimming
  19, // flexibility_training
  20, // strength_training
  27, // indoor_walking
  44, // indoor_snow
  45, // indoor_running
  58, // virtual_activity
]);

const INDOOR_OR_VIRTUAL_SUB_SPORT_NAMES = new Set<string>([
  'treadmill',
  'spin',
  'indoor_cycling',
  'indoor_rowing',
  'elliptical',
  'stair_climbing',
  'lap_swimming',
  'flexibility',
  'flexibility_training',
  'strength',
  'strength_training',
  'indoor_walking',
  'indoor_snow',
  'indoor_running',
  'virtual_activity',
  'virtual_ride',
  'virtual_run',
]);

/**
 * Layer 3: Case-insensitive keyword blacklist for virtual training platforms
 * and indoor trainers/ergometers that often inject synthetic WGS84 tracks.
 */
export const VIRTUAL_PLATFORM_KEYWORDS: readonly string[] = [
  'zwift',
  'rouvy',
  'mywhoosh',
  'peloton',
  'trainerroad',
  'bkool',
  'kinomap',
  'fulgaz',
  'onelap',
  'ictrainer',
  'virtupro',
  'indievelo',
  'trainingpeaks virtual',
  'wahoo systm',
  'sufferfest',
  'tacx training',
  'concept2',
  'ergdata',
  'ifit',
  'nordictrack',
  'technogym',
];

const VIRTUAL_RAW_SPORT_TYPES = new Set<string>([
  'virtualride',
  'virtualrun',
  'virtual_ride',
  'virtual_run',
  'virtualactivity',
  'virtual_activity',
]);

/**
 * Layer 4: Zwift Watopia synthetic island bounding box in the South Pacific.
 */
export const WATOPIA_GEOFENCE = {
  minLat: -12.0,
  maxLat: -11.4,
  minLng: 166.7,
  maxLng: 167.2,
} as const;

export type OutdoorActivitySourceCandidate = {
  metadata?: unknown;
  fileName?: string | null;
};

export type OutdoorActivityLocationCandidate = {
  id: number;
  state: number;
  mergedIntoActivityId?: number | null;
  processingStatus?: string | null;
  sportDefinitionCode?: string | null;
  subSport?: number | null;
  startLat?: number | null;
  startLng?: number | null;
  distance?: number | null;
  startTime?: Date | string | null;
  activitySources?: readonly OutdoorActivitySourceCandidate[];
};

export type OutdoorActivityLocationRejectionReason =
  | 'INACTIVE_OR_MERGED'
  | 'SPORT_NOT_OUTDOOR_WHITELISTED'
  | 'FIT_SUB_SPORT_BLOCKED'
  | 'VIRTUAL_OR_INDOOR_METADATA'
  | 'INVALID_GPS_COORDINATE'
  | 'VIRTUAL_GEOFENCE_WATOPIA'
  | 'DISTANCE_TOO_SHORT'
  | 'INVALID_OR_OUT_OF_WINDOW_START_TIME';

export type OutdoorActivityLocationDecision =
  | {
      eligible: true;
      activityId: number;
      latitude: number;
      longitude: number;
      observedAt: Date;
    }
  | {
      eligible: false;
      reason: OutdoorActivityLocationRejectionReason;
    };

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function normalizeToken(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.toLowerCase() : null;
}

function normalizeSubSportName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed
    .replace(/([a-z\d])([A-Z])/g, '$1_$2')
    .replace(/[\s-]+/g, '_')
    .toLowerCase();
}

function hasBlockedFitSubSport(
  subSport: number | null | undefined,
  sources: readonly OutdoorActivitySourceCandidate[] | undefined,
): boolean {
  if (
    typeof subSport === 'number' &&
    Number.isInteger(subSport) &&
    INDOOR_OR_VIRTUAL_FIT_SUB_SPORTS.has(subSport)
  ) {
    return true;
  }
  for (const source of sources ?? []) {
    const metadata = asRecord(source.metadata);
    if (!metadata) continue;
    const rawNumericCandidates = [
      metadata.trackswapSubSportRaw,
      metadata.subSport,
      metadata.sub_sport,
    ];
    for (const rawValue of rawNumericCandidates) {
      if (typeof rawValue === 'number' && Number.isInteger(rawValue)) {
        if (INDOOR_OR_VIRTUAL_FIT_SUB_SPORTS.has(rawValue)) return true;
      } else if (
        typeof rawValue === 'string' &&
        /^\d+$/.test(rawValue.trim())
      ) {
        const parsed = Number(rawValue.trim());
        if (INDOOR_OR_VIRTUAL_FIT_SUB_SPORTS.has(parsed)) return true;
      }
      const normalized = normalizeSubSportName(rawValue);
      if (normalized && INDOOR_OR_VIRTUAL_SUB_SPORT_NAMES.has(normalized)) {
        return true;
      }
    }
    const rawName = normalizeSubSportName(metadata.trackswapSubSport);
    if (rawName && INDOOR_OR_VIRTUAL_SUB_SPORT_NAMES.has(rawName)) {
      return true;
    }
  }
  return false;
}

function containsVirtualPlatformKeyword(text: string): boolean {
  const lower = text.toLowerCase();
  return VIRTUAL_PLATFORM_KEYWORDS.some((keyword) => lower.includes(keyword));
}

function hasVirtualOrIndoorMetadata(
  sources: readonly OutdoorActivitySourceCandidate[] | undefined,
): boolean {
  for (const source of sources ?? []) {
    if (
      typeof source.fileName === 'string' &&
      source.fileName.trim() &&
      containsVirtualPlatformKeyword(source.fileName)
    ) {
      return true;
    }
    const metadata = asRecord(source.metadata);
    if (!metadata) continue;
    const rawPayload = asRecord(metadata.rawPayload);
    const fitContext = asRecord(metadata.fitContext);

    if (
      metadata.trainer === true ||
      metadata.isIndoor === true ||
      rawPayload?.trainer === true ||
      rawPayload?.isIndoor === true
    ) {
      return true;
    }

    const sportTypeCandidates = [
      metadata.sportType,
      metadata.sport_type,
      rawPayload?.sport_type,
      rawPayload?.sportType,
      rawPayload?.type,
    ];
    for (const candidate of sportTypeCandidates) {
      const normalized = normalizeToken(candidate);
      if (normalized && VIRTUAL_RAW_SPORT_TYPES.has(normalized)) {
        return true;
      }
    }

    const textCandidates = [
      fitContext?.deviceName,
      fitContext?.manufacturer,
      fitContext?.product,
      metadata.deviceName,
      metadata.device_name,
      metadata.manufacturer,
      metadata.product,
      rawPayload?.device_name,
      rawPayload?.deviceName,
    ];
    for (const candidate of textCandidates) {
      if (
        typeof candidate === 'string' &&
        candidate.trim() &&
        containsVirtualPlatformKeyword(candidate)
      ) {
        return true;
      }
    }
  }
  return false;
}

export function isInsideWatopiaGeofence(lat: number, lng: number): boolean {
  return (
    lat >= WATOPIA_GEOFENCE.minLat &&
    lat <= WATOPIA_GEOFENCE.maxLat &&
    lng >= WATOPIA_GEOFENCE.minLng &&
    lng <= WATOPIA_GEOFENCE.maxLng
  );
}

/**
 * Evaluate whether an activity passes the 4-layer pure outdoor GPS funnel.
 * Pure function with zero Parquet/DuckDB/DB I/O.
 */
export function evaluateOutdoorActivityLocation(
  activity: OutdoorActivityLocationCandidate,
  now: Date = new Date(),
): OutdoorActivityLocationDecision {
  // Active, non-merged, READY check
  if (
    activity.state !== 1 ||
    activity.mergedIntoActivityId != null ||
    (activity.processingStatus != null && activity.processingStatus !== 'READY')
  ) {
    return { eligible: false, reason: 'INACTIVE_OR_MERGED' };
  }

  // Layer 1: Outdoor endurance sport definition whitelist
  const sportCode =
    typeof activity.sportDefinitionCode === 'string'
      ? activity.sportDefinitionCode.trim().toUpperCase()
      : '';
  if (!OUTDOOR_GPS_SPORT_DEFINITION_CODES.has(sportCode)) {
    return { eligible: false, reason: 'SPORT_NOT_OUTDOOR_WHITELISTED' };
  }

  // Layer 2: FIT sub_sport raw enum blacklist
  if (hasBlockedFitSubSport(activity.subSport, activity.activitySources)) {
    return { eligible: false, reason: 'FIT_SUB_SPORT_BLOCKED' };
  }

  // Layer 3: Device / source metadata virtual platform blacklist
  if (hasVirtualOrIndoorMetadata(activity.activitySources)) {
    return { eligible: false, reason: 'VIRTUAL_OR_INDOOR_METADATA' };
  }

  // Layer 4: GPS validity, Watopia geofence, distance threshold, and 7-day TTL window
  const lat = activity.startLat;
  const lng = activity.startLng;
  if (!isValidGpsCoordinate(lat, lng)) {
    return { eligible: false, reason: 'INVALID_GPS_COORDINATE' };
  }
  if (isInsideWatopiaGeofence(lat as number, lng as number)) {
    return { eligible: false, reason: 'VIRTUAL_GEOFENCE_WATOPIA' };
  }
  if (
    typeof activity.distance !== 'number' ||
    !Number.isFinite(activity.distance) ||
    activity.distance < OUTDOOR_ACTIVITY_MIN_DISTANCE_METERS
  ) {
    return { eligible: false, reason: 'DISTANCE_TOO_SHORT' };
  }

  const observedAt =
    activity.startTime instanceof Date
      ? activity.startTime
      : typeof activity.startTime === 'string'
        ? new Date(activity.startTime)
        : null;
  if (!observedAt || !Number.isFinite(observedAt.getTime())) {
    return { eligible: false, reason: 'INVALID_OR_OUT_OF_WINDOW_START_TIME' };
  }

  const observedMs = observedAt.getTime();
  const nowMs = now.getTime();
  if (
    observedMs > nowMs + ACTIVITY_LOCATION_MAX_FUTURE_SKEW_MS ||
    observedMs < nowMs - USER_LOCATION_TTL_MS
  ) {
    return { eligible: false, reason: 'INVALID_OR_OUT_OF_WINDOW_START_TIME' };
  }

  return {
    eligible: true,
    activityId: activity.id,
    latitude: lat as number,
    longitude: lng as number,
    observedAt,
  };
}
