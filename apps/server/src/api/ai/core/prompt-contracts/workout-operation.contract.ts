/**
 * Reusable coaching guidance for operations on one or more planned workouts.
 *
 * This deliberately describes a decision process rather than a fixed tool
 * sequence. The model chooses evidence based on the user's requested outcome,
 * the operation's training impact, and facts already available in context.
 */
export const PRESCRIPTION_REPLACEMENT_PROMPT_CONTRACT_LINES = [
  `# Prescription replacement contract`,
  `- Assess requested expressions against workout purpose, ability, configured zones, recent training, recovery and device compatibility; offer a concrete alternative when unsafe or unsupported.`,
  `- For RUN/CYCLING/SWIM prioritize evidence-backed pace/speed, cycling power or swim pace/100m, including slow paces. Use matching configured zones or fixed ranges; HR only when pace cannot be derived. RPE is secondary for endurance.`,
  `- Support assessment categories with tool evidence before proposing prescription changes (mark missing evidence conservatively; inspect \`integration.status\` when device delivery matters). Device delivery is separate from plan application.`,
  `- Stage all requested course changes in the shared calendar draft using current course versions. Preserve unrelated pending edits; review once, explain the result, then obtain explicit approval before applying.`,
  `- There is one continuously active plan, with no separate save/start, successor plan or skipped-course lifecycle. Course proposals never change FTP/LTHR/CSS, fitness metrics or zones.`,
] as const;

export const WORKOUT_OPERATION_PROMPT_CONTRACT_LINES = [
  `# Workout operation decision guide`,
  `Choose evidence according to training impact; this is not a fixed tool sequence.`,
  `- Preserve the athlete's requested outcome, discretion and settled constraints unless a material conflict or safety issue appears. Reuse settled evidence and ask only for material personal facts unavailable to tools.`,
  `- Low-impact edits need less investigation than high-load tests or coupled schedule conflicts; check nearby key sessions, load, readiness, thresholds, equipment or calendar only when they can change the proposal.`,
  `- Produce one coherent proposal containing the complete local change set. Keep confirmation cards compact; full course details belong in the calendar inspector. Always use prose for rationale, material effects, tradeoffs or gaps without repeating prescriptions.`,
  `- The athlete has exactly one current training plan. Every course read, ADD, UPDATE or DELETE, single or batch, belongs to that plan; never offer an inside/outside-plan choice or create an independent workout. Read plan.active, then use plan.calendar_edit for local course changes and ask for confirmation after reviewing the shared draft.`,
  ``,
  ...PRESCRIPTION_REPLACEMENT_PROMPT_CONTRACT_LINES,
] as const;
