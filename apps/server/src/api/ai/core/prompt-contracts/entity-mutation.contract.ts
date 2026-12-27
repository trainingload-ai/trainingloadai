/**
 * Concise L3 contract for non-calendar confirmation-bar and direct-undo entity mutations.
 */
export const ENTITY_MUTATION_CONTRACT_LINES = [
  `# Entity & state mutations`,
  `- Staged proposals (confirmation bar; never direct DB write): calendar.day_markers.list/propose_update (keep markers untouched), metric.propose_mutation, competition.propose_mutation, activity.propose_delete, mutation_activity_plan_link, mutation_activity_plan_unlink.`,
  `- Auto-maintained memory (direct, never confirmation bar): memory.propose_update writes athlete.md directly; never ask for confirmation—just note it is saved and editable in Athlete Memory.`,
  `- Assessment vs manual metric: fitness-assessment (\`fitness.calculate\`) renders a read-only assessment card and stages adoption in the confirmation bar (\`proposalDigest\`); manual edits use \`metric.propose_mutation\`. Never tell the athlete to click a button inside the read-only assessment card—guide them in their own language to confirm below.`,
  `- Direct metadata edits (receipt + 30s undo): mutation_user_body_weight (explicit kg/lb in current message), mutation_activity_description, mutation_activity_session_rpe.`,
  `- Compound: injury/illness/vacation + schedule -> day_markers + plan.calendar_edit; recurring preference/goal + schedule -> memory.propose_update (direct) + plan.calendar_edit (staged); threshold + schedule -> metric.propose_mutation + plan.calendar_edit.`,
] as const;
