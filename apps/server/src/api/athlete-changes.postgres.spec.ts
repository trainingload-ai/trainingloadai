import { randomUUID } from 'node:crypto';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from '@jest/globals';
import { PrismaClient } from '@prisma/client';
import { readAthleteChanges } from './athlete-changes.query';

const url = process.env.ATHLETE_CHANGES_TEST_DATABASE_URL;
if (
  url &&
  (new URL(url).hostname !== '127.0.0.1' ||
    !/^\/starshards_test(_[a-z0-9_]+)?$/.test(new URL(url).pathname))
) {
  throw new Error('A dedicated loopback test database is required');
}

(url ? describe : describe.skip)('athlete change triggers on PostgreSQL', () => {
  let db: PrismaClient;
  let userId: string;

  beforeAll(() => {
    db = new PrismaClient({ datasourceUrl: url });
  });

  beforeEach(async () => {
    userId = randomUUID();
    await db.t_user.create({
      data: {
        id: userId,
        name: 'Change QA',
        email: `${userId}@example.invalid`,
        emailVerified: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
  });

  afterEach(async () => {
    await db.t_user.deleteMany({ where: { id: userId } });
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  it('captures all seven domains, hides staging activities, redacts deleted notes, and flags late arrivals', async () => {
    const start = await readAthleteChanges(db, userId, {
      domains: [
        'activity',
        'load',
        'plan',
        'health',
        'memory',
        'competition',
        'delivery',
      ],
      afterSeq: 0,
      limit: 50,
      asOf: new Date(),
    });
    expect(start.status).toBe('OK');
    if (start.status !== 'OK') return;
    expect(start.highWaterSeq).toBe(0);

    // 1. Activity: RECEIVED draft should NOT log until READY; late-arriving historical activity logs with lateArrival=true
    const draft = await db.activity.create({
      data: {
        userId,
        hashId: `act-late-${userId.slice(0, 8)}`,
        activityName: 'Secret Old Run',
        description: 'private-activity-desc',
        sportType: 'RUN',
        state: 1,
        processingStatus: 'RECEIVED',
        startTime: new Date('2026-10-15T06:00:00.000Z'),
      },
    });
    const afterDraft = await db.athleteChangeLog.count({ where: { userId } });
    expect(afterDraft).toBe(0);

    await db.activity.update({
      where: { id: draft.id },
      data: { processingStatus: 'READY', readyAt: new Date(), avgHeartRate: 152 },
    });
    // Recompute metric change -> recomputed
    await db.activity.update({
      where: { id: draft.id },
      data: { avgPower: 265 },
    });
    // Soft-hide (state=0) -> deleted with null metadata
    await db.activity.update({
      where: { id: draft.id },
      data: { state: 0 },
    });

    // 2. Load (PMC): insert -> created, value change -> recomputed, no-op -> skipped
    const pmc = await db.pMCData.create({
      data: {
        userId,
        date: new Date('2026-12-15T00:00:00.000Z'),
        dailyValue: 65,
        CTL: 48,
        ATL: 50,
        TSB: -2,
        activityCount: 1,
        totalDuration: 60,
      },
    });
    await db.pMCData.update({
      where: { id: pmc.id },
      data: { dailyValue: 72, ATL: 51 },
    });
    // No-op update must not create a new log row
    await db.pMCData.update({
      where: { id: pmc.id },
      data: { dailyValue: 72, ATL: 51 },
    });

    // 3. Plan + Workout + Link
    const plan = await db.plan.create({
      data: {
        userId,
        title: 'Marathon Block',
        status: 'ACTIVE',
        startDate: new Date('2026-12-01'),
      },
    });
    const workout = await db.planWorkout.create({
      data: {
        userId,
        planId: plan.id,
        dayOffset: 14,
        scheduledDate: new Date('2026-12-15'),
        sportType: 'RUN',
        name: 'Threshold',
        text: 'private-workout-body',
        notes: 'private-workout-notes',
      },
    });
    await db.planWorkout.update({
      where: { id: workout.id },
      data: { scheduledDate: new Date('2026-12-16'), revision: 2 },
    });
    const link = await db.planWorkoutActivityLink.create({
      data: {
        planId: plan.id,
        planWorkoutId: workout.id,
        activityId: draft.id,
      },
    });
    await db.planWorkoutActivityLink.update({
      where: { id: link.id },
      data: { unlinkedAt: new Date() },
    });

    // 4. Health daily summary: created -> withdrawn when value becomes null
    const healthRow = await db.userDailyHealthMetric.create({
      data: {
        userId,
        date: new Date('2026-12-15'),
        metricType: 'HRV_RMSSD_MS',
        value: 68,
        unit: 'ms',
        selectedProvider: 'GARMIN',
        semanticVersion: 1,
        semanticHash: 'a'.repeat(64),
      },
    });
    await db.userDailyHealthMetric.update({
      where: { id: healthRow.id },
      data: {
        value: null,
        selectedProvider: null,
        semanticVersion: 2,
        semanticHash: 'b'.repeat(64),
      },
    });

    // 5. Memory + CalendarDayMarker (private body/note MUST NOT leak)
    await db.athleteMemoryDocument.create({
      data: {
        userId,
        markdown: '## Constraints\n- secret-knee-injury-text\n',
        version: 1,
      },
    });
    await db.athleteMemoryDocument.update({
      where: { userId },
      data: { markdown: '', version: 2 },
    });
    const marker = await db.calendarDayMarker.create({
      data: {
        userId,
        date: new Date('2026-12-18'),
        type: 'SICK',
        note: 'secret-flu-symptom-note',
      },
    });
    await db.calendarDayMarker.delete({ where: { id: marker.id } });

    // 6. Competition: created -> soft deleted (deletedAt)
    const comp = await db.competitionEvent.create({
      data: {
        userId,
        title: 'Secret Race Title',
        sportType: 'RUN',
        startDate: new Date('2027-02-01'),
        goalType: 'FINISH',
        notes: 'secret-race-note',
      },
    });
    await db.competitionEvent.update({
      where: { id: comp.id },
      data: { deletedAt: new Date() },
    });

    // 7. Delivery receipt: created -> remote withdrawn
    const mapping = await db.planWorkoutExternalMapping.create({
      data: {
        userId,
        provider: 'intervals_icu',
        planWorkoutId: workout.id,
        scheduledDate: new Date('2026-12-16'),
        syncState: 'SYNCED',
      },
    });
    await db.planWorkoutExternalMapping.update({
      where: { id: mapping.id },
      data: { remoteDeletedAt: new Date(), syncState: 'REMOTE_DELETED' },
    });

    const page = await readAthleteChanges(db, userId, {
      domains: [
        'activity',
        'load',
        'plan',
        'health',
        'memory',
        'competition',
        'delivery',
      ],
      afterSeq: 0,
      limit: 50,
      asOf: new Date(),
    });
    expect(page.status).toBe('OK');
    if (page.status !== 'OK') return;

    // Verify monotonic sequence numbers 1..N with zero gaps
    const seqs = page.items.map((item) => item.seq);
    expect(seqs).toEqual(Array.from({ length: seqs.length }, (_, i) => i + 1));

    // Verify all 7 domains are represented
    const domains = new Set(page.items.map((item) => item.section));
    expect(domains).toEqual(
      new Set([
        'activity',
        'load',
        'plan',
        'health',
        'memory',
        'competition',
        'delivery',
      ]),
    );

    // Verify late-arriving historical activity is flagged
    const createdActivity = page.items.find(
      (i) => i.section === 'activity' && i.changeType === 'created',
    );
    expect(createdActivity?.lateArrival).toBe(true);
    expect(createdActivity?.entityId).toBe(draft.hashId);

    // Verify recomputed activity & PMC
    expect(
      page.items.some(
        (i) => i.section === 'activity' && i.changeType === 'recomputed',
      ),
    ).toBe(true);
    expect(
      page.items.filter((i) => i.section === 'load').map((i) => i.changeType),
    ).toEqual(['created', 'recomputed']);

    // Verify privacy: ZERO secret text anywhere in serialized change log items
    const serialized = JSON.stringify(page.items);
    expect(serialized).not.toMatch(
      /Secret Old Run|private-activity-desc|private-workout-body|private-workout-notes|secret-knee-injury-text|secret-flu-symptom-note|Secret Race Title|secret-race-note/,
    );

    // Verify deleted marker has null summary (no markerType leak!)
    const deletedMarker = page.items.find(
      (i) => i.entityType === 'marker' && i.changeType === 'deleted',
    );
    expect(deletedMarker?.summary).toBeNull();
  });

  it('serializes concurrent delayed commits per user so no committed change is skipped', async () => {
    let releaseT1!: () => void;
    let t1Inserted!: () => void;
    const t1Ready = new Promise<void>((resolve) => {
      t1Inserted = resolve;
    });
    const t1Hold = new Promise<void>((resolve) => {
      releaseT1 = resolve;
    });

    // Transaction 1 inserts an activity and holds open before commit
    const t1 = db.$transaction(
      async (tx) => {
        await tx.activity.create({
          data: {
            userId,
            hashId: `delayed-t1-${userId.slice(0, 8)}`,
            sportType: 'RUN',
            state: 1,
            processingStatus: 'READY',
            startTime: new Date('2026-12-16T07:00:00.000Z'),
          },
        });
        t1Inserted();
        await t1Hold;
      },
      { timeout: 10_000 },
    );

    await t1Ready;

    // While T1 is uncommitted, start T2 which tries to write for the same user
    const t2 = db.pMCData.create({
      data: {
        userId,
        date: new Date('2026-12-16T00:00:00.000Z'),
        dailyValue: 40,
        CTL: 40,
        ATL: 40,
        TSB: 0,
      },
    });

    // Give T2 a moment to hit the row lock on t_athlete_change_sequence
    await new Promise((r) => setTimeout(r, 80));

    // A concurrent reader MUST NOT see T2 committed ahead of uncommitted T1
    const midRead = await readAthleteChanges(db, userId, {
      domains: ['activity', 'load'],
      afterSeq: 0,
      limit: 10,
      asOf: new Date(),
    });
    expect(midRead.status).toBe('OK');
    if (midRead.status !== 'OK') return;
    expect(midRead.highWaterSeq).toBe(0);
    expect(midRead.items).toEqual([]);

    // Release T1; both T1 and T2 commit cleanly in strict sequence order
    releaseT1();
    await Promise.all([t1, t2]);

    const afterCommit = await readAthleteChanges(db, userId, {
      domains: ['activity', 'load'],
      afterSeq: midRead.highWaterSeq,
      limit: 10,
      asOf: new Date(),
    });
    expect(afterCommit.status).toBe('OK');
    if (afterCommit.status !== 'OK') return;
    expect(afterCommit.highWaterSeq).toBe(2);
    expect(afterCommit.items.map((i) => [i.seq, i.section])).toEqual([
      [1, 'activity'],
      [2, 'load'],
    ]);
  });
});
