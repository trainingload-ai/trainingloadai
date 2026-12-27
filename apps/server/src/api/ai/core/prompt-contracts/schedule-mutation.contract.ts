import { WORKOUT_INTENSITY_ANCHOR_RULE_LINES } from './workout-generation.contract';

/**
 * Unified L3 schedule-mutation contract for calendar scheduling skills
 * (plan-builder, schedule-management, plan-week-review).
 * Consolidates calendar draft semantics and prescription replacement rules
 * per the Single Primary Plan & UI-Only Confirmation specification.
 */
export const SCHEDULE_MUTATION_CONTRACT = [
  `## Calendar course edits`,
  `Call plan.schedule_view (or plan.day_view) for merged PUBLISHED + PENDING_* workouts with estimatedLoad, dayMarkers, and competitions (default: current week through next week; use preset: "current_month" for full-month panorama), then stage changes via plan.calendar_edit (planId auto-resolves; pass draftId/revision from CURRENT_COURSE_CHANGES or schedule_view, or omit on EDIT when no draft exists). Refer naturally to the athlete's calendar/workouts—never mention "Training Plan".`,
  `Quick CRUD Reference (Published -> workoutId | Pending ADD -> draftItemId): ADD {kind:"ADD", targetDate, workout}; MOVE/SWAP {kind:"MOVE", workoutId|draftItemId, targetDate} (swap 2 sessions = two MOVE items; moving PENDING_ADD updates in place); UPDATE {kind:"UPDATE", workoutId|draftItemId, targetDate?, workout}; DELETE published -> {kind:"DELETE", workoutId}; withdraw pending -> action:"CANCEL_DRAFT_ITEM" (or {kind:"CANCEL_DRAFT_ITEM", draftItemId|workoutId}).`,
  `- Partial UPDATE must preserve existing structure: read current \`text\` (DSL) and \`notes\` from plan.schedule_view first and edit ONLY what was requested without dropping warmup/main/cooldown steps or notes.`,
  `- Batch all edits (including mixed ADD/MOVE/UPDATE/DELETE) in one plan.calendar_edit EDIT call without touching unrelated items. Use \`operation\` only for bulk range MOVE/DELETE/POSTPONE. Past/DONE/IN_PROGRESS/activity-linked workouts are immutable: exclude and report clearly. Workouts with \`origin: "EXTERNAL_AI"\`/\`"THIRD_PARTY"\` (\`readOnlyOrigin: true\`, \`mutable: false\`) are coach read-only: never propose UPDATE/MOVE/DELETE—tell the athlete they can delete on the calendar or edit at source. Moving a day targets all eligible courses on that date unless narrowed.`,
  `- Always check \`projectedScheduleSummary\`, \`loadPreview\`, and \`loadGuardrailWarnings\` (including \`SAME_DAY_DOUBLE_IMPACT\` / \`SAME_DAY_MULTIPLE_SESSIONS\`): ground counts and weekdays strictly in tool output, and dial back or explain load/recovery risk clearly.`,
  `- EDIT auto-validates into READY or NEEDS_ATTENTION (on NEEDS_ATTENTION, explain blockers and offer a fix). Avoid REST/SICK/INJURED/VACATION days by default without altering markers; if explicitly requested on a marked day, stage it, state the conflict factually, and let the athlete confirm via the conflict dialog or pick another date. On client:calendar_draft_saved, READ/REVIEW and explain impact concisely.`,
  `- Device sync note (never repeat across refinement turns): mention one-way sync to a connected export-capable watch/platform ONLY if the athlete asks about device sync or on the first schedule creation in a conversation when relevant (never claim reverse pull or cross-platform relay).`,
].join('\n');

export const PRESCRIPTION_REPLACEMENT_CONTRACT_LINES = [
  `# Prescription & adjustment rules`,
  `- Preserve the athlete's requested outcome and settled constraints unless a material conflict or safety issue appears; choose evidence proportional to impact.`,
  ...WORKOUT_INTENSITY_ANCHOR_RULE_LINES,
  `- Inspect integration.status only when device delivery matters; report unsupported targets as one-way sync impact while keeping the prescription intact.`,
  `- Keep confirmation cards compact (full prescriptions belong in the calendar inspector); explain rationale, load/recovery impact, and tradeoffs concisely. Courses have no skipped state, and course edits never change FTP/LTHR/CSS, fitness metrics, or zones.`,
] as const;
