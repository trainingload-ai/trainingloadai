import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDocsTelemetryEnabled } from "../../apps/docs/src/lib/telemetry-config.mjs";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const requiredConsumers = new Map([
  ["apps/docs/src/lib/posthog-client.ts", ["isDocsTelemetryEnabled()"]],
  ["apps/docs/src/app/[lang]/layout.tsx", ["isDocsTelemetryEnabled()"]],
  [
    "apps/docs/next.config.mjs",
    [
      "allowDemoFrame: !selfHosted",
      "allowManagedApi: !selfHosted",
      "allowTelemetry: telemetryEnabled",
    ],
  ],
]);

test("docs self-host telemetry is opt-in across every runtime sink", async () => {
  const disabled = {
    NEXT_PUBLIC_SELF_HOST_MODE: "core-local",
    NEXT_PUBLIC_TELEMETRY_ENABLED: "false",
  };
  assert.equal(isDocsTelemetryEnabled(disabled), false);

  for (const [path, snippets] of requiredConsumers) {
    const source = await readFile(resolve(repositoryRoot, path), "utf8");
    for (const snippet of snippets) assert.ok(source.includes(snippet), path);
  }
});
