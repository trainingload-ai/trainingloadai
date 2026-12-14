import { beforeEach, describe, expect, it, vi } from "vitest";
import RetiredCoachRedirectPage from "./page";

const redirectMock = vi.hoisted(() => vi.fn());

vi.mock("@/i18n/navigation", () => ({
  redirect: redirectMock,
}));

describe("RetiredCoachRedirectPage", () => {
  beforeEach(() => {
    redirectMock.mockReset();
  });

  it("redirects supported locales from /coach to /ai-coach", async () => {
    await RetiredCoachRedirectPage({ params: Promise.resolve({ locale: "zh" }) });
    expect(redirectMock).toHaveBeenCalledWith({
      href: "/ai-coach",
      locale: "zh",
    });

    redirectMock.mockReset();
    await RetiredCoachRedirectPage({ params: Promise.resolve({ locale: "en" }) });
    expect(redirectMock).toHaveBeenCalledWith({
      href: "/ai-coach",
      locale: "en",
    });
  });

  it("falls back to the default locale when locale is unsupported", async () => {
    await RetiredCoachRedirectPage({
      params: Promise.resolve({ locale: "xx-invalid" }),
    });
    expect(redirectMock).toHaveBeenCalledWith({
      href: "/ai-coach",
      locale: "en",
    });
  });
});
