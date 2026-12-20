import { publicRuntimeText, type PublicRuntimeKey } from '@/utils/public-runtime-copy';
import { resolveSupportedLocale } from '@/utils/locale.util';
import { TodaySuggestionGuidanceLifecycle } from './today-suggestion-guidance.service';
import {
  TodaySuggestionGenerationService,
  TodayGenerationLeaseLost,
  type TodayGenerationLease,
} from './today-suggestion-generation.service';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { Prisma } from '@prisma/client';
import {
  PLAN_WORKOUTS_CHANGED_EVENT,
  PlanWorkoutsChangedEvent,
} from '@/api/plan/events/plan.events';
import { createHash } from 'crypto';
import type {
  TodaySuggestionDeliveryReason,
  TodaySuggestionDeliveryState,
  TodaySuggestionV2,
} from '@shared/ai-today-suggestion-contract';
import { isTodaySuggestionWorkout } from '@shared/ai-today-suggestion-contract';
import { stableJson } from '../core/ai-common.util';
import { isCoachModelTimeoutError } from '../core/tool-loop-agent.runtime';
import { acquireHashtextAdvisoryXactLock } from '@/prisma/hashtext-advisory-lock';
import {
  calendarDateInTimezone,
  normalizeIanaTimezone,
} from '@/timezone/athlete-timezone';
import { todaySuggestionTimeContext } from './today-suggestion-time';
import { PrismaService } from '@/prisma/prisma.service';
import { TodaySuggestionAgentService } from './today-suggestion-agent.service';
import { TodaySuggestionConstraintProjector } from './today-suggestion-constraint.projector';
import { TodaySuggestionDeliveryPolicy } from './today-suggestion-delivery-policy';
import { todaySuggestionHasExpectedScript } from './today-suggestion-draft.validator';
import { TodaySuggestionEngagementService } from './today-suggestion-engagement.service';
import type {
  TodaySuggestionConstraintProjection,
  TodaySuggestionDraft,
} from './today-suggestion.types';
import {
  hasRecentTrainingActivity,
  todaySuggestionCoachAvailable,
} from './today-suggestion.types';
import type { TodayWeatherLocation } from '@/weather/weather.types';

export type TodaySuggestionResponseV2 = TodaySuggestionV2 & {
  tags: string[];
  source: 'fallback' | 'cache' | 'generated';
  shouldRefresh: boolean;
  retryAt?: string;
  generatedAt: string | null;
  reason: string;
  tone: 'neutral' | 'warning' | 'success';
  weatherAttribution?: {
    serviceName: string;
    modified: true;
    legalPageUrl?: string;
  };
};

type TodaySuggestionAttempt = { runId: string; attemptId?: string };
type TodaySuggestionDeliveryTrace = {
  date?: string;
  attempts: TodaySuggestionAttempt[];
};

function jsonValue(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function deterministicGenerationToken(parts: string[]) {
  const hex = createHash('sha256').update(parts.join('\u001f')).digest('hex');
  const bytes = hex.slice(0, 32).split('');
  bytes[12] = '5';
  bytes[16] = ((Number.parseInt(bytes[16] ?? '0', 16) & 0x3) | 0x8).toString(
    16,
  );
  const value = bytes.join('');
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
}

function storedV2(value: unknown): TodaySuggestionV2 | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (
    row.version !== 2 ||
    typeof row.suggestionId !== 'string' ||
    typeof row.headline !== 'string' ||
    typeof row.summary !== 'string' ||
    typeof row.validUntil !== 'string' ||
    !row.recommendation ||
    typeof (row.recommendation as { kind?: unknown }).kind !== 'string' ||
    !row.delivery ||
    typeof row.delivery !== 'object'
  ) {
    return null;
  }
  const intents = [
    row.primaryIntent,
    ...(Array.isArray(row.secondaryIntents) ? row.secondaryIntents : []),
  ];
  if (
    intents.some((intent) => {
      if (!intent || typeof intent !== 'object' || Array.isArray(intent)) {
        return false;
      }
      const candidate = intent as Record<string, unknown>;
      return (
        candidate.type === 'CREATE_TODAY_WORKOUT' &&
        !isTodaySuggestionWorkout(candidate.preview)
      );
    })
  ) {
    return null;
  }
  return row as unknown as TodaySuggestionV2;
}

function freshSnapshot(
  row: {
    generationToken: string;
    validUntil: Date | null;
    structuredResult: unknown;
  } | null,
  locale: string,
  now = Date.now(),
) {
  if (!row?.validUntil || row.validUntil.getTime() <= now) return null;
  const result = storedV2(row.structuredResult);
  return result &&
    result.suggestionId === row.generationToken &&
    Date.parse(result.validUntil) > now &&
    todaySuggestionHasExpectedScript(result, locale)
    ? result
    : null;
}

function keyContext(
  projection: TodaySuggestionConstraintProjection,
): Prisma.InputJsonValue {
  return jsonValue({
    factHash: projection.factHash,
    memoryRevision: projection.memoryRevision,
    ...(projection.trainingFactVersion !== undefined
      ? { trainingFactVersion: projection.trainingFactVersion }
      : {}),
    constraintHash: projection.constraintHash,
    continuityHash: projection.continuityHash,
    edition: projection.edition,
    timezone: projection.timezone,
    weatherImpact: projection.weatherImpact,
  });
}

function cachedWeatherMatches(
  value: unknown,
  projection: TodaySuggestionConstraintProjection,
) {
  const context =
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  return (
    stableJson(context.weatherImpact ?? { status: 'unavailable' }) ===
    stableJson(projection.weatherImpact ?? { status: 'unavailable' })
  );
}

