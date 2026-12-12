"use client";

import { createContext, useContext } from "react";

/**
 * Minimal, non-sensitive viewer identity verified on the server and hydrated
 * into `(main)` so the first paint renders immediately without waiting for a
 * client-side `/auth/get-session` round-trip. Never include session tokens,
 * secrets, or internal auth metadata here.
 */
export type InitialViewerUser = {
  id: string;
  name: string;
  email: string;
  image: string | null;
  emailVerified: boolean;
};

export type InitialViewerSession = {
  user: InitialViewerUser;
};

const ServerSessionContext = createContext<InitialViewerSession | null>(null);

export function ServerSessionProvider({
  initialSession,
  children,
}: {
  initialSession: InitialViewerSession | null;
  children: React.ReactNode;
}) {
  return (
    <ServerSessionContext.Provider value={initialSession}>
      {children}
    </ServerSessionContext.Provider>
  );
}

export function useInitialSession(): InitialViewerSession | null {
  return useContext(ServerSessionContext);
}
