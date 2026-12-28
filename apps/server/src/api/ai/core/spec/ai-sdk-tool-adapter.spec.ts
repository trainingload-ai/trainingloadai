import { describe, expect, it, jest } from '@jest/globals';
import { UnprocessableEntityException } from '@nestjs/common';
import {
  createAiSdkCoachTools,
  createTurnReadToolDedupCache,
  stringifyAiSdkToolResultForModel,
} from '../ai-sdk-tool-adapter';
import {
  buildDocsServiceUnavailableResult,
  DOCS_SERVICE_UNAVAILABLE_CODE,
  DocsServiceUnavailableError,
} from '../docs-index';
import type { AiToolContext, AiToolDef } from '../tool.types';
import { askUserQuestionToolParametersSchema } from '../../../../../../../packages/shared/ai-coach-schema';
import { skillActivateTool } from '../tools/skillActivate.tool';
import type { CoachActivityEvent } from '@shared/ai-coach-run-contract';

function createCtx(): AiToolContext {
  return {
    prisma: {} as never,
    userService: {} as never,
    i18n: { t: (key: string) => key } as never,
    coachTools: {} as never,
    coachActions: {} as never,
    planService: {} as never,
    planQuery: {} as never,
    planExecutionContext: {} as never,
    activityService: {} as never,
    workoutService: {} as never,
    workoutDefinitions: {} as never,
    pmc: {} as never,
    session: { user: { id: 'u1' } } as never,
    sid: 'sid1',
    lang: 'zh',
    signal: new AbortController().signal,
  };
}

function baseTool(overrides: Partial<AiToolDef> = {}): AiToolDef {
  return {
    name: 'profile.zones',
    description: 'Read athlete zones',
    parameters: {
      type: 'object',
      properties: {
        sportType: { type: 'string' },
      },
      additionalProperties: false,
    },
    cost: 'low',
    kind: 'read',
    execute: async (_ctx, input) => ({
      ok: true,
      input,
      rows: [{ zone: 2 }],
    }),
    ...overrides,
  };
}

