import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import { PlanQueryService } from '@/api/plan/application/plan-query.service';
import {
  accountZone,
  resolveReviewPeriod,
  analyzeIntervals,
  readAnalysisSource,
  compareActivities,
  readStrength,
  readFitnessTrack,
  readPersonalBests,
} from '@/api/training-evidence';
import type { z } from 'zod';
import type { Prisma } from '@prisma/client';
import {
  ActivityWindowStatsService,
  MAX_PARQUET_ROWS,
} from '../activity/activity-window-stats.service';
import { buildActivityDataLimitation } from '../profile/athlete-readiness-check';
import { activityLink } from '../context/calendar';
import { evidencePage } from '../context/evidence-page';
import {
  CapabilityNotFoundError,
  type AgentCapabilityExecutionContext as Context,
} from '../capability.types';
import type * as contract from './analysis.contract';

const unavailable = () =>
  new CapabilityNotFoundError('Requested evidence is unavailable.');
const units = { power: 'W', heartRate: 'bpm', pace: 's/km' };
const metricUnits = {
  FTP: 'W',
  CP: 'W',
  P_MAX: 'W',
  CS: 'm/s',
  TP: 'm/s',
  LTHR: 'bpm',
  AET_HR: 'bpm',
  RESTING_HR: 'bpm',
  MAX_HR: 'bpm',
  VO2_MAX: 'ml/kg/min',
  W_PRIME: 'J',
  AET_PACE: 's/km',
};
type Period = { from: string; through: string };
type TimeRange = { gte: Date; lt: Date };

@Injectable()
export class TrainingAnalysisService {
  constructor(
    private readonly db: PrismaService,
    private readonly plans: PlanQueryService,
    private readonly streams: ActivityWindowStatsService,
  ) {}

  intervals(c: Context, input: z.infer<typeof contract.intervalsInput>) {
    return evidencePage('analyze_intervals', c, input, async (cutoff) => {
      const { activityId, metric, windows, rule } = input;
      const row = await readAnalysisSource(this.db, c.userId, activityId);
      if (!row) throw unavailable();
      const source = row.activitySources[0];
      const meta = {
        asOf: cutoff.toISOString(),
        timezone: await accountZone(this.db, c.userId, cutoff),
        ...activityLink(activityId),
        metric,
        unit: units[metric],
        source: source?.provider ?? source?.sourceKind ?? null,
      };
      const empty = (reason: string) => ({
        ...meta,
        nominalSampleSec: null,
        limitations: [reason],
        items: [],
        windows: [],
        eventCount: null,
      });
      const limitation = buildActivityDataLimitation({
        ...source,
        hasStreamData: row.parquetFiles.length > 0,
      });
      if (limitation) return empty(limitation.code);
      if (row.parquetFiles[0].pointCount > MAX_PARQUET_ROWS)
        return empty('STREAM_LIMIT_EXCEEDED');
      const samples = await this.streams.readNonGpsStream(row.id);
      if (!samples?.length) return empty('STREAM_UNAVAILABLE');
      const knownPauses = samples.some((s) => typeof s.paused === 'boolean');
      if (
        !knownPauses &&
        row.timerTime != null &&
        row.elapsedTime != null &&
        row.elapsedTime > row.timerTime + 1
      )
        return empty('UNKNOWN_PAUSE_LOCATIONS');
      const result = analyzeIntervals(samples, {
        metric,
        windows,
        rule,
        sampleSec: row.sampleSec,
      });
      const partial = result.windows.some((w) =>
        w.coverage.some((m) => m.metric === metric && m.validPercent < 100),
      );
      const measured = result.windows.some((w) => w.mean != null);
      return {
        ...meta,
        nominalSampleSec: result.nominalSampleSec,
        limitations: [
          ...(!knownPauses ? ['NO_EXPLICIT_PAUSE_FLAGS'] : []),
          ...(partial ? ['PARTIAL_METRIC_COVERAGE'] : []),
        ],
        eventCount: rule && measured ? result.eventCount : null,
        windows: result.windows.map((w) => ({
          ...w,
          eventCount: rule && w.mean != null ? w.eventCount : null,
        })),
        items: result.events.map((e) => ({
          ...e,
          eventId: metric + ':' + e.startSec + '-' + e.endSec,
        })),
      };
    });
  }

