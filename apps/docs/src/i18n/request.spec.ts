import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", () => ({
  getRequestConfig: (factory: unknown) => factory,
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

import { createDocsMessagesLoader } from "./request";

describe("docs i18n request message cache", () => {
  it("merges a non-default locale once and returns the cached frozen object on subsequent calls", async () => {
    const loadLocaleMessages = vi.fn(async (locale: string) =>
      locale === "en"
        ? { common: { title: "Title", fallback: "English" } }
        : { common: { title: "标题" } },
    );
    const mergeSpy = vi.fn(
      <T,>(base: T, override: unknown): T => ({
        ...(base as Record<string, unknown>),
        common: {
          ...((base as Record<string, Record<string, unknown>>).common ?? {}),
          ...((override as Record<string, Record<string, unknown>>).common ??
            {}),
        },
      }) as T,
    );

    const loader = createDocsMessagesLoader({
      defaultLocale: "en",
      loadLocaleMessages,
      merge: mergeSpy,
    });

    const [first, second] = await Promise.all([
      loader.load("zh"),
      loader.load("zh"),
    ]);
    const third = await loader.load("zh");

    expect(first).toBe(second);
    expect(second).toBe(third);
    expect(first).toEqual({
      common: { title: "标题", fallback: "English" },
    });
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen((first as { common: unknown }).common)).toBe(true);
    expect(mergeSpy).toHaveBeenCalledTimes(1);
    expect(loadLocaleMessages).toHaveBeenCalledTimes(2);
  });

  it("evicts failed loads from the cache so subsequent requests can recover", async () => {
    const loadLocaleMessages = vi
      .fn<() => Promise<Record<string, unknown>>>()
      .mockRejectedValueOnce(new Error("transient read failure"))
      .mockResolvedValue({ common: { title: "Recovered" } });

    const loader = createDocsMessagesLoader({
      defaultLocale: "en",
      loadLocaleMessages: () => loadLocaleMessages(),
    });

    await expect(loader.load("ja")).rejects.toThrow("transient read failure");
    await expect(loader.load("ja")).resolves.toEqual({
      common: { title: "Recovered" },
    });
  });
});
