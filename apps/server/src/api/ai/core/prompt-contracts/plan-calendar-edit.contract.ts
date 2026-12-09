/**
 * Shared by the saved-plan and workout skills. Each skill appends it after its
 * own guidance as one headed section, so the skill's purpose reads first and
 * the calendar rules stay findable as a unit.
 */
export const PLAN_CALENDAR_EDIT_CONTRACT = [
  `## Courses in the single current plan`,
  `All course reads and single/batch writes belong to the single current plan; there is no inside/outside-plan category. Read plan.active for its id, plan.day_view / plan.by_id for courses, and use plan.calendar_edit for changes. The calendar is the live preview. Ordinary chat never uses independent drafts, legacy PLAN_WORKOUT decisions, SCHEDULE previews or direct mutations; only a server-bound historical task may supply separate proposal tools.`,
  `Draft:`,
  `- READ first. The working draft belongs to the plan and persists across conversations.`,
  `- Every conversation reads the same latest draft/count, never an old tool snapshot. This durable draft has no minute-based expiry. READ reconciles past source/target dates in the plan's timezone, removes only those changes and advances the revision once. Explain relevant rollover removals; preserve future changes and review the new version before confirmation.`,
  `- If it holds unfinished changes, show their summary and offer to continue them or discard them in the calendar; preserve them by default.`,
  `- RESUME a retained ARRANGING or CHECKING operation rather than selecting or postponing its courses again.`,
  `- READ restores retained additions into this shared draft; UNDO removes pending edits only. Never DELETE an unpublished course.`,
  `Edit:`,
  `- For additions or prescription changes, EDIT with edits:[{kind:"ADD",candidateKey:<stable UUID>,targetDate,workout:{sportType,name,notes,definition:{kind,version:1,source:"TEXT",text}}}] or {kind:"UPDATE",workoutId,expectedRevision,targetDate,workout}. Include the complete requested single/batch change set in one call. Read ids/revisions first, keep candidate keys stable, and merge with current pending changes. Never apply a new course directly.`,
  `- A pending ADD is a movable course, even though it is not published. For "move this to Saturday" update that same candidate: EDIT edits:[{kind:"UPDATE",workoutId:<candidateKey>,expectedRevision:0,targetDate}]. It stays one ADD at the new date. Reuse its prescription unless requested otherwise; never allocate another candidate or claim there is no movable course merely because it is absent from the published plan.`,
  `- EDIT selects the complete scope on the server (weekdays:[2] means every eligible Tuesday): send one operation per requested change, never one call per course, and leave unchanged prescriptions alone.`,
  `- Scope: exact IDs for an individual course; explicit from/to and weekdays for a recurring or batch change.`,
  `- Moving a day's courses means ALL eligible courses on that date: use selection.from and selection.to equal to the source date. Do not select one workoutId, sport or title unless the athlete limited the request. Never exclude a course because its name or notes say mock, simulation or test; report genuinely protected courses explicitly.`,
  `- Read plan.day_view for the source and target dates, including calendarContext: actual rest days, sickness, injury, vacations and competitions must inform the adjustment, including nearby events. Calendar markers are user facts and must not be inferred from workout names.`,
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
  `- If calendarContext.conflicts is nonempty, name the exact dates and reasons, ask for a SECOND explicit approval accepting those conflicts, and preserve the draft. Only after that separate approval pass its current confirmationToken as conflictAcknowledgement. Never silently erase a marker, infer recovery, or change recurring rest-day availability to bypass a conflict.`,
  `- An approval-only turn does not EDIT or REVIEW. If changes are still needed, show the revised draft and ask for approval in conversation first.`,
].join('\n');
