import { createContext } from "react";
import type { HomeWidgetItem } from "@shared/home-workbench";

export type ChartValue = { metric: string; compare: boolean };
export type ChartChanges = Record<string, ChartValue>;
export type ChartDraft = {
  changes: ChartChanges;
  set: (key: string, value: ChartValue) => void;
};
export const ChartDraftContext = createContext<ChartDraft | undefined>(undefined);

export function chartScope(preset: string, widget: HomeWidgetItem) {
  return JSON.stringify([preset, widget.id, widget.sportType, widget.metricKey]);
}

// Chart choices are local to this viewer, preset and widget, not profile settings.
export function storeChartChanges(changes: ChartChanges) {
  for (const [key, value] of Object.entries(changes)) {
    localStorage.setItem(key, JSON.stringify(value));
  }
  window.dispatchEvent(new Event("home-chart-changed"));
}
