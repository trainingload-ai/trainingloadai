import { describe, expect, it, jest } from '@jest/globals';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { readyActivityWhere } from '@/utils/activity-ready-where';
import { HealthDataRepository } from '../persistence/health-data.repository';
import { SleepClassificationService } from '../sleep/sleep-classification.service';
import { sleepSourceRevision, type SleepSource } from '../sleep/sleep-sources';

function setup() {
  const source: SleepSource = {
    id: 'source',
    provider: 'MANUAL',
    sourceNamespace: 'test',
    externalId: 'sleep',
    sessionType: 'SLEEP',
    startTime: new Date('2026-12-03T00:00Z'),
    endTime: new Date('2026-12-03T06:00Z'),
    timezone: 'UTC',
    summary: { asleepSeconds: 21600 },
    metadata: {},
    segments: [],
  };
  const tx = {
    externalHealthSession: {
      findMany: jest.fn(async () => [source]),
      findFirst: jest.fn(async () => source),
      update: jest.fn(async () => source),
    },
    externalHealthSample: { findMany: jest.fn(async () => []) },
    activity: { findMany: jest.fn(async () => []) },
    $executeRaw: jest.fn(async () => 1),
    $queryRaw: jest.fn(async () => []),
  };
  const prisma = {
    ...tx,
    $transaction: jest.fn(async (callback: (client: unknown) => unknown) =>
      callback(tx),
    ),
  };
  return {
    tx,
    prisma,
    source,
    service: new SleepClassificationService(
      new HealthDataRepository(prisma as never),
    ),
  };
}

