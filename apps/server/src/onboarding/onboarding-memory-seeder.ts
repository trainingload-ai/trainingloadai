import { createHash } from 'node:crypto';
import type {
  OnboardingConstraintTag,
  OnboardingExperienceLevel,
  OnboardingGoalContextInput,
  OnboardingPrimaryGoal,
  OnboardingTargetRaceInput,
} from '@shared/onboarding-contract';

export const ONBOARDING_BLOCK_START = '<!-- onboarding:v1:start -->';
export const ONBOARDING_BLOCK_END = '<!-- onboarding:v1:end -->';

const DEFAULT_MEMORY_TEMPLATE_LINES = [
  '# Athlete memory',
  '',
  '## Training background',
  '',
  '## Preferences and regular constraints',
  '',
  '## Current goals',
  '',
  '## Recent context',
] as const;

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

const ONBOARDING_LEGACY_LINE_PREFIXES = [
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
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/<!--\s*onboarding:v1:(?:start|end)\s*-->/gi, ' ')
    .replace(/<!--|-->/g, ' ')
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

export function hasManagedOnboardingMemory(
  markdown: string | null | undefined,
): boolean {
  if (!markdown) return false;
  if (markdown.includes(ONBOARDING_BLOCK_START)) return true;
  return markdown.split('\n').some((line) => {
    const lower = line.trim().toLowerCase();
    return ONBOARDING_LEGACY_LINE_PREFIXES.some((prefix) =>
      lower.startsWith(prefix),
    );
  });
}

function stripManagedOnboardingBlocks(beforeMarkdown: string): string {
  const lines = beforeMarkdown.replace(/\r\n/g, '\n').split('\n');
  const hasAnyMarker = lines.some((line) => {
    const trimmed = line.trim();
    return trimmed === ONBOARDING_BLOCK_START || trimmed === ONBOARDING_BLOCK_END;
  });

  if (hasAnyMarker) {
    // Strip matched <!-- onboarding:v1:start --> ... <!-- onboarding:v1:end --> pairs
    // strictly within the same `## ` section. An orphan start or end marker only strips
    // that marker line itself and NEVER swallows subsequent user/AI memory lines.
    const removedIndices = new Set<number>();
    let sectionStart = 0;

    const processSection = (start: number, end: number) => {
      let openStartIdx: number | null = null;
      for (let i = start; i < end; i++) {
        const trimmed = lines[i].trim();
        if (trimmed === ONBOARDING_BLOCK_START) {
          if (openStartIdx !== null) {
            // Prior start had no closing end before another start: strip only the orphan start line.
            removedIndices.add(openStartIdx);
          }
          openStartIdx = i;
        } else if (trimmed === ONBOARDING_BLOCK_END) {
          if (openStartIdx !== null) {
            for (let j = openStartIdx; j <= i; j++) {
              removedIndices.add(j);
            }
            openStartIdx = null;
          } else {
            // Orphan end marker: strip only this marker line.
            removedIndices.add(i);
          }
        }
      }
      if (openStartIdx !== null) {
        // Unclosed start at section end: strip only the orphan start line, preserving following lines!
        removedIndices.add(openStartIdx);
      }
    };

    for (let i = 0; i < lines.length; i++) {
      if (lines[i].trim().startsWith('## ')) {
        processSection(sectionStart, i);
        sectionStart = i;
      }
    }
    processSection(sectionStart, lines.length);

    const kept = lines.filter((_, idx) => !removedIndices.has(idx));
    return kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  // Legacy migration: strip un-markered deterministic onboarding lines once before writing marker blocks.
  const kept = lines.filter((line) => {
    const lower = line.trim().toLowerCase();
    if (!lower || lower.startsWith('#')) return true;
    return !ONBOARDING_LEGACY_LINE_PREFIXES.some((prefix) =>
      lower.startsWith(prefix),
    );
  });
  return kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function insertManagedSectionBlock(
  beforeMarkdown: string,
  section: string,
  sectionLines: string[],
): string {
  if (sectionLines.length === 0) return beforeMarkdown;

  const lines = beforeMarkdown.trim()
    ? beforeMarkdown.split('\n')
    : [...DEFAULT_MEMORY_TEMPLATE_LINES];

  const blockLines = [
    ONBOARDING_BLOCK_START,
    ...sectionLines,
    ONBOARDING_BLOCK_END,
  ];
  const heading = `## ${section}`;
  const headingIdx = lines.findIndex(
    (line) => line.trim().toLowerCase() === heading.toLowerCase(),
  );

  if (headingIdx === -1) {
    const result = [...lines];
    if (result.length && result[result.length - 1].trim() !== '') {
      result.push('');
    }
    result.push(heading, ...blockLines);
    return result.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  let insertAt = headingIdx + 1;
  while (insertAt < lines.length && !lines[insertAt].trim().startsWith('## ')) {
    insertAt += 1;
  }
  while (insertAt > headingIdx + 1 && lines[insertAt - 1].trim() === '') {
    insertAt -= 1;
  }

  const next = [
    ...lines.slice(0, insertAt),
    ...blockLines,
    ...lines.slice(insertAt),
  ];
  return next.join('\n').replace(/\n{3,}/g, '\n\n').trim();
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
 * Idempotency guarantee: managed lines live strictly inside explicit
 * `<!-- onboarding:v1:start -->` ... `<!-- onboarding:v1:end -->` markers so
 * retries replace or clear managed blocks cleanly without ever touching user
 * or AI Coach lines outside the markers.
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

  let markdown = stripManagedOnboardingBlocks(beforeMarkdown);
  const seededLines: string[] = [];

  if (goalContext.experienceLevel) {
    const label = EXPERIENCE_LABELS[goalContext.experienceLevel];
    if (label) {
      const line = `- Training experience level: ${label}.`;
      seededLines.push(line);
      markdown = insertManagedSectionBlock(markdown, 'Training background', [
        line,
      ]);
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
    markdown = insertManagedSectionBlock(markdown, 'Current goals', [goalLine]);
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
    markdown = insertManagedSectionBlock(
      markdown,
      'Preferences and regular constraints',
      constraintLines,
    );
  }

  const sanitizedNote = sanitizeOnboardingNote(goalContext.freeTextNote);
  if (sanitizedNote) {
    const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(asOfLocalDate)
      ? asOfLocalDate
      : new Date().toISOString().slice(0, 10);
    const noteLine = `- Onboarding note (${safeDate}): ${sanitizedNote}`;
    seededLines.push(noteLine);
    markdown = insertManagedSectionBlock(markdown, 'Recent context', [
      noteLine,
    ]);
  }

  return {
    afterMarkdown: markdown,
    seededLines,
  };
}
