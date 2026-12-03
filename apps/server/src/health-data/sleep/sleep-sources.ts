import {
  SLEEP_LIMITATION,
  SLEEP_IDENTITY,
  SLEEP_METADATA,
} from '@shared/health-sleep';
import { createHash } from 'node:crypto';
import type { SleepRole, SleepSourceRole } from '@shared/health-sleep';
import {
  healthDataProviderPriority,
  legacyHealthSleepRole,
  legacyHealthSleepRoleContractVerified,
} from '../health-data-provider-policy.port';
import { localTiming, HOUR } from './sleep-timing';

export type SleepSource = {
  id: string;
  provider: string;
  connectionId?: string | null;
  sourceNamespace: string;
  externalId: string;
  sessionType: string;
  startTime: Date;
  endTime: Date;
  timezone?: string | null;
  endOffsetSeconds?: number | null;
  sourceUpdatedAt?: Date | null;
  snapshotId?: string | null;
  summary?: unknown;
  metadata?: unknown;
  score?: number | null;
  canonicalSession?: { selectedSourceId: string | null } | null;
  segments: Array<{
    startTime: Date;
    endTime: Date;
    segmentType: string;
    status?: string;
  }>;
};
export const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
export const nonNegativeNumber = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : null;
const asleepStages = new Set([
  'asleep',
  'sleeping',
  'light',
  'core',
  'deep',
  'rem',
  'asleep_unspecified',
]);
function reportedSleepValues(source: SleepSource) {
  const summary = asRecord(source.summary);
  return [
    summary.asleepSeconds,
    summary.asleep,
    summary.totalSleepSeconds,
    asRecord(summary.metrics).asleepSeconds,
  ].filter((value) => value != null);
}

function invalidReportedSleep(source: SleepSource) {
  const span = (source.endTime.getTime() - source.startTime.getTime()) / 1000;
  return reportedSleepValues(source).some(
    (value) =>
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      value < 0 ||
      value > span + 0.001,
  );
}
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object' && !(value instanceof Date))
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, child]) => [key, canonical(child)]),
    );
  return value;
}

export function unionSeconds(ranges: Array<[number, number]>) {
  let total = 0,
    end = -Infinity;
  for (const [a, b] of [...ranges].sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
    total += Math.max(0, b - Math.max(end, a));
    end = Math.max(end, b);
  }
  return total / 1000;
}

/** This revision excludes the correction itself, which is scoped to this exact evidence. */
export function sleepSourceRevision(source: SleepSource) {
  const metadata = Object.fromEntries(
    [
      SLEEP_METADATA.ROLE_EVIDENCE,
      SLEEP_METADATA.IDENTITY,
      SLEEP_METADATA.OBSERVATION_CONTRACT,
      SLEEP_METADATA.LINEAGE,
      SLEEP_METADATA.DEVICE_ID,
      SLEEP_METADATA.QUALITY_RANK,
      SLEEP_METADATA.TRUNCATED,
      SLEEP_METADATA.SEVERE_MISSING,
      SLEEP_METADATA.IDENTITY_CONFLICT,
      SLEEP_METADATA.SLEEP_ONLY,
      SLEEP_METADATA.OFF_WRIST,
    ]
      .filter((key) => key in asRecord(source.metadata))
      .map((key) => [key, asRecord(source.metadata)[key]]),
  );
  return createHash('sha256')
    .update(
      JSON.stringify(
        canonical({
          id: source.id,
          start: source.startTime,
          end: source.endTime,
          timezone: source.timezone,
          offset: source.endOffsetSeconds,
          summary: source.summary,
          metadata,
          segments: source.segments
            .map((segment) => ({
              start: segment.startTime.toISOString(),
              end: segment.endTime.toISOString(),
              stage: segment.segmentType,
              status: segment.status ?? 'valid',
            }))
            .sort(
              (a, b) =>
                a.start.localeCompare(b.start) ||
                a.end.localeCompare(b.end) ||
                a.stage.localeCompare(b.stage) ||
                a.status.localeCompare(b.status),
            ),
        }),
      ),
    )
    .digest('hex');
}

export type SleepEpisode = {
  id: string;
  sources: SleepSource[];
  selected: SleepSource;
  revision: string;
  start: number;
  end: number;
  asleep: number | null;
  confirmedAsleep: number | null;
  timing: ReturnType<typeof localTiming>;
  sourceRoles: Array<{ sourceId: string; role: SleepSourceRole }>;
  explicitRole: SleepRole | null;
  explicitOrigin: 'USER' | 'UPSTREAM' | null;
  nonNap: boolean;
  conflict: boolean;
  limitations: string[];
  anchorSafe: boolean;
  fragmentCount: number;
  valueDifference: boolean;
};

