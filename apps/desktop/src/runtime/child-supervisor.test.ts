import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { ChildSupervisor } from "./child-supervisor.js";
import {
  DESKTOP_CLIENT_FORK_ENV,
  resolveDesktopServerEnv,
} from "./server-env.js";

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
  const caCertPath = join(dir, "corp-root-ca.pem");
  writeFileSync(
    caCertPath,
    "-----BEGIN CERTIFICATE-----\nTEST\n-----END CERTIFICATE-----\n",
    "utf8",
  );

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
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "ALL_PROXY",
  "NO_PROXY",
  "no_proxy",
  "http_proxy",
  "https_proxy",
  "NODE_USE_ENV_PROXY",
  "NODE_EXTRA_CA_CERTS",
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
      `NODE_EXTRA_CA_CERTS="${caCertPath}"`,
      "https_proxy=http://corp-proxy.internal:8080",
      "no_proxy=corp.internal",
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
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "ALL_PROXY",
    "NO_PROXY",
    "http_proxy",
    "https_proxy",
    "all_proxy",
    "no_proxy",
    "NODE_EXTRA_CA_CERTS",
    "AI_PROVIDER",
    "DATABASE_URL",
    "AWS_SECRET_ACCESS_KEY",
    "OPENROUTER_STREAM_IDLE_TIMEOUT_MS",
  ] as const;
  const savedParent = Object.fromEntries(
    trackedParentKeys.map((k) => [k, process.env[k]]),
  );

  for (const k of [
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "ALL_PROXY",
    "NO_PROXY",
    "http_proxy",
    "https_proxy",
    "all_proxy",
    "no_proxy",
    "NODE_EXTRA_CA_CERTS",
  ] as const) {
    delete process.env[k];
  }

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
    forkEnv: resolvedServerEnv.forkEnv,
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
    forkEnv: DESKTOP_CLIENT_FORK_ENV,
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
      HTTP_PROXY: null,
      HTTPS_PROXY: "http://corp-proxy.internal:8080",
      ALL_PROXY: null,
      NO_PROXY: "127.0.0.1,localhost,::1,[::1],corp.internal",
      no_proxy: null,
      http_proxy: null,
      https_proxy: null,
      NODE_USE_ENV_PROXY: "1",
      NODE_EXTRA_CA_CERTS: caCertPath,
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
      HTTP_PROXY: null,
      HTTPS_PROXY: null,
      ALL_PROXY: null,
      NO_PROXY: "127.0.0.1,localhost,::1",
      no_proxy: "127.0.0.1,localhost,::1",
      http_proxy: null,
      https_proxy: null,
      NODE_USE_ENV_PROXY: null,
      NODE_EXTRA_CA_CERTS: null,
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

