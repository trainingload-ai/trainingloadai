import { beforeEach, describe, expect, it, vi } from "vitest";

import RetiredHealthRedirectPage from "./page";

const redirectMock = vi.hoisted(() => vi.fn());

vi.mock("@/i18n/navigation", () => ({
  redirect: redirectMock,
}));

describe("RetiredHealthRedirectPage", () => {
  beforeEach(() => {
    redirectMock.mockReset();
  });

  it("redirects supported locales from /health to /", async () => {
    await RetiredHealthRedirectPage({
      params: Promise.resolve({ locale: "zh" }),
    });
    expect(redirectMock).toHaveBeenCalledWith({ href: "/", locale: "zh" });

    redirectMock.mockReset();
    await RetiredHealthRedirectPage({
      params: Promise.resolve({ locale: "en" }),
    });
    expect(redirectMock).toHaveBeenCalledWith({ href: "/", locale: "en" });
  });

  it("falls back to the default locale when locale is unsupported", async () => {
    await RetiredHealthRedirectPage({
      params: Promise.resolve({ locale: "xx-invalid" }),
    });
    expect(redirectMock).toHaveBeenCalledWith({ href: "/", locale: "en" });
  });
});
