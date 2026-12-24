import { Injectable } from '@nestjs/common';
import { I18nService } from 'nestjs-i18n';
import { resolveSupportedLocale } from '@/utils/locale.util';
import { createHmac } from 'crypto';
import type {
  TodaySuggestionDeliveryReason,
  TodaySuggestionEvidence,
  TodaySuggestionIntent,
  TodaySuggestionPayloadV3,
  TodaySuggestionResponseV3,
  TodaySuggestionTriggerReason,
  TodaySuggestionV2,
  TodaySuggestionWorkout,
} from '@shared/ai-today-suggestion-contract';
import { stableJson } from '../core/ai-common.util';
import { aiFallbackText } from '../core/ai-fallback-copy';
import type {
  TodaySuggestionConstraintProjection,
  TodaySuggestionDraft,
} from './today-suggestion.types';
import { todaySuggestionCoachAvailable } from './today-suggestion.types';

function authSecret() {
  const value =
    process.env.SELF_HOST_AUTH_SECRET?.trim() ||
    process.env.BETTER_AUTH_SECRET?.trim() ||
    process.env.AUTH_SECRET?.trim();
  if (!value || value.length < 32) {
    throw new Error('TODAY_SUGGESTION_SIGNING_SECRET_UNAVAILABLE');
  }
  return value;
}

export function todaySuggestionProposalToken(args: {
  generationToken: string;
  constraintHash: string;
  proposal: TodaySuggestionWorkout;
}) {
  return createHmac('sha256', authSecret())
    .update(
      stableJson({
        generationToken: args.generationToken,
        constraintHash: args.constraintHash,
        proposal: args.proposal,
      }),
    )
    .digest('base64url');
}

export function todaySuggestionLabel(
  i18n: I18nService,
  locale: string,
  key: string,
) {
  return aiFallbackText(
    i18n,
    resolveSupportedLocale(locale),
    `todayDelivery.${key}`,
  );
}

const EVIDENCE_CODES = new Set([
  'NEVER_RECORDED_ACTIVITY',
  'LAST_ACTIVITY_OVER_30_DAYS',
  'TODAY_WORKOUT_COMPLETED',
  'TODAY_WORKOUT_AVAILABLE',
  'TODAY_DAY_MARKER_REST',
  'TODAY_DAY_MARKER_SICK',
  'TODAY_DAY_MARKER_INJURED',
  'TODAY_DAY_MARKER_VACATION',
  'PENDING_CALENDAR_DRAFT',
  'NO_ACTIVE_PLAN',
  'WAITING_FOR_USER',
  'HIGH_CONCERN',
  'RECENT_LOAD',
  'RECENT_ACTIVITY',
  'PLAN_CONTEXT',
  'COMPETITION_CONTEXT',
  'LOAD_ZERO_28D',
]);

@Injectable()
export class TodaySuggestionDeliveryPolicy {
  constructor(private readonly i18n: I18nService) {}

  private text(locale: string, key: string) {
    return todaySuggestionLabel(this.i18n, locale, key);
  }

  localizeEvidence(
    evidence: TodaySuggestionEvidence[],
    locale: string,
  ): TodaySuggestionEvidence[] {
    return evidence.map((item) =>
      EVIDENCE_CODES.has(item.code)
        ? {
            ...item,
            label: this.text(locale, `evidence.${item.code}`),
          }
        : item,
    );
  }

