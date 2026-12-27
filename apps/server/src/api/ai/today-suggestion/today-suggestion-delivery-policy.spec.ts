import { createAiFallbackI18n } from '../spec/ai-fallback-i18n.test-util';
import { TodaySuggestionDeliveryPolicy } from './today-suggestion-delivery-policy';
import type {
  TodaySuggestionConstraintProjection,
  TodaySuggestionDraft,
} from './today-suggestion.types';

function projection(
  overrides: Partial<TodaySuggestionConstraintProjection> = {},
): TodaySuggestionConstraintProjection {
  return {
    userId: 'user-1',
    locale: 'en',
    date: '2026-10-28',
    timezone: 'Asia/Shanghai',
    edition: 'self-host',
    allowAi: true,
    featureAllowed: true,
    accessState: 'ENABLED',
    whitelistTriggerHash: 'whitelist',
    activityTriggerHash: 'activity',
    planTriggerHash: 'plan',
    isSyncing: false,
    factHash: 'f'.repeat(64),
    constraintHash: 'c'.repeat(64),
    continuityHash: 'd'.repeat(64),
    validUntil: new Date(Date.now() + 60 * 60_000),
    localTime: '12:00',
    minutesUntilDayEnd: 720,
    constraints: ['NO_ACTIVE_PLAN'],
    requiredToolNames: [],
    lightContext: {},
    activePlan: null,
    todayWorkouts: [],
    tomorrowWorkouts: [],
    latestActivityId: 'activity-public-hash',
    latestActivityAt: null,
    activityEvidence: {} as never,
    coachState: { athleteState: null, decisions: [] } as never,
    pendingInquiry: null,
    activeDecisionId: null,
    highConcern: false,
    weatherImpact: { status: 'unavailable' },
    weatherAttribution: null,
    ...overrides,
  };
}

function draft(
  overrides: Partial<TodaySuggestionDraft> = {},
): TodaySuggestionDraft {
  return {
    headline: 'Move today',
    summary: 'Choose a short, easy session.',
    recommendation: { kind: 'TRAIN', intensity: 'EASY' },
    confidence: 'MEDIUM',
    evidenceCodes: ['NO_ACTIVE_PLAN'],
    preferredIntent: 'ASK_COACH',
    secondaryIntents: [],
    tags: ['Easy'],
    ...overrides,
  };
}