function keyContextText(
  value: unknown,
  key: 'timezone' | 'memoryRevision' | 'trainingFactVersion',
) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const text = (value as Record<string, unknown>)[key];
  return typeof text === 'string' && text.trim() ? text.trim() : null;
}

function keyContextWeatherAttribution(
  value: unknown,
): TodaySuggestionResponseV2['weatherAttribution'] | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  const weatherImpact = (value as Record<string, unknown>).weatherImpact;
  if (
    !weatherImpact ||
    typeof weatherImpact !== 'object' ||
    Array.isArray(weatherImpact)
  ) {
    return undefined;
  }
  const attribution = (weatherImpact as Record<string, unknown>).attribution;
  if (
    !attribution ||
    typeof attribution !== 'object' ||
    Array.isArray(attribution)
  ) {
    return undefined;
  }
  const serviceName = (attribution as Record<string, unknown>).serviceName;
  if (typeof serviceName !== 'string' || !serviceName.trim()) {
    return undefined;
  }
  const legalPageUrl = (attribution as Record<string, unknown>).legalPageUrl;
  return {
    serviceName: serviceName.trim(),
    modified: true,
    ...(typeof legalPageUrl === 'string' && legalPageUrl.trim()
      ? { legalPageUrl: legalPageUrl.trim() }
      : {}),
  };
}

const snapshotSelect = {
  date: true,
  keyContext: true,
  structuredResult: true,
  generationToken: true,
  validUntil: true,
  generatedAt: true,
  tags: true,
} satisfies Prisma.AiTodaySuggestionSelect;

const cacheSelect = {
  ...snapshotSelect,
  id: true,
  constraintHash: true,
  signatureHash: true,
} satisfies Prisma.AiTodaySuggestionSelect;

