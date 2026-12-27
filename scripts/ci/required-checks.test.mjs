import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { test } from "node:test";
import { parse } from "yaml";

const coreJobs = [
  "static-and-desktop",
  "server-core",
  "client-selfhost",
  "server-selfhost-db",
];

async function readWorkflow(file) {
  return parse(
    await readFile(
      new URL(`../../.github/workflows/${file}`, import.meta.url),
      "utf8",
    ),
  );
}

const core = await readWorkflow("ci.yml");

test("repository guards run independently of path detection", () => {
  const guards = core.jobs["repo-guards"];
  assert.equal(guards.if, undefined);
  assert.equal(guards.needs, undefined);
  assert.equal(guards["continue-on-error"], undefined);
  for (const command of [
    "node --test scripts/ci/*.test.mjs",
    "pnpm boundary:check",
    "pnpm messages:check",
    "pnpm selfhost:inventory:check",
    "pnpm selfhost:docs-contract",
  ]) {
    const step = guards.steps.find((step) => step.run === command);
    assert.ok(step, command);
    assert.equal(step.if, undefined);
    assert.equal(step["continue-on-error"], undefined);
  }
});

test("each test matrix runs every shard without fail-fast", () => {
  for (const [id, script, shards] of [
    ["server-core", "pnpm --dir apps/server test:core", [1, 2, 3]],
    ["client-selfhost", "pnpm --dir apps/client test:selfhost", [1, 2]],
  ]) {
    const { strategy, steps } = core.jobs[id];
    assert.equal(strategy["fail-fast"], false);
    assert.deepEqual(strategy.matrix.shard, shards);
    const step = steps.find((step) => step.run?.startsWith(script));
    assert.equal(step.if, undefined);
    assert.equal(step["continue-on-error"], undefined);
    const command = script + " --shard=${{ matrix.shard }}/" + shards.length;
    assert.ok(step.run === command || step.run.startsWith(command + " "));
  }
});

test("core explicitly reruns suites using real PostgreSQL, including shared fixtures", () => {
  const db = core.jobs["server-selfhost-db"];
  const step = db.steps.find((step) => step.run?.includes("--runTestsByPath"));
  assert.ok(step);
  assert.equal(step.if, undefined);
  assert.equal(step["continue-on-error"], undefined);
  const command = "pnpm --dir apps/server test:core --runTestsByPath ";
  assert.ok(step.run.startsWith(command));
  const suites = step.run.slice(command.length).trim().split(/\s+/);
  assert.ok(suites.every((path) => path.endsWith(".spec.ts")));

  // Adding a DB helper requires reviewing its consumers as well as direct URL users.
  const fixtures = [
    "src/analyze/spec/activity-recompute-postgres.mjs",
    "src/importing/spec/account-rebind-database.mjs",
  ];
  const urls = [
    "ACTIVITY_REBIND_TEST_POSTGRES_URL",
    "CORE_MIGRATION_TEST_POSTGRES_URL",
    "COACH_FACT_TEST_DATABASE_URL",
  ];
  for (const key of urls) assert.ok(db.env[key], key);
  const markers = [...urls, ...fixtures.map((file) => basename(file))];
  const consumers = execFileSync(
    "git",
    [
      "grep",
      "--untracked",
      "-lzF",
      ...markers.flatMap((marker) => ["-e", marker]),
      "--",
      "src/*.ts",
      "src/*.mjs",
      "src/*.js",
      "src/*.cjs",
    ],
    { cwd: new URL("../../apps/server/", import.meta.url), encoding: "utf8" },
  )
    .split("\0")
    .filter(Boolean);
  assert.deepEqual(
    [...suites, ...fixtures].sort(),
    consumers.sort(),
    "Update the PostgreSQL suite list in ci.yml and review new shared fixtures",
  );
});

