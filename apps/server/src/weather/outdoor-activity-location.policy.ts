import { isValidGpsCoordinate } from '@/importing/cross-source-activity-match.policy';
import {
  OUTDOOR_GPS_SPORT_DEFINITION_CODES,
  INDOOR_OR_VIRTUAL_FIT_SUB_SPORTS,
  VIRTUAL_PLATFORM_KEYWORDS,
  WATOPIA_GEOFENCE,
  hasBlockedFitSubSport,
  hasVirtualOrIndoorMetadata,
  isInsideWatopiaGeofence,
  type ActivityEnvironmentSourceCandidate,
} from '@/activity/indoor-virtual-activity.policy';

export {
  OUTDOOR_GPS_SPORT_DEFINITION_CODES,
  INDOOR_OR_VIRTUAL_FIT_SUB_SPORTS,
  VIRTUAL_PLATFORM_KEYWORDS,
  WATOPIA_GEOFENCE,
  isInsideWatopiaGeofence,
};

export const USER_LOCATION_TTL_MS = 7 * 86_400_000;
export const ACTIVITY_LOCATION_MAX_FUTURE_SKEW_MS = 10 * 60_000;
export const OUTDOOR_ACTIVITY_MIN_DISTANCE_METERS = 200;

export type OutdoorActivitySourceCandidate = ActivityEnvironmentSourceCandidate;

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