  private snapshot<T extends { items: unknown[] }>(
    name: string,
    c: Context,
    input: { range?: Period; cursor?: string } & Record<string, unknown>,
    query: (
      tx: Prisma.TransactionClient,
      timezone: string,
      period: TimeRange,
    ) => Promise<T>,
  ) {
    return evidencePage(name, c, input, (at) =>
      this.db.$transaction(
        async (tx) => {
          const timezone = await accountZone(tx, c.userId, at);
          const period = input.range
            ? resolveReviewPeriod(input.range, timezone, 'monday', at).current
            : { gte: at, lt: at };
          return {
            asOf: at.toISOString(),
            timezone,
            ...(await query(tx, timezone, period)),
          };
        },
        { isolationLevel: 'RepeatableRead' },
      ),
    );
  }
  compare(c: Context, input: z.infer<typeof contract.compareInput>) {
    return this.snapshot('compare_activities', c, input, async (tx) => {
      const result = await compareActivities(tx, c.userId, input);
      if (!result) throw unavailable();
      return {
        ...result,
        alignment: input.alignment,
        limitations: [
          ...(result.excludedGroups ? ['EXCLUDED_GROUPS'] : []),
          ...(!result.comparableGroups ? ['NO_COMPARABLE_GROUPS'] : []),
        ],
      };
    });
  }
  strength(c: Context, input: z.infer<typeof contract.strengthInput>) {
    return this.snapshot(
      'get_strength_summary',
      c,
      input,
      async (tx, timezone, period) => {
        const groupBy = input.groupBy ?? 'exercise';
        const { totals, items, evidence } = await readStrength(
          tx,
          c.userId,
          period,
          timezone,
          groupBy,
          input.exercise,
        );
        return {
          range: input.range,
          groupBy,
          totals,
          items: [
            ...items.map((i) => ({ section: 'summary', ...i })),
            ...evidence.map((i) => ({ section: 'evidence', ...i })),
          ],
          limitations: [
            ...(!totals.sets ? ['NO_ACTUAL_SETS'] : []),
            ...(totals.knownLoadSets < totals.sets ? ['PARTIAL_VOLUME'] : []),
          ],
        };
      },
    );
  }
  trends(c: Context, input: z.infer<typeof contract.trendsInput>) {
    return this.snapshot(
      'get_fitness_trends',
      c,
      input,
      async (tx, _, period) => {
        const { range, metric, source, sport } = input;
        const items = await readFitnessTrack(
          tx,
          c.userId,
          { range, metric, source, sport },
          period,
        );
        return {
          range,
          sport: metric === 'VO2_MAX' ? 'UNKNOWN' : sport,
          metric,
          source,
          unit: metricUnits[metric],
          items,
          limitations: [
            ...(!items.length ? ['NO_HISTORY'] : []),
            ...(source === 'ESTIMATED' ? ['ADVISORY_ONLY'] : []),
          ],
        };
      },
    );
  }
  bests(c: Context, input: z.infer<typeof contract.bestsInput>) {
    return this.snapshot(
      'get_personal_bests',
      c,
      input,
      async (tx, _, period) => {
        const { range, sport, targets } = input;
        const items = await readPersonalBests(
          tx,
          c.userId,
          sport,
          period,
          targets,
        );
        return {
          range,
          sport,
          items,
          limitations: items.some((i) => !i.activityId)
            ? ['NO_PROCESSED_RESULT_FOR_TARGET']
            : [],
        };
      },
    );
  }
  projection(c: Context, input: z.infer<typeof contract.projectionInput>) {
    return this.snapshot('project_training_load', c, input, async (tx) => {
      const result = await this.plans.loadAlternatives(c.userId, input, tx);
      if (!result) throw unavailable();
      return { baselineDate: input.asOf, ...result };
    });
  }
}
