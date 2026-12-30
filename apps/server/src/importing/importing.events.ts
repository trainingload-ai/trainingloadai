export const IMPORT_ITEM_WAKE_EVENT = 'importing.item.wake';

export type ImportItemWakeEvent = {
  batchJobId?: string;
  itemJobId?: string;
  userId?: string;
};

/** Published only after the worker's lease-fenced transaction has committed. */
export const IMPORT_BATCH_SETTLED_EVENT = 'importing.batch.settled';
export type ImportBatchSettled = {
  userId: string;
  sourceKind: string;
  outcome: 'success' | 'partial' | 'failed' | 'processing_failed' | 'skipped';
};
