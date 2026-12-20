import { createHash } from 'node:crypto';
import { McpCursorService } from './mcp-cursor.service';
import { CapabilityError } from './capability.types';
import type { PlanQueryService } from '@/api/plan/application/plan-query.service';
import { z } from 'zod';
import type { AgentCapabilityExecutionContext } from './capability.types';
import { readPermissions } from './read-permissions';

const day = z.string().date();
const ids = z.array(z.string());
const count = z.number().int().nonnegative();
export const reviewRange = z
  .object({ from: day, through: day })
  .strict()
  .refine(
    ({ from, through }) =>
      through >= from &&
      Date.parse(through) - Date.parse(from) < 366 * 86400000,
    'Use an ordered range of at most 366 calendar days.',
  );
export const reviewInput = z
  .object({
    period: z.union([z.object({ weekOf: day }).strict(), reviewRange]),
    cursor: z.string().min(1).max(512).optional(),
    compare: z.literal('previous_elapsed').optional(),
    sport: z
      .enum(['RUN', 'CYCLING', 'SWIM', 'STRETCHING', 'STRENGTH', 'UNKNOWN'])
      .optional(),
  })
  .strict();

export const reviewOutput = z
  .object({
    asOf: z.string(),
    timezone: z.string(),
    range: z.object({ from: day, through: day }).strict(),
    observedThrough: z.string(),
    activities: z
      .object({
        count,
        durationMinutes: z.number(),
        ids,
        source: z.literal('ready_activities'),
        lastStart: z.string().nullable(),
      })
      .strict(),
    comparison: z
      .object({
        previousMinutes: z.number(),
        deltaMinutes: z.number().nullable(),
      })
      .strict()
      .optional(),
    load: z
      .object({
        total: z.number().nullable(),
        unit: z.literal('training_load'),
        coveredActivities: count,
        totalActivities: count,
      })
      .strict()
      .optional(),
    plan: z
      .object({
        evidenceCounts: z
          .object({
            linked: count,
            manual: count,
            skipped: count,
            missed: count,
            unknown: count,
            future: count,
            movedPlaceholder: count,
            independent: count,
          })
          .strict()
          .optional(),
        hasPlan: z.boolean(),
        completed: count,
        assessableDue: count,
        completionRate: z.number().nullable(),
        linked: ids,
        manual: ids,
        skipped: ids,
        missed: ids,
        unknown: ids,
        future: ids,
        movedPlaceholder: ids,
        independent: ids,
      })
      .strict()
      .optional(),
    limitations: z.array(z.string()),
    nextCursor: z.string().nullable(),
  })
  .strict();

const groups = [
  'linked',
  'manual',
  'skipped',
  'missed',
  'unknown',
  'future',
  'movedPlaceholder',
  'independent',
] as const;
const cursorService = new McpCursorService();
function reset() {
  return new CapabilityError(
    'RESET_REQUIRED',
    'Training data, filters or access changed. Read again without the cursor.',
  );
}

export async function reviewTraining(
  plans: PlanQueryService,
  context: AgentCapabilityExecutionContext,
  input: z.infer<typeof reviewInput>,
) {
  const { training, plan } = readPermissions(context.scopes);
  const { cursor, ...filters } = input;
  const subject = JSON.stringify([
    context.userId,
    context.clientId,
    context.authMethod,
    context.credentialVersion,
    [...context.scopes].sort(),
    filters,
  ]);
  let at = Date.now(),
    start = 0,
    priorDigest: string | undefined;
  if (cursor) {
    try {
      const state = cursorService.decodeState(cursor, 'review', subject);
      if (!state.snapshot) throw reset();
      at = state.snapshot.at;
      start = state.offset;
      priorDigest = state.snapshot.digest;
    } catch {
      throw reset();
    }
  }
  const report = await plans.reviewTraining(context.userId, {
    period: filters.period,
    compare: filters.compare,
    sport: filters.sport,
    training,
    plan,
    asOf: new Date(at),
  });
  const {
    asOf,
    timezone,
    range,
    observedThrough,
    activities,
    comparison,
    limitations,
  } = report;
  const page: z.infer<typeof reviewOutput> = {
    asOf,
    timezone,
    range,
    observedThrough,
    activities,
    comparison,
    limitations,
    ...(training ? { load: report.load } : {}),
    ...(plan ? { plan: report.plan } : {}),
    nextCursor: null,
  };
  const content = JSON.stringify(page);
  if (!cursor && Buffer.byteLength(content) <= 8192) return page;
  const digest = createHash('sha256')
    .update(subject)
    .update(content)
    .digest('base64url');
  if (cursor && priorDigest !== digest) throw reset();
  const chunk = (offset: number) =>
    cursorService.encode('review', subject, offset, { at, digest });
  // Only page evidence identifiers. Every page keeps the complete totals.
  const data: { target: string[]; values: string[] }[] = [];
  const bucket = (values: string[]) => {
    const target: string[] = [];
    data.push({ target, values });
    return target;
  };
  page.activities.ids = bucket(activities.ids);
  if (page.plan) {
    page.plan.evidenceCounts = Object.fromEntries(
      groups.map((g) => [g, page.plan![g].length]),
    ) as Record<(typeof groups)[number], number>;
    for (const group of groups) page.plan[group] = bucket(page.plan[group]);
  }
  const total = data.reduce((n, part) => n + part.values.length, 0);
  page.nextCursor = chunk(total);
  let budget = 8192 - Buffer.byteLength(JSON.stringify(page));
  let index = 0;
  outer: for (const { target, values } of data) {
    for (const id of values) {
      if (index < start) {
        index++;
        continue;
      }
      const bytes =
        Buffer.byteLength(JSON.stringify(id)) + (target.length ? 1 : 0);
      if (bytes > budget) break outer;
      target.push(id);
      index++;
      budget -= bytes;
    }
  }
  if (index <= start)
    throw new CapabilityError(
      'OUTPUT_BUDGET_EXCEEDED',
      'A training identifier exceeds the page budget.',
    );
  page.nextCursor = index === total ? null : chunk(index);
  return page;
}
