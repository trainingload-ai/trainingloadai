import { ImportIdentityConflictError } from './import-identity-conflict.error';
import { importLogId } from './import-log-id';
import { ImportingJobService } from './importing-job.service';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import { acquireHashtextAdvisoryXactLock } from '@/prisma/hashtext-advisory-lock';
import { SensorFileQueryService } from '@/sensor/sensor-file-query.service';
import { ActivityIngestService } from '@/api/activity/activity-ingest.service';
import { TimezoneInferenceService } from '@/timezone/timezone-inference.service';
import {
  classifyActivityEnvironment,
  normalizeIndoorOrVirtualSportDefinitionCode,
} from '@/activity/indoor-virtual-activity.policy';
import { generateRandomDights } from '@/utils';
import type { Activity } from '@prisma/client';
import {
  ImportSourceKind,
  ActivityProcessingStatus,
  ActivityTitleSource,
  Prisma,
  ThirdPartyProvider,
} from '@prisma/client';
import {
  classifyProviderActivityTitle,
  englishPeriodLabel,
  extractActivityLocalHour,
  normalizeActivityTitle,
  periodFromHour,
  resolveMergedActivityTitle,
} from '@shared/activity-title';
import type { PrismaTx } from '@/prisma/prisma-db';
import { importJsonValue } from './import-item-job.types';
import {
  normalizeCanonicalSessionRpe,
  type CanonicalActivityPayload,
  type CanonicalLap,
} from './canonical-activity.types';
import type { StagedActivityParquetFile } from '@/sensor/sensor-data.service';
import { SportCatalogService } from '@/sports/sport-catalog.service';
import type { SportFamily } from '@/sports/sport-catalog.types';
import {
  buildCanonicalDatasetChecksum,
  buildCanonicalDedupeKey,
} from './source-adapters/trackswap-canonical.mapper';
import { UserTimezoneInitializerService } from '@/timezone/user-timezone-initializer.service';
import { ActivityAssociationService } from './activity-association.service';
import {
  ACTIVITY_DATASET_QUALITY_VERSION,
  ActivityDatasetSelectorService,
  type DatasetQuality,
} from './activity-dataset-selector.service';
import { acquireActivityWriteLock } from '@/prisma/activity-write-lock';
import { lockFitnessUser } from '@/prisma/fitness-write-lock';
import { cropContaminatedActivityTail } from '@/algorithm/activity-evidence-trim';
import { sanitizeActivityRecordSpeeds } from '@/algorithm/instantaneous-speed';
import {
  inferRunCadenceEncoding,
  isPlausibleHeartRateBpm,
  MAX_PLAUSIBLE_CADENCE_VALUE,
  normalizeRecordedCadenceSampleWithEncoding,
  normalizeSummaryCadenceWithEncoding,
  sanitizeActivityRecordDistances,
  sanitizeActivityRecordPowers,
  sanitizeHeartRateSeries,
  type RunCadenceEncoding,
} from '@/algorithm/sensor-signal-sanitization';
import { resolveCanonicalAverageSpeed } from '@/utils/activity-average-speed';
import { providerFromSourceKind } from './external-provider-identity';
import { replaceCanonicalStrengthRows } from './canonical-strength.materializer';
import { StrengthDualRecordFusionService } from './strength-dual-record-fusion.service';
import {
  ACTIVITY_MATERIALIZATION_VERSION,
  datasetRepairFingerprint,
  type ActivityDatasetRepair,
} from './activity-dataset-repair';

type ResolvedCanonicalMaterialization = {
  summary: CanonicalActivityPayload['summary'];
  laps: CanonicalLap[];
  lapMaxSpeeds: ReadonlyMap<number, number | null>;
  tailCropped: boolean;
};

const CANONICAL_ACTIVE_GAP_MAX_SEC = 10;

function parseIsoMs(value?: string | null): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function computeActiveDurationSec(
  records: readonly CanonicalActivityPayload['records'][number][],
): number {
  let totalSec = 0;
  let prevMs: number | null = null;
  for (const record of records) {
    const tMs = parseIsoMs(record.timestamp);
    if (tMs == null) continue;
    if (prevMs != null) {
      const dtSec = (tMs - prevMs) / 1000;
      if (dtSec > 0 && dtSec <= CANONICAL_ACTIVE_GAP_MAX_SEC) {
        totalSec += dtSec;
      }
    }
    prevMs = tMs;
  }
  return totalSec;
}

