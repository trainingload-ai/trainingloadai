import {
  accessSync,
  closeSync,
  constants as fsConstants,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
} from "node:fs";
import { isAbsolute, join } from "node:path";

export const DESKTOP_SERVER_TIMEOUT_MIN_MS = 1_000;
export const DESKTOP_SERVER_TIMEOUT_MAX_MS = 3_600_000;
export const DESKTOP_USER_ENV_FILENAME = ".env";
export const DESKTOP_USER_ENV_MAX_BYTES = 64 * 1024;
export const DESKTOP_EXTRA_CA_CERTS_MAX_BYTES = 5 * 1024 * 1024;
export const DESKTOP_LOOPBACK_NO_PROXY = "127.0.0.1,localhost,::1";
export const DESKTOP_SERVER_LOOPBACK_NO_PROXY_ENTRIES = [
  "127.0.0.1",
  "localhost",
  "::1",
  "[::1]",
] as const;

export const DESKTOP_CLIENT_FORK_ENV: Readonly<Record<string, string>> =
  Object.freeze({
    NO_PROXY: DESKTOP_LOOPBACK_NO_PROXY,
    no_proxy: DESKTOP_LOOPBACK_NO_PROXY,
  });

type IntRule = {
  kind: "int";
  min: number;
  max: number;
};

type EnumRule = {
  kind: "enum";
  values: readonly string[];
};

type TimezoneRule = {
  kind: "timezone";
};

export type DesktopServerEnvRule = IntRule | EnumRule | TimezoneRule;

export const DESKTOP_SERVER_TIMEOUT_ENV_RULES = {
  AI_COACH_STREAM_IDLE_TIMEOUT_MS: {
    kind: "int",
    min: 1_000,
    max: 3_600_000,
  },
  AI_COACH_STEP_TIMEOUT_MS: { kind: "int", min: 1_000, max: 3_600_000 },
  AI_COACH_TOTAL_TIMEOUT_MS: { kind: "int", min: 1_000, max: 3_600_000 },
  AI_COACH_COMPRESS_TIMEOUT_MS: { kind: "int", min: 1_000, max: 3_600_000 },
  OLLAMA_STREAM_IDLE_TIMEOUT_MS: { kind: "int", min: 1_000, max: 3_600_000 },
  REVIEW_MODEL_CALL_TIMEOUT_MS: { kind: "int", min: 10_000, max: 3_600_000 },
  AI_PLAN_EXECUTION_ADVICE_TIMEOUT_MS: {
    kind: "int",
    min: 1_000,
    max: 3_600_000,
  },
  AI_TODAY_SUGGESTION_TIMEOUT_MS: { kind: "int", min: 1_000, max: 3_600_000 },
  AI_COACH_EXPLAINER_TIMEOUT_MS: { kind: "int", min: 1_000, max: 3_600_000 },
  AI_COMPETITION_IMPACT_TIMEOUT_MS: {
    kind: "int",
    min: 1_000,
    max: 3_600_000,
  },
  AI_DOCS_FETCH_TIMEOUT_MS: { kind: "int", min: 1_000, max: 30_000 },
  DEEPSEEK_WEB_TOOL_TIMEOUT_MS: { kind: "int", min: 1_000, max: 120_000 },
  AI_WEB_TOOL_TIMEOUT_MS: { kind: "int", min: 1_000, max: 120_000 },
  MEMORY_EXTRACTION_LEASE_MS: { kind: "int", min: 30_000, max: 300_000 },
} as const satisfies Record<string, IntRule>;

export const DESKTOP_SERVER_TUNING_ENV_RULES = {
  AI_COACH_MAX_AGENT_STEPS: { kind: "int", min: 1, max: 32 },
  AI_COACH_REASONING_EFFORT: {
    kind: "enum",
    values: ["minimal", "low", "medium", "high"] as const,
  },
  LOG_FORMAT: {
    kind: "enum",
    values: ["pretty", "json"] as const,
  },
  TZ: { kind: "timezone" },
} as const satisfies Record<string, DesktopServerEnvRule>;

export const DESKTOP_SERVER_IPC_ENV_RULES = {
  ...DESKTOP_SERVER_TIMEOUT_ENV_RULES,
  AI_COACH_MAX_AGENT_STEPS:
    DESKTOP_SERVER_TUNING_ENV_RULES.AI_COACH_MAX_AGENT_STEPS,
  AI_COACH_REASONING_EFFORT:
    DESKTOP_SERVER_TUNING_ENV_RULES.AI_COACH_REASONING_EFFORT,
  LOG_FORMAT: DESKTOP_SERVER_TUNING_ENV_RULES.LOG_FORMAT,
} as const satisfies Record<string, DesktopServerEnvRule>;

