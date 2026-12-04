import {
  SLEEP_REASON,
  SLEEP_LIMITATION,
  SLEEP_SEPARATION,
  SLEEP_SELECTION,
  SLEEP_METADATA,
} from '@shared/health-sleep';
import type {
  ClassifiedSleepSession,
  SleepClassification,
  SleepDaySummary,
  SleepWindowResponse,
} from '@shared/health-sleep';
import { createHash } from 'node:crypto';
import {
  normalizeSleepSources,
  asRecord,
  sleepSourceRevision,
  type SleepEpisode,
  type SleepSource,
  unionSeconds,
} from './sleep-sources';
import {
  circularDelta,
  distribution,
  HOUR,
  overlapsHabitualWindow,
  quantile,
  shiftDate,
} from './sleep-timing';

type Anchor = {
  date: string;
  midpoint: number;
  offset: number;
  width: number;
  id: string;
  revision: string;
};
type Model = SleepClassification['history'] & {
  width: number | null;
  offset: number | null;
};
export type WakeEvidence = {
  start: number;
  end: number;
  kind: 'AWAKE' | 'ACTIVITY';
};

/** Eligible, completed activity/step observations; zero/daily records are context, not wake proof. */
export type DaytimeCoverage = {
  start: number;
  end: number;
  provider?: string;
  connectionId?: string | null;
};

function dominates(
  candidate: SleepEpisode,
  day: SleepEpisode[],
  thresholdHours: number,
) {
  if (candidate.asleep == null || candidate.asleep < thresholdHours * 3600)
    return false;
  return day.every(
    (other) =>
      other === candidate ||
      (other.asleep != null && candidate.asleep! >= 2 * other.asleep),
  );
}

/** All anchors depend on source evidence, never on a previously derived MAIN label. */
function independentAnchors(days: Map<string, SleepEpisode[]>) {
  const anchors: Anchor[] = [];
  const qualification = new Map<
    string,
    { eligible: boolean; reason: string }
  >();
  for (const [date, day] of days) {
    const candidates = day.filter(
      (e) =>
        e.anchorSafe &&
        e.asleep != null &&
        (e.explicitRole === 'MAIN'
          ? e.asleep >= 90 * 60
          : e.explicitRole == null && dominates(e, day, 5)),
    );
    const chosen = candidates.length === 1 ? candidates[0] : null;
    for (const e of day)
      qualification.set(e.id, {
        eligible: e === chosen,
        reason:
          e === chosen
            ? e.explicitRole === 'MAIN'
              ? SLEEP_REASON.EXPLICIT_MAIN
              : SLEEP_REASON.INDEPENDENT_COLD_START
            : !e.anchorSafe
              ? SLEEP_REASON.QUALITY_OR_IDENTITY_LIMITED
              : SLEEP_REASON.INDEPENDENT_ANCHOR_REQUIREMENTS_NOT_MET,
      });
    if (chosen)
      anchors.push({
        date,
        midpoint: chosen.timing.midpoint,
        offset: chosen.timing.offset!,
        width: (chosen.end - chosen.start) / HOUR,
        id: chosen.id,
        revision: chosen.revision,
      });
  }
  return {
    anchors: anchors.sort((a, b) => a.date.localeCompare(b.date)),
    qualification,
  };
}