function resolveSanitizedCanonicalPayload(
  payload: CanonicalActivityPayload,
  sportDefinitionCodeOverride?: string | null,
): ResolvedCanonicalMaterialization {
  const rawRecords = payload.records ?? [];
  const rawLaps = payload.laps ?? [];
  const sportType = payload.summary.sportType;
  const sportDefinitionCode =
    sportDefinitionCodeOverride ?? payload.summary.subSportType ?? null;

  const normalizeLapCadence = (
    lap: CanonicalLap,
    encoding: RunCadenceEncoding,
  ): CanonicalLap => {
    const nextAvg =
      normalizeSummaryCadenceWithEncoding(
        lap.avgCadence,
        sportType,
        sportDefinitionCode,
        encoding,
      ) ?? undefined;
    const nextMax =
      normalizeSummaryCadenceWithEncoding(
        lap.maxCadence,
        sportType,
        sportDefinitionCode,
        encoding,
      ) ?? undefined;
    if (nextAvg === lap.avgCadence && nextMax === lap.maxCadence) {
      return lap;
    }
    return {
      ...lap,
      avgCadence: nextAvg,
      maxCadence: nextMax,
    };
  };

  if (rawRecords.length === 0) {
    const summaryEncoding = inferRunCadenceEncoding(
      [
        payload.summary.avgCadence,
        payload.summary.maxCadence,
        ...rawLaps.flatMap((lap) => [lap.avgCadence, lap.maxCadence]),
      ],
      sportType,
      sportDefinitionCode,
    );
    return {
      summary: {
        ...payload.summary,
        avgCadence:
          normalizeSummaryCadenceWithEncoding(
            payload.summary.avgCadence,
            sportType,
            sportDefinitionCode,
            summaryEncoding,
          ) ?? undefined,
        maxCadence:
          normalizeSummaryCadenceWithEncoding(
            payload.summary.maxCadence,
            sportType,
            sportDefinitionCode,
            summaryEncoding,
          ) ?? undefined,
      },
      laps: rawLaps.map((lap) => normalizeLapCadence(lap, summaryEncoding)),
      lapMaxSpeeds: new Map(),
      tailCropped: false,
    };
  }

  // Must run BEFORE speed sanitization because vehicle speeds (> 12 m/s) are
  // flattened by sanitizeActivityRecordSpeeds.
  const { records: croppedRecords, trim } = cropContaminatedActivityTail(
    rawRecords,
    sportType,
  );
  const speedSanitized = sanitizeActivityRecordSpeeds(
    croppedRecords,
    sportType,
  );
  const distanceSanitized = sanitizeActivityRecordDistances(
    speedSanitized,
    sportType,
  );
  const hrSanitized = sanitizeHeartRateSeries(distanceSanitized);
  const sanitizedRecords = sanitizeActivityRecordPowers(hrSanitized);

  const hasRecordCadence = sanitizedRecords.some(
    (record) =>
      typeof record.cadence === 'number' &&
      Number.isFinite(record.cadence) &&
      record.cadence > 0 &&
      record.cadence <= MAX_PLAUSIBLE_CADENCE_VALUE,
  );
  const runCadenceEncoding = inferRunCadenceEncoding(
    hasRecordCadence
      ? sanitizedRecords.map((record) => record.cadence)
      : [
          payload.summary.avgCadence,
          payload.summary.maxCadence,
          ...rawLaps.flatMap((lap) => [lap.avgCadence, lap.maxCadence]),
        ],
    sportType,
    sportDefinitionCode,
  );
  const baseAvgCadence =
    normalizeSummaryCadenceWithEncoding(
      payload.summary.avgCadence,
      sportType,
      sportDefinitionCode,
      runCadenceEncoding,
    ) ?? undefined;
  const baseMaxCadence =
    normalizeSummaryCadenceWithEncoding(
      payload.summary.maxCadence,
      sportType,
      sportDefinitionCode,
      runCadenceEncoding,
    ) ?? undefined;

  const correctedSpeedLapIndexes = new Set<number>();
  let hasSpeedCorrection = false;
  let hasDistanceCorrection = false;
  let hasHrCorrection = false;
  let hasPowerCorrection = false;
  for (let index = 0; index < croppedRecords.length; index += 1) {
    if (speedSanitized[index] !== croppedRecords[index]) {
      hasSpeedCorrection = true;
      const lapIndex = croppedRecords[index]?.lapIndex;
      if (typeof lapIndex === 'number') correctedSpeedLapIndexes.add(lapIndex);
    }
    if (distanceSanitized[index] !== speedSanitized[index]) {
      hasDistanceCorrection = true;
    }
    if (hrSanitized[index] !== distanceSanitized[index]) {
      hasHrCorrection = true;
    }
    if (sanitizedRecords[index] !== hrSanitized[index]) {
      hasPowerCorrection = true;
    }
  }

  const lapMaxSpeeds = new Map<number, number | null>();
  let recordMaxSpeed: number | null = null;
  let recordMaxPower: number | null = null;
  let recordPowerSum = 0;
  let recordPowerCount = 0;
  let recordMaxHr: number | null = null;
  let recordHrSum = 0;
  let recordHrCount = 0;
  let recordMaxCadence: number | null = null;
  let recordCadenceSum = 0;
  let recordCadenceCount = 0;
  let firstCleanDist: number | null = null;
  let lastCleanDist: number | null = null;
  let lastRawCroppedDist: number | null = null;
  let lastCleanLat: number | null = null;
  let lastCleanLng: number | null = null;

  for (let i = 0; i < sanitizedRecords.length; i += 1) {
    const record = sanitizedRecords[i];
    const lapIndex = record.lapIndex;
    if (
      typeof lapIndex === 'number' &&
      (trim != null || correctedSpeedLapIndexes.has(lapIndex)) &&
      !lapMaxSpeeds.has(lapIndex)
    ) {
      lapMaxSpeeds.set(lapIndex, null);
    }
    if (
      typeof record.speed === 'number' &&
      Number.isFinite(record.speed) &&
      record.speed >= 0
    ) {
      recordMaxSpeed = Math.max(recordMaxSpeed ?? record.speed, record.speed);
      if (
        typeof lapIndex === 'number' &&
        (trim != null || correctedSpeedLapIndexes.has(lapIndex))
      ) {
        lapMaxSpeeds.set(
          lapIndex,
          Math.max(lapMaxSpeeds.get(lapIndex) ?? record.speed, record.speed),
        );
      }
    }
    if (
      typeof record.distance === 'number' &&
      Number.isFinite(record.distance) &&
      record.distance >= 0
    ) {
      if (firstCleanDist === null) firstCleanDist = record.distance;
      lastCleanDist = record.distance;
    }
    const rawDist = croppedRecords[i]?.distance;
    if (
      typeof rawDist === 'number' &&
      Number.isFinite(rawDist) &&
      rawDist >= 0
    ) {
      lastRawCroppedDist = rawDist;
    }
    if (
      typeof record.positionLat === 'number' &&
      Number.isFinite(record.positionLat) &&
      typeof record.positionLong === 'number' &&
      Number.isFinite(record.positionLong)
    ) {
      lastCleanLat = record.positionLat;
      lastCleanLng = record.positionLong;
    }
    if (
      typeof record.power === 'number' &&
      Number.isFinite(record.power) &&
      record.power >= 0
    ) {
      recordMaxPower = Math.max(recordMaxPower ?? record.power, record.power);
      recordPowerSum += record.power;
      recordPowerCount += 1;
    }
    if (isPlausibleHeartRateBpm(record.heartRate)) {
      recordMaxHr = Math.max(recordMaxHr ?? record.heartRate, record.heartRate);
      recordHrSum += record.heartRate;
      recordHrCount += 1;
    }
    const normCadence = normalizeRecordedCadenceSampleWithEncoding(
      record.cadence,
      sportType,
      sportDefinitionCode,
      runCadenceEncoding,
    );
    if (normCadence != null && normCadence > 0) {
      recordMaxCadence = Math.max(recordMaxCadence ?? normCadence, normCadence);
      recordCadenceSum += normCadence;
      recordCadenceCount += 1;
    }
  }

  const nextSummary: CanonicalActivityPayload['summary'] = {
    ...payload.summary,
    avgCadence: baseAvgCadence,
    maxCadence: baseMaxCadence,
  };

  if (trim != null && sanitizedRecords.length > 0) {
    const firstRec = sanitizedRecords[0];
    const lastRec = sanitizedRecords[sanitizedRecords.length - 1];
    const startMs =
      parseIsoMs(payload.summary.startTime) ?? parseIsoMs(firstRec.timestamp);
    const croppedEndMs = parseIsoMs(lastRec.timestamp);

    if (croppedEndMs != null) {
      nextSummary.endTime = new Date(croppedEndMs).toISOString();
    }
    if (startMs != null && croppedEndMs != null && croppedEndMs >= startMs) {
      nextSummary.elapsedTime = Math.round((croppedEndMs - startMs) / 1000);
    }
    // Subtract only active (non-pause) duration of the cropped tail so
    // auto-pause gaps before the contaminated tail never shrink timerTime.
    const croppedTailRecords = rawRecords.slice(trim.startIndex);
    let tailFirstMs: number | null = null;
    for (const rec of croppedTailRecords) {
      const t = parseIsoMs(rec.timestamp);
      if (t != null) {
        tailFirstMs = t;
        break;
      }
    }
    const boundaryGapSec =
      croppedEndMs != null &&
      tailFirstMs != null &&
      tailFirstMs > croppedEndMs &&
      (tailFirstMs - croppedEndMs) / 1000 <= CANONICAL_ACTIVE_GAP_MAX_SEC
        ? (tailFirstMs - croppedEndMs) / 1000
        : 0;
    const excludedActiveTailSec =
      boundaryGapSec + computeActiveDurationSec(croppedTailRecords);
    if (
      typeof payload.summary.timerTime === 'number' &&
      Number.isFinite(payload.summary.timerTime)
    ) {
      const upper = nextSummary.elapsedTime ?? payload.summary.timerTime;
      nextSummary.timerTime = Math.max(
        0,
        Math.round(
          Math.min(upper, payload.summary.timerTime - excludedActiveTailSec),
        ),
      );
    } else if (nextSummary.elapsedTime != null) {
      const retainedActiveSec = computeActiveDurationSec(sanitizedRecords);
      nextSummary.timerTime =
        retainedActiveSec > 0
          ? Math.round(Math.min(nextSummary.elapsedTime, retainedActiveSec))
          : nextSummary.elapsedTime;
    }
    if (lastCleanDist != null) {
      const baseOffset =
        firstCleanDist != null && firstCleanDist > 0 ? firstCleanDist : 0;
      nextSummary.distance =
        Math.round(Math.max(0, lastCleanDist - baseOffset) * 100) / 100;
    }
    if (lastCleanLat != null && lastCleanLng != null) {
      nextSummary.endLat = lastCleanLat;
      nextSummary.endLng = lastCleanLng;
    }
    nextSummary.maxSpeed = recordMaxSpeed ?? undefined;
    nextSummary.avgSpeed =
      resolveCanonicalAverageSpeed({
        distance: nextSummary.distance,
        timerTime: nextSummary.timerTime,
        elapsedTime: nextSummary.elapsedTime,
      }) ?? undefined;
    if (recordHrCount > 0) {
      nextSummary.avgHeartRate = Math.round(recordHrSum / recordHrCount);
      nextSummary.maxHeartRate = Math.round(recordMaxHr!);
    } else if (hasHrCorrection) {
      nextSummary.avgHeartRate = undefined;
      nextSummary.maxHeartRate = undefined;
    }
    if (recordPowerCount > 0) {
      nextSummary.avgPower =
        Math.round((recordPowerSum / recordPowerCount) * 100) / 100;
      nextSummary.maxPower = Math.round(recordMaxPower! * 100) / 100;
    } else if (hasPowerCorrection) {
      nextSummary.avgPower = undefined;
      nextSummary.maxPower = undefined;
    }
    if (recordCadenceCount > 0) {
      nextSummary.avgCadence =
        Math.round((recordCadenceSum / recordCadenceCount) * 100) / 100;
      nextSummary.maxCadence = Math.round(recordMaxCadence! * 100) / 100;
    }

    const hasRecordLapIndexes = sanitizedRecords.some(
      (r) => typeof r.lapIndex === 'number',
    );
    const retainedLaps: CanonicalLap[] = [];
    for (const lap of rawLaps) {
      const lapStartMs = parseIsoMs(lap.startTime);
      const lapEndMs =
        parseIsoMs(lap.endTime) ??
        (lapStartMs != null &&
        typeof lap.elapsedTime === 'number' &&
        Number.isFinite(lap.elapsedTime) &&
        lap.elapsedTime > 0
          ? lapStartMs + lap.elapsedTime * 1000
          : null);
      if (
        croppedEndMs != null &&
        lapStartMs != null &&
        lapStartMs >= croppedEndMs
      ) {
        continue;
      }
      if (croppedEndMs != null && lapEndMs != null && lapEndMs > croppedEndMs) {
        const clippedElapsed =
          lapStartMs != null && croppedEndMs >= lapStartMs
            ? Math.round((croppedEndMs - lapStartMs) / 1000)
            : lap.elapsedTime;
        const clippedLapRecords =
          hasRecordLapIndexes && typeof lap.index === 'number'
            ? sanitizedRecords.filter((r) => r.lapIndex === lap.index)
            : sanitizedRecords.filter((r) => {
                const t = parseIsoMs(r.timestamp);
                return (
                  t != null &&
                  (lapStartMs == null || t >= lapStartMs) &&
                  t <= croppedEndMs
                );
              });
        if (clippedLapRecords.length === 0) {
          continue;
        }
        const lapFirstDist = clippedLapRecords.find(
          (r) => typeof r.distance === 'number' && Number.isFinite(r.distance),
        )?.distance;
        const lapLastDist = [...clippedLapRecords]
          .reverse()
          .find(
            (r) =>
              typeof r.distance === 'number' && Number.isFinite(r.distance),
          )?.distance;
        const clippedDistance =
          lapFirstDist != null &&
          lapLastDist != null &&
          lapLastDist >= lapFirstDist
            ? Math.round((lapLastDist - lapFirstDist) * 100) / 100
            : lap.distance;
        const clippedTimer =
          typeof lap.timerTime === 'number' &&
          Number.isFinite(lap.timerTime) &&
          clippedElapsed != null
            ? Math.max(0, Math.min(lap.timerTime, clippedElapsed))
            : clippedElapsed;
        let lapMaxSpeed: number | null = null;
        let lapHrSum = 0;
        let lapHrCount = 0;
        let lapMaxHr: number | null = null;
        let lapPowerSum = 0;
        let lapPowerCount = 0;
        let lapMaxPower: number | null = null;
        let lapCadenceSum = 0;
        let lapCadenceCount = 0;
        let lapMaxCadence: number | null = null;
        for (const rec of clippedLapRecords) {
          if (
            typeof rec.speed === 'number' &&
            Number.isFinite(rec.speed) &&
            rec.speed >= 0
          ) {
            lapMaxSpeed = Math.max(lapMaxSpeed ?? rec.speed, rec.speed);
          }
          if (isPlausibleHeartRateBpm(rec.heartRate)) {
            lapHrSum += rec.heartRate;
            lapHrCount += 1;
            lapMaxHr = Math.max(lapMaxHr ?? rec.heartRate, rec.heartRate);
          }
          if (
            typeof rec.power === 'number' &&
            Number.isFinite(rec.power) &&
            rec.power >= 0
          ) {
            lapPowerSum += rec.power;
            lapPowerCount += 1;
            lapMaxPower = Math.max(lapMaxPower ?? rec.power, rec.power);
          }
          const lapCadence = normalizeRecordedCadenceSampleWithEncoding(
            rec.cadence,
            sportType,
            sportDefinitionCode,
            runCadenceEncoding,
          );
          if (lapCadence != null && lapCadence > 0) {
            lapCadenceSum += lapCadence;
            lapCadenceCount += 1;
            lapMaxCadence = Math.max(lapMaxCadence ?? lapCadence, lapCadence);
          }
        }
        if (typeof lap.index === 'number') {
          lapMaxSpeeds.set(lap.index, lapMaxSpeed);
        }
        retainedLaps.push({
          ...lap,
          endTime: new Date(croppedEndMs).toISOString(),
          elapsedTime: clippedElapsed,
          timerTime: clippedTimer,
          distance: clippedDistance,
          avgSpeed:
            resolveCanonicalAverageSpeed({
              distance: clippedDistance,
              timerTime: clippedTimer,
              elapsedTime: clippedElapsed,
            }) ?? undefined,
          maxSpeed: lapMaxSpeed ?? undefined,
          avgHeartRate:
            lapHrCount > 0 ? Math.round(lapHrSum / lapHrCount) : undefined,
          maxHeartRate: lapHrCount > 0 ? Math.round(lapMaxHr!) : undefined,
          avgPower:
            lapPowerCount > 0
              ? Math.round((lapPowerSum / lapPowerCount) * 100) / 100
              : undefined,
          maxPower:
            lapPowerCount > 0
              ? Math.round(lapMaxPower! * 100) / 100
              : undefined,
          avgCadence:
            lapCadenceCount > 0
              ? Math.round((lapCadenceSum / lapCadenceCount) * 100) / 100
              : undefined,
          maxCadence:
            lapCadenceCount > 0
              ? Math.round(lapMaxCadence! * 100) / 100
              : undefined,
        });
      } else {
        retainedLaps.push(normalizeLapCadence(lap, runCadenceEncoding));
      }
    }
    if (rawLaps.length > 0) {
      nextSummary.numLaps = retainedLaps.length;
    }

    return {
      summary: nextSummary,
      laps: retainedLaps,
      lapMaxSpeeds,
      tailCropped: true,
    };
  }

  // Non-cropped activity: only override summary fields whose underlying records
  // were sanitized by speed/distance/HR/power cleaners.
  if (hasSpeedCorrection) {
    nextSummary.maxSpeed = recordMaxSpeed ?? undefined;
  }
  if (
    hasDistanceCorrection &&
    lastRawCroppedDist != null &&
    lastCleanDist != null &&
    lastRawCroppedDist > lastCleanDist &&
    typeof payload.summary.distance === 'number' &&
    Number.isFinite(payload.summary.distance)
  ) {
    const excessDrift = lastRawCroppedDist - lastCleanDist;
    nextSummary.distance =
      Math.round(Math.max(0, payload.summary.distance - excessDrift) * 100) /
      100;
    nextSummary.avgSpeed =
      resolveCanonicalAverageSpeed({
        distance: nextSummary.distance,
        timerTime: nextSummary.timerTime,
        elapsedTime: nextSummary.elapsedTime,
      }) ?? nextSummary.avgSpeed;
  }
  if (hasHrCorrection) {
    if (recordHrCount > 0 && recordMaxHr != null) {
      nextSummary.avgHeartRate = Math.round(recordHrSum / recordHrCount);
      nextSummary.maxHeartRate = Math.round(recordMaxHr);
    } else {
      nextSummary.maxHeartRate = undefined;
      nextSummary.avgHeartRate = undefined;
    }
  }
  if (hasPowerCorrection) {
    if (recordPowerCount > 0 && recordMaxPower != null) {
      nextSummary.avgPower =
        Math.round((recordPowerSum / recordPowerCount) * 100) / 100;
      nextSummary.maxPower = Math.round(recordMaxPower * 100) / 100;
    } else {
      nextSummary.maxPower = undefined;
      nextSummary.avgPower = undefined;
    }
  }

  return {
    summary: nextSummary,
    laps: rawLaps.map((lap) => normalizeLapCadence(lap, runCadenceEncoding)),
    lapMaxSpeeds,
    tailCropped: false,
  };
}

