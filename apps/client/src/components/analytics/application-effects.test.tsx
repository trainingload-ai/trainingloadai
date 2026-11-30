import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApplicationEffects } from "./application-effects";

const mocks = vi.hoisted(() => ({
  pathname: "/zh/coach-preview",
  analytics: vi.fn(() => null),
  google: vi.fn(() => null),
  locale: vi.fn(() => null),
}));
vi.mock("next/navigation", () => ({ usePathname: () => mocks.pathname }));
vi.mock("./AnalyticsProvider", () => ({ AnalyticsProvider: mocks.analytics }));
vi.mock("./GoogleAnalytics", () => ({ GoogleAnalytics: mocks.google }));
vi.mock("@/components/locale-preference-sync", () => ({
  LocalePreferenceSync: mocks.locale,
}));
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("application effects", () => {
  it("does not mount authentication readers, analytics, or preference writes in the development gallery", () => {
    vi.stubEnv("NODE_ENV", "development");
    mocks.pathname = "/zh/coach-preview";
    render(<ApplicationEffects />);
    expect(mocks.analytics).not.toHaveBeenCalled();
    expect(mocks.google).not.toHaveBeenCalled();
    expect(mocks.locale).not.toHaveBeenCalled();
  });
  it("retains normal product effects outside the gallery", () => {
    vi.stubEnv("NODE_ENV", "development");
    mocks.pathname = "/zh/ai-coach";
    render(<ApplicationEffects />);
    expect(mocks.analytics).toHaveBeenCalled();
    expect(mocks.google).toHaveBeenCalled();
    expect(mocks.locale).toHaveBeenCalled();
  });
});