describe('createAiSdkCoachTools', () => {
  it.each(['data', 'legacy'])('returns %s calendar problems to a Coach confirmation tool', async (shape) => {
    const issues = [{ code: 'FIXED_REST_DAY', date: '2099-11-23' }];
    const tools = createAiSdkCoachTools({
      ctx: createCtx(),
      tools: [baseTool({
        name: 'coach_decision_apply',
        execute: async () => { throw new UnprocessableEntityException({
          code: 'PLAN_SCHEDULE_INVALID',
          message: 'PLAN_SCHEDULE_INVALID: FIXED_REST_DAY@2099-11-23',
          ...(shape === 'data' ? { data: { issues } } : { issues }),
        }); },
      })],
    });
    await expect(tools.coach_decision_apply.execute?.({}, {
      toolCallId: 'calendar-apply', messages: [],
    })).resolves.toMatchObject({ code: 'PLAN_SCHEDULE_INVALID', stage: 'execute', issues });
  });

  it('rejects an out-of-scope draft before validation or rejection auditing', async () => {
    const validateInput = jest.fn(() => ({ ok: true as const }));
    const execute = jest.fn(async () => ({}));
    const onPlanValidationRejected = jest.fn(() => undefined);
    const tools = createAiSdkCoachTools({
      tools: [
        baseTool({
          name: 'present_coach_plan_draft',
          applicableSkills: ['plan-builder'],
          requiresActiveSkill: true,
          validateInput,
          execute,
        }),
      ],
      ctx: { ...createCtx(), onPlanValidationRejected },
    });
    const options = { toolCallId: 'draft-1', messages: [] };

    for (const input of [{}, { title: 'Plan' }]) {
      await expect(
        tools.present_coach_plan_draft.execute?.(input, options),
      ).resolves.toMatchObject({
        code: 'ACTIVE_SKILL_REQUIRED',
        stage: 'check_permissions',
      });
    }
    expect(validateInput).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
    expect(onPlanValidationRejected).not.toHaveBeenCalled();
  });

  it('publishes only the canonical skill identity at every lifecycle state', async () => {
    const events: CoachActivityEvent[] = [];
    const ctx = {
      ...createCtx(),
      onActivity: async (event: CoachActivityEvent) => {
        events.push(event);
      },
    };
    const tools = createAiSdkCoachTools({ tools: [skillActivateTool], ctx });
    await tools.skill_activate.execute?.(
      { name: 'training-stats', reason: 'PRIVATE_MODEL_ARGUMENT' },
      { toolCallId: 'skill-1', messages: [] },
    );
    expect(events.map((event) => event.status)).toEqual([
      'queued',
      'running',
      'completed',
    ]);
    expect(
      events.every((event) => event.skillName === 'training-analytics'),
    ).toBe(true);
    expect(JSON.stringify(events)).not.toContain('PRIVATE_MODEL_ARGUMENT');
    expect(JSON.stringify(events)).not.toContain('prompt');
  });

  it('records rejected skill activation as failed without echoing unknown inputs', async () => {
    const events: CoachActivityEvent[] = [];
    const tools = createAiSdkCoachTools({
      tools: [skillActivateTool],
      ctx: {
        ...createCtx(),
        onActivity: async (event) => {
          events.push(event);
        },
      },
    });
    await tools.skill_activate.execute?.(
      { name: 'PRIVATE_UNKNOWN_SKILL' },
      { toolCallId: 'skill-2', messages: [] },
    );
    expect(events.at(-1)?.status).toBe('failed');
    expect(events.every((event) => event.skillName === undefined)).toBe(true);
    expect(JSON.stringify(events)).not.toContain('PRIVATE_UNKNOWN_SKILL');
  });

  it('maps canonical tool names to provider-safe AI SDK tool names', async () => {
    const tools = createAiSdkCoachTools({
      tools: [baseTool()],
      ctx: createCtx(),
    });

    expect(Object.keys(tools)).toEqual(['profile_zones']);
    expect(tools.profile_zones.description).toBe('Read athlete zones');

    const output = await tools.profile_zones.execute?.(
      { sportType: 'RUN' },
      { toolCallId: 'call_1', messages: [] },
    );

    expect(output).toMatchObject({
      ok: true,
      input: { sportType: 'RUN' },
    });
  });

  it('records successful background evidence tools before result submission', async () => {
    const completedToolNames = new Set<string>();
    const tools = createAiSdkCoachTools({
      tools: [baseTool({ name: 'training.data_coverage' })],
      ctx: {
        ...createCtx(),
        backgroundTask: {
          taskType: 'TODAY_SUGGESTION',
          allowedToolNames: ['training.data_coverage'],
          requiredToolNames: ['training.data_coverage'],
          completedToolNames,
          submitResult: jest.fn(() => undefined),
        },
      },
    });

    await tools.training_data_coverage.execute?.(
      {},
      { toolCallId: 'coverage-1', messages: [] },
    );

    expect(completedToolNames).toEqual(new Set(['training.data_coverage']));
  });

  it('returns validation errors as tool output without executing the tool', async () => {
    const execute = jest.fn(async () => ({ shouldNotRun: true }));
    const tools = createAiSdkCoachTools({
      tools: [
        baseTool({
          validateInput: () => ({
            ok: false,
            message: 'bad input',
            code: 'BAD_INPUT',
          }),
          execute,
        }),
      ],
      ctx: createCtx(),
    });

    const output = await tools.profile_zones.execute?.(
      {},
      { toolCallId: 'call_1', messages: [] },
    );

    expect(execute).not.toHaveBeenCalled();
    expect(output).toEqual({
      error: 'bad input',
      code: 'BAD_INPUT',
      stage: 'validate_input',
    });
  });

  it('returns ask_user_question validation errors without executing the tool', async () => {
    const execute = jest.fn(async () => ({ kind: 'ask_user_question' }));
    const tools = createAiSdkCoachTools({
      tools: [
        baseTool({
          name: 'ask_user_question',
          parameters: askUserQuestionToolParametersSchema,
          validateInput: async (_ctx, input) => ({
            ok: false,
            message: 'questions[2].options[0].description must be a string',
            code: 'INVALID_INPUT',
          }),
          execute,
        }),
      ],
      ctx: createCtx(),
    });

    const output = await tools.ask_user_question.execute?.(
      {
        questions: [
          {
            id: 'weekly_days',
            header: '频率',
            question: '每周跑几天?',
            options: [
              { value: '3', label: '3天', description: '适中' },
              { value: '4', label: '4天', description: '更多' },
            ],
          },
        ],
      },
      { toolCallId: 'call_1', messages: [] },
    );

    expect(execute).not.toHaveBeenCalled();
    expect(output).toEqual({
      error: 'questions[2].options[0].description must be a string',
      code: 'INVALID_INPUT',
      stage: 'validate_input',
    });
  });

  it('runs checkPermissions before validateInput so permission rejections do not waste a schema-repair round first', async () => {
    const order: string[] = [];
    const execute = jest.fn(async () => ({ kind: 'ask_user_question' }));
    const tools = createAiSdkCoachTools({
      tools: [
        baseTool({
          name: 'ask_user_question',
          parameters: askUserQuestionToolParametersSchema,
          checkPermissions: () => {
            order.push('check_permissions');
            return {
              ok: false,
              message: 'Activate plan-builder first',
              code: 'ACTIVE_SKILL_REQUIRED',
            };
          },
          validateInput: () => {
            order.push('validate_input');
            return {
              ok: false,
              message: 'bad input',
              code: 'INVALID_INPUT',
            };
          },
          execute,
        }),
      ],
      ctx: createCtx(),
    });

    const output = await tools.ask_user_question.execute?.(
      { questions: [], metadata: { skill: 'plan-builder' } },
      { toolCallId: 'call_perm_first', messages: [] },
    );

    expect(order).toEqual(['check_permissions']);
    expect(execute).not.toHaveBeenCalled();
    expect(output).toEqual({
      error: 'Activate plan-builder first',
      code: 'ACTIVE_SKILL_REQUIRED',
      stage: 'check_permissions',
    });
  });

  it('uses summarizeForModel for model-visible tool output', async () => {
    const tools = createAiSdkCoachTools({
      tools: [
        baseTool({
          summarizeForModel: () => ({ compact: true }),
        }),
      ],
      ctx: createCtx(),
    });

    const output = await tools.profile_zones.toModelOutput?.({
      toolCallId: 'call_1',
      input: { sportType: 'RUN' },
      output: { huge: ['ignored'] },
    });

    expect(output).toEqual({
      type: 'text',
      value: JSON.stringify({ compact: true }),
    });
  });

  it('defers plan_stage_phase schema checks to validateInput so rejections are audited and actionable', async () => {
    const onPlanValidationRejected = jest.fn(() => undefined);
    const execute = jest.fn(async () => ({ kind: 'plan_phase_staged' }));
    const tools = createAiSdkCoachTools({
      tools: [
        baseTool({
          name: 'plan.stage_phase',
          applicableSkills: ['plan-builder'],
          requiresActiveSkill: true,
          parameters: {
            type: 'object',
            required: ['assessmentId', 'startWeek', 'endWeek'],
            additionalProperties: false,
            properties: {
              assessmentId: { type: 'string' },
              startWeek: { type: 'integer' },
              endWeek: { type: 'integer' },
            },
          },
          validateInput: () => ({
            ok: false,
            code: 'INVALID_INPUT',
            message: 'Provide the complete schedule for this window.',
          }),
          execute,
        }),
      ],
      ctx: {
        ...createCtx(),
        activeSkillName: 'plan-builder',
        onPlanValidationRejected,
      },
    });

    const schema = tools.plan_stage_phase.inputSchema as {
      validate?: (value: unknown) => { success: boolean };
    };
    expect(schema.validate?.({ unexpected: true })).toMatchObject({
      success: true,
    });
    await expect(
      tools.plan_stage_phase.execute?.(
        { unexpected: true },
        { toolCallId: 'stage-1', messages: [] },
      ),
    ).resolves.toMatchObject({
      code: 'INVALID_INPUT',
      stage: 'validate_input',
      issues: expect.arrayContaining([
        expect.objectContaining({ path: '/assessmentId' }),
        expect.objectContaining({ path: '/unexpected' }),
      ]),
    });
    expect(execute).not.toHaveBeenCalled();
    expect(onPlanValidationRejected).toHaveBeenCalledWith(
      expect.objectContaining({
        toolCallId: 'stage-1',
        toolName: 'plan_stage_phase',
        stage: 'validate_input',
        code: 'INVALID_INPUT',
      }),
    );
  });

  it('serializes tools that are not concurrency safe', async () => {
    const order: string[] = [];
    const tools = createAiSdkCoachTools({
      tools: [
        baseTool({
          isConcurrencySafe: false,
          parameters: {
            type: 'object',
            properties: { id: { type: 'number' } },
            additionalProperties: false,
          },
          execute: async (_ctx, input) => {
            const typedInput = input as { id?: unknown };
            order.push(`start:${String(typedInput.id)}`);
            await new Promise((resolve) => setTimeout(resolve, 5));
            order.push(`end:${String(typedInput.id)}`);
            return { id: typedInput.id };
          },
        }),
      ],
      ctx: createCtx(),
    });

    await Promise.all([
      tools.profile_zones.execute?.(
        { id: 1 },
        { toolCallId: 'c1', messages: [] },
      ),
      tools.profile_zones.execute?.(
        { id: 2 },
        { toolCallId: 'c2', messages: [] },
      ),
    ]);

    expect(order).toEqual(['start:1', 'end:1', 'start:2', 'end:2']);
  });

  it('degrades DocsServiceUnavailableError to non-retryable payload and short-circuits subsequent docs_search/docs_get calls in the same turn', async () => {
    const searchExecute = jest.fn(async () => {
      throw new DocsServiceUnavailableError('Docs search request failed: 502 Bad Gateway', {
        reason: 'http_5xx',
        status: 502,
      });
    });
    const getExecute = jest.fn(async () => ({
      id: '/docs/metrics/ctl',
      content: 'should never be called after circuit trips',
    }));

    const readToolCache = createTurnReadToolDedupCache();
    const tools = createAiSdkCoachTools({
      ctx: createCtx(),
      readToolCache,
      tools: [
        baseTool({
          name: 'docs.search',
          parameters: {
            type: 'object',
            properties: { query: { type: 'string' } },
            required: ['query'],
            additionalProperties: false,
          },
          execute: searchExecute,
        }),
        baseTool({
          name: 'docs.get',
          parameters: {
            type: 'object',
            properties: { ref: { type: 'string' } },
            required: ['ref'],
            additionalProperties: false,
          },
          execute: getExecute,
        }),
      ],
    });

    const first = await tools.docs_search.execute?.(
      { query: 'CTL' },
      { toolCallId: 'docs-1', messages: [] },
    );
    expect(first).toEqual(buildDocsServiceUnavailableResult());
    expect(first).toMatchObject({
      available: false,
      retryable: false,
      code: DOCS_SERVICE_UNAVAILABLE_CODE,
    });
    expect(searchExecute).toHaveBeenCalledTimes(1);

    // Subsequent docs_search and docs_get in the same turn short-circuit locally without calling execute.
    const t0 = Date.now();
    const secondSearch = await tools.docs_search.execute?.(
      { query: 'different query ATL' },
      { toolCallId: 'docs-2', messages: [] },
    );
    const secondGet = await tools.docs_get.execute?.(
      { ref: 'en:metrics/pmc/chronic-training-load' },
      { toolCallId: 'docs-3', messages: [] },
    );
    expect(Date.now() - t0).toBeLessThan(50);
    expect(secondSearch).toEqual(buildDocsServiceUnavailableResult());
    expect(secondGet).toEqual(buildDocsServiceUnavailableResult());
    expect(searchExecute).toHaveBeenCalledTimes(1);
    expect(getExecute).not.toHaveBeenCalled();
  });
});

