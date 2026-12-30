import { Logger } from '@nestjs/common';
import TrackSwap, {
  detectFITKinds,
  TrackSwapError,
  type DistanceAnomalyDiagnostics,
  type FITPrimaryKind,
  type FileType,
  type TimestampSanitizationReport,
  type TrackDocument,
  type TrackInput,
} from 'trackswap';
import type {
  TrackFileInspection,
  TrackFileConversionResult,
} from '@shared/track-file-contract';
import {
  assertTrackFileConvertible,
  assessTrackFileConversion,
  hasTrackCoordinates,
  trackFileRecords,
  TrackFileConversionError,
} from './track-file-conversion';
import {
  encodeSynthesizedGpxToFitBuffer,
  prepareTimelessGpxForFit,
} from './timeless-gpx-fit';

export type { FITPrimaryKind } from 'trackswap';

export const TRACK_FILE_FORMATS = ['fit', 'gpx', 'tcx'] as const;
export type TrackFileFormat = (typeof TRACK_FILE_FORMATS)[number];

export type TrackFileValidationCode =
  | 'FORMAT_MISMATCH'
  | 'ACTIVITY_NOT_FOUND'
  | 'ACTIVITY_RECORD_COUNT_MISMATCH';

const logger = new Logger('TrackSwapFile');

export interface TimestampSanitizationLogSummary {
  format: TrackFileFormat;
  inputRecordCount: number;
  outputRecordCount: number;
  removedRecordCount: number;
  invalidTimestampRemovedCount: number;
  outlierSegmentRemovedCount: number;
  duplicateBackwardRemovedCount: number;
  clampedTimestampCount: number;
  repairedSessionCount: number;
  repairedLapCount: number;
  repairedStartTime: boolean;
  repairedElapsedTime: boolean;
  repairedLaps: boolean;
  repairedMetadataCreatedAt: boolean;
}

export interface DistanceAnomalyLogSummary {
  format: TrackFileFormat;
  sportCategory: DistanceAnomalyDiagnostics['sportCategory'];
  jumpCount: number;
  tunnelCatchupCount: number;
  backwardStepCount: number;
  originalTotalDistanceMeters: number;
  repairedTotalDistanceMeters: number;
  estimatedInflationMeters: number;
  speedCalibrationFactor: number;
  repairedLapCount: number;
}

export class TrackFileValidationError extends Error {
  constructor(
    readonly code: TrackFileValidationCode,
    message: string,
    readonly details: {
      detectedFormat?: TrackFileFormat;
      expectedFormat?: TrackFileFormat;
      filename?: string;
      decodedRecordCount?: number;
      canonicalRecordCount?: number;
      removedRecordCount?: number;
    } = {},
  ) {
    super(message);
    this.name = 'TrackFileValidationError';
  }
}

/**
 * Build a PII-free structured summary for timestamp sanitization diagnostics.
 * Only non-sensitive counts and repair flags are included; filenames, user IDs,
 * device serial numbers, coordinates, and raw timestamps are intentionally omitted.
 */
export function buildTimestampSanitizationLogSummary(
  format: TrackFileFormat,
  report: TimestampSanitizationReport,
): TimestampSanitizationLogSummary {
  const repairs = Array.isArray(report.repairs) ? report.repairs : [];
  const repairedStartTime = repairs.some(
    (repair) =>
      (repair.kind === 'session_summary_repaired' ||
        repair.kind === 'lap_summary_repaired') &&
      repair.details?.repairedStartTime !== undefined,
  );
  const repairedElapsedTime = repairs.some(
    (repair) =>
      (repair.kind === 'session_summary_repaired' ||
        repair.kind === 'lap_summary_repaired') &&
      repair.details?.repairedElapsedTime !== undefined,
  );
  const repairedMetadataCreatedAt = repairs.some(
    (repair) => repair.kind === 'metadata_created_at_repaired',
  );

  return {
    format,
    inputRecordCount: report.inputRecordCount,
    outputRecordCount: report.outputRecordCount,
    removedRecordCount: report.removedRecordCount,
    invalidTimestampRemovedCount: report.invalidTimestampRemovedCount,
    outlierSegmentRemovedCount: report.outlierSegmentRemovedCount,
    duplicateBackwardRemovedCount: report.duplicateBackwardRemovedCount,
    clampedTimestampCount: report.clampedTimestampCount,
    repairedSessionCount: report.repairedSessionCount,
    repairedLapCount: report.repairedLapCount,
    repairedStartTime,
    repairedElapsedTime,
    repairedLaps: report.repairedLapCount > 0,
    repairedMetadataCreatedAt,
  };
}

function logTimestampSanitization(
  format: TrackFileFormat,
  report?: TimestampSanitizationReport,
): void {
  if (!report?.modified) return;
  const summary = buildTimestampSanitizationLogSummary(format, report);
  logger.warn(`Sanitized corrupt track timestamps ${JSON.stringify(summary)}`);
}