export type CanonicalDatasetCommitToken = {
  activityId: number;
  expectedPrimarySourceId: string | null;
  canonicalSnapshotId: string;
  sportDefinitionCode: string;
  provider: ThirdPartyProvider | null;
  quality: DatasetQuality;
  thirdPartyActivityId?: number;
  mappingType?: 'EXACT' | 'FUZZY' | 'MANUAL';
  confidence?: number;
  matchingFields: Record<string, unknown>;
  repair?: ActivityDatasetRepair;
};

type MaterializeResult = {
  activity: Activity;
  created: boolean;
  reusedReason:
    | 'mapping'
    | 'source'
    | 'checksum'
    | 'provider'
    | 'fuzzy'
    | 'dedupe'
    | null;
  shouldRebuild: boolean;
  primaryChanged: boolean;
  primaryDatasetChanged: boolean;
  outcome: 'CREATED' | 'PRIMARY_REBUILT' | 'ASSOCIATED_NO_REBUILD';
  pendingCommit: CanonicalDatasetCommitToken | null;
  selection: {
    reason:
      | 'first_source'
      | 'same_checksum'
      | 'quality_margin'
      | 'primary_dataset_changed'
      | 'recovery'
      | 'kept_current';
    previousPrimarySourceId: string | null;
    incomingSourceUid: string;
    currentQuality: DatasetQuality | null;
    incomingQuality: DatasetQuality;
    sameChecksum: boolean;
    associationReason: string;
    mappingType: 'EXACT' | 'FUZZY' | 'MANUAL' | null;
    confidence: number | null;
    matchingFields: Record<string, unknown>;
  };
};

const MATERIALIZATION_RECOVERY_STATUSES = new Set<ActivityProcessingStatus>([
  ActivityProcessingStatus.RECEIVED,
  ActivityProcessingStatus.NORMALIZED,
  ActivityProcessingStatus.DEDUPED,
  ActivityProcessingStatus.MATERIALIZED,
  ActivityProcessingStatus.PARTIAL_FAILED,
  ActivityProcessingStatus.FAILED,
]);
const STORAGE_OBJECT_GARBAGE_GRACE_MS = 60 * 60 * 1000;

function needsMaterializationRecovery(
  status?: ActivityProcessingStatus | null,
): boolean {
  return status != null && MATERIALIZATION_RECOVERY_STATUSES.has(status);
}

function sportLabel(
  sportType?: string | null,
  sportDefinitionCode?: string | null,
): string {
  const code = String(sportDefinitionCode ?? '')
    .trim()
    .toUpperCase();
  if (code === 'WALKING') return 'Walk';
  if (code === 'HIKING') return 'Hike';
  switch (sportType) {
    case 'RUN':
      return 'Run';
    case 'CYCLING':
      return 'Ride';
    case 'SWIM':
      return 'Swim';
    case 'STRETCHING':
      return 'Workout';
    case 'STRENGTH':
      return 'Strength';
    default:
      return 'Workout';
  }
}

export function buildFallbackActivityName(summary: {
  name?: string | null;
  sportType?: string | null;
  subSportType?: string | null;
  startTime?: string | null;
  timestamp?: string | null;
  timezone?: string | null;
}): string {
  // External providers and local FIT recordings often omit an explicit name;
  // generate a readable fallback from the local time period and resolved sport.
  const explicitName = normalizeActivityTitle(summary.name);
  if (explicitName) return explicitName;

  const sport = sportLabel(summary.sportType, summary.subSportType);
  const whenRaw = summary.startTime ?? summary.timestamp;
  if (!whenRaw) return sport;

  const hour = extractActivityLocalHour(whenRaw, summary.timezone);
  if (hour == null) return sport;
  return `${englishPeriodLabel(periodFromHour(hour))} ${sport}`;
}

type ResolvedIncomingActivityTitle = {
  activityName: string;
  titleSource: ActivityTitleSource;
  originalTitle: string | null;
};

function readPreviousSourceTitle(
  source:
    | {
        metadata?: unknown;
        canonicalSnapshot?: { payload?: unknown } | null;
      }
    | null
    | undefined,
): string | null {
  if (!source) return null;
  const snapshotSummaryName = (
    source.canonicalSnapshot?.payload as
      | { summary?: { name?: unknown } }
      | null
      | undefined
  )?.summary?.name;
  if (typeof snapshotSummaryName === 'string') {
    const normalized = normalizeActivityTitle(snapshotSummaryName);
    if (normalized) return normalized;
  }
  const meta =
    source.metadata &&
    typeof source.metadata === 'object' &&
    !Array.isArray(source.metadata)
      ? (source.metadata as Record<string, unknown>)
      : null;
  if (!meta) return null;
  for (const key of [
    'canonicalTitle',
    'activityName',
    'listActivityName',
    'title',
  ]) {
    const candidate = meta[key];
    if (typeof candidate === 'string') {
      const normalized = normalizeActivityTitle(candidate);
      if (normalized) return normalized;
    }
  }
  return null;
}

@Injectable()
export class CanonicalActivityMaterializer {
  private readonly logger = new Logger(CanonicalActivityMaterializer.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly timezoneInference: TimezoneInferenceService,
    private readonly sportCatalog: SportCatalogService,
    private readonly timezoneInitializer: UserTimezoneInitializerService,
    private readonly association: ActivityAssociationService,
    private readonly datasetSelector: ActivityDatasetSelectorService,
    private readonly sensorFiles: SensorFileQueryService,
    private readonly ingest: ActivityIngestService,
    private readonly jobs: ImportingJobService,
    @Optional()
    private readonly strengthFusion?: StrengthDualRecordFusionService,
  ) {}

  private publishImport<T>(
    args: { itemJobId?: string; userId: string; itemLockToken?: string },
    work: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return args.itemJobId && args.itemLockToken
      ? this.jobs.withCurrentImport(
          {
            itemJobId: args.itemJobId,
            userId: args.userId,
            lockToken: args.itemLockToken,
          },
          work,
        )
      : this.prisma.$transaction(work);
  }

  /**
   * Resolve the activity title, provenance (`titleSource`), and raw upstream
   * title (`originalTitle`). Explicit provider titles are trimmed and
   * classified via the shared SSOT classifier; missing titles fall back to the
   * local-period English fallback with `titleSource = AUTO`.
   */
  private async resolveActivityTitle(args: {
    userId: string;
    summary: CanonicalActivityPayload['summary'];
  }): Promise<ResolvedIncomingActivityTitle> {
    const explicitName = normalizeActivityTitle(args.summary.name);
    if (explicitName) {
      const classified = classifyProviderActivityTitle(explicitName);
      return {
        activityName: explicitName,
        titleSource:
          classified === 'PROVIDER_DEFAULT'
            ? ActivityTitleSource.PROVIDER_DEFAULT
            : ActivityTitleSource.PROVIDER_CUSTOM,
        originalTitle: explicitName,
      };
    }

    const timezone =
      args.summary.timezone ??
      (
        await this.timezoneInitializer.initializeFromAvailableSignals(
          args.userId,
        )
      ).timezone;
    return {
      activityName: buildFallbackActivityName({
        ...args.summary,
        timezone,
      }),
      titleSource: ActivityTitleSource.AUTO,
      originalTitle: null,
    };
  }

  private resolveIncomingTitleSync(
    summary: CanonicalActivityPayload['summary'],
    fallbackTimezone?: string | null,
  ): ResolvedIncomingActivityTitle {
    const explicitName = normalizeActivityTitle(summary.name);
    if (explicitName) {
      const classified = classifyProviderActivityTitle(explicitName);
      return {
        activityName: explicitName,
        titleSource:
          classified === 'PROVIDER_DEFAULT'
            ? ActivityTitleSource.PROVIDER_DEFAULT
            : ActivityTitleSource.PROVIDER_CUSTOM,
        originalTitle: explicitName,
      };
    }
    return {
      activityName: buildFallbackActivityName({
        ...summary,
        timezone: summary.timezone ?? fallbackTimezone ?? null,
      }),
      titleSource: ActivityTitleSource.AUTO,
      originalTitle: null,
    };
  }

  private classifyPayloadEnvironment(
    payload: CanonicalActivityPayload,
    sportDefinitionCode?: string | null,
  ) {
    return classifyActivityEnvironment({
      sportType: payload.summary.sportType
        ? String(payload.summary.sportType)
        : null,
      sportDefinitionCode:
        sportDefinitionCode ?? payload.summary.subSportType ?? null,
      subSport: payload.summary.subSport ?? null,
      activityName: payload.summary.name ?? null,
      startLat: payload.summary.startLat ?? null,
      startLng: payload.summary.startLng ?? null,
      fileName: payload.source?.fileName ?? null,
      metadata: payload.metadata,
    });
  }

  private resolvePersistedTimezone(
    payload: CanonicalActivityPayload,
    sportDefinitionCode?: string | null,
  ): string | null {
    const env = this.classifyPayloadEnvironment(payload, sportDefinitionCode);
    if (env.environment === 'VIRTUAL') return null;
    return payload.summary.timezone ?? null;
  }

  private async bindSource(args: {
    activityId: number;
    userId: string;
    batchJobId?: string | null;
    sourceObjectId?: string | null;
    canonicalSnapshotId: string;
    payload: CanonicalActivityPayload;
    provider: ThirdPartyProvider | null;
    isPrimary: boolean;
    quality?: DatasetQuality;
    sportDefinitionCode?: string | null;
    client?: PrismaTx;
  }) {
    const sourceUpdatedAt = args.payload.summary.endTime
      ? new Date(args.payload.summary.endTime)
      : null;
    const previous = await this.ingest.activitySource(args.client).findUnique({
      where: {
        activity_source_identity_unique: {
          userId: args.userId,
          sourceKind: args.payload.source.kind,
          sourceUid: args.payload.source.sourceUid,
        },
      },
      select: { sourceChecksum: true, metadata: true },
    });
    const sameVersion =
      previous?.sourceChecksum ===
      (args.payload.source.sourceChecksum ??
        args.payload.identity.datasetChecksum)
        ? (previous?.metadata as Record<string, unknown> | null)
            ?.materializationVersion
        : undefined;
    const sourceCanonicalTitle = normalizeActivityTitle(
      args.payload.summary.name,
    );
    const environmentClassification = this.classifyPayloadEnvironment(
      args.payload,
      args.sportDefinitionCode,
    );
    const sourceMetadata = {
      ...(args.payload.metadata ?? {}),
      environment: environmentClassification.environment,
      ...(environmentClassification.environmentSignals.length > 0
        ? { environmentSignals: environmentClassification.environmentSignals }
        : {}),
      materializationVersion: sameVersion ?? 0,
      checksumAlgorithm: 'sha256',
      ...(args.quality ? { datasetQuality: args.quality } : {}),
      ...(sourceCanonicalTitle ? { canonicalTitle: sourceCanonicalTitle } : {}),
    } as Prisma.InputJsonValue;
    return this.ingest.activitySource(args.client).upsert({
      where: {
        activity_source_identity_unique: {
          userId: args.userId,
          sourceKind: args.payload.source.kind,
          sourceUid: args.payload.source.sourceUid,
        },
      },
      update: {
        activityId: args.activityId,
        batchJobId: args.batchJobId ?? null,
        sourceObjectId: args.sourceObjectId ?? null,
        canonicalSnapshotId: args.canonicalSnapshotId,
        provider: args.provider,
        accountRef: args.payload.source.accountRef,
        externalId: args.payload.source.externalId,
        fileName: args.payload.source.fileName,
        fileKey: args.payload.source.fileKey,
        dedupeKey: args.payload.identity.dedupeKey,
        sourceChecksum:
          args.payload.source.sourceChecksum ??
          args.payload.identity.datasetChecksum,
        metadata: sourceMetadata,
        isPrimary: args.isPrimary,
        isActive: true,
        lastImportedAt: new Date(),
        sourceUpdatedAt,
      },
      create: {
        activityId: args.activityId,
        userId: args.userId,
        batchJobId: args.batchJobId ?? undefined,
        sourceObjectId: args.sourceObjectId ?? undefined,
        canonicalSnapshotId: args.canonicalSnapshotId,
        sourceKind: args.payload.source.kind,
        provider: args.provider ?? undefined,
        sourceUid: args.payload.source.sourceUid,
        accountRef: args.payload.source.accountRef,
        externalId: args.payload.source.externalId,
        fileName: args.payload.source.fileName,
        fileKey: args.payload.source.fileKey,
        dedupeKey: args.payload.identity.dedupeKey,
        sourceChecksum:
          args.payload.source.sourceChecksum ??
          args.payload.identity.datasetChecksum,
        metadata: sourceMetadata,
        isPrimary: args.isPrimary,
        isActive: true,
        lastImportedAt: new Date(),
        sourceUpdatedAt: sourceUpdatedAt ?? undefined,
      },
    });
  }
  // Resolve canonical sportDefinitionCode and normalize indoor/virtual road defaults.
  async resolveSportDefinitionCode(
    payload: CanonicalActivityPayload,
    provider: ThirdPartyProvider | null,
  ) {
    const resolvedCode = await this.resolveRawSportDefinitionCode(
      payload,
      provider,
    );
    const metadata = (payload.metadata ?? {}) as Record<string, unknown>;
    const env = this.classifyPayloadEnvironment(payload, resolvedCode);
    const normalized = normalizeIndoorOrVirtualSportDefinitionCode({
      sportType: payload.summary.sportType
        ? String(payload.summary.sportType)
        : null,
      sportDefinitionCode: resolvedCode,
      classification: env,
      candidate: {
        sportType: payload.summary.sportType
          ? String(payload.summary.sportType)
          : null,
        sportDefinitionCode: resolvedCode,
        subSport: payload.summary.subSport ?? null,
        activityName: payload.summary.name ?? null,
        startLat: payload.summary.startLat ?? null,
        startLng: payload.summary.startLng ?? null,
        fileName: payload.source?.fileName ?? null,
        metadata: payload.metadata,
      },
      rawSport:
        typeof metadata.providerSportType === 'string' &&
        metadata.providerSportType.trim()
          ? metadata.providerSportType
          : typeof metadata.trackswapSport === 'string'
            ? metadata.trackswapSport
            : null,
    });
    if (normalized && normalized !== resolvedCode) {
      if (typeof this.sportCatalog?.get === 'function') {
        const definition = await this.sportCatalog.get(normalized);
        if (definition?.active && definition.code === normalized) {
          return definition.code;
        }
        // In minimal test databases where t_sport_definition only seeds fixture
        // rows, keep resolvedCode instead of violating the FK constraint.
        if (definition === null) {
          return resolvedCode;
        }
      }
      return normalized;
    }
    return resolvedCode;
  }