export const DESKTOP_SERVER_ENV_RULES = {
  ...DESKTOP_SERVER_TIMEOUT_ENV_RULES,
  ...DESKTOP_SERVER_TUNING_ENV_RULES,
} as const satisfies Record<string, DesktopServerEnvRule>;

export const DESKTOP_SERVER_TIMEOUT_ENV_KEYS = Object.keys(
  DESKTOP_SERVER_TIMEOUT_ENV_RULES,
) as Array<keyof typeof DESKTOP_SERVER_TIMEOUT_ENV_RULES>;

export const DESKTOP_SERVER_TUNING_ENV_KEYS = Object.keys(
  DESKTOP_SERVER_TUNING_ENV_RULES,
) as Array<keyof typeof DESKTOP_SERVER_TUNING_ENV_RULES>;

export const DESKTOP_SERVER_IPC_ALLOWED_ENV_KEYS = Object.keys(
  DESKTOP_SERVER_IPC_ENV_RULES,
) as Array<keyof typeof DESKTOP_SERVER_IPC_ENV_RULES>;

export const DESKTOP_SERVER_ALLOWED_ENV_KEYS = Object.keys(
  DESKTOP_SERVER_ENV_RULES,
) as Array<keyof typeof DESKTOP_SERVER_ENV_RULES>;

export const DESKTOP_SERVER_PROXY_KEY_PAIRS = [
  ["HTTP_PROXY", "http_proxy"],
  ["HTTPS_PROXY", "https_proxy"],
  ["ALL_PROXY", "all_proxy"],
] as const;

export const DESKTOP_SERVER_NO_PROXY_KEY_PAIR = ["NO_PROXY", "no_proxy"] as const;

export const DESKTOP_SERVER_FORK_INPUT_KEYS = [
  "TZ",
  "HTTP_PROXY",
  "http_proxy",
  "HTTPS_PROXY",
  "https_proxy",
  "ALL_PROXY",
  "all_proxy",
  "NO_PROXY",
  "no_proxy",
  "NODE_EXTRA_CA_CERTS",
] as const;

export type DesktopServerTimeoutEnvKey =
  keyof typeof DESKTOP_SERVER_TIMEOUT_ENV_RULES;
export type DesktopServerTuningEnvKey =
  keyof typeof DESKTOP_SERVER_TUNING_ENV_RULES;
export type DesktopServerIpcAllowedEnvKey =
  keyof typeof DESKTOP_SERVER_IPC_ENV_RULES;
export type DesktopServerAllowedEnvKey =
  keyof typeof DESKTOP_SERVER_ENV_RULES;
export type DesktopServerForkInputKey =
  (typeof DESKTOP_SERVER_FORK_INPUT_KEYS)[number];
type DotEnvAcceptedKey =
  | DesktopServerIpcAllowedEnvKey
  | DesktopServerForkInputKey;

export const DEPRECATED_DESKTOP_SERVER_ENV_KEYS = {
  COACH_REVIEW_UPSTREAM_TIMEOUT_MS: "REVIEW_MODEL_CALL_TIMEOUT_MS",
} as const;

const DOTENV_ACCEPTED_KEY_SET = new Set<string>([
  ...DESKTOP_SERVER_IPC_ALLOWED_ENV_KEYS,
  ...DESKTOP_SERVER_FORK_INPUT_KEYS,
]);
const POSITIVE_DIGITS_PATTERN = /^\d+$/;
const IANA_TIMEZONE_PATTERN = /^[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+)*$/;
const MAX_TIMEZONE_LENGTH = 64;
const CONTROL_OR_SPACE_PATTERN = /[\s\r\n\t\u0000-\u001f\u007f]/;
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;
const ALLOWED_PROXY_PROTOCOLS = new Set([
  "http:",
  "https:",
  "socks5:",
  "socks5h:",
]);
const MAX_NO_PROXY_LENGTH = 4_096;

export interface DesktopServerEnvWarning {
  source: "process.env" | "userData/.env";
  reason:
    | "invalid_value"
    | "disallowed_key"
    | "deprecated_key"
    | "symlink"
    | "not_regular_file"
    | "file_too_large"
    | "read_error";
  key?: string;
  replacement?: string;
  file?: string;
}

