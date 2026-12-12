"use client";

import { authClient } from "@/lib/auth";
import { useInitialSession } from "@/components/auth/ServerSessionProvider";

export function useViewerSession() {
  const authenticated = authClient.useSession();
  const initialSession = useInitialSession();
  if (authenticated.isPending && !authenticated.data && initialSession) {
    return {
      ...authenticated,
      data: {
        user: initialSession.user,
      } as unknown as typeof authenticated.data,
      error: null,
      isPending: false,
    };
  }
  return authenticated;
}
