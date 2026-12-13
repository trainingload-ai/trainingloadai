import { beforeEach, describe, expect, it, vi } from "vitest";

import RetiredFitnessMetricRedirectPage from "./page";

const redirectMock = vi.hoisted(() => vi.fn());

vi.mock("@/i18n/navigation", () => ({
  redirect: redirectMock,
}));

describe("RetiredFitnessMetricRedirectPage", () => {
  beforeEach(() => {
    redirectMock.mockReset();
  });

  it("redirects supported locales from /dashboard/fitness-metric to /", async () => {
    await RetiredFitnessMetricRedirectPage({
      params: Promise.resolve({ locale: "zh" }),
    });
    expect(redirectMock).toHaveBeenCalledWith({ href: "/", locale: "zh" });

    redirectMock.mockReset();
    await RetiredFitnessMetricRedirectPage({
      params: Promise.resolve({ locale: "en" }),
    });
    expect(redirectMock).toHaveBeenCalledWith({ href: "/", locale: "en" });
  });

  it("falls back to the default locale when locale is unsupported", async () => {
    await RetiredFitnessMetricRedirectPage({
      params: Promise.resolve({ locale: "xx-invalid" }),
    });
    expect(redirectMock).toHaveBeenCalledWith({ href: "/", locale: "en" });
  });
});
