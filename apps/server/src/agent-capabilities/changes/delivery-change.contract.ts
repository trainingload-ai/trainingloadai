import { z } from 'zod';
import {
  PLAN_SYNC_PROVIDERS,
  planSyncProviderSchema,
} from '../plan-sync/plan-sync.contract';

const typedWorkoutId = z
  .string()
  .regex(/^workout:[A-Za-z0-9_-]{1,128}$/)
  .describe('Typed primary-plan workout ID from read_calendar.');

const connectionTargetId = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,128}$/)
  .refine(
    (value) =>
      !(PLAN_SYNC_PROVIDERS as readonly string[]).includes(
        value.toLowerCase(),
      ),
    {
      message:
        'Targets must be exact connection IDs from get_connection_status / preview_workouts, never bare provider names.',
    },
  )
  .describe('Exact third-party connection ID (never a bare provider name).');

export const deliveryProviderSchema = planSyncProviderSchema;

export const deliveryTargetStatusSchema = z.enum([
  'pending',
  'queued',
  'accepted',
  'failed',
  'unknown',
  'withdrawn',
]);

export const deliveryActionSchema = z.enum(['send', 'withdraw']);

export const deliveryProposePayload = z
  .strictObject({
    workoutIds: z.array(typedWorkoutId).min(1).max(12),
    revisions: z.array(z.number().int().positive().max(2147483647)).min(1).max(12),
    targets: z
      .array(connectionTargetId)
      .min(1)
      .max(PLAN_SYNC_PROVIDERS.length),
    action: deliveryActionSchema,
  })
  .refine((data) => data.workoutIds.length === data.revisions.length, {
    message: 'revisions must have the exact same length as workoutIds.',
    path: ['revisions'],
  })
  .refine((data) => new Set(data.workoutIds).size === data.workoutIds.length, {
    message: 'workoutIds must not contain duplicates.',
    path: ['workoutIds'],
  })
  .refine((data) => new Set(data.targets).size === data.targets.length, {
    message: 'targets must not contain duplicate connection IDs.',
    path: ['targets'],
  });

export const deliveryProposeInput = z
  .strictObject({
    workoutIds: z.array(typedWorkoutId).min(1).max(12),
    revisions: z.array(z.number().int().positive().max(2147483647)).min(1).max(12),
    targets: z
      .array(connectionTargetId)
      .min(1)
      .max(PLAN_SYNC_PROVIDERS.length),
    action: deliveryActionSchema,
    requestKey: z
      .string()
      .min(1)
      .max(128)
      .regex(/^[a-zA-Z0-9._:-]+$/),
  })
  .refine((data) => data.workoutIds.length === data.revisions.length, {
    message: 'revisions must have the exact same length as workoutIds.',
    path: ['revisions'],
  })
  .refine((data) => new Set(data.workoutIds).size === data.workoutIds.length, {
    message: 'workoutIds must not contain duplicates.',
    path: ['workoutIds'],
  })
  .refine((data) => new Set(data.targets).size === data.targets.length, {
    message: 'targets must not contain duplicate connection IDs.',
    path: ['targets'],
  });

export type DeliveryProposeInput = z.infer<typeof deliveryProposeInput>;
export type DeliveryProposePayload = z.infer<typeof deliveryProposePayload>;
export type DeliveryTargetStatus = z.infer<typeof deliveryTargetStatusSchema>;
export type DeliveryAction = z.infer<typeof deliveryActionSchema>;

export const deliveryStatusInput = z
  .strictObject({
    workoutIds: z.array(typedWorkoutId).min(1).max(20).optional(),
    deliveryIds: z.array(z.string().uuid()).min(1).max(20).optional(),
    provider: deliveryProviderSchema.optional(),
  })
  .refine(
    (data) =>
      Boolean(data.workoutIds?.length) || Boolean(data.deliveryIds?.length),
    {
      message: 'Provide at least one workoutId or deliveryId.',
    },
  );

export type DeliveryStatusInput = z.infer<typeof deliveryStatusInput>;

export const deliveryReceiptItemOutput = z.strictObject({
  deliveryId: z.string().uuid(),
  changeId: z.string().uuid(),
  workoutId: z.string(),
  workoutRevision: z.number().int().nonnegative(),
  connectionId: z.string(),
  provider: deliveryProviderSchema,
  action: deliveryActionSchema,
  status: deliveryTargetStatusSchema,
  externalId: z.string().nullable(),
  providerDeliveryId: z.string().nullable(),
  errorCode: z.string().nullable(),
  errorCategory: z.string().nullable(),
  errorMessage: z.string().nullable(),
  retryable: z.boolean(),
  retryAfterSeconds: z.number().int().positive().nullable(),
  needsReauth: z.boolean(),
  deviceDeliveryConfirmed: z.boolean(),
  updatedAt: z.string(),
});

export type DeliveryReceiptItem = z.infer<typeof deliveryReceiptItemOutput>;

export const deliveryStatusSummaryOutput = z.strictObject({
  total: z.number().int().nonnegative(),
  pending: z.number().int().nonnegative(),
  queued: z.number().int().nonnegative(),
  accepted: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  unknown: z.number().int().nonnegative(),
  withdrawn: z.number().int().nonnegative(),
});

export type DeliveryStatusSummary = z.infer<typeof deliveryStatusSummaryOutput>;

export const deliveryReceiptOutput = z.strictObject({
  id: z.string(),
  appliedAt: z.string(),
  action: deliveryActionSchema,
  deliveries: z.array(deliveryReceiptItemOutput),
  summary: deliveryStatusSummaryOutput,
  deviceConfirmationNote: z.string(),
});

export type DeliveryChangeReceipt = z.infer<typeof deliveryReceiptOutput>;

export const deliveryChangeOutput = z.strictObject({
  kind: z.literal('delivery'),
  changeId: z.string().uuid(),
  action: deliveryActionSchema,
  status: z.enum(['pending', 'rejected', 'expired', 'stale', 'applied']),
  workoutCount: z.number().int().positive(),
  targetCount: z.number().int().positive(),
  reviewUrl: z.string().optional(),
  expiresAt: z.string().optional(),
  warnings: z.array(z.string()),
  receipt: deliveryReceiptOutput.optional(),
});

export const deliveryStatusOutput = z.strictObject({
  items: z.array(deliveryReceiptItemOutput),
  summary: deliveryStatusSummaryOutput,
  deviceConfirmationNote: z.string(),
});

export const DEVICE_CONFIRMATION_NOTE =
  'Platform acceptance means the external platform accepted the workout request; it does not confirm receipt on a watch or head unit without independent device sync evidence.';

export function summarizeDeliveryStatuses(
  items: readonly DeliveryReceiptItem[],
): DeliveryStatusSummary {
  const summary: DeliveryStatusSummary = {
    total: items.length,
    pending: 0,
    queued: 0,
    accepted: 0,
    failed: 0,
    unknown: 0,
    withdrawn: 0,
  };
  for (const item of items) {
    summary[item.status] += 1;
  }
  return summary;
}
