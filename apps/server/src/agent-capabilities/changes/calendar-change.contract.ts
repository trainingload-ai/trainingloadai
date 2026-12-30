import { z } from 'zod';
import {
  PLAN_SYNC_PROVIDERS,
  planSyncWorkoutInputSchema,
} from '../plan-sync/plan-sync.contract';
import { changeOutput } from './memory-change.contract';
import {
  deliveryChangeOutput,
  deliveryReceiptItemOutput,
} from './delivery-change.contract';

const date = z
  .string()
  .date()
  .refine((day) => day >= '1900-01-01' && day <= '9998-12-31');

const workoutId = z
  .string()
  .regex(/^workout:[A-Za-z0-9_-]{1,128}$/)
  .describe('Typed primary-plan workout ID from read_calendar.');

const workout = planSyncWorkoutInputSchema.pick({
  name: true,
  sportType: true,
  workoutText: true,
  options: true,
});

const markerType = z.enum([
  'REST',
  'SICK',
  'INJURED',
  'VACATION',
  'AVAILABILITY',
  'NOTE',
]);

export const calendarEditItem = z.union([
  z.strictObject({
    type: z.literal('move'),
    workoutId,
    expectedRevision: z.number().int().positive().max(2147483647),
    toDate: date,
  }),
  z.strictObject({
    type: z.literal('update'),
    workoutId,
    expectedRevision: z.number().int().positive().max(2147483647),
    workout,
  }),
  z.strictObject({
    type: z.literal('add'),
    clientWorkoutKey: planSyncWorkoutInputSchema.shape.clientWorkoutKey,
    toDate: date,
    workout,
  }),
  z.strictObject({
    type: z.literal('delete'),
    workoutId,
    expectedRevision: z.number().int().positive().max(2147483647),
  }),
  z.strictObject({
    type: z.literal('marker'),
    date,
    expectedType: markerType.nullable(),
    nextType: markerType.nullable(),
    note: z.string().max(240).nullable().optional(),
  }),
]);

const targetId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);

export const calendarDeliveryIntent = z.union([
  z.strictObject({
    mode: z.literal('local'),
    targets: z.array(targetId).max(0).optional(),
  }),
  z.strictObject({
    mode: z.literal('only'),
    targets: z.array(targetId).min(1).max(PLAN_SYNC_PROVIDERS.length),
  }),
]);

export const calendarEditPayload = z.strictObject({
  edits: z.array(calendarEditItem).min(1).max(12),
  delivery: calendarDeliveryIntent,
});

export const calendarProposeInput = calendarEditPayload.extend({
  requestKey: z
    .string()
    .min(1)
    .max(128)
    .regex(/^[a-zA-Z0-9._:-]+$/),
  previewDigest: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
});

export type CalendarProposeInput = z.infer<typeof calendarProposeInput>;
export type CalendarEditPayload = z.infer<typeof calendarEditPayload>;
export type CalendarEditItem = z.infer<typeof calendarEditItem>;

export function calendarProposeInputScopes(
  input: Record<string, unknown>,
): string[] {
  const scopes: string[] = [];
  const edits = Array.isArray(input.edits) ? input.edits : [];
  if (
    edits.some(
      (item) =>
        item &&
        typeof item === 'object' &&
        (item as { type?: unknown }).type === 'marker',
    )
  ) {
    scopes.push('memory:read');
  }
  const delivery = input.delivery as { mode?: unknown } | undefined;
  if (delivery?.mode === 'only') {
    scopes.push('profile:read', 'delivery:propose');
  }
  return scopes;
}

export const calendarReceiptOutput = z.strictObject({
  id: z.string(),
  appliedAt: z.string(),
  planId: z.string().nullable(),
  deliveryMode: z.enum(['local', 'only']),
  changedWorkoutCount: z.number().int().nonnegative(),
  addedWorkoutCount: z.number().int().nonnegative(),
  deletedWorkoutCount: z.number().int().nonnegative().optional(),
  markerChangeCount: z.number().int().nonnegative(),
  workouts: z.array(
    z.strictObject({
      workoutId: z.string(),
      sourceWorkoutId: z.string().nullable(),
      clientWorkoutKey: z.string().nullable(),
      scheduledDate: date,
      revision: z.number().int().nonnegative(),
    }),
  ),
  markers: z.array(
    z.strictObject({
      date,
      beforeType: markerType.nullable(),
      afterType: markerType.nullable(),
    }),
  ),
  pendingDeliveryCount: z.number().int().nonnegative(),
  deliveries: z.array(deliveryReceiptItemOutput).optional(),
});

export const calendarChangeOutput = z.strictObject({
  kind: z.literal('calendar'),
  changeId: z.string().uuid(),
  status: z.enum(['pending', 'rejected', 'expired', 'stale', 'applied']),
  deliveryMode: z.enum(['local', 'only']),
  editCount: z.number().int().positive(),
  previewDigest: z.string().regex(/^[0-9a-f]{64}$/),
  expiresAt: z.string().optional(),
  reviewUrl: z.string().optional(),
  warnings: z.array(z.string()),
  receipt: calendarReceiptOutput.optional(),
});

export const unifiedChangeStatusOutput = z.union([
  changeOutput,
  calendarChangeOutput,
  deliveryChangeOutput,
]);

export type CalendarChangeReceipt = z.infer<typeof calendarReceiptOutput>;