function buildModel(date: string, all: Anchor[]): Model {
  const window = all.filter(
    (a) => a.date >= shiftDate(date, -14) && a.date < date,
  );
  let cut: string | null = null;
  for (let i = 1; i < window.length; i++) {
    const current = window[i],
      previous = window[i - 1];
    const support = window
      .slice(i)
      .filter((a) => a.date <= shiftDate(current.date, 2));
    const timezoneCut =
      Math.abs(current.offset - previous.offset) >= 7200 &&
      support.filter((a) => Math.abs(a.offset - current.offset) < 7200)
        .length >= 2;
    const prefix = window
      .slice(0, i)
      .filter((a) => a.date >= shiftDate(current.date, -7));
    const comparison = distribution(prefix.map((a) => a.midpoint));
    let shiftCut = false;
    if (
      prefix.length >= 2 &&
      comparison.midpoint != null &&
      comparison.iqr! <= 2 &&
      Math.abs(circularDelta(previous.midpoint, comparison.midpoint)) < 3
    ) {
      const difference = circularDelta(current.midpoint, comparison.midpoint);
      shiftCut =
        Math.abs(difference) >= 3 &&
        support.filter(
          (a) =>
            Math.abs(circularDelta(a.midpoint, current.midpoint)) <= 3 &&
            Math.abs(circularDelta(a.midpoint, comparison.midpoint!)) >= 3,
        ).length >= 2;
    }
    if (timezoneCut || shiftCut) cut = current.date;
  }
  const segment = window.filter((a) => !cut || a.date >= cut);
  const stats = distribution(segment.map((a) => a.midpoint));
  const recent = segment.filter((a) => a.date >= shiftDate(date, -7));
  const counts = new Map<number, number>();
  recent.forEach((a) => counts.set(a.offset, (counts.get(a.offset) ?? 0) + 1));
  const max = Math.max(0, ...counts.values());
  const modes = [...counts]
    .filter(([, count]) => count === max)
    .map(([offset]) => offset);
  const offset =
    modes.length && Math.max(...modes) - Math.min(...modes) < 7200
      ? [...recent].reverse().find((a) => modes.includes(a.offset))!.offset
      : null;
  const reason =
    segment.length < 7
      ? SLEEP_REASON.INSUFFICIENT_NEW_REGIME_ANCHORS
      : stats.midpoint == null
        ? SLEEP_REASON.AMBIGUOUS_CIRCULAR_MEDIAN
        : stats.iqr! > 2
          ? SLEEP_REASON.UNSTABLE_SLEEP_TIMING
          : offset == null
            ? SLEEP_REASON.OFFSETS_NOT_COMPARABLE
            : SLEEP_REASON.STABLE_HISTORY;
  return {
    dates: segment.map((a) => a.date),
    cutDate: cut,
    enabled: reason === SLEEP_REASON.STABLE_HISTORY,
    midpointHour: stats.midpoint,
    iqrHours: stats.iqr,
    reason,
    width: segment.length
      ? quantile(
          segment.map((a) => a.width),
          0.5,
        )
      : null,
    offset,
    evidence: segment.map(({ id, date, revision }) => ({ id, date, revision })),
  };
}

/** Missing activity is only a low-confidence context when the caller actually queried it. */
function longGapContext(
  e: SleepEpisode,
  coverage: DaytimeCoverage[] | undefined,
  gapStart: number,
  gapEnd: number,
) {
  const metadata = asRecord(e.selected.metadata);
  if (metadata[SLEEP_METADATA.OFF_WRIST] === true) return true;
  const hasDaytimeData = coverage?.some(
    (c) =>
      (!c.provider ||
        (c.provider === e.selected.provider &&
          (c.connectionId ?? null) === (e.selected.connectionId ?? null))) &&
      (c.start === c.end
        ? c.start >= gapStart && c.start < gapEnd
        : Math.min(c.end, gapEnd) > Math.max(c.start, gapStart)),
  );
  return (
    !hasDaytimeData &&
    (metadata[SLEEP_METADATA.SLEEP_ONLY] === true || coverage !== undefined)
  );
}

export type ClassifySleepInput = {
  sources: SleepSource[];
  from: string;
  to: string;
  asOf: Date;
  wakeEvidence?: WakeEvidence[];
  daytimeCoverage?: DaytimeCoverage[];
};

type SessionMap = Map<string, ClassifiedSleepSession>;
function copyClassifications(input: SessionMap): SessionMap {
  return new Map(
    [...input].map(([id, row]) => [
      id,
      {
        ...row,
        classification: {
          ...row.classification,
          limitations: [...row.classification.limitations],
        },
      },
    ]),
  );
}

function prepareEpisodes(sources: SleepSource[], asOf: Date) {
  const episodes = normalizeSleepSources(sources, asOf);
  for (const episode of episodes) {
    if (episode.end > asOf.getTime()) {
      episode.confirmedAsleep = null;
      episode.anchorSafe = false;
      episode.limitations.push(SLEEP_LIMITATION.SESSION_IN_PROGRESS);
      continue;
    }
    if (
      episodes.some(
        (other) =>
          other !== episode &&
          other.end <= asOf.getTime() &&
          episode.end <= asOf.getTime() &&
          Math.min(episode.end, other.end) >
            Math.max(episode.start, other.start),
      )
    ) {
      episode.confirmedAsleep = null;
      episode.anchorSafe = false;
      episode.limitations.push(
        SLEEP_LIMITATION.OVERLAPPING_IDENTITY_UNRESOLVED,
      );
    }
  }
  return episodes;
}

