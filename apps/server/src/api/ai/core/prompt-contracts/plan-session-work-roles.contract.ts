/** Shared accounting rules for weekly allocation, course generation and repair. */
export const PLAN_SESSION_WORK_ROLES_CONTRACT_LINES = [
  'Training-dose accounting: WORK steps represent the assigned primary stimulus. keyWorkMinutes/keyWorkMeters and intervals count only these WORK steps. OTHER steps represent auxiliary technical drills or easy supporting work outside that protected stimulus; write them with the existing `other` DSL keyword. Warm-up, auxiliary work, every recovery and cool-down all remain part of the complete course and its load.',
  'Separate primary and auxiliary purposes in the session stimulus. Preserve every assigned part when translating the course into DSL. For example, 600 meters of auxiliary drills plus 1500 meters of main swimming means 600 meters in OTHER and 1500 meters in WORK; neither part is omitted. When technical drills themselves are the primary assigned stimulus, keep those primary drills in WORK. Classify by the assigned purpose, not by the session type alone.',
  'A mixed-unit course may contain primary timed technique bouts and primary distance swimming. keyWorkMinutes sums timed WORK only; keyWorkMeters sums distance WORK only. Interval count and recovery apply to WORK bouts in the specified interval unit. Preserve both components; never convert unknown swim speed into invented minutes or label primary work as auxiliary just to pass validation.',
  'On a key-dose rejection, reconcile the parsed WORK total with the assigned primary dose, and check whether auxiliary drills were incorrectly written as WORK. Correct their roles while preserving the assigned exercises, distance, intensity and recovery. Primary work remains WORK; a role change must not conceal an excess or shortage in its protected dose.',
];

export const PLAN_COURSE_TYPE_GUIDANCE: Record<string, string> = {
  EASY_ENDURANCE:
    'Low-intensity endurance: allocate continuous easy work within the accepted purpose and progression. Adjust only declared easy portions; preserve the intensity anchor.',
  LONG_ENDURANCE:
    'Long endurance: match modality, athlete tolerance and neighboring accepted long sessions. Longer is not automatically better. Preserve the allocated purpose and bounds.',
  THRESHOLD:
    'Threshold: prioritize controlled intensity, protected accumulated main work, repetitions and recovery. Complete session time includes preparation and finishing; those minutes are not threshold dose.',
  INTERVAL:
    'Intervals: preserve work-bout duration, repetitions and between-bout recovery. Compute every written recovery. Complete session duration alone cannot establish an equivalent stimulus.',
  TECHNIQUE:
    'Technique: prioritize the assigned technical objective and controlled quality. Organize drills and sufficient recovery; avoid extending fatigued practice to fill time.',
  RECOVERY:
    'Recovery: preserve low strain and the recovery purpose. Use the supplied recovery restrictions; this course is not a place to absorb missing weekly volume.',
  RACE_SPECIFIC:
    'Race-specific: preserve the allocated race skill, pacing or transitions, and its evidence-backed dose. Count all preparation, recovery and finishing time.',
  STRENGTH:
    'Strength: preserve allocated exercises/movement purpose, effort and rest; use only supported equipment and evidence-backed loads. Count rests in complete duration.',
};