  private async resolveRawSportDefinitionCode(
    payload: CanonicalActivityPayload,
    provider: ThirdPartyProvider | null,
  ) {
    if (payload.summary.subSportType?.trim()) {
      const explicit = await this.sportCatalog.resolve(
        payload.summary.subSportType,
        payload.summary.sportType as SportFamily,
      );
      if (explicit) return explicit.code;
    }
    const metadata = (payload.metadata ?? {}) as Record<string, unknown>;
    const trackswapSport = metadata.trackswapSport;
    const trackswapSubSport =
      metadata.trackswapSubSportRaw ?? metadata.trackswapSubSport;
    const externalSubCode =
      trackswapSubSport != null && String(trackswapSubSport).trim()
        ? String(trackswapSubSport)
        : undefined;

    // Prefer explicit third-party provider sport codes before generic upload/trackswap
    // fallbacks so coarse mapped sports (e.g. Strava Walk mapped to trackswapSport='RUN')
    // do not short-circuit provider-specific sport mappings.
    if (provider && String(provider) !== 'upload') {
      const providerSports = [
        metadata.providerSportType,
        metadata.activityType,
        metadata.type,
      ].filter(
        (value, index, values) =>
          value != null &&
          String(value).trim() &&
          values.findIndex(
            (candidate) => String(candidate) === String(value),
          ) === index,
      );
      for (const rawSport of providerSports) {
        const direct = await this.sportCatalog.fromProvider({
          provider,
          externalCode: String(rawSport),
          ...(externalSubCode !== undefined ? { externalSubCode } : {}),
        });
        if (direct) return direct.sport.code;
      }
    }

    if (trackswapSport != null && String(trackswapSport).trim()) {
      const composite = await this.sportCatalog.fromProvider({
        provider: 'upload',
        externalCode: String(trackswapSport),
        externalSubCode,
      });
      if (composite) return composite.sport.code;
    }

    const rawSports = [
      metadata.providerSportType,
      metadata.activityType,
      metadata.type,
      metadata.trackswapSubSportRaw,
      metadata.trackswapSport,
    ].filter(
      (value, index, values) =>
        value != null &&
        String(value).trim() &&
        values.findIndex((candidate) => String(candidate) === String(value)) ===
          index,
    );
    for (const rawSport of rawSports) {
      const direct = provider
        ? await this.sportCatalog.fromProvider({
            provider,
            externalCode: String(rawSport),
          })
        : null;
      if (direct) return direct.sport.code;
      const generic = await this.sportCatalog.fromProvider({
        provider: 'upload',
        externalCode: String(rawSport),
      });
      if (generic) return generic.sport.code;
    }
    const fallback = await this.sportCatalog.resolve(
      null,
      payload.summary.sportType as SportFamily,
    );
    return fallback?.code ?? 'OTHER';
  }

  private mapLap(
    activityId: number,
    lap: CanonicalLap,
    resolvedMaxSpeed?: number | null,
  ) {
    return {
      activityId,
      index: lap.index ?? undefined,
      activityName: lap.activityName ?? undefined,
      sportType: lap.sportType ?? undefined,
      startTime: lap.startTime ? new Date(lap.startTime) : undefined,
      endTime: lap.endTime ? new Date(lap.endTime) : undefined,
      elapsedTime: lap.elapsedTime ?? undefined,
      timerTime: lap.timerTime ?? undefined,
      distance: lap.distance ?? undefined,
      ascent: lap.ascent ?? undefined,
      descent: lap.descent ?? undefined,
      avgHeartRate: lap.avgHeartRate ?? undefined,
      maxHeartRate: lap.maxHeartRate ?? undefined,
      avgPower: lap.avgPower ?? undefined,
      maxPower: lap.maxPower ?? undefined,
      avgSpeed: lap.avgSpeed ?? undefined,
      maxSpeed:
        resolvedMaxSpeed === undefined
          ? (lap.maxSpeed ?? undefined)
          : resolvedMaxSpeed,
      avgCadence: lap.avgCadence ?? undefined,
      maxCadence: lap.maxCadence ?? undefined,
      cycles: lap.cycles ?? undefined,
      avgGroundContactTime: lap.avgGroundContactTime ?? undefined,
      avgStrideLength: lap.avgStrideLength ?? undefined,
      avgVerticalOscillation: lap.avgVerticalOscillation ?? undefined,
      avgVerticalRatio: lap.avgVerticalRatio ?? undefined,
      calories: lap.calories ?? undefined,
    };
  }

  private async upsertCanonicalSnapshot(args: {
    itemJobId: string;
    userId: string;
    batchJobId?: string | null;
    sourceObjectId?: string | null;
    payload: CanonicalActivityPayload;
  }) {
    // 先保存 canonical snapshot，后续无论复用旧活动还是创建新活动，都能追溯本次导入原始归一化结果。
    return this.prisma.canonicalActivitySnapshot.upsert({
      where: { itemJobId: args.itemJobId },
      update: {
        batchJobId: args.batchJobId ?? null,
        sourceObjectId: args.sourceObjectId ?? null,
        schemaVersion: 'v1',
        payload: importJsonValue(args.payload),
        dedupeKey: args.payload.identity.dedupeKey,
        sportType: args.payload.summary.sportType,
        startTime: args.payload.summary.startTime
          ? new Date(args.payload.summary.startTime)
          : null,
        endTime: args.payload.summary.endTime
          ? new Date(args.payload.summary.endTime)
          : null,
        timezone: args.payload.summary.timezone ?? null,
      },
      create: {
        itemJobId: args.itemJobId,
        userId: args.userId,
        batchJobId: args.batchJobId ?? undefined,
        sourceObjectId: args.sourceObjectId ?? undefined,
        schemaVersion: 'v1',
        payload: importJsonValue(args.payload),
        dedupeKey: args.payload.identity.dedupeKey,
        sportType: args.payload.summary.sportType,
        startTime: args.payload.summary.startTime
          ? new Date(args.payload.summary.startTime)
          : undefined,
        endTime: args.payload.summary.endTime
          ? new Date(args.payload.summary.endTime)
          : undefined,
        timezone: args.payload.summary.timezone ?? undefined,
      },
    });
  }

  private sourceDerivedActivityData(
    payload: CanonicalActivityPayload,
    sportDefinitionCode: string,
    provider: ThirdPartyProvider | null,
    resolvedSummary: CanonicalActivityPayload['summary'],
  ) {
    const summary = resolvedSummary;
    return {
      fileKey: payload.source.fileKey ?? null,
      fileName: payload.source?.fileName ?? null,
      fileType:
        payload.source.fileName?.split('.').pop()?.toLowerCase() ?? null,
      sportType: summary.sportType,
      sportDefinitionCode,
      subSport: summary.subSport ?? null,
      timestamp: summary.timestamp
        ? new Date(summary.timestamp)
        : summary.startTime
          ? new Date(summary.startTime)
          : null,
      startTime: summary.startTime ? new Date(summary.startTime) : null,
      endTime: summary.endTime ? new Date(summary.endTime) : null,
      timezone: this.resolvePersistedTimezone(payload, sportDefinitionCode),
      startLat: summary.startLat ?? null,
      startLng: summary.startLng ?? null,
      endLat: summary.endLat ?? null,
      endLng: summary.endLng ?? null,
      timerTime: summary.timerTime ?? null,
      elapsedTime: summary.elapsedTime ?? null,
      distance: summary.distance ?? null,
      ascent: summary.ascent ?? null,
      descent: summary.descent ?? null,
      enhancedAscent: summary.enhancedAscent ?? null,
      enhancedDescent: summary.enhancedDescent ?? null,
      avgHeartRate: summary.avgHeartRate ?? null,
      maxHeartRate: summary.maxHeartRate ?? null,
      avgPower: summary.avgPower ?? null,
      maxPower: summary.maxPower ?? null,
      avgSpeed:
        resolveCanonicalAverageSpeed({
          distance: summary.distance,
          timerTime: summary.timerTime,
          elapsedTime: summary.elapsedTime,
          avgSpeed: summary.avgSpeed,
        }) ?? null,
      maxSpeed: summary.maxSpeed ?? null,
      avgCadence: summary.avgCadence ?? null,
      maxCadence: summary.maxCadence ?? null,
      calories: summary.calories ?? null,
      poolLength: summary.poolLength ?? null,
      poolLengthUnit: summary.poolLengthUnit ?? null,
      numLaps: summary.numLaps ?? null,
      numLengths: summary.numLengths ?? null,
      numActiveLengths: summary.numActiveLengths ?? null,
      thirdPartyProvider: provider,
      thirdPartyActivityId: payload.source.externalId ?? null,
      syncedAt: provider ? new Date() : null,
      state: 1,
      processingStatus: ActivityProcessingStatus.MATERIALIZED,
      processingUpdatedAt: new Date(),
    };
  }

  /** 清除只属于旧 primary 数据集、且后续由 LIGHT/HEAVY 重新生成的标量。 */
  private resetDerivedActivityData() {
    return {
      fileSize: null,
      fileLink: null,
      sampleSec: null,
      enhancedMinElevation: null,
      enhancedMaxElevation: null,
      minPower: null,
      minHeartRate: null,
      cycles: null,
      work: null,
      strokes: null,
      fatCalories: null,
      aePower: null,
      re: null,
      ei: null,
      pwHr: null,
      paHr: null,
      avgLeftRightBalance: null,
      maxHrDrop: null,
      avgAerobicEfficiency: null,
      avgGAP: null,
      effectiveDistance: null,
      NGP: null,
      xPace: null,
      xGap: null,
      viPace: null,
      viGap: null,
      eftp: null,
      ecp: null,
      ewPrime: null,
      epmax: null,
    };
  }

