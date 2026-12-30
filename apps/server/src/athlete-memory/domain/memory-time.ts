export type MemoryValidationErrorCode =
  | 'MISSING_LINEAGE'
  | 'INVALID_LINEAGE_ITEM'
  | 'INVALID_TARGET_TEXT'
  | 'UNKNOWN_TARGET_LINE'
  | 'INVALID_USES_SOURCE_MESSAGE'
  | 'INVALID_PREVIOUS_LINES_TYPE'
  | 'UNKNOWN_PREVIOUS_LINE'
  | 'UNGROUNDED_NEW_LINE'
  | 'MISSING_LINEAGE_FOR_CHANGED_LINE'
  | 'INVALID_SECTION_TIMING'
  | 'INVALID_REPORTED_DATE'
  | 'PAST_TARGET_GOAL_DATE';

export type MemoryValidationErrorOptions = {
  code?: MemoryValidationErrorCode;
  /** In-memory corrective hint for LLM retries; never logged or persisted. */
  validationFeedback?: string;
};

export class MemoryValidationError extends Error {
  readonly code?: MemoryValidationErrorCode;
  readonly validationFeedback?: string;

  constructor(message: string, options?: MemoryValidationErrorOptions) {
    super(message);
    this.name = 'MemoryValidationError';
    this.code = options?.code;
    this.validationFeedback = options?.validationFeedback;
  }
}

/** Ownership violations cannot be healed by retrying model output. */
export class MemoryIsolationError extends MemoryValidationError {
  constructor(message: string) {
    super(message);
    this.name = 'MemoryIsolationError';
  }
}

export function formatLocalDateTime(date: Date, timezone: string): string {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}
