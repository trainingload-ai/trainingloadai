import { describe, expect, it, jest } from '@jest/globals';
import {
  closeUnterminatedToolJson,
  toolSchemaValidator,
} from '../tool-input-validation';
import { COACH_TOOL_DEFINITIONS } from '../tool.registry';
import { trainingAggregateTool } from '../tools/trainingAggregate.tool';
import { presentTrainingVisualizationTool } from '../tools/presentTrainingVisualization.tool';
import { askUserQuestionTool } from '../tools/askUserQuestion.tool';
import { createAiSdkCoachTools } from '../ai-sdk-tool-adapter';
import { validateAiToolInput, type AiToolContext } from '../tool.types';
import { presentCoachPlanDraftTool } from '../tools/presentCoachPlanDraft.tool';
import { planSuitabilityAssessTool } from '../tools/planSuitabilityAssess.tool';

const dates = { from: '2026-04-09', to: '2026-10-09' };
const chart = {
  source: 'PMC',
  ...dates,
  groupBy: 'WEEK',
  measures: ['CTL', 'ATL', 'TSB'],
  intent: 'TREND',
};
const question = {
  questions: [
    {
      id: 'goal',
      header: '目标',
      question: '你想做什么？',
      options: [
        { value: 'a', label: '查看', description: '先查看记录' },
        { value: 'b', label: '计划', description: '制定计划' },
      ],
    },
  ],
};

