import { describe, expect, it } from '@jest/globals';
import { CompetitionImpactFallback } from '../competition-impact-fallback';
import { CompetitionImpactValidator } from '../competition-impact.validator';
import type { CompetitionImpactInput } from '../competition-impact.types';

const FORBIDDEN_SYSTEM_JARGON_RE =
  /日历范围|优先级节点|评估窗口|评估范围|当前影响等级|判断把握|置信度|保守规则|兜底|calendar range|priority node|priority milestone|assessment window|requested scope|training scope|\bscope\b|current impact level|impact level|\bconfidence\b|conservative fallback|rule-based safety fallback/i;

function makeInput(
  overrides: Partial<CompetitionImpactInput> = {},
): CompetitionImpactInput {
  return {
    schemaVersion: 1,
    locale: 'zh',
    anchorDate: '2026-07-01',
    scope: {
      type: 'CALENDAR_RANGE',
      startDate: '2026-09-23',
      endDate: '2026-09-23',
    },
    candidateSelection: {
      startDate: '2026-06-30',
      endDate: '2027-09-22',
      truncated: false,
      totalBeforeLimit: 1,
    },
    events: [
      {
        id: 'race-10k',
        version: 1,
        title: '秋季 10 公里测试跑',
        sportType: 'RUN',
        sportDefinitionCode: null,
        distanceMeters: 10_000,
        startDate: '2026-09-23',
        endDate: null,
        importance: 'MEDIUM',
        goalType: 'FINISH',
        targetTimeSeconds: null,
      },
    ],
    athlete: {
      personalizationReadiness: 'adequate',
      averageWeek: {
        activityCount: 2,
        activeDays: 2,
        totalDurationMin: 60,
        totalDistanceKm: 10,
        totalLoad: 95,
      },
      longestSession: {
        sportType: 'RUN',
        durationMin: 31,
        distanceKm: 5.2,
        date: '2026-06-28',
      },
      recentLoad: {
        ctl: 18,
        atl: 20,
        tsb: -2,
        dailyLoadLast7d: [0, 25, 0, 30, 0, 0, 40],
      },
      dataFreshness: {
        latestActivityAt: '2026-06-28T07:00:00.000Z',
        latestPmcDate: '2026-07-01',
      },
    },
    ...overrides,
  };
}