function initializeSessions(
  byDay: Map<string, SleepEpisode[]>,
  models: Map<string, Model>,
  qualification: Map<string, { eligible: boolean; reason: string }>,
  args: ClassifySleepInput,
): SessionMap {
  const result: SessionMap = new Map();
  for (const [date, day] of byDay) {
    const model = models.get(date)!;
    for (const e of day) {
      const compatible =
        e.timing.offset != null &&
        model.offset != null &&
        Math.abs(e.timing.offset - model.offset) < 7200;
      const usable = model.enabled && compatible && e.timing.reliable;
      const history = {
        ...model,
        enabled: usable,
        reason:
          model.enabled && !compatible
            ? SLEEP_REASON.CURRENT_OFFSET_CHANGED
            : model.reason,
      };
      const ended = e.end <= args.asOf.getTime();
      result.set(e.id, {
        id: e.id,
        date,
        startTime: new Date(e.start).toISOString(),
        endTime: new Date(e.end).toISOString(),
        timezone: e.timing.zone,
        provider: e.selected.provider,
        sourceIds: e.sources.map((s) => s.id).sort(),
        elapsedSeconds: (e.end - e.start) / 1000,
        asleepSeconds: e.asleep,
        confirmedAsleepSeconds: e.confirmedAsleep,
        score: e.selected.score ?? null,
        sourceStatus:
          typeof asRecord(e.selected.summary).validation === 'string'
            ? (asRecord(e.selected.summary).validation as string)
            : null,
        classification: {
          ruleVersion: '1.2',
          role:
            ended && !e.conflict && e.explicitRole ? e.explicitRole : 'UNKNOWN',
          reason: !ended
            ? SLEEP_REASON.IN_PROGRESS
            : e.conflict
              ? SLEEP_REASON.ROLE_CONFLICT
              : e.explicitRole
                ? e.explicitOrigin === 'USER'
                  ? SLEEP_REASON.USER_CORRECTION
                  : SLEEP_REASON.UPSTREAM_ROLE
                : SLEEP_REASON.INSUFFICIENT_EVIDENCE,
          conflict: e.conflict,
          sourceRoles: e.sourceRoles,
          selectedSourceId: e.selected.id,
          sourceValueDifference: e.valueDifference
            ? { resolved: e.confirmedAsleep != null }
            : undefined,
          selectionReason:
            e.fragmentCount > 1
              ? SLEEP_SELECTION.SAME_LINEAGE_COMPOSITION
              : e.selected.canonicalSession?.selectedSourceId === e.selected.id
                ? SLEEP_SELECTION.EXISTING_ADOPTION
                : SLEEP_SELECTION.QUALITY_AND_PRIORITY,
          selectedSourceRevision: sleepSourceRevision(
            e.sources.find((s) => s.id === e.selected.id)!,
          ),
          sourceRevisions: e.sources.map((s) => ({
            sourceId: s.id,
            revision: sleepSourceRevision(s),
          })),
          inputRevision: e.revision,
          limitations: [...e.limitations],
          anchor: ended
            ? qualification.get(e.id)!
            : { eligible: false, reason: SLEEP_REASON.IN_PROGRESS },
          history: {
            dates: history.dates,
            cutDate: history.cutDate,
            enabled: history.enabled,
            midpointHour: history.midpointHour,
            iqrHours: history.iqrHours,
            reason: history.reason,
            evidence: history.evidence,
          },
          referenceIds: [],
          referenceRevisions: [],
        },
        segments: e.selected.segments
          .filter(
            (s) => (s.status ?? 'valid') === 'valid' && s.endTime > s.startTime,
          )
          .map((s) => ({
            startTime: s.startTime.toISOString(),
            endTime: s.endTime.toISOString(),
            stage: s.segmentType,
            durationSeconds:
              (s.endTime.getTime() - s.startTime.getTime()) / 1000,
          })),
      });
    }
  }
  return result;
}

