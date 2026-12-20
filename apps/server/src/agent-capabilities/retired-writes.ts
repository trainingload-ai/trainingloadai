// Denial evidence only. These entries must never be bound to providers.
export const retiredWrites = new Map([
  ['athlete/memory', 'update_athlete_memory'],
  ['planned-workouts', 'upsert_planned_workouts'],
  ['plan-sync/sync', 'sync_workouts_to_platform'],
  ['plan-sync/withdraw', 'withdraw_synced_workouts'],
]);
export const retiredNames = new Set(retiredWrites.values());
