import { z } from 'zod';

export const UPDATE_SECTIONS = [
  'activity',
  'load',
  'plan',
  'health',
  'memory',
  'competition',
  'delivery',
] as const;

export type UpdateSection = (typeof UPDATE_SECTIONS)[number];

export const UPDATE_SECTION_SCOPES: Record<UpdateSection, readonly string[]> = {
  activity: ['activity:read'],
  load: ['training:read'],
  plan: ['plan:read'],
  health: ['health:read'],
  memory: ['memory:read'],
  competition: ['competition:read'],
  delivery: ['plan:read', 'profile:read'],
};

const updateSectionSchema = z.enum(UPDATE_SECTIONS);
const cursorSchema = z
  .string()
  .min(1)
  .max(2048)
  .regex(/^[^\u0000-\u001f\u007f]+$/)
  .optional();

export const updatesLaunchInput = z
  .strictObject({
    cursor: cursorSchema,
    since: z.string().datetime({ offset: true }).optional(),
    sections: z
      .array(updateSectionSchema)
      .min(1)
      .max(UPDATE_SECTIONS.length)
      .refine((values) => new Set(values).size === values.length, {
        message: 'Do not repeat sections.',
      })
      .optional(),
    limit: z.number().int().min(1).max(50).optional(),
  })
  .refine((value) => !(value.cursor && value.since), {
    message: 'Specify either cursor or since, not both.',
  });

export type UpdatesLaunchInput = z.infer<typeof updatesLaunchInput>;

export const updateSummarySchema = z.strictObject({
  date: z.string().nullable().optional(),
  sportType: z.string().nullable().optional(),
  status: z.string().nullable().optional(),
  revision: z.number().int().nullable().optional(),
  metricType: z.string().nullable().optional(),
  provider: z.string().nullable().optional(),
  workoutId: z.string().nullable().optional(),
  syncState: z.string().nullable().optional(),
  markerType: z.string().nullable().optional(),
  version: z.number().int().nullable().optional(),
  semanticVersion: z.number().int().nullable().optional(),
});

export const updateItemSchema = z.strictObject({
  eventId: z.string(),
  seq: z.number().int().nonnegative(),
  section: updateSectionSchema,
  entityType: z.string(),
  entityId: z.string(),
  changeType: z.enum([
    'created',
    'updated',
    'recomputed',
    'deleted',
    'withdrawn',
  ]),
  occurredAt: z.string().nullable(),
  committedAt: z.string(),
  lateArrival: z.boolean(),
  summary: updateSummarySchema.nullable(),
});

export const updatesLaunchOutput = z.strictObject({
  asOf: z.string(),
  timezone: z.string(),
  mode: z.enum(['cursor', 'window']),
  since: z.string().nullable(),
  coverage: z.enum(['COMPLETE', 'PARTIAL']),
  resyncRange: z
    .strictObject({
      from: z.string().date(),
      through: z.string().date(),
    })
    .nullable(),
  included: z.array(updateSectionSchema),
  omitted: z.array(
    z.strictObject({
      section: updateSectionSchema,
      reason: z.literal('MISSING_SCOPE'),
      scopes: z.array(z.string()),
    }),
  ),
  limitations: z.array(z.string()),
  items: z.array(updateItemSchema),
  nextCursor: z.string().nullable(),
  checkpointCursor: z.string().nullable(),
});

export type UpdatesLaunchOutput = z.infer<typeof updatesLaunchOutput>;

export function updatesAccess(
  input: Pick<UpdatesLaunchInput, 'sections'>,
  granted: readonly string[],
) {
  const requested = input.sections ?? [...UPDATE_SECTIONS];
  const included: UpdateSection[] = [];
  const omitted: Array<{
    section: UpdateSection;
    reason: 'MISSING_SCOPE';
    scopes: string[];
  }> = [];

  for (const section of requested) {
    const missing = UPDATE_SECTION_SCOPES[section].filter(
      (scope) => !granted.includes(scope),
    );
    if (missing.length === 0) {
      included.push(section);
    } else {
      omitted.push({
        section,
        reason: 'MISSING_SCOPE',
        scopes: [...missing],
      });
    }
  }
  return { included, omitted };
}

export function updatesInputScopes(
  input: Record<string, unknown>,
  granted: readonly string[],
): readonly string[] {
  const parsed = updatesLaunchInput.safeParse(input);
  if (!parsed.success) return [];
  const { included, omitted } = updatesAccess(parsed.data, granted);
  return included.length ? [] : (omitted[0]?.scopes ?? []);
}
