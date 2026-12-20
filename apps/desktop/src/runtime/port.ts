import { createServer } from "node:net";

export const DEFAULT_DESKTOP_RELEASE_PORT = 43211;
export const DEFAULT_DESKTOP_DEV_PORT = 43212;
export const MIN_DESKTOP_LOCAL_PORT = 1024;
export const MAX_DESKTOP_LOCAL_PORT = 65535;
export const DESKTOP_LOOPBACK_HOST = "127.0.0.1";

export function desktopLoopbackOrigin(port: number): string {
  return `http://${DESKTOP_LOOPBACK_HOST}:${port}`;
}

export type ReservedLoopbackPort = {
  port: number;
  configuredPort: number;
  isFallback: boolean;
  conflictReason: string | null;
};

export function isValidDesktopLocalPort(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= MIN_DESKTOP_LOCAL_PORT &&
    value <= MAX_DESKTOP_LOCAL_PORT
  );
}

/** Reserve a random loopback port long enough to discover it, then release it. */
export async function getAvailableLoopbackPort(): Promise<number> {
  return await new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("Unable to allocate a loopback port"));
        return;
      }
      const port = address.port;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

/**
 * Try binding the preferred loopback port on 127.0.0.1.
 * On EADDRINUSE or EACCES, never crash startup: automatically fall back to a
 * random free loopback port and report the conflict reason so the UI can warn.
 */
export async function reservePreferredLoopbackPort(
  preferredPort: number,
): Promise<ReservedLoopbackPort> {
  if (!isValidDesktopLocalPort(preferredPort)) {
    throw Object.assign(
      new Error(
        `Desktop local port must be an integer between ${MIN_DESKTOP_LOCAL_PORT} and ${MAX_DESKTOP_LOCAL_PORT}`,
      ),
      { code: "INVALID_DESKTOP_LOCAL_PORT" },
    );
  }

  try {
    const bound = await new Promise<number>((resolve, reject) => {
      const server = createServer();
      server.once("error", reject);
      server.listen(preferredPort, "127.0.0.1", () => {
        const address = server.address();
        if (!address || typeof address === "string") {
          server.close();
          reject(new Error("Unable to bind preferred loopback port"));
          return;
        }
        const port = address.port;
        server.close((error) => (error ? reject(error) : resolve(port)));
      });
    });

    return {
      port: bound,
      configuredPort: preferredPort,
      isFallback: false,
      conflictReason: null,
    };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code === "EADDRINUSE" || code === "EACCES") {
      const fallbackPort = await getAvailableLoopbackPort();
      return {
        port: fallbackPort,
        configuredPort: preferredPort,
        isFallback: true,
        conflictReason: code,
      };
    }
    throw error;
  }
}
