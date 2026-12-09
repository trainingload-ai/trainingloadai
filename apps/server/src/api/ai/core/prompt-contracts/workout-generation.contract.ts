/**
 * Contracts for producing one executable Workout artifact. Plan generation and
 * single-workout generation may both consume these rules, but neither owns the
 * other's scheduling or persistence workflow.
 */
export const WORKOUT_DSL_CONTRACT_LINES = [
  `- Route DSL by \`structureKind\`: \`ENDURANCE\` uses warmup/work/recovery/repeat step DSL; \`STRENGTH\` uses static exercise/set DSL. Never mix grammars in one workout. Put human coaching prose in \`notes\`, never in \`text\`.`,
  `- Endurance DSL uses canonical lowercase keywords: \`warmup 10m\`, \`work 30m\` (or \`30min\`), \`recovery 3m\`, \`cooldown 10m\`, and multiline repeat blocks \`repeat 4 {\\n  work 30s\\n  recovery 1m\\n}\` (never inline comma repeats). Group identical work/recovery pairs in one repeat; if the last rep omits recovery, repeat the pairs and end with one \`work\` step outside the block. Distance units: \`5km\`, \`5mi\`, \`400meters\`, \`100yd\`. Pace syntax: \`pace 6:30-7:00\` (default 1000m/km), \`pace 10:00-10:30 mi\` (imperial mile), \`pace 1:55-2:05 100m\`, or \`pace 1:45-1:55 100yd\` (respect the athlete's metric/imperial unit preference; do not mix units).`,
  `- Swimming: \`50m\` means 50 minutes; use \`50meters\` or \`50yd\` for distance and multiline \`repeat\` blocks (never \`4x50m\`). For effort-only swims under a time cap, use timed steps (e.g. \`work 45s\` / \`recovery 20s\`) so full duration can be verified.`,
  `- Targets (at most one per step; never combine \`power ... cadence ...\` on one line): HR ranges \`hr A-B\` / \`hr A-Bbpm\`, single \`hr A\`, or bounds \`hr <Abpm\` / \`hr <=Abpm\` (never \`hr A B\`); zone refs \`hr z2\`, \`power z3\`, \`pace z2\` only when tool results prove configured zones; fixed/open duration bounds \`work 25m hr <150bpm\`, \`power <250W\`, \`power >220W\`, \`cadence <95rpm\`, \`cadence >85rpm\`. Duration-threshold steps like \`work power<250W\` must be targetless.`,
  `- Use multiline \`repeat until <condition> { ... }\` (time, distance, calories, HR, power, or cadence; e.g. \`repeat until 30m {\n  work 4m\n  recovery 2m\n}\`) only when repeating until a total condition; never nest repeats, and prefer fixed \`repeat N\` when round count is known.`,
  `- Strength DSL example: \`duration 45m\\nsession rpe 6\\nexercise "Back Squat" {\\n  work 3x5 open rpe 7 rest 3m\\n}\`. Supported sets: fixed (\`3x5\`), ranges (\`3x8-12\`), numeric AMRAP (\`3x8+\`, never \`3xAMRAP\`), and timed (\`3x45s\`). Loads: \`open\`, \`bodyweight\`, absolute weight, or \`%1RM\` (never invent kg/lb or %1RM without tool-backed history/1RM). No scripts, if/else, or progression rules in \`text\`.`,
  `- For \`STRENGTH\`, set \`sportType: "STRENGTH"\` and \`sportDefinitionCode: "STRENGTH_TRAINING"\`. Keep per-set RPE/RIR distinct from whole-session \`session rpe\`. Respect equipment and pain limits (never diagnose/rehab) and avoid heavy lower-body strength adjacent to key endurance sessions.`,
  `- Light recovery, mobility, or stretching sessions: set \`sportType: "STRETCHING"\` (or \`"OTHER"\`) with \`structureKind: "ENDURANCE"\` and simple valid timed DSL such as \`warmup 3m\\nwork 10m\\ncooldown 2m\` or \`work 15m\`; place the specific stretch/mobility sequence in \`notes\`, never invent custom DSL keywords like \`stretch 10m\` or put prose inside \`text\`.`,
];

/** Anchor rules that apply however the intensity evidence was obtained. */
export const WORKOUT_INTENSITY_ANCHOR_RULE_LINES = [
  `- Anchor priority for RUN & CYCLING & SWIM: ALWAYS prioritize concrete pace (or speed/power for cycling, pace/100m or pace/100yd for swim) over RPE — even if the athlete's pace is slow or pace zones are not configured! (1) Fixed concrete pace/speed range derived from tool-backed thresholds, recent bests, or conservative realistic estimates (e.g. metric \`pace 6:30-7:00\`, \`pace 5:20-5:40\`, \`pace 1:55-2:05 100m\`; imperial \`pace 10:00-10:30 mi\`, \`pace 1:45-1:55 100yd\`), or matching executable pace/power zones (\`pace z2\`, \`power z3\`) when configured; (2) HR zone/range only when pace/speed truly cannot be estimated at all; (3) NEVER fall back to pure RPE or vague effort-only text as the primary prescription target when a concrete fixed pace range can be given (keep RPE only as optional secondary coaching notes).`,
  `- Never invent zone availability, zone count, labels, or indices, and never write bare free-text "Z2" in DSL. When pace zones are unconfigured, ALWAYS prescribe a concrete, realistic fixed pace range (such as \`pace 6:30-7:00\` for metric or \`pace 10:00-10:30 mi\` for imperial, respecting the athlete's metric/imperial preference) rather than dropping to pure RPE, and note in \`notes\` that the target pace is estimated from recent data and will refine as more activities sync.`,
];

/** Full contract for agents that look up intensity evidence themselves. */
export const WORKOUT_INTENSITY_ANCHOR_CONTRACT_LINES = [
  `- Call \`workout.intensity_strategy\` for the relevant sport and purpose before writing pace/HR/power lines when available. Treat its recommendation and \`decisionRubric\` as decision support for choosing zone vs fixed vs duration-only and pace vs HR vs power.`,
  WORKOUT_INTENSITY_ANCHOR_RULE_LINES[0],
  `- Reuse \`workout.intensity_strategy.selectedZoneRanges\` instead of re-calling \`profile.zone_ranges\` solely for zone-token DSL. Fetch \`profile.current\`, \`bests.summary\`, or \`metric.current\` only when fixed anchors still need concrete values.`,
  WORKOUT_INTENSITY_ANCHOR_RULE_LINES[1],
];