export interface ResolvedDesktopServerEnv {
  /** Runtime overrides passed via IPC after child-bootstrap handshake. */
  env: Record<string, string>;
  /**
   * Startup-time environment passed directly to child_process.fork({ env })
   * before Node/OpenSSL/Intl initialization (TZ, proxy settings,
   * NODE_USE_ENV_PROXY, NODE_EXTRA_CA_CERTS).
   */
  forkEnv: Record<string, string>;
  warnings: DesktopServerEnvWarning[];
}

function validateBoundedPositiveInt(
  raw: unknown,
  min: number,
  max: number,
): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!POSITIVE_DIGITS_PATTERN.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    return null;
  }
  return String(parsed);
}

function validateEnumValue(
  raw: unknown,
  allowedValues: readonly string[],
): string | null {
  if (typeof raw !== "string") return null;
  const normalized = raw.trim().toLowerCase();
  if (!normalized || !allowedValues.includes(normalized)) return null;
  return normalized;
}

function validateIanaTimeZone(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (
    !trimmed ||
    trimmed.length > MAX_TIMEZONE_LENGTH ||
    trimmed.includes("..") ||
    !IANA_TIMEZONE_PATTERN.test(trimmed)
  ) {
    return null;
  }
  try {
    new Intl.DateTimeFormat(undefined, { timeZone: trimmed });
    return trimmed;
  } catch {
    return null;
  }
}

export function validateDesktopProxyUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || CONTROL_OR_SPACE_PATTERN.test(trimmed)) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (!ALLOWED_PROXY_PROTOCOLS.has(parsed.protocol)) return null;
  if (
    !parsed.hostname ||
    parsed.search !== "" ||
    parsed.hash !== "" ||
    (parsed.pathname !== "" && parsed.pathname !== "/") ||
    trimmed.endsWith("?") ||
    trimmed.endsWith("#")
  ) {
    return null;
  }
  return trimmed;
}

function getProxyUrlProtocol(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    return new URL(raw).protocol;
  } catch {
    return null;
  }
}

function isHttpOrHttpsProxyProtocol(protocol: string | null): boolean {
  return protocol === "http:" || protocol === "https:";
}

function isSocksProxyProtocol(protocol: string | null): boolean {
  return protocol === "socks5:" || protocol === "socks5h:";
}

export function validateDesktopNoProxyValue(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  if (raw.length > MAX_NO_PROXY_LENGTH || CONTROL_CHAR_PATTERN.test(raw)) {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return trimmed;
}

export function mergeDesktopServerLoopbackNoProxy(rawNoProxy?: string): string {
  if (typeof rawNoProxy === "string") {
    const trimmed = rawNoProxy.trim();
    if (trimmed === "*") {
      return "*";
    }
    if (trimmed) {
      const tokens = trimmed
        .split(/[,\s]+/)
        .map((token) => token.trim())
        .filter(Boolean);
      if (tokens.includes("*")) {
        return "*";
      }
    }
  }

  const seen = new Set<string>();
  const entries: string[] = [];

  for (const loopback of DESKTOP_SERVER_LOOPBACK_NO_PROXY_ENTRIES) {
    seen.add(loopback.toLowerCase());
    entries.push(loopback);
  }

  if (typeof rawNoProxy === "string" && rawNoProxy.trim()) {
    for (const token of rawNoProxy.split(/[,\s]+/)) {
      const cleaned = token.trim();
      if (!cleaned) continue;
      const lower = cleaned.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      entries.push(cleaned);
    }
  }

  return entries.join(",");
}

type ExtraCaCertsValidationResult =
  | { ok: true; value: string }
  | {
      ok: false;
      reason:
        | "invalid_value"
        | "symlink"
        | "not_regular_file"
        | "file_too_large"
        | "read_error";
    };

const WINDOWS_DRIVE_ROOT_PATTERN = /^[A-Za-z]:[\\/]/;

function isSafeLocalAbsoluteCaPath(
  trimmed: string,
  platform: NodeJS.Platform,
): boolean {
  // Reject UNC network paths (\\host\share, //host/share) and drive-less
  // Windows root paths (\ca.pem) before touching the filesystem.
  if (
    trimmed.startsWith("\\\\") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("\\")
  ) {
    return false;
  }
  if (platform === "win32") {
    return WINDOWS_DRIVE_ROOT_PATTERN.test(trimmed);
  }
  return isAbsolute(trimmed);
}

export function validateDesktopExtraCaCertsPath(
  raw: unknown,
  platform: NodeJS.Platform = process.platform,
): ExtraCaCertsValidationResult {
  if (typeof raw !== "string") {
    return { ok: false, reason: "invalid_value" };
  }
  const trimmed = raw.trim();
  if (
    !trimmed ||
    CONTROL_CHAR_PATTERN.test(trimmed) ||
    !isSafeLocalAbsoluteCaPath(trimmed, platform)
  ) {
    return { ok: false, reason: "invalid_value" };
  }

  let stat;
  try {
    stat = lstatSync(trimmed);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT" || code === "ENOTDIR") {
      return { ok: false, reason: "invalid_value" };
    }
    return { ok: false, reason: "read_error" };
  }

  if (stat.isSymbolicLink()) {
    return { ok: false, reason: "symlink" };
  }
  if (!stat.isFile()) {
    return { ok: false, reason: "not_regular_file" };
  }
  if (stat.size > DESKTOP_EXTRA_CA_CERTS_MAX_BYTES) {
    return { ok: false, reason: "file_too_large" };
  }

  try {
    accessSync(trimmed, fsConstants.R_OK);
  } catch {
    return { ok: false, reason: "read_error" };
  }

  return { ok: true, value: trimmed };
}

