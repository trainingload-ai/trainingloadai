import { describe, expect, it, jest } from '@jest/globals';
import {
  IntervalsIcuPlanSyncService,
  resolveInboundSyncWindow,
} from '../intervals-icu-plan-sync.service';
import { IntervalsIcuApiError } from '@/integrations/intervals-icu/intervals-icu.client';
import { externalIdForIntervalsWorkout } from '../intervals-icu-workout-builder.mapper';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

function createFixture(options?: {
  syncPlannedWorkouts?: boolean;
  exportPlannedWorkouts?: boolean;
  oauthClientId?: string;
}) {
  const locals = new Map<string, Row>();
  const remotes = new Map<string, Row>();
  const mappings = new Map<string, Row>();
  const connection: Row = {
    id: 'conn-1',
    userId: 'user-1',
    externalAthleteId: 'i42',
    status: 'ACTIVE',
    credentialCiphertext: 'cipher-secret',
    metadata: {
      planSync: {
        syncPlannedWorkouts: options?.syncPlannedWorkouts ?? false,
        exportPlannedWorkouts: options?.exportPlannedWorkouts ?? true,
      },
    },
  };

  let remoteSeq = 100;
  let mappingSeq = 0;
  let createdWorkoutSeq = 0;

  const makeLocal = (id: string, extra: Row = {}): Row => ({
    id,
    userId: 'user-1',
    revision: 1,
    name: 'Easy Metric Run',
    notes: 'Relaxed aerobic run',
    text: null,
    sportType: 'RUN',
    sportDefinitionCode: 'ROAD_RUNNING',
    scheduledDate: new Date('2026-12-16T00:00:00Z'),
    sessionIndex: 1,
    status: 'PLANNED',
    structureKind: 'ENDURANCE',
    planId: 'plan-primary',
    plan: { id: 'plan-primary', status: 'ACTIVE', title: 'Primary Plan' },
    links: [],
    steps: [
      {
        type: 'work',
        steps: [
          {
            duration: 1800,
            stepKind: 'WORK',
            durationMeta: { kind: 'TIME', value: 1800, unit: 'SECONDS' },
            primaryTargetMeta: {
              kind: 'SPEED',
              value: 390,
              valueHigh: 420,
              unit: 'sec/km',
            },
          },
        ],
      },
    ],
    ...extra,
  });

  const planSync = {
    findExportWindowWorkouts: jest.fn(async () =>
      [...locals.values()].filter((w) => w.origin !== 'THIRD_PARTY'),
    ),
    findLocalWorkout: jest.fn(async (_u: string, id: string) => locals.get(id) ?? null),
    findMapping: jest.fn(async ({ where }: Row) =>
      [...mappings.values()].find(
        (m) =>
          (!where.planWorkoutId || m.planWorkoutId === where.planWorkoutId) &&
          (!where.externalEventId || m.externalEventId === where.externalEventId),
      ) ?? null,
    ),
    findMappingUnique: jest.fn(async ({ where }: Row) => mappings.get(where.id) ?? null),
    findMappings: jest.fn(async ({ where }: Row = {}) =>
      [...mappings.values()].filter((m) => {
        if (where?.origin && m.origin !== where.origin) return false;
        if (
          where?.externalEventId?.in &&
          !where.externalEventId.in.includes(m.externalEventId)
        ) {
          return false;
        }
        return true;
      }),
    ),
    createMapping: jest.fn(async ({ data }: Row) => {
      const m = { id: `map-${++mappingSeq}`, ...data };
      mappings.set(m.id, m);
      return m;
    }),
    updateMapping: jest.fn(async ({ where, data }: Row) => {
      const m = mappings.get(where.id)!;
      Object.assign(m, data);
      return m;
    }),
    createIndependentWorkout: jest.fn(
      async (args: Row, initializeMapping?: (stored: Row) => Row) => {
        const id = `w-imported-${++createdWorkoutSeq}`;
        const stored: Row = {
          id,
          userId: args.userId,
          planId: 'plan-primary',
          scheduledDate: args.scheduledDate,
          sportType: args.sportType,
          sportDefinitionCode: args.sportDefinitionCode ?? null,
          name: args.name ?? null,
          text: args.text ?? '',
          notes: args.notes ?? null,
          blocks: args.blocks ?? [],
          structureKind: args.structureKind ?? 'ENDURANCE',
          plannedDurationSeconds: args.plannedDurationSeconds ?? null,
          origin: args.origin ?? 'TRAININGLOADAI',
          sourceProvider: args.sourceProvider ?? null,
          status: 'PLANNED',
          revision: 1,
          updatedAt: new Date('2026-12-18T00:00:00Z'),
          links: [],
        };
        locals.set(id, stored);
        if (initializeMapping) {
          const mapInput = initializeMapping(stored);
          if (mapInput.id && mappings.has(mapInput.id)) {
            Object.assign(mappings.get(mapInput.id)!, mapInput);
          } else {
            const m = { id: `map-${++mappingSeq}`, ...mapInput };
            mappings.set(m.id, m);
          }
        }
        return stored;
      },
    ),
    updateImportedWorkout: jest.fn(
      async (args: Row, persistMapping?: (stored: Row) => Row) => {
        const current = locals.get(args.workoutId);
        if (!current) throw new Error('Imported workout not found');
        if (current.status !== 'PLANNED' || (current.links?.length ?? 0) > 0) {
          throw new Error('PLAN_IMPORT_HISTORY_PROTECTED');
        }
        Object.assign(current, {
          scheduledDate: args.scheduledDate,
          sportType: args.sportType,
          sportDefinitionCode: args.sportDefinitionCode ?? null,
          name: args.name ?? null,
          text: args.text ?? '',
          notes: args.notes ?? null,
          blocks: args.blocks ?? [],
          structureKind: args.structureKind ?? 'ENDURANCE',
          plannedDurationSeconds: args.plannedDurationSeconds ?? null,
          sourceProvider: args.sourceProvider ?? current.sourceProvider,
          revision: (current.revision ?? 1) + 1,
        });
        if (persistMapping) {
          const mapInput = persistMapping(current);
          const existing = [...mappings.values()].find(
            (m) => m.externalSourceKey === mapInput.externalSourceKey,
          );
          if (existing) Object.assign(existing, mapInput);
          else {
            const m = { id: `map-${++mappingSeq}`, ...mapInput };
            mappings.set(m.id, m);
          }
        }
        return current;
      },
    ),
    deleteSyncedWorkout: jest.fn(async (args: Row) => {
      const current = locals.get(args.workoutId);
      if (!current) return 'missing';
      if (args.expectedOrigin && current.origin !== args.expectedOrigin) {
        return 'protected';
      }
      if (
        current.status === 'DONE' ||
        current.status === 'SKIPPED' ||
        (current.links?.length ?? 0) > 0
      ) {
        return 'protected';
      }
      locals.delete(args.workoutId);
      return 'deleted';
    }),
    notifyWorkoutsCommitted: jest.fn(async () => undefined),
  };

  const client = {
    listEvents: jest.fn(async () => [...remotes.values()]),
    getEvent: jest.fn(async (_cred: unknown, id: string) => {
      if (!remotes.has(id)) throw new IntervalsIcuApiError(404, 'Not Found');
      return remotes.get(id)!;
    }),
    createEventsBulk: jest.fn(async (_cred: unknown, payloads: Row[]) =>
      payloads.map((payload) => {
        const existing = [...remotes.values()].find(
          (r) => r.external_id && r.external_id === payload.external_id,
        );
        const id = existing ? String(existing.id) : String(++remoteSeq);
        const saved = { id, athlete_id: 'i42', ...payload };
        remotes.set(id, saved);
        return saved;
      }),
    ),
    updateEvent: jest.fn(async (_cred: unknown, id: string, payload: Row) => {
      if (!remotes.has(id)) throw new IntervalsIcuApiError(404, 'Not Found');
      const saved = { ...remotes.get(id)!, ...payload, id };
      remotes.set(id, saved);
      return saved;
    }),
    deleteEvent: jest.fn(async (_cred: unknown, id: string) => {
      remotes.delete(id);
    }),
  };

  const connectionModel = {
    findFirst: jest.fn(async () => connection),
    findUnique: jest.fn(async () => connection),
    update: jest.fn(async ({ data }: Row) => {
      Object.assign(connection, data);
      return connection;
    }),
  };

  const prisma = {
    $executeRawUnsafe: jest.fn(async () => 1),
  };

  const workoutService = {
    buildPlanBlocksFromWorkoutSteps: jest.fn((steps: unknown[]) => steps),
  };

  const configService = options?.oauthClientId
    ? {
        get: (key: string) =>
          key === 'intervalsIcu.oauth.clientID' ||
          key === 'INTERVALS_ICU_OAUTH_CLIENT_ID'
            ? options.oauthClientId
            : undefined,
      }
    : undefined;

  const service = new IntervalsIcuPlanSyncService(
    prisma as never,
    client as never,
    { resolveConnectionCredential: () => 'resolved-key' } as never,
    workoutService as never,
    {} as never,
    planSync as never,
    { model: () => connectionModel } as never,
    {
      run: (_id: string, work: () => Promise<unknown>) => work(),
      assertHeld: () => undefined,
    } as never,
    undefined,
    undefined,
    undefined,
    undefined,
    configService as never,
  );

  return {
    locals,
    remotes,
    mappings,
    connection,
    planSync,
    client,
    connectionModel,
    prisma,
    makeLocal,
    service,
  };
}

