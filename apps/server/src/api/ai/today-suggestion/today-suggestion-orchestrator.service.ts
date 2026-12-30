import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { Prisma } from '@prisma/client';
import { createHash } from 'crypto';
import {
  PLAN_WORKOUTS_CHANGED_EVENT,
  PlanWorkoutsChangedEvent,
} from '@/api/plan/events/plan.events';
import {
  ACTIVITY_READY_EVENT,
  ActivityReadyEvent,
} from '@/analyze/activity-ready.events';
import {
  TODAY_SUGGESTION_CONTRACT_VERSION,
  isTodaySuggestionProactiveSignalKind,
  isTodaySuggestionTriggerReason,
  type TodaySuggestionAccessState,
  type TodaySuggestionDeliveryReason,
  type TodaySuggestionPayloadV3,
  type TodaySuggestionRefreshState,
  type TodaySuggestionResponseV3,
  type TodaySuggestionTriggerReason,
  type TodaySuggestionV2,
} from '@shared/ai-today-suggestion-contract';
import { isCoachModelTimeoutError } from '../core/tool-loop-agent.runtime';
import { acquireHashtextAdvisoryXactLock } from '@/prisma/hashtext-advisory-lock';
import {
  resolveSupportedLocale,
  type SupportedAppLocale,
} from '@/utils/locale.util';
import { PrismaService } from '@/prisma/prisma.service';
import { AiDataConsentService } from '@/ai-data-consent/ai-data-consent.service';
import { TodaySuggestionAgentService } from './today-suggestion-agent.service';
import { TodaySuggestionConstraintProjector } from './today-suggestion-constraint.projector';
import { TodaySuggestionDeliveryPolicy } from './today-suggestion-delivery-policy';
import { todaySuggestionHasExpectedScript } from './today-suggestion-draft.validator';
import {
  TodaySuggestionEngagementService,
  type TodaySuggestionOpenedState,
} from './today-suggestion-engagement.service';
import {
  TodayGenerationLeaseLost,
  TodaySuggestionGenerationService,
  resolveTodaySuggestionTimeoutMs,
  type TodayGenerationLease,
} from './today-suggestion-generation.service';
import { TodaySuggestionGuidanceLifecycle } from './today-suggestion-guidance.service';
import type { TodaySuggestionConstraintProjection } from './today-suggestion.types';
import type {
  TodayWeatherContextResult,
  TodayWeatherLocation,
} from '@/weather/weather.types';
import {
  isValidClientWeatherLocation,
  WeatherContextService,
} from '@/weather/weather-context.service';
import { UserLocationContextService } from '@/weather/user-location-context.service';

export type { TodaySuggestionResponseV3 };

type TodaySuggestionAttempt = { runId: string; attemptId?: string };
type TodaySuggestionDeliveryTrace = {
  date?: string;
  attempts: TodaySuggestionAttempt[];
};

const ACTIVITY_SYNC_DEBOUNCE_MS = 75_000;
const PLAN_CHANGE_DEBOUNCE_MS = 30_000;
const MAX_ACTIVITY_SYNC_DEFERS = 3;
const ACTIVITY_READY_WINDOW_MS = 35 * 86_400_000;

function isSuggestionOpened(
  openedState: Pick<
    TodaySuggestionOpenedState,
    'openedGenerationToken' | 'openedDate' | 'openedSignatureHash'
  >,
  candidate: {
    generationToken: string;
    date: string;
    signatureHash: string;
  },
): boolean {
  if (
    openedState.openedGenerationToken &&
    candidate.generationToken === openedState.openedGenerationToken
  ) {
    return true;
  }
  if (
    openedState.openedDate &&
    openedState.openedSignatureHash &&
    candidate.date === openedState.openedDate &&
    candidate.signatureHash === openedState.openedSignatureHash
  ) {
    return true;
  }
  return false;
}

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

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function keyContextText(
  value: unknown,
  key:
    | 'timezone'
    | 'whitelistTriggerHash'
    | 'activityTriggerHash'
    | 'planTriggerHash'
    | 'triggerReason',
): string | null {
  const record = asRecord(value);
  if (!record) return null;
  const raw = record[key];
  return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
}

function keyContextWeatherAttribution(
  value: unknown,
): TodaySuggestionPayloadV3['weatherAttribution'] | undefined {
  const record = asRecord(value);
  if (!record) return undefined;
  const direct = asRecord(record.weatherAttribution);
  const weatherImpact = asRecord(record.weatherImpact);
  const attribution = direct ?? asRecord(weatherImpact?.attribution);
  if (!attribution) return undefined;
  const serviceName = attribution.serviceName;
  if (typeof serviceName !== 'string' || !serviceName.trim()) {
    return undefined;
  }
  const legalPageUrl = attribution.legalPageUrl;
  return {
    serviceName: serviceName.trim(),
    modified: true,
    ...(typeof legalPageUrl === 'string' && legalPageUrl.trim()
      ? { legalPageUrl: legalPageUrl.trim() }
      : {}),
  };
}

type StoredSuggestionRow = {
  id?: string;
  date: string;
  locale?: string;
  signatureHash: string;
  constraintHash?: string | null;
  keyContext: unknown;
  structuredResult: unknown;
  generationToken: string;
  triggerReason?: string | null;
  validUntil: Date | null;
  generatedAt: Date;
  tags: unknown;
};

const snapshotSelect = {
  id: true,
  date: true,
  locale: true,
  signatureHash: true,
  constraintHash: true,
  keyContext: true,
  structuredResult: true,
  generationToken: true,
  triggerReason: true,
  validUntil: true,
  generatedAt: true,
  tags: true,
} satisfies Prisma.AiTodaySuggestionSelect;

