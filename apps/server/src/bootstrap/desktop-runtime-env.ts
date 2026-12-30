import * as dotenv from 'dotenv';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * Returns true when the server is running as a Desktop-supervised child process.
 * Desktop injects DESKTOP_INTERNAL_CREDENTIAL and controls all allowed runtime
 * environment variables explicitly, so the server must never escape-load .env
 * files from ancestor workspace or application bundle directories.
 */
export function isDesktopIsolatedRuntime(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return Boolean(env.DESKTOP_INTERNAL_CREDENTIAL?.trim());
}

export function candidateDotEnvPaths(options?: {
  cwd?: string;
  moduleDir?: string;
}): string[] {
  const cwd = options?.cwd ?? process.cwd();
  const moduleDir = options?.moduleDir ?? __dirname;
  return [
    resolve(cwd, '.env'),
    resolve(cwd, '../../.env'),
    join(moduleDir, '../../../.env'),
    join(moduleDir, '../../../../../../.env'),
  ];
}

export function loadSelfHostDotEnvFiles(options?: {
  env?: NodeJS.ProcessEnv;
  cwd?: string;
  moduleDir?: string;
}): string[] {
  const env = options?.env ?? process.env;
  if (isDesktopIsolatedRuntime(env)) {
    return [];
  }
  const loaded: string[] = [];
  for (const envPath of candidateDotEnvPaths({
    cwd: options?.cwd,
    moduleDir: options?.moduleDir,
  })) {
    if (!existsSync(envPath)) continue;
    dotenv.config({ path: envPath, processEnv: env, quiet: true });
    loaded.push(envPath);
  }
  return loaded;
}

export function resolveAppConfigModuleEnvOptions(options?: {
  env?: NodeJS.ProcessEnv;
  cwd?: string;
  moduleDir?: string;
}): { ignoreEnvFile: true } | { ignoreEnvFile: false; envFilePath: string[] } {
  const env = options?.env ?? process.env;
  if (isDesktopIsolatedRuntime(env)) {
    return { ignoreEnvFile: true };
  }
  return {
    ignoreEnvFile: false,
    envFilePath: candidateDotEnvPaths({
      cwd: options?.cwd,
      moduleDir: options?.moduleDir,
    }),
  };
}
