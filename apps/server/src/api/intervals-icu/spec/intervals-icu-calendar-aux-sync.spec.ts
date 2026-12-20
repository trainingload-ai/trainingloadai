import { describe, expect, it, jest } from '@jest/globals';
import {
  CalendarDayMarkerType,
  CompetitionEventSource,
  CompetitionGoalType,
  CompetitionImportance,
  CompetitionStatus,
  SportType,
  ThirdPartyProvider,
} from '@prisma/client';
import { CompetitionEventService } from '@/api/competition/competition-event.service';
import { CompetitionRepository } from '@/api/competition/persistence/competition.repository';
import { IntervalsIcuPlanSyncService } from '../intervals-icu-plan-sync.service';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

function ymdOf(date: Date) {
  return date.toISOString().slice(0, 10);
}

function createCalendarAuxFixture(options?: { syncPlannedWorkouts?: boolean }) {
  const competitions = new Map<string, Row>();
  const revisions: Row[] = [];
  const dayMarkers = new Map<string, Row>();
  let compSeq = 0;
  let markerSeq = 0;

  const competitionPrisma = {
    competitionEvent: {
      findFirst: jest.fn(async ({ where }: Row) => {
        for (const row of competitions.values()) {
          if (where.id && row.id !== where.id) continue;
          if (where.userId && row.userId !== where.userId) continue;
          if (
            where.externalProvider !== undefined &&
            row.externalProvider !== where.externalProvider
          ) {
            continue;
          }
          if (
            where.externalEventId !== undefined &&
            row.externalEventId !== where.externalEventId
          ) {
            continue;
          }
          if (where.deletedAt === null && row.deletedAt != null) continue;
          return { ...row, sportDefinition: null };
        }
        return null;
      }),
      findUnique: jest.fn(async ({ where }: Row) => {
        const row = competitions.get(where.id);
        return row ? { ...row, sportDefinition: null } : null;
      }),
      findUniqueOrThrow: jest.fn(async ({ where }: Row) => {
        const row = competitions.get(where.id);
        if (!row) throw new Error(`Competition ${where.id} not found`);
        return { ...row, sportDefinition: null };
      }),
      findMany: jest.fn(async ({ where }: Row) => {
        const matched: Row[] = [];
        for (const row of competitions.values()) {
          if (where?.userId && row.userId !== where.userId) continue;
          if (
            where?.externalProvider !== undefined &&
            row.externalProvider !== where.externalProvider
          ) {
            continue;
          }
          if (where?.source && row.source !== where.source) continue;
          if (where?.deletedAt === null && row.deletedAt != null) continue;
          if (where?.externalEventId?.in) {
            if (!where.externalEventId.in.includes(row.externalEventId)) {
              continue;
            }
          }
          if (where?.externalEventId?.not === null) {
            if (row.externalEventId == null) continue;
          }
          if (where?.startDate?.gte && row.startDate < where.startDate.gte) {
            continue;
          }
          if (where?.startDate?.lte && row.startDate > where.startDate.lte) {
            continue;
          }
          matched.push({ ...row, sportDefinition: null });
        }
        return matched;
      }),
      create: jest.fn(async ({ data }: Row) => {
        const now = new Date('2026-12-20T00:00:00Z');
        const id = `comp-${++compSeq}`;
        const row: Row = {
          id,
          ...data,
          status: data.status ?? CompetitionStatus.PLANNED,
          version: 1,
          deletedAt: null,
          createdAt: now,
          updatedAt: now,
          sportDefinition: null,
        };
        competitions.set(id, row);
        return { ...row };
      }),
      updateMany: jest.fn(async ({ where, data }: Row) => {
        let count = 0;
        for (const row of competitions.values()) {
          if (where.id && row.id !== where.id) continue;
          if (where.userId && row.userId !== where.userId) continue;
          if (where.version != null && row.version !== where.version) continue;
          if (where.deletedAt === null && row.deletedAt != null) continue;
          const next = { ...data };
          if (next.version?.increment) {
            next.version = row.version + next.version.increment;
          }
          Object.assign(row, next, {
            updatedAt: new Date('2026-12-20T01:00:00Z'),
          });
          count += 1;
        }
        return { count };
      }),
    },
    competitionEventRevision: {
      create: jest.fn(async ({ data }: Row) => {
        revisions.push(data);
        return data;
      }),
    },
    $transaction: jest.fn(async (fn: (tx: Row) => Promise<unknown>) =>
      fn(competitionPrisma),
    ),
  };

  const competitionRepository = new CompetitionRepository(
    competitionPrisma as never,
  );
  const sportCatalog = {
    get: jest.fn(async (code: string) => ({
      code,
      active: true,
      family: code.includes('CYCLING')
        ? SportType.CYCLING
        : code.includes('SWIM')
          ? SportType.SWIM
          : code.includes('RUNNING') || code === 'WALKING' || code === 'HIKING'
            ? SportType.RUN
            : SportType.UNKNOWN,
    })),
  };
  const competitionEvents = new CompetitionEventService(
    competitionRepository,
    sportCatalog as never,
  );

  const calendarDayMarkerModel = {
    findMany: jest.fn(async ({ where }: Row) => {
      const matched: Row[] = [];
      for (const row of dayMarkers.values()) {
        if (where?.userId && row.userId !== where.userId) continue;
        if (
          where?.externalProvider !== undefined &&
          row.externalProvider !== where.externalProvider
        ) {
          continue;
        }
        if (where?.externalEventId !== undefined) {
          if (typeof where.externalEventId === 'string') {
            if (row.externalEventId !== where.externalEventId) continue;
          } else if (where.externalEventId?.in) {
            if (!where.externalEventId.in.includes(row.externalEventId))
              continue;
          } else if (where.externalEventId?.not === null) {
            if (row.externalEventId == null) continue;
          }
        }
        if (where?.date?.in) {
          const times = new Set(where.date.in.map((d: Date) => d.getTime()));
          if (!times.has(row.date.getTime())) continue;
        }
        if (where?.date?.gte && row.date < where.date.gte) continue;
        if (where?.date?.lte && row.date > where.date.lte) continue;
        matched.push({ ...row });
      }
      return matched;
    }),
    create: jest.fn(async ({ data }: Row) => {
      const key = `${data.userId}:${ymdOf(data.date)}`;
      if (dayMarkers.has(key)) {
        throw new Error(`Unique constraint violated on ${key}`);
      }
      const row = { id: `marker-${++markerSeq}`, ...data };
      dayMarkers.set(key, row);
      return { ...row };
    }),
    update: jest.fn(async ({ where, data }: Row) => {
      for (const [key, row] of dayMarkers.entries()) {
        if (row.id === where.id) {
          const next = { ...row, ...data };
          dayMarkers.set(key, next);
          return { ...next };
        }
      }
      throw new Error(`Marker ${where.id} not found`);
    }),
    deleteMany: jest.fn(async ({ where }: Row) => {
      let count = 0;
      for (const [key, row] of [...dayMarkers.entries()]) {
        if (where?.userId && row.userId !== where.userId) continue;
        if (
          where?.externalProvider !== undefined &&
          row.externalProvider !== where.externalProvider
        ) {
          continue;
        }
        if (where?.externalEventId !== undefined) {
          if (typeof where.externalEventId === 'string') {
            if (row.externalEventId !== where.externalEventId) continue;
          } else if (where.externalEventId?.in) {
            if (!where.externalEventId.in.includes(row.externalEventId))
              continue;
          }
        }
        if (where?.date?.in) {
          const times = new Set(where.date.in.map((d: Date) => d.getTime()));
          if (!times.has(row.date.getTime())) continue;
        }
        dayMarkers.delete(key);
        count += 1;
      }
      return { count };
    }),
  };

  const prisma: Row = {
    $executeRawUnsafe: jest.fn(async () => 1),
    calendarDayMarker: calendarDayMarkerModel,
    $transaction: jest.fn(async (fn: (tx: Row) => Promise<unknown>) =>
      fn(prisma),
    ),
  };

  const connection: Row = {
    id: 'conn-1',
    userId: 'user-1',
    externalAthleteId: 'i42',
    status: 'ACTIVE',
    credentialCiphertext: 'cipher-secret',
    metadata: {
      planSync: {
        syncPlannedWorkouts: options?.syncPlannedWorkouts ?? true,
        exportPlannedWorkouts: false,
      },
    },
  };

  const connectionModel = {
    findFirst: jest.fn(async () => connection),
    findUnique: jest.fn(async () => connection),
    update: jest.fn(async ({ data }: Row) => {
      Object.assign(connection, data);
      return connection;
    }),
  };

  const planSync = {
    findMappings: jest.fn(async () => []),
    notifyWorkoutsCommitted: jest.fn(async () => undefined),
  };

  const client = {
    listEvents: jest.fn(async () => []),
  };

  const service = new IntervalsIcuPlanSyncService(
    prisma as never,
    client as never,
    { resolveConnectionCredential: () => 'resolved-key' } as never,
    {} as never,
    sportCatalog as never,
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
    undefined,
    competitionEvents,
  );

  return {
    competitions,
    revisions,
    dayMarkers,
    connection,
    client,
    service,
  };
}