describe('TodaySuggestionDeliveryPolicy', () => {
  it.each(['ACCESS_DENIED', 'AI_DISABLED', 'AI_NOT_CONFIGURED'] as const)(
    'does not offer an unavailable coach continuation for %s, including cached delivery',
    (reasonCode) => {
      const policy = new TodaySuggestionDeliveryPolicy(createAiFallbackI18n());
      const result = policy.build({
        projection: projection({ featureAllowed: false }),
        draft: draft({
          recommendation: { kind: 'RECOVER' },
          preferredIntent: 'ASK_COACH',
          secondaryIntents: ['OPEN_IMPORT', 'ASK_COACH'],
        }),
        generationToken: 'unavailable-coach',
        state: 'AI_UNAVAILABLE',
        reasonCode,
        generatedAt: null,
      });
      expect(result.primaryIntent).toBeNull();
      expect(result.secondaryIntents).toEqual([]);
      const legacy = {
        ...result,
        primaryIntent: {
          type: 'ASK_COACH' as const,
          label: 'Ask coach',
          starterCode: 'today-suggestion',
        },
        secondaryIntents: [{ type: 'OPEN_IMPORT' as const, label: 'Import' }],
      };
      const localized = policy.localize(legacy, { locale: 'en' });
      expect(localized.primaryIntent).toBeNull();
      expect(localized.secondaryIntents).toEqual([]);
    },
  );

  it('removes a cached coach action after access is revoked and never exposes extra navigation buttons', () => {
    const policy = new TodaySuggestionDeliveryPolicy(createAiFallbackI18n());
    const result = policy.build({
      projection: projection(),
      draft: draft({
        recommendation: { kind: 'RECOVER' },
        preferredIntent: 'OPEN_PLAN',
        secondaryIntents: ['OPEN_IMPORT', 'SCHEDULE_REMINDER'],
      }),
      generationToken: 'previously-allowed-coach',
      state: 'GENERATED',
      reasonCode: 'GENERATED',
      generatedAt: new Date(),
    });
    expect(result.primaryIntent).toEqual({
      type: 'ASK_COACH',
      label: 'Ask Trainingload AI',
      starterCode: 'today-suggestion',
    });
    expect(result.secondaryIntents).toEqual([]);

    const revoked = policy.localize(
      result,
      projection({ featureAllowed: false }),
    );
    expect(revoked.primaryIntent).toBeNull();
    expect(revoked.secondaryIntents).toEqual([]);
  });

  it('delivers text-only additional training advice with a single Ask Trainingload AI action', () => {
    const policy = new TodaySuggestionDeliveryPolicy(createAiFallbackI18n());
    const result = policy.build({
      projection: projection(),
      draft: draft({
        trainingBasis: {
          kind: 'ADDITIONAL',
          reason: 'An optional extra session fits the recent load.',
        },
      }),
      generationToken: 'extra',
      state: 'GENERATED',
      reasonCode: 'GENERATED',
      generatedAt: new Date(),
    });
    expect(result.primaryIntent).toEqual({
      type: 'ASK_COACH',
      label: 'Ask Trainingload AI',
      starterCode: 'today-suggestion',
    });
    expect(result.secondaryIntents).toEqual([]);
    expect(result).not.toHaveProperty('trainingBasis');
  });

  it.each(['de', 'de-DE'])(
    'localizes delivered Ask Trainingload AI action and evidence for %s',
    (locale) => {
      const result = new TodaySuggestionDeliveryPolicy(
        createAiFallbackI18n(),
      ).build({
        projection: projection({
          locale,
          constraints: ['TODAY_DAY_MARKER_REST'],
        }),
        draft: draft({
          headline: 'Heute locker starten',
          summary: 'Halte heute den Ruhetag ein.',
          recommendation: { kind: 'REST' },
          evidenceCodes: ['TODAY_DAY_MARKER_REST', 'PENDING_CALENDAR_DRAFT'],
          preferredIntent: 'ASK_COACH',
          secondaryIntents: [],
        }),
        generationToken: 'german-suggestion',
        state: 'GENERATED',
        reasonCode: 'GENERATED',
        generatedAt: new Date(),
      });

      expect(result.primaryIntent).toEqual({
        type: 'ASK_COACH',
        label: 'Trainingload AI fragen',
        starterCode: 'today-suggestion',
      });
      expect(result.secondaryIntents).toEqual([]);
      expect(result.evidence.map((e) => e.label)).toEqual([
        'Heute als Ruhetag markiert',
        'Offene Planänderungen zur Bestätigung',
      ]);
    },
  );

  it('uses high-concern starterCode on ASK_COACH when highConcern is true', () => {
    const result = new TodaySuggestionDeliveryPolicy(
      createAiFallbackI18n(),
    ).build({
      projection: projection({
        constraints: ['HIGH_CONCERN'],
        highConcern: true,
        pendingInquiry: { caseId: 'case-1', questionId: 'question-1' },
      }),
      draft: draft({
        recommendation: { kind: 'REST' },
      }),
      generationToken: '22222222-2222-5222-8222-222222222222',
      state: 'GENERATED',
      reasonCode: 'GENERATED',
      generatedAt: new Date(),
    });

    expect(result.primaryIntent).toEqual({
      type: 'ASK_COACH',
      label: 'Ask Trainingload AI',
      starterCode: 'today-high-concern',
    });
    expect(result.secondaryIntents).toEqual([]);
  });

  it('does not expose unknown internal evidence codes', () => {
    const result = new TodaySuggestionDeliveryPolicy(
      createAiFallbackI18n(),
    ).build({
      projection: projection(),
      draft: draft({ evidenceCodes: ['INTERNAL_MODEL_CODE', 'LOAD_ZERO_28D'] }),
      generationToken: '55555555-5555-5555-8555-555555555555',
      state: 'GENERATED',
      reasonCode: 'GENERATED',
      generatedAt: new Date(),
    });

    expect(result.evidence.map((item) => item.code)).toContain('LOAD_ZERO_28D');
    expect(result.evidence.map((item) => item.code)).not.toContain(
      'INTERNAL_MODEL_CODE',
    );
  });

  it('never truncates validUntil to 30s when ACTIVITY_PROCESSING_PENDING or WAITING_FOR_DATA is present', () => {
    const midnight = new Date(Date.now() + 8 * 60 * 60_000);
    const policy = new TodaySuggestionDeliveryPolicy(createAiFallbackI18n());
    const payload = policy.buildPayloadV3({
      projection: projection({
        whitelistTriggerHash: 'w'.repeat(64),
        validUntil: midnight,
        constraints: ['ACTIVITY_PROCESSING_PENDING', 'WAITING_FOR_DATA'],
      }),
      draft: draft({
        proactiveSignal: {
          kind: 'OVERLOAD_WARNING',
          suggestedAction: 'Discuss dialing back intensity.',
        },
        recommendation: { kind: 'RECOVER' },
      }),
      generationToken: 'gen-v3-1',
      triggerReason: 'ACTIVITY_SYNCED',
      generatedAt: new Date(),
      hasUnreadUpdate: true,
    });

    expect(Date.parse(payload.validUntil!)).toBe(midnight.getTime());
    expect(payload.hasUnreadUpdate).toBe(true);
    expect(payload.triggerReason).toBe('ACTIVITY_SYNCED');
    expect(payload.proactiveSignal).toEqual({
      kind: 'OVERLOAD_WARNING',
      suggestedAction: 'Discuss dialing back intensity.',
    });
    expect(payload.primaryIntent).toEqual({
      type: 'ASK_COACH',
      label: 'Ask Trainingload AI',
      starterCode: 'today-suggestion',
      conversationKey: 'today:2026-10-28',
    });
  });
});
