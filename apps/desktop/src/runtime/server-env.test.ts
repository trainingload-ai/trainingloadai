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
  DESKTOP_CLIENT_FORK_ENV,
  DESKTOP_EXTRA_CA_CERTS_MAX_BYTES,
  DESKTOP_SERVER_IPC_ALLOWED_ENV_KEYS,
  DESKTOP_USER_ENV_MAX_BYTES,
  formatDesktopServerEnvWarning,
  resolveDesktopServerEnv,
  validateDesktopExtraCaCertsPath,
} from "./server-env.js";

test("forwards all whitelisted IPC server env keys and routes TZ into forkEnv with trimming and canonical formatting", () => {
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
    });
    assert.deepEqual(result.forkEnv, {
      TZ: "Asia/Shanghai",
    });
    assert.deepEqual(
      Object.keys(result.env).sort(),
      [...DESKTOP_SERVER_IPC_ALLOWED_ENV_KEYS].sort(),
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
    assert.deepEqual(result.forkEnv, {});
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
    });
    assert.deepEqual(result.forkEnv, {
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
    const validTimezones = [
      "UTC",
      "Asia/Shanghai",
      "America/New_York",
      "Etc/GMT-8",
    ];
    for (const tz of validTimezones) {
      const ok = resolveDesktopServerEnv({
        userDataDir: dir,
        parentEnv: { TZ: tz },
      });
      assert.deepEqual(ok.env, {});
      assert.deepEqual(ok.forkEnv, { TZ: tz });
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
      assert.deepEqual(
        result.forkEnv,
        {},
        `expected forkEnv rejection for ${key}=${value}`,
      );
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

test("normalizes proxy variables into forkEnv with mandatory loopback NO_PROXY, NODE_USE_ENV_PROXY=1, and zero credential leaks", () => {
  const dir = mkdtempSync(join(tmpdir(), "tl-desktop-env-proxy-"));
  try {
    // 1. Canonicalizes lowercase aliases and resolves uppercase > lowercase within a layer,
    //    while parentEnv > userData/.env across layers.
    writeFileSync(
      join(dir, ".env"),
      [
        "http_proxy=http://dotenv-http:8080",
        "HTTPS_PROXY=https://dotenv-https:8443",
        "all_proxy=socks5h://dotenv-socks:1080",
        "no_proxy=dotenv.internal,LOCALHOST",
      ].join("\n"),
      "utf8",
    );

    const merged = resolveDesktopServerEnv({
      userDataDir: dir,
      parentEnv: {
        HTTP_PROXY: "http://alice:supersecret@proxy.local:8080",
        http_proxy: "http://conflicting-lowercase:9999",
        no_proxy: "corp.internal, 127.0.0.1",
      },
    });

    assert.deepEqual(merged.env, {});
    assert.deepEqual(merged.forkEnv, {
      HTTP_PROXY: "http://alice:supersecret@proxy.local:8080",
      HTTPS_PROXY: "https://dotenv-https:8443",
      ALL_PROXY: "socks5h://dotenv-socks:1080",
      NO_PROXY: "127.0.0.1,localhost,::1,[::1],corp.internal",
      NODE_USE_ENV_PROXY: "1",
    });
    // Conflicting lowercase proxy keys must never be emitted into server forkEnv.
    assert.equal("http_proxy" in merged.forkEnv, false);
    assert.equal("https_proxy" in merged.forkEnv, false);
    assert.equal("all_proxy" in merged.forkEnv, false);
    assert.equal("no_proxy" in merged.forkEnv, false);
    assert.deepEqual(merged.warnings, []);

    // 2. SOCKS5 proxy must NEVER set NODE_USE_ENV_PROXY=1 (prevents Node 22+ pre_execution crash),
    //    while still forcing loopback NO_PROXY. Same for mixed HTTP + SOCKS5 or ALL_PROXY-only HTTP.
    const socksOnly = resolveDesktopServerEnv({
      userDataDir: join(dir, "empty-subdir"),
      parentEnv: {
        https_proxy: "socks5://proxy.internal:1080",
      },
    });
    assert.deepEqual(socksOnly.forkEnv, {
      HTTPS_PROXY: "socks5://proxy.internal:1080",
      NO_PROXY: "127.0.0.1,localhost,::1,[::1]",
    });
    assert.equal("NODE_USE_ENV_PROXY" in socksOnly.forkEnv, false);
    assert.deepEqual(socksOnly.warnings, []);

    const mixedHttpAndSocks = resolveDesktopServerEnv({
      userDataDir: join(dir, "empty-subdir"),
      parentEnv: {
        HTTP_PROXY: "http://127.0.0.1:8080",
        HTTPS_PROXY: "socks5h://127.0.0.1:1080",
      },
    });
    assert.deepEqual(mixedHttpAndSocks.forkEnv, {
      HTTP_PROXY: "http://127.0.0.1:8080",
      HTTPS_PROXY: "socks5h://127.0.0.1:1080",
      NO_PROXY: "127.0.0.1,localhost,::1,[::1]",
    });
    assert.equal("NODE_USE_ENV_PROXY" in mixedHttpAndSocks.forkEnv, false);
    assert.deepEqual(mixedHttpAndSocks.warnings, []);

    const allProxyOnly = resolveDesktopServerEnv({
      userDataDir: join(dir, "empty-subdir"),
      parentEnv: {
        ALL_PROXY: "http://127.0.0.1:8080",
      },
    });
    assert.deepEqual(allProxyOnly.forkEnv, {
      ALL_PROXY: "http://127.0.0.1:8080",
      NO_PROXY: "127.0.0.1,localhost,::1,[::1]",
    });
    assert.equal("NODE_USE_ENV_PROXY" in allProxyOnly.forkEnv, false);
    assert.deepEqual(allProxyOnly.warnings, []);

    const httpProxyWithAllSocks = resolveDesktopServerEnv({
      userDataDir: join(dir, "empty-subdir"),
      parentEnv: {
        HTTP_PROXY: "http://127.0.0.1:8080",
        ALL_PROXY: "socks5h://127.0.0.1:1080",
      },
    });
    assert.equal("NODE_USE_ENV_PROXY" in httpProxyWithAllSocks.forkEnv, false);
    assert.deepEqual(httpProxyWithAllSocks.warnings, []);

    // Pure HTTP/HTTPS proxy without explicit NO_PROXY sets NODE_USE_ENV_PROXY=1 + loopback NO_PROXY
    const pureHttpProxy = resolveDesktopServerEnv({
      userDataDir: join(dir, "empty-subdir"),
      parentEnv: {
        https_proxy: "http://proxy.internal:8080",
      },
    });
    assert.deepEqual(pureHttpProxy.forkEnv, {
      HTTPS_PROXY: "http://proxy.internal:8080",
      NO_PROXY: "127.0.0.1,localhost,::1,[::1]",
      NODE_USE_ENV_PROXY: "1",
    });
    assert.deepEqual(pureHttpProxy.warnings, []);

    // 3. Explicit NO_PROXY without any proxy still merges mandatory loopback but does NOT set NODE_USE_ENV_PROXY
    const onlyNoProxy = resolveDesktopServerEnv({
      userDataDir: join(dir, "empty-subdir"),
      parentEnv: {
        no_proxy: "intranet.local",
      },
    });
    assert.deepEqual(onlyNoProxy.forkEnv, {
      NO_PROXY: "127.0.0.1,localhost,::1,[::1],intranet.local",
    });
    assert.equal("NODE_USE_ENV_PROXY" in onlyNoProxy.forkEnv, false);
    assert.deepEqual(onlyNoProxy.warnings, []);

    // 3b. Wildcard NO_PROXY=* (standalone or in token list) preserves exact "*" without appending loopback hosts
    for (const wildcardNoProxy of ["*", " * ", "corp.internal, *, other.local"]) {
      const wildcardRes = resolveDesktopServerEnv({
        userDataDir: join(dir, "empty-subdir"),
        parentEnv: {
          HTTP_PROXY: "http://proxy.internal:8080",
          NO_PROXY: wildcardNoProxy,
        },
      });
      assert.deepEqual(wildcardRes.forkEnv, {
        HTTP_PROXY: "http://proxy.internal:8080",
        NO_PROXY: "*",
        NODE_USE_ENV_PROXY: "1",
      });
      assert.deepEqual(wildcardRes.warnings, []);
    }

    // 4. Rejects malformed/unsupported proxy URLs with sanitized warnings that NEVER leak credentials
    const badProxyDir = mkdtempSync(join(tmpdir(), "tl-desktop-env-badproxy-"));
    try {
      writeFileSync(
        join(badProxyDir, ".env"),
        [
          "HTTP_PROXY=ftp://alice:supersecret@proxy.local:8080",
          "HTTPS_PROXY=http://alice:supersecret@bad host:8080",
          "ALL_PROXY=http://alice:supersecret@proxy.local:8080\rEVIL=1",
        ].join("\n"),
        "utf8",
      );

      const badResult = resolveDesktopServerEnv({
        userDataDir: badProxyDir,
        parentEnv: {
          HTTP_PROXY: "http://alice:supersecret@proxy.local:8080\nINJECT=1",
          HTTPS_PROXY: "javascript://alice:supersecret@proxy.local:8080",
          all_proxy: "http://:8080",
          NO_PROXY: "corp.local\nBAD=1",
        },
      });

      assert.deepEqual(badResult.env, {});
      assert.deepEqual(badResult.forkEnv, {});
      assert.ok(badResult.warnings.length >= 4);

      // 4b. Rejects proxy URLs with non-root pathname, query string, or fragment (prevents undici parseOrigin crash)
      for (const badPathProxy of [
        "http://alice:supersecret@proxy.local:8080/proxy.pac",
        "http://alice:supersecret@127.0.0.1:7890/ui",
        "http://alice:supersecret@proxy.local:8080?a=1",
        "http://alice:supersecret@proxy.local:8080#frag",
      ]) {
        const res = resolveDesktopServerEnv({
          userDataDir: join(dir, "empty-subdir"),
          parentEnv: { HTTP_PROXY: badPathProxy },
        });
        assert.deepEqual(res.forkEnv, {});
        assert.deepEqual(res.warnings, [
          { source: "process.env", reason: "invalid_value", key: "HTTP_PROXY" },
        ]);
        const formatted = formatDesktopServerEnvWarning(res.warnings[0]);
        assert.equal(formatted.includes("alice"), false);
        assert.equal(formatted.includes("supersecret"), false);
        assert.equal(formatted.includes("proxy.pac"), false);
      }

      const serialized = JSON.stringify({
        warnings: badResult.warnings,
        formatted: badResult.warnings.map(formatDesktopServerEnvWarning),
      });
      assert.equal(serialized.includes("alice"), false);
      assert.equal(serialized.includes("supersecret"), false);
      assert.equal(serialized.includes("proxy.local"), false);
      assert.equal(serialized.includes("INJECT"), false);
      assert.equal(serialized.includes("BAD=1"), false);
    } finally {
      rmSync(badProxyDir, { recursive: true, force: true });
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("validates NODE_EXTRA_CA_CERTS as an existing regular non-symlink file with process.env > userData/.env priority and sanitized warnings", () => {
  const baseDir = mkdtempSync(join(tmpdir(), "tl-desktop-env-ca-"));
  try {
    const validCaFromDotEnv = join(baseDir, "dotenv-root-ca.pem");
    const validCaFromParent = join(baseDir, "parent-root-ca.pem");
    const symlinkCa = join(baseDir, "symlink-ca.pem");
    const dirCa = join(baseDir, "ca-directory");
    const missingCa = join(baseDir, "does-not-exist-secret-ca.pem");

    writeFileSync(
      validCaFromDotEnv,
      "-----BEGIN CERTIFICATE-----\nDOTENV\n-----END CERTIFICATE-----\n",
      "utf8",
    );
    writeFileSync(
      validCaFromParent,
      "-----BEGIN CERTIFICATE-----\nPARENT\n-----END CERTIFICATE-----\n",
      "utf8",
    );
    symlinkSync(validCaFromDotEnv, symlinkCa);
    mkdirSync(dirCa);

    // 1. Valid regular file from userData/.env
    writeFileSync(
      join(baseDir, ".env"),
      `NODE_EXTRA_CA_CERTS="${validCaFromDotEnv}"\n`,
      "utf8",
    );
    const fromDotEnv = resolveDesktopServerEnv({
      userDataDir: baseDir,
      parentEnv: {},
    });
    assert.deepEqual(fromDotEnv.env, {});
    assert.deepEqual(fromDotEnv.forkEnv, {
      NODE_EXTRA_CA_CERTS: validCaFromDotEnv,
    });
    assert.deepEqual(fromDotEnv.warnings, []);

    // 2. Valid parentEnv overrides userData/.env
    const fromParent = resolveDesktopServerEnv({
      userDataDir: baseDir,
      parentEnv: { NODE_EXTRA_CA_CERTS: ` ${validCaFromParent} ` },
    });
    assert.deepEqual(fromParent.forkEnv, {
      NODE_EXTRA_CA_CERTS: validCaFromParent,
    });
    assert.deepEqual(fromParent.warnings, []);

    // 3. Invalid parentEnv (symlink/dir/missing/relative/control/UNC/drive-less/oversized) warns sanitized and falls back to valid userData/.env
    const oversizedCa = join(baseDir, "oversized-ca.pem");
    writeFileSync(
      oversizedCa,
      Buffer.alloc(DESKTOP_EXTRA_CA_CERTS_MAX_BYTES + 1, "A"),
    );

    for (const [badPath, expectedReason] of [
      [symlinkCa, "symlink"],
      [dirCa, "not_regular_file"],
      [missingCa, "invalid_value"],
      ["relative/ca.pem", "invalid_value"],
      [`${validCaFromParent}\0evil`, "invalid_value"],
      ["\\\\host\\share\\ca.pem", "invalid_value"],
      ["//host/share/ca.pem", "invalid_value"],
      ["\\ca.pem", "invalid_value"],
      [oversizedCa, "file_too_large"],
    ] as const) {
      const fallback = resolveDesktopServerEnv({
        userDataDir: baseDir,
        parentEnv: { NODE_EXTRA_CA_CERTS: badPath },
      });
      assert.deepEqual(fallback.forkEnv, {
        NODE_EXTRA_CA_CERTS: validCaFromDotEnv,
      });
      assert.deepEqual(fallback.warnings, [
        {
          source: "process.env",
          reason: expectedReason,
          key: "NODE_EXTRA_CA_CERTS",
        },
      ]);
      const formatted = formatDesktopServerEnvWarning(fallback.warnings[0]);
      assert.equal(formatted.includes(badPath), false);
      assert.equal(formatted.includes("secret-ca"), false);
      assert.equal(formatted.includes("BEGIN CERTIFICATE"), false);
    }

    // Explicit win32 path validation check: reject drive-less root and UNC paths on win32
    assert.deepEqual(validateDesktopExtraCaCertsPath("\\ca.pem", "win32"), {
      ok: false,
      reason: "invalid_value",
    });
    assert.deepEqual(
      validateDesktopExtraCaCertsPath("\\\\server\\share\\ca.pem", "win32"),
      { ok: false, reason: "invalid_value" },
    );
    assert.deepEqual(
      validateDesktopExtraCaCertsPath("/unix/style/ca.pem", "win32"),
      { ok: false, reason: "invalid_value" },
    );

    // 4. Rejects invalid CA in userData/.env without throwing or blocking startup
    const badDotEnvDir = mkdtempSync(join(tmpdir(), "tl-desktop-env-ca-bad-"));
    try {
      writeFileSync(
        join(badDotEnvDir, ".env"),
        `NODE_EXTRA_CA_CERTS="${symlinkCa}"\n`,
        "utf8",
      );
      const res = resolveDesktopServerEnv({
        userDataDir: badDotEnvDir,
        parentEnv: {},
      });
      assert.deepEqual(res.forkEnv, {});
      assert.deepEqual(res.warnings, [
        {
          source: "userData/.env",
          reason: "symlink",
          key: "NODE_EXTRA_CA_CERTS",
          file: ".env",
        },
      ]);
    } finally {
      rmSync(badDotEnvDir, { recursive: true, force: true });
    }
  } finally {
    rmSync(baseDir, { recursive: true, force: true });
  }
});

test("exposes locked loopback-only DESKTOP_CLIENT_FORK_ENV with zero proxy/CA keys", () => {
  assert.deepEqual(DESKTOP_CLIENT_FORK_ENV, {
    NO_PROXY: "127.0.0.1,localhost,::1",
    no_proxy: "127.0.0.1,localhost,::1",
  });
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
    });
    assert.deepEqual(result.forkEnv, {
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
