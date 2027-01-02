import { describe, expect, it, jest } from '@jest/globals';
import {
  queryTrainingExploration,
  summarizeExploration,
} from '../training-exploration';
import { trainingAggregateTool } from '../tools/trainingAggregate.tool';
import { assertExplorationQuery } from '../training-exploration-validation';
import { buildZoneDistribution } from '../training-zone-distribution';
import {
  buildPlanExecutionPanels,
  plannedStepTotal,
} from '@/api/plan/application/plan-execution-chart';
import { PlanQueryService } from '@/api/plan/application/plan-query.service';
import {
  combineExplorationAxes,
  separateExplorationAxes,
  explorationDomain,
  explorationGeometry,
  formatExplorationValue,
} from '@shared/training-chart-model';
import type {
  ExplorationPanel,
  ExplorationQuery,
} from '@shared/training-exploration';
import type { AiToolContext } from '../tool.types';

const range = { from: '2026-09-01', to: '2026-09-26' };
describe('Training exploration', () => {
  it('uses athlete-local bounds and preserves actual zero and missing power duration points', async () => {
    const getPowerDurationCurvePoints = jest.fn(async () => [
      {
        points: [
          { durationSec: 5, activities: [{ value: 0 }] },
          {
            durationSec: 300,
            activities: [
              { value: 220, activityName: 'Ride', hashId: 'ride-1' },
            ],
          },
          { durationSec: 1200, activities: [] },
        ],
      },
    ]);
    const chart = await queryTrainingExploration(
      {
        session: { user: { id: 'athlete-1' } },
        currentTurnCalendar: { timezone: 'Asia/Shanghai' },
        lang: 'en',
        power: { getPowerDurationCurvePoints },
      } as unknown as AiToolContext,
      {
        source: 'POWER_DURATION',
        from: '2026-09-01',
        to: '2026-09-02',
        sportTypes: ['CYCLING'],
      },
    );
    expect(getPowerDurationCurvePoints).toHaveBeenCalledWith(
      [
        {
          start: '2026-08-31T16:00:00.000Z',
          end: '2026-09-02T15:59:59.999Z',
        },
      ],
      'athlete-1',
      'CYCLING',
    );
    expect(chart.panels[0].series[0].points.map(({ x, y }) => [x, y])).toEqual([
      [5, 0],
      [300, 220],
      [1200, null],
    ]);
    expect(chart.panels[0].series[0].points[1]).toMatchObject({
      activityHashId: 'ride-1',
    });
    expect(chart.provenance.missingCount).toBe(1);
  });

  it('keeps independent heart-rate and pace scales on a shared X axis and can split them back', () => {
    const left: ExplorationPanel = {
      id: 'hr',
      view: 'LINE',
      x: { kind: 'ELAPSED_TIME' },
      y: { kind: 'NUMBER', measure: 'HEART_RATE', unit: 'bpm' },
      series: [
        {
          id: 'a',
          points: [
            { x: 0, y: 140 },
            { x: 20, y: 160 },
          ],
        },
      ],
    };
    const right: ExplorationPanel = {
      ...left,
      id: 'pace',
      y: { kind: 'NUMBER', measure: 'PACE', unit: 's/km', reverse: true },
      series: [
        {
          id: 'a',
          points: [
            { x: 0, y: 420 },
            { x: 20, y: 300 },
          ],
        },
      ],
    };
    const combined = combineExplorationAxes([left, right]);
    const g = explorationGeometry(combined[0], 400);
    expect(g.yd[1]).toBeLessThan(200);
    expect(g.axes[1].ticks.every((v) => v >= 250)).toBe(true);
    expect(g.series[0].points[1].px).toBe(g.series[1].points[1].px);
    expect(g.series[1].points[1].py!).toBeLessThan(g.series[1].points[0].py!);
    expect(separateExplorationAxes(combined).map((p) => p.y.unit)).toEqual([
      'bpm',
      's/km',
    ]);
  });
  it('supports three independent axes and shares scales only for compatible units', () => {
    const p: ExplorationPanel = {
      id: 'hr',
      view: 'LINE',
      x: { kind: 'ELAPSED_TIME' },
      y: { kind: 'NUMBER', measure: 'HEART_RATE', unit: 'bpm' },
      series: [
        {
          id: 'a',
          points: [
            { x: 0, y: 140 },
            { x: 10, y: 160 },
          ],
        },
      ],
    };
    const pace: ExplorationPanel = {
      ...p,
      id: 'pace',
      y: { kind: 'NUMBER', measure: 'PACE', unit: 's/km', reverse: true },
      series: [
        {
          id: 'a',
          points: [
            { x: 0, y: 420 },
            { x: 10, y: 360 },
          ],
        },
      ],
    };
    const elevation: ExplorationPanel = {
      ...p,
      id: 'alt',
      y: { kind: 'NUMBER', measure: 'ELEVATION', unit: 'm' },
      series: [
        {
          id: 'a',
          points: [
            { x: 0, y: 20 },
            { x: 10, y: 30 },
          ],
        },
      ],
    };
    const combined = combineExplorationAxes([p, pace, elevation]);
    const g = explorationGeometry(combined[0], 500);
    expect(g.axes).toHaveLength(3);
    expect(g.axes.map((a) => a.axis.unit)).toEqual(['bpm', 's/km', 'm']);
    expect(g.axes[0].domain[1]).toBeLessThan(g.axes[1].domain[0]);
    expect(g.series[0].points[1].px).toBe(g.series[2].points[1].px);
    expect(new Set(g.series.map((s) => s.color)).size).toBe(3);
    expect(separateExplorationAxes(combined).map((p) => p.y.measure)).toEqual([
      'HEART_RATE',
      'PACE',
      'ELEVATION',
    ]);
    const hrReference: ExplorationPanel = {
      ...p,
      id: 'lthr',
      y: { ...p.y, measure: 'LTHR' },
      series: [
        {
          id: 'a',
          points: [
            { x: 0, y: 175 },
            { x: 10, y: 175 },
          ],
        },
      ],
    };
    const same = combineExplorationAxes([p, hrReference])[0];
    expect(same.extraY).toEqual([]);
    expect(explorationGeometry(same, 400).axes[0].domain[1]).toBeGreaterThan(
      175,
    );
    expect(separateExplorationAxes([same])).toHaveLength(2);
    expect(() =>
      assertExplorationQuery({
        source: 'ACTIVITY_SERIES',
        activityHashIds: ['a'],
        measures: ['HEART_RATE', 'PACE', 'ELEVATION'],
        axisLayout: 'OVERLAY',
      }),
    ).not.toThrow();
    expect(() =>
      assertExplorationQuery({
        source: 'ACTIVITY_SERIES',
        activityHashIds: ['a'],
        measures: ['HEART_RATE'],
        axisLayout: 'OVERLAY',
      }),
    ).toThrow();
  });
  it('pairs body and fitness histories only on recorded same-day buckets', async () => {
    const trainingAggregate = jest
      .fn<(...args: unknown[]) => Promise<unknown>>()
      .mockResolvedValue({
        query: { metricSource: 'ESTIMATED' },
        rows: [
          { label: '2026-09-01', values: { WEIGHT: 73, VO2_MAX: 45 } },
          { label: '2026-09-02', values: { WEIGHT: 72 } },
        ],
        truncated: false,
        coverage: {},
      });
    const ctx = {
      session: { user: { id: 'owner' } },
      lang: 'zh',
      userService: { getPreferredTimezone: async () => 'UTC' },
      coachTools: { trainingAggregate },
    } as unknown as AiToolContext;
    const result = await queryTrainingExploration(ctx, {
      source: 'RELATIONSHIP',
      relationshipBasis: 'METRIC_HISTORY',
      ...range,
      measures: ['WEIGHT', 'VO2_MAX'],
    });
    expect(result.panels[0].series[0].points).toEqual([
      { x: 73, y: 45, label: '2026-09-01' },
    ]);
    expect(result.provenance.missingCount).toBe(1);
    expect(result.notes).toContain('HISTORY_PAIRS');
  });
  it('rejects invalid dates, too-wide scopes, mixed query scopes and unsupported measures', () => {
    const q: ExplorationQuery = {
      source: 'PLAN_EXECUTION',
      ...range,
      measures: ['LOAD'],
    };
    expect(() => assertExplorationQuery(q)).not.toThrow();
    for (const delta of [
      { from: '2026-02-30' },
      { from: '2010-01-01' },
      { activityHashIds: ['a'] },
      { measures: ['HEART_RATE'] },
    ])
      expect(() =>
        assertExplorationQuery({ ...q, ...delta } as ExplorationQuery),
      ).toThrow();
    expect(() =>
      assertExplorationQuery({
        source: 'ACTIVITY_SERIES',
        activityHashIds: ['a', 'b', 'c', 'd'],
        measures: ['HEART_RATE'],
      }),
    ).toThrow();
  });
  it('uses true numeric positions, shared scales, inverse pace, and null path breaks', () => {
    const p: ExplorationPanel = {
      id: 'p',
      view: 'LINE',
      x: { kind: 'ELAPSED_TIME' },
      y: { kind: 'NUMBER', unit: 's/km', reverse: true },
      series: [
        {
          id: 'a',
          points: [
            { x: 0, y: 300 },
            { x: 10, y: null },
            { x: 90, y: 360 },
          ],
        },
        { id: 'b', points: [{ x: 10, y: 400 }] },
      ],
    };
    const g = explorationGeometry(p, 600);
    expect(g.x(90) - g.x(0)).toBeCloseTo(9 * (g.x(10) - g.x(0)));
    expect(g.y(300)).toBeLessThan(g.y(400));
    expect(g.series[0].paths).toHaveLength(2);
    expect(g.yd[1]).toBeGreaterThan(400);
    expect(formatExplorationValue(303, p.y)).toBe('5:03');
    expect(
      explorationDomain({ ...p, view: 'BAR', y: { kind: 'NUMBER' } }, 'y')[0],
    ).toBe(0);
  });
  it('never merges different recorded boundaries or sports and excludes missing zones', () => {
    const zone = (max: number) => ({
      order: 1,
      name: 'Z1',
      min: 0,
      max,
      duration: 600,
    });
    const a = {
      hashId: 'a',
      startTime: new Date('2026-09-10'),
      sportType: 'RUN',
      activityZones: [zone(120)],
    };
    const result = buildZoneDistribution(
      [
        a,
        { ...a, hashId: 'b', activityZones: [zone(130)] },
        { ...a, hashId: 'c', sportType: 'CYCLING' },
        { ...a, hashId: 'd', activityZones: [] },
      ],
      {
        source: 'ZONE_DISTRIBUTION',
        ...range,
        zoneType: 'HEART_RATE',
        zoneUnit: 'PERCENT',
      },
      'UTC',
    );
    expect(result.panels).toHaveLength(3);
    expect(result.missing).toBe(1);
    expect(result.split).toBe(true);
    expect(result.panels.every((p) => p.series[0].points[0].y === 100)).toBe(
      true,
    );
  });
  it('formats PACE zone distribution categories from sec_per_meter without inverting', () => {
    const runResult = buildZoneDistribution(
      [
        {
          hashId: 'run-1',
          startTime: new Date('2026-09-10'),
          sportType: 'RUN',
          activityZones: [
            {
              order: 1,
              name: 'Z1 Easy (E)',
              min: 0.5997,
              max: 0.75217,
              duration: 1800,
            },
            {
              order: 5,
              name: 'Z5 Repetition (R)',
              min: 0.40344,
              max: 0.42265,
              duration: 300,
            },
          ],
        },
      ],
      {
        source: 'ZONE_DISTRIBUTION',
        ...range,
        zoneType: 'PACE',
        zoneUnit: 'MINUTES',
      },
      'UTC',
    );
    expect(runResult.panels).toHaveLength(1);
    expect(runResult.panels[0].x.categories).toEqual([
      'Z1 · 10:00–12:32 min/km',
      'Z5 · 6:43–7:03 min/km',
    ]);

    const swimResult = buildZoneDistribution(
      [
        {
          hashId: 'swim-1',
          startTime: new Date('2026-09-11'),
          sportType: 'SWIM',
          activityZones: [
            {
              order: 1,
              name: 'Z1',
              min: 0.9,
              max: 1.1,
              duration: 1200,
            },
          ],
        },
      ],
      {
        source: 'ZONE_DISTRIBUTION',
        ...range,
        zoneType: 'PACE',
        zoneUnit: 'MINUTES',
      },
      'UTC',
    );
    expect(swimResult.panels[0].x.categories).toEqual([
      'Z1 · 1:30–1:50 min/100m',
    ]);

    // Imperial RUN (min/mi), SWIM (min/100yd), and CYCLING (mph vs km/h)
    const imperialRun = buildZoneDistribution(
      [
        {
          hashId: 'run-imp',
          startTime: new Date('2026-09-10'),
          sportType: 'RUN',
          activityZones: [
            {
              order: 1,
              name: 'Z1 Easy (E)',
              min: 0.5997,
              max: 0.75217,
              duration: 1800,
            },
            {
              order: 5,
              name: 'Z5 Repetition (R)',
              min: 0.40344,
              max: 0.42265,
              duration: 300,
            },
          ],
        },
      ],
      {
        source: 'ZONE_DISTRIBUTION',
        ...range,
        zoneType: 'PACE',
        zoneUnit: 'MINUTES',
      },
      'UTC',
      'IMPERIAL',
    );
    expect(imperialRun.panels[0].x.categories).toEqual([
      'Z1 · 16:05–20:11 min/mi',
      'Z5 · 10:49–11:20 min/mi',
    ]);

    const imperialSwim = buildZoneDistribution(
      [
        {
          hashId: 'swim-imp',
          startTime: new Date('2026-09-11'),
          sportType: 'SWIM',
          activityZones: [
            {
              order: 1,
              name: 'Z1',
              min: 0.9,
              max: 1.1,
              duration: 1200,
            },
          ],
        },
      ],
      {
        source: 'ZONE_DISTRIBUTION',
        ...range,
        zoneType: 'PACE',
        zoneUnit: 'MINUTES',
      },
      'UTC',
      'IMPERIAL',
    );
    expect(imperialSwim.panels[0].x.categories).toEqual([
      'Z1 · 1:22–1:41 min/100yd',
    ]);

    const cyclingMetric = buildZoneDistribution(
      [
        {
          hashId: 'bike-m',
          startTime: new Date('2026-09-12'),
          sportType: 'CYCLING',
          activityZones: [
            { order: 1, name: 'Z1', min: 0.12, max: 0.15, duration: 1800 },
          ],
        },
      ],
      {
        source: 'ZONE_DISTRIBUTION',
        ...range,
        zoneType: 'PACE',
        zoneUnit: 'MINUTES',
      },
      'UTC',
      'METRIC',
    );
    expect(cyclingMetric.panels[0].x.categories).toEqual([
      'Z1 · 24.0–30.0 km/h',
    ]);

    const cyclingImperial = buildZoneDistribution(
      [
        {
          hashId: 'bike-i',
          startTime: new Date('2026-09-12'),
          sportType: 'CYCLING',
          activityZones: [
            { order: 1, name: 'Z1', min: 0.12, max: 0.15, duration: 1800 },
          ],
        },
      ],
      {
        source: 'ZONE_DISTRIBUTION',
        ...range,
        zoneType: 'PACE',
        zoneUnit: 'MINUTES',
      },
      'UTC',
      'IMPERIAL',
    );
    expect(cyclingImperial.panels[0].x.categories).toEqual([
      'Z1 · 14.9–18.6 mph',
    ]);

    // Legacy rows stored in metric lap seconds (raw > 20) are normalized back to sec_per_meter before imperial conversion
    const legacyImperialRun = buildZoneDistribution(
      [
        {
          hashId: 'run-legacy',
          startTime: new Date('2026-09-13'),
          sportType: 'RUN',
          activityZones: [
            { order: 1, name: 'Z1', min: 300, max: 360, duration: 1200 },
          ],
        },
      ],
      {
        source: 'ZONE_DISTRIBUTION',
        ...range,
        zoneType: 'PACE',
        zoneUnit: 'MINUTES',
      },
      'UTC',
      'IMPERIAL',
    );
    // 300s/km -> 482.8s/mi (8:03), 360s/km -> 579.4s/mi (9:39)
    expect(legacyImperialRun.panels[0].x.categories).toEqual([
      'Z1 · 8:03–9:39 min/mi',
    ]);

    const legacyImperialSwim = buildZoneDistribution(
      [
        {
          hashId: 'swim-legacy',
          startTime: new Date('2026-09-13'),
          sportType: 'SWIM',
          activityZones: [
            { order: 1, name: 'Z1', min: 90, max: 110, duration: 1200 },
          ],
        },
      ],
      {
        source: 'ZONE_DISTRIBUTION',
        ...range,
        zoneType: 'PACE',
        zoneUnit: 'MINUTES',
      },
      'UTC',
      'IMPERIAL',
    );
    expect(legacyImperialSwim.panels[0].x.categories).toEqual([
      'Z1 · 1:22–1:41 min/100yd',
    ]);
  });

  it('passes user unitSystem from queryTrainingExploration into ZONE_DISTRIBUTION', async () => {
    const out = await queryTrainingExploration(
      {
        session: { user: { id: 'athlete-imp' } },
        userService: {
          getPreferredTimezone: async () => 'UTC',
          getUnitSystem: async () => 'IMPERIAL',
        },
        activities: {
          findMany: async () => [
            {
              hashId: 'r1',
              activityName: 'Easy Run',
              startTime: new Date('2026-09-10T08:00:00Z'),
              sportType: 'RUN',
              activityZones: [
                {
                  order: 1,
                  name: 'Z1',
                  min: 0.5997,
                  max: 0.75217,
                  duration: 1800,
                },
              ],
            },
          ],
        },
      } as never,
      {
        source: 'ZONE_DISTRIBUTION',
        ...range,
        zoneType: 'PACE',
        zoneUnit: 'MINUTES',
      },
      'UTC',
    );
    expect(out.panels[0].x.categories).toEqual(['Z1 · 16:05–20:11 min/mi']);
  });

  describe('U-35-3: ZONE_DISTRIBUTION effective-window SSOT metadata', () => {
    const createZonePrisma = (args: {
      versions: Array<{
        id: string;
        sportType: string;
        zoneType: string;
        benchmark: string | null;
        zones: unknown;
        rawPayload?: unknown;
        createdAt: Date;
      }>;
      savedSettings: Array<{
        sportType: string;
        zoneType: string;
        benchmark: string | null;
        updatedAt: Date;
        changeSource?: string | null;
        originProvider?: string | null;
        zones: Array<{
          order: number;
          name: string | null;
          min: number | null;
          max: number | null;
        }>;
      }>;
    }) => ({
      userZoneSettingVersion: {
        findMany: jest.fn(
          async (queryArgs: { where?: { sportType?: { in?: string[] } } }) => {
            const allowedSports = queryArgs?.where?.sportType?.in;
            return args.versions.filter(
              (v) => !allowedSports || allowedSports.includes(v.sportType),
            );
          },
        ),
      },
      userProfile: {
        findUnique: jest.fn(async () => ({
          preferredSports: 'RUN,CYCLING',
          loadSources: null,
          heartRateZoneModel: 'KARVONEN',
          paceZoneModel: 'DANIELS',
          powerZoneModel: 'COGGAN',
        })),
      },
      userFitnessMetric: {
        findMany: jest.fn(async () => [
          {
            sport: 'RUN',
            type: 'VO2_MAX',
            source: 'MANUAL',
            value: 45,
            value2: null,
            recordedAt: new Date('2026-12-01T00:00:00.000Z'),
            createdAt: new Date('2026-12-01T00:00:00.000Z'),
          },
          {
            sport: 'UNKNOWN',
            type: 'MAX_HR',
            source: 'MANUAL',
            value: 175,
            value2: null,
            recordedAt: new Date('2026-12-01T00:00:00.000Z'),
            createdAt: new Date('2026-12-01T00:00:00.000Z'),
          },
          {
            sport: 'UNKNOWN',
            type: 'RESTING_HR',
            source: 'MANUAL',
            value: 45,
            value2: null,
            recordedAt: new Date('2026-12-01T00:00:00.000Z'),
            createdAt: new Date('2026-12-01T00:00:00.000Z'),
          },
          {
            sport: 'CYCLING',
            type: 'FTP',
            source: 'MANUAL',
            value: 250,
            value2: null,
            recordedAt: new Date('2026-12-01T00:00:00.000Z'),
            createdAt: new Date('2026-12-01T00:00:00.000Z'),
          },
        ]),
      },
      userZoneSetting: {
        findMany: jest.fn(
          async (queryArgs: {
            where?: { sportType?: string | { in?: string[] } };
          }) => {
            const filter = queryArgs?.where?.sportType;
            return args.savedSettings.filter((s) => {
              if (!filter) return true;
              if (typeof filter === 'string') return s.sportType === filter;
              if (Array.isArray(filter.in))
                return filter.in.includes(s.sportType);
              return true;
            });
          },
        ),
      },
      userSetting: {
        findMany: jest.fn(async () => []),
      },
    });

    const customPaceZones = [
      { order: 1, name: 'Z1', min: 490, max: 566 },
      { order: 2, name: 'Z2', min: 432, max: 490 },
      { order: 3, name: 'Z3', min: 387, max: 432 },
      { order: 4, name: 'Z4', min: 360, max: 387 },
      { order: 5, name: 'Z5', min: 320, max: 360 },
    ];

    const danielsActivityZones = [
      { order: 1, name: 'Z1 Easy', min: 0.455, max: 0.571, duration: 1800 },
      { order: 2, name: 'Z2 Marathon', min: 0.415, max: 0.455, duration: 600 },
    ];

    it('returns activeZoneSetting, effectiveSince, pre-change counts, and ZONE_CONFIG_CHANGED_AFTER_ACTIVITIES when window only has older activities', async () => {
      const effectiveAt = new Date('2027-01-01T19:14:21.805Z');
      const prisma = createZonePrisma({
        versions: [
          {
            id: 'ver-run-custom-1',
            sportType: 'RUN',
            zoneType: 'PACE',
            benchmark: 'CUSTOM',
            zones: customPaceZones,
            createdAt: effectiveAt,
          },
        ],
        savedSettings: [
          {
            sportType: 'RUN',
            zoneType: 'PACE',
            benchmark: 'CUSTOM',
            updatedAt: effectiveAt,
            zones: customPaceZones,
          },
        ],
      });

      const output = await queryTrainingExploration(
        {
          session: { user: { id: 'athlete-zone-1' } },
          lang: 'en',
          prisma,
          userService: {
            getPreferredTimezone: async () => 'UTC',
            getUnitSystem: async () => 'METRIC',
          },
          activities: {
            findMany: async () => [
              {
                hashId: 'act-before-1',
                activityName: 'Morning Run',
                startTime: new Date('2027-01-01T08:55:12.000Z'),
                sportType: 'RUN',
                activityZones: danielsActivityZones,
              },
              {
                hashId: 'act-before-2',
                activityName: 'Earlier Run',
                startTime: new Date('2026-12-30T07:30:00.000Z'),
                sportType: 'RUN',
                activityZones: danielsActivityZones,
              },
            ],
          },
        } as unknown as AiToolContext,
        {
          source: 'ZONE_DISTRIBUTION',
          from: '2026-12-25',
          to: '2027-01-02',
          sportTypes: ['RUN'],
          zoneType: 'PACE',
          zoneUnit: 'MINUTES',
        },
        'UTC',
      );

      expect(output.activeZoneSetting).toMatchObject({
        sportType: 'RUN',
        zoneType: 'PACE',
        source: 'explicit',
        benchmark: 'CUSTOM',
        effectiveSince: '2027-01-01T19:14:21.805Z',
      });
      expect(output.activeZoneSetting?.zones).toHaveLength(5);
      expect(output.activeZoneSetting?.zones[0]).toMatchObject({
        order: 1,
        displayRange: expect.stringContaining('8:10'),
      });
      expect(output.activitiesBeforeEffectiveSince).toBe(2);
      expect(output.activitiesSinceEffectiveSince).toBe(0);
      expect(output.notes).toContain('ZONE_CONFIG_CHANGED_AFTER_ACTIVITIES');

      const summary = summarizeExploration(output);
      expect(summary.activeZoneSetting).toEqual(output.activeZoneSetting);
      expect(summary.activitiesBeforeEffectiveSince).toBe(2);
      expect(summary.activitiesSinceEffectiveSince).toBe(0);
      expect(summary.notes).toContain('ZONE_CONFIG_CHANGED_AFTER_ACTIVITIES');

      const toolSummary = trainingAggregateTool.summarizeForModel!({
        ctx: {} as AiToolContext,
        input: {
          source: 'ZONE_DISTRIBUTION',
          from: '2026-12-25',
          to: '2027-01-02',
          sportTypes: ['RUN'],
          zoneType: 'PACE',
        },
        output,
        maxChars: 8000,
      }) as Record<string, unknown>;
      expect(toolSummary.activeZoneSetting).toEqual(output.activeZoneSetting);
      expect(toolSummary.activitiesBeforeEffectiveSince).toBe(2);
      expect(toolSummary.activitiesSinceEffectiveSince).toBe(0);
    });

    it('counts pre-change and post-change activities accurately when both exist in the window', async () => {
      const effectiveAt = new Date('2026-12-27T20:19:28.000Z');
      const hrrZones = [
        { order: 1, name: 'Z1', min: 50, max: 60 },
        { order: 2, name: 'Z2', min: 60, max: 70 },
        { order: 3, name: 'Z3', min: 70, max: 80 },
        { order: 4, name: 'Z4', min: 80, max: 90 },
        { order: 5, name: 'Z5', min: 90, max: 100 },
      ];
      const prisma = createZonePrisma({
        versions: [
          {
            id: 'ver-hr-1',
            sportType: 'RUN',
            zoneType: 'HEART_RATE',
            benchmark: 'HRR',
            zones: hrrZones,
            createdAt: effectiveAt,
          },
        ],
        savedSettings: [
          {
            sportType: 'RUN',
            zoneType: 'HEART_RATE',
            benchmark: 'HRR',
            updatedAt: effectiveAt,
            zones: hrrZones,
          },
        ],
      });

      const output = await queryTrainingExploration(
        {
          session: { user: { id: 'athlete-zone-2' } },
          lang: 'en',
          prisma,
          userService: {
            getPreferredTimezone: async () => 'UTC',
            getUnitSystem: async () => 'METRIC',
          },
          activities: {
            findMany: async () => [
              {
                hashId: 'act-old-hr',
                activityName: 'Pre-change Run',
                startTime: new Date('2026-12-27T15:17:00.000Z'),
                sportType: 'RUN',
                activityZones: [
                  { order: 1, name: 'Z1', min: 88, max: 105, duration: 900 },
                ],
              },
              {
                hashId: 'act-new-hr-1',
                activityName: 'Post-change Run 1',
                startTime: new Date('2026-12-30T08:00:00.000Z'),
                sportType: 'RUN',
                activityZones: [
                  { order: 1, name: 'Z1', min: 110, max: 123, duration: 1200 },
                ],
              },
              {
                hashId: 'act-new-hr-2',
                activityName: 'Post-change Run 2',
                startTime: new Date('2027-01-01T08:55:00.000Z'),
                sportType: 'RUN',
                activityZones: [
                  { order: 1, name: 'Z1', min: 110, max: 123, duration: 1500 },
                ],
              },
            ],
          },
        } as unknown as AiToolContext,
        {
          source: 'ZONE_DISTRIBUTION',
          from: '2026-12-25',
          to: '2027-01-02',
          sportTypes: ['RUN'],
          zoneType: 'HEART_RATE',
          zoneUnit: 'MINUTES',
        },
        'UTC',
      );

      expect(output.activeZoneSetting?.effectiveSince).toBe(
        '2026-12-27T20:19:28.000Z',
      );
      expect(output.activitiesBeforeEffectiveSince).toBe(1);
      expect(output.activitiesSinceEffectiveSince).toBe(2);
      expect(output.notes).toContain('ZONE_CONFIG_CHANGED_AFTER_ACTIVITIES');
    });

    it('reports zero pre-change activities and omits ZONE_CONFIG_CHANGED_AFTER_ACTIVITIES when effectiveSince is null', async () => {
      const prisma = createZonePrisma({
        versions: [],
        savedSettings: [],
      });

      const output = await queryTrainingExploration(
        {
          session: { user: { id: 'athlete-zone-3' } },
          lang: 'en',
          prisma,
          userService: {
            getPreferredTimezone: async () => 'UTC',
            getUnitSystem: async () => 'METRIC',
          },
          activities: {
            findMany: async () => [
              {
                hashId: 'act-default-1',
                activityName: 'Run 1',
                startTime: new Date('2026-12-28T08:00:00.000Z'),
                sportType: 'RUN',
                activityZones: danielsActivityZones,
              },
              {
                hashId: 'act-default-2',
                activityName: 'Run 2',
                startTime: new Date('2026-12-30T08:00:00.000Z'),
                sportType: 'RUN',
                activityZones: danielsActivityZones,
              },
            ],
          },
        } as unknown as AiToolContext,
        {
          source: 'ZONE_DISTRIBUTION',
          from: '2026-12-25',
          to: '2027-01-02',
          sportTypes: ['RUN'],
          zoneType: 'PACE',
          zoneUnit: 'MINUTES',
        },
        'UTC',
      );

      expect(output.activeZoneSetting?.effectiveSince).toBeNull();
      expect(output.activitiesBeforeEffectiveSince).toBe(0);
      expect(output.activitiesSinceEffectiveSince).toBe(2);
      expect(output.notes).not.toContain(
        'ZONE_CONFIG_CHANGED_AFTER_ACTIVITIES',
      );
    });

    it('counts per-sport effectiveSince accurately in multi-sport queries without miscounting sports with null effectiveSince', async () => {
      const runEffectiveAt = new Date('2026-12-29T12:00:00.000Z');
      const bikeEffectiveAt = new Date('2026-12-20T12:00:00.000Z');
      const bikePowerZones = [
        { order: 1, name: 'Z1', min: 0, max: 140 },
        { order: 2, name: 'Z2', min: 140, max: 190 },
      ];
      const runPowerZones = [
        { order: 1, name: 'Z1', min: 0, max: 200 },
        { order: 2, name: 'Z2', min: 200, max: 260 },
      ];
      const prisma = createZonePrisma({
        versions: [
          {
            id: 'ver-run-pwr',
            sportType: 'RUN',
            zoneType: 'POWER',
            benchmark: 'CUSTOM',
            zones: runPowerZones,
            createdAt: runEffectiveAt,
          },
          {
            id: 'ver-bike-pwr',
            sportType: 'CYCLING',
            zoneType: 'POWER',
            benchmark: 'CUSTOM',
            zones: bikePowerZones,
            createdAt: bikeEffectiveAt,
          },
        ],
        savedSettings: [
          {
            sportType: 'RUN',
            zoneType: 'POWER',
            benchmark: 'CUSTOM',
            updatedAt: runEffectiveAt,
            zones: runPowerZones,
          },
          {
            sportType: 'CYCLING',
            zoneType: 'POWER',
            benchmark: 'CUSTOM',
            updatedAt: bikeEffectiveAt,
            zones: bikePowerZones,
          },
        ],
      });

      const output = await queryTrainingExploration(
        {
          session: { user: { id: 'athlete-zone-4' } },
          lang: 'en',
          prisma,
          userService: {
            getPreferredTimezone: async () => 'UTC',
            getUnitSystem: async () => 'METRIC',
          },
          activities: {
            findMany: async () => [
              {
                hashId: 'run-before',
                activityName: 'Run Before Change',
                startTime: new Date('2026-12-28T08:00:00.000Z'),
                sportType: 'RUN',
                activityZones: [
                  { order: 1, name: 'Z1', min: 0, max: 180, duration: 1200 },
                ],
              },
              {
                hashId: 'run-after',
                activityName: 'Run After Change',
                startTime: new Date('2026-12-30T08:00:00.000Z'),
                sportType: 'RUN',
                activityZones: [
                  { order: 1, name: 'Z1', min: 0, max: 200, duration: 1200 },
                ],
              },
              {
                hashId: 'bike-after',
                activityName: 'Ride After Bike Change',
                startTime: new Date('2026-12-26T08:00:00.000Z'),
                sportType: 'CYCLING',
                activityZones: [
                  { order: 1, name: 'Z1', min: 0, max: 140, duration: 1800 },
                ],
              },
              {
                hashId: 'swim-no-effective',
                activityName: 'Swim Unconfigured',
                startTime: new Date('2026-12-26T10:00:00.000Z'),
                sportType: 'SWIM',
                activityZones: [
                  { order: 1, name: 'Z1', min: 0, max: 100, duration: 900 },
                ],
              },
            ],
          },
        } as unknown as AiToolContext,
        {
          source: 'ZONE_DISTRIBUTION',
          from: '2026-12-25',
          to: '2027-01-02',
          zoneType: 'POWER',
          zoneUnit: 'MINUTES',
        },
        'UTC',
      );

      expect(output.activeZoneSetting).toBeUndefined();
      expect(output.activeZoneSettings).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            sportType: 'RUN',
            zoneType: 'POWER',
            effectiveSince: '2026-12-29T12:00:00.000Z',
          }),
          expect.objectContaining({
            sportType: 'CYCLING',
            zoneType: 'POWER',
            effectiveSince: '2026-12-20T12:00:00.000Z',
          }),
        ]),
      );
      // Only run-before (Dec 28 < Dec 29) is before its sport's effectiveSince;
      // bike-after (Dec 26 >= Dec 20), run-after (Dec 30 >= Dec 29), and swim (effectiveSince=null) are not before.
      expect(output.activitiesBeforeEffectiveSince).toBe(1);
      expect(output.activitiesSinceEffectiveSince).toBe(3);
      expect(output.notes).toContain('ZONE_CONFIG_CHANGED_AFTER_ACTIVITIES');
    });

    it('falls back to UNKNOWN HR effectiveSince when unspecified sportTypes matches RUN plus sportType=null activities', async () => {
      const unknownHrEffectiveAt = new Date('2026-12-28T12:00:00.000Z');
      const hrrZones = [
        { order: 1, name: 'Z1', min: 50, max: 60 },
        { order: 2, name: 'Z2', min: 60, max: 70 },
        { order: 3, name: 'Z3', min: 70, max: 80 },
        { order: 4, name: 'Z4', min: 80, max: 90 },
        { order: 5, name: 'Z5', min: 90, max: 100 },
      ];
      const prisma = createZonePrisma({
        versions: [
          {
            id: 'ver-unknown-hr-1',
            sportType: 'UNKNOWN',
            zoneType: 'HEART_RATE',
            benchmark: 'HRR',
            zones: hrrZones,
            createdAt: unknownHrEffectiveAt,
          },
        ],
        savedSettings: [
          {
            sportType: 'UNKNOWN',
            zoneType: 'HEART_RATE',
            benchmark: 'HRR',
            updatedAt: unknownHrEffectiveAt,
            zones: hrrZones,
          },
        ],
      });

      const output = await queryTrainingExploration(
        {
          session: { user: { id: 'athlete-zone-5' } },
          lang: 'en',
          prisma,
          userService: {
            getPreferredTimezone: async () => 'UTC',
            getUnitSystem: async () => 'METRIC',
          },
          activities: {
            findMany: async () => [
              {
                hashId: 'run-after-hr',
                activityName: 'Post-change Run',
                startTime: new Date('2026-12-30T08:00:00.000Z'),
                sportType: 'RUN',
                activityZones: [
                  { order: 1, name: 'Z1', min: 110, max: 123, duration: 1200 },
                ],
              },
              {
                hashId: 'null-sport-before-hr',
                activityName: 'Pre-change Null-Sport Session',
                startTime: new Date('2026-12-26T08:00:00.000Z'),
                sportType: null,
                activityZones: [
                  { order: 1, name: 'Z1', min: 88, max: 105, duration: 900 },
                ],
              },
            ],
          },
        } as unknown as AiToolContext,
        {
          source: 'ZONE_DISTRIBUTION',
          from: '2026-12-25',
          to: '2027-01-02',
          zoneType: 'HEART_RATE',
          zoneUnit: 'MINUTES',
        },
        'UTC',
      );

      expect(output.activeZoneSetting).toMatchObject({
        sportType: 'RUN',
        zoneType: 'HEART_RATE',
        benchmark: 'HRR',
        effectiveSince: '2026-12-28T12:00:00.000Z',
      });
      // The sportType=null activity on Dec 26 (< Dec 28 UNKNOWN effectiveSince) must be counted in before.
      expect(output.activitiesBeforeEffectiveSince).toBe(1);
      expect(output.activitiesSinceEffectiveSince).toBe(1);
      expect(output.notes).toContain('ZONE_CONFIG_CHANGED_AFTER_ACTIVITIES');
    });
  });
  it('retains null actual values and aggregates only complete buckets', () => {
    const p = buildPlanExecutionPanels(
      [
        {
          id: '1',
          date: '2026-09-01',
          name: 'run',
          planned: { DURATION_MIN: 30 },
          actual: { DURATION_MIN: 28 },
        },
        {
          id: '2',
          date: '2026-09-01',
          name: 'run',
          planned: { DURATION_MIN: 20 },
          actual: { DURATION_MIN: null },
        },
      ],
      {
        source: 'PLAN_EXECUTION',
        ...range,
        measures: ['DURATION_MIN'],
        groupBy: 'DAY',
      },
      (d) => d,
    )[0];
    expect(p.series[0].points[0].y).toBe(50);
    expect(p.series[1].points[0]).toMatchObject({ y: null, coverage: 0.5 });
  });
  it('includes repeat counts but does not present partial time prescriptions as complete', () => {
    const repeat = {
      id: 'r',
      parentId: null,
      stepType: 'REPEAT',
      durationType: 'REPEAT_COUNT',
      durationValue: 4,
      durationUnit: 'COUNT',
    };
    const work = {
      id: 'w',
      parentId: 'r',
      stepType: 'WORK',
      durationType: 'TIME',
      durationValue: 60,
      durationUnit: 'SECONDS',
    };
    expect(plannedStepTotal([repeat, work], 'DURATION_MIN')).toBe(4);
    expect(
      plannedStepTotal(
        [repeat, { ...work, durationType: 'DISTANCE', durationUnit: 'METERS' }],
        'DURATION_MIN',
      ),
    ).toBeNull();
  });
  it('reads owned ready activity pairs with user timezone boundaries and no writes', async () => {
    const findMany = jest
      .fn<(...args: unknown[]) => Promise<unknown>>()
      .mockResolvedValue([
        {
          hashId: 'a',
          activityName: 'Run',
          sportType: 'RUN',
          startTime: new Date('2026-09-01'),
          avgSpeed: 3,
          avgHeartRate: 150,
        },
        {
          hashId: 'b',
          activityName: 'Run',
          sportType: 'RUN',
          startTime: new Date('2026-09-02'),
          avgSpeed: null,
          avgHeartRate: 170,
        },
      ]);
    const ctx = {
      session: { user: { id: 'owner' } },
      lang: 'zh',
      userService: { getPreferredTimezone: async () => 'America/Los_Angeles' },
      activities: { findMany },
    } as unknown as AiToolContext;
    const result = await queryTrainingExploration(ctx, {
      source: 'RELATIONSHIP',
      ...range,
      measures: ['SPEED', 'HEART_RATE'],
    });
    expect(result.panels[0].series[0].points).toEqual([
      expect.objectContaining({ x: 10.8, y: 150 }),
    ]);
    expect(result.provenance).toMatchObject({
      matchedCount: 2,
      missingCount: 1,
    });
    const args = findMany.mock.calls[0][0];
    expect(args).toMatchObject({
      take: 1001,
      where: {
        AND: expect.arrayContaining([
          expect.objectContaining({
            userId: 'owner',
            OR: [
              {
                startTime: expect.objectContaining({
                  gte: new Date('2026-09-01T07:00:00.000Z'),
                }),
              },
            ],
          }),
        ]),
      },
    });
    expect(result.notes).toContain('NOT_CAUSAL');
  });
  it('requires owned PRIMARY links; follows the same actual-load readout as PMC', async () => {
    const findMany = jest
      .fn<(...args: unknown[]) => Promise<unknown>>()
      .mockResolvedValue([
        {
          id: 'w',
          scheduledDate: new Date('2026-09-26'),
          name: 'run',
          plannedDurationSeconds: 1800,
          estimatedLoad: 40,
          steps: [],
          links: [{ activity: { id: 7, timerTime: 1680, distance: 4000 } }],
        },
      ]);
    const batchGetActualLoad = jest
      .fn<(...args: unknown[]) => Promise<unknown>>()
      .mockResolvedValue(new Map([[7, { actualLoad: 35 }]]));
    const service = new PlanQueryService(
      {} as never,
      {} as never,
      { findMany } as never,
      {} as never,
      {} as never,
      { batchGetActualLoad } as never,
    );
    const result = await service.readExecutionChart('owner', {
      source: 'PLAN_EXECUTION',
      ...range,
      measures: ['LOAD', 'DURATION_MIN'],
    });
    expect(result.rows[0].actual).toMatchObject({ LOAD: 35, DURATION_MIN: 28 });
    expect(batchGetActualLoad).toHaveBeenCalledWith([7]);
    expect(findMany.mock.calls[0][0]).toMatchObject({
      where: { userId: 'owner', status: { not: 'MOVED' } },
      include: {
        links: {
          where: {
            role: 'PRIMARY',
            unlinkedAt: null,
            activity: { AND: expect.arrayContaining([{ userId: 'owner' }]) },
          },
        },
      },
    });
  });
});