describe('model and runtime tool contracts', () => {
  it('compiles every registered tool schema', () => {
    for (const tool of COACH_TOOL_DEFINITIONS)
      expect(() => toolSchemaValidator(tool.parameters)).not.toThrow();
  });

  it('names an unknown property and the properties allowed beside it', () => {
    const result = toolSchemaValidator(planSuitabilityAssessTool.parameters)({
      blueprint: { loadTarget: { sport: 'RUN' } },
    });
    expect(result.success).toBe(false);
    if (!result.success)
      expect(result.error.issues).toContainEqual({
        path: '/blueprint/loadTarget',
        message: expect.stringMatching(
          /^unknown property; allowed here: designSummary, .*weekTargets.*phases/,
        ),
      });
  });

  it('closes tool JSON that only lacks trailing brackets and leaves every other defect to the model', () => {
    const complete =
      '{"status":"READY","blueprint":{"notes":["a } in text","b \\" c"],"weeks":[{"n":1}]}}';
    expect(closeUnterminatedToolJson(complete.slice(0, -1))).toBe(complete);
    expect(closeUnterminatedToolJson(complete.slice(0, -2))).toBe(complete);
    expect(closeUnterminatedToolJson(`${complete.slice(0, -1)} \n`)).toBe(
      complete,
    );
    for (const text of [
      complete, // already valid: a schema failure is not a JSON defect
      '{"status":"READY","blueprint":{"notes":["a"', // stops inside an array: content may be missing
      '{"status":"READY","goal":"unfinished', // stops inside a string
      '{"status":"READY",', // stops after a comma
      '{"a":[1}', // mismatched brackets
      '{"a":{"b":1} "c":2}', // missing comma is not a closing-bracket defect
      '',
    ])
      expect(closeUnterminatedToolJson(text)).toBeUndefined();
  });

  it('accepts execution notes written after the blueprint and an adjustment scenario without recommended', () => {
    const { properties } = planSuitabilityAssessTool.parameters;
    expect(properties.executionNotes).toBeDefined();
    expect(properties.scenarios).toHaveProperty('items.required', expect.any(Array));
    expect(properties.scenarios).toHaveProperty('items.required', expect.not.arrayContaining(['recommended']));
  });

  it('lists executionNotes after weekTargets and phases in the blueprint schema', () => {
    const blueprint = Object.keys(
      (planSuitabilityAssessTool.parameters.properties.blueprint as { properties: Record<string, unknown> }).properties,
    );
    expect(blueprint.at(-1)).toBe('executionNotes');
    expect(blueprint.indexOf('weekTargets')).toBeLessThan(
      blueprint.indexOf('phases'),
    );
  });

  it.each([
    ['missing groupBy', { ...chart, groupBy: undefined }, '/groupBy'],
    [
      'wrong source measure',
      {
        ...chart,
        source: 'ACTIVITIES',
        measures: ['ACTIVITY_COUNT', 'DAILY_LOAD'],
      },
      '/measures/1',
    ],
    ['unknown input', { ...chart, rows: [] }, '/rows'],
    ['invalid date format', { ...chart, from: 'yesterday' }, '/from'],
  ])(
    'rejects %s with an actionable path and no silent defaults',
    (_name, input, path) => {
      const before = JSON.stringify(input);
      const result = toolSchemaValidator(
        presentTrainingVisualizationTool.parameters,
      )(input);
      expect(result.success).toBe(false);
      if (!result.success)
        expect(result.error.issues).toContainEqual(
          expect.objectContaining({ path }),
        );
      expect(JSON.stringify(input)).toBe(before);
    },
  );

  it.each([
    { source: 'PMC', ...dates, groupBy: 'WEEK', measures: ['CTL'] },
    {
      source: 'ACTIVITIES',
      ...dates,
      groupBy: 'DAY',
      measures: ['ACTIVITY_COUNT', 'DURATION_MIN'],
    },
    { source: 'METRICS', ...dates, groupBy: 'MONTH', measures: ['WEIGHT'] },
    {
      source: 'ACTIVITY_SERIES',
      activityHashIds: ['owned-id'],
      measures: ['HEART_RATE'],
    },
    { source: 'ZONE_DISTRIBUTION', ...dates, zoneType: 'HEART_RATE' },
  ])(
    'accepts source-specific valid input without requiring dates on a series',
    (input) => {
      expect(
        toolSchemaValidator(trainingAggregateTool.parameters)(input).success,
      ).toBe(true);
    },
  );

  it('rejects missing option values and invalid question/option counts before execute', () => {
    const validate = toolSchemaValidator(askUserQuestionTool.parameters);
    expect(validate(question).success).toBe(true);
    expect(validate({ questions: [] }).success).toBe(false);
    expect(
      validate({ questions: Array(9).fill(question.questions[0]) }).success,
    ).toBe(false);
    expect(
      validate({
        questions: [
          {
            ...question.questions[0],
            options: [{ label: '选项' }, { value: 'b', label: '计划' }],
          },
        ],
      }).success,
    ).toBe(false);
    expect(
      validate({
        questions: [
          {
            ...question.questions[0],
            options: question.questions[0].options.slice(0, 1),
          },
        ],
      }).success,
    ).toBe(false);
  });

  it('keeps semantic validation after the schema boundary', async () => {
    const input = { ...chart, from: '2026-12-01', to: '2026-01-01' };
    const result = await validateAiToolInput(
      presentTrainingVisualizationTool,
      {} as AiToolContext,
      input as never,
    );
    expect(result).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    const duplicate = {
      questions: [
        {
          ...question.questions[0],
          options: [
            { value: 'a', label: 'A', description: 'A option' },
            { value: 'a', label: 'B', description: 'B option' },
          ],
        },
      ],
    };
    expect(
      await validateAiToolInput(
        askUserQuestionTool,
        {} as AiToolContext,
        duplicate as never,
      ),
    ).toMatchObject({
      ok: false,
      message: expect.stringContaining('must be unique'),
    });
  });

  it('validates both the SDK schema and direct execute, preserving errors for model repair', async () => {
    const execute = jest.fn(async () => ({ ok: true }));
    const tools = createAiSdkCoachTools({
      tools: [{ ...trainingAggregateTool, execute: execute as never }],
      ctx: {
        signal: new AbortController().signal,
        session: { user: { id: 'u1' } },
      } as AiToolContext,
    });
    const tool = tools.training_aggregate;
    const validate = (
      tool.inputSchema as { validate: (input: unknown) => { success: boolean } }
    ).validate;
    expect(validate({ source: 'PMC' }).success).toBe(false);
    const output = await tool.execute?.(
      { source: 'PMC' },
      { toolCallId: 'invalid', messages: [] },
    );
    expect(execute).not.toHaveBeenCalled();
    expect(output).toMatchObject({
      code: 'INVALID_INPUT',
      stage: 'validate_input',
      issues: expect.any(Array),
    });
    expect(
      await tool.toModelOutput?.({
        toolCallId: 'invalid',
        input: { source: 'PMC' },
        output,
      }),
    ).toEqual({ type: 'text', value: JSON.stringify(output) });
  });

  it('defers UI-surface schema rejection so the model receives repair feedback', async () => {
    const execute = jest.fn(async () => ({ kind: 'coach_plan_draft' }));
    const tools = createAiSdkCoachTools({
      tools: [{ ...presentCoachPlanDraftTool, execute: execute as never }],
      ctx: {
        signal: new AbortController().signal,
        activeSkillName: 'plan-builder',
      } as AiToolContext,
    });
    const tool = tools.present_coach_plan_draft;
    const validate = (
      tool.inputSchema as { validate: (input: unknown) => { success: boolean } }
    ).validate;
    const missingTitle = { periodWeeks: 12, workouts: [] };

    expect(validate(missingTitle).success).toBe(true);
    const output = await tool.execute?.(missingTitle, {
      toolCallId: 'missing-title',
      messages: [],
    });

    expect(execute).not.toHaveBeenCalled();
    expect(output).toMatchObject({
      code: 'INVALID_INPUT',
      stage: 'validate_input',
      error: expect.stringContaining('/title'),
    });
  });
});