  localizePayload(
    payload: TodaySuggestionPayloadV3,
    projection: Pick<TodaySuggestionConstraintProjection, 'locale'> &
      Partial<
        Pick<
          TodaySuggestionConstraintProjection,
          'allowAi' | 'featureAllowed' | 'aiState' | 'highConcern'
        >
      >,
  ): TodaySuggestionPayloadV3 {
    const coachAvailable = todaySuggestionCoachAvailable(projection);
    const existingPrimary = payload.primaryIntent;
    const starterCode =
      existingPrimary?.type === 'ASK_COACH' && existingPrimary.starterCode
        ? existingPrimary.starterCode
        : projection.highConcern
          ? 'today-high-concern'
          : 'today-suggestion';
    const primaryIntent: TodaySuggestionIntent | null = coachAvailable
      ? {
          type: 'ASK_COACH',
          label: this.text(projection.locale, 'intents.ASK_COACH'),
          starterCode,
          ...(existingPrimary?.type === 'ASK_COACH' && existingPrimary.prompt
            ? { prompt: existingPrimary.prompt }
            : {}),
          ...(existingPrimary?.type === 'ASK_COACH' &&
          existingPrimary.conversationKey
            ? { conversationKey: existingPrimary.conversationKey }
            : {}),
          ...(existingPrimary?.type === 'ASK_COACH' && existingPrimary.workoutId
            ? { workoutId: existingPrimary.workoutId }
            : {}),
        }
      : null;

    return {
      ...payload,
      evidence: this.localizeEvidence(payload.evidence, projection.locale),
      primaryIntent,
    };
  }

  buildPayloadV3(args: {
    projection: TodaySuggestionConstraintProjection;
    draft: TodaySuggestionDraft;
    generationToken: string;
    triggerReason: TodaySuggestionTriggerReason;
    generatedAt: Date;
    hasUnreadUpdate: boolean;
  }): TodaySuggestionPayloadV3 {
    const { projection, draft } = args;
    const evidenceCodes = [
      ...draft.evidenceCodes,
      ...projection.constraints.filter((code) => EVIDENCE_CODES.has(code)),
    ];
    const evidence: TodaySuggestionEvidence[] = [...new Set(evidenceCodes)]
      .filter((code) => EVIDENCE_CODES.has(code))
      .slice(0, 4)
      .map((code) => ({
        code,
        label: this.text(projection.locale, `evidence.${code}`),
        evidenceRefs: [
          `fact:${projection.whitelistTriggerHash}`,
          ...(projection.constraints.includes(code as never)
            ? [`constraint:${projection.constraintHash}`]
            : []),
        ],
      }));

    const scheduledWorkoutId =
      draft.trainingBasis?.kind === 'SCHEDULED'
        ? draft.trainingBasis.workoutId
        : undefined;
    const primaryIntent: TodaySuggestionIntent = {
      type: 'ASK_COACH',
      label: this.text(projection.locale, 'intents.ASK_COACH'),
      starterCode: projection.highConcern
        ? 'today-high-concern'
        : 'today-suggestion',
      conversationKey: `today:${projection.date}`,
      ...(scheduledWorkoutId ? { workoutId: scheduledWorkoutId } : {}),
      ...(draft.proactiveSignal?.suggestedAction
        ? { prompt: draft.proactiveSignal.suggestedAction }
        : {}),
    };

    const validUntil = projection.validUntil.toISOString();

    return this.localizePayload(
      {
        generationToken: args.generationToken,
        date: projection.date,
        triggerReason: args.triggerReason,
        generatedAt: args.generatedAt.toISOString(),
        hasUnreadUpdate: args.hasUnreadUpdate,
        headline: draft.headline,
        summary: draft.summary,
        ...(draft.proactiveSignal
          ? { proactiveSignal: draft.proactiveSignal }
          : {}),
        recommendation: draft.recommendation,
        confidence: draft.confidence,
        ...(draft.uncertainty ? { uncertainty: draft.uncertainty } : {}),
        evidence,
        primaryIntent,
        tags: draft.tags.slice(0, 5),
        ...(projection.weatherAttribution
          ? { weatherAttribution: projection.weatherAttribution }
          : {}),
        ...(projection.pendingInquiry
          ? { assessmentCaseRef: projection.pendingInquiry }
          : {}),
        ...(projection.activeDecisionId
          ? { decisionRef: { decisionId: projection.activeDecisionId } }
          : {}),
        validUntil,
      },
      projection,
    );
  }

