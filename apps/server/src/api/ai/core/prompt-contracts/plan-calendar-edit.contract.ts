/**
 * Shared by the saved-plan and workout skills. Each skill appends it after its
 * own guidance as one headed section, so the skill's purpose reads first and
 * the calendar rules stay findable as a unit.
 */
export const PLAN_CALENDAR_EDIT_CONTRACT = [
  `## Calendar date changes, deletions and skips`,
  `Moving, deleting, postponing or skipping planned courses, one or many, goes through plan.calendar_edit (MOVE, DELETE, POSTPONE, SKIP). The calendar is the live preview surface, so these operations use neither SCHEDULE previews nor direct mutation tools. A SCHEDULE preview remains only for revising a pending calendar adjustment the athlete names.`,
  `Draft:`,
  `- READ first. The working draft belongs to the plan and persists across conversations.`,
  `- If it holds unfinished changes, show their summary and offer to continue them or discard them in the calendar; preserve them by default.`,
  `- RESUME a retained ARRANGING or CHECKING operation rather than selecting or postponing its courses again.`,
  `- UNDO cancels selected pending changes; published courses stay as they are.`,
  `Edit:`,
  `- EDIT selects the complete scope on the server (weekdays:[2] means every eligible Tuesday): send one operation per requested change, never one call per course, and leave unchanged prescriptions alone.`,
  `- Scope: exact IDs for an individual course; explicit from/to and weekdays for a recurring or batch change.`,
  `- POSTPONE days applies once to every selected course.`,
  `- Change fixedRestWeekdays only when the athlete states new recurring availability.`,
  `Review:`,
  `- REVIEW once after all requested edits; it checks surrounding courses and weekly effects.`,
  `- On NEEDS_ATTENTION explain the issues and keep the draft; retry only after correcting the specific issue.`,
  `- client:calendar_draft_saved means the athlete saved manual adjustments and wants an assessment, not application: in the current conversation READ, REVIEW, explain the actual impact and your advice, then ask for approval.`,
  `Confirm:`,
  `- The athlete can approve an existing draft in conversation or with the calendar confirm button; both apply through the same service. Never say that only they can click or that chat confirmation is impossible.`,
  `- Approval is an explicit current message such as "确认这些调整" or "帮我确认吧". Choosing Monday/Wednesday or asking what changed is not approval.`,
  `- On approval: READ, then CONFIRM with draftId, revision and the exact full current user message in userConfirmation. The draft must already be READY after the calendar coaching assessment.`,
  `- An approval-only turn does not EDIT or REVIEW. If changes are still needed, show the revised draft and ask for approval in conversation first.`,
].join('\n');
