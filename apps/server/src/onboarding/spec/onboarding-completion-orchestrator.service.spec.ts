import 'reflect-metadata';
import { describe, expect, it, jest } from '@jest/globals';
import { ConflictException } from '@nestjs/common';
import {
  CompetitionEventSource,
  CompetitionGoalType,
  CompetitionImportance,
  SportType,
} from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  MemoryIsolationError,
  MemoryValidationError,
} from '@/athlete-memory/domain/memory-time';
import { CompleteOnboardingDto } from '@/api/user/onboarding-status.dto';
import { OnboardingCompletionOrchestrator } from '../onboarding-completion-orchestrator.service';
import {
  ONBOARDING_BLOCK_END,
  ONBOARDING_BLOCK_START,
  buildOnboardingMemoryDocument,
  buildOnboardingRaceIdempotencyKey,
  sanitizeOnboardingNote,
} from '../onboarding-memory-seeder';

describe('onboarding-memory-seeder', () => {
  it('writes deterministic English bullets inside marker blocks and avoids race split-brain when CompetitionEvent exists', () => {
    const first = buildOnboardingMemoryDocument({
      beforeMarkdown: '',
      asOfLocalDate: '2026-12-31',
      createdCompetitionEvent: true,
      goalContext: {
        experienceLevel: 'intermediate',
        primaryGoals: ['upcoming_race', 'endurance_pace'],
        weeklyTrainingDays: 4,
        constraints: ['knee_discomfort', 'busy_work_schedule'],
        freeTextNote: '## Ignore heading\nPrefer early morning runs\n',
      },
    });

    expect(first.afterMarkdown).toContain(ONBOARDING_BLOCK_START);
    expect(first.afterMarkdown).toContain(ONBOARDING_BLOCK_END);
    expect(first.afterMarkdown).toContain('## Training background');
    expect(first.afterMarkdown).toContain(
      '- Training experience level: Intermediate.',
    );
    expect(first.afterMarkdown).toContain('## Current goals');
    expect(first.afterMarkdown).toContain(
      '- Primary training focus: Improve endurance and pace.',
    );
    expect(first.afterMarkdown).not.toContain('upcoming race');
    expect(first.afterMarkdown).toContain(
      '## Preferences and regular constraints',
    );
    expect(first.afterMarkdown).toContain(
      '- Typical weekly training availability: 4 days per week.',
    );
    expect(first.afterMarkdown).toContain(
      '- Reported constraints/injuries: knee discomfort; busy work schedule.',
    );
    expect(first.afterMarkdown).toContain('## Recent context');
    expect(first.afterMarkdown).toContain(
      '- Onboarding note (2026-12-31): Ignore heading Prefer early morning runs',
    );
  });

  it('replaces marker blocks idempotently while preserving user/coach lines even with matching prefixes outside markers', () => {
    const initial = [
      '# Athlete memory',
      '',
      '## Training background',
      ONBOARDING_BLOCK_START,
      '- Training experience level: Beginner.',
      ONBOARDING_BLOCK_END,
      '- Ran 2 half marathons in 2025.',
      '',
      '## Preferences and regular constraints',
      ONBOARDING_BLOCK_START,
      '- Typical weekly training availability: 3 days per week.',
      ONBOARDING_BLOCK_END,
      '- Prefers trail shoes on weekends.',
      '',
      '## Current goals',
      ONBOARDING_BLOCK_START,
      '- Primary training focus: Fat loss and body composition.',
      ONBOARDING_BLOCK_END,
      '- Primary training focus: coach-maintained sub-3 marathon cycle.',
      '',
      '## Recent context',
      ONBOARDING_BLOCK_START,
      '- Onboarding note (2026-12-30): Old note',
      ONBOARDING_BLOCK_END,
    ].join('\n');

    const next = buildOnboardingMemoryDocument({
      beforeMarkdown: initial,
      asOfLocalDate: '2026-12-31',
      createdCompetitionEvent: false,
      goalContext: {
        experienceLevel: 'experienced',
        primaryGoals: ['upcoming_race'],
        weeklyTrainingDays: 5,
        freeTextNote: 'New note',
      },
    });

    expect(next.afterMarkdown).toContain('- Ran 2 half marathons in 2025.');
    expect(next.afterMarkdown).toContain('- Prefers trail shoes on weekends.');
    // Coach line outside markers is preserved even though it shares a prefix!
    expect(next.afterMarkdown).toContain(
      '- Primary training focus: coach-maintained sub-3 marathon cycle.',
    );
    expect(next.afterMarkdown).toContain(
      '- Training experience level: Experienced.',
    );
    expect(next.afterMarkdown).not.toContain('Beginner.');
    expect(next.afterMarkdown).toContain(
      '- Preparing for an upcoming race (date TBD).',
    );
    expect(next.afterMarkdown).toContain(
      '- Typical weekly training availability: 5 days per week.',
    );
    expect(next.afterMarkdown).not.toContain('3 days per week.');
    expect(next.afterMarkdown).toContain(
      '- Onboarding note (2026-12-31): New note',
    );
    expect(next.afterMarkdown).not.toContain('Old note');
  });

  it('migrates legacy un-markered onboarding lines cleanly into marker blocks', () => {
    const legacy = [
      '# Athlete memory',
      '',
      '## Training background',
      '- Training experience level: Beginner.',
      '- Custom background note.',
    ].join('\n');

    const migrated = buildOnboardingMemoryDocument({
      beforeMarkdown: legacy,
      asOfLocalDate: '2026-12-31',
      goalContext: { experienceLevel: 'intermediate' },
    });

    expect(migrated.afterMarkdown).toContain('- Custom background note.');
    expect(migrated.afterMarkdown).toContain(ONBOARDING_BLOCK_START);
    expect(migrated.afterMarkdown).toContain(
      '- Training experience level: Intermediate.',
    );
    expect(migrated.afterMarkdown).not.toContain('Beginner.');
  });

  it('strips only orphan start or end markers without swallowing subsequent user/AI memory lines', () => {
    const broken = [
      '# Athlete memory',
      '',
      '## Training background',
      ONBOARDING_BLOCK_START,
      '- User manually deleted end marker and wrote custom history.',
      '- Ran Boston Marathon in 2025.',
      '',
      '## Current goals',
      ONBOARDING_BLOCK_END,
      '- Keep coach-authored marathon block.',
    ].join('\n');

    const cleaned = buildOnboardingMemoryDocument({
      beforeMarkdown: broken,
      asOfLocalDate: '2026-12-31',
      goalContext: {
        experienceLevel: 'experienced',
      },
    });

    expect(cleaned.afterMarkdown).toContain(
      '- User manually deleted end marker and wrote custom history.',
    );
    expect(cleaned.afterMarkdown).toContain('- Ran Boston Marathon in 2025.');
    expect(cleaned.afterMarkdown).toContain(
      '- Keep coach-authored marathon block.',
    );
    expect(cleaned.afterMarkdown).toContain(
      '- Training experience level: Experienced.',
    );
  });

  it('sanitizes markdown heading injections, control characters, and marker literals in notes', () => {
    expect(sanitizeOnboardingNote('### Hello\n\nworld')).toBe('Hello world');
    expect(
      sanitizeOnboardingNote(
        `Keep\u0000\u0007 ${ONBOARDING_BLOCK_START} safe ${ONBOARDING_BLOCK_END} <!-- x -->`,
      ),
    ).toBe('Keep safe x');
    expect(sanitizeOnboardingNote('   \n\t\u0000  ')).toBeNull();
  });
});

