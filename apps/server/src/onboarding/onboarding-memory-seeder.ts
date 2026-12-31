import { createHash } from 'node:crypto';
import type {
  OnboardingConstraintTag,
  OnboardingExperienceLevel,
  OnboardingGoalContextInput,
  OnboardingPrimaryGoal,
  OnboardingTargetRaceInput,
} from '@shared/onboarding-contract';
import { applyMemoryLinePatch } from '@/athlete-memory/domain/memory-document';

const EXPERIENCE_LABELS: Record<OnboardingExperienceLevel, string> = {
  beginner: 'Beginner',
  intermediate: 'Intermediate',
  experienced: 'Experienced',
};

const GOAL_LABELS: Record<OnboardingPrimaryGoal, string> = {
  fat_loss: 'Fat loss and body composition',
  endurance_pace: 'Improve endurance and pace',
  upcoming_race: 'Prepare for an upcoming race',
  strength_muscle: 'Build strength and muscle',
  health_recovery: 'Maintain general health and recovery',
};

const CONSTRAINT_LABELS: Record<OnboardingConstraintTag, string> = {
  knee_discomfort: 'knee discomfort',
  lower_back: 'lower back sensitivity',
  achilles_ankle: 'Achilles or ankle sensitivity',
  shoulder_discomfort: 'shoulder discomfort',
  busy_work_schedule: 'busy work schedule',
  travel_frequent: 'frequent travel',
  indoor_only: 'indoor training only',
  no_gym_access: 'no gym access',
};

const ONBOARDING_MANAGED_LINE_PREFIXES = [
  '- training experience level:',
  '- primary training focus:',
  '- preparing for an upcoming race (date tbd).',
  '- typical weekly training availability:',
  '- reported constraints/injuries:',
  '- onboarding note (',
] as const;

export function sanitizeOnboardingNote(
  raw: string | null | undefined,
  maxLength = 400,
): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .replace(/[\r\n\u2028\u2029]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^#+\s*/, '')
    .trim();
  if (!cleaned) return null;
  return cleaned.slice(0, maxLength).trim() || null;
}

export function buildOnboardingRaceIdempotencyKey(
  userId: string,
  race: Pick<OnboardingTargetRaceInput, 'title' | 'sportType' | 'startDate'>,
): string {
  const titleDigest = createHash('sha256')
    .update(race.title.trim().toLowerCase())
    .digest('hex')
    .slice(0, 12);
  return `onboarding-race:${userId}:${race.startDate}:${race.sportType}:${titleDigest}`;
}

export function hasSeedableOnboardingGoalContext(
  goalContext?: OnboardingGoalContextInput | null,
  options?: { createdCompetitionEvent?: boolean },
): boolean {
  if (!goalContext) return false;
  if (goalContext.experienceLevel) return true;
  if (
    typeof goalContext.weeklyTrainingDays === 'number' &&
    goalContext.weeklyTrainingDays >= 1 &&
    goalContext.weeklyTrainingDays <= 7
  ) {
    return true;
  }
  if ((goalContext.constraints?.length ?? 0) > 0) return true;
  if (sanitizeOnboardingNote(goalContext.freeTextNote)) return true;

  const goals = goalContext.primaryGoals ?? [];
  if (options?.createdCompetitionEvent) {
    // Anti-split-brain: CompetitionEvent is the SSOT for race title/date/targetTime.
    // Only non-race qualitative goals seed athlete.md when a CompetitionEvent was created.
    return goals.some((goal) => goal !== 'upcoming_race');
  }
  return goals.length > 0;
}

/**
 * Deterministically merges structured onboarding selections into the standard
 * 4-section English `athlete.md` document without LLM calls.
 *
 * Idempotency guarantee: any prior onboarding-seeded lines matching our known
 * deterministic prefixes are replaced cleanly while preserving all user-edited
 * or coach-extracted lines.
 */
