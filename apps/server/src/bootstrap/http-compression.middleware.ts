import type { NextFunction, Request, Response } from 'express';
import type { OutgoingHttpHeader, OutgoingHttpHeaders } from 'node:http';
import {
  brotliCompress,
  constants as zlibConstants,
  createBrotliCompress,
  createGzip,
  gzip,
  type BrotliCompress,
  type Gzip,
} from 'node:zlib';

export type SupportedCompressionEncoding = 'br' | 'gzip';

export interface HttpCompressionOptions {
  /** Minimum response size in bytes before compression is applied. */
  threshold?: number;
}

const DEFAULT_THRESHOLD_BYTES = 1024;
const COMPRESSIBLE_CONTENT_TYPE_RE =
  /^(?:text\/(?!event-stream\b)|application\/(?:json|javascript|xml|[^\s;]+\+(?:json|xml))|image\/svg\+xml)(?:\s*;|$)/i;
const NO_TRANSFORM_RE = /(?:^|,)\s*no-transform\s*(?:,|$)/i;

export function negotiateCompressionEncoding(
  acceptEncodingHeader: string | string[] | undefined,
): SupportedCompressionEncoding | null {
  const raw = Array.isArray(acceptEncodingHeader)
    ? acceptEncodingHeader.join(',')
    : acceptEncodingHeader;
  if (!raw) return null;

  let brQ: number | undefined;
  let gzipQ: number | undefined;
  let wildcardQ: number | undefined;

  for (const part of raw.split(',')) {
    const segments = part.trim().split(';');
    const coding = segments[0]?.trim().toLowerCase();
    if (!coding) continue;

    let q = 1;
    for (let i = 1; i < segments.length; i += 1) {
      const [key, value] = segments[i].split('=');
      if (key?.trim().toLowerCase() === 'q' && value !== undefined) {
        const parsed = Number(value.trim());
        if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) {
          q = parsed;
        }
      }
    }

    if (coding === 'br') brQ = q;
    else if (coding === 'gzip' || coding === 'x-gzip') gzipQ = q;
    else if (coding === '*') wildcardQ = q;
  }

  const effectiveBr = brQ !== undefined ? brQ : (wildcardQ ?? 0);
  const effectiveGzip = gzipQ !== undefined ? gzipQ : (wildcardQ ?? 0);

  if (effectiveBr <= 0 && effectiveGzip <= 0) return null;
  return effectiveBr >= effectiveGzip ? 'br' : 'gzip';
}

function headerToString(
  header: OutgoingHttpHeader | string | string[] | undefined,
): string {
  if (header === undefined) return '';
  if (Array.isArray(header)) return header.join(', ');
  return String(header);
}

export function shouldCompressResponse(
  req: Pick<Request, 'method' | 'headers'>,
  res: Pick<Response, 'statusCode' | 'getHeader'>,
): boolean {
  const method = req.method?.toUpperCase();
  if (method === 'HEAD' || method === 'OPTIONS') return false;
  if (req.headers['x-no-compression']) return false;

  const accept = headerToString(req.headers.accept);
  if (accept.toLowerCase().includes('text/event-stream')) return false;

  const reqCacheControl = headerToString(req.headers['cache-control']);
  if (NO_TRANSFORM_RE.test(reqCacheControl)) return false;

  const status = res.statusCode;
  if (status < 200 || status === 204 || status === 205 || status === 304) {
    return false;
  }

  const existingEncoding = headerToString(
    res.getHeader('content-encoding'),
  ).trim();
  if (existingEncoding && existingEncoding.toLowerCase() !== 'identity') {
    return false;
  }

  const resCacheControl = headerToString(res.getHeader('cache-control'));
  if (NO_TRANSFORM_RE.test(resCacheControl)) return false;

  const contentType = headerToString(res.getHeader('content-type')).trim();
  if (!contentType) return false;

  return COMPRESSIBLE_CONTENT_TYPE_RE.test(contentType);
}

