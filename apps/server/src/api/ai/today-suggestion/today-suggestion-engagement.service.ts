import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  TodaySuggestionFeedback,
  TodaySuggestionInteractionInput,
  TodaySuggestionOpenResponse,
} from '@shared/ai-today-suggestion-contract';
import { PrismaService } from '@/prisma/prisma.service';
import { NotificationDomainService } from '@/notification/notification-domain.service';
import { isTodaySuggestionFeedback } from '@shared/ai-today-suggestion-contract';
import { todaySuggestionValidUntil } from './today-suggestion-time';
import { acquireHashtextAdvisoryXactLock } from '@/prisma/hashtext-advisory-lock';

type InteractionArgs = {
  userId: string;
  generationToken: string;
  input: TodaySuggestionInteractionInput;
};

function offeredIntentTypes(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return new Set<string>();
  }
  const row = value as Record<string, unknown>;
  const primary =
    row.primaryIntent && typeof row.primaryIntent === 'object'
      ? String((row.primaryIntent as Record<string, unknown>).type ?? '')
      : '';
  const secondary = Array.isArray(row.secondaryIntents)
    ? row.secondaryIntents.map((intent) =>
        intent && typeof intent === 'object'
          ? String((intent as Record<string, unknown>).type ?? '')
          : '',
      )
    : [];
  return new Set([primary, ...secondary].filter(Boolean));
}

export type TodaySuggestionOpenedState = {
  openedGenerationToken: string | null;
  openedDate: string | null;
  openedSignatureHash: string | null;
  openedAt: Date | null;
};

