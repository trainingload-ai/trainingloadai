import { afterEach, describe, expect, it } from '@jest/globals';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  isDesktopIsolatedRuntime,
  loadSelfHostDotEnvFiles,
  resolveAppConfigModuleEnvOptions,
} from '../desktop-runtime-env';

describe('desktop runtime .env isolation', () => {
  const tempDirs: string[] = [];

  function makeTempDir(prefix: string): string {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) rmSync(dir, { recursive: true, force: true });
    }
  });

  it('identifies Desktop isolated runtime only when DESKTOP_INTERNAL_CREDENTIAL is non-empty', () => {
    expect(isDesktopIsolatedRuntime({})).toBe(false);
    expect(isDesktopIsolatedRuntime({ DESKTOP_INTERNAL_CREDENTIAL: '' })).toBe(
      false,
    );
    expect(
      isDesktopIsolatedRuntime({ DESKTOP_INTERNAL_CREDENTIAL: '   ' }),
    ).toBe(false);
    expect(
      isDesktopIsolatedRuntime({ DESKTOP_INTERNAL_CREDENTIAL: 'secret-token' }),
    ).toBe(true);
  });

  it('skips loading ancestor .env files in Desktop isolated runtime but loads them in non-Desktop mode', () => {
    const rootDir = makeTempDir('tl-dotenv-isolation-');
    const nestedCwd = join(rootDir, 'apps', 'server');
    const nestedModuleDir = join(rootDir, 'apps', 'server', 'src');
    mkdirSync(nestedModuleDir, { recursive: true });
    writeFileSync(
      join(rootDir, '.env'),
      'TEST_PARENT_DOTENV_LEAK=from_ancestor_disk\n',
      'utf8',
    );

    const desktopEnv: NodeJS.ProcessEnv = {
      DESKTOP_INTERNAL_CREDENTIAL: 'desktop-internal-secret',
    };
    const desktopLoaded = loadSelfHostDotEnvFiles({
      env: desktopEnv,
      cwd: nestedCwd,
      moduleDir: nestedModuleDir,
    });
    expect(desktopLoaded).toEqual([]);
    expect(desktopEnv.TEST_PARENT_DOTENV_LEAK).toBeUndefined();

    const selfHostEnv: NodeJS.ProcessEnv = {};
    const selfHostLoaded = loadSelfHostDotEnvFiles({
      env: selfHostEnv,
      cwd: nestedCwd,
      moduleDir: nestedModuleDir,
    });
    expect(selfHostLoaded.length).toBeGreaterThan(0);
    expect(selfHostEnv.TEST_PARENT_DOTENV_LEAK).toBe('from_ancestor_disk');
  });

  it('configures Nest ConfigModule with ignoreEnvFile=true in Desktop mode and reads disk .env otherwise', async () => {
    const rootDir = makeTempDir('tl-nest-dotenv-isolation-');
    const nestedCwd = join(rootDir, 'apps', 'server');
    const nestedModuleDir = join(rootDir, 'apps', 'server', 'src');
    mkdirSync(nestedModuleDir, { recursive: true });
    const leakKey = 'TEST_NEST_CONFIG_DISK_DOTENV_LEAK';
    writeFileSync(join(rootDir, '.env'), `${leakKey}=disk_leaked\n`, 'utf8');

    const previousLeakValue = process.env[leakKey];
    delete process.env[leakKey];

    try {
      const desktopOptions = resolveAppConfigModuleEnvOptions({
        env: { DESKTOP_INTERNAL_CREDENTIAL: 'desktop-secret' },
        cwd: nestedCwd,
        moduleDir: nestedModuleDir,
      });
      expect(desktopOptions).toEqual({ ignoreEnvFile: true });

      const desktopModule = await Test.createTestingModule({
        imports: [ConfigModule.forRoot({ isGlobal: true, ...desktopOptions })],
      }).compile();
      expect(desktopModule.get(ConfigService).get(leakKey)).toBeUndefined();
      await desktopModule.close();

      const nonDesktopOptions = resolveAppConfigModuleEnvOptions({
        env: {},
        cwd: nestedCwd,
        moduleDir: nestedModuleDir,
      });
      expect(nonDesktopOptions.ignoreEnvFile).toBe(false);
      expect(nonDesktopOptions.envFilePath?.length).toBe(4);

      const nonDesktopModule = await Test.createTestingModule({
        imports: [
          ConfigModule.forRoot({ isGlobal: true, ...nonDesktopOptions }),
        ],
      }).compile();
      expect(nonDesktopModule.get(ConfigService).get(leakKey)).toBe(
        'disk_leaked',
      );
      await nonDesktopModule.close();
    } finally {
      if (previousLeakValue === undefined) {
        delete process.env[leakKey];
      } else {
        process.env[leakKey] = previousLeakValue;
      }
    }
  });
});
