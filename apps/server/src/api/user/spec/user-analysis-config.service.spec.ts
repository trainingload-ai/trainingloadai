import { describe, expect, it, jest } from '@jest/globals';
import {
  AltitudeOptimizationModel,
  DefaultVdotSource,
  HeartRateZoneModel,
  PaceZoneModel,
  PowerZoneModel,
  UserFitnessMetricType,
} from '@prisma/client';
import {
  UserAnalysisConfigService,
  autoUpdateEnabledAt,
} from '../user-analysis-config.service';

describe('UserAnalysisConfigService', () => {
  it('resolves the version effective at activity time, not the current profile', async () => {
    const historical = {
      id: 'config-v1',
      userId: 'user-1',
      version: 1,
      effectiveAt: new Date('1970-01-01T00:00:00.000Z'),
      source: 'MIGRATION_BASELINE',
      fingerprint: 'v1',
      loadSources: 'HEART_RATE,PACE',
      altitudeOptimizationModel: AltitudeOptimizationModel.THRESHOLDMETHOD,
      altitudeThreshold: 1_500,
      defaultVdotSource: DefaultVdotSource.FACTOR,
      vo2maxCorrectionFactor: 1,
      heartRateZoneModel: HeartRateZoneModel.MHR,
      paceZoneModel: PaceZoneModel.DANIELS,
      powerZoneModel: PowerZoneModel.FRIEL,
      createdAt: new Date(),
    };
    const currentProfile = {
      loadSources: 'POWER',
      defaultVdotSource: DefaultVdotSource.STANDARD,
    };
    const prisma = {
      userAnalysisConfigVersion: {
        findFirst: jest.fn(async () => historical),
      },
      userProfile: {
        findUnique: jest.fn(async () => currentProfile),
      },
    };
    const service = new UserAnalysisConfigService(prisma as never, {} as never);

    const resolved = await service.resolveAt(
      'user-1',
      new Date('2020-01-01T00:00:00.000Z'),
    );

    expect(resolved.loadSources).toEqual(['HEART_RATE', 'PACE']);
    expect(resolved.defaultVdotSource).toBe(DefaultVdotSource.FACTOR);
    expect(prisma.userProfile.findUnique).not.toHaveBeenCalled();
  });

  it('selects the last version at a tied timestamp without copying the whole timeline', () => {
    const service = new UserAnalysisConfigService({} as never, {} as never);
    const rows = Array.from({ length: 1024 }, (_, i) => ({
      id: String(i),
      effectiveAt: new Date(Math.floor(i / 2) * 1000),
      version: i,
      fingerprint: String(i),
    }));
    const reads = jest.fn();
    const versions = new Proxy(rows, {
      get(target, key) {
        if (typeof key === 'string' && /^\d+$/.test(key)) reads();
        return Reflect.get(target, key);
      },
    });
    expect(
      service.resolveFromVersions(versions as never, new Date(2000))?.version,
    ).toBe(5);
    expect(reads.mock.calls.length).toBeLessThan(16);
    expect(
      service.resolveFromVersions(versions as never, new Date(-1)),
    ).toBeNull();
    expect(service.resolveFromVersions(versions as never, null)?.version).toBe(
      1,
    );
    expect(service.resolveFromVersionsOrDefault([], null).version).toBe(0);
  });

  it('preserves UserProfile.loadSources when no historical version predates the activity', async () => {
    const prisma = {
      userAnalysisConfigVersion: {
        findFirst: jest.fn(async () => null),
      },
      userProfile: {
        findUnique: jest.fn(async () => ({
          loadSources: 'HEART_RATE,PACE,SESSIONRPE',
          defaultVdotSource: DefaultVdotSource.STANDARD,
        })),
      },
    };
    const service = new UserAnalysisConfigService(prisma as never, {} as never);

    const resolved = await service.resolveAt(
      'new-user',
      new Date('2020-01-01T00:00:00.000Z'),
    );

    expect(resolved.loadSources).toEqual(['HEART_RATE', 'PACE', 'SESSIONRPE']);
    // Non-loadSources fields remain at immutable product defaults.
    expect(resolved.defaultVdotSource).toBe(DefaultVdotSource.FACTOR);
    expect(prisma.userProfile.findUnique).toHaveBeenCalledWith({
      where: { userId: 'new-user' },
      select: { loadSources: true },
    });
  });

  it('falls back to global default HEART_RATE > POWER > PACE > SESSIONRPE when both versions and profile loadSources are absent', async () => {
    const prisma = {
      userAnalysisConfigVersion: {
        findFirst: jest.fn(async () => null),
      },
      userProfile: {
        findUnique: jest.fn(async () => ({ loadSources: null })),
      },
    };
    const service = new UserAnalysisConfigService(prisma as never, {} as never);

    const resolved = await service.resolveAt(
      'fresh-user',
      new Date('2020-01-01T00:00:00.000Z'),
    );

    expect(resolved.loadSources).toEqual([
      'HEART_RATE',
      'POWER',
      'PACE',
      'SESSIONRPE',
    ]);
  });

  it('writes an epoch baseline on first loadSources save so historical imports never fall back to defaults', async () => {
    const storedVersions: Array<Record<string, unknown>> = [];
    const tx = {
      userAnalysisConfigVersion: {
        findMany: jest.fn(async () => [...storedVersions]),
        findFirst: jest.fn(
          async ({ where }: { where: { effectiveAt?: { lte: Date } } }) => {
            const lte = where.effectiveAt?.lte;
            const matching = storedVersions
              .filter((row) => !lte || (row.effectiveAt as Date) <= lte)
              .sort(
                (a, b) =>
                  (b.effectiveAt as Date).getTime() -
                    (a.effectiveAt as Date).getTime() ||
                  (b.version as number) - (a.version as number),
              );
            return matching[0] ?? null;
          },
        ),
        create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const row = { id: `ver-${storedVersions.length + 1}`, ...data };
          storedVersions.push(row);
          return row;
        }),
        update: jest.fn(async () => ({})),
      },
    };
    const users = {
      profiles: () => ({
        findUnique: jest.fn(async () => ({
          loadSources: 'HEART_RATE,PACE,SESSIONRPE',
        })),
      }),
    };
    const service = new UserAnalysisConfigService(tx as never, users as never);

    await service.recordCurrentVersion({
      userId: 'new-user',
      effectiveAt: new Date('2026-12-14T00:00:00.000Z'),
      source: 'USER_PROFILE',
      tx: tx as never,
      syncLoadSourcesToHistory: true,
      otherSettingsChanged: false,
    });

    expect(storedVersions).toHaveLength(1);
    expect(storedVersions[0].effectiveAt).toEqual(
      new Date('1970-01-01T00:00:00.000Z'),
    );
    expect(storedVersions[0].loadSources).toBe('HEART_RATE,PACE,SESSIONRPE');

    // Importing a past-dated activity strictly hits the saved preference.
    const historicalResolved = await service.resolveAt(
      'new-user',
      new Date('2024-03-15T08:00:00.000Z'),
      tx as never,
    );
    expect(historicalResolved.loadSources).toEqual([
      'HEART_RATE',
      'PACE',
      'SESSIONRPE',
    ]);
  });

  it('propagates updated loadSources across existing versions and inserts an epoch baseline if missing', async () => {
    const existing = [
      {
        id: 'ver-1',
        userId: 'user-1',
        version: 1,
        effectiveAt: new Date('2026-06-01T00:00:00.000Z'),
        source: 'USER_PROFILE',
        fingerprint: 'old-fp',
        loadSources: 'POWER,HEART_RATE,PACE,SESSIONRPE',
        altitudeOptimizationModel: AltitudeOptimizationModel.THRESHOLDMETHOD,
        altitudeThreshold: null,
        defaultVdotSource: DefaultVdotSource.FACTOR,
        vo2maxCorrectionFactor: 1,
        heartRateZoneModel: HeartRateZoneModel.FRIEL,
        paceZoneModel: PaceZoneModel.DANIELS,
        powerZoneModel: PowerZoneModel.FRIEL,
      },
    ];
    const update = jest.fn(async () => ({}));
    const create = jest.fn(
      async ({ data }: { data: Record<string, unknown> }) => data,
    );
    const tx = {
      userAnalysisConfigVersion: {
        findMany: jest.fn(async () => existing),
        update,
        create,
      },
    };
    const users = {
      profiles: () => ({
        findUnique: jest.fn(async () => ({
          loadSources: 'HEART_RATE,PACE',
          heartRateZoneModel: HeartRateZoneModel.FRIEL,
        })),
      }),
    };
    const service = new UserAnalysisConfigService(tx as never, users as never);

    await service.recordCurrentVersion({
      userId: 'user-1',
      effectiveAt: new Date('2026-12-14T00:00:00.000Z'),
      source: 'USER_PROFILE',
      tx: tx as never,
      syncLoadSourcesToHistory: true,
      otherSettingsChanged: false,
    });

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'ver-1' },
        data: expect.objectContaining({
          loadSources: 'HEART_RATE,PACE',
        }),
      }),
    );
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          version: 2,
          effectiveAt: new Date('1970-01-01T00:00:00.000Z'),
          loadSources: 'HEART_RATE,PACE',
          heartRateZoneModel: HeartRateZoneModel.MHR,
        }),
      }),
    );
  });

  it('resolves auto-update permission at the observation instant', () => {
    const versions = [
      {
        metric: UserFitnessMetricType.FTP,
        enabled: false,
        effectiveAt: new Date('2026-01-02T00:00:00.000Z'),
        version: 1,
      },
      {
        metric: UserFitnessMetricType.FTP,
        enabled: true,
        effectiveAt: new Date('2026-01-03T00:00:00.000Z'),
        version: 2,
      },
    ];

    expect(
      autoUpdateEnabledAt(
        versions as never,
        UserFitnessMetricType.FTP,
        new Date('2026-01-02T12:00:00.000Z'),
      ),
    ).toBe(false);
    expect(
      autoUpdateEnabledAt(
        versions as never,
        UserFitnessMetricType.FTP,
        new Date('2026-01-03T12:00:00.000Z'),
      ),
    ).toBe(true);
  });
});
