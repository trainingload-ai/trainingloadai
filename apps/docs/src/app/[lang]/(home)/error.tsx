"use client";


import { SiteErrorState } from "@/components/site-error-state";

export default function HomeError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <SiteErrorState
      kind="server-error"
      digest={error.digest}
      onRetry={reset}
    />
  );
}
