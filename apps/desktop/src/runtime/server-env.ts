import {
  closeSync,
  constants as fsConstants,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
} from "node:fs";
import { join } from "node:path";

export const DESKTOP_SERVER_TIMEOUT_MIN_MS = 1_000;
export const DESKTOP_SERVER_TIMEOUT_MAX_MS = 3_600_000;
export const DESKTOP_USER_ENV_FILENAME = ".env";
export const DESKTOP_USER_ENV_MAX_BYTES = 64 * 1024;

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

export const DESKTOP_SERVER_ALLOWED_ENV_KEYS = Object.keys(
  DESKTOP_SERVER_ENV_RULES,
) as Array<keyof typeof DESKTOP_SERVER_ENV_RULES>;

export type DesktopServerTimeoutEnvKey =
  keyof typeof DESKTOP_SERVER_TIMEOUT_ENV_RULES;
export type DesktopServerTuningEnvKey =
  keyof typeof DESKTOP_SERVER_TUNING_ENV_RULES;
export type DesktopServerAllowedEnvKey =
  keyof typeof DESKTOP_SERVER_ENV_RULES;

export const DEPRECATED_DESKTOP_SERVER_ENV_KEYS = {
  COACH_REVIEW_UPSTREAM_TIMEOUT_MS: "REVIEW_MODEL_CALL_TIMEOUT_MS",
} as const;

const ALLOWED_KEY_SET = new Set<string>(DESKTOP_SERVER_ALLOWED_ENV_KEYS);
const POSITIVE_DIGITS_PATTERN = /^\d+$/;
const IANA_TIMEZONE_PATTERN = /^[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+)*$/;
const MAX_TIMEZONE_LENGTH = 64;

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
  env: Record<string, string>;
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
): Map<DesktopServerAllowedEnvKey, string> {
  const entries = new Map<DesktopServerAllowedEnvKey, string>();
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

    if (!ALLOWED_KEY_SET.has(key)) {
      warnings.push({
        source: "userData/.env",
        reason: "disallowed_key",
        key,
        file: DESKTOP_USER_ENV_FILENAME,
      });
      continue;
    }

    const parsedValue = parseDotEnvValue(withoutExport.slice(eqIndex + 1));
    entries.set(key as DesktopServerAllowedEnvKey, parsedValue);
  }

  return entries;
}

export function resolveDesktopServerEnv(options: {
  userDataDir?: string | null;
  parentEnv?: NodeJS.ProcessEnv;
}): ResolvedDesktopServerEnv {
  const env: Record<string, string> = {};
  const warnings: DesktopServerEnvWarning[] = [];

  // Layer 2 (lower priority than process.env): userData/.env
  const userDataDir = options.userDataDir?.trim();
  if (userDataDir) {
    const readResult = readUserDataDotEnvFile(userDataDir);
    if (readResult.warning) {
      warnings.push(readResult.warning);
    } else if (readResult.content !== null) {
      const parsedEntries = parseUserDataDotEnv(readResult.content, warnings);
      for (const [key, rawValue] of parsedEntries) {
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
    }
  }

  // Layer 1 (highest priority): parent process.env
  const parentEnv = options.parentEnv ?? {};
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

  for (const key of DESKTOP_SERVER_ALLOWED_ENV_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(parentEnv, key)) continue;
    const rawValue = parentEnv[key];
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

  return { env, warnings };
}
