"use client";

import { useGuestAccessText } from "@deployment/managed-ui";

import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { authClient } from "@/lib/auth";
import { useRouter } from "@/i18n/navigation";
import { LoadingSpinner } from "@/components/icons/spinner";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import { Button } from "@/components/ui/button";
import {
  useInitialSession,
  type InitialViewerSession,
} from "@/components/auth/ServerSessionProvider";
import { getLoginHrefWithCallback } from "@/lib/auth-callback";
import { isSelfHostModeEnabled } from "@/lib/self-host-env";
import { setActivityFeedCacheUser } from "@/api/v2-activities";
import { clearUserBrowserState } from "@/lib/clear-user-browser-state";

export function RequireSignedIn({
  children,
  initialSession: initialSessionProp,
}: {
  children: React.ReactNode;
  initialSession?: InitialViewerSession | null;
}) {
  const session = authClient.useSession();
  const queryClient = useQueryClient();
  const router = useRouter();
  const publicDemo = usePublicDemo();
  const demoText = useGuestAccessText();
  const contextInitialSession = useInitialSession();
  const initialSession =
    initialSessionProp !== undefined
      ? initialSessionProp
      : contextInitialSession;

  const hasVerifiedUser = session.isPending
    ? Boolean(session.data?.user || initialSession?.user)
    : Boolean(session.data?.user);

  useEffect(() => {
    if (publicDemo.active) return;
    if (session.isPending) return;
    if (!session.data?.user) {
      setActivityFeedCacheUser(null);
      void queryClient.cancelQueries();
      queryClient.clear();
      clearUserBrowserState();
      const target = isSelfHostModeEnabled(
        process.env.NEXT_PUBLIC_SELF_HOST_MODE,
      )
        ? "/setup"
        : getLoginHrefWithCallback();
      router.refresh?.();
      router.replace(target);
    }
  }, [publicDemo.active, queryClient, session.isPending, session.data?.user, router]);

  if (publicDemo.active && publicDemo.error) {
    return (
      <div className="flex min-h-dvh w-full flex-col items-center justify-center gap-3 px-6 text-center">
        <p className="text-sm text-muted-foreground">{demoText("loadError")}</p>
        <Button type="button" variant="outline" onClick={publicDemo.retry}>
          {demoText("retry")}
        </Button>
      </div>
    );
  }

  if (publicDemo.active && !publicDemo.loading) return <>{children}</>;

  if (publicDemo.loading || !hasVerifiedUser) {
    return (
      <div
        className="flex min-h-dvh w-full items-center justify-center"
        role="status"
        aria-live="polite"
      >
        <LoadingSpinner className="h-6 w-6" />
      </div>
    );
  }

  return <>{children}</>;
}
