export type ActivityRecordingSource = 'mobile_app' | 'watch_app';

const MOBILE_APP_DEVICE_NAMES = new Set([
  'trainingload',
  'trainingload ios',
  'trainingload iphone',
]);

const WATCH_APP_DEVICE_NAMES = new Set(['trainingload watch']);

export function normalizeActivityRecordingSource(
  value: unknown,
): ActivityRecordingSource | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  if (normalized === 'mobile_app' || normalized === 'watch_app') {
    return normalized;
  }
  return null;
}

function readMetadataRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function extractDeviceNameFromMetadata(metadata: unknown): string | null {
  const record = readMetadataRecord(metadata);
  if (!record) return null;
  const fitContext = readMetadataRecord(record.fitContext);
  return (
    readNonEmptyString(fitContext?.deviceName) ??
    readNonEmptyString(record.deviceName)
  );
}

function extractExplicitRecordingSourceFromMetadata(
  metadata: unknown,
): ActivityRecordingSource | null {
  const record = readMetadataRecord(metadata);
  if (!record) return null;
  return normalizeActivityRecordingSource(record.recordingSource);
}

function inferRecordingSourceFromDeviceName(
  deviceName: string | null,
): ActivityRecordingSource | null {
  if (!deviceName) return null;
  const normalized = deviceName.trim().toLowerCase().replace(/\s+/g, ' ');
  if (WATCH_APP_DEVICE_NAMES.has(normalized)) return 'watch_app';
  if (MOBILE_APP_DEVICE_NAMES.has(normalized)) return 'mobile_app';
  return null;
}

export function resolveActivityDeviceAndRecordingSource(activity: {
  thirdPartyProvider?: string | null;
  activitySources?: ReadonlyArray<{
    isPrimary?: boolean | null;
    metadata?: unknown;
  }> | null;
}): {
  deviceName: string | null;
  recordingSource: ActivityRecordingSource | null;
} {
  const sources = Array.isArray(activity.activitySources)
    ? [...activity.activitySources].sort(
        (left, right) =>
          Number(Boolean(right.isPrimary)) - Number(Boolean(left.isPrimary)),
      )
    : [];

  let deviceName: string | null = null;
  let explicitRecordingSource: ActivityRecordingSource | null = null;

  for (const source of sources) {
    if (!deviceName) {
      deviceName = extractDeviceNameFromMetadata(source.metadata);
    }
    if (!explicitRecordingSource) {
      explicitRecordingSource = extractExplicitRecordingSourceFromMetadata(
        source.metadata,
      );
    }
    if (deviceName && explicitRecordingSource) break;
  }

  if (explicitRecordingSource) {
    return { deviceName, recordingSource: explicitRecordingSource };
  }

  const provider = activity.thirdPartyProvider?.trim().toLowerCase() ?? null;
  const isUploadLikeProvider = !provider || provider === 'upload';
  const inferred = isUploadLikeProvider
    ? inferRecordingSourceFromDeviceName(deviceName)
    : null;

  return {
    deviceName,
    recordingSource: inferred,
  };
}