export function validateDesktopServerTimeoutValue(
  raw: unknown,
): string | null {
  return validateBoundedPositiveInt(
    raw,
    DESKTOP_SERVER_TIMEOUT_MIN_MS,
    DESKTOP_SERVER_TIMEOUT_MAX_MS,
  );
}

export function validateDesktopServerEnvValue(
  key: DesktopServerAllowedEnvKey,
  raw: unknown,
): string | null {
  const rule = DESKTOP_SERVER_ENV_RULES[key];
  if (rule.kind === "int") {
    return validateBoundedPositiveInt(raw, rule.min, rule.max);
  }
  if (rule.kind === "enum") {
    return validateEnumValue(raw, rule.values);
  }
  return validateIanaTimeZone(raw);
}

export function formatDesktopServerEnvWarning(
  warning: DesktopServerEnvWarning,
): string {
  const parts = [
    "[desktop-server-env]",
    `source=${warning.source}`,
    `reason=${warning.reason}`,
  ];
  if (warning.file) parts.push(`file=${warning.file}`);
  if (warning.key) parts.push(`key=${warning.key}`);
  if (warning.replacement) parts.push(`replacement=${warning.replacement}`);
  return parts.join(" ");
}

function parseDotEnvValue(rawValue: string): string {
  const trimmed = rawValue.trim();
  if (!trimmed) return "";

  const firstChar = trimmed[0];
  if (firstChar === '"' || firstChar === "'") {
    const closingIndex = trimmed.indexOf(firstChar, 1);
    if (closingIndex > 0) {
      const trailing = trimmed.slice(closingIndex + 1).trim();
      if (!trailing || trailing.startsWith("#")) {
        return trimmed.slice(1, closingIndex);
      }
    }
    // Unclosed or malformed quoted value: return as-is so strict validation rejects it.
    return trimmed;
  }

  return trimmed.replace(/\s+#.*$/, "").trim();
}

function readUserDataDotEnvFile(userDataDir: string): {
  content: string | null;
  warning?: DesktopServerEnvWarning;
} {
  const filePath = join(userDataDir, DESKTOP_USER_ENV_FILENAME);

  let preStat;
  try {
    preStat = lstatSync(filePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
      return { content: null };
    }
    return {
      content: null,
      warning: {
        source: "userData/.env",
        reason: "read_error",
        file: DESKTOP_USER_ENV_FILENAME,
      },
    };
  }

  if (preStat.isSymbolicLink()) {
    return {
      content: null,
      warning: {
        source: "userData/.env",
        reason: "symlink",
        file: DESKTOP_USER_ENV_FILENAME,
      },
    };
  }

  if (!preStat.isFile()) {
    return {
      content: null,
      warning: {
        source: "userData/.env",
        reason: "not_regular_file",
        file: DESKTOP_USER_ENV_FILENAME,
      },
    };
  }

  if (preStat.size > DESKTOP_USER_ENV_MAX_BYTES) {
    return {
      content: null,
      warning: {
        source: "userData/.env",
        reason: "file_too_large",
        file: DESKTOP_USER_ENV_FILENAME,
      },
    };
  }

  const openFlags =
    fsConstants.O_RDONLY |
    (typeof fsConstants.O_NOFOLLOW === "number" ? fsConstants.O_NOFOLLOW : 0);

  let fd: number | null = null;
  try {
    fd = openSync(filePath, openFlags);
    const fdStat = fstatSync(fd);
    if (!fdStat.isFile()) {
      return {
        content: null,
        warning: {
          source: "userData/.env",
          reason: "not_regular_file",
          file: DESKTOP_USER_ENV_FILENAME,
        },
      };
    }
    if (fdStat.size > DESKTOP_USER_ENV_MAX_BYTES) {
      return {
        content: null,
        warning: {
          source: "userData/.env",
          reason: "file_too_large",
          file: DESKTOP_USER_ENV_FILENAME,
        },
      };
    }

    const buffer = Buffer.alloc(DESKTOP_USER_ENV_MAX_BYTES + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const bytesRead = readSync(
        fd,
        buffer,
        offset,
        buffer.length - offset,
        null,
      );
      if (bytesRead === 0) break;
      offset += bytesRead;
      if (offset > DESKTOP_USER_ENV_MAX_BYTES) {
        return {
          content: null,
          warning: {
            source: "userData/.env",
            reason: "file_too_large",
            file: DESKTOP_USER_ENV_FILENAME,
          },
        };
      }
    }
    return { content: buffer.subarray(0, offset).toString("utf8") };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT") {
      return { content: null };
    }
    if (code === "ELOOP") {
      return {
        content: null,
        warning: {
          source: "userData/.env",
          reason: "symlink",
          file: DESKTOP_USER_ENV_FILENAME,
        },
      };
    }
    return {
      content: null,
      warning: {
        source: "userData/.env",
        reason: "read_error",
        file: DESKTOP_USER_ENV_FILENAME,
      },
    };
  } finally {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        // Ignore close errors on cleanup.
      }
    }
  }
}

