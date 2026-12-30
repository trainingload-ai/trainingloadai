import { describe, expect, it } from '@jest/globals';
import {
  isLocalCoachModel,
  isLocalOrLanHostname,
  isLocalOrLanModelBaseUrl,
} from '../local-model-timeout.util';

describe('isLocalOrLanModelBaseUrl', () => {
  it.each([
    'http://127.0.0.1:11434/v1',
    'http://127.0.1.1:8080/v1',
    'http://localhost:1234/v1',
    'http://LOCALHOST.:1234/v1',
    'http://ollama.localhost:11434/v1',
    'http://[::1]:11434/v1',
    'http://host.docker.internal:11434/v1',
    'http://HOST.DOCKER.INTERNAL.:11434/v1',
    'http://10.0.0.1:11434/v1',
    'https://10.255.255.254:8443/v1',
    'http://172.16.0.1:11434/v1',
    'http://172.24.10.2:11434/v1',
    'http://172.31.255.254:11434/v1',
    'http://192.168.0.1:11434/v1',
    'http://192.168.1.50:11434/v1',
    'http://192.168.255.254:11434/v1',
    'http://[fc00::1]:11434/v1',
    'http://[fd12:3456:789a::1]:11434/v1',
    'http://[FDFF::1]:11434/v1',
    'http://[fe80::1]:11434/v1',
    'http://[febf::abcd]:11434/v1',
    'http://[::ffff:127.0.0.1]:11434/v1',
    'http://[::ffff:192.168.1.50]:11434/v1',
    'http://[::ffff:10.0.0.1]:11434/v1',
    'http://[::ffff:172.16.0.1]:11434/v1',
    'http://[::ffff:172.31.255.254]:11434/v1',
    'http://[::ffff:c0a8:132]:11434/v1',
    'http://[::ffff:a00:1]:11434/v1',
    'http://[::ffff:ac10:1]:11434/v1',
    'http://[::ffff:ac1f:fffe]:11434/v1',
    'http://[0:0:0:0:0:ffff:c0a8:132]:11434/v1',
    'http://mac-studio.local:11434/v1',
    'http://MAC-STUDIO.LOCAL.:1234/v1',
    'http://gpu-01.lan.local:8000/v1',
    'http://a.local:11434/v1',
  ])('recognizes local/LAN endpoint %s', (url) => {
    expect(isLocalOrLanModelBaseUrl(url)).toBe(true);
  });

  it.each([
    '',
    '   ',
    'not-a-url',
    'ftp://127.0.0.1:11434/v1',
    'file:///127.0.0.1',
    'https://api.openai.com/v1',
    'https://openrouter.ai/api/v1',
    'https://8.8.8.8/v1',
    'http://11.0.0.1:11434/v1',
    'http://172.15.255.255:11434/v1',
    'http://172.32.0.1:11434/v1',
    'http://192.167.1.1:11434/v1',
    'http://192.169.0.1:11434/v1',
    'http://192.168.1.999:11434/v1',
    'http://10.0.0.1.2:11434/v1',
    'http://[fbff::1]:11434/v1',
    'http://[fe00::1]:11434/v1',
    'http://[fec0::1]:11434/v1',
    'http://[2001:db8::1]:11434/v1',
    'http://[::ffff:8.8.8.8]:11434/v1',
    'http://[::ffff:808:808]:11434/v1',
    'http://[::ffff:11.0.0.1]:11434/v1',
    'http://[::ffff:172.15.255.255]:11434/v1',
    'http://[::ffff:ac0f:ffff]:11434/v1',
    'http://[::ffff:172.32.0.1]:11434/v1',
    'http://[::ffff:ac20:1]:11434/v1',
    'http://[::ffff:192.167.1.1]:11434/v1',
    'http://[::ffff:0.0.0.0]:11434/v1',
    'http://[1::ffff:c0a8:132]:11434/v1',
    'http://[::fffe:c0a8:132]:11434/v1',
    'http://.local:11434/v1',
    'http://local:11434/v1',
    'http://-bad.local:11434/v1',
    'http://bad-.local:11434/v1',
    'http://a..local:11434/v1',
    'http://bad_host.local:11434/v1',
    'http://mac-studio.local..:11434/v1',
    'http://mac-studio.local.example.com:11434/v1',
  ])('rejects remote or invalid endpoint %s', (url) => {
    expect(isLocalOrLanModelBaseUrl(url)).toBe(false);
  });
  it('recognizes raw dotted and hex IPv4-mapped IPv6 LAN hostnames while rejecting public mapped addresses', () => {
    expect(isLocalOrLanHostname('::ffff:192.168.1.50')).toBe(true);
    expect(isLocalOrLanHostname('::ffff:10.0.0.1')).toBe(true);
    expect(isLocalOrLanHostname('::ffff:172.16.0.1')).toBe(true);
    expect(isLocalOrLanHostname('::ffff:172.31.255.254')).toBe(true);
    expect(isLocalOrLanHostname('::ffff:127.0.0.1')).toBe(true);
    expect(isLocalOrLanHostname('::ffff:c0a8:132')).toBe(true);
    expect(isLocalOrLanHostname('::ffff:a00:1')).toBe(true);
    expect(isLocalOrLanHostname('::ffff:ac10:1')).toBe(true);
    expect(isLocalOrLanHostname('::ffff:ac1f:fffe')).toBe(true);
    expect(isLocalOrLanHostname('::ffff:8.8.8.8')).toBe(false);
    expect(isLocalOrLanHostname('::ffff:808:808')).toBe(false);
    expect(isLocalOrLanHostname('::ffff:172.15.255.255')).toBe(false);
    expect(isLocalOrLanHostname('::ffff:172.32.0.1')).toBe(false);
  });
});

