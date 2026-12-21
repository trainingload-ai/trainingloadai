import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parse } from "yaml";

const coreJobs = [
  "static-and-desktop",
  "server-core",
  "client-selfhost",
  "server-selfhost-db",
];

for (const [file, check, jobs] of [
  ["ci.yml", "core", coreJobs],
  ["docs.yml", "docs", ["docs-checks"]],
]) {
  const source = await readFile(
    new URL(`../../.github/workflows/${file}`, import.meta.url),
    "utf8",
  );
  const workflow = parse(source);
  const job = workflow.jobs[check];
  const changes = workflow.jobs.changes;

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
    assert.deepEqual(job.needs, ["changes", ...jobs]);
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
    for (const id of jobs) {
      const worker = workflow.jobs[id];
      assert.equal(worker.needs, "changes");
      assert.equal(worker.if, `needs.changes.outputs.run_${check} == 'true'`);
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
      for (const key of Object.keys(gate.env).filter(
        (key) => key !== "RUN_CHECKS",
      )) {
        assert.equal(verify({ [key]: result }), 1, `${key}=${result}`);
      }
    }
  });

  test(`${check} filters only known paths and runs on inconclusive diffs`, () => {
    const diff = changes.steps.find((step) => step.id === "diff");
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
          merge-base) echo base ;;
          diff) cat; return "$DIFF_STATUS" ;;
        esac
      }
      : > "$GITHUB_OUTPUT"
      ${diff.run}
      cat "$GITHUB_OUTPUT"
    `;
    const verify = (paths, expected, event = "pull_request", status = 0) => {
      const result = spawnSync("bash", ["-e", "-c", script], {
        encoding: "utf8",
        input: paths.map((path) => path + "\0").join(""),
        env: {
          GITHUB_EVENT_NAME: event,
          GITHUB_OUTPUT: join(directory, "output"),
          RUNNER_TEMP: directory,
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
      if (check === "docs") {
        for (const path of workflow.on.push.paths)
          verify([path.replace("**", "a/b")], true);
      }
      const ignored = check === "core" ? docs : ["apps/server/x"];
      verify(ignored, false);
      verify(ignored, true, "push");
      verify(ignored, true, "pull_request", 1);
      verify([], true);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
}
