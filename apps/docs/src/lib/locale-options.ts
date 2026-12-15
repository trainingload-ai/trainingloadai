import { LOCALE_NATIVE_LABELS } from "@shared/locale-display-names";
import {
  ENGLISH_ONLY_RUNNING_ROUTES,
  isDefaultLocale,
  withLocalePath,
} from "@/lib/locale-url";
import type { DocsLocale } from "@/lib/locale-preference";

export type LocaleOption = {
  key: DocsLocale;
  label: string;
  shortLabel: string;
};

export const LOCALE_OPTIONS: LocaleOption[] = [
  { key: "en", label: LOCALE_NATIVE_LABELS.en, shortLabel: "EN" },
  { key: "de", label: LOCALE_NATIVE_LABELS.de, shortLabel: "DE" },
  { key: "fr", label: LOCALE_NATIVE_LABELS.fr, shortLabel: "FR" },
  { key: "es", label: LOCALE_NATIVE_LABELS.es, shortLabel: "ES" },
  { key: "pt-BR", label: LOCALE_NATIVE_LABELS["pt-BR"], shortLabel: "PT" },
  { key: "it", label: LOCALE_NATIVE_LABELS.it, shortLabel: "IT" },
  { key: "ko", label: LOCALE_NATIVE_LABELS.ko, shortLabel: "KO" },
  { key: "ja", label: LOCALE_NATIVE_LABELS.ja, shortLabel: "JA" },
  { key: "zh", label: LOCALE_NATIVE_LABELS.zh, shortLabel: "简中" },
  { key: "zh-hant", label: LOCALE_NATIVE_LABELS["zh-hant"], shortLabel: "繁體" },
];

const localeKeys = new Set<string>(LOCALE_OPTIONS.map((option) => option.key));

export function isDocsLocale(value: string): value is DocsLocale {
  return localeKeys.has(value);
}

const englishOnlyRoutes = new Set<string>(ENGLISH_ONLY_RUNNING_ROUTES);

function pathWithoutLocale(pathname: string) {
  const segments = pathname.split(/[?#]/, 1)[0].split("/").filter(Boolean);
  const restSegments =
    segments[0] && isDocsLocale(segments[0]) ? segments.slice(1) : segments;
  return `/${restSegments.join("/")}`;
}

export function canSwitchLocale(pathname: string) {
  return !englishOnlyRoutes.has(pathWithoutLocale(pathname));
}

export function buildLocalePathname(pathname: string, target: DocsLocale) {
  const restPath = pathWithoutLocale(pathname);
  if (!isDefaultLocale(target) && englishOnlyRoutes.has(restPath)) return null;
  return withLocalePath(target, restPath);
}
