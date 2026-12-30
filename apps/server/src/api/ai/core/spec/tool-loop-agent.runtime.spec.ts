import { describe, expect, it } from '@jest/globals';
import type { ChatCompletionMessageParam } from 'openai/resources/chat/completions';
import {
  classifyCoachModelError,
  detectUiSurfacePayloadError,
  isDisplayableFitnessAssessmentResult,
  uiSurfaceAssistantForToolResult,
  emitToolStepMessages,
  nextStreamPartWithTimeouts,
  progressForModelStep,
  resolveStepTimeoutMs,
  resolveStreamIdleTimeoutMs,
  stopAfterUiSurfaceTool,
  stopAfterUiSurfaceValidationExhausted,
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
    const iterator: AsyncIterator<string> = { next: async () => {
      const started = Date.now();
      await new Promise((resolve) => setTimeout(resolve, 30));
      deadline += Date.now() - started;
      waiting = false;
      return { done: false, value: 'weekly task completed' };
    } };
    const onTimeout = jest.fn();
    await expect(nextStreamPartWithTimeouts({
      iterator, stepDeadlineAt: deadline, getStepDeadlineAt: () => deadline,
      isWaitingForModelTask: () => waiting,
      step: 1, streamIdleTimeoutMs: 5, stepTimeoutMs: 5, onTimeout,
    })).resolves.toEqual({ done: false, value: 'weekly task completed' });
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
});