function resolveMainSleep(
  byDay: Map<string, SleepEpisode[]>,
  endedDays: Map<string, SleepEpisode[]>,
  models: Map<string, Model>,
  input: SessionMap,
  args: ClassifySleepInput,
): SessionMap {
  const result = copyClassifications(input);
  for (const [date, day] of byDay) {
    const model = models.get(date)!;
    const inferable = day.filter(
      (e) =>
        e.explicitRole == null &&
        e.confirmedAsleep != null &&
        !e.conflict &&
        e.end <= args.asOf.getTime() &&
        e.asleep != null &&
        !e.limitations.includes(SLEEP_LIMITATION.SOURCE_QUALITY_LIMITED),
    );
    const historical = [
      ...inferable,
      ...day.filter(
        (e) =>
          e.explicitRole === 'MAIN' &&
          !e.conflict &&
          e.end <= args.asOf.getTime() &&
          e.asleep != null &&
          !e.limitations.includes(SLEEP_LIMITATION.SOURCE_QUALITY_LIMITED),
      ),
    ].filter(
      (e) =>
        result.get(e.id)!.classification.history.enabled &&
        e.asleep! >= 90 * 60 &&
        Math.abs(circularDelta(e.timing.midpoint, model.midpointHour!)) <= 2,
    );
    if (historical.length) {
      const ordered = [...historical].sort((a, b) => a.start - b.start);
      const groupValid =
        ordered.at(-1)!.end - ordered[0].start <= 12 * HOUR &&
        ordered.every(
          (e, i) =>
            !i ||
            (e.start >= ordered[i - 1].end &&
              e.start - ordered[i - 1].end <= 3 * HOUR),
        ) &&
        !endedDays
          .get(date)!
          .some(
            (e) =>
              (e.explicitRole === 'NAP' || e.conflict) &&
              e.start < ordered.at(-1)!.end &&
              e.end > ordered[0].start,
          );
      if (historical.length === 1 || groupValid) {
        const groupId =
          historical.length > 1
            ? `split:${ordered.map((e) => e.id).join(':')}`
            : undefined;
        for (const e of historical)
          Object.assign(result.get(e.id)!.classification, {
            role: 'MAIN',
            reason:
              e.explicitRole === 'MAIN'
                ? result.get(e.id)!.classification.reason
                : groupId
                  ? SLEEP_REASON.HISTORICAL_SPLIT_MAIN
                  : SLEEP_REASON.HISTORICAL_MIDPOINT,
            groupId,
          });
      } else {
        for (const e of inferable.filter((e) =>
          dominates(e, endedDays.get(date)!, 3),
        ))
          Object.assign(result.get(e.id)!.classification, {
            role: 'MAIN',
            reason: SLEEP_REASON.COLD_START_DOMINANT,
          });
      }
    }
    // A valid history window must not be bypassed by the cold-start fallback.
    for (const e of inferable.filter(
      (e) =>
        !result.get(e.id)!.classification.history.enabled &&
        dominates(e, endedDays.get(date)!, 3),
    ))
      Object.assign(result.get(e.id)!.classification, {
        role: 'MAIN',
        reason: SLEEP_REASON.COLD_START_DOMINANT,
      });
  }
  return result;
}

