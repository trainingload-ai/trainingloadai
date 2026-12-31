import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import {
  CompetitionEventSource,
  CompetitionGoalType,
  CompetitionImportance,
  SportType,
} from '@prisma/client';
import type {
  CompleteOnboardingRequest,
  CompleteOnboardingResponse,
  OnboardingMemorySeedResult,
} from '@shared/onboarding-contract';
import { AthleteMemoryDocumentService } from '@/athlete-memory/application/athlete-memory-document.service';
import {
  MemoryIsolationError,
  MemoryValidationError,
} from '@/athlete-memory/domain/memory-time';
import { CompetitionEventService } from '@/api/competition/competition-event.service';
import { UserQueryService } from '@/api/user/user-query.service';
import { PrismaService } from '@/prisma/prisma.service';
import {
  ONBOARDING_COMPLETION,
  type OnboardingCompletion,
} from './onboarding-completion.port';
import {
  buildOnboardingMemoryDocument,
  buildOnboardingRaceIdempotencyKey,
  hasManagedOnboardingMemory,
  hasSeedableOnboardingGoalContext,
  sanitizeOnboardingNote,
} from './onboarding-memory-seeder';

function resolveLocalDate(timezone?: string | null): string {
  const now = new Date();
  if (timezone?.trim()) {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone.trim(),
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(now);
      const y = parts.find((part) => part.type === 'year')?.value;
      const m = parts.find((part) => part.type === 'month')?.value;
      const d = parts.find((part) => part.type === 'day')?.value;
      if (y && m && d) return `${y}-${m}-${d}`;
    } catch {
      // Fallback to UTC date below.
    }
  }
  return now.toISOString().slice(0, 10);
}

@Injectable()
export class OnboardingCompletionOrchestrator {
  private readonly logger = new Logger(OnboardingCompletionOrchestrator.name);
  private readonly userLocks = new Map<string, Promise<void>>();

  constructor(
    @Inject(ONBOARDING_COMPLETION)
    private readonly onboardingCompletion: OnboardingCompletion,
    private readonly users: UserQueryService,
    @Optional()
    private readonly memoryDocuments?: AthleteMemoryDocumentService,
    @Optional()
    private readonly competitionEvents?: CompetitionEventService,
    @Optional()
    private readonly prisma?: PrismaService,
  ) {}

  private async withUserLock<T>(
    userId: string,
    work: () => Promise<T>,
  ): Promise<T> {
    const previous = this.userLocks.get(userId) ?? Promise.resolve();
    let releaseLocal!: () => void;
    const current = new Promise<void>((resolve) => {
      releaseLocal = resolve;
    });
    const tail = previous.then(() => current);
    this.userLocks.set(userId, tail);

    await previous;
    let dbLockAcquired = false;
    try {
      if (typeof this.prisma?.$executeRaw === 'function') {
        try {
          await this.prisma.$executeRaw`SELECT pg_advisory_lock(hashtext('onboarding-complete'), hashtext(${userId}))`;
          dbLockAcquired = true;
        } catch {
          // Non-Postgres or mock Prisma client; fall back to in-process lock.
        }
      }
      return await work();
    } finally {
      if (dbLockAcquired && typeof this.prisma?.$executeRaw === 'function') {
        await this.prisma
          .$executeRaw`SELECT pg_advisory_unlock(hashtext('onboarding-complete'), hashtext(${userId}))`
          .catch(() => undefined);
      }
      releaseLocal();
      if (this.userLocks.get(userId) === tail) {
        this.userLocks.delete(userId);
      }
    }
  }

  async complete(
    userId: string,
    payload?: Partial<CompleteOnboardingRequest>,
  ): Promise<CompleteOnboardingResponse> {
    return this.withUserLock(userId, () =>
      this.completeSerialized(userId, payload),
    );
  }