function appendVaryAcceptEncoding(res: Response) {
  const existing = headerToString(res.getHeader('vary')).trim();
  if (!existing) {
    res.setHeader('Vary', 'Accept-Encoding');
    return;
  }
  const tokens = existing.split(',').map((token) => token.trim().toLowerCase());
  if (tokens.includes('*') || tokens.includes('accept-encoding')) return;
  res.setHeader('Vary', `${existing}, Accept-Encoding`);
}

function applyWriteHeadHeaders(
  res: Response,
  headers?: OutgoingHttpHeaders | OutgoingHttpHeader[],
) {
  if (!headers) return;
  if (Array.isArray(headers)) {
    for (let i = 0; i + 1 < headers.length; i += 2) {
      res.setHeader(String(headers[i]), headers[i + 1]);
    }
    return;
  }
  for (const [key, value] of Object.entries(headers)) {
    if (value !== undefined) {
      res.setHeader(key, value);
    }
  }
}

function toBuffer(chunk: unknown, encoding?: BufferEncoding): Buffer {
  if (Buffer.isBuffer(chunk)) return chunk;
  if (chunk instanceof Uint8Array) {
    return Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  }
  return Buffer.from(String(chunk), encoding ?? 'utf8');
}

function createCompressor(
  encoding: SupportedCompressionEncoding,
): Gzip | BrotliCompress {
  if (encoding === 'br') {
    return createBrotliCompress({
      params: {
        [zlibConstants.BROTLI_PARAM_QUALITY]: 4,
      },
    });
  }
  return createGzip();
}

function compressBuffer(
  encoding: SupportedCompressionEncoding,
  buffer: Buffer,
  callback: (error: Error | null, compressed: Buffer) => void,
) {
  if (encoding === 'br') {
    brotliCompress(
      buffer,
      {
        params: {
          [zlibConstants.BROTLI_PARAM_QUALITY]: 4,
        },
      },
      callback,
    );
    return;
  }
  gzip(buffer, callback);
}

/**
 * Lightweight zero-dependency gzip/brotli compression middleware for NestJS/Express.
 * Explicitly bypasses Server-Sent Events (text/event-stream), flushHeaders(),
 * small payloads (< threshold), and non-compressible binary media types.
 */
