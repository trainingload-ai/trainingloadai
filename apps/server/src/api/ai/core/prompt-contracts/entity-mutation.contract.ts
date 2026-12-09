/**
 * Concise L3 contract for non-calendar Tier-1/Tier-2 entity mutations.
 */
export const ENTITY_MUTATION_CONTRACT_LINES = [
  `# Entity & state mutations`,
  `- Tier 1 (stage in UI confirmation bar; never write DB directly): calendar.day_markers.list/propose_update (never alter user markers to bypass conflicts), metric.propose_mutation (global), competition.propose_mutation, activity.propose_delete, memory.propose_update (athlete.md diff + documentVersion).`,
  `- Tier 2 (receipt + undo): mutation_user_body_weight (explicit kg/lb in current message), mutation_activity_description, mutation_activity_session_rpe.`,
] as const;
