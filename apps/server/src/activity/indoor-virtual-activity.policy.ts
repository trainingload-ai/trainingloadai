import { isValidGpsCoordinate } from '@/importing/cross-source-activity-match.policy';

export type ActivityEnvironment = 'OUTDOOR' | 'INDOOR' | 'VIRTUAL';

export type ActivityEnvironmentClassification = {
  environment: ActivityEnvironment;
  isIndoorOrVirtual: boolean;
  environmentSignals: string[];
};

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

export const VIRTUAL_SPORT_DEFINITION_CODES = new Set<string>([
  'VIRTUAL_CYCLING',
  'VIRTUAL_RUNNING',
  'VIRTUAL_RIDE',
  'VIRTUAL_RUN',
  'VIRTUAL_ACTIVITY',
]);

export const INDOOR_SPORT_DEFINITION_CODES = new Set<string>([
  'INDOOR_CYCLING',
  'SPINNING',
  'TREADMILL_RUNNING',
  'INDOOR_RUNNING',
  'INDOOR_WALKING',
  'POOL_SWIMMING',
  'LAP_SWIMMING',
  'STRENGTH_TRAINING',
  'WEIGHT_TRAINING',
  'FUNCTIONAL_STRENGTH_TRAINING',
  'CORE_TRAINING',
  'STRENGTH',
  'STRETCHING',
  'FLEXIBILITY_TRAINING',
  'MOBILITY',
  'YOGA',
  'PILATES',
  'HIIT',
  'ELLIPTICAL',
  'STAIR_CLIMBING',
  'ROWING',
  'INDOOR_ROWING',
  'INDOOR_SNOW',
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

export const VIRTUAL_FIT_SUB_SPORTS = new Set<number>([58]);

export const INDOOR_OR_VIRTUAL_SUB_SPORT_NAMES = new Set<string>([
  'treadmill',
  'treadmill_running',
  'spin',
  'indoor_cycling',
  'indoor_bike',
  'indoor_ride',
  'indoor_rowing',
  'elliptical',
  'stair_climbing',
  'lap_swimming',
  'pool_swimming',
  'flexibility',
  'flexibility_training',
  'strength',
  'strength_training',
  'indoor_walking',
  'indoor_snow',
  'indoor_running',
  'indoor_run',
  'virtual_activity',
  'virtual_ride',
  'virtual_run',
  'virtual_cycling',
  'virtual_running',
]);

export const VIRTUAL_SUB_SPORT_NAMES = new Set<string>([
  'virtual_activity',
  'virtual_ride',
  'virtual_run',
  'virtual_cycling',
  'virtual_running',
]);

/**
 * Layer 3: Case-insensitive keyword blacklist for virtual training platforms
 * and indoor trainers/ergometers that often inject synthetic WGS84 tracks.
 */
export const VIRTUAL_PLATFORM_KEYWORDS: readonly string[] = [
  'zwift',
  'rouvy',
  'mywhoosh',
  'incyclist',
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
  'wahoo rgt',
  'rgt cycling',
  'sufferfest',
  'tacx training',
  'bigringvr',
  'my e-training',
  'myetraining',
  '顽鹿竞技',
  'concept2',
  'ergdata',
  'ifit',
  'nordictrack',
  'technogym',
];

export const VIRTUAL_RAW_SPORT_TYPES = new Set<string>([
  'virtualride',
  'virtualrun',
  'virtual_ride',
  'virtual_run',
  'virtualcycling',
  'virtual_cycling',
  'virtualrunning',
  'virtual_running',
  'virtualactivity',
  'virtual_activity',
]);

/**
 * Strict title prefix fallback for legacy imports lacking device/sub_sport metadata
 * (e.g. "Zwift - Recovery Ride", "MyWhoosh: Tempo", or "Incyclist Ride: MG - Hoensbroek").
 */
const VIRTUAL_ACTIVITY_NAME_PREFIX_RE =
  /^\s*(zwift|rouvy|mywhoosh|incyclist|fulgaz|indievelo|bkool|kinomap|onelap|trainerroad|trainingpeaks\s+virtual|wahoo\s+rgt|bigringvr)(?:\s+(?:ride|run|cycling|virtual))?\b(?:\s*[-–:|/]|$)/i;

/**
 * Layer 4: Zwift Watopia synthetic island bounding box in the South Pacific.
 */
export const WATOPIA_GEOFENCE = {
  minLat: -12.0,
  maxLat: -11.4,
  minLng: 166.7,
  maxLng: 167.2,
} as const;

export type ActivityEnvironmentSourceCandidate = {
  metadata?: unknown;
  fileName?: string | null;
};

export type ActivityEnvironmentCandidate = {
  sportType?: string | null;
  sportDefinitionCode?: string | null;
  subSport?: number | null;
  subSportName?: string | number | null;
  activityName?: string | null;
  startLat?: number | null;
  startLng?: number | null;
  fileName?: string | null;
  metadata?: unknown;
  activitySources?: readonly ActivityEnvironmentSourceCandidate[];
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

export function normalizeSubSportName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed
    .replace(/([a-z\d])([A-Z])/g, '$1_$2')
    .replace(/[\s-]+/g, '_')
    .toLowerCase();
}

export function findVirtualPlatformKeyword(text: string): string | null {
  const lower = text.toLowerCase();
  for (const keyword of VIRTUAL_PLATFORM_KEYWORDS) {
    if (lower.includes(keyword)) return keyword;
  }
  return null;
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
 * Extract normalized indoor/virtual metadata (`trainer`, `deviceName`,
 * `providerSportType`) from upstream provider records (Intervals.icu, Strava,
 * Garmin summary payloads) so every import adapter feeds identical signals into
 * `classifyActivityEnvironment`.
 */
export function extractProviderEnvironmentMetadata(raw: unknown): {
  trainer?: boolean;
  deviceName?: string;
  device_name?: string;
  providerSportType?: string;
} {
  const rec = asRecord(raw);
  if (!rec) return {};
  const result: {
    trainer?: boolean;
    deviceName?: string;
    device_name?: string;
    providerSportType?: string;
  } = {};

  if (
    typeof rec.trainer === 'boolean' ||
    rec.trainer === 0 ||
    rec.trainer === 1
  ) {
    result.trainer = Boolean(rec.trainer);
  }
  const rawDevice =
    typeof rec.device_name === 'string'
      ? rec.device_name
      : typeof rec.deviceName === 'string'
        ? rec.deviceName
        : undefined;
  const normalizedDevice = rawDevice?.trim();
  if (normalizedDevice) {
    result.deviceName = normalizedDevice;
    result.device_name = normalizedDevice;
  }
  const rawSport =
    typeof rec.sport_type === 'string'
      ? rec.sport_type
      : typeof rec.sportType === 'string'
        ? rec.sportType
        : typeof rec.activityType === 'string'
          ? rec.activityType
          : typeof rec.type === 'string'
            ? rec.type
            : undefined;
  const normalizedSport = rawSport?.trim();
  if (normalizedSport) {
    result.providerSportType = normalizedSport;
  }
  return result;
}

function collectSources(
  candidate: ActivityEnvironmentCandidate,
): ActivityEnvironmentSourceCandidate[] {
  const list: ActivityEnvironmentSourceCandidate[] = [];
  if (candidate.metadata !== undefined || candidate.fileName !== undefined) {
    list.push({
      metadata: candidate.metadata,
      fileName: candidate.fileName,
    });
  }
  if (candidate.activitySources?.length) {
    list.push(...candidate.activitySources);
  }
  return list;
}

export function hasBlockedFitSubSport(
  subSport: number | null | undefined,
  sources: readonly ActivityEnvironmentSourceCandidate[] | undefined,
  subSportName?: string | number | null,
): boolean {
  const inspected = inspectFitSubSportSignals(subSport, sources, subSportName);
  return (
    inspected.indoorSignals.length > 0 || inspected.virtualSignals.length > 0
  );
}

function inspectFitSubSportSignals(
  subSport: number | null | undefined,
  sources: readonly ActivityEnvironmentSourceCandidate[] | undefined,
  subSportName?: string | number | null,
): { indoorSignals: string[]; virtualSignals: string[] } {
  const indoorSignals: string[] = [];
  const virtualSignals: string[] = [];

  const checkRaw = (rawValue: unknown, origin: string) => {
    if (typeof rawValue === 'number' && Number.isInteger(rawValue)) {
      if (VIRTUAL_FIT_SUB_SPORTS.has(rawValue)) {
        virtualSignals.push(`${origin}:${rawValue}`);
      } else if (INDOOR_OR_VIRTUAL_FIT_SUB_SPORTS.has(rawValue)) {
        indoorSignals.push(`${origin}:${rawValue}`);
      }
      return;
    }
    if (typeof rawValue === 'string' && /^\d+$/.test(rawValue.trim())) {
      const parsed = Number(rawValue.trim());
      if (VIRTUAL_FIT_SUB_SPORTS.has(parsed)) {
        virtualSignals.push(`${origin}:${parsed}`);
      } else if (INDOOR_OR_VIRTUAL_FIT_SUB_SPORTS.has(parsed)) {
        indoorSignals.push(`${origin}:${parsed}`);
      }
      return;
    }
    const normalized = normalizeSubSportName(rawValue);
    if (!normalized) return;
    if (VIRTUAL_SUB_SPORT_NAMES.has(normalized)) {
      virtualSignals.push(`${origin}:${normalized}`);
    } else if (INDOOR_OR_VIRTUAL_SUB_SPORT_NAMES.has(normalized)) {
      indoorSignals.push(`${origin}:${normalized}`);
    }
  };

  if (subSport != null) checkRaw(subSport, 'fit_sub_sport');
  if (subSportName != null) checkRaw(subSportName, 'sub_sport_name');

  for (const source of sources ?? []) {
    const metadata = asRecord(source.metadata);
    if (!metadata) continue;
    checkRaw(metadata.trackswapSubSportRaw, 'source_sub_sport');
    checkRaw(metadata.subSport, 'source_sub_sport');
    checkRaw(metadata.sub_sport, 'source_sub_sport');
    checkRaw(metadata.trackswapSubSport, 'source_sub_sport');
  }

  return { indoorSignals, virtualSignals };
}

export function hasVirtualOrIndoorMetadata(
  sources: readonly ActivityEnvironmentSourceCandidate[] | undefined,
): boolean {
  const inspected = inspectSourceMetadataSignals(sources);
  return (
    inspected.indoorSignals.length > 0 || inspected.virtualSignals.length > 0
  );
}

function inspectSourceMetadataSignals(
  sources: readonly ActivityEnvironmentSourceCandidate[] | undefined,
): { indoorSignals: string[]; virtualSignals: string[] } {
  const indoorSignals: string[] = [];
  const virtualSignals: string[] = [];

  for (const source of sources ?? []) {
    if (typeof source.fileName === 'string' && source.fileName.trim()) {
      const kw = findVirtualPlatformKeyword(source.fileName);
      if (kw) virtualSignals.push(`file_name:${kw}`);
    }
    const metadata = asRecord(source.metadata);
    if (!metadata) continue;
    const rawPayload = asRecord(metadata.rawPayload);
    const listActivity = asRecord(rawPayload?.listActivity);
    const original = asRecord(rawPayload?.original);
    const fitContext = asRecord(metadata.fitContext);

    if (
      metadata.trainer === true ||
      metadata.isIndoor === true ||
      rawPayload?.trainer === true ||
      rawPayload?.isIndoor === true ||
      listActivity?.trainer === true ||
      original?.trainer === true
    ) {
      indoorSignals.push('metadata_trainer_or_indoor');
    }

    if (metadata.environment === 'VIRTUAL') {
      virtualSignals.push('persisted_environment:VIRTUAL');
    } else if (metadata.environment === 'INDOOR') {
      indoorSignals.push('persisted_environment:INDOOR');
    }

    const sportTypeCandidates = [
      metadata.providerSportType,
      metadata.sportType,
      metadata.sport_type,
      metadata.activityType,
      rawPayload?.sport_type,
      rawPayload?.sportType,
      rawPayload?.type,
      listActivity?.sport_type,
      listActivity?.type,
      original?.sport_type,
      original?.type,
    ];
    for (const candidate of sportTypeCandidates) {
      const normalized = normalizeToken(candidate);
      if (normalized && VIRTUAL_RAW_SPORT_TYPES.has(normalized)) {
        virtualSignals.push(`raw_sport_type:${normalized}`);
      }
    }

    const textCandidates: Array<[string, unknown]> = [
      ['fit_device', fitContext?.deviceName],
      ['fit_manufacturer', fitContext?.manufacturer],
      ['fit_product', fitContext?.product],
      ['device', metadata.deviceName],
      ['device', metadata.device_name],
      ['manufacturer', metadata.manufacturer],
      ['product', metadata.product],
      ['source', metadata.source],
      ['raw_device', rawPayload?.device_name],
      ['raw_device', rawPayload?.deviceName],
      ['raw_source', rawPayload?.source],
      ['list_device', listActivity?.device_name],
      ['list_source', listActivity?.source],
      ['original_device', original?.device_name],
    ];
    for (const [origin, candidate] of textCandidates) {
      if (typeof candidate === 'string' && candidate.trim()) {
        const kw = findVirtualPlatformKeyword(candidate);
        if (kw) virtualSignals.push(`${origin}:${kw}`);
      }
    }
  }

  return { indoorSignals, virtualSignals };
}

export const INDOOR_VIRTUAL_CYCLING_SPORT_DEFINITION_CODE =
  'INDOOR_CYCLING' as const;

/**
 * Authoritative seeded SportDefinition code for indoor/virtual running
 * (`t_sport_definition.code` in `0008_core_domain_invariants`).
 */
export const INDOOR_VIRTUAL_RUNNING_SPORT_DEFINITION_CODE =
  'TREADMILL_RUNNING' as const;

const NORMALIZABLE_CYCLING_SPORT_DEFINITION_CODES = new Set<string>([
  'ROAD_CYCLING',
  'CYCLING',
  'RIDE',
  'BIKING',
  'BIKE',
  'VIRTUAL_RIDE',
  'VIRTUAL_CYCLING',
]);

const NORMALIZABLE_RUNNING_SPORT_DEFINITION_CODES = new Set<string>([
  'ROAD_RUNNING',
  'RUNNING',
  'RUN',
  'VIRTUAL_RUN',
  'VIRTUAL_RUNNING',
]);

const WALKING_OR_HIKING_TOKENS = new Set<string>([
  'WALK',
  'WALKING',
  'INDOOR_WALKING',
  'VIRTUAL_WALK',
  'HIKE',
  'HIKING',
]);

function normalizeUpperCode(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed
    .replace(/([a-z\d])([A-Z])/g, '$1_$2')
    .replace(/[\s-]+/g, '_')
    .toUpperCase();
}

function isWalkingOrHikingToken(value: unknown): boolean {
  const normalized = normalizeUpperCode(value);
  return normalized !== null && WALKING_OR_HIKING_TOKENS.has(normalized);
}

function isWalkingOrHikingActivity(
  currentCode: string | null,
  rawSport?: string | null,
  candidate?: ActivityEnvironmentCandidate,
): boolean {
  if (isWalkingOrHikingToken(currentCode)) return true;
  if (isWalkingOrHikingToken(rawSport)) return true;
  if (!candidate) return false;
  if (candidate.subSport === 27) return true; // FIT indoor_walking
  if (isWalkingOrHikingToken(candidate.subSportName)) return true;
  if (isWalkingOrHikingToken(candidate.sportDefinitionCode)) return true;

  for (const source of collectSources(candidate)) {
    const metadata = asRecord(source.metadata);
    if (!metadata) continue;
    if (
      metadata.trackswapSubSport === 27 ||
      metadata.subSport === 27 ||
      metadata.sub_sport === 27
    ) {
      return true;
    }
    const rawPayload = asRecord(metadata.rawPayload);
    const listActivity = asRecord(rawPayload?.listActivity);
    const original = asRecord(rawPayload?.original);
    const tokens = [
      metadata.providerSportType,
      metadata.trackswapSport,
      metadata.trackswapSubSportRaw,
      metadata.subSport,
      metadata.sub_sport,
      metadata.sportType,
      metadata.sport_type,
      metadata.activityType,
      metadata.type,
      rawPayload?.sport_type,
      rawPayload?.sportType,
      rawPayload?.type,
      listActivity?.sport_type,
      listActivity?.type,
      original?.sport_type,
      original?.type,
    ];
    if (tokens.some(isWalkingOrHikingToken)) return true;
  }
  return false;
}

/**
 * Normalize misclassified generic/road `sportDefinitionCode` values for
 * `VIRTUAL` and `INDOOR` activities to authoritative `t_sport_definition` codes:
 * - `CYCLING` (`ROAD_CYCLING` / empty / generic) -> `INDOOR_CYCLING`
 * - `RUN` (`ROAD_RUNNING` / empty / generic) -> `TREADMILL_RUNNING`
 *
 * Preserves existing indoor codes, specialized outdoor subtypes (e.g. trail/MTB/
 * gravel), and walking/hiking activities (`WALKING`, `INDOOR_WALKING`, `HIKING`).
 */
export function normalizeIndoorOrVirtualSportDefinitionCode(input: {
  sportType?: string | null;
  sportDefinitionCode?: string | null;
  classification?: Pick<
    ActivityEnvironmentClassification,
    'environment' | 'isIndoorOrVirtual'
  >;
  candidate?: ActivityEnvironmentCandidate;
  rawSport?: string | null;
}): string | null {
  const originalCode =
    typeof input.sportDefinitionCode === 'string' &&
    input.sportDefinitionCode.trim()
      ? input.sportDefinitionCode.trim()
      : null;
  const normalizedCode = normalizeUpperCode(originalCode);
  const classification =
    input.classification ??
    (input.candidate ? classifyActivityEnvironment(input.candidate) : null);
  if (!classification?.isIndoorOrVirtual) {
    return originalCode;
  }

  const normalizedSportType = normalizeUpperCode(input.sportType);
  const isCycling =
    normalizedSportType === 'CYCLING' ||
    (normalizedCode !== null &&
      NORMALIZABLE_CYCLING_SPORT_DEFINITION_CODES.has(normalizedCode));
  if (isCycling) {
    if (
      !normalizedCode ||
      NORMALIZABLE_CYCLING_SPORT_DEFINITION_CODES.has(normalizedCode)
    ) {
      return INDOOR_VIRTUAL_CYCLING_SPORT_DEFINITION_CODE;
    }
    return originalCode;
  }

  const isRunning =
    normalizedSportType === 'RUN' ||
    (normalizedCode !== null &&
      NORMALIZABLE_RUNNING_SPORT_DEFINITION_CODES.has(normalizedCode));
  if (isRunning) {
    if (
      isWalkingOrHikingActivity(normalizedCode, input.rawSport, input.candidate)
    ) {
      return originalCode;
    }
    if (
      !normalizedCode ||
      NORMALIZABLE_RUNNING_SPORT_DEFINITION_CODES.has(normalizedCode)
    ) {
      return INDOOR_VIRTUAL_RUNNING_SPORT_DEFINITION_CODE;
    }
    return originalCode;
  }

  return originalCode;
}

/**
 * Shared zero-I/O classifier for activity environment (`OUTDOOR` | `INDOOR` | `VIRTUAL`).
 * Used consistently by:
 * 1. Activity write-side timezone guards (`trackswap-canonical.mapper`, `canonical-activity.materializer`, `activity.service`)
 * 2. Account timezone initialization guard (`user-timezone-initializer.service`)
 * 3. Outdoor GPS location context funnel (`outdoor-activity-location.policy`)
 * 4. Read-side temporal formatting (`activity-temporal.util`, `plan-execution-context`, AI tools)
 */
export function classifyActivityEnvironment(
  candidate: ActivityEnvironmentCandidate,
): ActivityEnvironmentClassification {
  const virtualSignals = new Set<string>();
  const indoorSignals = new Set<string>();

  // Layer 1: Sport definition code
  const sportCode =
    typeof candidate.sportDefinitionCode === 'string'
      ? candidate.sportDefinitionCode.trim().toUpperCase()
      : '';
  if (sportCode) {
    if (VIRTUAL_SPORT_DEFINITION_CODES.has(sportCode)) {
      virtualSignals.add(`sport_definition:${sportCode}`);
    } else if (INDOOR_SPORT_DEFINITION_CODES.has(sportCode)) {
      indoorSignals.add(`sport_definition:${sportCode}`);
    }
  }

  // Raw sportType fallback when virtual/indoor
  const rawSportType =
    typeof candidate.sportType === 'string'
      ? candidate.sportType.trim().toUpperCase()
      : '';
  if (rawSportType && VIRTUAL_SPORT_DEFINITION_CODES.has(rawSportType)) {
    virtualSignals.add(`sport_type:${rawSportType}`);
  }

  // Layer 2: FIT sub_sport
  const sources = collectSources(candidate);
  const subSportInspection = inspectFitSubSportSignals(
    candidate.subSport,
    sources,
    candidate.subSportName,
  );
  for (const s of subSportInspection.virtualSignals) virtualSignals.add(s);
  for (const s of subSportInspection.indoorSignals) indoorSignals.add(s);

  // Layer 3: Source / device / trainer / virtual platform metadata
  const metadataInspection = inspectSourceMetadataSignals(sources);
  for (const s of metadataInspection.virtualSignals) virtualSignals.add(s);
  for (const s of metadataInspection.indoorSignals) indoorSignals.add(s);

  // Layer 4: Watopia geofence + strict virtual title prefix
  if (
    isValidGpsCoordinate(candidate.startLat, candidate.startLng) &&
    isInsideWatopiaGeofence(
      candidate.startLat as number,
      candidate.startLng as number,
    )
  ) {
    virtualSignals.add('geofence:watopia');
  }

  if (
    typeof candidate.activityName === 'string' &&
    candidate.activityName.trim()
  ) {
    const match = VIRTUAL_ACTIVITY_NAME_PREFIX_RE.exec(candidate.activityName);
    if (match?.[1]) {
      virtualSignals.add(
        `title_prefix:${match[1].toLowerCase().replace(/\s+/g, '_')}`,
      );
    }
  }

  const environmentSignals = [...virtualSignals, ...indoorSignals];
  if (virtualSignals.size > 0) {
    return {
      environment: 'VIRTUAL',
      isIndoorOrVirtual: true,
      environmentSignals,
    };
  }
  if (indoorSignals.size > 0) {
    return {
      environment: 'INDOOR',
      isIndoorOrVirtual: true,
      environmentSignals,
    };
  }
  return {
    environment: 'OUTDOOR',
    isIndoorOrVirtual: false,
    environmentSignals: [],
  };
}
