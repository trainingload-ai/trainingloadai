import { describe, expect, it } from '@jest/globals';
import { runWithRequestContext } from '../request-context';
import {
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
});
