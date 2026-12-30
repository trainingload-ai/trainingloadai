import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  DESKTOP_SERVER_ALLOWED_ENV_KEYS,
  DESKTOP_USER_ENV_MAX_BYTES,
  formatDesktopServerEnvWarning,
  resolveDesktopServerEnv,
} from "./server-env.js";

test("forwards all 18 whitelisted server env keys from parentEnv with trimming and canonical formatting", () => {
  const dir = mkdtempSync(join(tmpdir(), "tl-desktop-env-parent-"));
  try {
    const result = resolveDesktopServerEnv({
      userDataDir: dir,
      parentEnv: {
        AI_COACH_STREAM_IDLE_TIMEOUT_MS: " 180000 ",
        AI_COACH_STEP_TIMEOUT_MS: "00300000",
        AI_COACH_TOTAL_TIMEOUT_MS: "1000",
        AI_COACH_COMPRESS_TIMEOUT_MS: "15000",
        OLLAMA_STREAM_IDLE_TIMEOUT_MS: "240000",
        REVIEW_MODEL_CALL_TIMEOUT_MS: "3600000",
        AI_PLAN_EXECUTION_ADVICE_TIMEOUT_MS: "180000",
        AI_TODAY_SUGGESTION_TIMEOUT_MS: "210000",
        AI_COACH_EXPLAINER_TIMEOUT_MS: "180000",
        AI_COMPETITION_IMPACT_TIMEOUT_MS: "180000",
        AI_DOCS_FETCH_TIMEOUT_MS: "30000",
        DEEPSEEK_WEB_TOOL_TIMEOUT_MS: "120000",
        AI_WEB_TOOL_TIMEOUT_MS: "45000",
        MEMORY_EXTRACTION_LEASE_MS: "240000",
        AI_COACH_MAX_AGENT_STEPS: "024",
        AI_COACH_REASONING_EFFORT: " HIGH ",
        LOG_FORMAT: " JSON ",
        TZ: " Asia/Shanghai ",
        // Non-whitelisted sensitive and runtime keys must be ignored silently from process.env
        AI_PROVIDER: "openai",
        DATABASE_URL: "postgres://evil",
        HOST: "0.0.0.0",
        PORT: "9999",
        BETTER_AUTH_SECRET: "secret-from-parent",
        EXTERNAL_PROVIDER_CREDENTIAL_SECRET: "secret-cred",
        DESKTOP_INTERNAL_CREDENTIAL: "secret-internal",
        SELF_HOST_MODE: "extended",
        TRUSTED_ORIGINS: "https://evil.example",
        AWS_SECRET_ACCESS_KEY: "aws-secret",
        OPENROUTER_STREAM_IDLE_TIMEOUT_MS: "15000",
      },
    });

    assert.deepEqual(result.env, {
      AI_COACH_STREAM_IDLE_TIMEOUT_MS: "180000",
      AI_COACH_STEP_TIMEOUT_MS: "300000",
      AI_COACH_TOTAL_TIMEOUT_MS: "1000",
      AI_COACH_COMPRESS_TIMEOUT_MS: "15000",
      OLLAMA_STREAM_IDLE_TIMEOUT_MS: "240000",
      REVIEW_MODEL_CALL_TIMEOUT_MS: "3600000",
      AI_PLAN_EXECUTION_ADVICE_TIMEOUT_MS: "180000",
      AI_TODAY_SUGGESTION_TIMEOUT_MS: "210000",
      AI_COACH_EXPLAINER_TIMEOUT_MS: "180000",
      AI_COMPETITION_IMPACT_TIMEOUT_MS: "180000",
      AI_DOCS_FETCH_TIMEOUT_MS: "30000",
      DEEPSEEK_WEB_TOOL_TIMEOUT_MS: "120000",
      AI_WEB_TOOL_TIMEOUT_MS: "45000",
      MEMORY_EXTRACTION_LEASE_MS: "240000",
      AI_COACH_MAX_AGENT_STEPS: "24",
      AI_COACH_REASONING_EFFORT: "high",
      LOG_FORMAT: "json",
      TZ: "Asia/Shanghai",
    });
    assert.deepEqual(
      Object.keys(result.env).sort(),
      [...DESKTOP_SERVER_ALLOWED_ENV_KEYS].sort(),
    );
    assert.deepEqual(result.warnings, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("silently skips missing userData/.env with zero warnings", () => {
  const dir = mkdtempSync(join(tmpdir(), "tl-desktop-env-missing-"));
  try {
    const result = resolveDesktopServerEnv({
      userDataDir: dir,
      parentEnv: {},
    });
    assert.deepEqual(result.env, {});
    assert.deepEqual(result.warnings, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("parses userData/.env with UTF-8 BOM, CRLF, comments, export prefix, quotes, and last-wins duplicates", () => {
  const dir = mkdtempSync(join(tmpdir(), "tl-desktop-env-dotenv-"));
  try {
    const content = [
      "\uFEFF# Local Ollama overrides",
      "",
      "AI_COACH_STREAM_IDLE_TIMEOUT_MS=180000",
      'export AI_COACH_STEP_TIMEOUT_MS="450000"',
      "AI_COACH_TOTAL_TIMEOUT_MS = '900000'",
      "AI_COACH_COMPRESS_TIMEOUT_MS=12000 # inline comment",
      'OLLAMA_STREAM_IDLE_TIMEOUT_MS="240000" # quoted inline comment',
      "REVIEW_MODEL_CALL_TIMEOUT_MS=120000",
      "AI_PLAN_EXECUTION_ADVICE_TIMEOUT_MS=180000",
      "AI_TODAY_SUGGESTION_TIMEOUT_MS=180000",
      "AI_COACH_EXPLAINER_TIMEOUT_MS=180000",
      "AI_COMPETITION_IMPACT_TIMEOUT_MS=180000",
      "AI_DOCS_FETCH_TIMEOUT_MS=15000",
      "DEEPSEEK_WEB_TOOL_TIMEOUT_MS=60000",
      "AI_WEB_TOOL_TIMEOUT_MS=30000",
      "MEMORY_EXTRACTION_LEASE_MS=210000",
      "AI_COACH_MAX_AGENT_STEPS=16",
      "AI_COACH_REASONING_EFFORT=Medium",
      "LOG_FORMAT=Pretty",
      "TZ=Etc/GMT-8",
      // Duplicate key: last occurrence wins
      "AI_COACH_STREAM_IDLE_TIMEOUT_MS=210000",
    ].join("\r\n");
    writeFileSync(join(dir, ".env"), content, "utf8");

    const result = resolveDesktopServerEnv({
      userDataDir: dir,
      parentEnv: {},
    });

    assert.deepEqual(result.env, {
      AI_COACH_STREAM_IDLE_TIMEOUT_MS: "210000",
      AI_COACH_STEP_TIMEOUT_MS: "450000",
      AI_COACH_TOTAL_TIMEOUT_MS: "900000",
      AI_COACH_COMPRESS_TIMEOUT_MS: "12000",
      OLLAMA_STREAM_IDLE_TIMEOUT_MS: "240000",
      REVIEW_MODEL_CALL_TIMEOUT_MS: "120000",
      AI_PLAN_EXECUTION_ADVICE_TIMEOUT_MS: "180000",
      AI_TODAY_SUGGESTION_TIMEOUT_MS: "180000",
      AI_COACH_EXPLAINER_TIMEOUT_MS: "180000",
      AI_COMPETITION_IMPACT_TIMEOUT_MS: "180000",
      AI_DOCS_FETCH_TIMEOUT_MS: "15000",
      DEEPSEEK_WEB_TOOL_TIMEOUT_MS: "60000",
      AI_WEB_TOOL_TIMEOUT_MS: "30000",
      MEMORY_EXTRACTION_LEASE_MS: "210000",
      AI_COACH_MAX_AGENT_STEPS: "16",
      AI_COACH_REASONING_EFFORT: "medium",
      LOG_FORMAT: "pretty",
      TZ: "Etc/GMT-8",
    });
    assert.deepEqual(result.warnings, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("enforces per-key bounds, enums, and strict IANA TZ validation", () => {
  const dir = mkdtempSync(join(tmpdir(), "tl-desktop-env-per-key-"));
  try {
    const validTimezones = ["UTC", "Asia/Shanghai", "America/New_York", "Etc/GMT-8"];
    for (const tz of validTimezones) {
      const ok = resolveDesktopServerEnv({
        userDataDir: dir,
        parentEnv: { TZ: tz },
      });
      assert.deepEqual(ok.env, { TZ: tz });
      assert.deepEqual(ok.warnings, []);
    }

    const validReasoningEfforts = [
      ["minimal", "minimal"],
      [" MINIMAL ", "minimal"],
      ["low", "low"],
      ["medium", "medium"],
      ["high", "high"],
    ] as const;
    for (const [raw, expected] of validReasoningEfforts) {
      const ok = resolveDesktopServerEnv({
        userDataDir: dir,
        parentEnv: { AI_COACH_REASONING_EFFORT: raw },
      });
      assert.deepEqual(ok.env, { AI_COACH_REASONING_EFFORT: expected });
      assert.deepEqual(ok.warnings, []);
    }

    const rejectedCases: Array<[string, string]> = [
      ["REVIEW_MODEL_CALL_TIMEOUT_MS", "5000"],
      ["REVIEW_MODEL_CALL_TIMEOUT_MS", "9999"],
      ["REVIEW_MODEL_CALL_TIMEOUT_MS", "3600001"],
      ["AI_DOCS_FETCH_TIMEOUT_MS", "999"],
      ["AI_DOCS_FETCH_TIMEOUT_MS", "60000"],
      ["DEEPSEEK_WEB_TOOL_TIMEOUT_MS", "120001"],
      ["AI_WEB_TOOL_TIMEOUT_MS", "120001"],
      ["MEMORY_EXTRACTION_LEASE_MS", "29999"],
      ["MEMORY_EXTRACTION_LEASE_MS", "300001"],
      ["AI_COACH_MAX_AGENT_STEPS", "0"],
      ["AI_COACH_MAX_AGENT_STEPS", "64"],
      ["AI_COACH_REASONING_EFFORT", "ultra"],
      ["LOG_FORMAT", "xml"],
      ["TZ", "../../etc/passwd"],
      ["TZ", "/etc/localtime"],
      ["TZ", "Invalid/Zone"],
      ["TZ", ":Asia/Shanghai"],
      ["TZ", "Asia/Shanghai\nEVIL=1"],
      ["TZ", "A".repeat(65)],
    ];

    for (const [key, value] of rejectedCases) {
      const result = resolveDesktopServerEnv({
        userDataDir: dir,
        parentEnv: { [key]: value },
      });
      assert.deepEqual(result.env, {}, `expected rejection for ${key}=${value}`);
      assert.equal(result.warnings.length, 1);
      assert.deepEqual(result.warnings[0], {
        source: "process.env",
        reason: "invalid_value",
        key,
      });
      const formatted = formatDesktopServerEnvWarning(result.warnings[0]);
      assert.equal(formatted.includes(value), false, `leaked value for ${key}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("emits sanitized deprecated_key warning for COACH_REVIEW_UPSTREAM_TIMEOUT_MS without injecting or leaking values", () => {
  const dir = mkdtempSync(join(tmpdir(), "tl-desktop-env-deprecated-"));
  try {
    writeFileSync(
      join(dir, ".env"),
      [
        "COACH_REVIEW_UPSTREAM_TIMEOUT_MS=secret-45000",
        "REVIEW_MODEL_CALL_TIMEOUT_MS=300000",
      ].join("\n"),
      "utf8",
    );

    const result = resolveDesktopServerEnv({
      userDataDir: dir,
      parentEnv: {
        COACH_REVIEW_UPSTREAM_TIMEOUT_MS: "secret-parent-60000",
      },
    });

    assert.deepEqual(result.env, {
      REVIEW_MODEL_CALL_TIMEOUT_MS: "300000",
    });
    assert.deepEqual(result.warnings, [
      {
        source: "userData/.env",
        reason: "deprecated_key",
        key: "COACH_REVIEW_UPSTREAM_TIMEOUT_MS",
        replacement: "REVIEW_MODEL_CALL_TIMEOUT_MS",
        file: ".env",
      },
      {
        source: "process.env",
        reason: "deprecated_key",
        key: "COACH_REVIEW_UPSTREAM_TIMEOUT_MS",
        replacement: "REVIEW_MODEL_CALL_TIMEOUT_MS",
      },
    ]);

    const serialized = JSON.stringify({
      warnings: result.warnings,
      formatted: result.warnings.map(formatDesktopServerEnvWarning),
    });
    assert.equal(serialized.includes("secret-45000"), false);
    assert.equal(serialized.includes("secret-parent-60000"), false);
    assert.equal(serialized.includes("REVIEW_MODEL_CALL_TIMEOUT_MS"), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("enforces priority: valid parentEnv overrides userData/.env, while invalid parentEnv falls back to valid userData/.env", () => {
  const dir = mkdtempSync(join(tmpdir(), "tl-desktop-env-priority-"));
  try {
    writeFileSync(
      join(dir, ".env"),
      [
        "AI_COACH_STREAM_IDLE_TIMEOUT_MS=240000",
        "AI_COACH_STEP_TIMEOUT_MS=480000",
        "AI_COACH_TOTAL_TIMEOUT_MS=900000",
        "TZ=America/New_York",
      ].join("\n"),
      "utf8",
    );

    const result = resolveDesktopServerEnv({
      userDataDir: dir,
      parentEnv: {
        AI_COACH_STREAM_IDLE_TIMEOUT_MS: "300000",
        AI_COACH_STEP_TIMEOUT_MS: "not-a-number-SECRET-TOKEN",
        AI_COACH_COMPRESS_TIMEOUT_MS: "999",
        TZ: "Invalid/Zone",
      },
    });

    assert.deepEqual(result.env, {
      AI_COACH_STREAM_IDLE_TIMEOUT_MS: "300000",
      AI_COACH_STEP_TIMEOUT_MS: "480000",
      AI_COACH_TOTAL_TIMEOUT_MS: "900000",
      TZ: "America/New_York",
    });
    assert.equal(result.warnings.length, 3);
    assert.deepEqual(result.warnings, [
      {
        source: "process.env",
        reason: "invalid_value",
        key: "AI_COACH_STEP_TIMEOUT_MS",
      },
      {
        source: "process.env",
        reason: "invalid_value",
        key: "AI_COACH_COMPRESS_TIMEOUT_MS",
      },
      {
        source: "process.env",
        reason: "invalid_value",
        key: "TZ",
      },
    ]);
    for (const warning of result.warnings) {
      const formatted = formatDesktopServerEnvWarning(warning);
      assert.equal(formatted.includes("SECRET-TOKEN"), false);
      assert.equal(formatted.includes("999"), false);
      assert.equal(formatted.includes("Invalid/Zone"), false);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("rejects invalid, out-of-range, non-integer, and disallowed entries without leaking any values in warnings", () => {
  const dir = mkdtempSync(join(tmpdir(), "tl-desktop-env-invalid-"));
  try {
    const invalidValues = [
      "",
      "0",
      "-1",
      "999",
      "3600001",
      "1.5",
      "1e5",
      "+10000",
      "10 000",
      "abc-leaked-value",
    ];
    for (const bad of invalidValues) {
      const parentResult = resolveDesktopServerEnv({
        userDataDir: dir,
        parentEnv: { AI_COACH_STREAM_IDLE_TIMEOUT_MS: bad },
      });
      assert.deepEqual(parentResult.env, {}, `expected rejection for ${bad}`);
      assert.equal(parentResult.warnings.length, 1);
      const formatted = formatDesktopServerEnvWarning(parentResult.warnings[0]);
      if (bad.trim()) {
        assert.equal(
          formatted.includes(bad.trim()),
          false,
          `warning leaked invalid value ${bad}`,
        );
      }
    }

    writeFileSync(
      join(dir, ".env"),
      [
        "AI_COACH_STREAM_IDLE_TIMEOUT_MS=super-secret-invalid-val",
        "AI_COACH_STEP_TIMEOUT_MS=3600001",
        "AI_COACH_TOTAL_TIMEOUT_MS=999",
        "BETTER_AUTH_SECRET=top-secret-auth-key-value",
        "DATABASE_URL=postgres://user:pass-secret@localhost/db",
        "HOST=0.0.0.0",
        "AI_PROVIDER=openai",
        "OPENROUTER_STREAM_IDLE_TIMEOUT_MS=15000",
        "OLLAMA_STREAM_IDLE_TIMEOUT_MS=180000",
      ].join("\n"),
      "utf8",
    );

    const fileResult = resolveDesktopServerEnv({
      userDataDir: dir,
      parentEnv: {},
    });
    assert.deepEqual(fileResult.env, {
      OLLAMA_STREAM_IDLE_TIMEOUT_MS: "180000",
    });

    const formattedWarnings = fileResult.warnings.map(
      formatDesktopServerEnvWarning,
    );
    const serialized = JSON.stringify({
      warnings: fileResult.warnings,
      formattedWarnings,
    });
    assert.equal(serialized.includes("super-secret-invalid-val"), false);
    assert.equal(serialized.includes("top-secret-auth-key-value"), false);
    assert.equal(serialized.includes("pass-secret"), false);
    assert.equal(serialized.includes("0.0.0.0"), false);
    assert.equal(serialized.includes("3600001"), false);

    assert.ok(
      fileResult.warnings.some(
        (w) =>
          w.source === "userData/.env" &&
          w.reason === "disallowed_key" &&
          w.key === "BETTER_AUTH_SECRET",
      ),
    );
    assert.ok(
      fileResult.warnings.some(
        (w) =>
          w.source === "userData/.env" &&
          w.reason === "disallowed_key" &&
          w.key === "OPENROUTER_STREAM_IDLE_TIMEOUT_MS",
      ),
    );
    assert.ok(
      fileResult.warnings.some(
        (w) =>
          w.source === "userData/.env" &&
          w.reason === "invalid_value" &&
          w.key === "AI_COACH_STREAM_IDLE_TIMEOUT_MS",
      ),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("safely rejects symlink, directory, and oversized (>64 KiB) userData/.env without throwing", () => {
  const baseDir = mkdtempSync(join(tmpdir(), "tl-desktop-env-fs-"));
  try {
    // 1. Symlink
    const symlinkDir = join(baseDir, "symlink-case");
    mkdirSync(symlinkDir);
    const targetFile = join(baseDir, "target.env");
    writeFileSync(
      targetFile,
      "AI_COACH_STREAM_IDLE_TIMEOUT_MS=240000\n",
      "utf8",
    );
    symlinkSync(targetFile, join(symlinkDir, ".env"));

    const symlinkResult = resolveDesktopServerEnv({
      userDataDir: symlinkDir,
      parentEnv: {},
    });
    assert.deepEqual(symlinkResult.env, {});
    assert.deepEqual(symlinkResult.warnings, [
      { source: "userData/.env", reason: "symlink", file: ".env" },
    ]);

    // 2. Directory named .env
    const dirCase = join(baseDir, "dir-case");
    mkdirSync(join(dirCase, ".env"), { recursive: true });
    const dirResult = resolveDesktopServerEnv({
      userDataDir: dirCase,
      parentEnv: {},
    });
    assert.deepEqual(dirResult.env, {});
    assert.deepEqual(dirResult.warnings, [
      { source: "userData/.env", reason: "not_regular_file", file: ".env" },
    ]);

    // 3. Oversized file (> 64 KiB)
    const oversizedDir = join(baseDir, "oversized-case");
    mkdirSync(oversizedDir);
    const oversizedContent =
      "AI_COACH_STREAM_IDLE_TIMEOUT_MS=240000\n" +
      "#".repeat(DESKTOP_USER_ENV_MAX_BYTES + 16);
    writeFileSync(join(oversizedDir, ".env"), oversizedContent, "utf8");
    const oversizedResult = resolveDesktopServerEnv({
      userDataDir: oversizedDir,
      parentEnv: {},
    });
    assert.deepEqual(oversizedResult.env, {});
    assert.deepEqual(oversizedResult.warnings, [
      { source: "userData/.env", reason: "file_too_large", file: ".env" },
    ]);
  } finally {
    rmSync(baseDir, { recursive: true, force: true });
  }
});
