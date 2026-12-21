import { i18n } from "@/lib/i18n";
import { getRequestConfig } from "next-intl/server";
import { notFound } from "next/navigation";

const languages = i18n.languages as readonly string[];

function isSupportedLocale(
  value: string,
): value is (typeof i18n.languages)[number] {
  return languages.includes(value);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function deepMerge<T>(base: T, override: unknown): T {
  if (!isObject(base) || !isObject(override)) return base;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(override)) {
    const prev = out[k];
    out[k] = isObject(prev) && isObject(v) ? deepMerge(prev, v) : v;
  }
  return out as T;
}

function deepFreeze<T>(value: T): T {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) {
    return value;
  }
  Object.freeze(value);
  for (const child of Object.values(value as Record<string, unknown>)) {
    deepFreeze(child);
  }
  return value;
}

type DocsMessages = Record<string, unknown>;

export function createDocsMessagesLoader(deps: {
  defaultLocale: string;
  loadLocaleMessages: (locale: string) => Promise<DocsMessages>;
  merge?: <T>(base: T, override: unknown) => T;
}) {
  const merge = deps.merge ?? deepMerge;
  const cache = new Map<string, Promise<DocsMessages>>();

  return {
    async load(resolvedLocale: string): Promise<DocsMessages> {
      const cached = cache.get(resolvedLocale);
      if (cached) return cached;

      const pending = (async () => {
        const defaultMessages = await deps.loadLocaleMessages(
          deps.defaultLocale,
        );
        if (resolvedLocale === deps.defaultLocale) {
          return deepFreeze(defaultMessages);
        }
        const localeMessages = await deps.loadLocaleMessages(resolvedLocale);
        return deepFreeze(merge(defaultMessages, localeMessages));
      })().catch((error) => {
        cache.delete(resolvedLocale);
        throw error;
      });

      cache.set(resolvedLocale, pending);
      return pending;
    },
    clear() {
      cache.clear();
    },
  };
}

const docsMessagesLoader = createDocsMessagesLoader({
  defaultLocale: i18n.defaultLanguage,
  loadLocaleMessages: async (locale: string) =>
    (await import(`../../../../packages/messages/docs/${locale}.json`))
      .default as DocsMessages,
});

export function loadMergedDocsMessages(resolvedLocale: string) {
  return docsMessagesLoader.load(resolvedLocale);
}

export default getRequestConfig(async ({ locale }) => {
  const resolvedLocale = locale ?? i18n.defaultLanguage;

  if (!isSupportedLocale(resolvedLocale)) {
    notFound();
  }

  return {
    locale: resolvedLocale,
    messages: await loadMergedDocsMessages(resolvedLocale),
  };
});
