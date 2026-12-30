import { describe, expect, it } from '@jest/globals';
import { resolvePlanExecutionAdviceTimeoutMs } from '../ai-plan-execution-advice.service';
import { resolveCoachExplainerTimeoutMs } from '../agents/coach-explainer-agent';
import { resolveCompetitionImpactTimeoutMs } from '@/api/competition/competition-impact.evaluator';
import {
  resolveMemoryExtractionLeaseMs,
  resolveMemoryJudgeTimeoutMs,
} from '../memory/memory-judge.service';
import {
  resolveTodaySuggestionLeaseMs,
  resolveTodaySuggestionTimeoutMs,
} from '../today-suggestion/today-suggestion-generation.service';

const localOllamaEnv: NodeJS.ProcessEnv = { AI_PROVIDER: 'ollama' };
const localLanEnv: NodeJS.ProcessEnv = {
  SELF_HOST_MODE: 'core-local',
  AI_PROVIDER: 'custom-openai-compatible',
  AI_BASE_URL: 'http://192.168.1.50:11434/v1',
};
const cloudEnv: NodeJS.ProcessEnv = {
  DEPLOYMENT_MODE: 'cloud',
  AI_PROVIDER: 'ollama',
};

describe('local LLM timeout defaults and overrides across AI paths', () => {
  it('resolves today suggestion timeout and linked lease dynamically', () => {
    expect(resolveTodaySuggestionTimeoutMs({})).toBe(60_000);
    expect(resolveTodaySuggestionLeaseMs({})).toBe(150_000);

    expect(resolveTodaySuggestionTimeoutMs(localOllamaEnv)).toBe(180_000);
    expect(resolveTodaySuggestionLeaseMs(localOllamaEnv)).toBe(210_000);

    expect(resolveTodaySuggestionTimeoutMs(localLanEnv)).toBe(180_000);
    expect(resolveTodaySuggestionLeaseMs(localLanEnv)).toBe(210_000);

    expect(resolveTodaySuggestionTimeoutMs(cloudEnv)).toBe(60_000);
    expect(resolveTodaySuggestionLeaseMs(cloudEnv)).toBe(150_000);

    expect(
      resolveTodaySuggestionTimeoutMs({
        AI_TODAY_SUGGESTION_TIMEOUT_MS: '300000',
      }),
    ).toBe(300_000);
    expect(
      resolveTodaySuggestionLeaseMs({
        AI_TODAY_SUGGESTION_TIMEOUT_MS: '300000',
      }),
    ).toBe(330_000);

    // Rejects out-of-range or non-integer values
    expect(
      resolveTodaySuggestionTimeoutMs({
        AI_TODAY_SUGGESTION_TIMEOUT_MS: '999',
      }),
    ).toBe(60_000);
    expect(
      resolveTodaySuggestionTimeoutMs({
        AI_TODAY_SUGGESTION_TIMEOUT_MS: '3600001',
      }),
    ).toBe(60_000);
  });

  it('resolves plan execution advice timeout with fallback to AI_TODAY_SUGGESTION_TIMEOUT_MS and local default', () => {
    expect(resolvePlanExecutionAdviceTimeoutMs({})).toBe(35_000);
    expect(resolvePlanExecutionAdviceTimeoutMs(localOllamaEnv)).toBe(180_000);
    expect(resolvePlanExecutionAdviceTimeoutMs(localLanEnv)).toBe(180_000);
    expect(resolvePlanExecutionAdviceTimeoutMs(cloudEnv)).toBe(35_000);

    expect(
      resolvePlanExecutionAdviceTimeoutMs({
        AI_PLAN_EXECUTION_ADVICE_TIMEOUT_MS: '90000',
        AI_TODAY_SUGGESTION_TIMEOUT_MS: '120000',
      }),
    ).toBe(90_000);
    expect(
      resolvePlanExecutionAdviceTimeoutMs({
        AI_PLAN_EXECUTION_ADVICE_TIMEOUT_MS: 'invalid',
        AI_TODAY_SUGGESTION_TIMEOUT_MS: '120000',
      }),
    ).toBe(120_000);
    expect(
      resolvePlanExecutionAdviceTimeoutMs({
        AI_PLAN_EXECUTION_ADVICE_TIMEOUT_MS: '500',
        AI_TODAY_SUGGESTION_TIMEOUT_MS: '3600001',
      }),
    ).toBe(35_000);
  });

  it('resolves coach explainer timeout with local default and strict bounds', () => {
    expect(resolveCoachExplainerTimeoutMs({})).toBe(30_000);
    expect(resolveCoachExplainerTimeoutMs(localOllamaEnv)).toBe(180_000);
    expect(resolveCoachExplainerTimeoutMs(localLanEnv)).toBe(180_000);
    expect(resolveCoachExplainerTimeoutMs(cloudEnv)).toBe(30_000);
    expect(
      resolveCoachExplainerTimeoutMs({
        AI_COACH_EXPLAINER_TIMEOUT_MS: '240000',
      }),
    ).toBe(240_000);
    expect(
      resolveCoachExplainerTimeoutMs({
        AI_COACH_EXPLAINER_TIMEOUT_MS: '999',
      }),
    ).toBe(30_000);
    expect(
      resolveCoachExplainerTimeoutMs({
        AI_COACH_EXPLAINER_TIMEOUT_MS: '3600001',
      }),
    ).toBe(30_000);
  });

  it('resolves competition impact timeout with local default and strict bounds', () => {
    expect(resolveCompetitionImpactTimeoutMs({})).toBe(30_000);
    expect(resolveCompetitionImpactTimeoutMs(localOllamaEnv)).toBe(180_000);
    expect(resolveCompetitionImpactTimeoutMs(localLanEnv)).toBe(180_000);
    expect(resolveCompetitionImpactTimeoutMs(cloudEnv)).toBe(30_000);
    expect(
      resolveCompetitionImpactTimeoutMs({
        AI_COMPETITION_IMPACT_TIMEOUT_MS: '240000',
      }),
    ).toBe(240_000);
    expect(
      resolveCompetitionImpactTimeoutMs({
        AI_COMPETITION_IMPACT_TIMEOUT_MS: '999',
      }),
    ).toBe(30_000);
    expect(
      resolveCompetitionImpactTimeoutMs({
        AI_COMPETITION_IMPACT_TIMEOUT_MS: '3600001',
      }),
    ).toBe(30_000);
  });

  it('derives memory extraction lease and judge call timeout with local defaults and strict env isolation', () => {
    const previousLease = process.env.MEMORY_EXTRACTION_LEASE_MS;
    process.env.MEMORY_EXTRACTION_LEASE_MS = '60000';
    try {
      // Custom env must never leak global process.env.MEMORY_EXTRACTION_LEASE_MS
      expect(resolveMemoryExtractionLeaseMs(undefined, {})).toBe(120_000);
      expect(resolveMemoryJudgeTimeoutMs({})).toBe(110_000);

      // Local models default to 210_000ms lease / 200_000ms judge timeout
      expect(resolveMemoryExtractionLeaseMs(undefined, localOllamaEnv)).toBe(
        210_000,
      );
      expect(resolveMemoryJudgeTimeoutMs(localOllamaEnv)).toBe(200_000);
      expect(resolveMemoryExtractionLeaseMs(undefined, localLanEnv)).toBe(
        210_000,
      );
      expect(resolveMemoryJudgeTimeoutMs(localLanEnv)).toBe(200_000);

      // Cloud keeps 120_000ms lease / 110_000ms judge timeout
      expect(resolveMemoryExtractionLeaseMs(undefined, cloudEnv)).toBe(120_000);
      expect(resolveMemoryJudgeTimeoutMs(cloudEnv)).toBe(110_000);

      expect(
        resolveMemoryJudgeTimeoutMs({ MEMORY_EXTRACTION_LEASE_MS: '30000' }),
      ).toBe(20_000);
      expect(
        resolveMemoryJudgeTimeoutMs({ MEMORY_EXTRACTION_LEASE_MS: '1000' }),
      ).toBe(20_000);
      expect(
        resolveMemoryJudgeTimeoutMs({ MEMORY_EXTRACTION_LEASE_MS: '300000' }),
      ).toBe(290_000);
      expect(
        resolveMemoryJudgeTimeoutMs({ MEMORY_EXTRACTION_LEASE_MS: '999999' }),
      ).toBe(290_000);
      expect(
        resolveMemoryJudgeTimeoutMs({ MEMORY_EXTRACTION_LEASE_MS: 'invalid' }),
      ).toBe(110_000);
      expect(
        resolveMemoryJudgeTimeoutMs({
          ...localOllamaEnv,
          MEMORY_EXTRACTION_LEASE_MS: 'invalid',
        }),
      ).toBe(200_000);
    } finally {
      if (previousLease === undefined) {
        delete process.env.MEMORY_EXTRACTION_LEASE_MS;
      } else {
        process.env.MEMORY_EXTRACTION_LEASE_MS = previousLease;
      }
    }
  });
});