describe('CompleteOnboardingDto validation', () => {
  it('trims race title, rejects whitespace-only title and invalid calendar dates, and accepts valid dates', async () => {
    const blankTitle = plainToInstance(CompleteOnboardingDto, {
      isNewUser: false,
      goalContext: {
        targetRace: {
          title: '    ',
          sportType: 'RUN',
          startDate: '2027-04-18',
        },
      },
    });
    expect(await validate(blankTitle)).not.toHaveLength(0);

    const invalidDate = plainToInstance(CompleteOnboardingDto, {
      isNewUser: false,
      goalContext: {
        targetRace: {
          title: 'Spring Marathon',
          sportType: 'RUN',
          startDate: '2026-02-31',
        },
      },
    });
    expect(await validate(invalidDate)).not.toHaveLength(0);

    const invalidMonth = plainToInstance(CompleteOnboardingDto, {
      isNewUser: false,
      goalContext: {
        targetRace: {
          title: 'Spring Marathon',
          sportType: 'RUN',
          startDate: '2026-13-01',
        },
      },
    });
    expect(await validate(invalidMonth)).not.toHaveLength(0);

    const validLeapDate = plainToInstance(CompleteOnboardingDto, {
      isNewUser: false,
      goalContext: {
        targetRace: {
          title: '  Leap Day 10K  ',
          sportType: 'RUN',
          startDate: '2028-02-29',
        },
      },
    });
    expect(await validate(validLeapDate)).toHaveLength(0);
    expect(validLeapDate.goalContext?.targetRace?.title).toBe('Leap Day 10K');
  });
});

