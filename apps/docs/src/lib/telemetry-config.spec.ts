import { describe, expect, it } from "vitest";
import { isDocsTelemetryEnabled } from "./telemetry-config.mjs";

describe("docs telemetry configuration", () => {
  it("keeps managed telemetry enabled when providers are configured", () => {
    expect(isDocsTelemetryEnabled({})).toBe(true);
  });

  it("disables self-host telemetry by default", () => {
    expect(isDocsTelemetryEnabled({
      NEXT_PUBLIC_SELF_HOST_MODE: "core-local",
    })).toBe(false);
  });

  it("requires explicit self-host opt-in", () => {
    expect(isDocsTelemetryEnabled({
      NEXT_PUBLIC_SELF_HOST_MODE: "connected",
      NEXT_PUBLIC_TELEMETRY_ENABLED: "true",
    })).toBe(true);
  });
});
