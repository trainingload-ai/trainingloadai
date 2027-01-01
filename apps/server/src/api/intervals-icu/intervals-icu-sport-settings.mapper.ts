import {
  ChangeSource,
  ThirdPartyProvider,
  ZoneBase,
  ZoneType,
  type SportType,
  type UserFitnessMetricType,
} from '@prisma/client';
import type {
  IntervalsIcuAthlete,
  IntervalsIcuSportSettings,
} from '@/integrations/intervals-icu/intervals-icu.client';
import { validateFitnessMetricCandidate } from '@/api/user/fitness-metric-validator';
import {
  ZONE_PERCENT_BOUNDS,
  validateZoneSettingInput,
} from '@shared/zone-validation';

/** 从 athlete / sportSettings 抽出的正式运动设置写入项。 */
export type IntervalsIcuSportSettingsMetricWrite = {
  type: UserFitnessMetricType;
  value: number;
  sport: SportType;
  value2?: number;
};

function numberValue(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/** Intervals.icu 运动名/类型字符串 → 我方 SportType。 */
function mapSportKey(value: unknown): SportType {
  const text = String(value ?? '').toLowerCase();
  if (text.includes('run')) return 'RUN';
  if (
    text.includes('ride') ||
    text.includes('bike') ||
    text.includes('cycling')
  ) {
    return 'CYCLING';
  }
  if (text.includes('swim')) return 'SWIM';
  return 'UNKNOWN';
}

/** Pushes a validated sport-setting metric write and returns true when accepted. */
function pushMetric(
  writes: IntervalsIcuSportSettingsMetricWrite[],
  type: UserFitnessMetricType,
  value: unknown,
  sport: SportType,
  value2?: unknown,
): boolean {
  const parsed = numberValue(value);
  if (parsed == null) return false;
  const validation = validateFitnessMetricCandidate(
    { type, value: parsed, sport },
    {},
    { requireReferenceMetrics: false },
  );
  if (!validation.valid) return false;
  const parsed2 = value2 == null ? undefined : numberValue(value2);
  writes.push({
    type,
    value: parsed,
    sport,
    ...(parsed2 != null ? { value2: parsed2 } : {}),
  });
  return true;
}

function sportFromSettings(settings: IntervalsIcuSportSettings): SportType {
  const primaryType = Array.isArray(settings.types)
    ? settings.types[0]
    : undefined;
  return mapSportKey(primaryType);
}

/**
 * 将 `/athlete/0`（WithSportSettings）映射为本地正式运动设置指标。
 * 只读 OpenAPI 字段：`icu_resting_hr` 与 `sportSettings[]`。
 */
export function mapIntervalsIcuAthleteToSportSettingsMetrics(
  athlete: IntervalsIcuAthlete,
) {
  const writes: IntervalsIcuSportSettingsMetricWrite[] = [];

  pushMetric(writes, 'RESTING_HR', athlete.icu_resting_hr, 'UNKNOWN');

  const sportSettings = Array.isArray(athlete.sportSettings)
    ? athlete.sportSettings
    : [];
  for (const settings of sportSettings) {
    if (!settings || typeof settings !== 'object') continue;
    const sport = sportFromSettings(settings);
    // Prefer valid outdoor FTP; fall back to indoor_ftp only when outdoor FTP is missing or invalid.
    if (!pushMetric(writes, 'FTP', settings.ftp, sport)) {
      pushMetric(writes, 'FTP', settings.indoor_ftp, sport);
    }
    pushMetric(writes, 'LTHR', settings.lthr, sport);
    pushMetric(writes, 'MAX_HR', settings.max_hr, sport);
    pushMetric(writes, 'RESTING_HR', settings.resting_hr, sport);
    // Intervals.icu threshold_pace is in m/s (matching canonical storage units for TP and CS).
    // Map RUN -> TP (primary running threshold pace benchmark) and SWIM -> CS (Critical Swim Speed,
    // used by SwimScoreTask and swim pace zones).
    if (sport === 'RUN') {
      pushMetric(writes, 'TP', settings.threshold_pace, sport);
    } else if (sport === 'SWIM') {
      pushMetric(writes, 'CS', settings.threshold_pace, sport);
    }
    pushMetric(writes, 'P_MAX', settings.p_max, sport);
    pushMetric(writes, 'W_PRIME', settings.w_prime, sport);
  }

  return writes;
}

export type IntervalsIcuZoneRowWrite = {
  name: string;
  min: number | null;
  max: number | null;
  color: string | null;
};

export type IntervalsIcuZoneSettingWrite = {
  sport: SportType;
  zoneType: ZoneType;
  benchmark: ZoneBase;
  zones: IntervalsIcuZoneRowWrite[];
};

const OPEN_ENDED_SENTINEL = 900;
const HR_ZONE_BPM_MIN = 30;
const HR_ZONE_BPM_MAX = 250;

function cleanZoneName(
  names: string[] | null | undefined,
  index: number,
): string {
  const raw = Array.isArray(names) ? names[index] : undefined;
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  return trimmed || `Z${index + 1}`;
}

function buildContiguousUpperBoundZones(args: {
  uppers: unknown;
  names?: string[] | null;
  minBound: number;
  maxBound: number;
  firstZoneMin: number | null;
}): IntervalsIcuZoneRowWrite[] | null {
  if (!Array.isArray(args.uppers) || args.uppers.length < 2) {
    return null;
  }

  const parsed: number[] = [];
  for (const raw of args.uppers) {
    const num = numberValue(raw);
    if (num == null || num <= 0) return null;
    parsed.push(Math.round(num));
  }

  const rows: IntervalsIcuZoneRowWrite[] = [];
  let prevUpper: number | null = args.firstZoneMin;

  for (let i = 0; i < parsed.length; i++) {
    const rawUpper = parsed[i];
    const isLast = i === parsed.length - 1;
    const isOpenEnded = isLast && rawUpper >= OPEN_ENDED_SENTINEL;
    const max = isOpenEnded ? null : rawUpper;

    if (max != null) {
      if (max < args.minBound || max > args.maxBound) return null;
      if (prevUpper != null && max <= prevUpper) return null;
    } else if (prevUpper != null && prevUpper > args.maxBound) {
      return null;
    }

    rows.push({
      name: cleanZoneName(args.names, i),
      min: prevUpper,
      max,
      color: null,
    });

    if (max != null) {
      prevUpper = max;
    }
  }

  return rows.length >= 2 ? rows : null;
}

function hasValidThresholdPace(
  settings: IntervalsIcuSportSettings,
  sport: SportType,
): boolean {
  const metricType: UserFitnessMetricType | null =
    sport === 'RUN' ? 'TP' : sport === 'SWIM' ? 'CS' : null;
  if (!metricType) return false;
  const parsed = numberValue(settings.threshold_pace);
  if (parsed == null) return false;
  return validateFitnessMetricCandidate(
    { type: metricType, value: parsed, sport },
    {},
    { requireReferenceMetrics: false },
  ).valid;
}

function hasValidFtp(
  settings: IntervalsIcuSportSettings,
  sport: SportType,
): boolean {
  for (const candidate of [settings.ftp, settings.indoor_ftp]) {
    const parsed = numberValue(candidate);
    if (parsed == null) continue;
    if (
      validateFitnessMetricCandidate(
        { type: 'FTP', value: parsed, sport },
        {},
        { requireReferenceMetrics: false },
      ).valid
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Maps `power_zones`, `hr_zones`, and `pace_zones` from `/athlete/0` (WithSportSettings)
 * into normalized `t_user_zone_setting` / `t_user_zones` write payloads.
 *
 * Intervals.icu unit conventions (verified against real `/athlete/0` payloads):
 * - `power_zones`: upper bounds as % of FTP (e.g. `[55, 75, 90, 105, 120, 150, 999]`), where `>= 900` means open-ended (`max: null`)
 * - `hr_zones`: upper bounds in absolute BPM (e.g. `[147, 163, 171, 182, 187, 192, 202]`), stored verbatim via `ZoneBase.CUSTOM`
 * - `pace_zones`: upper bounds as % of threshold pace (`RUN -> ZoneBase.TP`, `SWIM -> ZoneBase.CS`), keeping first lower bound and sentinel upper bound open (`null`)
 */
export function mapIntervalsIcuAthleteToZoneSettings(
  athlete: IntervalsIcuAthlete,
): IntervalsIcuZoneSettingWrite[] {
  const results: IntervalsIcuZoneSettingWrite[] = [];
  const seen = new Set<string>();
  const sportSettings = Array.isArray(athlete.sportSettings)
    ? athlete.sportSettings
    : [];

  const pushIfValid = (entry: IntervalsIcuZoneSettingWrite) => {
    const key = `${entry.sport}:${entry.zoneType}`;
    if (seen.has(key)) return;
    const validation = validateZoneSettingInput({
      sportType: entry.sport,
      zoneType: entry.zoneType,
      benchmark: entry.benchmark,
      valueUnit: 'DISPLAY',
      zones: entry.zones,
    });
    if (!validation.valid) return;
    seen.add(key);
    results.push(entry);
  };

  for (const settings of sportSettings) {
    if (!settings || typeof settings !== 'object') continue;
    const sport = sportFromSettings(settings);

    // 1. Power zones (% of FTP) — supported for CYCLING and RUN
    if (
      (sport === 'CYCLING' || sport === 'RUN') &&
      hasValidFtp(settings, sport)
    ) {
      const powerRows = buildContiguousUpperBoundZones({
        uppers: settings.power_zones,
        names: settings.power_zone_names,
        minBound: ZONE_PERCENT_BOUNDS.POWER.min,
        maxBound: ZONE_PERCENT_BOUNDS.POWER.max,
        firstZoneMin: 0,
      });
      if (powerRows) {
        pushIfValid({
          sport,
          zoneType: ZoneType.POWER,
          benchmark: ZoneBase.FTP,
          zones: powerRows,
        });
      }
    }

    // 2. Heart rate zones (exact upper-bound BPM -> ZoneBase.CUSTOM) — supported for CYCLING, RUN, SWIM, and UNKNOWN ("Other")
    const hrRows = buildContiguousUpperBoundZones({
      uppers: settings.hr_zones,
      names: settings.hr_zone_names,
      minBound: HR_ZONE_BPM_MIN,
      maxBound: HR_ZONE_BPM_MAX,
      firstZoneMin: 0,
    });
    if (hrRows) {
      pushIfValid({
        sport,
        zoneType: ZoneType.HEART_RATE,
        benchmark: ZoneBase.CUSTOM,
        zones: hrRows,
      });
    }

    // 3. Pace zones (% of threshold pace) — supported for RUN (TP) and SWIM (CS) when threshold_pace is valid
    if (
      (sport === 'RUN' || sport === 'SWIM') &&
      hasValidThresholdPace(settings, sport)
    ) {
      const paceRows = buildContiguousUpperBoundZones({
        uppers: settings.pace_zones,
        names: settings.pace_zone_names,
        minBound: ZONE_PERCENT_BOUNDS.PACE.min,
        maxBound: ZONE_PERCENT_BOUNDS.PACE.max,
        firstZoneMin: null,
      });
      if (paceRows) {
        pushIfValid({
          sport,
          zoneType: ZoneType.PACE,
          benchmark: sport === 'RUN' ? ZoneBase.TP : ZoneBase.CS,
          zones: paceRows,
        });
      }
    }
  }

  return results;
}

export type IntervalsIcuSportSettingsMetricWriter = {
  upsertImportedFitnessMetric: (args: {
    userId: string;
    provider: ThirdPartyProvider;
    type: UserFitnessMetricType;
    value: number;
    sportType: SportType;
    value2?: number;
    recordedAt: Date;
    externalId: string;
    rawPayload: Record<string, unknown>;
  }) => Promise<unknown>;
  upsertZoneSetting?: (
    userId: string,
    sportType: SportType,
    zoneType: ZoneType,
    zones: unknown[],
    benchmark?: ZoneBase,
    origin?: {
      changeSource?: ChangeSource;
      preserveUserManual?: boolean;
      originProvider?: ThirdPartyProvider;
      originExternalId?: string;
      originPayload?: Record<string, unknown>;
    },
  ) => Promise<unknown>;
};

/**
 * Persists formal sport thresholds (FTP/LTHR/MAX_HR/RESTING_HR/TP/CS/P_MAX/W_PRIME)
 * and explicit zone settings (POWER/HEART_RATE/PACE) from `/athlete/0`.
 * Shared by initial connect and the `SPORT_SETTINGS_UPDATED` webhook for a single write path.
 */
export async function applyIntervalsIcuSportSettingsMetrics(args: {
  userService: IntervalsIcuSportSettingsMetricWriter;
  userId: string;
  athlete: IntervalsIcuAthlete;
  recordedAt?: Date;
  rawPayload?: Record<string, unknown>;
  onZoneError?: (entry: IntervalsIcuZoneSettingWrite, error: unknown) => void;
}): Promise<{
  totalMapped: number;
  written: number;
  zonesTotalMapped: number;
  zonesWritten: number;
}> {
  const writes = mapIntervalsIcuAthleteToSportSettingsMetrics(args.athlete);
  const recordedAt = args.recordedAt ?? new Date();
  const athleteId =
    args.athlete.id != null && String(args.athlete.id).trim().length > 0
      ? String(args.athlete.id).trim()
      : undefined;
  let written = 0;
  for (const write of writes) {
    const externalId = `sport-settings:${write.type}:${write.sport}`;
    const saved = await args.userService.upsertImportedFitnessMetric({
      userId: args.userId,
      provider: ThirdPartyProvider.intervals_icu,
      type: write.type,
      value: write.value,
      sportType: write.sport,
      value2: write.value2,
      recordedAt,
      externalId,
      rawPayload: {
        ...(args.rawPayload ?? {}),
        provider: ThirdPartyProvider.intervals_icu,
        ...(athleteId ? { athleteId } : {}),
        metricType: write.type,
        sportType: write.sport,
        externalId,
        recordedAt: recordedAt.toISOString(),
      },
    });
    if (saved) written += 1;
  }

  const zoneWrites = mapIntervalsIcuAthleteToZoneSettings(args.athlete);
  let zonesWritten = 0;
  if (
    zoneWrites.length > 0 &&
    typeof args.userService.upsertZoneSetting === 'function'
  ) {
    for (const entry of zoneWrites) {
      try {
        const saved = await args.userService.upsertZoneSetting(
          args.userId,
          entry.sport,
          entry.zoneType,
          entry.zones,
          entry.benchmark,
          {
            changeSource: ChangeSource.SYSTEM_IMPORTED,
            preserveUserManual: true,
            originProvider: ThirdPartyProvider.intervals_icu,
            originExternalId: `sport-settings:${entry.zoneType}:${entry.sport}`,
            originPayload: {
              ...(args.rawPayload ?? {}),
              sportType: entry.sport,
              zoneType: entry.zoneType,
              benchmark: entry.benchmark,
              zones: entry.zones,
            },
          },
        );
        if (saved !== null) zonesWritten += 1;
      } catch (error) {
        args.onZoneError?.(entry, error);
      }
    }
  }

  return {
    totalMapped: writes.length,
    written,
    zonesTotalMapped: zoneWrites.length,
    zonesWritten,
  };
}
