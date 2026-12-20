import {
  Controller,
  Get,
  Header,
  Headers,
  HttpStatus,
  Module,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Response } from 'express';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request = require('supertest');
import {
  formatDeliveryWindowEtag,
  matchesIfNoneMatch,
} from '@/api/plan/application/plan-delivery-window.service';
import { ResponseInterceptor } from '@/response.interceptor';
import { RuntimeCapabilityService } from '@/runtime-capabilities/runtime-capability.service';
import { bootstrapApplication } from '../bootstrap-application';
import { DYNAMIC_API_CACHE_CONTROL } from '../dynamic-api-cache-control';

@Controller()
class CacheProbeController {
  @Get('users/is-new-user')
  isNewUser() {
    return { isNewUser: false };
  }

  @Get('oauth/me')
  oauthMe() {
    return { id: 'user-probe', email: 'probe@example.test' };
  }

  @Get('auth/get-session')
  rawAuthSession(@Res() res: Response) {
    // Emulate Better Auth's Node handler writing headers directly via writeHead.
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ session: { id: 'sess-1' } }));
  }

  @Get('plans/delivery-window')
  deliveryWindow(
    @Headers('if-none-match') ifNoneMatch: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const etag = formatDeliveryWindowEtag('window-hash-v1');
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'private, no-cache');
    if (matchesIfNoneMatch(ifNoneMatch, etag)) {
      res.status(HttpStatus.NOT_MODIFIED).end();
      return undefined;
    }
    return { windowHash: 'window-hash-v1', items: [] };
  }

  @Get('runtime-capabilities')
  @Header('Cache-Control', 'private, max-age=300, stale-while-revalidate=600')
  capabilities() {
    return { edition: 'self-host' };
  }

  @Get('ai/stream')
  stream(@Res() res: Response) {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.write('data: {"ok":true}\n\n');
    res.end();
  }

  @Get('binary/export')
  binary(@Res() res: Response) {
    res.setHeader('Content-Type', 'application/octet-stream');
    res.end(Buffer.from('fit-binary-payload'));
  }
}

@Module({
  controllers: [CacheProbeController],
  providers: [
    ResponseInterceptor,
    { provide: ConfigService, useValue: new ConfigService() },
    {
      provide: RuntimeCapabilityService,
      useValue: {
        snapshot: () => ({ startupWarnings: [] }),
        isEnabled: () => false,
      },
    },
  ],
})
class CacheProbeRootModule {}

describe('dynamic API ETag and Cache-Control policy in shared bootstrap', () => {
  const previous = {
    PORT: process.env.PORT,
    HOST: process.env.HOST,
    LOCAL_STORAGE_PATH: process.env.LOCAL_STORAGE_PATH,
  };
  let app: NestExpressApplication | undefined;
  let storageRoot: string | undefined;

  beforeEach(async () => {
    storageRoot = mkdtempSync(join(tmpdir(), 'tl-bootstrap-cache-'));
    const publicDir = join(storageRoot, 'public');
    mkdirSync(publicDir, { recursive: true });
    writeFileSync(join(publicDir, 'asset.txt'), 'static-upload-content');

    process.env.PORT = '0';
    process.env.HOST = '127.0.0.1';
    process.env.LOCAL_STORAGE_PATH = storageRoot;

    app = await bootstrapApplication(CacheProbeRootModule);
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
    if (storageRoot) {
      rmSync(storageRoot, { recursive: true, force: true });
      storageRoot = undefined;
    }
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('disables weak ETag, sets private no-store, and never returns 304 for ordinary dynamic GETs', async () => {
    for (const path of ['/users/is-new-user', '/oauth/me']) {
      const first = await request(app!.getHttpServer()).get(path).expect(200);
      expect(first.headers['etag']).toBeUndefined();
      expect(first.headers['cache-control']).toBe(DYNAMIC_API_CACHE_CONTROL);

      const revalidated = await request(app!.getHttpServer())
        .get(path)
        .set('If-None-Match', 'W/"stale-client-etag"')
        .expect(200);
      expect(revalidated.headers['etag']).toBeUndefined();
      expect(revalidated.headers['cache-control']).toBe(
        DYNAMIC_API_CACHE_CONTROL,
      );
      expect(revalidated.body).toEqual(first.body);
    }
  });

  it('applies private no-store to raw writeHead JSON responses such as /auth/get-session', async () => {
    const res = await request(app!.getHttpServer())
      .get('/auth/get-session')
      .set('If-None-Match', 'W/"stale-session-etag"')
      .expect(200);
    expect(res.headers['etag']).toBeUndefined();
    expect(res.headers['cache-control']).toBe(DYNAMIC_API_CACHE_CONTROL);
    expect(res.body).toEqual({ session: { id: 'sess-1' } });
  });

  it('preserves explicit conditional ETag and 304 Not Modified on /plans/delivery-window', async () => {
    const first = await request(app!.getHttpServer())
      .get('/plans/delivery-window')
      .expect(200);
    const etag = first.headers['etag'];
    expect(etag).toBe(formatDeliveryWindowEtag('window-hash-v1'));
    expect(first.headers['cache-control']).toBe('private, no-cache');
    expect(first.body.data).toEqual({
      windowHash: 'window-hash-v1',
      items: [],
    });

    const notModified = await request(app!.getHttpServer())
      .get('/plans/delivery-window')
      .set('If-None-Match', etag)
      .expect(304);
    expect(notModified.headers['etag']).toBe(etag);
    expect(notModified.headers['cache-control']).toBe('private, no-cache');
    expect(notModified.text).toBe('');
  });

  it('does not overwrite explicit Cache-Control, SSE streams, or binary downloads', async () => {
    const capabilities = await request(app!.getHttpServer())
      .get('/runtime-capabilities')
      .expect(200);
    expect(capabilities.headers['etag']).toBeUndefined();
    expect(capabilities.headers['cache-control']).toBe(
      'private, max-age=300, stale-while-revalidate=600',
    );

    const sse = await request(app!.getHttpServer())
      .get('/ai/stream')
      .expect(200);
    expect(sse.headers['content-type']).toContain('text/event-stream');
    expect(sse.headers['cache-control']).toBe('no-cache, no-transform');

    const binary = await request(app!.getHttpServer())
      .get('/binary/export')
      .expect(200);
    expect(binary.headers['content-type']).toContain(
      'application/octet-stream',
    );
    expect(binary.headers['cache-control']).toBeUndefined();
  });

  it('preserves ETag, Cache-Control, and 304 caching on /uploads/ static assets', async () => {
    const first = await request(app!.getHttpServer())
      .get('/uploads/asset.txt')
      .expect(200);
    const etag = first.headers['etag'];
    expect(typeof etag).toBe('string');
    expect(etag.length).toBeGreaterThan(0);
    expect(first.headers['cache-control']).toBe(
      'private, max-age=86400, stale-while-revalidate=604800',
    );
    expect(first.text).toBe('static-upload-content');

    const notModified = await request(app!.getHttpServer())
      .get('/uploads/asset.txt')
      .set('If-None-Match', etag)
      .expect(304);
    expect(notModified.headers['etag']).toBe(etag);
    expect(notModified.text).toBe('');
  });
});