describe('SleepClassificationService', () => {
  it('returns an empty classification without reading wake evidence when there are no sessions', async () => {
    const { service, tx } = setup();
    tx.externalHealthSession.findMany.mockResolvedValueOnce([]);

    const window = await service.getWindow('owner', '2026-12-01', '2026-12-03');

    expect(window.sessions).toEqual([]);
    expect(window.days).toEqual([]);
    expect(tx.externalHealthSample.findMany).not.toHaveBeenCalled();
    expect(tx.activity.findMany).not.toHaveBeenCalled();
  });

  it('reads both sleep kinds under ownership, provider eligibility and ready-snapshot gates', async () => {
    const { service, tx, prisma } = setup();
    const result = await service.getWindow(
      'athlete',
      '2026-12-03',
      '2026-12-03',
      new Date('2026-12-04'),
    );
    expect(result.sessions[0].classification.role).toBe('MAIN');
    expect(tx.externalHealthSession.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: 'athlete',
          deletedAt: null,
          sessionType: { in: ['SLEEP', 'NAP'] },
          AND: expect.any(Array),
          OR: expect.arrayContaining([{ snapshotId: null }]),
        }),
      }),
    );
    expect(tx.externalHealthSession.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({
          segments: {
            select: {
              segmentType: true,
              startTime: true,
              endTime: true,
              status: true,
            },
            orderBy: { position: 'asc' },
          },
        }),
      }),
    );
    expect(tx.activity.findMany).toHaveBeenCalledWith({
      where: readyActivityWhere({
        userId: 'athlete',
        status: 'FINISHED',
        startTime: { lt: new Date('2026-12-07T14:00Z') },
        endTime: {
          gt: new Date('2026-11-15T10:00Z'),
          lte: new Date('2026-12-04'),
        },
        timerTime: { gt: 0 },
      }),
      select: { startTime: true, endTime: true },
    });
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: 'RepeatableRead',
    });
  });
  it.each([
    ['2026-02-30', '2026-12-03'],
    ['2026-12-04', '2026-12-03'],
    ['2026-01-01', '2026-12-03'],
  ])('rejects invalid or unbounded dates %s..%s', async (from, to) => {
    const { service, tx } = setup();
    await expect(service.getWindow('athlete', from, to)).rejects.toThrow(
      'Invalid sleep date window',
    );
    expect(tx.externalHealthSession.findMany).not.toHaveBeenCalled();
  });
  it('scopes manual correction to ownership and the exact evidence revision', async () => {
    const { service, source, tx } = setup();
    const revision = sleepSourceRevision(source);
    await service.correctRole('athlete', source.id, revision, 'NAP');
    expect(tx.externalHealthSession.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: source.id,
          userId: 'athlete',
          deletedAt: null,
        }),
      }),
    );
    expect(tx.externalHealthSession.update).toHaveBeenCalledWith({
      where: { id: source.id },
      data: {
        metadata: {
          userSleepRole: {
            role: 'NAP',
            revision,
            correctedAt: expect.any(String),
          },
        },
      },
    });
  });
  it('rejects stale corrections instead of applying them to revised sleep', async () => {
    const { service, source, tx } = setup();
    const revision = sleepSourceRevision(source);
    source.summary = { asleepSeconds: 18000 };
    await expect(
      service.correctRole('athlete', source.id, revision, 'NAP'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.externalHealthSession.update).not.toHaveBeenCalled();
  });
  it('does not expose or modify another athlete or an ineligible source', async () => {
    const { service, tx } = setup();
    tx.externalHealthSession.findFirst.mockResolvedValue(null);
    await expect(
      service.correctRole('athlete', 'other-source', '0'.repeat(64), 'NAP'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
  it('can remove a correction without removing provider evidence', async () => {
    const { service, source, tx } = setup();
    source.metadata = {
      sleepRoleEvidence: { role: 'NAP' },
      userSleepRole: { role: 'MAIN' },
    };
    await service.correctRole(
      'athlete',
      source.id,
      sleepSourceRevision(source),
      null,
    );
    expect(tx.externalHealthSession.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { metadata: { sleepRoleEvidence: { role: 'NAP' } } },
      }),
    );
  });
  it.each([
    'none',
    'gap',
    'elsewhere',
    'earlier',
    'point',
    'zero-daily',
    'future-daily',
    'pending',
    'other-account',
  ])(
    'derives long-gap context from the actual source window (%s)',
    async (mode) => {
      const { service, source, tx } = setup();
      source.provider = 'GARMIN';
      source.connectionId = 'connection';
      source.metadata = { sleepOnly: true };
      const nap = {
        ...source,
        id: 'nap',
        externalId: 'nap',
        startTime: new Date('2026-12-03T12:00Z'),
        endTime: new Date('2026-12-03T12:30Z'),
        summary: { asleepSeconds: 1800 },
      };
      tx.externalHealthSession.findMany.mockResolvedValue([source, nap]);
      if (mode !== 'none')
        tx.externalHealthSample.findMany.mockResolvedValue([
          {
            provider: 'GARMIN',
            connectionId: mode === 'other-account' ? 'different' : 'connection',
            value: ['zero-daily', 'future-daily'].includes(mode) ? 0 : 30,
            startTime: new Date(
              mode === 'point'
                ? '2026-12-03T09:00Z'
                : mode === 'earlier'
                  ? '2026-12-03T05:00Z'
                  : mode === 'elsewhere'
                    ? '2026-12-03T14:00Z'
                    : ['zero-daily', 'future-daily'].includes(mode)
                      ? '2026-12-03T00:00Z'
                      : '2026-12-03T05:55Z',
            ),
            endTime: new Date(
              mode === 'point'
                ? '2026-12-03T09:00Z'
                : mode === 'earlier'
                  ? '2026-12-03T05:05Z'
                  : mode === 'elsewhere'
                    ? '2026-12-03T14:05Z'
                    : ['zero-daily', 'future-daily'].includes(mode)
                      ? '2026-12-04T00:00Z'
                      : '2026-12-03T06:05Z',
            ),
            metadata: ['zero-daily', 'future-daily'].includes(mode)
              ? { grain: 'DAILY' }
              : {},
            snapshotId: mode === 'pending' ? 'pending' : null,
            snapshot: { manifest: { status: 'PENDING' } },
          },
        ]);
      const result = await service.getWindow(
        'athlete',
        '2026-12-03',
        '2026-12-03',
        new Date(mode === 'future-daily' ? '2026-12-03T13:00Z' : '2026-12-04'),
      );
      const classification = result.sessions[1].classification;
      expect(classification.role).toBe(
        ['point', 'zero-daily', 'future-daily'].includes(mode)
          ? 'UNKNOWN'
          : 'NAP',
      );
      expect(classification.separation).toBe(
        mode === 'gap' || mode === 'other-account'
          ? 'ACTIVITY_SUPPORTED'
          : ['point', 'zero-daily', 'future-daily'].includes(mode)
            ? undefined
            : 'LONG_GAP_INFERRED',
      );
    },
  );
});
