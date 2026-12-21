"use client";


import { useEffect } from "react";

import { SiteErrorState } from "@/components/site-error-state";
import { capturePostHogException } from "@/lib/posthog-client";

export default function HomeError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    capturePostHogException(error, {
      boundary: "docs-home",
      ...(error.digest ? { digest: error.digest } : {}),
    });
  }, [error]);
  return (
    <SiteErrorState
      kind="server-error"
      digest={error.digest}
      onRetry={reset}
    />
  );
}