/**
 * Build a PII-free structured summary for distance anomaly repair diagnostics.
 * Only non-sensitive aggregate counts and distance deltas are included;
 * filenames, user IDs, device serial numbers, coordinates, and timestamps are
 * intentionally omitted.
 */
export function buildDistanceAnomalyLogSummary(
  format: TrackFileFormat,
  diagnostics: DistanceAnomalyDiagnostics,
): DistanceAnomalyLogSummary {
  const lapImpacts = Array.isArray(diagnostics.lapImpacts)
    ? diagnostics.lapImpacts
    : [];
  const repairedLapCount = lapImpacts.filter(
    (impact) => impact.repairedDistanceMeters !== undefined,
  ).length;

  return {
    format,
    sportCategory: diagnostics.sportCategory,
    jumpCount: diagnostics.jumpCount,
    tunnelCatchupCount: diagnostics.tunnelCatchupCount,
    backwardStepCount: diagnostics.backwardStepCount,
    originalTotalDistanceMeters: diagnostics.originalTotalDistanceMeters,
    repairedTotalDistanceMeters:
      diagnostics.repairedTotalDistanceMeters ??
      diagnostics.estimatedCleanTotalDistanceMeters,
    estimatedInflationMeters: diagnostics.estimatedInflationMeters,
    speedCalibrationFactor: diagnostics.speedCalibrationFactor,
    repairedLapCount,
  };
}

function logDistanceAnomalies(
  format: TrackFileFormat,
  diagnostics?: DistanceAnomalyDiagnostics,
): void {
  if (!diagnostics?.repaired) return;
  const summary = buildDistanceAnomalyLogSummary(format, diagnostics);
  logger.warn(`Repaired track distance anomalies ${JSON.stringify(summary)}`);
}

export function assertFITActivityRecordParity(args: {
  detectedFormat: TrackFileFormat;
  document: TrackDocument;
  activity: FileType;
  filename?: string;
}): void {
  if (args.detectedFormat !== 'fit') return;
  const decodedRecordCount =
    args.document.diagnostics.fit?.messageCounts.recordMesgs;
  if (typeof decodedRecordCount !== 'number') return;

  const canonicalRecordCount = trackFileRecords(args.activity).length;
  const rawRemovedRecordCount =
    args.document.diagnostics.timestampSanitization?.removedRecordCount;
  const removedRecordCount =
    rawRemovedRecordCount === undefined ? 0 : rawRemovedRecordCount;

  if (
    typeof removedRecordCount !== 'number' ||
    !Number.isSafeInteger(removedRecordCount) ||
    removedRecordCount < 0
  ) {
    throw new TrackFileValidationError(
      'ACTIVITY_RECORD_COUNT_MISMATCH',
      `Invalid FIT timestamp sanitization removedRecordCount: ${String(rawRemovedRecordCount)}`,
      {
        detectedFormat: args.detectedFormat,
        filename: args.filename,
        decodedRecordCount,
        canonicalRecordCount,
      },
    );
  }

  if (decodedRecordCount === canonicalRecordCount + removedRecordCount) return;

  const message =
    removedRecordCount > 0
      ? `FIT record count mismatch: decoded ${decodedRecordCount}, canonicalized ${canonicalRecordCount}, sanitizedRemoved ${removedRecordCount}`
      : `FIT record count mismatch: decoded ${decodedRecordCount}, canonicalized ${canonicalRecordCount}`;

  throw new TrackFileValidationError(
    'ACTIVITY_RECORD_COUNT_MISMATCH',
    message,
    {
      detectedFormat: args.detectedFormat,
      filename: args.filename,
      decodedRecordCount,
      canonicalRecordCount,
      removedRecordCount,
    },
  );
}

export interface DecodedTrackFile {
  activity: FileType;
  document: TrackDocument;
  detectedFormat: TrackFileFormat;
  extensionFormat?: TrackFileFormat;
  extensionMismatch: boolean;
}

export interface DecodedTrackDocument {
  document: TrackDocument;
  detectedFormat: TrackFileFormat;
  extensionFormat?: TrackFileFormat;
  extensionMismatch: boolean;
}

function isTrackFileFormat(value: string): value is TrackFileFormat {
  return (TRACK_FILE_FORMATS as readonly string[]).includes(value);
}

export function trackFormatFromFilename(
  filename?: string,
): TrackFileFormat | undefined {
  const extension = filename?.split('.').pop()?.trim().toLowerCase();
  return extension && isTrackFileFormat(extension) ? extension : undefined;
}

export function detectTrackFITKinds(
  messages: Parameters<typeof detectFITKinds>[0],
): FITPrimaryKind[] {
  return detectFITKinds(messages);
}

