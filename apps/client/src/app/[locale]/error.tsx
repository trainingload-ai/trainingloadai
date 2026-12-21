"use client";

import { useEffect, useMemo } from "react";

import { ClientErrorView } from "@/components/ClientAppErrorView";
import { captureException } from "@/lib/analytics";
import { extractErrorRequestId } from "@/lib/request-id";

export default function Error({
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
      boundary: "locale",
      ...(error.digest ? { digest: error.digest } : {}),
      ...(requestId ? { requestId } : {}),
    });
  }, [error, requestId]);

  return <ClientErrorView error={error} reset={reset} requestId={requestId} />;
}
