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
    expect(res.outcome).toBe('PARTIAL_FAILURE');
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