function inferNaps(
  episodes: SleepEpisode[],
  models: Map<string, Model>,
  input: SessionMap,
  args: ClassifySleepInput,
): SessionMap {
  const result = copyClassifications(input);
  // AWAKE segments inside a sleep observation do not prove the gap outside it.
  // The caller may supply independently located wake events when its contract supports them.
  const awake = (args.wakeEvidence ?? []).filter(
    (w) => w.end <= args.asOf.getTime() && w.end > w.start,
  );
  const main = episodes.filter(
    (e) =>
      e.end <= args.asOf.getTime() &&
      result.get(e.id)!.classification.role === 'MAIN' &&
      e.confirmedAsleep != null &&
      !e.limitations.includes(SLEEP_LIMITATION.SOURCE_QUALITY_LIMITED),
  );
  const mainRanges = main.map((e) => {
    const group = result.get(e.id)!.classification.groupId;
    const members = group
      ? main.filter((m) => result.get(m.id)!.classification.groupId === group)
      : [e];
    return {
      id: group ?? e.id,
      start: Math.min(...members.map((m) => m.start)),
      end: Math.max(...members.map((m) => m.end)),
      offset: e.timing.offset,
    };
  });
  for (const e of episodes) {
    const c = result.get(e.id)!.classification;
    if (
      c.role !== 'UNKNOWN' ||
      e.explicitRole != null ||
      e.conflict ||
      e.nonNap ||
      e.end > args.asOf.getTime()
    )
      continue;
    const fail = (reason: string) => {
      c.reason = reason;
    };
    if (
      e.confirmedAsleep == null ||
      e.asleep == null ||
      e.asleep < 5 * 60 ||
      e.end - e.start > 3 * HOUR ||
      e.limitations.includes(SLEEP_LIMITATION.SOURCE_QUALITY_LIMITED)
    ) {
      fail(SLEEP_REASON.NAP_DURATION_OR_QUALITY_NOT_MET);
      continue;
    }
    if (
      mainRanges.some(
        (m) => Math.min(e.end, m.end) > Math.max(e.start, m.start),
      )
    ) {
      fail(SLEEP_REASON.OVERLAPS_MAIN_SLEEP);
      continue;
    }
    const model = models.get(e.timing.date)!;
    if (
      c.history.enabled &&
      overlapsHabitualWindow(
        e.start,
        e.end,
        e.timing.date,
        model.midpointHour!,
        model.width!,
        e.timing.zone,
        e.timing.offset,
      )
    ) {
      fail(SLEEP_REASON.OVERLAPS_HABITUAL_WINDOW);
      continue;
    }
    const before = mainRanges
      .filter((m) => m.end <= e.start)
      .sort((a, b) => b.end - a.end)[0];
    const after = mainRanges
      .filter((m) => m.start >= e.end)
      .sort((a, b) => a.start - b.start)[0];
    const refs = [before, after].filter(
      (m): m is NonNullable<typeof m> =>
        !!m && Math.max(m.start - e.end, e.start - m.end) <= 24 * HOUR,
    );
    if (!refs.length) {
      fail(SLEEP_REASON.NO_MAIN_REFERENCE_WITHIN_24H);
      continue;
    }
    c.referenceIds = [...new Set(refs.map((m) => m.id))];
    const others = episodes.filter(
      (other) => other !== e && other.end <= args.asOf.getTime(),
    );
    if (
      others.some(
        (other) => Math.min(e.end, other.end) > Math.max(e.start, other.start),
      )
    ) {
      fail(SLEEP_REASON.SLEEP_IDENTITY_UNCERTAIN);
      continue;
    }
    const previous = others
      .filter((o) => o.end <= e.start)
      .sort((a, b) => b.end - a.end)[0];
    const next = others
      .filter((o) => o.start >= e.end)
      .sort((a, b) => a.start - b.start)[0];
    const neighbours = [previous, next].filter(
      (o): o is SleepEpisode =>
        !!o && Math.max(o.start - e.end, e.start - o.end) <= 24 * HOUR,
    );
    const levels: Array<NonNullable<SleepClassification['separation']>> = [];
    let separated = true;
    for (const neighbour of neighbours) {
      const a = neighbour.end <= e.start ? neighbour.end : e.end;
      const b = neighbour.end <= e.start ? e.start : neighbour.start;
      const gap = b - a;
      if (gap < HOUR) {
        separated = false;
        break;
      }
      const proof = awake.filter(
        (w) => Math.min(w.end, b) > Math.max(w.start, a),
      );
      if (proof.some((w) => w.kind === 'AWAKE'))
        levels.push(SLEEP_SEPARATION.OBSERVED_AWAKE);
      else if (proof.some((w) => w.kind === 'ACTIVITY'))
        levels.push(SLEEP_SEPARATION.ACTIVITY_SUPPORTED);
      else if (gap >= 4 * HOUR && longGapContext(e, args.daytimeCoverage, a, b))
        levels.push(SLEEP_SEPARATION.LONG_GAP_INFERRED);
      else {
        separated = false;
        break;
      }
    }
    if (!separated) {
      fail(SLEEP_REASON.INSUFFICIENT_SEPARATION_EVIDENCE);
      continue;
    }
    c.role = 'NAP';
    c.reason = SLEEP_REASON.INFERRED_SUPPLEMENTAL_SLEEP;
    c.separation = levels.includes(SLEEP_SEPARATION.LONG_GAP_INFERRED)
      ? SLEEP_SEPARATION.LONG_GAP_INFERRED
      : levels.includes(SLEEP_SEPARATION.ACTIVITY_SUPPORTED)
        ? SLEEP_SEPARATION.ACTIVITY_SUPPORTED
        : SLEEP_SEPARATION.OBSERVED_AWAKE;
  }
  return result;
}