for (const [workflow, check, jobs] of [
  [core, "core", coreJobs],
  [await readWorkflow("docs.yml"), "docs", ["docs-checks"]],
]) {
  const guards = check === "core" ? ["repo-guards"] : [];
  const job = workflow.jobs[check];
  const changes = workflow.jobs.changes;

  test(`${check} runs every main push independently and cancels only superseded PRs`, () => {
    assert.deepEqual(workflow.on.push, { branches: ["main"] });
    assert.deepEqual(workflow.concurrency, {
      group: `${check}-\${{ github.event_name }}-\${{ github.event.pull_request.number || github.run_id }}`,
      "cancel-in-progress": "${{ github.event_name == 'pull_request' }}",
    });
  });

  test(`${check} reports a required check for every pull request to main`, () => {
    const trigger = workflow.on.pull_request;

    assert.ok(trigger, "required checks must run on pull_request");
    assert.deepEqual(trigger.branches, ["main"]);
    for (const filter of [
      "paths",
      "paths-ignore",
      "branches-ignore",
      "types",
    ]) {
      assert.equal(
        trigger[filter],
        undefined,
        `${filter} can leave a required check pending`,
      );
    }

    assert.ok(job, `branch protection requires the ${check} job name`);
    assert.equal(job.name, check);
    assert.equal(job.if, "always()", "required validation must not be skipped");
    assert.deepEqual(job.needs, ["changes", ...guards, ...jobs]);
    assert.notEqual(
      job["continue-on-error"],
      true,
      "validation failures must block merging",
    );
    assert.deepEqual(workflow.permissions, { contents: "read" });
  });

  test(`${check} pins actions and never persists checkout credentials`, () => {
    for (const { steps } of Object.values(workflow.jobs)) {
      for (const { uses, with: inputs } of steps) {
        if (!uses) continue;
        assert.match(uses, /@[a-f0-9]{40}$/);
        if (uses.startsWith("actions/checkout@")) {
          assert.equal(inputs["persist-credentials"], false);
        }
      }
    }
  });

  test(`${check} only accepts a clean run or an intentional skip`, () => {
    const [gate] = job.steps;
    const env = { CHANGES: "success", RUN_CHECKS: "true" };
    const verify = (overrides) =>
      spawnSync("bash", ["-e", "-c", gate.run], {
        env: { ...env, ...overrides },
      }).status;
    assert.equal(gate.if, undefined);
    assert.notEqual(gate["continue-on-error"], true);
    assert.equal(gate.env.CHANGES, "${{ needs.changes.result }}");
    assert.equal(
      gate.env.RUN_CHECKS,
      `\${{ needs.changes.outputs.run_${check} }}`,
    );
    for (const id of [...guards, ...jobs]) {
      const worker = workflow.jobs[id];
      if (jobs.includes(id)) {
        assert.equal(worker.needs, "changes");
        assert.equal(worker.if, `needs.changes.outputs.run_${check} == 'true'`);
      }
      assert.notEqual(worker["continue-on-error"], true);
      const key = id.replaceAll("-", "_").toUpperCase();
      assert.equal(gate.env[key], `\${{ needs.${id}.result }}`);
      env[key] = "success";
    }
    assert.equal(verify({}), 0);
    const skipped = Object.fromEntries(
      jobs.map((id) => [id.replaceAll("-", "_").toUpperCase(), "skipped"]),
    );
    assert.equal(verify({ ...skipped, RUN_CHECKS: "false" }), 0);
    assert.equal(verify({ RUN_CHECKS: "" }), 1);
    for (const result of ["failure", "cancelled", "skipped"]) {
      assert.equal(verify({ CHANGES: result, RUN_CHECKS: "false" }), 1);
      if (check === "core") {
        assert.equal(
          verify({ ...skipped, REPO_GUARDS: result, RUN_CHECKS: "false" }),
          1,
        );
      }
      for (const key of Object.keys(gate.env).filter(
        (key) => key !== "RUN_CHECKS",
      )) {
        assert.equal(verify({ [key]: result }), 1, `${key}=${result}`);
      }
    }
  });

  test(`${check} filters only known paths and runs on inconclusive diffs`, () => {
    const diff = changes.steps.find((step) => step.id === "diff");
    assert.match(diff.run, /git fetch [^\n]*--filter=blob:none/);
    assert.doesNotMatch(diff.run, /--depth|--shallow/);
    assert.match(diff.run, /git diff [^\n]*--no-renames/);
    assert.equal(
      changes.outputs[`run_${check}`],
      `\${{ steps.diff.outputs.run_${check} }}`,
    );
    // Stub Git transport and feed the workflow real NUL-delimited file names.
    const script = `
      git() {
        case "$1" in
          init|fetch) return 0 ;;
          rev-parse) echo "$SHALLOW" ;;
          merge-base) echo "$BASES" ;;
          diff) cat; return "$DIFF_STATUS" ;;
        esac
      }
      : > "$GITHUB_OUTPUT"
      ${diff.run}
      cat "$GITHUB_OUTPUT"
    `;
    const verify = (
      paths,
      expected,
      {
        event = "pull_request",
        status = 0,
        shallow = false,
        bases = "base",
      } = {},
    ) => {
      const result = spawnSync("bash", ["-e", "-c", script], {
        encoding: "utf8",
        input: paths.map((path) => path + "\0").join(""),
        env: {
          GITHUB_EVENT_NAME: event,
          GITHUB_OUTPUT: join(directory, "output"),
          RUNNER_TEMP: directory,
          BASES: bases,
          SHALLOW: String(shallow),
          DIFF_STATUS: String(status),
        },
      });
      assert.equal(result.status, 0, result.stderr);
      assert.equal(
        result.stdout.trim(),
        `run_${check}=${expected}`,
        paths.join(", "),
      );
    };
    const directory = mkdtempSync(join(tmpdir(), "ci-paths-"));
    try {
      const docs = [
        "apps/docs/package.json",
        "apps/docs/src/page.tsx",
        "apps/docs/a\nb",
        "packages/messages/docs/en/x",
        "scripts/docs/x",
        ".github/workflows/docs.yml",
      ];
      for (const path of docs) verify([path], check === "docs");
      for (const path of [
        "README.md",
        "apps/server/x",
        ".github/workflows/ci.yml",
        "apps/docs-other/x",
      ]) {
        verify([path], check === "core");
        verify([...docs, path], true);
      }
      for (const path of [
        "packages/design-tokens/src/x",
        "packages/shared/x",
        ".npmrc",
        ".nvmrc",
        "package.json",
        "pnpm-lock.yaml",
        "pnpm-workspace.yaml",
      ]) {
        verify([path], true);
      }
      const ignored = check === "core" ? docs : ["apps/server/x"];
      verify(ignored, false);
      verify(ignored, true, { event: "push" });
      verify(ignored, true, { status: 1 });
      verify(ignored, true, { shallow: true });
      verify(ignored, true, { bases: "base1\nbase2" });
      verify([], true);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
}
