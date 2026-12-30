import { afterEach, describe, expect, it, vi } from "vitest";
import type { NextConfig } from "next";

vi.mock("@next/env", () => ({
  loadEnvConfig: vi.fn(),
}));

vi.mock("next-intl/plugin", () => ({
  default: () => (config: NextConfig) => config,
}));

async function loadNextConfigWithEnv(
  env: Record<string, string | undefined>,
): Promise<NextConfig> {
  vi.resetModules();
  vi.unstubAllEnvs();
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("COACH_E2E", "");
  vi.stubEnv("MARKETING_CAPTURE", "");
  vi.stubEnv("TRAININGLOAD_DESKTOP_BUILD", "");
  for (const [key, value] of Object.entries(env)) {
    vi.stubEnv(key, value ?? "");
  }
  const mod = await import("../next.config");
  return mod.default;
}

function resolveWebpackAliases(config: NextConfig): Record<string, unknown> {
  const webpackConfig = config.webpack?.(
    { resolve: { alias: {} }, module: { rules: [] } },
    { dev: false, isServer: false } as never,
  );
  return (webpackConfig?.resolve?.alias ?? {}) as Record<string, unknown>;
}

describe("next.config.ts self-host build detection", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it.each(["", "   ", "false", "FALSE", "0", "off", "OFF", "no", "NO", "invalid"])(
    "keeps Managed build aliases and image hostnames when NEXT_PUBLIC_SELF_HOST_MODE=%j",
    async (mode) => {
      const config = await loadNextConfigWithEnv({
        NEXT_PUBLIC_SELF_HOST_MODE: mode,
      });

      const hostnames = (config.images?.remotePatterns ?? []).map(
        (pattern) => pattern.hostname,
      );
      expect(hostnames).toContain("thumbs.trainingload.ai");
      expect(config.typescript?.tsconfigPath).toBe("tsconfig.json");

      const aliases = resolveWebpackAliases(config);
      expect(String(aliases["@deployment/analytics"])).toContain(
        "packages/managed-client/src/analytics.ts",
      );
      expect(String(aliases["@deployment/auth-client-plugins"])).toContain(
        "packages/managed-client/src/auth-client-plugins.ts",
      );
    },
  );

  it.each(["core-local", "CORE-LOCAL", "connected", "extended", "true", "1"])(
    "selects Self-host build aliases and drops Managed image hostnames when NEXT_PUBLIC_SELF_HOST_MODE=%j",
    async (mode) => {
      const config = await loadNextConfigWithEnv({
        NEXT_PUBLIC_SELF_HOST_MODE: mode,
      });

      const hostnames = (config.images?.remotePatterns ?? []).map(
        (pattern) => pattern.hostname,
      );
      expect(hostnames).not.toContain("thumbs.trainingload.ai");
      expect(config.typescript?.tsconfigPath).toBe("tsconfig.selfhost.json");

      const aliases = resolveWebpackAliases(config);
      expect(String(aliases["@deployment/analytics"])).toContain(
        "apps/client/src/deployment/analytics.ts",
      );
      expect(String(aliases["@deployment/auth-client-plugins"])).toContain(
        "apps/client/src/deployment/auth-client-plugins.ts",
      );
    },
  );

  it("rejects Desktop build when NEXT_PUBLIC_SELF_HOST_MODE is explicitly false", async () => {
    await expect(
      loadNextConfigWithEnv({
        TRAININGLOAD_DESKTOP_BUILD: "1",
        NEXT_PUBLIC_SELF_HOST_MODE: "false",
      }),
    ).rejects.toThrow("Desktop requires the Self-host client build");
  });
});
