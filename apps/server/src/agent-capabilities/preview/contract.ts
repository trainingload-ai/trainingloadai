import { z } from "zod";
import { reviewInput } from "../training-review";
import {
  PLAN_SYNC_PROVIDERS,
  planSyncWorkoutInputSchema,
  planSyncProviderSchema,
} from "../plan-sync/plan-sync.contract";

const date = z
  .string()
  .date()
  .refine((day) => day >= "1900-01-01" && day <= "9998-12-31");
const source = {
  workoutId: z.string().regex(/^(workout|independent):[A-Za-z0-9_-]{1,128}$/),
  expectedRevision: z.number().int().positive().max(2147483647),
};
const workout = planSyncWorkoutInputSchema.pick({
  name: true,
  sportType: true,
  workoutText: true,
  options: true,
});
const edit = z.union([
  z.strictObject({ type: z.literal("move"), ...source, toDate: date }),
  z.strictObject({
    type: z.literal("move"),
    fromDate: date,
    name: workout.shape.name.optional(),
    toDate: date,
  }),
  z.strictObject({
    type: z.literal("add"),
    clientWorkoutKey: planSyncWorkoutInputSchema.shape.clientWorkoutKey,
    toDate: date,
    workout,
  }),
  z.strictObject({ type: z.literal("update"), ...source, workout }),
  z.strictObject({ type: z.literal("delete"), ...source }),
]);
const target = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const digest = z.string().regex(/^[0-9a-f]{64}$/);
export const previewInput = z.strictObject({
  edits: z.array(edit).min(1).max(12),
  delivery: z
    .union([
      z.strictObject({
        mode: z.literal("local"),
        targets: z.array(target).max(0).optional(),
      }),
      z.strictObject({
        mode: z.literal("only"),
        targets: z.array(target).max(PLAN_SYNC_PROVIDERS.length).optional(),
      }),
    ])
    .optional(),
  baseline: digest.optional(),
  cursor: reviewInput.shape.cursor,
});
export type PreviewInput = z.infer<typeof previewInput>;
const text = z.string(),
  index = z.number().int().nonnegative();
const prescription = {
  date: date.nullable(),
  name: text.nullable(),
  sportType: text,
  durationSeconds: z.number().nullable(),
};
const course = z.strictObject({
  ...prescription,
  itemId: text,
  revision: index,
  origin: z.enum(["TRAININGLOADAI", "EXTERNAL_AI", "THIRD_PARTY"]),
  readOnly: z.boolean(),
  status: text,
  sessionIndex: index,
});
const editResult = z.strictObject({
  section: z.literal("edit"),
  index,
  type: z.enum(["move", "add", "update", "delete"]),
  clientWorkoutKey: text.optional(),
  before: course.nullable(),
  after: z.strictObject(prescription).nullable(),
  calendarValid: z.boolean(),
  canSubmit: z.boolean(),
  blockers: z.array(text),
  warnings: z.array(text),
});
export const previewOutput = z.strictObject({
  today: date,
  timezone: text,
  baseline: digest,
  calendarValid: z.boolean(),
  canSubmit: z.boolean(),
  blockers: z.array(text),
  warnings: z.array(text),
  delivery: z.enum(["unspecified", "local", "only"]),
  limitations: z.array(text),
  nextStep: text,
  totalItems: index,
  nextCursor: text.nullable(),
  items: z.array(
    z.union([
      editResult,
      z.strictObject({
        section: z.enum(["candidate", "neighbor"]),
        index,
        workout: course,
      }),
      z.strictObject({
        section: z.literal("unpaired"),
        index,
        activityId: text,
        link: text,
      }),
      z.strictObject({
        section: z.literal("platform"),
        index,
        targetId: target,
        provider: planSyncProviderSchema,
        region: text,
        status: text,
        automatic: z.boolean(),
        mapped: z.boolean(),
        selected: z.boolean(),
        inFlight: z.boolean(),
        impact: text,
        compatibility: text.nullable(),
        blockers: z.array(text),
      }),
      z.strictObject({
        section: z.literal("difference"),
        index,
        targetId: target,
        code: text,
        path: text,
        severity: z.enum(["ERROR", "WARNING"]),
        original: text.nullable(),
        converted: text.nullable(),
      }),
    ]),
  ),
});
export type PreviewItem = z.infer<typeof previewOutput>["items"][number];
