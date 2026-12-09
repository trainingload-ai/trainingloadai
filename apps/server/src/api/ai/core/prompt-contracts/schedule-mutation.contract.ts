/**
 * Unified L3 schedule-mutation contract for single-primary-plan skills
 * (plan-builder, schedule-management, plan-week-review).
 * Consolidates calendar draft semantics and prescription replacement rules
 * per the 2026-12-09 Single Primary Plan & UI-Only Confirmation specification.
 */
export const SCHEDULE_MUTATION_CONTRACT = [
  `## Courses in the single current plan`,
  `Every athlete has one permanently active primary plan. Call plan.schedule_view (or plan.day_view) for the unified projected schedule (PUBLISHED workouts + PENDING_* draft items + dayMarkers + competitions), then stage changes directly in plan.calendar_edit (planId is optional and auto-resolves; pass draftId/revision from CURRENT_COURSE_CHANGES or plan.schedule_view, or omit them on EDIT when no draft exists yet — no extra plan.active or READ detour needed).`,
  `Quick CRUD Reference (Published workout -> workoutId | Pending ADD -> draftItemId):`,
  `- Add: edits:[{kind:"ADD", targetDate, workout}]`,
  `- Move / Swap: edits:[{kind:"MOVE", workoutId|draftItemId, targetDate}] (swap 2 sessions = two MOVE items in one edits[]; moving a PENDING_ADD updates it in place with no duplicates)`,
  `- Edit in place: edits:[{kind:"UPDATE", workoutId|draftItemId, targetDate?, workout}]`,
  `- Remove / Withdraw: published -> edits:[{kind:"DELETE", workoutId}]; pending draft item -> action:"CANCEL_DRAFT_ITEM" (or edits:[{kind:"CANCEL_DRAFT_ITEM", draftItemId|workoutId}])`,
  `Edit, Structure Preservation & Auto-Validation:`,
  `- Partial UPDATE must preserve existing structure: before updating an existing workout (rename, tweak warmup, adjust duration), read its current \`text\` (DSL) and \`notes\` from plan.schedule_view and modify ONLY what the athlete requested — never drop existing warmup/main/cooldown steps or notes.`,
  `- Submit all edits for the request (including mixed ADD/MOVE/UPDATE/DELETE) in one coherent plan.calendar_edit EDIT call; preserve unrelated published workouts and pending items. Use \`operation\` only for bulk range MOVE/DELETE/POSTPONE. Default new-workout window is defaultPlanningWindow (append-only on open slots unless asked otherwise).`,
  `- Past, DONE, IN_PROGRESS, or activity-linked workouts are immutable: exclude and report them clearly.`,
  `- Moving a day's courses targets all eligible courses on that date (selection.from = selection.to) unless narrowed. Never exclude courses by name/notes.`,
  `- EDIT auto-validates into READY or NEEDS_ATTENTION. On NEEDS_ATTENTION explain blocking issues and offer a fix; never tell the athlete to click a disabled confirm button.`,
  `Day Markers & UI-Only Confirmation:`,
  `- Avoid REST/SICK/INJURED/VACATION days by default; never infer markers from workout names or silently erase/modify user markers.`,
  `- If the athlete explicitly requests a marked conflict day, stage it, state the conflict date/reason/risk factually, and let them confirm via the confirmation bar's conflict dialog or choose another date.`,
  `- Pending changes commit ONLY via the UI confirmation button — plan.calendar_edit has NO CONFIRM action. Never confirm from chat text, never ask for a text confirmation phrase, and if the athlete types "ok confirm it", direct them to click "Confirm changes" in the confirmation bar below.`,
  `- client:calendar_draft_saved means the athlete saved manual edits for review: READ, REVIEW if needed, explain impact/advice, and let them click confirm.`,
].join('\n');

export const PRESCRIPTION_REPLACEMENT_CONTRACT_LINES = [
  `# Prescription & adjustment rules`,
  `- Preserve the athlete's requested outcome, discretion and settled constraints unless a material conflict or safety issue appears; choose evidence proportional to training impact.`,
  `- For RUN/CYCLING/SWIM prioritize evidence-backed pace/speed, cycling power or swim pace/100m, including slow paces. Use matching configured zones or fixed ranges; HR only when pace cannot be derived. RPE is secondary for endurance.`,
  `- Inspect integration.status only when device delivery matters; report unsupported targets as synchronization impact while keeping the prescription intact.`,
  `- Keep confirmation cards compact (full prescriptions belong in the calendar inspector); always explain rationale, material load/recovery impact, and tradeoffs in concise prose.`,
  `- There is one continuously active plan, with no separate save/start, successor plan, independent workout split, or skipped-course lifecycle. Course proposals never change FTP/LTHR/CSS, fitness metrics or zones.`,
] as const;
