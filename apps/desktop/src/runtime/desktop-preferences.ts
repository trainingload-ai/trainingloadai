import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import {
  DEFAULT_DESKTOP_DEV_PORT,
  DEFAULT_DESKTOP_RELEASE_PORT,
  isValidDesktopLocalPort,
} from "./port.js";

export type DesktopPreferences = {
  schemaVersion: 1;
  dataRoot?: string;
  localPort?: number;
};

export type DesktopMcpPortInfo = {
  activePort: number;
  configuredPort: number;
  defaultPort: number;
  isFallback: boolean;
  conflictReason: string | null;
  mcpUrl: string;
};

const writeQueues = new Map<string, Promise<unknown>>();

export function defaultDesktopLocalPort(packaged: boolean): number {
  return packaged ? DEFAULT_DESKTOP_RELEASE_PORT : DEFAULT_DESKTOP_DEV_PORT;
}

async function quarantineCorruptPreferences(preferencesPath: string) {
  const backupPath = `${preferencesPath}.corrupt.${Date.now()}`;
  await rename(preferencesPath, backupPath).catch(() => undefined);
}

export async function readDesktopPreferences(
  preferencesPath: string,
): Promise<DesktopPreferences> {
  let raw: string;
  try {
    raw = await readFile(preferencesPath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { schemaVersion: 1 };
    }
    throw error;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    await quarantineCorruptPreferences(preferencesPath);
    return { schemaVersion: 1 };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    await quarantineCorruptPreferences(preferencesPath);
    return { schemaVersion: 1 };
  }

  const candidate = parsed as Partial<DesktopPreferences>;
  if (candidate.schemaVersion !== 1) {
    return { schemaVersion: 1 };
  }
  const result: DesktopPreferences = { schemaVersion: 1 };
  if (typeof candidate.dataRoot === "string" && candidate.dataRoot.trim()) {
    result.dataRoot = candidate.dataRoot;
  }
  if (isValidDesktopLocalPort(candidate.localPort)) {
    result.localPort = candidate.localPort;
  }
  return result;
}

async function writePreferencesAtomically(
  preferencesPath: string,
  next: DesktopPreferences,
): Promise<void> {
  await mkdir(dirname(preferencesPath), { recursive: true });
  const tempPath = `${preferencesPath}.tmp.${process.pid}.${randomUUID()}`;
  try {
    await writeFile(tempPath, `${JSON.stringify(next, null, 2)}\n`, {
      encoding: "utf8",
      mode: 0o600,
    });
    await rename(tempPath, preferencesPath);
  } catch (error) {
    await unlink(tempPath).catch(() => undefined);
    throw error;
  }
}

export async function updateDesktopPreferences(
  preferencesPath: string,
  patch: { dataRoot?: string; localPort?: number | null },
): Promise<DesktopPreferences> {
  const key = resolve(preferencesPath);
  const previous = writeQueues.get(key) ?? Promise.resolve();

  const run = async (): Promise<DesktopPreferences> => {
    const current = await readDesktopPreferences(preferencesPath);
    const next: DesktopPreferences = { ...current, schemaVersion: 1 };

    if (patch.dataRoot !== undefined) {
      next.dataRoot = resolve(patch.dataRoot);
    }
    if (patch.localPort !== undefined) {
      if (patch.localPort === null) {
        delete next.localPort;
      } else if (isValidDesktopLocalPort(patch.localPort)) {
        next.localPort = patch.localPort;
      } else {
        throw Object.assign(
          new Error(
            "Desktop local port must be an integer between 1024 and 65535",
          ),
          { code: "INVALID_DESKTOP_LOCAL_PORT" },
        );
      }
    }

    await writePreferencesAtomically(preferencesPath, next);
    return next;
  };

  const pending = previous.then(run, run);
  const tail = pending.then(
    () => undefined,
    () => undefined,
  );
  writeQueues.set(key, tail);
  void tail.finally(() => {
    if (writeQueues.get(key) === tail) {
      writeQueues.delete(key);
    }
  });
  return pending;
}

export function resolvePreferredDesktopPort(options: {
  packaged: boolean;
  savedPort?: number;
  envPort?: string;
}):
  | { mode: "fixed"; port: number; defaultPort: number }
  | { mode: "random"; defaultPort: number } {
  const defaultPort = defaultDesktopLocalPort(options.packaged);
  const rawEnv = options.envPort?.trim();
  if (rawEnv !== undefined && rawEnv !== "") {
    if (rawEnv === "0") {
      return { mode: "random", defaultPort };
    }
    const parsed = Number(rawEnv);
    if (isValidDesktopLocalPort(parsed)) {
      return { mode: "fixed", port: parsed, defaultPort };
    }
  }
  if (isValidDesktopLocalPort(options.savedPort)) {
    return { mode: "fixed", port: options.savedPort, defaultPort };
  }
  return { mode: "fixed", port: defaultPort, defaultPort };
}