@Injectable()
export class TodaySuggestionEngagementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationDomainService,
  ) {}

  async readOpenedState(userId: string): Promise<TodaySuggestionOpenedState> {
    if (
      typeof this.prisma.todaySuggestionEngagementState?.findUnique !==
      'function'
    ) {
      return {
        openedGenerationToken: null,
        openedDate: null,
        openedSignatureHash: null,
        openedAt: null,
      };
    }
    const row = await this.prisma.todaySuggestionEngagementState.findUnique({
      where: { userId },
      select: { openedGenerationToken: true, openedAt: true },
    });
    const openedGenerationToken = row?.openedGenerationToken ?? null;
    if (!openedGenerationToken) {
      return {
        openedGenerationToken: null,
        openedDate: null,
        openedSignatureHash: null,
        openedAt: row?.openedAt ?? null,
      };
    }
    const openedRow =
      typeof this.prisma.aiTodaySuggestion?.findFirst === 'function'
        ? await this.prisma.aiTodaySuggestion.findFirst({
            where: {
              userId,
              generationToken: openedGenerationToken,
            },
            select: {
              date: true,
              signatureHash: true,
            },
          })
        : null;
    return {
      openedGenerationToken,
      openedDate: openedRow?.date ?? null,
      openedSignatureHash: openedRow?.signatureHash ?? null,
      openedAt: row?.openedAt ?? null,
    };
  }

  async readOpenedGenerationToken(userId: string): Promise<string | null> {
    const state = await this.readOpenedState(userId);
    return state.openedGenerationToken;
  }

  /**
   * Idempotently record that the user opened/read a generated suggestion.
   * - Empty, unknown, or foreign tokens are safe no-ops (never throw).
   * - Runs ownership verification and monotonic comparison inside the advisory
   *   transaction lock to eliminate TOCTOU races.
   * - Repeating the same token preserves the original `openedAt`.
   * - An out-of-order open for an older token never overwrites an already-opened
   *   newer suggestion token (including after same-day in-place overwrite).
   * - Opening a cross-locale sibling with the same `(date, signatureHash)`
   *   updates safely without getting stuck.
   */
  async markOpened(args: {
    userId: string;
    generationToken?: string | null;
  }): Promise<TodaySuggestionOpenResponse> {
    const token =
      typeof args.generationToken === 'string'
        ? args.generationToken.trim()
        : '';

    const readCurrent = async () => {
      if (
        typeof this.prisma.todaySuggestionEngagementState?.findUnique !==
        'function'
      ) {
        return null;
      }
      return this.prisma.todaySuggestionEngagementState.findUnique({
        where: { userId: args.userId },
        select: {
          generationToken: true,
          openedGenerationToken: true,
          openedAt: true,
        },
      });
    };

    if (!token) {
      const current = await readCurrent();
      return {
        ok: true,
        openedGenerationToken: current?.openedGenerationToken ?? null,
        openedAt: current?.openedAt?.toISOString() ?? null,
      };
    }

    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      await acquireHashtextAdvisoryXactLock(
        tx,
        `today-advice-feedback:${args.userId}`,
      );
      const current = await tx.todaySuggestionEngagementState.findUnique({
        where: { userId: args.userId },
        select: {
          generationToken: true,
          openedGenerationToken: true,
          openedAt: true,
        },
      });

      const ownedSuggestion =
        typeof tx.aiTodaySuggestion?.findFirst === 'function'
          ? await tx.aiTodaySuggestion.findFirst({
              where: {
                userId: args.userId,
                generationToken: token,
              },
              select: {
                generationToken: true,
                date: true,
                generatedAt: true,
                signatureHash: true,
              },
            })
          : null;

      if (!ownedSuggestion) {
        return current ?? { openedGenerationToken: null, openedAt: null };
      }

      if (current?.openedGenerationToken === token) {
        return current;
      }

      // Guard against an older token overwriting a newer suggestion that was
      // already opened (race condition across tabs/devices or same-day overwrite).
      let preserveOpenedAt: Date | null = null;
      if (
        current?.openedGenerationToken &&
        current.openedGenerationToken !== token
      ) {
        const openedRow =
          typeof tx.aiTodaySuggestion?.findFirst === 'function'
            ? await tx.aiTodaySuggestion.findFirst({
                where: {
                  userId: args.userId,
                  generationToken: current.openedGenerationToken,
                },
                select: {
                  date: true,
                  generatedAt: true,
                  signatureHash: true,
                },
              })
            : null;
        if (openedRow) {
          const sameOriginCrossLocale =
            Boolean(openedRow.signatureHash) &&
            openedRow.date === ownedSuggestion.date &&
            openedRow.signatureHash === ownedSuggestion.signatureHash;
          if (sameOriginCrossLocale) {
            preserveOpenedAt = current.openedAt ?? now;
          } else if (
            openedRow.date > ownedSuggestion.date ||
            (openedRow.date === ownedSuggestion.date &&
              openedRow.generatedAt.getTime() >
                ownedSuggestion.generatedAt.getTime())
          ) {
            return current;
          }
        } else if (
          current.openedAt &&
          current.openedAt.getTime() > ownedSuggestion.generatedAt.getTime()
        ) {
          // The previously opened row was overwritten in-place on the same day
          // (or pruned); reject any older token generated before `openedAt`.
          return current;
        }
      }

      const nextOpenedAt = preserveOpenedAt ?? now;
      return tx.todaySuggestionEngagementState.upsert({
        where: { userId: args.userId },
        create: {
          userId: args.userId,
          generationToken: ownedSuggestion.generationToken,
          suggestionDate: ownedSuggestion.date,
          openedGenerationToken: token,
          openedAt: nextOpenedAt,
        },
        update: {
          openedGenerationToken: token,
          openedAt: nextOpenedAt,
        },
        select: {
          openedGenerationToken: true,
          openedAt: true,
        },
      });
    });

    return {
      ok: true,
      openedGenerationToken: updated.openedGenerationToken ?? null,
      openedAt: updated.openedAt?.toISOString() ?? null,
    };
  }

  async feedbackForDate(userId: string, date: string) {
    const state = await this.prisma.todaySuggestionEngagementState.findUnique({
      where: { userId },
    });
    const feedback = state?.resolution?.startsWith('FEEDBACK:')
      ? state.resolution.slice('FEEDBACK:'.length)
      : null;
    if (
      state?.suggestionDate !== date ||
      !state.resolvedAt ||
      !isTodaySuggestionFeedback(feedback) ||
      (feedback === 'DATA_PENDING' &&
        state.quietUntil &&
        state.quietUntil.getTime() <= Date.now())
    )
      return null;
    return {
      feedback,
      recordedAt: state.resolvedAt.toISOString(),
      quietUntil: state.quietUntil?.toISOString() ?? null,
    };
  }

  async rollover(args: {
    userId: string;
    generationToken: string;
    continuityHash: string;
    suggestionDate: string;
  }) {
    if (
      typeof this.prisma.todaySuggestionEngagementState?.findUnique ===
      'function'
    ) {
      const existing =
        await this.prisma.todaySuggestionEngagementState.findUnique({
          where: { userId: args.userId },
        });
      if (existing?.generationToken === args.generationToken) {
        return existing;
      }
    }
    return this.prisma.$transaction(async (tx) => {
      await acquireHashtextAdvisoryXactLock(
        tx,
        `today-advice-feedback:${args.userId}`,
      );
      const current = await tx.todaySuggestionEngagementState.findUnique({
        where: { userId: args.userId },
      });
      if (current?.generationToken === args.generationToken) return current;
      // Allow a 1-day backward date shift when a user travels west across timezones
      // (e.g. UTC+8 -> UTC-8), while still rejecting truly stale older-date rollovers.
      if (
        current &&
        current.suggestionDate &&
        current.suggestionDate > args.suggestionDate
      ) {
        const currentMs = Date.parse(`${current.suggestionDate}T00:00:00.000Z`);
        const nextMs = Date.parse(`${args.suggestionDate}T00:00:00.000Z`);
        const backwardDays =
          Number.isFinite(currentMs) && Number.isFinite(nextMs)
            ? (currentMs - nextMs) / 86_400_000
            : Number.POSITIVE_INFINITY;
        if (backwardDays > 1) return current;
      }
      const continuesUnresolved = Boolean(
        current?.firstPresentedAt &&
        !current.resolvedAt &&
        current.continuityHash === args.continuityHash,
      );
      const preserveFeedback =
        current?.suggestionDate === args.suggestionDate &&
        current?.resolution?.startsWith('FEEDBACK:');
      if (current?.reminderId) {
        const now = new Date();
        await this.notifications.cancelFutureTrainingReminderById(
          {
            notificationId: current.reminderId,
            userId: args.userId,
            now,
          },
          tx,
        );
      }
      return tx.todaySuggestionEngagementState.upsert({
        where: { userId: args.userId },
        create: {
          userId: args.userId,
          generationToken: args.generationToken,
          continuityHash: args.continuityHash,
          suggestionDate: args.suggestionDate,
        },
        update: {
          generationToken: args.generationToken,
          continuityHash: args.continuityHash,
          suggestionDate: args.suggestionDate,
          firstPresentedAt: null,
          lastPresentedAt: null,
          resolvedAt: preserveFeedback ? current.resolvedAt : null,
          resolution: preserveFeedback ? current.resolution : null,
          selectedIntent: null,
          quietUntil:
            preserveFeedback || continuesUnresolved
              ? current?.quietUntil
              : null,
          unresolvedStreak: continuesUnresolved
            ? Math.min(2, (current?.unresolvedStreak ?? 0) + 1)
            : 0,
          workoutId: continuesUnresolved ? current?.workoutId : null,
          workoutActionId: continuesUnresolved
            ? current?.workoutActionId
            : null,
          reminderId: null,
        },
      });
    });
  }

  async recordInteraction(args: InteractionArgs) {
    try {
      return await this.recordCurrentInteraction(args);
    } catch (error) {
      // A newer generation may replace the engagement after the read.
      if (
        error &&
        typeof error === 'object' &&
        'code' in error &&
        error.code === 'P2025'
      ) {
        throw new NotFoundException({
          message: 'TODAY_SUGGESTION_NOT_FOUND',
          code: 'TODAY_SUGGESTION_SUPERSEDED',
          reason: 'SUPERSEDED',
        });
      }
      throw error;
    }
  }

  private async recordCurrentInteraction(args: InteractionArgs) {
    const now = new Date();
    const suggestion = await this.prisma.aiTodaySuggestion.findFirst({
      where: {
        userId: args.userId,
        generationToken: args.generationToken,
        validUntil: { gt: now },
      },
      select: {
        date: true,
        continuityHash: true,
        validUntil: true,
        structuredResult: true,
        keyContext: true,
      },
    });
    if (!suggestion) {
      const [expired, current] = await Promise.all([
        this.prisma.aiTodaySuggestion.findFirst({
          where: {
            userId: args.userId,
            generationToken: args.generationToken,
          },
          select: { validUntil: true },
        }),
        this.prisma.todaySuggestionEngagementState.findUnique({
          where: { userId: args.userId },
          select: { generationToken: true },
        }),
      ]);
      const superseded =
        Boolean(current?.generationToken) &&
        current?.generationToken !== args.generationToken;
      const reason = superseded
        ? 'SUPERSEDED'
        : expired
          ? 'EXPIRED'
          : 'NOT_FOUND';
      const code =
        reason === 'SUPERSEDED'
          ? 'TODAY_SUGGESTION_SUPERSEDED'
          : reason === 'EXPIRED'
            ? 'TODAY_SUGGESTION_EXPIRED'
            : 'TODAY_SUGGESTION_NOT_FOUND';
      throw new NotFoundException({
        message: 'TODAY_SUGGESTION_NOT_FOUND',
        code,
        reason,
      });
    }
    if (args.input.kind === 'PRESENTED') {
      const state = await this.prisma.$transaction(async (tx) => {
        await acquireHashtextAdvisoryXactLock(
          tx,
          `today-advice-feedback:${args.userId}`,
        );
        const current = await tx.todaySuggestionEngagementState.findUnique({
          where: { userId: args.userId },
          select: { firstPresentedAt: true },
        });
        return tx.todaySuggestionEngagementState.update({
          where: { userId: args.userId, generationToken: args.generationToken },
          data: {
            firstPresentedAt: current?.firstPresentedAt ?? now,
            lastPresentedAt: now,
          },
        });
      });
      return this.publicState(state);
    }
    if (args.input.kind === 'INTENT_SELECTED') {
      if (
        !offeredIntentTypes(suggestion.structuredResult).has(
          args.input.intentType,
        )
      ) {
        throw new NotFoundException('TODAY_SUGGESTION_INTENT_NOT_OFFERED');
      }
      const intentType = args.input.intentType;
      const state = await this.prisma.$transaction(async (tx) => {
        await acquireHashtextAdvisoryXactLock(
          tx,
          `today-advice-feedback:${args.userId}`,
        );
        const current = await tx.todaySuggestionEngagementState.findUnique({
          where: { userId: args.userId },
        });
        const preserveFeedback = current?.resolution?.startsWith('FEEDBACK:');
        return tx.todaySuggestionEngagementState.update({
          where: { userId: args.userId, generationToken: args.generationToken },
          data: {
            selectedIntent: intentType,
            resolvedAt: preserveFeedback ? current.resolvedAt : now,
            resolution: preserveFeedback
              ? current.resolution
              : `INTENT:${intentType}`,
          },
        });
      });
      return this.publicState(state);
    }
    const feedback = args.input.feedback;
    const quietUntil = this.feedbackQuietUntil(
      feedback,
      todaySuggestionValidUntil(
        suggestion.date,
        this.storedTimezone(suggestion.keyContext),
      ),
      now,
    );
    const state = await this.prisma.$transaction(async (tx) => {
      await acquireHashtextAdvisoryXactLock(
        tx,
        `today-advice-feedback:${args.userId}`,
      );
      return tx.todaySuggestionEngagementState.update({
        where: { userId: args.userId, generationToken: args.generationToken },
        data: {
          resolvedAt: now,
          resolution: `FEEDBACK:${feedback}`,
          quietUntil,
        },
      });
    });
    return this.publicState(state);
  }

  private feedbackQuietUntil(
    feedback: TodaySuggestionFeedback,
    validUntil: Date | null,
    now: Date,
  ) {
    if (feedback === 'REST_TODAY' || feedback === 'LATER') {
      return validUntil ?? new Date(now.getTime() + 12 * 60 * 60_000);
    }
    if (feedback === 'DATA_PENDING') {
      return new Date(now.getTime() + 2 * 60 * 60_000);
    }
    return null;
  }

  private storedTimezone(value: unknown) {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      return null;
    const timezone = (value as Record<string, unknown>).timezone;
    return typeof timezone === 'string' ? timezone : null;
  }

  private publicState(state: {
    generationToken: string | null;
    firstPresentedAt: Date | null;
    lastPresentedAt: Date | null;
    resolvedAt: Date | null;
    resolution: string | null;
    selectedIntent: string | null;
    unresolvedStreak: number;
    quietUntil: Date | null;
  }) {
    return {
      generationToken: state.generationToken,
      firstPresentedAt: state.firstPresentedAt,
      lastPresentedAt: state.lastPresentedAt,
      resolvedAt: state.resolvedAt,
      resolution: state.resolution,
      selectedIntent: state.selectedIntent,
      unresolvedStreak: state.unresolvedStreak,
      quietUntil: state.quietUntil,
    };
  }
}
