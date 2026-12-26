import { describe, expect, it, jest } from '@jest/globals';
import {
  ATHLETE_CHANGE_DOMAINS,
  readAthleteChanges,
  type AthleteChangeDomain,
} from './athlete-changes.query';

const asOf = new Date('2026-12-16T10:00:00.000Z');
const zoneDb = {
  userBodyMetric: { findFirst: async () => ({ value: 'Asia/Shanghai' }) },
  userSetting: { findUnique: async () => null },
};

describe('athlete incremental changes query', () => {
  it('reads only requested domains in commit sequence order and marks late arrivals', async () => {
    const findUnique = jest.fn(async () => ({
      lastSeq: BigInt(12),
      retentionFloorSeq: BigInt(0),
    }));
    const findMany = jest.fn(async () => [
      {
        seq: BigInt(10),
        domain: 'activity',
        entityType: 'activity',
        entityId: 'late-run-nov',
        changeType: 'created',
        occurredAt: new Date('2026-11-10T07:00:00.000Z'),
        committedAt: new Date('2026-12-16T09:50:00.000Z'),
        metadata: { sportType: 'RUN', date: '2026-11-10' },
      },
      {
        seq: BigInt(11),
        domain: 'memory',
        entityType: 'marker',
        entityId: 'marker:m-1',
        changeType: 'deleted',
        occurredAt: new Date('2026-12-15T00:00:00.000Z'),
        committedAt: new Date('2026-12-16T09:51:00.000Z'),
        metadata: { markerType: 'SICK', note: 'must-never-leak' },
      },
    ]);
    const db = {
      ...zoneDb,
      athleteChangeSequence: { findUnique },
      athleteChangeLog: { findMany },
    };

    const result = await readAthleteChanges(db as never, 'user-1', {
      domains: ['activity', 'memory'],
      afterSeq: 9,
      highWaterSeq: 12,
      limit: 10,
      asOf,
    });

    expect(result.status).toBe('OK');
    if (result.status !== 'OK') return;
    expect(result.timezone).toBe('Asia/Shanghai');
    expect(result.highWaterSeq).toBe(12);
    expect(result.coverage).toBe('COMPLETE');
    expect(result.resyncRange).toBeNull();
    expect(result.hasMoreAfterLimit).toBe(false);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: 'user-1',
          domain: { in: ['activity', 'memory'] },
          seq: { gt: BigInt(9), lte: BigInt(12) },
        },
        orderBy: { seq: 'asc' },
        take: 11,
      }),
    );
    expect(result.items).toEqual([
      {
        eventId: 'chg:10',
        seq: 10,
        section: 'activity',
        entityType: 'activity',
        entityId: 'late-run-nov',
        changeType: 'created',
        occurredAt: '2026-11-10T07:00:00.000Z',
        committedAt: '2026-12-16T09:50:00.000Z',
        lateArrival: true,
        summary: { sportType: 'RUN', date: '2026-11-10' },
      },
      {
        eventId: 'chg:11',
        seq: 11,
        section: 'memory',
        entityType: 'marker',
        entityId: 'marker:m-1',
        changeType: 'deleted',
        occurredAt: '2026-12-15T00:00:00.000Z',
        committedAt: '2026-12-16T09:51:00.000Z',
        lateArrival: false,
        summary: null,
      },
    ]);
  });

  it('returns PARTIAL coverage and resyncRange in since window mode without claiming complete history', async () => {
    const db = {
      ...zoneDb,
      athleteChangeSequence: {
        findUnique: jest.fn(async () => ({
          lastSeq: BigInt(5),
          retentionFloorSeq: BigInt(2),
        })),
      },
      athleteChangeLog: {
        findMany: jest.fn(async () => [
          {
            seq: BigInt(4),
            domain: 'plan',
            entityType: 'workout',
            entityId: 'workout:w-1',
            changeType: 'updated',
            occurredAt: new Date('2026-12-17T00:00:00.000Z'),
            committedAt: new Date('2026-12-16T08:00:00.000Z'),
            metadata: { date: '2026-12-17', sportType: 'RUN', status: 'PLANNED', revision: 2 },
          },
          {
            seq: BigInt(5),
            domain: 'load',
            entityType: 'pmc_day',
            entityId: 'pmc:2026-12-16',
            changeType: 'recomputed',
            occurredAt: new Date('2026-12-16T00:00:00.000Z'),
            committedAt: new Date('2026-12-16T08:05:00.000Z'),
            metadata: { date: '2026-12-16' },
          },
        ]),
      },
    };
    const since = new Date('2026-12-15T00:00:00.000Z');
    const result = await readAthleteChanges(db as never, 'user-1', {
      domains: ['plan', 'load'],
      since,
      limit: 1,
      asOf,
    });

    expect(result.status).toBe('OK');
    if (result.status !== 'OK') return;
    expect(result.coverage).toBe('PARTIAL');
    expect(result.resyncRange).toEqual({
      from: '2026-12-15',
      through: '2026-12-16',
    });
    expect(result.highWaterSeq).toBe(5);
    expect(result.retentionFloorSeq).toBe(2);
    expect(result.hasMoreAfterLimit).toBe(true);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.eventId).toBe('chg:4');
  });

  it('requires RESET_REQUIRED when cursor falls below retention floor or ahead of sequence', async () => {
    const db = {
      ...zoneDb,
      athleteChangeSequence: {
        findUnique: jest.fn(async () => ({
          lastSeq: BigInt(50),
          retentionFloorSeq: BigInt(20),
        })),
      },
      athleteChangeLog: { findMany: jest.fn() },
    };

    const expired = await readAthleteChanges(db as never, 'user-1', {
      domains: ['activity'],
      afterSeq: 15,
      limit: 10,
      asOf,
    });
    expect(expired).toEqual({
      status: 'RESET_REQUIRED',
      reason: 'RETENTION_EXPIRED',
    });

    const ahead = await readAthleteChanges(db as never, 'user-1', {
      domains: ['activity'],
      afterSeq: 55,
      limit: 10,
      asOf,
    });
    expect(ahead).toEqual({
      status: 'RESET_REQUIRED',
      reason: 'SEQUENCE_OUT_OF_RANGE',
    });

    const invalidSnapshot = await readAthleteChanges(db as never, 'user-1', {
      domains: ['activity'],
      afterSeq: 25,
      highWaterSeq: 60,
      limit: 10,
      asOf,
    });
    expect(invalidSnapshot).toEqual({
      status: 'RESET_REQUIRED',
      reason: 'SEQUENCE_OUT_OF_RANGE',
    });
    expect(db.athleteChangeLog.findMany).not.toHaveBeenCalled();
  });

  it('declares all seven supported incremental domains', () => {
    const expected: readonly AthleteChangeDomain[] = [
      'activity',
      'load',
      'plan',
      'health',
      'memory',
      'competition',
      'delivery',
    ];
    expect(ATHLETE_CHANGE_DOMAINS).toEqual(expected);
  });
});