/**
 * Parse a persisted `t_ai_today_suggestion` row strictly as a genuine AI
 * GENERATED insight. Rejects any legacy `FACT_FALLBACK` or `AI_UNAVAILABLE`
 * rows so fake fallbacks can never leak back to clients.
 */
function parseStoredGeneratedPayload(
  row: StoredSuggestionRow | null,
  locale: string,
  openedState: Pick<
    TodaySuggestionOpenedState,
    'openedGenerationToken' | 'openedDate' | 'openedSignatureHash'
  >,
): TodaySuggestionPayloadV3 | null {
  if (!row) return null;
  const raw = asRecord(row.structuredResult);
  if (!raw) return null;

  const fallbackTrigger = ((): TodaySuggestionTriggerReason => {
    if (isTodaySuggestionTriggerReason(row.triggerReason)) {
      return row.triggerReason;
    }
    const fromKeyContext = keyContextText(row.keyContext, 'triggerReason');
    if (isTodaySuggestionTriggerReason(fromKeyContext)) {
      return fromKeyContext;
    }
    return 'DAY_ROLLOVER';
  })();

  const weatherAttribution = keyContextWeatherAttribution(row.keyContext);
  const tags = Array.isArray(row.tags)
    ? row.tags
        .map((tag) => String(tag ?? '').trim())
        .filter(Boolean)
        .slice(0, 5)
    : undefined;

  // V3 stored format
  if (
    raw.version === TODAY_SUGGESTION_CONTRACT_VERSION ||
    (typeof raw.generationToken === 'string' &&
      typeof raw.headline === 'string' &&
      typeof raw.summary === 'string' &&
      !('delivery' in raw))
  ) {
    const headline = String(raw.headline ?? '').trim();
    const summary = String(raw.summary ?? '').trim();
    if (!headline || !summary) return null;
    const rawSignal = asRecord(raw.proactiveSignal);
    const suggestedAction =
      typeof rawSignal?.suggestedAction === 'string' &&
      rawSignal.suggestedAction.trim()
        ? rawSignal.suggestedAction.trim()
        : undefined;
    const proactiveSignal =
      rawSignal && isTodaySuggestionProactiveSignalKind(rawSignal.kind)
        ? {
            kind: rawSignal.kind,
            ...(suggestedAction ? { suggestedAction } : {}),
          }
        : undefined;
    const triggerReason = isTodaySuggestionTriggerReason(raw.triggerReason)
      ? raw.triggerReason
      : fallbackTrigger;
    const payload: TodaySuggestionPayloadV3 = {
      generationToken: row.generationToken,
      date: typeof raw.date === 'string' && raw.date ? raw.date : row.date,
      triggerReason,
      generatedAt:
        typeof raw.generatedAt === 'string' && raw.generatedAt
          ? raw.generatedAt
          : row.generatedAt.toISOString(),
      hasUnreadUpdate: !isSuggestionOpened(openedState, {
        generationToken: row.generationToken,
        date: row.date,
        signatureHash: row.signatureHash,
      }),
      headline,
      summary,
      ...(proactiveSignal ? { proactiveSignal } : {}),
      ...(asRecord(raw.recommendation)
        ? {
            recommendation:
              raw.recommendation as TodaySuggestionPayloadV3['recommendation'],
          }
        : {}),
      ...(raw.confidence === 'HIGH' ||
      raw.confidence === 'MEDIUM' ||
      raw.confidence === 'LOW'
        ? { confidence: raw.confidence }
        : {}),
      ...(typeof raw.uncertainty === 'string' && raw.uncertainty.trim()
        ? { uncertainty: raw.uncertainty.trim() }
        : {}),
      evidence: Array.isArray(raw.evidence)
        ? (raw.evidence as TodaySuggestionPayloadV3['evidence'])
        : [],
      primaryIntent:
        (raw.primaryIntent as TodaySuggestionPayloadV3['primaryIntent']) ??
        null,
      ...(tags ? { tags } : {}),
      ...(weatherAttribution
        ? { weatherAttribution }
        : asRecord(raw.weatherAttribution)
          ? {
              weatherAttribution:
                raw.weatherAttribution as TodaySuggestionPayloadV3['weatherAttribution'],
            }
          : {}),
      ...(asRecord(raw.assessmentCaseRef)
        ? {
            assessmentCaseRef:
              raw.assessmentCaseRef as TodaySuggestionPayloadV3['assessmentCaseRef'],
          }
        : {}),
      ...(asRecord(raw.decisionRef)
        ? {
            decisionRef:
              raw.decisionRef as TodaySuggestionPayloadV3['decisionRef'],
          }
        : {}),
      ...(typeof raw.validUntil === 'string'
        ? { validUntil: raw.validUntil }
        : row.validUntil
          ? { validUntil: row.validUntil.toISOString() }
          : {}),
    };
    if (
      !todaySuggestionHasExpectedScript(
        {
          headline: payload.headline,
          summary: payload.summary,
          recommendation: payload.recommendation ?? { kind: 'RECOVER' },
          uncertainty: payload.uncertainty,
          proactiveSignal: payload.proactiveSignal,
        },
        locale,
      )
    ) {
      return null;
    }
    return payload;
  }

  // Legacy V2 stored format: ONLY accept genuine GENERATED / CACHED rows.
  if (raw.version === 2) {
    const legacy = raw as unknown as TodaySuggestionV2;
    const deliveryState = legacy.delivery?.state;
    if (deliveryState !== 'GENERATED' && deliveryState !== 'CACHED') {
      return null;
    }
    if (
      typeof legacy.headline !== 'string' ||
      typeof legacy.summary !== 'string' ||
      !legacy.headline.trim() ||
      !legacy.summary.trim()
    ) {
      return null;
    }
    if (!todaySuggestionHasExpectedScript(legacy, locale)) {
      return null;
    }
    return {
      generationToken: row.generationToken,
      date: row.date,
      triggerReason: fallbackTrigger,
      generatedAt: legacy.delivery.generatedAt ?? row.generatedAt.toISOString(),
      hasUnreadUpdate: !isSuggestionOpened(openedState, {
        generationToken: row.generationToken,
        date: row.date,
        signatureHash: row.signatureHash,
      }),
      headline: legacy.headline,
      summary: legacy.summary,
      recommendation: legacy.recommendation,
      confidence: legacy.confidence,
      ...(legacy.uncertainty ? { uncertainty: legacy.uncertainty } : {}),
      evidence: Array.isArray(legacy.evidence) ? legacy.evidence : [],
      primaryIntent: legacy.primaryIntent ?? null,
      ...(tags ? { tags } : {}),
      ...(weatherAttribution ? { weatherAttribution } : {}),
      ...(legacy.assessmentCaseRef
        ? { assessmentCaseRef: legacy.assessmentCaseRef }
        : {}),
      ...(legacy.decisionRef ? { decisionRef: legacy.decisionRef } : {}),
      ...(legacy.validUntil ? { validUntil: legacy.validUntil } : {}),
    };
  }

  return null;
}

