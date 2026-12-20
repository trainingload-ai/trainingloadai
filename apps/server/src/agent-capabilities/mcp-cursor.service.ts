import { createHash, createHmac, timingSafeEqual } from 'crypto';
import { Injectable } from '@nestjs/common';
import { CapabilityError, CapabilityInputError } from './capability.types';

export type UpdatesCursorState = {
  mode: 'page' | 'checkpoint';
  afterSeq: number;
  highWaterSeq?: number;
  since?: string;
  issuedAt: number;
};

type UpdatesCursorPayload = {
  v: 2;
  kind: 'updates';
  subject: string;
  state: UpdatesCursorState;
};

type CursorPayload = {
  v: 1;
  kind: string;
  subject: string;
  offset: number;
  snapshot?: { at: number; digest: string };
};

function cursorSubject(userId: string) {
  return createHash('sha256').update(userId).digest('base64url').slice(0, 16);
}

function cursorSecret() {
  const secret =
    process.env.MCP_CURSOR_SECRET ?? process.env.BETTER_AUTH_SECRET;
  if (secret) return secret;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('MCP_CURSOR_SECRET must be configured in production');
  }
  return 'trainingload-mcp-development-cursor-secret';
}

function cursorSignature(body: string) {
  return createHmac('sha256', cursorSecret()).update(body).digest('base64url');
}

export const mcpCursorCodec = {
  encode(
    kind: string,
    userId: string,
    offset: number,
    snapshot?: CursorPayload['snapshot'],
  ) {
    const body = Buffer.from(
      JSON.stringify({
        v: 1,
        kind,
        subject: cursorSubject(userId),
        offset,
        snapshot,
      } satisfies CursorPayload),
      'utf8',
    ).toString('base64url');
    return `${body}.${cursorSignature(body)}`;
  },

  decode(cursor: string | undefined, kind: string, userId: string) {
    return cursor ? mcpCursorCodec.decodeState(cursor, kind, userId).offset : 0;
  },

  decodeState(cursor: string, kind: string, userId: string): CursorPayload {
    try {
      const [body, signature] = cursor.split('.');
      if (!body || !signature || cursor.split('.').length !== 2)
        throw new Error('malformed cursor');
      const expected = Buffer.from(cursorSignature(body));
      const actual = Buffer.from(signature);
      if (
        expected.length !== actual.length ||
        !timingSafeEqual(expected, actual)
      ) {
        throw new Error('invalid cursor signature');
      }
      const payload = JSON.parse(
        Buffer.from(body, 'base64url').toString('utf8'),
      ) as CursorPayload;
      if (
        payload.v !== 1 ||
        payload.kind !== kind ||
        payload.subject !== cursorSubject(userId) ||
        !Number.isSafeInteger(payload.offset) ||
        payload.offset < 0 ||
        (kind !== 'review' &&
          kind !== 'evidence' &&
          payload.offset > (kind === 'memory' ? 100_000 : 10_000))
      ) {
        throw new Error('invalid cursor payload');
      }
      return payload;
    } catch {
      throw new CapabilityInputError('cursor is invalid or expired');
    }
  },

  encodeUpdates(subject: string, state: UpdatesCursorState): string {
    const body = Buffer.from(
      JSON.stringify({
        v: 2,
        kind: 'updates',
        subject: cursorSubject(subject),
        state,
      } satisfies UpdatesCursorPayload),
      'utf8',
    ).toString('base64url');
    return `${body}.${cursorSignature(body)}`;
  },

  decodeUpdates(cursor: string, subject: string): UpdatesCursorState {
    try {
      const parts = cursor.split('.');
      const [body, signature] = parts;
      if (!body || !signature || parts.length !== 2) {
        throw new Error('malformed cursor');
      }
      const expected = Buffer.from(cursorSignature(body));
      const actual = Buffer.from(signature);
      if (
        expected.length !== actual.length ||
        !timingSafeEqual(expected, actual)
      ) {
        throw new Error('invalid cursor signature');
      }
      const payload = JSON.parse(
        Buffer.from(body, 'base64url').toString('utf8'),
      ) as UpdatesCursorPayload;
      const state = payload?.state;
      if (
        payload.v !== 2 ||
        payload.kind !== 'updates' ||
        payload.subject !== cursorSubject(subject) ||
        !state ||
        (state.mode !== 'page' && state.mode !== 'checkpoint') ||
        !Number.isSafeInteger(state.afterSeq) ||
        state.afterSeq < 0 ||
        !Number.isSafeInteger(state.issuedAt) ||
        state.issuedAt <= 0 ||
        (state.mode === 'page'
          ? !Number.isSafeInteger(state.highWaterSeq) ||
            (state.highWaterSeq ?? -1) < state.afterSeq
          : state.highWaterSeq !== undefined) ||
        (state.since !== undefined && typeof state.since !== 'string')
      ) {
        throw new Error('invalid updates cursor payload');
      }
      return state;
    } catch {
      throw new CapabilityError(
        'RESET_REQUIRED',
        'Update cursor is invalid, expired, or no longer matches your current permissions and filters. Repeat the query without a cursor to establish a new baseline.',
      );
    }
  },
};

@Injectable()
export class McpCursorService {
  encode(
    kind: string,
    userId: string,
    offset: number,
    snapshot?: CursorPayload['snapshot'],
  ) {
    return mcpCursorCodec.encode(kind, userId, offset, snapshot);
  }

  decode(cursor: string | undefined, kind: string, userId: string) {
    return mcpCursorCodec.decode(cursor, kind, userId);
  }

  decodeState(cursor: string, kind: string, userId: string): CursorPayload {
    return mcpCursorCodec.decodeState(cursor, kind, userId);
  }

  encodeUpdates(subject: string, state: UpdatesCursorState): string {
    return mcpCursorCodec.encodeUpdates(subject, state);
  }

  decodeUpdates(cursor: string, subject: string): UpdatesCursorState {
    return mcpCursorCodec.decodeUpdates(cursor, subject);
  }
}
