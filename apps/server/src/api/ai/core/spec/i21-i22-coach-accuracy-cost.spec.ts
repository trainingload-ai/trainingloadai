import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, jest } from '@jest/globals';
import {
  MetricSource,
  PaceZoneModel,
  SportType,
  UserFitnessMetricType,
  ZoneBase,
  ZoneType,
} from '@prisma/client';
import { MockLanguageModelV3, convertArrayToReadableStream } from 'ai/test';
import { formatFitnessMetricDisplay } from '@shared/fitness-metric-display';
import {
  COACH_STEP_BUDGET_EXHAUSTED_ERROR_CODE,
  coachTurnErrorReason,
  isCoachModelUnavailableErrorCode,
  canRetryCoachTurnError,
} from '@shared/coach-turn-error';
import { previewZonesWithProposedMetric } from '@/api/user/resolved-zones.query';
import { metricProposeMutationTool } from '../tools/mutationUserFitnessMetric.tool';
import { buildActivityTrainingDataset } from '../training-analytics';
import { trainingAggregateTool } from '../tools/trainingAggregate.tool';
import { docsGetTool } from '../tools/docsGet.tool';
import { docsSearchTool } from '../tools/docsSearch.tool';
import { bestsSummaryTool } from '../tools/bestsSummary.tool';
import { activitySearchTool } from '../tools/activitySearch.tool';
import { buildCoachSystemPrompt } from '../coach.prompt';
import {
  detectNoProgressReadLoop,
  detectRepeatedToolFailureLoop,
  streamCoachAnswer,
} from '../tool-loop-agent.runtime';
import {
  buildDocsServiceUnavailableResult,
  DocsServiceUnavailableError,
} from '../docs-index';
import { CoachClientOutputGuard } from '../coach-client-output-guard';
import type { AiToolContext, AiToolDef } from '../tool.types';
import type { CoachQueryYield } from '../coach-query-yield';

let mockModel: MockLanguageModelV3;

jest.mock('../coach-upstream.adapter', () => ({
  ...jest.requireActual<typeof import('../coach-upstream.adapter')>(
    '../coach-upstream.adapter',
  ),
  getCoachModel: () => 'test-deepseek-model',
  getCoachUpstreamProvider: () => 'deepseek',
  createCoachLanguageModel: () => mockModel,
  getCoachBaseUrlForLog: () => 'test-deepseek',
}));

const USAGE = {
  inputTokens: { total: 120, noCache: 120, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 30, text: 30, reasoning: 0 },
};

type StreamChunk =
  Awaited<
    ReturnType<MockLanguageModelV3['doStream']>
  >['stream'] extends ReadableStream<infer T>
    ? T
    : never;

function makeBaseCtx(overrides: Partial<AiToolContext> = {}): AiToolContext {
  return {
    signal: new AbortController().signal,
    lang: 'en',
    session: { user: { id: 'u_eval_1' } },
    currentTurnStartedAt: new Date('2026-12-28T08:00:00Z'),
    currentTurnCalendar: { date: '2026-12-28', timezone: 'Asia/Shanghai' },
    userService: {
      getPreferredTimezone: async () => 'Asia/Shanghai',
      getPreferredCalendarWeekStart: async () => 'monday',
      getUnitSystem: async () => 'METRIC',
      listRecordedFitnessMetricSports: async () => [SportType.RUN],
    },
    i18n: {
      t: (key: string) => key,
    },
    ...overrides,
  } as unknown as AiToolContext;
}