function buildKeyContext(
  projection: TodaySuggestionConstraintProjection,
  triggerReason: TodaySuggestionTriggerReason,
): Prisma.InputJsonValue {
  return jsonValue({
    whitelistTriggerHash: projection.whitelistTriggerHash,
    activityTriggerHash: projection.activityTriggerHash,
    planTriggerHash: projection.planTriggerHash,
    triggerReason,
    memoryRevision: projection.memoryRevision,
    ...(projection.trainingFactVersion !== undefined
      ? { trainingFactVersion: projection.trainingFactVersion }
      : {}),
    constraintHash: projection.constraintHash,
    continuityHash: projection.continuityHash,
    edition: projection.edition,
    timezone: projection.timezone,
    ...(projection.weatherAttribution
      ? { weatherAttribution: projection.weatherAttribution }
      : {}),
  });
}

function responseEnvelope(args: {
  accessState: TodaySuggestionAccessState;
  refreshState: TodaySuggestionRefreshState;
  suggestion: TodaySuggestionPayloadV3 | null;
  retryAfter?: string | null;
}): TodaySuggestionResponseV3 {
  return {
    version: TODAY_SUGGESTION_CONTRACT_VERSION,
    accessState: args.accessState,
    refreshState: args.refreshState,
    suggestion: args.suggestion,
    ...(args.retryAfter !== undefined ? { retryAfter: args.retryAfter } : {}),
  };
}

@Injectable()
export class TodaySuggestionOrchestratorService implements OnModuleDestroy {
  private readonly logger = new Logger(TodaySuggestionOrchestratorService.name);
  private readonly requestTails = new Map<string, Promise<void>>();
  private readonly activitySyncTimers = new Map<string, NodeJS.Timeout>();
  private readonly planChangeTimers = new Map<string, NodeJS.Timeout>();
  private destroyed = false;

  /** Configurable debounce windows (overridable in tests for deterministic timing). */
  activitySyncDebounceMs = ACTIVITY_SYNC_DEBOUNCE_MS;
  planChangeDebounceMs = PLAN_CHANGE_DEBOUNCE_MS;

  constructor(
    private readonly prisma: PrismaService,
    private readonly projector: TodaySuggestionConstraintProjector,
    private readonly agent: TodaySuggestionAgentService,
    private readonly delivery: TodaySuggestionDeliveryPolicy,
    private readonly engagement: TodaySuggestionEngagementService,
    private readonly generations: TodaySuggestionGenerationService,
    @Optional() private readonly guidance?: TodaySuggestionGuidanceLifecycle,
    @Optional() private readonly aiDataConsent?: AiDataConsentService,
    @Optional() private readonly weatherContext?: WeatherContextService,
    @Optional()
    private readonly userLocationContext?: UserLocationContextService,
  ) {}

  onModuleDestroy() {
    this.destroyed = true;
    for (const timer of this.activitySyncTimers.values()) {
      clearTimeout(timer);
    }
    this.activitySyncTimers.clear();
    for (const timer of this.planChangeTimers.values()) {
      clearTimeout(timer);
    }
    this.planChangeTimers.clear();
  }

  /**
   * Pure read-only compatibility projection from V3 to legacy V2 contract
   * for un-upgraded Mobile / legacy API callers.
   */
  toContractV2(
    response: TodaySuggestionResponseV3,
    options: { locale: string; cached?: boolean },
  ): TodaySuggestionV2 {
    return this.delivery.toContractV2(response, options);
  }

  /**
   * T2 whitelist trigger (`ACTIVITY_SYNCED`):
   * Listen for activities transitioning into terminal `READY` state and
   * debounce across batch syncs (60-90s quiet window) so multi-activity imports
   * collapse into a single background insight refresh.
   * Ignores purely historical backfill activities older than the 35-day window.
   */
  @OnEvent(ACTIVITY_READY_EVENT, { suppressErrors: true })
  handleActivityReady(event: ActivityReadyEvent) {
    if (this.destroyed || !event?.userId) return;
    if (
      event.latestActivityStartTime instanceof Date &&
      Number.isFinite(event.latestActivityStartTime.getTime()) &&
      Date.now() - event.latestActivityStartTime.getTime() >
        ACTIVITY_READY_WINDOW_MS
    ) {
      return;
    }
    this.scheduleActivitySyncRefresh(event.userId, 0);
  }

