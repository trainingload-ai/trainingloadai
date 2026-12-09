import { Injectable } from '@nestjs/common';
import { I18nService } from 'nestjs-i18n';
import { resolveSupportedLocale } from '@/utils/locale.util';
import { createHmac } from 'crypto';
import type {
  TodaySuggestionEvidence,
  TodaySuggestionIntent,
  TodaySuggestionV2,
  TodaySuggestionWorkout,
} from '@shared/ai-today-suggestion-contract';
import { stableJson } from '../core/ai-common.util';
import { aiFallbackText } from '../core/ai-fallback-copy';
import type {
  TodaySuggestionConstraintProjection,
  TodaySuggestionDraft,
} from './today-suggestion.types';
import {
  todaySuggestionCoachAvailable,
  todaySuggestionScheduledWorkout,
} from './today-suggestion.types';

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
  'ACTIVITY_PROCESSING_PENDING',
  'TODAY_WORKOUT_COMPLETED',
  'TODAY_WORKOUT_AVAILABLE',
  'TODAY_DAY_MARKER_REST',
  'TODAY_DAY_MARKER_SICK',
  'TODAY_DAY_MARKER_INJURED',
  'TODAY_DAY_MARKER_VACATION',
  'PENDING_CALENDAR_DRAFT',
  'NO_ACTIVE_PLAN',
  'WAITING_FOR_USER',
  'WAITING_FOR_DATA',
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
    const evidence: TodaySuggestionEvidence[] = [...new Set(evidenceCodes)]
      .filter((code) => Boolean(EVIDENCE_CODES.has(code)))
      .slice(0, 3)
      .map((code) => {
        return {
          code,
          label: this.text(projection.locale, `evidence.${code}`),
          evidenceRefs: [
            `fact:${projection.factHash}`,
            ...(projection.constraints.includes(code as never)
              ? [`constraint:${projection.constraintHash}`]
              : []),
          ],
        };
      });
    const primaryIntent: TodaySuggestionIntent = {
      type: 'ASK_COACH',
      label: this.text(projection.locale, 'intents.ASK_COACH'),
      starterCode: projection.highConcern
        ? 'today-high-concern'
        : 'today-suggestion',
    };
    let validUntil = projection.validUntil.getTime();
    if (
      args.state === 'FACT_FALLBACK' ||
      args.reasonCode === 'AI_NOT_CONFIGURED'
    ) {
      validUntil = Math.min(validUntil, Date.now() + 60_000);
    }
    if (
      projection.constraints.some((code) =>
        ['ACTIVITY_PROCESSING_PENDING', 'WAITING_FOR_DATA'].includes(code),
      )
    ) {
      validUntil = Math.min(validUntil, Date.now() + 30_000);
    }
    if (draft.recommendation.kind === 'TRAIN') {
      const duration = draft.recommendation.durationMinutes
        ? draft.recommendation.durationMinutes * 60
        : (todaySuggestionScheduledWorkout(projection, draft)
            ?.plannedDurationSeconds ?? 1_800);
      const latestStart = projection.validUntil.getTime() - duration * 1_000;
      if (latestStart > Date.now())
        validUntil = Math.min(validUntil, latestStart);
    }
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
