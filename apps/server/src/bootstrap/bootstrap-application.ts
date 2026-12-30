import { Logger, type LogLevel, type Type } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ModuleRef, NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { resolve } from 'path';

import { BusinessExceptionFilter } from '@/filters/business-exception/business-exception.filter';
import {
  AllExceptionsFilter,
  HttpExceptionFilter,
} from '@/filters/http-exception/http-exception.filter';
import { createHttpLoggerMiddleware } from '@/middleware/logger.middleware';
import { ResponseInterceptor } from '@/response.interceptor';
import { RuntimeCapabilityService } from '@/runtime-capabilities/runtime-capability.service';
import { isSelfHostEnvironment } from '@/runtime-capabilities/runtime-capability.resolver';
import { publicStoragePath } from '@/storage/storage-path';
import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface';
import type { Request as ExpressRequest } from 'express';
import {
  parseOriginList,
  resolveCorsOptionsForRequest,
  stripCredentialsForWildcardCors,
} from './cors-origin';
import { CORS_ALLOWED_HEADERS } from './cors-options';
import { desktopInternalCredentialMiddleware } from './desktop-internal-credential.middleware';
import { applyDefaultDynamicApiCacheControl } from './dynamic-api-cache-control';
import { createHttpCompressionMiddleware } from './http-compression.middleware';
import { registerIntervalsIcuWebhookBodyParser } from './intervals-icu-webhook-body-parser';
import { registerPersonalProviderBodyParser } from './personal-provider-body-parser';
import { registerPlanBodyParser } from './plan-body-parser';
import { createGlobalValidationPipe } from './runtime-safety';
import { resolveTrustProxySetting } from './self-host-network-security';
import { MANAGED_STARTUP, type ManagedStartup } from './managed-startup.port';
import {
  getRequestId,
  requestContextMiddleware,
} from '@/observability/request-context';
import {
  createApplicationLogger,
  installBootstrapLoggerOverride,
} from '@/observability/structured-json.logger';

export { installBootstrapLoggerOverride };
import {
  NOOP_SERVER_ERROR_REPORTER,
  SERVER_ERROR_REPORTER,
  reportServerErrorSafely,
  type ServerErrorReporterPort,
} from '@/observability/server-error-reporter.port';

export const HTTP_SERVER_REQUEST_TIMEOUT_MS = 0;
export const HTTP_SERVER_KEEP_ALIVE_TIMEOUT_MS = 65_000;
export const HTTP_SERVER_HEADERS_TIMEOUT_MS = 70_000;

export function configureHttpServerTimeouts(httpServer: unknown): void {
  if (!httpServer || typeof httpServer !== 'object') return;
  const server = httpServer as {
    requestTimeout?: number;
    keepAliveTimeout?: number;
    headersTimeout?: number;
  };
  // Disable Node's 300s default requestTimeout so long-running SSE coach turns
  // (bounded by AI_COACH_TOTAL_TIMEOUT_MS, default 360s) are not torn down
  // prematurely by the HTTP server. Align keepAliveTimeout above reverse-proxy
  // idle pools and keep headersTimeout strictly greater than keepAliveTimeout.
  server.requestTimeout = HTTP_SERVER_REQUEST_TIMEOUT_MS;
  server.keepAliveTimeout = HTTP_SERVER_KEEP_ALIVE_TIMEOUT_MS;
  server.headersTimeout = HTTP_SERVER_HEADERS_TIMEOUT_MS;
}

export function applicationLogLevels(
  environment = process.env.NODE_ENV,
): LogLevel[] {
  return environment === 'production'
    ? ['error', 'warn', 'log']
    : ['error', 'warn', 'log', 'debug', 'verbose'];
}

function normalizeThrownError(value: unknown, fallback: string): Error {
  if (value instanceof Error) return value;
  if (typeof value === 'string' && value.trim()) return new Error(value);
  return new Error(fallback);
}

