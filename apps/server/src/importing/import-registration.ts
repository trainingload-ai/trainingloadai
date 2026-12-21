import { asImportJsonRecord } from './import-item-job.types';

// All callers use alias b. Older batches have only the stage, or no barrier.
export const IMPORT_REGISTRATION_READY_SQL = `
  COALESCE((b.summary->>'registrationPublished')::boolean, true) = true
  AND COALESCE(b.summary->>'stage', '') <> 'REGISTERING'`;

export function isImportRegistrationReady(summary: unknown): boolean {
  const state = asImportJsonRecord(summary);
  return state.registrationPublished !== false && state.stage !== 'REGISTERING';
}
