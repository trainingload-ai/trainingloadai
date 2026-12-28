import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import dayjs = require('dayjs');
import utc = require('dayjs/plugin/utc');
import timezone = require('dayjs/plugin/timezone');
import { SportType } from '@prisma/client';
import type {
  PmcProjectionPoint,
  PmcProjectionResult,
  PmcProjectionScenario,
  PmcProjectionScope,
} from '@shared/pmc-projection';
import { UserService } from '@/api/user/user.service';
import { ActivityReadService } from '@/api/activity/activity-read.service';
import {
  FROZEN_LOAD_SELECT,
  LoadReadoutService,
  resolveActivityLoads,
} from '@/api/activity/load-readout.service';
import { PlanProjectionReadService } from '@/api/plan/application/plan-projection-read.service';
import { readyActivityWhere } from '@/utils/activity-ready-where';
import { PmcRepository } from './persistence/pmc.repository';
import {
  activityLocalDate,
  localDateKeyToUtcDate,
  resolveActivityAnalysisTimezone,
} from './activity-local-date';
import {
  ACTIVITY_TEMPORAL_CLASSIFICATION_SELECT,
  hasStaleVirtualActivityTimezone,
} from '@/timezone/activity-temporal.util';
import {
  advancePmc,
  dayDistance,
  projectPmc,
  projectionModel,
  shiftPmcDay,
} from './pmc-projection';
import { PMC_ALGORITHM_VERSION } from './pmc-formula';

export interface PmcProjectionDraftOverlayEdit {
  kind: 'ADD' | 'UPDATE' | 'DELETE';
  workoutId?: string;
  targetDate?: string;
  sportType?: string | null;
  estimatedLoad?: number | null;
  approximate?: boolean;
}

export interface PmcProjectionDraftOverlay {
  edits: PmcProjectionDraftOverlayEdit[];
  /** When true, unscheduled days are treated as rest (0 load) and <42d cold-start still simulates forward. */
  sandboxMode?: boolean;
}

export interface PmcProjectionOptions {
  scope?: PmcProjectionScope;
  scenario?: PmcProjectionScenario;
  historyDays?: 60 | 90;
  forecastDays?: 28 | 30;
  /** Optional read-only unconfirmed calendar draft overlay for what-if sandbox projection. */
  draftOverlay?: PmcProjectionDraftOverlay;
}

@Injectable()
export class PmcProjectionService {
  constructor(
    private readonly pmc: PmcRepository,
    private readonly plans: PlanProjectionReadService,
    private readonly activities: ActivityReadService,
    private readonly loads: LoadReadoutService,
    private readonly users: UserService,
  ) {}

