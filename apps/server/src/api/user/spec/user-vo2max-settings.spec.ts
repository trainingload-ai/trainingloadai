import { describe, expect, it, jest } from '@jest/globals';
import {
  ActivityActualLoadSource,
  DefaultVdotSource,
  SportType,
} from '@prisma/client';
import { USER_VO2_MAX_SETTINGS_CHANGED_EVENT } from '../events/user-fitness.events';
import {
  PMC_INVALIDATE_EVENT,
  PmcInvalidateEvent,
} from '@/training-load/events/pmc.events';
import { UserService } from '../user.service';

type SnapshotFixture = {
  activityId: number;
  pmcLocalDate: string | null;
  actualLoad: number | null;
  actualLoadSource: ActivityActualLoadSource | null;
  resolvedLoadSources: string[] | null;
  activity: {
    id: number;
    startTime: Date;
    sportType: SportType;
    sportDefinitionCode?: string | null;
    sessionRpe?: number | null;
    timerTime?: number | null;
    elapsedTime?: number | null;
    coggan?: { bikeStress: number | null } | null;
    trimp?: { trimp100: number | null } | null;
    bikeScore?: { bikeScore: number | null } | null;
    govss?: { govss: number | null } | null;
    swimScore?: { swimScore: number | null } | null;
    activitySources?: Array<{ metadata: unknown }>;
  };
};

function createService(args?: {
  activityVo2Max?: {
    vo2maxVdotByHr: number | null;
    vo2maxVdotByRace: number | null;
  };
  profile?: { loadSources?: string | null } | null;
  snapshots?: SnapshotFixture[];
}) {
  const profileUpsert = jest.fn(async () => ({}));
  const profileUpdate = jest.fn(async () => ({}));
  const snapshotUpdate = jest.fn(async () => ({}));
  const aiReviewDeleteMany = jest.fn(async () => ({ count: 0 }));
  const recordCurrentVersion = jest.fn(async () => ({}));
  const emitAsync = jest.fn(async () => []);
  const prisma = {
    activity: {
      findFirst: jest.fn(async () =>
        args?.activityVo2Max ? { vo2max: args.activityVo2Max } : null,
      ),
    },
    activityFitnessMetricsSnapshot: {
      findMany: jest.fn(async () => args?.snapshots ?? []),
      update: snapshotUpdate,
    },
    activityAiReview: {
      deleteMany: aiReviewDeleteMany,
    },
    $queryRaw: jest.fn(async () => []),
    $transaction: jest.fn(async (callback: (tx: unknown) => Promise<unknown>) =>
      callback(prisma),
    ),
  };
  const service = new UserService(
    prisma as never,
    { t: jest.fn((key: string) => key) } as never,
    {} as never,
    {} as never,
    { emitAsync } as never,
    {
      profiles: () => ({
        findUnique: jest.fn(async () => args?.profile ?? null),
        upsert: profileUpsert,
        update: profileUpdate,
      }),
    } as never,
    { recordCurrentVersion } as never,
    {
      observe: async (
        _userId: unknown,
        _tx: unknown,
        write: () => Promise<unknown>,
      ) => write(),
    } as never,
  );
  jest.spyOn(service, 'getComposedUserProfile').mockResolvedValue({} as never);
  return {
    service,
    profileUpsert,
    profileUpdate,
    snapshotUpdate,
    aiReviewDeleteMany,
    recordCurrentVersion,
    emitAsync,
  };
}