test("ChildSupervisor injects NODE_EXTRA_CA_CERTS, NODE_USE_ENV_PROXY=1, NO_PROXY, and TZ at fork time BEFORE bootstrap IPC, while isolating client", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tl-desktop-fork-probe-"));
  const caCertPath = join(dir, "private-root.pem");
  const serverForkSnapPath = join(dir, "server-fork-snapshot.json");
  const clientForkSnapPath = join(dir, "client-fork-snapshot.json");
  const serverBootstrapProbe = join(dir, "server-bootstrap-probe.mjs");
  const clientBootstrapProbe = join(dir, "client-bootstrap-probe.mjs");
  const dummyEntry = join(dir, "dummy-entry.mjs");

  writeFileSync(
    caCertPath,
    "-----BEGIN CERTIFICATE-----\nPROBE\n-----END CERTIFICATE-----\n",
    "utf8",
  );
  writeFileSync(dummyEntry, "setInterval(() => {}, 60_000);\n", "utf8");

  const makeEarlyBootstrapProbe = (snapshotPath: string) => `
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// Capture startup env BEFORE sending 'ready' or receiving IPC 'start' Object.assign!
const preIpcSnapshot = {
  TZ: process.env.TZ ?? null,
  resolvedTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  HTTP_PROXY: process.env.HTTP_PROXY ?? null,
  HTTPS_PROXY: process.env.HTTPS_PROXY ?? null,
  ALL_PROXY: process.env.ALL_PROXY ?? null,
  NO_PROXY: process.env.NO_PROXY ?? null,
  no_proxy: process.env.no_proxy ?? null,
  NODE_USE_ENV_PROXY: process.env.NODE_USE_ENV_PROXY ?? null,
  NODE_EXTRA_CA_CERTS: process.env.NODE_EXTRA_CA_CERTS ?? null,
  // Defense-in-depth check: disallowed forkEnv keys must never reach child
  BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET ?? null,
  DATABASE_URL: process.env.DATABASE_URL ?? null,
  NODE_OPTIONS: process.env.NODE_OPTIONS ?? null,
  AI_COACH_STEP_TIMEOUT_MS: process.env.AI_COACH_STEP_TIMEOUT_MS ?? null,
};
writeFileSync(${JSON.stringify(snapshotPath)}, JSON.stringify(preIpcSnapshot), "utf8");

process.send?.({ type: "ready" });
process.once("message", async (message) => {
  if (message?.type !== "start") return;
  Object.assign(process.env, message.env);
  await import(pathToFileURL(message.entry).href);
  process.send?.({ type: "loaded" });
});
`;

  writeFileSync(
    serverBootstrapProbe,
    makeEarlyBootstrapProbe(serverForkSnapPath),
    "utf8",
  );
  writeFileSync(
    clientBootstrapProbe,
    makeEarlyBootstrapProbe(clientForkSnapPath),
    "utf8",
  );

  const resolved = resolveDesktopServerEnv({
    userDataDir: dir,
    parentEnv: {
      TZ: "America/New_York",
      HTTPS_PROXY: "http://proxy.corp.local:8080",
      NO_PROXY: "corp.local",
      NODE_EXTRA_CA_CERTS: caCertPath,
      AI_COACH_STEP_TIMEOUT_MS: "420000",
    },
  });

  const serverSupervisor = new ChildSupervisor({
    name: "server",
    bootstrap: serverBootstrapProbe,
    entry: dummyEntry,
    forkEnv: {
      ...resolved.forkEnv,
      // Attempt to smuggle disallowed keys via forkEnv; ChildSupervisor must strip them.
      BETTER_AUTH_SECRET: "smuggled-secret",
      DATABASE_URL: "postgres://smuggled",
      NODE_OPTIONS: "--inspect",
    },
    env: {
      ...resolved.env,
    },
    maximumRestarts: 0,
  });

  const clientSupervisor = new ChildSupervisor({
    name: "client",
    bootstrap: clientBootstrapProbe,
    entry: dummyEntry,
    forkEnv: DESKTOP_CLIENT_FORK_ENV,
    env: {},
    maximumRestarts: 0,
  });

  try {
    const serverLoaded = waitForLoaded(serverSupervisor);
    serverSupervisor.start();
    await serverLoaded;

    const clientLoaded = waitForLoaded(clientSupervisor);
    clientSupervisor.start();
    await clientLoaded;

    const serverPreIpc = JSON.parse(readFileSync(serverForkSnapPath, "utf8"));
    assert.deepEqual(serverPreIpc, {
      TZ: "America/New_York",
      resolvedTimeZone: "America/New_York",
      HTTP_PROXY: null,
      HTTPS_PROXY: "http://proxy.corp.local:8080",
      ALL_PROXY: null,
      NO_PROXY: "127.0.0.1,localhost,::1,[::1],corp.local",
      no_proxy: null,
      NODE_USE_ENV_PROXY: "1",
      NODE_EXTRA_CA_CERTS: caCertPath,
      BETTER_AUTH_SECRET: null,
      DATABASE_URL: null,
      NODE_OPTIONS: null,
      // IPC-only timeout key must NOT be present pre-IPC
      AI_COACH_STEP_TIMEOUT_MS: null,
    });

    const clientPreIpc = JSON.parse(readFileSync(clientForkSnapPath, "utf8"));
    assert.equal(clientPreIpc.HTTP_PROXY, null);
    assert.equal(clientPreIpc.HTTPS_PROXY, null);
    assert.equal(clientPreIpc.ALL_PROXY, null);
    assert.equal(clientPreIpc.NODE_USE_ENV_PROXY, null);
    assert.equal(clientPreIpc.NODE_EXTRA_CA_CERTS, null);
    assert.equal(clientPreIpc.TZ, null);
    assert.equal(clientPreIpc.NO_PROXY, "127.0.0.1,localhost,::1");
    assert.equal(clientPreIpc.no_proxy, "127.0.0.1,localhost,::1");
    assert.equal(clientPreIpc.BETTER_AUTH_SECRET, null);
    assert.equal(clientPreIpc.DATABASE_URL, null);
    assert.equal(clientPreIpc.NODE_OPTIONS, null);
    assert.equal(clientPreIpc.AI_COACH_STEP_TIMEOUT_MS, null);
  } finally {
    await Promise.all([serverSupervisor.stop(), clientSupervisor.stop()]);
    rmSync(dir, { recursive: true, force: true });
  }
});