export function installProcessExceptionHandlers(
  errorReporter: ServerErrorReporterPort,
  logger: Logger,
  options: { exitOnUncaught?: boolean } = {},
): () => void {
  const exitOnUncaught = options.exitOnUncaught ?? true;
  let handlingUncaught = false;

  const onUnhandledRejection = (reason: unknown) => {
    const error = normalizeThrownError(reason, 'Unhandled promise rejection');
    const requestId = getRequestId();
    try {
      logger.error(
        `[process] unhandledRejection code=UNHANDLED_REJECTION message=${error.message}`,
        error.stack,
      );
    } catch {
      // Logging must never block error reporting.
    }
    reportServerErrorSafely(errorReporter, error, {
      source: 'unhandled_exception',
      errorCode: 'UNHANDLED_REJECTION',
      ...(requestId ? { requestId } : {}),
    });
  };

  const onUncaughtException = (rawError: unknown) => {
    if (handlingUncaught) return;
    handlingUncaught = true;
    const error = normalizeThrownError(rawError, 'Uncaught exception');
    const requestId = getRequestId();
    try {
      logger.error(
        `[process] uncaughtException code=UNCAUGHT_EXCEPTION message=${error.message}`,
        error.stack,
      );
    } catch {
      // Logging must never prevent reporting, flushing, or exiting.
    }
    reportServerErrorSafely(errorReporter, error, {
      source: 'unhandled_exception',
      errorCode: 'UNCAUGHT_EXCEPTION',
      ...(requestId ? { requestId } : {}),
    });
    const flushPromise = Promise.resolve()
      .then(() => errorReporter.flush?.(2000))
      .catch(() => undefined);
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, 2000);
      timer.unref?.();
    });
    void Promise.race([flushPromise, timeout]).finally(() => {
      if (timer) clearTimeout(timer);
      if (exitOnUncaught) {
        process.exit(1);
      }
      handlingUncaught = false;
    });
  };

  process.on('unhandledRejection', onUnhandledRejection);
  process.on('uncaughtException', onUncaughtException);

  return () => {
    process.off('unhandledRejection', onUnhandledRejection);
    process.off('uncaughtException', onUncaughtException);
  };
}

let applicationDuringBootstrap: NestExpressApplication | undefined;
let uninstallProcessHandlers: (() => void) | undefined;

/**
 * 两种部署入口共享的 HTTP 启动流程。部署差异只能存在于传入的 Nest
 * composition root，不能在这里通过环境变量动态加载私有模块。
 */
