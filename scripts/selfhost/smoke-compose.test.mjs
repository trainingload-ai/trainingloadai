import assert from "node:assert/strict";
import test from "node:test";
import YAML from "yaml";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseEnv } from "node:util";
import { fileURLToPath } from "node:url";
import {
  aggregateSmokeCleanupFailure,
  cleanupSmokeResources,
  composeArguments,
  evaluateComposeState,
  materializeReleaseDirectory,
  parseComposePs,
  writeEnvironmentFile,
} from "./smoke-compose.mjs";

test("core-local smoke environments do not inherit the connected map provider", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "compose-smoke-env-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, "fixture");
  await writeEnvironmentFile(path, {
    dataRoot: directory,
    images: { migrate: "migrate", server: "server", client: "client" },
    packageVersion: "1.0.0",
    projectName: "fixture",
    publicOrigin: "http://127.0.0.1:19000",
    httpPort: 19000,
    secrets: { auth: "fixture", database: "fixture", integration: "fixture" },
  });
  const env = parseEnv(await readFile(path, "utf8"));
  assert.equal(env.SELF_HOST_MODE, "core-local");
  assert.equal(env.TELEMETRY_ENABLED, "false");
  assert.equal(env.MAP_PROVIDER, "none");
});

test("runtime and restore containers belong to the instance that manages them", () => {
  for (const directory of ["/tmp/smoke", "/tmp/smoke/clean-restore"]) {
    const args = composeArguments({
      environmentFile: join(directory, ".env.selfhost"),
      projectName: "fixture",
    });
    assert.equal(args[args.indexOf("--project-directory") + 1], directory);
    assert.equal(args[args.indexOf("-f") + 1], join(directory, "compose.yml"));
  }
});

test("only source builds use the repository build context", () => {
  const project = { environmentFile: "/tmp/smoke/.env.selfhost", projectName: "fixture" };
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
  const args = composeArguments({ ...project, build: true });
  assert.equal(args[args.indexOf("--project-directory") + 1], root);
  assert.deepEqual(args.slice(-4), [
    "-f", join(root, "compose.yml"), "-f", join(root, "compose.build.yml"),
  ]);
  assert.ok(!composeArguments(project).includes(join(root, "compose.build.yml")));
});

test("smoke restarts reuse the same local images after safe uninstall", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "compose-smoke-images-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await materializeReleaseDirectory(directory, { localImages: true });
  const model = YAML.parse(await readFile(join(directory, "compose.yml"), "utf8"));
  for (const service of ["postgres", "permissions", "migrate", "server", "client"]) {
    assert.equal(model.services[service].pull_policy, "never", service);
  }
});

test("Compose smoke cleanup attempts every action and preserves every failure", async () => {
  const spawnFailure = new Error("ownership runner failed");
  const removeFailure = new Error("workspace removal failed");
  const calls = [];
  const cleanupErrors = await cleanupSmokeResources({
    cleanupStacks: [
      { composeArgs: ["compose", "--project-name", "first"] },
      { composeArgs: ["compose", "--project-name", "second"] },
    ],
    stackTouched: true,
    workspace: "/private/smoke-workspace",
    uid: 501,
    gid: 20,
    runDocker: async (args, options) => {
      calls.push({ args, options });
      if (calls.length === 1) return { status: 1, error: null };
      if (calls.length === 2) throw spawnFailure;
      if (calls.length === 3) return { status: 2, error: null };
      return { status: 0, error: null };
    },
    removeWorkspace: async (path, options) => {
      calls.push({ path, options });
      throw removeFailure;
    },
  });

  assert.equal(calls.length, 7);
  assert.match(cleanupErrors[0].message, /stop cleanup failed with exit 1/);
  assert.equal(cleanupErrors[1].cause, spawnFailure);
  assert.match(cleanupErrors[2].message, /resource cleanup failed with exit 2/);
  assert.equal(cleanupErrors[3], removeFailure);
  const terminalError = new Error("smoke assertion failed");
  const aggregate = aggregateSmokeCleanupFailure(terminalError, cleanupErrors);
  assert.equal(aggregate instanceof AggregateError, true);
  assert.deepEqual(aggregate.errors, [terminalError, ...cleanupErrors]);
});

test("parses Compose JSON arrays and JSON-lines output", () => {
  const rows = [
    { Service: "postgres", State: "running", Health: "healthy", ExitCode: 0 },
    { Service: "server", State: "running", Health: "healthy", ExitCode: 0 },
  ];
  assert.deepEqual(parseComposePs(JSON.stringify(rows)), rows);
  assert.deepEqual(
    parseComposePs(rows.map((row) => JSON.stringify(row)).join("\n")),
    rows,
  );
});

test("recognizes a healthy stack with successful one-shot jobs", () => {
  const state = evaluateComposeState([
    { Service: "permissions", State: "exited", ExitCode: 0 },
    { Service: "migrate", State: "exited", ExitCode: 0 },
    { Service: "postgres", State: "running", Health: "healthy" },
    { Service: "server", State: "running", Health: "healthy" },
    { Service: "client", State: "running", Health: "healthy" },
  ]);
  assert.deepEqual(state, { failures: [], waiting: [] });
});

test("requires an enabled optional profile service to be healthy", () => {
  const rows = [
    { Service: "permissions", State: "exited", ExitCode: 0 },
    { Service: "migrate", State: "exited", ExitCode: 0 },
    { Service: "postgres", State: "running", Health: "healthy" },
    { Service: "server", State: "running", Health: "healthy" },
    { Service: "client", State: "running", Health: "healthy" },
  ];
  assert.deepEqual(evaluateComposeState(rows, ["optional-worker"]).waiting, [
    "optional-worker:not-running",
  ]);
  assert.deepEqual(
    evaluateComposeState(
      [...rows, { Service: "optional-worker", State: "running", Health: "healthy" }],
      ["optional-worker"],
    ),
    { failures: [], waiting: [] },
  );
});

test("fails fast when migration exits unsuccessfully", () => {
  const state = evaluateComposeState([
    { Service: "migrate", State: "exited", ExitCode: 1 },
  ]);
  assert.deepEqual(state.failures, ["migrate exited with 1"]);
  assert.ok(state.waiting.length > 0);
});
