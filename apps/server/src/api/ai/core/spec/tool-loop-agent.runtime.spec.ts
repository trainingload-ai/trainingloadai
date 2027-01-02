import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { MockLanguageModelV3, convertArrayToReadableStream } from 'ai/test';
import type { ChatCompletionMessageParam } from 'openai/resources/chat/completions';
import * as coachUpstreamAdapter from '../coach-upstream.adapter';
import type { AiToolContext, AiToolDef } from '../tool.types';
import type { CoachQueryYield } from '../coach-query-yield';
import {
  classifyCoachModelError,
  compactOlderReadToolResultsInModelMessages,
  detectNoProgressReadLoop,
  detectUiSurfacePayloadError,
  isDisplayableFitnessAssessmentResult,
  uiSurfaceAssistantForToolResult,
  emitToolStepMessages,
  nextStreamPartWithTimeouts,
  progressForModelStep,
  READ_LOOP_TOTAL_READ_CALLS_LIMIT,
  resolveCoachTurnInputTokenSoftLimit,
  resolveStepTimeoutMs,
  resolveStreamIdleTimeoutMs,
  stopAfterUiSurfaceTool,
  stopAfterUiSurfaceValidationExhausted,
  streamCoachAnswer,
  suppressTextForSelfContainedUiSurface,
  UI_SURFACE_MAX_VALIDATION_ATTEMPTS,
  toAiSdkModelMessages,
  visibleCoachTextForCompletedStep,
} from '../tool-loop-agent.runtime';