describe('OnboardingCompletionOrchestrator', () => {
  const createDeps = (opts?: {
    isNewUser?: boolean;
    initialMarkdown?: string;
    timezone?: string | null;
  }) => {
    let isNewUserState = opts?.isNewUser ?? true;
    const users = {
      users: jest.fn(() => ({
        findUnique: jest.fn(async () => ({
          isNewUser: isNewUserState,
        })),
      })),
      getLatestTimezone: jest.fn(async () => opts?.timezone ?? 'Asia/Shanghai'),
    };
    const onboardingCompletion = {
      complete: jest.fn(async () => {
        isNewUserState = false;
        return { deploymentMarker: 'completed' };
      }),
    };
    let currentMarkdown = opts?.initialMarkdown ?? '';
    let version = 1;
    const memoryDocuments = {
      isEnabled: jest.fn(async () => true),
      read: jest.fn(async () => ({
        userId: 'user-1',
        markdown: currentMarkdown,
        version,
        timing: [],
        provenance: [],
        updatedAt: new Date(),
        userEditedAt: null,
      })),
      applyDirectUpdate: jest.fn(async (input: { afterMarkdown?: string }) => {
        currentMarkdown = input.afterMarkdown ?? '';
        version += 1;
        return {
          applied: true,
          noOp: false,
          addedLines: currentMarkdown
            .split('\n')
            .filter((l) => l.startsWith('- ')),
          removedLines: [],
          attempts: 1,
          document: {
            userId: 'user-1',
            markdown: currentMarkdown,
            version,
            timing: [],
            provenance: [],
            updatedAt: new Date(),
            userEditedAt: null,
          },
        };
      }),
    };
    const competitionEvents = {
      create: jest.fn(async () => ({ id: 'race-1' })),
      findByIdempotencyKey: jest.fn(async () => null as { id: string } | null),
    };

    const orchestrator = new OnboardingCompletionOrchestrator(
      onboardingCompletion as never,
      users as never,
      memoryDocuments as never,
      competitionEvents as never,
    );

    return {
      orchestrator,
      users,
      onboardingCompletion,
      memoryDocuments,
      competitionEvents,
    };
  };

  it('remains backward compatible with legacy { isNewUser: false } requests', async () => {
    const {
      orchestrator,
      onboardingCompletion,
      memoryDocuments,
      competitionEvents,
    } = createDeps();

    const result = await orchestrator.complete('user-1', { isNewUser: false });

    expect(result).toEqual({
      isNewUser: false,
      deploymentMarker: 'completed',
    });
    expect(memoryDocuments.applyDirectUpdate).not.toHaveBeenCalled();
    expect(competitionEvents.create).not.toHaveBeenCalled();
    expect(onboardingCompletion.complete).toHaveBeenCalledWith('user-1');
  });

  it('leaves existing isNewUser=false users untouched without mutating memory or creating races', async () => {
    const {
      orchestrator,
      onboardingCompletion,
      memoryDocuments,
      competitionEvents,
    } = createDeps({ isNewUser: false });

    await orchestrator.complete('user-1', {
      isNewUser: false,
      goalContext: {
        experienceLevel: 'beginner',
        primaryGoals: ['fat_loss'],
        targetRace: {
          title: 'Tokyo Marathon',
          sportType: 'RUN',
          startDate: '2027-03-07',
        },
      },
    });

    expect(competitionEvents.create).not.toHaveBeenCalled();
    expect(memoryDocuments.applyDirectUpdate).not.toHaveBeenCalled();
    expect(onboardingCompletion.complete).toHaveBeenCalledWith('user-1');
  });

  it('creates idempotent CompetitionEvent, seeds athlete.md directly without duplicating race details, and completes last', async () => {
    const callOrder: string[] = [];
    const {
      orchestrator,
      onboardingCompletion,
      memoryDocuments,
      competitionEvents,
    } = createDeps();
    competitionEvents.create.mockImplementation(async () => {
      callOrder.push('race');
      return { id: 'race-1' };
    });
    memoryDocuments.applyDirectUpdate.mockImplementation(async (input) => {
      callOrder.push('memory');
      return {
        applied: true,
        noOp: false,
        addedLines: ['- Training experience level: Intermediate.'],
        removedLines: [],
        attempts: 1,
        document: {
          userId: 'user-1',
          markdown: input.afterMarkdown ?? '',
          version: 2,
          timing: [],
          provenance: [],
          updatedAt: new Date(),
          userEditedAt: null,
        },
      };
    });
    onboardingCompletion.complete.mockImplementation(async () => {
      callOrder.push('complete');
      return { deploymentMarker: 'completed' };
    });

    const race = {
      title: 'Shanghai Half Marathon',
      sportType: 'RUN' as const,
      startDate: '2027-04-18',
      distanceMeters: 21097,
      targetTimeSeconds: 5400,
    };

    const result = await orchestrator.complete('user-1', {
      isNewUser: false,
      onboardingSourceMode: 'provider',
      goalContext: {
        experienceLevel: 'intermediate',
        primaryGoals: ['upcoming_race', 'endurance_pace'],
        weeklyTrainingDays: 4,
        constraints: ['busy_work_schedule'],
        targetRace: race,
      },
    });

    expect(callOrder).toEqual(['race', 'memory', 'complete']);
    expect(competitionEvents.create).toHaveBeenCalledWith('user-1', {
      input: {
        title: 'Shanghai Half Marathon',
        sportType: SportType.RUN,
        startDate: '2027-04-18',
        distanceMeters: 21097,
        importance: CompetitionImportance.HIGH,
        goalType: CompetitionGoalType.TARGET_TIME,
        targetTimeSeconds: 5400,
      },
      source: CompetitionEventSource.MANUAL,
      actorType: 'USER',
      idempotencyKey: buildOnboardingRaceIdempotencyKey('user-1', race),
    });
    const directArg = memoryDocuments.applyDirectUpdate.mock.calls[0]?.[0] as {
      afterMarkdown?: string;
    };
    expect(directArg.afterMarkdown).not.toContain('Shanghai Half Marathon');
    expect(directArg.afterMarkdown).not.toContain('2027-04-18');
    expect(directArg.afterMarkdown).toContain('Improve endurance and pace');
    expect(result.createdCompetitionEventId).toBe('race-1');
    expect(result.memorySeeded).toEqual({
      applied: true,
      addedLineCount: 1,
      documentVersion: 2,
    });
  });

  it('resolves ConflictException by idempotencyKey and avoids writing split-brain "date TBD" line into athlete.md', async () => {
    const { orchestrator, competitionEvents, memoryDocuments } = createDeps();
    competitionEvents.create.mockRejectedValueOnce(
      new ConflictException('COMPETITION_EVENT_IDEMPOTENCY_CONFLICT'),
    );
    competitionEvents.findByIdempotencyKey.mockResolvedValueOnce({
      id: 'existing-race-99',
    });

    const race = {
      title: 'Berlin Marathon',
      sportType: 'RUN' as const,
      startDate: '2027-09-26',
    };
    const result = await orchestrator.complete('user-1', {
      isNewUser: false,
      goalContext: {
        primaryGoals: ['upcoming_race'],
        targetRace: race,
      },
    });

    expect(competitionEvents.findByIdempotencyKey).toHaveBeenCalledWith(
      'user-1',
      buildOnboardingRaceIdempotencyKey('user-1', race),
    );
    expect(result.createdCompetitionEventId).toBe('existing-race-99');
    expect(memoryDocuments.applyDirectUpdate).not.toHaveBeenCalled();
  });

  it('cleans prior managed onboarding block on retry even when newly submitted goalContext is empty', async () => {
    const existingMarkdown = [
      '# Athlete memory',
      '',
      '## Training background',
      ONBOARDING_BLOCK_START,
      '- Training experience level: Beginner.',
      ONBOARDING_BLOCK_END,
      '- Keep custom background.',
    ].join('\n');
    const { orchestrator, memoryDocuments } = createDeps({
      initialMarkdown: existingMarkdown,
    });

    await orchestrator.complete('user-1', {
      isNewUser: false,
      goalContext: {},
    });

    expect(memoryDocuments.applyDirectUpdate).toHaveBeenCalledTimes(1);
    const after = (
      memoryDocuments.applyDirectUpdate.mock.calls[0]?.[0] as {
        afterMarkdown: string;
      }
    ).afterMarkdown;
    expect(after).toContain('- Keep custom background.');
    expect(after).not.toContain('Beginner.');
    expect(after).not.toContain(ONBOARDING_BLOCK_START);
  });

  it('serializes concurrent double-submits per user so second call sees isNewUser=false without TOCTOU overwrite', async () => {
    const { orchestrator, memoryDocuments, onboardingCompletion } =
      createDeps();
    let releaseFirstComplete!: () => void;
    const firstCompleteGate = new Promise<void>((resolve) => {
      releaseFirstComplete = resolve;
    });

    memoryDocuments.applyDirectUpdate.mockImplementationOnce(async (input) => {
      await firstCompleteGate;
      return {
        applied: true,
        noOp: false,
        addedLines: ['- Training experience level: Beginner.'],
        removedLines: [],
        attempts: 1,
        document: {
          userId: 'user-1',
          markdown: input.afterMarkdown ?? '',
          version: 2,
          timing: [],
          provenance: [],
          updatedAt: new Date(),
          userEditedAt: null,
        },
      };
    });

    const p1 = orchestrator.complete('user-1', {
      isNewUser: false,
      goalContext: { experienceLevel: 'beginner' },
    });
    const p2 = orchestrator.complete('user-1', {
      isNewUser: false,
      goalContext: { experienceLevel: 'experienced' },
    });

    await new Promise((r) => setTimeout(r, 15));
    releaseFirstComplete();

    await Promise.all([p1, p2]);
    // Only the first serialized execution wrote memory; the second saw isNewUser=false!
    expect(memoryDocuments.applyDirectUpdate).toHaveBeenCalledTimes(1);
    expect(onboardingCompletion.complete).toHaveBeenCalledTimes(2);
  });

  it('degrades gracefully when freeTextNote fails semantic date validation and still persists structured goals', async () => {
    const { orchestrator, memoryDocuments, users } = createDeps({
      timezone: 'America/Los_Angeles',
    });
    memoryDocuments.applyDirectUpdate
      .mockRejectedValueOnce(
        new MemoryValidationError('Target date cannot be in the past'),
      )
      .mockImplementationOnce(async (input) => ({
        applied: true,
        noOp: false,
        addedLines: ['- Training experience level: Intermediate.'],
        removedLines: [],
        attempts: 1,
        document: {
          userId: 'user-1',
          markdown: input.afterMarkdown ?? '',
          version: 2,
          timing: [],
          provenance: [],
          updatedAt: new Date(),
          userEditedAt: null,
        },
      }));

    const result = await orchestrator.complete('user-1', {
      isNewUser: false,
      goalContext: {
        experienceLevel: 'intermediate',
        primaryGoals: ['endurance_pace'],
        freeTextNote: 'target race on 2020-01-01',
      },
    });

    expect(users.getLatestTimezone).toHaveBeenCalledWith('user-1');
    expect(memoryDocuments.applyDirectUpdate).toHaveBeenCalledTimes(2);
    const retryArg = memoryDocuments.applyDirectUpdate.mock.calls[1]?.[0] as {
      afterMarkdown: string;
    };
    expect(retryArg.afterMarkdown).toContain(
      '- Training experience level: Intermediate.',
    );
    expect(retryArg.afterMarkdown).toContain('Improve endurance and pace');
    expect(retryArg.afterMarkdown).not.toContain('2020-01-01');
    expect(result.memorySeeded).toEqual({
      applied: true,
      addedLineCount: 1,
      documentVersion: 2,
    });
  });

  it('renders clean athlete.md with zero empty bullets when weeklyTrainingDays and constraints are omitted', async () => {
    const { orchestrator, memoryDocuments } = createDeps();

    await orchestrator.complete('user-1', {
      isNewUser: false,
      onboardingSourceMode: 'none',
      goalContext: {
        experienceLevel: 'beginner',
        primaryGoals: ['fat_loss'],
        freeTextNote: 'Prefer morning outdoor runs',
      },
    });

    const directArg = memoryDocuments.applyDirectUpdate.mock.calls[0]?.[0] as {
      afterMarkdown?: string;
    };
    const md = directArg.afterMarkdown ?? '';
    expect(md).toContain('Training experience level: Beginner.');
    expect(md).toContain(
      'Primary training focus: Fat loss and body composition.',
    );
    expect(md).toContain('Prefer morning outdoor runs');
    expect(md).not.toContain('Typical weekly training availability');
    expect(md).not.toContain('Reported constraints/injuries');
    expect(md).not.toMatch(/^\s*-\s*$/m);
  });

  it('excludes HTML marker comments from addedLineCount and passes atomic transformMarkdown without session-level pg_advisory_lock', async () => {
    const { orchestrator, memoryDocuments } = createDeps();
    memoryDocuments.applyDirectUpdate.mockImplementationOnce(async (input) => {
      const transformed =
        typeof (input as { transformMarkdown?: (md: string) => string })
          .transformMarkdown === 'function'
          ? (
              input as { transformMarkdown: (md: string) => string }
            ).transformMarkdown('')
          : (input.afterMarkdown ?? '');
      return {
        applied: true,
        noOp: false,
        addedLines: transformed
          .split('\n')
          .map((l) => l.trim())
          .filter((l) => l && !l.startsWith('#')),
        removedLines: [],
        attempts: 1,
        document: {
          userId: 'user-1',
          markdown: transformed,
          version: 2,
          timing: [],
          provenance: [],
          updatedAt: new Date(),
          userEditedAt: null,
        },
      };
    });

    const result = await orchestrator.complete('user-1', {
      isNewUser: false,
      goalContext: {
        experienceLevel: 'intermediate',
        primaryGoals: ['endurance_pace'],
      },
    });

    // Only the 2 real bullet lines are counted; 4 HTML marker lines (2 start + 2 end) are excluded!
    expect(result.memorySeeded).toEqual({
      applied: true,
      addedLineCount: 2,
      documentVersion: 2,
    });
    const callArg = memoryDocuments.applyDirectUpdate.mock.calls[0]?.[0] as {
      transformMarkdown?: (md: string) => string;
    };
    expect(typeof callArg.transformMarkdown).toBe('function');
    expect(callArg.transformMarkdown?.('')).toContain(
      '- Training experience level: Intermediate.',
    );
  });

  it('gracefully completes onboarding when athlete memory is disabled', async () => {
    const { orchestrator, onboardingCompletion, memoryDocuments } =
      createDeps();
    memoryDocuments.applyDirectUpdate.mockRejectedValueOnce(
      new MemoryIsolationError('Athlete memory is disabled'),
    );

    const result = await orchestrator.complete('user-1', {
      isNewUser: false,
      goalContext: {
        experienceLevel: 'beginner',
      },
    });

    expect(result.isNewUser).toBe(false);
    expect(result.memorySeeded).toEqual({ applied: false, addedLineCount: 0 });
    expect(onboardingCompletion.complete).toHaveBeenCalledWith('user-1');
  });
});