@Injectable()
export class TodaySuggestionOrchestratorService {
  private readonly logger = new Logger(TodaySuggestionOrchestratorService.name);
  private readonly requestTails = new Map<string, Promise<void>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly projector: TodaySuggestionConstraintProjector,
    private readonly agent: TodaySuggestionAgentService,
    private readonly delivery: TodaySuggestionDeliveryPolicy,
    private readonly engagement: TodaySuggestionEngagementService,
    private readonly generations: TodaySuggestionGenerationService,
    @Optional() private readonly guidance?: TodaySuggestionGuidanceLifecycle,
  ) {}

  @OnEvent(PLAN_WORKOUTS_CHANGED_EVENT, { suppressErrors: true })
  async handlePlanWorkoutsChanged(event: PlanWorkoutsChangedEvent) {
    if (
      !event?.userId ||
      typeof this.prisma.aiTodaySuggestion?.deleteMany !== 'function'
    ) {
      return;
    }
    const affectedDays = Array.isArray(event.affectedDays)
      ? event.affectedDays.filter(
          (day): day is string =>
            typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day),
        )
      : [];
    await this.prisma.aiTodaySuggestion
      .deleteMany({
        where: {
          userId: event.userId,
          ...(affectedDays.length > 0
            ? { date: { in: affectedDays } }
            : { validUntil: { gt: new Date() } }),
        },
      })
      .catch((error: unknown) => {
        this.logger.warn(
          `[AI][today-suggestion-v2] cache invalidation skipped userId=${event.userId}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      });
  }

  /**
   * Read-only lookup for pre-seeded Public Demo snapshots. Avoids live fact
   * hash mismatches, generation locks, and writes on read-only demo accounts.
   * Falls back to the English snapshot when a requested locale has no seed.
   */
  private async peekPublicDemoSnapshot(args: {
    userId: string;
    locale: string;
  }): Promise<TodaySuggestionResponseV2 | null> {
    if (typeof this.prisma.aiTodaySuggestion.findFirst !== 'function') {
      return null;
    }
    const exact = await this.findPublicDemoSnapshot({
      userId: args.userId,
      snapshotLocale: args.locale,
      displayLocale: args.locale,
    });
    if (exact) return exact;
    if (args.locale !== 'en') {
      return this.findPublicDemoSnapshot({
        userId: args.userId,
        snapshotLocale: 'en',
        displayLocale: args.locale,
      });
    }
    return null;
  }

  private async findPublicDemoSnapshot(args: {
    userId: string;
    snapshotLocale: string;
    displayLocale: string;
  }): Promise<TodaySuggestionResponseV2 | null> {
    const row = await this.prisma.aiTodaySuggestion.findFirst({
      select: snapshotSelect,
      where: {
        userId: args.userId,
        locale: args.snapshotLocale,
      },
      orderBy: [{ date: 'desc' }, { updatedAt: 'desc' }],
    });
    if (!row) return null;
    const stored = storedV2(row.structuredResult);
    if (
      !stored ||
      stored.suggestionId !== row.generationToken ||
      !todaySuggestionHasExpectedScript(stored, args.snapshotLocale)
    ) {
      return null;
    }
    const now = Date.now();
    const existingValidUntil = Date.parse(stored.validUntil);
    const validUntil =
      Number.isFinite(existingValidUntil) && existingValidUntil > now
        ? stored.validUntil
        : new Date(now + 12 * 60 * 60_000).toISOString();
    const weatherAttribution = keyContextWeatherAttribution(row.keyContext);
    return {
      ...this.present(
        {
          ...stored,
          validUntil,
          delivery: {
            state: 'CACHED',
            reasonCode: 'CACHE_HIT',
            generatedAt: row.generatedAt.toISOString(),
            cached: true,
          },
        },
        row.tags,
        {
          locale: args.displayLocale,
          allowAi: true,
          featureAllowed: true,
        },
      ),
      ...(weatherAttribution ? { weatherAttribution } : {}),
    };
  }

  private async publicDemoFallback(args: {
    userId: string;
    locale: string;
    timezone?: string | null;
    location?: TodayWeatherLocation | null;
    signal?: AbortSignal;
  }): Promise<TodaySuggestionResponseV2> {
    const projection = await this.projector.project({
      userId: args.userId,
      locale: args.locale,
      timezone: args.timezone,
      location: args.location,
      allowAi: false,
    });
    const draft = this.factFallback(projection);
    const generationToken = `public-demo:${projection.date}:${projection.locale}:${projection.factHash.slice(0, 12)}`;
    return this.present(
      this.delivery.build({
        projection,
        draft,
        generationToken,
        state: 'AI_UNAVAILABLE',
        reasonCode: 'AI_DISABLED',
        generatedAt: null,
      }),
      draft.tags,
      projection,
    );
  }

  /** Fast, read-only snapshot lookup for BFF prefetch; never triggers LLM generation or locks. */
  async peekCached(args: {
    userId: string;
    locale: string;
    timezone?: string | null;
    allowAi: boolean;
    publicDemo?: boolean;
  }): Promise<TodaySuggestionResponseV2 | null> {
    if (!args.allowAi) return null;
    if (args.publicDemo) {
      return this.peekPublicDemoSnapshot({
        userId: args.userId,
        locale: args.locale,
      });
    }
    const now = new Date();
    const resolvedTimezone = normalizeIanaTimezone(args.timezone);
    const date = resolvedTimezone
      ? calendarDateInTimezone(now, resolvedTimezone)
      : null;
    const cached = date
      ? await this.prisma.aiTodaySuggestion.findUnique({
          select: snapshotSelect,
          where: {
            ai_today_suggestion_user_locale_date_unique: {
              userId: args.userId,
              locale: args.locale,
              date,
            },
          },
        })
      : typeof this.prisma.aiTodaySuggestion.findFirst === 'function'
        ? await this.prisma.aiTodaySuggestion.findFirst({
            select: snapshotSelect,
            where: {
              userId: args.userId,
              locale: args.locale,
              validUntil: { gt: now },
            },
            orderBy: { updatedAt: 'desc' },
          })
        : null;
    const cachedResult = freshSnapshot(cached, args.locale, now.getTime());
    if (!cached || !cachedResult) return null;
    const cachedIsGenerated =
      cachedResult.delivery.state === 'GENERATED' ||
      cachedResult.delivery.state === 'CACHED';
    if (!cachedIsGenerated) return null;
    const memoryRevision = keyContextText(cached.keyContext, 'memoryRevision');
    if (!memoryRevision) return null;
    const cachedZone = normalizeIanaTimezone(
      keyContextText(cached.keyContext, 'timezone') ?? 'UTC',
    );
    if (!cachedZone) return null;
    const requestZone = resolvedTimezone ?? cachedZone;
    if (cached.date !== (date ?? calendarDateInTimezone(now, requestZone))) {
      return null;
    }
    const context = await this.projector.readCacheContext(
      args.userId,
      requestZone,
    );
    const effectiveTimezone = context.timezone ?? requestZone;
    const cachedTrainingFactVersion = keyContextText(
      cached.keyContext,
      'trainingFactVersion',
    );
    const liveTrainingFactVersion =
      'trainingFactVersion' in context
        ? (context.trainingFactVersion ?? null)
        : undefined;
    const trainingFactMismatch =
      (cachedTrainingFactVersion !== null ||
        liveTrainingFactVersion !== undefined) &&
      (!cachedTrainingFactVersion ||
        !liveTrainingFactVersion ||
        cachedTrainingFactVersion !== liveTrainingFactVersion);
    if (
      !context.allowed ||
      cachedZone !== effectiveTimezone ||
      context.memoryRevision !== memoryRevision ||
      trainingFactMismatch ||
      (effectiveTimezone !== requestZone &&
        cached.date !== calendarDateInTimezone(now, effectiveTimezone))
    ) {
      return null;
    }
    if (cachedResult.recommendation.kind === 'TRAIN') {
      // A state refresh can expire the snapshot well before local midnight.
      const { minutesUntilDayEnd } = todaySuggestionTimeContext(
        cached.date,
        effectiveTimezone,
        now,
      );
      if (
        (cachedResult.recommendation.durationMinutes ?? 0) > minutesUntilDayEnd
      ) {
        return null;
      }
    }
    return this.present(
      {
        ...cachedResult,
        delivery: {
          state: 'CACHED',
          reasonCode: 'CACHE_HIT',
          generatedAt: cached.generatedAt.toISOString(),
          cached: true,
        },
      },
      cached.tags,
      {
        locale: args.locale,
        allowAi: true,
        featureAllowed: true,
      },
    );
  }

  async get(args: {
    userId: string;
    locale: string;
    timezone?: string | null;
    location?: TodayWeatherLocation | null;
    allowAi: boolean;
    allowWithoutConsent?: boolean;
    publicDemo?: boolean;
    signal?: AbortSignal;
  }) {
    if (args.publicDemo) {
      const demoSnapshot = await this.peekPublicDemoSnapshot({
        userId: args.userId,
        locale: args.locale,
      });
      if (demoSnapshot) return demoSnapshot;
      return this.publicDemoFallback(args);
    }
    return this.serialized(args.userId, async () => {
      const trace: TodaySuggestionDeliveryTrace = { attempts: [] };
      const result = await this.generate(args, trace);
      if (trace.date) {
        const { state, reasonCode } = result.delivery;
        const attempts: TodaySuggestionAttempt[] =
          trace.attempts.length > 0 ? trace.attempts : [{ runId: 'none' }];
        for (const [index, { runId, attemptId }] of attempts.entries()) {
          const event =
            index === attempts.length - 1 ? 'outcome' : 'superseded outcome';
          this.logger.log(
            `[AI][today-suggestion-v2] ${event} userId=${args.userId} date=${trace.date} state=${state} reason=${reasonCode} runId=${runId} attemptId=${attemptId ?? 'none'}`,
          );
        }
      }
      return result;
    });
  }

  private async generate(
    args: {
      userId: string;
      locale: string;
      timezone?: string | null;
      location?: TodayWeatherLocation | null;
      allowAi: boolean;
      allowWithoutConsent?: boolean;
      signal?: AbortSignal;
    },
    trace: TodaySuggestionDeliveryTrace,
    revisionRetry = 0,
    lease?: TodayGenerationLease,
    waitAttempt = 0,
  ): Promise<TodaySuggestionResponseV2> {
    let projection = await this.projector.project(args);
    const findCachedForDate = (date: string) =>
      this.prisma.aiTodaySuggestion.findUnique({
        select: cacheSelect,
        where: {
          ai_today_suggestion_user_locale_date_unique: {
            userId: args.userId,
            locale: args.locale,
            date,
          },
        },
      });
    const [reconciled, initialCached] = await Promise.all([
      this.guidance?.reconcile(projection),
      findCachedForDate(projection.date),
    ]);
    let cached = initialCached;
    if (reconciled?.changed) {
      const previousDate = projection.date;
      projection = await this.projector.project(args);
      if (projection.date !== previousDate) {
        cached = await findCachedForDate(projection.date);
      }
    }
    const cachedResult = freshSnapshot(cached, args.locale);
    const cachedIsGenerated =
      cachedResult?.delivery.state === 'GENERATED' ||
      cachedResult?.delivery.state === 'CACHED';
    const cachedFallbackStillFresh = Boolean(
      cached && Date.now() - cached.generatedAt.getTime() < 60_000,
    );
    if (
      cached &&
      cachedResult &&
      (cachedIsGenerated ||
        (cachedResult.delivery.state === 'AI_UNAVAILABLE' &&
          ['AI_DISABLED', 'ACCESS_DENIED'].includes(
            cachedResult.delivery.reasonCode,
          )) ||
        cachedFallbackStillFresh) &&
      cached.constraintHash === projection.constraintHash &&
      cached.signatureHash === projection.factHash &&
      cachedWeatherMatches(cached.keyContext, projection) &&
      (cachedResult.recommendation.kind !== 'TRAIN' ||
        (cachedResult.recommendation.durationMinutes ?? 0) <=
          (projection.minutesUntilDayEnd ?? 1_440))
    ) {
      if (trace.attempts.length > 0) trace.date = projection.date;
      if (
        keyContextText(cached.keyContext, 'timezone') !== projection.timezone
      ) {
        const updateTimezone = async (
          db: Pick<PrismaService, 'aiTodaySuggestion'> & {
            $executeRawUnsafe?: (...args: unknown[]) => Promise<unknown>;
            $queryRawUnsafe?: (...args: unknown[]) => Promise<unknown>;
          },
        ) => {
          await acquireHashtextAdvisoryXactLock(
            db,
            `today-advice:${args.userId}:${args.locale}:${projection.date}`,
          );
          if (typeof db.aiTodaySuggestion.updateMany === 'function') {
            await db.aiTodaySuggestion.updateMany({
              where: {
                id: cached.id,
                generationToken: cached.generationToken,
              },
              data: { keyContext: keyContext(projection) },
            });
          } else {
            await db.aiTodaySuggestion.update({
              where: { id: cached.id },
              data: { keyContext: keyContext(projection) },
            });
          }
        };
        if (typeof this.prisma.$transaction === 'function') {
          await this.prisma.$transaction((tx) => updateTimezone(tx));
        } else {
          await this.prisma.aiTodaySuggestion.update({
            where: { id: cached.id },
            data: { keyContext: keyContext(projection) },
          });
        }
      }
      await this.engagement.rollover({
        userId: args.userId,
        generationToken: cached.generationToken,
        continuityHash: projection.continuityHash,
        suggestionDate: projection.date,
      });
      return this.present(
        {
          ...cachedResult,
          delivery: cachedIsGenerated
            ? {
                state: 'CACHED',
                reasonCode: 'CACHE_HIT',
                generatedAt: cached.generatedAt.toISOString(),
                cached: true,
              }
            : { ...cachedResult.delivery, cached: true },
        },
        cached.tags,
        projection,
      );
    }

    const scope = {
      userId: args.userId,
      locale: args.locale,
      date: projection.date,
      inputHash: createHash('sha256')
        .update(
          stableJson({
            facts: projection.factHash,
            constraints: projection.constraintHash,
            weather: projection.weatherImpact,
          }),
        )
        .digest('hex'),
    };
    if (!lease) {
      const claim = await this.generations.claim(scope);
      if (claim.kind !== 'ACQUIRED') {
        if (claim.kind === 'BUSY' && waitAttempt < 3) {
          await new Promise((resolve) =>
            setTimeout(resolve, [150, 350, 750][waitAttempt]),
          );
          return this.generate(
            args,
            trace,
            revisionRetry,
            undefined,
            waitAttempt + 1,
          );
        }
        return this.currentFallback(
          projection,
          claim.kind === 'BUSY' ? 'GENERATION_IN_PROGRESS' : 'RETRY_COOLDOWN',
          new Date(
            claim.kind === 'BUSY'
              ? Math.min(claim.retryAt.getTime(), Date.now() + 15_000)
              : claim.retryAt.getTime(),
          ),
        );
      }
      try {
        return await this.generate(args, trace, revisionRetry, claim.lease);
      } catch (error) {
        if (!(error instanceof TodayGenerationLeaseLost)) throw error;
        const latest = await this.projector.project(args);
        if (trace.attempts.length > 0) trace.date = latest.date;
        return this.currentFallback(
          latest,
          'GENERATION_IN_PROGRESS',
          new Date(Date.now() + 15_000),
        );
      } finally {
        await this.generations.release(claim.lease);
      }
    }
    await this.generations.bind(lease, scope);
    trace.date = projection.date;

    // Viewing a card is optional and must never alter the training prescription.
    let draft: TodaySuggestionDraft;
    let state: TodaySuggestionDeliveryState;
    let reasonCode: TodaySuggestionDeliveryReason;
    let provider: string | null = null;
    let model: string | null = null;
    let runId: string | null = null;
    let attempt: TodaySuggestionAttempt | undefined;
    let generatedAt: Date | null = null;

    if (!projection.allowAi || !projection.featureAllowed) {
      draft = this.factFallback(projection);
      state = 'AI_UNAVAILABLE';
      reasonCode = projection.allowAi ? 'ACCESS_DENIED' : 'AI_DISABLED';
    } else if (
      ['not_configured', 'disabled', 'misconfigured'].includes(
        projection.aiState ?? '',
      )
    ) {
      draft = this.factFallback(projection);
      state = 'AI_UNAVAILABLE';
      reasonCode = 'AI_NOT_CONFIGURED';
    } else if (
      projection.coachState?.decisionReadStatus === 'UNAVAILABLE' ||
      projection.coachState?.assessmentReadStatus === 'UNAVAILABLE' ||
      (projection.lightContext.sharedFacts as { status?: string } | undefined)
        ?.status === 'LIMITED'
    ) {
      draft = this.factFallback(projection);
      state = 'FACT_FALLBACK';
      reasonCode = 'COACH_STATE_UNAVAILABLE';
    } else {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort('timeout'), 60_000);
      try {
        const run = await this.agent.run({
          projection,
          signal: controller.signal,
          allowWithoutConsent: args.allowWithoutConsent,
          onRunStarted: (id, attemptId) => {
            attempt = { runId: id, attemptId };
            trace.attempts.push(attempt);
          },
        });
        if (!attempt) {
          attempt = { runId: run.runId };
          trace.attempts.push(attempt);
        }
        draft = {
          ...run.draft,
          preferredIntent: 'ASK_COACH',
          secondaryIntents: [],
          generatedWorkout: undefined,
        };
        lease.failure = undefined;
        provider = run.provider;
        model = run.model;
        runId = run.runId;
        generatedAt = new Date();
        state = 'GENERATED';
        reasonCode = 'GENERATED';
      } catch (error) {
        draft = this.factFallback(projection);
        reasonCode = this.reasonFromError(error, controller.signal.aborted);
        if (
          !['AI_NOT_CONFIGURED', 'AI_DISABLED', 'ACCESS_DENIED'].includes(
            reasonCode,
          )
        )
          lease.failure = reasonCode;
        state =
          reasonCode === 'AI_NOT_CONFIGURED'
            ? 'AI_UNAVAILABLE'
            : 'FACT_FALLBACK';
        this.logger.warn(
          `[AI][today-suggestion-v2] fallback userId=${args.userId} date=${projection.date} reason=${reasonCode}`,
        );
      } finally {
        clearTimeout(timeout);
      }
    }

    const latest = await this.projector.project(args);
    if (
      latest.factHash !== projection.factHash ||
      latest.constraintHash !== projection.constraintHash ||
      !cachedWeatherMatches(keyContext(projection), latest)
    ) {
      if (revisionRetry < 1 && !lease.failure) {
        if (attempt) {
          this.logger.log(
            `[AI][today-suggestion-v2] attempt superseded reason=FACTS_CHANGED runId=${attempt.runId} attemptId=${attempt.attemptId ?? 'none'}`,
          );
        }
        return this.generate(args, trace, revisionRetry + 1, lease);
      }
      projection = latest;
      draft = this.factFallback(latest);
      state = 'FACT_FALLBACK';
      reasonCode = lease.failure ? reasonCode : 'FACTS_CHANGED';
      lease.failure ??= 'FACTS_CHANGED';
      generatedAt = null;
      runId = null;
      provider = null;
      model = null;
    }

    await this.generations.bind(lease, {
      ...scope,
      date: projection.date,
      inputHash: createHash('sha256')
        .update(
          stableJson({
            facts: projection.factHash,
            constraints: projection.constraintHash,
            weather: projection.weatherImpact,
          }),
        )
        .digest('hex'),
    });
    const generationToken = deterministicGenerationToken([
      args.userId,
      args.locale,
      projection.factHash,
      projection.constraintHash,
      projection.continuityHash,
      stableJson(projection.weatherImpact ?? { status: 'unavailable' }),
      state,
      reasonCode,
      runId ?? 'no-run',
    ]);
    const delivered = this.delivery.build({
      projection,
      draft,
      generationToken,
      state,
      reasonCode,
      generatedAt,
    });
    const result = {
      ...delivered,
      ...(projection.weatherAttribution
        ? { weatherAttribution: projection.weatherAttribution }
        : {}),
    };
    const write = {
      where: {
        ai_today_suggestion_user_locale_date_unique: {
          userId: args.userId,
          locale: args.locale,
          date: projection.date,
        },
      },
      create: {
        userId: args.userId,
        locale: args.locale,
        date: projection.date,
        signatureHash: projection.factHash,
        constraintHash: projection.constraintHash,
        continuityHash: projection.continuityHash,
        keyContext: keyContext(projection),
        summary: result.summary,
        tags: jsonValue(draft.tags),
        resultVersion: 2,
        structuredResult: jsonValue(result),
        generationToken,
        validUntil: new Date(result.validUntil),
        runId,
        provider,
        model,
        generatedAt: generatedAt ?? new Date(),
      },
      update: {
        signatureHash: projection.factHash,
        constraintHash: projection.constraintHash,
        continuityHash: projection.continuityHash,
        keyContext: keyContext(projection),
        summary: result.summary,
        tags: jsonValue(draft.tags),
        resultVersion: 2,
        structuredResult: jsonValue(result),
        generationToken,
        validUntil: new Date(result.validUntil),
        runId,
        provider,
        model,
        generatedAt: generatedAt ?? new Date(),
      },
    };
    const persisted = await this.generations.publish(lease, async (tx) => {
      await acquireHashtextAdvisoryXactLock(
        tx,
        `today-advice:${args.userId}:${args.locale}:${projection.date}`,
      );
      const current = await tx.aiTodaySuggestion.findUnique({
        select: cacheSelect,
        where: write.where,
      });
      const currentResult = freshSnapshot(current, args.locale);
      if (
        state !== 'GENERATED' &&
        current &&
        currentResult &&
        ['GENERATED', 'CACHED'].includes(currentResult.delivery.state) &&
        current.signatureHash === projection.factHash &&
        current.constraintHash === projection.constraintHash &&
        cachedWeatherMatches(current.keyContext, projection)
      ) {
        return current;
      }
      return tx.aiTodaySuggestion.upsert({ ...write, select: cacheSelect });
    });
    const persistedResult = storedV2(persisted.structuredResult) ?? result;
    await this.engagement.rollover({
      userId: args.userId,
      generationToken: persisted.generationToken,
      continuityHash: projection.continuityHash,
      suggestionDate: projection.date,
    });
    trace.date = projection.date;
    return this.present(
      persisted.generationToken === generationToken
        ? persistedResult
        : {
            ...persistedResult,
            delivery: {
              ...persistedResult.delivery,
              state: 'CACHED',
              reasonCode: 'CACHE_HIT',
              cached: true,
            },
          },
      persisted.tags,
      projection,
    );
  }

  private async currentFallback(
    projection: TodaySuggestionConstraintProjection,
    reasonCode: TodaySuggestionDeliveryReason,
    retryAt: Date,
  ): Promise<TodaySuggestionResponseV2> {
    const draft = this.factFallback(projection);
    const generationToken = await this.generations.contextToken(
      projection.userId,
      projection.timezone,
    );
    return {
      ...this.present(
        this.delivery.build({
          projection,
          draft,
          generationToken,
          state: 'FACT_FALLBACK',
          reasonCode,
          generatedAt: null,
        }),
        draft.tags,
        projection,
      ),
      retryAt: retryAt.toISOString(),
    };
  }

  private factFallback(
    projection: TodaySuggestionConstraintProjection,
  ): TodaySuggestionDraft {
    const locale = resolveSupportedLocale(projection.locale);
    const t = (key: PublicRuntimeKey, values?: Record<string, string | number>) =>
      publicRuntimeText(locale, key, values);
    if (
      projection.coachState?.assessmentReadStatus === 'UNAVAILABLE' ||
      (projection.lightContext?.sharedFacts as { status?: string } | undefined)
        ?.status === 'LIMITED'
    )
      return {
        headline: t('today.lowDemand'),
        summary: t('today.insufficientEvidence'),
        recommendation: { kind: 'RECOVER' },
        confidence: 'LOW',
        evidenceCodes: [],
        preferredIntent: 'ASK_COACH',
        secondaryIntents: [],
        tags: [],
      };
    if (projection.highConcern) {
      return {
        headline: t('today.conservative'),
        summary: t('today.concern'),
        recommendation: { kind: 'REST' },
        confidence: 'MEDIUM',
        evidenceCodes: ['HIGH_CONCERN'],
        preferredIntent: 'ASK_COACH',
        secondaryIntents: [],
        tags: [t('today.needRecovery')],
      };
    }
    const constraints = projection.constraints ?? [];
    if (constraints.includes('TODAY_DAY_MARKER_SICK')) {
      return {
        headline: t('today.dayMarkerSick'),
        summary: t('today.dayMarkerSickBody'),
        recommendation: { kind: 'REST' },
        confidence: 'HIGH',
        evidenceCodes: ['TODAY_DAY_MARKER_SICK'],
        preferredIntent: 'ASK_COACH',
        secondaryIntents: [],
        tags: [t('today.needRecovery')],
      };
    }
    if (constraints.includes('TODAY_DAY_MARKER_INJURED')) {
      return {
        headline: t('today.dayMarkerInjured'),
        summary: t('today.dayMarkerInjuredBody'),
        recommendation: { kind: 'REST' },
        confidence: 'HIGH',
        evidenceCodes: ['TODAY_DAY_MARKER_INJURED'],
        preferredIntent: 'ASK_COACH',
        secondaryIntents: [],
        tags: [t('today.needRecovery')],
      };
    }
    if (constraints.includes('TODAY_DAY_MARKER_REST')) {
      return {
        headline: t('today.dayMarkerRest'),
        summary: t('today.dayMarkerRestBody'),
        recommendation: { kind: 'REST' },
        confidence: 'HIGH',
        evidenceCodes: ['TODAY_DAY_MARKER_REST'],
        preferredIntent: 'ASK_COACH',
        secondaryIntents: [],
        tags: [t('today.rest')],
      };
    }
    if (constraints.includes('TODAY_DAY_MARKER_VACATION')) {
      return {
        headline: t('today.dayMarkerVacation'),
        summary: t('today.dayMarkerVacationBody'),
        recommendation: { kind: 'REST' },
        confidence: 'HIGH',
        evidenceCodes: ['TODAY_DAY_MARKER_VACATION'],
        preferredIntent: 'ASK_COACH',
        secondaryIntents: [],
        tags: [t('today.rest')],
      };
    }
    if (projection.userFeedback?.feedback === 'REST_TODAY') {
      return {
        headline: t('today.chosenRest'),
        summary: t('today.chosenRestBody'),
        recommendation: { kind: 'REST' },
        confidence: 'HIGH',
        evidenceCodes: [],
        preferredIntent: 'ASK_COACH',
        secondaryIntents: [],
        tags: [t('today.rest')],
      };
    }
    if (
      ['TRAINED_ELSEWHERE', 'DATA_PENDING'].includes(
        projection.userFeedback?.feedback ?? '',
      )
    ) {
      return {
        headline: t('today.recover'),
        summary: t('today.recoverBody'),
        recommendation: { kind: 'RECOVER' },
        confidence: 'MEDIUM',
        evidenceCodes: [],
        preferredIntent: 'ASK_COACH',
        secondaryIntents: [],
        tags: [t('today.recovery')],
      };
    }
    if (projection.coachState?.decisionReadStatus === 'UNAVAILABLE') {
      return {
        headline: t('today.keepConfirmed'),
        summary: t('today.decisionUnavailable'),
        recommendation: { kind: 'RECOVER' },
        confidence: 'LOW',
        evidenceCodes: [],
        preferredIntent: 'ASK_COACH',
        secondaryIntents: [],
        tags: [],
      };
    }
    const sharedMemory = (
      projection.lightContext?.sharedFacts as
        | {
            memory?: {
              items?: Array<{ category?: string; kind?: string }>;
              markdown?: string;
              disabled?: boolean;
              unavailable?: boolean;
            };
          }
        | undefined
    )?.memory;
    const hasLegacyMemoryConstraint = Boolean(
      sharedMemory?.items?.some(
        (item) =>
          item.kind === 'CONSTRAINT' ||
          ['pain', 'illness', 'recovery', 'fatigue'].includes(
            item.category ?? '',
          ),
      ),
    );
    const hasUnverifiedMarkdownMemory = Boolean(
      sharedMemory?.unavailable ||
        (!sharedMemory?.disabled &&
          typeof sharedMemory?.markdown === 'string' &&
          sharedMemory.markdown.trim().length > 0),
    );
    const current = projection.todayWorkouts.find((workout) =>
      ['PLANNED', 'IN_PROGRESS'].includes(workout.status),
    );
    if (hasLegacyMemoryConstraint || hasUnverifiedMarkdownMemory) {
      const scheduledPrefix = current?.name?.trim()
        ? `${current.name.trim()}: `
        : '';
      return {
        headline: t('today.lowDemand'),
        summary: `${scheduledPrefix}${t('today.memorySummary')}`,
        recommendation: { kind: 'RECOVER' },
        confidence: 'LOW',
        evidenceCodes: current ? ['TODAY_WORKOUT_AVAILABLE'] : [],
        preferredIntent: 'ASK_COACH',
        secondaryIntents: [],
        tags: current ? [t('today.scheduled')] : [],
      };
    }
    if (projection.pendingCalendarDraftReadStatus === 'UNAVAILABLE') {
      return {
        headline: t('today.keepConfirmed'),
        summary: t('today.decisionUnavailable'),
        recommendation: { kind: 'RECOVER' },
        confidence: 'LOW',
        evidenceCodes: [],
        preferredIntent: 'ASK_COACH',
        secondaryIntents: [],
        tags: [],
      };
    }
    const matching = (
      projection.lightContext?.workoutMatching as
        | Array<{
            activityTitle?: string;
            candidates: Array<{ name?: string; planTitle?: string | null }>;
          }>
        | undefined
    )?.[0];
    if (matching?.candidates.length) {
      const names = matching.candidates
        .slice(0, 2)
        .map((candidate) =>
          candidate.planTitle
            ? `${candidate.planTitle} · ${candidate.name || (t('today.workout'))}`
            : candidate.name || (t('today.independentWorkout')),
        );
      return {
        headline: t('today.linkActivity'),
        summary: t('today.linkActivityBody', {
          workouts: new Intl.ListFormat(locale, { type: 'disjunction' }).format(names),
        }),
        recommendation: { kind: 'RECOVER' },
        confidence: 'LOW',
        evidenceCodes: ['RECENT_ACTIVITY'],
        preferredIntent: 'ASK_COACH',
        secondaryIntents: [],
        tags: [],
      };
    }
    if (projection.activeDecisionId) {
      return {
        headline: t('today.unapplied'),
        summary: t('today.unappliedBody'),
        recommendation: { kind: 'ADJUST_PLAN' },
        confidence: 'MEDIUM',
        evidenceCodes: projection.activePlan ? ['PLAN_CONTEXT'] : [],
        preferredIntent: 'ASK_COACH',
        secondaryIntents: [],
        tags: [],
      };
    }
    if (
      current &&
      !(projection.todayActivityCount ?? 0) &&
      (current.plannedDurationSeconds ?? 1_800) / 60 <=
        (projection.minutesUntilDayEnd ?? 1_440)
    ) {
      return {
        headline: t('today.followSchedule'),
        summary: t('today.followScheduleBody', { workout: current.name }),
        recommendation: {
          kind: 'TRAIN',
          ...(current.plannedDurationSeconds
            ? {
                durationMinutes: Math.ceil(current.plannedDurationSeconds / 60),
              }
            : {}),
        },
        confidence: 'MEDIUM',
        evidenceCodes: ['TODAY_WORKOUT_AVAILABLE'],
        preferredIntent: 'ASK_COACH',
        secondaryIntents: [],
        tags: [t('today.scheduled')],
      };
    }
    if (
      (projection.todayActivityCount ?? 0) > 0 ||
      constraints.includes('TODAY_WORKOUT_COMPLETED')
    ) {
      const recent =
        (projection.todayActivityCount ?? 0) > 0 &&
        Array.isArray(projection.lightContext.recentActivities)
          ? projection.lightContext.recentActivities.find(
              (item) => item.hashId === projection.latestActivityId,
            )
          : null;
      const recordedFacts: string[] = [];
      if (recent && Number.isFinite(recent.distanceKm) && recent.distanceKm > 0)
        recordedFacts.push(
          t('today.distance', { value: new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(recent.distanceKm) }),
        );
      if (
        recent &&
        Number.isFinite(recent.durationMinutes) &&
        recent.durationMinutes > 0
      )
        recordedFacts.push(
          t('today.duration', { value: Math.round(recent.durationMinutes) }),
        );
      if (
        recent &&
        Number.isFinite(recent.avgHeartRate) &&
        recent.avgHeartRate > 0
      )
        recordedFacts.push(
          t('today.averageHeartRate', { value: Math.round(recent.avgHeartRate) }),
        );
      const activitySummary = recordedFacts.length
        ? t('today.recordedFacts', { facts: new Intl.ListFormat(locale, { type: 'unit' }).format(recordedFacts) })
        : t('today.recorded');
      return {
        headline: current
          ? t('today.activityPresent')
          : t('today.trainingPresent'),
        summary: current
          ? t('today.activityPresentBody', { workout: current.name })
          : t('today.recoveryNext', { activity: activitySummary, followUp: t(projection.activePlan ? 'today.continueSchedule' : 'today.unknownHistory') }),
        recommendation: { kind: 'RECOVER' },
        confidence: 'MEDIUM',
        evidenceCodes: ['RECENT_ACTIVITY'],
        preferredIntent: 'ASK_COACH',
        secondaryIntents: [],
        tags: [],
      };
    }
    if (hasRecentTrainingActivity(projection) || current) {
      return {
        headline: t('today.easy'),
        summary: t('today.easyBody'),
        recommendation: { kind: 'RECOVER' },
        confidence: 'LOW',
        evidenceCodes: hasRecentTrainingActivity(projection)
          ? ['RECENT_ACTIVITY']
          : [],
        preferredIntent: 'ASK_COACH',
        secondaryIntents: [],
        tags: [],
      };
    }
    if (
      constraints.includes('ACTIVITY_PROCESSING_PENDING') ||
      constraints.includes('WAITING_FOR_DATA')
    ) {
      return {
        headline: t('today.processing'),
        summary: t('today.processingBody'),
        recommendation: { kind: 'RECOVER' },
        confidence: 'LOW',
        evidenceCodes: ['ACTIVITY_PROCESSING_PENDING'],
        preferredIntent: 'ASK_COACH',
        secondaryIntents: [],
        tags: [],
      };
    }
    const noActivity = constraints.includes('NEVER_RECORDED_ACTIVITY');
    const coachAvailable = todaySuggestionCoachAvailable(projection);
    return {
      headline: t('today.missingActivity'),
      summary: noActivity
        ? coachAvailable
          ? t('today.importOrCoach')
          : t('today.importOnly')
        : t('today.staleActivity'),
      recommendation: { kind: noActivity ? 'SYNC_DATA' : 'CHECK_IN' },
      confidence: 'LOW',
      evidenceCodes: constraints,
      preferredIntent: coachAvailable ? 'ASK_COACH' : null,
      secondaryIntents: [],
      tags: [t('today.moreContext')],
    };
  }

  private reasonFromError(
    error: unknown,
    aborted: boolean,
  ): TodaySuggestionDeliveryReason {
    if (aborted || isCoachModelTimeoutError(error)) return 'UPSTREAM_TIMEOUT';
    const message = error instanceof Error ? error.message : String(error);
    if (
      message.includes('OUTPUT_REJECTED') ||
      message.includes('INVALID_') ||
      message.includes('BACKGROUND_COACH_TASK_RESULT_MISSING')
    ) {
      return 'OUTPUT_REJECTED';
    }
    if (
      message.includes('AI_NOT_CONFIGURED') ||
      message.includes('SELF_HOST_AI_CREDENTIAL_UNAVAILABLE')
    ) {
      return 'AI_NOT_CONFIGURED';
    }
    return 'UPSTREAM_ERROR';
  }

  private errorMessage(error: unknown) {
    return error instanceof Error ? error.message : String(error);
  }

  private present(
    result: TodaySuggestionV2,
    rawTags: unknown,
    projection: Parameters<TodaySuggestionDeliveryPolicy['localize']>[1],
  ): TodaySuggestionResponseV2 {
    result = this.delivery.localize(result, projection);
    const tags = Array.isArray(rawTags)
      ? rawTags
          .map((tag) => String(tag ?? ''))
          .filter(Boolean)
          .slice(0, 5)
      : result.evidence.map((item) => item.label).slice(0, 3);
    return {
      ...result,
      tags,
      source:
        result.delivery.state === 'CACHED'
          ? 'cache'
          : result.delivery.state === 'GENERATED'
            ? 'generated'
            : 'fallback',
      shouldRefresh: false,
      generatedAt: result.delivery.generatedAt,
      reason: result.recommendation.kind.toLowerCase(),
      tone:
        result.recommendation.kind === 'REST' ||
        result.recommendation.kind === 'CHECK_IN'
          ? 'warning'
          : 'neutral',
    };
  }

  private async serialized<T>(key: string, task: () => Promise<T>) {
    const previous = this.requestTails.get(key) ?? Promise.resolve();
    const current = previous.catch(() => undefined).then(task);
    const tail = current.then(
      () => undefined,
      () => undefined,
    );
    this.requestTails.set(key, tail);
    try {
      return await current;
    } finally {
      if (this.requestTails.get(key) === tail) this.requestTails.delete(key);
    }
  }
}
