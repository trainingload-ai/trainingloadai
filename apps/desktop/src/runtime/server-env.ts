import {
  closeSync,
  constants as fsConstants,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
} from "node:fs";
import { join } from "node:path";

export const DESKTOP_SERVER_TIMEOUT_ENV_KEYS = [
  "AI_COACH_STREAM_IDLE_TIMEOUT_MS",
  "AI_COACH_STEP_TIMEOUT_MS",
  "AI_COACH_TOTAL_TIMEOUT_MS",
  "AI_COACH_COMPRESS_TIMEOUT_MS",
  "OLLAMA_STREAM_IDLE_TIMEOUT_MS",
  "COACH_REVIEW_UPSTREAM_TIMEOUT_MS",
  "REVIEW_MODEL_CALL_TIMEOUT_MS",
] as const;

export type DesktopServerTimeoutEnvKey =
  (typeof DESKTOP_SERVER_TIMEOUT_ENV_KEYS)[number];

export const DESKTOP_SERVER_TIMEOUT_MIN_MS = 1_000;
export const DESKTOP_SERVER_TIMEOUT_MAX_MS = 3_600_000;
export const DESKTOP_USER_ENV_FILENAME = ".env";
export const DESKTOP_USER_ENV_MAX_BYTES = 64 * 1024;

const ALLOWED_KEY_SET = new Set<string>(DESKTOP_SERVER_TIMEOUT_ENV_KEYS);
const POSITIVE_DIGITS_PATTERN = /^\d+$/;

export interface DesktopServerEnvWarning {
  source: "process.env" | "userData/.env";
  reason:
    | "invalid_value"
    | "disallowed_key"
    | "symlink"
    | "not_regular_file"
    | "file_too_large"
    | "read_error";
  key?: string;
  file?: string;
}

export interface ResolvedDesktopServerEnv {
  env: Record<string, string>;
  warnings: DesktopServerEnvWarning[];
}

export function validateDesktopServerTimeoutValue(
  raw: unknown,
): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!POSITIVE_DIGITS_PATTERN.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (
    !Number.isSafeInteger(parsed) ||
    parsed < DESKTOP_SERVER_TIMEOUT_MIN_MS ||
    parsed > DESKTOP_SERVER_TIMEOUT_MAX_MS
  ) {
    return null;
  }
  return String(parsed);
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
): Map<DesktopServerTimeoutEnvKey, string> {
  const entries = new Map<DesktopServerTimeoutEnvKey, string>();
  const normalized = content.replace(/^\uFEFF/, "");

  for (const rawLine of normalized.split(/\r?\n/)) {
    const trimmedLine = rawLine.trim();
    if (!trimmedLine || trimmedLine.startsWith("#")) continue;

    const withoutExport = trimmedLine.replace(/^export\s+/, "");
    const eqIndex = withoutExport.indexOf("=");
    if (eqIndex <= 0) continue;

    const key = withoutExport.slice(0, eqIndex).trim();
    if (!key) continue;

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
    entries.set(key as DesktopServerTimeoutEnvKey, parsedValue);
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
        const validated = validateDesktopServerTimeoutValue(rawValue);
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
  for (const key of DESKTOP_SERVER_TIMEOUT_ENV_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(parentEnv, key)) continue;
    const rawValue = parentEnv[key];
    if (rawValue === undefined) continue;
    const validated = validateDesktopServerTimeoutValue(rawValue);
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
