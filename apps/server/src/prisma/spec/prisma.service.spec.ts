import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { StructuredJsonLogger } from '@/observability/structured-json.logger';
import { runWithRequestContext } from '@/observability/request-context';
import {
  buildPrismaClientOptions,
  formatPrismaLogEvent,
  isTransientPrismaWriteConflictMessage,
  PrismaService,
} from '../prisma.service';

describe('PrismaService structured event logging', () => {
  afterEach(() => {
    Logger.overrideLogger(undefined);
    jest.restoreAllMocks();
  });

  it('uses event-emitted warn/error logs without query logging and minimal errors in production', () => {
    expect(buildPrismaClientOptions('production')).toEqual({
      log: [
        { emit: 'event', level: 'warn' },
        { emit: 'event', level: 'error' },
      ],
      errorFormat: 'minimal',
    });
    expect(buildPrismaClientOptions('development')).toEqual({
      log: [
        { emit: 'event', level: 'warn' },
        { emit: 'event', level: 'error' },
      ],
      errorFormat: 'pretty',
    });
  });

  it('formats multi-line Prisma messages onto a single line and identifies transient write conflicts', () => {
    expect(
      formatPrismaLogEvent({
        target: 'prisma:error',
        message:
          'Invalid `tx.planWorkout.create()` invocation:\n\n  Transaction failed due to a write conflict or a deadlock.',
      }),
    ).toBe(
      '[prisma:error] Invalid `tx.planWorkout.create()` invocation: Transaction failed due to a write conflict or a deadlock.',
    );
    expect(
      isTransientPrismaWriteConflictMessage(
        'Transaction failed due to a write conflict or a deadlock. Please retry your transaction',
      ),
    ).toBe(true);
    expect(
      isTransientPrismaWriteConflictMessage(
        'ERROR: could not serialize access due to concurrent update',
      ),
    ).toBe(true);
    expect(
      isTransientPrismaWriteConflictMessage('ERROR: deadlock detected'),
    ).toBe(true);
    expect(
      isTransientPrismaWriteConflictMessage(
        'Unique constraint failed on the fields: (`email`)',
      ),
    ).toBe(false);
  });

  it('routes $on(warn/error) through Nest Logger(Prisma) as single-line redacted JSON and downgrades transient write conflicts to warn', () => {
    const stdoutLines: string[] = [];
    const stderrLines: string[] = [];
    const rawStdoutSpy = jest.spyOn(process.stdout, 'write');
    const rawStderrSpy = jest.spyOn(process.stderr, 'write');

    const structuredLogger = new StructuredJsonLogger({
      levels: ['error', 'warn', 'log'],
      writeStdout: (line) => stdoutLines.push(line),
      writeStderr: (line) => stderrLines.push(line),
    });
    Logger.overrideLogger(structuredLogger);

    const service = new PrismaService();
    const logEmitter = (
      service as unknown as {
        _engine?: {
          logEmitter?: {
            listenerCount(event: string): number;
            emit(event: string, payload: Prisma.LogEvent): boolean;
          };
        };
      }
    )._engine?.logEmitter;

    expect(service).toBeDefined();
    expect(typeof service.$on).toBe('function');
    expect(logEmitter).toBeDefined();
    expect(logEmitter?.listenerCount('warn')).toBeGreaterThanOrEqual(1);
    expect(logEmitter?.listenerCount('error')).toBeGreaterThanOrEqual(1);
    expect(logEmitter?.listenerCount('query')).toBe(0);

    runWithRequestContext(
      {
        startedAt: Date.now(),
        requestId: 'req-prisma-log-1',
        method: 'POST',
        route: '/plans/:id/confirm',
      },
      () => {
        logEmitter?.emit('warn', {
          timestamp: new Date(),
          target: 'prisma:warn',
          message: 'Connection pool latency elevated\nretry scheduled',
        });
        logEmitter?.emit('error', {
          timestamp: new Date(),
          target: 'prisma:error',
          message:
            'Invalid `tx.planWorkout.create()` invocation:\nTransaction failed due to a write conflict or a deadlock. Please retry your transaction',
        });
        logEmitter?.emit('error', {
          timestamp: new Date(),
          target: 'prisma:error',
          message:
            'Connection error for authorization=Bearer secret-token-123\nconnection refused',
        });
      },
    );

    expect(stdoutLines).toEqual([]);
    expect(stderrLines).toHaveLength(3);
    expect(rawStdoutSpy).not.toHaveBeenCalled();
    expect(rawStderrSpy).not.toHaveBeenCalled();

    const parsed = stderrLines.map((line) => {
      // Every output must be a single valid JSON line without raw prisma:error banners.
      expect(line.endsWith('\n')).toBe(true);
      expect(line.slice(0, -1)).not.toContain('\n');
      return JSON.parse(line) as Record<string, unknown>;
    });

    expect(parsed[0]).toMatchObject({
      level: 'warn',
      context: 'Prisma',
      requestId: 'req-prisma-log-1',
      message: '[prisma:warn] Connection pool latency elevated retry scheduled',
    });
    expect(parsed[1]).toMatchObject({
      level: 'warn',
      context: 'Prisma',
      requestId: 'req-prisma-log-1',
      message:
        '[prisma:error] Invalid `tx.planWorkout.create()` invocation: Transaction failed due to a write conflict or a deadlock. Please retry your transaction',
    });
    expect(parsed[2]).toMatchObject({
      level: 'error',
      context: 'Prisma',
      requestId: 'req-prisma-log-1',
    });
    expect(String(parsed[2].message)).not.toContain('secret-token-123');
    expect(String(parsed[2].message)).toContain('[REDACTED]');
  });
});
