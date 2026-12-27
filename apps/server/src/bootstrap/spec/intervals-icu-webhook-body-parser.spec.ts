import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  type INestApplication,
  Logger,
  Module,
  Post,
  Req,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { createHash } from 'node:crypto';
import { json, type Request } from 'express';
import request = require('supertest');
import { AllExceptionsFilter } from '@/filters/http-exception/http-exception.filter';
import { LoggerMiddleware } from '@/middleware/logger.middleware';
import { requestContextMiddleware } from '@/observability/request-context';
import { ResponseInterceptor } from '@/response.interceptor';
import { RuntimeCapabilityService } from '@/runtime-capabilities/runtime-capability.service';
import { bootstrapApplication } from '../bootstrap-application';
import {
  INTERVALS_ICU_WEBHOOK_MAX_BYTES,
  INTERVALS_ICU_WEBHOOK_PATH,
  registerIntervalsIcuWebhookBodyParser,
} from '../intervals-icu-webhook-body-parser';

type RequestWithRawBody = Request & { rawBody?: Buffer };

function exactJsonPayload(byteLength: number): string {
  const prefix = '{"events":[],"padding":"';
  const suffix = '"}';
  const payload = `${prefix}${'x'.repeat(byteLength - prefix.length - suffix.length)}${suffix}`;
  if (Buffer.byteLength(payload, 'utf8') !== byteLength) {
    throw new Error(
      `Expected payload of ${byteLength} bytes, got ${Buffer.byteLength(payload, 'utf8')}`,
    );
  }
  return payload;
}

async function waitForLogs(readLogs: () => string[]): Promise<string[]> {
  const deadline = Date.now() + 1000;
  let logs = readLogs();
  while (logs.length === 0 && Date.now() < deadline) {
    await new Promise<void>((done) => setTimeout(done, 5));
    logs = readLogs();
  }
  return logs;
}

@Controller()
class BodyParserProbeController {
  @Post('intervals-icu/webhook/callback')
  @HttpCode(HttpStatus.OK)
  intervals(@Body() body: unknown, @Req() request: RequestWithRawBody) {
    return {
      body,
      rawChecksum: createHash('sha256')
        .update(request.rawBody ?? Buffer.alloc(0))
        .digest('hex'),
    };
  }

  @Post('ordinary-json')
  @HttpCode(HttpStatus.OK)
  ordinary(@Body() body: unknown) {
    return { body };
  }
}

describe('Intervals.icu webhook body parser', () => {
  let app: INestApplication;
  const middlewareLogger = {
    debug: jest.fn(),
    error: jest.fn(),
    log: jest.fn(),
    warn: jest.fn(),
  };
  const filterLogger = {
    debug: jest.fn(),
    error: jest.fn(),
    log: jest.fn(),
    warn: jest.fn(),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [BodyParserProbeController],
    }).compile();
    const expressApp = moduleRef.createNestApplication<NestExpressApplication>({
      bodyParser: false,
    });

    const loggerMiddleware = new LoggerMiddleware();
    (
      loggerMiddleware as unknown as { logger: typeof middlewareLogger }
    ).logger = middlewareLogger;
    expressApp.use(requestContextMiddleware);
    expressApp.use((req, res, next) => loggerMiddleware.use(req, res, next));
    registerIntervalsIcuWebhookBodyParser(expressApp);
    // Mirrors the 100 KiB JSON parser that AuthModule registers afterwards.
    expressApp.use(json({ limit: 100 * 1024 }));
    expressApp.useGlobalFilters(
      new AllExceptionsFilter(filterLogger as unknown as Logger),
    );
    await expressApp.init();
    app = expressApp;
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterAll(async () => {
    await app.close();
  });

  it('sets the dedicated webhook ceiling to 5 MiB', () => {
    expect(INTERVALS_ICU_WEBHOOK_MAX_BYTES).toBe(5 * 1024 * 1024);
  });

  it('accepts a 1,225,545 B (1.17 MiB) webhook payload and preserves intact raw bytes', async () => {
    const rawBody = exactJsonPayload(1_225_545);

    const response = await request(app.getHttpServer())
      .post(INTERVALS_ICU_WEBHOOK_PATH)
      .set('Content-Type', 'application/json')
      .send(rawBody)
      .expect(HttpStatus.OK);

    expect(response.body.body).toEqual(JSON.parse(rawBody));
    expect(response.body.rawChecksum).toBe(
      createHash('sha256').update(rawBody).digest('hex'),
    );
    const finishLogs = await waitForLogs(() =>
      middlewareLogger.log.mock.calls
        .map((args) => String(args[0]))
        .filter((line) => line.includes('[请求结束]')),
    );
    expect(finishLogs).toHaveLength(1);
    expect(finishLogs[0]).toContain(
      `[请求结束] POST ${INTERVALS_ICU_WEBHOOK_PATH} 200`,
    );
    expect(filterLogger.warn).not.toHaveBeenCalled();
  });

  it('keeps the default JSON limit for unrelated routes', async () => {
    await request(app.getHttpServer())
      .post('/ordinary-json')
      .send({ padding: 'x'.repeat(110 * 1024) })
      .expect(HttpStatus.PAYLOAD_TOO_LARGE);
  });

  it('rejects a 5 MiB + 1 byte webhook with 413 while emitting both AllExceptionsFilter WARN and a single LoggerMiddleware 413 finish log', async () => {
    const rawBody = exactJsonPayload(INTERVALS_ICU_WEBHOOK_MAX_BYTES + 1);

    await request(app.getHttpServer())
      .post(INTERVALS_ICU_WEBHOOK_PATH)
      .set('Content-Type', 'application/json')
      .send(rawBody)
      .expect(HttpStatus.PAYLOAD_TOO_LARGE);

    expect(filterLogger.warn).toHaveBeenCalledTimes(1);
    const filterWarn = String(filterLogger.warn.mock.calls[0][0]);
    expect(filterWarn).toContain('[请求体过大]');
    expect(filterWarn).toContain(INTERVALS_ICU_WEBHOOK_PATH);
    expect(filterWarn).toContain(`limit=${INTERVALS_ICU_WEBHOOK_MAX_BYTES}`);
    expect(filterLogger.error).not.toHaveBeenCalled();

    const finishLogs = await waitForLogs(() =>
      middlewareLogger.log.mock.calls
        .map((args) => String(args[0]))
        .filter((line) => line.includes('[请求结束]')),
    );
    expect(finishLogs).toHaveLength(1);
    expect(finishLogs[0]).toContain(
      `[请求结束] POST ${INTERVALS_ICU_WEBHOOK_PATH} 413`,
    );
    expect(middlewareLogger.error).not.toHaveBeenCalled();
  });
});

