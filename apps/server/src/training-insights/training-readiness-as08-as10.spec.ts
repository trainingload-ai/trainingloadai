import { describe, expect, it, jest } from '@jest/globals';
import {
  normalizeReadinessSportType,
  TrainingInsightQueryService,
} from './training-insight-query.service';
import { trainingReadinessTool } from '@/api/ai/core/tools/trainingReadiness.tool';
import { projectTrainingReadinessCard } from '@/api/ai/core/coach-metric-card-projector';

describe('AS08 / AS09 / AS10: Training readiness thresholds, sport aliases, and observation dates', () => {
  it('AS09: maps cycle/bike/run/swim aliases to canonical SportType and rejects unknown non-empty sport filters', async () => {
    expect(normalizeReadinessSportType(undefined)).toBeUndefined();
    expect(normalizeReadinessSportType('')).toBeUndefined();
    expect(normalizeReadinessSportType('all')).toBeUndefined();
    expect(normalizeReadinessSportType('run')).toBe('RUN');
    expect(normalizeReadinessSportType('cycle')).toBe('CYCLING');
    expect(normalizeReadinessSportType('CYCLING')).toBe('CYCLING');
    expect(normalizeReadinessSportType('bike')).toBe('CYCLING');
    expect(normalizeReadinessSportType('swim')).toBe('SWIM');
    expect(() => normalizeReadinessSportType('rowing')).toThrow(
      'Unsupported sportType',
    );

    const row = {
      date: new Date('2026-12-13T00:00:00Z'),
      dailyValue: 120,
      runningValue: 80,
      cyclingValue: 30,
      swimmingValue: 10,
      ATL: 60,
      CTL: 50,
      TSB: -10,
    };
    const getRecentActivitiesForAi = jest.fn(async () => []);
    const listWorkoutsForMcp = jest.fn(async () => []);
    const service = new TrainingInsightQueryService(
      { listRange: jest.fn(async () => [row]) } as never,
      { getRecentActivitiesForAi } as never,
      { listWorkoutsForMcp } as never,
      {
        bodyMetrics: () => ({
          findFirst: jest.fn(async () => ({ value: 'UTC' })),
        }),
        getPreferredCalendarWeekStart: jest.fn(async () => 'monday'),
      } as never,
    );

    const runSnap = await service.getSnapshot({
      userId: 'u-1',
      asOf: '2026-12-13',
      sportType: 'run',
    });
    expect(runSnap.sportType).toBe('RUN');
    expect(runSnap.loadField).toBe('runningValue');
    expect(runSnap.windows.last7.totalLoad).toBe(80);

    const cycleSnap = await service.getSnapshot({
      userId: 'u-1',
      asOf: '2026-12-13',
      sportType: 'cycle',
    });
    expect(cycleSnap.sportType).toBe('CYCLING');
    expect(cycleSnap.loadField).toBe('cyclingValue');
    expect(cycleSnap.windows.last7.totalLoad).toBe(30);
    expect(getRecentActivitiesForAi).toHaveBeenLastCalledWith(
      expect.objectContaining({ sportType: 'CYCLING' }),
    );
    expect(listWorkoutsForMcp).toHaveBeenLastCalledWith(
      expect.objectContaining({ sportType: 'CYCLING' }),
    );

    const swimSnap = await service.getSnapshot({
      userId: 'u-1',
      asOf: '2026-12-13',
      sportType: 'swim',
    });
    expect(swimSnap.windows.last7.totalLoad).toBe(10);

    const allSnap = await service.getSnapshot({
      userId: 'u-1',
      asOf: '2026-12-13',
    });
    expect(allSnap.loadField).toBe('dailyValue');
    expect(allSnap.windows.last7.totalLoad).toBe(120);

    // Tool input validation rejects unknown sportType
    await expect(
      trainingReadinessTool.validateInput!({} as never, {
        sportType: 'invalid_sport',
      }),
    ).resolves.toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    await expect(
      trainingReadinessTool.validateInput!({} as never, { sportType: 'cycle' }),
    ).resolves.toEqual({ ok: true });
  });

  it('AS08: projects exact ACWR boundary tones consistently with shared fitness-thresholds', () => {
    const base = {
      asOf: '2026-12-13',
      latestAvailableDate: '2026-12-13',
      windows: {
        last7: { totalLoad: 300, activeDays: 5 },
        last28: { totalLoad: 1200, activeDays: 20 },
      },
    };
    const at130 = projectTrainingReadinessCard({
      output: { ...base, current: { ATL: 65, CTL: 50, TSB: -15, AC_ratio: 1.3 } },
      lang: 'zh',
      observedAt: '2026-12-13T00:00:00Z',
    });
    expect(at130.body).toHaveProperty('gauge.statusTone', 'optimal');

    const at150 = projectTrainingReadinessCard({
      output: { ...base, current: { ATL: 75, CTL: 50, TSB: -25, AC_ratio: 1.5 } },
      lang: 'zh',
      observedAt: '2026-12-13T00:00:00Z',
    });
    expect(at150.body).toHaveProperty('gauge.statusTone', 'warning');

    const at151 = projectTrainingReadinessCard({
      output: { ...base, current: { ATL: 75.5, CTL: 50, TSB: -25.5, AC_ratio: 1.51 } },
      lang: 'zh',
      observedAt: '2026-12-13T00:00:00Z',
    });
    expect(at151.body).toHaveProperty('gauge.statusTone', 'danger');
  });

  it('AS10: annotates actual observation date and stops calling stale (>7d) PMC snapshots current', () => {
    const staleCard = projectTrainingReadinessCard({
      output: {
        asOf: '2026-12-13',
        latestAvailableDate: '2026-11-11',
        current: { ATL: 65, CTL: 50, TSB: -15, AC_ratio: 1.3 },
        windows: {
          last7: { totalLoad: 0, activeDays: 0 },
          last28: { totalLoad: 0, activeDays: 0 },
        },
      },
      lang: 'zh',
      observedAt: '2026-12-13T10:00:00Z',
    });
    expect(staleCard.title).not.toContain('当前');
    expect(staleCard.title).toContain('历史');
    expect(staleCard.subtitle).toContain('2026-11-11');
    expect(staleCard.subtitle).toContain('32');

    const sameDayCard = projectTrainingReadinessCard({
      output: {
        asOf: '2026-12-13',
        latestAvailableDate: '2026-12-13',
        current: { ATL: 65, CTL: 50, TSB: -15, AC_ratio: 1.3 },
        windows: {
          last7: { totalLoad: 300, activeDays: 5 },
          last28: { totalLoad: 1200, activeDays: 20 },
        },
      },
      lang: 'zh',
      observedAt: '2026-12-13T10:00:00Z',
    });
    expect(sameDayCard.title).toContain('当前');
    expect(sameDayCard.subtitle).toContain('2026-12-13');

    const noDataCard = projectTrainingReadinessCard({
      output: {
        asOf: '2026-12-13',
        latestAvailableDate: undefined,
        current: {},
        windows: {
          last7: { totalLoad: 0, activeDays: 0 },
          last28: { totalLoad: 0, activeDays: 0 },
        },
      },
      lang: 'zh',
      observedAt: '2026-12-13T10:00:00Z',
    });
    expect(noDataCard.title).not.toContain('当前');
    expect(noDataCard.subtitle).toContain('暂无');

    const summary = trainingReadinessTool.summarizeForModel!({
      input: { presentCard: true },
      output: {
        asOf: '2026-12-13',
        loadField: 'dailyValue',
        latestAvailableDate: '2026-11-11',
        current: { ATL: 65, CTL: 50, TSB: -15, AC_ratio: 1.3 },
        windows: {
          last7: { totalLoad: 0, avgDailyLoad: 0, activeDays: 0 },
          last14: { totalLoad: 0, avgDailyLoad: 0, activeDays: 0 },
          last28: { totalLoad: 0, avgDailyLoad: 0, activeDays: 0 },
        },
        deltas: { load7VsPrev7: 0, load14VsPrev14: 0, load28VsPrev28: 0 },
        week: { currentLoad: 0, previousLoad: 0, delta: 0 },
        recentActivities: [],
        metricCard: staleCard,
      },
    } as never);
    expect(summary).toMatchObject({
      observationDate: '2026-11-11',
      observationAgeDays: 32,
      isStaleObservation: true,
    });
  });
});
