import type { Prisma } from '@prisma/client';

/** A future profile edit must not shift today's calendar or delivery window. */
export function effectiveTimezoneQuery(userId: string, at = new Date()) {
  return {
    where: { userId, type: 'TIMEZONE', effectiveDate: { lte: at } },
    orderBy: [{ effectiveDate: 'desc' }, { createdAt: 'desc' }],
    select: { value: true },
  } satisfies Prisma.UserBodyMetricFindFirstArgs;
}