test("ChildSupervisor real fork() boots cleanly without crashing for socks5, socks5h, mixed HTTP+socks5h, and rejected /proxy.pac URLs", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tl-desktop-fork-socks-"));
  const probeEntry = join(dir, "boot-probe.mjs");

  const scenarios: Array<{
    name: string;
    parentEnv: NodeJS.ProcessEnv;
    expected: {
      HTTP_PROXY: string | null;
      HTTPS_PROXY: string | null;
      NO_PROXY: string | null;
      NODE_USE_ENV_PROXY: string | null;
    };
  }> = [
    {
      name: "socks5h",
      parentEnv: { HTTPS_PROXY: "socks5h://127.0.0.1:1080" },
      expected: {
        HTTP_PROXY: null,
        HTTPS_PROXY: "socks5h://127.0.0.1:1080",
        NO_PROXY: "127.0.0.1,localhost,::1,[::1]",
        NODE_USE_ENV_PROXY: null,
      },
    },
    {
      name: "socks5",
      parentEnv: { HTTPS_PROXY: "socks5://127.0.0.1:1080" },
      expected: {
        HTTP_PROXY: null,
        HTTPS_PROXY: "socks5://127.0.0.1:1080",
        NO_PROXY: "127.0.0.1,localhost,::1,[::1]",
        NODE_USE_ENV_PROXY: null,
      },
    },
    {
      name: "mixed-http-and-socks5h",
      parentEnv: {
        HTTP_PROXY: "http://127.0.0.1:8080",
        HTTPS_PROXY: "socks5h://127.0.0.1:1080",
      },
      expected: {
        HTTP_PROXY: "http://127.0.0.1:8080",
        HTTPS_PROXY: "socks5h://127.0.0.1:1080",
        NO_PROXY: "127.0.0.1,localhost,::1,[::1]",
        NODE_USE_ENV_PROXY: null,
      },
    },
    {
      name: "rejected-proxy-pac-path",
      parentEnv: {
        HTTP_PROXY: "http://proxy.local:8080/proxy.pac",
      },
      expected: {
        HTTP_PROXY: null,
        HTTPS_PROXY: null,
        NO_PROXY: null,
        NODE_USE_ENV_PROXY: null,
      },
    },
  ];

  try {
    for (const scenario of scenarios) {
      const outputPath = join(dir, `${scenario.name}.json`);
      writeFileSync(
        probeEntry,
        `
import { writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(outputPath)}, JSON.stringify({
  HTTP_PROXY: process.env.HTTP_PROXY ?? null,
  HTTPS_PROXY: process.env.HTTPS_PROXY ?? null,
  NO_PROXY: process.env.NO_PROXY ?? null,
  NODE_USE_ENV_PROXY: process.env.NODE_USE_ENV_PROXY ?? null,
}), "utf8");
setInterval(() => {}, 60_000);
`,
        "utf8",
      );

      const resolved = resolveDesktopServerEnv({
        userDataDir: join(dir, `empty-${scenario.name}`),
        parentEnv: scenario.parentEnv,
      });

      const supervisor = new ChildSupervisor({
        name: `server-${scenario.name}`,
        bootstrap: bootstrapPath,
        entry: probeEntry,
        forkEnv: resolved.forkEnv,
        env: resolved.env,
        maximumRestarts: 0,
      });

      try {
        const loaded = waitForLoaded(supervisor);
        supervisor.start();
        await loaded;

        const observed = JSON.parse(readFileSync(outputPath, "utf8"));
        assert.deepEqual(
          observed,
          scenario.expected,
          `unexpected fork env for scenario ${scenario.name}`,
        );
      } finally {
        await supervisor.stop();
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
