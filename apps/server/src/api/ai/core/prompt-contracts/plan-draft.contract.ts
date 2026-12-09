export const PLAN_DRAFT_CORE_CONTRACT_LINES = [
  "- Anchor the preview to the agreed qualityContract.startDate. For recurring named days record fixedTrainingWeekdays in the assessment and schedule with isoWeekday (Monday=1). Otherwise dayIndex is relative to the start date. Week indices start at 1. Preserve date exceptions and omit rest days.",
  "- Each weekTargets entry sets durationMinutes for the sum of all sessions in that week. Use a realistic range based on the planned sessions, or exact totals when requested. In the assessment, record different weekday time limits in constraints.maxMinutesByIsoWeekday (ISO Monday=1) and use maxDailyMinutes for the overall ceiling. A 45-minute workday and 90-minute Saturday need separate budgets. Date exceptions use the athlete's calendar.",
  "- Plan dynamically for the requested short horizon (remaining days of this week + next week by default). Do NOT enforce artificial single-session duration caps — let session duration fit the athlete's realistic goal and load naturally. Allow sensible same-day double sessions (e.g. endurance + short recovery swim or core/strength) when balancing multi-sport coverage instead of blocking the whole week over slot counts.",
  "- Preserve each selected sport and strength preference. For RUN and CYCLING endurance targets, ALWAYS prioritize concrete fixed pace / pace zones (or power/speed for cycling, /100m pace for swim) — even for slower paces. Do NOT prioritize RPE for endurance workouts; use RPE/RIR only for strength sets or optional secondary cues in notes.",
  "- Present the planned week day-by-day in clean readable prose lines (e.g. `周二 12/08 · 跑步 · 轻松跑 45 分钟 · 目标配速 5:20–5:40/km`) so the athlete can scan every day's workout immediately in the chat stream before confirming.",
  "- In the athlete's language, name the plan for its goal and summarize the baseline, training pattern and intended adaptation in 2–5 sentences. Give each workout a descriptive name and practical notes covering the actual steps, repeats, recovery, intensity and cool-down, or strength exercises, sets, effort and rest. An unqualified duration in the name means the whole session. Label a main-set duration explicitly, and give the complete duration in the notes. Keep dates in the calendar.",
];

export const PLAN_DRAFT_DELIVERY_CONTRACT_LINES = [
  "- Use the workout grammar in the draft tool schema. Schedule recurring sessions by templateId and weekIndexes. If validation requests repairWeeks, keep its assessmentId and submit the complete schedule for just those weeks. Reuse valid template IDs and send only new or changed templates. Update notes (and any duration/rep wording in name) whenever a template's text changes. Repair the conflicting fields identified by validation. For budget or recovery errors, adjust the prescription and recheck the weekly totals. Keep assessed ranges fixed while repairing prescriptions. Reassess only when new evidence, athlete input or an identified planning error changes the blueprint. Widening targets to accept a failed workout is not a repair.",
  "- After successful delivery, briefly explain why this schedule fits the athlete, its material warnings and how to review and save the draft. Saving and starting are separate athlete actions.",
];

export const PLAN_DRAFT_PROMPT_CONTRACT_LINES = [
  ...PLAN_DRAFT_CORE_CONTRACT_LINES,
  ...PLAN_DRAFT_DELIVERY_CONTRACT_LINES,
];
