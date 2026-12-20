import { mkdir, readFile, writeFile } from "node:fs/promises";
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

export function defaultDesktopLocalPort(packaged: boolean): number {
  return packaged ? DEFAULT_DESKTOP_RELEASE_PORT : DEFAULT_DESKTOP_DEV_PORT;
}

export async function readDesktopPreferences(
  preferencesPath: string,
): Promise<DesktopPreferences> {
  try {
    const parsed = JSON.parse(
      await readFile(preferencesPath, "utf8"),
    ) as Partial<DesktopPreferences>;
    if (parsed?.schemaVersion !== 1) {
      return { schemaVersion: 1 };
    }
    const result: DesktopPreferences = { schemaVersion: 1 };
    if (typeof parsed.dataRoot === "string" && parsed.dataRoot.trim()) {
      result.dataRoot = parsed.dataRoot;
    }
    if (isValidDesktopLocalPort(parsed.localPort)) {
      result.localPort = parsed.localPort;
    }
    return result;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { schemaVersion: 1 };
    }
    throw error;
  }
}

export async function updateDesktopPreferences(
  preferencesPath: string,
  patch: { dataRoot?: string; localPort?: number | null },
): Promise<DesktopPreferences> {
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
        new Error("Desktop local port must be an integer between 1024 and 65535"),
        { code: "INVALID_DESKTOP_LOCAL_PORT" },
      );
    }
  }

  await mkdir(dirname(preferencesPath), { recursive: true });
  await writeFile(preferencesPath, `${JSON.stringify(next, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });
  return next;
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
