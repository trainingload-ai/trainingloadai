jest.mock('@thallesp/nestjs-better-auth', () => ({
  AuthService: class {},
}));
jest.mock('better-auth/node', () => ({
  fromNodeHeaders: jest.fn((headers) => headers),
}));
jest.mock('better-auth/oauth2', () => ({
  verifyBearerToken: jest.fn(),
}));

import { describe, expect, it, jest } from '@jest/globals';
import {
  ActivityProcessingStatus,
  PlanWorkoutActivityLinkSource,
} from '@prisma/client';
import { ActivityController } from '@/api/activity/activity.controller';
import { previewCalendar } from '../application/calendar-preview.query';
import { PlanWriteSupport } from '../application/plan-write.support';
import {
  migrateActivePlanLinksForActivityFusion,
  unlinkActivePlanLinksForHiddenActivities,
} from '../persistence/plan-activity-link.repository';
import { linkableActivityWhere } from '@/utils/activity-ready-where';

type MockActivityRow = {
  id: number;
  hashId: string;
  userId: string;
  state: number;
  mergedIntoActivityId: number | null;
  processingStatus: ActivityProcessingStatus;
  readyAt: Date | null;
  startTime: Date;
  sportType: string;
  timezone: string;
};

function matchesWhere(
  row: MockActivityRow,
  where: Record<string, unknown>,
): boolean {
  for (const [key, value] of Object.entries(where)) {
    if (key === 'AND' && Array.isArray(value)) {
      if (
        !value.every((clause) =>
          matchesWhere(row, clause as Record<string, unknown>),
        )
      ) {
        return false;
      }
      continue;
    }
    if (key === 'OR' && Array.isArray(value)) {
      if (
        !value.some((clause) =>
          matchesWhere(row, clause as Record<string, unknown>),
        )
      ) {
        return false;
      }
      continue;
    }
    const actual = row[key as keyof MockActivityRow];
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const cond = value as Record<string, unknown>;
      if ('in' in cond && Array.isArray(cond.in)) {
        if (!cond.in.includes(actual)) return false;
      }
      if ('not' in cond) {
        if (actual === cond.not) return false;
      }
      continue;
    }
    if (actual !== value) return false;
  }
  return true;
}

function createPlanWriteHarness(rows: MockActivityRow[]) {
  const createdLinks: Array<Record<string, unknown>> = [];
  const workouts = new Map<string, Record<string, unknown>>([
    [
      'wo_1',
      {
        id: 'wo_1',
        userId: 'user_1',
        planId: 'plan_1',
        name: 'Threshold Run',
        notes: null,
        sportType: 'RUN',
        structureKind: 'STRUCTURED',
        status: 'PLANNED',
        completedAt: null,
        scheduledDate: new Date('2026-12-20T00:00:00.000Z'),
        plannedDurationSeconds: 1800,
        estimatedLoad: 55,
        plan: { id: 'plan_1', title: '10K Plan', status: 'ACTIVE' },
      },
    ],
  ]);

  const activityFindFirst = jest.fn(
    async ({ where }: { where: Record<string, unknown> }) => {
      return rows.find((row) => matchesWhere(row, where)) ?? null;
    },
  );

  const tx = {
    $queryRaw: jest.fn(async () => [{ ok: 1 }]),
    planWorkout: {
      findUnique: jest.fn(
        async ({ where }: { where: { id: string } }) =>
          workouts.get(where.id) ?? null,
      ),
      update: jest.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string };
          data: Record<string, unknown>;
        }) => {
          const current = workouts.get(where.id)!;
          const next = { ...current, ...data };
          workouts.set(where.id, next);
          return next;
        },
      ),
    },
  };

  const links = {
    lockLinkTargets: jest.fn(async () => true),
    findMany: jest.fn(async () => []),
    findFirst: jest.fn(
      async ({ where }: { where?: { activityId?: number } }) => {
        const found = createdLinks.find(
          (link) =>
            (where?.activityId == null ||
              link.activityId === where.activityId) &&
            link.unlinkedAt == null,
        );
        if (!found) return null;
        const workout = workouts.get(String(found.planWorkoutId))!;
        return { ...found, planWorkout: workout };
      },
    ),
    updateMany: jest.fn(async () => ({ count: 0 })),
    create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const record = {
        id: `link_${createdLinks.length + 1}`,
        unlinkedAt: null,
        ...data,
      };
      createdLinks.push(record);
      return {
        ...record,
        planWorkout: workouts.get(String(data.planWorkoutId)),
      };
    }),
    putMatchState: jest.fn(async () => ({})),
    suppressMatching: jest.fn(async () => ({})),
  };

  const support = Object.create(PlanWriteSupport.prototype) as PlanWriteSupport;
  Object.assign(support, {
    prisma: {
      $transaction: jest.fn(
        async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
      ),
    },
    activityRead: {
      findFirst: activityFindFirst,
      activity: () => ({ findFirst: activityFindFirst }),
    },
    links,
    workouts: {
      findUnique: tx.planWorkout.findUnique,
      update: tx.planWorkout.update,
    },
    coachContext: {
      appendEvent: jest.fn(async () => undefined),
    },
    userService: {
      getPreferredTimezone: jest.fn(async () => 'Asia/Shanghai'),
    },
    planLinkMatcher: {
      sumExpectedDurationSeconds: jest.fn(async () => 1800),
    },
    loadReadout: {
      batchGetActualLoad: jest.fn(async () => new Map()),
    },
    emitWorkoutsChanged: jest.fn(async () => undefined),
  });

  return { support, createdLinks, workouts };
}