function parseUserDataDotEnv(
  content: string,
  warnings: DesktopServerEnvWarning[],
): Map<DotEnvAcceptedKey, string> {
  const entries = new Map<DotEnvAcceptedKey, string>();
  const normalized = content.replace(/^\uFEFF/, "");

  for (const rawLine of normalized.split(/\r?\n/)) {
    const trimmedLine = rawLine.trim();
    if (!trimmedLine || trimmedLine.startsWith("#")) continue;

    const withoutExport = trimmedLine.replace(/^export\s+/, "");
    const eqIndex = withoutExport.indexOf("=");
    if (eqIndex <= 0) continue;

    const key = withoutExport.slice(0, eqIndex).trim();
    if (!key) continue;

    if (
      Object.prototype.hasOwnProperty.call(
        DEPRECATED_DESKTOP_SERVER_ENV_KEYS,
        key,
      )
    ) {
      warnings.push({
        source: "userData/.env",
        reason: "deprecated_key",
        key,
        replacement:
          DEPRECATED_DESKTOP_SERVER_ENV_KEYS[
            key as keyof typeof DEPRECATED_DESKTOP_SERVER_ENV_KEYS
          ],
        file: DESKTOP_USER_ENV_FILENAME,
      });
      continue;
    }

    if (!DOTENV_ACCEPTED_KEY_SET.has(key)) {
      warnings.push({
        source: "userData/.env",
        reason: "disallowed_key",
        key,
        file: DESKTOP_USER_ENV_FILENAME,
      });
      continue;
    }

    const parsedValue = parseDotEnvValue(withoutExport.slice(eqIndex + 1));
    entries.set(key as DotEnvAcceptedKey, parsedValue);
  }

  return entries;
}

function resolveProxyKeyPairFromLayer(
  layer: {
    source: "process.env" | "userData/.env";
    get: (key: string) => string | undefined;
    has: (key: string) => boolean;
    file?: string;
  },
  upperKey: string,
  lowerKey: string,
  validator: (raw: unknown) => string | null,
  warnings: DesktopServerEnvWarning[],
): string | null {
  for (const key of [upperKey, lowerKey]) {
    if (!layer.has(key)) continue;
    const rawValue = layer.get(key);
    if (rawValue === undefined) continue;
    const validated = validator(rawValue);
    if (validated !== null) {
      return validated;
    }
    warnings.push({
      source: layer.source,
      reason: "invalid_value",
      key,
      ...(layer.file ? { file: layer.file } : {}),
    });
  }
  return null;
}

