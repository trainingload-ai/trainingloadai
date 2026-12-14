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
import { isSupportedLocale, type Locale } from "@/i18n/routing";
import { queryKeys } from "@/lib/query-keys";
import { getCalendarPreferenceRevision, useStore } from "@/lib/store";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import { useViewerSession } from "@/public-demo/use-viewer-session";

const LOCALE_SYNC_STORAGE_KEY = "tl:preferred-locale-synced";

let confirmedSyncedLocaleKey: string | null = null;
const localeSyncTailByUser = new Map<string, Promise<void>>();
const desiredLocaleByUser = new Map<string, Locale>();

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
  confirmedSyncedLocaleKey = null;
  localeSyncTailByUser.clear();
  desiredLocaleByUser.clear();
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
    // Record the calendar write revision BEFORE issuing the network fetch so a
    // slower bootstrap snapshot cannot overwrite a newer user save (SA-05).
    const captureRevision = getCalendarPreferenceRevision();
    // Share the single TanStack Query settings cache so bootstrap and widgets do not double-fetch.
    const hydrate = async () => {
      if (queryClient && typeof getUserSettings === "function") {
        const prefetchedSettings = await queryClient.fetchQuery({
          queryKey: queryKeys.user.settings(),
          queryFn: () => getUserSettings(),
          staleTime: USER_SETTINGS_QUERY_STALE_TIME_MS,
          gcTime: USER_SETTINGS_QUERY_GC_TIME_MS,
        });
        await loadSettings({
          throwOnError: true,
          prefetchedSettings,
          captureRevision,
        });
        return;
      }
      await loadSettings({ throwOnError: true, captureRevision });
    };
    hydrate().catch((err) => {
      if (err && typeof err === "object" && "revert" in err) {
        // Query was intentionally cancelled by a newer settings write (SA-05).
        return;
      }
      initializedRef.current = null;
      console.error("Failed to load settings on bootstrap:", err);
    });
  }, [loadSettings, publicDemo.active, publicDemo.loading, queryClient, session?.user?.id, sessionPending]);

  useEffect(() => {
    const userId = session?.user?.id;
    if (
      publicDemo.active ||
      sessionPending ||
      !userId ||
      !isSupportedLocale(locale)
    )
      return;

    const syncKey = `${userId}:${locale}`;
    const cachedSettings = queryClient?.getQueryData<UserSettings>(
      queryKeys.user.settings(),
    );
    const serverLocale =
      cachedSettings?.preferredLocale ?? cachedSettings?.PREFERRED_LOCALE;
    if (serverLocale === locale) {
      desiredLocaleByUser.set(userId, locale);
      syncedLocaleRef.current = syncKey;
      confirmedSyncedLocaleKey = syncKey;
      writeSyncedLocaleKey(syncKey);
      return;
    }

    // Only deduplicate against sessionStorage when the server's authoritative
    // preferredLocale is not known to disagree AND a previous write succeeded.
    const serverKnownDifferent =
      typeof serverLocale === "string" &&
      serverLocale.length > 0 &&
      serverLocale !== locale;
    if (
      !serverKnownDifferent &&
      (syncedLocaleRef.current === syncKey ||
        confirmedSyncedLocaleKey === syncKey ||
        readSyncedLocaleKey() === syncKey)
    ) {
      syncedLocaleRef.current = syncKey;
      confirmedSyncedLocaleKey = syncKey;
      return;
    }

    // Serialize preferred-locale writes per account and only mark confirmed
    // after the server acknowledges the latest desired locale (SA-09).
    desiredLocaleByUser.set(userId, locale);
    const previous = localeSyncTailByUser.get(userId) ?? Promise.resolve();
    const next = previous
      .catch(() => undefined)
      .then(async () => {
        if (desiredLocaleByUser.get(userId) !== locale) return;
        await updatePreferredLocale(locale);
        if (desiredLocaleByUser.get(userId) !== locale) return;
        syncedLocaleRef.current = syncKey;
        confirmedSyncedLocaleKey = syncKey;
        writeSyncedLocaleKey(syncKey);
        queryClient?.setQueryData<UserSettings>(
          queryKeys.user.settings(),
          (prev) => (prev ? { ...prev, preferredLocale: locale } : prev),
        );
      })
      .catch((err) => {
        if (syncedLocaleRef.current === syncKey) syncedLocaleRef.current = null;
        if (confirmedSyncedLocaleKey === syncKey) {
          confirmedSyncedLocaleKey = null;
        }
        clearSyncedLocaleKey(syncKey);
        console.error("Failed to sync preferred locale on bootstrap:", err);
      });
    localeSyncTailByUser.set(userId, next);
  }, [locale, publicDemo.active, queryClient, session?.user?.id, sessionPending]);

  return null;
}
