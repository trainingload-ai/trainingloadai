import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { PlanQueryService } from '@/api/plan/application/plan-query.service';
import { PrismaService } from '@/prisma/prisma.service';
import {
  accountZone,
  findActivities,
  inspectActivity,
  readHealthSummary,
  readProfileSections,
} from '@/api/training-evidence';
import type { Prisma } from '@prisma/client';
import { ActivityWindowStatsService } from '../activity/activity-window-stats.service';
import type { AgentCapabilityExecutionContext as Context } from '../capability.types';
import { readPermissions } from '../read-permissions';
import { evidencePage } from './evidence-page';
import {
  calendarInput,
  dayInput,
  inspectInput,
  findInput,
  healthInput,
  profileInput,
} from './contract';
import {
  activityLink,
  calendarAccess,
  projectCalendar,
  markerRecords,
  workoutRecord,
  omission,
} from './calendar';
import { projectActivity } from './inspection';
import { isActivityTitleSource } from '@shared/activity-title';
import { resolveLocalizedActivityTitleOrNull } from '@/utils/activity-title-copy';

@Injectable()
export class TrainingContextService {
  constructor(
    private readonly db: PrismaService,
    private readonly plans: PlanQueryService,
    private readonly streams: ActivityWindowStatsService,
  ) {}

  private snapshot<T extends { items: unknown[] }>(
    task: string,
    c: Context,
    input: Record<string, unknown> & { cursor?: string },
    query: (tx: Prisma.TransactionClient, at: Date) => Promise<T>,
  ) {
    return evidencePage(task, c, input, (at) =>
      this.db.$transaction(
        async (tx) => ({
          asOf: at.toISOString(),
          timezone: await accountZone(tx, c.userId, at),
          ...(await query(tx, at)),
        }),
        { isolationLevel: 'RepeatableRead' },
      ),
    );
  }

  private async resolveUserLocale(userId: string): Promise<string | null> {
    try {
      const user = await (
        this.db as unknown as {
          t_user?: {
            findUnique?: (args: {
              where: { id: string };
              select: { preferredLocale: true };
            }) => Promise<{ preferredLocale?: string | null } | null>;
          };
        }
      ).t_user?.findUnique?.({
        where: { id: userId },
        select: { preferredLocale: true },
      });
      return user?.preferredLocale ?? null;
    } catch {
      return null;
    }
  }

  find(c: Context, input: z.infer<typeof findInput>) {
    return evidencePage('find_activities', c, input, async (at) => {
      const range = input.range ?? { from: input.day!, through: input.day! };
      const [{ timezone, activities }, locale] = await Promise.all([
        findActivities(this.db, c.userId, {
          ...input,
          range,
          asOf: at,
        }),
        this.resolveUserLocale(c.userId),
      ]);
      return {
        timezone,
        asOf: at.toISOString(),
        range,
        limitations: activities.length ? [] : ['NO_ACTIVITIES'],
        items: activities.map(
          ({
            hashId,
            titleSource: rawTitleSource,
            timezone: activityTimezone,
            sportDefinitionCode,
            planWorkoutLinks,
            ...summary
          }) => {
            const linkedWorkout = planWorkoutLinks?.[0]?.planWorkout ?? null;
            const displayTitle = resolveLocalizedActivityTitleOrNull(
              {
                activityName: summary.activityName,
                titleSource: rawTitleSource,
                sportType: summary.sportType ? String(summary.sportType) : null,
                sportDefinitionCode: sportDefinitionCode ?? null,
                startTime: summary.startTime,
                timezone: activityTimezone ?? timezone,
              },
              locale,
            );
            return {
              ...activityLink(hashId),
              ...summary,
              displayTitle,
              titleSource: isActivityTitleSource(rawTitleSource)
                ? rawTitleSource
                : null,
              ...(linkedWorkout ? { linkedWorkout } : {}),
            };
          },
        ),
      };
    });
  }
  inspect(c: Context, input: z.infer<typeof inspectInput>) {
    return evidencePage('inspect_activity', c, input, async (at) => {
      const [row, timezone, locale] = await Promise.all([
        inspectActivity(
          this.db,
          c.userId,
          input.activityId,
          input.sections ?? ['summary'],
        ),
        accountZone(this.db, c.userId, at),
        this.resolveUserLocale(c.userId),
      ]);
      const details = await projectActivity(row, input, this.streams, {
        locale,
        fallbackTimezone: timezone,
      });
      return {
        timezone,
        asOf: at.toISOString(),
        ...details,
      };
    });
  }

  calendar(c: Context, input: z.infer<typeof calendarInput>) {
    return this.snapshot('read_calendar', c, input, async (tx) => {
      const access = calendarAccess(input, c.scopes);
      const result = await this.plans.calendar(
        c.userId,
        {
          kinds: access.included,
          ...(input.range
            ? { range: input.range }
            : { id: input.itemId!.split(':')[1] }),
        },
        tx,
      );
      return { ...access, ...projectCalendar(result, input) };
    });
  }

