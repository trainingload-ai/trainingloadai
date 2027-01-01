import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { RUNNING_PACE_ESTIMATE_VERSION } from '@/algorithm/GOVSS';
import {
  fitnessTimelineFingerprint,
  preEncodeCanonicalValue,
} from '@/algorithm/fitness-timeline';
import { PrismaService } from '@/prisma/prisma.service';

export type ActivityInputDimension =
  | 'HEART_RATE'
  | 'POWER'
  | 'PACE'
  | 'PROFILE'
  | 'LOAD';

export type ActivityInputFingerprints = {
  overall: string;
  dimensions: Record<ActivityInputDimension, string>;
};

export const ACTIVITY_INPUT_PARQUET_SELECT =
  Prisma.validator<Prisma.ActivityParquetFileSelect>()({
    id: true,
    type: true,
    checksum: true,
    pointCount: true,
    fileSize: true,
    storageStrategy: true,
    parquetPath: true,
  });

export const ACTIVITY_INPUT_LAP_SELECT =
  Prisma.validator<Prisma.ActivityLapSelect>()({
    id: true,
    index: true,
    sportType: true,
    startTime: true,
    endTime: true,
    timerTime: true,
    elapsedTime: true,
    distance: true,
    ascent: true,
    descent: true,
    cycles: true,
    work: true,
    strokes: true,
    maxSpeed: true,
    avgSpeed: true,
    avgPower: true,
    maxPower: true,
    normalizedPower: true,
    avgCadence: true,
    maxCadence: true,
    avgHeartRate: true,
    maxHeartRate: true,
    calories: true,
  });

export const ACTIVITY_INPUT_SOURCE_SELECT =
  Prisma.validator<Prisma.ActivitySourceSelect>()({
    id: true,
    sourceKind: true,
    provider: true,
    sourceUid: true,
    sourceChecksum: true,
    metadata: true,
  });

export type ActivityInputParquetRow = Prisma.ActivityParquetFileGetPayload<{
  select: typeof ACTIVITY_INPUT_PARQUET_SELECT;
}>;
export type ActivityInputLapRow = Prisma.ActivityLapGetPayload<{
  select: typeof ACTIVITY_INPUT_LAP_SELECT;
}>;
export type ActivityInputSourceRow = Prisma.ActivitySourceGetPayload<{
  select: typeof ACTIVITY_INPUT_SOURCE_SELECT;
}>;

export type PreloadedActivityInputRow = {
  id: number;
  startTime: Date | null;
  endTime: Date | null;
  timezone: string | null;
  sportType: string | null;
  sportDefinitionCode: string | null;
  subSport: number | null;
  timerTime: number | null;
  elapsedTime: number | null;
  distance: number | null;
  ascent: number | null;
  descent: number | null;
  poolLength: number | null;
  poolLengthUnit: string | null;
  numLaps: number | null;
  numLengths: number | null;
  numActiveLengths: number | null;
  minPower: number | null;
  maxPower: number | null;
  avgPower: number | null;
  avgCadence: number | null;
  maxCadence: number | null;
  avgHeartRate: number | null;
  maxHeartRate: number | null;
  minHeartRate: number | null;
  maxSpeed: number | null;
  avgSpeed: number | null;
  cycles: number | null;
  work: number | null;
  strokes: number | null;
  sessionRpe: number | null;
  eftp: number | null;
  ecp: number | null;
  ewPrime: number | null;
  epmax: number | null;
  parquetFiles: readonly ActivityInputParquetRow[];
  laps: readonly ActivityInputLapRow[];
  activitySources: readonly ActivityInputSourceRow[];
};

/**
 * Builds low-cost fingerprints for every raw activity input consumed by
 * HEAVY analysis. Only database metadata, checksums and lap summaries are
 * read; Parquet point data is intentionally excluded.
 */
@Injectable()
export class ActivityInputFingerprintService {
  constructor(private readonly prisma: PrismaService) {}

  async resolve(
    activityId: number,
    preloaded?: PreloadedActivityInputRow,
  ): Promise<ActivityInputFingerprints> {
    if (preloaded) {
      return this.resolveFromPreloaded(preloaded);
    }
    const activity = await this.prisma.activity.findUniqueOrThrow({
      where: { id: activityId },
      select: {
        id: true,
        startTime: true,
        endTime: true,
        timezone: true,
        sportType: true,
        sportDefinitionCode: true,
        subSport: true,
        timerTime: true,
        elapsedTime: true,
        distance: true,
        ascent: true,
        descent: true,
        poolLength: true,
        poolLengthUnit: true,
        numLaps: true,
        numLengths: true,
        numActiveLengths: true,
        minPower: true,
        maxPower: true,
        avgPower: true,
        avgCadence: true,
        maxCadence: true,
        avgHeartRate: true,
        maxHeartRate: true,
        minHeartRate: true,
        maxSpeed: true,
        avgSpeed: true,
        cycles: true,
        work: true,
        strokes: true,
        sessionRpe: true,
        eftp: true,
        ecp: true,
        ewPrime: true,
        epmax: true,
        parquetFiles: {
          orderBy: [{ type: 'asc' }, { id: 'asc' }],
          select: ACTIVITY_INPUT_PARQUET_SELECT,
        },
        laps: {
          orderBy: [{ index: 'asc' }, { id: 'asc' }],
          select: ACTIVITY_INPUT_LAP_SELECT,
        },
        activitySources: {
          where: { isActive: true, isPrimary: true },
          orderBy: { id: 'asc' },
          select: ACTIVITY_INPUT_SOURCE_SELECT,
        },
      },
    });
    return this.resolveFromPreloaded(activity);
  }

