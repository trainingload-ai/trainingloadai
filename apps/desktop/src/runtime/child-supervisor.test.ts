import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { ChildSupervisor } from "./child-supervisor.js";
import { resolveDesktopServerEnv } from "./server-env.js";

const runtimeDirectory = dirname(fileURLToPath(import.meta.url));
const bootstrapPath = join(runtimeDirectory, "child-bootstrap.js");

function waitForLoaded(supervisor: ChildSupervisor): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("Timed out waiting for ChildSupervisor loaded event"));
    }, 10_000);
    supervisor.once("loaded", () => {
      clearTimeout(timer);
      resolve();
    });
    supervisor.once("child-error", (details) => {
      clearTimeout(timer);
      reject(new Error(`Child error: ${JSON.stringify(details)}`));
    });
    supervisor.once("failed", (details) => {
      clearTimeout(timer);
      reject(new Error(`Child failed: ${JSON.stringify(details)}`));
    });
  });
}

test("ChildSupervisor + child-bootstrap forwards only merged whitelisted server vars to server and isolates client, deprecated, and sensitive keys", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tl-desktop-child-env-"));
  const serverProbePath = join(dir, "server-probe.mjs");
  const serverResultPath = join(dir, "server-env.json");
  const clientProbePath = join(dir, "client-probe.mjs");
  const clientResultPath = join(dir, "client-env.json");

  const createProbe = (outputPath: string) => `
import { writeFileSync } from "node:fs";
const keys = [
  "AI_COACH_STREAM_IDLE_TIMEOUT_MS",
  "AI_COACH_STEP_TIMEOUT_MS",
  "AI_COACH_TOTAL_TIMEOUT_MS",
  "AI_COACH_COMPRESS_TIMEOUT_MS",
  "OLLAMA_STREAM_IDLE_TIMEOUT_MS",
  "COACH_REVIEW_UPSTREAM_TIMEOUT_MS",
  "REVIEW_MODEL_CALL_TIMEOUT_MS",
  "AI_TODAY_SUGGESTION_TIMEOUT_MS",
  "AI_COACH_EXPLAINER_TIMEOUT_MS",
  "AI_COMPETITION_IMPACT_TIMEOUT_MS",
  "AI_DOCS_FETCH_TIMEOUT_MS",
  "AI_WEB_TOOL_TIMEOUT_MS",
  "MEMORY_EXTRACTION_LEASE_MS",
  "AI_COACH_MAX_AGENT_STEPS",
  "AI_COACH_REASONING_EFFORT",
  "LOG_FORMAT",
  "TZ",
  "HOST",
  "AI_PROVIDER",
  "BETTER_AUTH_SECRET",
  "SELF_HOST_MODE",
  "DATABASE_URL",
  "AWS_SECRET_ACCESS_KEY",
  "OPENROUTER_STREAM_IDLE_TIMEOUT_MS",
];
const observed = Object.fromEntries(keys.map((key) => [key, process.env[key] ?? null]));
writeFileSync(${JSON.stringify(outputPath)}, JSON.stringify(observed), "utf8");
setInterval(() => {}, 60_000);
`;

  writeFileSync(serverProbePath, createProbe(serverResultPath), "utf8");
  writeFileSync(clientProbePath, createProbe(clientResultPath), "utf8");
  writeFileSync(
    join(dir, ".env"),
    [
      "AI_COACH_STREAM_IDLE_TIMEOUT_MS=180000",
      "AI_COACH_STEP_TIMEOUT_MS=450000",
      "AI_COACH_TOTAL_TIMEOUT_MS=600000",
      "OLLAMA_STREAM_IDLE_TIMEOUT_MS=300000",
      "AI_TODAY_SUGGESTION_TIMEOUT_MS=180000",
      "AI_COACH_EXPLAINER_TIMEOUT_MS=180000",
      "AI_COMPETITION_IMPACT_TIMEOUT_MS=180000",
      "AI_DOCS_FETCH_TIMEOUT_MS=20000",
      "AI_WEB_TOOL_TIMEOUT_MS=45000",
      "MEMORY_EXTRACTION_LEASE_MS=240000",
      "AI_COACH_MAX_AGENT_STEPS=20",
      "AI_COACH_REASONING_EFFORT=medium",
      "LOG_FORMAT=json",
      "TZ=Asia/Shanghai",
      "COACH_REVIEW_UPSTREAM_TIMEOUT_MS=60000",
      "HOST=0.0.0.0",
      "BETTER_AUTH_SECRET=injected-from-dotenv",
      "DATABASE_URL=postgres://injected",
    ].join("\n"),
    "utf8",
  );

  const trackedParentKeys = [
    "AI_COACH_STREAM_IDLE_TIMEOUT_MS",
    "AI_COACH_TOTAL_TIMEOUT_MS",
    "AI_COACH_COMPRESS_TIMEOUT_MS",
    "COACH_REVIEW_UPSTREAM_TIMEOUT_MS",
    "REVIEW_MODEL_CALL_TIMEOUT_MS",
    "AI_COACH_REASONING_EFFORT",
    "TZ",
    "AI_PROVIDER",
    "DATABASE_URL",
    "AWS_SECRET_ACCESS_KEY",
    "OPENROUTER_STREAM_IDLE_TIMEOUT_MS",
  ] as const;
  const savedParent = Object.fromEntries(
    trackedParentKeys.map((k) => [k, process.env[k]]),
  );

  process.env.AI_COACH_STREAM_IDLE_TIMEOUT_MS = "240000";
  process.env.AI_COACH_TOTAL_TIMEOUT_MS = "invalid-timeout";
  process.env.AI_COACH_COMPRESS_TIMEOUT_MS = "15000";
  process.env.COACH_REVIEW_UPSTREAM_TIMEOUT_MS = "60000";
  process.env.REVIEW_MODEL_CALL_TIMEOUT_MS = "180000";
  process.env.AI_COACH_REASONING_EFFORT = "HIGH";
  process.env.TZ = "UTC";
  process.env.AI_PROVIDER = "openai";
  process.env.DATABASE_URL = "postgres://parent-secret";
  process.env.AWS_SECRET_ACCESS_KEY = "parent-aws-secret";
  process.env.OPENROUTER_STREAM_IDLE_TIMEOUT_MS = "15000";

  const resolvedServerEnv = resolveDesktopServerEnv({
    userDataDir: dir,
    parentEnv: process.env,
  });

  const serverSupervisor = new ChildSupervisor({
    name: "server",
    bootstrap: bootstrapPath,
    entry: serverProbePath,
    env: {
      ...resolvedServerEnv.env,
      HOST: "127.0.0.1",
      AI_PROVIDER: "none",
      BETTER_AUTH_SECRET: "desktop-owned-secret",
      SELF_HOST_MODE: "core-local",
    },
    maximumRestarts: 0,
  });

  const clientSupervisor = new ChildSupervisor({
    name: "client",
    bootstrap: bootstrapPath,
    entry: clientProbePath,
    env: {
      SELF_HOST_MODE: "core-local",
    },
    maximumRestarts: 0,
  });

  try {
    const serverLoaded = waitForLoaded(serverSupervisor);
    serverSupervisor.start();
    await serverLoaded;

    const clientLoaded = waitForLoaded(clientSupervisor);
    clientSupervisor.start();
    await clientLoaded;

    const observedServer = JSON.parse(readFileSync(serverResultPath, "utf8"));
    assert.deepEqual(observedServer, {
      AI_COACH_STREAM_IDLE_TIMEOUT_MS: "240000",
      AI_COACH_STEP_TIMEOUT_MS: "450000",
      AI_COACH_TOTAL_TIMEOUT_MS: "600000",
      AI_COACH_COMPRESS_TIMEOUT_MS: "15000",
      OLLAMA_STREAM_IDLE_TIMEOUT_MS: "300000",
      COACH_REVIEW_UPSTREAM_TIMEOUT_MS: null,
      REVIEW_MODEL_CALL_TIMEOUT_MS: "180000",
      AI_TODAY_SUGGESTION_TIMEOUT_MS: "180000",
      AI_COACH_EXPLAINER_TIMEOUT_MS: "180000",
      AI_COMPETITION_IMPACT_TIMEOUT_MS: "180000",
      AI_DOCS_FETCH_TIMEOUT_MS: "20000",
      AI_WEB_TOOL_TIMEOUT_MS: "45000",
      MEMORY_EXTRACTION_LEASE_MS: "240000",
      AI_COACH_MAX_AGENT_STEPS: "20",
      AI_COACH_REASONING_EFFORT: "high",
      LOG_FORMAT: "json",
      TZ: "UTC",
      HOST: "127.0.0.1",
      AI_PROVIDER: "none",
      BETTER_AUTH_SECRET: "desktop-owned-secret",
      SELF_HOST_MODE: "core-local",
      DATABASE_URL: null,
      AWS_SECRET_ACCESS_KEY: null,
      OPENROUTER_STREAM_IDLE_TIMEOUT_MS: null,
    });

    const observedClient = JSON.parse(readFileSync(clientResultPath, "utf8"));
    assert.deepEqual(observedClient, {
      AI_COACH_STREAM_IDLE_TIMEOUT_MS: null,
      AI_COACH_STEP_TIMEOUT_MS: null,
      AI_COACH_TOTAL_TIMEOUT_MS: null,
      AI_COACH_COMPRESS_TIMEOUT_MS: null,
      OLLAMA_STREAM_IDLE_TIMEOUT_MS: null,
      COACH_REVIEW_UPSTREAM_TIMEOUT_MS: null,
      REVIEW_MODEL_CALL_TIMEOUT_MS: null,
      AI_TODAY_SUGGESTION_TIMEOUT_MS: null,
      AI_COACH_EXPLAINER_TIMEOUT_MS: null,
      AI_COMPETITION_IMPACT_TIMEOUT_MS: null,
      AI_DOCS_FETCH_TIMEOUT_MS: null,
      AI_WEB_TOOL_TIMEOUT_MS: null,
      MEMORY_EXTRACTION_LEASE_MS: null,
      AI_COACH_MAX_AGENT_STEPS: null,
      AI_COACH_REASONING_EFFORT: null,
      LOG_FORMAT: null,
      TZ: null,
      HOST: null,
      AI_PROVIDER: null,
      BETTER_AUTH_SECRET: null,
      SELF_HOST_MODE: "core-local",
      DATABASE_URL: null,
      AWS_SECRET_ACCESS_KEY: null,
      OPENROUTER_STREAM_IDLE_TIMEOUT_MS: null,
    });
  } finally {
    await Promise.all([serverSupervisor.stop(), clientSupervisor.stop()]);
    for (const k of trackedParentKeys) {
      if (savedParent[k] === undefined) delete process.env[k];
      else process.env[k] = savedParent[k];
    }
    rmSync(dir, { recursive: true, force: true });
  }
});