  health(c: Context, input: z.infer<typeof healthInput>) {
    return this.snapshot('get_health_summary', c, input, async (tx) => {
      const items = await readHealthSummary(
        tx,
        c.userId,
        input.range,
        input.categories,
      );
      return {
        range: input.range,
        items,
        limitations: items.some((row) => row.validDays)
          ? []
          : ['NO_HEALTH_DATA'],
      };
    });
  }

  profile(c: Context, input: z.infer<typeof profileInput>) {
    return this.snapshot('get_athlete_profile', c, input, async (tx, at) => {
      const { preferences, pool, fitness, zones } = await readProfileSections(
        tx,
        c.userId,
        at,
        input.sections ?? ['preferences', 'pool', 'thresholds', 'zones'],
        input.sport,
      );
      const iso = (value: Date | string | null | undefined) =>
        value instanceof Date ? value.toISOString() : (value ?? null);
      const items: unknown[] = [];
      if (preferences)
        items.push({
          section: 'preferences',
          ...preferences,
          updatedAt: iso(preferences.updatedAt),
        });
      if (pool)
        items.push({
          section: 'pool',
          ...pool,
          updatedAt: iso(pool.updatedAt),
        });
      for (const status of fitness ?? [])
        items.push({
          section: 'thresholds',
          ...status,
          values: status.values.map((entry) => ({
            ...entry,
            recordedAt:
              entry.recordedAt instanceof Date
                ? entry.recordedAt.toISOString()
                : entry.recordedAt,
          })),
        });
      for (const { zones: levels, ...group } of zones ?? []) {
        const serializedGroup = {
          ...group,
          updatedAt: iso(group.updatedAt),
        };
        for (const {
          fasterBoundFormatted: _faster,
          slowerBoundFormatted: _slower,
          fasterSecPerKm: _fasterSec,
          slowerSecPerKm: _slowerSec,
          ...zone
        } of levels)
          items.push({ section: 'zones', ...serializedGroup, ...zone });
      }
      return {
        items,
        limitations:
          zones && !zones.some((z) => z.zones.length) ? ['NO_ZONES'] : [],
      };
    });
  }

  day(c: Context, input: z.infer<typeof dayInput>) {
    return evidencePage('get_training_day', c, input, (asOf) =>
      this.db.$transaction(
        async (tx) => {
          const { training, plan, health, memory } = readPermissions(c.scopes);
          const allowed = { plan, load: training, health, constraints: memory };
          const scopes = {
            plan: 'plan:read',
            load: 'training:read',
            health: 'health:read',
            constraints: 'memory:read',
          };
          const include = input.include ?? ['plan', 'load'];
          const omitted = include
            .filter((k) => !allowed[k])
            .map((k) => omission(k, scopes[k]));
          const { review, recent, schedule } = await this.plans.trainingDay(
            c.userId,
            {
              asOf,
              date: input.date,
              sport: input.sport,
              plan: plan && include.includes('plan'),
              training: training && include.includes('load'),
            },
            tx,
          );
          const {
            activities: { ids, ...activities },
            plan: assessment,
            ...rest
          } = review;
          const items: unknown[] = ids.map((id) => ({
            section: 'activity',
            ...activityLink(id),
          }));
          for (const w of schedule?.workouts ?? []) {
            const evidence =
              Object.entries(assessment ?? {}).find(
                ([, value]) => Array.isArray(value) && value.includes(w.id),
              )?.[0] ?? 'unknown';
            items.push({ ...workoutRecord(w), evidence });
          }
          if (memory && include.includes('constraints')) {
            const { markers } = await this.plans.calendar(
              c.userId,
              { range: review.range, kinds: ['marker'] },
              tx,
            );
            items.push(...markerRecords(markers));
            if (!markers?.length) rest.limitations.push('NO_MARKERS');
          }
          if (health && include.includes('health')) {
            const metrics = await readHealthSummary(
              tx,
              c.userId,
              review.range,
              ['sleep', 'recovery', 'heart'],
            );
            for (const metric of metrics)
              items.push({ section: 'health', ...metric });
            if (!metrics.some((m) => m.validDays))
              rest.limitations.push('NO_HEALTH_DATA');
          }
          return {
            ...rest,
            activities,
            recent,
            omitted,
            items,
            ...(assessment
              ? {
                  plan: {
                    hasPlan: assessment.hasPlan,
                    completed: assessment.completed,
                    assessableDue: assessment.assessableDue,
                    completionRate: assessment.completionRate,
                  },
                }
              : {}),
          };
        },
        { isolationLevel: 'RepeatableRead' },
      ),
    );
  }
}
