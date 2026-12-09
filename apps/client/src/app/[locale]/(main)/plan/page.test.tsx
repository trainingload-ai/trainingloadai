import { beforeEach, describe, expect, it, vi } from "vitest";
import RetiredPlanRedirectPage from "./page";

const redirectMock = vi.hoisted(() => vi.fn());

vi.mock("@/i18n/navigation", () => ({
  redirect: redirectMock,
}));

describe("RetiredPlanRedirectPage", () => {
  beforeEach(() => {
    redirectMock.mockReset();
  });

  it("redirects supported locales from /plan to home", async () => {
    await RetiredPlanRedirectPage({ params: Promise.resolve({ locale: "zh" }) });
    expect(redirectMock).toHaveBeenCalledWith({ href: "/", locale: "zh" });

    redirectMock.mockReset();
    await RetiredPlanRedirectPage({ params: Promise.resolve({ locale: "en" }) });
    expect(redirectMock).toHaveBeenCalledWith({ href: "/", locale: "en" });
  });

  it("falls back to the default locale when locale is unsupported", async () => {
    await RetiredPlanRedirectPage({
      params: Promise.resolve({ locale: "xx-invalid" }),
    });
    expect(redirectMock).toHaveBeenCalledWith({ href: "/", locale: "en" });
  });
});