  /** Read-only: reconstruct recent actual load from canonical activity readouts, never persist projections. */
  async get(
    userId: string,
    options: PmcProjectionOptions = {},
    now = new Date(),
  ): Promise<PmcProjectionResult> {
    const scope = options.scope ?? 'ALL';
    const scenario = options.scenario ?? 'AUTO';
    const historyDays = options.historyDays ?? 60;
    const timezoneName =
      (await this.users.getPreferredTimezone(userId)) ?? 'UTC';
    const today = dayjs(now).tz(timezoneName).format('YYYY-MM-DD');
    const loadStart = shiftPmcDay(today, -90);
    const historyStart = shiftPmcDay(today, -historyDays);
    const forecastDays = options.forecastDays ?? 28;
    const targetDate = shiftPmcDay(today, forecastDays);
    const sport = scope === 'ALL' ? undefined : SportType[scope];
    const [prior, oldestPmc, rows, workouts] = await Promise.all([
      this.pmc.findMany({
        where: { userId, date: { lt: localDateKeyToUtcDate(loadStart) } },
        orderBy: { date: 'desc' },
        take: scope === 'ALL' ? 1 : 8001,
        select: {
          date: true,
          CTL: scope === 'ALL',
          ATL: scope === 'ALL',
          version: scope === 'ALL',
          runningValue: scope === 'RUN',
          cyclingValue: scope === 'CYCLING',
          swimmingValue: scope === 'SWIM',
        },
      }),
      this.pmc.findFirst({
        where: { userId, date: { lte: localDateKeyToUtcDate(today) } },
        orderBy: { date: 'asc' },
        select: { date: true },
      }),
      this.activities.findMany({
        where: readyActivityWhere({
          userId,
          ...(sport ? { sportType: sport } : {}),
          startTime: {
            gte: dayjs.utc(loadStart).subtract(1, 'day').toDate(),
            lte: now,
          },
        }),
        select: {
          id: true,
          ...ACTIVITY_TEMPORAL_CLASSIFICATION_SELECT,
          elapsedTime: true,
          timerTime: true,
          fitnessMetricsSnapshot: {
            select: { ...FROZEN_LOAD_SELECT, pmcLocalDate: true },
          },
        },
        orderBy: { startTime: 'asc' },
        take: 10001,
      }),
      this.plans.list(
        userId,
        localDateKeyToUtcDate(today),
        localDateKeyToUtcDate(targetDate),
        sport,
      ),
    ]);
    if (prior.length > 8000 || rows.length > 10000 || workouts.length > 2000) {
      throw new ServiceUnavailableException('PMC_PROJECTION_EVIDENCE_LIMIT');
    }
    const completed = rows.filter(
      (row) =>
        row.startTime.getTime() +
          Math.max(0, row.elapsedTime ?? row.timerTime ?? 0) * 1000 <=
        now.getTime(),
    );
    const readouts = await resolveActivityLoads(completed, this.loads);
    const daily = new Map<string, number | null>();
    let firstRecorded = oldestPmc?.date.toISOString().slice(0, 10) ?? null;
    const activityDays = new Map<number, string>();
    for (const row of completed) {
      const staleVirtualTz = hasStaleVirtualActivityTimezone(row, timezoneName);
      const date =
        (staleVirtualTz ? null : row.fitnessMetricsSnapshot?.pmcLocalDate) ??
        activityLocalDate(
          row.startTime,
          resolveActivityAnalysisTimezone({
            activityTimezone: row.timezone,
            bodyMetrics: [{ type: 'TIMEZONE', value: timezoneName }],
            activity: row,
          }),
        );
      if (date < loadStart || date > today) continue;
      activityDays.set(row.id, date);
      if (!firstRecorded || date < firstRecorded) firstRecorded = date;
      const hasReadout = readouts.has(row.id);
      const load = readouts.get(row.id)?.actualLoad;
      // Activities without a measurable load source (e.g. strength without RPE/HR,
      // stretching, or unscored manual sessions) return `{ actualLoad: null }` from
      // LoadReadoutService and contribute 0 in PMCService.calculateDailyLoad.
      // Only a missing readout entry or an invalid/negative number marks the day unknown.
      const loadMissingOrInvalid =
        !hasReadout || (load != null && (!Number.isFinite(load) || load < 0));
      const previous = daily.get(date);
      daily.set(
        date,
        previous === null || loadMissingOrInvalid
          ? null
          : (previous ?? 0) + (load ?? 0),
      );
    }
    let seed = { ctl: 0, atl: 0 };
    let priorLoadMissing = false;
    const baselineVersionMismatch =
      scope === 'ALL' &&
      !!prior[0] &&
      prior[0].version !== PMC_ALGORITHM_VERSION;
    let seedDate = shiftPmcDay(loadStart, -1);
    if (scope === 'ALL' && prior[0]) {
      seed = { ctl: prior[0].CTL, atl: prior[0].ATL };
      seedDate = prior[0].date.toISOString().slice(0, 10);
    } else if (prior.length) {
      const key =
        scope === 'RUN'
          ? 'runningValue'
          : scope === 'CYCLING'
            ? 'cyclingValue'
            : 'swimmingValue';
      for (let index = prior.length - 1; index >= 0; index -= 1) {
        const row = prior[index];
        const date = row.date.toISOString().slice(0, 10);
        if (index !== prior.length - 1 && date <= seedDate) continue;
        if (seedDate < date) {
          const gap = dayDistance(seedDate, date) - 1;
          seed = {
            ctl: seed.ctl * Math.exp(-gap / 42),
            atl: seed.atl * Math.exp(-gap / 7),
          };
        }
        if (row[key] == null || !Number.isFinite(row[key]) || row[key] < 0)
          priorLoadMissing = true;
        seed = advancePmc(seed.ctl, seed.atl, row[key] ?? 0);
        seedDate = date;
      }
    }
    const gap = Math.max(0, dayDistance(seedDate, loadStart) - 1);
    seed = {
      ctl: seed.ctl * Math.exp(-gap / 42),
      atl: seed.atl * Math.exp(-gap / 7),
    };
    const history: PmcProjectionPoint[] = [];
    let yesterday = seed;
    let current: PmcProjectionPoint | null = null;
    let baselineMissing =
      priorLoadMissing ||
      !Number.isFinite(seed.ctl) ||
      !Number.isFinite(seed.atl);
    for (let date = loadStart; date <= today; date = shiftPmcDay(date, 1)) {
      const load = daily.has(date) ? daily.get(date)! : 0;
      if (load === null) baselineMissing = true;
      const state = advancePmc(seed.ctl, seed.atl, load ?? 0);
      const point: PmcProjectionPoint = {
        date,
        load,
        basis: 'ACTUAL',
        plannedLoad: null,
        habitLoad: null,
        ctl: baselineMissing || baselineVersionMismatch ? null : state.ctl,
        atl: baselineMissing || baselineVersionMismatch ? null : state.atl,
        tsb: baselineMissing || baselineVersionMismatch ? null : state.tsb,
      };
      if (date >= historyStart && firstRecorded && date >= firstRecorded)
        history.push(point);
      if (date === today) current = firstRecorded ? point : null;
      else yesterday = state;
      seed = state;
    }
    const dailyPlans = new Map<
      string,
      { load: number | null; approximate: boolean }
    >();
    const overlay = options.draftOverlay;
    const sandboxMode = Boolean(overlay?.sandboxMode);
    const deletedIds = new Set<string>();
    const updatedById = new Map<string, PmcProjectionDraftOverlayEdit>();
    const addedEdits: PmcProjectionDraftOverlayEdit[] = [];
    if (overlay?.edits?.length) {
      for (const edit of overlay.edits) {
        if (edit.kind === 'DELETE' && edit.workoutId) {
          deletedIds.add(edit.workoutId);
        } else if (edit.kind === 'UPDATE' && edit.workoutId) {
          updatedById.set(edit.workoutId, edit);
        } else if (edit.kind === 'ADD') {
          addedEdits.push(edit);
        }
      }
    }
    const matchesScope = (sportType?: string | null) =>
      scope === 'ALL' ||
      !sportType ||
      String(sportType).toUpperCase() === scope;
    const addDailyPlanLoad = (
      date: string,
      load: number | null,
      approximate: boolean,
    ) => {
      const priorPlan = dailyPlans.get(date);
      dailyPlans.set(date, {
        load:
          priorPlan?.load === null || load === null
            ? null
            : (priorPlan?.load ?? 0) + load,
        approximate: !!priorPlan?.approximate || approximate,
      });
    };
    const seenUpdatedIds = new Set<string>();

    for (const workout of workouts) {
      if (deletedIds.has(workout.id)) continue;
      const update = updatedById.get(workout.id);
      if (update) {
        seenUpdatedIds.add(workout.id);
        const date =
          update.targetDate ??
          workout.scheduledDate!.toISOString().slice(0, 10);
        if (date < today || date > targetDate) continue;
        if (update.sportType && !matchesScope(update.sportType)) continue;
        const linkedToday = [
          ...new Set(workout.links.map((link) => link.activityId)),
        ]
          .filter((id) => activityDays.get(id) === date)
          .reduce(
            (total, id) => total + (readouts.get(id)?.actualLoad ?? 0),
            0,
          );
        const stored =
          update.estimatedLoad !== undefined
            ? update.estimatedLoad
            : workout.estimatedLoad;
        const invalidLoad =
          stored == null || !Number.isFinite(stored) || stored < 0;
        const load = invalidLoad
          ? sandboxMode
            ? 0
            : null
          : Math.max(0, stored - linkedToday);
        addDailyPlanLoad(
          date,
          load,
          Boolean(update.approximate || invalidLoad),
        );
        continue;
      }

      const date = workout.scheduledDate!.toISOString().slice(0, 10);
      const inputs = workout.estimatedLoadInputs as {
        bySteps?: { partialEstimate?: boolean }[];
      } | null;
      const linkedToday = [
        ...new Set(workout.links.map((link) => link.activityId)),
      ]
        .filter((id) => activityDays.get(id) === date)
        .reduce((total, id) => total + (readouts.get(id)?.actualLoad ?? 0), 0);
      const stored = workout.estimatedLoad;
      const invalidLoad =
        stored == null || !Number.isFinite(stored) || stored < 0;
      const load = invalidLoad
        ? sandboxMode
          ? 0
          : null
        : Math.max(0, stored - linkedToday);
      addDailyPlanLoad(
        date,
        load,
        !workout.estimatedLoadComputedAt ||
          workout.estimatedLoadSource === 'RPE' ||
          !!inputs?.bySteps?.some((step) => step.partialEstimate) ||
          invalidLoad,
      );
    }

    for (const [workoutId, update] of updatedById.entries()) {
      if (seenUpdatedIds.has(workoutId)) continue;
      if (
        !update.targetDate ||
        update.targetDate < today ||
        update.targetDate > targetDate ||
        !matchesScope(update.sportType)
      ) {
        continue;
      }
      const stored = update.estimatedLoad;
      const invalidLoad =
        stored == null || !Number.isFinite(stored) || stored < 0;
      const load = invalidLoad ? (sandboxMode ? 0 : null) : stored;
      addDailyPlanLoad(
        update.targetDate,
        load,
        Boolean(update.approximate || invalidLoad),
      );
    }

    for (const add of addedEdits) {
      if (
        !add.targetDate ||
        add.targetDate < today ||
        add.targetDate > targetDate ||
        !matchesScope(add.sportType)
      ) {
        continue;
      }
      const stored = add.estimatedLoad;
      const invalidLoad =
        stored == null || !Number.isFinite(stored) || stored < 0;
      const load = invalidLoad ? (sandboxMode ? 0 : null) : stored;
      addDailyPlanLoad(
        add.targetDate,
        load,
        Boolean(add.approximate || invalidLoad),
      );
    }

    const result = {
      ...projectPmc({
        forecastDays,
        today,
        scenario,
        historyStart: firstRecorded,
        loads: daily,
        plans: dailyPlans,
        yesterday,
        baselineMissing,
        baselineVersionMismatch,
        sandboxMode,
      }),
      asOf: now.toISOString(),
      timezone: timezoneName,
      today,
      targetDate,
      scope,
      scenario,
      model: projectionModel,
      current,
      history,
      baseline: {
        date: shiftPmcDay(today, -1),
        ctl: yesterday.ctl,
        atl: yesterday.atl,
        initializedFromZero: prior.length === 0,
      },
      loadSources: {
        actual: [
          ...new Set(
            [...readouts.values()]
              .map((row) => row.actualLoadSource)
              .filter((value): value is NonNullable<typeof value> => !!value),
          ),
        ].sort(),
        planned: [
          ...new Set(
            workouts
              .map((row) => row.estimatedLoadSource)
              .filter((value): value is NonNullable<typeof value> => !!value),
          ),
        ].sort(),
      },
    };
    const { asOf: _asOf, ...fingerprint } = result;
    const projectionId = createHash('sha256')
      .update(JSON.stringify(fingerprint))
      .digest('hex');
    return { projectionId, ...result };
  }
}

dayjs.extend(utc);
dayjs.extend(timezone);
