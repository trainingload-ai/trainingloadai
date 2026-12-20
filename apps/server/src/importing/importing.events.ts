export const IMPORT_ITEM_WAKE_EVENT = 'importing.item.wake';

export type ImportItemWakeEvent = {
  batchJobId?: string;
  itemJobId?: string;
  userId?: string;
};