export function buildOnboardingMemoryDocument(args: {
  beforeMarkdown: string;
  goalContext: OnboardingGoalContextInput;
  asOfLocalDate: string;
  createdCompetitionEvent?: boolean;
}): {
  afterMarkdown: string;
  seededLines: string[];
} {
  const {
    beforeMarkdown,
    goalContext,
    asOfLocalDate,
    createdCompetitionEvent,
  } = args;

  // Strip any previous onboarding-seeded lines so retries never create duplicates.
  const priorOnboardingLines = beforeMarkdown
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => {
      const lower = line.toLowerCase();
      return ONBOARDING_MANAGED_LINE_PREFIXES.some((prefix) =>
        lower.startsWith(prefix),
      );
    });

  let markdown = beforeMarkdown;
  if (priorOnboardingLines.length > 0) {
    markdown = applyMemoryLinePatch({
      beforeMarkdown: markdown,
      section: 'Preferences and regular constraints',
      addedLines: [],
      removedLines: priorOnboardingLines,
    });
  }

  const seededLines: string[] = [];

  if (goalContext.experienceLevel) {
    const label = EXPERIENCE_LABELS[goalContext.experienceLevel];
    if (label) {
      const line = `- Training experience level: ${label}.`;
      seededLines.push(line);
      markdown = applyMemoryLinePatch({
        beforeMarkdown: markdown,
        section: 'Training background',
        addedLines: [line],
        removedLines: [],
      });
    }
  }

  const uniqueGoals = Array.from(new Set(goalContext.primaryGoals ?? []));
  const qualitativeGoals = uniqueGoals.filter(
    (goal) => !(createdCompetitionEvent && goal === 'upcoming_race'),
  );
  if (qualitativeGoals.length > 0) {
    const goalLine =
      qualitativeGoals.length === 1 && qualitativeGoals[0] === 'upcoming_race'
        ? '- Preparing for an upcoming race (date TBD).'
        : `- Primary training focus: ${qualitativeGoals
            .map((goal) => GOAL_LABELS[goal])
            .filter(Boolean)
            .join('; ')}.`;
    seededLines.push(goalLine);
    markdown = applyMemoryLinePatch({
      beforeMarkdown: markdown,
      section: 'Current goals',
      addedLines: [goalLine],
      removedLines: [],
    });
  }

  const constraintLines: string[] = [];
  if (
    typeof goalContext.weeklyTrainingDays === 'number' &&
    Number.isInteger(goalContext.weeklyTrainingDays) &&
    goalContext.weeklyTrainingDays >= 1 &&
    goalContext.weeklyTrainingDays <= 7
  ) {
    const unit = goalContext.weeklyTrainingDays === 1 ? 'day' : 'days';
    constraintLines.push(
      `- Typical weekly training availability: ${goalContext.weeklyTrainingDays} ${unit} per week.`,
    );
  }
  const uniqueConstraints = Array.from(new Set(goalContext.constraints ?? []))
    .map((tag) => CONSTRAINT_LABELS[tag])
    .filter(Boolean);
  if (uniqueConstraints.length > 0) {
    constraintLines.push(
      `- Reported constraints/injuries: ${uniqueConstraints.join('; ')}.`,
    );
  }
  if (constraintLines.length > 0) {
    seededLines.push(...constraintLines);
    markdown = applyMemoryLinePatch({
      beforeMarkdown: markdown,
      section: 'Preferences and regular constraints',
      addedLines: constraintLines,
      removedLines: [],
    });
  }

  const sanitizedNote = sanitizeOnboardingNote(goalContext.freeTextNote);
  if (sanitizedNote) {
    const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(asOfLocalDate)
      ? asOfLocalDate
      : new Date().toISOString().slice(0, 10);
    const noteLine = `- Onboarding note (${safeDate}): ${sanitizedNote}`;
    seededLines.push(noteLine);
    markdown = applyMemoryLinePatch({
      beforeMarkdown: markdown,
      section: 'Recent context',
      addedLines: [noteLine],
      removedLines: [],
    });
  }

  return {
    afterMarkdown: markdown,
    seededLines,
  };
}