  private async upsertThirdPartyMapping(args: {
    activityId: number;
    thirdPartyActivityId?: number;
    mappingType?: 'EXACT' | 'FUZZY' | 'MANUAL';
    confidence?: number;
    matchingFields?: Record<string, unknown>;
    isPrimary: boolean;
    client?: PrismaTx;
  }) {
    const mappingClient = this.ingest.activityThirdPartyMapping(args.client);
    if (!args.thirdPartyActivityId) {
      // FILE 可以成为 canonical primary，但没有对应的 ThirdPartyActivity。
      // 此时 legacy mapping 层不得继续把某个第三方标成 primary。
      if (args.isPrimary) {
        await mappingClient.updateMany({
          where: {
            activityId: args.activityId,
            isActive: true,
            isPrimary: true,
          },
          data: { isPrimary: false },
        });
      }
      return;
    }
    const persist = async (tx: PrismaTx) => {
      const existing = await this.ingest
        .activityThirdPartyMapping(tx)
        .findUnique({
          where: { thirdPartyActivityId: args.thirdPartyActivityId },
        });
      if (existing && existing.activityId !== args.activityId) {
        throw new ImportIdentityConflictError(
          `Third-party activity ${args.thirdPartyActivityId} is already mapped to activity ${existing.activityId}`,
        );
      }
      // projector 与来源删除可能恰好交错：只要本次 canonical item 最终成功
      // 建立 active mapping，第三方业务对象也必须恢复可见，不能留下
      // state=0 + active mapping 的矛盾状态。
      await tx.thirdPartyActivity.update({
        where: { id: args.thirdPartyActivityId },
        data: { state: 1 },
      });
      if (args.isPrimary) {
        await this.ingest.activityThirdPartyMapping(tx).updateMany({
          where: {
            activityId: args.activityId,
            thirdPartyActivityId: { not: args.thirdPartyActivityId },
            isActive: true,
            isPrimary: true,
          },
          data: { isPrimary: false },
        });
      }
      await this.ingest.activityThirdPartyMapping(tx).upsert({
        where: { thirdPartyActivityId: args.thirdPartyActivityId },
        update: {
          activityId: args.activityId,
          mappingType: args.mappingType ?? existing?.mappingType ?? 'EXACT',
          confidence: args.confidence ?? existing?.confidence ?? 1,
          matchingFields: importJsonValue(
            args.matchingFields ?? existing?.matchingFields ?? {},
          ),
          isActive: true,
          isPrimary: args.isPrimary,
          syncDirection:
            existing?.syncDirection === 'EXPORT' ||
            existing?.syncDirection === 'BIDIRECTIONAL'
              ? 'BIDIRECTIONAL'
              : 'IMPORT',
          lastSyncedAt: new Date(),
          createdBy: 'import-pipeline',
        },
        create: {
          activityId: args.activityId,
          thirdPartyActivityId: args.thirdPartyActivityId,
          mappingType: args.mappingType ?? 'EXACT',
          confidence: args.confidence ?? 1,
          matchingFields: importJsonValue(args.matchingFields ?? {}),
          isActive: true,
          isPrimary: args.isPrimary,
          syncDirection: 'IMPORT',
          lastSyncedAt: new Date(),
          createdBy: 'import-pipeline',
        },
      });
    };
    if (args.client) {
      await persist(args.client);
    } else {
      await this.prisma.$transaction(async (tx) => persist(tx));
    }
  }

