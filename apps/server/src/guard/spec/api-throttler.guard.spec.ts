import { Controller, Post } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { Throttle, ThrottlerModule } from '@nestjs/throttler';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
} from '@jest/globals';
import request = require('supertest');
import { ApiThrottlerGuard } from '../api-throttler.guard';
import {
  isTrustedProxyIp,
  normalizeIpAddress,
  resolveRequestClientIp,
} from '../request-client-ip';

@Controller('demo')
class TestDemoSessionController {
  @Post('session')
  @Throttle({ default: { ttl: 60_000, limit: 2 } })
  createSession() {
    return { ok: true };
  }
}

describe('request client IP resolution', () => {
  it('uses X-Trainingload-Client-IP from a trusted Docker proxy even when X-Forwarded-For ends in a Cloudflare edge IP', () => {
    const ip = resolveRequestClientIp(
      {
        socket: { remoteAddress: '::ffff:172.18.0.4' },
        // Simulates Express `trust proxy = 1` picking the rightmost XFF hop (Cloudflare edge).
        ip: '172.71.158.157',
        headers: {
          'x-trainingload-client-ip': '203.0.113.10',
          'x-forwarded-for': '203.0.113.10, 172.71.158.157',
          'cf-connecting-ip': '203.0.113.10',
        },
      },
      { NODE_ENV: 'production' },
    );

    expect(ip).toBe('203.0.113.10');
  });

  it('ignores spoofed client IP headers when the immediate peer is not a trusted proxy', () => {
    const ip = resolveRequestClientIp(
      {
        socket: { remoteAddress: '198.51.100.50' },
        // Even if Express populated req.ip from X-Forwarded-For, untrusted peers must fall back to socket IP.
        ip: '203.0.113.99',
        headers: {
          'x-trainingload-client-ip': '203.0.113.99',
          'cf-connecting-ip': '203.0.113.99',
          'x-forwarded-for': '203.0.113.99',
        },
      },
      { NODE_ENV: 'production' },
    );

    expect(ip).toBe('198.51.100.50');
    // Cloudflare public range 172.64.0.0/13 is outside RFC1918 172.16.0.0/12.
    expect(isTrustedProxyIp('172.71.158.157', { NODE_ENV: 'production' })).toBe(
      false,
    );
  });

  it('enforces explicit TRUSTED_PROXY_CIDRS and rejects wildcard /0 entries', () => {
    const env = {
      NODE_ENV: 'production',
      TRUSTED_PROXY_CIDRS: '10.42.0.0/16, fd00::/8, 0.0.0.0/0, ::/0',
    };

    expect(isTrustedProxyIp('10.42.5.12', env)).toBe(true);
    expect(isTrustedProxyIp('fd00::1234', env)).toBe(true);
    expect(isTrustedProxyIp('127.0.0.1', env)).toBe(false);
    expect(isTrustedProxyIp('172.18.0.4', env)).toBe(false);
    expect(isTrustedProxyIp('198.51.100.50', env)).toBe(false);
  });

  it('never trusts forwarded IP headers in Self-host mode', () => {
    const ip = resolveRequestClientIp(
      {
        socket: { remoteAddress: '127.0.0.1' },
        ip: '127.0.0.1',
        headers: {
          'x-trainingload-client-ip': '203.0.113.10',
          'x-forwarded-for': '203.0.113.10',
        },
      },
      { NODE_ENV: 'production', SELF_HOST_MODE: 'core-local' },
    );

    expect(ip).toBe('127.0.0.1');
  });

  it('rejects malformed or multi-value client IP headers safely', () => {
    expect(normalizeIpAddress('203.0.113.10, 198.51.100.1')).toBeNull();
    expect(normalizeIpAddress('not-an-ip')).toBeNull();
    expect(normalizeIpAddress('::ffff:192.0.2.5')).toBe('192.0.2.5');

    const ip = resolveRequestClientIp(
      {
        socket: { remoteAddress: '172.18.0.4' },
        ip: '172.18.0.4',
        headers: {
          'x-trainingload-client-ip': ['203.0.113.10', '203.0.113.11'],
        },
      },
      { NODE_ENV: 'production' },
    );
    expect(ip).toBe('172.18.0.4');
  });
});

describe('ApiThrottlerGuard on POST /demo/session', () => {
  let app: NestExpressApplication;
  const previousTrustedProxies = process.env.TRUSTED_PROXY_CIDRS;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 2 }]),
      ],
      controllers: [TestDemoSessionController],
      providers: [{ provide: APP_GUARD, useClass: ApiThrottlerGuard }],
    }).compile();

    app = module.createNestApplication<NestExpressApplication>({
      logger: false,
    });
    // Mirror production Express proxy setting where XFF ends with Cloudflare's edge IP.
    app.set('trust proxy', 1);
    await app.listen(0, '127.0.0.1');
  });

  afterEach(() => {
    if (previousTrustedProxies === undefined) {
      delete process.env.TRUSTED_PROXY_CIDRS;
    } else {
      process.env.TRUSTED_PROXY_CIDRS = previousTrustedProxies;
    }
  });

  afterAll(async () => {
    await app?.close();
  });

  it('isolates rate-limit buckets per real visitor IP behind Cloudflare + Caddy + BFF', async () => {
    // Visitor A uses its full quota of 2 while X-Forwarded-For ends in a shared Cloudflare IP.
    for (let i = 0; i < 2; i += 1) {
      await request(app.getHttpServer())
        .post('/demo/session')
        .set('X-Trainingload-Client-IP', '203.0.113.10')
        .set('X-Forwarded-For', '203.0.113.10, 172.71.158.157')
        .expect(201);
    }
    await request(app.getHttpServer())
      .post('/demo/session')
      .set('X-Trainingload-Client-IP', '203.0.113.10')
      .set('X-Forwarded-For', '203.0.113.10, 172.71.158.157')
      .expect(429);

    // Visitor B behind the exact same Cloudflare edge IP still gets an independent bucket.
    await request(app.getHttpServer())
      .post('/demo/session')
      .set('X-Trainingload-Client-IP', '203.0.113.20')
      .set('X-Forwarded-For', '203.0.113.20, 172.71.158.157')
      .expect(201);
  });

  it('does not allow rotating spoofed headers from an untrusted peer to bypass throttling', async () => {
    // Restrict trusted proxies so loopback (127.0.0.1) is treated as an untrusted direct peer.
    process.env.TRUSTED_PROXY_CIDRS = '10.250.0.0/16';

    await request(app.getHttpServer())
      .post('/demo/session')
      .set('X-Trainingload-Client-IP', '198.51.100.1')
      .set('X-Forwarded-For', '198.51.100.1')
      .set('CF-Connecting-IP', '198.51.100.1')
      .expect(201);

    await request(app.getHttpServer())
      .post('/demo/session')
      .set('X-Trainingload-Client-IP', '198.51.100.2')
      .set('X-Forwarded-For', '198.51.100.2')
      .set('CF-Connecting-IP', '198.51.100.2')
      .expect(201);

    await request(app.getHttpServer())
      .post('/demo/session')
      .set('X-Trainingload-Client-IP', '198.51.100.3')
      .set('X-Forwarded-For', '198.51.100.3')
      .set('CF-Connecting-IP', '198.51.100.3')
      .expect(429);
  });
});
