"use client";

import {
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import { useEffect, useState } from "react";

import { shouldRetryTransientQuery } from "@shared/runtime-reliability";
import {
  reportApiError,
  type ApiErrorNoticeContext,
} from "@/lib/api-error-notifier";
import { registerUserStateResetter } from "@/lib/clear-user-browser-state";
import { subscribePlanMutationBroadcast } from "@/lib/query-invalidation";

type ErrorPresentationMeta = {
  errorSurface?: "toast" | "inline" | "silent";
  errorScope?: string;
  errorMessage?: string;
};

type ErrorReporter = (
  error: unknown,
  context?: ApiErrorNoticeContext,
) => boolean;

function errorMeta(meta: Record<string, unknown> | undefined) {
  return (meta ?? {}) as ErrorPresentationMeta;
}

function currentErrorScope() {
  return typeof window === "undefined"
    ? "queries"
    : window.location.pathname || "queries";
}

export const DEFAULT_QUERY_STALE_TIME_MS = 30_000;
export const DEFAULT_QUERY_GC_TIME_MS = 5 * 60_000;

let activeQueryClient: QueryClient | null = null;

export function getActiveQueryClient(): QueryClient | null {
  return activeQueryClient;
}

export function setActiveQueryClientForTests(client: QueryClient | null) {
  activeQueryClient = client;
}

export function createAppQueryClient(reportError: ErrorReporter = reportApiError) {
  const queryCache = new QueryCache({
    onError: (error, query) => {
      const meta = errorMeta(query.meta);
      if (meta.errorSurface === "silent" || meta.errorSurface === "inline") {
        return;
      }

      reportError(error, {
        scope: meta.errorScope || currentErrorScope(),
        surface: query.state.data === undefined ? "page" : "background",
        message: meta.errorMessage,
      });
    },
  });

  const mutationCache = new MutationCache({
    onError: (error, _variables, _onMutateResult, mutation) => {
      const meta = errorMeta(mutation.meta);
      // Mutations are user actions and usually have a more precise local
      // message. Global presentation is opt-in to avoid duplicate toasts.
      if (meta.errorSurface !== "toast") return;

      reportError(error, {
        scope: meta.errorScope || currentErrorScope(),
        surface: "action",
        message: meta.errorMessage,
      });
    },
  });

  return new QueryClient({
    queryCache,
    mutationCache,
    defaultOptions: {
      queries: {
        staleTime: DEFAULT_QUERY_STALE_TIME_MS,
        gcTime: DEFAULT_QUERY_GC_TIME_MS,
        refetchOnWindowFocus: false,
        refetchOnReconnect: true,
        retry: shouldRetryTransientQuery,
        retryOnMount: false,
      },
    },
  });
}

export default function QueryProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [queryClient] = useState(createAppQueryClient);

  useEffect(() => {
    activeQueryClient = queryClient;
    const unsubscribe = subscribePlanMutationBroadcast(queryClient);
    const unregisterUserStateResetter = registerUserStateResetter(() => {
      void queryClient.cancelQueries();
      queryClient.clear();
    });
    return () => {
      unregisterUserStateResetter();
      unsubscribe();
      if (activeQueryClient === queryClient) {
        activeQueryClient = null;
      }
    };
  }, [queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      {children}
      <ReactQueryDevtools initialIsOpen={false} />
    </QueryClientProvider>
  );
}
