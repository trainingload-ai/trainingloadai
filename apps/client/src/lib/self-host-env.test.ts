import { afterEach, describe, expect, it, vi } from "vitest";
import { isSelfHostModeEnabled, isSelfHostModeValue } from "./self-host-env";

describe("self-host-env", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("enables self-host only for recognized modes and explicit truthy literals", () => {
    for (const value of [
      "core-local",
      "CORE-LOCAL",
      "connected",
      "extended",
      "true",
      "TRUE",
      "1",
      "yes",
      "on",
      "  core-local  ",
    ]) {
      expect(isSelfHostModeValue(value)).toBe(true);
      vi.stubEnv("NEXT_PUBLIC_SELF_HOST_MODE", value);
      expect(isSelfHostModeEnabled()).toBe(true);
    }
  });

  it("rejects false/0/off/no, blanks, and unknown values", () => {
    for (const value of [
      undefined,
      null,
      "",
      "   ",
      "false",
      "FALSE",
      "0",
      " 0 ",
      "off",
      "OFF",
      "no",
      "NO",
      "invalid",
    ]) {
      expect(isSelfHostModeValue(value)).toBe(false);
    }

    for (const envValue of ["", "   ", "false", "FALSE", "0", "off", "no"]) {
      vi.stubEnv("NEXT_PUBLIC_SELF_HOST_MODE", envValue);
      expect(isSelfHostModeEnabled()).toBe(false);
    }
  });
});