export function sourceSleepRole(source: SleepSource): SleepSourceRole {
  const metadata = asRecord(source.metadata);
  const evidence = asRecord(metadata[SLEEP_METADATA.ROLE_EVIDENCE]);
  if (
    evidence.origin === 'UPSTREAM' &&
    typeof evidence.contract === 'string' &&
    evidence.contract.length > 0 &&
    ['MAIN', 'NAP', 'NON_NAP', 'UNSPECIFIED'].includes(String(evidence.role))
  )
    return evidence.role as SleepSourceRole;
  return legacyHealthSleepRole(source);
}

export function actualSleepSeconds(source: SleepSource) {
  if (invalidReportedSleep(source)) return null;
  const span = (source.endTime.getTime() - source.startTime.getTime()) / 1000;
  const reported = reportedSleepValues(source)
    .map(nonNegativeNumber)
    .find((value) => value != null);
  const stages = source.segments.filter(
    (s) => (s.status ?? 'valid') === 'valid',
  );
  const sleeping = stages.filter((s) =>
    asleepStages.has(s.segmentType.toLowerCase()),
  );
  const awake = stages.filter((s) => s.segmentType.toLowerCase() === 'awake');
  let value = reported ?? null;
  if (value == null && sleeping.length) {
    // Subtract explicit awake overlap; generic asleep and detailed stages may overlap.
    const sleepRanges = sleeping
      .map((s): [number, number] => [
        Math.max(source.startTime.getTime(), s.startTime.getTime()),
        Math.min(source.endTime.getTime(), s.endTime.getTime()),
      ])
      .filter(([a, b]) => b > a);
    const intersections = sleepRanges.flatMap(([a, b]) =>
      awake
        .map((w): [number, number] => [
          Math.max(a, w.startTime.getTime()),
          Math.min(b, w.endTime.getTime()),
        ])
        .filter(([x, y]) => y > x),
    );
    value = unionSeconds(sleepRanges) - unionSeconds(intersections);
  }
  return value != null && value <= span + 0.001 && value >= 0
    ? Math.min(value, span)
    : null;
}

function partition(source: SleepSource) {
  const meta = asRecord(source.metadata);
  // Unknown lineage cannot authorize merging otherwise independent fragments.
  const lineage =
    meta[SLEEP_METADATA.LINEAGE] ?? meta[SLEEP_METADATA.DEVICE_ID];
  return `${source.provider}|${source.connectionId ?? ''}|${source.sourceNamespace}|${lineage ?? 'UNKNOWN'}`;
}

function policyPreference(a: SleepSource, b: SleepSource) {
  return (
    Number(b.canonicalSession?.selectedSourceId === b.id) -
      Number(a.canonicalSession?.selectedSourceId === a.id) ||
    (nonNegativeNumber(asRecord(b.metadata)[SLEEP_METADATA.QUALITY_RANK]) ??
      0) -
      (nonNegativeNumber(asRecord(a.metadata)[SLEEP_METADATA.QUALITY_RANK]) ??
        0) ||
    healthDataProviderPriority(b.provider) -
      healthDataProviderPriority(a.provider)
  );
}
function compareSources(a: SleepSource, b: SleepSource) {
  return (
    policyPreference(a, b) ||
    (b.sourceUpdatedAt?.getTime() ?? 0) - (a.sourceUpdatedAt?.getTime() ?? 0) ||
    a.id.localeCompare(b.id)
  );
}
function valueDifference(sources: SleepSource[]) {
  const values = sources
    .map(actualSleepSeconds)
    .filter((v): v is number => v != null);
  return values.length > 1 && Math.max(...values) - Math.min(...values) > 1;
}
function uniquelyPreferred(selected: SleepSource, sources: SleepSource[]) {
  return sources.every(
    (s) => s === selected || policyPreference(selected, s) < 0,
  );
}

