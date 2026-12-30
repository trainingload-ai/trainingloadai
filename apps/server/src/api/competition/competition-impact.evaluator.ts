import { Injectable, Optional } from '@nestjs/common';
import { AiUsageKind, AiUsageStatus } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import {
  buildThinkingRequestExtras,
  createCoachClient,
  getCoachModel,
  getCoachUpstreamProvider,
  isCoachUpstreamConfigured,
} from '@/api/ai/core/coach-upstream.adapter';
import { isLocalCoachModel } from '@/api/ai/core/local-model-timeout.util';
import { parsePositiveIntEnv } from '@/utils/config-number.util';

const DEFAULT_COMPETITION_IMPACT_TIMEOUT_MS = 30_000;
const DEFAULT_LOCAL_COMPETITION_IMPACT_TIMEOUT_MS = 180_000;
const MIN_COMPETITION_IMPACT_TIMEOUT_MS = 1_000;
const MAX_COMPETITION_IMPACT_TIMEOUT_MS = 3_600_000;

export function resolveCompetitionImpactTimeoutMs(
  env: NodeJS.ProcessEnv = process.env,
): number {
  const defaultTimeoutMs = isLocalCoachModel(undefined, undefined, env)
    ? DEFAULT_LOCAL_COMPETITION_IMPACT_TIMEOUT_MS
    : DEFAULT_COMPETITION_IMPACT_TIMEOUT_MS;
  return parsePositiveIntEnv(
    env.AI_COMPETITION_IMPACT_TIMEOUT_MS,
    defaultTimeoutMs,
    {
      min: MIN_COMPETITION_IMPACT_TIMEOUT_MS,
      max: MAX_COMPETITION_IMPACT_TIMEOUT_MS,
    },
  );
}
import type {
  CompetitionImpactInput,
  CompetitionImpactResult,
} from './competition-impact.types';
import { CompetitionImpactValidator } from './competition-impact.validator';
import { AiUsageService, parseOpenAIUsage } from '@/api/ai/ai-usage.service';
import { INTERNAL_COACH_CAPABILITY_VOICE_PROMPT_LINES } from '@/api/ai/core/prompt-contracts/coach-voice.contract';

type CompetitionImpactAccounting = {
  userId: string;
  operationId?: string | null;
  kind?: AiUsageKind;
};