  private async completeSerialized(
    userId: string,
    payload?: Partial<CompleteOnboardingRequest>,
  ): Promise<CompleteOnboardingResponse> {
    const user = await this.users.users().findUnique({
      where: { id: userId },
      select: { isNewUser: true },
    });

    // Existing (already onboarded) users must remain completely untouched.
    if (!user?.isNewUser) {
      const deploymentResult = await this.onboardingCompletion.complete(userId);
      return {
        isNewUser: false,
        ...deploymentResult,
      };
    }

    let createdCompetitionEventId: string | null = null;
    let hasCompetitionEvent = false;
    let memorySeeded: OnboardingMemorySeedResult | undefined;

    const goalContext = payload?.goalContext;

    if (goalContext?.targetRace && this.competitionEvents) {
      const race = goalContext.targetRace;
      const idempotencyKey = buildOnboardingRaceIdempotencyKey(userId, race);
      const goalType: CompetitionGoalType =
        race.goalType &&
        Object.values(CompetitionGoalType).includes(
          race.goalType as CompetitionGoalType,
        )
          ? (race.goalType as CompetitionGoalType)
          : race.targetTimeSeconds
            ? CompetitionGoalType.TARGET_TIME
            : CompetitionGoalType.FINISH;
      const sportType: SportType = Object.values(SportType).includes(
        race.sportType as SportType,
      )
        ? (race.sportType as SportType)
        : SportType.RUN;

      try {
        const created = await this.competitionEvents.create(userId, {
          input: {
            title: race.title.trim(),
            sportType,
            startDate: race.startDate,
            distanceMeters: race.distanceMeters ?? null,
            importance: CompetitionImportance.HIGH,
            goalType,
            targetTimeSeconds:
              goalType === CompetitionGoalType.TARGET_TIME
                ? (race.targetTimeSeconds ?? null)
                : null,
          },
          source: CompetitionEventSource.MANUAL,
          actorType: 'USER',
          idempotencyKey,
        });
        createdCompetitionEventId = created.id;
        hasCompetitionEvent = true;
      } catch (error) {
        if (error instanceof ConflictException) {
          hasCompetitionEvent = true;
          const existing = await this.competitionEvents
            .findByIdempotencyKey?.(userId, idempotencyKey)
            .catch(() => null);
          if (existing?.id) {
            createdCompetitionEventId = existing.id;
          }
          this.logger.warn(
            `[onboarding] Competition event idempotency conflict resolved userId=${userId} existingId=${createdCompetitionEventId ?? 'unknown'}`,
          );
        } else {
          throw error;
        }
      }
    }

    if (goalContext && this.memoryDocuments) {
      try {
        const enabled = await this.memoryDocuments.isEnabled(userId);
        if (enabled) {
          const currentDoc = await this.memoryDocuments.read(userId);
          const hasSeedable = hasSeedableOnboardingGoalContext(goalContext, {
            createdCompetitionEvent: hasCompetitionEvent,
          });
          const hasPriorManaged = hasManagedOnboardingMemory(
            currentDoc.markdown,
          );
          if (hasSeedable || hasPriorManaged) {
            const preferredTimezone = await this.users
              .getLatestTimezone?.(userId)
              .catch(() => null);
            const asOfLocalDate = resolveLocalDate(preferredTimezone);

            const applyWithContext = async (
              ctx: NonNullable<typeof goalContext>,
            ) => {
              const { afterMarkdown } = buildOnboardingMemoryDocument({
                beforeMarkdown: currentDoc.markdown,
                goalContext: ctx,
                asOfLocalDate,
                createdCompetitionEvent: hasCompetitionEvent,
              });
              if (afterMarkdown.trim() === currentDoc.markdown.trim()) {
                return { applied: false, addedLineCount: 0 };
              }
              const directResult = await this.memoryDocuments!.applyDirectUpdate(
                {
                  userId,
                  operation: 'UPDATE',
                  summary: 'Seeded athlete memory from onboarding',
                  afterMarkdown,
                  asOfLocalDate,
                },
              );
              return {
                applied: directResult.applied,
                addedLineCount: directResult.addedLines.length,
                documentVersion: directResult.document.version,
              };
            };

            try {
              memorySeeded = await applyWithContext(goalContext);
            } catch (error) {
              if (
                error instanceof MemoryValidationError &&
                sanitizeOnboardingNote(goalContext.freeTextNote)
              ) {
                this.logger.warn(
                  `[onboarding] Degrading athlete memory seed without freeTextNote after validation error userId=${userId}: ${error.message}`,
                );
                memorySeeded = await applyWithContext({
                  ...goalContext,
                  freeTextNote: undefined,
                });
              } else {
                throw error;
              }
            }
          } else {
            memorySeeded = { applied: false, addedLineCount: 0 };
          }
        } else {
          memorySeeded = { applied: false, addedLineCount: 0 };
        }
      } catch (error) {
        if (error instanceof MemoryIsolationError) {
          memorySeeded = { applied: false, addedLineCount: 0 };
        } else {
          this.logger.warn(
            `[onboarding] Failed to seed athlete memory userId=${userId}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
          memorySeeded = { applied: false, addedLineCount: 0 };
        }
      }
    }

    // Complete onboarding LAST so isNewUser=false guarantees all onboarding writes finished.
    const deploymentResult = await this.onboardingCompletion.complete(userId);

    return {
      isNewUser: false,
      ...deploymentResult,
      ...(memorySeeded ? { memorySeeded } : {}),
      ...(createdCompetitionEventId ? { createdCompetitionEventId } : {}),
    };
  }
}
