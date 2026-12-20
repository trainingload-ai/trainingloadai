import { Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '@/prisma/prisma.service';
import { CapabilityError } from './capability.types';
import { prismaPhysicalTable } from './prisma-physical-table';
import type {
  CapabilityAdmissionLease,
  CapabilityAdmissionStore,
  CapabilityConcurrencyLimits,
  CapabilityRateWindowConfig,
} from './ports/agent-capabilities-extensions.port';

const SEAT_TTL_MS = 30_000;
const SEAT_RENEWAL_MS = 10_000;

/**
 * Shared PostgreSQL admission store used in multi-instance Cloud and Docker
 * PostgreSQL deployments. Uses advisory transaction lock + seat table.
 */
export class PostgresCapabilityAdmissionStore
  implements CapabilityAdmissionStore
{
  private readonly logger = new Logger(PostgresCapabilityAdmissionStore.name);

  constructor(private readonly prisma: PrismaService) {}

  async admit(
    subject: string,
    toolName: string,
    rates: Map<string, CapabilityRateWindowConfig>,
    limits: CapabilityConcurrencyLimits,
  ): Promise<CapabilityAdmissionLease> {
    const seatId = randomUUID();
    const rateWindowTable = prismaPhysicalTable(
      'AgentCapabilityRateWindow',
      't_agent_capability_rate_window',
    );
    const seatTable = prismaPhysicalTable(
      'AgentCapabilitySeat',
      't_agent_capability_seat',
    );
    const result = await this.prisma
      .$transaction(
        async (tx) => {
          // All dimensions are checked and claimed together. Keep the shared
          // admission lock inside this short transaction and bound lock contention.
          await tx.$executeRaw`SET LOCAL lock_timeout = '500ms'`;
          await tx.$executeRaw`SET LOCAL statement_timeout = '1s'`;
          await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended('managed:agent-capability:admission', 0))::text`;
          const [{ now }] = await tx.$queryRaw<
            Array<{ now: Date }>
          >`SELECT clock_timestamp() AS now`;
          await tx.$executeRaw`
        DELETE FROM ${rateWindowTable} WHERE key IN (
          SELECT key FROM ${rateWindowTable} WHERE expires_at <= ${now}
          ORDER BY expires_at LIMIT 200
        )
      `;
          const rateWindows = await tx.agentCapabilityRateWindow.findMany({
            where: { key: { in: [...rates.keys()] } },
          });
          for (const window of rateWindows) {
            if (
              window.expiresAt > now &&
              window.count >= rates.get(window.key)!.limit
            ) {
              return {
                code: 'RATE_LIMITED',
                message: 'The capability rate limit was exceeded.',
                retryAfter: Math.max(
                  1,
                  Math.ceil(
                    (window.expiresAt.getTime() - now.getTime()) / 1_000,
                  ),
                ),
              };
            }
          }
          for (const [key, rate] of rates) {
            const expiresAt = new Date(now.getTime() + rate.windowMs);
            const existing = rateWindows.find((window) => window.key === key);
            await tx.agentCapabilityRateWindow.upsert({
              where: { key },
              create: { key, count: 1, expiresAt },
              update:
                existing && existing.expiresAt <= now
                  ? { count: 1, expiresAt }
                  : { count: { increment: 1 } },
            });
          }

          await tx.agentCapabilitySeat.deleteMany({
            where: { expiresAt: { lte: now } },
          });
          const [active] = await tx.$queryRaw<
            Array<{ total: number; forTool: number; forUser: number }>
          >`
        SELECT count(*)::int AS total,
          count(*) FILTER (WHERE tool_name = ${toolName})::int AS "forTool",
          count(*) FILTER (WHERE user_id = ${subject})::int AS "forUser"
        FROM ${seatTable}
      `;
          if (
            active.total >= limits.total ||
            active.forTool >= limits.tool ||
            active.forUser >= limits.source
          ) {
            return {
              code: 'CAPABILITY_BUSY',
              message: 'The capability is busy. Retry shortly.',
              retryAfter: 1,
            };
          }
          await tx.agentCapabilitySeat.create({
            data: {
              id: seatId,
              userId: subject,
              toolName,
              expiresAt: new Date(now.getTime() + SEAT_TTL_MS),
            },
          });
          return null;
        },
        { maxWait: 500, timeout: 2_000 },
      )
      .catch((error: unknown) => {
        this.logger.warn(
          'Shared capability admission failed',
          error instanceof Error ? error.name : undefined,
        );
        return {
          code: 'CAPABILITY_BUSY',
          message: 'Shared capability limits are unavailable. Retry shortly.',
          retryAfter: 1,
        };
      });
    if (result) {
      throw new CapabilityError(result.code, result.message, result.retryAfter);
    }

    const heartbeat = setInterval(() => {
      void this.prisma.$executeRaw`
        UPDATE ${seatTable}
        SET expires_at = clock_timestamp() + ${SEAT_TTL_MS}::integer * interval '1 millisecond'
        WHERE id = ${seatId} AND expires_at > clock_timestamp()
      `.catch(() => this.logger.warn('Shared capability seat renewal failed'));
    }, SEAT_RENEWAL_MS);
    heartbeat.unref();

    let released = false;
    const stopRenewing = () => clearInterval(heartbeat);
    const release = async () => {
      if (released) return;
      released = true;
      stopRenewing();
      await this.prisma.agentCapabilitySeat
        .deleteMany({ where: { id: seatId } })
        .catch(() => this.logger.warn('Shared capability seat release failed'));
    };
    return { release, stopRenewing };
  }
}

/**
 * Single-process in-memory admission store for Desktop PGlite runtimes.
 * Avoids `pg_advisory_xact_lock` and background seat heartbeats competing
 * with Desktop's `connection_limit=1` PGlite bridge.
 */
export class InMemoryCapabilityAdmissionStore
  implements CapabilityAdmissionStore
{
  private readonly windows = new Map<
    string,
    { count: number; expiresAtMs: number }
  >();
  private readonly seats = new Map<
    string,
    { subject: string; toolName: string; expiresAtMs: number }
  >();

  constructor(private readonly nowFn: () => number = () => Date.now()) {}

  async admit(
    subject: string,
    toolName: string,
    rates: Map<string, CapabilityRateWindowConfig>,
    limits: CapabilityConcurrencyLimits,
  ): Promise<CapabilityAdmissionLease> {
    const nowMs = this.nowFn();
    for (const [key, entry] of this.windows) {
      if (entry.expiresAtMs <= nowMs) this.windows.delete(key);
    }
    for (const [id, seat] of this.seats) {
      if (seat.expiresAtMs <= nowMs) this.seats.delete(id);
    }

    for (const [key, rate] of rates) {
      const existing = this.windows.get(key);
      if (existing && existing.expiresAtMs > nowMs && existing.count >= rate.limit) {
        throw new CapabilityError(
          'RATE_LIMITED',
          'The capability rate limit was exceeded.',
          Math.max(1, Math.ceil((existing.expiresAtMs - nowMs) / 1_000)),
        );
      }
    }

    let total = 0;
    let forTool = 0;
    let forUser = 0;
    for (const seat of this.seats.values()) {
      total += 1;
      if (seat.toolName === toolName) forTool += 1;
      if (seat.subject === subject) forUser += 1;
    }
    if (
      total >= limits.total ||
      forTool >= limits.tool ||
      forUser >= limits.source
    ) {
      throw new CapabilityError(
        'CAPABILITY_BUSY',
        'The capability is busy. Retry shortly.',
        1,
      );
    }

    for (const [key, rate] of rates) {
      const existing = this.windows.get(key);
      if (!existing || existing.expiresAtMs <= nowMs) {
        this.windows.set(key, {
          count: 1,
          expiresAtMs: nowMs + rate.windowMs,
        });
      } else {
        existing.count += 1;
      }
    }

    const seatId = randomUUID();
    this.seats.set(seatId, {
      subject,
      toolName,
      expiresAtMs: nowMs + SEAT_TTL_MS,
    });

    const heartbeat = setInterval(() => {
      const seat = this.seats.get(seatId);
      if (seat) {
        seat.expiresAtMs = this.nowFn() + SEAT_TTL_MS;
      }
    }, SEAT_RENEWAL_MS);
    heartbeat.unref();

    let released = false;
    const stopRenewing = () => clearInterval(heartbeat);
    const release = async () => {
      if (released) return;
      released = true;
      stopRenewing();
      this.seats.delete(seatId);
    };

    return { release, stopRenewing };
  }

  /** Test helper to clear state between runs. */
  reset(): void {
    this.windows.clear();
    this.seats.clear();
  }
}

export function isPGliteDialect(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return (env.CORE_MIGRATION_DIALECT ?? '').trim().toLowerCase() === 'pglite';
}
