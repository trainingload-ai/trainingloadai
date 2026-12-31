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
import { MemoryIsolationError } from '@/athlete-memory/domain/memory-time';
import { CompetitionEventService } from '@/api/competition/competition-event.service';
import { UserQueryService } from '@/api/user/user-query.service';
import {
  ONBOARDING_COMPLETION,
  type OnboardingCompletion,
} from './onboarding-completion.port';
import {
  buildOnboardingMemoryDocument,
  buildOnboardingRaceIdempotencyKey,
  hasSeedableOnboardingGoalContext,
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

  constructor(
    @Inject(ONBOARDING_COMPLETION)
    private readonly onboardingCompletion: OnboardingCompletion,
    private readonly users: UserQueryService,
    @Optional()
    private readonly memoryDocuments?: AthleteMemoryDocumentService,
    @Optional()
    private readonly competitionEvents?: CompetitionEventService,
  ) {}

  async complete(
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
      } catch (error) {
        if (error instanceof ConflictException) {
          this.logger.warn(
            `[onboarding] Competition event idempotency conflict ignored userId=${userId}`,
          );
        } else {
          throw error;
        }
      }
    }

    if (
      goalContext &&
      this.memoryDocuments &&
      hasSeedableOnboardingGoalContext(goalContext, {
        createdCompetitionEvent: Boolean(createdCompetitionEventId),
      })
    ) {
      try {
        const enabled = await this.memoryDocuments.isEnabled(userId);
        if (enabled) {
          const currentDoc = await this.memoryDocuments.read(userId);
          const asOfLocalDate = resolveLocalDate();
          const { afterMarkdown, seededLines } = buildOnboardingMemoryDocument({
            beforeMarkdown: currentDoc.markdown,
            goalContext,
            asOfLocalDate,
            createdCompetitionEvent: Boolean(createdCompetitionEventId),
          });
          if (seededLines.length > 0) {
            const directResult = await this.memoryDocuments.applyDirectUpdate({
              userId,
              operation: 'UPDATE',
              summary: 'Seeded athlete memory from onboarding',
              afterMarkdown,
              asOfLocalDate,
            });
            memorySeeded = {
              applied: directResult.applied,
              addedLineCount: directResult.addedLines.length,
              documentVersion: directResult.document.version,
            };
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

    // Complete onboarding (and grant NEW_USER_GIFT trial in Managed) LAST so
    // isNewUser=false guarantees all onboarding writes & entitlements finished.
    const deploymentResult = await this.onboardingCompletion.complete(userId);

    return {
      isNewUser: false,
      ...deploymentResult,
      ...(memorySeeded ? { memorySeeded } : {}),
      ...(createdCompetitionEventId ? { createdCompetitionEventId } : {}),
    };
  }
}
