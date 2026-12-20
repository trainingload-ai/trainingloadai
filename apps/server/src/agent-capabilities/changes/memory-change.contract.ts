import { z } from 'zod';

const line = z
  .string()
  .min(1)
  .max(1000)
  .regex(
    /^[^\r\n\u0000-\u001f\u007f-\u009f\u200e\u200f\u2028-\u202e\u2066-\u2069]+$/u,
  )
  .refine((value) => !/[\ud800-\udfff]/u.test(value) && !!value.trim());
const timing = z
  .object({
    validUntil: z.string().datetime({ offset: true }).optional(),
    reviewAfter: z.string().datetime({ offset: true }).optional(),
  })
  .strict()
  .describe('Replaces both dates on this line. Use {} to remove timing.');
export const editInput = z
  .object({
    baseVersion: z.number().int().positive().max(2147483647),
    sectionId: line
      .refine((s) => s.length <= 256)
      .describe('Unique ATX heading text, without the # prefix.'),
    patch: z.discriminatedUnion('op', [
      z
        .object({
          op: z.literal('append'),
          after: line,
          timing: timing.optional(),
        })
        .strict(),
      z
        .object({
          op: z.literal('replace'),
          before: line,
          after: line,
          timing: timing.optional(),
        })
        .strict(),
      z.object({ op: z.literal('delete'), before: line }).strict(),
      z.object({ op: z.literal('timing'), before: line, timing }).strict(),
    ]),
  })
  .strict();
export const proposeInput = editInput.extend({
  requestKey: z
    .string()
    .min(1)
    .max(128)
    .regex(/^[a-zA-Z0-9._:-]+$/),
});
export const statusInput = z.object({ changeId: z.string().uuid() }).strict();
export const changeOutput = statusInput.extend({
  status: z.enum(['pending', 'rejected', 'expired', 'stale', 'applied']),
  operation: z.enum(['append', 'replace', 'delete', 'timing']),
  baseVersion: z.number().int(),
  expiresAt: z.string().optional(),
  reviewUrl: z.string().optional(),
  receipt: z
    .object({
      id: z.string(),
      version: z.number().int(),
      appliedAt: z.string(),
    })
    .optional(),
});
export type MemoryRequest = z.infer<typeof proposeInput>;