const SYSTEM_PROMPT = [
  'You are the competition-impact capability inside Trainingload.ai AI Coach.',
  ...INTERNAL_COACH_CAPABILITY_VOICE_PROMPT_LINES,
  `Your job has two parts:
1. Compute accurate structured preparation phases, training constraints, and influence windows for each candidate race/event so downstream coaching tools can protect training.
2. Write athlete-facing coach assessments (reasoningSummary, strategySummary, assumptions, conflict summaries) that read like a real human endurance coach talking directly to their athlete—never like a system report.

Coach assessment writing rules (STRICT):
- Write reasoningSummary as a concise, natural 3-sentence coach assessment in the language identified by input.locale:
  1. Direct feasibility judgment & core limiter: Look at the athlete's real recent training base (recent weekly frequency, longest single session duration/distance, recent fitness load) and how many weeks remain until race day, then state clearly whether finishing or hitting the goal is realistic and name the main gap (for example: "按你目前周均 ~2 次、最长 31 分钟的底子，距离 10 公里测试跑还有 12 周，稳步推进完全可以顺利完赛，核心短板是单次耐力还偏短。").
  2. Concrete training focus right now: State specifically what to train next (for example: steadily extending aerobic endurance and the weekly long session, building weekly consistency, or adding race-specific pace/tempo work).
  3. Rough pre-race to post-race phase rhythm: Outline the flow from base building now → race-specific sharpening in the final weeks → pre-race taper → race day → easy post-race recovery.
- Zero-data / new athlete handling: When the athlete has no recent recorded workouts (personalizationReadiness is "none" or averageWeek.activityCount is 0), keep the exact same 3-sentence real-coach voice based on remaining weeks and race distance/sport—give a clear starting outlook, the first foundational habit to build, and the rough prep-to-recovery rhythm. Never expose empty database state, field names, or robotic disclaimers. Still set confidence <= 0.6 and include at least one plain-language assumption in assumptions.
- HARD BAN on system/field jargon in ALL athlete-facing strings (reasoningSummary, strategySummary, assumptions, conflict summaries):
  - Never use internal or machine-report wording such as: "falls within your calendar range", "calendar range", "medium-priority node", "priority node", "priority milestone", "assessment window", "training scope", "requested scope", "scope", "current impact level", "impact level", "confidence", "personalizationReadiness", "fallback", "conservative rules".
  - Never use Chinese equivalents such as: 「落在你的日历范围内」「日历范围」「中等优先级节点」「优先级节点」「评估窗口」「评估范围」「当前影响等级」「影响等级」「判断把握」「置信度」「兜底规则」「保守规则」.
  - Speak plainly in second person ("你" / "you") like a human coach reviewing the athlete's race calendar.

Structured protocol rules:
- Event importance is chosen by the athlete. Never rewrite it.
- Importance and currentImpactLevel are different. A CRITICAL event far away can have LOW or MEDIUM currentImpactLevel today.
- Events outside the requested dates can still influence training through preparation, taper, or recovery.
- Judge all events together. Detect insufficient recovery between closely spaced CRITICAL events and competing primary races.
- Use only facts in the input. Never invent activities, injuries, illnesses, thresholds, personal bests, race history, dates, or results.
- Do not create workouts and do not prescribe a complete plan. Return structured influenceWindow, phases, and constraints alongside the coach assessment.
- Return one eventAssessment for every input event. If irrelevant, phases and constraints must be empty and influenceWindow must be null.
- Every relevant event must have an EVENT phase covering its event startDate, and all phases/constraints must stay within influenceWindow.
- Write all user-facing text fields in the language identified by input.locale (reasoningSummary, assumptions, conflict summaries, strategySummary). Keep enum codes, evidence fact tags, and input facts accurate and unchanged.
- Return valid JSON only, with no markdown or commentary outside JSON.

Allowed impact levels: LOW, MEDIUM, HIGH, CRITICAL.
Allowed phases: GENERAL_PREPARATION, SPECIFIC_PREPARATION, PEAK, TAPER, EVENT, RECOVERY.
Allowed constraints: BUILD_GENERAL_CAPACITY, BUILD_EVENT_SPECIFICITY, PRESERVE_INTENSITY, REDUCE_VOLUME, LIMIT_INTENSITY_DENSITY, PROTECT_KEY_SESSION_SPACING, AVOID_LATE_MAKEUP_SESSION, PROTECT_EVENT_DAY, POST_EVENT_RECOVERY, MONITOR_FATIGUE, RESOLVE_EVENT_CONFLICT, INSUFFICIENT_PREPARATION_TIME.

Output shape:
{
  "schemaVersion": 1,
  "assessmentDate": "YYYY-MM-DD",
  "eventAssessments": [{
    "eventId": "input event id",
    "relevant": true,
    "confidence": 0.0,
    "currentImpactLevel": "LOW|MEDIUM|HIGH|CRITICAL",
    "influenceWindow": {"startDate":"YYYY-MM-DD","endDate":"YYYY-MM-DD","preEventWeeks":0,"postEventWeeks":0},
    "phases": [{"type":"EVENT","startDate":"YYYY-MM-DD","endDate":"YYYY-MM-DD","impactLevel":"HIGH"}],
    "constraints": [{"type":"PROTECT_EVENT_DAY","startDate":"YYYY-MM-DD","endDate":"YYYY-MM-DD","strength":"HIGH","parameters":{}}],
    "reasoningSummary": "3-sentence human coach assessment in input.locale",
    "evidence": ["compact references to input facts"],
    "assumptions": [],
    "riskFlags": []
  }],
  "combinedImpact": {
    "overallLevel": "LOW|MEDIUM|HIGH|CRITICAL",
    "conflicts": [{"eventIds":[],"type":"CONFLICT_CODE","severity":"HIGH","summary":"..."}],
    "strategySummary": "concise human coach summary across upcoming races"
  }
}`,
].join('\n');