describe('stringifyAiSdkToolResultForModel', () => {
  const ctx = {} as AiToolContext;

  it('returns small payloads unchanged without wrapping', async () => {
    const output = { sportType: 'RUN', effectiveSource: 'AUTO', value: 4.4 };
    const serialized = await stringifyAiSdkToolResultForModel({
      tool: undefined,
      ctx,
      input: {},
      output,
    });
    expect(JSON.parse(serialized)).toEqual(output);
  });

  it('compacts bulky early fields while preserving late factual fields as valid JSON within budget', async () => {
    const serialized = await stringifyAiSdkToolResultForModel({
      tool: undefined,
      ctx,
      input: {},
      output: {
        bulky: 'x'.repeat(12_100),
        loadBasis: 'late-field',
        sportType: 'RUN',
      },
    });
    expect(serialized.length).toBeLessThanOrEqual(12_000);
    const parsed = JSON.parse(serialized);
    expect(parsed).toMatchObject({
      truncated: true,
      reason: 'tool_result_budget_exceeded',
      maxChars: 12_000,
    });
    expect(parsed).not.toHaveProperty('preview');
    expect(parsed.summary).toMatchObject({
      loadBasis: 'late-field',
      sportType: 'RUN',
    });
    expect(parsed.summary.bulky).toContain('truncated 12100 chars');
  });

  it('compacts oversized arrays while retaining head, tail, omitted count, and trailing keys', async () => {
    const items = Array.from({ length: 400 }, (_, i) => ({
      id: `item-${i}`,
      note: 'n'.repeat(80),
    }));
    const serialized = await stringifyAiSdkToolResultForModel({
      tool: { maxResultChars: 2_000 } as AiToolDef,
      ctx,
      input: {},
      output: {
        items,
        trailingFact: { ctl: 51, rolling7DayLoad: 496.7 },
      },
    });
    expect(serialized.length).toBeLessThanOrEqual(2_000);
    const parsed = JSON.parse(serialized);
    expect(parsed.truncated).toBe(true);
    expect(parsed.summary.trailingFact).toEqual({
      ctl: 51,
      rolling7DayLoad: 496.7,
    });
    expect(Array.isArray(parsed.summary.items)).toBe(true);
    expect(parsed.summary.items[0]).toMatchObject({ id: 'item-0' });
    expect(parsed.summary.items.at(-1)).toMatchObject({ id: 'item-399' });
    expect(
      parsed.summary.items.some(
        (entry: Record<string, unknown>) =>
          typeof entry?._omittedItems === 'number' && entry._omittedItems > 0,
      ),
    ).toBe(true);
  });

  it('handles wide objects within a tight budget by keeping compact metadata keys first', async () => {
    const wide: Record<string, unknown> = {};
    for (let i = 0; i < 60; i++) {
      wide[`longField_${i}`] = 'v'.repeat(60);
    }
    wide.loadBasis = 'keep-me';
    const serialized = await stringifyAiSdkToolResultForModel({
      tool: { maxResultChars: 500 } as AiToolDef,
      ctx,
      input: {},
      output: wide,
    });
    expect(serialized.length).toBeLessThanOrEqual(500);
    const parsed = JSON.parse(serialized);
    expect(parsed.truncated).toBe(true);
    expect(parsed.summary.loadBasis).toBe('keep-me');
    expect(parsed.summary._omittedKeys).toBeGreaterThan(0);
  });
});