describe('BUG-05: in-flight activity plan-workout linking', () => {
  it.each([
    ActivityProcessingStatus.MATERIALIZED,
    ActivityProcessingStatus.PARQUET_READY,
    ActivityProcessingStatus.ANALYZING,
    ActivityProcessingStatus.READY,
  ])(
    'allows linking and querying plan links for %s activities',
    async (processingStatus) => {
      const row: MockActivityRow = {
        id: 101,
        hashId: 'hash_inflight_1',
        userId: 'user_1',
        state: 1,
        mergedIntoActivityId: null,
        processingStatus,
        readyAt:
          processingStatus === ActivityProcessingStatus.READY
            ? new Date()
            : null,
        startTime: new Date('2026-12-20T01:00:00.000Z'),
        sportType: 'RUN',
        timezone: 'Asia/Shanghai',
      };
      const { support } = createPlanWriteHarness([row]);

      const replaced = await support.replaceActivityPlanLinkByHash(
        'user_1',
        row.hashId,
        { workoutId: 'wo_1' },
        undefined,
        PlanWorkoutActivityLinkSource.MANUAL,
      );
      expect(replaced.linkedPlanWorkout).toMatchObject({
        workoutId: 'wo_1',
        status: 'DONE',
      });

      const fetched = await support.getActivityPlanLinkByHash(
        'user_1',
        row.hashId,
      );
      expect(fetched.linkedPlanWorkout).toMatchObject({
        workoutId: 'wo_1',
        status: 'DONE',
      });
    },
  );

  it.each([
    {
      label: 'FAILED activity',
      patch: {
        processingStatus: ActivityProcessingStatus.FAILED,
        readyAt: null,
      },
    },
    {
      label: 'PARTIAL_FAILED activity',
      patch: {
        processingStatus: ActivityProcessingStatus.PARTIAL_FAILED,
        readyAt: null,
      },
    },
    {
      label: 'deleted activity (state=0)',
      patch: { state: 0 },
    },
    {
      label: 'merged activity (mergedIntoActivityId != null)',
      patch: { mergedIntoActivityId: 999 },
    },
  ])(
    'strictly rejects $label for both linking and querying',
    async ({ patch }) => {
      const row: MockActivityRow = {
        id: 102,
        hashId: 'hash_invalid_1',
        userId: 'user_1',
        state: 1,
        mergedIntoActivityId: null,
        processingStatus: ActivityProcessingStatus.ANALYZING,
        readyAt: null,
        startTime: new Date('2026-12-20T01:00:00.000Z'),
        sportType: 'RUN',
        timezone: 'Asia/Shanghai',
        ...patch,
      };
      expect(
        matchesWhere(
          row,
          linkableActivityWhere({
            hashId: row.hashId,
            userId: 'user_1',
          }) as Record<string, unknown>,
        ),
      ).toBe(false);

      const { support } = createPlanWriteHarness([row]);
      await expect(
        support.replaceActivityPlanLinkByHash('user_1', row.hashId, {
          workoutId: 'wo_1',
        }),
      ).rejects.toThrow('Activity not found');
      await expect(
        support.getActivityPlanLinkByHash('user_1', row.hashId),
      ).rejects.toThrow('Activity not found');
    },
  );

  it('commitActivityImportDraft binds workoutId on an in-flight activity, returns planLinkStatus=linked, and wakes worker after bind', async () => {
    const timeline: string[] = [];
    const committed = {
      activityHashId: 'hash_new_1',
      activityId: 201,
      batchId: 'batch_201',
      importItemId: 'item_201',
      preview: { id: 'draft_201', status: 'COMMITTED' },
    };
    const commitDraft = jest.fn(async (args: { deferWorkerWake?: boolean }) => {
      timeline.push(`commitDraft:defer=${String(args.deferWorkerWake)}`);
      return committed;
    });
    const wakeImportWorker = jest.fn(() => {
      timeline.push('wakeImportWorker');
    });
    const bindRecordedActivityToWorkout = jest.fn(async () => {
      timeline.push('bindRecordedActivityToWorkout');
      return { linkedPlanWorkout: { workoutId: 'wo_1', status: 'DONE' } };
    });
    const getActivityPlanLinkByHash = jest.fn(async () => {
      timeline.push('getActivityPlanLinkByHash');
      return {
        linkedPlanWorkout: {
          planId: 'plan_1',
          workoutId: 'wo_1',
          name: 'Threshold Run',
          status: 'DONE',
        },
      };
    });

    const controller = new ActivityController(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { commitDraft, wakeImportWorker } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { bindRecordedActivityToWorkout, getActivityPlanLinkByHash } as never,
      {} as never,
      {} as never,
      {} as never,
    );

    const result = await controller.commitActivityImportDraft(
      'draft_201',
      'user_1',
      { sessionRpe: 6, workoutId: 'wo_1' } as never,
    );

    expect(result).toMatchObject({
      activityHashId: 'hash_new_1',
      planLinkStatus: 'linked',
      linkedPlanWorkout: { workoutId: 'wo_1', status: 'DONE' },
    });
    expect(timeline).toEqual([
      'commitDraft:defer=true',
      'bindRecordedActivityToWorkout',
      'getActivityPlanLinkByHash',
      'wakeImportWorker',
    ]);

    timeline.length = 0;
    committed.batchId = '';
    committed.importItemId = '';
    const replay = await controller.commitActivityImportDraft(
      'draft_201',
      'user_1',
      { sessionRpe: 6, workoutId: 'wo_1' },
    );
    expect(replay.planLinkStatus).toBe('linked');
    expect(timeline).toEqual([
      'commitDraft:defer=true',
      'bindRecordedActivityToWorkout',
      'getActivityPlanLinkByHash',
    ]);
  });

  it('uses linkableActivityWhere in previewCalendar and PlanWriteSupport occupancy/link-display checks so in-flight linked workouts remain ACTIVITY_LINKED protected', async () => {
    const planWorkoutFindMany = jest.fn(async () => [
      {
        id: 'wo_inflight',
        planId: 'plan_1',
        scheduledDate: new Date('2026-12-20T00:00:00.000Z'),
        sessionIndex: 1,
        name: 'Threshold Run',
        sportType: 'RUN',
        status: 'PLANNED',
        revision: 2,
        plannedDurationSeconds: 1800,
        plannedSessionRpe: null,
        estimatedLoad: 55,
        origin: 'TRAININGLOADAI',
        links: [{ id: 'link_inflight' }],
      },
    ]);
    const db = {
      $queryRaw: jest.fn(async () => []),
      userBodyMetric: { findFirst: jest.fn(async () => null) },
      userSetting: { findUnique: jest.fn(async () => ({ value: 'UTC' })) },
      plan: {
        findFirst: jest.fn(async () => ({
          id: 'plan_1',
          title: '10K Plan',
          startDate: new Date('2026-12-14T00:00:00.000Z'),
          endDate: new Date('2026-12-27T00:00:00.000Z'),
          periodWeeks: 2,
          planningMode: 'FIXED',
          generatedThrough: null,
          scheduleConstraints: null,
          scheduleRulePeriods: [],
          weekGenerations: [],
          workouts: [],
        })),
      },
      planWorkout: { findMany: planWorkoutFindMany },
      calendarDayMarker: { findMany: jest.fn(async () => []) },
      competitionEvent: { findMany: jest.fn(async () => []) },
      activity: { findMany: jest.fn(async () => []) },
    };

    const preview = await previewCalendar(db as never, 'user_1', {
      edits: [
        { type: 'delete', workoutId: 'wo_inflight', expectedRevision: 2 },
      ],
      asOf: new Date('2026-12-20T12:00:00.000Z'),
      markers: false,
      competitions: false,
      activities: false,
    });

    expect(planWorkoutFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({
          links: expect.objectContaining({
            where: {
              unlinkedAt: null,
              activity: linkableActivityWhere({ userId: 'user_1' }),
            },
          }),
        }),
      }),
    );
    expect(preview.edits[0]?.blockers).toContain('ACTIVITY_LINKED');

    // Verify PlanWriteSupport.listActivityPlanCandidatesByHash occupancy query uses linkableActivityWhere
    const inFlightRow: MockActivityRow = {
      id: 301,
      hashId: 'hash_inflight_cand',
      userId: 'user_1',
      state: 1,
      mergedIntoActivityId: null,
      processingStatus: ActivityProcessingStatus.ANALYZING,
      readyAt: null,
      startTime: new Date('2026-12-20T01:00:00.000Z'),
      sportType: 'RUN',
      timezone: 'Asia/Shanghai',
    };
    const { support } = createPlanWriteHarness([inFlightRow]);
    (support as unknown as { plans: Record<string, unknown> }).plans = {
      findMany: jest.fn(async () => [{ id: 'plan_1' }]),
    };
    (support as unknown as { workouts: Record<string, unknown> }).workouts = {
      findMany: jest.fn(async () => [
        {
          id: 'wo_1',
          planId: 'plan_1',
          name: 'Threshold Run',
          sportType: 'RUN',
          structureKind: 'STRUCTURED',
          status: 'PLANNED',
          scheduledDate: new Date('2026-12-20T00:00:00.000Z'),
          plannedDurationSeconds: 1800,
          plan: { id: 'plan_1', title: '10K Plan' },
        },
      ]),
    };
    const linksFindFirst = jest.fn(async () => null);
    (support as unknown as { links: Record<string, unknown> }).links = {
      findFirst: linksFindFirst,
    };

    await support.listActivityPlanCandidatesByHash(
      'user_1',
      inFlightRow.hashId,
      'Asia/Shanghai',
    );

    expect(linksFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          planWorkoutId: 'wo_1',
          unlinkedAt: null,
          role: 'PRIMARY',
          activity: linkableActivityWhere(),
        }),
      }),
    );
  });

  it('promotes watch survivor SECONDARY link to PRIMARY during dual-record fusion so hiding absorbed gym activity never reverts DONE workout', async () => {
    const linkRows = [
      {
        id: 'link-watch-sec',
        activityId: 1001,
        planWorkoutId: 'wo-strength-1',
        role: 'SECONDARY' as 'PRIMARY' | 'SECONDARY',
        autoMarkedWorkoutDone: false,
        unlinkedAt: null as Date | null,
      },
      {
        id: 'link-gym-pri',
        activityId: 1002,
        planWorkoutId: 'wo-strength-1',
        role: 'PRIMARY' as 'PRIMARY' | 'SECONDARY',
        autoMarkedWorkoutDone: true,
        unlinkedAt: null as Date | null,
      },
    ];
    const planWorkoutUpdateMany = jest.fn(async () => ({ count: 0 }));
    const tx = {
      planWorkoutActivityLink: {
        findMany: jest.fn(
          async ({ where }: { where: Record<string, unknown> }) => {
            return linkRows.filter((row) => {
              if (where.unlinkedAt === null && row.unlinkedAt !== null) {
                return false;
              }
              if (
                typeof where.activityId === 'number' &&
                row.activityId !== where.activityId
              ) {
                return false;
              }
              const actIn = (where.activityId as { in?: number[] } | undefined)
                ?.in;
              if (Array.isArray(actIn) && !actIn.includes(row.activityId)) {
                return false;
              }
              const woIn = (
                where.planWorkoutId as { in?: string[] } | undefined
              )?.in;
              if (Array.isArray(woIn) && !woIn.includes(row.planWorkoutId)) {
                return false;
              }
              if (typeof where.role === 'string' && row.role !== where.role) {
                return false;
              }
              if (
                typeof where.autoMarkedWorkoutDone === 'boolean' &&
                row.autoMarkedWorkoutDone !== where.autoMarkedWorkoutDone
              ) {
                return false;
              }
              return true;
            });
          },
        ),
        update: jest.fn(
          async ({
            where,
            data,
          }: {
            where: { id: string };
            data: Partial<(typeof linkRows)[number]>;
          }) => {
            const target = linkRows.find((r) => r.id === where.id)!;
            Object.assign(target, data);
            return target;
          },
        ),
        updateMany: jest.fn(
          async ({
            where,
            data,
          }: {
            where: { activityId: { in: number[] }; unlinkedAt: null };
            data: { unlinkedAt: Date };
          }) => {
            let count = 0;
            for (const row of linkRows) {
              if (
                where.activityId.in.includes(row.activityId) &&
                row.unlinkedAt === null
              ) {
                row.unlinkedAt = data.unlinkedAt;
                count += 1;
              }
            }
            return { count };
          },
        ),
      },
      planWorkout: {
        updateMany: planWorkoutUpdateMany,
      },
    };

    const migrated = await migrateActivePlanLinksForActivityFusion(
      tx as never,
      {
        survivorActivityId: 1001,
        absorbedActivityId: 1002,
      },
    );
    expect(migrated).toEqual([]);
    expect(linkRows[0]).toMatchObject({
      id: 'link-watch-sec',
      role: 'PRIMARY',
      autoMarkedWorkoutDone: true,
    });

    const unlinkedCount = await unlinkActivePlanLinksForHiddenActivities(
      tx as never,
      [1002],
      new Date('2026-12-30T12:00:00.000Z'),
    );
    expect(unlinkedCount).toBe(1);
    expect(linkRows[1]!.unlinkedAt).not.toBeNull();
    // Because watch survivor was promoted to PRIMARY, DONE workout must NOT be reverted
    expect(planWorkoutUpdateMany).not.toHaveBeenCalled();
  });
});
