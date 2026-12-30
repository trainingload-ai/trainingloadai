import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { isSelfHostModeEnabled } from '@/utils/config-number.util';

const TRANSIENT_WRITE_CONFLICT_RE =
  /write conflict or a deadlock|could not serialize access|deadlock detected/i;

export function isTransientPrismaWriteConflictMessage(
  message: string,
): boolean {
  return TRANSIENT_WRITE_CONFLICT_RE.test(message);
}

export function formatPrismaLogEvent(
  event: Pick<Prisma.LogEvent, 'message' | 'target'>,
): string {
  const singleLine = event.message
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const target = event.target?.trim();
  return target ? `[${target}] ${singleLine}` : singleLine;
}

export function buildPrismaClientOptions(
  nodeEnv = process.env.NODE_ENV,
): Prisma.PrismaClientOptions {
  return {
    log: [
      { emit: 'event', level: 'warn' },
      { emit: 'event', level: 'error' },
    ],
    errorFormat: nodeEnv === 'production' ? 'minimal' : 'pretty',
  };
}

@Injectable()
export class PrismaService
  extends PrismaClient<Prisma.PrismaClientOptions, 'warn' | 'error'>
  implements OnModuleInit
{
  private readonly logger = new Logger('Prisma');

  constructor() {
    super(buildPrismaClientOptions());
    this.$on('warn', (event) => {
      this.logger.warn(formatPrismaLogEvent(event));
    });
    this.$on('error', (event) => {
      const formatted = formatPrismaLogEvent(event);
      if (isTransientPrismaWriteConflictMessage(event.message)) {
        this.logger.warn(formatted);
      } else {
        this.logger.error(formatted);
      }
    });
    this.$extends({
      model: {
        point: {},
      },
    });
  }
  async onModuleInit() {
    await this.$connect();
    if (isSelfHostModeEnabled()) {
      const [state] = await this.$queryRaw<Array<{core: string | null; managed: string | null; singleOwner: boolean}>>`
        SELECT to_regclass('public._trainingload_core_migrations')::text AS core,
          to_regclass('public._prisma_migrations')::text AS managed,
          EXISTS(SELECT 1 FROM pg_indexes WHERE schemaname='public' AND indexname='t_user_single_owner_key') AS "singleOwner"
      `;
      if (!state?.core || state.managed || !state.singleOwner) {
        await this.$disconnect();
        throw Object.assign(new Error('SELF_HOST_DATABASE_LINEAGE_MISMATCH: apply the independent Core migrations before starting Self-host'),
          {code:'SELF_HOST_DATABASE_LINEAGE_MISMATCH'});
      }
    }
  }
}