export async function bootstrapApplication(
  rootModule: Type<unknown>,
): Promise<NestExpressApplication> {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create<NestExpressApplication>(rootModule, {
    logger: createApplicationLogger(process.env, applicationLogLevels()),
    bodyParser: false,
  });
  applicationDuringBootstrap = app;

  app.disable('x-powered-by');
  // Disable Express default weak ETag generation for dynamic API responses to
  // avoid unexpected 304 Not Modified responses from native HTTP caches.
  // Static assets under /uploads/ and explicit ETag routes (e.g. delivery-window)
  // retain their own conditional caching semantics.
  app.set('etag', false);
  app.use(requestContextMiddleware);
  // Mount HTTP access logging before route-specific body parsers so early 413
  // rejections still emit standard finish logs correlated with requestId.
  app.use(createHttpLoggerMiddleware());
  app.use((request, response, next) => {
    response.setHeader('X-Robots-Tag', 'noindex, nofollow');
    const originalWriteHead = response.writeHead.bind(response);
    response.writeHead = ((...args: Parameters<typeof response.writeHead>) => {
      stripCredentialsForWildcardCors(response);
      applyDefaultDynamicApiCacheControl(request, response, args);
      return originalWriteHead(...args);
    }) as typeof response.writeHead;
    next();
  });
  app.use(desktopInternalCredentialMiddleware);
  app.use(createHttpCompressionMiddleware());

  const trustProxy = resolveTrustProxySetting(process.env);
  if (trustProxy !== false) app.set('trust proxy', trustProxy);

  app.enableCors(
    (
      req: ExpressRequest,
      callback: (error: Error | null, options: CorsOptions) => void,
    ) => {
      const originHeader = req.headers.origin;
      const origin = Array.isArray(originHeader)
        ? originHeader[0]
        : originHeader;
      const domainBase = process.env.DOMAIN_BASE?.trim();
      const trustedOrigins = parseOriginList(process.env.TRUSTED_ORIGINS);
      const pathname = (req.originalUrl || req.url || req.path || '/').split(
        '?',
        1,
      )[0];
      callback(
        null,
        resolveCorsOptionsForRequest({
          origin,
          pathname,
          domainBase,
          trustedOrigins,
          trustedAllowedHeaders: CORS_ALLOWED_HEADERS,
          allowWildcardPublicMcpCors: !isSelfHostEnvironment(),
        }),
      );
    },
  );

  registerIntervalsIcuWebhookBodyParser(app);
  registerPersonalProviderBodyParser(app);
  registerPlanBodyParser(app);
  let managedStartup: ManagedStartup | undefined;
  try {
    // ModuleRef permits an optional lookup without the application proxy's
    // fatal exception handler intercepting an absent deployment provider.
    managedStartup = app
      .get(ModuleRef)
      .get<ManagedStartup>(MANAGED_STARTUP, { strict: false });
  } catch (error) {
    if (
      !(error instanceof Error) ||
      error.constructor.name !== 'UnknownElementException'
    )
      throw error;
    // Self-host does not install a Managed startup provider.
  }
  // Keep this outside the optional-provider lookup: configuration failures must
  // abort startup rather than silently leaving route parsers unregistered.
  managedStartup?.configureHttpMiddleware?.(app);
  let errorReporter: ServerErrorReporterPort = NOOP_SERVER_ERROR_REPORTER;
  try {
    errorReporter = app
      .get(ModuleRef)
      .get<ServerErrorReporterPort>(SERVER_ERROR_REPORTER, { strict: false });
  } catch (error) {
    if (
      !(error instanceof Error) ||
      error.constructor.name !== 'UnknownElementException'
    )
      throw error;
    // Self-host does not install an external error reporter.
  }
  uninstallProcessHandlers?.();
  uninstallProcessHandlers = installProcessExceptionHandlers(
    errorReporter,
    logger,
  );
  app.getHttpServer()?.once?.('close', () => {
    uninstallProcessHandlers?.();
    uninstallProcessHandlers = undefined;
  });
  app.enableShutdownHooks();
  app.useGlobalPipes(createGlobalValidationPipe());
  app.useGlobalInterceptors(app.get(ResponseInterceptor));
  app.useGlobalFilters(
    new AllExceptionsFilter(new Logger(), errorReporter),
    new HttpExceptionFilter(new Logger(), errorReporter),
    new BusinessExceptionFilter(errorReporter),
  );

  logger.log(`
    🙏🌸 许愿 🕯️ 🌸🙏
    =======================
    🔮 愿环境变量顺利加载
    ⏳ 若遇问题，请放慢脚步，心平气和地排查。
    💻 当前环境变量：${process.env.NODE_ENV}
    =======================
    🕊️ 启动成功，祝一切顺利！
    🙏🌸
  `);

  const uploadsPath = publicStoragePath(
    resolve(process.env.LOCAL_STORAGE_PATH || '/data/uploads'),
  );
  app.useStaticAssets(uploadsPath, {
    prefix: '/uploads/',
    maxAge: '1d',
    etag: true,
    lastModified: true,
    setHeaders: (response) => {
      response.setHeader(
        'Cache-Control',
        'private, max-age=86400, stale-while-revalidate=604800',
      );
    },
  });

  configureHttpServerTimeouts(app.getHttpServer());
  await app.listen(process.env.PORT || 3001, process.env.HOST || '0.0.0.0');

  const configService = app.get(ConfigService);
  const runtimeCapabilities = app.get(RuntimeCapabilityService);
  for (const warning of runtimeCapabilities.snapshot().startupWarnings) {
    logger.warn(`[self-host] ${warning}`);
  }
  const webhookBootstrapEnabled =
    runtimeCapabilities.isEnabled('third-party-sync') &&
    configService.get<boolean>('thirdPartyWebhookBootstrap.enabled') === true;

  if (!webhookBootstrapEnabled) {
    logger.log(
      '[bootstrap] 已跳过第三方 webhook 远端自动注册（当前部署未启用或未设置 THIRD_PARTY_WEBHOOK_BOOTSTRAP=true）',
    );
  } else {
    if (!managedStartup) {
      logger.warn('[bootstrap] 当前部署未装配远端 Webhook 初始化器');
    }
    await managedStartup?.initializeRemoteWebhooks();
  }

  applicationDuringBootstrap = undefined;
  return app;
}

export async function startApplication(rootModule: Type<unknown>) {
  let app: NestExpressApplication | undefined;
  try {
    app = await bootstrapApplication(rootModule);
  } catch (error) {
    const logger = new Logger('Bootstrap');
    logger.error(
      `[bootstrap] 服务启动失败：${error instanceof Error ? error.message : String(error)}`,
      error instanceof Error ? error.stack : undefined,
    );
    await (app ?? applicationDuringBootstrap)?.close().catch(() => undefined);
    uninstallProcessHandlers?.();
    uninstallProcessHandlers = undefined;
    applicationDuringBootstrap = undefined;
    process.exitCode = 1;
  }
}
