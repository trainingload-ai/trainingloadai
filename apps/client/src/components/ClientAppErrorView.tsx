"use client";

import { AppErrorState } from "@/components/app-error-state";
import { MainAppShell } from "@/components/layout/MainAppShell";

export function ClientNotFoundView() {
  return (
    <MainAppShell disableCoachSidePanel>
      <AppErrorState kind="not-found" />
    </MainAppShell>
  );
}

export function ClientErrorView({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <MainAppShell disableCoachSidePanel>
      <AppErrorState
        kind="server-error"
        digest={error.digest}
        onRetry={reset}
      />
    </MainAppShell>
  );
}