function episode(
  sources: SleepSource[],
  preferred?: SleepSource,
  fragments = 1,
): SleepEpisode {
  const selected = preferred ?? [...sources].sort(compareSources)[0];
  const sourceRoles = sources.map((source) => ({
    sourceId: source.id,
    role: sourceSleepRole(source),
  }));
  const roles = new Set(sourceRoles.map((source) => source.role));
  const corrections = sources.flatMap((source) => {
    const correction = asRecord(
      asRecord(source.metadata)[SLEEP_METADATA.USER_ROLE],
    );
    return correction.revision === sleepSourceRevision(source) &&
      ['MAIN', 'NAP', 'UNKNOWN'].includes(String(correction.role))
      ? [correction.role as SleepRole]
      : [];
  });
  const userRoles = new Set(corrections);
  const conflict =
    userRoles.size > 1 ||
    (!userRoles.size &&
      roles.has('NAP') &&
      (roles.has('MAIN') || roles.has('NON_NAP')));
  const asleep = actualSleepSeconds(selected);
  const differs = valueDifference(sources);
  const numericConflict = differs && !uniquelyPreferred(selected, sources);
  const limitations: string[] = [];
  if (numericConflict)
    limitations.push(SLEEP_LIMITATION.SOURCE_VALUE_DIFFERENCE);
  if (
    sources.some((source) => {
      const evidence = asRecord(
        asRecord(source.metadata)[SLEEP_METADATA.ROLE_EVIDENCE],
      );
      return (
        evidence.contractVerified === false ||
        (evidence.contractVerified !== true &&
          legacyHealthSleepRoleContractVerified(source) === false)
      );
    })
  )
    limitations.push(SLEEP_LIMITATION.SOURCE_ROLE_CONTRACT_UNVERIFIED);
  if (asleep == null)
    limitations.push(SLEEP_LIMITATION.ACTUAL_SLEEP_UNAVAILABLE);
  const metadata = asRecord(selected.metadata);
  if (
    metadata[SLEEP_METADATA.TRUNCATED] === true ||
    metadata[SLEEP_METADATA.SEVERE_MISSING] === true ||
    metadata[SLEEP_METADATA.IDENTITY_CONFLICT] === true
  )
    limitations.push(SLEEP_LIMITATION.SOURCE_QUALITY_LIMITED);
  const start = selected.startTime.getTime(),
    end = selected.endTime.getTime();
  const timing = localTiming(
    selected.startTime,
    selected.endTime,
    selected.timezone,
    selected.endOffsetSeconds,
  );
  if (!timing.reliable) limitations.push(SLEEP_LIMITATION.TIMEZONE_UNAVAILABLE);
  return {
    id: [...sources].map((s) => s.id).sort()[0],
    sources,
    selected,
    revision: createHash('sha256')
      .update(
        sources
          .map(
            (s) =>
              `${sleepSourceRevision(s)}:${s.sourceUpdatedAt?.toISOString() ?? ''}:${s.snapshotId ?? ''}:${JSON.stringify(asRecord(s.metadata)[SLEEP_METADATA.USER_ROLE] ?? null)}`,
          )
          .sort()
          .join('|'),
      )
      .digest('hex'),
    start,
    end,
    asleep,
    confirmedAsleep: numericConflict ? null : asleep,
    timing,
    sourceRoles,
    explicitRole: conflict
      ? null
      : userRoles.size
        ? [...userRoles][0]
        : roles.has('NAP')
          ? 'NAP'
          : roles.has('MAIN')
            ? 'MAIN'
            : null,
    nonNap: !userRoles.size && roles.has('NON_NAP'),
    explicitOrigin: conflict
      ? null
      : userRoles.size
        ? 'USER'
        : roles.has('NAP') || roles.has('MAIN')
          ? 'UPSTREAM'
          : null,
    conflict,
    limitations,
    anchorSafe:
      !conflict &&
      limitations.every(
        (v) => v === SLEEP_LIMITATION.SOURCE_ROLE_CONTRACT_UNVERIFIED,
      ) &&
      fragments === 1,
    fragmentCount: fragments,
    valueDifference: differs,
  };
}

function sameSleep(a: SleepEpisode, b: SleepEpisode) {
  const overlap = Math.min(a.end, b.end) - Math.max(a.start, b.start);
  if (overlap <= 0) return false;
  // Containment of a short nap in a long overnight report is not identity proof.
  return overlap / Math.max(a.end - a.start, b.end - b.start) >= 0.6;
}

