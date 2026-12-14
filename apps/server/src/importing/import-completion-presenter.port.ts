import type { ImportSourceKind } from '@prisma/client';

export const IMPORT_COMPLETION_PRESENTER = Symbol(
  'IMPORT_COMPLETION_PRESENTER',
);

export type ImportCompletionMessage = {
  title: { key: string; fallback: string };
  body: { key: string; fallback: string };
};

/** Optional deployment extension for source-specific completion messages. */
export interface ImportCompletionPresenter {
  /** Silence only batches where every item lost authorization before publication. */
  readonly silentAuthorizationSkipSources?: readonly ImportSourceKind[];
  resolve(args: {
    requestContext: Readonly<Record<string, unknown>>;
    completed: boolean;
  }): ImportCompletionMessage | null;
}