function asBuiltInFormat(format: string): TrackFileFormat {
  if (!isTrackFileFormat(format)) {
    throw new TrackSwapError(
      'FORMAT_UNSUPPORTED',
      `Unsupported track format: ${format}`,
      { format },
    );
  }
  return format;
}

async function withTrackSwap<T>(
  operation: (trackSwap: TrackSwap) => Promise<T>,
): Promise<T> {
  const trackSwap = new TrackSwap();
  try {
    return await operation(trackSwap);
  } finally {
    await trackSwap.dispose();
  }
}

function assertExpectedFormat(args: {
  detectedFormat: TrackFileFormat;
  expectedFormat?: TrackFileFormat;
  filename?: string;
}) {
  if (args.expectedFormat && args.expectedFormat !== args.detectedFormat) {
    throw new TrackFileValidationError(
      'FORMAT_MISMATCH',
      `Expected ${args.expectedFormat.toUpperCase()} but detected ${args.detectedFormat.toUpperCase()}`,
      args,
    );
  }
}

export async function decodeTrackDocument(
  input: TrackInput,
  options: {
    filename?: string;
    expectedFormat?: TrackFileFormat;
    includeNative?: boolean;
  } = {},
): Promise<DecodedTrackDocument> {
  return withTrackSwap(async (trackSwap) => {
    const detectedFormat = asBuiltInFormat(trackSwap.detect(input));
    assertExpectedFormat({
      detectedFormat,
      expectedFormat: options.expectedFormat,
      filename: options.filename,
    });
    const document = await trackSwap.decode(input, {
      format: detectedFormat,
      includeNative: options.includeNative,
      repairDistanceAnomalies: true,
    });
    const extensionFormat = trackFormatFromFilename(options.filename);
    return {
      document,
      detectedFormat,
      extensionFormat,
      extensionMismatch:
        extensionFormat !== undefined && extensionFormat !== detectedFormat,
    };
  });
}

export async function decodeTrackFile(
  input: TrackInput,
  options: {
    filename?: string;
    expectedFormat?: TrackFileFormat;
  } = {},
): Promise<DecodedTrackFile> {
  const decoded = await decodeTrackDocument(input, options);
  const activity = decoded.document.facets.activity;
  if (!activity) {
    throw new TrackFileValidationError(
      'ACTIVITY_NOT_FOUND',
      `The ${decoded.detectedFormat.toUpperCase()} file has no activity data`,
      { detectedFormat: decoded.detectedFormat, filename: options.filename },
    );
  }
  assertFITActivityRecordParity({
    detectedFormat: decoded.detectedFormat,
    document: decoded.document,
    activity,
    filename: options.filename,
  });
  logTimestampSanitization(
    decoded.detectedFormat,
    decoded.document.diagnostics.timestampSanitization,
  );
  logDistanceAnomalies(
    decoded.detectedFormat,
    decoded.document.diagnostics.distanceAnomalies,
  );
  if (options.filename && activity.metadata) {
    activity.metadata.fileName = options.filename;
  }
  return { ...decoded, activity };
}

export async function decodeTrackActivity(
  input: TrackInput,
  options: {
    filename?: string;
    expectedFormat?: TrackFileFormat;
  } = {},
): Promise<FileType> {
  return (await decodeTrackFile(input, options)).activity;
}