describe('Intervals.icu CALENDAR_UPDATED & pull sync for races and day markers', () => {
  it('syncs RACE_A/B/C beyond [-7d, +7d], updates idempotently, deletes via deleted_events, and never deletes manual races', async () => {
    const f = createCalendarAuxFixture();
    // Pre-seed a user-created manual competition that must remain untouched.
    f.competitions.set('manual-1', {
      id: 'manual-1',
      userId: 'user-1',
      title: 'Local Manual 10K',
      sportType: SportType.RUN,
      sportDefinitionCode: 'ROAD_RUNNING',
      distanceMeters: 10000,
      startDate: new Date('2027-04-17T00:00:00.000Z'),
      endDate: null,
      startTimeMinute: null,
      timezone: null,
      importance: CompetitionImportance.CRITICAL,
      goalType: CompetitionGoalType.FINISH,
      targetTimeSeconds: null,
      location: null,
      notes: null,
      status: CompetitionStatus.PLANNED,
      source: CompetitionEventSource.MANUAL,
      externalProvider: null,
      externalEventId: null,
      version: 1,
      deletedAt: null,
      createdAt: new Date('2026-12-01T00:00:00Z'),
      updatedAt: new Date('2026-12-01T00:00:00Z'),
    });

    const firstRes = await f.service.handleCalendarWebhookEvent({
      userId: 'user-1',
      connection: f.connection as never,
      calendarEvents: [
        {
          id: 8001,
          category: 'RACE_A',
          type: 'Run',
          name: 'Spring Marathon',
          description: 'Primary goal race',
          distance: 42195,
          start_date_local: '2027-04-17T00:00:00',
          end_date_local: '2027-04-18T00:00:00',
        },
        {
          id: 8002,
          category: 'RACE_B',
          type: 'Ride',
          name: 'Autumn Gran Fondo',
          distance: 150000,
          start_date_local: '2027-10-10T00:00:00',
        },
        {
          id: 8003,
          category: 'RACE_C',
          type: 'Run',
          name: 'Tune-up Half',
          distance: 21097,
          start_date_local: '2027-03-01T00:00:00',
        },
        {
          id: 8004,
          category: 'TARGET',
          name: 'Weekly volume target',
          start_date_local: '2026-12-21T00:00:00',
        },
        {
          id: 8005,
          category: 'NOTE',
          name: 'Coach note',
          start_date_local: '2026-12-21T00:00:00',
        },
      ],
      deletedEvents: [],
    });

    expect(firstRes).toMatchObject({
      skipped: false,
      imported: 3,
      deleted: 0,
      failed: 0,
    });
    expect(f.client.listEvents).not.toHaveBeenCalled();

    const activeImported = [...f.competitions.values()].filter(
      (c) =>
        c.source === CompetitionEventSource.IMPORTED && c.deletedAt == null,
    );
    expect(activeImported).toHaveLength(3);
    expect(
      activeImported.find((c) => c.externalEventId === '8001'),
    ).toMatchObject({
      title: 'Spring Marathon',
      sportType: SportType.RUN,
      distanceMeters: 42195,
      importance: CompetitionImportance.CRITICAL,
      externalProvider: ThirdPartyProvider.intervals_icu,
      startDate: new Date('2027-04-17T00:00:00.000Z'),
      endDate: null,
    });
    expect(
      activeImported.find((c) => c.externalEventId === '8002')?.importance,
    ).toBe(CompetitionImportance.HIGH);
    expect(
      activeImported.find((c) => c.externalEventId === '8003')?.importance,
    ).toBe(CompetitionImportance.MEDIUM);

    // Re-deliver identical payload -> strictly idempotent (imported: 0).
    const replayRes = await f.service.handleCalendarWebhookEvent({
      userId: 'user-1',
      connection: f.connection as never,
      calendarEvents: [
        {
          id: 8001,
          category: 'RACE_A',
          type: 'Run',
          name: 'Spring Marathon',
          description: 'Primary goal race',
          distance: 42195,
          start_date_local: '2027-04-17T00:00:00',
          end_date_local: '2027-04-18T00:00:00',
        },
      ],
      deletedEvents: [],
    });
    expect(replayRes).toMatchObject({ imported: 0, deleted: 0, failed: 0 });

    // Update name, date, and priority on 8001 + recategorize 8003 from RACE_C -> NOTE + delete 8002.
    const updateRes = await f.service.handleCalendarWebhookEvent({
      userId: 'user-1',
      connection: f.connection as never,
      calendarEvents: [
        {
          id: 8001,
          category: 'RACE_B',
          type: 'Run',
          name: 'Spring Marathon (Rescheduled)',
          description: 'Updated notes',
          distance: 42195,
          start_date_local: '2027-05-01T00:00:00',
          end_date_local: '2027-05-02T00:00:00',
        },
        {
          id: 8003,
          category: 'NOTE',
          name: 'No longer a race',
          start_date_local: '2027-03-01T00:00:00',
        },
      ],
      deletedEvents: [{ id: 8002 }, { id: 'manual-1' }],
    });
    expect(updateRes).toMatchObject({ imported: 1, deleted: 2, failed: 0 });

    const race8001 = [...f.competitions.values()].find(
      (c) => c.externalEventId === '8001',
    )!;
    expect(race8001).toMatchObject({
      title: 'Spring Marathon (Rescheduled)',
      importance: CompetitionImportance.HIGH,
      notes: 'Updated notes',
      startDate: new Date('2027-05-01T00:00:00.000Z'),
      deletedAt: null,
    });
    expect(
      [...f.competitions.values()].find((c) => c.externalEventId === '8002')
        ?.deletedAt,
    ).not.toBeNull();
    expect(
      [...f.competitions.values()].find((c) => c.externalEventId === '8003')
        ?.deletedAt,
    ).not.toBeNull();
    // Manual competition MUST NOT be deleted!
    expect(f.competitions.get('manual-1')?.deletedAt).toBeNull();
  });

  it('syncs SICK/INJURED/HOLIDAY with half-open date expansion, cleans up shortened spans and recategorizations, and never overwrites manual markers', async () => {
    const f = createCalendarAuxFixture();
    // Pre-seed a manual marker on 2026-12-22 that overlaps the 10-day holiday.
    f.dayMarkers.set('user-1:2026-12-22', {
      id: 'manual-marker-1',
      userId: 'user-1',
      date: new Date('2026-12-22T00:00:00.000Z'),
      type: CalendarDayMarkerType.REST,
      note: 'Manual rest day',
      source: 'MANUAL',
      externalProvider: null,
      externalEventId: null,
    });

    const res = await f.service.handleCalendarWebhookEvent({
      userId: 'user-1',
      connection: f.connection as never,
      calendarEvents: [
        {
          id: 9001,
          category: 'SICK',
          name: 'Cold',
          start_date_local: '2026-12-19T00:00:00',
          end_date_local: '2026-12-20T00:00:00',
        },
        {
          id: 9002,
          category: 'HOLIDAY',
          name: 'Year-End Break',
          start_date_local: '2026-12-20T00:00:00',
          end_date_local: '2026-12-30T00:00:00',
        },
        {
          id: 9003,
          category: 'INJURED',
          name: 'Ankle sprain',
          start_date_local: '2027-01-02T00:00:00',
        },
      ],
      deletedEvents: [],
    });

    // 1 day SICK + 9 days HOLIDAY (2026-12-22 preserved as MANUAL) + 1 day INJURED = 11 imported.
    expect(res).toMatchObject({ imported: 11, deleted: 0, failed: 0 });
    expect(f.dayMarkers.get('user-1:2026-12-19')).toMatchObject({
      type: CalendarDayMarkerType.SICK,
      externalProvider: ThirdPartyProvider.intervals_icu,
      externalEventId: '9001',
    });
    expect(f.dayMarkers.get('user-1:2026-12-20')?.type).toBe(
      CalendarDayMarkerType.VACATION,
    );
    expect(f.dayMarkers.get('user-1:2026-12-29')?.type).toBe(
      CalendarDayMarkerType.VACATION,
    );
    // Half-open end 2026-12-30 must NOT be created!
    expect(f.dayMarkers.has('user-1:2026-12-30')).toBe(false);
    // Manual marker on 2026-12-22 MUST NOT be overwritten!
    expect(f.dayMarkers.get('user-1:2026-12-22')).toMatchObject({
      type: CalendarDayMarkerType.REST,
      source: 'MANUAL',
      externalProvider: null,
      externalEventId: null,
    });
    expect(f.dayMarkers.get('user-1:2027-01-02')?.type).toBe(
      CalendarDayMarkerType.INJURED,
    );

    // Shorten 10-day HOLIDAY (9002) to 5 days: 2026-12-20..2026-12-24 -> removes 2026-12-25..2026-12-29.
    const shortenRes = await f.service.handleCalendarWebhookEvent({
      userId: 'user-1',
      connection: f.connection as never,
      calendarEvents: [
        {
          id: 9002,
          category: 'HOLIDAY',
          name: 'Shortened Break',
          start_date_local: '2026-12-20T00:00:00',
          end_date_local: '2026-12-25T00:00:00',
        },
      ],
      deletedEvents: [],
    });
    expect(shortenRes).toMatchObject({ deleted: 5, failed: 0 });
    for (const removedDate of [
      '2026-12-25',
      '2026-12-26',
      '2026-12-27',
      '2026-12-28',
      '2026-12-29',
    ]) {
      expect(f.dayMarkers.has(`user-1:${removedDate}`)).toBe(false);
    }
    expect(f.dayMarkers.get('user-1:2026-12-24')?.note).toBe('Shortened Break');
    expect(f.dayMarkers.get('user-1:2026-12-22')?.source).toBe('MANUAL');

    // Recategorize 9001 from SICK -> NOTE and delete 9002 via deleted_events.
    const cleanupRes = await f.service.handleCalendarWebhookEvent({
      userId: 'user-1',
      connection: f.connection as never,
      calendarEvents: [
        {
          id: 9001,
          category: 'NOTE',
          name: 'Recovered',
          start_date_local: '2026-12-19T00:00:00',
        },
      ],
      deletedEvents: [{ id: 9002 }],
    });
    expect(cleanupRes).toMatchObject({ deleted: 5, failed: 0 });
    expect(f.dayMarkers.has('user-1:2026-12-19')).toBe(false);
    expect(f.dayMarkers.has('user-1:2026-12-20')).toBe(false);
    expect(f.dayMarkers.has('user-1:2026-12-24')).toBe(false);
    // Manual marker on 2026-12-22 MUST STILL SURVIVE!
    expect(f.dayMarkers.get('user-1:2026-12-22')?.source).toBe('MANUAL');
  });

  it('pulls far-future races and day markers in syncInboundWindow and reconciles removed remote items', async () => {
    const f = createCalendarAuxFixture();
    f.client.listEvents
      .mockResolvedValueOnce([]) // WORKOUT pull [-7d, +7d]
      .mockResolvedValueOnce([
        {
          id: 9501,
          category: 'RACE_A',
          type: 'Run',
          name: '2027 City Marathon',
          distance: 42195,
          start_date_local: '2027-04-17T00:00:00',
        },
        {
          id: 9502,
          category: 'HOLIDAY',
          name: 'Spring Trip',
          start_date_local: '2027-01-10T00:00:00',
          end_date_local: '2027-01-13T00:00:00',
        },
      ]);

    const first = await f.service.syncInboundWindow({
      userId: 'user-1',
      connection: f.connection as never,
      timezone: 'UTC',
      anchorDate: '2026-12-20',
      trigger: 'scheduled',
    });

    expect(first.enabled).toBe(true);
    expect(f.client.listEvents).toHaveBeenNthCalledWith(1, expect.anything(), {
      oldest: '2026-12-13',
      newest: '2026-12-27',
      category: 'WORKOUT',
      resolve: false,
    });
    expect(f.client.listEvents).toHaveBeenNthCalledWith(2, expect.anything(), {
      oldest: '2026-11-20',
      newest: '2028-12-19',
      category: ['RACE_A', 'RACE_B', 'RACE_C', 'SICK', 'INJURED', 'HOLIDAY'],
      resolve: false,
    });
    expect(
      [...f.competitions.values()].find((c) => c.externalEventId === '9501')
        ?.title,
    ).toBe('2027 City Marathon');
    expect(f.dayMarkers.has('user-1:2027-01-10')).toBe(true);
    expect(f.dayMarkers.has('user-1:2027-01-12')).toBe(true);
    expect(f.dayMarkers.has('user-1:2027-01-13')).toBe(false);

    // Next pull returns empty -> reconciles away both imported race and holiday markers.
    f.client.listEvents.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    const second = await f.service.syncInboundWindow({
      userId: 'user-1',
      connection: f.connection as never,
      timezone: 'UTC',
      anchorDate: '2026-12-20',
      trigger: 'scheduled',
    });
    expect(second.import?.deleted).toBe(4); // 1 race + 3 holiday days
    expect(
      [...f.competitions.values()].find((c) => c.externalEventId === '9501')
        ?.deletedAt,
    ).not.toBeNull();
    expect(f.dayMarkers.size).toBe(0);
  });
});
