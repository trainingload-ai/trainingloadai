jest.mock('@thallesp/nestjs-better-auth', () => ({
  AllowAnonymous: () => () => undefined,
}));

import { Controller, Get, Header, Module, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Response } from 'express';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request = require('supertest');
import { bootstrapApplication } from '../bootstrap-application';
import { negotiateCompressionEncoding } from '../http-compression.middleware';
import { ResponseInterceptor } from '../../response.interceptor';
import { RuntimeCapabilityController } from '../../runtime-capabilities/runtime-capability.controller';
import { RuntimeCapabilityService } from '../../runtime-capabilities/runtime-capability.service';
import { SportCatalogController } from '../../sports/sport-catalog.controller';
import { SportCatalogService } from '../../sports/sport-catalog.service';

@Controller('probe')
class CompressionProbeController {
  @Get('large-json')
  largeJson() {
    return {
      items: Array.from({ length: 80 }, (_, index) => ({
        id: index,
        label: `workout-summary-entry-${index}`,
      })),
    };
  }

  @Get('small-json')
  smallJson() {
    return { ok: true };
  }

  @Get('sse')
  sse(@Res() res: Response) {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.flushHeaders();
    res.write(`data: ${'chunk '.repeat(300)}\n\n`);
    res.end();
  }

  @Get('sse-write-head')
  sseWriteHead(@Res() res: Response) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
    });
    res.write(`data: ${'event '.repeat(300)}\n\n`);
    res.end();
  }

  @Get('binary')
  @Header('Content-Type', 'application/octet-stream')
  binary(@Res() res: Response) {
    res.send(Buffer.alloc(4096, 0x41));
  }
}

function createProbeModule() {
  @Module({
    controllers: [
      CompressionProbeController,
      RuntimeCapabilityController,
      SportCatalogController,
    ],
    providers: [
      ResponseInterceptor,
      { provide: ConfigService, useValue: new ConfigService() },
      {
        provide: RuntimeCapabilityService,
        useValue: {
          snapshot: () => ({
            schemaVersion: 1,
            deployment: 'self-host',
            mode: 'core-local',
            ready: true,
            startupErrors: [],
            startupWarnings: [],
          }),
          isEnabled: () => false,
        },
      },
      {
        provide: SportCatalogService,
        useValue: {
          list: () => ({
            version: 1,
            sports: [{ id: 'run', name: 'Running' }],
          }),
        },
      },
    ],
  })
  class CompressionProbeModule {}
  return CompressionProbeModule;
}

describe('HTTP compression negotiation and bootstrap integration', () => {
  const previous = {
    PORT: process.env.PORT,
    HOST: process.env.HOST,
    LOCAL_STORAGE_PATH: process.env.LOCAL_STORAGE_PATH,
  };
  let app: NestExpressApplication | undefined;
  let uploadsRoot: string | undefined;

  beforeEach(() => {
    uploadsRoot = mkdtempSync(join(tmpdir(), 'tl-uploads-cache-'));
    mkdirSync(join(uploadsRoot, 'public'), { recursive: true });
    writeFileSync(
      join(uploadsRoot, 'public', 'sample.svg'),
      `<svg xmlns="http://www.w3.org/2000/svg">${'<rect width="10" height="10"/>'.repeat(80)}</svg>`,
    );
    process.env.PORT = '0';
    process.env.HOST = '127.0.0.1';
    process.env.LOCAL_STORAGE_PATH = uploadsRoot;
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
    if (uploadsRoot) {
      rmSync(uploadsRoot, { recursive: true, force: true });
      uploadsRoot = undefined;
    }
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('negotiates br and gzip respecting quality factors and rejections', () => {
    expect(negotiateCompressionEncoding('gzip, deflate, br')).toBe('br');
    expect(negotiateCompressionEncoding('gzip, deflate')).toBe('gzip');
    expect(negotiateCompressionEncoding('br;q=0, gzip;q=0.8')).toBe('gzip');
    expect(negotiateCompressionEncoding('identity')).toBeNull();
    expect(negotiateCompressionEncoding('gzip;q=0, br;q=0')).toBeNull();
    expect(negotiateCompressionEncoding(undefined)).toBeNull();
  });

  it('compresses large JSON responses with gzip and br while skipping small payloads and binary bodies', async () => {
    app = await bootstrapApplication(createProbeModule());

    const gzipRes = await request(app.getHttpServer())
      .get('/probe/large-json')
      .set('Accept-Encoding', 'gzip')
      .expect(200);
    expect(gzipRes.headers['content-encoding']).toBe('gzip');
    expect(gzipRes.headers.vary).toContain('Accept-Encoding');
    expect(gzipRes.body.data.items).toHaveLength(80);

    const brRes = await request(app.getHttpServer())
      .get('/probe/large-json')
      .set('Accept-Encoding', 'br, gzip')
      .expect(200);
    expect(brRes.headers['content-encoding']).toBe('br');
    expect(brRes.body.data.items).toHaveLength(80);

    const smallRes = await request(app.getHttpServer())
      .get('/probe/small-json')
      .set('Accept-Encoding', 'gzip, br')
      .expect(200);
    expect(smallRes.headers['content-encoding']).toBeUndefined();
    expect(smallRes.body.data).toEqual({ ok: true });

    const binaryRes = await request(app.getHttpServer())
      .get('/probe/binary')
      .set('Accept-Encoding', 'gzip, br')
      .expect(200);
    expect(binaryRes.headers['content-encoding']).toBeUndefined();
  });

  it('never compresses text/event-stream SSE responses', async () => {
    app = await bootstrapApplication(createProbeModule());

    const sseRes = await request(app.getHttpServer())
      .get('/probe/sse')
      .set('Accept-Encoding', 'gzip, br')
      .expect(200);
    expect(sseRes.headers['content-type']).toContain('text/event-stream');
    expect(sseRes.headers['content-encoding']).toBeUndefined();
    expect(sseRes.text).toContain('data: chunk');

    const writeHeadSseRes = await request(app.getHttpServer())
      .get('/probe/sse-write-head')
      .set('Accept-Encoding', 'gzip, br')
      .expect(200);
    expect(writeHeadSseRes.headers['content-type']).toContain(
      'text/event-stream',
    );
    expect(writeHeadSseRes.headers['content-encoding']).toBeUndefined();
    expect(writeHeadSseRes.text).toContain('data: event');
  });

  it('sets private short-lived cache headers on semi-static catalog, capabilities, and /uploads/ assets', async () => {
    app = await bootstrapApplication(createProbeModule());

    const capRes = await request(app.getHttpServer())
      .get('/api/runtime/capabilities')
      .expect(200);
    expect(capRes.headers['cache-control']).toBe(
      'private, max-age=300, stale-while-revalidate=600',
    );

    const catalogRes = await request(app.getHttpServer())
      .get('/sports/catalog')
      .expect(200);
    expect(catalogRes.headers['cache-control']).toBe(
      'private, max-age=300, stale-while-revalidate=600',
    );

    const uploadRes = await request(app.getHttpServer())
      .get('/uploads/sample.svg')
      .expect(200);
    expect(uploadRes.headers['cache-control']).toBe(
      'private, max-age=86400, stale-while-revalidate=604800',
    );
  });
});
