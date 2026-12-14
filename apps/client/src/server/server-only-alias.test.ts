import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getServerApiBaseUrl } from "@/lib/server-api-base-url";

describe("Vitest server-only module alias (V-4)", () => {
  it("loads server-only modules without per-test vi.mock('server-only')", () => {
    expect(getServerApiBaseUrl()).toMatch(/^https?:\/\//);
  });

  it("aliases server-only to the local stub in both vitest.selfhost.config.ts and vitest.config.ts", () => {
    const clientRoot = process.cwd();
    const stubPath = path.join(clientRoot, "vitest.server-only.ts");
    expect(existsSync(stubPath)).toBe(true);

    for (const configFile of ["vitest.selfhost.config.ts", "vitest.config.ts"]) {
      const content = readFileSync(path.join(clientRoot, configFile), "utf8");
      expect(content).toContain('"server-only"');
      expect(content).toContain("vitest.server-only.ts");
    }
  });
});