export function normalizeSleepSources(
  input: SleepSource[],
  asOf?: Date,
): SleepEpisode[] {
  const ended = (source: SleepSource) => !asOf || source.endTime <= asOf;
  const byIdentity = new Map<string, SleepSource>();
  for (const source of [...input].sort(
    (a, b) =>
      (a.sourceUpdatedAt?.getTime() ?? 0) -
        (b.sourceUpdatedAt?.getTime() ?? 0) || a.id.localeCompare(b.id),
  )) {
    if (
      !['SLEEP', 'NAP'].includes(source.sessionType) ||
      !Number.isFinite(source.startTime.getTime()) ||
      !Number.isFinite(source.endTime.getTime()) ||
      source.endTime <= source.startTime
    )
      continue;
    if (invalidReportedSleep(source)) continue;
    byIdentity.set(
      `${source.provider}|${source.connectionId ?? ''}|${source.sourceNamespace}|${source.externalId}`,
      source,
    );
  }
  const partitions = new Map<string, SleepEpisode[]>();
  for (const source of byIdentity.values()) {
    const key = `${partition(source)}|${ended(source) ? 'ENDED' : 'IN_PROGRESS'}`;
    partitions.set(key, [...(partitions.get(key) ?? []), episode([source])]);
  }
  const normalized: SleepEpisode[] = [];
  for (const episodes of partitions.values()) {
    const ordered = episodes.sort(
      (a, b) => a.start - b.start || a.end - b.end || a.id.localeCompare(b.id),
    );
    const merged: SleepEpisode[] = [];
    for (const next of ordered) {
      const prior = merged.at(-1);
      const parts = prior ? prior.fragmentCount + next.fragmentCount : 0;
      const span = prior ? next.end - prior.start : Infinity;
      const canMerge =
        prior &&
        [prior, next].every(
          (e) =>
            !e.explicitRole &&
            !e.conflict &&
            e.sources.every(
              (s) =>
                asRecord(s.metadata)[SLEEP_METADATA.IDENTITY] ===
                  SLEEP_IDENTITY.FRAGMENT &&
                (asRecord(s.metadata)[SLEEP_METADATA.LINEAGE] != null ||
                  asRecord(s.metadata)[SLEEP_METADATA.DEVICE_ID] != null),
            ),
        ) &&
        next.start >= prior.end &&
        next.start - prior.end <= 0.5 * HOUR &&
        span <= 12 * HOUR &&
        parts <= 3 &&
        prior.asleep != null &&
        next.asleep != null &&
        1 - ((prior.asleep + next.asleep) * 1000) / span <= 0.2;
      if (!canMerge) {
        merged.push(next);
        continue;
      }
      const combined: SleepSource = {
        ...prior.selected,
        endTime: next.selected.endTime,
        endOffsetSeconds: next.selected.endOffsetSeconds,
        timezone: next.selected.timezone,
        summary: { asleepSeconds: prior.asleep! + next.asleep! },
        segments: [...prior.selected.segments, ...next.selected.segments],
      };
      const result = episode(
        [...prior.sources, ...next.sources],
        combined,
        parts,
      );
      // Fragment totals are an allowed same-lineage composition, not competing reports.
      result.confirmedAsleep = result.asleep;
      result.valueDifference = false;
      result.limitations = result.limitations.filter(
        (v) => v !== SLEEP_LIMITATION.SOURCE_VALUE_DIFFERENCE,
      );
      merged[merged.length - 1] = result;
    }
    normalized.push(...merged);
  }
  const groups: SleepEpisode[][] = [];
  for (const next of normalized.sort(
    (a, b) => a.start - b.start || a.end - b.end || a.id.localeCompare(b.id),
  )) {
    const matching = groups.find((group) =>
      group.every(
        (e) =>
          ended(e.selected) === ended(next.selected) &&
          partition(e.selected) !== partition(next.selected) &&
          sameSleep(e, next),
      ),
    );
    if (matching) matching.push(next);
    else groups.push([next]);
  }
  return groups
    .map((group) => {
      if (group.length === 1) return group[0];
      const selected = episode(group.map((e) => e.selected)).selected;
      const basis = group.find((e) => e.selected === selected)!;
      const combined = episode(
        group.flatMap((e) => e.sources),
        basis.selected,
        basis.fragmentCount,
      );
      // Compare complete same-lineage observations, never individual fragment totals.
      const completeSources = group.map((e) => e.selected);
      const differs = valueDifference(completeSources);
      const numericConflict =
        differs && !uniquelyPreferred(basis.selected, completeSources);
      combined.valueDifference = differs;
      combined.limitations = combined.limitations.filter(
        (v) => v !== SLEEP_LIMITATION.SOURCE_VALUE_DIFFERENCE,
      );
      if (numericConflict)
        combined.limitations.push(SLEEP_LIMITATION.SOURCE_VALUE_DIFFERENCE);
      combined.confirmedAsleep = numericConflict ? null : combined.asleep;
      combined.anchorSafe =
        !numericConflict && !combined.conflict && basis.anchorSafe;
      return combined;
    })
    .sort(
      (a, b) => a.start - b.start || a.end - b.end || a.id.localeCompare(b.id),
    );
}
