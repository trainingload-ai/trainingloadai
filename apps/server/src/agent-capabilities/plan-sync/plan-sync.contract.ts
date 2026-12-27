import { z } from 'zod';

export const PLAN_SYNC_PROVIDERS = [
  'garmin',
  'suunto',
  'wahoo',
  'coros',
  'intervals_icu',
  'hevy',
  'lyfta',
  'wger',
] as const;

export type PlanSyncProviderId = (typeof PLAN_SYNC_PROVIDERS)[number];

export const planSyncProviderSchema = z.enum(PLAN_SYNC_PROVIDERS);

export const planSyncSportTypeSchema = z.enum([
  'RUN',
  'CYCLING',
  'SWIM',
  'STRENGTH',
]);

export const planSyncConflictPolicySchema = z.enum([
  'fail',
  'skip',
  'overwrite',
]);

export const planSyncErrorCategorySchema = z.enum([
  'agent_fixable',
  'user_action_required',
  'transient_retryable',
  'conflict',
]);

export const planSyncAgentNextActionSchema = z.enum([
  'fix_payload_and_revalidate',
  'ask_user_to_reconnect_or_enable',
  'retry_failed_items_after_delay',
  'ask_user_conflict_resolution',
]);

const WEEKDAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

/** Deterministic server-side English weekday name for YYYY-MM-DD (prevents LLM date/weekday drift). */
export function weekdayNameForYmd(
  ymd: string | null | undefined,
): string | null {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  const parsed = new Date(`${ymd}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) return null;
  return WEEKDAY_NAMES[parsed.getUTCDay()] ?? null;
}

export function summarizeNotesPreview(
  notes: string | null | undefined,
  maxChars = 160,
): string | null {
  if (typeof notes !== 'string') return null;
  const trimmed = notes.replace(/\s+/g, ' ').trim();
  if (!trimmed) return null;
  if (trimmed.length <= maxChars) return trimmed;
  return `${trimmed.slice(0, maxChars - 1)}…`;
}

export const planSyncConflictSchema = z.object({
  type: z.enum([
    'schedule_date_conflict',
    'remote_modified',
    'local_modified',
    'idempotency_payload_mismatch',
    'unresolved_delivery',
  ]),
  existingWorkoutId: z.string().nullable(),
  existingName: z.string().nullable(),
  existingNotesPreview: z.string().nullable().optional(),
  existingSource: z.string().nullable().optional(),
  scheduledDate: z.string().date().nullable(),
  scheduledWeekday: z.string().nullable().optional(),
  resolutionOptions: z.array(
    z.enum(['skip', 'overwrite', 'reschedule', 'refresh_status']),
  ),
});

export const planSyncErrorSchema = z.object({
  category: planSyncErrorCategorySchema,
  code: z.string(),
  provider_code: z.string().nullable(),
  message: z.string(),
  retryable: z.boolean(),
  agent_next_action: planSyncAgentNextActionSchema,
  field: z.string().nullable(),
  constraint: z.record(z.string(), z.unknown()).nullable(),
  suggested_fix: z.string().nullable(),
  retry_after_seconds: z.number().int().positive().nullable(),
  user_action_url: z.string().nullable(),
  required_user_steps: z.array(z.string()).nullable(),
  conflict: planSyncConflictSchema.nullable(),
});

export const planSyncWarningSchema = z.object({
  code: z.string(),
  field: z.string().nullable(),
  message: z.string(),
});

export const planSyncWorkoutOptionsSchema = z
  .object({
    poolLength: z
      .number()
      .finite()
      .positive()
      .max(1000)
      .optional()
      .describe('Pool length required by some platforms (e.g. Garmin) for lap swimming.'),
    poolLengthUnit: z.enum(['METER', 'YARD']).optional(),
  })
  .strict();

export const planSyncWorkoutInputSchema = z
  .object({
    clientWorkoutKey: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .describe(
        'Caller-chosen stable identifier for this workout within the request, used to correlate per-item validation, sync receipts, and partial retries.',
      ),
    workoutId: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .optional()
      .describe(
        'Optional existing Trainingload.ai workout ID to update and re-sync instead of creating a new workout.',
      ),
    scheduledDate: z
      .string()
      .date()
      .describe('Target calendar date in YYYY-MM-DD format.'),
    sportType: planSyncSportTypeSchema,
    sportDefinitionCode: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .optional()
      .describe('Optional exact sport code such as trail_running or indoor_cycling.'),
    name: z
      .string()
      .trim()
      .min(1)
      .max(160)
      .describe('Concise workout title shown on the user device/calendar.'),
    workoutText: z
      .string()
      .trim()
      .min(1)
      .max(3000)
      .describe(
        'Platform-agnostic Trainingload.ai workout DSL. Example: "warmup 10m\\nrepeat 4 { work 1km pace 4:20-4:30/km, recovery 2m }\\ncooldown 10m".',
      ),
    notes: z
      .string()
      .trim()
      .max(1000)
      .optional()
      .describe('Optional athlete coaching notes shown with the workout.'),
    options: planSyncWorkoutOptionsSchema.optional(),
  })
  .strict();

export const planSyncItemStatusSchema = z.enum([
  'valid',
  'synced',
  'queued',
  'sending',
  'deleted',
  'skipped',
  'failed',
]);

export const planSyncCompatibilitySchema = z.enum([
  'lossless',
  'degraded',
  'unsupported',
  'unknown',
]);

export const planSyncItemResultSchema = z.object({
  clientWorkoutKey: z.string().nullable(),
  workoutId: z.string().nullable(),
  provider: planSyncProviderSchema,
  scheduledDate: z.string().date().nullable(),
  scheduledWeekday: z.string().nullable().optional(),
  status: planSyncItemStatusSchema,
  alreadyAbsent: z.boolean().optional(),
  deliveryId: z.string().nullable(),
  externalId: z.string().nullable(),
  compatibility: planSyncCompatibilitySchema,
  warnings: z.array(planSyncWarningSchema).max(20),
  error: planSyncErrorSchema.nullable(),
});

export const planSyncSummarySchema = z.object({
  total: z.number().int().nonnegative(),
  succeeded: z.number().int().nonnegative(),
  queued: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
});

export const planSyncEnvelopeStatusSchema = z.enum([
  'succeeded',
  'partial_success',
  'failed',
]);

export const planSyncEnvelopeSchema = z.object({
  status: planSyncEnvelopeStatusSchema,
  summary: planSyncSummarySchema,
  items: z.array(planSyncItemResultSchema).max(150),
});

export const planSyncPlatformCapabilitiesSchema = z.object({
  supported: z.boolean(),
  exportEnabled: z.boolean(),
  syncMode: z.enum(['async_queue', 'sync', 'unsupported']),
  supportedSports: z.array(z.string()),
  supportedStructureKinds: z.array(z.string()),
  maxSteps: z.number().int().positive().nullable(),
  maxBatchSize: z.number().int().positive().nullable(),
  requiredOptions: z.array(z.string()),
  missingPermissions: z.array(z.string()),
  settingsUrl: z.string(),
});

export const validatePlanSyncInputSchema = z
  .object({
    providers: z
      .array(planSyncProviderSchema)
      .min(1)
      .max(PLAN_SYNC_PROVIDERS.length)
      .refine((items) => new Set(items).size === items.length, 'providers must be unique')
      .optional()
      .describe(
        'Target connected platforms to validate against. Omit to auto-select all connected platforms with planned-workout export enabled.',
      ),
    workouts: z
      .array(planSyncWorkoutInputSchema)
      .min(1)
      .max(30)
      .refine(
        (items) => new Set(items.map((item) => item.clientWorkoutKey)).size === items.length,
        'clientWorkoutKey must be unique across workouts',
      ),
    conflictPolicy: planSyncConflictPolicySchema.default('fail'),
  })
  .strict();

export const syncWorkoutsInputSchema = z
  .object({
    idempotencyKey: z
      .string()
      .trim()
      .min(8)
      .max(128)
      .describe(
        'Caller-supplied idempotency key. Reusing the same key for identical workouts safely prevents duplicate creation on retry.',
      ),
    providers: z
      .array(planSyncProviderSchema)
      .min(1)
      .max(PLAN_SYNC_PROVIDERS.length)
      .refine((items) => new Set(items).size === items.length, 'providers must be unique')
      .optional()
      .describe(
        'Target connected platforms. Omit to auto-select all connected platforms with planned-workout export enabled.',
      ),
    workoutIds: z
      .array(z.string().trim().min(1).max(128))
      .min(1)
      .max(30)
      .refine((items) => new Set(items).size === items.length, 'workoutIds must be unique')
      .optional()
      .describe(
        'Optional existing Trainingload.ai primary-plan workout IDs to push directly without re-sending workoutText.',
      ),
    workouts: z
      .array(planSyncWorkoutInputSchema)
      .min(1)
      .max(30)
      .refine(
        (items) => new Set(items.map((item) => item.clientWorkoutKey)).size === items.length,
        'clientWorkoutKey must be unique across workouts',
      )
      .optional()
      .describe(
        'Optional inline workouts to persist into the single primary plan and push to connected platforms.',
      ),
    conflictPolicy: planSyncConflictPolicySchema.default('fail'),
    acceptDegraded: z
      .boolean()
      .default(false)
      .describe(
        'Set true only after reviewing degraded warnings from preview_workouts and confirming the user accepts minor platform approximations.',
      ),
  })
  .strict()
  .refine(
    (value) =>
      Boolean(value.workouts?.length || value.workoutIds?.length) &&
      (value.workouts?.length ?? 0) + (value.workoutIds?.length ?? 0) <= 30,
    'Provide at least one workout in workouts or workoutIds (at most 30 combined)',
  );

export const withdrawWorkoutsInputSchema = z
  .object({
    idempotencyKey: z
      .string()
      .trim()
      .min(8)
      .max(128)
      .describe('Caller-supplied idempotency key for safe retries.'),
    workoutIds: z
      .array(z.string().trim().min(1).max(128))
      .min(1)
      .max(30)
      .refine((items) => new Set(items).size === items.length, 'workoutIds must be unique'),
    providers: z
      .array(planSyncProviderSchema)
      .min(1)
      .max(PLAN_SYNC_PROVIDERS.length)
      .refine((items) => new Set(items).size === items.length, 'providers must be unique')
      .optional()
      .describe('Optional subset of platforms to withdraw from. Omit to withdraw from all synced platforms.'),
    deleteLocal: z
      .boolean()
      .default(false)
      .describe('Also remove the local uncompleted Trainingload.ai workout after remote withdrawal succeeds or is queued.'),
  })
  .strict();

export const getPlanSyncStatusInputSchema = z
  .object({
    workoutIds: z
      .array(z.string().trim().min(1).max(128))
      .min(1)
      .max(30)
      .optional(),
    deliveryIds: z
      .array(z.string().trim().min(1).max(128))
      .min(1)
      .max(30)
      .optional(),
    provider: planSyncProviderSchema.optional(),
  })
  .strict()
  .refine(
    (value) => Boolean(value.workoutIds?.length || value.deliveryIds?.length),
    'Provide at least one workoutId or deliveryId',
  );

export type PlanSyncErrorCategory = z.infer<typeof planSyncErrorCategorySchema>;
export type PlanSyncAgentNextAction = z.infer<typeof planSyncAgentNextActionSchema>;
export type PlanSyncConflict = z.infer<typeof planSyncConflictSchema>;
export type PlanSyncError = z.infer<typeof planSyncErrorSchema>;
export type PlanSyncWarning = z.infer<typeof planSyncWarningSchema>;
export type PlanSyncWorkoutInput = z.infer<typeof planSyncWorkoutInputSchema>;
export type PlanSyncItemResult = z.infer<typeof planSyncItemResultSchema>;
export type PlanSyncEnvelope = z.infer<typeof planSyncEnvelopeSchema>;
export type PlanSyncPlatformCapabilities = z.infer<
  typeof planSyncPlatformCapabilitiesSchema
>;

export function summarizePlanSyncItems(
  items: PlanSyncItemResult[],
): PlanSyncEnvelope {
  const enrichedItems = items.map((item) => ({
    ...item,
    scheduledWeekday:
      item.scheduledWeekday !== undefined
        ? item.scheduledWeekday
        : weekdayNameForYmd(item.scheduledDate),
  }));
  let succeeded = 0;
  let queued = 0;
  let skipped = 0;
  let failed = 0;
  for (const item of enrichedItems) {
    if (item.status === 'valid' || item.status === 'synced' || item.status === 'deleted') {
      succeeded += 1;
    } else if (item.status === 'queued' || item.status === 'sending') {
      queued += 1;
    } else if (item.status === 'skipped') {
      skipped += 1;
    } else {
      failed += 1;
    }
  }
  const positive = succeeded + queued + skipped;
  const status =
    failed === 0
      ? 'succeeded'
      : positive > 0
        ? 'partial_success'
        : 'failed';
  return {
    status,
    summary: {
      total: enrichedItems.length,
      succeeded,
      queued,
      skipped,
      failed,
    },
    items: enrichedItems,
  };
}