describe('I-21A: Unified fitness metric formatting and real projectedZones', () => {
  it('formats all metric types cleanly with zero 16-digit float leaks and hides redundant TP.value2', () => {
    expect(
      formatFitnessMetricDisplay('TP', 3.421978881420077, 292.2285714355469, {
        sportType: 'RUN',
      }),
    ).toBe('4:52/km');
    expect(
      formatFitnessMetricDisplay('TP', 3.5714, null, { sportType: 'RUN' }),
    ).toBe('4:40/km');
    expect(
      formatFitnessMetricDisplay('TP', 3.5714, null, {
        sportType: 'RUN',
        includeSpeedMps: true,
      }),
    ).toBe('4:40/km (3.57 m/s)');
    expect(
      formatFitnessMetricDisplay('TP', 3.5714, null, {
        sportType: 'RUN',
        unitSystem: 'IMPERIAL',
      }),
    ).toBe('7:31/mi');
    expect(
      formatFitnessMetricDisplay('TP', 1.0, null, { sportType: 'SWIM' }),
    ).toBe('1:40/100m');
    expect(
      formatFitnessMetricDisplay('CS', 3.6363636, 180.4, { sportType: 'RUN' }),
    ).toBe("4:35/km (D' 180 m)");
    expect(
      formatFitnessMetricDisplay('AET_PACE', 312.6, null, { sportType: 'RUN' }),
    ).toBe('5:13/km');
    expect(formatFitnessMetricDisplay('VO2_MAX', 54.123456789, null)).toBe(
      '54.1 ml/kg/min',
    );
    expect(formatFitnessMetricDisplay('LTHR', 168.49, null)).toBe('168 bpm');
    expect(formatFitnessMetricDisplay('MAX_HR', 192.6, null)).toBe('193 bpm');
    expect(formatFitnessMetricDisplay('RESTING_HR', 48.2, null)).toBe('48 bpm');
    expect(formatFitnessMetricDisplay('AET_HR', 146.7, null)).toBe('147 bpm');
    expect(formatFitnessMetricDisplay('FTP', 265.4, null)).toBe('265 W');
    expect(formatFitnessMetricDisplay('P_MAX', 1050.8, null)).toBe('1051 W');
    expect(formatFitnessMetricDisplay('CP', 265.2, 18500)).toBe(
      "265 W (W' 18.5 kJ)",
    );
    expect(formatFitnessMetricDisplay('W_PRIME', 18500)).toBe('18.5 kJ');
  });

  it('recomputes real projectedZones for RUN TP and reports willRecalculate=false for explicit fixed custom zones', async () => {
    const emptyTx = {} as never;
    const baseRecordedAt = new Date('2026-12-01T00:00:00.000Z');
    const existingTp = {
      sport: SportType.RUN,
      type: UserFitnessMetricType.TP,
      source: MetricSource.AUTO,
      value: 3.421978881420077,
      value2: 292.2285714355469,
      recordedAt: baseRecordedAt,
      createdAt: baseRecordedAt,
    };

    // Case 1: Dynamic TP-based pace zones (Friel model) -> recalculates accurately
    const dynamicPreview = await previewZonesWithProposedMetric(
      emptyTx,
      'u_eval_1',
      {
        metricType: UserFitnessMetricType.TP,
        sportType: SportType.RUN,
        action: 'UPSERT',
        value: 3.5714,
        effectiveDate: '2026-12-28',
      },
      {
        base: { paceZoneModel: PaceZoneModel.FRIEL },
        fitnessMetrics: [existingTp],
        savedSettings: [],
        unitSystem: 'METRIC',
      },
    );
    expect(dynamicPreview).not.toBeNull();
    expect(dynamicPreview!.willRecalculate).toBe(true);
    expect(dynamicPreview!.benchmark).toBe(ZoneBase.TP);
    expect(dynamicPreview!.projectedZones).toHaveLength(5);
    expect(dynamicPreview!.projectedZones[0].displayRange).not.toBe(
      dynamicPreview!.currentZones[0].displayRange,
    );
    // Ensure all pace zones are formatted human ranges and never inverted/hallucinated faster than TP by 30s
    const z4 = dynamicPreview!.projectedZones.find((z) => z.level === 4);
    expect(z4?.displayRange).toMatch(/^\d+:\d{2}–\d+:\d{2}\/km$/);

    // Case 2: Explicit fixed CUSTOM zones -> willRecalculate: false
    const customPreview = await previewZonesWithProposedMetric(
      emptyTx,
      'u_eval_1',
      {
        metricType: UserFitnessMetricType.TP,
        sportType: SportType.RUN,
        action: 'UPSERT',
        value: 3.5714,
        effectiveDate: '2026-12-28',
      },
      {
        base: { paceZoneModel: PaceZoneModel.FRIEL },
        fitnessMetrics: [existingTp],
        savedSettings: [
          {
            sportType: SportType.RUN,
            zoneType: ZoneType.PACE,
            benchmark: ZoneBase.CUSTOM,
            updatedAt: new Date('2026-12-10T00:00:00.000Z'),
            changeSource: 'USER',
            originProvider: null,
            zones: [
              { order: 1, name: 'Z1', min: 0.33, max: 0.38 },
              { order: 2, name: 'Z2', min: 0.3, max: 0.33 },
              { order: 3, name: 'Z3', min: 0.28, max: 0.3 },
              { order: 4, name: 'Z4', min: 0.26, max: 0.28 },
              { order: 5, name: 'Z5', min: 0.22, max: 0.26 },
            ],
          },
        ],
        unitSystem: 'METRIC',
      },
    );
    expect(customPreview).not.toBeNull();
    expect(customPreview!.willRecalculate).toBe(false);
    expect(customPreview!.reason).toBe('EXPLICIT_FIXED_ZONES');
  });

  it('T-21-1: metric.propose_mutation formats summary cleanly, hides legacy value2, and returns projectedZones', async () => {
    const createProposal = jest.fn(async (args: Record<string, unknown>) => ({
      id: 'prop-tp-1',
      category: 'metrics',
      decisionType: 'ENTITY_FITNESS_METRIC_MUTATION',
      state: 'PROPOSED',
      summary: args.summary,
      rationale: args.rationale,
      payload: args.payload,
      createdAt: '2026-12-28T08:00:00.000Z',
    }));

    const prismaMock = {
      userProfile: {
        findUnique: async () => ({
          preferredSports: 'RUN',
          loadSources: 'PACE,HEART_RATE',
          heartRateZoneModel: 'MHR',
          paceZoneModel: PaceZoneModel.FRIEL,
          powerZoneModel: 'FRIEL',
        }),
      },
      userFitnessMetric: {
        findMany: async () => [
          {
            sport: SportType.RUN,
            type: UserFitnessMetricType.TP,
            source: MetricSource.AUTO,
            value: 3.421978881420077,
            value2: 292.2285714355469,
            recordedAt: new Date('2026-12-20T00:00:00.000Z'),
            createdAt: new Date('2026-12-20T00:00:00.000Z'),
          },
        ],
      },
      userZoneSetting: {
        findMany: async () => [],
      },
      userSetting: {
        findMany: async () => [{ category: 'UNIT_SYSTEM', value: 'METRIC' }],
      },
    };

    const ctx = makeBaseCtx({
      currentUserPrompt: '把我的跑步阈值配速从 4:52/km 改到 4:40/km',
      prisma: prismaMock as never,
      pendingProposals: { createProposal } as never,
      users: {
        fitnessMetrics: () => ({
          findFirst: async ({ where }: { where: { source?: MetricSource } }) =>
            where.source === MetricSource.MANUAL
              ? null
              : {
                  value: 3.421978881420077,
                  value2: 292.2285714355469,
                },
        }),
      } as never,
    });

    const out = await metricProposeMutationTool.execute(ctx, {
      metricType: 'TP',
      sportType: 'RUN',
      value: 3.5714,
      effectiveDate: '2026-12-28',
    });

    expect(out.formattedBefore).toBe('4:52/km');
    expect(out.formattedAfter).toBe('4:40/km');
    expect(out.proposal.summary).toContain('4:52/km → 4:40/km');
    expect(out.proposal.summary).not.toContain('3.421978881420077');
    expect(out.proposal.summary).not.toContain('292.228');
    expect(out.projectedZones).not.toBeNull();
    expect(out.projectedZones!.willRecalculate).toBe(true);
    expect(out.projectedZones!.projectedZones).toHaveLength(5);
    // Raw sec_per_meter min/max must not be exposed on pace zones to prevent model confusion
    expect(out.projectedZones!.projectedZones[0].min).toBeUndefined();
    expect(out.projectedZones!.projectedZones[0].displayRange).toContain('/km');
    expect(out.instruction).toContain('NEVER mentally calculate');

    // Also verify server-side paceText conversion avoids LLM division errors
    const outFromPaceText = await metricProposeMutationTool.execute(ctx, {
      metricType: 'TP',
      sportType: 'RUN',
      paceText: '4:40/km',
      effectiveDate: '2026-12-28',
    });
    expect(outFromPaceText.formattedBefore).toBe('4:52/km');
    expect(outFromPaceText.formattedAfter).toBe('4:40/km');
    expect(outFromPaceText.proposal.summary).toContain('4:52/km → 4:40/km');
  });
});

