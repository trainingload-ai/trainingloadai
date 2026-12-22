import { afterEach, describe, expect, it, vi } from "vitest";

const NOT_FOUND_ERROR = new Error("NEXT_NOT_FOUND");
const notFoundMock = vi.fn(() => {
  throw NOT_FOUND_ERROR;
});
const getMessagesMock = vi.fn();
const getTranslationsMock = vi.fn();

vi.mock("next/navigation", () => ({
  notFound: () => notFoundMock(),
}));

vi.mock("@/app/global.css", () => ({}));
vi.mock("next-intl", () => ({
  NextIntlClientProvider: () => null,
}));
vi.mock("next-intl/server", () => ({
  getMessages: (...args: unknown[]) => getMessagesMock(...args),
  getTranslations: (...args: unknown[]) => getTranslationsMock(...args),
}));
vi.mock("@next/third-parties/google", () => ({
  GoogleAnalytics: () => null,
}));
vi.mock("@/components/LocalePreferenceSync", () => ({
  LocalePreferenceSync: () => null,
}));
vi.mock("@/components/LocaleSuggestion", () => ({
  LocaleSuggestion: () => null,
}));
vi.mock("@/components/DocsRootProvider", () => ({
  DocsRootProvider: () => null,
}));
vi.mock("@/components/AnalyticsProvider", () => ({
  AnalyticsProvider: () => null,
}));
vi.mock("@/lib/docs-fonts", () => ({
  getDocsFontVariables: () => "",
}));

import Layout, { generateMetadata } from "./layout";

afterEach(() => {
  notFoundMock.mockClear();
  getMessagesMock.mockClear();
  getTranslationsMock.mockClear();
});

describe("[lang] root layout locale boundary", () => {
  it.each(["api", "monitoring", "invalid-locale", "EN", "", undefined])(
    "explicitly calls notFound() in Layout for unsupported lang %j without falling back to en",
    async (lang) => {
      await expect(
        Layout({
          params: Promise.resolve({ lang }),
          children: null,
        }),
      ).rejects.toThrow(NOT_FOUND_ERROR);

      expect(notFoundMock).toHaveBeenCalledTimes(1);
      expect(getMessagesMock).not.toHaveBeenCalled();
    },
  );

  it.each(["api", "monitoring", "invalid-locale", "EN", ""])(
    "explicitly calls notFound() in generateMetadata for unsupported lang %j",
    async (lang) => {
      await expect(
        generateMetadata({
          params: Promise.resolve({ lang }),
        }),
      ).rejects.toThrow(NOT_FOUND_ERROR);

      expect(notFoundMock).toHaveBeenCalledTimes(1);
      expect(getTranslationsMock).not.toHaveBeenCalled();
    },
  );
});