export function createHttpCompressionMiddleware(
  options: HttpCompressionOptions = {},
) {
  const threshold = options.threshold ?? DEFAULT_THRESHOLD_BYTES;

  return function httpCompressionMiddleware(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    const selectedEncoding = negotiateCompressionEncoding(
      req.headers['accept-encoding'],
    );
    if (!selectedEncoding) {
      next();
      return;
    }

    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);
    const origWriteHead = res.writeHead.bind(res);
    const origFlushHeaders = res.flushHeaders.bind(res);

    let mode: 'pending' | 'passthrough' | 'compressing' = 'pending';
    let compressor: Gzip | BrotliCompress | null = null;

    const enterPassthrough = () => {
      mode = 'passthrough';
      res.write = origWrite;
      res.end = origEnd;
      res.writeHead = origWriteHead;
      res.flushHeaders = origFlushHeaders;
    };

    const startStreamCompression = () => {
      mode = 'compressing';
      appendVaryAcceptEncoding(res);
      res.removeHeader('content-length');
      res.setHeader('Content-Encoding', selectedEncoding);

      compressor = createCompressor(selectedEncoding);
      compressor.on('data', (chunk: Buffer) => {
        origWrite(chunk);
      });
      compressor.on('end', () => {
        origEnd();
      });
      compressor.on('error', () => {
        if (!res.writableEnded) {
          origEnd();
        }
      });

      res.on('close', () => {
        if (compressor && !compressor.destroyed) {
          compressor.destroy();
        }
      });
    };

    res.flushHeaders = (() => {
      if (mode === 'pending') {
        enterPassthrough();
      }
      return origFlushHeaders();
    }) as Response['flushHeaders'];

    res.writeHead = ((
      statusCode: number,
      statusMessageOrHeaders?:
        | string
        | OutgoingHttpHeaders
        | OutgoingHttpHeader[],
      maybeHeaders?: OutgoingHttpHeaders | OutgoingHttpHeader[],
    ) => {
      if (mode !== 'pending') {
        return origWriteHead(
          statusCode,
          statusMessageOrHeaders as never,
          maybeHeaders as never,
        );
      }

      res.statusCode = statusCode;
      if (typeof statusMessageOrHeaders === 'string') {
        res.statusMessage = statusMessageOrHeaders;
        applyWriteHeadHeaders(res, maybeHeaders);
      } else {
        applyWriteHeadHeaders(res, statusMessageOrHeaders);
      }

      if (!shouldCompressResponse(req, res)) {
        enterPassthrough();
        return origWriteHead(statusCode);
      }
      return res;
    }) as Response['writeHead'];

    res.write = ((
      chunk: unknown,
      encodingOrCb?:
        | BufferEncoding
        | ((error: Error | null | undefined) => void),
      cb?: (error: Error | null | undefined) => void,
    ) => {
      if (mode === 'passthrough') {
        return origWrite(chunk as never, encodingOrCb as never, cb as never);
      }

      if (mode === 'pending') {
        const declaredLength = Number(res.getHeader('content-length'));
        const tooSmall =
          Number.isFinite(declaredLength) &&
          declaredLength >= 0 &&
          declaredLength < threshold;
        if (tooSmall || !shouldCompressResponse(req, res)) {
          enterPassthrough();
          return origWrite(chunk as never, encodingOrCb as never, cb as never);
        }
        startStreamCompression();
      }

      if (!compressor) {
        return origWrite(chunk as never, encodingOrCb as never, cb as never);
      }
      if (typeof encodingOrCb === 'function') {
        return compressor.write(chunk, encodingOrCb);
      }
      if (encodingOrCb) {
        return compressor.write(chunk, encodingOrCb, cb);
      }
      return compressor.write(chunk, cb);
    }) as Response['write'];

    res.end = ((
      chunkOrCb?: unknown,
      encodingOrCb?: BufferEncoding | (() => void),
      cb?: () => void,
    ) => {
      if (mode === 'passthrough') {
        return origEnd(chunkOrCb as never, encodingOrCb as never, cb as never);
      }

      if (mode === 'compressing' && compressor) {
        if (typeof chunkOrCb === 'function') {
          compressor.end(chunkOrCb);
        } else if (typeof encodingOrCb === 'function') {
          compressor.end(chunkOrCb, encodingOrCb);
        } else if (chunkOrCb !== undefined) {
          compressor.end(chunkOrCb, encodingOrCb, cb);
        } else {
          compressor.end();
        }
        return res;
      }

      // Single-shot buffered response (e.g. res.json / res.send)
      let chunk: unknown;
      let encoding: BufferEncoding | undefined;
      let done: (() => void) | undefined;

      if (typeof chunkOrCb === 'function') {
        done = chunkOrCb as () => void;
      } else {
        chunk = chunkOrCb;
        if (typeof encodingOrCb === 'function') {
          done = encodingOrCb;
        } else {
          encoding = encodingOrCb;
          done = cb;
        }
      }

      if (chunk === undefined || chunk === null) {
        enterPassthrough();
        return origEnd(done as never);
      }

      const buffer = toBuffer(chunk, encoding);
      if (buffer.byteLength < threshold || !shouldCompressResponse(req, res)) {
        enterPassthrough();
        return origEnd(buffer, done as never);
      }

      mode = 'compressing';
      appendVaryAcceptEncoding(res);
      res.removeHeader('content-length');
      res.setHeader('Content-Encoding', selectedEncoding);

      compressBuffer(selectedEncoding, buffer, (error, compressed) => {
        if (res.writableEnded || res.destroyed) return;
        if (error) {
          res.removeHeader('content-encoding');
          res.setHeader('Content-Length', buffer.byteLength);
          origEnd(buffer, done as never);
          return;
        }
        res.setHeader('Content-Length', compressed.byteLength);
        origEnd(compressed, done as never);
      });
      return res;
    }) as Response['end'];

    next();
  };
}
