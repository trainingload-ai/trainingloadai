import type { CoachSkillDef } from '../skill.types';
import { WORKOUT_INTENSITY_ANCHOR_RULE_LINES } from '../prompt-contracts/workout-generation.contract';

/**
 * Generates one complete Workout artifact. It deliberately owns neither
 * scheduling nor persistence; callers compose those capabilities separately.
 */
export const workoutGeneratorSkill: CoachSkillDef = {
  name: 'workout-generator',
  aliases: ['single-workout-generator'],
  catalogVisible: false,
  description:
    'Build one executable Workout from a settled purpose and constraints.',
  whenToUse:
    'Server-owned artifact generation after training appropriateness is decided; scheduling and persistence belong to its caller.',
  suggestedTools: ['workout.intensity_strategy', 'coach_task_submit_result'],
  prompt: [
    `Generate one Workout only. Do not reassess the surrounding day, create a plan, choose a schedule, persist data, or modify another workout.`,
    `Treat the supplied training purpose, duration, intensity, sport, safety constraints, and athlete-facing rationale as settled inputs. Use workout.intensity_strategy to inspect valid configured zones, unitSystem/preferredPaceUnit, defaultSwimPoolLength/defaultSwimPoolLengthUnit, and cautions (including DIRTY_ZONE_CONFIG). For SWIM workouts, follow the athlete's default swim pool (unless explicitly overridden), include poolLength and poolLengthUnit, and keep every non-rest swim step distance an exact integer multiple of poolLength.`,
    `Return exactly one complete Workout artifact: a useful name, valid sportType, matching structureKind, parseable DSL-only text, and concise athlete-readable notes (<= 800 chars) that explain the full session in execution order. This returned Workout is the artifact; do not describe a hypothetical workout or create a second representation of it.`,
    ...WORKOUT_INTENSITY_ANCHOR_RULE_LINES,
    `For beginners or zero/sparse-data athletes, always keep a conservative safe fixed pace range in DSL (e.g. \`pace 7:30-8:30\` metric / \`pace 12:00-13:30 mi\` imperial) paired with plain-language talk-test/RPE 3–4 cues in notes (slow down or mix walking if breathless). Only use targetless duration steps with RPE/talk-test cues in notes for recovery/stretching sessions or when the athlete explicitly requests effort-only guidance.`,
    `The caller owns preview, confirmation, scheduling, and persistence. Do not call mutation, plan-draft, or presentation tools.`,
    'Finish when coach_task_submit_result accepts the complete Workout under the caller contract. A valid artifact is ready for the caller, not saved or scheduled.',
  ].join('\n'),
};