describe('I-21B: training.aggregate authoritative coverageWindow and weekly averages', () => {
  it('T-21-3a: computes 52 calendar weeks vs 31 active weeks accurately and preserves coverageWindow in summarizeForModel', async () => {
    // 31 active weeks spread across 52 weeks (2025-12-29 .. 2026-12-27 = 364 days = 52.0 weeks)
    // Total duration = 3534 min (= 58.9 h): 31 activities * 114 min = 3534 min
    const activities = Array.from({ length: 31 }, (_, idx) => {
      const weekOffset = Math.round((idx * 50) / 30);
      const start = new Date(Date.UTC(2025, 11, 29 + weekOffset * 7, 10, 0, 0));
      return {
        hashId: `act-${idx}`,
        activityName: `Ride ${idx}`,
        sportType: SportType.CYCLING,
        startTime: start,
        timezone: 'Europe/Berlin',
        timerTime: 114 * 60,
        elapsedTime: 114 * 60,
        distance: 45_000,
        avgHeartRate: 140,
        avgPower: 200,
      };
    });

    const dataset = buildActivityTrainingDataset({
      query: {
        source: 'ACTIVITIES',
        from: '2025-12-29',
        to: '2026-12-27',
        groupBy: 'WEEK',
        measures: ['DURATION_MIN', 'DISTANCE_KM', 'ACTIVITY_COUNT'],
        sportTypes: ['CYCLING'],
      },
      timezone: 'Europe/Berlin',
      calendarWeekStart: 'monday',
      activities,
      truncated: false,
    });

    expect(dataset.rows).toHaveLength(31);
    expect(dataset.summary.DURATION_MIN).toBe(3534);
    expect(dataset.coverageWindow).toMatchObject({
      calendarSpanDays: 364,
      calendarSpanWeeks: 52,
      activeWeeksCount: 31,
      partialCoverage: false,
      avgDurationMinPerCalendarWeek: 68,
      avgHoursPerCalendarWeek: 1.13,
      avgDurationMinPerActiveWeek: 114,
      avgHoursPerActiveWeek: 1.9,
    });
    expect(dataset.coverageWindow!.avgDistanceKmPerCalendarWeek).toBeCloseTo(
      (31 * 45) / 52,
      1,
    );
    expect(dataset.coverageWindow!.avgDistanceKmPerActiveWeek).toBe(45);

    const summary = (await trainingAggregateTool.summarizeForModel!({
      ctx: makeBaseCtx(),
      input: dataset.query,
      output: dataset,
      maxChars: 8_000,
    })) as {
      rowCount: number;
      rows: unknown[];
      coverageWindow?: typeof dataset.coverageWindow;
    };
    expect(summary.rowCount).toBe(31);
    expect(summary.rows).toHaveLength(24);
    expect(summary.coverageWindow).toEqual(dataset.coverageWindow);
  });

  it('T-21-3b: flags partialCoverage=true when only recent 13 weeks have data inside a 52-week query', () => {
    const activities = Array.from({ length: 13 }, (_, idx) => {
      const start = new Date(Date.UTC(2026, 8, 28 + idx * 7, 9, 0, 0));
      return {
        hashId: `recent-${idx}`,
        activityName: `Ride ${idx}`,
        sportType: SportType.CYCLING,
        startTime: start,
        timezone: 'Europe/Berlin',
        timerTime: 180 * 60,
        elapsedTime: 180 * 60,
        distance: 60_000,
        avgHeartRate: 138,
        avgPower: 195,
      };
    });

    const dataset = buildActivityTrainingDataset({
      query: {
        source: 'ACTIVITIES',
        from: '2025-12-29',
        to: '2026-12-27',
        groupBy: 'WEEK',
        measures: ['DURATION_MIN'],
        sportTypes: ['CYCLING'],
      },
      timezone: 'Europe/Berlin',
      calendarWeekStart: 'monday',
      activities,
      truncated: false,
    });

    expect(dataset.coverageWindow!.partialCoverage).toBe(true);
    expect(dataset.coverageWindow!.activeWeeksCount).toBe(13);
    expect(dataset.coverageWindow!.coveredSpanDays).toBeLessThan(100);
    expect(dataset.coverageWindow!.dataCoverageStartDate).toBe('2026-09-28');
    expect(dataset.coverageWindow!.avgHoursPerActiveWeek).toBe(3);
  });
});