  /**
   * T3 whitelist trigger (`PLAN_CHANGED`):
   * Never hard-delete existing valid suggestions (`deleteMany` removed).
   * Preserve the previous suggestion under SWR and debounce rapid plan edits
   * (30s) into one clean background regeneration.
   */
  @OnEvent(PLAN_WORKOUTS_CHANGED_EVENT, { suppressErrors: true })
  handlePlanWorkoutsChanged(event: PlanWorkoutsChangedEvent) {
    if (this.destroyed || !event?.userId) return;
    const existing = this.planChangeTimers.get(event.userId);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => {
      this.planChangeTimers.delete(event.userId);
      if (this.destroyed) return;
      void this.triggerBackgroundRefresh(event.userId, 'PLAN_CHANGED');
    }, this.planChangeDebounceMs);
    timer.unref?.();
    this.planChangeTimers.set(event.userId, timer);
  }

  private scheduleActivitySyncRefresh(userId: string, deferCount: number) {
    if (this.destroyed) return;
    const existing = this.activitySyncTimers.get(userId);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => {
      this.activitySyncTimers.delete(userId);
      if (this.destroyed) return;
      void this.runDebouncedActivitySyncRefresh(userId, deferCount);
    }, this.activitySyncDebounceMs);
    timer.unref?.();
    this.activitySyncTimers.set(userId, timer);
  }

  private async runDebouncedActivitySyncRefresh(
    userId: string,
    deferCount: number,
  ) {
    if (this.destroyed) return;
    try {
      const outcome = await this.triggerBackgroundRefresh(
        userId,
        'ACTIVITY_SYNCED',
      );
      if (
        !this.destroyed &&
        outcome?.refreshState === 'SYNCING' &&
        deferCount < MAX_ACTIVITY_SYNC_DEFERS
      ) {
        this.scheduleActivitySyncRefresh(userId, deferCount + 1);
      }
    } catch (error) {
      this.logger.warn(
        `[AI][today-suggestion] debounced activity refresh failed userId=${userId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private async resolveBackgroundLocale(userId: string): Promise<{
    locale: string | null;
    timezone: string | null;
  }> {
    const latestRow =
      typeof this.prisma.aiTodaySuggestion?.findFirst === 'function'
        ? await this.prisma.aiTodaySuggestion.findFirst({
            where: { userId },
            orderBy: [{ date: 'desc' }, { updatedAt: 'desc' }],
            select: { locale: true, keyContext: true },
          })
        : null;
    const storedLocale = latestRow?.locale?.trim() || null;
    const timezone = keyContextText(latestRow?.keyContext, 'timezone');
    if (storedLocale) {
      return { locale: resolveSupportedLocale(storedLocale), timezone };
    }
    const latestSession =
      typeof this.prisma.aiCoachSession?.findFirst === 'function'
        ? await this.prisma.aiCoachSession.findFirst({
            where: { userId, lang: { not: null } },
            orderBy: [{ updatedAt: 'desc' }],
            select: { lang: true },
          })
        : null;
    const sessionLocale = latestSession?.lang?.trim() || null;
    return {
      locale: sessionLocale ? resolveSupportedLocale(sessionLocale) : null,
      timezone,
    };
  }

  /**
   * Fallback locale resolution when a request omits `body.locale` and has no
   * explicit i18n context, preventing headless/empty requests from writing an
   * unintended `en` row for non-English athletes.
   */
  async resolvePreferredLocale(
    userId: string,
    fallbackLocale?: string | null,
  ): Promise<SupportedAppLocale> {
    const { locale } = await this.resolveBackgroundLocale(userId);
    if (locale) return resolveSupportedLocale(locale);
    return fallbackLocale?.trim()
      ? resolveSupportedLocale(fallbackLocale)
      : 'en';
  }

  private async triggerBackgroundRefresh(
    userId: string,
    triggerReason: TodaySuggestionTriggerReason,
  ): Promise<TodaySuggestionResponseV3 | null> {
    if (this.destroyed) return null;
    try {
      // Fail-closed: never run background AI generation without an explicit
      // consent check from AiDataConsentService.
      const allowAi = this.aiDataConsent
        ? await this.aiDataConsent.isGranted(userId)
        : false;
      if (!allowAi || this.destroyed) return null;
      const { locale, timezone } = await this.resolveBackgroundLocale(userId);
      if (!locale || this.destroyed) {
        return null;
      }
      return await this.get({
        userId,
        locale,
        timezone,
        allowAi: true,
        triggerReason,
      });
    } catch (error) {
      this.logger.warn(
        `[AI][today-suggestion] background refresh skipped userId=${userId} trigger=${triggerReason}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return null;
    }
  }

  /**
   * Read-only lookup for pre-seeded Public Demo snapshots. Never writes to DB,
   * never fabricates fallback training prescriptions.
   */
  private async peekPublicDemoSnapshot(args: {
    userId: string;
    locale: string;
  }): Promise<TodaySuggestionResponseV3> {
    const findDemo = async (
      snapshotLocale: string,
    ): Promise<TodaySuggestionPayloadV3 | null> => {
      if (typeof this.prisma.aiTodaySuggestion?.findFirst !== 'function') {
        return null;
      }
      const row = await this.prisma.aiTodaySuggestion.findFirst({
        select: snapshotSelect,
        where: {
          userId: args.userId,
          locale: snapshotLocale,
        },
        orderBy: [{ date: 'desc' }, { updatedAt: 'desc' }],
      });
      const parsed = parseStoredGeneratedPayload(row, snapshotLocale, {
        openedGenerationToken: null,
        openedDate: null,
        openedSignatureHash: null,
      });
      if (!parsed) return null;
      return this.delivery.localizePayload(
        {
          ...parsed,
          hasUnreadUpdate: false,
        },
        {
          locale: args.locale,
          allowAi: true,
          featureAllowed: true,
        },
      );
    };

    const exact = await findDemo(args.locale);
    if (exact) {
      return responseEnvelope({
        accessState: 'ENABLED',
        refreshState: 'IDLE',
        suggestion: exact,
      });
    }
    if (args.locale !== 'en') {
      const english = await findDemo('en');
      if (english) {
        return responseEnvelope({
          accessState: 'ENABLED',
          refreshState: 'IDLE',
          suggestion: english,
        });
      }
    }
    return responseEnvelope({
      accessState: 'ENABLED',
      refreshState: 'IDLE',
      suggestion: null,
    });
  }

  private async readOpenedState(
    userId: string,
  ): Promise<TodaySuggestionOpenedState> {
    if (typeof this.engagement.readOpenedState === 'function') {
      return this.engagement.readOpenedState(userId);
    }
    const token =
      typeof this.engagement.readOpenedGenerationToken === 'function'
        ? await this.engagement.readOpenedGenerationToken(userId)
        : null;
    return {
      openedGenerationToken: token,
      openedDate: null,
      openedSignatureHash: null,
      openedAt: null,
    };
  }

  /**
   * Find the latest genuine AI `GENERATED` suggestion for `(userId, locale)`.
   * First checks today's date slot, then falls back to the most recent valid
   * historical `GENERATED` slot (for SWR across day rollover / refresh / error).
   * Explicitly skips any legacy `FACT_FALLBACK` or `AI_UNAVAILABLE` rows.
   */
  private async findLatestGeneratedRow(args: {
    userId: string;
    locale: string;
    date?: string | null;
  }): Promise<{
    row: StoredSuggestionRow;
    payload: TodaySuggestionPayloadV3;
  } | null> {
    const openedState = await this.readOpenedState(args.userId);

    if (
      args.date &&
      typeof this.prisma.aiTodaySuggestion?.findUnique === 'function'
    ) {
      const exact = await this.prisma.aiTodaySuggestion.findUnique({
        select: snapshotSelect,
        where: {
          ai_today_suggestion_user_locale_date_unique: {
            userId: args.userId,
            locale: args.locale,
            date: args.date,
          },
        },
      });
      const parsedExact = parseStoredGeneratedPayload(
        exact,
        args.locale,
        openedState,
      );
      if (exact && parsedExact) {
        return { row: exact, payload: parsedExact };
      }
    }

    if (typeof this.prisma.aiTodaySuggestion?.findMany === 'function') {
      const candidates = await this.prisma.aiTodaySuggestion.findMany({
        select: snapshotSelect,
        where: {
          userId: args.userId,
          locale: args.locale,
        },
        orderBy: [{ date: 'desc' }, { generatedAt: 'desc' }],
        take: 5,
      });
      for (const candidate of candidates) {
        const parsed = parseStoredGeneratedPayload(
          candidate,
          args.locale,
          openedState,
        );
        if (parsed) {
          return { row: candidate, payload: parsed };
        }
      }
    } else if (typeof this.prisma.aiTodaySuggestion?.findFirst === 'function') {
      const candidate = await this.prisma.aiTodaySuggestion.findFirst({
        select: snapshotSelect,
        where: {
          userId: args.userId,
          locale: args.locale,
        },
        orderBy: [{ date: 'desc' }, { updatedAt: 'desc' }],
      });
      const parsed = parseStoredGeneratedPayload(
        candidate,
        args.locale,
        openedState,
      );
      if (candidate && parsed) {
        return { row: candidate, payload: parsed };
      }
    }

    return null;
  }

  /**
   * Pure read-only cache probe for Web SSR (`POST /ai/today-suggestion` with `cachedOnly: true`).
   * Never triggers LLM generation, never acquires locks, never writes to DB.
   */
  async peekCached(args: {
    userId: string;
    locale: string;
    timezone?: string | null;
    allowAi: boolean;
    publicDemo?: boolean;
  }): Promise<TodaySuggestionResponseV3> {
    const normalizedLocale = resolveSupportedLocale(args.locale);
    if (args.publicDemo) {
      return this.peekPublicDemoSnapshot({
        userId: args.userId,
        locale: normalizedLocale,
      });
    }
    const access = await this.projector.resolveAccessState({
      userId: args.userId,
      allowAi: args.allowAi,
    });
    if (access.accessState !== 'ENABLED') {
      return responseEnvelope({
        accessState: access.accessState,
        refreshState: 'IDLE',
        suggestion: null,
      });
    }
    const latest = await this.findLatestGeneratedRow({
      userId: args.userId,
      locale: normalizedLocale,
    });
    if (!latest) {
      return responseEnvelope({
        accessState: 'ENABLED',
        refreshState: 'IDLE',
        suggestion: null,
      });
    }
    return responseEnvelope({
      accessState: 'ENABLED',
      refreshState: 'IDLE',
      suggestion: this.delivery.localizePayload(latest.payload, {
        locale: normalizedLocale,
        allowAi: true,
        featureAllowed: true,
        aiState: access.aiState,
      }),
    });
  }

  async get(args: {
    userId: string;
    locale: string;
    timezone?: string | null;
    location?: TodayWeatherLocation | null;
    allowAi: boolean;
    allowWithoutConsent?: boolean;
    publicDemo?: boolean;
    triggerReason?: TodaySuggestionTriggerReason;
    signal?: AbortSignal;
  }): Promise<TodaySuggestionResponseV3> {
    const normalizedArgs = {
      ...args,
      locale: resolveSupportedLocale(args.locale),
    };
    if (normalizedArgs.publicDemo) {
      return this.peekPublicDemoSnapshot({
        userId: normalizedArgs.userId,
        locale: normalizedArgs.locale,
      });
    }
    return this.serialized(normalizedArgs.userId, async () => {
      const trace: TodaySuggestionDeliveryTrace = { attempts: [] };
      const result = await this.resolveOrGenerate(normalizedArgs, trace);
      if (trace.date) {
        const attempts: TodaySuggestionAttempt[] =
          trace.attempts.length > 0 ? trace.attempts : [{ runId: 'none' }];
        for (const [index, { runId, attemptId }] of attempts.entries()) {
          const event =
            index === attempts.length - 1 ? 'outcome' : 'superseded outcome';
          this.logger.log(
            `[AI][today-suggestion-v3] ${event} userId=${normalizedArgs.userId} date=${trace.date} accessState=${result.accessState} refreshState=${result.refreshState} hasSuggestion=${Boolean(result.suggestion)} runId=${runId} attemptId=${attemptId ?? 'none'}`,
          );
        }
      }
      return result;
    });
  }

  private determineTriggerReason(args: {
    explicit?: TodaySuggestionTriggerReason;
    previous: StoredSuggestionRow | null;
    projection: TodaySuggestionConstraintProjection;
  }): TodaySuggestionTriggerReason {
    if (args.explicit) return args.explicit;
    if (!args.previous || args.previous.date !== args.projection.date) {
      return 'DAY_ROLLOVER';
    }
    const prevActivityHash = keyContextText(
      args.previous.keyContext,
      'activityTriggerHash',
    );
    const prevPlanHash = keyContextText(
      args.previous.keyContext,
      'planTriggerHash',
    );
    if (
      prevActivityHash &&
      prevActivityHash !== args.projection.activityTriggerHash
    ) {
      return 'ACTIVITY_SYNCED';
    }
    if (prevPlanHash && prevPlanHash !== args.projection.planTriggerHash) {
      return 'PLAN_CHANGED';
    }
    return 'DAY_ROLLOVER';
  }

  private localizeStoredForResponse(
    latest: {
      row: StoredSuggestionRow;
      payload: TodaySuggestionPayloadV3;
    } | null,
    projection: TodaySuggestionConstraintProjection,
  ): TodaySuggestionPayloadV3 | null {
    if (!latest) return null;
    return this.delivery.localizePayload(latest.payload, projection);
  }

  private async recordClientLocationBestEffort(args: {
    userId: string;
    allowAi: boolean;
    location?: TodayWeatherLocation | null;
  }): Promise<void> {
    if (!args.allowAi || !args.location || !this.userLocationContext) return;
    try {
      await this.userLocationContext.upsertFromClient({
        userId: args.userId,
        latitude: args.location.latitude,
        longitude: args.location.longitude,
        capturedAt: args.location.capturedAt,
        accuracyMeters: args.location.accuracyMeters ?? null,
      });
    } catch (error) {
      this.logger.warn(
        `[AI][today-suggestion] best-effort location sync skipped userId=${args.userId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private async resolveWeatherForGeneration(args: {
    userId: string;
    locale: string;
    timezone: string | null;
    requestLocation?: TodayWeatherLocation | null;
  }): Promise<TodayWeatherContextResult> {
    if (!this.weatherContext) {
      return { impact: { status: 'unavailable' }, attribution: null };
    }
    const now = new Date();
    let resolvedLocation: TodayWeatherLocation | null = null;
    if (isValidClientWeatherLocation(args.requestLocation, now)) {
      resolvedLocation = {
        ...args.requestLocation,
        source: args.requestLocation.source ?? 'CLIENT',
        persisted: false,
      };
    } else if (this.userLocationContext) {
      try {
        const persisted = await this.userLocationContext.getActiveLocation(
          args.userId,
          now,
        );
        if (persisted) {
          resolvedLocation = {
            latitude: persisted.latitude,
            longitude: persisted.longitude,
            accuracyMeters: persisted.accuracyMeters,
            capturedAt: persisted.capturedAt,
            source: persisted.source,
            persisted: true,
          };
        }
      } catch (error) {
        this.logger.warn(
          `[AI][today-suggestion] persisted location lookup failed userId=${args.userId}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }

    if (!resolvedLocation) {
      return { impact: { status: 'unavailable' }, attribution: null };
    }

    try {
      return await this.weatherContext.getTodayWeatherContext({
        userId: args.userId,
        locale: args.locale,
        timezone: args.timezone || 'UTC',
        location: resolvedLocation,
        now,
      });
    } catch (error) {
      this.logger.warn(
        `[AI][today-suggestion] weather lookup failed userId=${args.userId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return { impact: { status: 'unavailable' }, attribution: null };
    }
  }

  private async resolveOrGenerate(
    args: {
      userId: string;
      locale: string;
      timezone?: string | null;
      location?: TodayWeatherLocation | null;
      allowAi: boolean;
      allowWithoutConsent?: boolean;
      triggerReason?: TodaySuggestionTriggerReason;
      signal?: AbortSignal;
    },
    trace: TodaySuggestionDeliveryTrace,
    lease?: TodayGenerationLease,
    waitAttempt = 0,
  ): Promise<TodaySuggestionResponseV3> {
    // Fast access gate before heavy projection: never write to DB and never
    // touch athlete.md when AI consent is off or membership does not allow AI.
    if (!lease && typeof this.projector.resolveAccessState === 'function') {
      const quickAccess = await this.projector.resolveAccessState({
        userId: args.userId,
        allowAi: args.allowAi,
      });
      if (quickAccess.accessState !== 'ENABLED') {
        return responseEnvelope({
          accessState: quickAccess.accessState,
          refreshState: 'IDLE',
          suggestion: null,
        });
      }
    }

    // Best-effort silent location persistence when POST /ai/today-suggestion
    // carries a client location. Never affects cache hits or triggers regen.
    if (!lease && waitAttempt === 0) {
      await this.recordClientLocationBestEffort({
        userId: args.userId,
        allowAi: args.allowAi,
        location: args.location,
      });
    }

    let projection = await this.projector.project(args);
    if (projection.accessState !== 'ENABLED') {
      return responseEnvelope({
        accessState: projection.accessState,
        refreshState: 'IDLE',
        suggestion: null,
      });
    }

    const reconciled = await this.guidance?.reconcile(projection);
    if (reconciled?.changed) {
      projection = await this.projector.project(args);
      if (projection.accessState !== 'ENABLED') {
        return responseEnvelope({
          accessState: projection.accessState,
          refreshState: 'IDLE',
          suggestion: null,
        });
      }
    }

    const latest = await this.findLatestGeneratedRow({
      userId: args.userId,
      locale: args.locale,
      date: projection.date,
    });

    // Strict 3-item whitelist cache hit check:
    // Matches ONLY on `(date, whitelistTriggerHash)`.
    // Weather changes, daytime health pushes (steps/calories/stress/sleep/HRV),
    // localTime ticks, and processing intermediate counts NEVER bust the cache.
    const cacheHit = Boolean(
      latest &&
      latest.row.date === projection.date &&
      latest.row.signatureHash === projection.whitelistTriggerHash,
    );
    if (cacheHit && latest) {
      if (trace.attempts.length > 0) trace.date = projection.date;
      return responseEnvelope({
        accessState: 'ENABLED',
        refreshState: projection.isSyncing ? 'SYNCING' : 'IDLE',
        suggestion: this.localizeStoredForResponse(latest, projection),
      });
    }

    // Never jump the gun during active activity PROCESSING / SYNCING:
    // keep the previous genuine AI suggestion under SWR (or null if never generated)
    // and let the debounced ACTIVITY_READY_EVENT trigger clean generation once READY.
    if (projection.isSyncing) {
      trace.date = projection.date;
      return responseEnvelope({
        accessState: 'ENABLED',
        refreshState: 'SYNCING',
        suggestion: this.localizeStoredForResponse(latest, projection),
      });
    }

    // Check AI runtime configuration before claiming lease. Never write
    // fallback rows to `t_ai_today_suggestion` when AI is not configured.
    if (
      ['not_configured', 'disabled', 'misconfigured'].includes(
        projection.aiState ?? '',
      )
    ) {
      trace.date = projection.date;
      return responseEnvelope({
        accessState: 'AI_NOT_CONFIGURED',
        refreshState: 'IDLE',
        suggestion: null,
      });
    }

    // Check coach state availability before claiming lease.
    // Never write fallback rows to `t_ai_today_suggestion`.
    if (
      projection.pendingCalendarDraftReadStatus === 'UNAVAILABLE' ||
      projection.coachState?.decisionReadStatus === 'UNAVAILABLE' ||
      projection.coachState?.assessmentReadStatus === 'UNAVAILABLE' ||
      (projection.lightContext.sharedFacts as { status?: string } | undefined)
        ?.status === 'LIMITED'
    ) {
      trace.date = projection.date;
      return responseEnvelope({
        accessState: 'ENABLED',
        refreshState: 'ERROR',
        suggestion: this.localizeStoredForResponse(latest, projection),
      });
    }

    const triggerReason = this.determineTriggerReason({
      explicit: args.triggerReason,
      previous: latest?.row ?? null,
      projection,
    });

    // Lease inputHash uses ONLY whitelistTriggerHash (never weatherImpact!).
    const scope = {
      userId: args.userId,
      locale: args.locale,
      date: projection.date,
      inputHash: projection.whitelistTriggerHash,
    };

    if (!lease) {
      const claim = await this.generations.claim(scope);
      if (claim.kind !== 'ACQUIRED') {
        if (claim.kind === 'BUSY' && waitAttempt < 2) {
          await new Promise((resolve) =>
            setTimeout(resolve, [150, 350][waitAttempt]),
          );
          return this.resolveOrGenerate(
            args,
            trace,
            undefined,
            waitAttempt + 1,
          );
        }
        trace.date = projection.date;
        const retryAfter =
          claim.kind === 'BUSY'
            ? new Date(
                Math.min(claim.retryAt.getTime(), Date.now() + 15_000),
              ).toISOString()
            : claim.retryAt.toISOString();
        return responseEnvelope({
          accessState: 'ENABLED',
          refreshState: claim.kind === 'BUSY' ? 'GENERATING' : 'ERROR',
          suggestion: this.localizeStoredForResponse(latest, projection),
          retryAfter,
        });
      }
      try {
        return await this.resolveOrGenerate(args, trace, claim.lease);
      } catch (error) {
        if (!(error instanceof TodayGenerationLeaseLost)) throw error;
        trace.date = projection.date;
        return responseEnvelope({
          accessState: 'ENABLED',
          refreshState: 'GENERATING',
          suggestion: this.localizeStoredForResponse(latest, projection),
          retryAfter: new Date(Date.now() + 10_000).toISOString(),
        });
      } finally {
        await this.generations.release(claim.lease);
      }
    }

    await this.generations.bind(lease, scope);
    trace.date = projection.date;

    // Fetch weather context strictly on cache miss after acquiring generation
    // lease so cache hits spend zero WeatherKit quota while T1/T2/T3 all pick
    // up the user's latest persisted location automatically.
    const weather = await this.resolveWeatherForGeneration({
      userId: args.userId,
      locale: args.locale,
      timezone: projection.timezone,
      requestLocation: args.location,
    });
    const generationProjection: TodaySuggestionConstraintProjection =
      weather.impact.status === 'available' || weather.attribution
        ? {
            ...projection,
            weatherImpact: weather.impact,
            weatherAttribution: weather.attribution,
            lightContext: {
              ...projection.lightContext,
              weather: weather.impact,
            },
            triggerReason,
          }
        : {
            ...projection,
            triggerReason,
          };

    let attempt: TodaySuggestionAttempt | undefined;
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort('timeout'),
      resolveTodaySuggestionTimeoutMs(),
    );
    let run: Awaited<ReturnType<TodaySuggestionAgentService['run']>>;
    try {
      run = await this.agent.run({
        projection: generationProjection,
        triggerReason,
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
      lease.failure = undefined;
    } catch (error) {
      const reasonCode = this.reasonFromError(error, controller.signal.aborted);
      if (reasonCode === 'AI_NOT_CONFIGURED') {
        return responseEnvelope({
          accessState: 'AI_NOT_CONFIGURED',
          refreshState: 'IDLE',
          suggestion: null,
        });
      }
      if (
        !['AI_NOT_CONFIGURED', 'AI_DISABLED', 'ACCESS_DENIED'].includes(
          reasonCode,
        )
      ) {
        lease.failure = reasonCode;
      }
      this.logger.warn(
        `[AI][today-suggestion-v3] generation failed (SWR preserved, zero fallback DB write) userId=${args.userId} date=${projection.date} reason=${reasonCode}`,
      );
      return responseEnvelope({
        accessState: 'ENABLED',
        refreshState: 'ERROR',
        suggestion: this.localizeStoredForResponse(latest, projection),
        retryAfter: new Date(Date.now() + 60_000).toISOString(),
      });
    } finally {
      clearTimeout(timeout);
    }

    const generatedAt = new Date();
    const generationToken = deterministicGenerationToken([
      args.userId,
      args.locale,
      projection.date,
      projection.whitelistTriggerHash,
      triggerReason,
      run.runId,
    ]);
    const openedState = await this.readOpenedState(args.userId);
    const draft = {
      ...run.draft,
      preferredIntent: 'ASK_COACH' as const,
      secondaryIntents: [],
      generatedWorkout: undefined,
    };
    const payload = this.delivery.buildPayloadV3({
      projection: generationProjection,
      draft,
      generationToken,
      triggerReason,
      generatedAt,
      hasUnreadUpdate: !isSuggestionOpened(openedState, {
        generationToken,
        date: generationProjection.date,
        signatureHash: generationProjection.whitelistTriggerHash,
      }),
    });
    const storedStructured = {
      version: TODAY_SUGGESTION_CONTRACT_VERSION,
      ...payload,
    };

    const write = {
      where: {
        ai_today_suggestion_user_locale_date_unique: {
          userId: args.userId,
          locale: args.locale,
          date: generationProjection.date,
        },
      },
      create: {
        userId: args.userId,
        locale: args.locale,
        date: generationProjection.date,
        signatureHash: generationProjection.whitelistTriggerHash,
        constraintHash: generationProjection.constraintHash,
        continuityHash: generationProjection.continuityHash,
        keyContext: buildKeyContext(generationProjection, triggerReason),
        summary: payload.summary,
        tags: jsonValue(draft.tags),
        resultVersion: TODAY_SUGGESTION_CONTRACT_VERSION,
        structuredResult: jsonValue(storedStructured),
        generationToken,
        triggerReason,
        validUntil: new Date(
          payload.validUntil ?? generationProjection.validUntil,
        ),
        runId: run.runId,
        provider: run.provider,
        model: run.model,
        generatedAt,
      },
      update: {
        signatureHash: generationProjection.whitelistTriggerHash,
        constraintHash: generationProjection.constraintHash,
        continuityHash: generationProjection.continuityHash,
        keyContext: buildKeyContext(generationProjection, triggerReason),
        summary: payload.summary,
        tags: jsonValue(draft.tags),
        resultVersion: TODAY_SUGGESTION_CONTRACT_VERSION,
        structuredResult: jsonValue(storedStructured),
        generationToken,
        triggerReason,
        validUntil: new Date(
          payload.validUntil ?? generationProjection.validUntil,
        ),
        runId: run.runId,
        provider: run.provider,
        model: run.model,
        generatedAt,
      },
    };

    const persisted = await this.generations.publish(lease, async (tx) => {
      await acquireHashtextAdvisoryXactLock(
        tx,
        `today-advice:${args.userId}:${projection.date}`,
      );
      const saved = await tx.aiTodaySuggestion.upsert({
        ...write,
        select: snapshotSelect,
      });
      // Keep at most one active locale row per (userId, date) so switching
      // locales never leaves stale dual-language rows for background refreshes.
      // Probe first to avoid unnecessary DELETE statements on single-locale days.
      if (
        typeof tx.aiTodaySuggestion?.deleteMany === 'function' &&
        typeof tx.aiTodaySuggestion?.findFirst === 'function'
      ) {
        const staleOtherLocale = await tx.aiTodaySuggestion.findFirst({
          where: {
            userId: args.userId,
            date: generationProjection.date,
            locale: { not: args.locale },
          },
          select: { id: true },
        });
        if (staleOtherLocale) {
          await tx.aiTodaySuggestion.deleteMany({
            where: {
              userId: args.userId,
              date: generationProjection.date,
              locale: { not: args.locale },
            },
          });
        }
      }
      return saved;
    });

    await this.engagement.rollover({
      userId: args.userId,
      generationToken: persisted.generationToken,
      continuityHash: projection.continuityHash,
      suggestionDate: projection.date,
    });

    const finalPayload =
      parseStoredGeneratedPayload(persisted, args.locale, openedState) ??
      payload;

    return responseEnvelope({
      accessState: 'ENABLED',
      refreshState: 'IDLE',
      suggestion: this.delivery.localizePayload(finalPayload, projection),
    });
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
