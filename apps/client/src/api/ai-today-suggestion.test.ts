import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));

vi.mock("@/lib/api", () => ({ apiFetch }));

import {
  getAiTodaySuggestion,
  readAuthorizedWeatherLocation,
  recordTodaySuggestionInteraction,
  syncUserLocationContext,
} from "./ai-today-suggestion";

describe("getAiTodaySuggestion", () => {
  beforeEach(() => {
    apiFetch.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("posts locale, timezone, and an ephemeral location", async () => {
    const location = {
      latitude: 31.23,
      longitude: 121.474,
      accuracyMeters: 350,
      capturedAt: "2026-08-15T06:10:00.000Z",
    };
    await getAiTodaySuggestion("zh", "Asia/Shanghai", location);

    expect(apiFetch).toHaveBeenCalledWith("/ai/today-suggestion", {
      method: "POST",
      body: JSON.stringify({
        contractVersion: 3,
        locale: "zh",
        timezone: "Asia/Shanghai",
        location,
      }),
    });
  });

  it("omits blank optional query parameters", async () => {
    await getAiTodaySuggestion(" ", " ");

    expect(apiFetch).toHaveBeenCalledWith("/ai/today-suggestion", {
      method: "POST",
      body: JSON.stringify({ contractVersion: 3 }),
    });
  });

  it("does not read browser location while the public feature flag is disabled", async () => {
    const query = vi.fn();
    vi.stubGlobal("navigator", {
      permissions: { query },
      geolocation: { getCurrentPosition: vi.fn() },
    });

    await expect(readAuthorizedWeatherLocation()).resolves.toBeNull();
    expect(query).not.toHaveBeenCalled();
  });

  it("silently reads and rounds an already-authorized browser location", async () => {
    vi.stubEnv("NEXT_PUBLIC_AI_TODAY_WEATHER_ENABLED", "true");
    const query = vi.fn().mockResolvedValue({ state: "granted" });
    const getCurrentPosition = vi.fn((success: PositionCallback) =>
      success({
        coords: {
          latitude: 31.23049,
          longitude: 121.47351,
          accuracy: 350,
        },
        timestamp: Date.parse("2026-08-15T06:10:00.000Z"),
      } as GeolocationPosition),
    );
    vi.stubGlobal("navigator", {
      permissions: { query },
      geolocation: { getCurrentPosition },
    });

    await expect(readAuthorizedWeatherLocation()).resolves.toEqual({
      latitude: 31.23,
      longitude: 121.47,
      accuracyMeters: 350,
      capturedAt: "2026-08-15T06:10:00.000Z",
    });
    expect(query).toHaveBeenCalledWith({ name: "geolocation" });
  });

  it("syncs rounded 2-decimal coordinates to PUT /users/location-context", async () => {
    await syncUserLocationContext({
      latitude: 31.2349,
      longitude: 121.4751,
      accuracyMeters: 250,
      capturedAt: "2026-08-15T06:10:00.000Z",
    });

    expect(apiFetch).toHaveBeenCalledWith("/users/location-context", {
      method: "PUT",
      body: JSON.stringify({
        latitude: 31.23,
        longitude: 121.48,
        capturedAt: "2026-08-15T06:10:00.000Z",
        accuracyMeters: 250,
      }),
      suppressErrorToast: true,
    });
  });

  it("posts today suggestion interactions with error toast suppressed", async () => {
    await recordTodaySuggestionInteraction("token-1", { kind: "PRESENTED" });

    expect(apiFetch).toHaveBeenCalledWith(
      "/ai/today-suggestion/token-1/interactions",
      {
        method: "POST",
        body: JSON.stringify({ kind: "PRESENTED" }),
        suppressErrorToast: true,
      },
    );
  });
});