export function resolveDesktopServerEnv(options: {
  userDataDir?: string | null;
  parentEnv?: NodeJS.ProcessEnv;
}): ResolvedDesktopServerEnv {
  const env: Record<string, string> = {};
  const forkEnv: Record<string, string> = {};
  const warnings: DesktopServerEnvWarning[] = [];

  let dotEnvEntries = new Map<DotEnvAcceptedKey, string>();

  // Layer 2 (lower priority than process.env): userData/.env
  const userDataDir = options.userDataDir?.trim();
  if (userDataDir) {
    const readResult = readUserDataDotEnvFile(userDataDir);
    if (readResult.warning) {
      warnings.push(readResult.warning);
    } else if (readResult.content !== null) {
      dotEnvEntries = parseUserDataDotEnv(readResult.content, warnings);
    }
  }

  const dotEnvLayer = {
    source: "userData/.env" as const,
    file: DESKTOP_USER_ENV_FILENAME,
    has: (key: string) => dotEnvEntries.has(key as DotEnvAcceptedKey),
    get: (key: string) => dotEnvEntries.get(key as DotEnvAcceptedKey),
  };

  const parentEnv = options.parentEnv ?? {};
  const parentLayer = {
    source: "process.env" as const,
    has: (key: string) => Object.prototype.hasOwnProperty.call(parentEnv, key),
    get: (key: string) => parentEnv[key],
  };

  // Apply Layer 2 IPC-stage keys
  for (const key of DESKTOP_SERVER_IPC_ALLOWED_ENV_KEYS) {
    if (!dotEnvLayer.has(key)) continue;
    const rawValue = dotEnvLayer.get(key);
    const validated = validateDesktopServerEnvValue(key, rawValue);
    if (validated !== null) {
      env[key] = validated;
    } else {
      warnings.push({
        source: "userData/.env",
        reason: "invalid_value",
        key,
        file: DESKTOP_USER_ENV_FILENAME,
      });
    }
  }

  // Apply Layer 2 fork-stage keys (TZ, proxies, NO_PROXY, NODE_EXTRA_CA_CERTS)
  if (dotEnvLayer.has("TZ")) {
    const validatedTz = validateIanaTimeZone(dotEnvLayer.get("TZ"));
    if (validatedTz !== null) {
      forkEnv.TZ = validatedTz;
    } else {
      warnings.push({
        source: "userData/.env",
        reason: "invalid_value",
        key: "TZ",
        file: DESKTOP_USER_ENV_FILENAME,
      });
    }
  }

  for (const [upperKey, lowerKey] of DESKTOP_SERVER_PROXY_KEY_PAIRS) {
    const resolvedProxy = resolveProxyKeyPairFromLayer(
      dotEnvLayer,
      upperKey,
      lowerKey,
      validateDesktopProxyUrl,
      warnings,
    );
    if (resolvedProxy !== null) {
      forkEnv[upperKey] = resolvedProxy;
    }
  }

  let resolvedNoProxy: string | null = resolveProxyKeyPairFromLayer(
    dotEnvLayer,
    DESKTOP_SERVER_NO_PROXY_KEY_PAIR[0],
    DESKTOP_SERVER_NO_PROXY_KEY_PAIR[1],
    validateDesktopNoProxyValue,
    warnings,
  );

  if (dotEnvLayer.has("NODE_EXTRA_CA_CERTS")) {
    const caResult = validateDesktopExtraCaCertsPath(
      dotEnvLayer.get("NODE_EXTRA_CA_CERTS"),
    );
    if (caResult.ok) {
      forkEnv.NODE_EXTRA_CA_CERTS = caResult.value;
    } else {
      warnings.push({
        source: "userData/.env",
        reason: caResult.reason,
        key: "NODE_EXTRA_CA_CERTS",
        file: DESKTOP_USER_ENV_FILENAME,
      });
    }
  }

  // Layer 1 (highest priority): parent process.env
  for (const [deprecatedKey, replacement] of Object.entries(
    DEPRECATED_DESKTOP_SERVER_ENV_KEYS,
  )) {
    if (
      Object.prototype.hasOwnProperty.call(parentEnv, deprecatedKey) &&
      parentEnv[deprecatedKey] !== undefined
    ) {
      warnings.push({
        source: "process.env",
        reason: "deprecated_key",
        key: deprecatedKey,
        replacement,
      });
    }
  }

  for (const key of DESKTOP_SERVER_IPC_ALLOWED_ENV_KEYS) {
    if (!parentLayer.has(key)) continue;
    const rawValue = parentLayer.get(key);
    if (rawValue === undefined) continue;
    const validated = validateDesktopServerEnvValue(key, rawValue);
    if (validated !== null) {
      env[key] = validated;
    } else {
      warnings.push({
        source: "process.env",
        reason: "invalid_value",
        key,
      });
    }
  }

  if (parentLayer.has("TZ") && parentLayer.get("TZ") !== undefined) {
    const validatedTz = validateIanaTimeZone(parentLayer.get("TZ"));
    if (validatedTz !== null) {
      forkEnv.TZ = validatedTz;
    } else {
      warnings.push({
        source: "process.env",
        reason: "invalid_value",
        key: "TZ",
      });
    }
  }

  for (const [upperKey, lowerKey] of DESKTOP_SERVER_PROXY_KEY_PAIRS) {
    const resolvedProxy = resolveProxyKeyPairFromLayer(
      parentLayer,
      upperKey,
      lowerKey,
      validateDesktopProxyUrl,
      warnings,
    );
    if (resolvedProxy !== null) {
      forkEnv[upperKey] = resolvedProxy;
    }
  }

  const parentNoProxy = resolveProxyKeyPairFromLayer(
    parentLayer,
    DESKTOP_SERVER_NO_PROXY_KEY_PAIR[0],
    DESKTOP_SERVER_NO_PROXY_KEY_PAIR[1],
    validateDesktopNoProxyValue,
    warnings,
  );
  if (parentNoProxy !== null) {
    resolvedNoProxy = parentNoProxy;
  }

  if (
    parentLayer.has("NODE_EXTRA_CA_CERTS") &&
    parentLayer.get("NODE_EXTRA_CA_CERTS") !== undefined
  ) {
    const caResult = validateDesktopExtraCaCertsPath(
      parentLayer.get("NODE_EXTRA_CA_CERTS"),
    );
    if (caResult.ok) {
      forkEnv.NODE_EXTRA_CA_CERTS = caResult.value;
    } else {
      warnings.push({
        source: "process.env",
        reason: caResult.reason,
        key: "NODE_EXTRA_CA_CERTS",
      });
    }
  }

  const hasValidProxy = Boolean(
    forkEnv.HTTP_PROXY || forkEnv.HTTPS_PROXY || forkEnv.ALL_PROXY,
  );
  if (hasValidProxy) {
    forkEnv.NO_PROXY = mergeDesktopServerLoopbackNoProxy(
      resolvedNoProxy ?? undefined,
    );
    const httpProtocol = getProxyUrlProtocol(forkEnv.HTTP_PROXY);
    const httpsProtocol = getProxyUrlProtocol(forkEnv.HTTPS_PROXY);
    const allProtocol = getProxyUrlProtocol(forkEnv.ALL_PROXY);
    const hasHttpOrHttpsEnvProxy =
      isHttpOrHttpsProxyProtocol(httpProtocol) ||
      isHttpOrHttpsProxyProtocol(httpsProtocol);
    const hasSocksInNodeProxySlots =
      isSocksProxyProtocol(httpProtocol) ||
      isSocksProxyProtocol(httpsProtocol) ||
      ((!forkEnv.HTTP_PROXY || !forkEnv.HTTPS_PROXY) &&
        isSocksProxyProtocol(allProtocol));
    // Node.js pre_execution setupHttpProxy instantiates EnvHttpProxyAgent from
    // HTTP_PROXY/HTTPS_PROXY and crashes with UND_ERR_INVALID_ARG if either
    // uses socks5:// or socks5h://. Only enable NODE_USE_ENV_PROXY when at
    // least one HTTP(S) proxy is present and no effective slot uses SOCKS5.
    if (hasHttpOrHttpsEnvProxy && !hasSocksInNodeProxySlots) {
      forkEnv.NODE_USE_ENV_PROXY = "1";
    }
  } else if (resolvedNoProxy !== null) {
    forkEnv.NO_PROXY = mergeDesktopServerLoopbackNoProxy(resolvedNoProxy);
  }

  return { env, forkEnv, warnings };
}