describe('CompetitionImpactFallback', () => {
  const validator = new CompetitionImpactValidator();

  it('protects a critical marathon three days after the plan ends', () => {
    const input: CompetitionImpactInput = {
      schemaVersion: 1,
      locale: 'en',
      anchorDate: '2026-08-10',
      scope: {
        type: 'PLAN_EXECUTION',
        startDate: '2026-07-01',
        endDate: '2026-08-20',
      },
      candidateSelection: {
        startDate: '2026-04-08',
        endDate: '2027-08-19',
        truncated: false,
        totalBeforeLimit: 1,
      },
      events: [
        {
          id: 'event-1',
          version: 1,
          title: 'Target marathon',
          sportType: 'RUN',
          sportDefinitionCode: null,
          distanceMeters: 42195,
          startDate: '2026-08-23',
          endDate: null,
          importance: 'CRITICAL',
          goalType: 'FINISH',
          targetTimeSeconds: null,
        },
      ],
      athlete: {
        personalizationReadiness: 'none',
        averageWeek: {
          activityCount: 0,
          activeDays: 0,
          totalDurationMin: 0,
          totalDistanceKm: 0,
          totalLoad: 0,
        },
        longestSession: null,
        recentLoad: { ctl: null, atl: null, tsb: null, dailyLoadLast7d: [] },
        dataFreshness: { latestActivityAt: null, latestPmcDate: null },
      },
    };

    const assessment = new CompetitionImpactFallback().build(input);
    expect(() => validator.validate(assessment, input)).not.toThrow();
    expect(assessment.eventAssessments[0]).toMatchObject({
      relevant: true,
      currentImpactLevel: 'CRITICAL',
      riskFlags: ['AI_ASSESSMENT_UNAVAILABLE'],
    });
    expect(assessment.eventAssessments[0].constraints).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'AVOID_LATE_MAKEUP_SESSION' }),
        expect.objectContaining({ type: 'PROTECT_EVENT_DAY' }),
      ]),
    );
    expect(assessment.eventAssessments[0].reasoningSummary).not.toMatch(
      FORBIDDEN_SYSTEM_JARGON_RE,
    );
    expect(assessment.combinedImpact.strategySummary).not.toMatch(
      FORBIDDEN_SYSTEM_JARGON_RE,
    );
  });

  it('flags closely spaced critical events instead of promising two peaks', () => {
    const base = {
      schemaVersion: 1 as const,
      locale: 'en' as const,
      anchorDate: '2026-08-10',
      scope: {
        type: 'PLAN_EXECUTION' as const,
        startDate: '2026-07-01',
        endDate: '2026-09-30',
      },
      candidateSelection: {
        startDate: '2026-04-08',
        endDate: '2027-09-29',
        truncated: false,
        totalBeforeLimit: 2,
      },
      events: [
        {
          id: 'a',
          version: 1,
          title: 'A',
          sportType: 'RUN',
          sportDefinitionCode: null,
          distanceMeters: 42195,
          startDate: '2026-08-23',
          endDate: null,
          importance: 'CRITICAL' as const,
          goalType: 'FINISH',
          targetTimeSeconds: null,
        },
        {
          id: 'b',
          version: 1,
          title: 'B',
          sportType: 'RUN',
          sportDefinitionCode: null,
          distanceMeters: 42195,
          startDate: '2026-09-13',
          endDate: null,
          importance: 'CRITICAL' as const,
          goalType: 'FINISH',
          targetTimeSeconds: null,
        },
      ],
      athlete: {
        personalizationReadiness: 'none' as const,
        averageWeek: {
          activityCount: 0,
          activeDays: 0,
          totalDurationMin: 0,
          totalDistanceKm: 0,
          totalLoad: 0,
        },
        longestSession: null,
        recentLoad: { ctl: null, atl: null, tsb: null, dailyLoadLast7d: [] },
        dataFreshness: { latestActivityAt: null, latestPmcDate: null },
      },
    };
    const assessment = new CompetitionImpactFallback().build(base);
    expect(() => validator.validate(assessment, base)).not.toThrow();
    expect(assessment.combinedImpact.conflicts).toEqual([
      expect.objectContaining({
        eventIds: ['a', 'b'],
        severity: 'CRITICAL',
      }),
    ]);
    expect(assessment.combinedImpact.conflicts[0]?.summary).not.toMatch(
      FORBIDDEN_SYSTEM_JARGON_RE,
    );
  });

  it.each([
    {
      name: 'zh with data, medium priority, far race (12w)',
      input: makeInput({ locale: 'zh' }),
      expectedPatterns: [/2\s*次/, /31\s*分钟/, /12\s*周/, /减量|恢复/],
    },
    {
      name: 'zh without data, high priority, mid race (5w)',
      input: makeInput({
        locale: 'zh',
        scope: {
          type: 'CALENDAR_RANGE',
          startDate: '2026-08-05',
          endDate: '2026-08-05',
        },
        events: [
          {
            ...makeInput().events[0],
            startDate: '2026-08-05',
            importance: 'HIGH',
            distanceMeters: 21_097,
          },
        ],
        athlete: {
          personalizationReadiness: 'none',
          averageWeek: {
            activityCount: 0,
            activeDays: 0,
            totalDurationMin: 0,
            totalDistanceKm: 0,
            totalLoad: 0,
          },
          longestSession: null,
          recentLoad: { ctl: null, atl: null, tsb: null, dailyLoadLast7d: [] },
          dataFreshness: { latestActivityAt: null, latestPmcDate: null },
        },
      }),
      expectedPatterns: [/5\s*周/, /恢复/],
    },
    {
      name: 'en with data, low priority, near race (10d)',
      input: makeInput({
        locale: 'en',
        scope: {
          type: 'CALENDAR_RANGE',
          startDate: '2026-07-11',
          endDate: '2026-07-11',
        },
        events: [
          {
            ...makeInput().events[0],
            title: 'Local 10K Tune-up',
            startDate: '2026-07-11',
            importance: 'LOW',
            distanceMeters: 10_000,
          },
        ],
      }),
      expectedPatterns: [/2/, /31/, /recovery/i],
    },
    {
      name: 'en without data, critical priority, far race (16w)',
      input: makeInput({
        locale: 'en',
        scope: {
          type: 'CALENDAR_RANGE',
          startDate: '2026-10-21',
          endDate: '2026-10-21',
        },
        events: [
          {
            ...makeInput().events[0],
            title: 'Autumn Marathon',
            startDate: '2026-10-21',
            importance: 'CRITICAL',
            distanceMeters: 42_195,
          },
        ],
        athlete: {
          personalizationReadiness: 'none',
          averageWeek: {
            activityCount: 0,
            activeDays: 0,
            totalDurationMin: 0,
            totalDistanceKm: 0,
            totalLoad: 0,
          },
          longestSession: null,
          recentLoad: { ctl: null, atl: null, tsb: null, dailyLoadLast7d: [] },
          dataFreshness: { latestActivityAt: null, latestPmcDate: null },
        },
      }),
      expectedPatterns: [/16\s*weeks/i, /taper/i, /recovery/i],
    },
    {
      name: 'zh-hant with data, far race',
      input: makeInput({ locale: 'zh-hant' }),
      expectedPatterns: [/12\s*週/, /恢復/],
    },
    {
      name: 'irrelevant event outside planning range in zh & en',
      input: makeInput({
        locale: 'zh',
        scope: {
          type: 'DAY_DECISION',
          startDate: '2026-07-01',
          endDate: '2026-07-01',
        },
        events: [
          {
            ...makeInput().events[0],
            startDate: '2027-03-01',
            importance: 'LOW',
          },
        ],
      }),
      expectedPatterns: [/有氧|基础/],
    },
  ])(
    'produces natural coach-voice assessment without system jargon: $name',
    ({ input: scenarioInput, expectedPatterns }) => {
      const result = new CompetitionImpactFallback().build(scenarioInput);
      expect(() => validator.validate(result, scenarioInput)).not.toThrow();

      const item = result.eventAssessments[0];
      expect(item).toBeDefined();
      expect(item.reasoningSummary).not.toMatch(FORBIDDEN_SYSTEM_JARGON_RE);
      expect(result.combinedImpact.strategySummary).not.toMatch(
        FORBIDDEN_SYSTEM_JARGON_RE,
      );
      for (const assumption of item.assumptions) {
        expect(assumption).not.toMatch(FORBIDDEN_SYSTEM_JARGON_RE);
      }
      for (const pattern of expectedPatterns) {
        expect(item.reasoningSummary).toMatch(pattern);
      }
    },
  );

  it('never duplicates 赛前/賽前 across all importance x horizon combinations in zh and zh-hant', () => {
    const locales = ['zh', 'zh-hant'] as const;
    const importances = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
    const offsets = [3, 10, 21, 35, 60, 120] as const;

    for (const locale of locales) {
      for (const importance of importances) {
        for (const offsetDays of offsets) {
          const eventDate = new Date(Date.UTC(2026, 6, 1 + offsetDays))
            .toISOString()
            .slice(0, 10);
          const scenario = makeInput({
            locale,
            scope: {
              type: 'CALENDAR_RANGE',
              startDate: eventDate,
              endDate: eventDate,
            },
            events: [
              {
                ...makeInput().events[0],
                startDate: eventDate,
                importance,
              },
            ],
          });
          const result = new CompetitionImpactFallback().build(scenario);
          expect(() => validator.validate(result, scenario)).not.toThrow();
          expect(result.eventAssessments[0].reasoningSummary).not.toMatch(
            /赛前\s*赛前|賽前\s*賽前/,
          );
          expect(result.eventAssessments[0].reasoningSummary).not.toMatch(
            FORBIDDEN_SYSTEM_JARGON_RE,
          );
        }
      }
    }
  });

  it.each([
    {
      locale: 'zh' as const,
      offsetDays: -3,
      expectMatch: /结束\s*3\s*天|恢复/,
    },
    {
      locale: 'zh' as const,
      offsetDays: -1,
      expectMatch: /结束\s*1\s*天|恢复/,
    },
    {
      locale: 'zh-hant' as const,
      offsetDays: -3,
      expectMatch: /結束\s*3\s*天|恢復/,
    },
    { locale: 'en' as const, offsetDays: -3, expectMatch: /3 days ago/i },
    { locale: 'en' as const, offsetDays: -1, expectMatch: /1 day ago/i },
  ])(
    'uses dedicated post-race recovery copy when daysUntil < 0 ($locale, offset=$offsetDays)',
    ({ locale, offsetDays, expectMatch }) => {
      const eventDate = new Date(Date.UTC(2026, 6, 1 + offsetDays))
        .toISOString()
        .slice(0, 10);
      const scenario = makeInput({
        locale,
        scope: {
          type: 'CALENDAR_RANGE',
          startDate: eventDate,
          endDate: eventDate,
        },
        events: [
          {
            ...makeInput().events[0],
            startDate: eventDate,
            importance: 'HIGH',
          },
        ],
      });
      const result = new CompetitionImpactFallback().build(scenario);
      expect(() => validator.validate(result, scenario)).not.toThrow();
      const summary = result.eventAssessments[0].reasoningSummary;
      expect(summary).toMatch(expectMatch);
      expect(summary).not.toMatch(
        /站上起点|站上起點|就在眼前|start line|around the corner|\b1\s+(days|weeks)\b/i,
      );
      expect(summary).not.toMatch(FORBIDDEN_SYSTEM_JARGON_RE);
    },
  );

  it.each(['zh', 'zh-hant', 'en'] as const)(
    'uses race-day copy when daysUntil === 0 (%s)',
    (locale) => {
      const scenario = makeInput({
        locale,
        scope: {
          type: 'CALENDAR_RANGE',
          startDate: '2026-07-01',
          endDate: '2026-07-01',
        },
        events: [
          {
            ...makeInput().events[0],
            startDate: '2026-07-01',
            importance: 'HIGH',
          },
        ],
      });
      const result = new CompetitionImpactFallback().build(scenario);
      expect(() => validator.validate(result, scenario)).not.toThrow();
      const summary = result.eventAssessments[0].reasoningSummary;
      expect(summary).not.toMatch(
        /站上起点|站上起點|就在眼前|around the corner/i,
      );
      expect(summary).not.toMatch(FORBIDDEN_SYSTEM_JARGON_RE);
    },
  );

  it('uses singular English units when daysUntil === 1 and avoids 1 days/weeks anywhere', () => {
    const scenario = makeInput({
      locale: 'en',
      scope: {
        type: 'CALENDAR_RANGE',
        startDate: '2026-07-02',
        endDate: '2026-07-02',
      },
      events: [
        {
          ...makeInput().events[0],
          startDate: '2026-07-02',
          importance: 'MEDIUM',
        },
      ],
      athlete: {
        ...makeInput().athlete,
        averageWeek: {
          ...makeInput().athlete.averageWeek,
          activityCount: 1,
        },
      },
    });
    const result = new CompetitionImpactFallback().build(scenario);
    expect(() => validator.validate(result, scenario)).not.toThrow();
    const summary = result.eventAssessments[0].reasoningSummary;
    expect(summary).toMatch(/\b1 day\b/);
    expect(summary).not.toMatch(/\b1\s+(days|weeks|sessions)\b/i);
  });

  it('never labels non-RUN 42.195km cycling as marathon and avoids redundant marathon+running phrasing for RUN', () => {
    for (const locale of ['zh', 'zh-hant', 'en'] as const) {
      const cycling = makeInput({
        locale,
        events: [
          {
            ...makeInput().events[0],
            sportType: 'CYCLING',
            distanceMeters: 42_195,
          },
        ],
      });
      const cyclingRes = new CompetitionImpactFallback().build(cycling);
      expect(() => validator.validate(cyclingRes, cycling)).not.toThrow();
      expect(cyclingRes.eventAssessments[0].reasoningSummary).not.toMatch(
        /马拉松|馬拉松|marathon/i,
      );

      for (const distanceMeters of [21_097, 42_195]) {
        const run = makeInput({
          locale,
          events: [
            {
              ...makeInput().events[0],
              sportType: 'RUN',
              distanceMeters,
            },
          ],
        });
        const runRes = new CompetitionImpactFallback().build(run);
        expect(() => validator.validate(runRes, run)).not.toThrow();
        const runSummary = runRes.eventAssessments[0].reasoningSummary;
        expect(runSummary).toMatch(/马拉松|馬拉松|marathon/i);
        expect(runSummary).not.toMatch(
          /马拉松跑步比赛|馬拉松跑步賽事|marathon\s+race/i,
        );
      }
    }
  });

  it('never leaks running-specific wording (跑量/跑稳) for non-RUN sports across horizons and baselines', () => {
    const sports = ['CYCLING', 'SWIM', 'STRENGTH'] as const;
    for (const sportType of sports) {
      for (const locale of ['zh', 'zh-hant'] as const) {
        // Mid horizon with no baseline (previously emitted 跑稳)
        const midNoData = makeInput({
          locale,
          scope: {
            type: 'CALENDAR_RANGE',
            startDate: '2026-08-05',
            endDate: '2026-08-05',
          },
          events: [
            {
              ...makeInput().events[0],
              sportType,
              startDate: '2026-08-05',
              distanceMeters: 40_000,
            },
          ],
          athlete: {
            personalizationReadiness: 'none',
            averageWeek: {
              activityCount: 0,
              activeDays: 0,
              totalDurationMin: 0,
              totalDistanceKm: 0,
              totalLoad: 0,
            },
            longestSession: null,
            recentLoad: {
              ctl: null,
              atl: null,
              tsb: null,
              dailyLoadLast7d: [],
            },
            dataFreshness: { latestActivityAt: null, latestPmcDate: null },
          },
        });
        const midRes = new CompetitionImpactFallback().build(midNoData);
        expect(() => validator.validate(midRes, midNoData)).not.toThrow();
        expect(midRes.eventAssessments[0].reasoningSummary).not.toMatch(
          /跑量|跑稳|跑穩/,
        );

        // Far horizon with strong baseline (previously emitted 有氧跑量)
        const farStrong = makeInput({
          locale,
          events: [
            {
              ...makeInput().events[0],
              sportType,
              distanceMeters: 40_000,
            },
          ],
          athlete: {
            ...makeInput().athlete,
            longestSession: {
              sportType,
              durationMin: 180,
              distanceKm: 60,
              date: '2026-06-28',
            },
          },
        });
        const farRes = new CompetitionImpactFallback().build(farStrong);
        expect(() => validator.validate(farRes, farStrong)).not.toThrow();
        expect(farRes.eventAssessments[0].reasoningSummary).not.toMatch(
          /跑量|跑稳|跑穩/,
        );
      }
    }
  });
});
