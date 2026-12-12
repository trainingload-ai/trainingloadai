"use client";

import { useContext, useEffect, useRef } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import {
  getUserSettings,
  updatePreferredLocale,
  USER_SETTINGS_QUERY_GC_TIME_MS,
  USER_SETTINGS_QUERY_STALE_TIME_MS,
  type UserSettings,
} from "@/api/settings";
import { isSupportedLocale } from "@/i18n/routing";
import { queryKeys } from "@/lib/query-keys";
import { useStore } from "@/lib/store";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import { useViewerSession } from "@/public-demo/use-viewer-session";

const LOCALE_SYNC_STORAGE_KEY = "tl:preferred-locale-synced";

let lastSyncedLocaleKey: string | null = null;

function readSyncedLocaleKey(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage.getItem(LOCALE_SYNC_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeSyncedLocaleKey(syncKey: string) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(LOCALE_SYNC_STORAGE_KEY, syncKey);
  } catch {
    // Ignore restricted browser storage contexts.
  }
}

function clearSyncedLocaleKey(expectedKey?: string) {
  if (typeof window === "undefined") return;
  try {
    if (
      expectedKey &&
      window.sessionStorage.getItem(LOCALE_SYNC_STORAGE_KEY) !== expectedKey
    ) {
      return;
    }
    window.sessionStorage.removeItem(LOCALE_SYNC_STORAGE_KEY);
  } catch {
    // Ignore restricted browser storage contexts.
  }
}

/** Test-only helper to reset cross-mount locale sync deduplication. */
export function resetSettingsBootstrapSyncForTests() {
  lastSyncedLocaleKey = null;
  clearSyncedLocaleKey();
}

// Load user settings (units, power units, theme, etc.) when entering the main application area
// This component should be mounted in (main)/layout.tsx to ensure it is initialized only once in the main area.
export default function SettingsBootstrap() {
  const queryClient = useContext(QueryClientContext);
  const loadSettings = useStore((state) => state.loadSettings);
  const locale = useLocale();
  const { data: session, isPending: sessionPending } = useViewerSession();
  const publicDemo = usePublicDemo();
  const initializedRef = useRef<string | null>(null);
  const syncedLocaleRef = useRef<string | null>(null);

  useEffect(() => {
    const userId = session?.user?.id;
    if (publicDemo.loading || publicDemo.active || sessionPending || !userId || initializedRef.current === userId) return;
    initializedRef.current = userId;
    // Share the single TanStack Query settings cache so bootstrap and widgets do not double-fetch.
    const hydrate = async () => {
      if (queryClient && typeof getUserSettings === "function") {
        const prefetchedSettings = await queryClient.fetchQuery({
          queryKey: queryKeys.user.settings(),
          queryFn: () => getUserSettings(),
          staleTime: USER_SETTINGS_QUERY_STALE_TIME_MS,
          gcTime: USER_SETTINGS_QUERY_GC_TIME_MS,
        });
        await loadSettings({ throwOnError: true, prefetchedSettings });
        return;
      }
      await loadSettings({ throwOnError: true });
    };
    hydrate().catch((err) => {
      initializedRef.current = null;
      console.error("Failed to load settings on bootstrap:", err);
    });
  }, [loadSettings, publicDemo.active, publicDemo.loading, queryClient, session?.user?.id, sessionPending]);

  useEffect(() => {
    if (
      publicDemo.active ||
      sessionPending ||
      !session?.user?.id ||
      !isSupportedLocale(locale)
    )
      return;

    const syncKey = `${session.user.id}:${locale}`;
    const cachedSettings = queryClient?.getQueryData<UserSettings>(
      queryKeys.user.settings(),
    );
    const serverLocale =
      cachedSettings?.preferredLocale ?? cachedSettings?.PREFERRED_LOCALE;
    if (serverLocale === locale) {
      syncedLocaleRef.current = syncKey;
      lastSyncedLocaleKey = syncKey;
      writeSyncedLocaleKey(syncKey);
      return;
    }

    if (
      syncedLocaleRef.current === syncKey ||
      lastSyncedLocaleKey === syncKey ||
      readSyncedLocaleKey() === syncKey
    ) {
      syncedLocaleRef.current = syncKey;
      lastSyncedLocaleKey = syncKey;
      return;
    }
    syncedLocaleRef.current = syncKey;
    lastSyncedLocaleKey = syncKey;
    writeSyncedLocaleKey(syncKey);

    void updatePreferredLocale(locale).catch((err) => {
      if (syncedLocaleRef.current === syncKey) syncedLocaleRef.current = null;
      if (lastSyncedLocaleKey === syncKey) lastSyncedLocaleKey = null;
      clearSyncedLocaleKey(syncKey);
      console.error("Failed to sync preferred locale on bootstrap:", err);
    });
  }, [locale, publicDemo.active, queryClient, session?.user?.id, sessionPending]);

  return null;
}
