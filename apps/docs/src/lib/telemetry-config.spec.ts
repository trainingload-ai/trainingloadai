import { describe, expect, it } from "vitest";
import {
  isDocsTelemetryEnabled,
  isSelfHostedDocs,
  isSelfHostModeValue,
} from "./telemetry-config.mjs";

describe("docs telemetry configuration", () => {
  it("keeps managed telemetry enabled when providers are configured", () => {
    expect(isDocsTelemetryEnabled({})).toBe(true);
  });

  it("disables self-host telemetry by default", () => {
    expect(
      isDocsTelemetryEnabled({
        NEXT_PUBLIC_SELF_HOST_MODE: "core-local",
      }),
    ).toBe(false);
  });

  it("requires explicit self-host opt-in", () => {
    expect(
      isDocsTelemetryEnabled({
        NEXT_PUBLIC_SELF_HOST_MODE: "connected",
        NEXT_PUBLIC_TELEMETRY_ENABLED: "true",
      }),
    ).toBe(true);
  });

  it.each(["", "   ", "false", "FALSE", "0", " 0 ", "off", "OFF", "no", "NO", "invalid"])(
    "treats NEXT_PUBLIC_SELF_HOST_MODE=%j as cloud/managed rather than self-hosted",
    (mode) => {
      expect(isSelfHostModeValue(mode)).toBe(false);
      expect(isSelfHostedDocs({ NEXT_PUBLIC_SELF_HOST_MODE: mode })).toBe(
        false,
      );
      expect(
        isDocsTelemetryEnabled({ NEXT_PUBLIC_SELF_HOST_MODE: mode }),
      ).toBe(true);
    },
  );

  it.each(["core-local", "CORE-LOCAL", "connected", "extended", "true", "1", "yes", "on"])(
    "recognizes NEXT_PUBLIC_SELF_HOST_MODE=%j as self-hosted",
    (mode) => {
      expect(isSelfHostModeValue(mode)).toBe(true);
      expect(isSelfHostedDocs({ NEXT_PUBLIC_SELF_HOST_MODE: mode })).toBe(true);
      expect(
        isDocsTelemetryEnabled({ NEXT_PUBLIC_SELF_HOST_MODE: mode }),
      ).toBe(false);
    },
  );
});
