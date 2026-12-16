import type { ActivityRecordType, FileType } from 'trackswap';
import {
  analyzeTrackTimestamps,
  encodeSynthesizedActivityFit,
  synthesizeTrackTimeline,
  type SynthesizedTrackTimeline,
} from '@shared/timeless-gpx-pacing';
import { hasTrackCoordinates, trackFileRecords } from './track-file-conversion';

const FIT_UINT16_MAX = 65_534;

export interface TimelessGpxSynthesisOptions {
  flatPaceSecPerKm?: number;
  startTime?: Date;
}

export interface SynthesizedGpxFitPreparation {
  synthesizedSource: FileType;
  timeline: SynthesizedTrackTimeline;
  records: ActivityRecordType[];
  sport: string;
  subSport: string;
}

function resolveFitSport(rawSport?: string): {
  sport: string;
  subSport: string;
} {
  const normalized = rawSport?.trim().toLowerCase() ?? '';
  if (normalized.includes('trail')) {
    return { sport: 'running', subSport: 'trail' };
  }
  if (normalized.includes('run')) {
    return { sport: 'running', subSport: 'generic' };
  }
  if (normalized.includes('cycl') || normalized.includes('bik')) {
    return { sport: 'cycling', subSport: 'generic' };
  }
  if (normalized.includes('hik')) {
    return { sport: 'hiking', subSport: 'generic' };
  }
  if (normalized.includes('walk')) {
    return { sport: 'walking', subSport: 'generic' };
  }
  if (normalized.includes('swim')) {
    return { sport: 'swimming', subSport: 'generic' };
  }
  return { sport: 'running', subSport: 'generic' };
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : undefined;
}

/**
 * Checks whether a decoded GPX FileType needs synthetic grade-adjusted timestamps
 * when converting to FIT, and if so prepares the normalized timeline + records.
 * Returns null for normal GPX files with complete valid timestamps (or explicit
 * out-of-FIT-range timestamps).
 */
export function prepareTimelessGpxForFit(
  source: FileType,
  options: TimelessGpxSynthesisOptions = {},
): SynthesizedGpxFitPreparation | null {
  const allRecords = trackFileRecords(source);
  if (allRecords.length === 0) return null;

  const analysis = analyzeTrackTimestamps(
    allRecords.map((record) => record.timestamp),
  );
  if (!analysis.needsSyntheticTimestamps) return null;

  const gpsRecords = allRecords.filter(hasTrackCoordinates);
  if (gpsRecords.length === 0) return null;

  const timeline = synthesizeTrackTimeline(
    gpsRecords.map((record) => ({
      lat: record.positionLat!,
      lon: record.positionLong!,
      altitude:
        finiteNumber(record.enhancedAltitude) ?? finiteNumber(record.altitude),
    })),
    {
      flatPaceSecPerKm: options.flatPaceSecPerKm,
      startTime: options.startTime,
    },
  );

  const { sport, subSport } = resolveFitSport(source.activities?.[0]?.sport);

  const synthesizedRecords: ActivityRecordType[] = gpsRecords.map(
    (record, index) => {
      const point = timeline.points[index]!;
      const altitude =
        finiteNumber(record.enhancedAltitude) ?? finiteNumber(record.altitude);
      const next: ActivityRecordType = {
        ...record,
        index,
        lapIndex: 0,
        timestamp: point.timestamp,
        distance: point.distanceMeters,
        speed: point.speedMps,
        enhancedSpeed: point.speedMps,
      };
      if (altitude !== undefined) {
        next.altitude = altitude;
        next.enhancedAltitude = altitude;
      }
      return next;
    },
  );

  const synthesizedSource: FileType = {
    metadata: source.metadata,
    activities: [
      {
        index: 0,
        sport,
        subSport,
        activityName:
          source.activities?.[0]?.activityName ?? source.routes?.[0]?.routeName,
        startTime: timeline.startTime,
        timestamp: timeline.endTime,
        totalElapsedTime: timeline.totalElapsedSeconds,
        totalTimerTime: timeline.totalElapsedSeconds,
        totalDistance: timeline.totalDistanceMeters,
        avgSpeed: timeline.avgSpeedMps,
        enhancedAvgSpeed: timeline.avgSpeedMps,
        maxSpeed: timeline.maxSpeedMps,
        enhancedMaxSpeed: timeline.maxSpeedMps,
        ...(timeline.hasElevation
          ? {
              totalAscent: Math.min(FIT_UINT16_MAX, timeline.totalAscentMeters),
              totalDescent: Math.min(
                FIT_UINT16_MAX,
                timeline.totalDescentMeters,
              ),
            }
          : {}),
        laps: [
          {
            index: 0,
            messageIndex: 0,
            startTime: timeline.startTime,
            timestamp: timeline.endTime,
            totalElapsedTime: timeline.totalElapsedSeconds,
            totalTimerTime: timeline.totalElapsedSeconds,
            totalDistance: timeline.totalDistanceMeters,
            avgSpeed: timeline.avgSpeedMps,
            enhancedAvgSpeed: timeline.avgSpeedMps,
            maxSpeed: timeline.maxSpeedMps,
            enhancedMaxSpeed: timeline.maxSpeedMps,
            ...(timeline.hasElevation
              ? {
                  totalAscent: Math.min(
                    FIT_UINT16_MAX,
                    timeline.totalAscentMeters,
                  ),
                  totalDescent: Math.min(
                    FIT_UINT16_MAX,
                    timeline.totalDescentMeters,
                  ),
                }
              : {}),
            records: synthesizedRecords,
            lengths: [],
          },
        ],
      },
    ],
  };

  return {
    synthesizedSource,
    timeline,
    records: synthesizedRecords,
    sport,
    subSport,
  };
}

export function encodeSynthesizedGpxToFitBuffer(
  prepared: SynthesizedGpxFitPreparation,
): Buffer {
  const { timeline, records, sport, subSport } = prepared;
  const bytes = encodeSynthesizedActivityFit({
    timeline,
    sport,
    subSport,
    records: records.map((record) => ({
      timestamp: record.timestamp!,
      lat: record.positionLat!,
      lon: record.positionLong!,
      distanceMeters: record.distance ?? 0,
      speedMps: record.enhancedSpeed ?? record.speed ?? 0,
      altitudeMeters:
        finiteNumber(record.enhancedAltitude) ?? finiteNumber(record.altitude),
      heartRate: finiteNumber(record.heartRate),
      cadence: finiteNumber(record.cadence),
      power: finiteNumber(record.power),
      temperature: finiteNumber(record.temperature),
    })),
  });
  return Buffer.from(bytes);
}
