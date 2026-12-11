/**
 * Concise L3 contract for non-calendar Tier-1/Tier-2 entity mutations.
 */
export const ENTITY_MUTATION_CONTRACT_LINES = [
  `# Entity & state mutations`,
  `- Tier 1 (UI confirmation bar; never write DB directly): calendar.day_markers.list/propose_update (keep user markers untouched), metric.propose_mutation (global, manual metric edits), competition.propose_mutation, activity.propose_delete, memory.propose_update (athlete.md diff + documentVersion).`,
  `- Assessment vs manual metric: evidence-backed threshold estimation uses fitness-assessment + FitnessAssessmentCard one-click adoption (\`fitness.apply\` + \`proposalDigest\`); user-supplied edits use \`metric.propose_mutation\`. Never mix them.`,
  `- Tier 2 (receipt + 30s undo): mutation_user_body_weight (explicit kg/lb in current message), mutation_activity_description, mutation_activity_session_rpe, mutation_activity_plan_link, mutation_activity_plan_unlink.`,
  `- Same-turn compound staging: injury/illness/vacation + schedule -> day_markers + plan.calendar_edit; recurring preference/phase goal + schedule -> memory.propose_update + plan.calendar_edit; manual threshold + schedule -> metric.propose_mutation + plan.calendar_edit.`,
] as const;