describe('IntervalsIcuPlanSyncService (upload-only dual-track)', () => {
  it('skips calendar webhook imports when syncPlannedWorkouts is disabled', async () => {
    const f = createFixture({
      syncPlannedWorkouts: false,
      exportPlannedWorkouts: true,
    });
    expect(f.service.getPlanSyncFlags(f.connection)).toEqual({
      syncPlannedWorkouts: false,
      exportPlannedWorkouts: true,
    });

    const webhookResult = await f.service.handleCalendarWebhookEvent({
      userId: 'user-1',
      connection: f.connection as never,
      calendarEvents: [{ id: 999, name: 'Remote Workout' }],
      deletedEvents: [888],
    });
    expect(webhookResult).toEqual({
      skipped: true,
      imported: 0,
      deleted: 0,
      failed: 0,
      workoutDocPending: 0,
    });
    expect(f.client.listEvents).not.toHaveBeenCalled();
  });

  it('pushes same-day multi-workouts with unique external_ids, NO-OPs with 0 HTTP when unchanged, and withdraws only deleted sibling', async () => {
    const f = createFixture();
    f.locals.set(
      'w-run',
      f.makeLocal('w-run', {
        name: 'Morning Run',
        sessionIndex: 1,
        scheduledDate: new Date('2026-12-16T00:00:00Z'),
      }),
    );
    f.locals.set(
      'w-str',
      f.makeLocal('w-str', {
        name: 'Evening Strength',
        sportType: 'STRENGTH',
        structureKind: 'STRENGTH',
        sessionIndex: 2,
        scheduledDate: new Date('2026-12-16T00:00:00Z'),
        strengthExercises: [
          {
            name: 'Back Squat',
            setGroups: [
              {
                setType: 'WORK',
                setCount: 4,
                prescriptionKind: 'REPS',
                repsMin: 8,
                repsMax: 10,
                loadKind: 'ABSOLUTE',
                loadValue: 80,
                loadUnit: 'KG',
                restSeconds: 90,
              },
            ],
          },
        ],
      }),
    );

    const first = await f.service.syncConnectionWeek({
      userId: 'user-1',
      connection: f.connection as never,
      weekStart: '2026-12-16',
      trigger: 'manual',
    });
    expect(first.import).toBeNull();
    expect(first.export).toMatchObject({ created: 2, unchanged: 0, deleted: 0 });
    expect(f.remotes.size).toBe(2);

    const remoteValues = [...f.remotes.values()];
    expect(remoteValues.map((r) => r.external_id).sort()).toEqual([
      externalIdForIntervalsWorkout('w-run'),
      externalIdForIntervalsWorkout('w-str'),
    ]);
    expect(remoteValues.find((r) => r.external_id === externalIdForIntervalsWorkout('w-str'))?.type).toBe(
      'WeightTraining',
    );

    // Second run with no changes -> STRICT NO-OP (0 write calls, 0 listEvents!)
    f.client.listEvents.mockClear();
    f.client.createEventsBulk.mockClear();
    f.client.updateEvent.mockClear();
    f.client.deleteEvent.mockClear();

    const second = await f.service.syncConnectionWeek({
      userId: 'user-1',
      connection: f.connection as never,
      weekStart: '2026-12-16',
      trigger: 'scheduled',
    });
    expect(second.export).toMatchObject({ unchanged: 2, created: 0, updated: 0, deleted: 0 });
    expect(f.client.listEvents).not.toHaveBeenCalled();
    expect(f.client.createEventsBulk).not.toHaveBeenCalled();
    expect(f.client.updateEvent).not.toHaveBeenCalled();
    expect(f.client.deleteEvent).not.toHaveBeenCalled();

    // Delete only the run workout with explicit local deletion intent (as plan-write.support does);
    // strength workout on the same day stays untouched!
    f.locals.delete('w-run');
    for (const m of f.mappings.values()) {
      if (m.planWorkoutId === 'w-run') {
        m.planWorkoutId = null;
        m.localDeletedAt = new Date('2026-12-16T08:00:00Z');
        m.syncState = 'LOCAL_DELETED';
      }
    }
    const third = await f.service.syncConnectionWeek({
      userId: 'user-1',
      connection: f.connection as never,
      weekStart: '2026-12-16',
      trigger: 'near_term',
    });
    expect(third.export).toMatchObject({ deleted: 1, unchanged: 1 });
    expect(f.remotes.size).toBe(1);
    expect([...f.remotes.values()][0].external_id).toBe(
      externalIdForIntervalsWorkout('w-str'),
    );
  });

  it('excludes MOVED/CANCELLED/SKIPPED workouts and withdraws previously synced MOVED-out-of-window events while protecting DONE history', async () => {
    const f = createFixture();
    f.locals.set(
      'w-moved',
      f.makeLocal('w-moved', {
        scheduledDate: new Date('2026-12-17T00:00:00Z'),
      }),
    );
    f.locals.set(
      'w-done',
      f.makeLocal('w-done', {
        scheduledDate: new Date('2026-12-18T00:00:00Z'),
      }),
    );
    await f.service.syncConnectionWeek({
      userId: 'user-1',
      connection: f.connection as never,
      weekStart: '2026-12-16',
      trigger: 'manual',
    });
    expect(f.remotes.size).toBe(2);

    // Mark w-moved as MOVED and w-done as DONE
    f.locals.get('w-moved')!.status = 'MOVED';
    f.locals.get('w-done')!.status = 'DONE';

    const res = await f.service.syncConnectionWeek({
      userId: 'user-1',
      connection: f.connection as never,
      weekStart: '2026-12-16',
      trigger: 'near_term',
    });
    expect(res.export).toMatchObject({ discovered: 0, deleted: 1 });
    expect(f.remotes.size).toBe(1);
    expect([...f.remotes.values()][0].external_id).toBe(
      externalIdForIntervalsWorkout('w-done'),
    );
  });

  it('auto-reconciles UNKNOWN delivery via external_id lookup without creating duplicates', async () => {
    const f = createFixture();
    const w = f.makeLocal('w-unknown', {
      scheduledDate: new Date('2026-12-16T00:00:00Z'),
    });
    f.locals.set('w-unknown', w);

    // Simulate a timed-out first attempt where Intervals.icu actually saved the event
    f.client.createEventsBulk.mockImplementationOnce(async (_cred, payloads: Row[]) => {
      const saved = { id: '777', athlete_id: 'i42', ...payloads[0] };
      f.remotes.set('777', saved);
      throw new Error('AbortError: timeout');
    });

    const first = await f.service.syncConnectionWeek({
      userId: 'user-1',
      connection: f.connection as never,
      weekStart: '2026-12-16',
      trigger: 'manual',
    });
    expect(first.export).toMatchObject({ failed: 1, created: 0 });
    const failedMapping = [...f.mappings.values()][0];
    expect(failedMapping.lastErrorCode).toBe('INTERVALS_RESULT_UNKNOWN');
    expect(failedMapping.metadata.deliveryState).toBe('UNKNOWN');

    // Second run must NOT skip UNKNOWN: it looks up by external_id, adopts id=777, and heals with 0 writes!
    f.client.createEventsBulk.mockClear();
    f.client.updateEvent.mockClear();
    const second = await f.service.syncConnectionWeek({
      userId: 'user-1',
      connection: f.connection as never,
      weekStart: '2026-12-16',
      trigger: 'scheduled',
    });
    expect(second.export).toMatchObject({ reconciled: 1, created: 0, updated: 0, failed: 0 });
    expect(f.client.createEventsBulk).not.toHaveBeenCalled();
    expect(f.client.updateEvent).not.toHaveBeenCalled();
    expect(f.remotes.size).toBe(1);
    expect([...f.mappings.values()][0]).toMatchObject({
      externalEventId: '777',
      syncState: 'SYNCED',
      lastErrorCode: null,
    });
  });

  it('marks connection INVALID and records blocked_reason on 401/403 without leaking secrets', async () => {
    const f = createFixture();
    f.locals.set('w-auth', f.makeLocal('w-auth'));
    f.client.createEventsBulk.mockRejectedValueOnce(
      new IntervalsIcuApiError(401, 'Unauthorized Basic c2VjcmV0'),
    );

    await expect(
      f.service.syncConnectionWeek({
        userId: 'user-1',
        connection: f.connection as never,
        weekStart: '2026-12-16',
        trigger: 'scheduled',
      }),
    ).rejects.toThrow(IntervalsIcuApiError);

    expect(f.connection.status).toBe('INVALID');
    expect(String(f.connection.lastError)).not.toContain('c2VjcmV0');
    expect(f.prisma.$executeRawUnsafe).toHaveBeenCalledWith(
      expect.stringContaining('t_external_plan_sync_state'),
      'conn-1',
      'user-1',
      'AUTH_REVOKED',
      'HTTP_401',
      expect.not.stringContaining('c2VjcmV0'),
    );
  });

  it('treats athlete alias "0" on connection as matching concrete remote athlete_id without mismatch error', async () => {
    const f = createFixture();
    f.connection.externalAthleteId = '0';
    f.locals.set('w-alias', f.makeLocal('w-alias'));

    const first = await f.service.syncConnectionWeek({
      userId: 'user-1',
      connection: f.connection as never,
      weekStart: '2026-12-16',
      trigger: 'manual',
    });
    expect(first.export).toMatchObject({ created: 1, failed: 0 });

    const second = await f.service.syncConnectionWeek({
      userId: 'user-1',
      connection: f.connection as never,
      weekStart: '2026-12-16',
      trigger: 'scheduled',
    });
    expect(second.export).toMatchObject({ unchanged: 1, failed: 0 });
  });

  it('XS01: never issues remote DELETE for dangling mappings (planWorkoutId=null, localDeletedAt=null) on past or in-window dates', async () => {
    const f = createFixture();
    f.remotes.set('300', {
      id: '300',
      athlete_id: 'i42',
      start_date_local: '2026-12-06T00:00:00',
      name: 'Past Done Run',
    });
    f.remotes.set('301', {
      id: '301',
      athlete_id: 'i42',
      start_date_local: '2026-12-17T00:00:00',
      name: 'In-Window Dangling Run',
    });
    f.mappings.set('map-past-orphan', {
      id: 'map-past-orphan',
      userId: 'user-1',
      provider: 'intervals_icu',
      connectionId: 'conn-1',
      externalAthleteId: 'i42',
      planWorkoutId: null,
      localDeletedAt: null,
      remoteDeletedAt: null,
      origin: 'LOCAL',
      syncState: 'SYNCED',
      externalEventId: '300',
      scheduledDate: new Date('2026-12-06T00:00:00Z'),
      metadata: { scheduledDate: '2026-12-06' },
    });
    f.mappings.set('map-window-orphan', {
      id: 'map-window-orphan',
      userId: 'user-1',
      provider: 'intervals_icu',
      connectionId: 'conn-1',
      externalAthleteId: 'i42',
      planWorkoutId: null,
      localDeletedAt: null,
      remoteDeletedAt: null,
      origin: 'LOCAL',
      syncState: 'SYNCED',
      externalEventId: '301',
      scheduledDate: new Date('2026-12-17T00:00:00Z'),
      metadata: { scheduledDate: '2026-12-17' },
    });

    const res = await f.service.syncConnectionWeek({
      userId: 'user-1',
      connection: f.connection as never,
      weekStart: '2026-12-16',
      trigger: 'scheduled',
    });

    expect(f.client.deleteEvent).not.toHaveBeenCalled();
    expect(res.export).toMatchObject({ deleted: 0, failed: 0 });
    expect(f.remotes.has('300')).toBe(true);
    expect(f.remotes.has('301')).toBe(true);
    expect(f.mappings.get('map-past-orphan')?.lastErrorCode).toBe(
      'ORPHANED_MAPPING_RECONCILE_REQUIRED',
    );
    expect(f.mappings.get('map-window-orphan')?.lastErrorCode).toBe(
      'ORPHANED_MAPPING_RECONCILE_REQUIRED',
    );
  });

  it('XS07: does not mark UNKNOWN strength update as SYNCED when remote moving_time still holds stale duration', async () => {
    const f = createFixture();
    f.locals.set(
      'w-str-dur',
      f.makeLocal('w-str-dur', {
        name: 'Strength Session',
        sportType: 'STRENGTH',
        structureKind: 'STRENGTH',
        plannedDurationSeconds: 1200,
        scheduledDate: new Date('2026-12-17T00:00:00Z'),
        strengthExercises: [
          {
            name: 'Squat',
            setGroups: [
              {
                setType: 'WORK',
                setCount: 3,
                prescriptionKind: 'REPS',
                repsMin: 5,
                repsMax: 5,
                loadKind: 'ABSOLUTE',
                loadValue: 100,
                loadUnit: 'KG',
              },
            ],
          },
        ],
      }),
    );

    await f.service.syncConnectionWeek({
      userId: 'user-1',
      connection: f.connection as never,
      weekStart: '2026-12-16',
      trigger: 'manual',
    });
    const remoteId = [...f.remotes.keys()][0];
    expect(f.remotes.get(remoteId)?.moving_time).toBe(1200);

    // Update duration from 1200s -> 2400s and simulate lost update request (timeout before reaching remote)
    f.locals.get('w-str-dur')!.plannedDurationSeconds = 2400;
    f.client.updateEvent.mockRejectedValueOnce(new Error('ETIMEDOUT'));
    const failedRun = await f.service.syncConnectionWeek({
      userId: 'user-1',
      connection: f.connection as never,
      weekStart: '2026-12-16',
      trigger: 'near_term',
    });
    expect(failedRun.export).toMatchObject({ failed: 1 });
    expect(f.remotes.get(remoteId)?.moving_time).toBe(1200);

    // Next scan must detect moving_time mismatch (1200 !== 2400) and replay updateEvent instead of healing stale remote!
    f.client.updateEvent.mockClear();
    const healedRun = await f.service.syncConnectionWeek({
      userId: 'user-1',
      connection: f.connection as never,
      weekStart: '2026-12-16',
      trigger: 'scheduled',
    });
    expect(f.client.updateEvent).toHaveBeenCalledTimes(1);
    expect(f.remotes.get(remoteId)?.moving_time).toBe(2400);
    expect(healedRun.export).toMatchObject({ reconciled: 1, failed: 0 });
  });

  it('XS08: reconciles and deletes remote orphan when initial create receipt was lost and workout is deleted locally', async () => {
    const f = createFixture();
    f.locals.set(
      'w-lost-create',
      f.makeLocal('w-lost-create', {
        scheduledDate: new Date('2026-12-17T00:00:00Z'),
      }),
    );

    // Remote actually creates event id=888, but response times out before receipt is saved
    f.client.createEventsBulk.mockImplementationOnce(
      async (_cred, payloads: Row[]) => {
        f.remotes.set('888', { id: '888', athlete_id: 'i42', ...payloads[0] });
        throw new Error('AbortError: timeout');
      },
    );

    const first = await f.service.syncConnectionWeek({
      userId: 'user-1',
      connection: f.connection as never,
      weekStart: '2026-12-16',
      trigger: 'manual',
    });
    expect(first.export).toMatchObject({ failed: 1, created: 0 });
    expect(f.remotes.has('888')).toBe(true);

    // User deletes local workout before next scan -> pending mapping gets localDeletedAt and planWorkoutId=null
    f.locals.delete('w-lost-create');
    for (const m of f.mappings.values()) {
      m.planWorkoutId = null;
      m.localDeletedAt = new Date('2026-12-17T08:00:00Z');
      m.syncState = 'LOCAL_DELETED';
    }

    const second = await f.service.syncConnectionWeek({
      userId: 'user-1',
      connection: f.connection as never,
      weekStart: '2026-12-16',
      trigger: 'near_term',
    });
    expect(second.export).toMatchObject({ deleted: 1, failed: 0 });
    expect(f.client.deleteEvent).toHaveBeenCalledWith(expect.anything(), '888');
    expect(f.remotes.size).toBe(0);
  });

  it('XS09: counts withdrawal HTTP 503 failure in failed counter and returns PARTIAL_FAILURE', async () => {
    const f = createFixture();
    f.locals.set(
      'w-del-503',
      f.makeLocal('w-del-503', {
        scheduledDate: new Date('2026-12-17T00:00:00Z'),
      }),
    );
    await f.service.syncConnectionWeek({
      userId: 'user-1',
      connection: f.connection as never,
      weekStart: '2026-12-16',
      trigger: 'manual',
    });

    f.locals.delete('w-del-503');
    for (const m of f.mappings.values()) {
      m.planWorkoutId = null;
      m.localDeletedAt = new Date('2026-12-17T09:00:00Z');
      m.syncState = 'LOCAL_DELETED';
    }
    f.client.deleteEvent.mockRejectedValueOnce(
      new IntervalsIcuApiError(503, 'Service Unavailable'),
    );

    const res = await f.service.syncConnectionWeek({
      userId: 'user-1',
      connection: f.connection as never,
      weekStart: '2026-12-16',
      trigger: 'near_term',
    });
    expect(res).toHaveProperty('outcome', 'PARTIAL_FAILURE');
    expect(res.export).toMatchObject({ deleted: 0, failed: 1 });
  });

  it('XS11: isolates old athlete mapping after account rebind without touching old remote event and delivers to new athlete', async () => {
    const f = createFixture();
    f.locals.set(
      'w-rebind',
      f.makeLocal('w-rebind', {
        scheduledDate: new Date('2026-12-17T00:00:00Z'),
      }),
    );

    await f.service.syncConnectionWeek({
      userId: 'user-1',
      connection: f.connection as never,
      weekStart: '2026-12-16',
      trigger: 'manual',
    });
    const oldRemoteId = [...f.remotes.keys()][0];
    expect(f.remotes.get(oldRemoteId)?.athlete_id).toBe('i42');

    // Rebind same connection slot to a new Intervals.icu athlete i99
    f.connection.externalAthleteId = 'i99';
    f.client.createEventsBulk.mockClear();
    f.client.updateEvent.mockClear();
    f.client.deleteEvent.mockClear();
    f.client.listEvents.mockResolvedValueOnce([]);
    f.client.createEventsBulk.mockImplementationOnce(
      async (_cred, payloads: Row[]) => {
        const created = { id: 'new-99', athlete_id: 'i99', ...payloads[0] };
        f.remotes.set('new-99', created);
        return [created];
      },
    );

    const res = await f.service.syncConnectionWeek({
      userId: 'user-1',
      connection: f.connection as never,
      weekStart: '2026-12-16',
      trigger: 'manual',
    });

    expect(res.export).toMatchObject({ created: 1, failed: 0 });
    expect(f.client.updateEvent).not.toHaveBeenCalled();
    expect(f.client.deleteEvent).not.toHaveBeenCalled();
    const activeMappings = [...f.mappings.values()].filter(
      (m) => m.planWorkoutId === 'w-rebind',
    );
    expect(activeMappings).toHaveLength(1);
    expect(activeMappings[0].externalAthleteId).toBe('i99');
    expect(activeMappings[0].externalEventId).toBe('new-99');
  });

  it('withdrawSingleWorkout removes only the target event, handles 404 idempotently, preserves local workout, and rejects remote-owned coach events', async () => {
    const f = createFixture();
    f.locals.set('w-single', f.makeLocal('w-single'));
    f.mappings.set('map-local', {
      id: 'map-local',
      userId: 'user-1',
      provider: 'intervals_icu',
      connectionId: 'conn-1',
      externalAthleteId: 'i42',
      planWorkoutId: 'w-single',
      externalEventId: 'evt-42',
      origin: 'LOCAL',
      syncState: 'SYNCED',
      remoteDeletedAt: null,
    });
    f.remotes.set('evt-42', { id: 'evt-42', external_id: externalIdForIntervalsWorkout('w-single') });

    const res = await f.service.withdrawSingleWorkout({
      userId: 'user-1',
      workoutId: 'w-single',
      connectionId: 'conn-1',
    });
    expect(res).toEqual({
      deleted: true,
      alreadyAbsent: false,
      remoteMissing: false,
      externalEventId: 'evt-42',
    });
    expect(f.client.deleteEvent).toHaveBeenCalledTimes(1);
    expect(f.client.listEvents).not.toHaveBeenCalled();
    expect(f.locals.has('w-single')).toBe(true);
    expect(f.mappings.get('map-local')?.syncState).toBe('REMOTE_DELETED');

    // Remote 404 converges idempotently to withdrawn
    f.mappings.set('map-404', {
      id: 'map-404',
      userId: 'user-1',
      provider: 'intervals_icu',
      connectionId: 'conn-1',
      externalAthleteId: 'i42',
      planWorkoutId: 'w-404',
      externalEventId: 'evt-missing',
      origin: 'LOCAL',
      syncState: 'SYNCED',
      remoteDeletedAt: null,
    });
    f.client.deleteEvent.mockRejectedValueOnce(new IntervalsIcuApiError(404, 'Not Found'));
    const res404 = await f.service.withdrawSingleWorkout({
      userId: 'user-1',
      workoutId: 'w-404',
      connectionId: 'conn-1',
    });
    expect(res404).toEqual({
      deleted: true,
      alreadyAbsent: false,
      remoteMissing: true,
      externalEventId: 'evt-missing',
    });

    // Remote-owned coach workout must be blocked
    f.mappings.set('map-remote', {
      id: 'map-remote',
      userId: 'user-1',
      provider: 'intervals_icu',
      connectionId: 'conn-1',
      externalAthleteId: 'i42',
      planWorkoutId: 'w-coach',
      externalEventId: 'evt-coach',
      origin: 'REMOTE',
      syncState: 'SYNCED',
      remoteDeletedAt: null,
    });
    await expect(
      f.service.withdrawSingleWorkout({
        userId: 'user-1',
        workoutId: 'w-coach',
        connectionId: 'conn-1',
      }),
    ).rejects.toThrow('DELIVERY_POLICY_BLOCKED:REMOTE_OWNED');
  });

  it('reconcileSingleWorkoutStatus distinguishes found, absent, and unknown on probe failure', async () => {
    const f = createFixture();
    f.locals.set('w-probe', f.makeLocal('w-probe'));
    f.remotes.set('evt-77', {
      id: 'evt-77',
      external_id: externalIdForIntervalsWorkout('w-probe'),
    });

    const found = await f.service.reconcileSingleWorkoutStatus({
      userId: 'user-1',
      workoutId: 'w-probe',
      connectionId: 'conn-1',
    });
    expect(found).toEqual({ outcome: 'found', externalEventId: 'evt-77' });

    f.remotes.clear();
    const absent = await f.service.reconcileSingleWorkoutStatus({
      userId: 'user-1',
      workoutId: 'w-probe',
      connectionId: 'conn-1',
    });
    expect(absent).toEqual({ outcome: 'absent', externalEventId: null });

    f.client.listEvents.mockRejectedValueOnce(new Error('ETIMEDOUT'));
    const unknown = await f.service.reconcileSingleWorkoutStatus({
      userId: 'user-1',
      workoutId: 'w-probe',
      connectionId: 'conn-1',
    });
    expect(unknown).toEqual({ outcome: 'unknown', externalEventId: null });
  });
});