describe('I-22A: Docs/search/bests tool contracts, read loop guard, forced final summary, and step_budget_exhausted', () => {
  it('T-22-1a: docs.get returns full health-records content including Body Battery and honest truncated metadata', async () => {
    const healthMdx = readFileSync(
      resolve(
        __dirname,
        '../../../../../../../apps/docs/content/docs/en/guide/health-records.mdx',
      ),
      'utf8',
    ).replace(/\s+/g, ' ');
    const baseOutput = {
      id: '/docs/guide/health-records',
      locale: 'en' as const,
      title: 'Health Records and 24/7 Recovery Metrics',
      url: 'https://trainingload.ai/docs/guide/health-records',
      slug: 'guide/health-records',
      content: healthMdx.slice(0, 5200),
      truncated: false,
      totalChars: 5200,
      sourcePath: 'https://trainingload.ai/docs/guide/health-records',
    };

    // With maxChars=6000, full 5200-char doc fits under maxResultChars=8000 (cap=6000 <= 7400)
    const fullSummary = (await docsGetTool.summarizeForModel!({
      ctx: makeBaseCtx(),
      input: { ref: 'guide/health-records', maxChars: 6000 },
      output: baseOutput,
      maxChars: docsGetTool.maxResultChars!,
    })) as {
      truncated: boolean;
      returnedChars: number;
      totalChars: number;
      contentExcerpt: string;
    };

    expect(fullSummary.truncated).toBe(false);
    expect(fullSummary.returnedChars).toBe(5200);
    expect(fullSummary.totalChars).toBe(5200);
    expect(fullSummary.contentExcerpt).toContain('Body Battery');
    expect(fullSummary.contentExcerpt).toContain('Garmin OAuth');

    // When content exceeds cap, truncated MUST honestly be true
    const longContent = `${'A'.repeat(3000)} ## Body Battery Section: Garmin Body Battery syncs automatically. ${'B'.repeat(5000)}`;
    const focusedSummary = (await docsGetTool.summarizeForModel!({
      ctx: makeBaseCtx(),
      input: {
        ref: 'guide/health-records',
        maxChars: 2000,
        query: 'Body Battery',
      },
      output: {
        ...baseOutput,
        content: longContent,
        truncated: false,
        totalChars: longContent.length,
      },
      maxChars: docsGetTool.maxResultChars!,
    })) as {
      truncated: boolean;
      returnedChars: number;
      totalChars: number;
      contentExcerpt: string;
    };

    expect(focusedSummary.truncated).toBe(true);
    expect(focusedSummary.returnedChars).toBe(2000);
    expect(focusedSummary.totalChars).toBe(longContent.length);
    expect(focusedSummary.contentExcerpt).toContain(
      'Garmin Body Battery syncs automatically',
    );
  });

  it('T-22-1b: docs.search, bests.summary, and activity.search honor requested counts and expose returnedCount/totalMatched', async () => {
    const searchSummary = (await docsSearchTool.summarizeForModel!({
      ctx: makeBaseCtx(),
      input: { query: 'Garmin Body Battery', topK: 8 },
      output: {
        query: 'Garmin Body Battery',
        locale: 'en',
        items: Array.from({ length: 8 }, (_, idx) => ({
          id: `/docs/page-${idx}`,
          title: `Page ${idx}`,
          url: `https://trainingload.ai/docs/page-${idx}`,
          slug: `page-${idx}`,
          score: 100 - idx,
          snippet: 'X'.repeat(500),
          sourcePath: `/docs/page-${idx}`,
        })),
      },
      maxChars: docsSearchTool.maxResultChars!,
    })) as {
      returnedCount: number;
      totalMatched: number;
      hasMore: boolean;
      items: Array<{ snippet: string }>;
    };
    expect(searchSummary.returnedCount).toBe(6);
    expect(searchSummary.totalMatched).toBe(8);
    expect(searchSummary.hasMore).toBe(true);
    expect(searchSummary.items).toHaveLength(6);
    expect(searchSummary.items[0].snippet.length).toBe(420);

    const bestsSummary = (await bestsSummaryTool.summarizeForModel!({
      ctx: makeBaseCtx(),
      input: { sportType: 'RUN', limitPerTarget: 5 },
      output: {
        sportType: 'RUN',
        mode: 'distance',
        unitSystem: 'METRIC',
        range: {},
        itemCount: 1,
        items: [
          {
            key: '5000',
            paceSec: 230,
            timeSec: 1150,
            paceBaseM: 1000,
            activityId: 'act-1',
            topResults: Array.from({ length: 5 }, (_, idx) => ({
              paceSec: 230 + idx * 5,
              timeSec: 1150 + idx * 25,
              paceBaseM: 1000,
              activityId: `act-${idx + 1}`,
              activityTime: `2026-12-0${idx + 1}T08:00:00Z`,
            })),
          },
        ],
      },
      maxChars: bestsSummaryTool.maxResultChars!,
    })) as {
      items: Array<{
        topResults: Array<{ rank: number; activityId: string }>;
        returnedTopCount: number;
        totalTopMatched: number;
      }>;
    };
    expect(bestsSummary.items[0].topResults).toHaveLength(5);
    expect(bestsSummary.items[0].topResults.map((r) => r.activityId)).toEqual([
      'act-1',
      'act-2',
      'act-3',
      'act-4',
      'act-5',
    ]);
    expect(bestsSummary.items[0].returnedTopCount).toBe(5);

    const activitySummary = (await activitySearchTool.summarizeForModel!({
      ctx: makeBaseCtx(),
      input: { limit: 10 },
      output: {
        items: Array.from({ length: 12 }, (_, idx) => ({
          hashId: `h-${idx}`,
          activityName: `Run ${idx}`,
          sportType: 'RUN',
          startTime: `2026-12-${String(idx + 1).padStart(2, '0')}T07:00:00Z`,
        })),
      },
      maxChars: activitySearchTool.maxResultChars!,
    })) as {
      returnedCount: number;
      totalMatched: number;
      hasMore: boolean;
      items: unknown[];
    };
    expect(activitySummary.returnedCount).toBe(10);
    expect(activitySummary.totalMatched).toBe(12);
    expect(activitySummary.hasMore).toBe(true);
    expect(activitySummary.items).toHaveLength(10);
  });

  it('T-22-1c: short-circuits repeated full docs.get and trips read-loop breaker into tool-free summary', async () => {
    const docsGetExecute = jest.fn(async () => ({
      id: '/docs/guide/health-records',
      locale: 'en' as const,
      title: 'Health Records',
      url: 'https://trainingload.ai/docs/guide/health-records',
      slug: 'guide/health-records',
      content:
        'Garmin Body Battery syncs automatically when health sync is enabled.',
      truncated: false,
      totalChars: 68,
      sourcePath: 'https://trainingload.ai/docs/guide/health-records',
    }));
    const stubDocsGet: AiToolDef = {
      ...docsGetTool,
      execute: docsGetExecute as never,
    };

    let callIndex = 0;
    mockModel = new MockLanguageModelV3({
      doStream: async () => {
        const idx = callIndex++;
        if (idx < 3) {
          return {
            stream: convertArrayToReadableStream<StreamChunk>([
              { type: 'stream-start', warnings: [] },
              {
                type: 'tool-call',
                toolCallId: `doc-${idx}`,
                toolName: 'docs_get',
                input: JSON.stringify({
                  ref: 'guide/health-records',
                  maxChars: 5000 + idx * 2000,
                }),
              },
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
                usage: USAGE,
              },
            ]),
          };
        }
        return {
          stream: convertArrayToReadableStream<StreamChunk>([
            { type: 'stream-start', warnings: [] },
            { type: 'text-start', id: 'final' },
            {
              type: 'text-delta',
              id: 'final',
              delta:
                'Enable Garmin health sync to import Body Battery automatically.',
            },
            { type: 'text-end', id: 'final' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: USAGE,
            },
          ]),
        };
      },
    });

    const events: CoachQueryYield[] = [];
    for await (const event of streamCoachAnswer({
      ctx: makeBaseCtx(),
      tools: [stubDocsGet],
      maxSteps: 10,
      messages: [
        { role: 'user', content: 'How do I import Garmin Body Battery?' },
      ],
    })) {
      events.push(event);
    }

    // Only the FIRST docs.get executes; subsequent calls with enlarged maxChars hit the dedup cache!
    expect(docsGetExecute).toHaveBeenCalledTimes(1);
    // Breaker stops the read loop at 3 calls and forces a 4th tool-free delivery step
    expect(mockModel.doStreamCalls).toHaveLength(4);
    expect(mockModel.doStreamCalls[3].tools ?? []).toHaveLength(0);
    expect(events.at(-1)).toMatchObject({
      type: 'result',
      is_error: false,
      result: expect.stringContaining('Garmin health sync'),
    });
  });

  it('T-22-1d: forces tool-free summary on final step and emits step_budget_exhausted (never model_unavailable) if still empty', async () => {
    const readTool: AiToolDef = {
      name: 'metric.current',
      kind: 'read',
      cost: 'low',
      description: 'Read current metrics',
      parameters: {
        type: 'object',
        properties: { sport: { type: 'string' } },
        additionalProperties: false,
      },
      execute: async (_ctx, input) => ({ ok: true, input }),
    };

    // Case 1: Model produces summary on the forced final step (step 4 of 4)
    let callA = 0;
    mockModel = new MockLanguageModelV3({
      doStream: async () => {
        const idx = callA++;
        if (idx < 3) {
          return {
            stream: convertArrayToReadableStream<StreamChunk>([
              { type: 'stream-start', warnings: [] },
              {
                type: 'tool-call',
                toolCallId: `m-${idx}`,
                toolName: 'metric_current',
                input: JSON.stringify({ sport: `S${idx}` }),
              },
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
                usage: USAGE,
              },
            ]),
          };
        }
        return {
          stream: convertArrayToReadableStream<StreamChunk>([
            { type: 'stream-start', warnings: [] },
            { type: 'text-start', id: 'sum' },
            {
              type: 'text-delta',
              id: 'sum',
              delta: 'Summary based on retrieved metrics.',
            },
            { type: 'text-end', id: 'sum' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: USAGE,
            },
          ]),
        };
      },
    });

    const eventsA: CoachQueryYield[] = [];
    for await (const event of streamCoachAnswer({
      ctx: makeBaseCtx(),
      tools: [readTool],
      maxSteps: 4,
      messages: [{ role: 'user', content: 'Check my metrics' }],
    })) {
      eventsA.push(event);
    }

    expect(mockModel.doStreamCalls).toHaveLength(4);
    expect(mockModel.doStreamCalls[3].tools ?? []).toHaveLength(0);
    expect(eventsA.at(-1)).toMatchObject({
      type: 'result',
      is_error: false,
      result: 'Summary based on retrieved metrics.',
    });

    // Case 2: Even on forced final step, model returns empty text -> emits step_budget_exhausted (NOT model_unavailable)
    let callB = 0;
    mockModel = new MockLanguageModelV3({
      doStream: async () => {
        const idx = callB++;
        if (idx < 3) {
          return {
            stream: convertArrayToReadableStream<StreamChunk>([
              { type: 'stream-start', warnings: [] },
              {
                type: 'tool-call',
                toolCallId: `m2-${idx}`,
                toolName: 'metric_current',
                input: JSON.stringify({ sport: `R${idx}` }),
              },
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
                usage: USAGE,
              },
            ]),
          };
        }
        return {
          stream: convertArrayToReadableStream<StreamChunk>([
            { type: 'stream-start', warnings: [] },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: USAGE,
            },
          ]),
        };
      },
    });

    const guard = new CoachClientOutputGuard(
      { t: (key: string) => key } as never,
      'en',
    );
    const guardedResults: CoachQueryYield[] = [];
    for await (const event of streamCoachAnswer({
      ctx: makeBaseCtx(),
      tools: [readTool],
      maxSteps: 4,
      messages: [{ role: 'user', content: 'Check my metrics again' }],
    })) {
      const out = guard.handle(event as never);
      if (out) guardedResults.push(out as CoachQueryYield);
    }

    const terminal = guardedResults.at(-1);
    expect(terminal).toMatchObject({
      type: 'result',
      is_error: true,
      error_code: COACH_STEP_BUDGET_EXHAUSTED_ERROR_CODE,
    });
    expect((terminal as { error_code?: string }).error_code).not.toBe(
      'model_unavailable',
    );
    expect(coachTurnErrorReason(COACH_STEP_BUDGET_EXHAUSTED_ERROR_CODE)).toBe(
      'stepBudgetExhausted',
    );
    expect(
      isCoachModelUnavailableErrorCode(COACH_STEP_BUDGET_EXHAUSTED_ERROR_CODE),
    ).toBe(false);
    expect(canRetryCoachTurnError(COACH_STEP_BUDGET_EXHAUSTED_ERROR_CODE)).toBe(
      true,
    );
  });

  it('detectNoProgressReadLoop detects docs combined budget and consecutive no-progress steps', () => {
    expect(
      detectNoProgressReadLoop([
        {
          toolResults: [
            { toolName: 'docs_search', input: { query: 'a' }, output: {} },
          ],
        },
        {
          toolResults: [
            { toolName: 'docs_get', input: { ref: '1' }, output: {} },
          ],
        },
        {
          toolResults: [
            { toolName: 'docs_search', input: { query: 'b' }, output: {} },
          ],
        },
        {
          toolResults: [
            { toolName: 'docs_get', input: { ref: '2' }, output: {} },
          ],
        },
        {
          toolResults: [
            { toolName: 'docs_search', input: { query: 'c' }, output: {} },
          ],
        },
        {
          toolResults: [
            { toolName: 'docs_get', input: { ref: '3' }, output: {} },
          ],
        },
      ]),
    ).toMatchObject({
      reason: 'docs_read_budget_exceeded',
      count: 6,
    });

    expect(
      detectNoProgressReadLoop([
        {
          toolResults: [
            {
              toolName: 'docs_get',
              input: { ref: '1' },
              output: { alreadyLoaded: true },
            },
          ],
        },
        {
          toolResults: [
            {
              toolName: 'docs_get',
              input: { ref: '1' },
              output: { alreadyLoaded: true },
            },
          ],
        },
        {
          toolResults: [
            {
              toolName: 'docs_get',
              input: { ref: '1' },
              output: { alreadyLoaded: true },
            },
          ],
        },
      ]),
    ).toMatchObject({
      reason: 'no_new_read_progress',
      count: 3,
    });

    // DOCS_SERVICE_UNAVAILABLE short-circuits must NOT trip read_loop_breaker or tool_loop_breaker.
    const unavailableOutput = buildDocsServiceUnavailableResult();
    const unavailableSteps = Array.from({ length: 6 }, (_, i) => ({
      toolResults: [
        {
          toolName: i % 2 === 0 ? 'docs_search' : 'docs_get',
          input: i % 2 === 0 ? { query: `q-${i}` } : { ref: `ref-${i}` },
          output: unavailableOutput,
        },
      ],
    }));
    expect(detectNoProgressReadLoop(unavailableSteps)).toBeNull();
    expect(detectRepeatedToolFailureLoop(unavailableSteps)).toBeNull();
  });

  it('degrades gracefully without hitting read_loop_breaker when docs service is unavailable across a turn', async () => {
    const docsSearchExecute = jest.fn(async () => {
      throw new DocsServiceUnavailableError(
        'Docs search request failed: 502 Bad Gateway',
        {
          reason: 'http_5xx',
          status: 502,
        },
      );
    });
    const docsGetExecute = jest.fn(async () => ({
      id: '/docs/metrics/ctl',
      content: 'unreachable',
    }));

    const stubDocsSearch: AiToolDef = {
      ...docsSearchTool,
      execute: docsSearchExecute as never,
    };
    const stubDocsGet: AiToolDef = {
      ...docsGetTool,
      execute: docsGetExecute as never,
    };

    let callIndex = 0;
    mockModel = new MockLanguageModelV3({
      doStream: async () => {
        const idx = callIndex++;
        if (idx === 0) {
          return {
            stream: convertArrayToReadableStream<StreamChunk>([
              { type: 'stream-start', warnings: [] },
              {
                type: 'tool-call',
                toolCallId: 'docs-s1',
                toolName: 'docs_search',
                input: JSON.stringify({ query: 'CTL' }),
              },
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
                usage: USAGE,
              },
            ]),
          };
        }
        if (idx === 1) {
          return {
            stream: convertArrayToReadableStream<StreamChunk>([
              { type: 'stream-start', warnings: [] },
              {
                type: 'tool-call',
                toolCallId: 'docs-g1',
                toolName: 'docs_get',
                input: JSON.stringify({
                  ref: 'metrics/pmc/chronic-training-load',
                }),
              },
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
                usage: USAGE,
              },
            ]),
          };
        }
        return {
          stream: convertArrayToReadableStream<StreamChunk>([
            { type: 'stream-start', warnings: [] },
            { type: 'text-start', id: 'final' },
            {
              type: 'text-delta',
              id: 'final',
              delta:
                'CTL is your 42-day exponentially weighted training load (official docs lookup is temporarily unavailable).',
            },
            { type: 'text-end', id: 'final' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: USAGE,
            },
          ]),
        };
      },
    });

    const events: CoachQueryYield[] = [];
    for await (const event of streamCoachAnswer({
      ctx: makeBaseCtx(),
      tools: [stubDocsSearch, stubDocsGet],
      maxSteps: 8,
      messages: [{ role: 'user', content: 'What is CTL?' }],
    })) {
      events.push(event);
    }

    // Only the first docs_search hit upstream; subsequent docs_get short-circuited in 0ms.
    expect(docsSearchExecute).toHaveBeenCalledTimes(1);
    expect(docsGetExecute).not.toHaveBeenCalled();
    // Third step still had tools available (did NOT falsely trigger read_loop_breaker / tool_loop_breaker).
    expect(mockModel.doStreamCalls).toHaveLength(3);
    expect((mockModel.doStreamCalls[2].tools ?? []).length).toBeGreaterThan(0);
    expect(events.at(-1)).toMatchObject({
      type: 'result',
      is_error: false,
      result: expect.stringContaining(
        '42-day exponentially weighted training load',
      ),
    });
  });
});

