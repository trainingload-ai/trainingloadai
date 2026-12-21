import { Logger, type LoggerService, type LogLevel } from '@nestjs/common';
import { getRequestContext } from './request-context';
import {
  redactLogObject,
  redactLogText,
  sanitizeRoutePath,
} from './log-redaction';

export type LogFormat = 'pretty' | 'json';

export type StructuredJsonLoggerOptions = {
  levels: LogLevel[];
  writeStdout?: (line: string) => void;
  writeStderr?: (line: string) => void;
};

const LEVEL_RANK: Record<LogLevel, number> = {
  fatal: 0,
  error: 1,
  warn: 2,
  log: 3,
  debug: 4,
  verbose: 5,
};

export function resolveLogFormat(
  env: NodeJS.ProcessEnv = process.env,
): LogFormat {
  const normalized = env.LOG_FORMAT?.trim().toLowerCase();
  return normalized === 'json' ? 'json' : 'pretty';
}

function defaultLogLevels(environment = process.env.NODE_ENV): LogLevel[] {
  return environment === 'production'
    ? ['error', 'warn', 'log']
    : ['error', 'warn', 'log', 'debug', 'verbose'];
}

function isStructuredObject(
  value: unknown,
): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    !(value instanceof Error) &&
    !(value instanceof Date)
  );
}

export class StructuredJsonLogger implements LoggerService {
  private readonly enabledLevels: Set<LogLevel>;
  private readonly writeStdout: (line: string) => void;
  private readonly writeStderr: (line: string) => void;

  constructor(options: StructuredJsonLoggerOptions) {
    this.enabledLevels = new Set(options.levels);
    this.writeStdout =
      options.writeStdout ?? ((line) => process.stdout.write(line));
    this.writeStderr =
      options.writeStderr ?? ((line) => process.stderr.write(line));
  }

  log(message: unknown, ...optionalParams: unknown[]): void {
    this.emit('log', message, optionalParams);
  }

  error(message: unknown, ...optionalParams: unknown[]): void {
    this.emit('error', message, optionalParams);
  }

  warn(message: unknown, ...optionalParams: unknown[]): void {
    this.emit('warn', message, optionalParams);
  }

  debug(message: unknown, ...optionalParams: unknown[]): void {
    this.emit('debug', message, optionalParams);
  }

  verbose(message: unknown, ...optionalParams: unknown[]): void {
    this.emit('verbose', message, optionalParams);
  }

  fatal(message: unknown, ...optionalParams: unknown[]): void {
    this.emit('fatal', message, optionalParams);
  }

  isLevelEnabled(level: LogLevel): boolean {
    if (this.enabledLevels.has(level)) return true;
    // Allow fatal if error is enabled when fatal isn't explicitly enumerated.
    if (level === 'fatal' && this.enabledLevels.has('error')) return true;
    return false;
  }

  private emit(
    level: LogLevel,
    rawMessage: unknown,
    optionalParams: unknown[],
  ): void {
    if (!this.isLevelEnabled(level)) return;

    const reqCtx = getRequestContext();
    let context: string | undefined;
    let stack: string | undefined;

    if (optionalParams.length > 0) {
      const last = optionalParams[optionalParams.length - 1];
      if (typeof last === 'string') {
        context = last;
      }
      if (level === 'error' || level === 'fatal') {
        const maybeStack =
          optionalParams.length >= 2 ? optionalParams[0] : undefined;
        if (typeof maybeStack === 'string' && maybeStack.trim()) {
          stack = redactLogText(maybeStack);
        }
      }
    }

    const entry: Record<string, unknown> = {
      timestamp: new Date().toISOString(),
      level,
      ...(context ? { context } : {}),
    };

    if (reqCtx?.requestId) entry.requestId = reqCtx.requestId;
    if (reqCtx?.method) entry.method = reqCtx.method;
    if (reqCtx?.route) entry.route = sanitizeRoutePath(reqCtx.route);

    if (rawMessage instanceof Error) {
      entry.message = redactLogText(rawMessage.message);
      if (!stack && rawMessage.stack) {
        stack = redactLogText(rawMessage.stack);
      }
    } else if (isStructuredObject(rawMessage)) {
      const sanitized = redactLogObject(rawMessage) as Record<string, unknown>;
      for (const [key, value] of Object.entries(sanitized)) {
        if (value === undefined) continue;
        entry[key] = value;
      }
      if (typeof entry.message !== 'string') {
        entry.message =
          typeof rawMessage.message === 'string'
            ? redactLogText(rawMessage.message)
            : 'log';
      }
    } else if (typeof rawMessage === 'string') {
      entry.message = redactLogText(rawMessage);
    } else {
      entry.message = redactLogObject(rawMessage);
    }

    if (stack) {
      entry.stack = stack;
    }

    const line = `${JSON.stringify(entry)}\n`;
    if (LEVEL_RANK[level] <= LEVEL_RANK.warn) {
      this.writeStderr(line);
    } else {
      this.writeStdout(line);
    }
  }
}

export function createApplicationLogger(
  env: NodeJS.ProcessEnv = process.env,
  levels: LogLevel[] = defaultLogLevels(env.NODE_ENV),
): LoggerService | LogLevel[] {
  if (resolveLogFormat(env) === 'json') {
    return new StructuredJsonLogger({ levels });
  }
  return levels;
}

/**
 * Installs the structured JSON logger globally before NestFactory bootstraps so
 * module-import-time Logger calls (such as I18nLoader path resolution) never
 * emit raw ANSI text when LOG_FORMAT=json.
 */
export function installBootstrapLoggerOverride(
  env: NodeJS.ProcessEnv = process.env,
  levels: LogLevel[] = defaultLogLevels(env.NODE_ENV),
): LoggerService | undefined {
  const appLogger = createApplicationLogger(env, levels);
  if (!Array.isArray(appLogger)) {
    Logger.overrideLogger(appLogger);
    return appLogger;
  }
  return undefined;
}
