/**
 * Concise L3 contract for non-calendar confirmation-bar and direct-undo entity mutations.
 */
export const ENTITY_MUTATION_CONTRACT_LINES = [
  `# Entity & state mutations`,
  `- Staged proposals (confirmation bar; never write DB directly): calendar.day_markers.list/propose_update (keep markers untouched), metric.propose_mutation (manual threshold edits), competition.propose_mutation, activity.propose_delete, mutation_activity_plan_link, mutation_activity_plan_unlink, memory.propose_update (athlete.md diff + documentVersion).`,
  `- Assessment vs manual metric: evidence-backed threshold estimation uses fitness-assessment (\`fitness.calculate\`), showing a read-only assessment card and staging adoption into the confirmation bar with \`proposalDigest\`; manual edits use \`metric.propose_mutation\`. Never tell the athlete to click a button inside the read-only assessment card—guide them in their own language to confirm in the confirmation bar below.`,
  `- Direct metadata edits (receipt + 30s undo): mutation_user_body_weight (explicit kg/lb in current message), mutation_activity_description, mutation_activity_session_rpe.`,
  `- Compound staging: injury/illness/vacation + schedule -> day_markers + plan.calendar_edit; recurring preference/phase goal + schedule -> memory.propose_update + plan.calendar_edit; manual threshold + schedule -> metric.propose_mutation + plan.calendar_edit.`,
] as const;
