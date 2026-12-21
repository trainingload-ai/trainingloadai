"use client";

import { useEffect, useMemo } from "react";

import { AppErrorState } from "@/components/app-error-state";
import { captureException } from "@/lib/analytics";
import { extractErrorRequestId } from "@/lib/request-id";

export default function ActivityDetailError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const requestId = useMemo(() => extractErrorRequestId(error), [error]);

  useEffect(() => {
    console.error(error);
    captureException(error, {
      boundary: "activity-detail",
      ...(error.digest ? { digest: error.digest } : {}),
      ...(requestId ? { requestId } : {}),
    });
  }, [error, requestId]);

  return (
    <AppErrorState
      kind="server-error"
      digest={error.digest}
      requestId={requestId}
      onRetry={reset}
    />
  );
}