describe('ToolLoopAgent runtime compatibility helpers', () => {
  it('does not present READY evidence as a completed estimate', () => {
    const ready = {
      kind: 'fitness_assessment_result',
      calculationId: 'c',
      preparationStatus: 'READY',
    };
    expect(
      uiSurfaceAssistantForToolResult({
        id: 'call',
        name: 'fitness.evidence',
        input: {},
        output: ready,
        ok: true,
      }),
    ).toBeNull();
    const calculated = {
      kind: 'fitness_assessment_result',
      calculationId: 'c',
      status: 'ESTIMATED',
      candidates: [{ metric: 'LTHR', value: 176 }],
      observations: [],
    };
    expect(
      uiSurfaceAssistantForToolResult({
        id: 'call',
        name: 'fitness.calculate',
        input: {},
        output: calculated,
        ok: true,
      }),
    ).toMatchObject({
      type: 'assistant',
      message: { content: [{ name: 'FitnessAssessment' }] },
    });
  });

  it('keeps incomplete fitness evidence in the model loop instead of exposing an internal form', () => {
    const needsInput = {
      kind: 'fitness_assessment_result',
      status: 'NEEDS_INPUT',
      reasonCode: 'AMBIGUOUS_SCOPE',
      candidates: [],
      observations: [],
    };
    expect(isDisplayableFitnessAssessmentResult(needsInput)).toBe(false);
    expect(
      uiSurfaceAssistantForToolResult({
        id: 'call',
        name: 'fitness.evidence',
        input: {},
        output: needsInput,
        ok: true,
      }),
    ).toBeNull();
    expect(
      stopAfterUiSurfaceTool({
        steps: [
          {
            toolResults: [{ toolName: 'fitness_evidence', output: needsInput }],
          },
        ],
      }),
    ).toBe(false);
  });

  it.each([true, false])(
    'persists the explicit tool execution outcome (ok=%s)',
    async (ok) => {
      const events = await emitToolStepMessages({
        calls: [{ id: 'call-1', name: 'test_read', input: {} }],
        results: [
          {
            id: 'call-1',
            name: 'test_read',
            input: {},
            output: ok ? { count: 1 } : { error: 'failed' },
            ok,
          },
        ],
        tools: [],
        ctx: {} as Parameters<typeof emitToolStepMessages>[0]['ctx'],
      });
      expect(events[1]).toMatchObject({
        type: 'user',
        message: {
          content: [
            { type: 'tool_result', tool_use_id: 'call-1', is_error: !ok },
          ],
        },
      });
    },
  );

  it('allows every DeepSeek model step up to five minutes by default', () => {
    const previousGlobal = process.env.AI_COACH_STEP_TIMEOUT_MS;
    const previousDeepSeek = process.env.DEEPSEEK_STEP_TIMEOUT_MS;
    delete process.env.AI_COACH_STEP_TIMEOUT_MS;
    delete process.env.DEEPSEEK_STEP_TIMEOUT_MS;

    try {
      expect(resolveStepTimeoutMs('deepseek', 'plan-builder')).toBe(300_000);
      expect(resolveStepTimeoutMs('deepseek', 'plan-followup')).toBe(300_000);
      expect(resolveStepTimeoutMs('deepseek', null)).toBe(300_000);
    } finally {
      if (previousGlobal === undefined) {
        delete process.env.AI_COACH_STEP_TIMEOUT_MS;
      } else {
        process.env.AI_COACH_STEP_TIMEOUT_MS = previousGlobal;
      }
      if (previousDeepSeek === undefined) {
        delete process.env.DEEPSEEK_STEP_TIMEOUT_MS;
      } else {
        process.env.DEEPSEEK_STEP_TIMEOUT_MS = previousDeepSeek;
      }
    }
  });

  it('uses provider-specific stream idle timeouts', () => {
    const keys = [
      'AI_COACH_STREAM_IDLE_TIMEOUT_MS',
      'OLLAMA_STREAM_IDLE_TIMEOUT_MS',
      'DEEPSEEK_STREAM_IDLE_TIMEOUT_MS',
      'ALIYUN_STREAM_IDLE_TIMEOUT_MS',
      'OPENROUTER_STREAM_IDLE_TIMEOUT_MS',
      'SELF_HOST_MODE',
      'DEPLOYMENT_MODE',
      'AI_BASE_URL',
    ] as const;
    const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
    for (const k of keys) delete process.env[k];
    try {
      expect(resolveStreamIdleTimeoutMs('deepseek')).toBe(60_000);
      expect(resolveStreamIdleTimeoutMs('aliyun')).toBe(30_000);
      expect(resolveStreamIdleTimeoutMs('openrouter')).toBe(20_000);
      expect(resolveStreamIdleTimeoutMs('openai')).toBe(20_000);
      expect(resolveStreamIdleTimeoutMs('gemini')).toBe(20_000);
      expect(resolveStreamIdleTimeoutMs('xai')).toBe(20_000);
    } finally {
      for (const k of keys) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
    }
  });

  it('defaults local ollama and self-host loopback custom providers to 180s without affecting cloud defaults', () => {
    const keys = [
      'AI_COACH_STREAM_IDLE_TIMEOUT_MS',
      'OLLAMA_STREAM_IDLE_TIMEOUT_MS',
      'DEEPSEEK_STREAM_IDLE_TIMEOUT_MS',
      'ALIYUN_STREAM_IDLE_TIMEOUT_MS',
      'OPENROUTER_STREAM_IDLE_TIMEOUT_MS',
      'SELF_HOST_MODE',
      'DEPLOYMENT_MODE',
      'AI_BASE_URL',
    ] as const;
    const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
    const resetEnv = () => {
      for (const k of keys) delete process.env[k];
    };
    try {
      resetEnv();
      expect(resolveStreamIdleTimeoutMs('ollama')).toBe(180_000);

      // Global override takes precedence over OLLAMA_STREAM_IDLE_TIMEOUT_MS and default
      process.env.AI_COACH_STREAM_IDLE_TIMEOUT_MS = '90000';
      process.env.OLLAMA_STREAM_IDLE_TIMEOUT_MS = '240000';
      expect(resolveStreamIdleTimeoutMs('ollama')).toBe(90_000);

      // OLLAMA_STREAM_IDLE_TIMEOUT_MS applies when global override is unset
      delete process.env.AI_COACH_STREAM_IDLE_TIMEOUT_MS;
      expect(resolveStreamIdleTimeoutMs('ollama')).toBe(240_000);

      // Local models and non-OpenRouter remote providers must never read OPENROUTER_STREAM_IDLE_TIMEOUT_MS
      resetEnv();
      process.env.OPENROUTER_STREAM_IDLE_TIMEOUT_MS = '15000';
      expect(resolveStreamIdleTimeoutMs('ollama')).toBe(180_000);
      expect(resolveStreamIdleTimeoutMs('openrouter')).toBe(15_000);
      expect(resolveStreamIdleTimeoutMs('openai')).toBe(20_000);
      expect(resolveStreamIdleTimeoutMs('gemini')).toBe(20_000);
      expect(resolveStreamIdleTimeoutMs('xai')).toBe(20_000);
      expect(
        resolveStreamIdleTimeoutMs(
          'custom-openai-compatible',
          'https://api.example.com/v1',
        ),
      ).toBe(20_000);

      // Cloud mode guardrail keeps remote default even for ollama
      process.env.DEPLOYMENT_MODE = 'cloud';
      expect(resolveStreamIdleTimeoutMs('ollama')).toBe(20_000);
      delete process.env.DEPLOYMENT_MODE;

      process.env.SELF_HOST_MODE = 'core-local';
      expect(
        resolveStreamIdleTimeoutMs(
          'custom-openai-compatible',
          'http://127.0.0.1:11434/v1',
        ),
      ).toBe(180_000);
      expect(
        resolveStreamIdleTimeoutMs(
          'custom-openai-compatible',
          'http://localhost:1234/v1',
        ),
      ).toBe(180_000);
      expect(
        resolveStreamIdleTimeoutMs(
          'custom-openai-compatible',
          'http://LOCALHOST.:1234/v1',
        ),
      ).toBe(180_000);
      expect(
        resolveStreamIdleTimeoutMs(
          'custom-openai-compatible',
          'http://[::1]:11434/v1',
        ),
      ).toBe(180_000);
      expect(
        resolveStreamIdleTimeoutMs(
          'custom-openai-compatible',
          'http://host.docker.internal:11434/v1',
        ),
      ).toBe(180_000);
      expect(
        resolveStreamIdleTimeoutMs(
          'custom-openai-compatible',
          'http://HOST.DOCKER.INTERNAL.:11434/v1',
        ),
      ).toBe(180_000);
      expect(
        resolveStreamIdleTimeoutMs(
          'custom-openai-compatible',
          'http://192.168.1.50:11434/v1',
        ),
      ).toBe(180_000);
      expect(
        resolveStreamIdleTimeoutMs(
          'custom-openai-compatible',
          'http://mac-studio.local:11434/v1',
        ),
      ).toBe(180_000);
      expect(
        resolveStreamIdleTimeoutMs(
          'custom-openai-compatible',
          'http://[fd00::1]:11434/v1',
        ),
      ).toBe(180_000);
      expect(
        resolveStreamIdleTimeoutMs(
          'custom-openai-compatible',
          'http://[fe80::1]:11434/v1',
        ),
      ).toBe(180_000);

      // Runtime env AI_BASE_URL (e.g. written by SelfHostAiConfigurationService) is picked up when baseUrl arg is omitted
      process.env.AI_BASE_URL = 'http://127.0.0.1:11434/v1';
      expect(resolveStreamIdleTimeoutMs('custom-openai-compatible')).toBe(
        180_000,
      );
      delete process.env.AI_BASE_URL;

      // Remote HTTPS or invalid baseUrl stays at remote/openrouter timeout even in self-host mode
      delete process.env.OPENROUTER_STREAM_IDLE_TIMEOUT_MS;
      expect(
        resolveStreamIdleTimeoutMs(
          'custom-openai-compatible',
          'https://api.example.com/v1',
        ),
      ).toBe(20_000);
      expect(
        resolveStreamIdleTimeoutMs('custom-openai-compatible', 'not-a-url'),
      ).toBe(20_000);

      // Cloud mode (unset or invalid SELF_HOST_MODE like "false"/"off") keeps 20_000 for custom-openai-compatible
      delete process.env.SELF_HOST_MODE;
      expect(
        resolveStreamIdleTimeoutMs(
          'custom-openai-compatible',
          'http://127.0.0.1:11434/v1',
        ),
      ).toBe(20_000);
      process.env.SELF_HOST_MODE = 'false';
      expect(
        resolveStreamIdleTimeoutMs(
          'custom-openai-compatible',
          'http://127.0.0.1:11434/v1',
        ),
      ).toBe(20_000);
      process.env.SELF_HOST_MODE = 'off';
      expect(
        resolveStreamIdleTimeoutMs(
          'custom-openai-compatible',
          'http://127.0.0.1:11434/v1',
        ),
      ).toBe(20_000);

      // Invalid, non-positive, or int32-overflow env values fall back safely
      resetEnv();
      process.env.AI_COACH_STREAM_IDLE_TIMEOUT_MS = 'not-a-number';
      process.env.OLLAMA_STREAM_IDLE_TIMEOUT_MS = 'Infinity';
      expect(resolveStreamIdleTimeoutMs('ollama')).toBe(180_000);
      process.env.AI_COACH_STREAM_IDLE_TIMEOUT_MS = '0';
      process.env.OLLAMA_STREAM_IDLE_TIMEOUT_MS = '-100';
      expect(resolveStreamIdleTimeoutMs('ollama')).toBe(180_000);
      process.env.AI_COACH_STREAM_IDLE_TIMEOUT_MS = '9999999999999';
      expect(resolveStreamIdleTimeoutMs('ollama')).toBe(180_000);
    } finally {
      for (const k of keys) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
    }
  });

  it('ignores non-finite, non-positive, and overflowing step timeout overrides', () => {
    const keys = [
      'AI_COACH_STEP_TIMEOUT_MS',
      'DEEPSEEK_STEP_TIMEOUT_MS',
      'ALIYUN_STEP_TIMEOUT_MS',
      'OPENROUTER_STEP_TIMEOUT_MS',
    ] as const;
    const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
    for (const k of keys) delete process.env[k];
    try {
      process.env.AI_COACH_STEP_TIMEOUT_MS = 'invalid';
      process.env.OPENROUTER_STEP_TIMEOUT_MS = 'Infinity';
      expect(resolveStepTimeoutMs('ollama')).toBe(300_000);

      process.env.AI_COACH_STEP_TIMEOUT_MS = '0';
      process.env.DEEPSEEK_STEP_TIMEOUT_MS = '-1';
      expect(resolveStepTimeoutMs('deepseek')).toBe(300_000);

      process.env.AI_COACH_STEP_TIMEOUT_MS = '9999999999999';
      expect(resolveStepTimeoutMs('openrouter')).toBe(300_000);

      // OPENROUTER_STEP_TIMEOUT_MS applies only to openrouter, never other providers
      delete process.env.AI_COACH_STEP_TIMEOUT_MS;
      process.env.OPENROUTER_STEP_TIMEOUT_MS = '90000';
      expect(resolveStepTimeoutMs('openrouter')).toBe(90_000);
      expect(resolveStepTimeoutMs('openai')).toBe(300_000);
      expect(resolveStepTimeoutMs('gemini')).toBe(300_000);
      expect(resolveStepTimeoutMs('xai')).toBe(300_000);
      expect(resolveStepTimeoutMs('ollama')).toBe(300_000);
      expect(resolveStepTimeoutMs('custom-openai-compatible')).toBe(300_000);
    } finally {
      for (const k of keys) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
    }
  });

  it('allows a 25s local ollama prefill under the default idle timeout and still times out past the limit', async () => {
    jest.useFakeTimers();
    const savedGlobal = process.env.AI_COACH_STREAM_IDLE_TIMEOUT_MS;
    const savedOllama = process.env.OLLAMA_STREAM_IDLE_TIMEOUT_MS;
    const savedDeploymentMode = process.env.DEPLOYMENT_MODE;
    delete process.env.AI_COACH_STREAM_IDLE_TIMEOUT_MS;
    delete process.env.OLLAMA_STREAM_IDLE_TIMEOUT_MS;
    delete process.env.DEPLOYMENT_MODE;
    try {
      const ollamaIdleTimeoutMs = resolveStreamIdleTimeoutMs('ollama');
      const onTimeout = jest.fn();
      const slowPrefillIterator: AsyncIterator<{ type: string; text: string }> =
        {
          next: () =>
            new Promise((resolve) => {
              setTimeout(() => {
                resolve({
                  done: false,
                  value: { type: 'text-delta', text: 'Ready' },
                });
              }, 25_000);
            }),
        };

      const prefillPromise = nextStreamPartWithTimeouts({
        iterator: slowPrefillIterator,
        stepDeadlineAt: Date.now() + 300_000,
        step: 1,
        streamIdleTimeoutMs: ollamaIdleTimeoutMs,
        stepTimeoutMs: 300_000,
        onTimeout,
      });

      await jest.advanceTimersByTimeAsync(25_000);
      await expect(prefillPromise).resolves.toEqual({
        done: false,
        value: { type: 'text-delta', text: 'Ready' },
      });
      expect(onTimeout).not.toHaveBeenCalled();

      let stalledKind: string | null = null;
      const stalledIterator: AsyncIterator<unknown> = {
        next: () => new Promise(() => undefined),
      };
      const stalledPromise = nextStreamPartWithTimeouts({
        iterator: stalledIterator,
        stepDeadlineAt: Date.now() + 300_000,
        step: 1,
        streamIdleTimeoutMs: ollamaIdleTimeoutMs,
        stepTimeoutMs: 300_000,
        onTimeout: (kind) => {
          stalledKind = kind;
        },
      });
      // Attach rejection expectation before advancing timers to avoid unhandled rejection warnings
      const stalledAssertion = expect(stalledPromise).rejects.toMatchObject({
        code: 'AI_COACH_STREAM_IDLE_TIMEOUT',
      });
      await jest.advanceTimersByTimeAsync(ollamaIdleTimeoutMs);
      await stalledAssertion;
      expect(stalledKind).toBe('stream_idle');
    } finally {
      if (savedGlobal === undefined) {
        delete process.env.AI_COACH_STREAM_IDLE_TIMEOUT_MS;
      } else {
        process.env.AI_COACH_STREAM_IDLE_TIMEOUT_MS = savedGlobal;
      }
      if (savedOllama === undefined) {
        delete process.env.OLLAMA_STREAM_IDLE_TIMEOUT_MS;
      } else {
        process.env.OLLAMA_STREAM_IDLE_TIMEOUT_MS = savedOllama;
      }
      if (savedDeploymentMode === undefined) {
        delete process.env.DEPLOYMENT_MODE;
      } else {
        process.env.DEPLOYMENT_MODE = savedDeploymentMode;
      }
      jest.useRealTimers();
    }
  });

  it('keeps plan-specific progress copy out of ordinary conversations', () => {
    expect(progressForModelStep(null, 1)).toBe('thinking');
    expect(
      progressForModelStep(
        {
          name: 'readiness-check',
          description: '',
          whenToUse: '',
          suggestedTools: [],
          prompt: '',
          activatedBy: 'test',
        },
        2,
      ),
    ).toBe('thinking');
  });

  it('preserves detailed progress for plan-builder conversations', () => {
    const planBuilder = {
      name: 'plan-builder',
      description: '',
      whenToUse: '',
      suggestedTools: [],
      prompt: '',
      activatedBy: 'test',
    };

    expect(progressForModelStep(planBuilder, 1)).toBe('analyzing_request');
    expect(progressForModelStep(planBuilder, 2)).toBe('synthesizing_evidence');
    expect(progressForModelStep(planBuilder, 3)).toBe('drafting_plan');
  });

  it('keeps text-only final-step deltas visible', () => {
    expect(
      visibleCoachTextForCompletedStep({
        text: '这是最终答复',
        hasToolCalls: false,
      }),
    ).toBe('这是最终答复');
  });

  it('hides model process narration from tool-call steps', () => {
    expect(
      visibleCoachTextForCompletedStep({
        text: "I'll load your plan. Here's the picture.",
        hasToolCalls: true,
      }),
    ).toBe('');
  });

  it('reports a stalled stream when no new part arrives within the idle timeout', async () => {
    let timeoutKind: string | null = null;
    const iterator: AsyncIterator<unknown> = {
      next: () => new Promise(() => undefined),
    };

    await expect(
      nextStreamPartWithTimeouts({
        iterator,
        stepDeadlineAt: null,
        step: 2,
        streamIdleTimeoutMs: 5,
        stepTimeoutMs: 50,
        onTimeout: (kind) => {
          timeoutKind = kind;
        },
      }),
    ).rejects.toMatchObject({
      code: 'AI_COACH_STREAM_IDLE_TIMEOUT',
    });
    expect(timeoutKind).toBe('stream_idle');
  });

  it('keeps a wider absolute step deadline as the final per-step guardrail', async () => {
    let timeoutKind: string | null = null;
    const iterator: AsyncIterator<unknown> = {
      next: () => new Promise(() => undefined),
    };

    await expect(
      nextStreamPartWithTimeouts({
        iterator,
        stepDeadlineAt: Date.now() + 5,
        step: 3,
        streamIdleTimeoutMs: 50,
        stepTimeoutMs: 5,
        onTimeout: (kind) => {
          timeoutKind = kind;
        },
      }),
    ).rejects.toMatchObject({
      code: 'AI_COACH_STEP_TIMEOUT',
    });
    expect(timeoutKind).toBe('step');
  });

  it('excludes a bounded delegated task from the parent model idle and step deadlines', async () => {
    let waiting = true;
    let deadline = Date.now() + 5;
    const iterator: AsyncIterator<string> = {
      next: async () => {
        const started = Date.now();
        await new Promise((resolve) => setTimeout(resolve, 30));
        deadline += Date.now() - started;
        waiting = false;
        return { done: false, value: 'weekly task completed' };
      },
    };
    const onTimeout = jest.fn();
    await expect(
      nextStreamPartWithTimeouts({
        iterator,
        stepDeadlineAt: deadline,
        getStepDeadlineAt: () => deadline,
        isWaitingForModelTask: () => waiting,
        step: 1,
        streamIdleTimeoutMs: 5,
        stepTimeoutMs: 5,
        onTimeout,
      }),
    ).resolves.toEqual({ done: false, value: 'weekly task completed' });
    expect(onTimeout).not.toHaveBeenCalled();
  });

  it('resets stream-idle detection after every received part', async () => {
    let part = 0;
    const iterator: AsyncIterator<number> = {
      next: async () => {
        await new Promise((resolve) => setTimeout(resolve, 3));
        part += 1;
        return { done: false, value: part };
      },
    };
    const stepDeadlineAt = Date.now() + 100;

    const first = await nextStreamPartWithTimeouts({
      iterator,
      stepDeadlineAt,
      step: 1,
      streamIdleTimeoutMs: 20,
      stepTimeoutMs: 100,
      onTimeout: () => undefined,
    });
    const second = await nextStreamPartWithTimeouts({
      iterator,
      stepDeadlineAt,
      step: 1,
      streamIdleTimeoutMs: 20,
      stepTimeoutMs: 100,
      onTimeout: () => undefined,
    });

    expect(first.value).toBe(1);
    expect(second.value).toBe(2);
  });

  it('converts OpenAI-compatible tool call history into AI SDK model messages', () => {
    const messages = toAiSdkModelMessages([
      { role: 'system', content: 'system prompt' },
      { role: 'user', content: 'show my zones' },
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: 'call_1',
            type: 'function',
            function: {
              name: 'profile_zones',
              arguments: JSON.stringify({ sportType: 'RUN' }),
            },
          },
        ],
      },
      {
        role: 'tool',
        tool_call_id: 'call_1',
        content: JSON.stringify({ zones: [1, 2, 3] }),
      },
      { role: 'assistant', content: 'Here are your zones.' },
    ] as ChatCompletionMessageParam[]);

    expect(messages).toEqual([
      { role: 'system', content: 'system prompt' },
      { role: 'user', content: 'show my zones' },
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            toolCallId: 'call_1',
            toolName: 'profile_zones',
            input: { sportType: 'RUN' },
          },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call_1',
            toolName: 'profile_zones',
            output: {
              type: 'text',
              value: JSON.stringify({ zones: [1, 2, 3] }),
            },
          },
        ],
      },
      {
        role: 'assistant',
        content: [{ type: 'text', text: 'Here are your zones.' }],
      },
    ]);
  });

  it('does not stop at a proposal card before the coaching explanation', () => {
    expect(
      stopAfterUiSurfaceTool({
        steps: [
          {
            toolResults: [
              {
                toolName: 'present_coach_plan_draft',
                output: { kind: 'coach_plan_draft' },
              },
            ],
          },
        ],
      }),
    ).toBe(false);

    expect(
      stopAfterUiSurfaceTool({
        steps: [
          {
            toolResults: [
              {
                toolName: 'present_coach_plan_draft',
                output: {
                  error: 'missing workouts',
                  stage: 'validate_input',
                },
              },
            ],
          },
        ],
      }),
    ).toBe(false);

    expect(
      stopAfterUiSurfaceTool({
        steps: [
          {
            toolResults: [
              {
                toolName: 'fitness_evidence',
                output: {
                  kind: 'fitness_assessment_result',
                  status: 'WAITING_DATA',
                },
              },
            ],
          },
        ],
      }),
    ).toBe(false);
    expect(
      stopAfterUiSurfaceTool({
        steps: [
          {
            toolResults: [
              {
                toolName: 'fitness_evidence',
                output: {
                  kind: 'fitness_assessment_result',
                  preparationStatus: 'READY',
                },
              },
            ],
          },
        ],
      }),
    ).toBe(false);

    expect(
      stopAfterUiSurfaceTool({
        steps: [
          {
            toolResults: [
              {
                toolName: 'coach_decision_draft',
                output: { kind: 'coach_decision_draft' },
              },
            ],
          },
        ],
      }),
    ).toBe(false);
  });

  it('suppresses same-step prose only for self-contained proposal surfaces', () => {
    expect(
      suppressTextForSelfContainedUiSurface([{ name: 'ask_user_question' }]),
    ).toBe(true);
    expect(
      suppressTextForSelfContainedUiSurface([{ name: 'coach_decision_draft' }]),
    ).toBe(false);
    expect(
      suppressTextForSelfContainedUiSurface([{ name: 'plan.day_view' }]),
    ).toBe(false);
  });

  it('detects ask_user_question validation failures for retry fallback', () => {
    expect(
      detectUiSurfacePayloadError({
        result: {
          id: 'call_1',
          name: 'ask_user_question',
          input: {
            questions: [
              {
                id: 'q1',
                header: '目标',
                question: '你的目标?',
                options: [{ value: 'a', label: 'A', description: null }],
              },
            ],
          },
          output: {
            error: 'questions[0].options[0].description must be a string',
            code: 'INVALID_INPUT',
            stage: 'validate_input',
          },
          ok: false,
        },
        attempt: 2,
        input: {
          questions: [
            {
              id: 'q1',
              header: '目标',
              question: '你的目标?',
              options: [{ value: 'a', label: 'A', description: null }],
            },
          ],
        },
      }),
    ).toMatchObject({
      toolName: 'ask_user_question',
      stage: 'validate_input',
      code: 'INVALID_INPUT',
    });
  });

  it('ignores successful ask_user_question output', () => {
    expect(
      detectUiSurfacePayloadError({
        result: {
          id: 'call_1',
          name: 'ask_user_question',
          input: { questions: [] },
          output: { kind: 'ask_user_question', questions: [] },
          ok: true,
        },
        attempt: 1,
        input: { questions: [] },
      }),
    ).toBeNull();
  });

  it('stops UI surface validation after max attempts', () => {
    const state = {
      uiSurfaceValidationFailureCount: UI_SURFACE_MAX_VALIDATION_ATTEMPTS,
      uiSurfacePayloadError: { toolName: 'ask_user_question' },
      emitUiSurfaceFallback: false,
    };

    expect(stopAfterUiSurfaceValidationExhausted(state)({ steps: [] })).toBe(
      true,
    );
    expect(state.emitUiSurfaceFallback).toBe(true);
  });

  it('bounds validation attempts by the run override instead of the card default', () => {
    const state = {
      uiSurfaceValidationFailureCount: UI_SURFACE_MAX_VALIDATION_ATTEMPTS + 1,
      uiSurfaceMaxValidationAttempts: 8,
      uiSurfacePayloadError: { toolName: 'submit_plan_week' },
      emitUiSurfaceFallback: false,
    };
    const stop = stopAfterUiSurfaceValidationExhausted(state);

    expect(stop({ steps: [] })).toBe(false);
    expect(state.emitUiSurfaceFallback).toBe(false);
    state.uiSurfaceValidationFailureCount = 8;
    expect(stop({ steps: [] })).toBe(true);
    expect(state.emitUiSurfaceFallback).toBe(true);
  });

  it('allows retry before max UI surface validation attempts', () => {
    const state = {
      uiSurfaceValidationFailureCount: UI_SURFACE_MAX_VALIDATION_ATTEMPTS - 1,
      uiSurfacePayloadError: { toolName: 'ask_user_question' },
      emitUiSurfaceFallback: false,
    };

    expect(stopAfterUiSurfaceValidationExhausted(state)({ steps: [] })).toBe(
      false,
    );
    expect(state.emitUiSurfaceFallback).toBe(false);
  });

  it('classifies model failures with fine-grained codes and retryability', () => {
    const disconnected = new AbortController();
    disconnected.abort('client_disconnected');
    expect(
      classifyCoachModelError(new Error('aborted'), disconnected.signal),
    ).toEqual({ code: 'client_disconnected', retryable: false });

    const upstream502 = Object.assign(new Error('Bad Gateway'), {
      statusCode: 502,
    });
    expect(classifyCoachModelError(upstream502)).toEqual({
      code: 'upstream_502',
      statusCode: 502,
      retryable: true,
    });

    const upstream400 = Object.assign(new Error('Bad Request'), {
      statusCode: 400,
    });
    expect(classifyCoachModelError(upstream400)).toEqual({
      code: 'upstream_400',
      statusCode: 400,
      retryable: false,
    });

    const socketReset = new Error('fetch failed', {
      cause: Object.assign(new Error('read ECONNRESET'), {
        code: 'ECONNRESET',
      }),
    });
    expect(classifyCoachModelError(socketReset)).toEqual({
      code: 'network_error',
      retryable: true,
    });

    expect(
      classifyCoachModelError(new Error('AI_COACH_DELIVERY_SUMMARY_EMPTY')),
    ).toEqual({ code: 'delivery_summary_empty', retryable: false });

    expect(classifyCoachModelError(new Error('unexpected failure'))).toEqual({
      code: 'unknown',
      retryable: false,
    });
  });

  describe('U-35-4: reasoning-length recovery, read-loop & input-token breakers, and older read compaction', () => {
    type StreamChunk =
      Awaited<
        ReturnType<MockLanguageModelV3['doStream']>
      >['stream'] extends ReadableStream<infer T>
        ? T
        : never;

    const makeUsage = (
      inputTotal: number,
      outputTotal = 64,
      reasoning = 0,
    ) => ({
      inputTokens: {
        total: inputTotal,
        noCache: inputTotal,
        cacheRead: 0,
        cacheWrite: 0,
      },
      outputTokens: {
        total: outputTotal,
        text: Math.max(0, outputTotal - reasoning),
        reasoning,
      },
    });

    const createRuntimeCtx = (): AiToolContext =>
      ({
        signal: new AbortController().signal,
        lang: 'en',
        sid: 'test-u35-4-session',
        session: { user: { id: 'athlete-u35-4' } },
        userService: { getPreferredTimezone: async () => 'UTC' },
        i18n: { t: (key: string) => key },
      }) as unknown as AiToolContext;

    const stubUpstream = (
      model: MockLanguageModelV3,
      modelName = 'deepseek-v4-pro',
    ) => {
      jest
        .spyOn(coachUpstreamAdapter, 'getCoachUpstreamProvider')
        .mockReturnValue('deepseek');
      jest
        .spyOn(coachUpstreamAdapter, 'getCoachModel')
        .mockReturnValue(modelName);
      jest
        .spyOn(coachUpstreamAdapter, 'createCoachLanguageModel')
        .mockReturnValue(model as never);
      jest
        .spyOn(coachUpstreamAdapter, 'getCoachBaseUrlForLog')
        .mockReturnValue('https://api.deepseek.com');
    };

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('recovers automatically with thinking=false and deliveryOnly=true when reasoning exhausts length with empty visible text', async () => {
      const profileTool: AiToolDef = {
        name: 'profile.current',
        kind: 'read',
        cost: 'low',
        description: 'Read current profile',
        parameters: {
          type: 'object',
          properties: {},
          additionalProperties: false,
        },
        execute: async () => ({
          zones: [
            {
              sportType: 'RUN',
              zoneType: 'PACE',
              effectiveSince: '2027-01-01T19:14:21.805Z',
            },
          ],
        }),
      };

      let call = 0;
      const mockModel = new MockLanguageModelV3({
        doStream: async () => {
          const idx = call++;
          if (idx === 0) {
            return {
              stream: convertArrayToReadableStream<StreamChunk>([
                { type: 'stream-start', warnings: [] },
                {
                  type: 'tool-call',
                  toolCallId: 'prof-1',
                  toolName: 'profile_current',
                  input: JSON.stringify({}),
                },
                {
                  type: 'finish',
                  finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
                  usage: makeUsage(4000, 32, 0),
                },
              ]),
            };
          }
          if (idx === 1) {
            return {
              stream: convertArrayToReadableStream<StreamChunk>([
                { type: 'stream-start', warnings: [] },
                { type: 'reasoning-start', id: 'r-1' },
                {
                  type: 'reasoning-delta',
                  id: 'r-1',
                  delta: 'R'.repeat(40_000),
                },
                { type: 'reasoning-end', id: 'r-1' },
                {
                  type: 'finish',
                  finishReason: { unified: 'length', raw: 'length' },
                  usage: makeUsage(8000, 6144, 6144),
                },
              ]),
            };
          }
          return {
            stream: convertArrayToReadableStream<StreamChunk>([
              { type: 'stream-start', warnings: [] },
              { type: 'text-start', id: 'txt-recover' },
              {
                type: 'text-delta',
                id: 'txt-recover',
                delta:
                  'Your custom pace zones took effect on 2027-01-01; earlier runs keep their recorded snapshots.',
              },
              { type: 'text-end', id: 'txt-recover' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: makeUsage(3000, 80, 0),
              },
            ]),
          };
        },
      });
      stubUpstream(mockModel, 'deepseek-v4-pro');

      const events: CoachQueryYield[] = [];
      for await (const ev of streamCoachAnswer({
        ctx: createRuntimeCtx(),
        tools: [profileTool],
        thinking: true,
        messages: [{ role: 'user', content: 'Why do my pace zones differ?' }],
      })) {
        events.push(ev);
      }

      expect(mockModel.doStreamCalls).toHaveLength(3);
      // Step 2 ran with thinking enabled; Step 3 (recovery) ran with thinking disabled and deliveryOnly (no tools).
      expect(mockModel.doStreamCalls[1].providerOptions).toMatchObject({
        deepseek: { thinking: { type: 'enabled' }, reasoningEffort: 'low' },
      });
      expect(mockModel.doStreamCalls[2].providerOptions).toEqual({
        deepseek: { thinking: { type: 'disabled' } },
      });
      expect(mockModel.doStreamCalls[2].tools ?? []).toHaveLength(0);
      expect(mockModel.doStreamCalls[2].toolChoice).toEqual({ type: 'none' });
      // Collected tool evidence from step 1 is preserved in the folded recovery prompt.
      expect(JSON.stringify(mockModel.doStreamCalls[2].prompt)).toContain(
        '2027-01-01T19:14:21.805Z',
      );

      const result = events.find((e) => e.type === 'result');
      expect(result).toMatchObject({
        type: 'result',
        subtype: 'success',
        is_error: false,
        result: expect.stringContaining('2027-01-01'),
      });
      // All 3 steps' usage events are emitted once each (zero double billing, zero drop).
      const usageEvents = events.filter((e) => e.type === 'model_usage');
      expect(usageEvents).toHaveLength(3);
    });

    it('caps reasoning-length recovery at 1 attempt so repeated length+empty never infinite-loops', async () => {
      let call = 0;
      const mockModel = new MockLanguageModelV3({
        doStream: async () => {
          call += 1;
          return {
            stream: convertArrayToReadableStream<StreamChunk>([
              { type: 'stream-start', warnings: [] },
              { type: 'reasoning-start', id: `r-${call}` },
              {
                type: 'reasoning-delta',
                id: `r-${call}`,
                delta: 'Long reasoning without final text',
              },
              { type: 'reasoning-end', id: `r-${call}` },
              {
                type: 'finish',
                finishReason: { unified: 'length', raw: 'length' },
                usage: makeUsage(4000, 6144, 6144),
              },
            ]),
          };
        },
      });
      stubUpstream(mockModel, 'deepseek-v4-pro');

      const events: CoachQueryYield[] = [];
      for await (const ev of streamCoachAnswer({
        ctx: createRuntimeCtx(),
        tools: [],
        thinking: true,
        messages: [{ role: 'user', content: 'Explain my zones' }],
      })) {
        events.push(ev);
      }

      // 1 initial attempt + 1 recovery attempt = 2 total calls, then terminates cleanly.
      expect(mockModel.doStreamCalls).toHaveLength(2);
      expect(mockModel.doStreamCalls[1].providerOptions).toEqual({
        deepseek: { thinking: { type: 'disabled' } },
      });
      expect(events.find((e) => e.type === 'result')).toBeDefined();
    });

    it('enforces tightened single-tool caps (training.aggregate=3, profile.current=2, docs.get=3) and global read-only cap=8 without counting mutations', () => {
      expect(READ_LOOP_TOTAL_READ_CALLS_LIMIT).toBe(8);

      // training.aggregate 3rd call trips repeated_read_tool_budget
      expect(
        detectNoProgressReadLoop([
          {
            toolResults: [
              { toolName: 'training_aggregate', input: { a: 1 }, output: {} },
            ],
          },
          {
            toolResults: [
              { toolName: 'training_aggregate', input: { a: 2 }, output: {} },
            ],
          },
          {
            toolResults: [
              { toolName: 'training.aggregate', input: { a: 3 }, output: {} },
            ],
          },
        ]),
      ).toMatchObject({
        reason: 'repeated_read_tool_budget',
        count: 3,
      });

      // profile.current 2nd call trips repeated_read_tool_budget
      expect(
        detectNoProgressReadLoop([
          {
            toolResults: [
              { toolName: 'profile_current', input: { s: 1 }, output: {} },
            ],
          },
          {
            toolResults: [
              { toolName: 'profile.current', input: { s: 2 }, output: {} },
            ],
          },
        ]),
      ).toMatchObject({
        reason: 'repeated_read_tool_budget',
        count: 2,
      });

      // docs.get 3rd call trips repeated_read_tool_budget
      expect(
        detectNoProgressReadLoop([
          {
            toolResults: [
              { toolName: 'docs_get', input: { ref: 'a' }, output: {} },
            ],
          },
          {
            toolResults: [
              { toolName: 'docs_get', input: { ref: 'b' }, output: {} },
            ],
          },
          {
            toolResults: [
              { toolName: 'docs.get', input: { ref: 'c' }, output: {} },
            ],
          },
        ]),
      ).toMatchObject({
        reason: 'repeated_read_tool_budget',
        count: 3,
      });

      // 8 mixed read-only tools trip total_read_tool_budget
      const mixedReads = [
        { toolName: 'training_aggregate', input: { i: 1 } },
        { toolName: 'training_aggregate', input: { i: 2 } },
        { toolName: 'docs_get', input: { ref: '1' } },
        { toolName: 'docs_get', input: { ref: '2' } },
        { toolName: 'activity_search', input: { q: '1' } },
        { toolName: 'activity_search', input: { q: '2' } },
        { toolName: 'profile_current', input: {} },
        { toolName: 'bests_summary', input: {} },
      ].map((entry) => ({
        toolResults: [{ ...entry, output: { ok: true } }],
      }));
      expect(detectNoProgressReadLoop(mixedReads.slice(0, 7))).toBeNull();
      expect(detectNoProgressReadLoop(mixedReads)).toMatchObject({
        reason: 'total_read_tool_budget',
        count: 8,
      });

      // Mutation / proposal / calendar-edit / UI / skill tools are excluded from the 8-call read-only cap.
      const mixedWithWrites = [
        { toolName: 'profile_current', input: {} },
        { toolName: 'training_aggregate', input: { i: 1 } },
        { toolName: 'skill_activate', input: { name: 'schedule-management' } },
        { toolName: 'plan_calendar_edit', input: { action: 'EDIT' } },
        { toolName: 'metric_propose_mutation', input: { metric: 'LTHR' } },
        { toolName: 'mutation_activity_description', input: { id: 'a' } },
        { toolName: 'memory_propose_update', input: { section: 'goals' } },
        {
          toolName: 'present_training_visualization',
          input: { source: 'PMC' },
        },
        { toolName: 'activity_search', input: { q: '1' } },
      ].map((entry) => ({
        toolResults: [{ ...entry, output: { ok: true } }],
      }));
      expect(detectNoProgressReadLoop(mixedWithWrites)).toBeNull();
    });

    it('triggers deliveryOnly soft-breaker when cumulativeInputTokens exceeds 250K (or env override) with tool evidence', async () => {
      const previousLimit = process.env.AI_COACH_TURN_INPUT_TOKEN_SOFT_LIMIT;
      delete process.env.AI_COACH_TURN_INPUT_TOKEN_SOFT_LIMIT;
      expect(resolveCoachTurnInputTokenSoftLimit()).toBe(250_000);
      expect(resolveCoachTurnInputTokenSoftLimit('120000')).toBe(120_000);

      try {
        const readTool: AiToolDef = {
          name: 'metric.current',
          kind: 'read',
          cost: 'low',
          description: 'Read current metrics',
          parameters: {
            type: 'object',
            properties: { metric: { type: 'string' } },
            additionalProperties: false,
          },
          execute: async (_ctx, input) => ({ ok: true, input }),
        };

        let call = 0;
        const mockModel = new MockLanguageModelV3({
          doStream: async () => {
            const idx = call++;
            if (idx === 0) {
              return {
                stream: convertArrayToReadableStream<StreamChunk>([
                  { type: 'stream-start', warnings: [] },
                  {
                    type: 'tool-call',
                    toolCallId: 'm-1',
                    toolName: 'metric_current',
                    input: JSON.stringify({ metric: 'VO2_MAX' }),
                  },
                  {
                    type: 'finish',
                    finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
                    usage: makeUsage(140_000, 32, 0),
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
                    toolCallId: 'm-2',
                    toolName: 'metric_current',
                    input: JSON.stringify({ metric: 'LTHR' }),
                  },
                  {
                    type: 'finish',
                    finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
                    usage: makeUsage(130_000, 32, 0),
                  },
                ]),
              };
            }
            return {
              stream: convertArrayToReadableStream<StreamChunk>([
                { type: 'stream-start', warnings: [] },
                { type: 'text-start', id: 'txt-final' },
                {
                  type: 'text-delta',
                  id: 'txt-final',
                  delta: 'Concise answer from retrieved metrics.',
                },
                { type: 'text-end', id: 'txt-final' },
                {
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: makeUsage(5000, 48, 0),
                },
              ]),
            };
          },
        });
        stubUpstream(mockModel, 'deepseek-chat');

        const events: CoachQueryYield[] = [];
        for await (const ev of streamCoachAnswer({
          ctx: createRuntimeCtx(),
          tools: [readTool],
          maxSteps: 10,
          messages: [{ role: 'user', content: 'Check my metrics' }],
        })) {
          events.push(ev);
        }

        // Step 1 (140K) + Step 2 (130K) = 270K > 250K -> Step 3 forced into deliveryOnly!
        expect(mockModel.doStreamCalls).toHaveLength(3);
        expect(mockModel.doStreamCalls[1].tools?.length).toBeGreaterThan(0);
        expect(mockModel.doStreamCalls[2].tools ?? []).toHaveLength(0);
        expect(mockModel.doStreamCalls[2].toolChoice).toEqual({ type: 'none' });
        expect(events.find((e) => e.type === 'result')).toMatchObject({
          type: 'result',
          subtype: 'success',
          is_error: false,
          result: 'Concise answer from retrieved metrics.',
        });
      } finally {
        if (previousLimit === undefined) {
          delete process.env.AI_COACH_TURN_INPUT_TOKEN_SOFT_LIMIT;
        } else {
          process.env.AI_COACH_TURN_INPUT_TOKEN_SOFT_LIMIT = previousLimit;
        }
      }
    });

    it('emits step_budget_exhausted instead of empty success when stream ends with empty text after inputTokenSoftLimitTriggered', async () => {
      const readTool: AiToolDef = {
        name: 'metric.current',
        kind: 'read',
        cost: 'low',
        description: 'Read current metrics',
        parameters: {
          type: 'object',
          properties: { metric: { type: 'string' } },
          additionalProperties: false,
        },
        execute: async (_ctx, input) => ({ ok: true, input }),
      };

      let call = 0;
      const mockModel = new MockLanguageModelV3({
        doStream: async () => {
          const idx = call++;
          if (idx === 0) {
            return {
              stream: convertArrayToReadableStream<StreamChunk>([
                { type: 'stream-start', warnings: [] },
                {
                  type: 'tool-call',
                  toolCallId: 'm-1',
                  toolName: 'metric_current',
                  input: JSON.stringify({ metric: 'VO2_MAX' }),
                },
                {
                  type: 'finish',
                  finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
                  usage: makeUsage(150_000, 32, 0),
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
                  toolCallId: 'm-2',
                  toolName: 'metric_current',
                  input: JSON.stringify({ metric: 'LTHR' }),
                },
                {
                  type: 'finish',
                  finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
                  usage: makeUsage(120_000, 32, 0),
                },
              ]),
            };
          }
          // Delivery-only step closes cleanly with zero visible text and no finish chunk.
          return {
            stream: convertArrayToReadableStream<StreamChunk>([
              { type: 'stream-start', warnings: [] },
            ]),
          };
        },
      });
      stubUpstream(mockModel, 'deepseek-chat');

      const events: CoachQueryYield[] = [];
      for await (const ev of streamCoachAnswer({
        ctx: createRuntimeCtx(),
        tools: [readTool],
        maxSteps: 10,
        messages: [{ role: 'user', content: 'Check my metrics' }],
      })) {
        events.push(ev);
      }

      expect(mockModel.doStreamCalls).toHaveLength(3);
      expect(mockModel.doStreamCalls[2].tools ?? []).toHaveLength(0);
      expect(events.find((e) => e.type === 'result')).toMatchObject({
        type: 'result',
        subtype: 'error_during_execution',
        is_error: true,
        error_code: 'step_budget_exhausted',
      });
    });

    it('preserves distinct training.aggregate slices (PACE vs HEART_RATE, ACTIVITIES vs PMC) and only compacts earlier duplicates of the same canonical query signature', () => {
      const distinctMessages = [
        { role: 'user', content: 'Compare my pace and HR zones plus PMC' },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call-pace',
              toolName: 'training_aggregate',
              input: {
                source: 'ZONE_DISTRIBUTION',
                zoneType: 'PACE',
                sportTypes: ['RUN'],
                from: '2026-12-25',
                to: '2027-01-02',
              },
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call-pace',
              toolName: 'training_aggregate',
              output: {
                type: 'json',
                value: {
                  title: 'Running Pace Zones',
                  notes: ['ZONE_SNAPSHOTS'],
                  provenance: {
                    query: {
                      source: 'ZONE_DISTRIBUTION',
                      zoneType: 'PACE',
                      sportTypes: ['RUN'],
                      from: '2026-12-25',
                      to: '2027-01-02',
                    },
                    matchedCount: 2,
                  },
                  panels: [{ id: 'pace-panel', series: [1, 2, 3] }],
                },
              },
            },
          ],
        },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call-hr',
              toolName: 'training_aggregate',
              input: {
                source: 'ZONE_DISTRIBUTION',
                zoneType: 'HEART_RATE',
                sportTypes: ['RUN'],
                from: '2026-12-25',
                to: '2027-01-02',
              },
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call-hr',
              toolName: 'training_aggregate',
              output: {
                type: 'json',
                value: {
                  title: 'Running HR Zones',
                  notes: ['ZONE_SNAPSHOTS'],
                  provenance: {
                    query: {
                      source: 'ZONE_DISTRIBUTION',
                      zoneType: 'HEART_RATE',
                      sportTypes: ['RUN'],
                      from: '2026-12-25',
                      to: '2027-01-02',
                    },
                    matchedCount: 3,
                  },
                  panels: [{ id: 'hr-panel', series: [4, 5, 6] }],
                },
              },
            },
          ],
        },
      ] as never;

      // Distinct slices (PACE vs HEART_RATE) must NOT compact each other!
      const distinctResult =
        compactOlderReadToolResultsInModelMessages(distinctMessages);
      expect(distinctResult.compactedCount).toBe(0);
      expect(
        (
          (
            distinctResult.messages[2].content as Array<Record<string, unknown>>
          )[0].output as { value: Record<string, unknown> }
        ).value.panels,
      ).toEqual([{ id: 'pace-panel', series: [1, 2, 3] }]);
      expect(
        (
          (
            distinctResult.messages[4].content as Array<Record<string, unknown>>
          )[0].output as { value: Record<string, unknown> }
        ).value.panels,
      ).toEqual([{ id: 'hr-panel', series: [4, 5, 6] }]);

      // Same canonical query signature (with array order normalized) compacts only the earlier duplicate and keeps scalar summary + latest full payload.
      const duplicateMessages = [
        { role: 'user', content: 'Re-check my running+cycling pace zones' },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call-dup-1',
              toolName: 'training_aggregate',
              input: {
                source: 'ZONE_DISTRIBUTION',
                zoneType: 'PACE',
                sportTypes: ['RUN', 'CYCLING'],
                from: '2026-12-25',
                to: '2027-01-02',
              },
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call-dup-1',
              toolName: 'training_aggregate',
              output: {
                type: 'json',
                value: {
                  title: 'Pace Zones',
                  summary: { DURATION_MIN: 120, ACTIVITY_COUNT: 2 },
                  notes: [
                    'ZONE_SNAPSHOTS',
                    'ZONE_CONFIG_CHANGED_AFTER_ACTIVITIES',
                  ],
                  activeZoneSetting: {
                    sportType: 'RUN',
                    effectiveSince: '2027-01-01T19:14:21.805Z',
                  },
                  activitiesBeforeEffectiveSince: 2,
                  activitiesSinceEffectiveSince: 0,
                  provenance: {
                    query: {
                      source: 'ZONE_DISTRIBUTION',
                      zoneType: 'PACE',
                      sportTypes: ['RUN', 'CYCLING'],
                      from: '2026-12-25',
                      to: '2027-01-02',
                    },
                    matchedCount: 2,
                  },
                  panels: [{ id: 'old-dup-panel', series: [1, 2] }],
                },
              },
            },
          ],
        },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call-dup-2',
              toolName: 'training_aggregate',
              input: {
                source: 'ZONE_DISTRIBUTION',
                zoneType: 'PACE',
                sportTypes: ['CYCLING', 'RUN'],
                from: '2026-12-25',
                to: '2027-01-02',
              },
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call-dup-2',
              toolName: 'training_aggregate',
              output: {
                type: 'json',
                value: {
                  title: 'Pace Zones',
                  notes: ['ZONE_SNAPSHOTS'],
                  provenance: {
                    query: {
                      source: 'ZONE_DISTRIBUTION',
                      zoneType: 'PACE',
                      sportTypes: ['CYCLING', 'RUN'],
                      from: '2026-12-25',
                      to: '2027-01-02',
                    },
                    matchedCount: 2,
                  },
                  panels: [{ id: 'latest-dup-panel', series: [3, 4] }],
                },
              },
            },
          ],
        },
      ] as never;

      const dupResult =
        compactOlderReadToolResultsInModelMessages(duplicateMessages);
      expect(dupResult.compactedCount).toBe(1);
      expect(dupResult.messages.map((m) => m.role)).toEqual([
        'user',
        'assistant',
        'tool',
        'assistant',
        'tool',
      ]);
      const oldPart = (
        dupResult.messages[2].content as Array<Record<string, unknown>>
      )[0];
      expect(oldPart.toolCallId).toBe('call-dup-1');
      const oldVal = (oldPart.output as { value: Record<string, unknown> })
        .value;
      expect(oldVal).toMatchObject({
        compacted: true,
        _compacted: true,
        title: 'Pace Zones',
        source: 'ZONE_DISTRIBUTION',
        zoneType: 'PACE',
        summary: { DURATION_MIN: 120, ACTIVITY_COUNT: 2 },
        matchedCount: 2,
        activitiesBeforeEffectiveSince: 2,
        activitiesSinceEffectiveSince: 0,
        effectiveSince: '2027-01-01T19:14:21.805Z',
      });
      expect(oldVal).not.toHaveProperty('panels');
      // Latest matching call stays completely intact.
      const latestPart = (
        dupResult.messages[4].content as Array<Record<string, unknown>>
      )[0];
      expect(latestPart.toolCallId).toBe('call-dup-2');
      expect(
        (latestPart.output as { value: Record<string, unknown> }).value.panels,
      ).toEqual([{ id: 'latest-dup-panel', series: [3, 4] }]);
    });

    it('keeps unique docs.get verbatim across standard 2-step chain, compacts duplicate docs.get at >=2 steps, and compacts unique docs.get at >=4 steps with bounded excerpt', () => {
      const longDocBody = `IMPORTANT_DOC_HEADING: ${'A'.repeat(2400)}`;
      const dupDocBody = `DUPLICATE_DOC_BODY: ${'B'.repeat(2400)}`;

      // Case A: Standard 2-step chain (Step 1 docs.get -> Step 2 training.aggregate -> Step 3 answer):
      // Unique docs.get at ageInSteps=2 must remain 100% verbatim!
      const twoStepMessages = [
        { role: 'user', content: 'Explain zones from docs and my data' },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call-doc-unique',
              toolName: 'docs_get',
              input: { ref: 'en:zones/pace' },
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call-doc-unique',
              toolName: 'docs_get',
              output: {
                type: 'json',
                value: {
                  id: 'doc-1',
                  slug: 'zones/pace',
                  title: 'Pace Zones Guide',
                  content: longDocBody,
                },
              },
            },
          ],
        },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call-agg-1',
              toolName: 'training_aggregate',
              input: { source: 'ZONE_DISTRIBUTION', zoneType: 'PACE' },
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call-agg-1',
              toolName: 'training_aggregate',
              output: {
                type: 'json',
                value: { title: 'Pace Zones', panels: [{ id: 'p1' }] },
              },
            },
          ],
        },
      ] as never;

      const twoStepCompacted =
        compactOlderReadToolResultsInModelMessages(twoStepMessages);
      expect(twoStepCompacted.compactedCount).toBe(0);
      expect(
        (
          (
            twoStepCompacted.messages[2].content as Array<
              Record<string, unknown>
            >
          )[0].output as { value: Record<string, unknown> }
        ).value.content,
      ).toBe(longDocBody);

      // Case B: Duplicate docs.get (same slug) at ageInSteps=2 compacts earlier copy and keeps newer copy full.
      const dupDocMessages = [
        { role: 'user', content: 'Re-read pace docs' },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'doc-dup-1',
              toolName: 'docs_get',
              input: { ref: 'en:zones/pace' },
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'doc-dup-1',
              toolName: 'docs_get',
              output: {
                type: 'json',
                value: {
                  id: 'doc-1',
                  slug: 'zones/pace',
                  title: 'Pace Zones Guide',
                  content: dupDocBody,
                },
              },
            },
          ],
        },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'doc-dup-2',
              toolName: 'docs_get',
              input: { ref: 'en:zones/pace' },
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'doc-dup-2',
              toolName: 'docs_get',
              output: {
                type: 'json',
                value: {
                  id: 'doc-1',
                  slug: 'zones/pace',
                  title: 'Pace Zones Guide',
                  content: dupDocBody,
                },
              },
            },
          ],
        },
      ] as never;

      const dupDocCompacted =
        compactOlderReadToolResultsInModelMessages(dupDocMessages);
      expect(dupDocCompacted.compactedCount).toBe(1);
      const earlierDocVal = (
        (
          dupDocCompacted.messages[2].content as Array<Record<string, unknown>>
        )[0].output as { value: Record<string, unknown> }
      ).value;
      expect(earlierDocVal).toMatchObject({
        compacted: true,
        _compacted: true,
        duplicateOfLaterStep: true,
        slug: 'zones/pace',
        title: 'Pace Zones Guide',
      });
      expect(earlierDocVal).not.toHaveProperty('content');
      expect(
        (
          (
            dupDocCompacted.messages[4].content as Array<
              Record<string, unknown>
            >
          )[0].output as { value: Record<string, unknown> }
        ).value.content,
      ).toBe(dupDocBody);

      // Case C: Long chain (4 tool steps -> step 1 unique docs.get has ageInSteps=4):
      // Compacts with _compacted: true AND preserves a bounded ~600-char excerpt instead of wiping content.
      const fourStepMessages = [
        { role: 'user', content: 'Deep dive on zones' },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'doc-s1',
              toolName: 'docs_get',
              input: { ref: 'en:zones/pace' },
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'doc-s1',
              toolName: 'docs_get',
              output: {
                type: 'json',
                value: {
                  id: 'doc-1',
                  slug: 'zones/pace',
                  title: 'Pace Zones Guide',
                  content: longDocBody,
                },
              },
            },
          ],
        },
        ...[2, 3, 4].flatMap((step) => [
          {
            role: 'assistant',
            content: [
              {
                type: 'tool-call',
                toolCallId: `prof-s${step}`,
                toolName: 'profile_current',
                input: {},
              },
            ],
          },
          {
            role: 'tool',
            content: [
              {
                type: 'tool-result',
                toolCallId: `prof-s${step}`,
                toolName: 'profile_current',
                output: { type: 'json', value: { step } },
              },
            ],
          },
        ]),
      ] as never;

      const fourStepCompacted =
        compactOlderReadToolResultsInModelMessages(fourStepMessages);
      expect(fourStepCompacted.compactedCount).toBe(1);
      const compactedUniqueDoc = (
        (
          fourStepCompacted.messages[2].content as Array<
            Record<string, unknown>
          >
        )[0].output as { value: Record<string, unknown> }
      ).value;
      expect(compactedUniqueDoc).toMatchObject({
        compacted: true,
        _compacted: true,
        id: 'doc-1',
        slug: 'zones/pace',
        title: 'Pace Zones Guide',
        originalContentChars: longDocBody.length,
      });
      expect(compactedUniqueDoc).not.toHaveProperty('content');
      expect(typeof compactedUniqueDoc.excerpt).toBe('string');
      expect(String(compactedUniqueDoc.excerpt)).toContain(
        'IMPORTANT_DOC_HEADING:',
      );
      expect(String(compactedUniqueDoc.excerpt).length).toBeLessThanOrEqual(
        603,
      );
    });

    it('keeps unique docs.get intact in a live 2-step streamCoachAnswer chain (docs.get -> training.aggregate -> answer)', async () => {
      const longArticle = `ZONE_GUIDE_EXACT_TEXT_${'X'.repeat(1800)}`;
      const docsGetTool: AiToolDef = {
        name: 'docs.get',
        kind: 'read',
        cost: 'low',
        description: 'Get docs article',
        parameters: {
          type: 'object',
          properties: { ref: { type: 'string' } },
          required: ['ref'],
          additionalProperties: false,
        },
        execute: async (_ctx, input: { ref: string }) => ({
          id: 'doc-zones',
          slug: input.ref,
          title: 'Zone Semantics',
          content: longArticle,
        }),
      };
      const aggregateTool: AiToolDef = {
        name: 'training.aggregate',
        kind: 'read',
        cost: 'low',
        description: 'Aggregate training data',
        parameters: {
          type: 'object',
          properties: { source: { type: 'string' } },
          required: ['source'],
          additionalProperties: false,
        },
        execute: async () => ({
          title: 'Running Pace Zones',
          freshMarker: 'RECENT_AGGREGATE_VERBATIM',
        }),
      };

      let call = 0;
      const mockModel = new MockLanguageModelV3({
        doStream: async () => {
          const idx = call++;
          if (idx === 0) {
            return {
              stream: convertArrayToReadableStream<StreamChunk>([
                { type: 'stream-start', warnings: [] },
                {
                  type: 'tool-call',
                  toolCallId: 'call-doc-1',
                  toolName: 'docs_get',
                  input: JSON.stringify({ ref: 'en:zones/overview' }),
                },
                {
                  type: 'finish',
                  finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
                  usage: makeUsage(2000, 32, 0),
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
                  toolCallId: 'call-agg-2',
                  toolName: 'training_aggregate',
                  input: JSON.stringify({ source: 'ZONE_DISTRIBUTION' }),
                },
                {
                  type: 'finish',
                  finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
                  usage: makeUsage(3000, 32, 0),
                },
              ]),
            };
          }
          return {
            stream: convertArrayToReadableStream<StreamChunk>([
              { type: 'stream-start', warnings: [] },
              { type: 'text-start', id: 'txt-ok' },
              { type: 'text-delta', id: 'txt-ok', delta: 'Done.' },
              { type: 'text-end', id: 'txt-ok' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: makeUsage(2500, 20, 0),
              },
            ]),
          };
        },
      });
      stubUpstream(mockModel, 'deepseek-chat');

      for await (const _ev of streamCoachAnswer({
        ctx: createRuntimeCtx(),
        tools: [docsGetTool, aggregateTool],
        messages: [{ role: 'user', content: 'Check zones docs and data' }],
      })) {
        // drain
      }

      expect(mockModel.doStreamCalls).toHaveLength(3);
      // Step 3 (final answer after standard 2-step docs.get -> training.aggregate chain):
      // BOTH the unique docs.get body and the training.aggregate payload remain verbatim!
      const step3PromptJson = JSON.stringify(mockModel.doStreamCalls[2].prompt);
      expect(step3PromptJson).toContain(longArticle);
      expect(step3PromptJson).toContain('RECENT_AGGREGATE_VERBATIM');
    });
  });
});