describe('isLocalCoachModel', () => {
  it('always returns false in DEPLOYMENT_MODE=cloud regardless of provider or baseUrl', () => {
    const cloudEnv: NodeJS.ProcessEnv = {
      DEPLOYMENT_MODE: 'cloud',
      SELF_HOST_MODE: 'core-local',
      AI_PROVIDER: 'ollama',
      AI_BASE_URL: 'http://127.0.0.1:11434/v1',
    };
    expect(isLocalCoachModel('ollama', 'http://127.0.0.1:11434/v1', cloudEnv)).toBe(false);
    expect(isLocalCoachModel('custom-openai-compatible', 'http://192.168.1.50:11434/v1', cloudEnv)).toBe(false);
    expect(isLocalCoachModel(undefined, undefined, cloudEnv)).toBe(false);
    expect(
      isLocalCoachModel('ollama', undefined, { DEPLOYMENT_MODE: ' CLOUD ' }),
    ).toBe(false);
  });

  it('returns true for ollama in non-cloud mode', () => {
    expect(isLocalCoachModel('ollama', undefined, {})).toBe(true);
    expect(isLocalCoachModel(undefined, undefined, { AI_PROVIDER: 'ollama' })).toBe(true);
    expect(
      isLocalCoachModel(undefined, undefined, {
        DEPLOYMENT_MODE: 'self-host',
        AI_PROVIDER: 'ollama',
      }),
    ).toBe(true);
  });

  it('returns true for self-host local/LAN URLs and false outside self-host mode', () => {
    expect(
      isLocalCoachModel(
        'custom-openai-compatible',
        'http://192.168.1.50:11434/v1',
        { SELF_HOST_MODE: 'core-local' },
      ),
    ).toBe(true);
    expect(
      isLocalCoachModel(
        undefined,
        undefined,
        {
          SELF_HOST_MODE: 'core-local',
          AI_PROVIDER: 'custom-openai-compatible',
          AI_BASE_URL: 'http://mac-studio.local:1234/v1',
        },
      ),
    ).toBe(true);
    expect(
      isLocalCoachModel(
        'custom-openai-compatible',
        'http://192.168.1.50:11434/v1',
        {},
      ),
    ).toBe(false);
    expect(
      isLocalCoachModel(
        'custom-openai-compatible',
        'http://127.0.0.1:11434/v1',
        { SELF_HOST_MODE: 'false' },
      ),
    ).toBe(false);
    expect(
      isLocalCoachModel(
        'custom-openai-compatible',
        'https://api.example.com/v1',
        { SELF_HOST_MODE: 'core-local' },
      ),
    ).toBe(false);
  });
});
