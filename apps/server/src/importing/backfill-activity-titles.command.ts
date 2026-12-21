import { PrismaClient } from '@prisma/client';
import {
  parseBackfillCliArgs,
  runActivityTitleBackfill,
  type ActivityTitleBackfillDb,
} from './backfill-activity-titles';

async function main() {
  const args = parseBackfillCliArgs(process.argv.slice(2));
  const prisma = new PrismaClient();
  try {
    const report = await runActivityTitleBackfill({
      db: prisma as unknown as ActivityTitleBackfillDb,
      apply: args.apply,
      batchSize: args.batchSize,
      sampleLimit: args.sampleLimit,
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
          : 'ACTIVITY_TITLE_BACKFILL_FAILED',
      },
    }),
  );
  process.exitCode = 1;
});