  /**
   * Pure read-only compatibility adapter projecting a V3 response back to the
   * legacy V2 response contract for un-upgraded Mobile / legacy clients.
   * Never writes to the database and never fabricates a TRAIN prescription.
   */
  toContractV2(
    response: TodaySuggestionResponseV3,
    options: { locale: string; cached?: boolean },
  ): TodaySuggestionV2 {
    const locale = resolveSupportedLocale(options.locale);
    const fallbackHeadline = aiFallbackText(
      this.i18n,
      locale,
      'today.tags.trainingAdvice',
    );
    const unavailableSummary = aiFallbackText(
      this.i18n,
      locale,
      'today.decision.unavailable',
    );

    if (response.accessState !== 'ENABLED') {
      const reasonCode: TodaySuggestionDeliveryReason =
        response.accessState === 'AI_DISABLED'
          ? 'AI_DISABLED'
          : response.accessState === 'AI_NOT_CONFIGURED'
            ? 'AI_NOT_CONFIGURED'
            : 'ACCESS_DENIED';
      return {
        version: 2,
        suggestionId: `v2-compat:${reasonCode.toLowerCase()}`,
        delivery: {
          state: 'AI_UNAVAILABLE',
          reasonCode,
          generatedAt: null,
          cached: false,
        },
        headline: fallbackHeadline,
        summary: unavailableSummary,
        recommendation: { kind: 'CHECK_IN' },
        confidence: 'LOW',
        evidence: [],
        primaryIntent: null,
        secondaryIntents: [],
        validUntil: new Date(Date.now() + 5 * 60_000).toISOString(),
      };
    }

    if (response.suggestion) {
      const suggestion = response.suggestion;
      const isCached =
        Boolean(options.cached) || response.refreshState !== 'IDLE';
      const reasonCode: TodaySuggestionDeliveryReason =
        response.refreshState === 'GENERATING'
          ? 'GENERATION_IN_PROGRESS'
          : isCached
            ? 'CACHE_HIT'
            : 'GENERATED';
      return {
        version: 2,
        suggestionId: suggestion.generationToken,
        delivery: {
          state: isCached ? 'CACHED' : 'GENERATED',
          reasonCode,
          generatedAt: suggestion.generatedAt,
          cached: isCached,
        },
        headline: suggestion.headline,
        summary: suggestion.summary,
        recommendation: suggestion.recommendation ?? { kind: 'RECOVER' },
        confidence: suggestion.confidence ?? 'MEDIUM',
        ...(suggestion.uncertainty
          ? { uncertainty: suggestion.uncertainty }
          : {}),
        evidence: suggestion.evidence.map((item) => ({
          code: item.code,
          label: item.label,
          evidenceRefs: item.evidenceRefs ?? [],
        })),
        primaryIntent: suggestion.primaryIntent,
        secondaryIntents: [],
        ...(suggestion.assessmentCaseRef
          ? { assessmentCaseRef: suggestion.assessmentCaseRef }
          : {}),
        ...(suggestion.decisionRef
          ? { decisionRef: suggestion.decisionRef }
          : {}),
        validUntil:
          suggestion.validUntil ??
          new Date(Date.now() + 60 * 60_000).toISOString(),
      };
    }

    const isSyncing = response.refreshState === 'SYNCING';
    const isGenerating = response.refreshState === 'GENERATING';
    const reasonCode: TodaySuggestionDeliveryReason =
      isSyncing || isGenerating ? 'GENERATION_IN_PROGRESS' : 'UPSTREAM_ERROR';
    const summary = isSyncing
      ? this.text(locale, 'evidence.ACTIVITY_PROCESSING_PENDING')
      : unavailableSummary;
    return {
      version: 2,
      suggestionId: `v2-compat:${response.refreshState.toLowerCase()}`,
      delivery: {
        state: 'AI_UNAVAILABLE',
        reasonCode,
        generatedAt: null,
        cached: false,
      },
      headline: fallbackHeadline,
      summary,
      recommendation: { kind: isSyncing ? 'SYNC_DATA' : 'CHECK_IN' },
      confidence: 'LOW',
      evidence: [],
      primaryIntent: null,
      secondaryIntents: [],
      validUntil:
        response.retryAfter ?? new Date(Date.now() + 30_000).toISOString(),
    };
  }

