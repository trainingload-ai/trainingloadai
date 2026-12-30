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
});
