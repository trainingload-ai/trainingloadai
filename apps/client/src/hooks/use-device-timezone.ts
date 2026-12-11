"use client";

import { useSyncExternalStore } from "react";

const subscribeNoop = () => () => {};
const getServerSnapshot = () => null;

export function detectDeviceTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone?.trim() || "";
  } catch {
    return "";
  }
}

/** Read browser IANA timezone on the client; returns null during SSR/hydration. */
export function useDeviceTimezone(): string | null {
  return useSyncExternalStore(
    subscribeNoop,
    detectDeviceTimezone,
    getServerSnapshot,
  );
}
