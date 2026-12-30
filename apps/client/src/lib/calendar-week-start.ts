"use client";

import { useSyncExternalStore } from "react";
import { calendarWeekFirstIsoDay, type CalendarWeekStart, isCalendarWeekStart } from "@shared/calendar-week";
import { registerUserStateResetter } from "@/lib/clear-user-browser-state";

export const CALENDAR_WEEK_START_STORAGE_KEY = "trainingload:calendar-week-start";
const storageKey = CALENDAR_WEEK_START_STORAGE_KEY;

export type { CalendarWeekStart } from "@shared/calendar-week";
const defaultPreference: CalendarWeekStart = "monday";
let volatilePreference: CalendarWeekStart | null = null;

registerUserStateResetter(() => {
  volatilePreference = null;
  if (typeof window !== "undefined") {
    try {
      window.dispatchEvent(new Event(storageKey));
    } catch {
      // Ignore restricted environments without Event dispatch support.
    }
  }
});

export function readStoredCalendarWeekStart(): CalendarWeekStart | null {
  try {
    const value = localStorage.getItem(storageKey);
    if (isCalendarWeekStart(value)) return value;
  } catch {
    // Use the default when browser storage is unavailable.
  }
  return null;
}

function readPreference(): CalendarWeekStart {
  return volatilePreference ?? readStoredCalendarWeekStart() ?? defaultPreference;
}

function subscribe(onChange: () => void) {
  window.addEventListener(storageKey, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(storageKey, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function saveCalendarWeekStart(preference: CalendarWeekStart) {
  try {
    localStorage.setItem(storageKey, preference);
    volatilePreference = null;
  } catch {
    // Account preferences remain usable when browser caching is unavailable.
    volatilePreference = preference;
  }
  window.dispatchEvent(new Event(storageKey));
}

export function useCalendarWeekStartPreference() {
  return useSyncExternalStore(
    subscribe,
    readPreference,
    () => defaultPreference,
  );
}

export function useCalendarWeekStartsOn(): 0 | 1 {
  return useCalendarWeekStartPreference() === "monday" ? 1 : 0;
}

export function useCalendarIsoWeekStart(): 1 | 7 {
  return calendarWeekFirstIsoDay(useCalendarWeekStartPreference());
}
