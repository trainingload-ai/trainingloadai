import { beforeEach, describe, expect, it, vi } from "vitest";

import RetiredRoutesRedirectPage from "./page";

const redirectMock = vi.hoisted(() => vi.fn());

vi.mock("@/i18n/navigation", () => ({
  redirect: redirectMock,
}));

describe("RetiredRoutesRedirectPage", () => {
  beforeEach(() => {
    redirectMock.mockReset();
  });

  it("redirects supported locales from /routes to /map", async () => {
    await RetiredRoutesRedirectPage({
      params: Promise.resolve({ locale: "zh" }),
    });
    expect(redirectMock).toHaveBeenCalledWith({ href: "/map", locale: "zh" });

    redirectMock.mockReset();
    await RetiredRoutesRedirectPage({
      params: Promise.resolve({ locale: "en" }),
    });
    expect(redirectMock).toHaveBeenCalledWith({ href: "/map", locale: "en" });
  });

  it("falls back to the default locale when locale is unsupported", async () => {
    await RetiredRoutesRedirectPage({
      params: Promise.resolve({ locale: "xx-invalid" }),
    });
    expect(redirectMock).toHaveBeenCalledWith({ href: "/map", locale: "en" });
  });
});
