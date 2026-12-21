import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { Logger } from '@nestjs/common';
import { runWithRequestContext } from '../request-context';
import {
  installBootstrapLoggerOverride,
  resolveLogFormat,
  StructuredJsonLogger,
} from '../structured-json.logger';

describe('StructuredJsonLogger', () => {
  it('defaults LOG_FORMAT to pretty and enables json only when explicitly configured', () => {
    expect(resolveLogFormat({})).toBe('pretty');
    expect(resolveLogFormat({ LOG_FORMAT: 'pretty' })).toBe('pretty');
    expect(resolveLogFormat({ LOG_FORMAT: 'JSON' })).toBe('json');
    expect(resolveLogFormat({ LOG_FORMAT: ' json ' })).toBe('json');
    expect(resolveLogFormat({ LOG_FORMAT: 'unknown' })).toBe('pretty');
  });

  it('writes single-line redacted JSON with AsyncLocalStorage request context', () => {
    const stdout: string[] = [];
    const stderr: string[] = [];
    const logger = new StructuredJsonLogger({
      levels: ['error', 'warn', 'log', 'debug'],
      writeStdout: (line) => stdout.push(line),
      writeStderr: (line) => stderr.push(line),
    });

    runWithRequestContext(
      {
        requestId: 'req-json-0001',
        method: 'POST',
        route: '/mcp',
        startedAt: Date.now(),
      },
      () => {
        logger.log(
          {
            message: 'Request completed with Bearer secret-token-value',
            statusCode: 200,
            durationMs: 1250,
            slow: true,
          },
          'HTTP',
        );
        logger.error(
          'Auth failed for tl_mcp_LIVE_SECRET_999 on /mcp?token=abc',
          'Error: boom sk-ant-123456789012345',
          'McpController',
        );
      },
    );

    expect(stdout).toHaveLength(1);
    expect(stdout[0].endsWith('\n')).toBe(true);
    const infoEntry = JSON.parse(stdout[0].trim()) as Record<string, unknown>;
    expect(infoEntry.level).toBe('log');
    expect(infoEntry.context).toBe('HTTP');
    expect(infoEntry.requestId).toBe('req-json-0001');
    expect(infoEntry.method).toBe('POST');
    expect(infoEntry.route).toBe('/mcp');
    expect(infoEntry.statusCode).toBe(200);
    expect(infoEntry.durationMs).toBe(1250);
    expect(infoEntry.slow).toBe(true);
    expect(infoEntry.message).toBe('Request completed with Bearer [REDACTED]');
    expect(typeof infoEntry.timestamp).toBe('string');

    expect(stderr).toHaveLength(1);
    const errorText = stderr[0];
    expect(errorText).not.toContain('tl_mcp_LIVE_SECRET_999');
    expect(errorText).not.toContain('token=abc');
    expect(errorText).not.toContain('sk-ant-123456789012345');
    const errEntry = JSON.parse(errorText.trim()) as Record<string, unknown>;
    expect(errEntry.level).toBe('error');
    expect(errEntry.context).toBe('McpController');
    expect(errEntry.requestId).toBe('req-json-0001');
    expect(errEntry.message).toContain('tl_mcp_[REDACTED]');
    expect(errEntry.stack).toContain('sk-[REDACTED]');
  });

  afterEach(() => {
    Logger.overrideLogger(true);
    jest.restoreAllMocks();
  });

  it('installs bootstrap logger override so early Nest Logger calls emit single-line JSON', () => {
    const stdoutSpy = jest
      .spyOn(process.stdout, 'write')
      .mockImplementation(() => true);

    expect(installBootstrapLoggerOverride({ LOG_FORMAT: 'pretty' })).toBeUndefined();
    const installed = installBootstrapLoggerOverride(
      { LOG_FORMAT: 'json', NODE_ENV: 'production' },
      ['error', 'warn', 'log'],
    );
    expect(installed).toBeInstanceOf(StructuredJsonLogger);

    new Logger('I18nLoader').log('[i18n] using loader path -> /messages');

    expect(stdoutSpy).toHaveBeenCalledTimes(1);
    const written = String(stdoutSpy.mock.calls[0]?.[0] ?? '');
    expect(written.endsWith('\n')).toBe(true);
    const parsed = JSON.parse(written.trim()) as Record<string, unknown>;
    expect(parsed.level).toBe('log');
    expect(parsed.context).toBe('I18nLoader');
    expect(parsed.message).toBe('[i18n] using loader path -> /messages');
  });

  it('respects configured log levels', () => {
    const stdout: string[] = [];
    const logger = new StructuredJsonLogger({
      levels: ['error', 'warn', 'log'],
      writeStdout: (line) => stdout.push(line),
      writeStderr: () => undefined,
    });

    logger.debug('hidden debug');
    logger.verbose('hidden verbose');
    logger.log('visible info');

    expect(stdout).toHaveLength(1);
    expect(JSON.parse(stdout[0]).message).toBe('visible info');
  });

  it('handles circular arrays, BigInt values, throwing toJSON, and mixed query secrets without crashing', () => {
    const stdout: string[] = [];
    const stderr: string[] = [];
    const logger = new StructuredJsonLogger({
      levels: ['error', 'warn', 'log'],
      writeStdout: (line) => stdout.push(line),
      writeStderr: (line) => stderr.push(line),
    });

    const circularArr: unknown[] = ['ok'];
    circularArr.push(circularArr);

    logger.log(
      {
        message:
          'Mixed https://x.test/a?key=sk-proj-1234567890abcdef&b=1 and /cb?token=tl_mcp_secret123456&code=abc',
        items: circularArr,
        bigId: BigInt('9007199254740993'),
        route: undefined,
      },
      'HTTP',
    );

    const unserializable = {
      toJSON() {
        throw new Error('boom toJSON');
      },
    };
    logger.error('Failed to serialize', unserializable);

    expect(stdout).toHaveLength(1);
    const parsed = JSON.parse(stdout[0].trim()) as Record<string, unknown>;
    expect(parsed.items).toEqual(['ok', '[CIRCULAR]']);
    expect(parsed.bigId).toBe('9007199254740993');
    expect(parsed).not.toHaveProperty('route');
    expect(String(parsed.message)).not.toContain('sk-proj-1234567890abcdef');
    expect(String(parsed.message)).not.toContain('tl_mcp_secret123456');
    expect(String(parsed.message)).not.toContain('code=abc');
    expect(String(parsed.message)).toContain('https://x.test/a');
    expect(String(parsed.message)).toContain('/cb');

    expect(stderr).toHaveLength(1);
    const errParsed = JSON.parse(stderr[0].trim()) as Record<string, unknown>;
    expect(errParsed.level).toBe('error');
    expect(errParsed.message).toBe('Failed to serialize');
  });

  it('classifies single Error/stack optionalParams as stack instead of context and keeps extra params in meta', () => {
    const stderr: string[] = [];
    const logger = new StructuredJsonLogger({
      levels: ['error', 'warn', 'log'],
      writeStdout: () => undefined,
      writeStderr: (line) => stderr.push(line),
    });

    const err = new Error('inner sk-ant-123456789012345');
    logger.error('Caught error object', err);
    logger.error(
      'Caught stack string',
      'Error: boom\n    at Service.run (/app/service.ts:12:5)',
    );
    logger.error(
      'With meta object',
      { token: 'tl_mcp_SECRET_999', attempt: 2 },
      'Worker',
    );

    expect(stderr).toHaveLength(3);
    const first = JSON.parse(stderr[0].trim()) as Record<string, unknown>;
    expect(first.context).toBeUndefined();
    expect(String(first.stack)).toContain('sk-[REDACTED]');

    const second = JSON.parse(stderr[1].trim()) as Record<string, unknown>;
    expect(second.context).toBeUndefined();
    expect(String(second.stack)).toContain('Service.run');

    const third = JSON.parse(stderr[2].trim()) as Record<string, unknown>;
    expect(third.context).toBe('Worker');
    expect(third.meta).toEqual({ token: '[REDACTED]', attempt: 2 });
  });

  it('strips root query/hash fragments and avoids ReDoS on repeated :/ sequences', () => {
    const stdout: string[] = [];
    const logger = new StructuredJsonLogger({
      levels: ['log'],
      writeStdout: (line) => stdout.push(line),
      writeStderr: () => undefined,
    });

    logger.log('GET /?token=secret&code=123 and GET /#access_token=secret', 'HTTP');
    expect(stdout).toHaveLength(1);
    const parsed = JSON.parse(stdout[0].trim()) as Record<string, unknown>;
    expect(parsed.message).toBe('GET / and GET /');

    const pathological = `${':/'.repeat(15000)}?token=secret`;
    const start = performance.now();
    logger.log(pathological, 'HTTP');
    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThan(50);
  });
});
