import { describe, expect, it } from '@jest/globals';
import { UserQueryService } from '../user-query.service';

import {
  isPublicUserSettingCategory,
  publicUserSettingCategories,
} from '../public-user-setting-policy';

describe('public user setting policy', () => {
  it.each(['sunday', 'monday', undefined, 'invalid'] as const)('reads the account calendar boundary with a safe default (%s)', async (value) => {
    const queries: unknown[] = [];
    const users = new UserQueryService({
      settings: () => ({ findUnique: async (query: unknown) => { queries.push(query); return { value }; } }),
    } as never);
    await expect(users.getPreferredCalendarWeekStart('calendar-athlete'))
      .resolves.toBe(value === 'sunday' ? 'sunday' : 'monday');
    expect(queries).toEqual([{
      where: { userId_category: { userId: 'calendar-athlete', category: 'CALENDAR_WEEK_START' } },
      select: { value: true },
    }]);
  });
  it('accepts Core settings without exposing Managed-only categories', () => {
    expect(isPublicUserSettingCategory('theme')).toBe(true);
    expect(isPublicUserSettingCategory('AI_REVIEW_MODE')).toBe(true);
    expect(isPublicUserSettingCategory('AI_PLAN')).toBe(false);
    expect(isPublicUserSettingCategory('')).toBe(false);
  });

  it('only queries categories the Core Prisma client can deserialize', () => {
    expect(publicUserSettingCategories()).toContain('AI_REVIEW_MODE');
    expect(publicUserSettingCategories()).not.toContain('AI_PLAN');
  });
});
