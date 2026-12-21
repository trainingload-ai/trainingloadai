import {
  resolveActivityTitleDescriptor,
  type ActivityTitleDescriptorInput,
  type ActivityTitlePeriod,
  type ActivityTitleSport,
} from '@shared/activity-title';
import { resolveSupportedLocale } from './locale.util';
import de = require('../../../../packages/messages/server/de/activityTitle.json');
import en = require('../../../../packages/messages/server/en/activityTitle.json');
import es = require('../../../../packages/messages/server/es/activityTitle.json');
import fr = require('../../../../packages/messages/server/fr/activityTitle.json');
import it = require('../../../../packages/messages/server/it/activityTitle.json');
import ja = require('../../../../packages/messages/server/ja/activityTitle.json');
import ko = require('../../../../packages/messages/server/ko/activityTitle.json');
import ptBR = require('../../../../packages/messages/server/pt-BR/activityTitle.json');
import zh = require('../../../../packages/messages/server/zh/activityTitle.json');
import zhHant = require('../../../../packages/messages/server/zh-hant/activityTitle.json');

type ServerActivityTitleCatalog = {
  untitled: string;
  periods: Record<ActivityTitlePeriod, string>;
  sports: Record<ActivityTitleSport, string>;
};

const catalogs: Record<string, ServerActivityTitleCatalog> = {
  de,
  en,
  es,
  fr,
  it,
  ja,
  ko,
  'pt-BR': ptBR,
  zh,
  'zh-hant': zhHant,
};

function renderLocalizedDescriptor(
  catalog: ServerActivityTitleCatalog,
  period: ActivityTitlePeriod | null,
  sport: ActivityTitleSport,
): string {
  const sportLabel = catalog.sports[sport] ?? en.sports[sport];
  if (!period) return sportLabel;
  const template = catalog.periods[period] ?? en.periods[period];
  return template.replace('{sport}', sportLabel);
}

/**
 * Localizes an activity title on the server using the shared SSOT descriptor
 * and the 10-locale server activityTitle catalog. Returns `null` when both
 * title and sport metadata are missing.
 */
export function resolveLocalizedActivityTitleOrNull(
  activity: ActivityTitleDescriptorInput | null | undefined,
  lang?: string | null,
): string | null {
  const descriptor = resolveActivityTitleDescriptor(activity);
  if (descriptor.kind === 'untitled') {
    return null;
  }
  if (descriptor.kind === 'literal') {
    return descriptor.text;
  }
  const catalog = catalogs[resolveSupportedLocale(lang)] ?? en;
  return renderLocalizedDescriptor(
    catalog,
    descriptor.period,
    descriptor.sport,
  );
}

/**
 * Localizes an activity title on the server with a guaranteed string fallback
 * (`fallback` or the locale's `untitled` label).
 */
export function localizeServerActivityTitle(
  activity: ActivityTitleDescriptorInput | null | undefined,
  lang?: string | null,
  fallback?: string | null,
): string {
  const localized = resolveLocalizedActivityTitleOrNull(activity, lang);
  if (localized) return localized;
  const catalog = catalogs[resolveSupportedLocale(lang)] ?? en;
  const explicitFallback = fallback?.trim();
  return explicitFallback || catalog.untitled;
}