export async function transcodeTrackFile(
  input: TrackInput,
  targetFormat: TrackFileFormat,
  options: {
    expectedFormat?: TrackFileFormat;
    filename?: string;
    flatPaceSecPerKm?: number;
    syntheticStartTime?: Date;
  } = {},
): Promise<{
  content: Buffer;
  sourceFormat: TrackFileFormat;
  report: TrackFileConversionResult;
}> {
  return withTrackSwap(async (trackSwap) => {
    const sourceFormat = asBuiltInFormat(trackSwap.detect(input));
    assertExpectedFormat({
      detectedFormat: sourceFormat,
      expectedFormat: options.expectedFormat,
      filename: options.filename,
    });
    // Keep GPX/TCX source timestamps and distances verbatim during format
    // conversion so timeless/partial GPX synthesis, out-of-range FIT
    // validation, and GPX coordinate-derived distance checks see the original
    // input instead of having points dropped or rewritten beforehand.
    const document = await trackSwap.decode(input, {
      format: sourceFormat,
      sanitizeTimestamps: sourceFormat === 'fit',
      repairDistanceAnomalies: sourceFormat === 'fit',
    });
    const source = document.facets.activity;
    if (!source) {
      throw new TrackFileValidationError(
        'ACTIVITY_NOT_FOUND',
        'No activity data',
        { filename: options.filename },
      );
    }

    const timelessGpx =
      sourceFormat === 'gpx' && targetFormat === 'fit'
        ? prepareTimelessGpxForFit(source, {
            flatPaceSecPerKm: options.flatPaceSecPerKm,
            startTime: options.syntheticStartTime,
          })
        : null;

    let effectiveSource = source;
    let content: Buffer;

    if (timelessGpx) {
      effectiveSource = timelessGpx.synthesizedSource;
      assertTrackFileConvertible(effectiveSource, targetFormat, sourceFormat);
      content = encodeSynthesizedGpxToFitBuffer(timelessGpx);
    } else {
      assertTrackFileConvertible(source, targetFormat, sourceFormat);
      content = await trackSwap.encodeActivity(source, {
        format: targetFormat,
      });
    }

    let outputDocument: TrackDocument;
    try {
      // Read back encoded output verbatim without re-sanitizing timestamps or
      // re-repairing distances so round-trip parity validates the actual
      // emitted points, timestamps, and distances.
      outputDocument = await trackSwap.decode(content, {
        format: targetFormat,
        sanitizeTimestamps: false,
        repairDistanceAnomalies: false,
      });
    } catch {
      throw new TrackFileConversionError(
        'OUTPUT_INVALID',
        'Generated file cannot be read as an activity',
      );
    }
    const output = outputDocument.facets.activity;
    if (!output)
      throw new TrackFileConversionError(
        'OUTPUT_INVALID',
        'Generated file has no activity data',
      );
    const health = document.facets.health;
    const report = assessTrackFileConversion({
      source: effectiveSource,
      output,
      sourceFormat,
      targetFormat,
      sourceWarningCount: document.diagnostics.warnings.length,
      outputWarningCount: outputDocument.diagnostics.warnings.length,
      hasNonActivityData: Boolean(
        health &&
        (health.points.length ||
          health.intervals.length ||
          health.sessions.length ||
          health.summaries.length),
      ),
    });
    return { content, sourceFormat, report };
  });
}

export async function encodeTrackActivity(
  activity: FileType,
  targetFormat: TrackFileFormat,
): Promise<Buffer> {
  return withTrackSwap((trackSwap) =>
    trackSwap.encodeActivity(activity, { format: targetFormat }),
  );
}

export async function encodeTrackCourse(input: TrackInput): Promise<Buffer> {
  return withTrackSwap((trackSwap) => trackSwap.encodeCourse(input));
}

/**
 * 使用 TrackSwap 检查文件内容是否符合预期格式，并返回文件的格式、种类、活动、健康等信息。
 * @param input
 * @param filename 文件名，用于获取文件扩展名
 * @returns 文件检查结果
 */
export async function inspectTrackFile(
  input: TrackInput,
  filename?: string,
): Promise<TrackFileInspection> {
  return withTrackSwap(async (trackSwap) => {
    const format = asBuiltInFormat(trackSwap.detect(input));
    const document = await trackSwap.decode(input, {
      format,
      repairDistanceAnomalies: true,
    });
    const extensionFormat = trackFormatFromFilename(filename);
    const activity = document.facets.activity;
    const activities = activity?.activities ?? [];
    const laps = activities.flatMap((item) => item.laps ?? []);
    const health = document.facets.health;
    const sports = [
      ...new Set(
        activities
          .map((item) => item.sport)
          .filter((sport): sport is string => Boolean(sport)),
      ),
    ];

    return {
      format,
      kinds: document.kinds,
      byteLength: document.source.byteLength,
      extensionFormat,
      extensionMismatch:
        extensionFormat !== undefined && extensionFormat !== format,
      metadata: {
        creator: document.metadata.creator,
        createdAt: document.metadata.createdAt,
        fileType: document.metadata.fileType,
        manufacturer: document.metadata.manufacturer,
        product: document.metadata.product,
        productName: document.metadata.productName,
        softwareVersion: document.metadata.softwareVersion,
      },
      activity:
        activities.length > 0 ||
        (activity?.routes?.length ?? 0) > 0 ||
        (activity?.points?.length ?? 0) > 0
          ? {
              activityCount: activities.length,
              lapCount: laps.length,
              recordCount: trackFileRecords(activity!).length,
              coordinateCount: trackFileRecords(activity!).filter(
                hasTrackCoordinates,
              ).length,
              sports,
              startTime: activities[0]?.startTime,
              totalDistance: activities.reduce(
                (total, item) => total + (item.totalDistance ?? 0),
                0,
              ),
              totalElapsedTime: activities.reduce(
                (total, item) => total + (item.totalElapsedTime ?? 0),
                0,
              ),
            }
          : undefined,
      health: health
        ? {
            pointCount: health.points.length,
            intervalCount: health.intervals.length,
            summaryCount: health.summaries.length,
            sessionCount: health.sessions.length,
          }
        : undefined,
      warnings: document.diagnostics.warnings,
    };
  });
}
