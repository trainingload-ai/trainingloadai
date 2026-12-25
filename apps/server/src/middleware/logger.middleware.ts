import { Injectable, NestMiddleware, Logger } from '@nestjs/common';
import { Request, Response, NextFunction, type RequestHandler } from 'express';
import { isPersonalProviderPath } from '@/utils/personal-provider-http-privacy';
import {
  extractRequestUserId,
  getRequestId,
  resolveMatchedRouteTemplate,
  setRequestContextRoute,
  type RequestWithContext,
} from '@/observability/request-context';
import { resolveLogFormat } from '@/observability/structured-json.logger';

const SENSITIVE_LOG_KEY =
  /(^otp$|one[-_]?time|verification[-_]?code|password|passcode|token|secret|authorization|cookie|credential|api[-_]?key|url|uri)/i;

export function redactHttpLogValue(
  value: unknown,
  seen = new WeakSet<object>(),
): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => redactHttpLogValue(item, seen));
  }
  if (!value || typeof value !== 'object') return value;
  if (seen.has(value)) return '[CIRCULAR]';
  seen.add(value);
  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [
      key,
      SENSITIVE_LOG_KEY.test(key)
        ? '[REDACTED]'
        : redactHttpLogValue(child, seen),
    ]),
  );
}

type HttpLoggerLike = Pick<Logger, 'debug' | 'log' | 'warn'>;

function handleHttpRequestLog(
  logger: HttpLoggerLike,
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const { method, originalUrl, body, query } = req;
  const userAgent = req.get('user-agent') || '';
  const ip = req.ip || req.connection.remoteAddress;
  const isReadHealthCheck = method === 'GET' || method === 'HEAD';
  const requestPath = originalUrl.split('?', 1)[0] || req.path;
  const isHealthCheck =
    isReadHealthCheck &&
    (requestPath === '/' ||
      requestPath === '/health' ||
      requestPath === '/api/health' ||
      requestPath === '/api/health/live' ||
      requestPath === '/api/health/ready');
  const isPublicAiReview = requestPath.startsWith('/public/ai-workout-review');
  const isIntervalsIcuWebhook =
    requestPath === '/intervals-icu/webhook/callback';
  const isSensitiveBearerRoute =
    /^\/public\/[^/]+\/preview$/.test(requestPath) ||
    /^\/[^/]+\/claim$/.test(requestPath);
  const isSensitiveOperationsRoute = /^\/operations\/[^/]+/.test(requestPath);
  const isSelfHostBootstrapRoute = requestPath.startsWith(
    '/api/self-host/bootstrap',
  );
  const isPersonalIntegrationRoute = isPersonalProviderPath(requestPath);
  const isMcpEndpoint = /^\/mcp\/?$/.test(requestPath);
  const isUnauthenticatedMcpProbe =
    isMcpEndpoint && !req.get('authorization')?.trim();
  const isPrivacyRestricted =
    isPublicAiReview ||
    isIntervalsIcuWebhook ||
    isSensitiveBearerRoute ||
    isSensitiveOperationsRoute ||
    isPersonalIntegrationRoute ||
    isMcpEndpoint ||
    isSelfHostBootstrapRoute;
  const declaredBodyBytes = req.get('content-length') || 'unknown';

  // 记录请求开始
  if (!isHealthCheck && !isUnauthenticatedMcpProbe) {
    logger.log(
      isPrivacyRestricted
        ? `[请求开始] ${method} ${requestPath} - privacy=restricted${
            isIntervalsIcuWebhook
              ? ` - declaredBodyBytes=${declaredBodyBytes}`
              : ''
          }`
        : `[请求开始] ${method} ${requestPath} - UA=${userAgent} - IP=${ip}`,
    );
  }

  // 如果有请求体，记录它（但要小心敏感信息）
  if (
    !isHealthCheck &&
    !isPrivacyRestricted &&
    body &&
    Object.keys(body).length > 0
  ) {
    logger.debug(
      `[请求体] ${JSON.stringify(redactHttpLogValue(body), null, 2)}`,
    );
  }

  // 如果有查询参数，记录它们
  if (
    !isHealthCheck &&
    !isPrivacyRestricted &&
    query &&
    Object.keys(query).length > 0
  ) {
    logger.debug(
      `[查询参数] ${JSON.stringify(redactHttpLogValue(query), null, 2)}`,
    );
  }

  const startTime = Date.now();

  // 监听响应完成
  res.on('finish', () => {
    if (isHealthCheck) return;

    const { statusCode } = res;
    const contentLength = res.get('content-length');
    const duration = Date.now() - startTime;
    const route = resolveMatchedRouteTemplate(req);
    const userId = extractRequestUserId(req);
    const isSlowRequest = duration >= 2000;
    const shouldDowngradeUnauthenticatedMcp401 =
      isUnauthenticatedMcpProbe && statusCode === 401 && !isSlowRequest;
    setRequestContextRoute(route);

    const logMessage = `[请求结束] ${method} ${requestPath} ${statusCode} ${
      contentLength || 0
    }b - ${duration}ms`;

    // 异常详情及严重级别由全局异常过滤器统一记录，访问日志只记录结果。
    // 避免同一个 4xx/5xx 请求在服务、过滤器和中间件中重复记为 ERROR。
    // Downgrade non-slow unauthenticated /mcp 401 discovery probes to debug
    // so routine client discovery does not crowd production container logs.
    if (resolveLogFormat() === 'json') {
      const entry = {
        message: logMessage,
        requestId: getRequestId() ?? (req as RequestWithContext).requestId,
        method,
        route,
        statusCode,
        durationMs: duration,
        ...(userId ? { userId } : {}),
        ...(isSlowRequest ? { slowRequest: true } : {}),
      };
      if (isSlowRequest) {
        logger.warn(entry);
      } else if (shouldDowngradeUnauthenticatedMcp401) {
        logger.debug(entry);
      } else {
        logger.log(entry);
      }
    } else if (isSlowRequest) {
      logger.warn(`${logMessage} [SLOW]`);
    } else if (shouldDowngradeUnauthenticatedMcp401) {
      logger.debug(logMessage);
    } else {
      logger.log(logMessage);
    }
  });

  next();
}

export function createHttpLoggerMiddleware(
  logger: HttpLoggerLike = new Logger('HTTP'),
): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    handleHttpRequestLog(logger, req, res, next);
  };
}

@Injectable()
export class LoggerMiddleware implements NestMiddleware {
  private logger = new Logger('HTTP');

  use(req: Request, res: Response, next: NextFunction) {
    handleHttpRequestLog(this.logger, req, res, next);
  }
}
