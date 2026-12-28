import { PrismaClient } from '@prisma/client';
import { findLatestUserTimezone } from '@/api/user/persistence/user-identity.repository';
import {
  parseVirtualTimezoneBackfillArgs,
  runVirtualActivityTimezoneBackfill,
  type VirtualTimezoneBackfillDb,
} from './backfill-virtual-activity-timezones';

async function main() {
  const args = parseVirtualTimezoneBackfillArgs(process.argv.slice(2));
  const prisma = new PrismaClient();
  try {
    const report = await runVirtualActivityTimezoneBackfill({
      db: prisma as unknown as VirtualTimezoneBackfillDb,
      resolveAthleteTimezone: (userId) =>
        findLatestUserTimezone(prisma, userId),
      apply: args.apply,
      batchSize: args.batchSize,
      sampleLimit: args.sampleLimit,
      userId: args.userId,
    });
    console.log(JSON.stringify({ ok: true, ...report }, null, 2));
  } finally {
    await prisma.$disconnect();
  }
}

void main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(
    JSON.stringify({
      ok: false,
      error: {
        code: /^[A-Z][A-Z0-9_]+$/.test(message)
          ? message
          : 'VIRTUAL_TIMEZONE_BACKFILL_FAILED',
      },
    }),
  );
  process.exitCode = 1;
});
