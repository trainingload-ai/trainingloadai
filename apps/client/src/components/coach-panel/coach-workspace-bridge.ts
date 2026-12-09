"use client";

import { useSyncExternalStore } from "react";

export type CalendarCardDensity = "expanded" | "medium" | "compact";

export type PendingCalendarChangeAction = "add" | "update" | "remove";

export interface PendingCalendarChange {
  id: string;
  action: PendingCalendarChangeAction;
  date: string; // YYYY-MM-DD
  workoutId?: string;
  title: string;
  sportType?: string;
  durationMinutes?: number;
  loadDelta?: number;
  summary?: string;
}

export interface PendingChangeBatch {
  batchId: string;
  label?: string;
  items: PendingCalendarChange[];
  onApply: () => Promise<void>;
  onReject: () => Promise<void>;
}

interface CoachWorkspaceBridgeState {
  pendingBatch: PendingChangeBatch | null;
  isApplying: boolean;
  highlightedDates: string[];
  focusDate: string | null;
  focusWorkout: { id: string; side: "before" | "after" } | null;
  cardDensity: CalendarCardDensity;
}

const DENSITY_STORAGE_KEY = "tl_calendar_card_density";

function readInitialDensity(): CalendarCardDensity {
  if (typeof window === "undefined") return "expanded";
  try {
    const raw = window.localStorage.getItem(DENSITY_STORAGE_KEY);
    if (raw === "expanded" || raw === "medium" || raw === "compact") return raw;
  } catch {
    // ignore storage errors
  }
  return "expanded";
}

let state: CoachWorkspaceBridgeState = {
  pendingBatch: null,
  isApplying: false,
  highlightedDates: [],
  focusDate: null,
  focusWorkout: null,
  cardDensity: readInitialDensity(),
};

const listeners = new Set<() => void>();
let highlightTimer: ReturnType<typeof setTimeout> | null = null;

function emit() {
  for (const listener of listeners) listener();
}

function setState(partial: Partial<CoachWorkspaceBridgeState>) {
  state = { ...state, ...partial };
  emit();
}

export const coachWorkspaceBridge = {
  getState: () => state,
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  setPendingBatch(batch: PendingChangeBatch | null) {
    setState({ pendingBatch: batch, isApplying: false });
  },

  async applyPendingBatch() {
    const batch = state.pendingBatch;
    if (!batch || state.isApplying) return;
    setState({ isApplying: true });
    try {
      await batch.onApply();
      const dates = Array.from(new Set(batch.items.map((item) => item.date)));
      setState({ pendingBatch: null, isApplying: false });
      if (dates.length > 0) {
        coachWorkspaceBridge.highlightDates(dates);
      }
    } catch {
      setState({ isApplying: false });
    }
  },

  async rejectPendingBatch() {
    const batch = state.pendingBatch;
    if (!batch || state.isApplying) return;
    setState({ isApplying: true });
    try {
      await batch.onReject();
      setState({ pendingBatch: null, isApplying: false });
    } catch {
      setState({ isApplying: false });
    }
  },

  highlightDates(dates: string[], durationMs = 2400) {
    if (highlightTimer) clearTimeout(highlightTimer);
    setState({ highlightedDates: dates });
    highlightTimer = setTimeout(() => {
      setState({ highlightedDates: [] });
      highlightTimer = null;
    }, durationMs);
  },

  setFocusDate(
    date: string | null,
    workout?: { id: string; side: "before" | "after" },
  ) {
    setState({ focusDate: date, focusWorkout: workout ?? null });
  },

  setCardDensity(density: CalendarCardDensity) {
    try {
      if (typeof window !== "undefined") {
        window.localStorage.setItem(DENSITY_STORAGE_KEY, density);
      }
    } catch {
      // ignore
    }
    setState({ cardDensity: density });
  },
};

export function useCoachWorkspaceBridge(): CoachWorkspaceBridgeState {
  return useSyncExternalStore(
    coachWorkspaceBridge.subscribe,
    coachWorkspaceBridge.getState,
    coachWorkspaceBridge.getState,
  );
}