describe('IntervalsIcuPlanSyncService (inbound read-only [-7d, +7d])', () => {
  it('computes strict [-7d, +7d] inbound sync window', () => {
    expect(resolveInboundSyncWindow('UTC', '2026-12-18')).toEqual({
      oldest: '2026-12-11',
      newest: '2026-12-25',
    });
  });

  it('enforces four-layer anti-loop filtering and imports external workouts as THIRD_PARTY with sourceProvider=intervals_icu', async () => {
    const f = createFixture({
      syncPlannedWorkouts: true,
      exportPlannedWorkouts: true,
      oauthClientId: '999888',
    });
    // Layer 3 existing LOCAL mapping
    f.mappings.set('map-local-1', {
      id: 'map-local-1',
      userId: 'user-1',
      provider: 'intervals_icu',
      connectionId: 'conn-1',
      externalAthleteId: 'i42',
      planWorkoutId: 'w-local',
      externalEventId: '3003',
      externalUid: 'uid-local-3003',
      origin: 'LOCAL',
      syncState: 'SYNCED',
    });

    f.remotes.set('3001', {
      id: 3001,
      category: 'WORKOUT',
      start_date_local: '2026-12-19T07:00:00',
      external_id: externalIdForIntervalsWorkout('w-ours'),
      type: 'Run',
      name: 'Our Prefix Echo',
    });
    f.remotes.set('3002', {
      id: 3002,
      category: 'WORKOUT',
      start_date_local: '2026-12-19T08:00:00',
      oauth_client_id: '999888',
      type: 'Run',
      name: 'Our OAuth Client Echo',
    });
    f.remotes.set('3003', {
      id: 3003,
      uid: 'uid-local-3003',
      category: 'WORKOUT',
      start_date_local: '2026-12-19T09:00:00',
      type: 'Run',
      name: 'Our Local Mapping Echo',
    });
    f.remotes.set('3004', {
      id: 3004,
      category: 'WORKOUT',
      start_date_local: '2026-12-20T07:00:00',
      type: 'Ride',
      name: 'Coach Sweetspot',
      description: '2x20m @ 90% FTP',
      moving_time: 3600,
      workout_doc: {
        steps: [
          { text: 'Warmup', duration: 600, power: { start: 55, end: 65, units: '%ftp' } },
          { text: 'Main', duration: 2400, power: { value: 90, units: '%ftp' } },
          { text: 'Cooldown', duration: 600, power: { value: 55, units: '%ftp' } },
        ],
      },
    });
    f.remotes.set('3005', {
      id: 3005,
      category: 'WORKOUT',
      start_date_local: '2026-12-21T07:00:00',
      type: 'WeightTraining',
      name: 'Gym Strength',
      description: 'Deadlifts + Core',
      moving_time: 2700,
    });
    f.remotes.set('3006', {
      id: 3006,
      category: 'WORKOUT',
      start_date_local: '2027-01-15T07:00:00', // Outside +7d window!
      type: 'Run',
      name: 'Far Future Ignored',
    });

    const result = await f.service.syncInboundWindow({
      userId: 'user-1',
      connection: f.connection as never,
      timezone: 'UTC',
      anchorDate: '2026-12-18',
      trigger: 'manual',
    });

    expect(result.enabled).toBe(true);
    expect(result.window).toEqual({ oldest: '2026-12-11', newest: '2026-12-25' });
    expect(result.import).toMatchObject({
      discovered: 2,
      created: 2,
      skippedOwned: 3,
      failed: 0,
    });
    expect(f.client.listEvents).toHaveBeenCalledWith(expect.anything(), {
      oldest: '2026-12-11',
      newest: '2026-12-25',
      category: 'WORKOUT',
      resolve: false,
    });

    const imported = [...f.locals.values()];
    expect(imported).toHaveLength(2);
    for (const w of imported) {
      expect(w.origin).toBe('THIRD_PARTY');
      expect(w.sourceProvider).toBe('intervals_icu');
    }
    expect(imported.find((w) => w.name === 'Coach Sweetspot')?.structureKind).toBe('ENDURANCE');
    expect(imported.find((w) => w.name === 'Gym Strength')?.structureKind).toBe('FREEFORM');
    expect(f.planSync.notifyWorkoutsCommitted).toHaveBeenCalledWith(
      'user-1',
      expect.any(Array),
      'third_party_plan_import',
    );
  });

  it('implements A1 tombstone: skips unchanged locally deleted workouts and resurrects when source edits content', async () => {
    const f = createFixture({
      syncPlannedWorkouts: true,
      exportPlannedWorkouts: false,
    });
    f.remotes.set('4001', {
      id: 4001,
      category: 'WORKOUT',
      start_date_local: '2026-12-20T07:00:00',
      type: 'Run',
      name: 'Threshold Run',
      description: '30m @ Z4',
      moving_time: 1800,
    });

    // Initial import
    const first = await f.service.syncInboundWindow({
      userId: 'user-1',
      connection: f.connection as never,
      timezone: 'UTC',
      anchorDate: '2026-12-18',
      trigger: 'initial',
    });
    expect(first.import).toMatchObject({ created: 1 });
    const importedId = [...f.locals.keys()][0];
    const remoteMap = [...f.mappings.values()].find((m) => m.externalEventId === '4001')!;

    // User deletes THIRD_PARTY workout in-app -> markExternalMappings('LOCAL_DELETED') + onDelete: SetNull
    f.locals.delete(importedId);
    remoteMap.planWorkoutId = null;
    remoteMap.syncState = 'LOCAL_DELETED';
    remoteMap.localDeletedAt = new Date('2026-12-18T10:00:00Z');

    // Next sync with identical remote content -> MUST skip (no resurrection)
    const second = await f.service.syncInboundWindow({
      userId: 'user-1',
      connection: f.connection as never,
      timezone: 'UTC',
      anchorDate: '2026-12-18',
      trigger: 'scheduled',
    });
    expect(second.import).toMatchObject({ created: 0, skippedDeleted: 1 });
    expect(f.locals.size).toBe(0);

    // Source platform modifies the workout title/description -> MUST resurrect and clear localDeletedAt
    f.remotes.set('4001', {
      ...f.remotes.get('4001')!,
      name: 'Threshold Run (Updated)',
      description: '40m @ Z4',
      moving_time: 2400,
    });
    const third = await f.service.syncInboundWindow({
      userId: 'user-1',
      connection: f.connection as never,
      timezone: 'UTC',
      anchorDate: '2026-12-18',
      trigger: 'manual',
    });
    expect(third.import).toMatchObject({ created: 1, skippedDeleted: 0 });
    expect(f.locals.size).toBe(1);
    expect([...f.locals.values()][0].name).toBe('Threshold Run (Updated)');
    expect(remoteMap.syncState).toBe('SYNCED');
    expect(remoteMap.localDeletedAt).toBeNull();
  });

  it('protects DONE/SKIPPED/activity-linked workouts from overwrite and remote deletion, while cleaning up uncompleted deleted workouts', async () => {
    const f = createFixture({
      syncPlannedWorkouts: true,
      exportPlannedWorkouts: false,
    });
    f.remotes.set('5001', {
      id: 5001,
      category: 'WORKOUT',
      start_date_local: '2026-12-17T07:00:00',
      type: 'Run',
      name: 'Completed Run',
      moving_time: 1800,
    });
    f.remotes.set('5002', {
      id: 5002,
      category: 'WORKOUT',
      start_date_local: '2026-12-20T07:00:00',
      type: 'Run',
      name: 'Upcoming Run',
      moving_time: 1800,
    });

    await f.service.syncInboundWindow({
      userId: 'user-1',
      connection: f.connection as never,
      timezone: 'UTC',
      anchorDate: '2026-12-18',
      trigger: 'initial',
    });
    const doneWorkout = [...f.locals.values()].find((w) => w.name === 'Completed Run')!;
    doneWorkout.status = 'DONE';
    const upcomingWorkout = [...f.locals.values()].find((w) => w.name === 'Upcoming Run')!;

    // Both vanish on Intervals.icu
    f.remotes.clear();
    const afterDelete = await f.service.syncInboundWindow({
      userId: 'user-1',
      connection: f.connection as never,
      timezone: 'UTC',
      anchorDate: '2026-12-18',
      trigger: 'manual',
    });

    expect(afterDelete.import).toMatchObject({ deleted: 1, protected: 1 });
    expect(f.locals.has(doneWorkout.id)).toBe(true);
    expect(f.locals.has(upcomingWorkout.id)).toBe(false);
  });

  it('handles CALENDAR_UPDATED webhook: processes deleted_events, skips our echoes, and pulls clamped [-7d, +7d] events', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-18T12:00:00Z'));
    try {
      const f = createFixture({
        syncPlannedWorkouts: true,
        exportPlannedWorkouts: true,
        oauthClientId: '999888',
      });
      // Seed an existing REMOTE workout to be deleted by webhook
      const toDelete = f.makeLocal('w-remote-del', {
        origin: 'THIRD_PARTY',
        sourceProvider: 'intervals_icu',
        scheduledDate: new Date('2026-12-19T00:00:00Z'),
      });
      f.locals.set(toDelete.id, toDelete);
      f.mappings.set('map-del', {
        id: 'map-del',
        userId: 'user-1',
        provider: 'intervals_icu',
        connectionId: 'conn-1',
        externalAthleteId: 'i42',
        planWorkoutId: toDelete.id,
        externalEventId: '6001',
        externalSourceKey: 'intervals-event:6001',
        origin: 'REMOTE',
        syncState: 'SYNCED',
      });

      // Remote calendar now has full workout_doc for event 6002
      f.remotes.set('6002', {
        id: 6002,
        category: 'WORKOUT',
        start_date_local: '2026-12-20T07:00:00',
        type: 'Run',
        name: 'Webhook Tempo',
        moving_time: 2400,
      });

      const res = await f.service.handleCalendarWebhookEvent({
        userId: 'user-1',
        connection: f.connection as never,
        calendarEvents: [
          {
            id: 6002,
            category: 'WORKOUT',
            start_date_local: '2026-12-20T07:00:00',
          },
          {
            id: 6003,
            category: 'WORKOUT',
            external_id: externalIdForIntervalsWorkout('w-ours'),
            start_date_local: '2026-12-21T07:00:00',
          },
          {
            id: 6004,
            category: 'WORKOUT',
            start_date_local: '2027-02-01T07:00:00', // Outside [-7d, +7d]
          },
        ],
        deletedEvents: [{ id: 6001 }],
      });

      expect(res).toEqual({
        skipped: false,
        imported: 1,
        deleted: 1,
        failed: 0,
        workoutDocPending: 0,
      });
      expect(f.locals.has(toDelete.id)).toBe(false);
      expect(f.client.listEvents).toHaveBeenCalledWith(expect.anything(), {
        oldest: '2026-12-20',
        newest: '2026-12-20',
        category: 'WORKOUT',
        resolve: false,
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('degrades gracefully on HTTP 403 without invalidating the connection', async () => {
    const f = createFixture({
      syncPlannedWorkouts: true,
      exportPlannedWorkouts: false,
    });
    f.client.listEvents.mockRejectedValueOnce(
      new IntervalsIcuApiError(403, 'Forbidden'),
    );

    const res = await f.service.syncInboundWindow({
      userId: 'user-1',
      connection: f.connection as never,
      timezone: 'UTC',
      anchorDate: '2026-12-18',
      trigger: 'manual',
    });

    expect(res.import?.permissionMissing).toBe(true);
    expect(f.connection.status).toBe('ACTIVE');
    expect(f.connection.metadata.planSync.inboundPermissionError).toBe(
      'CALENDAR_READ_REQUIRED',
    );
  });

  it('decouples syncUploadWindow and near_term/scheduled triggers from inbound importWindow even when syncPlannedWorkouts is enabled', async () => {
    const f = createFixture({
      syncPlannedWorkouts: true,
      exportPlannedWorkouts: true,
    });
    f.locals.set(
      'w-own',
      f.makeLocal('w-own', {
        scheduledDate: new Date('2026-12-16T00:00:00Z'),
      }),
    );
    f.remotes.set('7001', {
      id: 7001,
      category: 'WORKOUT',
      start_date_local: '2026-12-17T07:00:00',
      type: 'Run',
      name: 'Remote Coach Workout',
      moving_time: 1800,
    });

    const nearTermRes = await f.service.syncUploadWindow({
      userId: 'user-1',
      connection: f.connection as never,
      weekStart: '2026-12-16',
      trigger: 'near_term',
    });
    expect(nearTermRes.import).toBeNull();
    expect(nearTermRes.export).toMatchObject({ created: 1, failed: 0 });
    expect([...f.locals.values()].filter((w) => w.origin === 'THIRD_PARTY')).toHaveLength(0);

    // Track 2 daily rolling outbound (trigger: 'scheduled') must not duplicate daily inbound pulls
    f.client.listEvents.mockClear();
    const scheduledRes = await f.service.syncConnectionWeek({
      userId: 'user-1',
      connection: f.connection as never,
      weekStart: '2026-12-16',
      trigger: 'scheduled',
    });
    expect(scheduledRes.import).toBeNull();
    expect(scheduledRes.export).toMatchObject({ unchanged: 1, failed: 0 });
    expect(f.client.listEvents).not.toHaveBeenCalled();

    // syncUploadWindow must remain upload-only even when invoked with manual trigger
    const uploadManualRes = await f.service.syncUploadWindow({
      userId: 'user-1',
      connection: f.connection as never,
      weekStart: '2026-12-16',
      trigger: 'manual',
    });
    expect(uploadManualRes.import).toBeNull();
    expect(f.client.listEvents).not.toHaveBeenCalled();
  });

  it('isolates non-401 inbound errors from outbound export on manual/initial dual-direction sync while still rethrowing 401', async () => {
    const f = createFixture({
      syncPlannedWorkouts: true,
      exportPlannedWorkouts: true,
    });
    f.locals.set(
      'w-out',
      f.makeLocal('w-out', {
        scheduledDate: new Date('2026-12-16T00:00:00Z'),
      }),
    );

    // Inbound listEvents fails with 429, outbound listEvents succeeds -> outbound must still export!
    f.client.listEvents
      .mockRejectedValueOnce(new IntervalsIcuApiError(429, 'Too Many Requests'))
      .mockResolvedValueOnce([]);

    const manualRes = await f.service.syncConnectionWeek({
      userId: 'user-1',
      connection: f.connection as never,
      weekStart: '2026-12-16',
      trigger: 'manual',
    });

    expect(manualRes).toHaveProperty('outcome', 'PARTIAL_FAILURE');
    expect(manualRes.import).toMatchObject({ failed: 1 });
    expect(manualRes.export).toMatchObject({ created: 1, failed: 0 });
    expect(f.connection.status).toBe('ACTIVE');
    expect(f.connection.metadata.planSync.lastInboundError).toContain('Too Many Requests');

    // Inbound 401 must still abort and mark connection INVALID / AUTH_REVOKED
    f.client.listEvents.mockRejectedValueOnce(
      new IntervalsIcuApiError(401, 'Unauthorized'),
    );
    await expect(
      f.service.syncConnectionWeek({
        userId: 'user-1',
        connection: f.connection as never,
        weekStart: '2026-12-16',
        trigger: 'manual',
      }),
    ).rejects.toThrow(IntervalsIcuApiError);
    expect(f.connection.status).toBe('INVALID');
  });

  it('prevents P2002 conflicts when historical REMOTE mapping lacks externalSourceKey or another connection holds conflicting keys', async () => {
    const f = createFixture({
      syncPlannedWorkouts: true,
      exportPlannedWorkouts: false,
    });

    // Enforce Prisma-like unique constraints on mappings inside the mock
    const assertUniqueMappings = (candidate: Row, ignoreId?: string) => {
      for (const other of f.mappings.values()) {
        if (ignoreId && other.id === ignoreId) continue;
        if (
          candidate.externalSourceKey &&
          other.externalSourceKey === candidate.externalSourceKey
        ) {
          throw Object.assign(new Error('P2002 externalSourceKey'), {
            code: 'P2002',
          });
        }
        if (
          candidate.externalEventId &&
          other.externalEventId === candidate.externalEventId
        ) {
          throw Object.assign(new Error('P2002 externalEventId'), {
            code: 'P2002',
          });
        }
        if (
          candidate.externalUid &&
          other.externalUid === candidate.externalUid
        ) {
          throw Object.assign(new Error('P2002 externalUid'), {
            code: 'P2002',
          });
        }
        if (
          candidate.planWorkoutId &&
          other.planWorkoutId === candidate.planWorkoutId
        ) {
          throw Object.assign(new Error('P2002 planWorkoutId'), {
            code: 'P2002',
          });
        }
      }
    };
    f.planSync.createIndependentWorkout.mockImplementation(
      async (args: Row, initializeMapping?: (stored: Row) => Row) => {
        const stored: Row = {
          id: `w-rebound-${f.locals.size + 1}`,
          userId: args.userId,
          planId: 'plan-primary',
          scheduledDate: args.scheduledDate,
          sportType: args.sportType,
          name: args.name ?? null,
          origin: args.origin ?? 'THIRD_PARTY',
          sourceProvider: args.sourceProvider ?? null,
          status: 'PLANNED',
          revision: 1,
          updatedAt: new Date('2026-12-18T00:00:00Z'),
          links: [],
        };
        f.locals.set(stored.id, stored);
        if (initializeMapping) {
          const mapInput = initializeMapping(stored);
          assertUniqueMappings(mapInput, mapInput.id);
          if (mapInput.id && f.mappings.has(mapInput.id)) {
            Object.assign(f.mappings.get(mapInput.id)!, mapInput);
          } else {
            const m = { id: `map-new-${f.mappings.size + 1}`, ...mapInput };
            f.mappings.set(m.id, m);
          }
        }
        return stored;
      },
    );
    f.planSync.updateImportedWorkout.mockImplementation(
      async (args: Row, persistMapping?: (stored: Row) => Row) => {
        const current = f.locals.get(args.workoutId)!;
        Object.assign(current, {
          name: args.name ?? null,
          revision: (current.revision ?? 1) + 1,
        });
        if (persistMapping) {
          const mapInput = persistMapping(current);
          const target = mapInput.id
            ? f.mappings.get(mapInput.id)
            : [...f.mappings.values()].find(
                (m) => m.externalSourceKey === mapInput.externalSourceKey,
              );
          if (target) {
            assertUniqueMappings(mapInput, target.id);
            Object.assign(target, mapInput);
          } else {
            assertUniqueMappings(mapInput);
            const m = { id: `map-upd-${f.mappings.size + 1}`, ...mapInput };
            f.mappings.set(m.id, m);
          }
        }
        return current;
      },
    );

    // Case 1: Historical REMOTE mapping for SAME connection lacks externalSourceKey
    const legacyWorkout = f.makeLocal('w-legacy-remote', {
      origin: 'THIRD_PARTY',
      sourceProvider: 'intervals_icu',
      scheduledDate: new Date('2026-12-19T00:00:00Z'),
      name: 'Old Name',
    });
    f.locals.set(legacyWorkout.id, legacyWorkout);
    f.mappings.set('map-legacy-no-key', {
      id: 'map-legacy-no-key',
      userId: 'user-1',
      provider: 'intervals_icu',
      connectionId: 'conn-1',
      externalAthleteId: 'i42',
      planWorkoutId: legacyWorkout.id,
      externalEventId: '8101',
      externalSourceKey: null,
      origin: 'REMOTE',
      syncState: 'SYNCED',
      lastRemoteChecksum: 'stale-checksum',
    });

    // Case 2: Leftover REMOTE mapping from OLD connectionId holds conflicting eventId/sourceKey/uid
    f.mappings.set('map-old-conn', {
      id: 'map-old-conn',
      userId: 'user-1',
      provider: 'intervals_icu',
      connectionId: 'conn-old-deleted',
      externalAthleteId: 'i42',
      planWorkoutId: 'w-old-conn-workout',
      externalEventId: '8102',
      externalUid: 'uid-8102',
      externalSourceKey: 'intervals-event:8102',
      origin: 'REMOTE',
      syncState: 'SYNCED',
      lastRemoteChecksum: 'old-checksum',
    });

    f.remotes.set('8101', {
      id: 8101,
      category: 'WORKOUT',
      start_date_local: '2026-12-19T07:00:00',
      type: 'Run',
      name: 'Updated Legacy Name',
      moving_time: 1800,
    });
    f.remotes.set('8102', {
      id: 8102,
      uid: 'uid-8102',
      category: 'WORKOUT',
      start_date_local: '2026-12-20T07:00:00',
      type: 'Run',
      name: 'Rebound Connection Workout',
      moving_time: 2400,
    });

    const res = await f.service.syncInboundWindow({
      userId: 'user-1',
      connection: f.connection as never,
      timezone: 'UTC',
      anchorDate: '2026-12-18',
      trigger: 'manual',
    });

    expect(res.import).toMatchObject({
      created: 1,
      updated: 1,
      failed: 0,
    });
    expect(f.mappings.get('map-legacy-no-key')).toMatchObject({
      externalSourceKey: 'intervals-event:8101',
      externalEventId: '8101',
      planWorkoutId: 'w-legacy-remote',
    });
    expect(f.mappings.get('map-old-conn')).toMatchObject({
      externalEventId: null,
      externalUid: null,
      externalSourceKey: null,
    });
    const newConnMapping = [...f.mappings.values()].find(
      (m) => m.connectionId === 'conn-1' && m.externalEventId === '8102',
    );
    expect(newConnMapping).toMatchObject({
      externalSourceKey: 'intervals-event:8102',
      externalUid: 'uid-8102',
      origin: 'REMOTE',
      syncState: 'SYNCED',
    });
  });

  it('notifies workouts committed for webhook deleted_events even when calendarEvents has an unchanged event', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-18T12:00:00Z'));
    try {
      const f = createFixture({
        syncPlannedWorkouts: true,
        exportPlannedWorkouts: false,
      });

      // Seed existing workout to be deleted by webhook deleted_events
      const toDelete = f.makeLocal('w-del-combo', {
        origin: 'THIRD_PARTY',
        sourceProvider: 'intervals_icu',
        scheduledDate: new Date('2026-12-19T00:00:00Z'),
      });
      f.locals.set(toDelete.id, toDelete);
      f.mappings.set('map-del-combo', {
        id: 'map-del-combo',
        userId: 'user-1',
        provider: 'intervals_icu',
        connectionId: 'conn-1',
        externalAthleteId: 'i42',
        planWorkoutId: toDelete.id,
        externalEventId: '9101',
        externalSourceKey: 'intervals-event:9101',
        origin: 'REMOTE',
        syncState: 'SYNCED',
      });

      // Seed an unchanged remote event for the same webhook payload
      f.remotes.set('9102', {
        id: 9102,
        category: 'WORKOUT',
        start_date_local: '2026-12-20T07:00:00',
        type: 'Run',
        name: 'Already Synced Run',
        moving_time: 1800,
      });
      await f.service.syncInboundWindow({
        userId: 'user-1',
        connection: f.connection as never,
        timezone: 'UTC',
        anchorDate: '2026-12-18',
        trigger: 'initial',
      });
      f.planSync.notifyWorkoutsCommitted.mockClear();

      // Webhook carries both deleted 9101 AND unchanged 9102
      const res = await f.service.handleCalendarWebhookEvent({
        userId: 'user-1',
        connection: f.connection as never,
        calendarEvents: [
          {
            id: 9102,
            category: 'WORKOUT',
            start_date_local: '2026-12-20T07:00:00',
          },
        ],
        deletedEvents: [{ id: 9101 }],
      });

      expect(res).toMatchObject({ deleted: 1, imported: 0, failed: 0 });
      expect(f.planSync.notifyWorkoutsCommitted).toHaveBeenCalledWith(
        'user-1',
        ['w-del-combo'],
        'third_party_plan_import',
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it('filters out THIRD_PARTY workouts inside exportWindow in-memory defense-in-depth even if repository returns them', async () => {
    const f = createFixture({
      syncPlannedWorkouts: false,
      exportPlannedWorkouts: true,
    });
    const ownWorkout = f.makeLocal('w-export-own', {
      origin: 'TRAININGLOADAI',
      scheduledDate: new Date('2026-12-16T00:00:00Z'),
    });
    const thirdPartyWorkout = f.makeLocal('w-export-tp', {
      origin: 'THIRD_PARTY',
      sourceProvider: 'intervals_icu',
      scheduledDate: new Date('2026-12-16T00:00:00Z'),
    });
    f.locals.set(ownWorkout.id, ownWorkout);
    f.locals.set(thirdPartyWorkout.id, thirdPartyWorkout);
    // Simulate a repository that failed to filter out THIRD_PARTY
    f.planSync.findExportWindowWorkouts.mockResolvedValueOnce([
      ownWorkout,
      thirdPartyWorkout,
    ]);

    const res = await f.service.syncUploadWindow({
      userId: 'user-1',
      connection: f.connection as never,
      weekStart: '2026-12-16',
      trigger: 'near_term',
    });

    expect(res.export).toMatchObject({ discovered: 1, created: 1, failed: 0 });
    expect([...f.remotes.values()].map((r) => r.external_id)).toEqual([
      externalIdForIntervalsWorkout('w-export-own'),
    ]);
  });
});