  /**
   * 提交已经完整上传的 canonical 数据集。
   *
   * staging 阶段不修改任何线上指针；这里在活动级事务锁内重新确认 primary
   * 未变化，再一次性切换 source、Activity 摘要、laps、Parquet 指针和 legacy
   * mapping。并发窗口里如果已有别的 worker 先提交，当前 item 进入正常重试，
   * 重新执行质量选择，而不是覆盖新 primary。
   */
  async commitStagedDataset(args: {
    token: CanonicalDatasetCommitToken;
    userId: string;
    batchJobId?: string | null;
    sourceObjectId?: string | null;
    payload: CanonicalActivityPayload;
    stagedParquetFiles: StagedActivityParquetFile[];
    itemJobId?: string;
    itemLockToken?: string;
  }): Promise<Activity> {
    const resolvedCanonical = resolveSanitizedCanonicalPayload(
      args.payload,
      args.token.sportDefinitionCode,
    );
    return this.publishImport(args, async (tx) => {
      // Acquire fitness user lock before activity write lock to match
      // ChronologicalActivityReplayService (fitness_revision trigger also takes
      // fitness:<userId> on activity/parquet writes) and avoid AB-BA deadlocks.
      if (typeof tx.$queryRaw === 'function') {
        await lockFitnessUser(tx, args.userId);
      }
      if (typeof tx.$executeRawUnsafe === 'function') {
        await acquireActivityWriteLock(tx, args.token.activityId);
      }
      if (args.itemJobId && args.itemLockToken) {
        const owner = await this.jobs.itemJobs(tx).findFirst({
          where: {
            id: args.itemJobId,
            userId: args.userId,
            lockToken: args.itemLockToken,
            status: 'PARQUET_BUILDING',
            leaseExpiresAt: { gt: new Date() },
          },
          select: { id: true },
        });
        if (!owner) throw new Error('ACTIVITY_DATASET_REPAIR_ITEM_FENCED');
      } else if (args.token.repair) {
        throw new Error('ACTIVITY_DATASET_REPAIR_ITEM_FENCED');
      }

      const [activity, currentPrimary] = await Promise.all([
        this.ingest.activity(tx).findFirst({
          where: { id: args.token.activityId, userId: args.userId },
        }),
        this.ingest.activitySource(tx).findFirst({
          where: {
            activityId: args.token.activityId,
            isPrimary: true,
            isActive: true,
          },
          orderBy: { createdAt: 'asc' },
          include: {
            canonicalSnapshot: {
              select: {
                payload: true,
                itemJob: {
                  select: {
                    status: true,
                    sourceRevision: true,
                    sourceObject: {
                      select: { importRevision: true, importRevokedAt: true },
                    },
                  },
                },
              },
            },
          },
        }),
      ]);
      if (!activity) {
        throw new Error(
          `Canonical activity ${args.token.activityId} no longer exists`,
        );
      }
      if ((currentPrimary?.id ?? null) !== args.token.expectedPrimarySourceId) {
        throw new Error(
          `Canonical primary changed while staging activity ${args.token.activityId}`,
        );
      }
      let preserveDeferredSport = false;
      if (args.token.repair) {
        const files = await this.sensorFiles.parquetFiles(tx).findMany({
          where: { activityId: activity.id },
        });
        const migration = await tx.activityDataMigration.findFirst({
          where: {
            id: args.token.repair.migrationId,
            userId: args.userId,
            status: 'MIGRATING',
          },
          select: { id: true, beforeManifest: true },
        });
        if (
          !migration ||
          !currentPrimary ||
          activity.state !== 1 ||
          currentPrimary.id !== args.token.repair.primarySourceId ||
          datasetRepairFingerprint(activity, currentPrimary, files) !==
            args.token.repair.expectedFingerprint
        ) {
          throw new Error('ACTIVITY_DATASET_REPAIR_CONFLICT');
        }
        const manifest = migration.beforeManifest as Prisma.JsonObject | null;
        const report = manifest?.sportRepairs as Prisma.JsonObject | undefined;
        const findings = report?.findings;
        // Rebuilding sensor facts must not silently decide a deferred sport conflict.
        preserveDeferredSport =
          Array.isArray(findings) &&
          findings.some(
            (finding) =>
              finding !== null &&
              typeof finding === 'object' &&
              !Array.isArray(finding) &&
              finding.activityId === activity.id &&
              finding.status === 'UNRESOLVED',
          );
      }

      const previousSummary = (
        currentPrimary?.canonicalSnapshot?.payload as unknown as
          | CanonicalActivityPayload
          | undefined
      )?.summary;
      const preserveSport =
        args.token.repair &&
        (preserveDeferredSport ||
          (previousSummary &&
            (activity.sportType !== previousSummary.sportType ||
              (previousSummary.subSportType &&
                activity.sportDefinitionCode !==
                  previousSummary.subSportType))));

      await this.ingest.activitySource(tx).updateMany({
        where: {
          activityId: args.token.activityId,
          isPrimary: true,
          isActive: true,
        },
        data: { isPrimary: false },
      });
      const source = await this.bindSource({
        activityId: args.token.activityId,
        userId: args.userId,
        batchJobId: args.batchJobId,
        sourceObjectId: args.sourceObjectId,
        canonicalSnapshotId: args.token.canonicalSnapshotId,
        payload: args.payload,
        provider: args.token.provider,
        isPrimary: true,
        quality: args.token.quality,
        client: tx,
      });
      await this.ingest.activitySource(tx).update({
        where: { id: source.id },
        data: {
          metadata: {
            ...(source.metadata as Prisma.InputJsonObject),
            materializationVersion: ACTIVITY_MATERIALIZATION_VERSION,
          },
        },
      });

      const incomingSessionRpe = normalizeCanonicalSessionRpe(
        args.payload.summary.sessionRpe,
      );
      const samePrimarySource = Boolean(
        currentPrimary &&
        currentPrimary.sourceKind === args.payload.source.kind &&
        currentPrimary.sourceUid === args.payload.source.sourceUid,
      );
      let rebuildFallbackTimezone =
        args.payload.summary.timezone ?? activity.timezone ?? null;
      if (
        !rebuildFallbackTimezone &&
        !normalizeActivityTitle(args.payload.summary.name) &&
        !normalizeActivityTitle(activity.activityName)
      ) {
        rebuildFallbackTimezone = (
          await this.timezoneInitializer.initializeFromAvailableSignals(
            args.userId,
          )
        ).timezone;
      }
      const incomingTitle = this.resolveIncomingTitleSync(
        args.payload.summary,
        rebuildFallbackTimezone,
      );
      const activeStrengthFusionCount =
        typeof tx.activityStrengthFusion?.count === 'function'
          ? await tx.activityStrengthFusion.count({
              where: {
                activityId: args.token.activityId,
                status: 'ACTIVE',
              },
            })
          : 0;
      const hasActiveStrengthFusion = activeStrengthFusionCount > 0;
      const mergedTitle = resolveMergedActivityTitle({
        existing: {
          activityName: activity.activityName,
          titleSource: activity.titleSource,
          originalTitle: activity.originalTitle,
        },
        incoming: incomingTitle,
        sameSource: samePrimarySource && !hasActiveStrengthFusion,
      });
      const updated = await this.ingest.activity(tx).update({
        where: { id: args.token.activityId },
        data: {
          ...this.resetDerivedActivityData(),
          ...this.sourceDerivedActivityData(
            args.payload,
            args.token.sportDefinitionCode,
            args.token.provider,
            resolvedCanonical.summary,
          ),
          // Upgrade or update title strictly according to the SSOT priority chain.
          ...(mergedTitle.changed &&
          activity.titleSource !== ActivityTitleSource.USER_CUSTOM
            ? {
                activityName: mergedTitle.activityName,
                titleSource: mergedTitle.titleSource as ActivityTitleSource,
                originalTitle: mergedTitle.originalTitle,
              }
            : {}),
          // Preserve manual or AI Coach edits; only backfill sessionRpe when currently null.
          ...(activity.sessionRpe == null && incomingSessionRpe !== undefined
            ? { sessionRpe: incomingSessionRpe }
            : {}),
          ...(preserveSport
            ? {
                sportType: activity.sportType,
                sportDefinitionCode: activity.sportDefinitionCode,
                subSport: activity.subSport,
              }
            : {}),
          processingStatus: ActivityProcessingStatus.ANALYZING,
          processingUpdatedAt: new Date(),
          readyAt: null,
        },
      });

      await this.ingest.activityLap(tx).deleteMany({
        where: { activityId: args.token.activityId },
      });
      if (resolvedCanonical.laps.length > 0) {
        await this.ingest.activityLap(tx).createMany({
          data: resolvedCanonical.laps.map((lap) =>
            this.mapLap(
              args.token.activityId,
              lap,
              typeof lap.index === 'number'
                ? resolvedCanonical.lapMaxSpeeds.get(lap.index)
                : undefined,
            ),
          ),
        });
      }
      if (
        Array.isArray(args.payload.strengthSets) &&
        !hasActiveStrengthFusion
      ) {
        await replaceCanonicalStrengthRows(
          tx,
          args.token.activityId,
          args.payload.strengthSets,
        );
      }

      const previousMapThumb = await this.ingest
        .activityMapThumbJob(tx)
        .findUnique({
          where: { activityId: args.token.activityId },
          select: { r2Key: true, r2DarkKey: true },
        });

      // 指标任务在缺少对应传感器列时会跳过写入，因此 primary 切换必须先
      // 清空旧数据集的派生行；否则“新来源没有功率”会错误保留旧 power
      // zones/Coggan/峰值。全部删除与主数据集指针切换处于同一事务。
      await Promise.all([
        this.ingest.activityZone(tx).deleteMany({
          where: { activityId: args.token.activityId },
        }),
        this.ingest.activityCoggan(tx).deleteMany({
          where: { activityId: args.token.activityId },
        }),
        this.ingest.activityBikeScore(tx).deleteMany({
          where: { activityId: args.token.activityId },
        }),
        this.ingest.activitySwimScore(tx).deleteMany({
          where: { activityId: args.token.activityId },
        }),
        this.ingest.activityGOVSS(tx).deleteMany({
          where: { activityId: args.token.activityId },
        }),
        this.ingest.activityCalculatedPower(tx).deleteMany({
          where: { activityId: args.token.activityId },
        }),
        this.ingest.activityTrimp(tx).deleteMany({
          where: { activityId: args.token.activityId },
        }),
        this.ingest.activityVO2Max(tx).deleteMany({
          where: { activityId: args.token.activityId },
        }),
        this.ingest.activityTrainingEffect(tx).deleteMany({
          where: { activityId: args.token.activityId },
        }),
        this.ingest.activityPeakMetric(tx).deleteMany({
          where: { activityId: args.token.activityId },
        }),
        this.ingest.activityPerformanceTT(tx).deleteMany({
          where: { activityId: args.token.activityId },
        }),
        this.ingest.activityFitnessMetricsSnapshot(tx).deleteMany({
          where: { activityId: args.token.activityId },
        }),
        this.ingest.activityPolyline(tx).deleteMany({
          where: { activityId: args.token.activityId },
        }),
        this.ingest.activityPolylineSegment(tx).deleteMany({
          where: { activityId: args.token.activityId },
        }),
        this.ingest.activityAiReview(tx).deleteMany({
          where: { activityId: args.token.activityId },
        }),
        tx.userBestMetric.deleteMany({
          where: { activityId: args.token.activityId },
        }),
        tx.userBestTT.deleteMany({
          where: { activityId: args.token.activityId },
        }),
        this.ingest.activityMapThumbJob(tx).updateMany({
          where: { activityId: args.token.activityId },
          data: {
            status: 'DEAD',
            r2Key: null,
            r2Url: null,
            r2DarkKey: null,
            r2DarkUrl: null,
            generatedAt: null,
            leaseExpiresAt: null,
            lockToken: null,
            lastError: 'Canonical activity dataset replaced',
          },
        }),
      ]);

      const previousParquetFiles = await this.sensorFiles
        .parquetFiles(tx)
        .findMany({
          where: { activityId: args.token.activityId },
          select: { parquetPath: true },
        });
      const stagedTypes = args.stagedParquetFiles.map((file) => file.type);
      if (stagedTypes.length > 0) {
        await this.sensorFiles.parquetFiles(tx).deleteMany({
          where: {
            activityId: args.token.activityId,
            type: { notIn: stagedTypes },
          },
        });
      } else {
        await this.sensorFiles.parquetFiles(tx).deleteMany({
          where: { activityId: args.token.activityId },
        });
      }
      for (const file of args.stagedParquetFiles) {
        await this.sensorFiles.parquetFiles(tx).upsert({
          where: {
            activityId_type: {
              activityId: args.token.activityId,
              type: file.type,
            },
          },
          update: {
            parquetPath: file.parquetPath,
            fileSize: file.fileSize,
            pointCount: file.pointCount,
            storageStrategy: file.storageStrategy,
            checksum: file.checksum,
          },
          create: {
            activityId: args.token.activityId,
            parquetPath: file.parquetPath,
            fileSize: file.fileSize,
            pointCount: file.pointCount,
            type: file.type,
            storageStrategy: file.storageStrategy,
            checksum: file.checksum,
          },
        });
      }
      const stagedPaths = new Set(
        args.stagedParquetFiles.map((file) => file.parquetPath),
      );
      const retiredPaths = Array.from(
        new Set(
          previousParquetFiles
            .map((file) => file.parquetPath)
            .filter((path) => path && !stagedPaths.has(path)),
        ),
      );
      const garbageAvailableAt = new Date(
        Date.now() + STORAGE_OBJECT_GARBAGE_GRACE_MS,
      );
      for (const parquetPath of retiredPaths) {
        await this.sensorFiles.garbage(tx).upsert({
          where: {
            bucket_objectKey: { bucket: 'default', objectKey: parquetPath },
          },
          create: {
            activityId: args.token.activityId,
            objectKey: parquetPath,
            bucket: 'default',
            reason: 'canonical_primary_replaced',
            availableAt: garbageAvailableAt,
          },
          update: {
            activityId: args.token.activityId,
            reason: 'canonical_primary_replaced',
            availableAt: garbageAvailableAt,
            lockedAt: null,
            lastError: null,
          },
        });
      }
      const previousMapKeys = Array.from(
        new Set(
          [previousMapThumb?.r2Key, previousMapThumb?.r2DarkKey].filter(
            (key): key is string => typeof key === 'string' && key.length > 0,
          ),
        ),
      );
      for (const objectKey of previousMapKeys) {
        await this.sensorFiles.garbage(tx).upsert({
          where: {
            bucket_objectKey: { bucket: 'public', objectKey },
          },
          create: {
            activityId: args.token.activityId,
            objectKey,
            bucket: 'public',
            reason: 'canonical_map_thumbnail_invalidated',
            availableAt: garbageAvailableAt,
          },
          update: {
            activityId: args.token.activityId,
            reason: 'canonical_map_thumbnail_invalidated',
            availableAt: garbageAvailableAt,
            lockedAt: null,
            lastError: null,
          },
        });
      }

      await this.upsertThirdPartyMapping({
        activityId: args.token.activityId,
        thirdPartyActivityId: args.token.thirdPartyActivityId,
        mappingType: args.token.mappingType,
        confidence: args.token.confidence,
        matchingFields: {
          ...args.token.matchingFields,
          activitySourceId: source.id,
        },
        isPrimary: true,
        client: tx,
      });

      if (this.strengthFusion && !hasActiveStrengthFusion) {
        await this.strengthFusion.tryFuseForWatchActivity({
          userId: args.userId,
          activityId: updated.id,
          tx,
        });
      }

      return updated;
    });
  }
  /**
   * 将 canonical payload 物化成 Activity
   * @param args
   * @returns
   */
  async materialize(args: {
    itemJobId: string;
    userId: string;
    batchJobId?: string | null;
    sourceObjectId?: string | null;
    payload: CanonicalActivityPayload;
    thirdPartyActivityId?: number;
    conflictRecoveryAttempt?: boolean;
    repair?: ActivityDatasetRepair;
    itemLockToken?: string;
  }): Promise<MaterializeResult> {
    // 实体化顺序：按来源复用 -> 按 dedupeKey 复用 -> 创建新 activity，并绑定 activitySource。
    const provider =
      args.payload.source.kind === ImportSourceKind.FILE
        ? ThirdPartyProvider.upload
        : (args.payload.source.provider ??
          providerFromSourceKind(args.payload.source.kind));
    // 确定运动定义代码
    const sportDefinitionCode = await this.resolveSportDefinitionCode(
      args.payload,
      provider,
    );
    // Retain the source subtype so a later repair preserves subtype-only edits.
    args = {
      ...args,
      payload: {
        ...args.payload,
        summary: { ...args.payload.summary, subSportType: sportDefinitionCode },
      },
    };
    if (
      (!args.payload.summary.sportType ||
        args.payload.summary.sportType === 'UNKNOWN') &&
      sportDefinitionCode !== 'OTHER'
    ) {
      const definition = await this.sportCatalog.get(sportDefinitionCode);
      if (definition && definition.family !== 'UNKNOWN') {
        const summary = {
          ...args.payload.summary,
          sportType: definition.family,
        };
        const datasetChecksum = buildCanonicalDatasetChecksum({
          sportType: summary.sportType,
          startTime: summary.startTime,
          endTime: summary.endTime,
          distance: summary.distance,
          elapsedTime: summary.elapsedTime,
          timerTime: summary.timerTime,
          laps: args.payload.laps ?? [],
          records: args.payload.records ?? [],
          lengths: args.payload.lengths ?? [],
          strengthSets: args.payload.strengthSets,
        });
        args = {
          ...args,
          payload: {
            ...args.payload,
            summary,
            source: {
              ...args.payload.source,
              sourceChecksum:
                args.payload.source.sourceChecksum ===
                args.payload.identity.datasetChecksum
                  ? datasetChecksum
                  : args.payload.source.sourceChecksum,
            },
            identity: {
              ...args.payload.identity,
              datasetChecksum,
              dedupeKey: buildCanonicalDedupeKey({
                sourceUid: args.payload.source.sourceUid,
                sportType: summary.sportType,
                startTime: summary.startTime,
                distance: summary.distance,
                elapsedTime: summary.elapsedTime,
              }),
            },
          },
        };
      }
    }
    const snapshot = await this.upsertCanonicalSnapshot(args);
    const resolvedTitle = await this.resolveActivityTitle({
      userId: args.userId,
      summary: args.payload.summary,
    });
    // 确定数据集质量
    const quality = this.datasetSelector.evaluate(args.payload);
    // 统一裁剪污染尾段并清洗摘要/分圈
    const resolvedCanonical = resolveSanitizedCanonicalPayload(
      args.payload,
      sportDefinitionCode,
    );
    const resolvedSummary = resolvedCanonical.summary;
    // 确定校验和
    const incomingChecksum =
      args.payload.source.sourceChecksum ??
      args.payload.identity.datasetChecksum;
    const association = await this.association.resolve({
      userId: args.userId,
      payload: args.payload,
      thirdPartyActivityId: args.thirdPartyActivityId,
    });
    if (args.repair && !association.activity) {
      throw new Error('ACTIVITY_DATASET_REPAIR_TARGET_MISMATCH');
    }

    if (association.activity) {
      const activity = association.activity;
      if (args.repair && activity.id !== args.repair.activityId) {
        throw new Error('ACTIVITY_DATASET_REPAIR_TARGET_MISMATCH');
      }
      const incomingActiveStrengthSetCount = Array.isArray(
        args.payload.strengthSets,
      )
        ? args.payload.strengthSets.filter((set) => set.setType === 'ACTIVE')
            .length
        : null;
      const [
        existingSource,
        currentPrimary,
        currentParquetFiles,
        currentFitStrengthSetCount,
      ] = await Promise.all([
        this.prisma.activitySource.findUnique({
          where: {
            activity_source_identity_unique: {
              userId: args.userId,
              sourceKind: args.payload.source.kind,
              sourceUid: args.payload.source.sourceUid,
            },
          },
          include: {
            canonicalSnapshot: {
              select: { payload: true },
            },
          },
        }),
        this.prisma.activitySource.findFirst({
          where: { activityId: activity.id, isPrimary: true, isActive: true },
          orderBy: { createdAt: 'asc' },
          include: {
            canonicalSnapshot: {
              select: {
                payload: true,
                itemJob: {
                  select: {
                    status: true,
                    sourceRevision: true,
                    sourceObject: {
                      select: { importRevision: true, importRevokedAt: true },
                    },
                  },
                },
              },
            },
          },
        }),
        this.sensorFiles.parquetFiles().findMany({
          where: { activityId: activity.id },
          select: {
            type: true,
            pointCount: true,
            parquetPath: true,
            checksum: true,
          },
        }),
        incomingActiveStrengthSetCount == null
          ? Promise.resolve(0)
          : this.prisma.activityStrengthSet.count({
              where: {
                source: 'FIT',
                exercise: { activityId: activity.id },
              },
            }),
      ]);
      const repairCommitted =
        args.repair &&
        (currentPrimary?.metadata as Record<string, unknown> | null)
          ?.repairItemJobId === args.itemJobId;
      if (args.repair && !repairCommitted) {
        const migration = await this.prisma.activityDataMigration.findFirst({
          where: {
            id: args.repair.migrationId,
            userId: args.userId,
            status: 'MIGRATING',
          },
          select: { id: true },
        });
        if (
          !migration ||
          activity.state !== 1 ||
          !currentPrimary ||
          existingSource?.id !== currentPrimary.id ||
          currentPrimary.id !== args.repair.primarySourceId ||
          incomingChecksum !== args.repair.sourceChecksum ||
          datasetRepairFingerprint(
            activity,
            currentPrimary,
            currentParquetFiles,
          ) !== args.repair.expectedFingerprint
        ) {
          throw new Error('ACTIVITY_DATASET_REPAIR_CONFLICT');
        }
      }
      if (args.repair) {
        args.payload.metadata = {
          ...args.payload.metadata,
          repairItemJobId: args.itemJobId,
        };
      }
      const storedCurrentQuality = ((
        currentPrimary?.metadata as Record<string, unknown> | null
      )?.datasetQuality ?? null) as DatasetQuality | null;
      const currentPayload = currentPrimary?.canonicalSnapshot
        ?.payload as unknown as CanonicalActivityPayload | undefined;
      const currentQuality =
        currentPayload &&
        storedCurrentQuality?.version !== ACTIVITY_DATASET_QUALITY_VERSION
          ? this.datasetSelector.evaluate(currentPayload)
          : (storedCurrentQuality ??
            (currentPayload
              ? this.datasetSelector.evaluate(currentPayload)
              : currentPrimary
                ? this.datasetSelector.evaluateLegacyActivity(
                    activity,
                    currentParquetFiles,
                  )
                : null));
      if (
        currentPrimary &&
        currentQuality &&
        storedCurrentQuality?.version !== currentQuality.version
      ) {
        const metadata =
          currentPrimary.metadata &&
          typeof currentPrimary.metadata === 'object' &&
          !Array.isArray(currentPrimary.metadata)
            ? (currentPrimary.metadata as Record<string, unknown>)
            : {};
        await this.prisma.activitySource.update({
          where: { id: currentPrimary.id },
          data: {
            metadata: {
              ...metadata,
              datasetQuality: currentQuality,
              datasetQualityOrigin: currentPayload
                ? 'canonical_snapshot_v2'
                : 'legacy_activity_estimate_v1',
            } as Prisma.InputJsonValue,
          },
        });
      }
      const sameChecksum = Boolean(
        incomingChecksum &&
        (currentPrimary?.sourceChecksum ??
          currentPayload?.identity.datasetChecksum) === incomingChecksum,
      );
      const promote =
        !existingSource?.isPrimary &&
        (!currentPrimary ||
          this.datasetSelector.shouldPromote({
            incoming: quality,
            current: currentQuality,
            sameChecksum,
            incomingSourceKind: args.payload.source.kind,
            currentSourceKind: currentPrimary.sourceKind,
          }));
      const incomingAvailability = args.payload.metadata?.dataAvailability as
        | { kind?: string }
        | undefined;
      // A missing-stream revision must not replace the source's sampled dataset.
      const preserveRicherPrimary = Boolean(
        existingSource?.isPrimary &&
        incomingAvailability?.kind === 'SUMMARY_ONLY' &&
        ((currentQuality?.recordCount ?? 0) > 0 ||
          (currentQuality?.strengthSetCount ?? 0) > 0),
      );
      const primaryDatasetChanged = Boolean(
        !preserveRicherPrimary &&
        existingSource?.isPrimary &&
        (existingSource.sourceChecksum !== incomingChecksum ||
          (currentPayload != null &&
            currentPayload.identity.datasetChecksum !==
              args.payload.identity.datasetChecksum) ||
          (Array.isArray(args.payload.strengthSets) &&
            args.payload.strengthSets.length > 0 &&
            !Array.isArray(currentPayload?.strengthSets)) ||
          (incomingActiveStrengthSetCount != null &&
            currentFitStrengthSetCount !== incomingActiveStrengthSetCount)),
      );

      const primaryChanged = promote;
      const previousOwner = currentPrimary?.canonicalSnapshot?.itemJob;
      const previousInputSuperseded = Boolean(
        previousOwner &&
        (['SKIPPED', 'DEAD'].includes(previousOwner.status) ||
          previousOwner.sourceObject.importRevokedAt ||
          (previousOwner.sourceObject.importRevision &&
            previousOwner.sourceObject.importRevision !==
              previousOwner.sourceRevision)),
      );
      // Activity/primary source are persisted before Parquet/LIGHT metrics finish.
      // Recover both same-item retries and replacement retries whose prior owner died
      // while the activity was still PARQUET_READY/ANALYZING.
      const recoveringCommittedItem = Boolean(
        existingSource?.isPrimary &&
        (existingSource.canonicalSnapshotId === snapshot.id ||
          (sameChecksum && previousOwner?.status === 'DEAD')) &&
        (activity.processingStatus === ActivityProcessingStatus.PARQUET_READY ||
          activity.processingStatus === ActivityProcessingStatus.ANALYZING),
      );
      const recoveryRequired = Boolean(
        (needsMaterializationRecovery(activity.processingStatus) ||
          recoveringCommittedItem) &&
        (existingSource?.isPrimary || sameChecksum || !currentPrimary),
      );
      if (
        preserveRicherPrimary &&
        (activity.processingStatus !== ActivityProcessingStatus.READY ||
          args.repair)
      ) {
        // Recover the sampled input instead of reporting its summary revision as done.
        throw new Error('SAMPLED_PRIMARY_RECOVERY_REQUIRED');
      }
      const shouldRebuild =
        !preserveRicherPrimary &&
        (primaryChanged ||
          primaryDatasetChanged ||
          recoveryRequired ||
          Boolean(args.repair && !repairCommitted));
      const isPrimary = Boolean(existingSource?.isPrimary || promote);

      if (
        shouldRebuild &&
        !recoveringCommittedItem &&
        !previousInputSuperseded &&
        (activity.processingStatus === ActivityProcessingStatus.PARQUET_READY ||
          activity.processingStatus === ActivityProcessingStatus.ANALYZING)
      ) {
        throw new Error(
          `Canonical activity ${activity.id} is still analyzing another dataset`,
        );
      }

      const bindArgs = {
        activityId: activity.id,
        userId: args.userId,
        batchJobId: args.batchJobId,
        sourceObjectId: args.sourceObjectId,
        canonicalSnapshotId: snapshot.id,
        payload: args.payload,
        provider,
        isPrimary,
        quality,
      };
      if (shouldRebuild) {
        const selectionReason = primaryChanged
          ? 'quality_margin'
          : primaryDatasetChanged
            ? 'primary_dataset_changed'
            : 'recovery';
        return {
          activity,
          created: false,
          reusedReason:
            association.reason === 'new' ? null : association.reason,
          shouldRebuild: true,
          primaryChanged,
          primaryDatasetChanged,
          outcome: 'PRIMARY_REBUILT',
          selection: {
            reason: selectionReason,
            previousPrimarySourceId: currentPrimary?.id ?? null,
            incomingSourceUid: args.payload.source.sourceUid,
            currentQuality,
            incomingQuality: quality,
            sameChecksum,
            associationReason: association.reason,
            mappingType: association.mappingType ?? null,
            confidence: association.confidence ?? null,
            matchingFields: association.matchingFields ?? {},
          },
          pendingCommit: {
            activityId: activity.id,
            expectedPrimarySourceId: currentPrimary?.id ?? null,
            canonicalSnapshotId: snapshot.id,
            sportDefinitionCode,
            provider,
            quality,
            thirdPartyActivityId: args.thirdPartyActivityId,
            mappingType: association.mappingType,
            confidence: association.confidence,
            matchingFields: {
              associationReason: association.reason,
              ...(association.matchingFields ?? {}),
            },
            repair: args.repair,
          },
        };
      }

      const preserveInFlightPrimarySnapshot = Boolean(
        existingSource?.id === currentPrimary?.id &&
        sameChecksum &&
        existingSource?.canonicalSnapshotId !== snapshot.id &&
        (activity.processingStatus === ActivityProcessingStatus.PARQUET_READY ||
          activity.processingStatus === ActivityProcessingStatus.ANALYZING),
      );
      // 同来源重复 item 可以在当前数据集分析期间成功去重，但不能把 primary
      // source 的 snapshot 指针改到另一个 item，否则原提交 item 崩溃恢复时会
      // 失去“这是我提交的数据集”这一 fencing token。
      // Preserve manual or AI Coach edits; only backfill sessionRpe when null
      // and upgrade activity titles according to the SSOT priority chain.
      const incomingSessionRpe = normalizeCanonicalSessionRpe(
        args.payload.summary.sessionRpe,
      );
      const previousSecondaryTitle = readPreviousSourceTitle(existingSource);
      const existingTitleAnchor =
        normalizeActivityTitle(activity.originalTitle) ??
        normalizeActivityTitle(activity.activityName);
      const secondaryContributedCurrentTitle = Boolean(
        existingSource &&
        existingSource.activityId === activity.id &&
        previousSecondaryTitle &&
        existingTitleAnchor &&
        previousSecondaryTitle === existingTitleAnchor,
      );
      const sameAssociatedSource = Boolean(
        (existingSource &&
          currentPrimary &&
          existingSource.id === currentPrimary.id) ||
        secondaryContributedCurrentTitle,
      );
      const hasExistingTitleMetadata =
        activity.activityName !== undefined ||
        activity.titleSource !== undefined;
      const mergedAssociatedTitle =
        !preserveInFlightPrimarySnapshot && hasExistingTitleMetadata
          ? resolveMergedActivityTitle({
              existing: {
                activityName: activity.activityName,
                titleSource: activity.titleSource,
                originalTitle: activity.originalTitle,
              },
              incoming: resolvedTitle,
              sameSource: sameAssociatedSource,
            })
          : null;
      let resolvedActivity = activity;
      const bind = async (client?: PrismaTx) => {
        const boundSource =
          preserveInFlightPrimarySnapshot || preserveRicherPrimary
            ? currentPrimary!
            : await this.bindSource({ ...bindArgs, client });
        const activityModel = this.ingest.activity(client);
        if (activity.sessionRpe == null && incomingSessionRpe !== undefined) {
          if (typeof activityModel.updateMany === 'function') {
            const backfilled = await activityModel.updateMany({
              where: {
                id: activity.id,
                userId: args.userId,
                sessionRpe: null,
              },
              data: { sessionRpe: incomingSessionRpe },
            });
            if (backfilled.count === 1) {
              resolvedActivity = {
                ...resolvedActivity,
                sessionRpe: incomingSessionRpe,
              };
            }
          } else {
            await activityModel.update({
              where: { id: activity.id },
              data: { sessionRpe: incomingSessionRpe },
            });
            resolvedActivity = {
              ...resolvedActivity,
              sessionRpe: incomingSessionRpe,
            };
          }
        }
        if (
          mergedAssociatedTitle?.changed &&
          activity.titleSource !== ActivityTitleSource.USER_CUSTOM
        ) {
          const titlePatch = {
            activityName: mergedAssociatedTitle.activityName,
            titleSource:
              mergedAssociatedTitle.titleSource as ActivityTitleSource,
            originalTitle: mergedAssociatedTitle.originalTitle,
          };
          if (typeof activityModel.updateMany === 'function') {
            const upgraded = await activityModel.updateMany({
              where: {
                id: activity.id,
                userId: args.userId,
                OR: [
                  { titleSource: null },
                  { titleSource: { not: ActivityTitleSource.USER_CUSTOM } },
                ],
              },
              data: titlePatch,
            });
            if (upgraded.count === 1) {
              resolvedActivity = {
                ...resolvedActivity,
                ...titlePatch,
              };
            }
          } else {
            await activityModel.update({
              where: { id: activity.id },
              data: titlePatch,
            });
            resolvedActivity = {
              ...resolvedActivity,
              ...titlePatch,
            };
          }
        }
        await this.upsertThirdPartyMapping({
          client,
          activityId: activity.id,
          thirdPartyActivityId: args.thirdPartyActivityId,
          mappingType: association.mappingType,
          confidence: association.confidence,
          matchingFields: {
            associationReason: association.reason,
            ...(association.matchingFields ?? {}),
            activitySourceId: boundSource.id,
          },
          isPrimary,
        });
      };
      if (args.itemLockToken) await this.publishImport(args, bind);
      else await bind();
      return {
        activity: resolvedActivity,
        created: false,
        reusedReason: association.reason === 'new' ? null : association.reason,
        shouldRebuild,
        primaryChanged,
        primaryDatasetChanged,
        outcome: 'ASSOCIATED_NO_REBUILD',
        pendingCommit: null,
        selection: {
          reason: sameChecksum ? 'same_checksum' : 'kept_current',
          previousPrimarySourceId: currentPrimary?.id ?? null,
          incomingSourceUid: args.payload.source.sourceUid,
          currentQuality,
          incomingQuality: quality,
          sameChecksum,
          associationReason: association.reason,
          mappingType: association.mappingType ?? null,
          confidence: association.confidence ?? null,
          matchingFields: association.matchingFields ?? {},
        },
      };
    }

    const existingBySource = await this.prisma.activitySource.findUnique({
      where: {
        activity_source_identity_unique: {
          userId: args.userId,
          sourceKind: args.payload.source.kind,
          sourceUid: args.payload.source.sourceUid,
        },
      },
      include: { activity: true },
    });
    if (existingBySource?.activity) {
      this.logger.debug(
        `Retrying concurrent association sourceUid=${importLogId(args.payload.source.sourceUid)} activityId=${existingBySource.activity.id}`,
      );
      return this.materialize({
        ...args,
        conflictRecoveryAttempt: true,
      });
    }

    let activity: Activity;
    let createdPrimarySourceId: string | null = null;
    try {
      const lockedResult = await this.publishImport(args, async (tx) => {
        // 两个 worker 可能在不同进程同时处理手动上传和 webhook。只在候选
        // 复查与 Activity/Source 创建期间持有用户级事务锁；解析和分析均在锁外。
        await acquireHashtextAdvisoryXactLock(tx, args.userId);
        const concurrentAssociation = await this.association.resolve({
          userId: args.userId,
          payload: args.payload,
          thirdPartyActivityId: args.thirdPartyActivityId,
          client: tx,
        });
        if (concurrentAssociation.activity) {
          return { activity: concurrentAssociation.activity, created: false };
        }

        const incomingSessionRpe = normalizeCanonicalSessionRpe(
          args.payload.summary.sessionRpe,
        );
        const created = await this.ingest.activity(tx).create({
          data: {
            hashId: generateRandomDights(),
            userId: args.userId,
            createdByBatchJobId: args.batchJobId ?? undefined,
            fileKey: args.payload.source.fileKey ?? undefined,
            fileName: args.payload.source.fileName ?? undefined,
            fileType:
              args.payload.source.fileName?.split('.').pop()?.toLowerCase() ??
              undefined,
            activityName: resolvedTitle.activityName,
            titleSource: resolvedTitle.titleSource,
            originalTitle: resolvedTitle.originalTitle,
            description: args.payload.summary.description ?? undefined,
            sportType: args.payload.summary.sportType,
            sportDefinitionCode,
            subSport: args.payload.summary.subSport ?? null,
            timestamp: resolvedSummary.timestamp
              ? new Date(resolvedSummary.timestamp)
              : resolvedSummary.startTime
                ? new Date(resolvedSummary.startTime)
                : undefined,
            startTime: resolvedSummary.startTime
              ? new Date(resolvedSummary.startTime)
              : undefined,
            endTime: resolvedSummary.endTime
              ? new Date(resolvedSummary.endTime)
              : undefined,
            timezone:
              this.resolvePersistedTimezone(
                args.payload,
                sportDefinitionCode,
              ) ?? undefined,
            startLat: resolvedSummary.startLat ?? undefined,
            startLng: resolvedSummary.startLng ?? undefined,
            endLat: resolvedSummary.endLat ?? undefined,
            endLng: resolvedSummary.endLng ?? undefined,
            timerTime: resolvedSummary.timerTime ?? undefined,
            elapsedTime: resolvedSummary.elapsedTime ?? undefined,
            distance: resolvedSummary.distance ?? undefined,
            ascent: resolvedSummary.ascent ?? undefined,
            descent: resolvedSummary.descent ?? undefined,
            enhancedAscent: resolvedSummary.enhancedAscent ?? undefined,
            enhancedDescent: resolvedSummary.enhancedDescent ?? undefined,
            avgHeartRate: resolvedSummary.avgHeartRate ?? undefined,
            maxHeartRate: resolvedSummary.maxHeartRate ?? undefined,
            avgPower: resolvedSummary.avgPower ?? undefined,
            maxPower: resolvedSummary.maxPower ?? undefined,
            avgSpeed:
              resolveCanonicalAverageSpeed({
                distance: resolvedSummary.distance,
                timerTime: resolvedSummary.timerTime,
                elapsedTime: resolvedSummary.elapsedTime,
                avgSpeed: resolvedSummary.avgSpeed,
              }) ?? undefined,
            maxSpeed: resolvedSummary.maxSpeed ?? undefined,
            avgCadence: resolvedSummary.avgCadence ?? undefined,
            maxCadence: resolvedSummary.maxCadence ?? undefined,
            calories: resolvedSummary.calories ?? undefined,
            poolLength: resolvedSummary.poolLength ?? undefined,
            poolLengthUnit: resolvedSummary.poolLengthUnit ?? undefined,
            numLaps: resolvedSummary.numLaps ?? undefined,
            numLengths: resolvedSummary.numLengths ?? undefined,
            numActiveLengths: resolvedSummary.numActiveLengths ?? undefined,
            ...(incomingSessionRpe !== undefined
              ? { sessionRpe: incomingSessionRpe }
              : {}),
            thirdPartyProvider: provider ?? undefined,
            thirdPartyActivityId: args.payload.source.externalId ?? undefined,
            processingStatus: ActivityProcessingStatus.MATERIALIZED,
            processingUpdatedAt: new Date(),
          } satisfies Prisma.ActivityUncheckedCreateInput,
        });

        if (resolvedCanonical.laps.length > 0) {
          await this.ingest.activityLap(tx).createMany({
            data: resolvedCanonical.laps.map((lap) =>
              this.mapLap(
                created.id,
                lap,
                typeof lap.index === 'number'
                  ? resolvedCanonical.lapMaxSpeeds.get(lap.index)
                  : undefined,
              ),
            ),
          });
        }
        if (Array.isArray(args.payload.strengthSets)) {
          await replaceCanonicalStrengthRows(
            tx,
            created.id,
            args.payload.strengthSets,
          );
        }

        const createdSource = await this.ingest.activitySource(tx).create({
          data: {
            activityId: created.id,
            userId: args.userId,
            batchJobId: args.batchJobId ?? undefined,
            sourceObjectId: args.sourceObjectId ?? undefined,
            canonicalSnapshotId: snapshot.id,
            sourceKind: args.payload.source.kind,
            provider: provider ?? undefined,
            sourceUid: args.payload.source.sourceUid,
            accountRef: args.payload.source.accountRef,
            externalId: args.payload.source.externalId,
            fileName: args.payload.source.fileName,
            fileKey: args.payload.source.fileKey,
            dedupeKey: args.payload.identity.dedupeKey,
            sourceChecksum: incomingChecksum,
            metadata: {
              ...(args.payload.metadata ?? {}),
              checksumAlgorithm: 'sha256',
              datasetQuality: quality,
            } as Prisma.InputJsonValue,
            isPrimary: true,
            isActive: true,
            lastImportedAt: new Date(),
            sourceUpdatedAt: args.payload.summary.endTime
              ? new Date(args.payload.summary.endTime)
              : undefined,
          } satisfies Prisma.ActivitySourceUncheckedCreateInput,
        });

        await this.upsertThirdPartyMapping({
          activityId: created.id,
          thirdPartyActivityId: args.thirdPartyActivityId,
          mappingType: 'EXACT',
          confidence: 1,
          matchingFields: { associationReason: 'new' },
          isPrimary: true,
          client: tx,
        });
        return {
          activity: created,
          created: true,
          primarySourceId: createdSource.id,
        };
      });
      if (!lockedResult.created) {
        // 锁内复查发现另一个 worker 已先创建；事务结束后重新走统一关联分支，
        // 补齐当前 source/mapping 和 primary 选举。
        return this.materialize(args);
      }
      activity = lockedResult.activity;
      createdPrimarySourceId = lockedResult.primarySourceId ?? null;
    } catch (error) {
      // 多个 worker 可能同时通过前置检查。唯一键冲突时，回查胜出的活动并
      // 补齐来源映射，把并发冲突收敛成一次成功复用，而不是进入失败重试。
      if (
        (error as { code?: string } | null)?.code === 'P2002' &&
        !args.conflictRecoveryAttempt
      ) {
        const concurrent = await this.association.resolve({
          userId: args.userId,
          payload: args.payload,
          thirdPartyActivityId: args.thirdPartyActivityId,
        });
        if (concurrent.activity) {
          // 重新进入统一关联分支，确保 source、mapping、primary 选举和
          // shouldRebuild 语义与普通导入完全一致。只允许恢复一次，避免
          // 非并发型唯一键错误导致无限递归。
          return this.materialize({
            ...args,
            conflictRecoveryAttempt: true,
          });
        }
      }
      throw error;
    }

    const resolvedEnvironment = this.classifyPayloadEnvironment(
      args.payload,
      sportDefinitionCode,
    );
    let resolvedActivity = activity;
    if (
      !resolvedEnvironment.isIndoorOrVirtual &&
      !activity.timezone &&
      activity.startLat != null &&
      activity.startLng != null
    ) {
      const inferred = this.timezoneInference.findIanaTimezone(
        Number(activity.startLat),
        Number(activity.startLng),
      );
      if (inferred) {
        resolvedActivity = await this.publishImport(args, (tx) =>
          tx.activity.update({
            where: { id: activity.id },
            data: { timezone: inferred },
          }),
        );
      }
    }

    if (!resolvedEnvironment.isIndoorOrVirtual) {
      await this.timezoneInitializer.initializeFromCoordinateActivity(
        args.userId,
        {
          ...resolvedActivity,
          sportDefinitionCode,
          metadata: args.payload.metadata,
          fileName: args.payload.source.fileName,
        },
      );
    }

    if (this.strengthFusion && !args.itemLockToken) {
      await this.strengthFusion.tryFuseForWatchActivity({
        userId: args.userId,
        activityId: resolvedActivity.id,
      });
    }

    return {
      activity: resolvedActivity,
      created: true,
      reusedReason: null,
      shouldRebuild: true,
      primaryChanged: true,
      primaryDatasetChanged: true,
      outcome: 'CREATED',
      pendingCommit: args.itemLockToken
        ? {
            activityId: resolvedActivity.id,
            expectedPrimarySourceId: createdPrimarySourceId,
            canonicalSnapshotId: snapshot.id,
            sportDefinitionCode,
            provider,
            quality,
            thirdPartyActivityId: args.thirdPartyActivityId,
            mappingType: 'EXACT',
            confidence: 1,
            matchingFields: { associationReason: 'new' },
          }
        : null,
      selection: {
        reason: 'first_source',
        previousPrimarySourceId: null,
        incomingSourceUid: args.payload.source.sourceUid,
        currentQuality: null,
        incomingQuality: quality,
        sameChecksum: false,
        associationReason: 'new',
        mappingType: 'EXACT',
        confidence: 1,
        matchingFields: {},
      },
    };
  }
}