  /**
   * Retained for legacy callers/tests verifying delivery policy invariants.
   * Never truncates `validUntil` to 30s on processing/waiting constraints.
   */
  localize(
    result: TodaySuggestionV2,
    projection: Pick<TodaySuggestionConstraintProjection, 'locale'> &
      Partial<
        Pick<
          TodaySuggestionConstraintProjection,
          'allowAi' | 'featureAllowed' | 'aiState' | 'highConcern'
        >
      >,
  ): TodaySuggestionV2 {
    const coachAvailable =
      todaySuggestionCoachAvailable(projection) &&
      !['ACCESS_DENIED', 'AI_DISABLED', 'AI_NOT_CONFIGURED'].includes(
        result.delivery.reasonCode ?? '',
      );
    const starterCode =
      result.primaryIntent?.type === 'ASK_COACH' &&
      result.primaryIntent.starterCode
        ? result.primaryIntent.starterCode
        : projection.highConcern
          ? 'today-high-concern'
          : 'today-suggestion';
    const primaryIntent: TodaySuggestionIntent | null = coachAvailable
      ? {
          type: 'ASK_COACH',
          label: this.text(projection.locale, 'intents.ASK_COACH'),
          starterCode,
        }
      : null;
    return {
      ...result,
      evidence: result.evidence.map((value) =>
        EVIDENCE_CODES.has(value.code)
          ? {
              ...value,
              label: this.text(projection.locale, `evidence.${value.code}`),
            }
          : value,
      ),
      primaryIntent,
      secondaryIntents: [],
    };
  }

  build(args: {
    projection: TodaySuggestionConstraintProjection;
    draft: TodaySuggestionDraft;
    generationToken: string;
    state: TodaySuggestionV2['delivery']['state'];
    reasonCode: TodaySuggestionV2['delivery']['reasonCode'];
    generatedAt: Date | null;
  }): TodaySuggestionV2 {
    const { projection, draft } = args;
    const evidenceCodes = [
      ...draft.evidenceCodes,
      ...projection.constraints.filter((code) => EVIDENCE_CODES.has(code)),
    ];
    const evidence = [...new Set(evidenceCodes)]
      .filter((code) => EVIDENCE_CODES.has(code))
      .slice(0, 4)
      .map((code) => ({
        code,
        label: this.text(projection.locale, `evidence.${code}`),
        evidenceRefs: [
          `fact:${projection.factHash}`,
          ...(projection.constraints.includes(code as never)
            ? [`constraint:${projection.constraintHash}`]
            : []),
        ],
      }));
    const primaryIntent: TodaySuggestionIntent = {
      type: 'ASK_COACH',
      label: this.text(projection.locale, 'intents.ASK_COACH'),
      starterCode: projection.highConcern
        ? 'today-high-concern'
        : 'today-suggestion',
    };
    const validUntil = projection.validUntil.getTime();
    return this.localize(
      {
        version: 2,
        suggestionId: args.generationToken,
        delivery: {
          state: args.state,
          reasonCode: args.reasonCode,
          generatedAt: args.generatedAt?.toISOString() ?? null,
          cached: false,
        },
        headline: draft.headline,
        summary: draft.summary,
        recommendation: draft.recommendation,
        confidence: draft.confidence,
        ...(draft.uncertainty ? { uncertainty: draft.uncertainty } : {}),
        evidence,
        primaryIntent,
        secondaryIntents: [],
        ...(projection.pendingInquiry
          ? { assessmentCaseRef: projection.pendingInquiry }
          : {}),
        ...(projection.activeDecisionId
          ? { decisionRef: { decisionId: projection.activeDecisionId } }
          : {}),
        validUntil: new Date(validUntil).toISOString(),
      },
      projection,
    );
  }
}
