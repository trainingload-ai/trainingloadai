import { describe, expect, it } from '@jest/globals';
import { resolveUserDefaultSwimPool } from '@shared/swim-pool';
import { UserQueryService } from '../user-query.service';

import {
  isPublicUserSettingCategory,
  publicUserSettingCategories,
} from '../public-user-setting-policy';

describe('public user setting policy', () => {
  it.each(['sunday', 'monday', undefined, 'invalid'] as const)(
    'reads the account calendar boundary with a safe default (%s)',
    async (value) => {
      const queries: unknown[] = [];
      const users = new UserQueryService({
        settings: () => ({
          findUnique: async (query: unknown) => {
            queries.push(query);
            return { value };
          },
        }),
      } as never);
      await expect(
        users.getPreferredCalendarWeekStart('calendar-athlete'),
      ).resolves.toBe(value === 'sunday' ? 'sunday' : 'monday');
      expect(queries).toEqual([
        {
          where: {
            userId_category: {
              userId: 'calendar-athlete',
              category: 'CALENDAR_WEEK_START',
            },
          },
          select: { value: true },
        },
      ]);
    },
  );

  it('resolves user default swim pool with explicit override or UNIT_SYSTEM fallback', async () => {
    expect(
      resolveUserDefaultSwimPool({
        swimPoolLength: '50',
        swimPoolLengthUnit: 'METER',
        unitSystem: 'IMPERIAL',
      }),
    ).toEqual({
      poolLength: 50,
      poolLengthUnit: 'METER',
      isCustomConfigured: true,
    });

    expect(
      resolveUserDefaultSwimPool({
        swimPoolLength: '33.3',
        swimPoolLengthUnit: 'METER',
        unitSystem: 'METRIC',
      }),
    ).toEqual({
      poolLength: 33.3,
      poolLengthUnit: 'METER',
      isCustomConfigured: true,
    });

    expect(
      resolveUserDefaultSwimPool({
        unitSystem: 'IMPERIAL',
      }),
    ).toEqual({
      poolLength: 25,
      poolLengthUnit: 'YARD',
      isCustomConfigured: false,
    });

    expect(
      resolveUserDefaultSwimPool({
        unitSystem: 'METRIC',
      }),
    ).toEqual({
      poolLength: 25,
      poolLengthUnit: 'METER',
      isCustomConfigured: false,
    });

    const configuredUsers = new UserQueryService({
      settings: () => ({
        findMany: async () => [
          { category: 'UNIT_SYSTEM', value: 'METRIC' },
          { category: 'SWIM_POOL_LENGTH', value: '50' },
          { category: 'SWIM_POOL_LENGTH_UNIT', value: 'METER' },
        ],
      }),
    } as never);
    await expect(
      configuredUsers.getDefaultSwimPool('swim-athlete'),
    ).resolves.toEqual({
      poolLength: 50,
      poolLengthUnit: 'METER',
      isCustomConfigured: true,
    });

    const imperialFallbackUsers = new UserQueryService({
      settings: () => ({
        findMany: async () => [{ category: 'UNIT_SYSTEM', value: 'IMPERIAL' }],
      }),
    } as never);
    await expect(
      imperialFallbackUsers.getDefaultSwimPool('swim-athlete'),
    ).resolves.toEqual({
      poolLength: 25,
      poolLengthUnit: 'YARD',
      isCustomConfigured: false,
    });
  });

  it('accepts Core settings without exposing Managed-only categories', () => {
    expect(isPublicUserSettingCategory('theme')).toBe(true);
    expect(isPublicUserSettingCategory('AI_REVIEW_MODE')).toBe(true);
    expect(isPublicUserSettingCategory('SWIM_POOL_LENGTH')).toBe(true);
    expect(isPublicUserSettingCategory('SWIM_POOL_LENGTH_UNIT')).toBe(true);
    expect(isPublicUserSettingCategory('AI_PLAN')).toBe(false);
    expect(isPublicUserSettingCategory('')).toBe(false);
  });

  it('only queries categories the Core Prisma client can deserialize', () => {
    expect(publicUserSettingCategories()).toContain('AI_REVIEW_MODE');
    expect(publicUserSettingCategories()).toContain('SWIM_POOL_LENGTH');
    expect(publicUserSettingCategories()).toContain('SWIM_POOL_LENGTH_UNIT');
    expect(publicUserSettingCategories()).not.toContain('AI_PLAN');
  });

  it('excludes AI_DATA_CONSENT in Self-host/Desktop mode while preserving it in Cloud mode', () => {
    const prevSelfHost = process.env.SELF_HOST_MODE;
    const prevDeployment = process.env.DEPLOYMENT_MODE;
    try {
      delete process.env.SELF_HOST_MODE;
      process.env.DEPLOYMENT_MODE = 'cloud';
      expect(isPublicUserSettingCategory('AI_DATA_CONSENT')).toBe(true);
      expect(publicUserSettingCategories()).toContain('AI_DATA_CONSENT');

      process.env.SELF_HOST_MODE = 'core-local';
      process.env.DEPLOYMENT_MODE = 'self-host';
      expect(isPublicUserSettingCategory('AI_DATA_CONSENT')).toBe(false);
      expect(publicUserSettingCategories()).not.toContain('AI_DATA_CONSENT');
    } finally {
      if (prevSelfHost === undefined) delete process.env.SELF_HOST_MODE;
      else process.env.SELF_HOST_MODE = prevSelfHost;
      if (prevDeployment === undefined) delete process.env.DEPLOYMENT_MODE;
      else process.env.DEPLOYMENT_MODE = prevDeployment;
    }
  });
});
