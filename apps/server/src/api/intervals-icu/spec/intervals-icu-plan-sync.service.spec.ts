import { describe, expect, it, jest } from '@jest/globals';
import { IntervalsIcuPlanSyncService } from '../intervals-icu-plan-sync.service';
import { IntervalsIcuApiError } from '@/integrations/intervals-icu/intervals-icu.client';
import { externalIdForIntervalsWorkout } from '../intervals-icu-workout-builder.mapper';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

function createFixture() {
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
      planSync: { syncPlannedWorkouts: true, exportPlannedWorkouts: true },
    },
  };

  let remoteSeq = 100;
  let mappingSeq = 0;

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
    findExportWindowWorkouts: jest.fn(async () => [...locals.values()]),
    findLocalWorkout: jest.fn(async (_u: string, id: string) => locals.get(id) ?? null),
    findMapping: jest.fn(async ({ where }: Row) =>
      [...mappings.values()].find(
        (m) =>
          (!where.planWorkoutId || m.planWorkoutId === where.planWorkoutId) &&
          (!where.externalEventId || m.externalEventId === where.externalEventId),
      ) ?? null,
    ),
    findMappingUnique: jest.fn(async ({ where }: Row) => mappings.get(where.id) ?? null),
    findMappings: jest.fn(async () => [...mappings.values()]),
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
  it('forces syncPlannedWorkouts=false and skips calendar webhook imports completely', async () => {
    const f = createFixture();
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
    expect(f.client.getEvent).not.toHaveBeenCalled();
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

    // Delete only the run workout; strength workout on the same day stays untouched!
    f.locals.delete('w-run');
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
});