describe('UserService effective VO2 max settings', () => {
  it('normalizes the legacy HR preference without rewriting historical activities', async () => {
    const { service, profileUpsert, emitAsync } = createService();

    await service.updateUserProfile('user-1', {
      defaultVdotSource: 'HEARTRATE',
      vo2maxCorrectionFactor: 0.9,
    });

    expect(profileUpsert).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      update: {
        defaultVdotSource: DefaultVdotSource.FACTOR,
        vo2maxCorrectionFactor: 0.9,
      },
      create: {
        userId: 'user-1',
        defaultVdotSource: DefaultVdotSource.FACTOR,
        vo2maxCorrectionFactor: 0.9,
      },
    });
    expect(emitAsync).not.toHaveBeenCalledWith(
      USER_VO2_MAX_SETTINGS_CHANGED_EVENT,
      expect.anything(),
    );
  });

  it('calibrates only from complete HR and race evidence for future activities', async () => {
    const { service, profileUpdate, emitAsync } = createService({
      activityVo2Max: {
        vo2maxVdotByHr: 50,
        vo2maxVdotByRace: 45,
      },
    });

    await expect(
      service.calibrateVo2maxFromActivity('user-1', 'activity-1'),
    ).resolves.toBe(0.9);
    expect(profileUpdate).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      data: { vo2maxCorrectionFactor: 0.9 },
    });
    expect(emitAsync).not.toHaveBeenCalledWith(
      USER_VO2_MAX_SETTINGS_CHANGED_EVENT,
      expect.anything(),
    );
  });

  it('lightweight-refreshes historical snapshots and triggers PMC recalculation when loadSources changes', async () => {
    const {
      service,
      snapshotUpdate,
      aiReviewDeleteMany,
      recordCurrentVersion,
      emitAsync,
    } = createService({
      profile: { loadSources: 'POWER,HEART_RATE,PACE,SESSIONRPE' },
      snapshots: [
        {
          activityId: 501,
          pmcLocalDate: '2026-12-10',
          actualLoad: 119,
          actualLoadSource: ActivityActualLoadSource.POWER,
          resolvedLoadSources: ['POWER', 'HEART_RATE', 'PACE', 'SESSIONRPE'],
          activity: {
            id: 501,
            startTime: new Date('2026-12-10T06:00:00.000Z'),
            sportType: SportType.CYCLING,
            coggan: { bikeStress: 119 },
            trimp: { trimp100: 5.71 },
            bikeScore: null,
            govss: null,
            swimScore: null,
          },
        },
      ],
    });

    await service.updateUserProfile('user-1', {
      loadSources: ['HEART_RATE', 'PACE', 'SESSIONRPE'],
    });

    expect(recordCurrentVersion).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        syncLoadSourcesToHistory: true,
        otherSettingsChanged: false,
      }),
    );
    expect(snapshotUpdate).toHaveBeenCalledWith({
      where: { activityId: 501 },
      data: {
        resolvedLoadSources: ['HEART_RATE', 'PACE', 'SESSIONRPE'],
        actualLoad: 5.71,
        actualLoadSource: ActivityActualLoadSource.HEART_RATE,
      },
    });
    expect(aiReviewDeleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', activityId: { in: [501] } },
    });
    expect(emitAsync).toHaveBeenCalledWith(
      PMC_INVALIDATE_EVENT,
      expect.objectContaining({
        userId: 'user-1',
        startDate: new Date('2026-12-10T00:00:00.000Z'),
      } satisfies Partial<PmcInvalidateEvent>),
    );
  });

  it('refreshes historical snapshots using new global default HEART_RATE first when clearing loadSources', async () => {
    const { service, snapshotUpdate, emitAsync } = createService({
      profile: { loadSources: 'POWER,HEART_RATE,PACE,SESSIONRPE' },
      snapshots: [
        {
          activityId: 502,
          pmcLocalDate: '2026-12-08',
          actualLoad: 119,
          actualLoadSource: ActivityActualLoadSource.POWER,
          resolvedLoadSources: ['POWER', 'HEART_RATE', 'PACE', 'SESSIONRPE'],
          activity: {
            id: 502,
            startTime: new Date('2026-12-08T06:00:00.000Z'),
            sportType: SportType.CYCLING,
            coggan: { bikeStress: 119 },
            trimp: { trimp100: 5.71 },
          },
        },
      ],
    });

    await service.updateUserProfile('user-1', {
      loadSources: [],
    });

    expect(snapshotUpdate).toHaveBeenCalledWith({
      where: { activityId: 502 },
      data: {
        resolvedLoadSources: ['HEART_RATE', 'POWER', 'PACE', 'SESSIONRPE'],
        actualLoad: 5.71,
        actualLoadSource: ActivityActualLoadSource.HEART_RATE,
      },
    });
    expect(emitAsync).toHaveBeenCalledWith(
      PMC_INVALIDATE_EVENT,
      expect.objectContaining({
        userId: 'user-1',
        startDate: new Date('2026-12-08T00:00:00.000Z'),
      }),
    );
  });

  it('never falls back to POWER when user explicitly excludes POWER', async () => {
    const { service, snapshotUpdate, emitAsync } = createService({
      profile: { loadSources: 'POWER,HEART_RATE,PACE,SESSIONRPE' },
      snapshots: [
        {
          activityId: 503,
          pmcLocalDate: '2026-12-09',
          actualLoad: 119,
          actualLoadSource: ActivityActualLoadSource.POWER,
          resolvedLoadSources: ['POWER', 'HEART_RATE', 'PACE', 'SESSIONRPE'],
          activity: {
            id: 503,
            startTime: new Date('2026-12-09T06:00:00.000Z'),
            sportType: SportType.CYCLING,
            coggan: { bikeStress: 119 },
            trimp: null,
            bikeScore: null,
            govss: null,
            swimScore: null,
          },
        },
      ],
    });

    await service.updateUserProfile('user-1', {
      loadSources: ['HEART_RATE', 'PACE', 'SESSIONRPE'],
    });

    expect(snapshotUpdate).toHaveBeenCalledWith({
      where: { activityId: 503 },
      data: {
        resolvedLoadSources: ['HEART_RATE', 'PACE', 'SESSIONRPE'],
        actualLoad: null,
        actualLoadSource: null,
      },
    });
    expect(emitAsync).toHaveBeenCalledWith(
      PMC_INVALIDATE_EVENT,
      expect.objectContaining({
        userId: 'user-1',
        startDate: new Date('2026-12-09T00:00:00.000Z'),
      }),
    );
  });
});