function attachReferenceRevisions(input: SessionMap): SessionMap {
  const result = copyClassifications(input);
  const proofRevisions = new Map(
    [...result.values()].map((row) => [
      row.id,
      createHash('sha256')
        .update(
          JSON.stringify({
            source: row.classification.inputRevision,
            history: row.classification.history,
            role: row.classification.role,
            group: row.classification.groupId,
          }),
        )
        .digest('hex'),
    ]),
  );
  for (const row of result.values()) {
    row.classification.referenceRevisions =
      row.classification.referenceIds.flatMap((id) =>
        [...result.values()]
          .filter(
            (reference) =>
              reference.id === id || reference.classification.groupId === id,
          )
          .map((reference) => ({
            id: reference.id,
            revision: proofRevisions.get(reference.id)!,
          })),
      );
    row.classification.inputRevision = createHash('sha256')
      .update(
        JSON.stringify({
          proof: proofRevisions.get(row.id),
          references: row.classification.referenceRevisions,
        }),
      )
      .digest('hex');
  }
  return result;
}

function summarizeSleepDays(
  sessions: ClassifiedSleepSession[],
  from: string,
  to: string,
): SleepDaySummary[] {
  const days: SleepDaySummary[] = [];
  for (let date = from; date <= to; date = shiftDate(date, 1)) {
    const day = sessions.filter((r) => r.date === date);
    if (!day.length) continue; // Absence is not a measured zero.
    const summary: SleepDaySummary = {
      date,
      totalAsleepSeconds: 0,
      mainAsleepSeconds: 0,
      napAsleepSeconds: 0,
      unknownAsleepSeconds: 0,
      unquantifiedSessionCount: 0,
      conflictCount: 0,
    };
    for (const r of day) {
      if (r.classification.conflict) summary.conflictCount++;
      if (r.confirmedAsleepSeconds == null) {
        summary.unquantifiedSessionCount++;
        continue;
      }
      summary.totalAsleepSeconds += r.confirmedAsleepSeconds;
      const key =
        r.classification.role === 'MAIN'
          ? 'mainAsleepSeconds'
          : r.classification.role === 'NAP'
            ? 'napAsleepSeconds'
            : 'unknownAsleepSeconds';
      summary[key] += r.confirmedAsleepSeconds;
      for (const stage of ['awake', 'core', 'deep', 'rem'] as const) {
        const intervals = r.segments.filter(
          (s) =>
            (s.stage.toLowerCase() === 'light'
              ? 'core'
              : s.stage.toLowerCase()) === stage,
        );
        if (!intervals.length) continue;
        summary.stageSeconds ??= {};
        summary.stageSeconds[stage] =
          (summary.stageSeconds[stage] ?? 0) +
          unionSeconds(
            intervals.map((s) => [
              Date.parse(s.startTime),
              Date.parse(s.endTime),
            ]),
          );
      }
    }
    days.push(summary);
  }
  return days;
}

export function classifySleep(args: ClassifySleepInput): SleepWindowResponse {
  const episodes = prepareEpisodes(args.sources, args.asOf);
  const byDay = new Map<string, SleepEpisode[]>();
  for (const episode of episodes)
    byDay.set(episode.timing.date, [
      ...(byDay.get(episode.timing.date) ?? []),
      episode,
    ]);
  const endedDays = new Map(
    [...byDay].map(([date, day]) => [
      date,
      day.filter((e) => e.end <= args.asOf.getTime()),
    ]),
  );
  const { anchors, qualification } = independentAnchors(endedDays);
  const models = new Map(
    [...byDay.keys()].map((date) => [date, buildModel(date, anchors)]),
  );
  const initial = initializeSessions(byDay, models, qualification, args);
  const main = resolveMainSleep(byDay, endedDays, models, initial, args);
  const naps = inferNaps(episodes, models, main, args);
  const sessions = [...attachReferenceRevisions(naps).values()].filter(
    (r) => r.date >= args.from && r.date <= args.to,
  );
  return {
    ruleVersion: '1.2',
    sessions,
    days: summarizeSleepDays(sessions, args.from, args.to),
  };
}