describe('I-22B: Honest and anti-impersonation AI Coach identity prompt rules', () => {
  it('includes explicit anti-impersonation rules in buildCoachSystemPrompt and runtime system prompt', async () => {
    const promptEn = buildCoachSystemPrompt('en');
    expect(promptEn).toContain("Trainingload.ai's AI Coach");
    expect(promptEn).toContain('Claude / Anthropic');
    expect(promptEn).toContain('Gemini / Google');
    expect(promptEn).toContain('ChatGPT / OpenAI');

    mockModel = new MockLanguageModelV3({
      doStream: async () => ({
        stream: convertArrayToReadableStream<StreamChunk>([
          { type: 'stream-start', warnings: [] },
          { type: 'text-start', id: 'id' },
          {
            type: 'text-delta',
            id: 'id',
            delta: "I am Trainingload.ai's AI Coach.",
          },
          { type: 'text-end', id: 'id' },
          {
            type: 'finish',
            finishReason: { unified: 'stop', raw: 'stop' },
            usage: USAGE,
          },
        ]),
      }),
    });
    for await (const _event of streamCoachAnswer({
      ctx: makeBaseCtx(),
      tools: [],
      messages: [{ role: 'user', content: 'Are you Claude or Gemini?' }],
    })) {
      // consume stream
    }
    const systemMsg = mockModel.doStreamCalls[0].prompt.find(
      (msg) => msg.role === 'system',
    )?.content;
    expect(systemMsg).toContain('Runtime identity policy');
    expect(systemMsg).toContain('Never claim to be Claude');
  });
});
