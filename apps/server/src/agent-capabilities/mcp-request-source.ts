import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';

const requestSources = new AsyncLocalStorage<string>();

/** Use the server's resolved peer address, never a caller-supplied MCP field. */
export function withMcpRequestSource<T>(
  address: string | undefined,
  run: () => T,
): T {
  const source = createHash('sha256')
    .update('mcp-request-source\0')
    .update(address?.slice(0, 128) || 'unknown')
    .digest('hex');
  return requestSources.run(source, run);
}

export function mcpRequestSource(): string {
  // Non-HTTP transports share one limited bucket instead of bypassing admission.
  return requestSources.getStore() ?? 'unknown';
}