function extractJson(value: string) {
  const trimmed = value.trim();
  if (trimmed.startsWith('```')) {
    return trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  }
  return trimmed;
}

@Injectable()
export class CompetitionImpactEvaluator {
  constructor(
    private readonly validator: CompetitionImpactValidator,
    @Optional() private readonly aiUsage?: AiUsageService,
  ) {}

  isConfigured() {
    return isCoachUpstreamConfigured() && Boolean(this.model());
  }

  model() {
    return String(
      process.env.AI_COMPETITION_IMPACT_MODEL ?? getCoachModel(),
    ).trim();
  }

  provider() {
    return getCoachUpstreamProvider();
  }

  async evaluate(
    input: CompetitionImpactInput,
    accounting?: CompetitionImpactAccounting,
  ): Promise<CompetitionImpactResult> {
    if (!this.isConfigured())
      throw new Error('COMPETITION_IMPACT_AI_NOT_CONFIGURED');
    const first = await this.requestOutput(input);
    let firstResult: CompetitionImpactResult;
    try {
      firstResult = this.parseAndValidate(first.content, input);
    } catch (error) {
      await this.recordUsage(first, accounting, AiUsageStatus.FAILED);
      const repair = await this.requestOutput(input, {
        previousOutput: first.content,
        validationIssue:
          error instanceof Error
            ? error.message.slice(0, 500)
            : 'invalid structured output',
      });
      let repairResult: CompetitionImpactResult;
      try {
        repairResult = this.parseAndValidate(repair.content, input);
      } catch {
        await this.recordUsage(repair, accounting, AiUsageStatus.FAILED);
        throw new Error('COMPETITION_IMPACT_INVALID_OUTPUT');
      }
      await this.recordUsage(repair, accounting, AiUsageStatus.SUCCESS);
      return repairResult;
    }
    await this.recordUsage(first, accounting, AiUsageStatus.SUCCESS);
    return firstResult;
  }

  private parseAndValidate(content: string, input: CompetitionImpactInput) {
    return this.validator.validate(JSON.parse(extractJson(content)), input);
  }

  private async requestOutput(
    input: CompetitionImpactInput,
    repair?: { previousOutput: string; validationIssue: string },
  ) {
    const provider = this.provider();
    const messages: Array<{
      role: 'system' | 'user' | 'assistant';
      content: string;
    }> = [
      { role: 'system', content: SYSTEM_PROMPT },
      {
        role: 'user',
        content: `Required output locale: ${input.locale}. Evaluate this authoritative input:\n${JSON.stringify(input)}`,
      },
    ];
    if (repair) {
      messages.push(
        { role: 'assistant', content: repair.previousOutput },
        {
          role: 'user',
          content: `Repair the JSON so it satisfies the required schema and semantics. Validation issue: ${repair.validationIssue}. Return the complete corrected JSON only. Do not add or change input facts.`,
        },
      );
    }
    const response = await createCoachClient({
      thinking: false,
    }).chat.completions.create(
      {
        model: this.model(),
        temperature: 0.1,
        response_format: { type: 'json_object' },
        messages,
        ...buildThinkingRequestExtras({ thinking: false, provider }),
      },
      { timeout: resolveCompetitionImpactTimeoutMs(), maxRetries: 0 },
    );
    return {
      callKey: randomUUID(),
      providerRequestId: cleanString(response.id),
      content: response.choices[0]?.message?.content ?? '',
      usage: response.usage,
      provider,
      model: this.model(),
    };
  }

  private async recordUsage(
    response: {
      callKey: string;
      providerRequestId?: string | null;
      usage?: unknown;
      provider: string | null;
      model: string;
    },
    accounting: CompetitionImpactAccounting | undefined,
    status: AiUsageStatus,
  ) {
    if (!this.aiUsage || !accounting) return;
    await this.aiUsage.recordUsageEvent({
      userId: accounting.userId,
      operationId: accounting.operationId,
      callKey: response.callKey,
      providerRequestId: response.providerRequestId,
      kind: accounting.kind ?? AiUsageKind.OTHER,
      provider: response.provider,
      model: response.model,
      usage: parseOpenAIUsage(response.usage),
      status,
    });
  }
}

function cleanString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}