  resolveFromPreloaded(
    activity: PreloadedActivityInputRow,
  ): ActivityInputFingerprints {
    // sampleSec and calories are derived caches, never raw inputs: HEAVY
    // initializes the former and recomputes the latter even without records.
    // Their underlying record/source facts are fingerprinted below instead.
    // With record facts, these other scalar columns are HEAVY output caches. The
    // Parquet/source checksums fingerprint their facts; hashing the caches
    // makes a successful analysis invalidate its own snapshot.
    const hasRecordFacts = activity.parquetFiles.some(
      (file) => String(file.type).toLowerCase() === 'record',
    );
    const summaryFallback = (value: number | null) =>
      hasRecordFacts ? null : value;
    // Pre-encode reused sub-trees once so all 5 dimensions produce 100%
    // byte-identical SHA-256 fingerprints for existing READY snapshots without
    // recursively serializing activitySources.metadata 5 times per activity.
    const encodedSources = preEncodeCanonicalValue(activity.activitySources);
    const common = preEncodeCanonicalValue({
      id: activity.id,
      startTime: activity.startTime,
      endTime: activity.endTime,
      timezone: activity.timezone,
      sportType: activity.sportType,
      sportDefinitionCode: activity.sportDefinitionCode,
      subSport: activity.subSport,
      timerTime: activity.timerTime,
      elapsedTime: activity.elapsedTime,
      parquetFiles: activity.parquetFiles,
      sources: encodedSources,
    });
    const loadCommon = preEncodeCanonicalValue({
      id: activity.id,
      startTime: activity.startTime,
      sportType: activity.sportType,
      sportDefinitionCode: activity.sportDefinitionCode,
      timerTime: activity.timerTime,
      elapsedTime: activity.elapsedTime,
      sources: encodedSources,
    });
    const dimensions: Record<ActivityInputDimension, string> = {
      HEART_RATE: fitnessTimelineFingerprint({
        common,
        avgHeartRate: summaryFallback(activity.avgHeartRate),
        maxHeartRate: summaryFallback(activity.maxHeartRate),
        minHeartRate: summaryFallback(activity.minHeartRate),
        laps: activity.laps.map((lap) => ({
          id: lap.id,
          index: lap.index,
          startTime: lap.startTime,
          endTime: lap.endTime,
          timerTime: lap.timerTime,
          elapsedTime: lap.elapsedTime,
          avgHeartRate: lap.avgHeartRate,
          maxHeartRate: lap.maxHeartRate,
        })),
      }),
      POWER: fitnessTimelineFingerprint({
        common,
        minPower: activity.minPower,
        maxPower: activity.maxPower,
        avgPower: summaryFallback(activity.avgPower),
        avgCadence: activity.avgCadence,
        maxCadence: activity.maxCadence,
        cycles: activity.cycles,
        work: activity.work,
        eftp: activity.eftp,
        ecp: activity.ecp,
        ewPrime: activity.ewPrime,
        epmax: activity.epmax,
        laps: activity.laps.map((lap) => ({
          id: lap.id,
          index: lap.index,
          timerTime: lap.timerTime,
          elapsedTime: lap.elapsedTime,
          avgPower: lap.avgPower,
          maxPower: lap.maxPower,
          normalizedPower: lap.normalizedPower,
          avgCadence: lap.avgCadence,
          maxCadence: lap.maxCadence,
          cycles: lap.cycles,
          work: lap.work,
        })),
      }),
      PACE: fitnessTimelineFingerprint({
        common,
        ...(activity.sportType === 'RUN' &&
        activity.sportDefinitionCode !== 'WALKING' &&
        activity.sportDefinitionCode !== 'HIKING'
          ? { runningPaceEstimateVersion: RUNNING_PACE_ESTIMATE_VERSION }
          : {}),
        distance: activity.distance,
        ascent: activity.ascent,
        descent: activity.descent,
        maxSpeed: activity.maxSpeed,
        avgSpeed: summaryFallback(activity.avgSpeed),
        poolLength: activity.poolLength,
        poolLengthUnit: activity.poolLengthUnit,
        numLengths: activity.numLengths,
        numActiveLengths: activity.numActiveLengths,
        strokes: activity.strokes,
        laps: activity.laps.map((lap) => ({
          id: lap.id,
          index: lap.index,
          startTime: lap.startTime,
          endTime: lap.endTime,
          timerTime: lap.timerTime,
          elapsedTime: lap.elapsedTime,
          distance: lap.distance,
          ascent: lap.ascent,
          descent: lap.descent,
          maxSpeed: lap.maxSpeed,
          avgSpeed: lap.avgSpeed,
          strokes: lap.strokes,
        })),
      }),
      PROFILE: fitnessTimelineFingerprint({
        common,
        distance: activity.distance,
        numLaps: activity.numLaps,
        numLengths: activity.numLengths,
      }),
      LOAD: fitnessTimelineFingerprint({
        common: loadCommon,
        sessionRpe: activity.sessionRpe,
      }),
    };
    return {
      overall: fitnessTimelineFingerprint(dimensions),
      dimensions,
    };
  }
}
