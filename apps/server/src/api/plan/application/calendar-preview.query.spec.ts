import { describe, it, expect, jest } from '@jest/globals';
import { previewCalendar } from './calendar-preview.query';

const options = {
  asOf: new Date('2026-12-16T10:00Z'),
  markers: false,
  competitions: false,
  activities: false,
};
const add = {
  type: 'add' as const,
  clientWorkoutKey: 'new',
  toDate: '2026-12-18',
  workout: { sportType: 'RUN', name: 'Easy', durationSeconds: 1200 },
};
const clock = {
  userBodyMetric: { findFirst: async () => ({ value: 'Asia/Shanghai' }) },
};

describe('calendar adjustment preview', () => {
  it('reports an absent primary plan without creating one', async () => {
    const db = { ...clock, plan: { findFirst: async () => null } };
    const result = await previewCalendar(db as never, 'athlete', {
      ...options,
      edits: [add],
    });
    expect(result.edits[0].blockers).toContain('NO_PLAN');
  });
});
const thursday = '2026-12-17';
const friday = '2026-12-18';
const run = {
  id: 'am',
  planId: 'p',
  name: 'Tempo',
  sportType: 'RUN',
  sessionIndex: 1,
  dayOffset: 1,
  revision: 4,
  scheduledDate: new Date(thursday),
  status: 'PLANNED',
  links: [],
  plannedDurationSeconds: 1800,
  estimatedLoad: 44,
};
function schedule(rows: object[], draft: unknown = null) {
  return {
    ...clock,
    plan: {
      findFirst: async () => ({
        id: 'p',
        startDate: new Date('2026-12-16'),
        planningMode: 'ROLLING',
      }),
    },
    planWorkout: { findMany: async () => rows },
    $queryRaw: async () => (draft ? [draft] : []),
    calendarDayMarker: { findMany: async () => [] },
    competitionEvent: { findMany: async () => [] },
  } as never;
}
it('returns both same-name sessions and requires ID and revision before resolving impact', async () => {
  const db = schedule([run, { ...run, id: 'pm', sessionIndex: 2 }]);
  const result = await previewCalendar(db, 'athlete', {
    ...options,
    edits: [
      { type: 'move', fromDate: thursday, name: 'Tempo', toDate: friday },
    ],
  });
  expect(result.edits[0]).toMatchObject({
    blockers: ['AMBIGUOUS_WORKOUT'],
    candidates: [
      { id: 'am', sessionIndex: 1, revision: 4 },
      { id: 'pm', sessionIndex: 2, revision: 4 },
    ],
  });
});
const move = {
  type: 'move' as const,
  workoutId: 'am',
  expectedRevision: 4,
  toDate: friday,
};
it('validates the entire batch against immutable originals and its final schedule without consuming a coach draft', async () => {
  const db = schedule(
    [
      run,
      { ...run, id: 'old', status: 'MOVED' },
      { ...run, id: 'done', status: 'DONE' },
      { ...run, id: 'linked', links: [{ id: 'l' }] },
      { ...run, id: 'pm', sessionIndex: 2, scheduledDate: new Date(friday) },
    ],
    {
      data: {
        stage: 'READY',
        edits: [{ kind: 'UPDATE', workoutId: 'am', targetDate: '2026-12-19' }],
        protectedWorkouts: [{ workoutId: 'am', reason: 'private' }],
      },
    },
  );
  const { edits } = await previewCalendar(db, 'athlete', {
    ...options,
    edits: [
      move,
      add,
      { ...move, workoutId: 'old' },
      { ...move, workoutId: 'done' },
      { ...move, workoutId: 'linked', expectedRevision: 2 },
    ],
  });
  expect(edits[0]).toMatchObject({
    before: { date: thursday },
    after: { date: friday },
    blockers: expect.arrayContaining([
      'DRAFT_CONFLICT',
      'COACH_LOCKED',
      'SAME_DAY',
      'BATCH_CONFLICT',
    ]),
  });
  expect(edits[1].blockers).toContain('BATCH_CONFLICT');
  expect(edits[2].blockers).toContain('MOVED');
  expect(edits[3].blockers).toContain('DONE');
  expect(edits[4].blockers).toEqual(
    expect.arrayContaining(['ACTIVITY_LINKED', 'STALE_REVISION']),
  );
  expect(JSON.stringify(edits)).not.toContain('private');
});
it('returns only a generic conflict without private access, with explicit access keeps unpaired activity hashes separate', async () => {
  const db = {
    ...(schedule([run]) as object),
    calendarDayMarker: {
      findMany: async () => [
        { date: new Date(friday), type: 'SICK', note: 'secret' },
      ],
    },
    activity: {
      findMany: async () => [
        { startTime: new Date('2026-12-17T16:10Z'), hashId: 'swim/x' },
      ],
    },
  };
  const redacted = await previewCalendar(db as never, 'u', {
    ...options,
    edits: [move],
  });
  expect(redacted.edits[0].blockers).toEqual(['CHECK_IN_APP']);
  expect(JSON.stringify(redacted)).not.toMatch(/SICK|secret|swim/);
  const visible = await previewCalendar(db as never, 'u', {
    ...options,
    asOf: new Date('2026-12-18T08:00Z'),
    markers: true,
    activities: true,
    edits: [move],
  });
  expect(visible.edits[0]).toMatchObject({
    blockers: expect.arrayContaining(['HISTORY', 'SICK', 'UNPAIRED_ACTIVITY']),
    unpairedActivityIds: ['swim/x'],
  });
  expect(JSON.stringify(visible)).not.toContain('secret');
});

it('projects sourceProvider in previewCalendar query select and workout summary', async () => {
  const findMany = jest.fn(async () => [
    {
      ...run,
      id: 'tp-1',
      origin: 'THIRD_PARTY',
      sourceProvider: 'intervals_icu',
    },
  ]);
  const db = {
    ...(schedule([]) as object),
    planWorkout: { findMany },
  } as never;

  const result = await previewCalendar(db, 'athlete', {
    ...options,
    edits: [{ type: 'move', workoutId: 'tp-1', expectedRevision: 4, toDate: friday }],
  });

  expect(findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      select: expect.objectContaining({
        origin: true,
        sourceProvider: true,
      }),
    }),
  );
  expect(result.edits[0].before).toMatchObject({
    id: 'tp-1',
    origin: 'THIRD_PARTY',
    sourceProvider: 'intervals_icu',
  });
});
