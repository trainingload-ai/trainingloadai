import type { $Enums } from '@prisma/client';
import { isSelfHostEnvironment } from '@/runtime-capabilities/runtime-capability.resolver';

const PUBLIC_USER_SETTING_CATEGORY_VALUES = [
  'UNIT_SYSTEM',
  'POWER_UNIT',
  'THEME',
  'CHART_XAXIS',
  'TIME_FORMAT',
  'CALENDAR_WEEK_START',
  'SWIM_POOL_LENGTH',
  'SWIM_POOL_LENGTH_UNIT',
  'FITNESS_STATUS_LAYOUT',
  'HOME_WORKBENCH_LAYOUT',
  'AI_REVIEW_MODE',
  'AI_DATA_CONSENT',
  'ATHLETE_MEMORY',
] as const satisfies readonly $Enums.SettingCategory[];

const PUBLIC_USER_SETTING_CATEGORIES = new Set<string>(
  PUBLIC_USER_SETTING_CATEGORY_VALUES,
);

export function publicUserSettingCategories(): $Enums.SettingCategory[] {
  if (isSelfHostEnvironment(process.env)) {
    return PUBLIC_USER_SETTING_CATEGORY_VALUES.filter(
      (category) => category !== 'AI_DATA_CONSENT',
    );
  }
  return [...PUBLIC_USER_SETTING_CATEGORY_VALUES];
}

export function isPublicUserSettingCategory(
  category: unknown,
): category is $Enums.SettingCategory {
  const normalized = String(category ?? '')
    .trim()
    .toUpperCase();
  if (normalized === 'AI_DATA_CONSENT' && isSelfHostEnvironment(process.env)) {
    return false;
  }
  return PUBLIC_USER_SETTING_CATEGORIES.has(normalized);
}