describe('bootstrapApplication LoggerMiddleware placement for 413 observability', () => {
  const previous = { PORT: process.env.PORT, HOST: process.env.HOST };
  let app: NestExpressApplication | undefined;

  beforeEach(() => {
    process.env.PORT = '0';
    process.env.HOST = '127.0.0.1';
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
    jest.restoreAllMocks();
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('logs exactly one HTTP finish line for both 200 and early 413 body-parser rejections', async () => {
    @Module({
      controllers: [BodyParserProbeController],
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
    class ProbeBootstrapModule {}

    const logSpy = jest.spyOn(Logger.prototype, 'log');
    const warnSpy = jest.spyOn(Logger.prototype, 'warn');
    app = await bootstrapApplication(ProbeBootstrapModule);
    logSpy.mockClear();
    warnSpy.mockClear();

    await request(app.getHttpServer())
      .post(INTERVALS_ICU_WEBHOOK_PATH)
      .set('Content-Type', 'application/json')
      .send(exactJsonPayload(1_225_545))
      .expect(HttpStatus.OK);

    const okFinishLogs = await waitForLogs(() =>
      logSpy.mock.calls
        .map((args) => String(args[0]))
        .filter((line) =>
          line.includes(`[请求结束] POST ${INTERVALS_ICU_WEBHOOK_PATH} 200`),
        ),
    );
    expect(okFinishLogs).toHaveLength(1);

    logSpy.mockClear();
    warnSpy.mockClear();

    await request(app.getHttpServer())
      .post(INTERVALS_ICU_WEBHOOK_PATH)
      .set('Content-Type', 'application/json')
      .send(exactJsonPayload(INTERVALS_ICU_WEBHOOK_MAX_BYTES + 1))
      .expect(HttpStatus.PAYLOAD_TOO_LARGE);

    const rejectFinishLogs = await waitForLogs(() =>
      logSpy.mock.calls
        .map((args) => String(args[0]))
        .filter((line) =>
          line.includes(`[请求结束] POST ${INTERVALS_ICU_WEBHOOK_PATH} 413`),
        ),
    );
    expect(rejectFinishLogs).toHaveLength(1);

    const filterWarns = warnSpy.mock.calls
      .map((args) => String(args[0]))
      .filter((line) =>
        line.includes(`[请求体过大] POST ${INTERVALS_ICU_WEBHOOK_PATH}`),
      );
    expect(filterWarns).toHaveLength(1);
  });
});
