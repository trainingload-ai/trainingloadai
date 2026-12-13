import {
  PlanStartService,
  calendarWeekComparisonHash,
} from '../application/plan-start.service';
import { calendarWeekTotals } from '../application/plan-calendar-move-impact';

describe('draft start preview boundary', () => {
  it('requires a server-owned conversation before accepting a start candidate', async () => {
    const service = new PlanStartService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    await expect(
      service.createPreview('u', {
        mode: 'START',
        planId: 'p',
        startDate: '2026-11-22',
        rationale: 'Ready',
        evidenceRefs: [],
        changes: [],
        additions: [],
        deletions: [],
        preserveUnmentioned: true,
      }),
    ).rejects.toThrow(/conversation/);
  });
});

describe('calendarWeekComparisonHash and calendarWeekTotals float stability', () => {
  it('produces identical hashes across JS vs PostgreSQL jsonb floating-point drift on durationMinutes and estimatedLoad', () => {
    const storedFromJsonb = [
      {
        weekStart: '2026-12-14',
        before: {
          sessions: 0,
          trainingDays: 0,
          durationMinutes: 0,
          estimatedLoad: 0,
        },
        after: {
          sessions: 7,
          trainingDays: 7,
          durationMinutes: 242.3333333333333,
          estimatedLoad: 170.4,
        },
      },
    ];
    const recomputedInMemory = [
      {
        weekStart: '2026-12-14',
        before: {
          sessions: 0,
          trainingDays: 0,
          durationMinutes: 0,
          estimatedLoad: 0,
        },
        after: {
          sessions: 7,
          trainingDays: 7,
          durationMinutes: 242.33333333333334,
          estimatedLoad: 170.39999999999998,
        },
      },
    ];

    expect(calendarWeekComparisonHash(storedFromJsonb)).toBe(
      calendarWeekComparisonHash(recomputedInMemory),
    );
  });

  it('detects a real 1-second duration change or load change in calendarWeekComparisonHash', () => {
    const base = [
      {
        weekStart: '2026-12-14',
        before: {
          sessions: 0,
          trainingDays: 0,
          durationMinutes: 0,
          estimatedLoad: 0,
        },
        after: {
          sessions: 7,
          trainingDays: 7,
          durationMinutes: 14540 / 60,
          estimatedLoad: 170.4,
        },
      },
    ];
    const plusOneSecond = [
      {
        ...base[0],
        after: {
          ...base[0].after,
          durationMinutes: 14541 / 60,
        },
      },
    ];
    const changedLoad = [
      {
        ...base[0],
        after: {
          ...base[0].after,
          estimatedLoad: 170.5,
        },
      },
    ];

    expect(calendarWeekComparisonHash(plusOneSecond)).not.toBe(
      calendarWeekComparisonHash(base),
    );
    expect(calendarWeekComparisonHash(changedLoad)).not.toBe(
      calendarWeekComparisonHash(base),
    );
  });

  it('rounds non-whole-minute weekly totals cleanly to 6 decimal places in calendarWeekTotals', () => {
    const totals = calendarWeekTotals(
      [
        {
          id: 'w1',
          scheduledDate: new Date('2026-12-15T00:00:00.000Z'),
          day: '2026-12-15',
          status: 'SCHEDULED',
          plannedDurationSeconds: 14540,
          estimatedLoad: 170.4,
        },
      ],
      '2026-12-14',
    );
    expect(totals.durationMinutes).toBe(242.333333);
    expect(
      calendarWeekComparisonHash([
        {
          weekStart: '2026-12-14',
          before: {
            sessions: 0,
            trainingDays: 0,
            durationMinutes: 0,
            estimatedLoad: 0,
          },
          after: totals,
        },
      ]),
    ).toBe(
      calendarWeekComparisonHash([
        {
          weekStart: '2026-12-14',
          before: {
            sessions: 0,
            trainingDays: 0,
            durationMinutes: 0,
            estimatedLoad: 0,
          },
          after: {
            ...totals,
            durationMinutes: 14540 / 60,
          },
        },
      ]),
    );
  });
});
