/**
 * Shared schedule-mutation contract for single-primary-plan skills.
 * Aligned with the 2026-12-09 Single Primary Plan & UI-Only Confirmation spec.
 */
export const PLAN_CALENDAR_EDIT_CONTRACT = [
  `## Courses in the single current plan`,
  `Every athlete has one permanently active primary plan. Read plan.active for its id, call plan.schedule_view (or plan.day_view) for the unified projected schedule (PUBLISHED workouts + PENDING_ADD/PENDING_UPDATE/PENDING_DELETE draft items + dayMarkers + competitions), and use plan.calendar_edit for all course edits.`,
  `Draft & Projected Schedule:`,
  `- Call plan.schedule_view covering affected dates and READ plan.calendar_edit for draftId/revision before editing. READ reconciles past dates in the plan's timezone and reports rollover removals.`,
  `- Pending draft items are first-class workouts:`,
  `  - MOVE a PENDING_ADD (or published workout) via edits:[{kind:"MOVE", draftItemId/workoutId, targetDate}] (or operation MOVE). Moving a PENDING_ADD updates that single item in place — never create a duplicate ADD or treat it as missing.`,
  `  - UPDATE a PENDING_ADD in place via edits:[{kind:"UPDATE", draftItemId, targetDate?, workout}].`,
  `  - Withdraw a single pending item via action:"CANCEL_DRAFT_ITEM" (or UNDO) with draftItemId/workoutId before saying it is cancelled.`,
  `Edit & Auto-Validation:`,
  `- Submit all edits for the request in one plan.calendar_edit EDIT call; preserve unrelated published workouts and pending items. Default new-workout window is defaultPlanningWindow (append-only on open slots unless asked otherwise).`,
  `- Past, DONE, IN_PROGRESS, or activity-linked workouts are immutable: exclude and report them clearly.`,
  `- Moving a day's courses targets all eligible courses on that date (selection.from = selection.to) unless narrowed. Never exclude courses by name/notes.`,
  `- EDIT auto-validates into READY or NEEDS_ATTENTION. On NEEDS_ATTENTION explain blocking issues and offer a fix; never tell the athlete to click a disabled confirm button.`,
  `Day Markers & UI-Only Confirmation:`,
  `- Avoid REST/SICK/INJURED/VACATION days by default; never infer markers from workout names or silently erase/modify user markers.`,
  `- If the athlete explicitly requests a marked conflict day, stage it, state the conflict date/reason/risk factually, and let them confirm via the confirmation bar's conflict dialog or choose another date.`,
  `- Pending changes commit ONLY via the UI confirmation button — plan.calendar_edit has NO CONFIRM action. Never confirm from chat text, never ask for a text confirmation phrase, and if the athlete types "ok confirm it", direct them to click "Confirm changes" in the confirmation bar below.`,
  `- client:calendar_draft_saved means the athlete saved manual edits for review: READ, REVIEW if needed, explain impact/advice, and let them click confirm.`,
].join('\n');
